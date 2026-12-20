/** Canvas 2D renderers for the six effect styles. Coordinates are CSS pixels (caller sets the DPR transform). */
import { withAlpha } from '../colors';
import type { Fx, Scene } from './Scene';

export interface Pt {
	x: number;
	y: number;
}

export type Projector = (path: string) => Pt | null;

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));

function glow(ctx: CanvasRenderingContext2D, p: Pt, color: string, r: number, a: number): void {
	if (a <= 0.01 || r <= 0.5) return;
	const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
	g.addColorStop(0, withAlpha(color, a));
	g.addColorStop(0.4, withAlpha(color, a * 0.45));
	g.addColorStop(1, withAlpha(color, 0));
	ctx.fillStyle = g;
	ctx.beginPath();
	ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
	ctx.fill();
}

function ring(ctx: CanvasRenderingContext2D, p: Pt, color: string, r: number, a: number, w: number): void {
	if (a <= 0.01) return;
	ctx.strokeStyle = withAlpha(color, a);
	ctx.lineWidth = w;
	ctx.beginPath();
	ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
	ctx.stroke();
}

function dot(ctx: CanvasRenderingContext2D, p: Pt, color: string, r: number, a: number): void {
	if (a <= 0.01) return;
	ctx.fillStyle = withAlpha(color, a);
	ctx.beginPath();
	ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
	ctx.fill();
}

/** Point on the trail between a and b: straight when linked, a bowed arc for jumps. */
function control(a: Pt, b: Pt, fx: Fx): Pt | null {
	if (fx.linked) return null;
	const mx = (a.x + b.x) / 2;
	const my = (a.y + b.y) / 2;
	const dx = b.x - a.x;
	const dy = b.y - a.y;
	const side = fx.seed % 2 ? 1 : -1;
	return { x: mx - dy * 0.25 * side, y: my + dx * 0.25 * side };
}

function at(a: Pt, b: Pt, c: Pt | null, t: number): Pt {
	if (!c) return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
	const u = 1 - t;
	return { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y };
}

function trail(ctx: CanvasRenderingContext2D, a: Pt, b: Pt, c: Pt | null, color: string, alpha: number, width: number, dashed: boolean): void {
	if (alpha <= 0.01) return;
	ctx.strokeStyle = withAlpha(color, alpha);
	ctx.lineWidth = width;
	ctx.setLineDash(dashed ? [4, 5] : []);
	ctx.beginPath();
	ctx.moveTo(a.x, a.y);
	if (c) ctx.quadraticCurveTo(c.x, c.y, b.x, b.y);
	else ctx.lineTo(b.x, b.y);
	ctx.stroke();
	ctx.setLineDash([]);
}

export interface DrawOpts {
	/** Size multiplier: 1 for graph overlays, smaller for the mini map. */
	unit: number;
}

export function drawScene(ctx: CanvasRenderingContext2D, scene: Scene, project: Projector, now: number, o: DrawOpts): void {
	const { name, intensity, reducedMotion } = scene.opts;
	const u = o.unit;
	const k = Math.max(0.2, Math.min(1.5, intensity));
	ctx.lineCap = 'round';

	if (name === 'heat') {
		for (const [path, cell] of scene.heat) {
			const v = scene.heatAt(cell, now);
			if (v <= 0.05) continue;
			const p = project(path);
			if (p) glow(ctx, p, cell.color, (8 + 7 * v) * u * k, Math.min(0.9, 0.22 * v * k));
		}
	}

	if (name === 'constellation') {
		const fade = scene.setFadeMs;
		for (const set of scene.sets.values()) {
			const pts: { p: Pt; a: number; color: string }[] = [];
			for (const sp of set) {
				const p = project(sp.path);
				const age = now - sp.t;
				if (p && age < fade) pts.push({ p, a: 1 - age / fade, color: sp.color });
			}
			for (let i = 1; i < pts.length; i++) {
				const A = pts[i - 1];
				const B = pts[i];
				if (A && B) trail(ctx, A.p, B.p, null, B.color, Math.min(A.a, B.a) * 0.55 * k, 1.2 * u, false);
			}
			for (const q of pts) dot(ctx, q.p, q.color, 2.6 * u, q.a * 0.9);
		}
	}

	for (const fx of scene.pool) {
		if (!fx.active) continue;
		const t = (now - fx.t0) / fx.dur;
		if (t < 0 || t > 1) continue;
		const b = project(fx.to);
		if (!b) continue;
		const a = fx.from ? project(fx.from) : null;
		const fade = 1 - t;
		const sz = (fx.strong ? 1.35 : 1) * u * k;

		if (reducedMotion) {
			if (a) trail(ctx, a, b, control(a, b, fx), fx.color, 0.6 * fade * k, 1.6 * u, !fx.linked);
			glow(ctx, b, fx.color, 14 * sz, 0.7 * fade);
			continue;
		}

		switch (name) {
			case 'comet': {
				if (a) {
					const c = control(a, b, fx);
					const travel = clamp01(t / 0.6);
					const h = easeOut(travel);
					if (!fx.linked) trail(ctx, a, b, c, fx.color, 0.3 * fade * k, 1 * u, true);
					const steps = 10;
					const tail = 0.35;
					for (let i = 0; i < steps; i++) {
						const s0 = Math.max(0, h - tail + (tail * i) / steps);
						const s1 = Math.max(0, h - tail + (tail * (i + 1)) / steps);
						if (s1 <= s0) continue;
						const p0 = at(a, b, c, s0);
						const p1 = at(a, b, c, s1);
						trail(ctx, p0, p1, null, fx.color, ((i + 1) / steps) * 0.9 * fade * k, (1 + (2 * (i + 1)) / steps) * u, false);
					}
					const head = at(a, b, c, h);
					glow(ctx, head, fx.color, 9 * sz, 0.9 * fade);
					dot(ctx, head, fx.color, 2.2 * u, fade);
					if (travel >= 1) glow(ctx, b, fx.color, 16 * sz, 0.8 * clamp01((1 - t) / 0.4));
				} else {
					glow(ctx, b, fx.color, 16 * sz, 0.8 * fade);
					ring(ctx, b, fx.color, (5 + 12 * easeOut(t)) * u, 0.7 * fade, 1.4 * u);
				}
				break;
			}
			case 'synapse': {
				if (a) {
					const c = control(a, b, fx);
					trail(ctx, a, b, c, fx.color, 0.18 * fade * k, 5 * u, !fx.linked);
					trail(ctx, a, b, c, fx.color, 0.55 * fade * k, 1.4 * u, !fx.linked);
					const pulse = at(a, b, c, easeInOut(clamp01(t / 0.7)));
					glow(ctx, pulse, fx.color, 8 * sz, 0.95 * fade);
					if (t < 0.35) glow(ctx, a, fx.color, 12 * sz, 0.7 * (1 - t / 0.35));
					if (t > 0.6) glow(ctx, b, fx.color, 15 * sz, 0.85 * clamp01((1 - t) / 0.4));
				} else {
					glow(ctx, b, fx.color, 15 * sz, 0.85 * fade);
				}
				break;
			}
			case 'ripple': {
				for (let i = 0; i < 3; i++) {
					const q = clamp01(t * 1.4 - i * 0.2);
					if (q <= 0 || q >= 1) continue;
					ring(ctx, b, fx.color, (4 + 26 * q) * sz, (1 - q) * 0.8, (fx.strong ? 2 : 1.3) * u);
				}
				dot(ctx, b, fx.color, 2.5 * u, fade);
				break;
			}
			case 'constellation':
			case 'heat': {
				glow(ctx, b, fx.color, 12 * sz, 0.7 * fade);
				break;
			}
			case 'minimal': {
				dot(ctx, b, fx.color, 3 * u, fade);
				ring(ctx, b, fx.color, (3 + 8 * t) * u, 0.8 * fade, 1 * u);
				break;
			}
		}
	}
}
