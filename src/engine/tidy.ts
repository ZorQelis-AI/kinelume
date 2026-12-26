// The cache of a project holds everything that was ever drawn for it, and a day of changes to a 4K film is many gigabytes.
// What has not been used for longest goes when it gets too large.
import { readdir, rm, stat, utimes } from 'node:fs/promises';
import { join } from 'node:path';

const DAY = 24 * 3600 * 1000;
/** How large the cache of one project may be; `KINELUME_CACHE_GB` says otherwise (0: no limit). */
const limit = () => { const asked = Number(process.env.KINELUME_CACHE_GB || 20); return asked > 0 ? asked * 1e9 : asked === 0 ? Infinity : 20e9; };

/** Marks a file of the cache as used now. */
export const used = (file: string) => utimes(file, new Date(), new Date()).catch(() => {});

/**
 * Brings a project's cache back under its limit. Files used within a day stay whatever happens: a render that is running
 * may need them. Returns the bytes that were freed.
 */
export async function trimCache(work: string, most = limit()): Promise<number> {
  if (most === Infinity) return 0;
  const files: { path: string; size: number; at: number }[] = [];
  for (const folder of ['segments', 'cache']) {
    const found = await readdir(join(work, folder), { recursive: true, withFileTypes: true }).catch(() => []);
    for (let i = 0; i < found.length; i += 64) {
      await Promise.all(found.slice(i, i + 64).filter((f) => f.isFile()).map(async (f) => {
        const path = join(f.parentPath, f.name), info = await stat(path).catch(() => null);
        if (info) files.push({ path, size: info.size, at: info.mtimeMs });
      }));
    }
  }
  let total = files.reduce((sum, f) => sum + f.size, 0), freed = 0;
  if (total <= most) return 0;
  for (const { path, size, at } of files.sort((a, b) => a.at - b.at)) {
    // Well under the limit, so that not every start has to do this again.
    if (total <= most * 0.8 || at > Date.now() - DAY) break;
    if (await rm(path).then(() => true, () => false)) { total -= size; freed += size; }
  }
  return freed;
}
