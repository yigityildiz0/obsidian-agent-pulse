/** Rendering quality tiers and the auto governor. Pure module: no DOM access. */

export type QualityPref = 'auto' | 'low' | 'high';
export type Tier = 'low' | 'high';
export const QUALITY_PREFS: readonly QualityPref[] = ['auto', 'low', 'high'];

export interface QualityCaps {
	/** Live effects the scene may hold. */
	particles: number;
	/** Segments in a tapered comet tail. */
	trailSteps: number;
	/** Tail length as a fraction of the path. */
	tail: number;
	/** Provider-specific trails (double strand, sparks, blocks); off = one plain tail for everyone. */
	detail: boolean;
	/** Backing-store pixel ratio cap. */
	dpr: number;
}

export function capsFor(tier: Tier, devicePixelRatio = 1): QualityCaps {
	return tier === 'low'
		? { particles: 48, trailSteps: 5, tail: 0.24, detail: false, dpr: 1 }
		: { particles: 160, trailSteps: 12, tail: 0.38, detail: true, dpr: Math.max(1, Math.min(devicePixelRatio || 1, 2)) };
}

export interface Hardware {
	cores?: number;
	memoryGb?: number;
}

/** Few cores or little memory: start (and stay) low in auto mode. */
export function hardwareIsWeak(hw: Hardware): boolean {
	return (!!hw.cores && hw.cores <= 4) || (!!hw.memoryGb && hw.memoryGb <= 4);
}

/** Smoothed frame time above this for DOWN_MS drops to low. */
export const SLOW_MS = 20;
export const DOWN_MS = 1500;
/** Smoothed frame time below this for upMs (with backoff) returns to high. */
export const FAST_MS = 14;
export const UP_MS = 6000;
const UP_MAX_MS = 60_000;

/**
 * Auto quality with hysteresis: different thresholds and dwell times for going down and
 * up, and a doubling wait after each slow-frame downgrade so it does not flap.
 */
export class QualityGovernor {
	private ema = 0;
	private since = -1;
	private upMs = UP_MS;
	private weak: boolean;
	private current: Tier;

	constructor(
		private pref: QualityPref,
		hw: Hardware = {},
	) {
		this.weak = hardwareIsWeak(hw);
		this.current = this.initial();
	}

	get tier(): Tier {
		return this.current;
	}

	setPref(pref: QualityPref): boolean {
		const before = this.current;
		this.pref = pref;
		this.current = this.initial();
		this.upMs = UP_MS;
		this.reset();
		return before !== this.current;
	}

	/** Animation stopped or had a long gap: forget the running average, keep the tier. */
	reset(): void {
		this.ema = 0;
		this.since = -1;
	}

	/** Feed one frame interval; returns true when the tier changed. */
	sample(frameMs: number, now: number): boolean {
		if (this.pref !== 'auto' || !(frameMs > 0)) return false;
		this.ema = this.ema ? this.ema * 0.85 + frameMs * 0.15 : frameMs;
		if (this.current === 'high') {
			if (this.ema <= SLOW_MS) return this.hold();
			if (this.since < 0) this.since = now;
			if (now - this.since < DOWN_MS) return false;
			this.current = 'low';
			this.upMs = Math.min(UP_MAX_MS, this.upMs * 2);
			this.reset();
			return true;
		}
		if (this.weak || this.ema >= FAST_MS) return this.hold();
		if (this.since < 0) this.since = now;
		if (now - this.since < this.upMs) return false;
		this.current = 'high';
		this.reset();
		return true;
	}

	private hold(): false {
		this.since = -1;
		return false;
	}

	private initial(): Tier {
		if (this.pref !== 'auto') return this.pref;
		return this.weak ? 'low' : 'high';
	}
}
