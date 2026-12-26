// Captions as data: reads the files that speech tools write, and breaks speech into lines that fit a screen.

export interface CaptionWord { text: string; from: number; to: number }
/** What is said between two moments, in seconds. `words` has the time of each word (estimated when the file has none). */
export interface Caption { from: number; to: number; text: string; words: CaptionWord[] }

const STAMP = String.raw`(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})`;
const seconds = (h: string | undefined, m: string, s: string, ms: string) => Number(h ?? 0) * 3600 + Number(m) * 60 + Number(s) + Number(ms.padEnd(3, '0')) / 1000;
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', nbsp: ' ', quot: '"', apos: "'", lrm: '', rlm: '' };
/** Text without tags (`<i>`, `<c.red>`), positions (`{\an8}`) and entities. */
const plain = (text: string) => text.replace(/<[^>]*>|\{\\[^}]*\}/g, '').replace(/&(?:#(x[\da-f]{1,6}|\d{1,7})|(\w+));/gi, (all, code: string | undefined, name: string) => { if (!code) return ENTITIES[name] ?? all; const n = Number(code.replace(/^x/i, '0x')); return n > 31 && n < 0x110000 ? String.fromCodePoint(n) : ''; }).replace(/\s+/g, ' ').trim();

/** Shares a stretch of time between words by their length: close to how they are spoken. */
function spread(text: string, from: number, to: number): CaptionWord[] {
  const words = text.split(/\s+/).filter(Boolean);
  const weight = (w: string) => w.length + 2;
  const all = words.reduce((sum, w) => sum + weight(w), 0);
  let at = from;
  return words.map((w) => { const start = at; at += ((to - from) * weight(w)) / all; return { text: w, from: start, to: at }; });
}

const caption = (from: number, to: number, text: string, words?: CaptionWord[]): Caption => ({ from, to, text, words: words?.length ? words : spread(text, from, to) });

/** SubRip and WebVTT, word times (`<00:00:01.200>`) included. */
function subtitles(source: string): Caption[] {
  const out: Caption[] = [];
  const line = new RegExp(`^\\s*${STAMP}\\s*-->\\s*${STAMP}`);
  for (const block of source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n[ \t]*\n/)) {
    const rows = block.split('\n');
    const at = rows.findIndex((row) => row.includes('-->'));
    const m = at < 0 ? null : line.exec(rows[at]!);
    if (!m) continue;
    const from = seconds(m[1], m[2]!, m[3]!, m[4]!), to = seconds(m[5], m[6]!, m[7]!, m[8]!);
    const body = rows.slice(at + 1).join('\n');
    const text = plain(body);
    if (!text || !(to > from)) continue;
    const parts = body.split(new RegExp(`<${STAMP}>`));
    const words: CaptionWord[] = [];
    if (parts.length > 1) {
      // Split by a pattern with four groups: text, then h, m, s, ms and the text after it, again and again.
      let start = from;
      for (let i = 0; i < parts.length; i += 5) {
        if (i) start = seconds(parts[i - 4], parts[i - 3]!, parts[i - 2]!, parts[i - 1]!);
        const next = i + 5 < parts.length ? seconds(parts[i + 1], parts[i + 2]!, parts[i + 3]!, parts[i + 4]!) : to;
        words.push(...spread(plain(parts[i]!), start, Math.max(start, next)));
      }
    }
    out.push(caption(from, to, text, words));
  }
  return out;
}

type Entry = Record<string, unknown>;
const number = (entry: Entry, inSeconds: string[], inMs: string[]) => {
  for (const key of inSeconds) if (typeof entry[key] === 'number') return entry[key];
  for (const key of inMs) if (typeof entry[key] === 'number') return entry[key] / 1000;
  return NaN;
};
/** One word or line of a JSON transcript, whichever names its tool uses. */
function entry(value: unknown): CaptionWord & { words?: CaptionWord[] } | null {
  if (!value || typeof value !== 'object') return null;
  const e = value as Entry;
  const text = plain(String(e.word ?? e.punctuated_word ?? e.text ?? ''));
  const from = number(e, ['start', 'from', 'start_time'], ['startMs', 'start_ms']), to = number(e, ['end', 'to', 'end_time'], ['endMs', 'end_ms']);
  if (!text || !Number.isFinite(from) || !Number.isFinite(to)) return null;
  const words = Array.isArray(e.words) ? e.words.map(entry).filter((w) => w !== null) : undefined;
  return { text, from, to: Math.max(from, to), words };
}

/**
 * Reads captions: SubRip (.srt), WebVTT (.vtt), or the JSON of a speech tool (a list of words or lines, or an object
 * with `segments`, `words` or `captions`; times in seconds, or in milliseconds when they are named so).
 */
export function parseCaptions(source: string | object): Caption[] {
  let data: unknown = source;
  if (typeof source === 'string') {
    if (!/^\s*[[{]/.test(source) || source.includes('-->')) {
      const out = subtitles(source);
      if (!out.length) throw new Error('No captions found: expected SubRip (.srt), WebVTT (.vtt) or JSON.');
      return out.sort((a, b) => a.from - b.from);
    }
    data = JSON.parse(source);
  }
  const list = Array.isArray(data) ? data : ['captions', 'segments', 'words'].map((key) => (data as Entry)[key]).find(Array.isArray);
  const entries = ((list ?? []) as unknown[]).map(entry).filter((e) => e !== null);
  if (!entries.length) throw new Error('No captions found: expected a list of words or lines, each with a text, a start and an end.');
  const out = entries.sort((a, b) => a.from - b.from);
  // A list of single words is one long line until it is broken up.
  if (out.every((e) => !/\s/.test(e.text) && !e.words)) return splitCaptions([{ from: out[0]!.from, to: out[out.length - 1]!.to, text: out.map((e) => e.text).join(' '), words: out.map(({ text, from, to }) => ({ text, from, to })) }]);
  return out.map((e) => caption(e.from, e.to, e.text, e.words));
}

/**
 * Breaks captions into shorter ones: at most `words` words and `characters` letters each, broken after sentences and
 * pauses (of `pause` seconds), and into lines of about the same length, so that no word is left over by itself. A
 * caption stays until the next one begins, for at most half a second.
 */
export function splitCaptions(captions: Caption[], { words = 7, characters = 42, pause = 0.6 }: { words?: number; characters?: number; pause?: number } = {}): Caption[] {
  const fill = (run: CaptionWord[], most: number) => {
    const lines: CaptionWord[][] = [];
    let length = Infinity;
    for (const word of run) {
      if (!lines.length || lines[lines.length - 1]!.length >= most || length + word.text.length > characters) { lines.push([]); length = 0; }
      lines[lines.length - 1]!.push(word);
      length += word.text.length + 1;
    }
    return lines;
  };
  const lines = captions.flatMap(({ words: spoken }) => {
    const runs: CaptionWord[][] = [];
    for (const word of spoken) {
      const run = runs[runs.length - 1], last = run?.[run.length - 1];
      if (!last || word.from - last.to > pause || /[.!?…।。]["'”’)]*$/.test(last.text)) runs.push([word]);
      else run!.push(word);
    }
    return runs.flatMap((run) => {
      const fewest = fill(run, words).length;
      for (let most = Math.ceil(run.length / fewest); most < words; most++) { const even = fill(run, most); if (even.length === fewest) return even; }
      return fill(run, words);
    });
  });
  return lines.map((line, i) => {
    const end = line[line.length - 1]!.to, next = lines[i + 1]?.[0]!.from ?? Infinity;
    return { from: line[0]!.from, to: Math.max(end, Math.min(next, end + 0.5)), text: line.map((w) => w.text).join(' '), words: line };
  });
}
