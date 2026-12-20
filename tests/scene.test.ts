import { describe, expect, it } from 'vitest';
import { MAX_PARTICLES, Scene } from '../src/effects/Scene';

const opts = { name: 'comet' as const, durationMs: 1000, intensity: 1, maxLanes: 2, reducedMotion: false };
const input = (lane: string, path: string) => ({ lane, color: '#ffffff', path, linkedToPrev: false, op: 'read' });

describe('Scene', () => {
	it('never holds more than 160 effects', () => {
		const s = new Scene({ ...opts, maxLanes: 12 });
		for (let i = 0; i < 500; i++) s.add(input('a', `n${i}.md`), 0);
		expect(s.pool.length).toBe(MAX_PARTICLES);
		expect(s.pool.filter((f) => f.active).length).toBe(MAX_PARTICLES);
	});

	it('animates at most maxLanes lanes, dropping the least recent', () => {
		const s = new Scene(opts);
		s.add(input('a', 'a.md'), 0);
		s.add(input('b', 'b.md'), 10);
		s.add(input('c', 'c.md'), 20);
		const lanes = new Set(s.pool.filter((f) => f.active).map((f) => f.lane));
		expect([...lanes].sort()).toEqual(['b', 'c']);
	});

	it('goes idle after the duration, and heat cools', () => {
		const s = new Scene({ ...opts, name: 'heat' });
		s.add(input('a', 'a.md'), 0);
		expect(s.alive(500)).toBe(true);
		expect(s.alive(60_000)).toBe(false);
		s.sweep(60_000);
		expect(s.heat.size).toBe(0);
	});
});

describe('Scene quality cap', () => {
	it('keeps live effects under the tier cap and switches off the rest', () => {
		const s = new Scene({ ...opts, maxLanes: 12 });
		for (let i = 0; i < 100; i++) s.add(input('a', `n${i}.md`), 0);
		s.setCap(48);
		expect(s.pool.filter((f) => f.active).length).toBe(48);
		for (let i = 0; i < 100; i++) s.add(input('a', `m${i}.md`), 1);
		expect(s.pool.filter((f) => f.active).length).toBe(48);
	});
});
