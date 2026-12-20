import { getLanguage, moment } from 'obsidian';
import { EN } from './en';
import { TR } from './tr';
import { DE } from './de';
import { ES } from './es';
import { FR } from './fr';
import { IT } from './it';
import { PT } from './pt';
import { ZH } from './zh';
import { JA } from './ja';
import { KO } from './ko';
import { RU } from './ru';
import { PL } from './pl';

export type Lang = 'en' | 'tr' | 'de' | 'es' | 'fr' | 'it' | 'pt' | 'zh' | 'ja' | 'ko' | 'ru' | 'pl';
/** Keys come from EN, so a missing key in any language is a compile error. */
export type Dict = Record<keyof typeof EN, string>;
export type StrKey = keyof typeof EN;
export type LangPref = 'auto' | Lang;

/** Endonyms, shown as-is in the language picker. */
export const LANGS: { code: Lang; name: string }[] = [
	{ code: 'en', name: 'English' },
	{ code: 'tr', name: 'Türkçe' },
	{ code: 'de', name: 'Deutsch' },
	{ code: 'es', name: 'Español' },
	{ code: 'fr', name: 'Français' },
	{ code: 'it', name: 'Italiano' },
	{ code: 'pt', name: 'Português' },
	{ code: 'zh', name: '中文' },
	{ code: 'ja', name: '日本語' },
	{ code: 'ko', name: '한국어' },
	{ code: 'ru', name: 'Русский' },
	{ code: 'pl', name: 'Polski' },
];

const DICTS: Record<Lang, Dict> = { en: EN, tr: TR, de: DE, es: ES, fr: FR, it: IT, pt: PT, zh: ZH, ja: JA, ko: KO, ru: RU, pl: PL };

let lang: Lang = 'en';
let active: Dict = EN;

export function getLang(): Lang {
	return lang;
}

export function setLang(l: Lang): void {
	lang = l;
	active = DICTS[l];
}

/** Match a locale like `pt-BR` or `zh-TW` by prefix; unknown locales fall back to English. */
export function matchLang(raw: string): Lang {
	const prefix = raw.toLowerCase().split(/[-_]/)[0] ?? '';
	return (Object.keys(DICTS) as Lang[]).find((l) => l === prefix) ?? 'en';
}

export function resolveLang(pref: LangPref): Lang {
	if (pref !== 'auto') return pref;
	let raw = '';
	try {
		raw = getLanguage() || moment.locale() || '';
	} catch {
		/* host misbehaved: stay on English */
	}
	return matchLang(raw);
}

/** Translate `key`, replacing `{name}` placeholders. */
export function t(key: StrKey, vars?: Record<string, string | number>): string {
	let s = active[key] ?? EN[key];
	if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
	return s;
}
