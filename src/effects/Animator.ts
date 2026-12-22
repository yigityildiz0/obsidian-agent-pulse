/** One requestAnimationFrame loop for all surfaces. It runs only while something animates. */
import { capsFor, QualityGovernor, type Hardware, type QualityCaps, type QualityPref } from './quality';

export interface Surface {
	/** Draw one frame; true = more frames needed, 'slow' = only a slow fade is left (a few frames per second do). */
	draw(now: number): boolean | 'slow';
}

/** Frame gaps longer than this are pauses (idle, hidden window), not slow frames. */
const GAP_MS = 250;
/** Frame gap while only slow fades are visible. */
const SLOW_FRAME_MS = 66;
/** On 200 Hz and faster screens every other frame is enough. */
const MIN_FRAME_MS = 5.2;

export class Animator {
	readonly quality: QualityGovernor;
	caps: QualityCaps;
	private surfaces = new Set<Surface>();
	/** Array copy of `surfaces` for the frame loop (no Set iterator per frame); rebuilt on add/remove. */
	private list: Surface[] = [];
	private raf = 0;
	private lastTs = 0;
	private slowTimer = 0;
	private dead = false;
	private dpr = 0;

	constructor(
		pref: QualityPref = 'auto',
		hw: Hardware = {},
		private readonly onTier: () => void = () => {},
	) {
		this.quality = new QualityGovernor(pref, hw);
		this.dpr = window.devicePixelRatio;
		this.caps = capsFor(this.quality.tier, this.dpr);
	}

	setQuality(pref: QualityPref): void {
		this.quality.setPref(pref);
		this.retier();
	}

	add(s: Surface): () => void {
		this.surfaces.add(s);
		this.list = Array.from(this.surfaces);
		return () => {
			this.surfaces.delete(s);
			this.list = Array.from(this.surfaces);
		};
	}

	kick(): void {
		if (this.dead) return;
		if (this.slowTimer) window.clearTimeout(this.slowTimer);
		this.slowTimer = 0;
		if (!this.raf) this.raf = window.requestAnimationFrame(this.frame);
	}

	private retier(): void {
		this.dpr = window.devicePixelRatio;
		this.caps = capsFor(this.quality.tier, this.dpr);
		this.onTier();
	}

	private frame = (ts: number): void => {
		this.raf = 0;
		const dt = this.lastTs ? ts - this.lastTs : 0;
		if (dt > 0 && dt < MIN_FRAME_MS) {
			this.raf = window.requestAnimationFrame(this.frame);
			return;
		}
		this.lastTs = ts;
		if (dt > GAP_MS) this.quality.reset();
		else if (dt > 0 && this.quality.sample(dt, ts)) this.retier();
		if (activeDocument.hidden) {
			this.stop();
			return;
		}
		// Moved to a screen with another pixel ratio, or zoomed.
		if (window.devicePixelRatio !== this.dpr) this.retier();
		const now = Date.now();
		let more = false;
		let slow = false;
		const list = this.list;
		for (let i = 0; i < list.length; i++) {
			const s = list[i] as Surface;
			try {
				const r = s.draw(now);
				if (r === 'slow') slow = true;
				else if (r) more = true;
			} catch (err) {
				console.error('Agent Pulse: surface draw failed', err);
				this.surfaces.delete(s);
				this.list = Array.from(this.surfaces);
			}
		}
		if (more) this.raf = window.requestAnimationFrame(this.frame);
		else {
			this.stop();
			if (slow) {
				this.slowTimer = window.setTimeout(() => {
					this.slowTimer = 0;
					this.kick();
				}, SLOW_FRAME_MS);
			}
		}
	};

	private stop(): void {
		this.lastTs = 0;
		this.quality.reset();
	}

	destroy(): void {
		this.dead = true;
		if (this.slowTimer) window.clearTimeout(this.slowTimer);
		if (this.raf) window.cancelAnimationFrame(this.raf);
		this.raf = 0;
		this.surfaces.clear();
		this.list = [];
	}
}

/** Resize a canvas backing store for the (capped) pixel ratio; returns the 2D context ready for CSS-pixel drawing. */
export function prepareCanvas(canvas: HTMLCanvasElement, w: number, h: number, maxDpr = 2): CanvasRenderingContext2D | null {
	const dpr = Math.max(1, Math.min(maxDpr, canvas.win?.devicePixelRatio || window.devicePixelRatio || 1));
	const bw = Math.max(1, Math.round(w * dpr));
	const bh = Math.max(1, Math.round(h * dpr));
	if (canvas.width !== bw) canvas.width = bw;
	if (canvas.height !== bh) canvas.height = bh;
	const ctx = canvas.getContext('2d');
	if (!ctx) return null;
	ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
	ctx.clearRect(0, 0, w, h);
	return ctx;
}
