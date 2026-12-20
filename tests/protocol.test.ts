import { describe, expect, it } from 'vitest';
import { globToRegExp, isExcluded, parseLine, sanitizePath } from '../src/protocol';

const NOW = 1_766_246_400_000;

describe('parseLine', () => {
	it('parses a full v1 event', () => {
		const e = parseLine(
			'{"v":1,"ts":1766246400123,"agent":"claude","session":"8f2c1a","sub":"a91b","subType":"Explore","op":"read","path":"Projects/Atlas.md","tool":"Read"}',
			NOW + 1000,
		);
		expect(e).toEqual({ v: 1, ts: 1766246400123, agent: 'claude', session: '8f2c1a', sub: 'a91b', subType: 'Explore', op: 'read', path: 'Projects/Atlas.md', tool: 'Read' });
	});

	it('accepts legacy lines with defaults', () => {
		expect(parseLine('{"op":"read","path":"x.md"}', NOW)).toEqual({ v: 0, ts: NOW, agent: 'unknown', op: 'read', path: 'x.md' });
		expect(parseLine('{"op":"edit","file":"a/b.md","timestamp":1766246400}', NOW)).toMatchObject({ op: 'write', path: 'a/b.md', ts: 1766246400000 });
	});

	it('rejects malformed lines', () => {
		for (const l of ['', 'not json', '[1,2]', '{"v":1', '{"v":1,"op":"fly","path":"a.md"}', '{"v":1,"op":"read"}', 'null', '"str"']) {
			expect(parseLine(l, NOW)).toBeNull();
		}
	});

	it('does not accept legacy aliases in v1 lines', () => {
		expect(parseLine('{"v":1,"op":"edit","path":"a.md"}', NOW)).toBeNull();
	});

	it('normalises bad agent ids and future timestamps', () => {
		const e = parseLine('{"v":1,"ts":9999999999999,"agent":"Bad Agent!","op":"write","path":"a.md"}', NOW);
		expect(e?.agent).toBe('unknown');
		expect(e?.ts).toBe(NOW);
		expect(parseLine('{"v":1,"agent":"CODEX","op":"read","path":"a.md"}', NOW)?.agent).toBe('codex');
	});

	it('drops path on start/stop and keeps lifecycle events', () => {
		expect(parseLine('{"v":1,"agent":"claude","op":"start","sub":"x","path":"../../etc"}', NOW)).toEqual({ v: 1, ts: NOW, agent: 'claude', op: 'start', sub: 'x' });
	});

	it('rejects path traversal and unsafe paths', () => {
		for (const p of ['../secret.md', 'a/../../b.md', '/etc/passwd', 'C:/Users/x.md', 'C:\\\\x.md', '.config/app.json', 'a/.git/config', '//server/share', 'a\\u0000b.md']) {
			expect(parseLine(`{"v":1,"op":"read","path":"${p}"}`, NOW)).toBeNull();
		}
	});

	it('clamps long fields', () => {
		const long = 'x'.repeat(200);
		const e = parseLine(JSON.stringify({ v: 1, op: 'read', path: 'a.md', session: long, sub: long, subType: long, tool: long, model: long }), NOW);
		expect(e?.session).toHaveLength(12);
		expect(e?.sub).toHaveLength(12);
		expect(e?.subType).toHaveLength(40);
		expect(e?.tool).toHaveLength(40);
		expect(e?.model).toHaveLength(40);
		expect(parseLine(JSON.stringify({ v: 1, op: 'read', path: `${'a'.repeat(600)}.md` }), NOW)).toBeNull();
	});

	it('sanitises rename sources', () => {
		expect(parseLine('{"v":1,"op":"rename","path":"b.md","from":"a.md"}', NOW)).toMatchObject({ from: 'a.md' });
		expect(parseLine('{"v":1,"op":"rename","path":"b.md","from":"../a.md"}', NOW)?.from).toBeUndefined();
	});
});

describe('sanitizePath', () => {
	it('normalises separators and leading slashes', () => {
		expect(sanitizePath('a\\b\\c.md')).toBe('a/b/c.md');
		expect(sanitizePath('./a/b.md')).toBe('a/b.md');
		expect(sanitizePath('/a.md')).toBeNull();
		expect(sanitizePath(42)).toBeNull();
		expect(sanitizePath('a//b.md')).toBeNull();
	});
});

describe('exclude globs', () => {
	const g = ['Private/**', '*secret*', 'Daily/????-??-??.md'].map(globToRegExp);
	it('matches folders, basenames and single chars, case-insensitively', () => {
		expect(isExcluded('Private/x.md', g)).toBe(true);
		expect(isExcluded('private/deep/y.md', g)).toBe(true);
		expect(isExcluded('Notes/My Secret Plan.md', g)).toBe(true);
		expect(isExcluded('Daily/2026-12-20.md', g)).toBe(true);
		expect(isExcluded('Daily/notes.md', g)).toBe(false);
		expect(isExcluded('Public/a.md', g)).toBe(false);
		expect(isExcluded('a.md', [])).toBe(false);
	});
});
