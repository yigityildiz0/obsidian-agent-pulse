/** One requestAnimationFrame loop for all surfaces. It runs only while something animates. */
import { capsFor, QualityGovernor, type Hardware, type QualityCaps, type QualityPref } from './quality';

export interface Surface {
	/** Draw one frame; return true while more frames are needed. */
	draw(now: number): boolean;
}

/** Frame gaps longer than this are pauses (idle, hidden window), not slow frames. */
const GAP_MS = 250;

export class Animator {
	readonly quality: QualityGovernor;
	caps: QualityCaps;
	private surfaces = new Set<Surface>();
	/** Array copy of `surfaces` for the frame loop (no Set iterator per frame); rebuilt on add/remove. */
	private list: Surface[] = [];
	private raf = 0;
	private lastTs = 0;

	constructor(
		pref: QualityPref = 'auto',
		hw: Hardware = {},
		private readonly onTier: () => void = () => {},
	) {
		this.quality = new QualityGovernor(pref, hw);
		this.caps = capsFor(this.quality.tier, window.devicePixelRatio);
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
		if (!this.raf) this.raf = window.requestAnimationFrame(this.frame);
	}

	private retier(): void {
		this.caps = capsFor(this.quality.tier, window.devicePixelRatio);
		this.onTier();
	}

	private frame = (ts: number): void => {
		this.raf = 0;
		const dt = this.lastTs ? ts - this.lastTs : 0;
		this.lastTs = ts;
		if (dt > GAP_MS) this.quality.reset();
		else if (dt > 0 && this.quality.sample(dt, ts)) this.retier();
		if (activeDocument.hidden) {
			this.stop();
			return;
		}
		const now = Date.now();
		let more = false;
		const list = this.list;
		for (let i = 0; i < list.length; i++) {
			const s = list[i] as Surface;
			try {
				if (s.draw(now)) more = true;
			} catch (err) {
				console.error('Agent Pulse: surface draw failed', err);
				this.surfaces.delete(s);
				this.list = Array.from(this.surfaces);
			}
		}
		if (more) this.raf = window.requestAnimationFrame(this.frame);
		else this.stop();
	};

	private stop(): void {
		this.lastTs = 0;
		this.quality.reset();
	}

	destroy(): void {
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
