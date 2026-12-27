import { familyOf, type Family } from '../families';

/** Shared effect model in note-path space. Every surface (overlay, mini map, preview) projects it. */

export type StyleName = 'comet' | 'synapse' | 'ripple' | 'constellation' | 'heat' | 'minimal' | 'target' | 'beam' | 'spark' | 'orbit';
export const STYLES: readonly StyleName[] = ['comet', 'beam', 'target', 'orbit', 'spark', 'synapse', 'ripple', 'constellation', 'heat', 'minimal'];

export interface StyleOpts {
	name: StyleName;
	durationMs: number;
	intensity: number;
	maxLanes: number;
	reducedMotion: boolean;
	/** Keep each agent's last few steps on screen as a line that fades (comet and synapse). */
	trail?: boolean;
}

export interface Fx {
	active: boolean;
	lane: string;
	color: string;
	from: string | null;
	to: string;
	linked: boolean;
	strong: boolean;
	op: string;
	family: Family;
	/** Place around the note: 0 is the note itself, others sit beside it so two agents never overlap. */
	slot: number;
	/** Too many lanes at once: only a small mark, no flight. */
	minor: boolean;
	/** Newer effects of the same lane: past FULL_PER_LANE only a small ring is drawn. */
	behind: number;
	/** Evicted at this time: fades out quickly instead of vanishing (0 = not evicted). */
	cut: number;
	t0: number;
	dur: number;
	seed: number;
}

export interface HeatCell {
	path: string;
	v: number;
	t: number;
	color: string;
}

export interface SetPoint {
	path: string;
	t: number;
	color: string;
	/** How the agent came here from the point before, so the fading path follows the same curve. */
	linked: boolean;
	seed: number;
	slot: number;
	joined: boolean;
}

export interface SceneInput {
	lane: string;
	color: string;
	path?: string;
	prev?: string;
	linkedToPrev: boolean;
	op: string;
	agent?: string;
}

export const MAX_PARTICLES = 160;
const SET_SIZE = 6;
const HEAT_MAX = 6;
/** A flood of events must not turn the heat map into thousands of glows. */
const HEAT_CELLS = 400;
/** Small marks of agents that got no lane: enough to show the crowd, few enough to stay cheap. */
const MAX_MINOR = 24;
const MINOR_MS = 700;
export const CUT_MS = 260;
/** A lane firing faster than it can fly shows its newest few flights in full. */
export const FULL_PER_LANE = 3;
export const MAX_SLOTS = 6;
/** The clock may step back a little (time sync); further back means the effect is from another time. */
const BACK_MS = 1000;

export const isLive = (fx: Fx, now: number): boolean => fx.active && now - fx.t0 <= fx.dur && now - fx.t0 > -BACK_MS;
export const isCut = (fx: Fx, now: number): boolean => fx.cut > 0 && now - fx.cut < CUT_MS && now >= fx.cut;
const within = (t: number, ms: number, now: number): boolean => now - t < ms && now - t > -BACK_MS;

export class Scene {
	readonly pool: Fx[] = [];
	readonly heat = new Map<string, HeatCell>();
	readonly sets = new Map<string, SetPoint[]>();
	private seq = 0;
	private lastAdd = -Infinity;
	private evictFrom = -Infinity;
	private evictions = 0;
	// Plain-array snapshots of heat/sets for the frame loop (no Map iterators per frame); rebuilt after a change.
	private heatArr: HeatCell[] = [];
	private setArr: SetPoint[][] = [];
	private arrDirty = false;
	/** Scratch map reused across lane-cap checks (zero allocation per event). */
	private laneLast = new Map<string, number>();
	/** Slots in use, set by the quality tier (<= MAX_PARTICLES). */
	private cap = MAX_PARTICLES;

	constructor(public opts: StyleOpts) {
		for (let i = 0; i < MAX_PARTICLES; i++) {
			this.pool.push({ active: false, lane: '', color: '', from: null, to: '', linked: false, strong: false, op: 'read', family: 'other', slot: 0, minor: false, behind: 0, cut: 0, t0: 0, dur: 0, seed: 0 });
		}
	}

	get heatTau(): number {
		return this.opts.durationMs * 3;
	}

	get setFadeMs(): number {
		return this.opts.durationMs * 6;
	}

	/** How long the path behind an agent stays visible. */
	get trailMs(): number {
		return this.opts.durationMs * 2.5;
	}

	get showsTrail(): boolean {
		return this.opts.trail === true && (this.opts.name === 'comet' || this.opts.name === 'synapse');
	}

	heatAt(c: HeatCell, now: number): number {
		return c.v * Math.exp(-Math.max(0, now - c.t) / this.heatTau);
	}

	add(ev: SceneInput, now: number): void {
		if (!ev.path) return;
		const minor = !this.enforceLaneCap(ev.lane, now);
		const slot = this.freeSlot(ev.path, ev.lane, now);
		const crowded = minor && this.minors(now) >= MAX_MINOR;
		const fx = crowded ? null : this.claim(now);
		this.lastAdd = now;
		if (fx) this.start(fx, ev, ev.path, slot, minor, now);

		const cell = this.heat.get(ev.path);
		const v = cell ? this.heatAt(cell, now) : 0;
		const weight = ev.op !== 'read' && ev.op !== 'search' ? 1.6 : 1;
		this.heat.set(ev.path, { path: ev.path, v: Math.min(HEAT_MAX, v + weight), t: now, color: ev.color });
		if (this.heat.size > HEAT_CELLS) for (const k of this.heat.keys()) {
			this.heat.delete(k);
			break;
		}

		if (minor) {
			this.arrDirty = true;
			return;
		}
		const set = (this.sets.get(ev.lane) ?? []).filter((p) => p.path !== ev.path && within(p.t, this.setFadeMs, now));
		const joined = !!ev.prev && set[set.length - 1]?.path === ev.prev;
		set.push({ path: ev.path, t: now, color: ev.color, linked: ev.linkedToPrev, seed: fx?.seed ?? 0, slot, joined });
		while (set.length > SET_SIZE) set.shift();
		this.sets.set(ev.lane, set);
		this.arrDirty = true;
	}

	private minors(now: number): number {
		let n = 0;
		for (let i = 0; i < this.cap; i++) {
			const fx = this.pool[i] as Fx;
			if (fx.minor && isLive(fx, now)) n++;
		}
		return n;
	}

	private start(fx: Fx, ev: SceneInput, path: string, slot: number, minor: boolean, now: number): void {
		for (let i = 0; i < this.cap; i++) {
			const o = this.pool[i] as Fx;
			if (o.lane === ev.lane && o.active) o.behind++;
		}
		fx.behind = 0;
		fx.active = true;
		fx.lane = ev.lane;
		fx.color = ev.color;
		fx.from = ev.prev ?? null;
		fx.to = path;
		fx.linked = ev.linkedToPrev;
		fx.strong = ev.op !== 'read' && ev.op !== 'search';
		fx.op = ev.op;
		fx.family = familyOf(ev.agent ?? '');
		fx.slot = slot;
		fx.minor = minor;
		fx.cut = 0;
		fx.t0 = now;
		fx.dur = this.opts.reducedMotion ? Math.min(this.opts.durationMs, 900) : this.opts.durationMs;
		fx.seed = this.seq++;
		if (minor) fx.dur = Math.min(fx.dur, MINOR_MS);
	}

	/** Limit live effects (quality tier); slots past the cap are switched off. */
	setCap(n: number): void {
		this.cap = Math.max(1, Math.min(MAX_PARTICLES, Math.floor(n)));
		for (let i = this.cap; i < this.pool.length; i++) (this.pool[i] as Fx).active = false;
	}

	/** Free slot, or recycle the oldest effect when every slot under the cap is busy. */
	private claim(now: number): Fx {
		let oldest: Fx | undefined;
		for (let i = 0; i < this.cap; i++) {
			const fx = this.pool[i] as Fx;
			if (!isLive(fx, now)) {
				if (!isCut(fx, now)) return fx;
				oldest = fx;
				continue;
			}
			if (!oldest || (oldest.active && fx.t0 < oldest.t0)) oldest = fx;
		}
		return oldest ?? (this.pool[0] as Fx);
	}

	/** Lowest place around `path` not taken by another agent whose effect is still visible there. */
	private freeSlot(path: string, lane: string, now: number): number {
		let used = 0;
		for (let i = 0; i < this.cap; i++) {
			const fx = this.pool[i] as Fx;
			if (fx.to === path && fx.lane !== lane && isLive(fx, now)) used |= 1 << fx.slot;
		}
		for (let s = 0; s < MAX_SLOTS; s++) if (!(used & (1 << s))) return s;
		return MAX_SLOTS;
	}

	/**
	 * Keep at most maxLanes lanes animating; drop the least recently active one. With many more agents
	 * than places that would swap lanes on every event, so swaps are rationed: false = show a small mark only.
	 */
	private enforceLaneCap(lane: string, now: number): boolean {
		const last = this.laneLast;
		last.clear();
		for (let i = 0; i < this.cap; i++) {
			const fx = this.pool[i] as Fx;
			if (!fx.minor && isLive(fx, now)) {
				const prev = last.get(fx.lane);
				if (prev === undefined || fx.t0 > prev) last.set(fx.lane, fx.t0);
			}
		}
		if (last.has(lane) || last.size < this.opts.maxLanes) return true;
		if (!within(this.evictFrom, 1000, now)) {
			this.evictFrom = now;
			this.evictions = 0;
		}
		if (this.evictions >= Math.max(1, Math.floor(this.opts.maxLanes / 3))) return false;
		this.evictions++;
		let victim = '';
		let vt = Infinity;
		for (const [l, t] of last) {
			if (t < vt) {
				vt = t;
				victim = l;
			}
		}
		for (const fx of this.pool) {
			if (fx.lane !== victim || !fx.active) continue;
			if (isLive(fx, now)) fx.cut = now;
			fx.active = false;
		}
		if (this.sets.delete(victim)) this.arrDirty = true;
		return true;
	}

	/** Any note on screen, to tell whether the view moved between frames. */
	anchor(): string | null {
		return this.setLists()[0]?.[0]?.path ?? this.heatCells()[0]?.path ?? null;
	}

	heatCells(): readonly HeatCell[] {
		this.sync();
		return this.heatArr;
	}

	setLists(): readonly SetPoint[][] {
		this.sync();
		return this.setArr;
	}

	private sync(): void {
		if (!this.arrDirty) return;
		this.arrDirty = false;
		this.heatArr = Array.from(this.heat.values());
		this.setArr = Array.from(this.sets.values());
	}

	/** True while an effect is in flight; afterwards only slow fades remain and fewer frames do. */
	moving(now: number): boolean {
		for (let i = 0; i < this.pool.length; i++) {
			const fx = this.pool[i] as Fx;
			if (isLive(fx, now) || isCut(fx, now)) return true;
		}
		return false;
	}

	/** True while anything visible remains for the current style. */
	alive(now: number): boolean {
		if (this.moving(now)) return true;
		if (this.showsTrail && within(this.lastAdd, this.trailMs, now) && this.sets.size > 0) return true;
		if (this.opts.name === 'heat') {
			const cells = this.heatCells();
			for (let i = 0; i < cells.length; i++) if (this.heatAt(cells[i] as HeatCell, now) > 0.05) return true;
		}
		if (this.opts.name === 'constellation') {
			const lists = this.setLists();
			for (let i = 0; i < lists.length; i++) {
				const s = lists[i] as SetPoint[];
				for (let j = 0; j < s.length; j++) if (within((s[j] as SetPoint).t, this.setFadeMs, now)) return true;
			}
		}
		return false;
	}

	/** Drop expired state so maps do not grow. */
	sweep(now: number): void {
		if (!this.heat.size && !this.sets.size) return;
		this.arrDirty = true;
		for (const fx of this.pool) if (fx.active && !isLive(fx, now)) fx.active = false;
		for (const [p, c] of this.heat) if (this.heatAt(c, now) <= 0.05 || c.t > now + BACK_MS) this.heat.delete(p);
		for (const [l, s] of this.sets) {
			const keep = s.filter((p) => within(p.t, this.setFadeMs, now));
			if (keep.length) this.sets.set(l, keep);
			else this.sets.delete(l);
		}
	}

	/** Theme changed: running effects take the new colours. */
	recolor(map: (color: string) => string): void {
		for (const fx of this.pool) if (fx.active) fx.color = map(fx.color);
		for (const c of this.heat.values()) c.color = map(c.color);
		for (const s of this.sets.values()) for (const p of s) p.color = map(p.color);
	}

	clear(): void {
		for (const fx of this.pool) {
			fx.active = false;
			fx.cut = 0;
		}
		this.heat.clear();
		this.sets.clear();
		this.arrDirty = true;
	}
}
