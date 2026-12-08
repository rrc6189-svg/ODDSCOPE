"""Exact infinite-deck S17 basic strategy and payoff distribution."""

from collections import Counter
from fractions import Fraction as F
from functools import cache
from itertools import product
from json import dumps
from pathlib import Path
from time import perf_counter


RANKS = {card: F(4 if card == 10 else 1, 13) for card in range(1, 11)}
DEALER = ('blackjack', 'bust', 17, 18, 19, 20, 21)


def signed_order(player, dealer):
    return (player > dealer) - (player < dealer)


def score(low, ace):
    soft = ace and low <= 11
    return low + (10 if soft else 0), soft


@cache
def dealer_finish(low, ace, h17):
    total, soft = score(low, ace)
    if total > 21:
        return {'bust': F(1)}
    if total > 17 or total == 17 and not (soft and h17):
        return {total: F(1)}
    return mixture((p, dealer_finish(low + card, ace or card == 1, h17)) for card, p in RANKS.items())


def mixture(branches):
    total = Counter()
    for weight, distribution in branches:
        for value, mass in distribution.items():
            total[value] += weight * mass
    return dict(total)


def dealer_distribution(upcard, h17):
    return mixture((p, {'blackjack': F(1)} if sorted((upcard, hole)) == [1, 10]
                    else dealer_finish(upcard + hole, 1 in (upcard, hole), h17))
                   for hole, p in RANKS.items())


def convolve(left, right):
    sums = Counter()
    for (x, px), (y, py) in product(left.items(), right.items()):
        sums[x + y] += px * py
    return dict(sums)


def player_distribution(dealer):
    # Each policy candidate carries six distributions, one per shared dealer
    # terminal state. Select by the conditional mean after the dealer's peek.
    terminals = DEALER[1:]
    natural = dealer.get('blackjack', F(0))
    dealer_given_play = tuple(dealer.get(d, F(0)) / (1 - natural) for d in terminals)

    def mean(vector):
        return sum(weight * sum(x * p for x, p in outcomes.items())
                   for weight, outcomes in zip(dealer_given_play, vector))

    def settle(low, ace, stake=2):
        total, _ = score(low, ace)
        return tuple({(-stake if total > 21 else stake if d == 'bust'
                       else stake * signed_order(total, d)): F(1)} for d in terminals)

    def draw_into(make_vector):
        branches = [(p, make_vector(card)) for card, p in RANKS.items()]
        return tuple(mixture((p, vec[i]) for p, vec in branches) for i in range(len(terminals)))

    @cache
    def play(low, ace, two_cards):
        stand = settle(low, ace)
        if score(low, ace)[0] >= 21:
            return stand
        hit = draw_into(lambda card: play(low + card, ace or card == 1, False))
        candidates = [stand, hit]
        if two_cards:
            candidates.append(draw_into(lambda card: settle(low + card, ace or card == 1, 4)))
        return max(candidates, key=mean)

    @cache
    def split(card):
        one_hand = draw_into(lambda new: settle(card + new, True) if card == 1
                             else play(card + new, new == 1, True))
        return tuple(convolve(dist, dist) for dist in one_hand)

    result = Counter()
    for first, second in product(RANKS, repeat=2):
        opening = RANKS[first] * RANKS[second]
        if sorted((first, second)) == [1, 10]:
            result[0] += opening * natural
            result[3] += opening * (1 - natural)
            continue
        result[-2] += opening * natural
        normal = play(first + second, 1 in (first, second), True)
        chosen = max((normal, split(first)), key=mean) if first == second else normal
        for d, dist in zip(terminals, chosen):
            for payoff, mass in dist.items():
                result[payoff] += opening * dealer.get(d, 0) * mass
    return {F(x, 2): p for x, p in sorted(result.items()) if p}


def main():
    start = perf_counter()
    dealer = {rule: {up: dealer_distribution(up, rule == 'H17') for up in RANKS}
              for rule in ('S17', 'H17')}
    by_upcard = {up: player_distribution(dist) for up, dist in dealer['S17'].items()}
    overall = mixture((RANKS[up], dist) for up, dist in by_upcard.items())
    for dist in [overall, *by_upcard.values(), *(d for rule in dealer.values() for d in rule.values())]:
        assert sum(dist.values()) == 1
    ev = sum(x * p for x, p in overall.items())

    def stringify(dist):
        return {str(key): p for key, p in dist.items()}

    data = dict(ev=ev, variance=sum(x * x * p for x, p in overall.items()) - ev ** 2,
                round=stringify(overall), roundByUpcard={up: stringify(dist) for up, dist in by_upcard.items()},
                dealer=dealer, elapsedSeconds=round(perf_counter() - start, 3))
    output = Path(__file__).with_suffix('.json')
    output.write_text(dumps(data, default=str, indent=2) + '\n', encoding='utf-8')
    print(f'{output.name}: {data["elapsedSeconds"]:.3f}s')


if __name__ == '__main__':
    main()
