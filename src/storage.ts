/** Disk storage measurement, bounded history queries, and log pruning for Agent Pulse. */
import { existsSync, promises as fsp } from 'fs';
import { join } from 'path';
import { parseLine, type Op, type ProtocolEvent } from './protocol';

const PULSE_DIR = '.agent-pulse';
const MAX_HISTORY_READ_BYTES = 4 * 1024 * 1024;
const DEFAULT_RESULT_LIMIT = 200;

export interface LogStorageStats {
	eventsBytes: number;
	rotatedBytes: number;
	legacyBytes: number;
	totalBytes: number;
	pulseBytes: number;
}

export interface PruneResult {
	removedLines: number;
	keptLines: number;
	bytesBefore: number;
	bytesAfter: number;
}

export type HistoryOpFilter = 'all' | 'write' | 'read' | 'search';

export interface HistoryQuery {
	sinceMs: number; // 0 = no lower age bound
	agent?: string | null;
	op?: HistoryOpFilter;
	search?: string;
	limit?: number;
	now?: number;
	exclude?: RegExp[];
}

export interface HistoryResult {
	events: ProtocolEvent[];
	totalMatched: number;
	agents: string[];
	truncated: boolean;
}

const WRITE_SET: ReadonlySet<Op> = new Set<Op>(['write', 'create', 'delete', 'rename']);

/** Format byte count cleanly as B, KB, MB, or GB. */
export function formatBytes(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
	if (bytes < 1024) return `${Math.round(bytes)} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
	if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
	return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

async function fileSize(path: string): Promise<number> {
	try {
		const st = await fsp.lstat(path);
		return st.isFile() && !st.isSymbolicLink() ? st.size : 0;
	} catch {
		return 0;
	}
}

/** Measure exact disk bytes for `.agent-pulse` logs and optional legacy `.cortex/activity.jsonl`. */
export async function measureLogStorage(vaultBase: string | null): Promise<LogStorageStats> {
	if (!vaultBase) return { eventsBytes: 0, rotatedBytes: 0, legacyBytes: 0, totalBytes: 0, pulseBytes: 0 };
	const dir = join(vaultBase, PULSE_DIR);
	const [eventsBytes, rotatedBytes, legacyBytes] = await Promise.all([
		fileSize(join(dir, 'events.jsonl')),
		fileSize(join(dir, 'events.1.jsonl')),
		fileSize(join(vaultBase, '.cortex', 'activity.jsonl')),
	]);
	const pulseBytes = eventsBytes + rotatedBytes;
	return { eventsBytes, rotatedBytes, legacyBytes, pulseBytes, totalBytes: pulseBytes + legacyBytes };
}

/** Read at most `maxBytes` from the end of a file (never loads giant logs into memory). */
async function readTailText(path: string, maxBytes: number): Promise<{ text: string; truncated: boolean }> {
	let fh: fsp.FileHandle | null = null;
	try {
		const st = await fsp.lstat(path);
		if (!st.isFile() || st.isSymbolicLink() || st.size === 0) return { text: '', truncated: false };
		fh = await fsp.open(path, 'r');
		const start = Math.max(0, st.size - maxBytes);
		const len = st.size - start;
		const buf = Buffer.allocUnsafe(len);
		const { bytesRead } = await fh.read(buf, 0, len, start);
		let slice = buf.subarray(0, bytesRead);
		let truncated = start > 0;
		if (truncated) {
			const nl = slice.indexOf(0x0a);
			if (nl >= 0) slice = slice.subarray(nl + 1);
			else return { text: '', truncated: true };
		}
		return { text: slice.toString('utf8'), truncated };
	} catch {
		return { text: '', truncated: false };
	} finally {
		await fh?.close();
	}
}

function matchesOp(op: Op, filter: HistoryOpFilter): boolean {
	if (filter === 'all') return true;
	if (filter === 'write') return WRITE_SET.has(op);
	if (filter === 'read') return op === 'read';
	return op === 'search';
}

/** Query persisted history logs (newest first), bounded in both bytes read and rows returned. */
export async function readHistoryEvents(vaultBase: string | null, query: HistoryQuery): Promise<HistoryResult> {
	if (!vaultBase) return { events: [], totalMatched: 0, agents: [], truncated: false };
	const dir = join(vaultBase, PULSE_DIR);
	const files = [join(dir, 'events.jsonl'), join(dir, 'events.1.jsonl')];
	const now = query.now ?? Date.now();
	const cutoff = query.sinceMs > 0 ? now - query.sinceMs : 0;
	const opFilter = query.op ?? 'all';
	const searchLow = (query.search ?? '').trim().toLowerCase();
	const limit = Math.max(1, Math.min(query.limit ?? DEFAULT_RESULT_LIMIT, 1000));
	const exclude = query.exclude ?? [];

	let budget = MAX_HISTORY_READ_BYTES;
	let truncated = false;
	const agentSet = new Set<string>();
	const matched: ProtocolEvent[] = [];

	// Read newest file first (`events.jsonl`), then rotated (`events.1.jsonl`).
	for (const file of files) {
		if (budget <= 0) {
			truncated = true;
			break;
		}
		if (!existsSync(file)) continue;
		const { text, truncated: fileCut } = await readTailText(file, budget);
		if (fileCut) truncated = true;
		budget -= Buffer.byteLength(text, 'utf8');
		if (!text) continue;
		const lines = text.split('\n');
		for (let i = lines.length - 1; i >= 0; i--) {
			const raw = lines[i]?.trim();
			if (!raw) continue;
			const ev = parseLine(raw, now);
			if (!ev) continue;
			if (cutoff > 0 && ev.ts < cutoff) continue;
			if (ev.path && exclude.length > 0) {
				const base = ev.path.slice(ev.path.lastIndexOf('/') + 1);
				if (exclude.some((re) => re.test(ev.path!) || re.test(base))) continue;
			}
			agentSet.add(ev.agent);
			if (query.agent && ev.agent !== query.agent) continue;
			if (!matchesOp(ev.op, opFilter)) continue;
			if (searchLow) {
				const hay = `${ev.agent} ${ev.path ?? ''} ${ev.tool ?? ''} ${ev.model ?? ''}`.toLowerCase();
				if (!hay.includes(searchLow)) continue;
			}
			matched.push(ev);
		}
	}

	// Ensure strict newest-first order across rotated boundary (skip sort if already ordered).
	for (let i = 1; i < matched.length; i++) {
		if ((matched[i] as ProtocolEvent).ts > (matched[i - 1] as ProtocolEvent).ts) {
			matched.sort((a, b) => b.ts - a.ts);
			break;
		}
	}
	return {
		events: matched.slice(0, limit),
		totalMatched: matched.length,
		agents: [...agentSet].sort(),
		truncated: truncated || matched.length > limit,
	};
}

/** Fast extractor for `"ts":<digits>` without full JSON.parse (used during log pruning). */
function extractTsMs(line: string): number | null {
	const idx = line.indexOf('"ts":');
	if (idx < 0) return null;
	let i = idx + 5;
	while (i < line.length && line.charCodeAt(i) === 32) i++;
	const start = i;
	while (i < line.length) {
		const c = line.charCodeAt(i);
		if (c < 48 || c > 57) break;
		i++;
	}
	if (i === start) return null;
	const raw = Number(line.slice(start, i));
	if (!Number.isFinite(raw) || raw <= 0) return null;
	return raw < 1e11 ? raw * 1000 : raw;
}

/** Prune `.agent-pulse/events.1.jsonl` + `events.jsonl` atomically by age and total maxBytes. */
export async function pruneLogs(vaultBase: string, retentionHours: number, maxBytes: number, now = Date.now()): Promise<PruneResult> {
	const dir = join(vaultBase, PULSE_DIR);
	const primary = join(dir, 'events.jsonl');
	const rotated = join(dir, 'events.1.jsonl');
	const [b1, b2] = await Promise.all([fileSize(primary), fileSize(rotated)]);
	const bytesBefore = b1 + b2;
	if (!existsSync(dir) || bytesBefore === 0) {
		return { removedLines: 0, keptLines: 0, bytesBefore, bytesAfter: bytesBefore };
	}

	const hours = Number.isFinite(retentionHours) && retentionHours > 0 ? retentionHours : 168;
	const cutoff = now - hours * 3_600_000;
	const cap = Math.max(32 * 1024, Math.floor(maxBytes));

	const kept: string[] = [];
	let keptBytes = 0;
	let removedLines = 0;
	const readLimit = Math.max(cap * 2, 4 * 1024 * 1024);

	for (const p of [rotated, primary]) {
		if (!existsSync(p)) continue;
		const { text } = await readTailText(p, readLimit);
		if (!text) continue;
		for (const raw of text.split('\n')) {
			const line = raw.trim();
			if (!line) continue;
			const ts = extractTsMs(line);
			if (ts !== null && ts < cutoff) {
				removedLines++;
				continue;
			}
			keptBytes += Buffer.byteLength(line, 'utf8') + 1;
			kept.push(line);
		}
	}

	let start = 0;
	while (keptBytes > cap && start < kept.length) {
		keptBytes -= Buffer.byteLength(kept[start]!, 'utf8') + 1;
		start++;
		removedLines++;
	}

	const tmp = join(dir, 'events.jsonl.tmp');
	const out = start < kept.length ? `${kept.slice(start).join('\n')}\n` : '';
	await fsp.writeFile(tmp, out, 'utf8');
	await fsp.rename(tmp, primary);
	if (existsSync(rotated)) await fsp.rm(rotated, { force: true });

	return {
		removedLines,
		keptLines: kept.length - start,
		bytesBefore,
		bytesAfter: Buffer.byteLength(out, 'utf8'),
	};
}
