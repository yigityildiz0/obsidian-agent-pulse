/** Per-lane live state for the monitor, captions and status bar. Pure module. */
import type { Op } from './protocol';
import { WRITE_OPS, type PulseEvent } from './bus';

export const IDLE_MS = 30_000;
export const ACTIVE_MS = 120_000;
const FORGET_MS = 15 * 60_000;

export interface LaneState {
	lane: string;
	agent: string;
	sub?: string;
	subType?: string;
	label: string;
	color: string;
	path?: string;
	op: Op;
	lastTs: number;
	reads: number;
	writes: number;
	ended: boolean;
	counts: number[];
	stamps: number[];
}

export class LaneTracker {
	readonly lanes = new Map<string, LaneState>();
	lastEventAt = 0;

	update(ev: PulseEvent, now: number): void {
		let s = this.lanes.get(ev.lane);
		if (!s) {
			s = {
				lane: ev.lane,
				agent: ev.agent,
				label: ev.label,
				color: ev.color,
				op: ev.op,
				lastTs: now,
				reads: 0,
				writes: 0,
				ended: false,
				counts: new Array<number>(60).fill(0),
				stamps: new Array<number>(60).fill(0),
			};
			if (ev.sub) s.sub = ev.sub;
			this.lanes.set(ev.lane, s);
		}
		if (ev.subType) s.subType = ev.subType;
		s.label = ev.label;
		s.color = ev.color;
		s.op = ev.op;
		s.lastTs = now;
		s.ended = ev.op === 'stop';
		if (ev.path) s.path = ev.path;
		if (ev.op === 'read' || ev.op === 'search') s.reads++;
		else if (WRITE_OPS.has(ev.op)) s.writes++;
		if (ev.path) {
			const sec = Math.floor(now / 1000);
			const i = sec % 60;
			if (s.stamps[i] !== sec) {
				s.stamps[i] = sec;
				s.counts[i] = 0;
			}
			s.counts[i] = (s.counts[i] ?? 0) + 1;
		}
		this.lastEventAt = now;
	}

	/** Lanes with activity in the window, newest first. */
	active(now: number, windowMs = ACTIVE_MS): LaneState[] {
		const out: LaneState[] = [];
		for (const s of this.lanes.values()) if (now - s.lastTs <= windowMs) out.push(s);
		return out.sort((a, b) => b.lastTs - a.lastTs);
	}

	/** Events per second over the last 60 s, oldest first. */
	spark(s: LaneState, now: number): number[] {
		const nowSec = Math.floor(now / 1000);
		const out: number[] = [];
		for (let k = 59; k >= 0; k--) {
			const sec = nowSec - k;
			const i = ((sec % 60) + 60) % 60;
			out.push(s.stamps[i] === sec ? (s.counts[i] ?? 0) : 0);
		}
		return out;
	}

	prune(now: number): void {
		// The clock was set back: without this a lane would look active until time catches up.
		if (this.lastEventAt > now + 1000) this.lastEventAt = now;
		for (const [k, s] of this.lanes) {
			if (s.lastTs > now + 1000) s.lastTs = now;
			if (now - s.lastTs > FORGET_MS) this.lanes.delete(k);
		}
	}

	/** Re-colour after a theme or palette change. */
	recolor(colorFor: (agent: string, sub?: string) => string): void {
		for (const s of this.lanes.values()) s.color = colorFor(s.agent, s.sub);
	}

	clear(): void {
		this.lanes.clear();
		this.lastEventAt = 0;
	}
}
