"""Independent finite-shoe calculations from the baccarat and dragon-tiger rules."""

from collections import Counter
from fractions import Fraction
from itertools import combinations, permutations, product
from json import dumps
from math import perm, sqrt
from pathlib import Path
from random import Random
from statistics import NormalDist
from time import perf_counter


OUTCOMES = ('BANKER', 'BANKER_SIX', 'PLAYER', 'TIE')
POSITIONS = (1, 10, 35, 60, 75, 80)
POINTS = (1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 0, 0, 0)


def result(player, banker):
    if player == banker:
        return 'TIE'
    if player > banker:
        return 'PLAYER'
    return 'BANKER_SIX' if banker == 6 else 'BANKER'


def player_draws(player, banker):
    return max(player, banker) <= 7 and player <= 5


def banker_draws(banker, third):
    if third is None:
        return banker <= 5
    allowed = (range(10), range(10), range(10), (0, 1, 2, 3, 4, 5, 6, 7, 9),
               range(2, 8), range(4, 8), (6, 7), ())
    return third in allowed[banker]


def deal(points, start):
    p = (points[start] + points[start + 2]) % 10
    b = (points[start + 1] + points[start + 3]) % 10
    end = start + 4
    if max(p, b) <= 7:
        third = None
        if player_draws(p, b):
            third = points[end]
            p = (p + third) % 10
            end += 1
        if banker_draws(b, third):
            b = (b + points[end]) % 10
            end += 1
    return result(p, b), end


def baccarat():
    # Count physical identities by rank for the opening four cards. Only the
    # residual point counts matter after pair status has been determined.
    opening = Counter()
    for ranks in product(range(13), repeat=4):
        ways = 1
        for multiplicity in Counter(ranks).values():
            ways *= perm(32, multiplicity)
        points = tuple(POINTS[rank] for rank in ranks)
        opening[points, ranks[0] == ranks[2], ranks[1] == ranks[3]] += ways

    def completions(points):
        remaining = [128] + [32] * 9
        for point in points:
            remaining[point] -= 1
        p0, b0, p1, b1 = points
        p, b = (p0 + p1) % 10, (b0 + b1) % 10
        counts = Counter()
        # Count unused cards as padding so every path has the same denominator.
        for fifth, sixth in product(range(10), repeat=2):
            outcome, _ = deal((*points, fifth, sixth), 0)
            counts[outcome] += remaining[fifth] * (remaining[sixth] - (fifth == sixth))
        return counts

    tails = {points: completions(points) for points in {key[0] for key in opening}}
    counts = Counter()
    for (points, pp, bp), ways in opening.items():
        for outcome, weight in tails[points].items():
            if weight:
                counts[outcome, pp, bp] += ways * weight
    denominator = perm(416, 6)
    assert sum(counts.values()) == denominator
    return {key: Fraction(weight, denominator) for key, weight in counts.items()}


def dragon_tiger():
    cards = [(rank, suit) for rank in range(13) for suit in range(4)] * 8
    counts = Counter()
    for i, (rank, suit) in enumerate(cards):
        for j, (other_rank, other_suit) in enumerate(cards):
            if i == j:
                continue
            outcome = ('DRAGON' if rank > other_rank else 'TIGER' if rank < other_rank
                       else 'SUITED_TIE' if suit == other_suit else 'TIE')
            counts[outcome] += 1
    return {key: Fraction(n, perm(len(cards), 2)) for key, n in counts.items()}


def side_statistics(entries, payout):
    joint = Counter()
    for main, hit, mass in entries:
        joint[main, payout if hit else -100] += mass
    main_ev = sum(x * p for (x, _), p in joint.items())
    side_ev = sum(y * p for (_, y), p in joint.items())
    main_var = sum(x * x * p for (x, _), p in joint.items()) - main_ev ** 2
    side_var = sum(y * y * p for (_, y), p in joint.items()) - side_ev ** 2
    cov = sum(x * y * p for (x, y), p in joint.items()) - main_ev * side_ev
    assert sum(joint.values()) == 1
    return dict(hit=sum(p for (_, y), p in joint.items() if y > 0),
                houseEdge=-side_ev / 100, variance=side_var, covariance=cov,
                correlation=float(cov) / sqrt(float(main_var * side_var)),
                joint={f'{x},{y}': p for (x, y), p in sorted(joint.items())})


def small_shoes():
    first, second, second_cut = Counter(), Counter(), Counter()
    indexes = set(range(12))
    for aces in combinations(range(12), 4):
        rest = indexes.difference(aces)
        for eights in combinations(sorted(rest), 4):
            points = [0] * 12
            for i in aces:
                points[i] = 1
            for i in eights:
                points[i] = 8
            outcome, end = deal(points, 0)
            following, _ = deal(points, end)
            first[outcome] += 1
            second[following] += 1
            if end < 12 - 7:
                second_cut[following] += 1
    dragon = [Counter(), Counter()]
    # Two ranks, with two copies of one suit in the first rank.
    cards = [(1, 0), (1, 0), (1, 1), (2, 0)]
    for order in set(permutations(cards)):
        for i in range(2):
            a, b = order[i * 2:i * 2 + 2]
            label = 'SUITED_TIE' if a == b else 'TIE' if a[0] == b[0] else 'DRAGON' if a[0] > b[0] else 'TIGER'
            dragon[i][label] += 1
    n = sum(first.values())
    reached = sum(second_cut.values())
    return dict(permutations=n, reached=reached, notReached=Fraction(n - reached, n),
                dragonTiger=[{k: Fraction(v, sum(row.values())) for k, v in row.items()} for row in dragon],
                baccarat={k: dict(first=Fraction(first[k], n), second=Fraction(second[k], n),
                                  cutConditional=Fraction(second_cut[k], reached),
                                  cutUnconditional=Fraction(second_cut[k], n),
                                  cutDelta=Fraction(second_cut[k], reached) - Fraction(first[k], n))
                          for k in OUTCOMES})


def wilson(count, n, z):
    p = count / n
    center = p + z * z / (2 * n)
    width = z * sqrt(p * (1 - p) / n + (z / (2 * n)) ** 2)
    scale = 1 + z * z / n
    return [(center - width) / scale, (center + width) / scale]


def monte_carlo(fresh):
    seed, trials = 69017, 40_000
    rng = Random(seed)
    template = list(POINTS) * 32
    counts = {position: Counter() for position in POSITIONS}
    for _ in range(trials):
        cards = template.copy()
        rng.shuffle(cards)
        start = 1 + (cards[0] or 10)
        for position in range(1, max(POSITIONS) + 1):
            if start >= len(cards) - 14:
                break
            outcome, start = deal(cards, start)
            if position in counts:
                counts[position][outcome] += 1
    z95 = NormalDist().inv_cdf(0.975)
    z_family = NormalDist().inv_cdf(1 - 0.01 / (2 * len(POSITIONS) * len(OUTCOMES)))
    rows = []
    for position, count in counts.items():
        n = sum(count.values())
        for outcome in OUTCOMES:
            ci = wilson(count[outcome], n, z95)
            family = wilson(count[outcome], n, z_family)
            p = float(fresh[outcome])
            rows.append(dict(position=position, outcome=outcome, n=n, count=count[outcome],
                             estimate=count[outcome] / n, ci95=ci, ci99Family=family,
                             freshInside95=ci[0] <= p <= ci[1],
                             freshInside99Family=family[0] <= p <= family[1]))
    return dict(seed=seed, shoes=trials, rows=rows)


def main():
    start = perf_counter()
    joint = baccarat()
    fresh = {outcome: sum(p for (o, _, _), p in joint.items() if o == outcome) for outcome in OUTCOMES}
    dragon = dragon_tiger()
    banker = {'BANKER': 95, 'BANKER_SIX': 95, 'PLAYER': -100, 'TIE': 0}
    no_commission = {**banker, 'BANKER': 100, 'BANKER_SIX': 50}
    dragon_pay = {'DRAGON': 100, 'TIGER': -100, 'TIE': -50, 'SUITED_TIE': -50}
    sides = {
        'player-pair': side_statistics(((banker[o], pp, p) for (o, pp, _), p in joint.items()), 1100),
        'banker-pair': side_statistics(((banker[o], bp, p) for (o, _, bp), p in joint.items()), 1100),
        'super-six': side_statistics(((no_commission[o], o == 'BANKER_SIX', p) for o, p in fresh.items()), 1500),
        'suited-tie': side_statistics(((dragon_pay[o], o == 'SUITED_TIE', p) for o, p in dragon.items()), 5000),
    }
    fractional = dict(fresh)
    fractional['BANKER_TOTAL'] = fresh['BANKER'] + fresh['BANKER_SIX']
    data = dict(baccarat=fractional, dragonTiger=dragon, sides=sides,
                smallShoes=small_shoes(), monteCarlo=monte_carlo(fresh))
    data['elapsedSeconds'] = round(perf_counter() - start, 3)
    output = Path(__file__).with_suffix('.json')
    output.write_text(dumps(data, default=str, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'{output.name}: {data["elapsedSeconds"]:.3f}s')


if __name__ == '__main__':
    main()
