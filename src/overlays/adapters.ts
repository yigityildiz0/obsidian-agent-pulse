/**
 * Read-only probes into undocumented graph renderers. Every access is feature-checked;
 * a missing field yields null and the caller falls back to limited mode.
 */
import type { Projector } from '../effects/draw';

/** Created once per view. `begin` reads the renderer state for one frame; `project` then maps paths without allocating. */
export interface ViewProjector {
	/** False when the renderer API is not there (yet). */
	begin(w: number, h: number): boolean;
	project: Projector;
}

export interface Adapter {
	/** Element the renderer draws into (its box is where pulses are drawn). */
	surface(view: unknown): HTMLElement | null;
	projector(view: unknown): ViewProjector;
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
	// No size reads here: this runs on the frame path, and clientWidth would force a layout.
	return v !== null && typeof v === 'object' && typeof prop(v, 'getBoundingClientRect') === 'function' ? (v as HTMLElement) : null;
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
	projector(view) {
		let nodes: unknown[] = [];
		let idx = new Map<string, number>();
		let fx = 0;
		let fy = 0;
		let ox = 0;
		let oy = 0;
		let scale = 1;
		return {
			begin(w, h) {
				const r = prop(view, 'renderer');
				const n = prop(r, 'nodes');
				const panX = prop(r, 'panX');
				const panY = prop(r, 'panY');
				const sc = prop(r, 'scale');
				const rw = prop(r, 'width');
				const rh = prop(r, 'height');
				if (!Array.isArray(n) || !num(panX) || !num(panY) || !num(sc) || !num(rw) || !num(rh) || rw <= 0 || rh <= 0) return false;
				nodes = n;
				idx = indexOf(n);
				scale = sc;
				fx = w / rw;
				fy = h / rh;
				ox = panX;
				oy = panY;
				return true;
			},
			project(path, out) {
				const i = idx.get(path);
				if (i === undefined) return false;
				const n: unknown = nodes[i];
				const x = prop(n, 'x');
				const y = prop(n, 'y');
				if (!num(x) || !num(y)) return false;
				out.x = (ox + x * scale) * fx;
				out.y = (oy + y * scale) * fy;
				return true;
			},
		};
	},
};

/** Upstream Galaxy View (three.js): `view.controller.renderer.projectNode(index, W, H)`. */
export const galaxyAdapter: Adapter = {
	surface(view) {
		return asElement(prop(prop(prop(prop(view, 'controller'), 'renderer'), 'renderer'), 'domElement'));
	},
	projector(view) {
		let r: unknown = null;
		let projectNode: ((i: number, w: number, h: number) => unknown) | null = null;
		let idx = new Map<string, number>();
		let W = 0;
		let H = 0;
		return {
			begin(w, h) {
				r = prop(prop(view, 'controller'), 'renderer');
				const pn = prop(r, 'projectNode');
				const nodes = prop(prop(r, 'data'), 'nodes');
				if (typeof pn !== 'function' || !Array.isArray(nodes)) return false;
				projectNode = pn as (i: number, w: number, h: number) => unknown;
				idx = indexOf(nodes);
				W = w;
				H = h;
				return true;
			},
			project(path, out) {
				const i = idx.get(path);
				if (i === undefined || !projectNode) return false;
				let res: unknown;
				try {
					res = projectNode.call(r, i, W, H);
				} catch {
					return false;
				}
				if (prop(res, 'visible') === false || prop(res, 'behind') === true) return false;
				const x = Array.isArray(res) ? (res[0] as unknown) : prop(res, 'x');
				const y = Array.isArray(res) ? (res[1] as unknown) : prop(res, 'y');
				if (!num(x) || !num(y)) return false;
				out.x = x;
				out.y = y;
				return true;
			},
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
