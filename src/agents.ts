import { t, type StrKey } from './i18n';
import { own } from './colors';
import type { Op } from './protocol';

const NAMES: Record<string, string> = {
	claude: 'Claude Code',
	codex: 'Codex',
	antigravity: 'Antigravity',
	gemini: 'Gemini CLI',
	qwen: 'Qwen Code',
	kimi: 'Kimi CLI',
	cursor: 'Cursor',
	copilot: 'Copilot CLI',
	opencode: 'opencode',
	crush: 'Crush',
	droid: 'Droid',
	chatgpt: 'ChatGPT',
	aider: 'Aider',
	windsurf: 'Windsurf',
	goose: 'Goose',
	ollama: 'Ollama',
	lmstudio: 'LM Studio',
	llamacpp: 'llama.cpp',
	cline: 'Cline',
	roo: 'Roo Code',
};

/** Agents offered in the colour override list. */
export const KNOWN_AGENTS = ['claude', 'codex', 'chatgpt', 'antigravity', 'gemini', 'ollama', 'lmstudio', 'qwen', 'kimi', 'cursor', 'copilot', 'opencode', 'crush', 'droid', 'human'];

export function displayName(agent: string): string {
	if (agent === 'human') return t('agentYou');
	if (agent === 'unknown') return t('agentUnknown');
	return own(NAMES, agent) ?? agent.charAt(0).toUpperCase() + agent.slice(1);
}

/** "Claude Code" → "Claude", "Gemini CLI" → "Gemini", for tight caption chips. */
export function shortName(agent: string): string {
	return displayName(agent).replace(/ (CLI|Code)$/, '');
}

export function laneLabel(agent: string, subType?: string, sub?: string): string {
	const base = displayName(agent);
	if (subType) return `${base} · ${subType}`;
	return sub ? `${base} · ${t('subagent')}` : base;
}

/** Caption form: short agent name; the human lane keeps its own label ("Vault change"). */
export function laneLabelShort(agent: string, subType: string | undefined, sub: string | undefined, label: string): string {
	if (agent === 'human') return label;
	const base = shortName(agent);
	if (subType) return `${base} · ${subType}`;
	return sub ? `${base} · ${t('subagent')}` : base;
}

export function noteName(path: string): string {
	const base = path.slice(path.lastIndexOf('/') + 1);
	const dot = base.lastIndexOf('.');
	return dot > 0 && base.slice(dot) === '.md' ? base.slice(0, dot) : base;
}

const OP_KEYS: Record<Op, StrKey> = {
	read: 'opRead',
	write: 'opWrite',
	create: 'opCreate',
	delete: 'opDelete',
	rename: 'opRename',
	search: 'opSearch',
	start: 'opStart',
	stop: 'opStop',
};

/** "reading Systems map" split around the note, so the note part can be blurred separately. */
export function opParts(op: Op, path?: string): { before: string; note: string; after: string } {
	if (!path) {
		const s = op === 'search' ? t('opSearchAny') : t(OP_KEYS[op], { note: '' }).trim();
		return { before: s, note: '', after: '' };
	}
	const marker = '\u0000';
	const s = t(OP_KEYS[op], { note: marker });
	const i = s.indexOf(marker);
	if (i < 0) return { before: s, note: '', after: '' };
	return { before: s.slice(0, i), note: noteName(path), after: s.slice(i + 1) };
}

export function timeAgo(ts: number, now: number): string {
	const s = Math.max(0, Math.round((now - ts) / 1000));
	if (s < 5) return t('agoNow');
	if (s < 60) return t('agoSeconds', { n: s });
	if (s < 3600) return t('agoMinutes', { n: Math.floor(s / 60) });
	return t('agoHours', { n: Math.floor(s / 3600) });
}
