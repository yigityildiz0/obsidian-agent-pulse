import { Notice, setIcon } from 'obsidian';
import { t } from '../i18n';

export interface Snippet {
	id: string;
	name: string;
	file: string;
	code: string;
}

const cmd = (agent: string) => `agent-pulse hook --agent ${agent}`;
const hook = (agent: string) => ({ type: 'command', command: cmd(agent) });
const json = (o: unknown) => JSON.stringify(o, null, 2);

/** Minimal hook configs per harness; each runs `agent-pulse hook --agent <name>` with the payload on stdin. */
export const SNIPPETS: Snippet[] = [
	{
		id: 'claude',
		name: 'Claude Code',
		file: '~/.claude/settings.json',
		code: json({
			hooks: {
				PostToolUse: [{ matcher: 'Read|Write|Edit|NotebookEdit', hooks: [hook('claude')] }],
				SubagentStart: [{ hooks: [hook('claude')] }],
				SubagentStop: [{ hooks: [hook('claude')] }],
			},
		}),
	},
	{
		id: 'codex',
		name: 'Codex',
		file: '~/.codex/hooks.json',
		code: json({ hooks: { PostToolUse: [{ matcher: 'apply_patch|Bash', hooks: [hook('codex')] }] } }),
	},
	{
		id: 'gemini',
		name: 'Gemini CLI',
		file: '~/.gemini/settings.json',
		code: json({ hooks: { AfterTool: [{ matcher: 'read_file|write_file|replace', hooks: [{ ...hook('gemini'), timeout: 5000 }] }] } }),
	},
	{
		id: 'antigravity',
		name: 'Antigravity',
		file: '~/.gemini/config/hooks.json',
		code: json({ 'agent-pulse': { PostToolUse: [{ matcher: 'read_file|write_file|edit_file', hooks: [{ ...hook('antigravity'), timeout: 10 }] }] } }),
	},
	{
		id: 'qwen',
		name: 'Qwen Code',
		file: '~/.qwen/settings.json',
		code: json({ hooks: { PostToolUse: [{ matcher: 'read_file|write_file|edit', hooks: [hook('qwen')] }] } }),
	},
	{
		id: 'kimi',
		name: 'Kimi CLI',
		file: '~/.kimi/config.toml',
		code: ['[[hooks]]', 'event = "PostToolUse"', 'matcher = "ReadFile|WriteFile|StrReplaceFile"', `command = "${cmd('kimi')}"`, 'timeout = 10'].join('\n'),
	},
	{
		id: 'cursor',
		name: 'Cursor',
		file: '~/.cursor/hooks.json',
		code: json({ version: 1, hooks: { beforeReadFile: [{ command: cmd('cursor') }], afterFileEdit: [{ command: cmd('cursor') }] } }),
	},
	{
		id: 'copilot',
		name: 'Copilot CLI',
		file: '~/.copilot/hooks/agent-pulse.json',
		code: json({ version: 1, hooks: { postToolUse: [hook('copilot')] } }),
	},
	{
		id: 'crush',
		name: 'Crush',
		file: 'crush.json',
		code: json({ hooks: { PostToolUse: [{ matcher: '^(view|write|edit)$', command: cmd('crush') }] } }),
	},
	{
		id: 'droid',
		name: 'Droid',
		file: '~/.factory/settings.json',
		code: json({ hooks: { PostToolUse: [{ matcher: '.*', hooks: [hook('droid')] }] } }),
	},
	{
		id: 'opencode',
		name: 'opencode',
		file: '~/.config/opencode/plugins/agent-pulse.js',
		code: [
			'export const AgentPulse = async ({ $ }) => ({',
			'  "tool.execute.after": async (input, output) => {',
			'    const p = JSON.stringify({ tool: input.tool, sessionID: input.sessionID, args: output.args });',
			`    await $\`echo \${p} | ${cmd('opencode')}\`;`,
			'  }',
			'});',
		].join('\n'),
	},
];

export async function copyText(text: string): Promise<void> {
	try {
		await navigator.clipboard.writeText(text);
		new Notice(t('noticeCopied'));
	} catch {
		new Notice(t('noticeCopyFailed'));
	}
}

/** Tabbed snippet viewer (one tab per harness) with a copy button. */
export function renderSnippets(parent: HTMLElement, initial = 'claude'): void {
	const wrap = parent.createDiv({ cls: 'ap-snippets' });
	const tabs = wrap.createDiv({ cls: 'ap-snippet-tabs', attr: { role: 'tablist' } });
	const panel = wrap.createDiv({ cls: 'ap-snippet-panel', attr: { role: 'tabpanel' } });
	const buttons: HTMLButtonElement[] = [];

	const show = (s: Snippet) => {
		for (const b of buttons) {
			const on = b.dataset.id === s.id;
			b.toggleClass('is-active', on);
			b.setAttr('aria-selected', on ? 'true' : 'false');
			b.tabIndex = on ? 0 : -1;
		}
		panel.empty();
		const head = panel.createDiv({ cls: 'ap-snippet-head' });
		const file = t('snippetFile', { file: s.file });
		head.createSpan({ cls: 'ap-snippet-file', text: file, attr: { title: file } });
		const copy = head.createEl('button', { cls: 'ap-snippet-copy', text: t('copy') });
		setIcon(copy.createSpan({ cls: 'ap-btn-icon', prepend: true }), 'copy');
		copy.addEventListener('click', () => void copyText(s.code));
		panel.createEl('pre', { cls: 'ap-snippet-code' }).createEl('code', { text: s.code });
	};

	for (const s of SNIPPETS) {
		const b = tabs.createEl('button', { cls: 'ap-snippet-tab', text: s.name, attr: { role: 'tab', 'data-id': s.id } });
		b.addEventListener('click', () => show(s));
		b.addEventListener('keydown', (e) => {
			if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
			const i = buttons.indexOf(b);
			const next = buttons[(i + (e.key === 'ArrowRight' ? 1 : buttons.length - 1)) % buttons.length];
			next?.click();
			next?.focus();
			e.preventDefault();
		});
		buttons.push(b);
	}
	show(SNIPPETS.find((s) => s.id === initial) ?? (SNIPPETS[0] as Snippet));
}
