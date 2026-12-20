import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { appendFileSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { FileTail } from '../src/sources/FileTail';

let dir = '';
let file = '';
let rotated = '';
let lines: { line: string; history: boolean }[] = [];

function tail(opts: Partial<ConstructorParameters<typeof FileTail>[1]> = {}) {
	return new FileTail(file, { rotatedPath: rotated, onLine: (line, history) => lines.push({ line, history }), ...opts });
}
const texts = () => lines.map((l) => l.line);

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'agent-pulse-'));
	file = join(dir, 'events.jsonl');
	rotated = join(dir, 'events.1.jsonl');
	lines = [];
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('FileTail', () => {
	it('starts at the end of an existing file and reads only new lines', async () => {
		writeFileSync(file, 'old1\nold2\n');
		const t = tail();
		await t.poll();
		expect(texts()).toEqual([]);
		appendFileSync(file, 'new1\nnew2\n');
		await t.poll();
		expect(texts()).toEqual(['new1', 'new2']);
	});

	it('reads trailing history once, skipping a cut first line', async () => {
		writeFileSync(file, 'aaaaaaaaaa\nbbb\nccc\n');
		const t = tail({ historyBytes: 6 });
		await t.poll();
		expect(lines).toEqual([{ line: 'ccc', history: true }]);
		lines = [];
		const exact = tail({ historyBytes: 9 }); // cut lands on a line break: "bbb" is complete
		await exact.poll();
		expect(texts()).toEqual(['bbb', 'ccc']);
	});

	it('reads a file created after start from byte 0 as live', async () => {
		const t = tail({ historyBytes: 1000 });
		await t.poll();
		writeFileSync(file, 'first\n');
		await t.poll();
		expect(lines).toEqual([{ line: 'first', history: false }]);
	});

	it('buffers partial lines, including split UTF-8', async () => {
		writeFileSync(file, '');
		const t = tail();
		await t.poll();
		const full = Buffer.from('{"path":"Çalışma ğüş.md"}\n', 'utf8');
		appendFileSync(file, full.subarray(0, 12));
		await t.poll();
		expect(texts()).toEqual([]);
		appendFileSync(file, full.subarray(12));
		await t.poll();
		expect(texts()).toEqual(['{"path":"Çalışma ğüş.md"}']);
	});

	it('handles CRLF and blank lines', async () => {
		writeFileSync(file, '');
		const t = tail();
		await t.poll();
		appendFileSync(file, 'a\r\n\r\nb\n');
		await t.poll();
		expect(texts()).toEqual(['a', 'b']);
	});

	it('resets on truncation', async () => {
		writeFileSync(file, '');
		const t = tail();
		await t.poll();
		appendFileSync(file, 'one\ntwo\n');
		await t.poll();
		writeFileSync(file, 'x\n');
		await t.poll();
		expect(texts()).toEqual(['one', 'two', 'x']);
	});

	it('skips existing content after an in-place trim when onShrink is end', async () => {
		writeFileSync(file, '');
		const t = tail({ rotatedPath: undefined, onShrink: 'end' });
		await t.poll();
		appendFileSync(file, 'one\ntwo\nthree\n');
		await t.poll();
		writeFileSync(file, 'three\n');
		await t.poll();
		appendFileSync(file, 'four\n');
		await t.poll();
		expect(texts()).toEqual(['one', 'two', 'three', 'four']);
	});

	it('drains the rotated file then follows the new one', async () => {
		writeFileSync(file, '');
		const t = tail();
		await t.poll();
		appendFileSync(file, 'a\n');
		await t.poll();
		appendFileSync(file, 'b\nc');
		renameSync(file, rotated);
		writeFileSync(file, 'd\n');
		await t.poll();
		appendFileSync(file, 'e\n');
		await t.poll();
		expect(texts()).toEqual(['a', 'b', 'c', 'd', 'e']);
	});
});
