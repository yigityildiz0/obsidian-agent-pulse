/** Agent colours: deterministic, theme-adapted (WCAG >= 3:1 against the background). Pure module. */

export const AGENT_COLORS: Record<string, string> = {
	claude: '#D97757',
	codex: '#10A37F',
	antigravity: '#4285F4',
	gemini: '#8E75FF',
	qwen: '#615CED',
	kimi: '#1E90FF',
	cursor: '#9CA3AF',
	copilot: '#6E40C9',
	opencode: '#F59E0B',
	crush: '#FF5FA2',
	droid: '#22D3EE',
	chatgpt: '#3FBF9B',
	ollama: '#C084FC',
	lmstudio: '#F472B6',
	human: '#A3A3A3',
};

/** Okabe–Ito palette: distinguishable under the common colour-vision deficiencies. */
const CB_PALETTE = ['#E69F00', '#56B4E9', '#009E73', '#F0E442', '#0072B2', '#D55E00', '#CC79A7', '#999999'];
const CB_ORDER = ['claude', 'kimi', 'codex', 'cursor', 'antigravity', 'qwen', 'gemini', 'human'];

export const MIN_CONTRAST = 3;

export function own<T>(o: Record<string, T>, k: string): T | undefined {
	return Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined;
}

export function hash32(s: string): number {
	let h = 2166136261;
	for (let i = 0; i < s.length; i++) {
		h ^= s.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return h >>> 0;
}

type RGB = [number, number, number];
type HSL = [number, number, number];

export function parseHex(hex: string): RGB | null {
	const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
	if (!m || !m[1]) return null;
	let h = m[1];
	if (h.length === 3) h = h.replace(/./g, (c) => c + c);
	const n = parseInt(h, 16);
	return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Parse `#hex`, `rgb()/rgba()` or `color(srgb …)` (what getComputedStyle returns for color-mix themes). */
export function parseCssColor(css: string): RGB | null {
	const hex = parseHex(css);
	if (hex) return hex;
	const m = /rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(css);
	if (!m) {
		const c = /color\(srgb\s+([\d.e-]+)\s+([\d.e-]+)\s+([\d.e-]+)/i.exec(css);
		return c ? [Number(c[1]) * 255, Number(c[2]) * 255, Number(c[3]) * 255] : null;
	}
	return [Number(m[1]), Number(m[2]), Number(m[3])];
}

export function toHex([r, g, b]: RGB): string {
	const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
	return `#${c(r)}${c(g)}${c(b)}`.toUpperCase();
}

function rgbToHsl([r, g, b]: RGB): HSL {
	r /= 255;
	g /= 255;
	b /= 255;
	const max = Math.max(r, g, b);
	const min = Math.min(r, g, b);
	const l = (max + min) / 2;
	if (max === min) return [0, 0, l * 100];
	const d = max - min;
	const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
	let h: number;
	if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
	else if (max === g) h = (b - r) / d + 2;
	else h = (r - g) / d + 4;
	return [h * 60, s * 100, l * 100];
}

function hslToRgb([h, s, l]: HSL): RGB {
	s /= 100;
	l /= 100;
	const k = (n: number) => (n + h / 30) % 12;
	const a = s * Math.min(l, 1 - l);
	const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
	return [f(0) * 255, f(8) * 255, f(4) * 255];
}

function luminance([r, g, b]: RGB): number {
	const ch = (v: number) => {
		const c = v / 255;
		return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
	};
	return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
}

export function contrast(a: string, b: string): number {
	const ra = parseHex(a);
	const rb = parseHex(b);
	if (!ra || !rb) return 1;
	const la = luminance(ra);
	const lb = luminance(rb);
	return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Move lightness away from the background until contrast >= MIN_CONTRAST (keeps hue). */
export function ensureContrast(hex: string, bg: string): string {
	const rgb = parseHex(hex);
	const bgRgb = parseHex(bg);
	if (!rgb || !bgRgb) return hex;
	let out = toHex(rgb);
	if (contrast(out, bg) >= MIN_CONTRAST) return out;
	const darkBg = luminance(bgRgb) < 0.4;
	const [h, s, l0] = rgbToHsl(rgb);
	for (let l = l0; l >= 0 && l <= 100; l += darkBg ? 2 : -2) {
		out = toHex(hslToRgb([h, s, l]));
		if (contrast(out, bg) >= MIN_CONTRAST) return out;
	}
	return darkBg ? '#FFFFFF' : '#000000';
}

export function baseColor(agent: string, colorBlind = false): string {
	if (colorBlind) {
		const i = CB_ORDER.indexOf(agent);
		return CB_PALETTE[i >= 0 ? i : hash32(agent) % CB_PALETTE.length] ?? '#999999';
	}
	// Agent names come from the log: "constructor" must not find Object.prototype members.
	const known = own(AGENT_COLORS, agent);
	if (known) return known;
	return toHex(hslToRgb([hash32(agent) % 360, 65, 58]));
}

export interface ColorOptions {
	background: string;
	colorBlind?: boolean;
	overrides?: Record<string, string>;
}

/**
 * Colour for an agent lane. Subagents keep the parent's hue and shift lightness and saturation
 * by a hash of the sub id, so a family reads as one colour with shades.
 */
export function colorFor(agent: string, sub: string | undefined, opts: ColorOptions): string {
	const override = opts.overrides && own(opts.overrides, agent);
	let hex = override && parseHex(override) ? override : baseColor(agent, opts.colorBlind);
	if (sub) {
		const rgb = parseHex(hex) ?? [153, 153, 153];
		const [h, s, l] = rgbToHsl(rgb);
		const k = hash32(sub);
		const dl = ((k % 5) - 2) * 7 || 9; // -14..+14, never 0
		const ds = ((k >> 3) % 3) * -10; // 0, -10, -20
		hex = toHex(hslToRgb([h, Math.max(25, Math.min(100, s + ds)), Math.max(15, Math.min(88, l + dl))]));
	}
	return ensureContrast(hex, opts.background);
}

/** `rgba()` string for canvas drawing. */
export function withAlpha(hex: string, a: number): string {
	const rgb = parseHex(hex) ?? [153, 153, 153];
	return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
}
