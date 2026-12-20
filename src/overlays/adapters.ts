/**
 * Read-only probes into undocumented graph renderers. Every access is feature-checked;
 * a missing field yields null and the caller falls back to limited mode.
 */
import type { Projector } from '../effects/draw';

export interface Adapter {
	/** Element the renderer draws into (its box is where pulses are drawn). */
	surface(view: unknown): HTMLElement | null;
	/** Path → point in surface CSS pixels, or null if the renderer API is not there. */
	projector(view: unknown, w: number, h: number): Projector | null;
}

function prop(o: unknown, k: string): unknown {
	if (o === null || (typeof o !== 'object' && typeof o !== 'function')) return undefined;
	try {
		return (o as Record<string, unknown>)[k];
	} catch {
		return undefined;
	}
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function asElement(v: unknown): HTMLElement | null {
	return v !== null && typeof v === 'object' && typeof prop(v, 'getBoundingClientRect') === 'function' && num(prop(v, 'clientWidth'))
		? (v as HTMLElement)
		: null;
}

/** id → item map, rebuilt only when the node array changes identity or length. */
const indexCache = new WeakMap<unknown[], { len: number; map: Map<string, number> }>();
function indexOf(nodes: unknown[]): Map<string, number> {
	const c = indexCache.get(nodes);
	if (c && c.len === nodes.length) return c.map;
	const map = new Map<string, number>();
	nodes.forEach((n, i) => {
		const id = prop(n, 'id');
		if (typeof id === 'string') map.set(id, i);
	});
	indexCache.set(nodes, { len: nodes.length, map });
	return map;
}

/** Core graph and local graph (PIXI renderer, Obsidian 1.12+). */
export const coreGraphAdapter: Adapter = {
	surface(view) {
		return asElement(prop(prop(view, 'renderer'), 'interactiveEl'));
	},
	projector(view, w, h) {
		const r = prop(view, 'renderer');
		const nodes = prop(r, 'nodes');
		const panX = prop(r, 'panX');
		const panY = prop(r, 'panY');
		const scale = prop(r, 'scale');
		const rw = prop(r, 'width');
		const rh = prop(r, 'height');
		if (!Array.isArray(nodes) || !num(panX) || !num(panY) || !num(scale) || !num(rw) || !num(rh) || rw <= 0 || rh <= 0) return null;
		const idx = indexOf(nodes);
		return (path) => {
			const i = idx.get(path);
			if (i === undefined) return null;
			const n: unknown = nodes[i];
			const x = prop(n, 'x');
			const y = prop(n, 'y');
			if (!num(x) || !num(y)) return null;
			return { x: ((panX + x * scale) * w) / rw, y: ((panY + y * scale) * h) / rh };
		};
	},
};

/** Upstream Galaxy View (three.js): `view.controller.renderer.projectNode(index, W, H)`. */
export const galaxyAdapter: Adapter = {
	surface(view) {
		return asElement(prop(prop(prop(prop(view, 'controller'), 'renderer'), 'renderer'), 'domElement'));
	},
	projector(view, w, h) {
		const r = prop(prop(view, 'controller'), 'renderer');
		const projectNode = prop(r, 'projectNode');
		const nodes = prop(prop(r, 'data'), 'nodes');
		if (typeof projectNode !== 'function' || !Array.isArray(nodes)) return null;
		const idx = indexOf(nodes);
		return (path) => {
			const i = idx.get(path);
			if (i === undefined) return null;
			let res: unknown;
			try {
				res = (projectNode as (i: number, w: number, h: number) => unknown).call(r, i, w, h);
			} catch {
				return null;
			}
			if (prop(res, 'visible') === false || prop(res, 'behind') === true) return null;
			const x = Array.isArray(res) ? (res[0] as unknown) : prop(res, 'x');
			const y = Array.isArray(res) ? (res[1] as unknown) : prop(res, 'y');
			return num(x) && num(y) ? { x, y } : null;
		};
	},
};

export const ADAPTERS: Record<string, Adapter> = {
	graph: coreGraphAdapter,
	localgraph: coreGraphAdapter,
	'galaxy-view': galaxyAdapter,
};

/** View types that get a caption strip (Mindscape draws pulses itself, so it only gets captions). */
export const CAPTION_TYPES = ['graph', 'localgraph', 'galaxy-view', 'mindscape-view'];
