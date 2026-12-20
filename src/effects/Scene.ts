/** Shared effect model in note-path space. Every surface (overlay, mini map, preview) projects it. */

export type StyleName = 'comet' | 'synapse' | 'ripple' | 'constellation' | 'heat' | 'minimal';
export const STYLES: readonly StyleName[] = ['comet', 'synapse', 'ripple', 'constellation', 'heat', 'minimal'];

export interface StyleOpts {
	name: StyleName;
	durationMs: number;
	intensity: number;
	maxLanes: number;
	reducedMotion: boolean;
}

export interface Fx {
	active: boolean;
	lane: string;
	color: string;
	from: string | null;
	to: string;
	linked: boolean;
	strong: boolean;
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
}

export interface SceneInput {
	lane: string;
	color: string;
	path?: string;
	prev?: string;
	linkedToPrev: boolean;
	op: string;
}

export const MAX_PARTICLES = 160;
const SET_SIZE = 6;
const HEAT_MAX = 6;

export class Scene {
	readonly pool: Fx[] = [];
	readonly heat = new Map<string, HeatCell>();
	readonly sets = new Map<string, SetPoint[]>();
	private seq = 0;
	// Plain-array snapshots of heat/sets for the frame loop (no Map iterators per frame); rebuilt after a change.
	private heatArr: HeatCell[] = [];
	private setArr: SetPoint[][] = [];
	private arrDirty = false;
	/** Slots in use, set by the quality tier (<= MAX_PARTICLES). */
	private cap = MAX_PARTICLES;

	constructor(public opts: StyleOpts) {
		for (let i = 0; i < MAX_PARTICLES; i++) {
			this.pool.push({ active: false, lane: '', color: '', from: null, to: '', linked: false, strong: false, t0: 0, dur: 0, seed: 0 });
		}
	}

	get heatTau(): number {
		return this.opts.durationMs * 3;
	}

	get setFadeMs(): number {
		return this.opts.durationMs * 6;
	}

	heatAt(c: HeatCell, now: number): number {
		return c.v * Math.exp(-(now - c.t) / this.heatTau);
	}

	add(ev: SceneInput, now: number): void {
		if (!ev.path) return;
		this.enforceLaneCap(ev.lane, now);
		const fx = this.claim(now);
		fx.active = true;
		fx.lane = ev.lane;
		fx.color = ev.color;
		fx.from = ev.prev ?? null;
		fx.to = ev.path;
		fx.linked = ev.linkedToPrev;
		fx.strong = ev.op !== 'read' && ev.op !== 'search';
		fx.t0 = now;
		fx.dur = this.opts.reducedMotion ? Math.min(this.opts.durationMs, 900) : this.opts.durationMs;
		fx.seed = this.seq++;

		const cell = this.heat.get(ev.path);
		const v = cell ? this.heatAt(cell, now) : 0;
		this.heat.set(ev.path, { path: ev.path, v: Math.min(HEAT_MAX, v + (fx.strong ? 1.6 : 1)), t: now, color: ev.color });

		const set = (this.sets.get(ev.lane) ?? []).filter((p) => p.path !== ev.path && now - p.t < this.setFadeMs);
		set.push({ path: ev.path, t: now, color: ev.color });
		while (set.length > SET_SIZE) set.shift();
		this.sets.set(ev.lane, set);
		this.arrDirty = true;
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
			if (!fx.active || now - fx.t0 > fx.dur) return fx;
			if (!oldest || fx.t0 < oldest.t0) oldest = fx;
		}
		return oldest ?? (this.pool[0] as Fx);
	}

	/** Keep at most maxLanes lanes animating; drop the least recently active one. */
	private enforceLaneCap(lane: string, now: number): void {
		const last = new Map<string, number>();
		for (const fx of this.pool) {
			if (fx.active && now - fx.t0 <= fx.dur) last.set(fx.lane, Math.max(last.get(fx.lane) ?? 0, fx.t0));
		}
		if (last.has(lane) || last.size < this.opts.maxLanes) return;
		let victim = '';
		let vt = Infinity;
		for (const [l, t] of last) {
			if (t < vt) {
				vt = t;
				victim = l;
			}
		}
		for (const fx of this.pool) if (fx.lane === victim) fx.active = false;
		if (this.sets.delete(victim)) this.arrDirty = true;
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

	/** True while anything visible remains for the current style. */
	alive(now: number): boolean {
		for (const fx of this.pool) if (fx.active && now - fx.t0 <= fx.dur) return true;
		if (this.opts.name === 'heat') {
			const cells = this.heatCells();
			for (let i = 0; i < cells.length; i++) if (this.heatAt(cells[i] as HeatCell, now) > 0.05) return true;
		}
		if (this.opts.name === 'constellation') {
			const lists = this.setLists();
			for (let i = 0; i < lists.length; i++) {
				const s = lists[i] as SetPoint[];
				for (let j = 0; j < s.length; j++) if (now - (s[j] as SetPoint).t < this.setFadeMs) return true;
			}
		}
		return false;
	}

	/** Drop expired state so maps do not grow. */
	sweep(now: number): void {
		this.arrDirty = true;
		for (const fx of this.pool) if (fx.active && now - fx.t0 > fx.dur) fx.active = false;
		for (const [p, c] of this.heat) if (this.heatAt(c, now) <= 0.05) this.heat.delete(p);
		for (const [l, s] of this.sets) {
			const keep = s.filter((p) => now - p.t < this.setFadeMs);
			if (keep.length) this.sets.set(l, keep);
			else this.sets.delete(l);
		}
	}

	clear(): void {
		for (const fx of this.pool) fx.active = false;
		this.heat.clear();
		this.sets.clear();
		this.arrDirty = true;
	}
}
