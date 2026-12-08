import type { UniformSource } from '@oddscope/core';

/** Cards are coded 0..51, in rank order (Ace first), with four suits per rank. */
export const cardRank = (card: number): number => card >> 2;
export const baccaratValue = (rank: number): number => rank < 9 ? rank + 1 : 0;

export interface ShoeOptions {
  /** Stop starting rounds once this many cards or fewer remain. */
  cutRemaining?: number;
  /** Discard the exposed first card and then its burn value (10/J/Q/K count as 10). */
  burn?: boolean;
}

export interface ShoeRules {
  decks: number;
  cutRemaining: number;
  burn: boolean;
  maxCardsPerRound: number;
}

export function deckCopies(decks: number): number[] {
  if (!Number.isInteger(decks) || decks < 1 || decks > 8) throw new RangeError('decks must be an integer 1..8');
  return new Array<number>(52).fill(decks);
}

export function compositionSize(counts: readonly number[], size: number, minimum: number): number {
  const total = counts.reduce((sum, count) => sum + count, 0);
  if (counts.length !== size || Array.from(counts).some((count) => !Number.isSafeInteger(count) || count < 0) ||
    total < minimum || total > 416) {
    throw new RangeError(`expected ${size} card counts with a total in ${minimum}..416`);
  }
  return total;
}

export function createShoeRules(decks: number, game: 'baccarat' | 'dragon-tiger', options: ShoeOptions = {}): ShoeRules {
  deckCopies(decks);
  const cutRemaining = options.cutRemaining ?? (game === 'baccarat' ? 14 : 0);
  const burn = options.burn ?? (game === 'baccarat');
  if (!Number.isInteger(cutRemaining) || cutRemaining < 0 || cutRemaining >= decks * 52 - (burn ? 11 : 0)) {
    throw new RangeError('cut must leave room for at least one round after the burn');
  }
  return { decks, cutRemaining, burn, maxCardsPerRound: game === 'baccarat' ? 6 : 2 };
}

/** Internal simulation state. Position experiments discard the state after aggregating many random shoes. */
export class ShuffledShoe {
  private readonly cards: number[];
  private next = 0;

  constructor(private readonly rules: ShoeRules, rng: UniformSource) {
    this.cards = Array.from({ length: 52 * rules.decks }, (_, i) => i % 52);
    for (let i = this.cards.length - 1; i > 0; i--) {
      const j = Math.floor(rng.nextFloat() * (i + 1));
      [this.cards[i], this.cards[j]] = [this.cards[j]!, this.cards[i]!];
    }
    if (rules.burn) {
      const exposed = this.draw();
      this.next += baccaratValue(cardRank(exposed)) || 10;
    }
  }

  get canStartRound(): boolean {
    const remaining = this.cards.length - this.next;
    return remaining > this.rules.cutRemaining && remaining >= this.rules.maxCardsPerRound;
  }

  draw(): number {
    const card = this.cards[this.next++];
    if (card === undefined) throw new RangeError('shoe exhausted');
    return card;
  }

  composition(): number[] {
    const counts = new Array<number>(52).fill(0);
    for (let i = this.next; i < this.cards.length; i++) counts[this.cards[i]!]!++;
    return counts;
  }
}
