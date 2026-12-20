import { describe, expect, it } from 'vitest';
import { EN } from '../src/i18n/en';
import { TR } from '../src/i18n/tr';
import { DE } from '../src/i18n/de';
import { ES } from '../src/i18n/es';
import { FR } from '../src/i18n/fr';
import { IT } from '../src/i18n/it';
import { PT } from '../src/i18n/pt';
import { ZH } from '../src/i18n/zh';
import { JA } from '../src/i18n/ja';
import { KO } from '../src/i18n/ko';
import { RU } from '../src/i18n/ru';
import { PL } from '../src/i18n/pl';

const DICTS: Record<string, Record<string, string>> = { TR, DE, ES, FR, IT, PT, ZH, JA, KO, RU, PL };
const EN_KEYS = Object.keys(EN).sort();
const holders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();

describe('i18n dictionaries', () => {
	for (const [name, dict] of Object.entries(DICTS)) {
		it(`${name} has exactly the English key set`, () => {
			expect(Object.keys(dict).sort()).toEqual(EN_KEYS);
		});

		it(`${name} has no empty values and matching placeholders`, () => {
			for (const key of EN_KEYS) {
				const v = dict[key];
				expect(v?.trim(), `${name}.${key}`).toBeTruthy();
				expect(holders(v as string), `${name}.${key}`).toEqual(holders((EN as Record<string, string>)[key] as string));
			}
		});

		it(`${name} is actually translated`, () => {
			const same = EN_KEYS.filter((k) => dict[k] === (EN as Record<string, string>)[k]).length;
			expect(same / EN_KEYS.length).toBeLessThan(0.15);
		});
	}
});
