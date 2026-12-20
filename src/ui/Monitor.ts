import { Component, setIcon } from 'obsidian';
import { displayName, opParts, timeAgo } from '../agents';
import type { PulseEvent } from '../bus';
import { hash32, withAlpha } from '../colors';
import { prepareCanvas, type Surface } from '../effects/Animator';
import { drawScene, type Pt } from '../effects/draw';
import { STYLES, type StyleName } from '../effects/Scene';
import { t, type StrKey } from '../i18n';
import { IDLE_MS, type LaneState } from '../lanes';
import type AgentPulsePlugin from '../main';
import { Replayer } from '../replay';

const MIN_W = 240;
const MIN_H = 200;
const MARGIN = 8;
const SNAP = 24;
const LANE_WINDOW_MS = 10 * 60_000;
const MAX_ROWS = 12;
const FEED_SIZE = 30;
const MINI_NODES = 24;
const SPEEDS = [1, 4, 16];

export const STYLE_KEYS: Record<StyleName, StrKey> = {
	comet: 'styleComet',
	synapse: 'styleSynapse',
	ripple: 'styleRipple',
	constellation: 'styleConstellation',
	heat: 'styleHeat',
	minimal: 'styleMinimal',
};

interface Row {
	el: HTMLElement;
	name: HTMLElement;
	badge: HTMLElement;
	counts: HTMLElement;
	note: HTMLElement;
	spark: HTMLCanvasElement;
	sig: string;
}

interface Els {
	live: HTMLElement;
	pauseBtn: HTMLButtonElement;
	styleSel: HTMLSelectElement;
	blurBtn: HTMLButtonElement;
	lanes: HTMLElement;
	empty: HTMLElement;
	demoBtn: HTMLButtonElement;
	mini: HTMLCanvasElement;
	feed: HTMLElement;
	playBtn: HTMLButtonElement;
	scrub: HTMLInputElement;
	speedSel: HTMLSelectElement;
	when: HTMLElement;
	pill: HTMLButtonElement;
	pillText: HTMLElement;
	resize: HTMLElement;
}

function iconButton(parent: HTMLElement, icon: string, label: string, onClick: () => void, cls = ''): HTMLButtonElement {
	const b = parent.createEl('button', { cls: `clickable-icon ap-icon-btn ${cls}`.trim(), attr: { 'aria-label': label, title: label } });
	setIcon(b, icon);
	b.addEventListener('click', onClick);
	return b;
}

function setButton(b: HTMLButtonElement, icon: string, label: string): void {
	if (b.dataset.icon !== icon) {
		b.dataset.icon = icon;
		setIcon(b, icon);
	}
	b.setAttr('aria-label', label);
	b.setAttr('title', label);
}

/** Mini map position of a note: stable hash layout in the unit square. */
function miniPos(path: string, w: number, h: number): Pt {
	const a = hash32(path);
	const b = hash32(`${path}#y`);
	return { x: (0.08 + ((a % 1000) / 1000) * 0.84) * w, y: (0.12 + ((b % 1000) / 1000) * 0.76) * h };
}

/** Floating "Pulse monitor" window inside the Obsidian window. */
export class Monitor extends Component implements Surface {
	private root: HTMLElement | null = null;
	private els: Els | null = null;
	private session: Component | null = null;
	private rows = new Map<string, Row>();
	private feedTimes: { el: HTMLElement; ts: number }[] = [];
	private miniNodes: string[] = [];
	private faint = '#888888';
	private dragMoved = false;
	private replayer: Replayer;
	private unregisterSurface: (() => void) | null = null;

	constructor(private readonly plugin: AgentPulsePlugin) {
		super();
		this.replayer = new Replayer(
			() => this.plugin.bus.recent(),
			(ev) => this.plugin.bus.replay(ev),
			() => this.updateReplay(),
		);
	}

	get isOpen(): boolean {
		return !!this.root;
	}

	toggle(): void {
		if (this.isOpen) this.close();
		else this.show();
	}

	show(): void {
		if (this.root) {
			this.setCollapsed(false);
			return;
		}
		this.build();
		this.plugin.settings.monitor.open = true;
		void this.plugin.saveSettings();
	}

	close(): void {
		this.teardown();
		this.plugin.settings.monitor.open = false;
		void this.plugin.saveSettings();
		this.plugin.updateStatus();
	}

	/** Rebuild DOM (language change) keeping open state. */
	rebuild(): void {
		if (!this.root) return;
		this.teardown();
		this.build();
	}

	onunload(): void {
		this.teardown();
		this.replayer.destroy();
	}

	private teardown(): void {
		if (this.replayer.playing) this.replayer.pause();
		this.unregisterSurface?.();
		this.unregisterSurface = null;
		if (this.session) this.removeChild(this.session);
		this.session = null;
		this.root?.remove();
		this.root = null;
		this.els = null;
		this.rows.clear();
		this.feedTimes = [];
	}

	private build(): void {
		const s = this.plugin.settings;
		const session = this.addChild(new Component());
		this.session = session;
		const root = activeDocument.body.createDiv({
			cls: 'ap-monitor',
			attr: { role: 'dialog', 'aria-label': t('monitorTitle'), tabindex: '-1' },
		});
		this.root = root;

		const header = root.createDiv({ cls: 'ap-mon-header', attr: { title: t('dragTip') } });
		const live = header.createSpan({ cls: 'ap-live-dot', attr: { 'aria-hidden': 'true' } });
		header.createSpan({ cls: 'ap-mon-title', text: t('monitorTitle') });
		const controls = header.createDiv({ cls: 'ap-mon-controls' });
		const pauseBtn = iconButton(controls, 'pause', t('pause'), () => this.plugin.togglePause());
		const styleSel = controls.createEl('select', { cls: 'dropdown ap-style-select', attr: { 'aria-label': t('effectStyle'), title: t('effectStyle') } });
		for (const st of STYLES) styleSel.createEl('option', { value: st, text: t(STYLE_KEYS[st]) });
		styleSel.addEventListener('change', () => this.plugin.setStyle(styleSel.value as StyleName));
		const blurBtn = iconButton(controls, 'eye', t('blurOn'), () => this.plugin.setBlur(!this.plugin.settings.blurNames));
		iconButton(controls, 'minus', t('collapse'), () => this.setCollapsed(true));
		iconButton(controls, 'x', t('close'), () => this.close());

		const body = root.createDiv({ cls: 'ap-mon-body' });
		const agentsSec = body.createDiv({ cls: 'ap-mon-section' });
		agentsSec.createDiv({ cls: 'ap-mon-heading', text: t('agents') });
		const lanes = agentsSec.createDiv({ cls: 'ap-lanes', attr: { role: 'list' } });
		const empty = agentsSec.createDiv({ cls: 'ap-empty' });
		empty.createDiv({ cls: 'ap-empty-title', text: t('emptyTitle') });
		empty.createDiv({ cls: 'ap-empty-body', text: t('emptyBody') });
		const emptyBtns = empty.createDiv({ cls: 'ap-empty-actions' });
		const demoBtn = emptyBtns.createEl('button', { cls: 'mod-cta', text: t('startDemo') });
		demoBtn.addEventListener('click', () => this.plugin.toggleDemo());
		emptyBtns.createEl('button', { text: t('connectAgents') }).addEventListener('click', () => this.plugin.openSettings());

		const miniSec = body.createDiv({ cls: 'ap-mon-section' });
		miniSec.createDiv({ cls: 'ap-mon-heading', text: t('miniMap') });
		const mini = miniSec.createEl('canvas', { cls: 'ap-mini', attr: { role: 'img', 'aria-label': t('miniMap') } });

		const feedSec = body.createDiv({ cls: 'ap-mon-section' });
		feedSec.createDiv({ cls: 'ap-mon-heading', text: t('recentEvents') });
		const feed = feedSec.createDiv({ cls: 'ap-feed', attr: { role: 'list' } });

		const footer = root.createDiv({ cls: 'ap-mon-footer' });
		const playBtn = iconButton(footer, 'play', t('replayPlay'), () => this.togglePlay());
		const scrub = footer.createEl('input', {
			cls: 'ap-scrub',
			type: 'range',
			attr: { min: '0', max: '1000', step: '1', value: '1000', 'aria-label': t('replayPosition'), title: t('replayPosition') },
		});
		scrub.addEventListener('input', () => {
			const r = this.replayer.range();
			if (r) this.replayer.seek(r[0] + ((r[1] - r[0]) * Number(scrub.value)) / 1000);
		});
		const speedSel = footer.createEl('select', { cls: 'dropdown ap-speed', attr: { 'aria-label': t('replaySpeed'), title: t('replaySpeed') } });
		for (const sp of SPEEDS) speedSel.createEl('option', { value: String(sp), text: `${sp}×` });
		speedSel.value = String(this.replayer.speed);
		speedSel.addEventListener('change', () => (this.replayer.speed = Number(speedSel.value) || 1));
		const when = footer.createSpan({ cls: 'ap-when' });

		const pill = root.createEl('button', { cls: 'ap-mon-pill', attr: { 'aria-label': t('expand'), title: t('expand') } });
		pill.createSpan({ cls: 'ap-live-dot', attr: { 'aria-hidden': 'true' } });
		const pillText = pill.createSpan({ cls: 'ap-pill-text' });
		const resize = root.createDiv({ cls: 'ap-mon-resize', attr: { role: 'separator', tabindex: '0', 'aria-label': t('resizeTip'), title: t('resizeTip') } });

		this.els = { live, pauseBtn, styleSel, blurBtn, lanes, empty, demoBtn, mini, feed, playBtn, scrub, speedSel, when, pill, pillText, resize };

		session.registerDomEvent(header, 'pointerdown', (e) => this.startDrag(e, header));
		session.registerDomEvent(pill, 'pointerdown', (e) => this.startDrag(e, pill));
		session.registerDomEvent(pill, 'click', () => {
			if (this.dragMoved) this.dragMoved = false;
			else this.setCollapsed(false);
		});
		session.registerDomEvent(resize, 'pointerdown', (e) => this.startResize(e, resize));
		session.registerDomEvent(resize, 'keydown', (e) => {
			const step = e.shiftKey ? 64 : 16;
			const g = this.plugin.settings.monitor;
			if (e.key === 'ArrowRight') g.w += step;
			else if (e.key === 'ArrowLeft') g.w -= step;
			else if (e.key === 'ArrowDown') g.h += step;
			else if (e.key === 'ArrowUp') g.h -= step;
			else return;
			e.preventDefault();
			this.applyGeometry(true);
			void this.plugin.saveSettings();
		});
		session.registerDomEvent(root, 'keydown', (e) => {
			if (e.key === 'Escape' && !this.plugin.settings.monitor.collapsed) {
				e.stopPropagation();
				this.setCollapsed(true);
			}
		});
		session.registerDomEvent(root.win, 'resize', () => this.applyGeometry(false));
		this.unregisterSurface = this.plugin.animator.add(this);

		root.toggleClass('is-collapsed', s.monitor.collapsed);
		this.applyGeometry(false);
		this.refresh();
	}

	setCollapsed(c: boolean): void {
		if (!this.root || !this.els) return;
		this.plugin.settings.monitor.collapsed = c;
		this.root.toggleClass('is-collapsed', c);
		this.applyGeometry(false);
		void this.plugin.saveSettings();
		if (c) this.els.pill.focus();
		else this.root.focus();
		this.refresh();
	}

	/** Clamp size and position to the window; optionally store the clamped values. */
	private applyGeometry(store: boolean): void {
		const root = this.root;
		if (!root) return;
		const g = this.plugin.settings.monitor;
		const win = root.win;
		const vw = win.innerWidth;
		const vh = win.innerHeight;
		const w = Math.max(Math.min(MIN_W, vw - 2 * MARGIN), Math.min(g.w, vw - 2 * MARGIN));
		const h = Math.max(Math.min(MIN_H, vh - 2 * MARGIN), Math.min(g.h, vh - 2 * MARGIN));
		root.setCssProps({ '--ap-mon-w': `${w}px`, '--ap-mon-h': `${h}px` });
		const curW = g.collapsed ? root.offsetWidth || 120 : w;
		const curH = g.collapsed ? root.offsetHeight || 32 : h;
		const x0 = g.x < 0 ? vw - curW - 24 : g.x;
		const y0 = g.y < 0 ? 72 : g.y;
		const x = Math.max(MARGIN, Math.min(x0, vw - curW - MARGIN));
		const y = Math.max(MARGIN, Math.min(y0, vh - curH - MARGIN));
		root.setCssProps({ '--ap-mon-x': `${x}px`, '--ap-mon-y': `${y}px` });
		if (store) {
			g.w = w;
			g.h = h;
			g.x = x;
			g.y = y;
		}
	}

	private startDrag(e: PointerEvent, handle: HTMLElement): void {
		if (e.button !== 0 || !this.root) return;
		const target = e.target as HTMLElement;
		if (handle !== this.els?.pill && target.closest('button, select, input')) return;
		const g = this.plugin.settings.monitor;
		const root = this.root;
		const startX = e.clientX;
		const startY = e.clientY;
		const r = root.getBoundingClientRect();
		let moved = false;
		this.dragMoved = false;
		handle.setPointerCapture(e.pointerId);
		const move = (ev: PointerEvent) => {
			const dx = ev.clientX - startX;
			const dy = ev.clientY - startY;
			if (!moved && Math.hypot(dx, dy) < 4) return;
			moved = true;
			g.x = r.left + dx;
			g.y = r.top + dy;
			this.applyGeometry(false);
		};
		const up = () => {
			handle.removeEventListener('pointermove', move);
			handle.removeEventListener('pointerup', up);
			handle.removeEventListener('pointercancel', up);
			if (!moved) return;
			this.dragMoved = true;
			const vw = root.win.innerWidth;
			const vh = root.win.innerHeight;
			const w = root.offsetWidth;
			const h = root.offsetHeight;
			if (g.x < SNAP) g.x = MARGIN;
			if (vw - (g.x + w) < SNAP) g.x = vw - w - MARGIN;
			if (g.y < SNAP) g.y = MARGIN;
			if (vh - (g.y + h) < SNAP) g.y = vh - h - MARGIN;
			this.applyGeometry(true);
			void this.plugin.saveSettings();
		};
		handle.addEventListener('pointermove', move);
		handle.addEventListener('pointerup', up);
		handle.addEventListener('pointercancel', up);
	}

	private startResize(e: PointerEvent, handle: HTMLElement): void {
		if (e.button !== 0 || !this.root) return;
		e.preventDefault();
		const g = this.plugin.settings.monitor;
		const sx = e.clientX;
		const sy = e.clientY;
		const sw = this.root.offsetWidth;
		const sh = this.root.offsetHeight;
		handle.setPointerCapture(e.pointerId);
		const move = (ev: PointerEvent) => {
			g.w = Math.max(MIN_W, sw + ev.clientX - sx);
			g.h = Math.max(MIN_H, sh + ev.clientY - sy);
			this.applyGeometry(false);
		};
		const up = () => {
			handle.removeEventListener('pointermove', move);
			handle.removeEventListener('pointerup', up);
			handle.removeEventListener('pointercancel', up);
			this.applyGeometry(true);
			void this.plugin.saveSettings();
		};
		handle.addEventListener('pointermove', move);
		handle.addEventListener('pointerup', up);
		handle.addEventListener('pointercancel', up);
	}

	private togglePlay(): void {
		if (this.replayer.playing) this.replayer.pause();
		else this.replayer.play();
	}

	/** Full refresh: header state, lanes, feed, mini map nodes. Throttled by the plugin. */
	refresh(): void {
		const root = this.root;
		const els = this.els;
		if (!root || !els) return;
		const now = Date.now();
		const p = this.plugin;
		const s = p.settings;
		const paused = p.bus.paused;
		const replaying = this.replayer.playing;
		const active = p.lanes.active(now, LANE_WINDOW_MS);

		for (const dot of [els.live, els.pill.querySelector<HTMLElement>('.ap-live-dot')]) {
			dot?.toggleClass('is-paused', paused);
			dot?.toggleClass('is-replay', replaying);
			dot?.toggleClass('is-quiet', !paused && !replaying && now - p.lanes.lastEventAt > IDLE_MS);
		}
		const state = paused ? t('statePaused') : replaying ? t('stateReplay') : t('stateLive');
		els.live.setAttr('title', state);
		els.pillText.setText(t('statusBar', { n: p.lanes.active(now).length }));
		setButton(els.pauseBtn, paused ? 'play' : 'pause', paused ? t('resume') : t('pause'));
		if (els.styleSel.value !== s.style) els.styleSel.value = s.style;
		setButton(els.blurBtn, s.blurNames ? 'eye-off' : 'eye', s.blurNames ? t('blurOff') : t('blurOn'));
		els.blurBtn.toggleClass('is-active', s.blurNames);
		root.toggleClass('ap-blur-names', s.blurNames);
		els.demoBtn.setText(p.demo.running ? t('stopDemo') : t('startDemo'));

		this.renderLanes(active.slice(0, MAX_ROWS), now);
		this.renderFeed(now);

		const recent = p.bus.recent(5 * 60_000);
		const seen = new Set<string>();
		const nodes: string[] = [];
		for (let i = recent.length - 1; i >= 0 && nodes.length < MINI_NODES; i--) {
			const path = recent[i]?.path;
			if (path && !seen.has(path)) {
				seen.add(path);
				nodes.push(path);
			}
		}
		this.miniNodes = nodes;
		this.faint = root.win.getComputedStyle(root).getPropertyValue('--text-faint').trim() || '#888888';
		this.updateReplay();
		this.drawMini(now);
	}

	/** Per-second update: idle fading, sparklines, time-ago labels. */
	tick(now: number): void {
		if (!this.root || this.plugin.settings.monitor.collapsed) return;
		for (const [lane, row] of this.rows) {
			const st = this.plugin.lanes.lanes.get(lane);
			if (!st) continue;
			row.el.toggleClass('ap-idle', now - st.lastTs > IDLE_MS);
			this.drawSpark(row.spark, st, now);
		}
		for (const f of this.feedTimes) f.el.setText(timeAgo(f.ts, now));
		if (this.els) this.els.pillText.setText(t('statusBar', { n: this.plugin.lanes.active(now).length }));
	}

	private renderLanes(lanes: LaneState[], now: number): void {
		const els = this.els;
		if (!els) return;
		els.empty.toggleClass('is-hidden', lanes.length > 0);
		els.lanes.toggleClass('is-hidden', lanes.length === 0);
		const keep = new Set(lanes.map((l) => l.lane));
		for (const [k, r] of this.rows) {
			if (!keep.has(k)) {
				r.el.remove();
				this.rows.delete(k);
			}
		}
		for (const lane of lanes) {
			const row = this.rows.get(lane.lane) ?? this.createRow(lane.lane);
			this.updateRow(row, lane);
			row.el.toggleClass('ap-idle', now - lane.lastTs > IDLE_MS);
			els.lanes.appendChild(row.el);
			this.drawSpark(row.spark, lane, now);
		}
	}

	private createRow(lane: string): Row {
		const el = createDiv({ cls: 'ap-lane', attr: { role: 'listitem' } });
		const l1 = el.createDiv({ cls: 'ap-lane-line' });
		l1.createSpan({ cls: 'ap-dot', attr: { 'aria-hidden': 'true' } });
		const name = l1.createSpan({ cls: 'ap-lane-name' });
		const badge = l1.createSpan({ cls: 'ap-badge' });
		const counts = l1.createSpan({ cls: 'ap-counts' });
		const l2 = el.createDiv({ cls: 'ap-lane-line ap-lane-sub' });
		const note = l2.createSpan({ cls: 'ap-lane-note' });
		const spark = l2.createEl('canvas', { cls: 'ap-spark', attr: { role: 'img', 'aria-label': t('sparkTip'), title: t('sparkTip') } });
		const row = { el, name, badge, counts, note, spark, sig: '' };
		this.rows.set(lane, row);
		return row;
	}

	private updateRow(row: Row, lane: LaneState): void {
		const blur = this.plugin.settings.blurNames;
		const sig = [lane.color, lane.label, lane.subType ?? '', lane.op, lane.path ?? '', lane.reads, lane.writes, blur ? 1 : 0].join('|');
		if (sig === row.sig) return;
		row.sig = sig;
		row.el.setCssProps({ '--ap-color': lane.color });
		const name = lane.sub ? displayName(lane.agent) : lane.label;
		row.name.setText(name);
		row.name.setAttr('title', lane.label);
		const badge = lane.sub ? (lane.subType ?? t('subagent')) : '';
		row.badge.setText(badge);
		row.badge.setAttr('title', badge);
		row.badge.toggleClass('is-hidden', !badge);
		row.counts.empty();
		for (const [icon, n, tip] of [['eye', lane.reads, 'readsTip'], ['pencil', lane.writes, 'writesTip']] as const) {
			const c = row.counts.createSpan({ cls: 'ap-count', attr: { title: t(tip, { n }), 'aria-label': t(tip, { n }) } });
			setIcon(c.createSpan({ cls: 'ap-count-icon' }), icon);
			c.appendText(String(n));
		}
		row.note.empty();
		const p = opParts(lane.op, lane.path);
		row.note.appendText(p.before);
		if (p.note) row.note.createSpan({ cls: 'ap-note', text: p.note });
		if (p.after) row.note.appendText(p.after);
		row.note.setAttr('title', blur ? p.before.trim() : `${p.before}${p.note}${p.after}`);
	}

	private drawSpark(canvas: HTMLCanvasElement, lane: LaneState, now: number): void {
		const w = canvas.clientWidth;
		const h = canvas.clientHeight;
		if (!w || !h) return;
		const ctx = prepareCanvas(canvas, w, h);
		if (!ctx) return;
		const vals = this.plugin.lanes.spark(lane, now);
		const max = Math.max(1, ...vals);
		const bw = w / vals.length;
		ctx.fillStyle = withAlpha(lane.color, 0.9);
		vals.forEach((v, i) => {
			if (!v) return;
			const bh = Math.max(2, (v / max) * (h - 2));
			ctx.fillRect(i * bw, h - bh, Math.max(1, bw - 0.5), bh);
		});
		ctx.fillStyle = withAlpha(lane.color, 0.25);
		ctx.fillRect(0, h - 1, w, 1);
	}

	private renderFeed(now: number): void {
		const els = this.els;
		if (!els) return;
		els.feed.empty();
		this.feedTimes = [];
		const evs = this.plugin.bus.recent().slice(-FEED_SIZE).reverse();
		for (const ev of evs) this.feedItem(els.feed, ev, now);
	}

	private feedItem(parent: HTMLElement, ev: PulseEvent, now: number): void {
		const p = opParts(ev.op, ev.path);
		const item = parent.createEl(ev.path ? 'button' : 'div', { cls: 'ap-feed-item', attr: { role: 'listitem' } });
		item.setCssProps({ '--ap-color': ev.color });
		const time = item.createSpan({ cls: 'ap-feed-time', text: timeAgo(ev.ts, now) });
		this.feedTimes.push({ el: time, ts: ev.ts });
		item.createSpan({ cls: 'ap-dot', attr: { 'aria-hidden': 'true' } });
		const text = item.createSpan({ cls: 'ap-feed-text' });
		text.createSpan({ cls: 'ap-feed-agent', text: ev.label });
		text.appendText(` ${p.before}`);
		if (p.note) text.createSpan({ cls: 'ap-note', text: p.note });
		if (p.after) text.appendText(p.after);
		const blur = this.plugin.settings.blurNames;
		item.setAttr('title', blur ? ev.label : `${ev.label} ${p.before}${p.note}${p.after}`);
		if (ev.path) {
			const path = ev.path;
			item.setAttr('aria-label', blur ? ev.label : t('openNote', { note: p.note }));
			item.addEventListener('click', () => this.plugin.openNote(path));
		}
	}

	private updateReplay(): void {
		const els = this.els;
		if (!els) return;
		const r = this.replayer.range();
		const playing = this.replayer.playing;
		setButton(els.playBtn, playing ? 'pause' : 'play', playing ? t('replayPause') : t('replayPlay'));
		els.playBtn.disabled = !r;
		els.scrub.disabled = !r;
		if (!r) {
			els.when.setText('');
			els.when.setAttr('title', t('replayEmpty'));
			return;
		}
		const span = Math.max(1, r[1] - r[0]);
		const at = playing || this.replayer.cursor ? Math.max(r[0], Math.min(r[1], this.replayer.cursor || r[1])) : r[1];
		els.scrub.value = String(Math.round(((at - r[0]) / span) * 1000));
		els.when.setText(timeAgo(at, Date.now()));
		els.when.setAttr('title', new Date(at).toLocaleTimeString());
		this.root?.toggleClass('is-replay', playing);
	}

	// --- mini map (Surface) ---

	private drawMini(now: number): boolean {
		const canvas = this.els?.mini;
		if (!canvas || !this.root || this.plugin.settings.monitor.collapsed) return false;
		const w = canvas.clientWidth;
		const h = canvas.clientHeight;
		if (!w || !h) return false;
		const ctx = prepareCanvas(canvas, w, h);
		if (!ctx) return false;
		const links = this.plugin.app.metadataCache.resolvedLinks;
		const pts = this.miniNodes.map((p) => ({ p, pt: miniPos(p, w, h) }));
		ctx.strokeStyle = this.faint;
		ctx.globalAlpha = 0.35;
		ctx.lineWidth = 0.6;
		for (let i = 0; i < pts.length; i++) {
			for (let j = i + 1; j < pts.length; j++) {
				const A = pts[i];
				const B = pts[j];
				if (A && B && (links[A.p]?.[B.p] || links[B.p]?.[A.p])) {
					ctx.beginPath();
					ctx.moveTo(A.pt.x, A.pt.y);
					ctx.lineTo(B.pt.x, B.pt.y);
					ctx.stroke();
				}
			}
		}
		ctx.globalAlpha = 0.8;
		ctx.fillStyle = this.faint;
		for (const { pt } of pts) {
			ctx.beginPath();
			ctx.arc(pt.x, pt.y, 1.8, 0, Math.PI * 2);
			ctx.fill();
		}
		ctx.globalAlpha = 1;
		const scene = this.plugin.scene;
		drawScene(ctx, scene, (path) => miniPos(path, w, h), now, { unit: 0.6 });
		return scene.alive(now);
	}

	draw(now: number): boolean {
		return this.drawMini(now);
	}
}
