import type { LocalizedText } from './i18n';

/**
 * How much the probabilities/payouts of a game model can be trusted. Shown to users next to every result.
 *  - exact-computed:     computed by ODDSCOPE from the rules by exact enumeration (and cross-checked against a source)
 *  - published-verified: taken from at least two independent published sources that agree
 *  - rtp-only:           only the provider's published RTP is known; no outcome distribution is available
 *  - unverified:         not verified — must not be presented as exact; disabled by default
 */
export type DataConfidence = 'exact-computed' | 'published-verified' | 'rtp-only' | 'unverified';

export type CalcConfidence = 'EXACT' | 'ESTIMATED' | 'PARTIAL' | 'UNVERIFIED' | 'UNAVAILABLE';
export type CalcMethod = 'exact' | 'monte-carlo' | 'published' | 'unavailable';
export type I18nText = LocalizedText;

export const CALC_CONFIDENCE_LABELS: Record<CalcConfidence, I18nText> = {
  EXACT: { ko: '정확값', en: 'Exact' },
  ESTIMATED: { ko: '추정값', en: 'Estimated' },
  PARTIAL: { ko: '제한적 계산', en: 'Partial' },
  UNVERIFIED: { ko: '자료 미검증', en: 'Unverified' },
  UNAVAILABLE: { ko: '계산 불가', en: 'Unavailable' },
};

export const CALC_CONFIDENCE_DESCRIPTIONS: Record<CalcConfidence, I18nText> = {
  EXACT: { ko: '검증된 규칙과 명시된 가정으로 전체 확률을 계산했습니다.', en: 'Computed the full probabilities using verified rules and stated assumptions.' },
  ESTIMATED: { ko: '가상 세션 표본으로 추정했습니다. 표본 수와 신뢰구간을 함께 확인하세요.', en: 'Estimated from simulated sessions. See the sample size and confidence interval.' },
  PARTIAL: { ko: '일부 가정, 절단 또는 추가 근사가 포함된 계산입니다.', en: 'The calculation uses simplifying assumptions, truncation, or additional approximation.' },
  UNVERIFIED: { ko: '자료가 검증되지 않았거나 출처가 일치하지 않습니다.', en: 'The data is unverified or sources disagree.' },
  UNAVAILABLE: { ko: '이 지표를 계산할 자료가 부족합니다.', en: 'There is insufficient data to calculate this metric.' },
};

export type RegistryStatus = 'VERIFIED' | 'PARTIALLY_VERIFIED' | 'SOURCE_CONFLICT' | 'INSUFFICIENT_DATA' | 'NOT_IMPLEMENTED';

export interface CalcConfidenceInput {
  method: CalcMethod;
  data: DataConfidence;
  registryStatus?: RegistryStatus;
  /** A published RTP supports the per-round mean only. Distribution-dependent metrics are the default. */
  metric?: 'mean' | 'distribution';
  approximations?: (string | I18nText)[];
}

export interface CalcConfidenceResult {
  level: CalcConfidence;
  reasons: I18nText[];
}

/**
 * Unverified data and source conflicts take precedence over the method and any approximations.
 * Missing calculations and RTP-only distribution metrics are unavailable. With enough data,
 * additional approximations take precedence over the distinction between exact and Monte Carlo.
 */
export function calcConfidence(input: CalcConfidenceInput): CalcConfidenceResult {
  const { method, data, registryStatus, metric, approximations = [] } = input;
  const result = (level: CalcConfidence, extra: I18nText[] = []): CalcConfidenceResult => ({
    level,
    reasons: [CALC_CONFIDENCE_DESCRIPTIONS[level], ...extra],
  });
  const limits = approximations.map((reason) => typeof reason === 'string' ? { ko: reason, en: reason } : reason);
  if (data === 'unverified' || registryStatus === 'SOURCE_CONFLICT') {
    return result('UNVERIFIED', [
      ...(method === 'exact' ? [{ ko: '입력 자료를 가정한 정확값입니다.', en: 'Exact conditional on the assumed input data.' }] : []),
      ...limits,
    ]);
  }
  if (method === 'unavailable' || (data === 'rtp-only' && metric !== 'mean')) {
    return result('UNAVAILABLE', data === 'rtp-only'
      ? [{ ko: '공개 RTP로는 회차당 평균만 알 수 있습니다.', en: 'Published RTP only supports the per-round mean.' }]
      : []);
  }
  if (data === 'rtp-only') {
    return result('PARTIAL', [{ ko: '공개 RTP에 근거한 회차당 평균입니다.', en: 'Per-round mean implied by the published RTP.' }, ...limits]);
  }
  if (limits.length) return result('PARTIAL', limits);
  return result(method === 'monte-carlo' ? 'ESTIMATED' : 'EXACT');
}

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
