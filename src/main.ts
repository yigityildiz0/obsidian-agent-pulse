import { FileSystemAdapter, Notice, Plugin, TAbstractFile, TFile } from 'obsidian';
import { existsSync, promises as fsp } from 'fs';
import { homedir } from 'os';
import { join } from 'path';
import { displayName, laneLabel, noteName } from './agents';
import { PulseBus, type PulseEvent } from './bus';
import { colorFor as computeColor, parseCssColor, toHex } from './colors';
import { Demo } from './demo';
import { Animator } from './effects/Animator';
import type { QualityPref } from './effects/quality';
import { Scene, type StyleOpts } from './effects/Scene';
import { baseOf, effectFor, type EffectId } from './effects/registry';
import { LANGS, resolveLang, setLang, t } from './i18n';
import { LaneTracker, type LaneState } from './lanes';
import { OverlayManager } from './overlays/OverlayManager';
import { globToRegExp, isExcluded, parseLine, type Op, type ProtocolEvent } from './protocol';
import { FileTail } from './sources/FileTail';
import { SourceLoop } from './sources/SourceLoop';
import { SessionStats } from './stats';
import { DEFAULTS, planConfig, mergeSettings, type PulseSettings } from './settings';
import { measureLogStorage, pruneLogs, readHistoryEvents, type HistoryQuery, type HistoryResult, type LogStorageStats, type PruneResult } from './storage';
import { throttle, type Throttled, type Timers } from './ui/limits';
import { Monitor } from './ui/Monitor';
import { PulseSettingTab, openHookModal } from './ui/SettingsTab';

const DIR = '.agent-pulse';
const HISTORY_BYTES = 256 * 1024;
/** Vault events wait this long so a slower agent report for the same file can suppress them. */
const VAULT_DELAY_MS = 700;
const VAULT_EXTS = new Set(['md', 'canvas', 'base']);
/** Monitor, captions and status bar refresh at most this often (4 Hz). */
const UI_MS = 250;

const TIMERS: Timers = { set: (cb, ms) => window.setTimeout(cb, ms), clear: (id) => window.clearTimeout(id), now: () => Date.now() };

export interface AgentPulseApi {
	version: 1;
	on(cb: (ev: PulseEvent) => void): () => void;
	recent(ms?: number): PulseEvent[];
	colorFor(agent: string, sub?: string): string;
	/** `look` = the look the caller draws in; with matching on, the answer is the effect made for it. */
	style(look?: string): { name: EffectId; durationMs: number; intensity: number };
	/** `info.look` tells which look the view shows (for the recommendations in the settings). */
	claimNative(viewType: string, info?: { look?: () => string }): () => void;
}

export default class AgentPulsePlugin extends Plugin {
	settings: PulseSettings = DEFAULTS;
	bus!: PulseBus;
	lanes = new LaneTracker();
	scene!: Scene;
	animator!: Animator;
	overlays!: OverlayManager;
	monitor!: Monitor;
	demo!: Demo;
	api!: AgentPulseApi;

	private vaultBase: string | null = null;
	/** Exclude regexes exposed for bounded history filtering. */
	excludeRes: RegExp[] = [];
	/** Only this agent is shown; null = everyone. Not stored. */
	focus: string | null = null;
	private liveStats = new SessionStats();
	private demoStats = new SessionStats();
	private source: SourceLoop | null = null;
	private ui: Throttled | null = null;
	private vaultTimers = new Set<number>();
	private claims = new Map<string, number>();
	private colorCache = new Map<string, string>();
	private background = '#1E1E1E';
	private reducedMotion = false;
	private statusEl: HTMLElement | null = null;
	private limitedNotified = false;

	async onload(): Promise<void> {
		this.settings = mergeSettings(await this.loadData());
		if (this.settings.language !== 'auto' && !LANGS.some((l) => l.code === this.settings.language)) this.settings.language = 'auto';
		setLang(resolveLang(this.settings.language));
		const adapter = this.app.vault.adapter;
		this.vaultBase = adapter instanceof FileSystemAdapter ? adapter.getBasePath() : null;
		this.applyExclude();

		const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
		this.reducedMotion = mql.matches;
		const onMotion = () => {
			this.reducedMotion = mql.matches;
			this.applyStyle();
		};
		mql.addEventListener('change', onMotion);
		this.register(() => mql.removeEventListener('change', onMotion));

		const nav = navigator as Navigator & { deviceMemory?: number };
		this.animator = new Animator(this.settings.quality, { cores: nav.hardwareConcurrency, memoryGb: nav.deviceMemory }, () => this.applyQuality());
		this.scene = new Scene(this.styleOpts());
		this.applyQuality();
		this.register(() => this.animator.destroy());
		this.registerDomEvent(activeDocument, 'visibilitychange', () => {
			if (!activeDocument.hidden) this.animator.kick();
		});
		this.ui = throttle(
			() => {
				this.monitor.refresh();
				this.overlays.renderCaptions(Date.now());
				this.updateStatus();
			},
			UI_MS,
			TIMERS,
		);
		this.bus = new PulseBus({
			colorFor: (a, s) => this.colorFor(a, s),
			label: (a, st, s) => laneLabel(a, st, s),
			links: () => this.app.metadataCache.resolvedLinks,
			broadcast: (ev) => this.app.workspace.trigger('agent-pulse:event', ev),
			now: () => Date.now(),
		});
		this.bus.paused = this.pauseFlagExists();
		this.register(this.bus.on((ev) => this.onPulse(ev)));
		this.demo = new Demo(this.app, (e) => this.handleEvent(e), () => {
			new Notice(t('noticeDemoStop'));
			this.scheduleUi();
		});
		this.register(() => this.demo.stop(true));

		this.api = {
			version: 1,
			on: (cb) => this.bus.on(cb),
			recent: (ms) => this.bus.recent(ms),
			colorFor: (agent, sub) => this.colorFor(agent, sub),
			style: (look) => ({ name: look === undefined ? baseOf(this.settings.style) : effectFor(this.settings.style, this.settings.matchLook, look), durationMs: this.settings.durationMs, intensity: this.settings.intensity }),
			claimNative: (viewType, info) => this.claimNative(viewType, info),
		};

		this.overlays = new OverlayManager(this);
		this.register(() => this.overlays.destroy());
		this.monitor = this.addChild(new Monitor(this));

		this.statusEl = this.addStatusBarItem();
		this.statusEl.addClass('ap-status', 'mod-clickable');
		this.registerDomEvent(this.statusEl, 'click', () => this.monitor.toggle());
		this.addRibbonIcon('activity', t('ribbon'), () => this.monitor.toggle());

		this.addCommand({ id: 'toggle-monitor', name: t('cmdToggleMonitor'), callback: () => this.monitor.toggle() });
		this.addCommand({ id: 'toggle-pause', name: t('cmdPause'), callback: () => this.togglePause() });
		this.addCommand({ id: 'toggle-demo', name: t('cmdDemo'), callback: () => this.toggleDemo() });
		this.addCommand({ id: 'copy-hook-snippet', name: t('cmdSnippet'), callback: () => openHookModal(this.app) });
		this.addCommand({ id: 'copy-session-summary', name: t('copySummary'), callback: () => void this.copySummary() });
		this.addSettingTab(new PulseSettingTab(this.app, this));

		this.registerEvent(this.app.workspace.on('layout-change', () => this.overlays.refresh()));
		this.registerEvent(this.app.workspace.on('css-change', () => this.recolor()));
		this.registerInterval(window.setInterval(() => this.tick(), 1000));
		this.register(() => {
			this.stopSources();
			this.ui?.cancel();
			for (const id of this.vaultTimers) window.clearTimeout(id);
			this.vaultTimers.clear();
		});

		this.app.workspace.onLayoutReady(() => {
			this.background = this.readBackground();
			this.colorCache.clear();
			if (this.settings.legacyCortex === undefined && this.vaultBase) {
				this.settings.legacyCortex = existsSync(join(this.vaultBase, '.cortex', 'activity.jsonl'));
				void this.saveSettings();
			}
			this.registerVaultEvents();
			void this.writeVaultConfig().finally(() => this.restartSources());
			this.overlays.refresh();
			if (this.settings.monitor.open) this.monitor.show();
			this.updateStatus();
			// Lazy startup compaction so disk usage never exceeds the user's configured limits.
			if (this.vaultBase && this.isVaultSetUp()) {
				void pruneLogs(this.vaultBase, this.settings.retentionHours, this.settings.maxLogBytes).catch(() => {});
			}
		});
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}

	/** Every setting back to its default; the monitor keeps its place and the excluded paths stay (privacy). */
	async resetSettings(): Promise<void> {
		const { exclude, monitor, legacyCortex } = this.settings;
		this.settings = { ...mergeSettings({}), exclude, monitor };
		if (legacyCortex !== undefined) this.settings.legacyCortex = legacyCortex;
		await this.saveSettings();
		this.animator.setQuality(this.settings.quality);
		this.applyStyle();
		this.applyLanguage();
		this.recolor();
		this.restartSources();
	}

	// --- events ---

	/** Single entry point for every source: privacy filter, then the bus. */
	handleEvent(e: ProtocolEvent, meta: { label?: string; history?: boolean } = {}): void {
		if (e.path && isExcluded(e.path, this.excludeRes)) return;
		if (e.from && isExcluded(e.from, this.excludeRes)) delete e.from;
		this.bus.ingest(e, meta);
	}

	private onPulse(ev: PulseEvent): void {
		const now = Date.now();
		if (!ev.replay) this.lanes.update(ev, now);
		if (!ev.replay) (ev.session === 'demo' ? this.demoStats : this.liveStats).add(ev);
		if (ev.path && (this.focus === null || ev.agent === this.focus)) {
			this.scene.add(ev, now);
			this.animator.kick();
		}
		this.scheduleUi();
	}

	private registerVaultEvents(): void {
		const queue = (op: Op, file: TAbstractFile, from?: string) => {
			if (!this.settings.enabled || !this.settings.showVaultChanges || !(file instanceof TFile) || !VAULT_EXTS.has(file.extension)) return;
			const path = file.path;
			const at = Date.now();
			const id = window.setTimeout(() => {
				this.vaultTimers.delete(id);
				if (this.bus.agentPaths.suppresses(path, at)) return;
				const e: ProtocolEvent = { v: 1, ts: at, agent: 'human', op, path };
				if (from) e.from = from;
				this.handleEvent(e, { label: t('vaultChange') });
			}, VAULT_DELAY_MS);
			this.vaultTimers.add(id);
		};
		this.registerEvent(this.app.vault.on('modify', (f) => queue('write', f)));
		this.registerEvent(this.app.vault.on('create', (f) => queue('create', f)));
		this.registerEvent(this.app.vault.on('delete', (f) => queue('delete', f)));
		this.registerEvent(this.app.vault.on('rename', (f, old) => queue('rename', f, old)));
	}

	// --- sources ---

	private eventsPath(name = 'events.jsonl'): string | null {
		return this.vaultBase ? join(this.vaultBase, DIR, name) : null;
	}

	restartSources(): void {
		this.stopSources();
		const base = this.vaultBase;
		if (!this.settings.enabled || !base) return;
		// After a restart (settings changed) the log tail is read again: skip what is already in the buffer.
		const known = this.bus.ring.last()?.ts ?? -Infinity;
		const onLine = (line: string, history: boolean) => {
			const e = parseLine(line, Date.now());
			if (e && !(history && e.ts <= known)) this.handleEvent(e, { history });
		};
		const tails: FileTail[] = [];
		const dirs = [join(base, DIR)];
		const primary = this.eventsPath();
		const rotated = this.eventsPath('events.1.jsonl');
		if (primary && rotated) {
			tails.push(new FileTail(primary, { rotatedPath: rotated, historyBytes: HISTORY_BYTES, onShrink: 'start', onLine }));
		}
		if (this.settings.legacyCortex) {
			// Cortex trims its log in place, so a shrink means "skip what is there".
			dirs.push(join(base, '.cortex'));
			tails.push(new FileTail(join(base, '.cortex', 'activity.jsonl'), { onShrink: 'end', onLine }));
		}
		this.source = new SourceLoop(tails, dirs, TIMERS, (name) => {
			if (name === 'paused') this.syncPause();
		});
		this.source.start();
	}

	/** The pause flag was added or removed by another tool. */
	private syncPause(): void {
		const paused = this.pauseFlagExists();
		if (paused === this.bus.paused) return;
		this.bus.paused = paused;
		this.updateStatus();
		this.scheduleUi();
	}

	private stopSources(): void {
		this.source?.stop();
		this.source = null;
	}

	// --- colours, style, privacy ---

	colorFor(agent: string, sub?: string): string {
		const key = `${agent}\u0000${sub ?? ''}`;
		let c = this.colorCache.get(key);
		if (!c) {
			c = computeColor(agent, sub, { background: this.background, colorBlind: this.settings.colorBlind, overrides: this.settings.colorOverrides });
			this.colorCache.set(key, c);
		}
		return c;
	}

	/** Theme, palette or override changed. */
	recolor(): void {
		this.background = this.readBackground();
		const before = new Map([...this.colorCache].map(([k, c]) => [c, k.split('\u0000')] as const));
		this.colorCache.clear();
		this.bus.recolor();
		this.scene.recolor((c) => {
			const k = before.get(c);
			return k ? this.colorFor(k[0] ?? '', k[1] || undefined) : c;
		});
		this.lanes.recolor((a, s) => this.colorFor(a, s));
		this.monitor.onThemeChange();
		this.scheduleUi();
	}

	private readBackground(): string {
		const doc = activeDocument;
		const probe = doc.body.createDiv({ cls: 'ap-bg-probe' });
		const rgb = parseCssColor(doc.defaultView?.getComputedStyle(probe).backgroundColor ?? '');
		probe.remove();
		if (rgb) return toHex(rgb);
		return doc.body.hasClass('theme-light') ? '#FFFFFF' : '#1E1E1E';
	}

	styleOpts(): StyleOpts {
		const s = this.settings;
		return { name: baseOf(s.style), durationMs: s.durationMs, intensity: s.intensity, maxLanes: s.maxLanes, reducedMotion: this.motionReduced, trail: s.trail };
	}

	/** System preference or the plugin setting. */
	get motionReduced(): boolean {
		return this.reducedMotion || this.settings.reduceMotion;
	}

	applyStyle(): void {
		if (this.scene) this.scene.opts = this.styleOpts();
	}

	/** Tier changed (auto governor or setting): cap live effects. Pixel ratio and trail detail are read per frame. */
	private applyQuality(): void {
		this.scene.setCap(this.animator.caps.particles);
	}

	setQuality(pref: QualityPref): void {
		this.settings.quality = pref;
		this.animator.setQuality(pref);
		void this.saveSettings();
	}

	setReduceMotion(on: boolean): void {
		this.settings.reduceMotion = on;
		this.applyStyle();
		void this.saveSettings();
		this.scheduleUi();
	}

	/** Chosen by hand: from now on this effect is used in every look. */
	setStyle(name: EffectId): void {
		this.settings.style = name;
		this.settings.matchLook = false;
		this.applyStyle();
		void this.saveSettings();
		this.scheduleUi();
	}

	setMatchLook(on: boolean): void {
		this.settings.matchLook = on;
		void this.saveSettings();
		this.scheduleUi();
	}

	/** Look of an open Mindscape view, null without one. */
	get openLook(): string | null {
		for (const look of this.looks) {
			try {
				const id = look();
				if (typeof id === 'string' && id) return id;
			} catch {
				// a view on its way out
			}
		}
		return null;
	}

	private readonly looks = new Set<() => string>();

	setBlur(on: boolean): void {
		this.settings.blurNames = on;
		void this.saveSettings();
		this.scheduleUi();
	}

	applyExclude(): void {
		this.excludeRes = this.settings.exclude.map(globToRegExp);
	}

	applyLanguage(): void {
		setLang(resolveLang(this.settings.language));
		this.monitor.rebuild();
		this.overlays.rebuild();
		this.updateStatus();
	}

	// --- native claims (Mindscape) ---

	isClaimed(viewType: string): boolean {
		return (this.claims.get(viewType) ?? 0) > 0;
	}

	private claimNative(viewType: string, info?: { look?: () => string }): () => void {
		const look = typeof info?.look === 'function' ? info.look : null;
		if (look) this.looks.add(look);
		this.claims.set(viewType, (this.claims.get(viewType) ?? 0) + 1);
		this.overlays.refresh();
		let released = false;
		return () => {
			if (released) return;
			released = true;
			if (look) this.looks.delete(look);
			this.claims.set(viewType, Math.max(0, (this.claims.get(viewType) ?? 1) - 1));
			this.overlays.refresh();
		};
	}

	notifyLimited(): void {
		if (this.limitedNotified) return;
		this.limitedNotified = true;
		new Notice(t('noticeLimited'));
	}

	// --- UI glue ---

	/** Batch UI work: many events in a burst become one refresh, at most 4 per second. */
	scheduleUi(): void {
		this.ui?.();
	}

	private tick(): void {
		// Nothing happened for a while: nothing to age, fade or count.
		if (!this.lanes.lanes.size && !this.demoShown) return;
		const now = Date.now();
		this.lanes.prune(now);
		this.scene.sweep(now);
		if (now - this.lanes.lastEventAt < 90_000) {
			this.monitor.tick(now);
			this.overlays.renderCaptions(now);
		}
		this.updateStatus();
	}

	updateStatus(): void {
		if (!this.statusEl) return;
		this.statusEl.toggleClass('ap-status-off', !this.settings.statusBar);
		const n = this.lanes.active(Date.now()).length;
		const text = t('statusBar', { n });
		if (this.statusEl.getText() !== text) this.statusEl.setText(text);
		const tip = t('statusBarTip', { n });
		if (this.statusEl.getAttr('aria-label') !== tip) this.statusEl.setAttr('aria-label', tip);
		this.statusEl.toggleClass('is-active', n > 0);
		this.statusEl.toggleClass('is-paused', this.bus.paused);
	}

	openNote(path: string): void {
		const f = this.app.vault.getFileByPath(path);
		if (f) void this.app.workspace.getLeaf(false).openFile(f);
		else new Notice(t('noteMissing'));
	}

	/** Counts for the monitor: the demo keeps its own, so it never mixes with real work. */
	get stats(): SessionStats {
		return this.demoShown ? this.demoStats : this.liveStats;
	}

	/** Lanes that pass the agent filter, newest first. */
	visibleLanes(now: number, windowMs?: number): LaneState[] {
		const all = this.lanes.active(now, windowMs);
		return this.focus === null ? all : all.filter((l) => l.agent === this.focus);
	}

	/** Show one agent everywhere (monitor, captions, graph), or everyone with null. */
	setFocus(agent: string | null): void {
		if (this.focus === agent) return;
		this.focus = agent;
		this.scene.clear();
		this.animator.kick();
		this.scheduleUi();
	}

	/** Session summary as Markdown with links, ready to paste into a daily note. */
	async copySummary(): Promise<void> {
		const agents = this.focus === null ? this.stats.names : [this.focus];
		const out = [`## ${t('session')} (${new Date().toLocaleDateString()})`];
		for (const a of agents) {
			const s = this.stats.summary(a, 10);
			out.push('', `**${displayName(a)}**: ${t('sumRead')} ${s.read}, ${t('sumWritten')} ${s.written}, ${t('sumSearches')} ${s.searches}`);
			for (const n of s.top) {
				const link = n.path.endsWith('.md') ? n.path.slice(0, -3) : n.path;
				out.push(`- [[${link}|${noteName(n.path)}]] (${t('readsTip', { n: n.reads })}, ${t('writesTip', { n: n.writes })})`);
			}
		}
		try {
			await navigator.clipboard.writeText(`${out.join('\n')}\n`);
			new Notice(t('noticeCopied'));
		} catch {
			new Notice(t('noticeCopyFailed'));
		}
	}

	openSettings(): void {
		const setting = (this.app as unknown as { setting?: { open?: () => void; openTabById?: (id: string) => void } }).setting;
		setting?.open?.();
		setting?.openTabById?.(this.manifest.id);
	}

	/** True from demo start until "Close demo": the monitor keeps its demo strip meanwhile. */
	demoShown = false;

	toggleDemo(): void {
		if (this.demo.running) this.demo.stop();
		else this.startDemo();
	}

	startDemo(): void {
		this.demoStats.clear();
		if (this.demo.start()) {
			this.demoShown = true;
			new Notice(t('noticeDemoStart'));
		} else new Notice(t('noticeDemoNeedNotes'));
		this.scheduleUi();
	}

	/** Stops the demo and wipes the in-memory view (the event log on disk is untouched). */
	closeDemo(): void {
		this.demoShown = false;
		this.demo.stop();
		this.focus = null;
		this.bus.clear();
		this.lanes.clear();
		this.scene.clear();
		this.scheduleUi();
	}

	// --- files in <vault>/.agent-pulse and ~/.agent-pulse ---

	isVaultSetUp(): boolean {
		return !!this.vaultBase && existsSync(join(this.vaultBase, DIR));
	}

	private pauseFlagExists(): boolean {
		return !!this.vaultBase && existsSync(join(this.vaultBase, DIR, 'paused'));
	}

	togglePause(): void {
		const paused = !this.bus.paused;
		this.bus.paused = paused;
		if (this.vaultBase && this.isVaultSetUp()) {
			const flag = join(this.vaultBase, DIR, 'paused');
			const op = paused ? fsp.writeFile(flag, '') : fsp.rm(flag, { force: true });
			op.catch((err) => console.error('Agent Pulse: could not update the pause flag', err));
		}
		new Notice(paused ? t('noticePaused') : t('noticeResumed'));
		this.scheduleUi();
	}

	async setupVault(): Promise<boolean> {
		const base = this.vaultBase;
		if (!base) {
			new Notice(t('noticeNoFolder'));
			return false;
		}
		try {
			await fsp.mkdir(join(base, DIR), { recursive: true });
			await this.writeVaultConfig();
			const regDir = join(homedir(), '.agent-pulse');
			const regFile = join(regDir, 'vaults.json');
			await fsp.mkdir(regDir, { recursive: true });
			let reg: { vaults?: unknown } = {};
			let raw: string | null = null;
			try {
				raw = await fsp.readFile(regFile, 'utf8');
			} catch (err) {
				if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
			}
			if (raw !== null && raw.trim()) {
				// Never overwrite a registry we cannot parse: it may list other vaults.
				const parsed: unknown = JSON.parse(raw);
				if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error(`${regFile} is not a JSON object`);
				reg = parsed;
			}
			const vaults = Array.isArray(reg.vaults) ? reg.vaults.filter((v): v is string => typeof v === 'string') : [];
			const me = base.replace(/\\/g, '/');
			const norm = (v: string) => v.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
			if (!vaults.some((v) => norm(v) === norm(me))) vaults.push(me);
			await fsp.writeFile(regFile, `${JSON.stringify({ ...reg, vaults }, null, 2)}\n`, 'utf8');
			this.restartSources();
			new Notice(t('noticeSetupDone'));
			return true;
		} catch (err) {
			console.error('Agent Pulse: setup failed', err);
			new Notice(t('noticeSetupFailed', { error: err instanceof Error ? err.message : String(err) }));
			return false;
		}
	}

	/** The exclude list config.json had when we last read or wrote it. */
	private knownExclude: string[] | null = null;
	private configWarned = false;

	/**
	 * Mirror privacy and retention limits into <vault>/.agent-pulse/config.json so the Rust CLI honours them.
	 * Paths excluded only in that file are taken over first (see planConfig).
	 */
	async writeVaultConfig(): Promise<void> {
		if (!this.vaultBase || !this.isVaultSetUp()) return;
		const file = join(this.vaultBase, DIR, 'config.json');
		let text: string | null = null;
		try {
			text = await fsp.readFile(file, 'utf8');
		} catch (err) {
			if ((err as { code?: string }).code !== 'ENOENT') {
				console.error('Agent Pulse: could not read config.json', err);
				return;
			}
		}
		const { cfg, exclude } = planConfig(text, this.settings.exclude, this.knownExclude);
		if (!cfg) {
			if (!this.configWarned) new Notice(t('noticeConfigUnreadable'), 12_000);
			this.configWarned = true;
			return;
		}
		if (exclude !== this.settings.exclude) {
			this.settings.exclude = exclude;
			this.applyExclude();
			await this.saveSettings();
		}
		const next = `${JSON.stringify({ ...cfg, exclude, retentionHours: this.settings.retentionHours, maxBytes: this.settings.maxLogBytes }, null, 2)}\n`;
		this.knownExclude = [...exclude];
		if (next === text) return;
		try {
			await fsp.writeFile(file, next, 'utf8');
		} catch (err) {
			console.error('Agent Pulse: could not write config.json', err);
		}
	}

	async getStorageStats(): Promise<LogStorageStats> {
		return measureLogStorage(this.vaultBase);
	}

	async queryHistory(query: HistoryQuery): Promise<HistoryResult> {
		return readHistoryEvents(this.vaultBase, { ...query, exclude: this.excludeRes });
	}

	async pruneNow(): Promise<PruneResult | null> {
		if (!this.vaultBase || !this.isVaultSetUp()) return null;
		try {
			const rep = await pruneLogs(this.vaultBase, this.settings.retentionHours, this.settings.maxLogBytes);
			new Notice(t('noticePruned', { n: rep.removedLines }));
			this.monitor.onHistoryChanged();
			return rep;
		} catch (err) {
			new Notice(t('noticeLogFailed', { error: err instanceof Error ? err.message : String(err) }));
			return null;
		}
	}

	async clearLog(): Promise<void> {
		try {
			const primary = this.eventsPath();
			const rotated = this.eventsPath('events.1.jsonl');
			if (primary && existsSync(primary)) await fsp.writeFile(primary, '');
			if (rotated) await fsp.rm(rotated, { force: true });
			this.bus.clear();
			this.lanes.clear();
			this.scene.clear();
			this.liveStats.clear();
			this.monitor.onHistoryChanged();
			this.scheduleUi();
			new Notice(t('noticeLogCleared'));
		} catch (err) {
			new Notice(t('noticeLogFailed', { error: err instanceof Error ? err.message : String(err) }));
		}
	}
}
