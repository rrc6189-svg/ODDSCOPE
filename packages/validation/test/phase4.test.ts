import { riskMetricValues, TERMINATION_RISK_METRICS } from '@oddscope/content';
import { lowerTailRisk, ScriptedUniform } from '@oddscope/core';
import type { RoundModel } from '@oddscope/games';
import { calcConfidence, minutesForRounds, MoneyError, roundsForTime } from '@oddscope/shared';
import { compileSession, ConfigError, defineSession, exactDistributionMetrics, exactSession, runSession, sensitivityPoint, simulate, type SessionConfig } from '@oddscope/simulation';
import { getStrategyDefinition, sequenceWarnings, SEQUENCE_DEFAULTS } from '@oddscope/strategies';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

const stop = (overrides: Partial<SessionConfig['stop']>) => ({ ...defineSession().stop, ...overrides });
const verified = 'exact-computed' as const;
const rng = new ScriptedUniform([0.1]);

describe('calculation confidence', () => {
  it('distinguishes exact calculation from Monte Carlo', () => {
    expect(calcConfidence({ method: 'exact', data: verified }).level).toBe('EXACT');
    expect(calcConfidence({ method: 'monte-carlo', data: 'published-verified' }).level).toBe('ESTIMATED');
  });

  it('labels truncation and reservoir sampling as partial', () => {
    for (const method of ['exact', 'monte-carlo'] as const) {
      const result = calcConfidence({ method, data: verified, approximations: ['limited sample'] });
      expect(result.level).toBe('PARTIAL');
      expect(result.reasons.at(-1)).toEqual({ ko: 'limited sample', en: 'limited sample' });
    }
  });

  it('prioritizes unverified data and source conflict over method and approximation', () => {
    for (const input of [{ data: 'unverified' }, { data: verified, registryStatus: 'SOURCE_CONFLICT' }] as const) {
      const result = calcConfidence({ method: 'exact', approximations: ['truncation'], ...input });
      expect(result.level).toBe('UNVERIFIED');
      expect(result.reasons.some((r) => r.en.includes('assumed input data'))).toBe(true);
      expect(calcConfidence({ method: 'monte-carlo', ...input }).level).toBe('UNVERIFIED');
    }
  });

  it('limits RTP-only inputs to the per-round mean and rejects session analysis', () => {
    expect(calcConfidence({ method: 'published', data: 'rtp-only', metric: 'mean' }).level).toBe('PARTIAL');
    expect(calcConfidence({ method: 'exact', data: 'rtp-only' }).level).toBe('UNAVAILABLE');
    expect(calcConfidence({ method: 'unavailable', data: verified }).level).toBe('UNAVAILABLE');
    const model = { ...defineSession().model, confidence: 'rtp-only' as const };
    expect(() => compileSession(defineSession({ model }))).toThrow(/공개 RTP만으로/);
  });
});

describe('risk metrics', () => {
  it('uses DP quantiles, CVaR and loss probability ahead of the Monte Carlo summary', () => {
    const config = defineSession({ stop: stop({ maxRounds: 3 }) });
    const s = simulate({ config, sessions: 30, seed: 1 });
    const ex = exactSession(config);
    const metrics = exactDistributionMetrics(ex.finalDistribution, config.initialBankroll);
    const rows = riskMetricValues(s, { ...ex, metrics });
    for (const [id, value] of [['q01', metrics.q01], ['q05', metrics.q05], ['q50', metrics.q50], ['cvar05', metrics.cvar05], ['p-loss', metrics.pLoss]] as const) {
      expect(rows.find((v) => v.id === id)).toMatchObject({ value, basis: 'exact', n: null });
    }
  });

  it('reads a reservoir median with its own sample size and preserves full-run MDD maximum', () => {
    const config = defineSession({ stop: stop({ maxRounds: 3 }) });
    const s = simulate({ config, sessions: 40, seed: 1, collect: { memoryLimitSessions: 10 } });
    const rows = riskMetricValues(s);
    expect(rows.find((v) => v.id === 'q50')).toMatchObject({ value: s.profit.quantiles.p50, reservoir: true, n: 10 });
    expect(s.maxDrawdown.max).toBeGreaterThanOrEqual(s.maxDrawdown.mean);
    expect(s.maxDrawdown.median).toBeNaN();
  });

  it('reports MDD quantiles and the longest losing streak distribution from retained sessions', () => {
    const config = defineSession({ betId: 'player', stop: stop({ maxRounds: 5 }) });
    const s = simulate({ config, sessions: 80, seed: 1 });
    expect(s.maxDrawdown.median).toBeLessThanOrEqual(s.maxDrawdown.p95);
    expect(s.maxDrawdown.p95).toBeLessThanOrEqual(s.maxDrawdown.max!);
    expect(s.distributions.losingStreak?.count.reduce((a, b) => a + b, 0)).toBe(80);
  });

  it('shares the definition of funds exhaustion with sensitivity, excluding stop-loss and table limit', () => {
    const config = defineSession({ stop: stop({ maxRounds: 4, stopLoss: 2_000 }) });
    const s = simulate({ config, sessions: 40, seed: 1 });
    const exact = exactSession(config);
    const dp = sensitivityPoint(config);
    const mc = sensitivityPoint(config, { maxStates: 0, sessions: 40, seed: s.meta.seed });
    const dpRows = riskMetricValues(s, exact);
    const mcRows = riskMetricValues(s);
    expect(TERMINATION_RISK_METRICS.fundsExhausted.reasons).toEqual(['BANKRUPT', 'INSUFFICIENT_FUNDS']);
    expect(dp.pStop).toBeGreaterThan(0);
    expect(dp.pRuin).toBe(dpRows.find((v) => v.id === 'p-bankrupt')!.value);
    expect(dp.pStop).toBe(dpRows.find((v) => v.id === 'p-stop-loss')!.value);
    expect(mc.method).toBe('monte-carlo');
    expect(mc.pRuin).toBe(mcRows.find((v) => v.id === 'p-bankrupt')!.value);
    expect(mc.pStop).toBe(mcRows.find((v) => v.id === 'p-stop-loss')!.value);
  });

  it('weights only the needed boundary mass for both empirical and DP CVaR', () => {
    const sample = [-100, ...Array<number>(39).fill(-10), ...Array<number>(10).fill(0)];
    expect(lowerTailRisk(sample).cvar).toBe(-46);
    expect(exactDistributionMetrics(new Map([[0, 0.02], [90, 0.78], [100, 0.2]]), 100).cvar05).toBeCloseTo(-46, 12);
  });
});

describe('custom strategy and session validation', () => {
  const env = { baseUnit: 1, bet: { pWin: 0.5, pLoss: 0.5, pPush: 0, winPayout: 1, isBinary: true } };
  const mainStake = 1_000_000_000_000;
  const base = defineSession();
  const fixedPayout = (num: number): RoundModel => ({
    ...base.model,
    outcomes: [{ id: 'fixed', label: base.model.name, probability: 1 }],
    bets: [{ id: base.betId, name: base.model.name, payouts: { fixed: { num, den: 1 } }, rounding: 'floor' }],
  });

  it('bounds every configured sequence stake at creation, including composite children', () => {
    const sequence = getStrategyDefinition('sequence');
    expect(() => sequence.create({ units: [1, 2] }, { ...env, baseUnit: mainStake })).toThrow(/배수 × 기본 단위/);
    expect(() => sequence.create({ units: [1_000_000] }, { ...env, baseUnit: mainStake })).toThrow(MoneyError);
    expect(() => sequence.create({ units: [1_000_000] }, { ...env, baseUnit: 1_000_000 })).not.toThrow();
    expect(() => compileSession(defineSession({
      baseUnit: mainStake,
      strategy: { id: 'composite', params: { phases: [{ strategy: { id: 'sequence' } }] } },
    }))).toThrow(/배수 × 기본 단위/);
  });

  it('warns when a reset/stay sequence cannot complete and runs only to the session limit', () => {
    const params = { ...SEQUENCE_DEFAULTS, onWin: 'reset', onLoss: 'stay', onComplete: 'stop' } as const;
    expect(sequenceWarnings(params)).toHaveLength(1);
    expect(sequenceWarnings(SEQUENCE_DEFAULTS)).toEqual([]);
    const config = defineSession({ strategy: { id: 'sequence', params }, stop: stop({ maxRounds: 4 }) });
    const c = compileSession(config);
    expect(c.warnings.join(' ')).toContain('이 수열은 스스로 끝나지 않으며');
    expect(runSession(c, rng)).toMatchObject({ reason: 'MAX_ROUNDS', rounds: 4 });
  });

  it.each([1.5, Infinity, NaN, 0, -1])('rejects non-positive or non-integer streak limits (%s)', (limit) => {
    expect(() => compileSession(defineSession({ stop: stop({ maxWinningStreak: limit }) }))).toThrow(/연승 제한/);
    expect(() => compileSession(defineSession({ stop: stop({ maxLosingStreak: limit }) }))).toThrow(/연패 제한/);
  });

  it('checks finite time inputs and the converted bounds in both directions', () => {
    expect(roundsForTime({ roundsPerHour: 70, maxMinutes: 30.5 })).toBe(35);
    expect(minutesForRounds(35, 70)).toBe(30);
    for (const v of [NaN, Infinity, -1, Number.MAX_VALUE]) {
      expect(() => roundsForTime({ roundsPerHour: 60, maxMinutes: v })).toThrow(RangeError);
      expect(() => minutesForRounds(1, v)).toThrow(RangeError);
    }
    expect(() => roundsForTime({ roundsPerHour: 60, maxMinutes: 100_001 })).toThrow(RangeError);
    expect(() => minutesForRounds(1, Number.MIN_VALUE)).toThrow(RangeError);
    expect(() => minutesForRounds(1.5, 60)).toThrow(RangeError);
  });

  it.each([null, [], '3', { afterRounds: '3' }, { afterRounds: 0 }, { lossStreakAtLeast: 100_001 },
    { profitAtLeast: Infinity }, { profitAtMost: -1e12 - 1 }, { profitsAtLeast: 1 }])('rejects invalid composite switch conditions (%j)', (switchWhen) => {
    expect(() => getStrategyDefinition('composite').create({
      phases: [{ strategy: { id: 'flat' }, switchWhen }, { strategy: { id: 'flat' } }],
    }, env)).toThrow(/전환 조건|정수/);
  });

  it('warns about unreachable phases from missing conditions, impossible thresholds and the effective time limit', () => {
    const phases = [{ strategy: { id: 'flat' }, switchWhen: { afterRounds: 4, profitAtMost: -100_001 } }, { strategy: { id: 'flat' } }, { strategy: { id: 'flat' } }];
    const timed = compileSession(defineSession({
      strategy: { id: 'composite', params: { phases } },
      stop: stop({ time: { roundsPerHour: 60, maxMinutes: 4 } }),
    }));
    expect(timed.warnings).toEqual([expect.stringContaining('2단계'), expect.stringContaining('3단계')]);
    const normal = compileSession(defineSession({ strategy: { id: 'composite', params: { phases } } }));
    expect(normal.warnings).toEqual([expect.stringContaining('3단계')]);
  });

  it('stops before an unsafe bankroll can enter either the MC or DP state', () => {
    const c = compileSession(defineSession({ model: fixedPayout(9007), initialBankroll: mainStake, baseUnit: mainStake }));
    expect(() => runSession(c, rng)).toThrow(MoneyError);
    expect(() => exactSession(c)).toThrow(MoneyError);
  });

  it('detects unsafe sums of side stakes and same-outcome side profits', () => {
    const wager = (stake: number) => ({ betId: base.betId, stake });
    const large = 5_000_000_000_000_000;
    // A single side stake above the money limit is now rejected by the first-stage config validation (earlier than compile-time MoneyError).
    expect(() => compileSession(defineSession({ model: fixedPayout(0), sideWagers: [wager(large), wager(large)] }))).toThrow(ConfigError);
    expect(() => compileSession(defineSession({ model: fixedPayout(0), sideWagers: [wager(large), wager(large)] }))).toThrow(/금액 상한/);
    // Each settlement above the money limit is also rejected at the first validation stage.
    expect(() => compileSession(defineSession({ model: fixedPayout(5_000), sideWagers: [wager(mainStake), wager(mainStake)] }))).toThrow(ConfigError);
    // Individually valid side wagers whose same-outcome total leaves the safe-integer range still raise MoneyError at compile time.
    expect(() => compileSession(defineSession({ model: fixedPayout(1), sideWagers: Array.from({ length: 9_008 }, () => wager(mainStake)) }))).toThrow(MoneyError);
  });

  it('returns a safe wager total or raises MoneyError for arbitrary large stakes and session lengths', () => {
    fc.assert(fc.property(
      fc.integer({ min: 800, max: 1000 }),
      fc.integer({ min: 8_000, max: 12_000 }),
      (units, rounds) => {
        const stake = units * 1_000_000_000;
        const config = defineSession({
          model: fixedPayout(0), initialBankroll: mainStake, baseUnit: stake,
          stop: stop({ maxRounds: rounds }), table: { ...base.table, maxBet: stake },
        });
        const run = () => runSession(compileSession(config), rng);
        const total = BigInt(stake) * BigInt(rounds);
        if (total > BigInt(Number.MAX_SAFE_INTEGER)) expect(run).toThrow(MoneyError);
        else expect(run()).toMatchObject({ wagered: Number(total), finalBankroll: mainStake, reason: 'MAX_ROUNDS' });
      },
    ), { numRuns: 35 });
  });
});
