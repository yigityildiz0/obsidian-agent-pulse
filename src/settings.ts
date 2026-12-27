import type { LangPref } from './i18n';
import { EFFECTS, type EffectId } from './effects/registry';
import { QUALITY_PREFS, type QualityPref } from './effects/quality';

export interface MonitorGeom {
	open: boolean;
	collapsed: boolean;
	/** Mini map, recent events and replay bar are shown. */
	details: boolean;
	x: number;
	y: number;
	w: number;
	h: number;
}

export type Density = 'comfortable' | 'compact';
export const DENSITIES: readonly Density[] = ['comfortable', 'compact'];

export const RETENTION_OPTIONS: readonly number[] = [0.25, 1, 6, 24, 168, 720];
export const MAX_LOG_BYTES_OPTIONS: readonly number[] = [
	512 * 1024,
	1024 * 1024,
	2 * 1024 * 1024,
	5 * 1024 * 1024,
	10 * 1024 * 1024,
	25 * 1024 * 1024,
];
export type RetentionProfile = 'light' | 'balanced' | 'extended' | 'custom';
export const RETENTION_PROFILES: Record<Exclude<RetentionProfile, 'custom'>, { retentionHours: number; maxLogBytes: number }> = {
	light: { retentionHours: 24, maxLogBytes: 1024 * 1024 },
	balanced: { retentionHours: 168, maxLogBytes: 2 * 1024 * 1024 },
	extended: { retentionHours: 720, maxLogBytes: 5 * 1024 * 1024 },
};
export function detectRetentionProfile(retentionHours: number, maxLogBytes: number): RetentionProfile {
	for (const key of ['light', 'balanced', 'extended'] as const) {
		const p = RETENTION_PROFILES[key];
		if (p.retentionHours === retentionHours && p.maxLogBytes === maxLogBytes) return key;
	}
	return 'custom';
}
export const MULTI_WARN_OPTIONS: readonly number[] = [0, 2, 3, 4, 5];

export interface PulseSettings {
	language: LangPref;
	enabled: boolean;
	/** undefined = decide on first load (on if the legacy file exists). */
	legacyCortex?: boolean;
	showVaultChanges: boolean;
	/** How many hours of events to retain on disk (mirrored to config.json for the Rust CLI). */
	retentionHours: number;
	/** Maximum total bytes across events.jsonl + events.1.jsonl (mirrored to config.json). */
	maxLogBytes: number;
	/** Warn in the monitor when this many distinct agents/sessions are active at once (0 = off). */
	multiAgentWarnAt: number;
	style: EffectId;
	/** Use the effect made for the Mindscape look that is open. */
	matchLook: boolean;
	durationMs: number;
	intensity: number;
	maxLanes: number;
	quality: QualityPref;
	reduceMotion: boolean;
	captions: boolean;
	captionCompact: boolean;
	captionPinned: boolean;
	colorBlind: boolean;
	colorOverrides: Record<string, string>;
	blurNames: boolean;
	/** Fading line behind each agent (comet and synapse styles). */
	trail: boolean;
	density: Density;
	statusBar: boolean;
	exclude: string[];
	monitor: MonitorGeom;
}

export const DEFAULTS: PulseSettings = {
	language: 'auto',
	enabled: true,
	showVaultChanges: true,
	retentionHours: 168, // 7 days
	maxLogBytes: 2 * 1024 * 1024, // 2 MB
	multiAgentWarnAt: 3,
	style: 'comet',
	matchLook: true,
	durationMs: 1800,
	intensity: 1,
	maxLanes: 6,
	quality: 'auto',
	reduceMotion: false,
	captions: true,
	captionCompact: false,
	captionPinned: false,
	colorBlind: false,
	colorOverrides: {},
	blurNames: false,
	trail: true,
	density: 'comfortable',
	statusBar: true,
	exclude: [],
	monitor: { open: false, collapsed: false, details: false, x: -1, y: -1, w: 380, h: 480 },
};

/**
 * What to write into the vault's config.json, and the excluded paths to use from now on.
 * `text` is the file as it is (null = no file), `known` the list it had when we last saw it (null = first look).
 * Paths that somebody else added to the file join the settings; paths the user removed in the settings stay removed.
 * A file that cannot be read is left alone (`cfg` null): overwriting it would throw a privacy list away.
 */
export function planConfig(text: string | null, own: string[], known: string[] | null): { cfg: Record<string, unknown> | null; exclude: string[] } {
	if (text === null) return { cfg: {}, exclude: own };
	let doc: unknown;
	try {
		doc = JSON.parse(text.replace(/^\uFEFF/, ''));
	} catch {
		return { cfg: null, exclude: own };
	}
	if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return { cfg: null, exclude: own };
	const cfg = doc as Record<string, unknown>;
	const raw = cfg['exclude'] ?? [];
	if (!Array.isArray(raw) || !raw.every((g) => typeof g === 'string')) return { cfg: null, exclude: own }; // same rule as the CLI
	const list = raw.filter((g) => !!g.trim());
	const added = list.filter((g) => !own.includes(g) && !known?.includes(g));
	return { cfg, exclude: added.length ? [...own, ...added] : own };
}

const clampNum = (v: unknown, lo: number, hi: number, d: number) =>
	typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d;

/** Merge stored data over defaults, dropping wrong types. */
export function mergeSettings(raw: unknown): PulseSettings {
	const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof PulseSettings, unknown>>;
	const m = (o.monitor && typeof o.monitor === 'object' ? o.monitor : {}) as Partial<Record<keyof MonitorGeom, unknown>>;
	const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
	const s: PulseSettings = {
		language: typeof o.language === 'string' ? (o.language as LangPref) : DEFAULTS.language,
		enabled: bool(o.enabled, DEFAULTS.enabled),
		showVaultChanges: bool(o.showVaultChanges, DEFAULTS.showVaultChanges),
		retentionHours: typeof o.retentionHours === 'number' && Number.isFinite(o.retentionHours) && o.retentionHours > 0
			? Math.max(0.25, Math.min(24 * 365, o.retentionHours))
			: DEFAULTS.retentionHours,
		maxLogBytes: Math.round(clampNum(o.maxLogBytes, 64 * 1024, 100 * 1024 * 1024, DEFAULTS.maxLogBytes)),
		multiAgentWarnAt: Math.round(clampNum(o.multiAgentWarnAt, 0, 12, DEFAULTS.multiAgentWarnAt)),
		style: EFFECTS.includes(o.style as EffectId) ? (o.style as EffectId) : DEFAULTS.style,
		matchLook: bool(o.matchLook, o.style === undefined || o.style === DEFAULTS.style),
		durationMs: clampNum(o.durationMs, 400, 6000, DEFAULTS.durationMs),
		intensity: clampNum(o.intensity, 0.2, 1.5, DEFAULTS.intensity),
		maxLanes: Math.round(clampNum(o.maxLanes, 1, 12, DEFAULTS.maxLanes)),
		quality: QUALITY_PREFS.includes(o.quality as QualityPref) ? (o.quality as QualityPref) : DEFAULTS.quality,
		reduceMotion: bool(o.reduceMotion, DEFAULTS.reduceMotion),
		captions: bool(o.captions, DEFAULTS.captions),
		captionCompact: bool(o.captionCompact, DEFAULTS.captionCompact),
		captionPinned: bool(o.captionPinned, DEFAULTS.captionPinned),
		colorBlind: bool(o.colorBlind, DEFAULTS.colorBlind),
		colorOverrides: {},
		blurNames: bool(o.blurNames, DEFAULTS.blurNames),
		trail: bool(o.trail, DEFAULTS.trail),
		density: DENSITIES.includes(o.density as Density) ? (o.density as Density) : DEFAULTS.density,
		statusBar: bool(o.statusBar, DEFAULTS.statusBar),
		exclude: Array.isArray(o.exclude) ? o.exclude.filter((g): g is string => typeof g === 'string' && !!g.trim()) : [],
		monitor: {
			open: bool(m.open, DEFAULTS.monitor.open),
			collapsed: bool(m.collapsed, DEFAULTS.monitor.collapsed),
			details: bool(m.details, DEFAULTS.monitor.details),
			x: clampNum(m.x, -1, 100_000, DEFAULTS.monitor.x),
			y: clampNum(m.y, -1, 100_000, DEFAULTS.monitor.y),
			w: clampNum(m.w, 240, 4000, DEFAULTS.monitor.w),
			h: clampNum(m.h, 200, 4000, DEFAULTS.monitor.h),
		},
	};
	if (typeof o.legacyCortex === 'boolean') s.legacyCortex = o.legacyCortex;
	if (o.colorOverrides && typeof o.colorOverrides === 'object') {
		for (const [k, v] of Object.entries(o.colorOverrides as Record<string, unknown>)) {
			if (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)) s.colorOverrides[k] = v;
		}
	}
	return s;
}
