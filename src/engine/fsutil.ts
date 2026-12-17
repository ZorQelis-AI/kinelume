// Small file helpers shared by everything that writes into the content-addressed cache.
import { randomBytes } from 'node:crypto';
import { rename, rm, stat, writeFile } from 'node:fs/promises';

const BUSY = new Set(['EPERM', 'EEXIST', 'EBUSY', 'EACCES']);

/**
 * Moves a finished temporary file into place. Cache files are named by a hash of their content, so if
 * the destination already exists another run has published identical bytes while this one worked:
 * keep theirs and drop ours. (On Windows, renaming over a file another process has open fails with
 * EPERM; waiting a moment covers a lock that is only passing.)
 */
export async function publish(temporary: string, final: string) {
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(temporary, final);
      return;
    } catch (error) {
      if (!BUSY.has((error as NodeJS.ErrnoException).code ?? '')) throw error;
      if (await stat(final).then((s) => s.size > 0, () => false)) {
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
