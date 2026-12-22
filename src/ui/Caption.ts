import { setIcon } from 'obsidian';
import { laneLabelShort, opParts } from '../agents';
import { t } from '../i18n';
import { IDLE_MS, type LaneState } from '../lanes';
import type AgentPulsePlugin from '../main';
import { StableOrder, sideInsets } from './limits';

export const CAPTION_HIDE_MS = 20_000;
/** Visible chips; the rest collapse into one "+N" chip. */
export const MAX_CHIPS = 3;
/** Side panels a graph view can lay over the strip (Mindscape, Galaxy View). */
const PANELS = '.galaxy-panel, .ms-nav-buttons';
/** Matches the CSS fade-out. */
const LEAVE_MS = 200;

interface Chip {
	el: HTMLElement;
	text: HTMLElement;
	sig: string;
	/** Fade-out timer while the chip is leaving. */
	leaving: number;
}

/** "● Claude · Explore — reading Systems map" chips at the bottom-centre of a graph view. */
export class CaptionStrip {
	readonly el: HTMLElement;
	private chipsEl: HTMLElement;
	private moreEl: HTMLElement;
	private compactBtn: HTMLButtonElement;
	private pinBtn: HTMLButtonElement;
	private chips = new Map<string, Chip>();
	private order = new StableOrder();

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
		const lanes = this.plugin.visibleLanes(now);
		const recent = now - this.plugin.lanes.lastEventAt <= CAPTION_HIDE_MS;
		const show = s.captions && lanes.length > 0 && (recent || s.captionPinned);
		this.el.toggleClass('is-hidden', !show);
		if (!show) return;
		this.el.toggleClass('is-compact', s.captionCompact);
		this.el.toggleClass('ap-blur-names', s.blurNames);
		this.el.toggleClass('ap-reduce-motion', this.plugin.motionReduced);
		this.setButton(this.compactBtn, s.captionCompact ? 'maximize-2' : 'minimize-2', t(s.captionCompact ? 'captionFull' : 'captionCompact'));
		this.setButton(this.pinBtn, s.captionPinned ? 'pin-off' : 'pin', t(s.captionPinned ? 'captionUnpin' : 'captionPin'));
		this.pinBtn.toggleClass('is-active', s.captionPinned);

		const { shown, extra } = this.order.pick(lanes, (l) => l.lane, MAX_CHIPS);
		const keep = new Set(shown.map((l) => l.lane));
		for (const [k, c] of this.chips) if (!keep.has(k)) this.leave(k, c);
		let anchor: Element = this.moreEl;
		for (let i = shown.length - 1; i >= 0; i--) {
			const lane = shown[i];
			if (!lane) continue;
			const chip = this.chips.get(lane.lane) ?? this.createChip(lane.lane);
			if (chip.leaving) {
				window.clearTimeout(chip.leaving);
				chip.leaving = 0;
				chip.el.removeClass('is-leaving');
			}
			this.updateChip(chip, lane, s.captionCompact);
			chip.el.toggleClass('ap-idle', now - lane.lastTs > IDLE_MS);
			// Move only when the order changed, so chips do not restart their fade or jump.
			if (chip.el.nextElementSibling !== anchor) this.chipsEl.insertBefore(chip.el, anchor);
			anchor = chip.el;
		}
		this.moreEl.toggleClass('is-hidden', extra <= 0);
		if (extra > 0) this.moreEl.setText(t('captionMore', { n: extra }));
		this.avoidPanels();
	}

	/** Centre the strip in the width that open side panels leave free. Runs at most four times a second. */
	private avoidPanels(): void {
		const host = this.el.parentElement;
		if (!host) return;
		const panels = Array.from(host.querySelectorAll(PANELS), (p) => p.getBoundingClientRect());
		const { left, right } = panels.length ? sideInsets(host.getBoundingClientRect(), this.el.getBoundingClientRect(), panels) : { left: 0, right: 0 };
		this.el.setCssProps({ '--ap-left': `${left}px`, '--ap-right': `${right}px` });
	}

	/** Fade a chip out, then drop it. */
	private leave(lane: string, chip: Chip): void {
		if (chip.leaving) return;
		// Reduced motion keeps the opacity fade; CSS drops the slide.
		chip.el.addClass('is-leaving');
		chip.leaving = window.setTimeout(() => {
			chip.el.remove();
			if (this.chips.get(lane) === chip) this.chips.delete(lane);
		}, LEAVE_MS);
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
		const chip: Chip = { el, text, sig: '', leaving: 0 };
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
		for (const c of this.chips.values()) window.clearTimeout(c.leaving);
		this.el.remove();
		this.chips.clear();
	}
}
