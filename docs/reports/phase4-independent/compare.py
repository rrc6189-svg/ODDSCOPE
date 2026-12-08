"""Compare independent JSON artifacts with engine calls and the stored verification report."""

from collections import Counter
from fractions import Fraction as F
from json import dumps, loads
from math import fsum, isfinite, sqrt
from pathlib import Path
from re import fullmatch
from statistics import NormalDist
from time import perf_counter


HERE = Path(__file__).resolve().parent


def load(name):
    return loads((HERE / f'{name}.json').read_text(encoding='utf-8'))


def rational(value):
    return F(int(value['num']), int(value['den'])) if isinstance(value, dict) else F(value)


def exact(python, engine):
    p, e = rational(python), rational(engine)
    return dict(python=str(p), engine=str(e), engineMinusPython=str(e - p), tolerance=0, passed=e == p)


def numeric(python, engine, tolerance=1e-12):
    p, e = float(rational(python)), float(rational(engine))
    return dict(python=p, engine=e, engineMinusPython=e - p, tolerance=tolerance, passed=abs(e - p) <= tolerance)


def normalize(presets):
    result = {}
    for key, model in presets.items():
        fractions = [F(row[1]) for row in model['outcomes']]
        decimals = [row[2] for row in model['outcomes']]
        bets = {}
        for bet, data in model['bets'].items():
            payouts = [F(num, den) for num, den in data['payout']]
            ev = sum(p * pay for p, pay in zip(fractions, payouts, strict=True))
            floating_ev = fsum(p * float(pay) for p, pay in zip(decimals, payouts, strict=True))
            bets[bet] = dict(exactEV=exact(ev, data['ev']), houseEdge=numeric(-ev, data['houseEdge']),
                             houseEdgeFromDouble=numeric(-floating_ev, data['houseEdge']))
        result[key] = dict(sumExact=exact(1, sum(fractions)), sumDouble=numeric(1, fsum(decimals)),
                           validMass=all(0 <= f <= 1 for f in fractions) and all(isfinite(p) and 0 <= p <= 1 for p in decimals),
                           bets=bets)
    return result


def side_bets(cards, engine):
    result = {}
    for name, independent in cards['sides'].items():
        observed = engine['sides'][name]
        joint = Counter()
        for mass, main, side in observed['outcomeRows']:
            joint[f'{main},{side}'] += F(mass)
        joint = {key: mass for key, mass in joint.items() if mass}
        side = observed['result']['side']
        both = observed['result']['comparison']
        result[name] = dict(hit=exact(independent['hit'], side['pHitExact']),
                            houseEdge=numeric(independent['houseEdge'], side['houseEdge']),
                            variance=exact(independent['variance'], side['varianceExact']),
                            covariance=exact(independent['covariance'], both['covarianceExact']),
                            correlation=numeric(independent['correlation'], both['correlation']),
                            joint={key: exact(independent['joint'].get(key, '0'), joint.get(key, 0))
                                   for key in sorted(independent['joint'].keys() | joint.keys())})
    return result


def dragon_outcome(label):
    if label.startswith('TIE'):
        return 'SUITED_TIE' if label.endswith('S') else 'TIE'
    d, t = map(int, label[1:].split('T'))
    return 'DRAGON' if d > t else 'TIGER'


def small_shoe(cards, engine):
    independent, observed = cards['smallShoes'], engine['smallShoes']
    reach = F(int(observed['baccarat']['nWithCut']), int(observed['baccarat']['n']))
    bacc = {}
    for observed_row in observed['baccarat']['rows']:
        outcome = observed_row['outcome']
        own = independent['baccarat'][outcome]
        bacc[outcome] = {key: exact(own[key], observed_row[engine_key]) for key, engine_key in (
            ('first', 'round1'), ('second', 'round2'), ('cutConditional', 'withCut'), ('cutDelta', 'cutDifference'))}
        bacc[outcome]['cutUnconditional'] = exact(own['cutUnconditional'], reach * rational(observed_row['withCut']))
    dragon = {}
    for label, index in (('first', 0), ('second', 1)):
        mass = Counter()
        for row in observed['dragonTiger']['rows']:
            mass[dragon_outcome(row['outcome'])] += rational(row[label])
        dragon[label] = {k: exact(p, mass[k]) for k, p in independent['dragonTiger'][index].items()}
    return dict(baccarat=bacc, dragonTiger=dragon,
                notReached=exact(independent['notReached'], 1 - reach),
                reached=exact(independent['reached'], observed['baccarat']['nWithCut']),
                permutations=exact(independent['permutations'], observed['baccarat']['n']))


def shoe_monte_carlo(cards):
    # The engine report rounds its percentages to four decimal places.
    document = (HERE.parent / 'PHASE4-VERIFICATION.md').read_text(encoding='utf-8-sig')
    engine_rows = {}
    for line in document.splitlines():
        match = fullmatch(r'\| (\d+) \| (BANKER|BANKER_SIX|PLAYER|TIE) \| ([\d.]+)% \| (\d+) \| ([\d.]+)% \[([\d.]+)%, ([\d.]+)%\].*', line)
        if match:
            pos, name, fresh, n, rate, lo, hi = match.groups()
            engine_rows[int(pos), name] = dict(n=int(n), fresh=float(fresh) / 100, estimate=float(rate) / 100,
                                                ci95=[float(lo) / 100, float(hi) / 100])
    rows = cards['monteCarlo']['rows']
    z = NormalDist().inv_cdf(1 - 0.01 / (2 * len(rows)))
    compared = []
    for p in rows:
        e = engine_rows[p['position'], p['outcome']]
        difference = e['estimate'] - p['estimate']
        se = sqrt(sum(r['estimate'] * (1 - r['estimate']) / r['n'] for r in (p, e)))
        tolerance = z * se + 0.0000005
        compared.append(dict(position=p['position'], outcome=p['outcome'], python=p, engine=e,
                             engineMinusPython=difference, tolerance99Family=tolerance,
                             estimatesAgree=abs(difference) <= tolerance))
    return compared


def blackjack(own, engine):
    ref = engine['blackjack']
    per_profit = {str(F(pay['num'], pay['den'])): prob for pay, prob in ref['round']}
    dealer = {rule: {up: {str(end): exact(row.get(str(end), '0'),
                                          engine['dealer'][rule][up].get(str(end), '0'))
                         for end in ('blackjack', 'bust', 17, 18, 19, 20, 21)}
                     for up, row in distribution.items()} for rule, distribution in own['dealer'].items()}
    return dict(ev=exact(own['ev'], ref['ev']), variance=numeric(own['variance'], ref['variance']),
                round={profit: exact(own['round'].get(profit, '0'), per_profit.get(profit, '0'))
                       for profit in sorted(own['round'].keys() | per_profit.keys(), key=F)}, dealer=dealer)


def metric(p, observed):
    e = observed if not isinstance(observed, dict) else observed['value']
    if isinstance(p, int) and (not isinstance(observed, dict) or 'interval' not in observed):
        return exact(p, e)
    result = numeric(p, e, max(1e-12, abs(float(rational(p))) * 1e-12))
    if isinstance(observed, dict) and 'interval' in observed:
        result['interval'] = observed['interval']
        result['tolerance'] = None
        result['passed'] = observed['interval']['lower'] <= result['python'] <= observed['interval']['upper']
    return result


def reality(own, engine):
    a = {row['rounds']: {key: metric(p, row[key]) for key, p in own['A'][str(row['rounds'])].items()}
         for row in engine['A']['rows']}
    d = {}
    for label, values in own['D'].items():
        observed = engine['D'][label]
        row = {key: metric(values[key], observed[key]) for key in ('houseEdge', 'target', 'profitMean', 'wagered')}
        row.update(positive=metric(values['target'], observed['positive']),
                   failure=metric(values['failure'], 1 - observed['target']['value']),
                   identity=metric(values['profitMean'], observed['identity']),
                   roundExpectations=metric(values['profitMean'], observed['roundExpectations']))
        masses = {str(item['profit']): item['probability'] for item in observed['distribution']}
        row['distribution'] = {x: metric(values['distribution'].get(x, 0), masses.get(x, 0))
                               for x in sorted(values['distribution'].keys() | masses.keys(), key=int)}
        d[label] = row
    e = {label: {key: metric(p, engine['E'][label][key]) for key, p in values.items()}
         for label, values in own['E'].items()}
    f = {label: {key: metric(p, engine['F'][label]['lossShare' if key == 'positive' else key])
                 for key, p in values.items()} for label, values in own['F'].items()}
    return dict(A=a, D=d, E=e, F=f)


def main():
    start = perf_counter()
    cards, engine = load('cards'), load('engine_probe')
    baccarat = {label: F(p) for label, p, _ in engine['presets']['baccarat-standard']['outcomes']}
    baccarat['BANKER_TOTAL'] = baccarat['BANKER'] + baccarat['BANKER_SIX']
    data = dict(presets=normalize(engine['presets']),
                baccarat={k: exact(v, baccarat[k]) for k, v in cards['baccarat'].items()},
                sides=side_bets(cards, engine), smallShoes=small_shoe(cards, engine),
                shoeMonteCarlo=shoe_monte_carlo(cards), blackjack=blackjack(load('blackjack'), engine),
                reality=reality(load('reality'), engine))
    data['elapsedSeconds'] = round(perf_counter() - start, 3)
    output = Path(__file__).with_suffix('.json')
    output.write_text(dumps(data, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')

    def results(row):
        if isinstance(row, dict):
            if 'passed' in row:
                yield row['passed']
            else:
                for item in row.values():
                    yield from results(item)

    checks = list(results(data))
    print(f'{output.name}: {data["elapsedSeconds"]:.3f}s; {sum(checks)}/{len(checks)} arithmetic comparisons within tolerance')
    print(f'8-deck estimates: {sum(r["estimatesAgree"] for r in data["shoeMonteCarlo"])}/{len(data["shoeMonteCarlo"])} '
          'within two-sample family tolerance')


if __name__ == '__main__':
    main()
