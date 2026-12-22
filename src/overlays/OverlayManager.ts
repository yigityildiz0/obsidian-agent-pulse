import type { View, WorkspaceLeaf } from 'obsidian';
import { prepareCanvas, type Surface } from '../effects/Animator';
import { drawScene, type Pt } from '../effects/draw';
import type AgentPulsePlugin from '../main';
import { CaptionStrip } from '../ui/Caption';
import { ADAPTERS, CAPTION_TYPES, type Adapter, type ViewProjector } from './adapters';

/** Wait this long for a renderer to appear before declaring a view "limited". */
const PROBE_GRACE_MS = 4000;
const SURFACE_RECHECK_MS = 500;

/** Make `el` a positioning context if it is not one; returns an undo function. */
function ensurePositioned(el: HTMLElement): () => void {
	if (el.win.getComputedStyle(el).position !== 'static') return () => {};
	el.addClass('ap-host');
	return () => el.removeClass('ap-host');
}

/** One graph-like leaf: a transparent canvas over its renderer surface plus a caption strip. */
class Attachment implements Surface {
	readonly view: View;
	readonly caption: CaptionStrip;
	private canvas: HTMLCanvasElement | null = null;
	private adapter: Adapter | null;
	private proj: ViewProjector | null = null;
	private limited = false;
	private dirty = false;
	private born = Date.now();
	private unregister: () => void;
	private undoHosts: (() => void)[] = [];
	// Layout cache: filled by observers, never read per frame.
	private surf: HTMLElement | null = null;
	private resolvedAt = 0;
	private w = 0;
	private h = 0;
	private posDirty = true;
	private visible = true;
	private observers: { disconnect(): void }[] = [];
	private unlisten: (() => void) | null = null;
	/** Where the anchor note was drawn last, to notice panning and zooming. */
	private readonly anchor: Pt = { x: NaN, y: NaN };
	private readonly probe: Pt = { x: 0, y: 0 };

	constructor(
		private readonly plugin: AgentPulsePlugin,
		readonly leaf: WorkspaceLeaf,
		type: string,
		readonly native: boolean,
	) {
		this.view = leaf.view;
		this.undoHosts.push(ensurePositioned(this.view.containerEl));
		this.caption = new CaptionStrip(this.view.containerEl, plugin);
		this.adapter = native ? null : (ADAPTERS[type] ?? null);
		if (this.adapter) {
			this.canvas = createEl('canvas', { cls: 'ap-overlay', attr: { 'aria-hidden': 'true' } });
			this.proj = this.adapter.projector(this.view);
		}
		this.unregister = plugin.animator.add(this);
	}

	/** Watch the renderer surface: size via ResizeObserver, visibility via IntersectionObserver, offset on scroll. */
	private observe(surf: HTMLElement | null): void {
		this.unobserve();
		this.surf = surf;
		const canvas = this.canvas;
		const parent = surf?.parentElement;
		if (!surf || !parent || !canvas) return;
		if (canvas.parentElement !== parent || canvas.previousElementSibling !== surf) {
			surf.insertAdjacentElement('afterend', canvas);
			this.undoHosts.push(ensurePositioned(parent));
		}
		this.w = surf.clientWidth;
		this.h = surf.clientHeight;
		this.posDirty = true;
		this.visible = true;
		const win = surf.win as typeof window;
		const ro = new win.ResizeObserver(() => {
			this.w = surf.clientWidth;
			this.h = surf.clientHeight;
			this.posDirty = true;
			this.plugin.animator.kick();
		});
		ro.observe(surf);
		ro.observe(parent);
		const io = new win.IntersectionObserver((entries) => {
			const last = entries[entries.length - 1];
			if (!last) return;
			this.visible = last.isIntersecting;
			if (this.visible) this.plugin.animator.kick();
		});
		io.observe(surf);
		this.observers.push(ro, io);
		const onScroll = () => (this.posDirty = true);
		parent.addEventListener('scroll', onScroll, { passive: true });
		this.unlisten = () => parent.removeEventListener('scroll', onScroll);
	}

	private unobserve(): void {
		for (const o of this.observers) o.disconnect();
		this.observers = [];
		this.unlisten?.();
		this.unlisten = null;
	}

	private placeCanvas(canvas: HTMLCanvasElement, surf: HTMLElement): void {
		const parent = surf.parentElement;
		if (!parent) return;
		const pr = parent.getBoundingClientRect();
		const sr = surf.getBoundingClientRect();
		const x = sr.left - pr.left - parent.clientLeft + parent.scrollLeft;
		const y = sr.top - pr.top - parent.clientTop + parent.scrollTop;
		canvas.setCssProps({ '--ap-x': `${x}px`, '--ap-y': `${y}px`, '--ap-w': `${this.w}px`, '--ap-h': `${this.h}px` });
		this.posDirty = false;
	}

	private clear(canvas: HTMLCanvasElement): void {
		if (!this.dirty) return;
		canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
		this.dirty = false;
	}

	draw(now: number): boolean | 'slow' {
		const canvas = this.canvas;
		const proj = this.proj;
		if (!canvas || !proj || !this.adapter || this.limited) return false;
		if (this.leaf.view !== this.view) {
			this.plugin.overlays.refresh();
			return false;
		}
		const scene = this.plugin.scene;
		if (!scene.alive(now)) {
			this.clear(canvas);
			return false;
		}
		// The renderer swaps its element rarely; re-resolve at most every 500 ms (or when it left the DOM).
		let surf = this.surf;
		if (!surf || !surf.isConnected || now - this.resolvedAt > SURFACE_RECHECK_MS) {
			this.resolvedAt = now;
			surf = this.adapter.surface(this.view);
			if (surf !== this.surf) this.observe(surf);
		}
		if (!surf) {
			// Only probe for "limited" while the view is on screen; a background tab is not a failure.
			if (this.view.containerEl.isShown() && now - this.born > PROBE_GRACE_MS) this.markLimited(canvas);
			return false;
		}
		if (!this.visible || this.w <= 0 || this.h <= 0) return false;
		if (!proj.begin(this.w, this.h)) {
			if (now - this.born > PROBE_GRACE_MS) this.markLimited(canvas);
			return false;
		}
		if (this.posDirty) this.placeCanvas(canvas, surf);
		const ctx = prepareCanvas(canvas, this.w, this.h, this.plugin.animator.caps.dpr);
		if (!ctx) return false;
		drawScene(ctx, scene, proj.project, now, { unit: 1, caps: this.plugin.animator.caps });
		this.dirty = true;
		if (scene.moving(now)) return true;
		// Only fading paths are left: a few frames per second, unless the view itself is moving.
		const path = scene.anchor();
		if (!path || !proj.project(path, this.probe)) return 'slow';
		const still = Math.abs(this.probe.x - this.anchor.x) < 0.3 && Math.abs(this.probe.y - this.anchor.y) < 0.3;
		this.anchor.x = this.probe.x;
		this.anchor.y = this.probe.y;
		return still ? 'slow' : true;
	}

	private markLimited(canvas: HTMLCanvasElement): void {
		this.limited = true;
		this.unobserve();
		canvas.remove();
		this.plugin.notifyLimited();
	}

	destroy(): void {
		this.unregister();
		this.unobserve();
		this.canvas?.remove();
		this.caption.destroy();
		for (const undo of this.undoHosts) undo();
		this.undoHosts = [];
	}
}

export class OverlayManager {
	private atts = new Map<WorkspaceLeaf, Attachment>();

	constructor(private readonly plugin: AgentPulsePlugin) {}

	/** Attach to new graph leaves, drop closed ones. Called on layout-change and claim changes. */
	refresh(): void {
		const seen = new Set<WorkspaceLeaf>();
		for (const type of CAPTION_TYPES) {
			for (const leaf of this.plugin.app.workspace.getLeavesOfType(type)) {
				seen.add(leaf);
				const native = this.plugin.isClaimed(type);
				const a = this.atts.get(leaf);
				if (a && a.view === leaf.view && a.native === native) continue;
				a?.destroy();
				this.atts.delete(leaf);
				try {
					this.atts.set(leaf, new Attachment(this.plugin, leaf, type, native));
				} catch (err) {
					console.error('Agent Pulse: could not attach to view', err);
				}
			}
		}
		for (const [leaf, a] of this.atts) {
			if (!seen.has(leaf)) {
				a.destroy();
				this.atts.delete(leaf);
			}
		}
		this.renderCaptions(Date.now());
		this.plugin.animator.kick();
	}

	renderCaptions(now: number): void {
		for (const a of this.atts.values()) a.caption.render(now);
	}

	/** Rebuild everything (language change). */
	rebuild(): void {
		this.destroy();
		this.refresh();
	}

	destroy(): void {
		for (const a of this.atts.values()) a.destroy();
		this.atts.clear();
	}
}
