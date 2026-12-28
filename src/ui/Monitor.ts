import { Component, Menu, setIcon } from 'obsidian';
import { displayName, noteName, opParts, shortName, timeAgo } from '../agents';
import type { PulseEvent } from '../bus';
import type { Op } from '../protocol';
import type { NoteStat } from '../stats';
import { hash32 } from '../colors';
import { DEMO_MS } from '../demo';
import { prepareCanvas, type Surface } from '../effects/Animator';
import { drawScene, type Pt } from '../effects/draw';
import { STYLES } from '../effects/Scene';
import { looksOf, SIGNATURES, type EffectId, type LookId } from '../effects/registry';
import { t, type StrKey } from '../i18n';
import { IDLE_MS, type LaneState } from '../lanes';
import type AgentPulsePlugin from '../main';
import { Replayer } from '../replay';
import { formatBytes, type HistoryOpFilter } from '../storage';
import { StableOrder } from './limits';

const MIN_W = 240;
const MIN_H = 200;
const MARGIN = 8;
const SNAP = 24;
const LANE_WINDOW_MS = 10 * 60_000;
/** Rows in the calm default view; the details view shows more. */
const COMPACT_ROWS = 6;
const DETAIL_ROWS = 12;
/** A lane counts as busy (moving activity bars) this long after its last event. */
const BUSY_MS = 4000;
const FEED_SIZE = 20;
const MINI_NODES = 24;
const SPEEDS = [1, 4, 16];
const SPARK_W = 56;
const SPARK_H = 14;

export const STYLE_KEYS: Record<EffectId, StrKey> = {
	comet: 'styleComet',
	synapse: 'styleSynapse',
	ripple: 'styleRipple',
	constellation: 'styleConstellation',
	heat: 'styleHeat',
	minimal: 'styleMinimal',
	target: 'styleTarget',
	beam: 'styleBeam',
	spark: 'styleSpark',
	orbit: 'styleOrbit',
	relay: 'styleRelay',
	current: 'styleCurrent',
	charge: 'styleCharge',
	sweep: 'styleSweep',
	drop: 'styleDrop',
	veil: 'styleVeil',
	pollen: 'stylePollen',
	packet: 'stylePacket',
	beacon: 'styleBeacon',
	pull: 'stylePull',
	span: 'styleSpan',
	weave: 'styleWeave',
	refract: 'styleRefract',
};

export const LOOK_KEYS: Record<LookId, StrKey> = {
	nerve: 'lookNerve',
	stream: 'lookStream',
	reactor: 'lookReactor',
	compass: 'lookCompass',
	wave: 'lookWave',
	ribbon: 'lookRibbon',
	petals: 'lookPetals',
	circuit: 'lookCircuit',
	isles: 'lookIsles',
	vortex: 'lookVortex',
	bridges: 'lookBridges',
	mandala: 'lookMandala',
	crystal: 'lookCrystal',
	cortex: 'lookCortex',
	web: 'lookWeb',
	galaxy: 'lookGalaxy',
	supernova: 'lookSupernova',
	helix: 'lookHelix',
	tree: 'lookTree',
	jelly: 'lookJelly',
};

/** "(for Nerve, Cortex)", empty for a general effect. */
export function forLooks(id: EffectId): string {
	const looks = looksOf(id);
	return looks.length ? t('forLook', { look: looks.map((l) => t(LOOK_KEYS[l])).join(', ') }) : '';
}

/** Name of an effect; the ones made for a look say so: "Relay (for Nerve)". */
export function effectLabel(id: EffectId): string {
	const f = forLooks(id);
	return f ? `${t(STYLE_KEYS[id])} ${f}` : t(STYLE_KEYS[id]);
}

/** What the agent is doing, readable without the text. */
const OP_ICONS: Record<Op, string> = {
	read: 'book-open',
	write: 'pencil',
	create: 'file-plus',
	delete: 'trash-2',
	rename: 'text-cursor-input',
	search: 'search',
	start: 'play',
	stop: 'check',
};
const TOP_NOTES = 5;

/** "reading " + note + "" as three reusable nodes, so updates only change text. */
interface OpText {
	before: Text;
	note: HTMLElement;
	after: Text;
}

interface Row extends OpText {
	el: HTMLElement;
	icon: HTMLElement;
	line: HTMLElement;
	path: string | null;
	name: HTMLElement;
	badge: HTMLElement;
	readsEl: HTMLElement;
	reads: Text;
	writesEl: HTMLElement;
	writes: Text;
	spark: HTMLCanvasElement;
	sig: string;
}

interface FeedSlot extends OpText {
	el: HTMLButtonElement;
	time: HTMLElement;
	agent: HTMLElement;
	id: number;
	ts: number;
	path: string | null;
}

interface Els {
	filter: HTMLElement;
	warn: HTMLElement;
	warnText: HTMLElement;
	recNote: HTMLElement;
	tabLive: HTMLButtonElement;
	tabHistory: HTMLButtonElement;
	livePane: HTMLElement;
	histPane: HTMLElement;
	histRange: HTMLSelectElement;
	histOp: HTMLSelectElement;
	histAgent: HTMLSelectElement;
	histSearch: HTMLInputElement;
	histList: HTMLElement;
	histMeta: HTMLElement;
	histStorage: HTMLElement;
	sum: HTMLElement;
	sumRead: HTMLElement;
	sumWritten: HTMLElement;
	sumSearches: HTMLElement;
	top: HTMLElement;
	topSec: HTMLElement;
	live: HTMLElement;
	styleSel: HTMLSelectElement;
	moreBtn: HTMLButtonElement;
	lanes: HTMLElement;
	lanesMore: HTMLElement;
	empty: HTMLElement;
	demoLink: HTMLButtonElement;
	demo: HTMLElement;
	demoText: HTMLElement;
	demoTime: HTMLElement;
	demoFill: HTMLElement;
	demoMain: HTMLButtonElement;
	demoMainLabel: HTMLElement;
	demoClose: HTMLButtonElement;
	mini: HTMLCanvasElement;
	feed: HTMLElement;
	detailsBtn: HTMLButtonElement;
	playBtn: HTMLButtonElement;
	scrub: HTMLInputElement;
	speedSel: HTMLSelectElement;
	when: HTMLElement;
	pill: HTMLButtonElement;
	pillDot: HTMLElement;
	pillText: HTMLElement;
	resize: HTMLElement;
}

function iconButton(parent: HTMLElement, icon: string, label: string, onClick: (e: MouseEvent) => void, cls = ''): HTMLButtonElement {
	const b = parent.createEl('button', { cls: `clickable-icon ap-icon-btn ${cls}`.trim(), attr: { 'aria-label': label } });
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
}

function clock(ms: number): string {
	const s = Math.floor(ms / 1000);
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function setTextIfChanged(el: HTMLElement, text: string): void {
	if (el.textContent !== text) el.textContent = text;
}

function opText(parent: HTMLElement): OpText {
	const before = parent.appendChild(parent.doc.createTextNode(''));
	const note = parent.createSpan({ cls: 'ap-note' });
	const after = parent.appendChild(parent.doc.createTextNode(''));
	return { before, note, after };
}

/** Fill an OpText; returns the plain sentence for tooltips. */
function setOpText(o: OpText, op: PulseEvent['op'], path: string | undefined): string {
	const p = opParts(op, path);
	if (o.before.data !== p.before) o.before.data = p.before;
	if (o.note.textContent !== p.note) o.note.textContent = p.note;
	if (o.after.data !== p.after) o.after.data = p.after;
	return `${p.before}${p.note}${p.after}`;
}

/** Mini map position of a note in the unit square: stable hash layout. */
function miniNorm(path: string): Pt {
	const a = hash32(path);
	const b = hash32(`${path}#y`);
	return { x: 0.08 + ((a % 1000) / 1000) * 0.84, y: 0.12 + ((b % 1000) / 1000) * 0.76 };
}

/** Floating "Pulse monitor" window inside the Obsidian window. */
export class Monitor extends Component implements Surface {
	private root: HTMLElement | null = null;
	private els: Els | null = null;
	private session: Component | null = null;
	private rows = new Map<string, Row>();
	private order = new StableOrder();
	private slots: FeedSlot[] = [];
	private miniNodes: string[] = [];
	private miniKey = '';
	/** Static mini map layer needs a redraw (nodes, size, theme or pixel ratio changed). */
	private miniDirty = true;
	private miniDpr = 0;
	private miniW = 0;
	private miniH = 0;
	private miniBg: HTMLCanvasElement | null = null;
	private miniCache = new Map<string, Pt>();
	private faint = '';
	private dragMoved = false;
	private replayer: Replayer;
	private filterKey = '';
	private sumKey = '';
	private activeTab: 'live' | 'history' = 'live';
	private dismissedWarnCount = 0;
	private histTimer = 0;
	private histSeq = 0;
	private unregisterSurface: (() => void) | null = null;

	constructor(private readonly plugin: AgentPulsePlugin) {
		super();
		this.replayer = new Replayer(
			() => this.events(),
			(ev) => this.plugin.bus.replay(ev),
			// Replay steps every 50 ms; route through the plugin's 4 Hz UI throttle.
			() => this.plugin.scheduleUi(),
		);
	}

	get isOpen(): boolean {
		return !!this.root;
	}

	/** Buffered events that pass the agent filter. */
	private events(ms?: number): PulseEvent[] {
		const all = this.plugin.bus.recent(ms);
		const focus = this.plugin.focus;
		return focus === null ? all : all.filter((e) => e.agent === focus);
	}

	private get details(): boolean {
		return this.plugin.settings.monitor.details;
	}

	toggle(): void {
		if (this.isOpen) this.close();
		else this.show();
	}

	show(): void {
		// The pop-out window that held the monitor may have been closed.
		if (this.root && !this.root.isConnected) this.teardown();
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

	/** Theme changed: re-read the faint text colour for the mini map. */
	onThemeChange(): void {
		this.faint = '';
		this.miniDirty = true;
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
		this.slots = [];
		this.miniKey = '';
		this.miniDirty = true;
		this.miniBg = null;
		this.filterKey = '';
		this.sumKey = '';
		this.demoWasRunning = null;
		this.demoPct = '';
		if (this.histTimer) window.clearTimeout(this.histTimer);
		this.histTimer = 0;
	}

	onHistoryChanged(): void {
		if (this.isOpen && this.activeTab === 'history') void this.loadHistory();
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

		const header = root.createDiv({ cls: 'ap-mon-header' });
		const live = header.createSpan({ cls: 'ap-live-dot', attr: { 'aria-hidden': 'true' } });
		header.createSpan({ cls: 'ap-mon-title', text: t('monitorTitle') });
		const controls = header.createDiv({ cls: 'ap-mon-controls' });
		const styleSel = controls.createEl('select', { cls: 'dropdown ap-style-select', attr: { 'aria-label': t('effectStyle') } });
		styleSel.createEl('option', { value: 'match', text: t('matchShort') });
		const general = styleSel.createEl('optgroup', { attr: { label: t('fGeneral') } });
		for (const st of STYLES) general.createEl('option', { value: st, text: effectLabel(st) });
		const own = styleSel.createEl('optgroup', { attr: { label: t('fLook') } });
		for (const st of SIGNATURES) own.createEl('option', { value: st, text: effectLabel(st) });
		styleSel.addEventListener('change', () => {
			if (styleSel.value === 'match') this.plugin.setMatchLook(true);
			else this.plugin.setStyle(styleSel.value as EffectId);
		});
		const moreBtn = iconButton(controls, 'more-horizontal', t('moreOptions'), () => this.openMenu());
		iconButton(controls, 'x', t('close'), () => this.close());

		const body = root.createDiv({ cls: 'ap-mon-body' });
		const recNote = body.createDiv({ cls: 'ap-rec-note', text: t('recStatusNote') });
		const warn = body.createDiv({ cls: 'ap-warn is-hidden', attr: { role: 'status' } });
		setIcon(warn.createSpan({ cls: 'ap-warn-icon', attr: { 'aria-hidden': 'true' } }), 'alert-triangle');
		const warnText = warn.createSpan({ cls: 'ap-warn-text' });
		const warnDismiss = warn.createEl('button', { cls: 'clickable-icon ap-warn-close', attr: { 'aria-label': t('close') } });
		setIcon(warnDismiss, 'x');
		warnDismiss.addEventListener('click', () => {
			this.dismissedWarnCount = Math.max(this.dismissedWarnCount, this.activeNonHumanAgents(Date.now()).length);
			warn.addClass('is-hidden');
		});

		const tabs = body.createDiv({ cls: 'ap-tabs', attr: { role: 'tablist' } });
		const tabLive = tabs.createEl('button', { cls: 'ap-tab is-active', text: t('tabLive'), attr: { role: 'tab', 'aria-selected': 'true' } });
		const tabHistory = tabs.createEl('button', { cls: 'ap-tab', text: t('tabHistory'), attr: { role: 'tab', 'aria-selected': 'false' } });
		tabLive.addEventListener('click', () => this.switchTab('live'));
		tabHistory.addEventListener('click', () => this.switchTab('history'));

		const livePane = body.createDiv({ cls: 'ap-tab-pane' });
		const sum = livePane.createDiv({ cls: 'ap-sum', attr: { role: 'group', 'aria-label': t('session') } });
		const cell = (key: StrKey): HTMLElement => {
			const c = sum.createDiv({ cls: 'ap-sum-cell', attr: { 'aria-label': t(key) } });
			const n = c.createDiv({ cls: 'ap-sum-n', text: '0' });
			c.createDiv({ cls: 'ap-sum-label', text: t(key) });
			return n;
		};
		const sumRead = cell('sumRead');
		const sumWritten = cell('sumWritten');
		const sumSearches = cell('sumSearches');
		const filter = livePane.createDiv({ cls: 'ap-filter is-hidden', attr: { role: 'group', 'aria-label': t('agents') } });
		const lanes = livePane.createDiv({ cls: 'ap-lanes', attr: { role: 'list', 'aria-label': t('agents') } });
		const lanesMore = livePane.createDiv({ cls: 'ap-lanes-more' });
		const empty = livePane.createDiv({ cls: 'ap-empty' });
		setIcon(empty.createSpan({ cls: 'ap-empty-icon', attr: { 'aria-hidden': 'true' } }), 'activity');
		empty.createSpan({ cls: 'ap-empty-text', text: t('emptyTitle') });
		const demoLink = empty.createEl('button', { cls: 'ap-link', text: t('startDemo') });
		demoLink.addEventListener('click', () => this.plugin.toggleDemo());
		const connect = empty.createEl('button', { cls: 'ap-link ap-link-quiet', text: t('secConnect') });
		connect.addEventListener('click', () => this.plugin.openSettings());

		const details = livePane.createDiv({ cls: 'ap-details' });
		const miniSec = details.createDiv({ cls: 'ap-mon-section' });
		miniSec.createDiv({ cls: 'ap-mon-heading', text: t('miniMap') });
		const mini = miniSec.createEl('canvas', { cls: 'ap-mini', attr: { role: 'img', 'aria-label': t('miniMap') } });
		const topSec = details.createDiv({ cls: 'ap-mon-section' });
		topSec.createDiv({ cls: 'ap-mon-heading', text: t('topNotes') });
		const top = topSec.createDiv({ cls: 'ap-top', attr: { role: 'list' } });
		const feedSec = details.createDiv({ cls: 'ap-mon-section' });
		feedSec.createDiv({ cls: 'ap-mon-heading', text: t('recentEvents') });
		const feed = feedSec.createDiv({ cls: 'ap-feed', attr: { role: 'list' } });

		const replaySec = details.createDiv({ cls: 'ap-mon-section ap-replay-sec' });
		replaySec.createDiv({ cls: 'ap-mon-heading', text: t('replayHeading') });
		const replay = replaySec.createDiv({ cls: 'ap-replay' });
		const playBtn = iconButton(replay, 'play', t('replayPlay'), () => this.togglePlay());
		const scrub = replay.createEl('input', {
			cls: 'ap-scrub',
			type: 'range',
			attr: { min: '0', max: '1000', step: '1', value: '1000', 'aria-label': t('replayPosition') },
		});
		scrub.addEventListener('input', () => {
			const r = this.replayer.range();
			if (r) this.replayer.seek(r[0] + ((r[1] - r[0]) * Number(scrub.value)) / 1000);
		});
		const speedSel = replay.createEl('select', { cls: 'dropdown ap-speed', attr: { 'aria-label': t('replaySpeed') } });
		for (const sp of SPEEDS) speedSel.createEl('option', { value: String(sp), text: `${sp}×` });
		speedSel.value = String(this.replayer.speed);
		speedSel.addEventListener('change', () => (this.replayer.speed = Number(speedSel.value) || 1));
		const when = replay.createSpan({ cls: 'ap-when' });

		// History tab: lazy-loaded from disk only when opened.
		const histPane = body.createDiv({ cls: 'ap-tab-pane ap-hist-pane is-hidden' });
		const histControls = histPane.createDiv({ cls: 'ap-hist-controls' });
		const histRange = histControls.createEl('select', { cls: 'dropdown ap-hist-sel', attr: { 'aria-label': t('historyRange') } });
		for (const [val, key] of [
			['0.25', 'dur15m'],
			['1', 'dur1h'],
			['6', 'dur6h'],
			['24', 'dur24h'],
			['168', 'dur7d'],
			['720', 'dur30d'],
			['0', 'durAll'],
		] as const) histRange.createEl('option', { value: val, text: t(key) });
		histRange.value = String(s.retentionHours <= 720 ? s.retentionHours : 168);
		const histOp = histControls.createEl('select', { cls: 'dropdown ap-hist-sel', attr: { 'aria-label': t('historyOp') } });
		for (const [val, key] of [
			['all', 'filterAll'],
			['write', 'histOpWrite'],
			['read', 'histOpRead'],
			['search', 'histOpSearch'],
		] as const) histOp.createEl('option', { value: val, text: t(key) });
		const histAgent = histControls.createEl('select', { cls: 'dropdown ap-hist-sel', attr: { 'aria-label': t('agents') } });
		histAgent.createEl('option', { value: '', text: t('filterAll') });
		const histSearch = histPane.createEl('input', {
			cls: 'ap-hist-search',
			type: 'text',
			attr: { placeholder: t('historySearch'), spellcheck: 'false' },
		});
		const histMeta = histPane.createDiv({ cls: 'ap-hist-meta' });
		const histList = histPane.createDiv({ cls: 'ap-hist-list', attr: { role: 'list' } });
		const histFoot = histPane.createDiv({ cls: 'ap-hist-foot' });
		const histStorage = histFoot.createSpan({ cls: 'ap-hist-storage' });
		const histBtns = histFoot.createDiv({ cls: 'ap-hist-foot-btns' });
		const pruneBtn = histBtns.createEl('button', { cls: 'ap-mini-btn', text: t('pruneBtn') });
		pruneBtn.addEventListener('click', () => void this.plugin.pruneNow());
		const clearBtn = histBtns.createEl('button', { cls: 'ap-mini-btn mod-warning', text: t('clearBtn') });
		let clearArmed = false;
		clearBtn.addEventListener('click', () => {
			if (!clearArmed) {
				clearArmed = true;
				clearBtn.setText(t('clearConfirm'));
				window.setTimeout(() => {
					clearArmed = false;
					clearBtn.setText(t('clearBtn'));
				}, 4000);
				return;
			}
			clearArmed = false;
			clearBtn.setText(t('clearBtn'));
			void this.plugin.clearLog();
		});
		const scheduleHist = () => {
			if (this.histTimer) window.clearTimeout(this.histTimer);
			this.histTimer = window.setTimeout(() => {
				this.histTimer = 0;
				void this.loadHistory();
			}, 120);
		};
		histRange.addEventListener('change', () => void this.loadHistory());
		histOp.addEventListener('change', () => void this.loadHistory());
		histAgent.addEventListener('change', () => void this.loadHistory());
		histSearch.addEventListener('input', scheduleHist);

		// Demo strip: only while a demo is running or finished, until "Close demo".
		const demo = root.createDiv({ cls: 'ap-demo is-hidden', attr: { role: 'group', 'aria-label': t('startDemo') } });
		const demoHead = demo.createDiv({ cls: 'ap-demo-head' });
		demoHead.createSpan({ cls: 'ap-demo-dot', attr: { 'aria-hidden': 'true' } });
		const demoText = demoHead.createSpan({ cls: 'ap-demo-text' });
		const demoTime = demoHead.createSpan({ cls: 'ap-demo-time' });
		const demoFill = demo.createDiv({ cls: 'ap-demo-bar', attr: { 'aria-hidden': 'true' } }).createDiv({ cls: 'ap-demo-fill' });
		const demoActions = demo.createDiv({ cls: 'ap-demo-actions' });
		const demoMain = demoActions.createEl('button', { cls: 'ap-demo-btn' });
		const demoMainIcon = demoMain.createSpan({ cls: 'ap-demo-btn-icon', attr: { 'aria-hidden': 'true' } });
		const demoMainLabel = demoMain.createSpan({ cls: 'ap-demo-btn-label' });
		demoMain.addEventListener('click', () => (this.plugin.demo.running ? this.plugin.demo.stop() : this.plugin.startDemo()));
		const demoClose = demoActions.createEl('button', { cls: 'ap-demo-btn', attr: { 'aria-label': t('closeDemoTip') } });
		setIcon(demoClose.createSpan({ cls: 'ap-demo-btn-icon', attr: { 'aria-hidden': 'true' } }), 'x');
		demoClose.createSpan({ cls: 'ap-demo-btn-label', text: t('closeDemo') });
		demoClose.addEventListener('click', () => this.plugin.closeDemo());
		this.demoMainIcon = demoMainIcon;

		const footer = root.createDiv({ cls: 'ap-mon-footer' });
		const detailsBtn = footer.createEl('button', { cls: 'ap-details-toggle', attr: { 'aria-expanded': 'false', 'aria-label': t('details') } });
		setIcon(detailsBtn.createSpan({ cls: 'ap-details-chevron' }), 'chevron-right');
		detailsBtn.createSpan({ cls: 'ap-details-label', text: t('details') });
		detailsBtn.addEventListener('click', () => this.setDetails(!this.details));
		footer.createSpan({ cls: 'ap-footer-spacer' });
		const histFootQuick = footer.createEl('button', { cls: 'ap-details-toggle ap-footer-hist-btn', text: t('tabHistory') });
		histFootQuick.addEventListener('click', () => this.switchTab(this.activeTab === 'live' ? 'history' : 'live'));

		const pill = root.createEl('button', { cls: 'ap-mon-pill', attr: { 'aria-label': t('expand') } });
		const pillDot = pill.createSpan({ cls: 'ap-live-dot', attr: { 'aria-hidden': 'true' } });
		const pillText = pill.createSpan({ cls: 'ap-pill-text' });
		const resize = root.createDiv({ cls: 'ap-mon-resize', attr: { role: 'separator', tabindex: '0', 'aria-label': t('resizeTip') } });

		this.els = {
			filter,
			warn,
			warnText,
			recNote,
			tabLive,
			tabHistory,
			livePane,
			histPane,
			histRange,
			histOp,
			histAgent,
			histSearch,
			histList,
			histMeta,
			histStorage,
			sum,
			sumRead,
			sumWritten,
			sumSearches,
			top,
			topSec,
			live,
			styleSel,
			moreBtn,
			lanes,
			lanesMore,
			empty,
			demoLink,
			demo,
			demoText,
			demoTime,
			demoFill,
			demoMain,
			demoMainLabel,
			demoClose,
			mini,
			feed,
			detailsBtn,
			playBtn,
			scrub,
			speedSel,
			when,
			pill,
			pillDot,
			pillText,
			resize,
		};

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
		// Mini map size is cached here, so frames never read layout.
		const ro = new (root.win as typeof window).ResizeObserver(() => {
			this.miniW = mini.clientWidth;
			this.miniH = mini.clientHeight;
			this.miniDirty = true;
			this.plugin.animator.kick();
		});
		ro.observe(mini);
		session.register(() => ro.disconnect());
		this.unregisterSurface = this.plugin.animator.add(this);

		root.toggleClass('is-collapsed', s.monitor.collapsed);
		this.applyGeometry(false);
		this.refresh();
	}

	private openMenu(): void {
		const els = this.els;
		if (!els) return;
		const p = this.plugin;
		const s = p.settings;
		const paused = p.bus.paused;
		const menu = new Menu();
		menu.addItem((i) => i.setTitle(paused ? t('resume') : t('pause')).setIcon(paused ? 'play' : 'pause').onClick(() => p.togglePause()));
		menu.addItem((i) => i.setTitle(t('blurOn')).setIcon('eye-off').setChecked(s.blurNames).onClick(() => p.setBlur(!s.blurNames)));
		menu.addItem((i) => i.setTitle(t('copySummary')).setIcon('clipboard-list').onClick(() => void p.copySummary()));
		menu.addItem((i) => i.setTitle(t('details')).setIcon('panel-bottom-open').setChecked(s.monitor.details).onClick(() => this.setDetails(!this.details)));
		menu.addSeparator();
		if (p.demo.running) menu.addItem((i) => i.setTitle(t('stopDemo')).setIcon('square').onClick(() => p.demo.stop()));
		else menu.addItem((i) => i.setTitle(t('startDemo')).setIcon('sparkles').onClick(() => p.startDemo()));
		if (p.demoShown) menu.addItem((i) => i.setTitle(t('closeDemo')).setIcon('x').onClick(() => p.closeDemo()));
		menu.addItem((i) => i.setTitle(t('settings')).setIcon('settings').onClick(() => p.openSettings()));
		menu.addSeparator();
		menu.addItem((i) => i.setTitle(t('collapse')).setIcon('minus').onClick(() => this.setCollapsed(true)));
		menu.addItem((i) => i.setTitle(t('close')).setIcon('x').onClick(() => this.close()));
		const r = els.moreBtn.getBoundingClientRect();
		menu.showAtPosition({ x: r.left, y: r.bottom + 4, width: r.width }, els.moreBtn.doc);
	}

	setDetails(on: boolean): void {
		this.plugin.settings.monitor.details = on;
		void this.plugin.saveSettings();
		this.miniDirty = true;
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
		this.updateReplay();
	}

	/** Full refresh, batched by the plugin to at most 4 Hz. Touches only what changed. */
	refresh(): void {
		const root = this.root;
		const els = this.els;
		if (!root || !els) return;
		const now = Date.now();
		const p = this.plugin;
		const s = p.settings;
		const paused = p.bus.paused;
		const replaying = this.replayer.playing;
		const quiet = !paused && !replaying && now - p.lanes.lastEventAt > IDLE_MS;

		for (const dot of [els.live, els.pillDot]) {
			dot.toggleClass('is-paused', paused);
			dot.toggleClass('is-replay', replaying);
			dot.toggleClass('is-quiet', quiet);
		}
		els.live.setAttr('aria-label', paused ? t('statePaused') : replaying ? t('stateReplay') : t('stateLive'));
		setTextIfChanged(els.pillText, t('statusBar', { n: p.lanes.active(now).length }));
		const chosen = s.matchLook ? 'match' : s.style;
		if (els.styleSel.value !== chosen) els.styleSel.value = chosen;
		root.toggleClass('ap-blur-names', s.blurNames);
		root.toggleClass('ap-reduce-motion', p.motionReduced);
		root.toggleClass('has-details', s.monitor.details);
		root.toggleClass('is-compact', s.density === 'compact');
		els.detailsBtn.setAttr('aria-expanded', String(s.monitor.details));
		if (s.monitor.collapsed) return;

		this.updateDemo();
		this.updateStatusAndWarn(now);
		if (this.activeTab === 'history') return;
		this.renderFilter(now);
		this.renderSummary();
		this.renderLanes(p.visibleLanes(now, LANE_WINDOW_MS), now);
		this.updateReplay();
		if (!s.monitor.details) return;
		this.renderFeed(now);
		this.updateMiniNodes();
		this.drawMini(now);
	}

	private switchTab(tab: 'live' | 'history'): void {
		const els = this.els;
		if (!els || this.activeTab === tab) return;
		this.activeTab = tab;
		const isHist = tab === 'history';
		els.tabLive.toggleClass('is-active', !isHist);
		els.tabHistory.toggleClass('is-active', isHist);
		els.tabLive.setAttr('aria-selected', String(!isHist));
		els.tabHistory.setAttr('aria-selected', String(isHist));
		els.livePane.toggleClass('is-hidden', isHist);
		els.histPane.toggleClass('is-hidden', !isHist);
		if (isHist) void this.loadHistory();
		else this.refresh();
	}

	private activeNonHumanAgents(now: number): string[] {
		const seen = new Set<string>();
		for (const l of this.plugin.lanes.active(now, 5 * 60_000)) {
			if (l.agent !== 'human' && !l.sub) seen.add(l.agent);
		}
		return [...seen].sort();
	}

	private updateStatusAndWarn(now: number): void {
		const els = this.els;
		if (!els) return;
		const paused = this.plugin.bus.paused;
		setTextIfChanged(els.recNote, t(paused ? 'recStatusPaused' : 'recStatusNote'));
		els.recNote.toggleClass('is-paused', paused);
		const threshold = this.plugin.settings.multiAgentWarnAt;
		const agents = this.activeNonHumanAgents(now);
		const showWarn = threshold > 0 && agents.length >= threshold && agents.length > this.dismissedWarnCount;
		if (agents.length < threshold) this.dismissedWarnCount = 0;
		els.warn.toggleClass('is-hidden', !showWarn);
		if (showWarn) {
			const list = agents.map((a) => shortName(a)).join(', ');
			setTextIfChanged(els.warnText, t('multiAgentWarn', { n: agents.length, agents: list }));
		}
	}

	private async loadHistory(): Promise<void> {
		const els = this.els;
		if (!els || !this.root) return;
		const seq = ++this.histSeq;
		const hours = Number(els.histRange.value);
		const sinceMs = Number.isFinite(hours) && hours > 0 ? hours * 3_600_000 : 0;
		const op = els.histOp.value as HistoryOpFilter;
		const agent = els.histAgent.value || null;
		const search = els.histSearch.value;
		const [res, storage] = await Promise.all([
			this.plugin.queryHistory({ sinceMs, op, agent, search, limit: 150 }),
			this.plugin.getStorageStats(),
		]);
		if (seq !== this.histSeq || !this.els) return;

		// Keep agent dropdown synced while preserving selection.
		const curAgent = els.histAgent.value;
		const opts = ['', ...res.agents];
		const existing = Array.from(els.histAgent.options).map((o) => o.value);
		if (existing.join('|') !== opts.join('|')) {
			els.histAgent.empty();
			els.histAgent.createEl('option', { value: '', text: t('filterAll') });
			for (const a of res.agents) els.histAgent.createEl('option', { value: a, text: displayName(a) });
			els.histAgent.value = opts.includes(curAgent) ? curAgent : '';
		}

		setTextIfChanged(
			els.histMeta,
			res.truncated ? t('historyCountMore', { n: res.events.length, total: res.totalMatched }) : t('historyCount', { n: res.totalMatched }),
		);
		const capStr = formatBytes(this.plugin.settings.maxLogBytes);
		setTextIfChanged(els.histStorage, t('storageBrief', { used: formatBytes(storage.pulseBytes), cap: capStr }));

		els.histList.empty();
		if (res.events.length === 0) {
			els.histList.createDiv({ cls: 'ap-hist-empty', text: t('historyEmpty') });
			return;
		}
		const now = Date.now();
		const blur = this.plugin.settings.blurNames;
		for (const ev of res.events) {
			const item = els.histList.createEl('button', { cls: 'ap-hist-item', attr: { role: 'listitem' } });
			item.setCssProps({ '--ap-color': this.plugin.colorFor(ev.agent, ev.sub) });
			item.createSpan({ cls: 'ap-dot', attr: { 'aria-hidden': 'true' } });
			const body = item.createSpan({ cls: 'ap-hist-body' });
			const top = body.createSpan({ cls: 'ap-hist-top' });
			top.createSpan({ cls: 'ap-hist-agent', text: displayName(ev.agent) });
			const op = opText(top.createSpan({ cls: 'ap-hist-op' }));
			const sentence = setOpText(op, ev.op, ev.path);
			op.before.data = ` ${op.before.data}`;
			const metaParts: string[] = [];
			if (ev.tool) metaParts.push(ev.tool);
			if (ev.model) metaParts.push(ev.model);
			if (metaParts.length > 0) body.createSpan({ cls: 'ap-hist-sub', text: metaParts.join(' · ') });
			const timeEl = item.createSpan({ cls: 'ap-feed-time', text: timeAgo(ev.ts, now) });
			timeEl.setAttr('aria-label', new Date(ev.ts).toLocaleString());
			item.setAttr('aria-label', blur ? displayName(ev.agent) : `${displayName(ev.agent)} ${sentence}`);
			if (ev.path) item.addEventListener('click', () => this.plugin.openNote(ev.path!));
			else item.addClass('is-static');
		}
	}

	/** One button per agent seen lately; only when there is something to choose. */
	private renderFilter(now: number): void {
		const els = this.els;
		if (!els) return;
		const p = this.plugin;
		const colors = new Map<string, string>();
		for (const l of p.lanes.active(now, LANE_WINDOW_MS)) if (!l.sub || !colors.has(l.agent)) colors.set(l.agent, p.colorFor(l.agent));
		if (p.focus !== null && !colors.has(p.focus)) colors.set(p.focus, p.colorFor(p.focus));
		const names = [...colors.keys()].sort();
		const on = names.length > 1 || p.focus !== null;
		els.filter.toggleClass('is-hidden', !on);
		const key = on ? `${p.focus ?? ''}|${names.map((n) => n + (colors.get(n) ?? '')).join(',')}` : '';
		if (key === this.filterKey) return;
		this.filterKey = key;
		const active = els.filter.doc.activeElement;
		const refocus = active instanceof HTMLElement && els.filter.contains(active) ? (active.dataset.agent ?? '') : null;
		els.filter.empty();
		if (!on) return;
		const add = (agent: string | null, text: string, tip: string) => {
			const pressed = p.focus === agent;
			const b = els.filter.createEl('button', { cls: 'ap-filter-btn', attr: { 'aria-pressed': String(pressed), 'aria-label': tip, 'data-agent': agent ?? '' } });
			if (agent !== null) {
				b.setCssProps({ '--ap-color': colors.get(agent) ?? '' });
				b.createSpan({ cls: 'ap-dot', attr: { 'aria-hidden': 'true' } });
			}
			b.createSpan({ cls: 'ap-filter-text', text });
			b.addEventListener('click', () => p.setFocus(pressed ? null : agent));
			if (refocus === (agent ?? '')) b.focus();
		};
		add(null, t('filterAll'), t('filterAll'));
		for (const n of names) add(n, shortName(n), t('filterTip', { agent: displayName(n) }));
	}

	private renderSummary(): void {
		const els = this.els;
		if (!els) return;
		const p = this.plugin;
		const s = p.settings;
		const key = `${p.demoShown ? 1 : 0}|${p.stats.version}|${p.focus ?? ''}|${s.monitor.details ? 1 : 0}`;
		if (key === this.sumKey) return;
		this.sumKey = key;
		const sum = p.stats.summary(p.focus, TOP_NOTES);
		els.sum.toggleClass('is-hidden', !p.stats.names.length);
		setTextIfChanged(els.sumRead, String(sum.read));
		setTextIfChanged(els.sumWritten, String(sum.written));
		setTextIfChanged(els.sumSearches, String(sum.searches));
		els.topSec.toggleClass('is-hidden', !sum.top.length);
		if (!s.monitor.details) return;
		els.top.empty();
		const max = sum.top[0] ? sum.top[0].reads + sum.top[0].writes : 1;
		for (const n of sum.top) this.topRow(els.top, n, max);
	}

	private topRow(parent: HTMLElement, n: NoteStat, max: number): void {
		const total = n.reads + n.writes;
		const tip = `${t('readsTip', { n: n.reads })}, ${t('writesTip', { n: n.writes })}`;
		const row = parent.createDiv({ cls: 'ap-top-item', attr: { role: 'listitem' } });
		const b = row.createEl('button', { cls: 'ap-top-btn', attr: { 'aria-label': tip } });
		b.setCssProps({ '--ap-p': `${Math.round((total / max) * 100)}%`, '--ap-w': `${Math.round((n.writes / total) * 100)}%` });
		b.createSpan({ cls: 'ap-note ap-top-name', text: noteName(n.path) });
		b.createSpan({ cls: 'ap-top-n', text: String(total) });
		b.createSpan({ cls: 'ap-top-bar', attr: { 'aria-hidden': 'true' } });
		b.addEventListener('click', () => this.plugin.openNote(n.path));
	}

	private demoMainIcon: HTMLElement | null = null;
	private demoWasRunning: boolean | null = null;
	private demoPct = '';

	/** Demo strip: state label, m:ss counter, progress bar, Stop/Start and Close. */
	private updateDemo(): void {
		const els = this.els;
		if (!els) return;
		const p = this.plugin;
		els.demo.toggleClass('is-hidden', !p.demoShown);
		if (!p.demoShown) return;
		const running = p.demo.running;
		const ms = p.demo.elapsed();
		els.demo.toggleClass('is-running', running);
		setTextIfChanged(els.demoText, running ? t('demoRunning') : t('demoDone'));
		setTextIfChanged(els.demoTime, `${clock(ms)} / ${clock(DEMO_MS)}`);
		const pct = `${Math.round((ms / DEMO_MS) * 100)}%`;
		if (pct !== this.demoPct) {
			this.demoPct = pct;
			els.demoFill.setCssProps({ '--ap-p': pct });
		}
		if (this.demoWasRunning !== running) {
			this.demoWasRunning = running;
			if (this.demoMainIcon) setIcon(this.demoMainIcon, running ? 'square' : 'play');
			els.demoMain.setAttr('aria-label', running ? t('stopDemo') : t('startDemo'));
		}
		setTextIfChanged(els.demoMainLabel, running ? t('stopDemo') : t('startDemo'));
	}

	/** Per-second update: idle fading, busy bars, sparklines, time-ago labels. */
	tick(now: number): void {
		const els = this.els;
		if (!this.root || !els || this.plugin.settings.monitor.collapsed) return;
		this.updateDemo();
		for (const [lane, row] of this.rows) {
			const st = this.plugin.lanes.lanes.get(lane);
			if (!st) continue;
			this.setActivity(row, st, now);
			if (this.details) this.drawSpark(row.spark, st, now);
		}
		if (this.details) for (const f of this.slots) if (f.id >= 0) setTextIfChanged(f.time, timeAgo(f.ts, now));
		setTextIfChanged(els.pillText, t('statusBar', { n: this.plugin.lanes.active(now).length }));
	}

	private setActivity(row: Row, lane: LaneState, now: number): void {
		const age = now - lane.lastTs;
		row.el.toggleClass('is-busy', age < BUSY_MS && !lane.ended);
		row.el.toggleClass('ap-idle', age > IDLE_MS);
	}

	private renderLanes(active: LaneState[], now: number): void {
		const els = this.els;
		if (!els) return;
		const { shown, extra } = this.order.pick(active, (l) => l.lane, this.details ? DETAIL_ROWS : COMPACT_ROWS);
		els.empty.toggleClass('is-hidden', shown.length > 0);
		els.lanes.toggleClass('is-hidden', shown.length === 0);
		els.lanesMore.toggleClass('is-hidden', extra === 0);
		if (extra) els.lanesMore.setText(t('captionMore', { n: extra }));
		const keep = new Set(shown.map((l) => l.lane));
		for (const [k, r] of this.rows) {
			if (!keep.has(k)) {
				r.el.remove();
				this.rows.delete(k);
			}
		}
		shown.forEach((lane, i) => {
			const row = this.rows.get(lane.lane) ?? this.createRow(lane.lane);
			this.updateRow(row, lane);
			this.setActivity(row, lane, now);
			// Move only when the order really changed: moving restarts CSS animations.
			const at = els.lanes.children[i] ?? null;
			if (at !== row.el) els.lanes.insertBefore(row.el, at);
			if (this.details) this.drawSpark(row.spark, lane, now);
		});
	}

	private createRow(lane: string): Row {
		const el = createDiv({ cls: 'ap-lane', attr: { role: 'listitem' } });
		const icon = el.createSpan({ cls: 'ap-op', attr: { 'aria-hidden': 'true' } });
		const head = el.createDiv({ cls: 'ap-lane-head' });
		const name = head.createSpan({ cls: 'ap-lane-name' });
		const badge = head.createSpan({ cls: 'ap-badge' });
		const counts = el.createDiv({ cls: 'ap-counts' });
		const count = (icon: string): [HTMLElement, Text] => {
			const c = counts.createSpan({ cls: 'ap-count' });
			setIcon(c.createSpan({ cls: 'ap-count-icon', attr: { 'aria-hidden': 'true' } }), icon);
			return [c, c.appendChild(c.doc.createTextNode('0'))];
		};
		const [readsEl, reads] = count('eye');
		const [writesEl, writes] = count('pencil');
		const noteEl = el.createEl('button', { cls: 'ap-lane-note' });
		const op = opText(noteEl);
		const spark = el.createEl('canvas', { cls: 'ap-spark', attr: { role: 'img', 'aria-label': t('sparkTip') } });
		const act = el.createSpan({ cls: 'ap-activity', attr: { 'aria-hidden': 'true' } });
		for (let i = 0; i < 3; i++) act.createSpan();
		const row: Row = { el, icon, line: noteEl, path: null, name, badge, readsEl, reads, writesEl, writes, ...op, spark, sig: '' };
		noteEl.addEventListener('click', () => {
			if (row.path) this.plugin.openNote(row.path);
		});
		this.rows.set(lane, row);
		return row;
	}

	private updateRow(row: Row, lane: LaneState): void {
		const blur = this.plugin.settings.blurNames;
		const sig = [lane.color, lane.label, lane.subType ?? '', lane.op, lane.path ?? '', lane.reads, lane.writes, blur ? 1 : 0].join('|');
		if (sig === row.sig) return;
		row.sig = sig;
		row.el.setCssProps({ '--ap-color': lane.color });
		row.path = lane.path ?? null;
		row.line.tabIndex = lane.path ? 0 : -1;
		row.el.toggleClass('is-write', lane.op === 'write' || lane.op === 'create' || lane.op === 'rename' || lane.op === 'delete');
		if (row.icon.dataset.icon !== lane.op) {
			row.icon.dataset.icon = lane.op;
			setIcon(row.icon, OP_ICONS[lane.op]);
		}
		row.name.setText(lane.sub ? displayName(lane.agent) : lane.label);
		row.name.setAttr('aria-label', lane.label);
		const badge = lane.sub ? (lane.subType ?? t('subagent')) : '';
		row.badge.setText(badge);
		row.badge.setAttr('aria-label', badge);
		row.badge.toggleClass('is-hidden', !badge);
		row.reads.data = String(lane.reads);
		row.writes.data = String(lane.writes);
		for (const [el, tip, n] of [
			[row.readsEl, 'readsTip', lane.reads],
			[row.writesEl, 'writesTip', lane.writes],
		] as const) {
			el.setAttr('aria-label', t(tip, { n }));
		}
		const full = setOpText(row, lane.op, lane.path);
		row.line.setAttr('aria-label', blur ? row.before.data.trim() : full);
	}

	private drawSpark(canvas: HTMLCanvasElement, lane: LaneState, now: number): void {
		// Fixed CSS size (.ap-spark): reading clientWidth here would force a layout per row.
		const w = SPARK_W;
		const h = SPARK_H;
		const ctx = prepareCanvas(canvas, w, h, this.plugin.animator.caps.dpr);
		if (!ctx) return;
		const vals = this.plugin.lanes.spark(lane, now);
		let max = 1;
		for (const v of vals) if (v > max) max = v;
		const bw = w / vals.length;
		ctx.fillStyle = lane.color;
		ctx.globalAlpha = 0.2;
		ctx.fillRect(0, h - 1, w, 1);
		ctx.globalAlpha = 0.85;
		vals.forEach((v, i) => {
			if (!v) return;
			const bh = Math.max(2, (v / max) * (h - 2));
			ctx.fillRect(i * bw, h - bh, Math.max(1, bw - 0.5), bh);
		});
		ctx.globalAlpha = 1;
	}

	/** Recent events in a fixed pool of rows: only rows whose event changed are rewritten. */
	private renderFeed(now: number): void {
		const els = this.els;
		if (!els) return;
		const evs = this.events().slice(-FEED_SIZE).reverse();
		const blur = this.plugin.settings.blurNames;
		evs.forEach((ev, i) => {
			const slot = this.slots[i] ?? this.createSlot(els.feed);
			slot.el.removeClass('is-hidden');
			setTextIfChanged(slot.time, timeAgo(ev.ts, now));
			const key = ev.id * 2 + (blur ? 1 : 0);
			if (slot.id === key) return;
			slot.id = key;
			slot.ts = ev.ts;
			slot.path = ev.path ?? null;
			slot.el.setCssProps({ '--ap-color': ev.color });
			slot.agent.setText(ev.label);
			const sentence = setOpText(slot, ev.op, ev.path);
			slot.before.data = ` ${slot.before.data}`;
			slot.el.setAttr('aria-label', blur ? ev.label : `${ev.label} ${sentence}`);
			slot.el.toggleClass('is-static', !ev.path);
			slot.el.tabIndex = ev.path ? 0 : -1;
		});
		for (let i = evs.length; i < this.slots.length; i++) {
			const slot = this.slots[i];
			if (!slot) continue;
			slot.el.addClass('is-hidden');
			slot.id = -1;
		}
	}

	private createSlot(feed: HTMLElement): FeedSlot {
		const el = feed.createEl('button', { cls: 'ap-feed-item', attr: { role: 'listitem' } });
		el.createSpan({ cls: 'ap-dot', attr: { 'aria-hidden': 'true' } });
		const text = el.createSpan({ cls: 'ap-feed-text' });
		const agent = text.createSpan({ cls: 'ap-feed-agent' });
		const op = opText(text);
		const time = el.createSpan({ cls: 'ap-feed-time' });
		const slot: FeedSlot = { el, time, agent, ...op, id: -1, ts: 0, path: null };
		el.addEventListener('click', () => {
			if (slot.path) this.plugin.openNote(slot.path);
		});
		this.slots.push(slot);
		return slot;
	}

	private updateReplay(): void {
		const els = this.els;
		if (!els) return;
		const r = this.replayer.range();
		const playing = this.replayer.playing;
		setButton(els.playBtn, playing ? 'pause' : 'play', playing ? t('replayPause') : t('replayPlay'));
		els.playBtn.disabled = !r;
		els.scrub.disabled = !r;
		this.root?.toggleClass('is-replay', playing);
		if (!r) {
			els.when.setText('');
			els.when.setAttr('aria-label', t('replayEmpty'));
			return;
		}
		const span = Math.max(1, r[1] - r[0]);
		const at = playing || this.replayer.cursor ? Math.max(r[0], Math.min(r[1], this.replayer.cursor || r[1])) : r[1];
		els.scrub.value = String(Math.round(((at - r[0]) / span) * 1000));
		els.when.setText(timeAgo(at, Date.now()));
		els.when.setAttr('aria-label', new Date(at).toLocaleTimeString());
	}

	// --- mini map (Surface) ---

	private updateMiniNodes(): void {
		const recent = this.events(5 * 60_000);
		const seen = new Set<string>();
		const nodes: string[] = [];
		for (let i = recent.length - 1; i >= 0 && nodes.length < MINI_NODES; i--) {
			const path = recent[i]?.path;
			if (path && !seen.has(path)) {
				seen.add(path);
				nodes.push(path);
			}
		}
		const key = nodes.join('\n');
		if (key !== this.miniKey) {
			this.miniKey = key;
			this.miniNodes = nodes;
			this.miniDirty = true;
		}
	}

	private miniProject = (path: string, out: Pt): boolean => {
		let n = this.miniCache.get(path);
		if (!n) {
			if (this.miniCache.size > 2000) this.miniCache.clear();
			n = miniNorm(path);
			this.miniCache.set(path, n);
		}
		out.x = n.x * this.miniW;
		out.y = n.y * this.miniH;
		return true;
	};

	/** Static layer (notes and their links) is rendered once per change, then stamped each frame. */
	private renderMiniBg(w: number, h: number, dpr: number): HTMLCanvasElement | null {
		const root = this.root;
		if (!root) return null;
		if (!this.miniDirty && this.miniDpr === dpr && this.miniBg) return this.miniBg;
		this.miniDirty = false;
		this.miniDpr = dpr;
		if (!this.faint) this.faint = root.win.getComputedStyle(root).getPropertyValue('--text-faint').trim() || '#888888';
		const bg = (this.miniBg ??= createEl('canvas'));
		const ctx = prepareCanvas(bg, w, h, dpr);
		if (!ctx) return null;
		const links = this.plugin.app.metadataCache.resolvedLinks;
		const pts = this.miniNodes.map((path) => {
			const pt = { x: 0, y: 0 };
			this.miniProject(path, pt);
			return { path, pt };
		});
		ctx.strokeStyle = this.faint;
		ctx.globalAlpha = 0.35;
		ctx.lineWidth = 0.6;
		ctx.beginPath();
		for (let i = 0; i < pts.length; i++) {
			for (let j = i + 1; j < pts.length; j++) {
				const A = pts[i];
				const B = pts[j];
				if (A && B && (links[A.path]?.[B.path] || links[B.path]?.[A.path])) {
					ctx.moveTo(A.pt.x, A.pt.y);
					ctx.lineTo(B.pt.x, B.pt.y);
				}
			}
		}
		ctx.stroke();
		ctx.globalAlpha = 0.8;
		ctx.fillStyle = this.faint;
		ctx.beginPath();
		for (const { pt } of pts) {
			ctx.moveTo(pt.x + 1.8, pt.y);
			ctx.arc(pt.x, pt.y, 1.8, 0, Math.PI * 2);
		}
		ctx.fill();
		ctx.globalAlpha = 1;
		return bg;
	}

	private drawMini(now: number): boolean | 'slow' {
		const canvas = this.els?.mini;
		const w = this.miniW;
		const h = this.miniH;
		if (!canvas || !this.root || !this.details || this.plugin.settings.monitor.collapsed || !w || !h) return false;
		const caps = this.plugin.animator.caps;
		const bg = this.renderMiniBg(w, h, caps.dpr);
		const ctx = prepareCanvas(canvas, w, h, caps.dpr);
		if (!ctx || !bg) return false;
		ctx.drawImage(bg, 0, 0, w, h);
		const scene = this.plugin.scene;
		drawScene(ctx, scene, this.miniProject, now, { unit: 0.6, caps });
		return scene.moving(now) || (scene.alive(now) && 'slow');
	}

	draw(now: number): boolean | 'slow' {
		return this.drawMini(now);
	}
}
