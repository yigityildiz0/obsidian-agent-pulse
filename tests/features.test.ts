import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import type { PulseEvent } from '../src/bus';
import { Scene, isLive } from '../src/effects/Scene';
import { familyOf } from '../src/families';
import { galaxyAdapter, ADAPTERS } from '../src/overlays/adapters';
import { DEFAULTS, mergeSettings } from '../src/settings';
import { IDLE_POLL_MS, SourceLoop, type Pollable } from '../src/sources/SourceLoop';
import { FileTail } from '../src/sources/FileTail';
import { SessionStats } from '../src/stats';

describe('SourceLoop', () => {
	beforeEach(() => void vi.useFakeTimers());
	afterEach(() => void vi.useRealTimers());
	const timers = { set: (cb: () => void, ms: number) => setTimeout(cb, ms) as unknown as number, clear: (id: number) => clearTimeout(id), now: () => Date.now() };

	function setup(watchable = true) {
		let polls = 0;
		let news = 0;
		let notify = (_t: string, _f: string | null) => {};
		let closed = 0;
		const tail: Pollable = {
			poll: () => {
				polls++;
				const got = news > 0;
				news = 0;
				return Promise.resolve(got);
			},
			stop: () => {},
		};
		const loop = new SourceLoop([tail], ['/v/.agent-pulse'], timers, () => {}, (_d, cb) => {
			if (!watchable) throw new Error('ENOENT');
			notify = cb;
			return { on: () => ({}) as never, close: () => void closed++ };
		});
		return { loop, polls: () => polls, write: () => (news++, notify('change', 'events.jsonl')), closed: () => closed };
	}

	it('hardly reads while idle, and at once after a write', async () => {
		const s = setup();
		s.loop.start();
		await vi.advanceTimersByTimeAsync(60_000);
		expect(s.polls()).toBeLessThanOrEqual(1 + 60_000 / IDLE_POLL_MS);
		const before = s.polls();
		s.write();
		await vi.advanceTimersByTimeAsync(120);
		expect(s.polls()).toBe(before + 1);
	});

	it('a storm of notifications stays under ten reads a second', async () => {
		const s = setup();
		s.loop.start();
		await vi.advanceTimersByTimeAsync(1000);
		const before = s.polls();
		for (let i = 0; i < 1000; i++) {
			s.write();
			await vi.advanceTimersByTimeAsync(5);
		}
		expect(s.polls() - before).toBeLessThanOrEqual(51);
	});

	it('keeps working when the folder cannot be watched, and stops cleanly', async () => {
		const s = setup(false);
		s.loop.start();
		await vi.advanceTimersByTimeAsync(10_000);
		expect(s.polls()).toBeGreaterThanOrEqual(4);
		s.loop.stop();
		const n = s.polls();
		await vi.advanceTimersByTimeAsync(60_000);
		expect(s.polls()).toBe(n);
	});

	it('closes its watcher on stop', async () => {
		const s = setup();
		s.loop.start();
		await vi.advanceTimersByTimeAsync(10);
		s.loop.stop();
		expect(s.closed()).toBe(1);
	});
});

describe('SourceLoop on a real folder', () => {
	it('delivers a new line long before the ten-second safety check', async () => {
		const dir = mkdtempSync(join(tmpdir(), 'agent-pulse-'));
		const file = join(dir, 'events.jsonl');
		writeFileSync(file, 'old\n');
		const got: string[] = [];
		const loop = new SourceLoop([new FileTail(file, { onLine: (l) => got.push(l) })], [dir], {
			set: (cb, ms) => setTimeout(cb, ms) as unknown as number,
			clear: (id) => clearTimeout(id),
			now: () => Date.now(),
		});
		try {
			loop.start();
			await new Promise((r) => setTimeout(r, 200));
			appendFileSync(file, 'new\n');
			await vi.waitFor(() => expect(got).toEqual(['new']), { timeout: 3000 });
		} finally {
			loop.stop();
			rmSync(dir, { recursive: true, force: true });
		}
	});
});

describe('Scene with many agents', () => {
	const opts = { name: 'comet' as const, durationMs: 1000, intensity: 1, maxLanes: 6, reducedMotion: false, trail: true };
	const input = (lane: string, path: string, op = 'read') => ({ lane, agent: lane, color: '#ffffff', path, linkedToPrev: false, op });

	it('two agents on the same note get different places', () => {
		const s = new Scene(opts);
		s.add(input('a', 'n.md'), 0);
		s.add(input('b', 'n.md'), 10);
		s.add(input('c', 'n.md'), 20);
		expect(s.pool.filter((f) => isLive(f, 30)).map((f) => f.slot)).toEqual([0, 1, 2]);
	});

	it('30 agents at 200 events a second do not push each other off the screen', () => {
		const s = new Scene(opts);
		let swaps = 0;
		let before = '';
		for (let i = 0; i < 400; i++) {
			const now = i * 5;
			s.add(input(`agent${i % 30}`, `n${i}.md`), now);
			const lanes = [...new Set(s.pool.filter((f) => isLive(f, now) && !f.minor).map((f) => f.lane))].sort().join();
			if (lanes !== before) swaps++;
			before = lanes;
			expect(lanes.split(',').length).toBeLessThanOrEqual(6);
		}
		// 6 fills, then at most 2 swaps a second.
		expect(swaps).toBeLessThanOrEqual(12);
	});

	it('the path outlives the flight, then the scene goes idle', () => {
		const s = new Scene(opts);
		s.add(input('a', 'a.md'), 0);
		s.add({ ...input('a', 'b.md'), prev: 'a.md' }, 100);
		expect(s.moving(1500)).toBe(false);
		expect(s.alive(1500)).toBe(true);
		expect(s.alive(2700)).toBe(false);
	});
});

describe('Mindscape', () => {
	it('uses its own projection, so a shifted camera frame stays aligned', () => {
		// Mindscape moves the frame aside for its panel; projectNode already contains that shift.
		const shift = 120;
		const view = {
			controller: {
				renderer: {
					data: { nodes: [{ id: 'a.md' }, { id: 'b.md' }] },
					projectNode: (i: number, w: number, h: number) => ({ x: w / 2 + shift + i * 10, y: h / 2, behind: false }),
				},
			},
		};
		expect(ADAPTERS['mindscape-view']).toBe(galaxyAdapter);
		const p = galaxyAdapter.projector(view);
		const out = { x: 0, y: 0 };
		expect(p.begin(800, 600)).toBe(true);
		expect(p.project('b.md', out)).toBe(true);
		expect(out).toEqual({ x: 530, y: 300 });
	});
});

describe('families', () => {
	it('groups providers, including local models and suffixed names', () => {
		expect(['claude', 'codex', 'chatgpt', 'antigravity', 'gemini', 'ollama', 'lmstudio', 'cursor', 'human'].map(familyOf)).toEqual(
			['claude', 'openai', 'openai', 'google', 'google', 'local', 'local', 'other', 'human'],
		);
		expect(familyOf('ollama-qwen3')).toBe('local');
	});
});

describe('SessionStats', () => {
	const add = (s: SessionStats, agent: string, op: PulseEvent['op'], path?: string, from?: string) =>
		s.add({ agent, op, ...(path ? { path } : {}), ...(from ? { from } : {}) });

	it('counts notes once, ranks by touches and filters by agent', () => {
		const s = new SessionStats();
		add(s, 'claude', 'read', 'a.md');
		add(s, 'claude', 'read', 'a.md');
		add(s, 'codex', 'write', 'a.md');
		add(s, 'codex', 'read', 'b.md');
		add(s, 'codex', 'search');
		add(s, 'codex', 'start');
		expect(s.summary(null)).toEqual({ read: 2, written: 1, searches: 1, top: [{ path: 'a.md', reads: 2, writes: 1 }, { path: 'b.md', reads: 1, writes: 0 }] });
		expect(s.summary('claude')).toEqual({ read: 1, written: 0, searches: 0, top: [{ path: 'a.md', reads: 2, writes: 0 }] });
	});

	it('follows a rename', () => {
		const s = new SessionStats();
		add(s, 'claude', 'read', 'old.md');
		add(s, 'codex', 'rename', 'new.md', 'old.md');
		expect(s.summary(null).top).toEqual([{ path: 'new.md', reads: 1, writes: 1 }]);
	});
});

describe('settings', () => {
	it('fills new options for people coming from 1.0 and drops bad values', () => {
		expect(mergeSettings({ style: 'heat' })).toMatchObject({ style: 'heat', trail: true, density: 'comfortable', statusBar: true });
		expect(mergeSettings({ density: 'huge', trail: 'yes' })).toMatchObject({ density: DEFAULTS.density, trail: DEFAULTS.trail });
	});
});
