import type { App } from 'obsidian';
import type { Op, ProtocolEvent } from './protocol';

export const DEMO_MS = 45_000;

interface Walker {
	agent: string;
	sub?: string;
	subType?: string;
	tool: string;
	writeRate: number;
	startAt: number;
	stopAt: number;
	at: string;
	started: boolean;
}

/** Simulated agents walking real linked notes. Events go through the normal bus; nothing is written. */
export class Demo {
	running = false;
	private t0 = 0;
	private timers = new Set<number>();

	constructor(
		private readonly app: App,
		private readonly emit: (e: ProtocolEvent) => void,
		private readonly onEnd: () => void,
	) {}

	/** Returns false when the vault has too few notes. */
	start(): boolean {
		if (this.running) return true;
		const files = this.app.vault.getMarkdownFiles().map((f) => f.path);
		if (files.length < 2) return false;
		const links = this.app.metadataCache.resolvedLinks;
		const nbrs = new Map<string, string[]>();
		const add = (a: string, b: string) => {
			if (a === b) return;
			const l = nbrs.get(a) ?? [];
			l.push(b);
			nbrs.set(a, l);
		};
		for (const [src, targets] of Object.entries(links)) {
			for (const dst of Object.keys(targets ?? {})) {
				if (dst.endsWith('.md')) {
					add(src, dst);
					add(dst, src);
				}
			}
		}
		const hubs = [...nbrs.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 20).map((e) => e[0]);
		const pool = hubs.length ? hubs : files;
		const pick = (l: string[]) => l[Math.floor(Math.random() * l.length)] ?? files[0] ?? '';

		const walkers: Walker[] = [
			{ agent: 'claude', tool: 'Read', writeRate: 0.15, startAt: 0, stopAt: DEMO_MS, at: pick(pool), started: false },
			{ agent: 'claude', sub: 'demo0e1', subType: 'Explore', tool: 'Read', writeRate: 0, startAt: 3000, stopAt: 34_000, at: pick(pool), started: false },
			{ agent: 'claude', sub: 'demo0e2', subType: 'Explore', tool: 'Read', writeRate: 0, startAt: 6500, stopAt: 39_000, at: pick(pool), started: false },
			{ agent: 'codex', tool: 'apply_patch', writeRate: 0.45, startAt: 1500, stopAt: DEMO_MS, at: pick(pool), started: false },
			{ agent: 'antigravity', tool: 'read_file', writeRate: 0.2, startAt: 9000, stopAt: DEMO_MS, at: pick(pool), started: false },
		];

		this.running = true;
		const t0 = (this.t0 = Date.now());
		const ev = (w: Walker, op: Op, path?: string): ProtocolEvent => {
			const e: ProtocolEvent = { v: 1, ts: Date.now(), agent: w.agent, session: 'demo', op, tool: w.tool };
			if (w.sub) e.sub = w.sub;
			if (w.subType) e.subType = w.subType;
			if (path) e.path = path;
			return e;
		};
		const step = (w: Walker) => {
			if (!this.running) return;
			const el = Date.now() - t0;
			if (el >= w.stopAt) {
				if (w.sub) this.emit(ev(w, 'stop'));
				return;
			}
			if (!w.started) {
				w.started = true;
				if (w.sub) this.emit(ev(w, 'start'));
			}
			const n = nbrs.get(w.at);
			w.at = n && n.length && Math.random() < 0.82 ? pick(n) : pick(files);
			this.emit(ev(w, Math.random() < w.writeRate ? 'write' : 'read', w.at));
			this.later(() => step(w), 650 + Math.random() * 900);
		};
		for (const w of walkers) this.later(() => step(w), w.startAt);
		this.later(() => this.stop(), DEMO_MS + 500);
		return true;
	}

	/** Milliseconds since start, clamped to the demo length. 0 before the first run. */
	elapsed(): number {
		return this.t0 ? Math.min(DEMO_MS, Date.now() - this.t0) : 0;
	}

	private later(fn: () => void, ms: number): void {
		const id = window.setTimeout(() => {
			this.timers.delete(id);
			fn();
		}, ms);
		this.timers.add(id);
	}

	/** `silent`: the plugin is unloading, so no notice and no refresh. */
	stop(silent = false): void {
		if (!this.running) return;
		this.running = false;
		for (const id of this.timers) window.clearTimeout(id);
		this.timers.clear();
		if (!silent) this.onEnd();
	}
}
