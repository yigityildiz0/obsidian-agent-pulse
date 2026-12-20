import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Demo, DEMO_MS } from '../src/demo';

const app = (n: number) =>
	({
		vault: { getMarkdownFiles: () => Array.from({ length: n }, (_, i) => ({ path: `n${i}.md` })) },
		metadataCache: { resolvedLinks: {} },
	}) as never;

describe('Demo', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.stubGlobal('window', { setTimeout: setTimeout, clearTimeout: clearTimeout });
	});
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it('refuses to start with fewer than two notes', () => {
		const d = new Demo(app(1), vi.fn(), vi.fn());
		expect(d.start()).toBe(false);
		expect(d.running).toBe(false);
	});

	it('streams events, stops on demand and reports the end once', () => {
		const emit = vi.fn();
		const end = vi.fn();
		const d = new Demo(app(5), emit, end);
		expect(d.start()).toBe(true);
		vi.advanceTimersByTime(4000);
		expect(emit).toHaveBeenCalled();
		expect(d.elapsed()).toBeGreaterThan(3000);
		d.stop();
		d.stop();
		expect(d.running).toBe(false);
		expect(end).toHaveBeenCalledTimes(1);
		const n = emit.mock.calls.length;
		vi.advanceTimersByTime(10_000);
		expect(emit.mock.calls.length).toBe(n);
	});

	it('ends by itself after DEMO_MS and clamps elapsed', () => {
		const end = vi.fn();
		const d = new Demo(app(5), vi.fn(), end);
		d.start();
		vi.advanceTimersByTime(DEMO_MS + 1000);
		expect(d.running).toBe(false);
		expect(end).toHaveBeenCalledTimes(1);
		expect(d.elapsed()).toBe(DEMO_MS);
	});
});
