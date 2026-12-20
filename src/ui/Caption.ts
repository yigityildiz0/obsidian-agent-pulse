import { setIcon } from 'obsidian';
import { laneLabelShort, opParts } from '../agents';
import { t } from '../i18n';
import { IDLE_MS, type LaneState } from '../lanes';
import type AgentPulsePlugin from '../main';

export const CAPTION_HIDE_MS = 20_000;
const MAX_CHIPS = 6;

interface Chip {
	el: HTMLElement;
	text: HTMLElement;
	sig: string;
}

/** "● Claude · Explore — reading Systems map" chips at the bottom-centre of a graph view. */
export class CaptionStrip {
	readonly el: HTMLElement;
	private chipsEl: HTMLElement;
	private moreEl: HTMLElement;
	private compactBtn: HTMLButtonElement;
	private pinBtn: HTMLButtonElement;
	private chips = new Map<string, Chip>();

	constructor(
		host: HTMLElement,
		private readonly plugin: AgentPulsePlugin,
	) {
		this.el = host.createDiv({ cls: 'ap-caption is-hidden', attr: { 'aria-live': 'polite' } });
		this.chipsEl = this.el.createDiv({ cls: 'ap-caption-chips' });
		this.moreEl = this.chipsEl.createSpan({ cls: 'ap-chip ap-chip-more' });
		const tools = this.el.createDiv({ cls: 'ap-caption-tools' });
		this.compactBtn = tools.createEl('button', { cls: 'clickable-icon ap-caption-btn' });
		this.pinBtn = tools.createEl('button', { cls: 'clickable-icon ap-caption-btn' });
		this.compactBtn.addEventListener('click', () => {
			plugin.settings.captionCompact = !plugin.settings.captionCompact;
			void plugin.saveSettings();
			plugin.overlays.renderCaptions(Date.now());
		});
		this.pinBtn.addEventListener('click', () => {
			plugin.settings.captionPinned = !plugin.settings.captionPinned;
			void plugin.saveSettings();
			plugin.overlays.renderCaptions(Date.now());
		});
	}

	render(now: number): void {
		const s = this.plugin.settings;
		const lanes = this.plugin.lanes.active(now);
		const recent = now - this.plugin.lanes.lastEventAt <= CAPTION_HIDE_MS;
		const show = s.captions && lanes.length > 0 && (recent || s.captionPinned);
		this.el.toggleClass('is-hidden', !show);
		if (!show) return;
		this.el.toggleClass('is-compact', s.captionCompact);
		this.el.toggleClass('ap-blur-names', s.blurNames);
		this.setButton(this.compactBtn, s.captionCompact ? 'maximize-2' : 'minimize-2', t(s.captionCompact ? 'captionFull' : 'captionCompact'));
		this.setButton(this.pinBtn, s.captionPinned ? 'pin-off' : 'pin', t(s.captionPinned ? 'captionUnpin' : 'captionPin'));
		this.pinBtn.toggleClass('is-active', s.captionPinned);

		const shown = lanes.slice(0, MAX_CHIPS);
		const keep = new Set(shown.map((l) => l.lane));
		for (const [k, c] of this.chips) {
			if (!keep.has(k)) {
				c.el.remove();
				this.chips.delete(k);
			}
		}
		for (const lane of shown) {
			const chip = this.chips.get(lane.lane) ?? this.createChip(lane.lane);
			this.updateChip(chip, lane, s.captionCompact);
			chip.el.toggleClass('ap-idle', now - lane.lastTs > IDLE_MS);
			this.chipsEl.insertBefore(chip.el, this.moreEl);
		}
		const extra = lanes.length - shown.length;
		this.moreEl.toggleClass('is-hidden', extra <= 0);
		if (extra > 0) this.moreEl.setText(t('captionMore', { n: extra }));
	}

	private setButton(b: HTMLButtonElement, icon: string, label: string): void {
		if (b.dataset.icon !== icon) {
			b.dataset.icon = icon;
			setIcon(b, icon);
		}
		b.setAttr('aria-label', label);
		b.setAttr('title', label);
	}

	private createChip(lane: string): Chip {
		const el = createSpan({ cls: 'ap-chip' });
		el.createSpan({ cls: 'ap-dot' });
		const text = el.createSpan({ cls: 'ap-chip-text' });
		const chip = { el, text, sig: '' };
		this.chips.set(lane, chip);
		return chip;
	}

	private updateChip(chip: Chip, lane: LaneState, compact: boolean): void {
		const sig = [lane.color, lane.label, lane.op, lane.path ?? '', compact ? 1 : 0, this.plugin.settings.blurNames ? 1 : 0].join('|');
		if (sig === chip.sig) return;
		chip.sig = sig;
		chip.el.setCssProps({ '--ap-color': lane.color });
		chip.text.empty();
		const name = laneLabelShort(lane.agent, lane.subType, lane.sub, lane.label);
		chip.text.createSpan({ cls: 'ap-chip-name', text: name });
		let full = name;
		if (!compact) {
			const p = opParts(lane.op, lane.path);
			chip.text.appendText(` — ${p.before}`);
			if (p.note) chip.text.createSpan({ cls: 'ap-note', text: p.note });
			if (p.after) chip.text.appendText(p.after);
			full = `${name} — ${p.before}${p.note}${p.after}`;
		}
		chip.el.setAttr('title', this.plugin.settings.blurNames ? name : full);
	}

	destroy(): void {
		this.el.remove();
		this.chips.clear();
	}
}
