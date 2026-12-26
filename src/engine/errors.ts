import type { Finding } from '../shared/types';

export class SessionError extends Error {
  /** `hint` says what to do next, for example "pass --force to render anyway". */
  constructor(readonly findings: Finding[], readonly hint?: string) {
    super(findings.filter((f) => f.level === 'error').map((f) => f.message).join('\n') || 'The video could not be opened.');
  }
}

/**
 * A failure of FFmpeg or ffprobe in a line that helps: that the program is missing, or the last thing it said about the
 * file. The whole command, with every path of the computer in it, helps nobody.
 */
export function plainly(error: unknown): never {
  const { code, stderr, path } = error as { code?: string; stderr?: string | Buffer; path?: string };
  if (code === 'ENOENT') throw new Error(`${path ?? 'ffmpeg'} was not found. Install FFmpeg (${process.platform === 'win32' ? 'winget install ffmpeg' : process.platform === 'darwin' ? 'brew install ffmpeg' : 'apt install ffmpeg'}), open a new terminal and try again.`);
  // Each line may begin with the part of the program that speaks: "[mov,mp4 @ 000001f7] moov atom not found".
  const lines = String(stderr ?? '').split(/\r?\n/).map((line) => line.replace(/^\[[^\]]* @ [^\]]*\]\s*/, '').trim()).filter(Boolean);
  if (!lines.length) throw error;
  const said = lines.at(-1)!.replace(/^.*: (?=[A-Z][^:]*$)/, '');
  throw new Error(lines.length > 1 && lines[0] !== lines.at(-1) ? `${said} (${lines[0]!.slice(0, 160)})` : said.slice(0, 240));
}

/** Sizes by name: how many pixels their longer side has. A tall or square video keeps its shape. */
export const SIZES = { '720p': 1280, '1080p': 1920, '1440p': 2560, '4k': 3840, '8k': 7680 } as const;
export type SizeName = keyof typeof SIZES;
