import { describe, expect, it } from 'vitest';
import { AGENT_COLORS, baseColor, colorFor, contrast, ensureContrast, parseCssColor } from '../src/colors';

const BGS = ['#1e1e1e', '#ffffff'];
const AGENTS = [...Object.keys(AGENT_COLORS), 'unknown', 'cline', 'roo', 'some-new-agent', 'x'];

describe('colors', () => {
	it('is deterministic', () => {
		for (const a of AGENTS) {
			expect(colorFor(a, undefined, { background: '#1e1e1e' })).toBe(colorFor(a, undefined, { background: '#1e1e1e' }));
			expect(colorFor(a, 'a91b', { background: '#ffffff' })).toBe(colorFor(a, 'a91b', { background: '#ffffff' }));
		}
		expect(baseColor('mystery')).toBe(baseColor('mystery'));
	});

	it('keeps known base colours on a background where they already pass', () => {
		expect(colorFor('claude', undefined, { background: '#1e1e1e' })).toBe('#D97757');
	});

	it('reaches 3:1 contrast on dark and light backgrounds, for agents and subagents', () => {
		for (const bg of BGS) {
			for (const a of AGENTS) {
				for (const sub of [undefined, 'a91b', 'ff00aa', 'z', '123456789abc']) {
					for (const cb of [false, true]) {
						const c = colorFor(a, sub, { background: bg, colorBlind: cb });
						expect(contrast(c, bg), `${a}/${sub ?? '-'} on ${bg}`).toBeGreaterThanOrEqual(3);
					}
				}
			}
		}
	});

	it('gives subagents a different shade of the same family', () => {
		const main = colorFor('codex', undefined, { background: '#1e1e1e' });
		const sub = colorFor('codex', 'a91b', { background: '#1e1e1e' });
		expect(sub).not.toBe(main);
	});

	it('honours and adapts overrides', () => {
		const c = colorFor('claude', undefined, { background: '#ffffff', overrides: { claude: '#ffff00' } });
		expect(contrast(c, '#ffffff')).toBeGreaterThanOrEqual(3);
		expect(colorFor('claude', undefined, { background: '#1e1e1e', overrides: { claude: '#00ff00' } })).toBe('#00FF00');
	});

	it('parses computed CSS colours', () => {
		expect(parseCssColor('rgb(30, 30, 30)')).toEqual([30, 30, 30]);
		expect(parseCssColor('rgba(255,255,255,1)')).toEqual([255, 255, 255]);
		expect(parseCssColor('#fff')).toEqual([255, 255, 255]);
		expect(ensureContrast('#ffff00', '#ffffff')).not.toBe('#FFFF00');
	});
});
