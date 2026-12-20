import { App, Modal, PluginSettingTab, Setting } from 'obsidian';
import { KNOWN_AGENTS, displayName } from '../agents';
import { baseColor } from '../colors';
import { prepareCanvas, type Surface } from '../effects/Animator';
import { drawScene, type Pt } from '../effects/draw';
import { Scene, STYLES, type StyleName } from '../effects/Scene';
import { QUALITY_PREFS, type QualityPref } from '../effects/quality';
import { LANGS, t, type LangPref } from '../i18n';
import type AgentPulsePlugin from '../main';
import { STYLE_KEYS } from './Monitor';
import { renderSnippets } from './snippets';

export const CLI_URL = 'https://github.com/yigityildiz0/obsidian-agent-pulse#install-the-cli';
const MINDSCAPE_URL = 'https://github.com/yigityildiz0/obsidian-mindscape';
const ORKESTRA_URL = 'https://github.com/yigityildiz0/orkestra';

/** Fixed little graph for the live style preview. */
const PREVIEW_NODES: Record<string, [number, number]> = {
	a: [0.12, 0.5],
	b: [0.32, 0.22],
	c: [0.5, 0.62],
	d: [0.7, 0.28],
	e: [0.88, 0.58],
	f: [0.45, 0.9],
};
const PREVIEW_PTS = Object.values(PREVIEW_NODES);
const PREVIEW_WALK: [string, string, boolean][] = [
	['a', 'b', true],
	['b', 'c', true],
	['c', 'd', true],
	['d', 'e', true],
	['e', 'f', false],
	['f', 'a', true],
];

class StylePreview implements Surface {
	readonly scene: Scene;
	private step = 0;
	private timer = 0;
	private unregister: () => void;
	private ro: ResizeObserver;
	private w = 0;
	private h = 0;
	private faint = '';

	constructor(
		private readonly plugin: AgentPulsePlugin,
		private readonly canvas: HTMLCanvasElement,
	) {
		this.scene = new Scene(plugin.styleOpts());
		this.unregister = plugin.animator.add(this);
		this.timer = window.setInterval(() => this.pulse(), 1300);
		// Size is cached from the observer so frames never read layout.
		this.ro = new (canvas.win as typeof window).ResizeObserver(() => {
			this.w = canvas.clientWidth;
			this.h = canvas.clientHeight;
			this.faint = canvas.win.getComputedStyle(canvas).getPropertyValue('--text-faint').trim() || '#888888';
			plugin.animator.kick();
		});
		this.ro.observe(canvas);
		this.pulse();
	}

	private pos = (id: string, out: Pt): boolean => {
		const p = PREVIEW_NODES[id];
		if (!p) return false;
		out.x = p[0] * this.w;
		out.y = p[1] * this.h;
		return true;
	};

	pulse(): void {
		this.scene.opts = this.plugin.styleOpts();
		this.scene.setCap(this.plugin.animator.caps.particles);
		const [from, to, linked] = PREVIEW_WALK[this.step++ % PREVIEW_WALK.length] ?? ['a', 'b', true];
		this.scene.add({ lane: 'preview', color: this.plugin.colorFor('claude'), path: to, prev: from, linkedToPrev: linked, op: this.step % 4 ? 'read' : 'write' }, Date.now());
		this.plugin.animator.kick();
	}

	draw(now: number): boolean {
		const { w, h } = this;
		if (!w || !h || !this.canvas.isConnected) return false;
		const caps = this.plugin.animator.caps;
		const ctx = prepareCanvas(this.canvas, w, h, caps.dpr);
		if (!ctx) return false;
		ctx.fillStyle = this.faint;
		ctx.beginPath();
		for (const [x, y] of PREVIEW_PTS) {
			ctx.moveTo(x * w + 3, y * h);
			ctx.arc(x * w, y * h, 3, 0, Math.PI * 2);
		}
		ctx.fill();
		drawScene(ctx, this.scene, this.pos, now, { unit: 0.9, caps });
		return this.scene.alive(now);
	}

	destroy(): void {
		window.clearInterval(this.timer);
		this.ro.disconnect();
		this.unregister();
	}
}

export class HookModal extends Modal {
	onOpen(): void {
		this.setTitle(t('hookModalTitle'));
		const p = this.contentEl.createEl('p', { cls: 'setting-item-description', text: `${t('cliDesc')} ` });
		p.createEl('a', { text: t('cliLink'), href: CLI_URL });
		renderSnippets(this.contentEl);
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

export class PulseSettingTab extends PluginSettingTab {
	private preview: StylePreview | null = null;
	private excludeTimer = 0;

	constructor(
		app: App,
		private readonly plugin: AgentPulsePlugin,
	) {
		super(app, plugin);
	}

	display(): void {
		this.render();
	}

	/** Builds the tab; also used to re-render after changes that alter other rows. */
	private render(): void {
		const { containerEl } = this;
		const p = this.plugin;
		const s = p.settings;
		this.preview?.destroy();
		this.preview = null;
		containerEl.empty();
		containerEl.addClass('ap-settings');

		// Language
		new Setting(containerEl).setName(t('secLanguage')).setHeading();
		new Setting(containerEl)
			.setName(t('language'))
			.setDesc(t('languageDesc'))
			.addDropdown((d) => {
				d.addOption('auto', t('langAuto'));
				for (const l of LANGS) d.addOption(l.code, l.name);
				d.setValue(s.language).onChange(async (v) => {
					s.language = v as LangPref;
					await p.saveSettings();
					p.applyLanguage();
					this.render();
				});
			});

		// Sources
		new Setting(containerEl).setName(t('secSources')).setHeading();
		new Setting(containerEl)
			.setName(t('enabled'))
			.setDesc(t('enabledDesc'))
			.addToggle((tg) =>
				tg.setValue(s.enabled).onChange(async (v) => {
					s.enabled = v;
					await p.saveSettings();
					p.restartSources();
				}),
			);
		new Setting(containerEl)
			.setName(t('legacy'))
			.setDesc(t('legacyDesc'))
			.addToggle((tg) =>
				tg.setValue(s.legacyCortex ?? false).onChange(async (v) => {
					s.legacyCortex = v;
					await p.saveSettings();
					p.restartSources();
				}),
			);
		new Setting(containerEl)
			.setName(t('vaultChanges'))
			.setDesc(t('vaultChangesDesc'))
			.addToggle((tg) =>
				tg.setValue(s.showVaultChanges).onChange(async (v) => {
					s.showVaultChanges = v;
					await p.saveSettings();
				}),
			);

		// Look
		new Setting(containerEl).setName(t('secLook')).setHeading();
		new Setting(containerEl)
			.setName(t('effectStyle'))
			.setDesc(t('styleDesc'))
			.addDropdown((d) => {
				for (const st of STYLES) d.addOption(st, t(STYLE_KEYS[st]));
				d.setValue(s.style).onChange((v) => p.setStyle(v as StyleName));
			});
		const prevWrap = containerEl.createDiv({ cls: 'ap-preview-wrap' });
		const canvas = prevWrap.createEl('canvas', { cls: 'ap-preview', attr: { role: 'img', 'aria-label': t('preview') } });
		this.preview = new StylePreview(p, canvas);

		new Setting(containerEl)
			.setName(t('duration'))
			.setDesc(t('durationDesc'))
			.addSlider((sl) =>
				sl
					.setLimits(400, 6000, 100)
					.setValue(s.durationMs)
					.onChange(async (v) => {
						s.durationMs = v;
						p.applyStyle();
						await p.saveSettings();
					}),
			);
		new Setting(containerEl)
			.setName(t('intensity'))
			.setDesc(t('intensityDesc'))
			.addSlider((sl) =>
				sl
					.setLimits(0.2, 1.5, 0.1)
					.setValue(s.intensity)
					.onChange(async (v) => {
						s.intensity = v;
						p.applyStyle();
						await p.saveSettings();
					}),
			);
		new Setting(containerEl)
			.setName(t('maxLanes'))
			.setDesc(t('maxLanesDesc'))
			.addSlider((sl) =>
				sl
					.setLimits(1, 12, 1)
					.setValue(s.maxLanes)
					.onChange(async (v) => {
						s.maxLanes = v;
						p.applyStyle();
						await p.saveSettings();
					}),
			);
		const qualityKeys = { auto: 'qualityAuto', low: 'qualityLow', high: 'qualityHigh' } as const;
		new Setting(containerEl)
			.setName(t('quality'))
			.setDesc(t('qualityDesc'))
			.addDropdown((d) => {
				for (const q of QUALITY_PREFS) d.addOption(q, t(qualityKeys[q]));
				d.setValue(s.quality).onChange((v) => p.setQuality(v as QualityPref));
			});
		new Setting(containerEl)
			.setName(t('reduceMotion'))
			.setDesc(t('reduceMotionDesc'))
			.addToggle((tg) => tg.setValue(s.reduceMotion).onChange((v) => p.setReduceMotion(v)));
		new Setting(containerEl)
			.setName(t('captions'))
			.setDesc(t('captionsDesc'))
			.addToggle((tg) =>
				tg.setValue(s.captions).onChange(async (v) => {
					s.captions = v;
					await p.saveSettings();
					p.overlays.renderCaptions(Date.now());
				}),
			);
		new Setting(containerEl)
			.setName(t('colorBlind'))
			.setDesc(t('colorBlindDesc'))
			.addToggle((tg) =>
				tg.setValue(s.colorBlind).onChange(async (v) => {
					s.colorBlind = v;
					await p.saveSettings();
					p.recolor();
					this.render();
				}),
			);
		new Setting(containerEl).setName(t('agentColors')).setDesc(t('agentColorsDesc'));
		const grid = containerEl.createDiv({ cls: 'ap-color-grid' });
		for (const agent of KNOWN_AGENTS) {
			const def = baseColor(agent, s.colorBlind);
			new Setting(grid)
				.setName(displayName(agent))
				.addColorPicker((c) =>
					c.setValue((s.colorOverrides[agent] ?? def).toLowerCase()).onChange(async (v) => {
						if (v.toLowerCase() === def.toLowerCase()) delete s.colorOverrides[agent];
						else s.colorOverrides[agent] = v;
						await p.saveSettings();
						p.recolor();
					}),
				)
				.addExtraButton((b) =>
					b
						.setIcon('rotate-ccw')
						.setTooltip(t('resetColor'))
						.setDisabled(!s.colorOverrides[agent])
						.onClick(async () => {
							delete s.colorOverrides[agent];
							await p.saveSettings();
							p.recolor();
							this.render();
						}),
				);
		}

		// Privacy
		new Setting(containerEl).setName(t('secPrivacy')).setHeading();
		new Setting(containerEl)
			.setName(t('blur'))
			.setDesc(t('blurDesc'))
			.addToggle((tg) => tg.setValue(s.blurNames).onChange((v) => p.setBlur(v)));
		new Setting(containerEl)
			.setName(t('exclude'))
			.setDesc(t('excludeDesc'))
			.addTextArea((ta) => {
				ta.inputEl.addClass('ap-exclude');
				ta.inputEl.rows = 4;
				ta.setPlaceholder('Private/**\n*secret*')
					.setValue(s.exclude.join('\n'))
					.onChange((v) => {
						s.exclude = v.split('\n').map((x) => x.trim()).filter(Boolean);
						window.clearTimeout(this.excludeTimer);
						this.excludeTimer = window.setTimeout(() => {
							p.applyExclude();
							void p.saveSettings();
							void p.writeVaultConfig();
						}, 600);
					});
			});
		let armed = false;
		new Setting(containerEl)
			.setName(t('clearLog'))
			.setDesc(t('clearLogDesc'))
			.addButton((b) =>
				b
					.setButtonText(t('clearBtn'))
					.onClick(async () => {
						if (!armed) {
							armed = true;
							b.setButtonText(t('clearConfirm'));
							window.setTimeout(() => {
								armed = false;
								b.setButtonText(t('clearBtn'));
							}, 4000);
							return;
						}
						armed = false;
						b.setButtonText(t('clearBtn'));
						await p.clearLog();
					})
					// mod-warning styling without the 1.13-only setDestructive()
					.buttonEl.addClass('mod-warning'),
			);

		// Connect agents
		new Setting(containerEl).setName(t('secConnect')).setHeading();
		const ready = p.isVaultSetUp();
		new Setting(containerEl)
			.setName(t('setup'))
			.setDesc(`${t('setupDesc')} ${ready ? t('setupOk') : t('setupNo')}`)
			.addButton((b) => {
				b.setButtonText(ready ? t('setupAgain') : t('setupBtn')).onClick(async () => {
					await p.setupVault();
					this.render();
				});
				if (!ready) b.setCta();
			});
		new Setting(containerEl)
			.setName(t('cli'))
			.setDesc(t('cliDesc'))
			.addButton((b) => b.setButtonText(t('cliLink')).onClick(() => window.open(CLI_URL)));
		new Setting(containerEl).setName(t('snippets'));
		renderSnippets(containerEl);
		containerEl.createEl('p', { cls: 'setting-item-description ap-mcp-note', text: t('mcpNote') });

		// Related projects
		new Setting(containerEl).setName(t('secRelated')).setHeading();
		new Setting(containerEl)
			.setName(t('mindscape'))
			.setDesc(t('mindscapeDesc'))
			.addButton((b) => b.setButtonText(t('openLink')).onClick(() => window.open(MINDSCAPE_URL)));
		new Setting(containerEl)
			.setName(t('orkestra'))
			.setDesc(t('orkestraDesc'))
			.addButton((b) => b.setButtonText(t('openLink')).onClick(() => window.open(ORKESTRA_URL)));
	}

	hide(): void {
		this.preview?.destroy();
		this.preview = null;
		window.clearTimeout(this.excludeTimer);
		this.plugin.applyExclude();
		void this.plugin.saveSettings();
		void this.plugin.writeVaultConfig();
		super.hide();
	}
}

export function openHookModal(app: App): void {
	new HookModal(app).open();
}
