import type { LangPref } from './i18n';
import { STYLES, type StyleName } from './effects/Scene';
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

export interface PulseSettings {
	language: LangPref;
	enabled: boolean;
	/** undefined = decide on first load (on if the legacy file exists). */
	legacyCortex?: boolean;
	showVaultChanges: boolean;
	style: StyleName;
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
	style: 'comet',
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
		style: STYLES.includes(o.style as StyleName) ? (o.style as StyleName) : DEFAULTS.style,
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
