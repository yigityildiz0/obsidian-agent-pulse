/** Provider families: every agent belongs to one, and each family has its own head shape and trail. Pure module. */

export type Family = 'claude' | 'openai' | 'google' | 'local' | 'other' | 'human';
export const FAMILIES: readonly Family[] = ['claude', 'openai', 'google', 'local', 'other', 'human'];

const MEMBERS = new Map<string, Family>([
	['claude', 'claude'],
	['codex', 'openai'],
	['chatgpt', 'openai'],
	['openai', 'openai'],
	['gpt', 'openai'],
	['antigravity', 'google'],
	['gemini', 'google'],
	['jules', 'google'],
	['ollama', 'local'],
	['lmstudio', 'local'],
	['llamacpp', 'local'],
	['llama', 'local'],
	['vllm', 'local'],
	['jan', 'local'],
	['local', 'local'],
	['human', 'human'],
]);

/** "claude-desktop" and "ollama_qwen" count as claude and ollama. */
export function familyOf(agent: string): Family {
	return MEMBERS.get(agent) ?? MEMBERS.get(agent.split(/[-_]/, 1)[0] ?? '') ?? 'other';
}
