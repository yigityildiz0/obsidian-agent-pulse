import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { formatBytes, measureLogStorage, pruneLogs, readHistoryEvents } from '../src/storage';
import { mergeSettings, DEFAULTS, RETENTION_PROFILES, detectRetentionProfile } from '../src/settings';
import { globToRegExp } from '../src/protocol';

describe('storage helpers', () => {
	it('formats byte counts cleanly across B, KB, MB, GB', () => {
		expect(formatBytes(0)).toBe('0 B');
		expect(formatBytes(512)).toBe('512 B');
		expect(formatBytes(2048)).toBe('2.0 KB');
		expect(formatBytes(50 * 1024)).toBe('50 KB');
		expect(formatBytes(2 * 1024 * 1024)).toBe('2.00 MB');
		expect(formatBytes(1.5 * 1024 * 1024 * 1024)).toBe('1.50 GB');
	});

	it('measures, queries, filters and prunes rotated + primary logs safely', async () => {
		const root = mkdtempSync(join(tmpdir(), 'ap-storage-'));
		const dir = join(root, '.agent-pulse');
		mkdirSync(dir, { recursive: true });
		const now = 1_800_000_000_000;
		const oldEv = JSON.stringify({ v: 1, ts: now - 48 * 3_600_000, agent: 'claude', op: 'read', path: 'Old.md' });
		const midEv = JSON.stringify({ v: 1, ts: now - 2 * 3_600_000, agent: 'antigravity', op: 'write', path: 'Notes/Test.md', tool: 'edit_file' });
		const privEv = JSON.stringify({ v: 1, ts: now - 60_000, agent: 'codex', op: 'read', path: 'Private/Secret.md' });
		const newEv = JSON.stringify({ v: 1, ts: now - 30_000, agent: 'antigravity', op: 'read', path: 'Recent-Note.md' });
		writeFileSync(join(dir, 'events.1.jsonl'), `${oldEv}\n`);
		writeFileSync(join(dir, 'events.jsonl'), `${midEv}\n${privEv}\n${newEv}\n`);

		try {
			const st = await measureLogStorage(root);
			expect(st.eventsBytes).toBeGreaterThan(0);
			expect(st.rotatedBytes).toBeGreaterThan(0);
			expect(st.totalBytes).toBe(st.eventsBytes + st.rotatedBytes);

			const res = await readHistoryEvents(root, {
				sinceMs: 24 * 3_600_000,
				op: 'write',
				agent: 'antigravity',
				search: 'test',
				now,
				exclude: [globToRegExp('Private/**')],
			});
			expect(res.totalMatched).toBe(1);
			expect(res.events[0]?.path).toBe('Notes/Test.md');

			const all = await readHistoryEvents(root, {
				sinceMs: 0,
				now,
				exclude: [globToRegExp('Private/**')],
			});
			expect(all.events.map((e) => e.path)).toEqual(['Recent-Note.md', 'Notes/Test.md', 'Old.md']);

			const pr = await pruneLogs(root, 24, 1024 * 1024, now);
			expect(pr.removedLines).toBe(1);
			expect(pr.keptLines).toBe(3);
			expect(existsSync(join(dir, 'events.1.jsonl'))).toBe(false);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it('validates retention, maxLogBytes, and multiAgentWarnAt in mergeSettings', () => {
		const m = mergeSettings({ retentionHours: 24, maxLogBytes: 5 * 1024 * 1024, multiAgentWarnAt: 2 });
		expect(m.retentionHours).toBe(24);
		expect(m.maxLogBytes).toBe(5 * 1024 * 1024);
		expect(m.multiAgentWarnAt).toBe(2);
		const bad = mergeSettings({ retentionHours: -1, maxLogBytes: 'big', multiAgentWarnAt: 99 });
		expect(bad.retentionHours).toBe(DEFAULTS.retentionHours);
		expect(bad.maxLogBytes).toBe(DEFAULTS.maxLogBytes);
		expect(bad.multiAgentWarnAt).toBe(12);
	});

	it('detects smart retention profiles cleanly', () => {
		expect(detectRetentionProfile(RETENTION_PROFILES.light.retentionHours, RETENTION_PROFILES.light.maxLogBytes)).toBe('light');
		expect(detectRetentionProfile(RETENTION_PROFILES.balanced.retentionHours, RETENTION_PROFILES.balanced.maxLogBytes)).toBe('balanced');
		expect(detectRetentionProfile(RETENTION_PROFILES.extended.retentionHours, RETENTION_PROFILES.extended.maxLogBytes)).toBe('extended');
		expect(detectRetentionProfile(168, 5 * 1024 * 1024)).toBe('custom');
		expect(detectRetentionProfile(6, 1024 * 1024)).toBe('custom');
	});
});
