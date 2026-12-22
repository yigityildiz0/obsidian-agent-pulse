import { watch, type FSWatcher } from 'fs';
import { basename } from 'path';
import type { Timers } from '../ui/limits';

/** While lines keep arriving. */
export const HOT_MS = 250;
const HOT_FOR_MS = 2000;
/** Folder watched: the timer is only a safety net for file systems that drop notifications. */
export const IDLE_POLL_MS = 10_000;
/** Folder missing or not watchable (some network drives). */
export const BLIND_POLL_MS = 2500;
/** Shortest gap between two reads, however many notifications arrive. */
const GAP_MS = 100;
const SETTLE_MS = 30;

export interface Pollable {
	poll(): Promise<boolean>;
	stop(): void;
}

type WatchFn = (dir: string, cb: (type: string, file: string | null) => void) => Pick<FSWatcher, 'on' | 'close'>;

const nodeWatch: WatchFn = (dir, cb) => watch(dir, { persistent: false }, (type, file) => cb(type, file === null ? null : String(file)));

/** Reads the event logs when their folder changes, instead of asking the disk several times a second. */
export class SourceLoop {
	private timer = 0;
	private due = 0;
	private last = -Infinity;
	private hotUntil = -Infinity;
	private running = false;
	private again = false;
	private stopped = false;
	private lastError = '';
	private watchers = new Map<string, Pick<FSWatcher, 'on' | 'close'>>();

	constructor(
		private readonly tails: Pollable[],
		private readonly dirs: string[],
		private readonly timers: Timers,
		private readonly onFile: (name: string | null) => void = () => {},
		private readonly watchFn: WatchFn = nodeWatch,
	) {}

	start(): void {
		void this.run();
	}

	stop(): void {
		this.stopped = true;
		if (this.timer) this.timers.clear(this.timer);
		this.timer = 0;
		for (const t of this.tails) t.stop();
		for (const dir of [...this.watchers.keys()]) this.unwatch(dir);
	}

	/** Something changed in a watched folder. */
	wake(): void {
		if (this.stopped) return;
		if (this.running) {
			this.again = true;
			return;
		}
		const now = this.timers.now();
		this.schedule(Math.max(SETTLE_MS, Math.min(GAP_MS, this.last + GAP_MS - now)));
	}

	/** Keeps the earlier of the two when a run is already planned. */
	private schedule(ms: number): void {
		const at = this.timers.now() + ms;
		if (this.timer) {
			if (this.due <= at && this.due >= at - IDLE_POLL_MS) return;
			this.timers.clear(this.timer);
		}
		this.due = at;
		this.timer = this.timers.set(() => {
			this.timer = 0;
			void this.run();
		}, ms);
	}

	private async run(): Promise<void> {
		if (this.stopped || this.running) return;
		this.running = true;
		this.again = false;
		this.ensureWatchers();
		let got = false;
		for (const tail of this.tails) {
			try {
				if (await tail.poll()) got = true;
				this.lastError = '';
			} catch (err) {
				// A locked file fails on every poll: say it once.
				const msg = String(err);
				if (msg !== this.lastError) console.error('Agent Pulse: could not read event log', err);
				this.lastError = msg;
			}
		}
		this.running = false;
		// stop() may have run while a read was in flight.
		if (this.isStopped()) return;
		const now = (this.last = this.timers.now());
		if (got) this.hotUntil = now + HOT_FOR_MS;
		const hot = got || (now < this.hotUntil && this.hotUntil - now <= HOT_FOR_MS);
		const blind = this.watchers.size < this.dirs.length || this.lastError !== '';
		this.schedule(this.again ? GAP_MS : hot ? HOT_MS : blind ? BLIND_POLL_MS : IDLE_POLL_MS);
	}

	private isStopped(): boolean {
		return this.stopped;
	}

	private ensureWatchers(): void {
		for (const dir of this.dirs) {
			if (this.watchers.has(dir)) continue;
			try {
				const w = this.watchFn(dir, (type, file) => {
					// The folder itself was renamed or removed: this watcher is dead.
					if (type === 'rename' && file === basename(dir)) this.unwatch(dir);
					this.onFile(file);
					this.wake();
				});
				w.on('error', () => {
					this.unwatch(dir);
					this.wake();
				});
				this.watchers.set(dir, w);
			} catch {
				/* missing or not watchable: the slower timer covers it */
			}
		}
	}

	private unwatch(dir: string): void {
		const w = this.watchers.get(dir);
		if (!w) return;
		this.watchers.delete(dir);
		w.close();
	}
}
