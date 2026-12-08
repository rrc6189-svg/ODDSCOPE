"""Independent exact calculations for Reality Lab experiments A, D, E and F."""

from collections import Counter
from fractions import Fraction as F
from json import dumps
from pathlib import Path
import sys
from time import perf_counter


def distribution(rounds, stake):
    if rounds <= 100:
        weights = {0: 1}
        for _ in range(rounds):
            following = Counter()
            for profit, weight in weights.items():
                following[profit + stake] += 18 * weight
                following[profit - stake] += 19 * weight
            weights = following
        return sorted(weights.items())
    # The same convolution for a two-point mass is a binomial expansion.
    weight = 19 ** rounds
    bins = [(0, weight)]
    for k in range(rounds):
        weight = weight * (rounds - k) * 18 // ((k + 1) * 19)
        bins.append((k + 1, weight))
    return [((2 * k - rounds) * stake, weight) for k, weight in bins]


def metrics(bins, denominator, *, serialize_exact=True):
    assert sum(w for _, w in bins) == denominator
    cumulative = 0
    thresholds = iter(((5, 'q05'), (50, 'median'), (95, 'q95')))
    threshold = next(thresholds, None)
    values = {}
    for value, weight in bins:
        cumulative += weight
        while threshold is not None and 100 * cumulative >= threshold[0] * denominator:
            values[threshold[1]] = value
            threshold = next(thresholds, None)
    positive = F(sum(w for x, w in bins if x > 0), denominator)
    return dict(positive=positive if serialize_exact else float(positive), **values)


def martingale(rounds, bankroll, cap, stake):
    q = F(19, 37)
    # The kth stake is s*2**(k-1), and loss of all k stakes costs s*(2**k-1).
    affordable = (bankroll // stake + 1).bit_length() - 1
    table_limited = (cap // stake).bit_length()
    n = min(rounds, affordable, table_limited)
    fail = q ** n
    wagered = stake * ((2 * q) ** n - 1) / (2 * q - 1)
    loss = stake * (2 ** n - 1)
    return dict(maxStakes=n, target=1 - fail, failure=fail, wagered=wagered,
                profitMean=stake * (1 - fail) - loss * fail, houseEdge=F(1, 37),
                distribution={stake: 1 - fail, -loss: fail})


def jackpot(p, payout, n, stake):
    hit = 1 - (1 - p) ** n
    return dict(p=p, atLeastOne=hit, expectation=n * stake * ((payout + 1) * p - 1),
                hitMean=stake * ((payout + 1) * n * p / hit - n))


def main():
    start = perf_counter()
    stake = 1000
    a = {n: dict(expectedProfit=-F(n * stake, 37),
                 **metrics(distribution(n, stake), 37 ** n, serialize_exact=n <= 1000))
         for n in (10, 100, 1000, 10000)}
    d = {'table': martingale(20, 100_000, 8_000, stake),
         'bankroll': martingale(20, 14_999, 100_000, stake),
         'rounds': martingale(2, 100_000, 100_000, stake)}
    e = {name: jackpot(p, payout, 100, stake) for name, p, payout in (
        ('sicbo-macau', F(1, 6 ** 3), 150), ('baccarat-player-pair', F(31, 415), 11),
        ('dragontiger-suited-tie', F(7, 415), 50))}
    # Both Sic Bo tables use the same three fair dice. The registry does not
    # specify the Atlantic City payout, so only its hit probabilities enter.
    e['sicbo-atlantic-city'] = {key: e['sicbo-macau'][key] for key in ('p', 'atLeastOne')}
    occasions, turns = 12, 3
    rounds = occasions * turns
    bins = [(-profit, w) for profit, w in reversed(distribution(rounds, stake))]
    house_edge = F(1, 37)
    principal, turnover = occasions * stake, rounds * stake
    f = dict(principal=principal, turnover=turnover, rounds=rounds, houseEdge=house_edge,
             expectedLoss=house_edge * turnover, expectedRemaining=principal - house_edge * turnover,
             **metrics(bins, 37 ** rounds))
    # One-unit banker wins settle to zero rather than 0.95, so the realized
    # per-bet edge is P(PLAYER). Use the independent card result for this input.
    sys.dont_write_bytecode = True
    from cards import baccarat
    player_win = sum(p for (outcome, _, _), p in baccarat().items() if outcome == 'PLAYER')
    f_banker = dict(principal=12, turnover=36, rounds=36, houseEdge=player_win,
                    expectedLoss=36 * player_win, expectedRemaining=12 - 36 * player_win)
    data = dict(A=a, D=d, E=e, F={'roulette': f, 'bankerOneUnit': f_banker},
                elapsedSeconds=round(perf_counter() - start, 3))
    output = Path(__file__).with_suffix('.json')
    output.write_text(dumps(data, default=str, indent=2) + '\n', encoding='utf-8')
    print(f'{output.name}: {data["elapsedSeconds"]:.3f}s')


if __name__ == '__main__':
    main()
