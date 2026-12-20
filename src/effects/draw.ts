/**
 * Canvas 2D renderers for the six effect styles. Coordinates are CSS pixels (caller sets the DPR transform).
 * Hot path rules: no allocations per frame (scratch points, constant dash arrays, cached glow sprites),
 * no shadowBlur or ctx.filter; alpha goes through globalAlpha so colour strings are reused as-is.
 */
import { withAlpha } from '../colors';
import { capsFor, type QualityCaps } from './quality';
import type { Fx, HeatCell, Scene, SetPoint } from './Scene';

export interface Pt {
	x: number;
	y: number;
}

/** Write the position of `path` into `out`; false when the note is not on this surface. */
export type Projector = (path: string, out: Pt) => boolean;

export interface DrawOpts {
	/** Size multiplier: 1 for graph overlays, smaller for the mini map. */
	unit: number;
	/** Tier caps (trail detail); defaults to high. */
	caps?: QualityCaps;
}

const HIGH = capsFor('high');
const DASH = [4, 5];
const SOLID: number[] = [];
const TAU = Math.PI * 2;

const easeOut = (t: number) => 1 - (1 - t) * (1 - t) * (1 - t);
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp01 = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t);
/** Quick fade in, eased fade out: nothing pops in or out. */
const envelope = (t: number) => clamp01(t / 0.08) * (1 - t * t);

// --- glow sprites: one pre-rendered radial gradient per colour, stamped with drawImage ---

const SPRITE_PX = 96;
const SPRITE_MAX = 64;
const sprites = new Map<string, HTMLCanvasElement>();

function sprite(color: string): HTMLCanvasElement {
	let c = sprites.get(color);
	if (c) return c;
	if (sprites.size >= SPRITE_MAX) sprites.clear();
	c = createEl('canvas');
	c.width = SPRITE_PX;
	c.height = SPRITE_PX;
	const g = c.getContext('2d');
	if (g) {
		const r = SPRITE_PX / 2;
		const grad = g.createRadialGradient(r, r, 0, r, r, r);
		grad.addColorStop(0, withAlpha(color, 1));
		grad.addColorStop(0.22, withAlpha(color, 0.6));
		grad.addColorStop(0.55, withAlpha(color, 0.18));
		grad.addColorStop(1, withAlpha(color, 0));
		g.fillStyle = grad;
		g.fillRect(0, 0, SPRITE_PX, SPRITE_PX);
	}
	sprites.set(color, c);
	return c;
}

function glow(ctx: CanvasRenderingContext2D, p: Pt, color: string, r: number, a: number): void {
	if (a <= 0.01 || r <= 0.5) return;
	ctx.globalAlpha = a > 1 ? 1 : a;
	ctx.drawImage(sprite(color), p.x - r, p.y - r, r * 2, r * 2);
}

function ring(ctx: CanvasRenderingContext2D, p: Pt, color: string, r: number, a: number, w: number): void {
	if (a <= 0.01 || r <= 0) return;
	ctx.globalAlpha = a > 1 ? 1 : a;
	ctx.strokeStyle = color;
	ctx.lineWidth = w;
	ctx.beginPath();
	ctx.arc(p.x, p.y, r, 0, TAU);
	ctx.stroke();
}

function dot(ctx: CanvasRenderingContext2D, p: Pt, color: string, r: number, a: number): void {
	if (a <= 0.01) return;
	ctx.globalAlpha = a > 1 ? 1 : a;
	ctx.fillStyle = color;
	ctx.beginPath();
	ctx.arc(p.x, p.y, r, 0, TAU);
	ctx.fill();
}

// --- curves ---

const A: Pt = { x: 0, y: 0 };
const B: Pt = { x: 0, y: 0 };
const C: Pt = { x: 0, y: 0 };
const H: Pt = { x: 0, y: 0 };
const Q0: Pt = { x: 0, y: 0 };

/** Control point for a jump between unlinked notes (a bowed arc); false for a straight link. */
function control(a: Pt, b: Pt, fx: Fx, out: Pt): boolean {
	if (fx.linked) return false;
	const side = fx.seed % 2 ? 1 : -1;
	out.x = (a.x + b.x) / 2 - (b.y - a.y) * 0.25 * side;
	out.y = (a.y + b.y) / 2 + (b.x - a.x) * 0.25 * side;
	return true;
}

function at(a: Pt, b: Pt, c: Pt | null, t: number, out: Pt): Pt {
	if (!c) {
		out.x = a.x + (b.x - a.x) * t;
		out.y = a.y + (b.y - a.y) * t;
	} else {
		const u = 1 - t;
		out.x = u * u * a.x + 2 * u * t * c.x + t * t * b.x;
		out.y = u * u * a.y + 2 * u * t * c.y + t * t * b.y;
	}
	return out;
}

function line(ctx: CanvasRenderingContext2D, a: Pt, b: Pt, c: Pt | null, color: string, alpha: number, width: number, dashed: boolean): void {
	if (alpha <= 0.01) return;
	ctx.globalAlpha = alpha > 1 ? 1 : alpha;
	ctx.strokeStyle = color;
	ctx.lineWidth = width;
	ctx.setLineDash(dashed ? DASH : SOLID);
	ctx.beginPath();
	ctx.moveTo(a.x, a.y);
	if (c) ctx.quadraticCurveTo(c.x, c.y, b.x, b.y);
	else ctx.lineTo(b.x, b.y);
	ctx.stroke();
	if (dashed) ctx.setLineDash(SOLID);
}

const MAX_STEPS = 32;
const TX = new Float64Array(MAX_STEPS + 1);
const TY = new Float64Array(MAX_STEPS + 1);

/** Filled ribbon along the curve from s0 to s1 whose width grows from 0 to `width`: a tail that tapers. */
function taper(ctx: CanvasRenderingContext2D, a: Pt, b: Pt, c: Pt | null, s0: number, s1: number, steps: number, width: number, color: string, alpha: number): void {
	if (alpha <= 0.01 || s1 - s0 <= 0.001) return;
	const n = Math.max(2, Math.min(MAX_STEPS, steps));
	for (let i = 0; i <= n; i++) {
		at(a, b, c, s0 + ((s1 - s0) * i) / n, Q0);
		TX[i] = Q0.x;
		TY[i] = Q0.y;
	}
	ctx.globalAlpha = alpha > 1 ? 1 : alpha;
	ctx.fillStyle = color;
	ctx.beginPath();
	for (let pass = 0; pass < 2; pass++) {
		for (let k = 0; k <= n; k++) {
			const i = pass ? n - k : k;
			const i0 = i > 0 ? i - 1 : 0;
			const i1 = i < n ? i + 1 : n;
			let dx = (TX[i1] as number) - (TX[i0] as number);
			let dy = (TY[i1] as number) - (TY[i0] as number);
			const len = Math.hypot(dx, dy) || 1;
			dx /= len;
			dy /= len;
			const hw = ((width * i) / n / 2) * (pass ? -1 : 1);
			const x = (TX[i] as number) - dy * hw;
			const y = (TY[i] as number) + dx * hw;
			if (pass === 0 && k === 0) ctx.moveTo(x, y);
			else ctx.lineTo(x, y);
		}
	}
	ctx.closePath();
	ctx.fill();
}

export function drawScene(ctx: CanvasRenderingContext2D, scene: Scene, project: Projector, now: number, o: DrawOpts): void {
	const { name, intensity, reducedMotion } = scene.opts;
	const caps = o.caps ?? HIGH;
	const u = o.unit;
	const k = Math.max(0.2, Math.min(1.5, intensity));
	ctx.lineCap = 'round';
	ctx.lineJoin = 'round';

	if (name === 'heat') {
		const cells = scene.heatCells();
		for (let i = 0; i < cells.length; i++) {
			const cell = cells[i] as HeatCell;
			const v = scene.heatAt(cell, now);
			if (v > 0.05 && project(cell.path, B)) glow(ctx, B, cell.color, (9 + 7 * v) * u * k, Math.min(0.85, 0.22 * v * k));
		}
	}

	if (name === 'constellation') {
		const fade = scene.setFadeMs;
		const lists = scene.setLists();
		for (let j = 0; j < lists.length; j++) {
			const set = lists[j] as SetPoint[];
			let prev = false;
			let prevA = 0;
			for (let i = 0; i < set.length; i++) {
				const sp = set[i];
				if (!sp) continue;
				const age = now - sp.t;
				const on = age < fade && project(sp.path, B);
				if (!on) {
					prev = false;
					continue;
				}
				const x = age / fade;
				const a = 1 - x * x;
				if (prev) line(ctx, A, B, null, sp.color, Math.min(prevA, a) * 0.5 * k, 1.1 * u, false);
				glow(ctx, B, sp.color, 7 * u * k, a * 0.35);
				dot(ctx, B, sp.color, 2.4 * u, a * 0.95);
				A.x = B.x;
				A.y = B.y;
				prev = true;
				prevA = a;
			}
		}
	}

	const pool = scene.pool;
	for (let i = 0; i < pool.length; i++) {
		const fx = pool[i];
		if (!fx || !fx.active) continue;
		const t = (now - fx.t0) / fx.dur;
		if (t < 0 || t > 1 || !project(fx.to, B)) continue;
		const hasA = !!fx.from && project(fx.from, A);
		const env = envelope(t);
		const sz = (fx.strong ? 1.3 : 1) * u * k;

		if (reducedMotion) {
			// No travel: a soft fade in and out at the destination.
			const soft = Math.sin(Math.PI * t);
			if (hasA) line(ctx, A, B, control(A, B, fx, C) ? C : null, fx.color, 0.35 * soft * k, 1.4 * u, !fx.linked);
			glow(ctx, B, fx.color, 15 * sz, 0.75 * soft);
			continue;
		}

		switch (name) {
			case 'comet': {
				if (hasA) {
					const c = control(A, B, fx, C) ? C : null;
					const travel = clamp01(t / 0.6);
					const h = easeInOut(travel);
					const tail = caps.tail;
					if (c) line(ctx, A, B, c, fx.color, 0.16 * env * k, 1 * u, true);
					const fly = clamp01(t / 0.06) * (travel < 1 ? 1 : clamp01(1 - (t - 0.6) / 0.15));
					taper(ctx, A, B, c, Math.max(0, h - tail), h, caps.trailSteps, 3.4 * u * k, fx.color, 0.5 * fly * k);
					taper(ctx, A, B, c, Math.max(0, h - tail * 0.45), h, caps.trailSteps, 1.6 * u * k, fx.color, 0.85 * fly * k);
					at(A, B, c, h, H);
					glow(ctx, H, fx.color, 10 * sz, 0.9 * fly);
					dot(ctx, H, fx.color, 2 * u, fly);
					if (travel >= 1) {
						const land = clamp01((t - 0.6) / 0.4);
						glow(ctx, B, fx.color, 16 * sz, 0.85 * (1 - land * land));
						ring(ctx, B, fx.color, (4 + 12 * easeOut(land)) * u, 0.6 * (1 - land), 1.2 * u);
					}
				} else {
					glow(ctx, B, fx.color, 16 * sz, 0.85 * env);
					ring(ctx, B, fx.color, (5 + 12 * easeOut(t)) * u, 0.6 * (1 - t), 1.3 * u);
				}
				break;
			}
			case 'synapse': {
				if (hasA) {
					const c = control(A, B, fx, C) ? C : null;
					line(ctx, A, B, c, fx.color, 0.08 * env * k, 4.5 * u, false);
					line(ctx, A, B, c, fx.color, 0.45 * env * k, 1.2 * u, !fx.linked);
					at(A, B, c, easeInOut(clamp01(t / 0.7)), H);
					glow(ctx, H, fx.color, 9 * sz, 0.95 * env);
					if (t < 0.35) glow(ctx, A, fx.color, 12 * sz, 0.6 * (1 - easeOut(t / 0.35)));
					if (t > 0.55) glow(ctx, B, fx.color, 15 * sz, 0.85 * Math.sin(Math.PI * clamp01((t - 0.55) / 0.45)));
				} else {
					glow(ctx, B, fx.color, 15 * sz, 0.85 * env);
				}
				break;
			}
			case 'ripple': {
				for (let r = 0; r < 3; r++) {
					const q = clamp01(t * 1.3 - r * 0.18);
					if (q <= 0 || q >= 1) continue;
					const e = easeOut(q);
					ring(ctx, B, fx.color, (4 + 24 * e) * sz, (1 - q) * (1 - q) * 0.85, (fx.strong ? 2 : 1.4) * u * (1 - 0.6 * e));
				}
				glow(ctx, B, fx.color, 8 * sz, 0.6 * env);
				dot(ctx, B, fx.color, 2.2 * u, env);
				break;
			}
			case 'constellation':
			case 'heat': {
				glow(ctx, B, fx.color, 12 * sz, 0.7 * env);
				break;
			}
			case 'minimal': {
				dot(ctx, B, fx.color, 2.6 * u, env);
				ring(ctx, B, fx.color, (3 + 9 * easeOut(t)) * u, 0.7 * (1 - t), 1 * u);
				break;
			}
		}
	}
	ctx.globalAlpha = 1;
}
