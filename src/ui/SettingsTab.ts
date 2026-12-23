import { App, Modal, PluginSettingTab, Setting } from 'obsidian';
import { KNOWN_AGENTS, displayName } from '../agents';
import { baseColor } from '../colors';
import { FAMILIES, familyOf } from '../families';
import { prepareCanvas, type Surface } from '../effects/Animator';
import { drawScene, familyShape, type Pt } from '../effects/draw';
import { Scene, STYLES, type StyleName } from '../effects/Scene';
import { QUALITY_PREFS, type QualityPref } from '../effects/quality';
import { LANGS, t, type LangPref, type StrKey } from '../i18n';
import { DEFAULTS, DENSITIES, MAX_LOG_BYTES_OPTIONS, MULTI_WARN_OPTIONS, RETENTION_OPTIONS, RETENTION_PROFILES, detectRetentionProfile, type Density, type RetentionProfile } from '../settings';
import { formatBytes } from '../storage';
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

type ToggleKey = 'enabled' | 'showVaultChanges' | 'reduceMotion' | 'captions' | 'colorBlind' | 'blurNames' | 'trail' | 'statusBar';

/** Agents and operations the preview walks through, so every shape is seen. */
const PREVIEW_CAST: [string, string][] = [
	['claude', 'read'],
	['codex', 'write'],
	['gemini', 'search'],
	['ollama', 'create'],
	['claude', 'write'],
	['cursor', 'read'],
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
		const [agent, op] = PREVIEW_CAST[this.step % PREVIEW_CAST.length] ?? ['claude', 'read'];
		this.scene.add({ lane: 'preview', agent, color: this.plugin.colorFor(agent), path: to, prev: from, linkedToPrev: linked, op }, Date.now());
		this.plugin.animator.kick();
	}

	draw(now: number): boolean | 'slow' {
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
		return this.scene.moving(now) || (this.scene.alive(now) && 'slow');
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
	private storageDescEl: HTMLElement | null = null;
	private customRetentionOpen = false;

	constructor(
		app: App,
		private readonly plugin: AgentPulsePlugin,
	) {
		super(app, plugin);
	}

	display(): void {
		this.render();
	}

	/** Adds a "reset to default" button, active only while the value differs. */
	private resettable<K extends 'durationMs' | 'intensity' | 'maxLanes' | 'style' | 'quality' | 'density' | ToggleKey>(row: Setting, key: K, apply: () => void): (changed?: boolean) => void {
		const s = this.plugin.settings;
		let button: { setDisabled(d: boolean): unknown } | null = null;
		const sync = () => void button?.setDisabled(s[key] === DEFAULTS[key]);
		row.addExtraButton((b) => {
			button = b;
			b.setIcon('rotate-ccw')
				.setTooltip(t('resetColor'))
				.onClick(async () => {
					s[key] = DEFAULTS[key];
					await this.plugin.saveSettings();
					apply();
					this.render();
				});
		});
		sync();
		return sync;
	}

	/** Toggle bound to a setting, with description and reset. */
	private toggle(parent: HTMLElement, key: ToggleKey, name: StrKey, desc: StrKey, apply: () => void): void {
		const p = this.plugin;
		const s = p.settings;
		const row = new Setting(parent).setName(t(name)).setDesc(t(desc));
		let sync = () => {};
		row.addToggle((tg) =>
			tg.setValue(s[key]).onChange(async (v) => {
				s[key] = v;
				sync();
				await p.saveSettings();
				apply();
			}),
		);
		sync = this.resettable(row, key, apply);
	}

	private slider(parent: HTMLElement, key: 'durationMs' | 'intensity' | 'maxLanes', name: StrKey, desc: StrKey, limits: [number, number, number], unit = ''): void {
		const p = this.plugin;
		const s = p.settings;
		const row = new Setting(parent).setName(t(name)).setDesc(t(desc));
		const value = row.controlEl.createSpan({ cls: 'ap-value' });
		const show = () => value.setText(`${Math.round(s[key] * 10) / 10}${unit}`);
		show();
		let sync = () => {};
		row.addSlider((sl) =>
			sl
				.setLimits(...limits)
				.setValue(s[key])
				.onChange(async (v) => {
					s[key] = v;
					show();
					sync();
					p.applyStyle();
					await p.saveSettings();
				}),
		);
		sync = this.resettable(row, key, () => p.applyStyle());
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

		// Recording & History
		new Setting(containerEl).setName(t('secSources')).setHeading();
		this.toggle(containerEl, 'enabled', 'enabled', 'enabledDesc', () => p.restartSources());
		this.toggle(containerEl, 'showVaultChanges', 'vaultChanges', 'vaultChangesDesc', () => {});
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
		containerEl.createEl('p', { cls: 'setting-item-description ap-rec-info', text: t('recStatusLong') });

		const retLabels: Record<number, StrKey> = {
			0.25: 'dur15m',
			1: 'dur1h',
			6: 'dur6h',
			24: 'dur24h',
			168: 'dur7d',
			720: 'dur30d',
		};
		const detectedProfile = detectRetentionProfile(s.retentionHours, s.maxLogBytes);
		const activeProfile: RetentionProfile = this.customRetentionOpen ? 'custom' : detectedProfile;
		const profileRow = new Setting(containerEl)
			.setName(t('retentionProfileTitle'))
			.setDesc(t('retentionProfileDesc'))
			.addDropdown((d) => {
				d.addOption('light', t('retentionProfileLight'));
				d.addOption('balanced', t('retentionProfileBalanced'));
				d.addOption('extended', t('retentionProfileExtended'));
				d.addOption('custom', t('retentionProfileCustom'));
				d.setValue(activeProfile).onChange(async (v) => {
					if (v === 'custom') {
						this.customRetentionOpen = true;
						this.render();
						return;
					}
					const preset = RETENTION_PROFILES[v as Exclude<RetentionProfile, 'custom'>];
					if (!preset) return;
					this.customRetentionOpen = false;
					s.retentionHours = preset.retentionHours;
					s.maxLogBytes = preset.maxLogBytes;
					await p.saveSettings();
					await p.writeVaultConfig();
					this.render();
				});
			});
		profileRow.addExtraButton((b) =>
			b
				.setIcon('rotate-ccw')
				.setTooltip(t('resetColor'))
				.setDisabled(activeProfile === 'balanced' && !this.customRetentionOpen)
				.onClick(async () => {
					this.customRetentionOpen = false;
					s.retentionHours = DEFAULTS.retentionHours;
					s.maxLogBytes = DEFAULTS.maxLogBytes;
					await p.saveSettings();
					await p.writeVaultConfig();
					this.render();
				}),
		);
		if (activeProfile === 'custom') {
			new Setting(containerEl)
				.setName(t('retentionTitle'))
				.setDesc(t('retentionDesc'))
				.addDropdown((d) => {
					for (const h of RETENTION_OPTIONS) d.addOption(String(h), t(retLabels[h] ?? 'dur7d'));
					d.setValue(RETENTION_OPTIONS.includes(s.retentionHours) ? String(s.retentionHours) : '168').onChange(async (v) => {
						s.retentionHours = Number(v) || DEFAULTS.retentionHours;
						await p.saveSettings();
						await p.writeVaultConfig();
					});
				});
			new Setting(containerEl)
				.setName(t('maxLogSizeTitle'))
				.setDesc(t('maxLogSizeDesc'))
				.addDropdown((d) => {
					for (const b of MAX_LOG_BYTES_OPTIONS) d.addOption(String(b), formatBytes(b));
					d.setValue(MAX_LOG_BYTES_OPTIONS.includes(s.maxLogBytes) ? String(s.maxLogBytes) : String(DEFAULTS.maxLogBytes)).onChange(async (v) => {
						s.maxLogBytes = Number(v) || DEFAULTS.maxLogBytes;
						await p.saveSettings();
						await p.writeVaultConfig();
						void this.refreshStorage();
					});
				});
		}
		new Setting(containerEl)
			.setName(t('multiWarnTitle'))
			.setDesc(t('multiWarnDesc'))
			.addDropdown((d) => {
				for (const n of MULTI_WARN_OPTIONS) d.addOption(String(n), n === 0 ? t('optOff') : t('multiWarnOpt', { n }));
				d.setValue(MULTI_WARN_OPTIONS.includes(s.multiAgentWarnAt) ? String(s.multiAgentWarnAt) : String(DEFAULTS.multiAgentWarnAt)).onChange(async (v) => {
					s.multiAgentWarnAt = Number(v);
					await p.saveSettings();
					p.scheduleUi();
				});
			});

		// Storage & Cleanup
		new Setting(containerEl).setName(t('secStorage')).setHeading();
		const storageRow = new Setting(containerEl).setName(t('storageTitle')).setDesc('…');
		this.storageDescEl = storageRow.descEl;
		storageRow.addButton((b) =>
			b.setButtonText(t('pruneBtn')).onClick(async () => {
				await p.pruneNow();
				void this.refreshStorage();
			}),
		);
		void this.refreshStorage();
		this.confirmed(new Setting(containerEl).setName(t('clearLog')).setDesc(t('clearLogDesc')), t('clearBtn'), async () => {
			await p.clearLog();
			void this.refreshStorage();
		});

		// Look
		new Setting(containerEl).setName(t('secLook')).setHeading();
		const styleRow = new Setting(containerEl)
			.setName(t('effectStyle'))
			.setDesc(t('styleDesc'))
			.addDropdown((d) => {
				for (const st of STYLES) d.addOption(st, t(STYLE_KEYS[st]));
				d.setValue(s.style).onChange((v) => {
					p.setStyle(v as StyleName);
					syncStyle();
				});
			});
		const syncStyle = this.resettable(styleRow, 'style', () => p.setStyle(s.style));
		const prevWrap = containerEl.createDiv({ cls: 'ap-preview-wrap' });
		const canvas = prevWrap.createEl('canvas', { cls: 'ap-preview', attr: { role: 'img', 'aria-label': t('preview') } });
		this.preview = new StylePreview(p, canvas);

		this.legend(containerEl);

		this.toggle(containerEl, 'trail', 'trail', 'trailDesc', () => p.applyStyle());
		this.slider(containerEl, 'durationMs', 'duration', 'durationDesc', [400, 6000, 100], ' ms');
		this.slider(containerEl, 'intensity', 'intensity', 'intensityDesc', [0.2, 1.5, 0.1], '×');
		this.slider(containerEl, 'maxLanes', 'maxLanes', 'maxLanesDesc', [1, 12, 1]);
		const qualityKeys = { auto: 'qualityAuto', low: 'qualityLow', high: 'qualityHigh' } as const;
		const qualityRow = new Setting(containerEl)
			.setName(t('quality'))
			.setDesc(t('qualityDesc'))
			.addDropdown((d) => {
				for (const q of QUALITY_PREFS) d.addOption(q, t(qualityKeys[q]));
				d.setValue(s.quality).onChange((v) => {
					p.setQuality(v as QualityPref);
					syncQuality();
				});
			});
		const syncQuality = this.resettable(qualityRow, 'quality', () => p.setQuality(s.quality));
		this.toggle(containerEl, 'reduceMotion', 'reduceMotion', 'reduceMotionDesc', () => p.setReduceMotion(s.reduceMotion));

		// Monitor and captions
		new Setting(containerEl).setName(t('secPanel')).setHeading();
		const densityRow = new Setting(containerEl)
			.setName(t('density'))
			.setDesc(t('densityDesc'))
			.addDropdown((d) => {
				for (const x of DENSITIES) d.addOption(x, t(x === 'compact' ? 'densityCompact' : 'densityComfortable'));
				d.setValue(s.density).onChange(async (v) => {
					s.density = v as Density;
					syncDensity();
					await p.saveSettings();
					p.scheduleUi();
				});
			});
		const syncDensity = this.resettable(densityRow, 'density', () => p.scheduleUi());
		this.toggle(containerEl, 'captions', 'captions', 'captionsDesc', () => p.overlays.renderCaptions(Date.now()));
		this.toggle(containerEl, 'statusBar', 'statusBarShow', 'statusBarShowDesc', () => p.updateStatus());

		// Colors
		new Setting(containerEl).setName(t('agentColors')).setHeading();
		this.toggle(containerEl, 'colorBlind', 'colorBlind', 'colorBlindDesc', () => {
			p.recolor();
			this.render();
		});
		containerEl.createEl('p', { cls: 'setting-item-description', text: t('agentColorsDesc') });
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
		this.toggle(containerEl, 'blurNames', 'blur', 'blurDesc', () => p.setBlur(s.blurNames));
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

		new Setting(containerEl).setName(t('resetAll')).setHeading();
		this.confirmed(new Setting(containerEl).setName(t('resetAll')).setDesc(t('resetAllDesc')), t('resetColor'), async () => {
			await p.resetSettings();
			this.render();
		});
	}

	/** Button that asks for a second click before it acts. */
	private confirmed(row: Setting, label: string, act: () => Promise<void>): void {
		let armed = false;
		row.addButton((b) =>
			b
				.setButtonText(label)
				.onClick(async () => {
					if (!armed) {
						armed = true;
						b.setButtonText(t('clearConfirm'));
						window.setTimeout(() => {
							armed = false;
							b.setButtonText(label);
						}, 4000);
						return;
					}
					armed = false;
					b.setButtonText(label);
					await act();
				})
				// mod-warning styling without the 1.13-only setDestructive()
				.buttonEl.addClass('mod-warning'),
		);
	}

	/** Which head shape belongs to which provider. */
	private legend(parent: HTMLElement): void {
		const el = parent.createDiv({ cls: 'ap-legend', attr: { role: 'list' } });
		const samples = { claude: 'claude', openai: 'codex', google: 'gemini', local: 'ollama', other: 'cursor', human: 'human' } as const;
		const labels = { claude: 'Claude', openai: 'Codex, ChatGPT', google: 'Gemini, Antigravity', local: t('famLocal'), other: t('famOther'), human: t('agentYou') };
		for (const f of FAMILIES) {
			const item = el.createSpan({ cls: 'ap-legend-item', attr: { role: 'listitem' } });
			const c = item.createEl('canvas', { cls: 'ap-legend-shape', attr: { 'aria-hidden': 'true' } });
			const g = prepareCanvas(c, 18, 18, 2);
			if (g) {
				const color = this.plugin.colorFor(samples[f]);
				g.translate(9, 9);
				g.lineCap = 'round';
				g.lineJoin = 'round';
				g.strokeStyle = color;
				g.fillStyle = color;
				familyShape(g, familyOf(samples[f]), 8.5);
			}
			item.createSpan({ cls: 'ap-legend-text', text: labels[f] });
		}
	}

	private async refreshStorage(): Promise<void> {
		const el = this.storageDescEl;
		if (!el) return;
		const st = await this.plugin.getStorageStats();
		if (this.storageDescEl !== el) return;
		const parts = [
			t('storageDetail', {
				used: formatBytes(st.pulseBytes),
				cap: formatBytes(this.plugin.settings.maxLogBytes),
			}),
		];
		if (st.legacyBytes > 0) parts.push(`Cortex: ${formatBytes(st.legacyBytes)}`);
		el.setText(parts.join(' · '));
	}

	hide(): void {
		this.storageDescEl = null;
		this.customRetentionOpen = false;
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
