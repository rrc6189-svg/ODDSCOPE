import { ScriptedUniform } from '@oddscope/core';
import { createShoeRules, ShuffledShoe } from '@oddscope/games';
import { describe, expect, it } from 'vitest';
import { exactReducedBaccarat, exactReducedDragonTiger } from '../src/shoeChecks';

describe('finite-shoe exact permutation verification', () => {
  it('agrees with the arbitrary-composition baccarat enumerator and asserts the exact cut bias', () => {
    const r = exactReducedBaccarat();
    expect(r.n).toBe(34_650n);
    expect(r.nWithCut).toBe(25_830n);
    expect(r.rows.every((x) => x.round1.equals(x.fresh) && x.round2.equals(x.round1))).toBe(true);
    expect(r.rows.map((x) => String(x.cutDifference))).toEqual(['31/18942', '13/56826', '53/28413', '-106/28413']);
  });

  it('keeps every ordered Dragon Tiger result exchangeable, including rank-only and suited ties', () => {
    const r = exactReducedDragonTiger();
    expect(r.n).toBe(12n);
    expect(r.rows.every((x) => x.first.equals(x.fresh) && x.second.equals(x.fresh))).toBe(true);
    expect(String(r.rows.find((x) => x.outcome === 'TIE1S')!.fresh)).toBe('1/6');
    expect(String(r.rows.find((x) => x.outcome === 'TIE1U')!.fresh)).toBe('1/3');
  });

  it('burns the exposed Ace plus one card and enforces the cut at the next round boundary', () => {
    // Taking the current index in every Fisher–Yates swap leaves the deck in its initial order.
    const shoe = new ShuffledShoe(createShoeRules(1, 'baccarat', { cutRemaining: 40 }), new ScriptedUniform([0.999]));
    expect(shoe.composition().reduce((sum, n) => sum + n, 0)).toBe(50);
    expect(shoe.canStartRound).toBe(true);
    expect([shoe.draw(), shoe.draw(), shoe.draw(), shoe.draw()]).toEqual([2, 3, 4, 5]);
    for (let i = 0; i < 4; i++) shoe.draw();
    expect(shoe.canStartRound).toBe(true);
    for (let i = 0; i < 4; i++) shoe.draw();
    expect(shoe.canStartRound).toBe(false);
  });
});
