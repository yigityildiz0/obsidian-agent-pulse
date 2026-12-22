/** Small pure helpers that keep the UI calm: overflow chips and rate limiting. */

/** First `max` items, plus how many were left out (shown as a "+N" chip). */
export function splitOverflow<T>(items: readonly T[], max: number): { shown: T[]; extra: number } {
	const n = Math.max(0, Math.floor(max));
	return { shown: items.slice(0, n), extra: Math.max(0, items.length - n) };
}

/**
 * Display order that does not reshuffle: keys keep the slot they first got, so rows and chips
 * stay put while their lanes take turns being the most recent. `forget` drops keys no longer shown.
 */
export class StableOrder {
	private seq = 0;
	private slots = new Map<string, number>();

	sort<T>(items: T[], key: (item: T) => string): T[] {
		// Assign ranks in item order first: the comparator visits items in no fixed order.
		for (const it of items) if (!this.slots.has(key(it))) this.slots.set(key(it), this.seq++);
		const rank = (it: T) => this.slots.get(key(it)) ?? 0;
		return items.sort((a, b) => rank(a) - rank(b));
	}

	forget(keep: Set<string>): void {
		for (const k of this.slots.keys()) if (!keep.has(k)) this.slots.delete(k);
	}

	/**
	 * Stable order first, then the overflow cut: an item keeps its visible slot until it leaves
	 * `items`, so a recency-sorted input never swaps the item at the cut-off with the "+N" chip.
	 */
	pick<T>(items: readonly T[], key: (item: T) => string, max: number): { shown: T[]; extra: number } {
		this.forget(new Set(items.map(key)));
		return splitOverflow(this.sort([...items], key), max);
	}
}

export interface Timers {
	set(cb: () => void, ms: number): number;
	clear(id: number): void;
	now(): number;
}

export interface Throttled {
	(): void;
	cancel(): void;
}

/**
 * Coalesce calls into at most one run per `ms`. A call after a quiet spell runs on the next
 * macrotask (so a synchronous burst becomes one run); later calls wait out the interval.
 */
export function throttle(fn: () => void, ms: number, timers: Timers): Throttled {
	let id = 0;
	let last = -Infinity;
	const run = () => {
		id = 0;
		last = timers.now();
		fn();
	};
	const call = (() => {
		if (id) return;
		// Clamped both ways: after the clock is set back, the wait must not grow to hours.
		id = timers.set(run, Math.max(0, Math.min(ms, last + ms - timers.now())));
	}) as Throttled;
	call.cancel = () => {
		if (id) timers.clear(id);
		id = 0;
	};
	return call;
}

type Box = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;
/** Below this free width the strip keeps the full width: the panel is then on top, as the user opened it. */
const MIN_FREE = 220;

/** How far panels at the strip's height reach in from the left and right edge of the view. */
export function sideInsets(view: Box, strip: Box, panels: Box[]): { left: number; right: number } {
	const mid = (view.left + view.right) / 2;
	let left = 0;
	let right = 0;
	for (const p of panels) {
		if (p.right <= p.left || p.bottom <= strip.top || p.top >= strip.bottom) continue;
		if ((p.left + p.right) / 2 < mid) left = Math.max(left, p.right - view.left);
		else right = Math.max(right, view.right - p.left);
	}
	return view.right - view.left - left - right < MIN_FREE ? { left: 0, right: 0 } : { left, right };
}
