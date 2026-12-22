import type { PulseEvent } from './bus';

const STEP_MS = 50;
/** Idle gaps longer than this (in event time) are skipped so replay never sits on nothing. */
const MAX_GAP_MS = 2500;

/** Re-emits buffered events in event-time order at 1x/4x/16x. Never writes files. */
export class Replayer {
	playing = false;
	speed = 1;
	cursor = 0;
	private events: PulseEvent[] = [];
	private idx = 0;
	private timer = 0;
	private last = 0;

	constructor(
		private readonly source: () => PulseEvent[],
		private readonly emit: (ev: PulseEvent) => void,
		private readonly onChange: () => void,
	) {}

	/** [oldest, newest] event time of the buffer, or null when empty. */
	range(): [number, number] | null {
		const evs = this.playing ? this.events : this.source();
		const first = evs[0];
		const last = evs[evs.length - 1];
		return first && last ? [first.ts, last.ts] : null;
	}

	seek(ts: number): void {
		if (!this.playing) this.events = this.source();
		this.cursor = ts;
		this.idx = this.events.findIndex((e) => e.ts >= ts);
		if (this.idx < 0) this.idx = this.events.length;
		this.onChange();
	}

	play(): void {
		this.events = this.source();
		const first = this.events[0];
		const last = this.events[this.events.length - 1];
		if (!first || !last) return;
		if (this.cursor < first.ts || this.cursor >= last.ts) this.cursor = first.ts;
		this.idx = this.events.findIndex((e) => e.ts >= this.cursor);
		this.playing = true;
		this.last = Date.now();
		this.schedule();
		this.onChange();
	}

	pause(): void {
		this.playing = false;
		if (this.timer) window.clearTimeout(this.timer);
		this.timer = 0;
		this.onChange();
	}

	private schedule(): void {
		this.timer = window.setTimeout(this.step, STEP_MS);
	}

	private step = (): void => {
		this.timer = 0;
		if (!this.playing) return;
		const now = Date.now();
		this.cursor += Math.max(0, now - this.last) * this.speed;
		this.last = now;
		const next = this.events[this.idx];
		if (next && next.ts - this.cursor > MAX_GAP_MS) this.cursor = next.ts - 300;
		while (this.idx < this.events.length) {
			const ev = this.events[this.idx];
			if (!ev || ev.ts > this.cursor) break;
			this.emit(ev);
			this.idx++;
		}
		if (this.idx >= this.events.length) {
			this.pause();
			return;
		}
		this.onChange();
		this.schedule();
	};

	destroy(): void {
		this.pause();
		this.events = [];
	}
}
