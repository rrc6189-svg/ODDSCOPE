import { defineSession, exactSession, simulate } from '@oddscope/simulation';
import { describe, expect, it } from 'vitest';
import { GLOSSARY, KNOWLEDGE, METRIC_DEFINITIONS, TERMINATION_GROUPS, riskMetricValues, riskStory, type ExactValues } from '../src';
import { TERMINATION_REASONS } from '@oddscope/shared';

const cfg = defineSession({
  strategy: { id: 'martingale' },
  stop: { targetProfit: 5_000, stopLoss: 20_000, maxRounds: 40, maxLosingStreak: null, maxWinningStreak: null, time: null },
});
const s = simulate({ config: cfg, sessions: 8_000, seed: 3 });
const dp = exactSession(cfg);
const exact: ExactValues = { expectedProfit: dp.expectedProfit, expectedWagered: dp.expectedWagered, pProfitNegative: dp.pProfitNegative, reasonProbabilities: dp.reasonProbabilities as Record<string, number> };

describe('risk metric catalogue', () => {
  it('every metric has definition, formula, unit, scope, method and limits', () => {
    for (const m of METRIC_DEFINITIONS) {
      for (const f of [m.name, m.definition, m.formula, m.unit, m.method, m.limits]) expect(f.length, m.id).toBeGreaterThan(0);
      expect(['round', 'session']).toContain(m.scope);
    }
    // round-level vs session-level are both present and distinct
    expect(METRIC_DEFINITIONS.filter((m) => m.scope === 'round').map((m) => m.id)).toEqual(['house-edge', 'ev-round']);
  });

  it('values come from the summary; estimates carry n and a CI', () => {
    const v = riskMetricValues(s);
    const by = (id: string) => v.find((x) => x.id === id)!;
    expect(by('expected-profit').value).toBe(s.profit.mean);
    expect(by('expected-profit').lower).toBe(s.profit.lower);
    expect(by('expected-profit').n).toBe(8_000);
    expect(by('var05').value).toBe(Math.max(0, -s.profit.quantiles.p05));
    expect(by('cvar05').value).toBe(s.profit.tail.cvar);
    expect(by('p-stop-loss').value).toBe(s.reasons.STOP_LOSS.p);
    const pb = by('p-bankrupt');
    expect(pb.value).toBeCloseTo((s.reasons.BANKRUPT.k + s.reasons.INSUFFICIENT_FUNDS.k) / 8_000, 12);
    expect(pb.lower!).toBeLessThanOrEqual(pb.value);
    expect(pb.upper!).toBeGreaterThanOrEqual(pb.value);
    // the three outcome groups plus survival are consistent: survival = 1 − unable
    expect(by('p-survival').value).toBeCloseTo(1 - s.probabilities.unableToContinue.p, 12);
  });

  it('exact DP values override the estimates and are labelled exact', () => {
    const v = riskMetricValues(s, exact);
    const ep = v.find((x) => x.id === 'expected-profit')!;
    expect(ep.basis).toBe('exact');
    expect(ep.value).toBe(dp.expectedProfit);
    expect(ep.lower).toBeNull();
    const lpw = v.find((x) => x.id === 'loss-per-wagered')!;
    expect(lpw.value).toBeCloseTo(-dp.expectedProfit / dp.expectedWagered, 12);
    // MC estimate is consistent with the exact value
    expect(Math.abs(s.profit.mean - dp.expectedProfit)).toBeLessThan(4.5 * s.profit.se);
  });

  it('termination groups cover every reason exactly once', () => {
    const all = TERMINATION_GROUPS.flatMap((g) => g.reasons).sort();
    expect(all).toEqual([...TERMINATION_REASONS].sort());
  });
});

describe('plain-language risk story', () => {
  const story = riskStory({ summary: s, exact: null, unit: '원', baseUnit: 1_000 });
  const exactStory = riskStory({ summary: s, exact, unit: '원', baseUnit: 1_000 });
  const text = (st: typeof story) => [st.headline, ...st.keyRisks.map((x) => x.text), ...st.explanations.map((x) => x.text)].join(' ');

  it('covers the six required explanations', () => {
    const ids = story.explanations.map((x) => x.id);
    for (const id of ['meaning', 'mean-vs-individual', 'why-large-loss', 'small-sample', 'long-run', 'not-prediction']) expect(ids).toContain(id);
  });

  it('numbers in the text are the engine numbers', () => {
    const t = text(story);
    expect(t).toContain(Math.round(-s.profit.mean).toLocaleString('ko-KR'));
    expect(t).toContain(Math.round(-s.profit.quantiles.p05).toLocaleString('ko-KR'));
    expect(t).toContain(s.meta.sessions.toLocaleString('ko-KR'));
    expect(text(exactStory)).toContain(Math.round(-dp.expectedProfit).toLocaleString('ko-KR'));
    expect(exactStory.headline).toContain('정확 계산');
  });

  it('never recommends a stake, strategy or target and never promises profit', () => {
    const banned = /(추천|권장|최적 베팅|필승|수익 보장|확실히 이|무조건 이|이렇게 하면 이)/;
    expect(text(story)).not.toMatch(banned);
    expect(text(exactStory)).not.toMatch(banned);
  });

  it('a no-play configuration gives a zero-loss headline', () => {
    const np = simulate({ config: defineSession({ strategy: { id: 'no-play' } }), sessions: 100, seed: 1 });
    expect(riskStory({ summary: np, exact: null, unit: '원', baseUnit: 1_000 }).headline).toMatch(/평균 손익은 0원/);
  });
});

describe('learning content (STEP 5-4)', () => {
  it('has the required articles and glossary links', () => {
    const ids = KNOWLEDGE.map((a) => a.id);
    for (const id of ['win-rate-vs-ev', 'high-win-rate', 'rtp', 'variance', 'survivorship-bias', 'selection-bias', 'tail-risk', 'confidence-interval', 'simulation-limits', 'sampling-without-replacement']) {
      expect(ids).toContain(id);
    }
    const terms = GLOSSARY.map((g) => g.id);
    for (const id of ['var', 'survivorship-bias', 'selection-bias', 'without-replacement', 'regression-to-mean', 'tail-risk']) expect(terms).toContain(id);
  });
});

describe('PHASE 2 saved data compatibility (IndexedDB schema v1 unchanged)', () => {
  it('a JSON round-tripped PHASE 2 summary and exact digest feed the PHASE 3 views', () => {
    // SavedRun.summary / ExactDigest shapes are unchanged in PHASE 3; an export file round-trips through JSON.
    const saved = JSON.parse(
      JSON.stringify({
        summary: s,
        exact: { expectedProfit: dp.expectedProfit, expectedWagered: dp.expectedWagered, expectedRounds: dp.expectedRounds, pProfitPositive: dp.pProfitPositive, pProfitNegative: dp.pProfitNegative, reasonProbabilities: dp.reasonProbabilities, maxLiveStates: dp.maxLiveStates, elapsedMs: 1 },
      }),
    ) as { summary: typeof s; exact: ExactValues };
    const story = riskStory({ summary: saved.summary, exact: saved.exact, unit: '원', baseUnit: cfg.baseUnit });
    expect(story.headline.length).toBeGreaterThan(0);
    expect(story.keyRisks.length).toBeGreaterThan(0);
    const a = riskMetricValues(saved.summary, saved.exact);
    const b = riskMetricValues(s, exact);
    expect(a.map((x) => x.id)).toEqual(b.map((x) => x.id));
    for (let i = 0; i < a.length; i++) if (Number.isFinite(b[i]!.value)) expect(a[i]!.value, a[i]!.id).toBeCloseTo(b[i]!.value as number, 9);
  });
});
