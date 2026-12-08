import { Rational } from '@oddscope/core';
import { analyzeSideBet, buildModel, validateRoundModel } from '@oddscope/games';
import { describe, expect, it } from 'vitest';

const pairSpec = { game: 'baccarat-player-banker-pair' } as const;
const study = { mainBetId: 'banker', sideBetId: 'player-pair' };

describe('verified side bets', () => {
  it.each([
    [pairSpec, 'banker', 'player-pair', 6_448n, 86_320n, 11],
    [pairSpec, 'banker', 'banker-pair', 6_448n, 86_320n, 11],
    [{ game: 'baccarat', options: { variant: 'no-commission', superSix: true } } as const, 'banker', 'super-six', 269_232_304_455_680n, 4_998_398_275_503_360n, 15],
    [{ game: 'dragon-tiger', variant: 'evolution' } as const, 'dragon', 'suited-tie', 7n, 415n, 50],
  ] as const)('%s · %s / %s normalizes and matches the exact hit and EV formulas', (spec, mainBetId, sideBetId, hits, total, payout) => {
    const model = buildModel(spec);
    expect(validateRoundModel(model).ok).toBe(true);
    expect(model.outcomes.reduce((sum, o) => sum.add(o.exact!), Rational.ZERO)).toEqual(Rational.ONE);
    const a = analyzeSideBet(model, { mainBetId, sideBetId, rounds: [] });
    if (!a.available) throw new Error('missing exact side bet');
    const p = new Rational(hits, total);
    const ev = p.mul(new Rational(payout + 1)).sub(Rational.ONE);
    expect(a.confidence).toMatchObject({ level: 'PARTIAL', method: 'exact' });
    expect(a.side.pHitExact).toBe(p.toString());
    expect(a.side.evExact).toBe(ev.mul(new Rational(a.stake)).toString());
    expect(a.side.houseEdge).toBe(ev.neg().toNumber());
    expect(a.side.highestPayout!.oneIn).toBeCloseTo(1 / p.toNumber());
  });

  it('uses the same hand for covariance and rounds each stake before combining', () => {
    const model = buildModel({ game: 'dragon-tiger', variant: 'evolution' });
    const a = analyzeSideBet(model, { mainBetId: 'dragon', sideBetId: 'suited-tie', stake: 11, rounds: [] });
    if (!a.available || !a.comparison.available) throw new Error('missing joint results');
    const tie = new Rational(31, 415);
    const suited = new Rational(7, 415);
    // On a suited tie the Dragon leg loses 6 units (floor). The main wins and loses symmetrically off ties.
    const covariance = new Rational(-6 * 51 * 11).mul(suited).mul(Rational.ONE.sub(tie));
    const c = a.comparison;
    expect(c.covarianceExact).toBe(covariance.toString());
    expect(c.combined.variance).toBeCloseTo(c.main.variance + a.side.variance + 2 * c.covariance, 9);
    expect(c.correlation).toBeCloseTo(c.covariance / (c.main.sd * a.side.sd), 12);
    expect(c.main.worstProfit).toBe(-11);
    expect(c.combined.worstProfit).toBe(-22);
  });

  it('reports unavailable covariance when a main leg is absent and rejects IID convolution for finite shoes', () => {
    const finite = buildModel({ ...pairSpec, shoe: {} });
    const result = analyzeSideBet(finite, { ...study, mainBetId: 'absent', rounds: [10] });
    if (!result.available) throw new Error('missing stand-alone side result');
    expect(result.comparison.confidence.level).toBe('UNAVAILABLE');
    expect(result.cumulative).toMatchObject({ available: false, confidence: { level: 'UNAVAILABLE' } });
    expect(analyzeSideBet(finite, { ...study, sideBetId: 'perfect-pairs', rounds: [] })).toMatchObject({
      available: false, confidence: { level: 'UNAVAILABLE' },
    });
  });

  it('normalizes exact convolution, then uses seeded Monte Carlo at its work limit', () => {
    const model = buildModel(pairSpec);
    const exact = analyzeSideBet(model, { ...study, rounds: [10, 100] });
    const mc = analyzeSideBet(model, { ...study, rounds: [10], maxConvolutionOps: 0, seed: 31 });
    if (!exact.available || !mc.available || !exact.cumulative.available || !mc.cumulative.available) throw new Error('missing horizons');
    const n10 = exact.cumulative.horizons[0]!;
    const n100 = exact.cumulative.horizons[1]!;
    const estimate = mc.cumulative.horizons[0]!;
    if (n10.method !== 'exact' || n100.method !== 'exact' || estimate.method !== 'monte-carlo') throw new Error('unexpected methods');
    expect(n100.distribution.reduce((sum, o) => sum + BigInt(o.weight), 0n)).toBe(BigInt(n100.denominator));
    const miss = Rational.ONE.sub(new Rational(31, 415));
    const pLoss = new Rational(miss.num ** 10n, miss.den ** 10n);
    expect(n10.pLossExact).toBe(pLoss.toString());
    expect(estimate.confidence).toMatchObject({ level: 'PARTIAL', method: 'monte-carlo' });
    expect(estimate.pLoss.lower).toBeLessThan(pLoss.toNumber());
    expect(estimate.pLoss.upper).toBeGreaterThan(pLoss.toNumber());
    expect(estimate.quantiles.every((q) => q.lower <= q.value && q.value <= q.upper)).toBe(true);
  });
});
