import type { Finding } from '../shared/types';

export class SessionError extends Error {
  /** `hint` says what to do next, for example "pass --force to render anyway". */
  constructor(readonly findings: Finding[], readonly hint?: string) {
    super(findings.filter((f) => f.level === 'error').map((f) => f.message).join('\n') || 'The video could not be opened.');
  }
}

/** Sizes by name: how many pixels their longer side has. A tall or square video keeps its shape. */
export const SIZES = { '720p': 1280, '1080p': 1920, '1440p': 2560, '4k': 3840, '8k': 7680 } as const;
export type SizeName = keyof typeof SIZES;
