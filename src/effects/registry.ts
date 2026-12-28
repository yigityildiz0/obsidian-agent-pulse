import { STYLES, type StyleName } from './Scene';

/** Effects made for one Mindscape look. Everywhere else the general effect in `base` is drawn. */
export const SIGNATURES = ['relay', 'current', 'charge', 'sweep', 'drop', 'veil', 'pollen', 'packet', 'beacon', 'pull', 'span', 'weave', 'refract'] as const;
export type Signature = (typeof SIGNATURES)[number];
export type EffectId = StyleName | Signature;

export const EFFECTS: readonly EffectId[] = [...STYLES, ...SIGNATURES];

export const LOOKS = ['nerve', 'stream', 'reactor', 'compass', 'wave', 'ribbon', 'petals', 'circuit', 'isles', 'vortex', 'bridges', 'mandala', 'crystal', 'cortex', 'web', 'galaxy', 'supernova', 'helix', 'tree', 'jelly'] as const;
export type LookId = (typeof LOOKS)[number];

interface SignatureInfo {
	/** The look it was made for, then others it follows just as well. */
	looks: readonly LookId[];
	base: StyleName;
}

const INFO: Record<Signature, SignatureInfo> = {
	relay: { looks: ['nerve', 'cortex'], base: 'synapse' },
	current: { looks: ['stream', 'tree'], base: 'comet' },
	charge: { looks: ['reactor', 'supernova'], base: 'beam' },
	sweep: { looks: ['compass'], base: 'target' },
	drop: { looks: ['wave'], base: 'ripple' },
	veil: { looks: ['ribbon', 'jelly'], base: 'comet' },
	pollen: { looks: ['petals'], base: 'spark' },
	packet: { looks: ['circuit', 'helix'], base: 'beam' },
	beacon: { looks: ['isles'], base: 'beam' },
	pull: { looks: ['vortex', 'galaxy'], base: 'orbit' },
	span: { looks: ['bridges'], base: 'comet' },
	weave: { looks: ['mandala', 'web'], base: 'constellation' },
	refract: { looks: ['crystal'], base: 'spark' },
};

/** General effects that also read well in a look, best first; looks that are not listed take the ones in ANYWHERE. */
const ALSO: Partial<Record<string, readonly StyleName[]>> = {
	nerve: ['synapse', 'comet'],
	stream: ['comet', 'beam'],
	reactor: ['beam', 'target'],
	compass: ['target', 'orbit'],
	wave: ['ripple', 'target'],
	ribbon: ['comet', 'spark'],
	petals: ['spark', 'orbit'],
	circuit: ['beam', 'target'],
	isles: ['ripple', 'beam'],
	vortex: ['orbit', 'comet'],
	bridges: ['comet', 'constellation'],
	mandala: ['constellation', 'beam'],
	crystal: ['spark', 'beam'],
	galaxy: ['orbit', 'comet'],
	helix: ['beam', 'synapse'],
	tree: ['comet', 'synapse'],
	jelly: ['ripple', 'comet'],
	supernova: ['spark', 'ripple'],
	cortex: ['synapse', 'comet'],
	web: ['constellation', 'synapse'],
	minimal: ['comet', 'target', 'constellation'],
};
const ANYWHERE: readonly StyleName[] = ['comet', 'target', 'beam'];

export const isSignature = (id: EffectId): id is Signature => id in INFO;
export const looksOf = (id: EffectId): readonly LookId[] => (isSignature(id) ? INFO[id].looks : []);
/** What surfaces without that look draw. */
export const baseOf = (id: EffectId): StyleName => (isSignature(id) ? INFO[id].base : id);

/** Effects worth trying in the look that is open (null = no Mindscape view). */
export function recommended(look: string | null): EffectId[] {
	const own = SIGNATURES.filter((id) => (INFO[id].looks as readonly string[]).includes(look ?? ''));
	return [...own, ...((look && ALSO[look]) || ANYWHERE)];
}

/** The effect a look gets: with matching on its own one, else the chosen one. */
export function effectFor(chosen: EffectId, match: boolean, look: string | undefined): EffectId {
	if (!look) return chosen;
	const own = SIGNATURES.find((id) => (INFO[id].looks as readonly string[]).includes(look ?? ''));
	return match && own ? own : chosen;
}
