import type { Finding } from '../shared/types';

export class SessionError extends Error {
  /** `hint` says what to do next, for example "pass --force to render anyway". */
  constructor(readonly findings: Finding[], readonly hint?: string) {
    super(findings.filter((f) => f.level === 'error').map((f) => f.message).join('\n') || 'The video could not be opened.');
  }
}
