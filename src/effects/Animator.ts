/** One requestAnimationFrame loop for all surfaces. It runs only while something animates. */

export interface Surface {
	/** Draw one frame; return true while more frames are needed. */
	draw(now: number): boolean;
}

export class Animator {
	private surfaces = new Set<Surface>();
	private raf = 0;

	add(s: Surface): () => void {
		this.surfaces.add(s);
		return () => this.surfaces.delete(s);
	}

	kick(): void {
		if (!this.raf) this.raf = window.requestAnimationFrame(this.frame);
	}

	private frame = (): void => {
		this.raf = 0;
		const now = Date.now();
		let more = false;
		for (const s of this.surfaces) {
			try {
				if (s.draw(now)) more = true;
			} catch (err) {
				console.error('Agent Pulse: surface draw failed', err);
				this.surfaces.delete(s);
			}
		}
		if (more) this.raf = window.requestAnimationFrame(this.frame);
	};

	destroy(): void {
		if (this.raf) window.cancelAnimationFrame(this.raf);
		this.raf = 0;
		this.surfaces.clear();
	}
}

/** Resize a canvas backing store for the device pixel ratio; returns the 2D context ready for CSS-pixel drawing. */
export function prepareCanvas(canvas: HTMLCanvasElement, w: number, h: number): CanvasRenderingContext2D | null {
	const dpr = Math.min(3, canvas.win?.devicePixelRatio || window.devicePixelRatio || 1);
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
