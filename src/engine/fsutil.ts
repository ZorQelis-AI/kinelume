// Small file helpers shared by everything that writes into the content-addressed cache.
import { randomBytes } from 'node:crypto';
import { open, rename, rm, stat, writeFile } from 'node:fs/promises';

const BUSY = new Set(['EPERM', 'EEXIST', 'EBUSY', 'EACCES']);

/** Whether both files are there and hold the same bytes. */
async function identical(a: string, b: string): Promise<boolean> {
  const sizes = await Promise.all([a, b].map((file) => stat(file).then((s) => s.size, () => -1)));
  if (sizes[0]! < 0 || sizes[0] !== sizes[1]) return false;
  const files = await Promise.allSettled([open(a), open(b)]);
  try {
    const [x, y] = files.map((file) => { if (file.status === 'rejected') throw file.reason; return file.value; });
    const parts = [Buffer.alloc(1 << 20), Buffer.alloc(1 << 20)] as const;
    for (let at = 0; at < sizes[0]!;) {
      const [m, n] = await Promise.all([x!.read(parts[0], 0, parts[0].length, at), y!.read(parts[1], 0, parts[1].length, at)]);
      const read = Math.min(m.bytesRead, n.bytesRead);
      if (!read || parts[0].compare(parts[1], 0, read, 0, read)) return false;
      at += read;
    }
    return true;
  } catch {
    return false;
  } finally {
    for (const file of files) if (file.status === 'fulfilled') await file.value.close();
  }
}

/**
 * Moves a finished temporary file into place. Cache files are named by a hash of what they are made from,
 * so another run may have published the same bytes while this one worked: keep theirs and drop ours,
 * because on Windows a program that opens a file while it is being replaced is refused. A file with other
 * bytes (a damaged one, or an older answer) is replaced. Renaming over a file another process has open
 * fails with EPERM there; waiting a moment covers a lock that is only passing. A file that stays in use for
 * longer is being read by somebody who trusts it: then theirs is kept.
 */
export async function publish(temporary: string, final: string) {
  if (await identical(temporary, final)) return rm(temporary, { force: true });
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(temporary, final);
      return;
    } catch (error) {
      if (!BUSY.has((error as NodeJS.ErrnoException).code ?? '')) throw error;
      if (attempt >= 4 && await stat(final).then((s) => s.size > 0, () => false)) {
        await rm(temporary, { force: true });
        return;
      }
      if (attempt >= 8) throw error;
      await new Promise((done) => setTimeout(done, 25 * (attempt + 1)));
    }
  }
}

/** Writes to a uniquely named temporary file, then publishes it, so a reader never sees half a file. */
export async function atomicWrite(file: string, data: string | Buffer) {
  const temporary = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  await writeFile(temporary, data);
  await publish(temporary, file);
}
