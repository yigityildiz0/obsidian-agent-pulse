import { describe, expect, it } from 'vitest';
import { globToRegExp, isExcluded } from '../src/protocol';
import { mergeSettings, planConfig } from '../src/settings';

describe('excluded paths', () => {
	const file = (exclude: unknown) => JSON.stringify({ exclude, maxBytes: 1 });

	it('an empty setting takes over the list of the vault config instead of wiping it', () => {
		expect(planConfig(file(['Private/**']), [], null)).toEqual({ cfg: { exclude: ['Private/**'], maxBytes: 1 }, exclude: ['Private/**'] });
		expect(planConfig('\uFEFF' + file(['Private/**']), [], null).exclude).toEqual(['Private/**']);
	});

	it('paths added to the file while Obsidian runs are kept, paths removed in the settings stay removed', () => {
		expect(planConfig(file(['A/**', 'B/**']), ['A/**'], ['A/**']).exclude).toEqual(['A/**', 'B/**']);
		expect(planConfig(file(['A/**']), [], ['A/**']).exclude).toEqual([]);
	});

	it('an unreadable file is never overwritten, a missing one is created', () => {
		for (const bad of ['{"exclude": ["A/**"],}', '', '[]', '5', file('A/**'), file(['A/**', 5]), file({})]) expect(planConfig(bad, [], null).cfg).toBeNull();
		expect(planConfig(null, ['A/**'], null)).toEqual({ cfg: {}, exclude: ['A/**'] });
		const own = ['A/**'];
		for (const x of [undefined, null, [' '], ['A/**']]) expect(planConfig(file(x), own, null).exclude).toBe(own);
	});

	it('folder globs with Turkish letters match everything below', () => {
		const res = mergeSettings({ exclude: ['Hayatım/**', 'Ozel/**'] }).exclude.map(globToRegExp);
		expect(isExcluded('Hayatım/Dizin.md', res)).toBe(true);
		expect(isExcluded('Ozel/a/b.md', res)).toBe(true);
		expect(isExcluded('Bilgi/Hayatım.md', res)).toBe(false);
	});
});
