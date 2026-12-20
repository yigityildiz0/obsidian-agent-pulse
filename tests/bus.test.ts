import { describe, expect, it } from 'vitest';
import { BUFFER_MAX, LINK_WINDOW_MS, PulseBus, RecentPaths, RingBuffer, isLinked, type PulseEvent, type ResolvedLinks } from '../src/bus';
import type { ProtocolEvent } from '../src/protocol';

function makeBus(links: ResolvedLinks, clock: { now: number }) {
	const seen: PulseEvent[] = [];
	const bus = new PulseBus({
		colorFor: (a, s) => (s ? '#111111' : '#222222'),
		label: (a, st) => (st ? `${a} · ${st}` : a),
		links: () => links,
		broadcast: (ev) => seen.push(ev),
		now: () => clock.now,
	});
	return { bus, seen };
}

const ev = (path: string, ts: number, extra: Partial<ProtocolEvent> = {}): ProtocolEvent => ({ v: 1, ts, agent: 'claude', op: 'read', path, ...extra });

describe('isLinked', () => {
	it('checks both directions', () => {
		const links = { 'a.md': { 'b.md': 1 } };
		expect(isLinked(links, 'a.md', 'b.md')).toBe(true);
		expect(isLinked(links, 'b.md', 'a.md')).toBe(true);
		expect(isLinked(links, 'a.md', 'c.md')).toBe(false);
	});
});

describe('linkedToPrev', () => {
	const links = { 'a.md': { 'b.md': 1 }, 'c.md': { 'b.md': 2 } };

	it('is true for a linked step in the same lane within the window', () => {
		const clock = { now: 1000 };
		const { bus } = makeBus(links, clock);
		expect(bus.ingest(ev('a.md', 1000))?.linkedToPrev).toBe(false);
		const second = bus.ingest(ev('b.md', 2000));
		expect(second?.linkedToPrev).toBe(true);
		expect(second?.prev).toBe('a.md');
		expect(bus.ingest(ev('c.md', 3000))?.linkedToPrev).toBe(true); // backlink direction
	});

	it('is false outside the window, across lanes, or for unlinked notes', () => {
		const clock = { now: 0 };
		const { bus } = makeBus(links, clock);
		bus.ingest(ev('a.md', 0));
		expect(bus.ingest(ev('b.md', LINK_WINDOW_MS + 1))?.linkedToPrev).toBe(false);
		bus.ingest(ev('a.md', 100_000));
		expect(bus.ingest(ev('b.md', 101_000, { sub: 'x1' }))?.linkedToPrev).toBe(false);
		expect(bus.ingest(ev('d.md', 102_000))?.linkedToPrev).toBe(false);
	});

	it('assigns lanes, labels, colours and ids', () => {
		const clock = { now: 0 };
		const { bus, seen } = makeBus({}, clock);
		const e = bus.ingest(ev('a.md', 0, { sub: 'ab', subType: 'Explore' }));
		expect(e).toMatchObject({ lane: 'claudeab', label: 'claude · Explore', color: '#111111', id: 1 });
		expect(seen).toHaveLength(1);
	});

	it('buffers history without broadcasting, and drops events while paused', () => {
		const clock = { now: 0 };
		const { bus, seen } = makeBus({}, clock);
		bus.ingest(ev('a.md', 0), { history: true });
		expect(seen).toHaveLength(0);
		expect(bus.recent()).toHaveLength(1);
		bus.paused = true;
		expect(bus.ingest(ev('b.md', 0))).toBeNull();
	});
});

describe('RingBuffer', () => {
	it('keeps at most maxCount items, oldest dropped first', () => {
		const r = new RingBuffer<{ ts: number; n: number }>(5, 1e9);
		for (let i = 0; i < 12; i++) r.push({ ts: i, n: i }, i);
		expect(r.size).toBe(5);
		expect(r.toArray().map((x) => x.n)).toEqual([7, 8, 9, 10, 11]);
	});

	it('drops items older than maxAge', () => {
		const r = new RingBuffer<{ ts: number }>(100, 1000);
		r.push({ ts: 0 }, 0);
		r.push({ ts: 500 }, 500);
		r.push({ ts: 1600 }, 1600);
		expect(r.toArray().map((x) => x.ts)).toEqual([1600]);
		r.clear();
		expect(r.size).toBe(0);
	});

	it('bus buffer is capped at 5000 events and 15 minutes', () => {
		const clock = { now: 0 };
		const { bus } = makeBus({}, clock);
		for (let i = 0; i < BUFFER_MAX + 50; i++) bus.ingest(ev(`n${i}.md`, i));
		expect(bus.recent().length).toBe(BUFFER_MAX);
		clock.now = 16 * 60_000;
		expect(bus.recent().length).toBe(0);
	});
});

describe('RecentPaths', () => {
	it('suppresses vault echoes within 2.5 s either side', () => {
		const r = new RecentPaths();
		r.mark('a.md', 10_000);
		expect(r.suppresses('a.md', 9_000)).toBe(true);
		expect(r.suppresses('a.md', 12_400)).toBe(true);
		expect(r.suppresses('a.md', 12_600)).toBe(false);
		expect(r.suppresses('b.md', 10_000)).toBe(false);
	});
});
