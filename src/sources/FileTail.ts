import { promises as fsp } from 'fs';

export interface FileTailOptions {
	/** Rotated predecessor (`events.1.jsonl`): its unread tail is drained when the main file rotates. */
	rotatedPath?: string;
	/** On first sight of the file, read at most this many trailing bytes as history (0 = start at end). */
	historyBytes?: number;
	/** Called with complete lines. `history` is true for lines read on first open. */
	onLine: (line: string, history: boolean) => void;
	/**
	 * What to do when the file shrinks and no rotated file explains it.
	 * 'start' re-reads from 0 (cleared log); 'end' skips existing content (writers that trim in place).
	 */
	onShrink?: 'start' | 'end';
}

const NL = 0x0a;
const MAX_CHUNK = 1024 * 1024;

/**
 * Tails a JSON Lines file by byte offset. Call `poll()` on a timer.
 * Handles partial lines (including split UTF-8), truncation and rename-rotation.
 */
export class FileTail {
	private offset = -1;
	private ino = 0;
	private partial: Buffer = Buffer.alloc(0);
	private busy = false;

	constructor(
		readonly path: string,
		private readonly opts: FileTailOptions,
	) {}

	reset(): void {
		this.offset = -1;
		this.ino = 0;
		this.partial = Buffer.alloc(0);
	}

	async poll(): Promise<void> {
		if (this.busy) return;
		this.busy = true;
		try {
			await this.step();
		} finally {
			this.busy = false;
		}
	}

	private async step(): Promise<void> {
		let st;
		try {
			st = await fsp.stat(this.path);
		} catch {
			// Not created yet: when it appears, everything in it is new (live, from byte 0).
			if (this.offset < 0) this.offset = 0;
			return;
		}
		if (this.offset < 0) {
			const hist = this.opts.historyBytes ?? 0;
			this.ino = st.ino;
			if (hist > 0 && st.size > 0) {
				const from = Math.max(0, st.size - hist);
				this.offset = from;
				await this.readRange(this.path, from, st.size, true, from > 0);
			} else {
				this.offset = st.size;
			}
			return;
		}
		const inoChanged = st.ino !== 0 && this.ino !== 0 && st.ino !== this.ino;
		if (inoChanged || st.size < this.offset) {
			const drained = await this.drainRotated(inoChanged);
			this.partial = Buffer.alloc(0);
			this.ino = st.ino;
			this.offset = drained || inoChanged || this.opts.onShrink !== 'end' ? 0 : st.size;
		}
		if (!this.ino) this.ino = st.ino;
		if (st.size > this.offset) {
			const end = Math.min(st.size, this.offset + MAX_CHUNK);
			await this.readRange(this.path, this.offset, end, false, false);
			this.offset = end;
		}
	}

	/** After rotation the old file lives at rotatedPath; read what we had not consumed yet. */
	private async drainRotated(inoChanged: boolean): Promise<boolean> {
		const rp = this.opts.rotatedPath;
		if (!rp) return false;
		try {
			const rst = await fsp.stat(rp);
			const same = rst.ino !== 0 && rst.ino === this.ino;
			const unknownIno = rst.ino === 0 || this.ino === 0;
			if (!(same || (unknownIno && !inoChanged)) || rst.size < this.offset) return false;
			if (rst.size > this.offset) await this.readRange(rp, this.offset, rst.size, false, false);
			this.flushPartial();
			return true;
		} catch {
			return false;
		}
	}

	private flushPartial(): void {
		if (this.partial.length) {
			const line = this.partial.toString('utf8');
			this.partial = Buffer.alloc(0);
			if (line.trim()) this.opts.onLine(line, false);
		}
	}

	private async readRange(path: string, start: number, end: number, history: boolean, skipFirst: boolean): Promise<void> {
		if (end <= start) return;
		const fh = await fsp.open(path, 'r');
		let buf: Buffer;
		try {
			buf = Buffer.alloc(end - start);
			const { bytesRead } = await fh.read(buf, 0, buf.length, start);
			buf = buf.subarray(0, bytesRead);
		} finally {
			await fh.close();
		}
		let data = this.partial.length ? Buffer.concat([this.partial, buf]) : buf;
		if (skipFirst) {
			const first = data.indexOf(NL);
			data = first < 0 ? Buffer.alloc(0) : data.subarray(first + 1);
		}
		const last = data.lastIndexOf(NL);
		if (last < 0) {
			this.partial = Buffer.from(data);
			return;
		}
		this.partial = Buffer.from(data.subarray(last + 1));
		const text = data.subarray(0, last).toString('utf8');
		for (const line of text.split('\n')) {
			const l = line.endsWith('\r') ? line.slice(0, -1) : line;
			if (l.trim()) this.opts.onLine(l, history);
		}
	}
}
