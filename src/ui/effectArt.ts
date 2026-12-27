import type { EffectId } from '../effects/registry';

type G = CanvasRenderingContext2D;
type P = [number, number];
const TAU = Math.PI * 2;
const ease = (t: number) => t * t * (3 - 2 * t);
const clamp = (t: number) => Math.min(Math.max(t, 0), 1);
const mix = (a: P, b: P, t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** One moment (0..1) of an effect as a small picture: what it does, and in what surroundings. */
export function drawEffect(g: G, id: EffectId, w: number, h: number, t: number, color: string, faint: string): void {
	g.clearRect(0, 0, w, h);
	g.lineCap = 'round';
	g.lineJoin = 'round';
	const A: P = [w * 0.2, h * 0.62];
	const B: P = [w * 0.78, h * 0.42];
	const fade = 1 - clamp((t - 0.8) / 0.2);
	const land = clamp((t - 0.5) / 0.35);
	const go = ease(clamp(t / 0.5));
	const line = (pts: P[], a: number, wide = 1, c = color): void => {
		g.globalAlpha = a;
		g.strokeStyle = c;
		g.lineWidth = wide;
		g.beginPath();
		pts.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p)));
		g.stroke();
	};
	const dot = (p: P, r: number, a: number, c = color): void => {
		g.globalAlpha = a;
		g.fillStyle = c;
		g.beginPath();
		g.arc(p[0], p[1], Math.max(r, 0.1), 0, TAU);
		g.fill();
	};
	const ring = (p: P, r: number, a: number, c = color, sy = 1): void => {
		g.globalAlpha = a;
		g.strokeStyle = c;
		g.lineWidth = 1.4;
		g.beginPath();
		g.ellipse(p[0], p[1], Math.max(r, 0.1), Math.max(r * sy, 0.1), 0, 0, TAU);
		g.stroke();
	};
	const head = (p: P, r = 3.4): void => {
		dot(p, r * 1.9, 0.3 * fade);
		dot(p, r, fade);
		dot(p, r * 0.42, fade, '#ffffff');
	};
	const curve = (at: (u: number) => P, u0 = 0, u1 = 1, n = 28): P[] => Array.from({ length: n + 1 }, (_, i) => at(u0 + ((u1 - u0) * i) / n));
	const bow = (u: number): P => [A[0] + (B[0] - A[0]) * u, A[1] + (B[1] - A[1]) * u - Math.sin(Math.PI * u) * h * 0.22];
	const notes = (...p: P[]): void => p.forEach((q) => dot(q, 2.6, 0.9, faint));
	const arrive = (p = B): void => {
		if (land > 0) ring(p, 3 + 11 * land, (1 - land) * 0.9);
	};

	switch (id) {
		case 'comet':
			line(curve(bow), 0.35, 1, faint);
			line(curve(bow, Math.max(go - 0.35, 0), go), 0.8 * fade, 2);
			notes(A, B);
			head(bow(go));
			arrive();
			break;
		case 'beam':
			notes(A, B);
			line(curve(bow, clamp((t - 0.55) / 0.35), ease(clamp(t / 0.32))), 0.95, 2.6);
			arrive();
			break;
		case 'target': {
			const p: P = [w / 2, h / 2];
			const s = 19 - 9 * ease(clamp(t / 0.35));
			notes(p);
			for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) line([[p[0] + x * s, p[1] + y * s * 0.45], [p[0] + x * s, p[1] + y * s], [p[0] + x * s * 0.45, p[1] + y * s]], fade, 1.8);
			dot(p, 3 + 2 * Math.sin(Math.PI * clamp((t - 0.35) / 0.3)), fade);
			break;
		}
		case 'orbit': {
			const p: P = [w / 2, h / 2];
			notes(p);
			dot(p, 3, 0.8);
			for (let k = 0; k < 3; k++) {
				const a = t * TAU + k * 2.1;
				const c = Math.cos(k * 1.05);
				ring(p, 15, 0.14, color, 0.35 + 0.3 * k);
				dot([p[0] + Math.cos(a) * 15, p[1] + Math.sin(a) * 15 * (0.35 + 0.3 * k) * (c < 0 ? -1 : 1)], 2.2, 1);
			}
			break;
		}
		case 'spark': {
			const p: P = [w / 2, h / 2];
			dot(p, 4 * (1 - t), 1);
			for (let k = 0; k < 12; k++) {
				const a = k * 2.4;
				const r = 4 + 19 * (1 - (1 - t) ** 2) * (0.6 + 0.4 * Math.abs(Math.sin(k * 7)));
				dot([p[0] + Math.cos(a) * r, p[1] + Math.sin(a) * r * 0.8], 1.8 * (1 - t * 0.5), 1 - t);
			}
			notes(p);
			break;
		}
		case 'synapse':
			line(curve(bow), 0.25 + 0.75 * Math.max(0, 1 - Math.abs(t - 0.45) * 5), 1 + 2 * Math.max(0, 1 - Math.abs(t - 0.45) * 5));
			notes(A, B);
			head(bow(go), 2.6);
			arrive();
			break;
		case 'ripple':
			notes([w / 2, h / 2]);
			for (const d of [0, 0.22, 0.44]) if (t > d) ring([w / 2, h / 2], 3 + 22 * (t - d), 1 - clamp((t - d) / 0.7));
			break;
		case 'constellation': {
			const pts: P[] = [[w * 0.14, h * 0.6], [w * 0.34, h * 0.28], [w * 0.55, h * 0.66], [w * 0.74, h * 0.3], [w * 0.88, h * 0.6]];
			const n = Math.min(Math.floor(t * 6), 4);
			line(pts.slice(0, n + 1), 0.7 * fade, 1.3);
			notes(...pts);
			dot(pts[n]!, 3.6, fade);
			break;
		}
		case 'heat':
			for (let r = 5; r > 0; r--) dot([w / 2, h / 2], r * 4.6 * (0.7 + 0.3 * Math.sin(t * TAU)), 0.16);
			notes([w / 2, h / 2]);
			break;
		case 'minimal':
			notes([w / 2, h / 2]);
			dot([w / 2, h / 2], 6, 0.85 * (1 - t));
			break;
		case 'relay': {
			for (const y of [-0.3, 0, 0.3]) line([B, [w * 0.95, B[1] + y * h]], 0.4, 1, faint);
			line(curve(bow), 0.4, 1, faint);
			for (let k = 1; k <= 5; k++) {
				const age = go * 5 - k + land * 3;
				if (age >= 0) ring(bow(k / 5), 2 + age * 1.8, clamp(1 - age / 3));
			}
			head(bow(Math.floor(go * 5) / 5));
			arrive();
			break;
		}
		case 'current': {
			const body = (u: number): P => [w * (0.06 + 0.88 * u), h * (0.6 + 0.09 * Math.sin(u * 7))];
			for (const d of [-3, 0, 3]) line(curve(body).map(([x, y]) => [x, y + d]), 0.35, 1, faint);
			line([body(0.55), [w * 0.68, h * 0.2]], 0.35 + 0.65 * land * fade, 1 + land);
			for (let k = 0; k < 9; k++) {
				const [x, y] = body(clamp(go * 0.62 - k * 0.028));
				if (land < 1) dot([x, y + Math.sin(k * 2.4 + t * 9) * 3], k ? 1.6 : 3, (1 - k / 11) * (1 - land));
			}
			break;
		}
		case 'charge': {
			const p: P = [w / 2, h * 0.92];
			for (const r of [h * 0.42, h * 0.72]) line(curve((u) => [p[0] + Math.cos(-Math.PI * (0.12 + 0.76 * u)) * r, p[1] + Math.sin(-Math.PI * (0.12 + 0.76 * u)) * r]), 0.4, 1, faint);
			line([p, [p[0], p[1] - h * 0.72 * go]], 1 - land, 2);
			const arc = (u0: number, u1: number) => line(curve((u) => [p[0] + Math.cos(-Math.PI * u) * h * 0.72, p[1] + Math.sin(-Math.PI * u) * h * 0.72], u0, u1), land > 0 ? fade : 0, 3);
			arc(0.12, 0.12 + 0.38 * ease(land));
			arc(0.88 - 0.38 * ease(land), 0.88);
			dot(p, 3, 0.9, faint);
			break;
		}
		case 'sweep': {
			const p: P = [w / 2, h / 2];
			ring(p, h * 0.42, 0.45, faint);
			const a = -0.7 - 2.2 * (1 - ease(clamp(t / 0.45)));
			for (let k = 0; k < 6; k++) line([p, [p[0] + Math.cos(a - k * 0.07) * h * 0.36, p[1] + Math.sin(a - k * 0.07) * h * 0.36]], fade * (1 - k / 6), 1.6);
			const q: P = [p[0] + Math.cos(-0.7) * h * 0.36, p[1] + Math.sin(-0.7) * h * 0.36];
			notes(q);
			if (t > 0.4) ring(q, 5, fade);
			break;
		}
		case 'drop': {
			const p: P = [w / 2, h * 0.66];
			for (let y = 0; y < 3; y++) for (let x = 0; x < 11; x++) dot([w * (0.08 + x * 0.084), h * (0.54 + y * 0.14) + Math.sin(x + t * TAU) * 1.4], 0.9, 0.6, faint);
			if (t < 0.25) head([p[0], p[1] - h * 0.6 * (1 - (t / 0.25) ** 2)], 2.6);
			for (const d of [0.22, 0.36, 0.5]) if (t > d) ring(p, 3 + 34 * (t - d), 1 - clamp((t - d) / 0.5), color, 0.34);
			break;
		}
		case 'veil': {
			const hem = (u: number): P => [w * (0.1 + 0.8 * u), h * (0.2 + 0.09 * Math.sin(u * 7))];
			for (let k = 0; k <= 16; k++) line([hem(k / 16), [hem(k / 16)[0], h * 0.86]], 0.25, 1, faint);
			line(curve(hem, clamp(t * 1.4 - 0.35), clamp(t * 1.4)), fade, 2.4);
			for (let k = 0; k < 9; k++) {
				const d = (t * 1.6 + k * 0.618) % 1;
				dot([w * (0.14 + ((k * 0.618) % 1) * 0.72), h * (0.22 + 0.6 * d)], 1.5, Math.sin(Math.PI * d));
			}
			break;
		}
		case 'pollen': {
			const p: P = [w / 2, h * 0.88];
			const side = (s: number) => (u: number): P => [p[0] + s * Math.sin(Math.PI * u) * h * 0.24, p[1] - u * h * 0.72];
			for (const s of [-1, 1]) {
				line(curve(side(s)), 0.4, 1, faint);
				line(curve(side(s), 0, ease(clamp(t / 0.6))), fade, 2);
			}
			for (let k = 0; k < 10; k++) {
				const u = clamp(land * 1.4 - k * 0.04);
				if (u > 0) dot([p[0] + Math.sin(k * 2.4 + u * 3) * 16 * u, h * 0.5 - u * h * 0.42 * (0.6 + 0.4 * Math.sin(k))], 1.5, 1 - u);
			}
			break;
		}
		case 'packet': {
			const c: P = [w * 0.8, h * 0.3];
			const path: P[] = [[w * 0.1, h * 0.74], [w * 0.36, h * 0.74], [w * 0.6, h * 0.3], [c[0] - 11, h * 0.3]];
			const at = (u: number): P => {
				const i = Math.min(Math.floor(u * 3), 2);
				return mix(path[i]!, path[i + 1]!, u * 3 - i);
			};
			line(path, 0.5, 1.2, faint);
			g.globalAlpha = land > 0 && Math.floor(land * 6) % 2 === 0 ? 1 : 0.45;
			g.strokeStyle = land > 0 ? color : faint;
			g.lineWidth = 1.6;
			g.strokeRect(c[0] - 11, c[1] - 11, 22, 22);
			for (let k = 0; k < 4; k++) {
				const u = go * 1.3 - k * 0.1;
				if (u <= 0 || u >= 1) continue;
				const [x, y] = at(u);
				g.globalAlpha = 1;
				g.fillStyle = color;
				g.fillRect(x - 2.4, y - 2.4, 4.8, 4.8);
			}
			break;
		}
		case 'beacon': {
			const p: P = [w * 0.18, h * 0.5];
			const q: P = [w * 0.76, h * 0.56];
			for (const r of [6, 11, 16]) ring(q, r, 0.5, faint, 0.55);
			const a = Math.atan2(q[1] - p[1], q[0] - p[0]) - 0.9 * (1 - ease(clamp(t / 0.4)));
			for (const d of [-0.04, 0, 0.04]) line([p, [p[0] + Math.cos(a + d) * w * 0.58, p[1] + Math.sin(a + d) * w * 0.58]], fade * (d ? 0.4 : 1), 1.6);
			if (t > 0.38) ring(q, 16 + 6 * land, 1 - land, color, 0.55);
			dot(p, 3.4, 1);
			break;
		}
		case 'pull': {
			const p: P = [w / 2, h / 2];
			const arm = (o: number) => (u: number): P => [p[0] + Math.cos(o + u * 5) * u * w * 0.36, p[1] + Math.sin(o + u * 5) * u * h * 0.4];
			for (const o of [0, 2.1, 4.2]) line(curve(arm(o)), 0.4, 1, faint);
			for (let k = 0; k < 10; k++) {
				const u = 1 - ease(clamp(t * 1.4 - k * 0.04));
				dot(arm(0)(u), k ? 1.6 : 3, (1 - k / 12) * clamp(u * 6));
			}
			if (t > 0.6) ring(p, 3 + 10 * clamp((t - 0.6) / 0.4), 1 - clamp((t - 0.6) / 0.4));
			break;
		}
		case 'span': {
			const base = h * 0.78;
			const arch = (u: number): P => [w * (0.16 + 0.68 * u), base - Math.sin(Math.PI * u) * h * 0.56];
			line([[w * 0.06, base], [w * 0.94, base]], 0.55, 1.2, faint);
			const b = ease(clamp(t / 0.36)) / 2;
			line(curve(arch, 0, b), fade, 2);
			line(curve(arch, 1 - b, 1), fade, 2);
			notes([w * 0.16, base], [w * 0.84, base]);
			const r = ease(clamp((t - 0.34) / 0.4));
			if (r > 0 && r < 1) head(arch(r), 2.8);
			break;
		}
		case 'weave': {
			const p: P = [w / 2, h / 2];
			const R = h * 0.42;
			ring(p, R, 0.5, faint);
			for (let m = 0; m < 6; m++) {
				const a = (m / 6) * TAU;
				const s: P = [p[0] + Math.cos(a) * R, p[1] + Math.sin(a) * R];
				const e: P = [p[0] + Math.cos(a + 2.2) * R, p[1] + Math.sin(a + 2.2) * R];
				const thread = (u: number): P => mix(mix(s, p, u), mix(p, e, u), u);
				line(curve(thread, 0, go), fade * (m ? 0.4 : 1), m ? 1 : 2);
			}
			break;
		}
		case 'refract': {
			const p: P = [w / 2, h / 2];
			line([[p[0], h * 0.12], [p[0] + 13, h * 0.8], [p[0] - 13, h * 0.8], [p[0], h * 0.12]], 0.6, 1.2, faint);
			line([[w * 0.08, h * 0.62], mix([w * 0.08, h * 0.62], p, go)], fade, 2.2);
			[-0.28, 0, 0.28].forEach((d, k) => line([p, mix(p, [w * 0.94, h * (0.5 + d)], ease(land))], land > 0 ? fade : 0, 1.8, k === 1 ? color : k ? '#ff9d5c' : '#8f7dff'));
			break;
		}
	}
	g.globalAlpha = 1;
}
