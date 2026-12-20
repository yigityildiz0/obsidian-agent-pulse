import type { View, WorkspaceLeaf } from 'obsidian';
import { prepareCanvas, type Surface } from '../effects/Animator';
import { drawScene } from '../effects/draw';
import type AgentPulsePlugin from '../main';
import { CaptionStrip } from '../ui/Caption';
import { ADAPTERS, CAPTION_TYPES, type Adapter } from './adapters';

/** Wait this long for a renderer to appear before declaring a view "limited". */
const PROBE_GRACE_MS = 4000;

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
	private limited = false;
	private dirty = false;
	private born = Date.now();
	private lastPos = '';
	private unregister: () => void;
	private undoHosts: (() => void)[] = [];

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
		if (this.adapter) this.canvas = createEl('canvas', { cls: 'ap-overlay', attr: { 'aria-hidden': 'true' } });
		this.unregister = plugin.animator.add(this);
	}

	draw(now: number): boolean {
		const canvas = this.canvas;
		if (!canvas || !this.adapter || this.limited) return false;
		if (this.leaf.view !== this.view) {
			this.plugin.overlays.refresh();
			return false;
		}
		const scene = this.plugin.scene;
		if (!scene.alive(now)) {
			if (this.dirty) {
				canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
				this.dirty = false;
			}
			return false;
		}
		if (!this.view.containerEl.isShown()) return false;

		const surf = this.adapter.surface(this.view);
		const w = surf?.clientWidth ?? 0;
		const h = surf?.clientHeight ?? 0;
		const project = surf && w > 0 && h > 0 ? this.adapter.projector(this.view, w, h) : null;
		const parent = surf?.parentElement;
		if (!surf || !project || !parent) {
			if (now - this.born > PROBE_GRACE_MS) {
				this.limited = true;
				canvas.remove();
				this.plugin.notifyLimited();
			}
			return false;
		}
		if (canvas.parentElement !== parent) {
			surf.insertAdjacentElement('afterend', canvas);
			this.undoHosts.push(ensurePositioned(parent));
		}
		const pr = parent.getBoundingClientRect();
		const sr = surf.getBoundingClientRect();
		const pos = `${sr.left - pr.left - parent.clientLeft + parent.scrollLeft}|${sr.top - pr.top - parent.clientTop + parent.scrollTop}|${w}|${h}`;
		if (pos !== this.lastPos) {
			this.lastPos = pos;
			const [x, y] = pos.split('|');
			canvas.setCssProps({ '--ap-x': `${x}px`, '--ap-y': `${y}px`, '--ap-w': `${w}px`, '--ap-h': `${h}px` });
		}
		const ctx = prepareCanvas(canvas, w, h);
		if (!ctx) return false;
		drawScene(ctx, scene, project, now, { unit: 1 });
		this.dirty = true;
		return true;
	}

	destroy(): void {
		this.unregister();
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
