/** Agent Pulse event protocol v1 (see PROTOCOL.md). Pure module: no Obsidian imports. */

export type Op = 'read' | 'write' | 'create' | 'delete' | 'rename' | 'search' | 'start' | 'stop';

export const OPS: readonly Op[] = ['read', 'write', 'create', 'delete', 'rename', 'search', 'start', 'stop'];

export interface ProtocolEvent {
	v: number;
	ts: number;
	agent: string;
	op: Op;
	path?: string;
	from?: string;
	session?: string;
	sub?: string;
	subType?: string;
	tool?: string;
	model?: string;
}

/** Ops that must carry a path. `search` may or may not; `start`/`stop` never do. */
const PATH_OPS = new Set<Op>(['read', 'write', 'create', 'delete', 'rename']);

/** Cortex Graph and other legacy writers use looser op names. */
const OP_ALIASES: Record<string, Op> = {
	edit: 'write',
	modify: 'write',
	update: 'write',
	view: 'read',
	open: 'read',
	new: 'create',
	remove: 'delete',
	move: 'rename',
};

const AGENT_RE = /^[a-z0-9_-]{1,32}$/;
export const MAX_PATH = 512;
const FUTURE_SLACK_MS = 60_000;

// eslint-disable-next-line no-control-regex -- strips control characters from untrusted log fields
const CONTROL_RE = /[\u0000-\u001f\u007f]/g;
// eslint-disable-next-line no-control-regex -- detects control characters in untrusted paths
const CONTROL_TEST = /[\u0000-\u001f\u007f]/;

function str(v: unknown, max: number): string | undefined {
	if (typeof v !== 'string') return undefined;
	const s = v.replace(CONTROL_RE, '').trim();
	if (!s) return undefined;
	return s.length > max ? s.slice(0, max) : s;
}

/**
 * Normalise an untrusted path to a vault-relative POSIX path, or null if it is unsafe:
 * absolute, drive-letter, traversal (`..`), hidden segments (`.x`), control chars or too long.
 */
export function sanitizePath(v: unknown): string | null {
	if (typeof v !== 'string') return null;
	if (CONTROL_TEST.test(v)) return null;
	let p = v.trim().replace(/\\/g, '/');
	if (/^[a-zA-Z]:/.test(p) || p.startsWith('/')) return null;
	while (p.startsWith('./')) p = p.slice(2);
	if (!p || p.length > MAX_PATH) return null;
	const segs = p.split('/');
	for (const s of segs) {
		if (s === '' || s === '.' || s === '..' || s.startsWith('.')) return null;
	}
	return p;
}

function normOp(v: unknown, legacy: boolean): Op | null {
	if (typeof v !== 'string') return null;
	const o = v.trim().toLowerCase();
	if ((OPS as readonly string[]).includes(o)) return o as Op;
	return legacy ? (OP_ALIASES[o] ?? null) : null;
}

function normTs(v: unknown, now: number): number {
	const n = typeof v === 'string' ? Date.parse(v) : v;
	if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return now;
	// seconds-based timestamps from legacy writers
	const ms = n < 1e11 ? n * 1000 : n;
	return ms > now + FUTURE_SLACK_MS ? now : Math.round(ms);
}

/** Parse one JSON line (v1 or legacy). Returns null for malformed or unsafe lines. */
export function parseLine(line: string, now: number): ProtocolEvent | null {
	const trimmed = line.trim();
	if (!trimmed || trimmed[0] !== '{' || trimmed.length > 16_384) return null;
	let raw: unknown;
	try {
		raw = JSON.parse(trimmed);
	} catch {
		return null;
	}
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
	const o = raw as Record<string, unknown>;
	const legacy = typeof o.v !== 'number';
	if (!legacy && (o.v as number) < 1) return null;

	const op = normOp(o.op ?? (legacy ? (o.action ?? o.type) : undefined), legacy);
	if (!op) return null;

	const agentRaw = typeof o.agent === 'string' ? o.agent.trim().toLowerCase() : '';
	const agent = AGENT_RE.test(agentRaw) ? agentRaw : 'unknown';

	const ev: ProtocolEvent = {
		v: legacy ? 0 : 1,
		ts: normTs(o.ts ?? (legacy ? (o.timestamp ?? o.time) : undefined), now),
		agent,
		op,
	};

	if (op !== 'start' && op !== 'stop') {
		const rawPath = o.path ?? (legacy ? o.file : undefined);
		if (rawPath !== undefined) {
			const p = sanitizePath(rawPath);
			if (!p) return null;
			ev.path = p;
		} else if (PATH_OPS.has(op)) {
			return null;
		}
		if (op === 'rename' && o.from !== undefined) {
			const f = sanitizePath(o.from);
			if (f) ev.from = f;
		}
	}

	const session = str(o.session, 12);
	const sub = str(o.sub, 12);
	const subType = str(o.subType, 40);
	const tool = str(o.tool, 40);
	const model = str(o.model, 40);
	if (session) ev.session = session;
	if (sub) ev.sub = sub;
	if (subType) ev.subType = subType;
	if (tool) ev.tool = tool;
	if (model) ev.model = model;
	return ev;
}

/** Glob → RegExp for the exclude list: `**` any depth, `*` within a segment, `?` one char; case-insensitive. */
export function globToRegExp(glob: string): RegExp {
	let re = '';
	const g = glob.trim().replace(/\\/g, '/');
	for (let i = 0; i < g.length; i++) {
		const c = g.charAt(i);
		if (c === '*') {
			if (g.charAt(i + 1) === '*') {
				i++;
				if (g.charAt(i + 1) === '/') {
					i++;
					re += '(?:.*/)?';
				} else {
					re += '.*';
				}
			} else {
				re += '[^/]*';
			}
		} else if (c === '?') {
			re += '[^/]';
		} else {
			re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
		}
	}
	return new RegExp(`^${re}$`, 'i');
}

/** True if `path` matches any glob. A glob without `/` also matches the basename. */
export function isExcluded(path: string, globs: RegExp[]): boolean {
	if (!globs.length) return false;
	const base = path.slice(path.lastIndexOf('/') + 1);
	return globs.some((g) => g.test(path) || g.test(base));
}
