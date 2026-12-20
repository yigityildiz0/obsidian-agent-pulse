import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { splitOverflow, StableOrder, throttle, type Timers } from '../src/ui/limits';

describe('caption overflow', () => {
	it('shows up to three chips and counts the rest', () => {
		expect(splitOverflow(['a', 'b'], 3)).toEqual({ shown: ['a', 'b'], extra: 0 });
		expect(splitOverflow(['a', 'b', 'c'], 3)).toEqual({ shown: ['a', 'b', 'c'], extra: 0 });
		expect(splitOverflow(['a', 'b', 'c', 'd', 'e'], 3)).toEqual({ shown: ['a', 'b', 'c'], extra: 2 });
		expect(splitOverflow([], 3)).toEqual({ shown: [], extra: 0 });
	});
});

describe('throttle', () => {
	let timers: Timers;
	beforeEach(() => {
		vi.useFakeTimers();
		timers = {
			set: (cb, ms) => setTimeout(cb, ms) as unknown as number,
			clear: (id) => clearTimeout(id as unknown as ReturnType<typeof setTimeout>),
			now: () => Date.now(),
		};
	});
	afterEach(() => vi.useRealTimers());

	it('turns a synchronous burst into one run', () => {
		const fn = vi.fn();
		const th = throttle(fn, 250, timers);
		for (let i = 0; i < 50; i++) th();
		expect(fn).not.toHaveBeenCalled();
		vi.advanceTimersByTime(0);
		expect(fn).toHaveBeenCalledTimes(1);
	});

	it('runs at most 4 times a second under a steady stream', () => {
		const fn = vi.fn();
		const th = throttle(fn, 250, timers);
		for (let t = 0; t < 2000; t += 10) {
			th();
			vi.advanceTimersByTime(10);
		}
		vi.advanceTimersByTime(300);
		expect(fn.mock.calls.length).toBeGreaterThanOrEqual(8);
		expect(fn.mock.calls.length).toBeLessThanOrEqual(9);
	});

	it('never drops the last call and can be cancelled', () => {
		const fn = vi.fn();
		const th = throttle(fn, 250, timers);
		th();
		vi.advanceTimersByTime(0);
		th();
		vi.advanceTimersByTime(100);
		expect(fn).toHaveBeenCalledTimes(1);
		vi.advanceTimersByTime(200);
		expect(fn).toHaveBeenCalledTimes(2);
		th();
		th.cancel();
		vi.advanceTimersByTime(1000);
		expect(fn).toHaveBeenCalledTimes(2);
	});
});

describe('stable order', () => {
	it('keeps first-seen order while recency changes, and appends newcomers', () => {
		const o = new StableOrder();
		const id = (s: string) => s;
		expect(o.sort(['b', 'a'], id)).toEqual(['b', 'a']);
		expect(o.sort(['a', 'b'], id)).toEqual(['b', 'a']);
		expect(o.sort(['c', 'a', 'b'], id)).toEqual(['b', 'a', 'c']);
		o.forget(new Set(['a', 'c']));
		expect(o.sort(['b', 'c', 'a'], id)).toEqual(['a', 'c', 'b']);
	});

	it('picks the visible set after the stable sort, so the cut-off never flickers', () => {
		const o = new StableOrder();
		const id = (s: string) => s;
		// Recency order (newest first) changes every refresh; four lanes, three slots.
		expect(o.pick(['a', 'b', 'c', 'd'], id, 3)).toEqual({ shown: ['a', 'b', 'c'], extra: 1 });
		expect(o.pick(['d', 'a', 'b', 'c'], id, 3)).toEqual({ shown: ['a', 'b', 'c'], extra: 1 });
		expect(o.pick(['c', 'd', 'b', 'a'], id, 3)).toEqual({ shown: ['a', 'b', 'c'], extra: 1 });
		// A visible lane goes idle (leaves the list): the overflowed one takes the free slot.
		expect(o.pick(['d', 'c', 'a'], id, 3)).toEqual({ shown: ['a', 'c', 'd'], extra: 0 });
	});
});
