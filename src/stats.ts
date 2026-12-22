/** What each agent touched since Obsidian started: counts, most touched notes. In memory only. Pure module. */
import { WRITE_OPS, type PulseEvent } from './bus';

export interface NoteStat {
	path: string;
	reads: number;
	writes: number;
}

export interface Summary {
	/** Distinct notes, not events. */
	read: number;
	written: number;
	searches: number;
	top: NoteStat[];
}

interface AgentStat {
	searches: number;
	notes: Map<string, NoteStat>;
}

const MAX_NOTES = 3000;

export class SessionStats {
	/** Changes with every event, so views can skip work. */
	version = 0;
	private agents = new Map<string, AgentStat>();

	add(ev: Pick<PulseEvent, 'agent' | 'op' | 'path' | 'from'>): void {
		if (ev.op === 'start' || ev.op === 'stop') return;
		this.version++;
		let a = this.agents.get(ev.agent);
		if (!a) this.agents.set(ev.agent, (a = { searches: 0, notes: new Map() }));
		if (ev.op === 'search') a.searches++;
		if (!ev.path) return;
		if (ev.op === 'rename' && ev.from) this.rename(ev.from, ev.path);
		let n = a.notes.get(ev.path);
		if (!n) a.notes.set(ev.path, (n = { path: ev.path, reads: 0, writes: 0 }));
		if (ev.op === 'read') n.reads++;
		else if (WRITE_OPS.has(ev.op)) n.writes++;
		if (a.notes.size > MAX_NOTES) for (const k of a.notes.keys()) {
			a.notes.delete(k);
			break;
		}
	}

	private rename(from: string, to: string): void {
		for (const a of this.agents.values()) {
			const n = a.notes.get(from);
			if (!n) continue;
			a.notes.delete(from);
			const old = a.notes.get(to);
			a.notes.set(to, { path: to, reads: n.reads + (old?.reads ?? 0), writes: n.writes + (old?.writes ?? 0) });
		}
	}

	/** One agent, or everyone when `agent` is null. */
	summary(agent: string | null, top = 5): Summary {
		const all = new Map<string, NoteStat>();
		let searches = 0;
		for (const [name, a] of this.agents) {
			if (agent !== null && name !== agent) continue;
			searches += a.searches;
			for (const n of a.notes.values()) {
				const m = all.get(n.path);
				if (m) {
					m.reads += n.reads;
					m.writes += n.writes;
				} else all.set(n.path, { ...n });
			}
		}
		let read = 0;
		let written = 0;
		const list: NoteStat[] = [];
		for (const n of all.values()) {
			if (n.reads) read++;
			if (n.writes) written++;
			if (n.reads + n.writes) list.push(n);
		}
		list.sort((x, y) => y.reads + y.writes - (x.reads + x.writes) || y.writes - x.writes || (x.path < y.path ? -1 : 1));
		return { read, written, searches, top: list.slice(0, top) };
	}

	get names(): string[] {
		return [...this.agents.keys()];
	}

	clear(): void {
		this.agents.clear();
		this.version++;
	}
}
