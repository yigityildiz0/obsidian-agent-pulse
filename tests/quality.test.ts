import { describe, expect, it } from 'vitest';
import { capsFor, DOWN_MS, hardwareIsWeak, QualityGovernor, UP_MS } from '../src/effects/quality';

/** Feed `ms` worth of frames of length `frame`, starting at `t0`; returns the end time and whether the tier changed. */
function run(g: QualityGovernor, frame: number, ms: number, t0: number): { t: number; changed: boolean } {
	let t = t0;
	let changed = false;
	while (t - t0 < ms) {
		t += frame;
		if (g.sample(frame, t)) changed = true;
	}
	return { t, changed };
}

describe('quality tiers', () => {
	it('flags weak hardware by cores or memory', () => {
		expect(hardwareIsWeak({ cores: 4, memoryGb: 16 })).toBe(true);
		expect(hardwareIsWeak({ cores: 16, memoryGb: 4 })).toBe(true);
		expect(hardwareIsWeak({ cores: 8, memoryGb: 8 })).toBe(false);
		expect(hardwareIsWeak({})).toBe(false);
	});

	it('auto starts low on weak hardware and high otherwise', () => {
		expect(new QualityGovernor('auto', { cores: 2 }).tier).toBe('low');
		expect(new QualityGovernor('auto', { cores: 12, memoryGb: 16 }).tier).toBe('high');
	});

	it('manual tiers ignore frame times', () => {
		const g = new QualityGovernor('high', { cores: 2 });
		expect(g.tier).toBe('high');
		expect(run(g, 40, 10_000, 0).changed).toBe(false);
		expect(g.tier).toBe('high');
	});

	it('drops to low only after slow frames persist for ~1.5 s', () => {
		const g = new QualityGovernor('auto', { cores: 12 });
		let r = run(g, 30, DOWN_MS - 300, 0);
		expect(g.tier).toBe('high');
		r = run(g, 30, 600, r.t);
		expect(r.changed).toBe(true);
		expect(g.tier).toBe('low');
	});

	it('a short hitch does not downgrade', () => {
		const g = new QualityGovernor('auto', { cores: 12 });
		let r = run(g, 16, 2000, 0);
		r = run(g, 40, 800, r.t);
		r = run(g, 16, 2000, r.t);
		r = run(g, 40, 800, r.t);
		expect(g.tier).toBe('high');
	});

	it('steps back up after sustained fast frames, with hysteresis and backoff', () => {
		const g = new QualityGovernor('auto', { cores: 12 });
		let r = run(g, 30, 3000, 0);
		expect(g.tier).toBe('low');
		// Between the two thresholds: stays low however long it lasts.
		r = run(g, 17, 30_000, r.t);
		expect(g.tier).toBe('low');
		// Fast frames: up again once the (doubled) wait has passed, not before.
		r = run(g, 8, UP_MS * 2 - 500, r.t);
		expect(g.tier).toBe('low');
		r = run(g, 8, 1500, r.t);
		expect(g.tier).toBe('high');
		// Second downgrade doubles the wait again.
		r = run(g, 30, 3000, r.t);
		expect(g.tier).toBe('low');
		r = run(g, 8, UP_MS * 2 + 500, r.t);
		expect(g.tier).toBe('low');
		r = run(g, 8, UP_MS * 2, r.t);
		expect(g.tier).toBe('high');
	});

	it('weak hardware never steps up on its own', () => {
		const g = new QualityGovernor('auto', { memoryGb: 2 });
		run(g, 8, 120_000, 0);
		expect(g.tier).toBe('low');
	});

	it('caps the device pixel ratio per tier', () => {
		expect(capsFor('low', 3).dpr).toBe(1);
		expect(capsFor('high', 3).dpr).toBe(2);
		expect(capsFor('high', 1.25).dpr).toBe(1.25);
		expect(capsFor('low').particles).toBeLessThan(capsFor('high').particles);
	});
});
