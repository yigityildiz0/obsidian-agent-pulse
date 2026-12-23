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
const EMPTY_BUF = Buffer.alloc(0);
const MAX_CHUNK = 1024 * 1024;
/** A line longer than this is garbage (the parser rejects it anyway); never buffer more. */
const MAX_LINE = 64 * 1024;
/** Bytes remembered before the read position, to notice a file rewritten under the same inode and size. */
const TAIL_SIG = 32;

/**
 * Tails a JSON Lines file by byte offset. Call `poll()` on a timer.
 * Handles partial lines (including split UTF-8), truncation and rename-rotation.
 */
export class FileTail {
	private offset = -1;
	private ino = 0;
	private partial: Buffer = Buffer.alloc(0);
	private busy = false;
	private stopped = false;
	/** Inside an over-long line: drop bytes until the next line break. */
	private skipping = false;
	private sig: Buffer = Buffer.alloc(0);

	constructor(
		readonly path: string,
		private readonly opts: FileTailOptions,
	) {}

	/** No line is delivered after this, even from a read already in flight. */
	stop(): void {
		this.stopped = true;
	}

	/** Resolves to true when the file had new bytes (the caller polls again soon). */
	async poll(): Promise<boolean> {
		if (this.busy || this.stopped) return false;
		this.busy = true;
		try {
			return await this.step();
		} finally {
			this.busy = false;
		}
	}

	private async step(): Promise<boolean> {
		let st;
		try {
			st = await fsp.stat(this.path);
		} catch (err) {
			if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
			// Not created yet: when it appears, everything in it is new (live, from byte 0).
			if (this.offset < 0) this.offset = 0;
			return false;
		}
		if (this.offset < 0) {
			const hist = this.opts.historyBytes ?? 0;
			this.ino = st.ino;
			if (hist > 0 && st.size > 0) {
				const from = Math.max(0, st.size - hist);
				// Set first: if the read fails, old lines must not come back as live ones.
				this.offset = st.size;
				this.offset = from + (await this.readRange(this.path, from, st.size, true, from > 0));
			} else {
				this.offset = st.size;
			}
			return false;
		}
		const inoChanged = st.ino !== 0 && this.ino !== 0 && st.ino !== this.ino;
		const grew = st.size > this.offset;
		if (inoChanged || st.size < this.offset || (grew && !(await this.sameFile()))) {
			const drained = await this.drainRotated(inoChanged);
			this.forgetLine();
			this.ino = st.ino;
			this.offset = drained || inoChanged || this.opts.onShrink !== 'end' ? 0 : st.size;
		}
		if (!this.ino) this.ino = st.ino;
		if (st.size > this.offset) {
			const end = Math.min(st.size, this.offset + MAX_CHUNK);
			this.offset += await this.readRange(this.path, this.offset, end, false, false);
			return true;
		}
		return false;
	}

	private forgetLine(): void {
		this.partial = EMPTY_BUF;
		this.sig = EMPTY_BUF;
		this.skipping = false;
	}

	/** Cleared and refilled past our position between two polls: size alone cannot tell, the bytes can. */
	private async sameFile(): Promise<boolean> {
		const n = this.sig.length;
		if (!n || this.offset < n) return true;
		const fh = await fsp.open(this.path, 'r');
		try {
			const buf = Buffer.alloc(n);
			const { bytesRead } = await fh.read(buf, 0, n, this.offset - n);
			return bytesRead === n && buf.equals(this.sig);
		} finally {
			await fh.close();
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
			this.partial = EMPTY_BUF;
			if (line.trim()) this.deliver(line, false);
		}
	}

	/** One bad line or listener must not stop the lines after it (or make the same range replay forever). */
	private deliver(line: string, history: boolean): void {
		if (this.stopped) return;
		try {
			this.opts.onLine(line, history);
		} catch (err) {
			console.error('Agent Pulse: event line failed', err);
		}
	}

	/** Returns the number of bytes consumed (a read may come back short). */
	private async readRange(path: string, start: number, end: number, history: boolean, skipFirst: boolean): Promise<number> {
		if (end <= start) return 0;
		const fh = await fsp.open(path, 'r');
		let buf: Buffer;
		try {
			buf = Buffer.alloc(end - start);
			const { bytesRead } = await fh.read(buf, 0, buf.length, start);
			buf = buf.subarray(0, bytesRead);
		} finally {
			await fh.close();
		}
		const read = buf.length;
		if (read) this.sig = Buffer.from(buf.subarray(Math.max(0, read - TAIL_SIG)));
		if (this.skipping) {
			const nl = buf.indexOf(NL);
			if (nl < 0) return read;
			this.skipping = false;
			buf = buf.subarray(nl + 1);
		}
		let data = this.partial.length ? Buffer.concat([this.partial, buf]) : buf;
		if (skipFirst) {
			const first = data.indexOf(NL);
			data = first < 0 ? Buffer.alloc(0) : data.subarray(first + 1);
		}
		const last = data.lastIndexOf(NL);
		if (last < 0) {
			this.keepPartial(data);
			return read;
		}
		this.keepPartial(data.subarray(last + 1));
		const text = data.subarray(0, last).toString('utf8');
		for (const line of text.split('\n')) {
			const l = line.endsWith('\r') ? line.slice(0, -1) : line;
			if (l.trim()) this.deliver(l, history);
		}
		return read;
	}

	private keepPartial(rest: Buffer): void {
		this.skipping = rest.length > MAX_LINE;
		this.partial = this.skipping || rest.length === 0 ? EMPTY_BUF : Buffer.from(rest);
	}
}
