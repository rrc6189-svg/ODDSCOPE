/**
 * How much the probabilities/payouts of a game model can be trusted. Shown to users next to every result.
 *  - exact-computed:     computed by ODDSCOPE from the rules by exact enumeration (and cross-checked against a source)
 *  - published-verified: taken from at least two independent published sources that agree
 *  - rtp-only:           only the provider's published RTP is known; outcome distribution is an approximation
 *  - unverified:         not verified — must not be presented as exact; disabled by default
 */
export type DataConfidence = 'exact-computed' | 'published-verified' | 'rtp-only' | 'unverified';

export interface SourceRef {
  title: string;
  url: string;
  /** ISO date the source was checked. */
  accessed: string;
  note?: string;
}

export function isExactConfidence(c: DataConfidence): boolean {
  return c === 'exact-computed' || c === 'published-verified';
}
