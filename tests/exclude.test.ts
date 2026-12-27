import { describe, expect, it } from 'vitest';
import { globToRegExp, isExcluded } from '../src/protocol';
import { mergeExclude, mergeSettings } from '../src/settings';

describe('excluded paths', () => {
	it('an empty setting takes over the list of the vault config instead of wiping it', () => {
		expect(mergeExclude([], { exclude: ['Private/**'], maxBytes: 1 })).toEqual(['Private/**']);
		expect(mergeExclude(['A/**'], { exclude: ['A/**', 'B/**'] })).toEqual(['A/**', 'B/**']);
	});

	it('returns the same list when there is nothing new or the config is broken', () => {
		const own = ['A/**'];
		for (const cfg of [null, 3, {}, { exclude: 'x' }, { exclude: [1, ' '] }, { exclude: ['A/**'] }]) expect(mergeExclude(own, cfg)).toBe(own);
	});

	it('folder globs with Turkish letters match everything below', () => {
		const res = mergeSettings({ exclude: ['Hayatım/**', 'Ozel/**'] }).exclude.map(globToRegExp);
		expect(isExcluded('Hayatım/Dizin.md', res)).toBe(true);
		expect(isExcluded('Ozel/a/b.md', res)).toBe(true);
		expect(isExcluded('Bilgi/Hayatım.md', res)).toBe(false);
	});
});
