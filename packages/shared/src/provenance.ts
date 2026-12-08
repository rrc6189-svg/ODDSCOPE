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
export type CalcMethod = 'exact' | 'monte-carlo' | 'mixed' | 'published' | 'unavailable';
export type ExactCalcMethod = 'enumeration' | 'dp' | 'convolution';
export type VerificationSource = 'official' | 'secondary' | 'assumed' | 'not-applicable';
export type I18nText = LocalizedText;

export const CALC_CONFIDENCE_LABELS: Record<CalcConfidence, I18nText> = {
  EXACT: { ko: '정확값', en: 'Exact' },
  ESTIMATED: { ko: '추정값', en: 'Estimated' },
  PARTIAL: { ko: '제한적 계산', en: 'Partial' },
  UNVERIFIED: { ko: '자료 미검증', en: 'Unverified' },
  UNAVAILABLE: { ko: '계산 불가', en: 'Unavailable' },
};

export const CALC_CONFIDENCE_DESCRIPTIONS: Record<CalcConfidence, I18nText> = {
  EXACT: { ko: '검증된 입력 자료로 전체 확률을 정확히 계산했습니다.', en: 'Computed the full probabilities from verified inputs.' },
  ESTIMATED: { ko: '가상 세션 표본으로 추정했습니다. 표본 수와 신뢰구간을 함께 확인하세요.', en: 'Estimated from simulated sessions. See the sample size and confidence interval.' },
  PARTIAL: { ko: '일부 가정, 절단 또는 추가 근사가 포함된 계산입니다.', en: 'The calculation uses simplifying assumptions, truncation, or additional approximation.' },
  UNVERIFIED: { ko: '자료가 검증되지 않았거나 출처가 일치하지 않습니다.', en: 'The data is unverified or sources disagree.' },
  UNAVAILABLE: { ko: '이 지표를 계산할 자료가 부족합니다.', en: 'There is insufficient data to calculate this metric.' },
};

export type RegistryStatus = 'VERIFIED' | 'PARTIALLY_VERIFIED' | 'SOURCE_CONFLICT' | 'INSUFFICIENT_DATA' | 'NOT_IMPLEMENTED';

export interface ModelVerification {
  registryId: string | null;
  payouts: VerificationSource;
  fees: VerificationSource;
  deckCount: VerificationSource;
  distribution: VerificationSource;
  assumptions?: I18nText[];
}

export interface CalcConfidenceInput {
  method: CalcMethod;
  exactMethod?: ExactCalcMethod;
  data: DataConfidence;
  registryStatus?: RegistryStatus;
  /** Undefined for self-contained mathematical examples, null for an unlinked game model. */
  verification?: ModelVerification | null;
  /** A published RTP supports the per-round mean only. Distribution-dependent metrics are the default. */
  metric?: 'mean' | 'distribution';
  approximations?: (string | I18nText)[];
}

export interface CalcConfidenceResult {
  level: CalcConfidence;
  reasons: I18nText[];
  method: CalcMethod;
  methodLabel: I18nText;
  dataLabel: I18nText;
}

const METHOD_LABELS: Record<Exclude<CalcMethod, 'exact'> | ExactCalcMethod, I18nText> = {
  enumeration: { ko: '정확 열거', en: 'Exact enumeration' },
  dp: { ko: '정확 DP', en: 'Exact DP' },
  convolution: { ko: '정확 합성곱', en: 'Exact convolution' },
  'monte-carlo': { ko: '몬테카를로', en: 'Monte Carlo' },
  mixed: { ko: '정확 합성곱·몬테카를로 혼합', en: 'Mixed exact convolution and Monte Carlo' },
  published: { ko: '공개 수치', en: 'Published value' },
  unavailable: { ko: '계산 불가', en: 'Unavailable' },
};

/**
 * Unverified data and source conflicts take precedence over the method and any approximations.
 * Missing calculations and RTP-only distribution metrics are unavailable. With enough data,
 * additional approximations take precedence over the distinction between exact and Monte Carlo.
 */
export function calcConfidence(input: CalcConfidenceInput): CalcConfidenceResult {
  const { method, exactMethod, data, registryStatus, verification, metric, approximations = [] } = input;
  const assumptions = verification?.assumptions ?? [];
  const weakEvidence = verification !== undefined && (
    !verification?.registryId || verification.payouts === 'secondary' || verification.payouts === 'assumed' ||
    verification.fees === 'secondary' || verification.fees === 'assumed' || verification.distribution === 'secondary' ||
    (registryStatus !== 'VERIFIED' && registryStatus !== 'PARTIALLY_VERIFIED')
  );
  const unverified = data === 'unverified' || registryStatus === 'SOURCE_CONFLICT' || (data !== 'rtp-only' && weakEvidence);
  const partial = registryStatus === 'PARTIALLY_VERIFIED' || assumptions.length > 0;
  const dataLabel = registryStatus === 'SOURCE_CONFLICT' ? { ko: '출처 불일치', en: 'Conflicting sources' }
    : data === 'rtp-only' ? { ko: '공개 RTP만 확인', en: 'Published RTP only' }
    : unverified ? { ko: '보조 출처 또는 미확인', en: 'Secondary sources or unverified inputs' }
    : partial ? { ko: '일부 가정', en: 'Some inputs assumed' }
    : { ko: '공식 확인', en: 'Officially verified' };
  const result = (level: CalcConfidence, extra: I18nText[] = []): CalcConfidenceResult => ({
    level,
    reasons: [CALC_CONFIDENCE_DESCRIPTIONS[level], ...extra],
    method,
    methodLabel: METHOD_LABELS[method === 'exact' ? exactMethod ?? 'enumeration' : method],
    dataLabel,
  });
  const limits = approximations.map((reason) => typeof reason === 'string' ? { ko: reason, en: reason } : reason);
  if (unverified && method !== 'unavailable') {
    return result('UNVERIFIED', [
      ...(method === 'exact' ? [weakEvidence && registryStatus !== 'SOURCE_CONFLICT'
        ? { ko: '보조 출처 수치 하의 정확값', en: 'Exact under secondary-source inputs' }
        : { ko: '입력 자료를 가정한 정확값입니다.', en: 'Exact conditional on the assumed input data.' }] : []),
      ...assumptions,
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
  if (partial || limits.length || method === 'mixed') return result('PARTIAL', [...assumptions, ...limits]);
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
