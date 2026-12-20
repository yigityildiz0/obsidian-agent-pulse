/** Event enrichment, ring buffer and fan-out. Pure module (Obsidian access is injected). */
import type { Op, ProtocolEvent } from './protocol';

export interface PulseEvent extends ProtocolEvent {
	id: number;
	color: string;
	lane: string;
	label: string;
	linkedToPrev: boolean;
	/** Previous path of the same lane within the link window (for drawing trails). */
	prev?: string;
	/** Set on events re-emitted by the replay scrubber. */
	replay?: boolean;
}

export type ResolvedLinks = Record<string, Record<string, number> | undefined>;

export const LINK_WINDOW_MS = 15_000;
export const BUFFER_MS = 15 * 60_000;
export const BUFFER_MAX = 5000;
export const SUPPRESS_MS = 2500;

export const WRITE_OPS: ReadonlySet<Op> = new Set<Op>(['write', 'create', 'delete', 'rename']);

export function laneOf(agent: string, sub?: string): string {
	return agent + (sub ?? '');
}

export function isLinked(links: ResolvedLinks, a: string, b: string): boolean {
	return !!(links[a]?.[b] || links[b]?.[a]);
}

/** Circular buffer bounded by count and age (by event ts). */
export class RingBuffer<T extends { ts: number }> {
	private items: (T | undefined)[];
	private head = 0;
	private count = 0;

	constructor(
		readonly maxCount: number,
		readonly maxAgeMs: number,
	) {
		this.items = new Array<T | undefined>(maxCount);
	}

	get size(): number {
		return this.count;
	}

	push(item: T, now: number): void {
		const idx = (this.head + this.count) % this.maxCount;
		this.items[idx] = item;
		if (this.count < this.maxCount) this.count++;
		else this.head = (this.head + 1) % this.maxCount;
		this.prune(now);
	}

	prune(now: number): void {
		const cutoff = now - this.maxAgeMs;
		while (this.count > 0) {
			const first = this.items[this.head];
			if (first && first.ts >= cutoff) break;
			this.items[this.head] = undefined;
			this.head = (this.head + 1) % this.maxCount;
			this.count--;
		}
	}

	/** Oldest first. */
	toArray(): T[] {
		const out: T[] = [];
		for (let i = 0; i < this.count; i++) {
			const it = this.items[(this.head + i) % this.maxCount];
			if (it) out.push(it);
		}
		return out;
	}

	clear(): void {
		this.items = new Array<T | undefined>(this.maxCount);
		this.head = 0;
		this.count = 0;
	}
}

/** Remembers when agents touched a path, to hide the echo of their writes in vault events. */
export class RecentPaths {
	private seen = new Map<string, number>();

	mark(path: string, ts: number): void {
		this.seen.set(path, ts);
		if (this.seen.size > 2000) {
			const cutoff = ts - SUPPRESS_MS * 4;
			for (const [p, t] of this.seen) if (t < cutoff) this.seen.delete(p);
		}
	}

	suppresses(path: string, ts: number): boolean {
		const t = this.seen.get(path);
		return t !== undefined && Math.abs(ts - t) <= SUPPRESS_MS;
	}
}

export interface BusDeps {
	colorFor(agent: string, sub?: string): string;
	label(agent: string, subType?: string, sub?: string): string;
	links(): ResolvedLinks;
	broadcast(ev: PulseEvent): void;
	now(): number;
}

export interface IngestMeta {
	label?: string;
	/** Seeded from the log on startup: buffered for replay, not animated. */
	history?: boolean;
}

export class PulseBus {
	readonly ring = new RingBuffer<PulseEvent>(BUFFER_MAX, BUFFER_MS);
	readonly agentPaths = new RecentPaths();
	private listeners = new Set<(ev: PulseEvent) => void>();
	private lanePrev = new Map<string, { path: string; ts: number }>();
	private nextId = 1;
	paused = false;

	constructor(private readonly deps: BusDeps) {}

	ingest(e: ProtocolEvent, meta: IngestMeta = {}): PulseEvent | null {
		if (this.paused && !meta.history) return null;
		const lane = laneOf(e.agent, e.sub);
		let linkedToPrev = false;
		let prev: string | undefined;
		if (e.path && !meta.history) {
			const p = this.lanePrev.get(lane);
			if (p && p.path !== e.path && e.ts - p.ts <= LINK_WINDOW_MS && e.ts >= p.ts - 1000) {
				prev = p.path;
				linkedToPrev = isLinked(this.deps.links(), p.path, e.path);
			}
			this.lanePrev.set(lane, { path: e.path, ts: e.ts });
			if (e.agent !== 'human') this.agentPaths.mark(e.path, this.deps.now());
		}
		const ev: PulseEvent = {
			...e,
			id: this.nextId++,
			color: this.deps.colorFor(e.agent, e.sub),
			lane,
			label: meta.label ?? this.deps.label(e.agent, e.subType, e.sub),
			linkedToPrev,
		};
		if (prev) ev.prev = prev;
		this.ring.push(ev, this.deps.now());
		if (!meta.history) this.emit(ev);
		return ev;
	}

	/** Re-emit a buffered event for the replay scrubber (not stored again). */
	replay(ev: PulseEvent): void {
		this.emit({ ...ev, replay: true });
	}

	private emit(ev: PulseEvent): void {
		try {
			this.deps.broadcast(ev);
		} catch (err) {
			console.error('Agent Pulse: broadcast failed', err);
		}
		for (const cb of this.listeners) {
			try {
				cb(ev);
			} catch (err) {
				console.error('Agent Pulse: listener failed', err);
			}
		}
	}

	on(cb: (ev: PulseEvent) => void): () => void {
		this.listeners.add(cb);
		return () => this.listeners.delete(cb);
	}

	/** Newest last. */
	recent(ms = BUFFER_MS): PulseEvent[] {
		const now = this.deps.now();
		this.ring.prune(now);
		const cutoff = now - ms;
		return this.ring.toArray().filter((e) => e.ts >= cutoff);
	}

	clear(): void {
		this.ring.clear();
		this.lanePrev.clear();
	}
}
