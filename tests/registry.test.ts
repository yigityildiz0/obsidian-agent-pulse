import { describe, expect, it } from 'vitest';
import { baseOf, effectFor, EFFECTS, isSignature, LOOKS, looksOf, recommended, SIGNATURES } from '../src/effects/registry';
import { STYLES } from '../src/effects/Scene';
import { mergeSettings } from '../src/settings';

describe('effects made for a look', () => {
	it('every look has exactly one, and it can be drawn without that look', () => {
		expect(SIGNATURES.flatMap(looksOf).sort()).toEqual([...LOOKS].sort());
		for (const id of EFFECTS) expect(STYLES).toContain(baseOf(id));
	});
	it('matching picks it only in its look; without a look the choice stays', () => {
		expect(effectFor('target', true, 'nerve')).toBe('relay');
		expect(effectFor('target', false, 'nerve')).toBe('target');
		expect(effectFor('target', true, 'galaxy')).toBe('pull');
		expect(effectFor('target', true, 'minimal')).toBe('target');
		expect(effectFor('target', true, undefined)).toBe('target');
	});
	it('recommendations start with the own effect and never repeat', () => {
		for (const look of [...LOOKS, 'minimal', 'something new', null]) {
			const list = recommended(look);
			expect(list.length).toBeGreaterThan(1);
			expect(new Set(list).size).toBe(list.length);
			if (look && (LOOKS as readonly string[]).includes(look)) expect(isSignature(list[0]!)).toBe(true);
		}
	});
	it('settings keep an old choice, take the new ones and drop nonsense', () => {
		expect(mergeSettings({ style: 'target' })).toMatchObject({ style: 'target', matchLook: false }); // chosen by hand before 1.4
		expect(mergeSettings({}).matchLook).toBe(true);
		expect(mergeSettings({ style: 'weave', matchLook: false })).toMatchObject({ style: 'weave', matchLook: false });
		expect(mergeSettings({ style: 'nope' }).style).toBe('comet');
	});
});
