/**
 * Canvas 2D renderers for the effect styles, the provider trails and the operation marks. Coordinates are CSS pixels (caller sets the DPR transform).
 * Hot path rules: no allocations per frame (scratch points, constant dash arrays, cached glow sprites),
 * no shadowBlur or ctx.filter; alpha goes through globalAlpha so colour strings are reused as-is.
 */
import { withAlpha } from '../colors';
import { capsFor, type QualityCaps } from './quality';
import type { Family } from '../families';
import { CUT_MS, FULL_PER_LANE, isCut, type Fx, type HeatCell, type Scene, type SetPoint } from './Scene';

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

/**
 * Control point of the way from a to b. Unlinked notes: a bowed arc. Linked notes: straight, unless another
 * agent already takes that place (slot > 0), then a slight bow so the two never lie on top of each other.
 */
function control(a: Pt, b: Pt, linked: boolean, seed: number, slot: number, out: Pt): boolean {
	if (linked && !slot) return false;
	const bend = (linked ? 0.07 + 0.04 * slot : 0.25) * (seed % 2 ? 1 : -1);
	out.x = (a.x + b.x) / 2 - (b.y - a.y) * bend;
	out.y = (a.y + b.y) / 2 + (b.x - a.x) * bend;
	return true;
}

/** Places around a note: the note itself, then six spots beside it, opposite ones first. */
const SLOT_X = [0, 0, 0, 0.87, -0.87, 0.87, -0.87];
const SLOT_Y = [0, -1, 1, -0.5, 0.5, 0.5, -0.5];
const SLOT_R = 18;

function shift(p: Pt, slot: number, u: number): void {
	if (!slot) return;
	p.x += (SLOT_X[slot] ?? 0) * SLOT_R * u;
	p.y += (SLOT_Y[slot] ?? 0) * SLOT_R * u;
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

/** Two thin strands winding around the path (OpenAI family). */
function helix(ctx: CanvasRenderingContext2D, a: Pt, b: Pt, c: Pt | null, s0: number, s1: number, steps: number, amp: number, width: number, color: string, alpha: number): void {
	if (alpha <= 0.01 || s1 - s0 <= 0.001) return;
	const n = Math.min(MAX_STEPS, steps * 2);
	const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
	const nx = -(b.y - a.y) / len;
	const ny = (b.x - a.x) / len;
	ctx.globalAlpha = alpha > 1 ? 1 : alpha;
	ctx.strokeStyle = color;
	ctx.lineWidth = width;
	ctx.beginPath();
	for (let side = -1; side <= 1; side += 2) {
		for (let i = 0; i <= n; i++) {
			const s = s0 + ((s1 - s0) * i) / n;
			at(a, b, c, s, Q0);
			const w = side * amp * (0.35 + (0.65 * i) / n) * Math.sin((s * len) / 7);
			if (i) ctx.lineTo(Q0.x + nx * w, Q0.y + ny * w);
			else ctx.moveTo(Q0.x + nx * w, Q0.y + ny * w);
		}
	}
	ctx.stroke();
}

// --- provider heads: one small pre-rendered shape per family and colour ---

const GLYPH_PX = 48;
const glyphs = new Map<string, HTMLCanvasElement>();

function star(g: CanvasRenderingContext2D, r: number, points: number, inner: number): void {
	g.beginPath();
	for (let i = 0; i < points * 2; i++) {
		const a = (Math.PI * i) / points - Math.PI / 2;
		const q = i % 2 ? r * inner : r;
		if (i) g.lineTo(Math.cos(a) * q, Math.sin(a) * q);
		else g.moveTo(Math.cos(a) * q, Math.sin(a) * q);
	}
	g.closePath();
}

/** Head shape of a family, centred on the origin with radius r. Also used for the legend in the settings. */
export function familyShape(g: CanvasRenderingContext2D, family: Family, r: number): void {
	switch (family) {
		case 'claude': // sunburst
			g.lineWidth = r * 0.26;
			g.beginPath();
			for (let i = 0; i < 8; i++) {
				const a = (Math.PI * i) / 4 + 0.2;
				g.moveTo(0, 0);
				g.lineTo(Math.cos(a) * r * 0.88, Math.sin(a) * r * 0.88);
			}
			g.stroke();
			break;
		case 'openai': // hexagon ring
			g.lineWidth = r * 0.28;
			g.beginPath();
			for (let i = 0; i < 6; i++) {
				const a = (Math.PI * i) / 3 - Math.PI / 2;
				g.lineTo(Math.cos(a) * r * 0.78, Math.sin(a) * r * 0.78);
			}
			g.closePath();
			g.stroke();
			break;
		case 'google': // four-point spark
			star(g, r * 0.98, 4, 0.34);
			g.fill();
			break;
		case 'local': // chip
			g.lineWidth = r * 0.24;
			g.strokeRect(-r * 0.66, -r * 0.66, r * 1.32, r * 1.32);
			g.fillRect(-r * 0.26, -r * 0.26, r * 0.52, r * 0.52);
			break;
		case 'other': // diamond
			star(g, r * 0.92, 2, 0.72);
			g.fill();
			break;
		case 'human':
			g.beginPath();
			g.arc(0, 0, r * 0.62, 0, TAU);
			g.fill();
			break;
	}
}

function glyph(family: Family, color: string): HTMLCanvasElement {
	const key = family + color;
	let c = glyphs.get(key);
	if (c) return c;
	if (glyphs.size >= SPRITE_MAX * 2) glyphs.clear();
	c = createEl('canvas');
	c.width = GLYPH_PX;
	c.height = GLYPH_PX;
	const g = c.getContext('2d');
	if (g) {
		g.translate(GLYPH_PX / 2, GLYPH_PX / 2);
		g.lineCap = 'round';
		g.lineJoin = 'round';
		g.strokeStyle = color;
		g.fillStyle = color;
		familyShape(g, family, GLYPH_PX / 2 - 1);
	}
	glyphs.set(key, c);
	return c;
}

function stamp(ctx: CanvasRenderingContext2D, img: HTMLCanvasElement, p: Pt, r: number, a: number): void {
	if (a <= 0.01) return;
	ctx.globalAlpha = a > 1 ? 1 : a;
	ctx.drawImage(img, p.x - r, p.y - r, r * 2, r * 2);
}

/** The trail behind a moving head; each family has its own. */
function trail(ctx: CanvasRenderingContext2D, fx: Fx, c: Pt | null, h: number, caps: QualityCaps, u: number, k: number, a: number): void {
	const s0 = Math.max(0, h - caps.tail);
	const n = caps.trailSteps;
	if (!caps.detail || fx.family === 'claude' || fx.family === 'other' || fx.family === 'human') {
		const thin = caps.detail && fx.family !== 'claude' ? 0.6 : 1;
		taper(ctx, A, B, c, s0, h, n, 3.6 * thin * u * k, fx.color, 0.5 * a * k);
		taper(ctx, A, B, c, Math.max(0, h - caps.tail * 0.45), h, n, 1.6 * u * k, fx.color, 0.85 * a * k);
		return;
	}
	if (fx.family === 'openai') {
		helix(ctx, A, B, c, s0, h, n, 3 * u, 1.3 * u, fx.color, 0.8 * a * k);
		return;
	}
	if (fx.family === 'google') {
		taper(ctx, A, B, c, s0, h, n, 1.8 * u * k, fx.color, 0.55 * a * k);
		const g = glyph('google', fx.color);
		for (let i = 1; i <= 4; i++) {
			const s = h - caps.tail * 0.22 * i;
			if (s <= 0) break;
			stamp(ctx, g, at(A, B, c, s, Q0), (4.4 - 0.7 * i) * u, a * (0.95 - 0.18 * i));
		}
		return;
	}
	// local: square blocks, like bits on a wire
	ctx.fillStyle = fx.color;
	for (let i = 1; i <= 6; i++) {
		const s = h - caps.tail * 0.16 * i;
		if (s <= 0) break;
		at(A, B, c, s, Q0);
		const q = (3.8 - 0.4 * i) * u;
		ctx.globalAlpha = Math.min(1, a * (1 - 0.14 * i));
		ctx.fillRect(Q0.x - q / 2, Q0.y - q / 2, q, q);
	}
}

/**
 * What the agent does to the note, told by shape and direction, not colour alone:
 * reading opens outward (thin ring), writing closes inward onto a solid core, searching sweeps like a radar.
 * q runs 0..1 over the mark.
 */
function mark(ctx: CanvasRenderingContext2D, p: Pt, op: string, color: string, q: number, u: number, a: number): void {
	const e = easeOut(q);
	const out = a * (1 - q * q);
	switch (op) {
		case 'read':
			ring(ctx, p, color, (4 + 12 * e) * u, 0.8 * out, 1.3 * u);
			ring(ctx, p, color, 3.4 * u, 0.9 * out, 1.3 * u);
			return;
		case 'search': {
			const r = 14 * u;
			const turn = q * TAU * 1.25;
			ctx.setLineDash(DASH);
			ring(ctx, p, color, r, 0.7 * out, 1.2 * u);
			ctx.setLineDash(SOLID);
			ctx.globalAlpha = Math.min(1, 0.3 * out);
			ctx.fillStyle = color;
			ctx.beginPath();
			ctx.moveTo(p.x, p.y);
			ctx.arc(p.x, p.y, r, turn, turn + 1.1);
			ctx.fill();
			dot(ctx, p, color, 1.8 * u, out);
			return;
		}
		case 'delete': {
			ring(ctx, p, color, (17 - 7 * e) * u, 0.7 * out, 1.4 * u);
			const r = 7 * u;
			ctx.globalAlpha = Math.min(1, out);
			ctx.strokeStyle = color;
			ctx.lineWidth = 2 * u;
			ctx.beginPath();
			ctx.moveTo(p.x - r, p.y - r);
			ctx.lineTo(p.x + r, p.y + r);
			ctx.moveTo(p.x + r, p.y - r);
			ctx.lineTo(p.x - r, p.y + r);
			ctx.stroke();
			return;
		}
		default: {
			// write, create, rename: ink lands and stays for a moment
			ring(ctx, p, color, (16 - 8.5 * e) * u, 0.95 * out, 2.4 * u);
			dot(ctx, p, color, (2.4 + 2 * e) * u, out);
			if (op !== 'create') return;
			const r0 = (10 + 2 * e) * u;
			const r1 = r0 + 4 * u;
			ctx.globalAlpha = Math.min(1, out);
			ctx.beginPath();
			ctx.moveTo(p.x - r1, p.y);
			ctx.lineTo(p.x - r0, p.y);
			ctx.moveTo(p.x + r0, p.y);
			ctx.lineTo(p.x + r1, p.y);
			ctx.moveTo(p.x, p.y - r1);
			ctx.lineTo(p.x, p.y - r0);
			ctx.moveTo(p.x, p.y + r0);
			ctx.lineTo(p.x, p.y + r1);
			ctx.stroke();
		}
	}
}

/** The last steps of each agent as a line that fades with age; the newest step grows with the flying head. */
function paths(ctx: CanvasRenderingContext2D, scene: Scene, project: Projector, now: number, u: number, k: number): void {
	const fade = scene.trailMs;
	const fly = scene.opts.reducedMotion ? 1 : scene.opts.durationMs * 0.6;
	const lists = scene.setLists();
	for (let j = 0; j < lists.length; j++) {
		const set = lists[j] as SetPoint[];
		for (let i = 1; i < set.length; i++) {
			const sp = set[i] as SetPoint;
			const from = set[i - 1] as SetPoint;
			const age = now - sp.t;
			if (!sp.joined || age < 0 || age >= fade || !project(from.path, A) || !project(sp.path, B)) continue;
			shift(B, sp.slot, u);
			const c = control(A, B, sp.linked, sp.seed, sp.slot, C) ? C : null;
			const h = easeInOut(clamp01(age / fly));
			const x = age / fade;
			const a = 0.42 * k * (1 - x) * (1 - x);
			if (h < 1) {
				// First part of the curve only (de Casteljau split at h).
				at(A, B, c, h, H);
				if (c) {
					C.x = A.x + (C.x - A.x) * h;
					C.y = A.y + (C.y - A.y) * h;
				}
				line(ctx, A, H, c, sp.color, a, 1.3 * u, !sp.linked);
			} else line(ctx, A, B, c, sp.color, a, 1.3 * u, !sp.linked);
		}
	}
}

/** Four corner brackets of a square with half side r, turned by `turn`. */
function brackets(ctx: CanvasRenderingContext2D, p: Pt, color: string, r: number, turn: number, a: number, w: number): void {
	if (a <= 0.01) return;
	const c = Math.cos(turn);
	const s = Math.sin(turn);
	const arm = r * 0.42;
	ctx.globalAlpha = a > 1 ? 1 : a;
	ctx.strokeStyle = color;
	ctx.lineWidth = w;
	ctx.beginPath();
	for (let q = 0; q < 4; q++) {
		const x = q === 0 || q === 3 ? r : -r;
		const y = q < 2 ? r : -r;
		const ax = x - Math.sign(x) * arm;
		const by = y - Math.sign(y) * arm;
		ctx.moveTo(p.x + ax * c - y * s, p.y + ax * s + y * c);
		ctx.lineTo(p.x + x * c - y * s, p.y + x * s + y * c);
		ctx.lineTo(p.x + x * c - by * s, p.y + x * s + by * c);
	}
	ctx.stroke();
}

/** The part of the way between s0 and s1 as one even line. */
function part(ctx: CanvasRenderingContext2D, a: Pt, b: Pt, c: Pt | null, s0: number, s1: number, color: string, alpha: number, width: number): void {
	if (alpha <= 0.01 || s1 <= s0) return;
	const n = c ? 14 : 1;
	ctx.globalAlpha = alpha > 1 ? 1 : alpha;
	ctx.strokeStyle = color;
	ctx.lineWidth = width;
	ctx.beginPath();
	for (let i = 0; i <= n; i++) {
		at(a, b, c, s0 + ((s1 - s0) * i) / n, Q0);
		if (i) ctx.lineTo(Q0.x, Q0.y);
		else ctx.moveTo(Q0.x, Q0.y);
	}
	ctx.stroke();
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

	if (scene.showsTrail) paths(ctx, scene, project, now, u, k);

	const pool = scene.pool;
	for (let i = 0; i < pool.length; i++) {
		const fx = pool[i];
		if (!fx) continue;
		const cut = !fx.active && isCut(fx, now);
		if (!fx.active && !cut) continue;
		const t = clamp01((now - fx.t0) / fx.dur);
		if (t >= 1 || now - fx.t0 < -1000 || !project(fx.to, B)) continue;
		shift(B, fx.slot, u);
		// Evicted by a newer agent: fade out over a moment. Everything below multiplies by f.
		const f = cut ? 1 - (now - fx.cut) / CUT_MS : 1;
		if (fx.minor || fx.behind >= FULL_PER_LANE) {
			// One shape each: closing ring = writing, opening ring = the rest.
			ring(ctx, B, fx.color, (fx.strong ? 11 - 6 * t : 4 + 6 * t) * u, 0.8 * k * f * (1 - t * t), (fx.strong ? 2.2 : 1.2) * u);
			continue;
		}
		const hasA = !!fx.from && project(fx.from, A);
		const c = hasA && control(A, B, fx.linked, fx.seed, fx.slot, C) ? C : null;
		const env = envelope(t) * f;
		const sz = (fx.strong ? 1.3 : 1) * u * k;

		if (reducedMotion) {
			// No travel: a soft fade in and out at the destination, with the same marks standing still.
			const soft = Math.sin(Math.PI * t) * f;
			if (hasA && !scene.showsTrail) line(ctx, A, B, c, fx.color, 0.35 * soft * k, 1.4 * u, !fx.linked);
			glow(ctx, B, fx.color, 14 * sz, 0.6 * soft);
			mark(ctx, B, fx.op, fx.color, 0.5, u, soft);
			continue;
		}

		switch (name) {
			case 'comet': {
				// Without a start point the mark opens at once.
				const land = hasA ? clamp01((t - 0.55) / 0.45) : t;
				if (hasA) {
					const travel = clamp01(t / 0.6);
					const h = easeInOut(travel);
					const fly = clamp01(t / 0.06) * (travel < 1 ? 1 : clamp01(1 - (t - 0.6) / 0.15)) * f;
					trail(ctx, fx, c, h, caps, u, k, fly);
					at(A, B, c, h, H);
					glow(ctx, H, fx.color, 11 * sz, 0.75 * fly);
					stamp(ctx, glyph(fx.family, fx.color), H, 6.2 * u, fly);
				}
				if (land > 0) {
					glow(ctx, B, fx.color, 15 * sz, 0.6 * (1 - land * land) * f);
					mark(ctx, B, fx.op, fx.color, land, u, f);
				}
				break;
			}
			case 'synapse': {
				if (hasA) {
					line(ctx, A, B, c, fx.color, 0.08 * env * k, 4.5 * u, false);
					line(ctx, A, B, c, fx.color, 0.45 * env * k, 1.2 * u, !fx.linked);
					at(A, B, c, easeInOut(clamp01(t / 0.7)), H);
					glow(ctx, H, fx.color, 9 * sz, 0.8 * env);
					stamp(ctx, glyph(fx.family, fx.color), H, 5 * u, env);
					if (t < 0.35) glow(ctx, A, fx.color, 12 * sz, 0.6 * (1 - easeOut(t / 0.35)) * f);
				}
				const land = hasA ? clamp01((t - 0.55) / 0.45) : t;
				if (land > 0) {
					glow(ctx, B, fx.color, 14 * sz, 0.7 * Math.sin(Math.PI * land) * f);
					mark(ctx, B, fx.op, fx.color, land, u, f);
				}
				break;
			}
			case 'ripple': {
				// Reading ripples outward, writing inward.
				for (let r = 0; r < 3; r++) {
					const q = clamp01(t * 1.3 - r * 0.18);
					if (q <= 0 || q >= 1) continue;
					const e = easeOut(q);
					ring(ctx, B, fx.color, (4 + 24 * (fx.strong ? 1 - e : e)) * u * k, (1 - q) * (1 - q) * 0.85 * f, (fx.strong ? 2 : 1.4) * u * (1 - 0.6 * e));
				}
				glow(ctx, B, fx.color, 8 * sz, 0.5 * env);
				if (fx.op === 'read') dot(ctx, B, fx.color, 2.2 * u, env);
				else mark(ctx, B, fx.op, fx.color, t, 0.8 * u, f);
				break;
			}
			case 'constellation':
			case 'heat': {
				glow(ctx, B, fx.color, 12 * sz, 0.55 * env);
				mark(ctx, B, fx.op, fx.color, t, 0.85 * u, f);
				break;
			}
			case 'target': {
				// brackets close in, snap, hold and let go
				const snap = easeOut(clamp01(t / 0.34));
				const go = clamp01((t - 0.7) / 0.3);
				const a = clamp01(t / 0.08) * (1 - go) * f;
				if (hasA) line(ctx, A, B, c, fx.color, 0.22 * a * k, 1 * u, true);
				brackets(ctx, B, fx.color, (30 - 18 * snap + 4 * go) * u * k, (1 - snap) * 0.8, a, 1.6 * u);
				if (t > 0.3) glow(ctx, B, fx.color, 14 * sz, 0.6 * a * (1 - clamp01((t - 0.3) / 0.5)));
				if (t > 0.26) mark(ctx, B, fx.op, fx.color, clamp01((t - 0.26) / 0.74), 0.7 * u, f);
				break;
			}
			case 'beam': {
				// the way charges up from the last note, holds as a bright line, then drains into the new one
				const land = hasA ? clamp01((t - 0.3) / 0.7) : t;
				if (hasA) {
					const head = easeOut(clamp01(t / 0.32));
					const tail = Math.pow(clamp01((t - 0.55) / 0.45), 1.6);
					const flicker = 0.9 + 0.1 * Math.sin(now / 30);
					part(ctx, A, B, c, tail, head, fx.color, 0.16 * k * f * flicker, 8 * u);
					part(ctx, A, B, c, tail, head, fx.color, 0.4 * k * f * flicker, 3.4 * u);
					part(ctx, A, B, c, tail, head, '#ffffff', 0.7 * k * f * flicker, 1.1 * u);
					glow(ctx, at(A, B, c, head, H), fx.color, 13 * sz, 0.9 * (1 - tail) * f);
				}
				if (land > 0) {
					glow(ctx, B, fx.color, 17 * sz, 0.7 * Math.sin(Math.PI * land) * f);
					mark(ctx, B, fx.op, fx.color, land, u, f);
				}
				break;
			}
			case 'spark': {
				// reading throws sparks out, writing pulls them in
				const q = fx.strong ? 1 - easeOut(clamp01(t / 0.7)) : easeOut(t);
				const a = clamp01(t / 0.06) * (1 - t) * f;
				for (let i = 0; i < 14; i++) {
					const turn = i * 2.399963 + fx.seed;
					const reach = (5 + 25 * q * (0.55 + 0.45 * Math.abs(Math.sin(i * 7.3 + fx.seed)))) * u * k;
					const dx = Math.cos(turn);
					const dy = Math.sin(turn);
					const len = (2 + 5 * (1 - t)) * u;
					ctx.globalAlpha = Math.min(1, a);
					ctx.strokeStyle = fx.color;
					ctx.lineWidth = 1.6 * u;
					ctx.beginPath();
					ctx.moveTo(B.x + dx * reach, B.y + dy * reach);
					ctx.lineTo(B.x + dx * (reach + len), B.y + dy * (reach + len));
					ctx.stroke();
				}
				glow(ctx, B, fx.color, 13 * sz, (fx.strong ? clamp01((t - 0.45) / 0.2) * (1 - t) * 1.6 : Math.pow(1 - t, 3)) * f);
				if (fx.strong) dot(ctx, B, fx.color, 3 * u, clamp01((t - 0.5) / 0.15) * (1 - t) * 2 * f);
				break;
			}
			case 'orbit': {
				// small moons on two tilted tracks
				const a = clamp01(t / 0.08) * (1 - t * t * t) * f;
				const reach = (fx.strong ? 19 - 9 * easeOut(t) : 11 + 6 * easeOut(t)) * u * k;
				glow(ctx, B, fx.color, 11 * sz, 0.45 * a);
				for (let m = 0; m < 3; m++) {
					const tilt = (m * Math.PI) / 3 + 0.4;
					for (let i = 0; i < 7; i++) {
						const w = ((now - fx.t0) / 1000) * (4.2 + 0.6 * m) - i * 0.16 + m * 2.1;
						const x = Math.cos(w) * reach;
						const y = Math.sin(w) * reach * 0.38;
						H.x = B.x + x * Math.cos(tilt) - y * Math.sin(tilt);
						H.y = B.y + x * Math.sin(tilt) + y * Math.cos(tilt);
						dot(ctx, H, fx.color, (2.1 - 0.24 * i) * u, a * (1 - i / 7));
					}
				}
				dot(ctx, B, fx.color, (fx.strong ? 3 : 2) * u, a);
				break;
			}
			case 'minimal': {
				mark(ctx, B, fx.op, fx.color, t, 0.8 * u, f);
				break;
			}
		}
	}
	ctx.globalAlpha = 1;
}
