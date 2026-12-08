import { Rational } from '@oddscope/core';
import {
  BACCARAT_OUTCOMES, baccaratCountsFromValues, baccaratProbabilities, dealBaccarat,
  dragonTigerOutcome, dragonTigerProbabilities,
} from '@oddscope/games';

/** Enumerate every distinct permutation. Each has the same multiplicity among physical card permutations. */
function enumerate(cards: readonly number[], visit: (order: readonly number[]) => void): void {
  const counts = new Map<number, number>();
  for (const c of cards) counts.set(c, (counts.get(c) ?? 0) + 1);
  const order: number[] = [];
  const walk = () => {
    if (order.length === cards.length) {
      visit(order);
      return;
    }
    for (const [card, count] of counts) {
      if (count === 0) continue;
      counts.set(card, count - 1);
      order.push(card);
      walk();
      order.pop();
      counts.set(card, count);
    }
  };
  walk();
}

function tally(counts: Map<string, bigint>, outcome: string) {
  counts.set(outcome, (counts.get(outcome) ?? 0n) + 1n);
}

export function exactReducedBaccarat() {
  // A, 8, 10: 12 cards, at least six after the first round. Suits are irrelevant to main outcomes.
  const cards = [0, 0, 0, 0, 28, 28, 28, 28, 36, 36, 36, 36];
  const values = [4, 4, 0, 0, 0, 0, 0, 0, 4, 0];
  const fresh = baccaratProbabilities(baccaratCountsFromValues(values));
  const first = new Map<string, bigint>();
  const second = new Map<string, bigint>();
  const secondWithCut = new Map<string, bigint>();
  let n = 0n;
  let nWithCut = 0n;
  enumerate(cards, (order) => {
    let i = 0;
    const draw = () => order[i++]!;
    tally(first, dealBaccarat(draw).outcome);
    const reached = cards.length - i > 7;
    const next = dealBaccarat(draw).outcome;
    tally(second, next);
    if (reached) {
      nWithCut++;
      tally(secondWithCut, next);
    }
    n++;
  });
  return { n, nWithCut, rows: BACCARAT_OUTCOMES.map((outcome) => {
    const round1 = new Rational(first.get(outcome) ?? 0n, n);
    const round2 = new Rational(second.get(outcome) ?? 0n, n);
    const withCut = new Rational(secondWithCut.get(outcome) ?? 0n, nWithCut);
    return { outcome, fresh: fresh[outcome], round1, round2, withCut, difference: round2.sub(round1), cutDifference: withCut.sub(round1) };
  }) };
}

export function exactReducedDragonTiger() {
  const cards = [0, 0, 1, 4];
  const copies = new Array<number>(52).fill(0);
  cards.forEach((c) => copies[c]!++);
  const first = new Map<string, bigint>();
  const second = new Map<string, bigint>();
  let n = 0n;
  enumerate(cards, ([d1, t1, d2, t2]) => {
    tally(first, dragonTigerOutcome(d1!, t1!));
    tally(second, dragonTigerOutcome(d2!, t2!));
    n++;
  });
  return { n, rows: [...dragonTigerProbabilities(copies)].map(([outcome, fresh]) => ({
    outcome, fresh, first: new Rational(first.get(outcome) ?? 0n, n), second: new Rational(second.get(outcome) ?? 0n, n),
  })) };
}
