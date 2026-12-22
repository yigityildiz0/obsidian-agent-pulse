import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { PulseBus, type PulseEvent } from '../src/bus';
import { colorFor, parseCssColor } from '../src/colors';
import { Scene } from '../src/effects/Scene';
import { LaneTracker } from '../src/lanes';
import { coreGraphAdapter } from '../src/overlays/adapters';
import type { ProtocolEvent } from '../src/protocol';
import { FileTail } from '../src/sources/FileTail';
import { sideInsets, throttle } from '../src/ui/limits';

/** Each case here failed on 1.0.1. */
let dir = '';
let file = '';
let lines: { line: string; history: boolean }[] = [];
const tail = (opts: Partial<ConstructorParameters<typeof FileTail>[1]> = {}) =>
	new FileTail(file, { onLine: (line, history) => lines.push({ line, history }), ...opts });
const texts = () => lines.map((l) => l.line);

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'agent-pulse-'));
	file = join(dir, 'events.jsonl');
	lines = [];
});
afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
	vi.restoreAllMocks();
});

const HOUR = 3_600_000;
const ev = (over: Partial<ProtocolEvent> = {}): ProtocolEvent => ({ v: 1, ts: 1000, agent: 'claude', op: 'read', path: 'a.md', ...over });
function makeBus(clock: { now: number }) {
	const seen: PulseEvent[] = [];
	const bus = new PulseBus({ colorFor: () => '#fff', label: (a) => a, links: () => ({}), broadcast: (e) => void seen.push(e), now: () => clock.now });
	return { bus, seen };
}

describe('event log', () => {
	it('does not play the history again as live events on the next poll', async () => {
		writeFileSync(file, 'one\ntwo\n');
		const t = tail({ historyBytes: 1000 });
		await t.poll();
		await t.poll();
		await t.poll();
		expect(lines).toEqual([
			{ line: 'one', history: true },
			{ line: 'two', history: true },
		]);
	});

	it('survives a listener that throws: later lines arrive, nothing repeats', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		writeFileSync(file, '');
		const got: string[] = [];
		const t = tail({
			onLine: (l) => {
				got.push(l);
				if (l === 'bad') throw new Error('boom');
			},
		});
		await t.poll();
		appendFileSync(file, 'a\nbad\nb\n');
		await t.poll().catch(() => {});
		await t.poll().catch(() => {});
		expect(got).toEqual(['a', 'bad', 'b']);
	});

	it('notices a log that was cleared and refilled past the old position between two polls', async () => {
		writeFileSync(file, 'old-1\nold-2\n');
		const t = tail();
		await t.poll();
		writeFileSync(file, 'new-1\nnew-2\nnew-3\n');
		appendFileSync(file, 'x\n');
		await t.poll();
		await t.poll();
		// The start position was taken without reading, so the first growth is trusted; the next rewrite is not.
		lines = [];
		writeFileSync(file, 'fresh-line-1\nfresh-line-2\nfresh-line-3\n');
		await t.poll();
		expect(texts()).toEqual(['fresh-line-1', 'fresh-line-2', 'fresh-line-3']);
	});

	it('drops an endless line instead of buffering it, then recovers', async () => {
		writeFileSync(file, '');
		const t = tail();
		await t.poll();
		appendFileSync(file, 'x'.repeat(200_000));
		await t.poll();
		appendFileSync(file, `${'y'.repeat(10)}\nok\n`);
		await t.poll();
		expect(texts()).toEqual(['ok']);
	});
});

describe('hostile agent names', () => {
	it('names that exist on Object.prototype get a normal colour', () => {
		for (const agent of ['constructor', '__proto__', 'valueof']) {
			expect(colorFor(agent, undefined, { background: '#1e1e1e', overrides: {} })).toMatch(/^#[0-9A-F]{6}$/);
		}
	});
});

describe('clock set back', () => {
	it('buffered events from the "future" do not block ageing', () => {
		const clock = { now: 10 * HOUR };
		const { bus } = makeBus(clock);
		bus.ingest(ev({ ts: clock.now }));
		clock.now = 2 * HOUR;
		bus.ingest(ev({ ts: clock.now, path: 'b.md' }));
		clock.now += 5000;
		expect(bus.recent().map((e) => e.path)).toEqual(['b.md']);
	});

	it('effects end instead of animating until time catches up', () => {
		const s = new Scene({ name: 'comet', durationMs: 1000, intensity: 1, maxLanes: 6, reducedMotion: false });
		s.add({ lane: 'a', color: '#fff', path: 'a.md', linkedToPrev: false, op: 'read' }, 10 * HOUR);
		expect(s.alive(2 * HOUR)).toBe(false);
	});

	it('the UI throttle waits at most one interval', () => {
		let wait = -1;
		let now = 10 * HOUR;
		let cb = () => {};
		const run = throttle(() => {}, 250, { set: (f, ms) => ((cb = f), (wait = ms), 1), clear: () => {}, now: () => now });
		run();
		cb();
		now = 2 * HOUR;
		run();
		expect(wait).toBeLessThanOrEqual(250);
	});

	it('lanes still go idle and are forgotten', () => {
		const l = new LaneTracker();
		const { bus } = makeBus({ now: 1000 });
		l.update(bus.ingest(ev()) as PulseEvent, 10 * HOUR);
		l.prune(2 * HOUR);
		expect(l.active(2 * HOUR + 200_000)).toEqual([]);
	});
});

describe('many writers', () => {
	it('late lines are put back in event-time order for replay', () => {
		const { bus } = makeBus({ now: 5000 });
		for (const ts of [1000, 3000, 2000]) bus.ingest(ev({ ts, path: `${ts}.md` }));
		expect(bus.recent().map((e) => e.ts)).toEqual([1000, 2000, 3000]);
	});

	it('two sessions of one agent do not draw a trail between their notes', () => {
		const { bus, seen } = makeBus({ now: 5000 });
		bus.ingest(ev({ session: 's1', path: 'a.md' }));
		bus.ingest(ev({ session: 's2', path: 'x.md', ts: 1100 }));
		bus.ingest(ev({ session: 's1', path: 'b.md', ts: 1200 }));
		expect(seen.map((e) => e.prev)).toEqual([undefined, undefined, 'a.md']);
	});
});

describe('graph changes', () => {
	it('a renamed or replaced note is not drawn at another note', () => {
		const nodes = [
			{ id: 'a.md', x: 0, y: 0 },
			{ id: 'b.md', x: 50, y: 0 },
		];
		const p = coreGraphAdapter.projector({ renderer: { nodes, panX: 0, panY: 0, scale: 1, width: 100, height: 100, px: { renderer: { width: 100, height: 100 } } } });
		const out = { x: -1, y: -1 };
		p.begin(100, 100);
		expect(p.project('a.md', out)).toBe(true);
		// Same array, same length: a.md deleted, c.md created.
		nodes[0] = { id: 'c.md', x: 90, y: 90 };
		p.begin(100, 100);
		expect(p.project('a.md', out)).toBe(false);
	});

	// Obsidian pans in device pixels but reports its size in CSS pixels. Numbers from a real 125% display.
	it.each([
		['the drawing buffer', { px: { renderer: { width: 1279, height: 1341 } } }, 1],
		['devicePixelRatio when the buffer is not readable', {}, 1.25],
	])('lands on the note on a scaled display, using %s', (_name, extra, ratio) => {
		vi.stubGlobal('window', { devicePixelRatio: ratio });
		const renderer = { nodes: [{ id: 'a.md', x: 0, y: 0 }, { id: 'b.md', x: 1000, y: -1000 }], panX: 639.375, panY: 670.625, scale: 0.2, width: 1023, height: 1073, ...extra };
		const p = coreGraphAdapter.projector({ renderer });
		const out = { x: 0, y: 0 };
		expect(p.begin(1023, 1073)).toBe(true);
		p.project('a.md', out);
		expect(Math.abs(out.x - 511.5)).toBeLessThan(1);
		expect(Math.abs(out.y - 536.5)).toBeLessThan(1);
		p.project('b.md', out);
		expect(Math.abs(out.x - 671.5)).toBeLessThan(1);
		expect(Math.abs(out.y - 376.5)).toBeLessThan(1);
		vi.unstubAllGlobals();
	});

	it('the caption strip keeps clear of side panels', () => {
		const box = (left: number, top: number, w: number, h: number) => ({ left, top, right: left + w, bottom: top + h });
		const view = box(44, 40, 1023, 1112);
		const strip = box(200, 1106, 700, 32);
		const nav = box(1019, 982, 38, 134);
		expect(sideInsets(view, strip, [box(54, 89, 300, 1053), nav])).toEqual({ left: 310, right: 48 });
		// Collapsed to its header: nothing at the strip's height.
		expect(sideInsets(view, strip, [box(54, 89, 300, 40)])).toEqual({ left: 0, right: 0 });
		// Too narrow to share.
		expect(sideInsets(box(0, 0, 400, 800), box(10, 760, 380, 30), [box(0, 0, 300, 800)])).toEqual({ left: 0, right: 0 });
	});

	it('reads theme backgrounds given as color(srgb …)', () => {
		expect(parseCssColor('color(srgb 1 0.5 0)')).toEqual([255, 127.5, 0]);
	});
});
