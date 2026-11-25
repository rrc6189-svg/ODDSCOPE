/**
 * Property-based tests over random valid configurations.
 */
import fc from 'fast-check';
import { sessionRng } from '@oddscope/core';
import { compileSession, exactSession, simulate } from '@oddscope/simulation';
import { describe, expect, it } from 'vitest';
import { checkSessionInvariants, sessionConfigArb } from '../src';

describe('session invariants hold for arbitrary configurations', () => {
  it('money, limits, floor, accounting and termination-reason consistency (≈ 1,500 sessions)', () => {
    fc.assert(
      fc.property(sessionConfigArb, fc.integer(), (cfg, seed) => {
        const c = compileSession(cfg);
        for (let i = 0; i < 5; i++) {
          const { violations } = checkSessionInvariants(c, sessionRng(seed, i));
          expect(violations).toEqual([]);
        }
      }),
      { numRuns: 300 },
    );
  });

  it('identical seeds reproduce identical sessions for arbitrary configurations', () => {
    fc.assert(
      fc.property(sessionConfigArb, fc.integer(), (cfg, seed) => {
        const a = simulate({ config: cfg, sessions: 20, seed, collect: { bandSessions: 5, samplePaths: 2 } });
        const b = simulate({ config: cfg, sessions: 20, seed, collect: { bandSessions: 5, samplePaths: 2 } });
        expect(a).toEqual(b);
      }),
      { numRuns: 60 },
    );
  });
});

describe('expected-profit identity for arbitrary configurations', () => {
  it('exact (DP): E[profit] = E[Σ_t E[profit_t | stake_t]] for every strategy, bet mix and rounding', () => {
    const small = sessionConfigArb.filter((c) => c.stop.maxRounds <= 12 && c.initialBankroll <= 60 * c.baseUnit);
    fc.assert(
      fc.property(small, (cfg) => {
        let dp;
        try {
          dp = exactSession(cfg, { maxStates: 50_000 });
        } catch (e) {
          if ((e as Error).name === 'DPStateLimitError') return; // too large for exact DP — skip
          throw e;
        }
        expect(dp.totalMass).toBeCloseTo(1, 9);
        const scale = Math.max(1, Math.abs(dp.expectedProfit), dp.expectedWagered);
        expect(Math.abs(dp.expectedProfit - dp.expectedProfitViaRoundExpectations)).toBeLessThan(1e-9 * scale);
      }),
      { numRuns: 150 },
    );
  });

  it('Monte Carlo: residual mean is statistically zero (|z| ≤ 4.5) for random configurations', () => {
    fc.assert(
      fc.property(sessionConfigArb, fc.integer(), (cfg, seed) => {
        const s = simulate({ config: cfg, sessions: 1500, seed, collect: { bandSessions: 0, samplePaths: 0 } });
        expect(Math.abs(s.invariant.z)).toBeLessThanOrEqual(4.5);
      }),
      { numRuns: 40 },
    );
  });
});
