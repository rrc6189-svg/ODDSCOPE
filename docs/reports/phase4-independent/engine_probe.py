"""Read-only calls to the local TypeScript engine. No independent rules live here."""

from json import dumps, loads
from pathlib import Path
from subprocess import run
from time import perf_counter


PROBE = r"""
import { isDeepStrictEqual } from 'node:util';
import os from 'node:os';
import { syncBuiltinESMExports } from 'node:module';

// tsx uses os.userInfo to name a local IPC endpoint. Some Windows sandboxes
// lack that OS query. Scope the fallback to this probe process.
let passwdFallback = false;
try { os.userInfo(); } catch (error) {
  if (error.info?.syscall !== 'uv_os_get_passwd') throw error;
  passwdFallback = true;
  os.userInfo = () => ({ uid: -1, gid: -1, username: 'local', homedir: os.homedir(), shell: null });
  syncBuiltinESMExports();
}
const { register } = await import('tsx/esm/api');
register();
const g = await import('./packages/games/src/index.ts');
const s = await import('./packages/simulation/src/index.ts');
const content = await import('./packages/content/src/index.ts');
const { calcConfidence } = await import('./packages/shared/src/provenance.ts');
const web = await import('./packages/web/src/lib/confidence.ts');
const reduced = await import('./packages/validation/src/shoeChecks.ts');

const records = g.GAME_RULE_REGISTRY;
const models = Object.fromEntries(g.MODEL_PRESETS.map(p => [p.key, g.buildModel(p.spec)]));
const presets = Object.fromEntries(Object.entries(models).map(([key, model]) => [key, {
  outcomes: model.outcomes.map(o => [o.id, o.exact?.toString(), o.probability]),
  bets: Object.fromEntries(model.bets.map(b => {
    const a = g.analyzeBet(model, b.id);
    return [b.id, { payout: model.outcomes.map(o => [b.payouts[o.id].num, b.payouts[o.id].den]),
      ev: a.evExact?.toString(), houseEdge: a.houseEdge }];
  })),
}]));
const sideCases = [
  ['player-pair', 'baccarat-player-banker-pair', 'banker'],
  ['banker-pair', 'baccarat-player-banker-pair', 'banker'],
  ['super-six', 'baccarat-super-six', 'banker'],
  ['suited-tie', 'dragontiger-evolution', 'dragon'],
];
const sides = Object.fromEntries(sideCases.map(([sideBetId, key, mainBetId]) => {
  const model = models[key];
  const bets = [mainBetId, sideBetId].map(id => g.findBet(model, id));
  const outcomeRows = model.outcomes.map(o => [o.exact.toString(), ...bets.map(b => g.settle(100, b.payouts[o.id], b.rounding))]);
  const result = g.analyzeSideBet(model, { stake: 100, rounds: [], sideBetId, mainBetId });
  return [sideBetId, { outcomeRows, result }];
}));

const dealer = Object.fromEntries(['S17', 'H17'].map(rule => [rule, Object.fromEntries(
  Array.from({ length: 10 }, (_, i) => i + 1).map(up => [up, Object.fromEntries(
    [...g.blackjackDealerDistribution(up, rule === 'H17')].map(([key, p]) => [key, p.toString()])
  )])
)]));
const blackjack = models['blackjack-assumed-s17'];
const bj = g.analyzeBet(blackjack, 'main');
const blackjackRound = blackjack.outcomes.map(o => [blackjack.bets[0].payouts[o.id], o.exact.toString()]);
const smallShoes = { baccarat: reduced.exactReducedBaccarat(), dragonTiger: reduced.exactReducedDragonTiger() };

const standard = { preset: 'roulette-european', betId: 'red', stake: 1000 };
const A = await s.realityLongRun({ ...standard, trials: 4000, seed: 43173 });
const D = {};
for (const [key, rounds, bankroll, tableMax] of [
  ['table', 20, 100000, 8000], ['bankroll', 20, 14999, 100000], ['rounds', 2, 100000, 100000],
]) D[key] = await s.realityMartingale({ rounds, bankroll, tableMax });
const E = Object.fromEntries(['sicbo-macau', 'sicbo-atlantic-city', 'baccarat-player-pair', 'dragontiger-suited-tie'].map(id =>
  [id, s.realityJackpot({ id, rounds: 100, stake: 1000 })]));
const opportunity = { occasions: 12, turns: 3 };
const F = {
  roulette: await s.realityOpportunityCost({ ...standard, ...opportunity }),
  bankerOneUnit: await s.realityOpportunityCost({ preset: 'baccarat-standard', betId: 'banker', stake: 1, ...opportunity }),
};

const config = s.defineSession({ model: models['roulette-european'], betId: 'red', stop: { maxRounds: 37 } });
const req = { config, seed: 47091, sessions: 503 };
const once = s.runSimulation(req, { chunkSize: 64 });
const twice = s.runSimulation(req, { chunkSize: 64 });
const innerChunks = s.runSimulation(req, { chunkSize: 7 });
const compiled = s.compileSession(config);
const splitResults = [2, 7].map(parts => {
  const ranges = s.splitRange(req.sessions, parts);
  const aggregator = new s.PrefixAggregator(req.seed, req.sessions);
  for (const range of ranges) aggregator.add(s.runSimulation({ ...req, ...range }));
  const split = aggregator.snapshot();
  const diff = Object.fromEntries(Object.keys(once).filter(k => !isDeepStrictEqual(once[k], split[k])).map(k => [k, true]));
  const stats = Object.fromEntries(Object.keys(once.stats).map(k => [k, Object.fromEntries(
    Object.keys(once.stats[k]).filter(field => !Object.is(once.stats[k][field], split.stats[k][field]))
      .map(field => [field, { single: once.stats[k][field], split: split.stats[k][field] }])
  )]).filter(([, fields]) => Object.keys(fields).length));
  return { parts, ranges, snapshotEqual: isDeepStrictEqual(once, split), differingFields: diff, stats,
    perSessionEqual: isDeepStrictEqual(once.perSession, split.perSession),
    summaryEqual: isDeepStrictEqual(s.summarize(once, compiled), s.summarize(split, compiled)) };
});
const seed = { seed: req.seed, sessions: req.sessions, repeatedSnapshotEqual: isDeepStrictEqual(once, twice),
  innerChunkSnapshotEqual: isDeepStrictEqual(once, innerChunks), splitResults };

const explanationConfig = s.defineSession({ stop: { maxRounds: 1 } });
const explanation = [];
for (let seed = 1; seed <= 32; seed++) {
  const summary = s.simulate({ config: explanationConfig, seed, sessions: 1 });
  if (explanation.some(row => Math.sign(row.profit) === Math.sign(summary.profit.mean))) continue;
  explanation.push({ seed, profit: summary.profit.mean, wagered: summary.wagered.mean,
    headline: content.riskStory({ summary, exact: null, unit: '원', baseUnit: 1000 }).headline,
    template: content.templateExplanation({ summary, mode: 'beginner', unit: '원' }).sections
      .filter(row => ['headline', 'baseline', 'tail'].includes(row.id)) });
  if (explanation.length === 3) break;
}

const cases = [];
function addCases(field, values, valid = []) {
  for (const value of values) cases.push([field, value, valid.some(v => Object.is(v, value))]);
}
addCases('initialBankroll', [0, -1, 1.5, NaN, Infinity, 2 ** 53 - 2, 2 ** 53 - 1, 2 ** 53, 10 ** 12, 10 ** 10, 1], [10 ** 10, 1]);
addCases('baseUnit', [0, -1, 1.25, NaN, Infinity, 2 ** 53 - 1, 500, 1000, 10 ** 12], [1000, 10 ** 12]);
addCases('stop.maxRounds', [0, -1, 0.5, NaN, Infinity, 100001, 10 ** 9, 2 ** 53, 1, 100000], [1, 100000]);
addCases('stop.maxLosingStreak', [0, -1, 2.5, NaN, Infinity, 1, 2 ** 53 - 1, 2 ** 53, null], [1, 2 ** 53 - 1, null]);
addCases('stop.stopLoss', [0, -1, 100001, 100000, 1.5, NaN, Infinity], [100000]);
addCases('stop.targetProfit', [0, -1, 2 ** 53 - 1, 1], [1]);
addCases('table.chip', [0, -1, 1.5, Infinity, 1, 1000, 3], [1, 1000]);
addCases('table.maxBet', [0, -1, 999, 1000, null], [1000, null]);
addCases('sideWagers.stake', [0, -1, 0.5, 999, NaN, Infinity, 1000, 2 ** 53, 9_007_199_254_740_000], [1000, 9_007_199_254_740_000]);
const extremes = cases.map(([field, value, expectedValidationAccept]) => {
  const [parent, child] = field.split('.');
  const cfg = s.defineSession({ model: config.model, betId: 'red', stop: { maxRounds: 1 } });
  if (parent === 'sideWagers') cfg.sideWagers = [{ betId: 'straight-17', stake: value }];
  else if (child) cfg[parent][child] = value;
  else cfg[parent] = value;
  const validation = s.validateSessionConfig(cfg);
  let prepared;
  try {
    prepared = s.compileSession(cfg);
  } catch (error) {
    return { field, value: String(value), expectedValidationAccept, validation, status: 'rejected', error: String(error) };
  }
  const report = { field, value: String(value), expectedValidationAccept, validation, status: 'accepted' };
  if (field === 'stop.maxRounds' && value > 1) return report;
  const target = config.model.outcomes.findIndex(o => o.id === '17');
  const uniform = (target + 0.5) / config.model.outcomes.length;
  try { return { ...report, session: s.runSession(prepared, { nextFloat: () => uniform }) }; }
  catch (error) { return { ...report, runtimeError: String(error) }; }
});

const rtpOnly = { ...models['baccarat-player-banker-pair'], outcomes: [], confidence: 'rtp-only' };
const rtpSide = g.analyzeSideBet(rtpOnly, { sideBetId: 'player-pair', mainBetId: 'banker' });
const noRtpOnlyModels = Object.values(models).every(m => m.confidence !== 'rtp-only');
const provenance = {
  presets: Object.keys(models).map(key => {
    const model = models[key];
    const applicable = records.filter(r => r.presets.includes(key));
    return { key, matchingRegistry: applicable.map(r => ({ id: r.id, status: r.status, officialSources: r.officialSources })),
      gameModelConfidence: model.confidence,
      webExact: web.resultConfidence(web.calculationSource(model.confidence, key, model.paytable?.status === 'conflicting-sources'), 'exact').level };
  }),
  rtpOnly: { noRtpOnlyModels, sideAvailable: rtpSide.available,
    sessionValidation: s.validateSessionConfig(s.defineSession({ model: rtpOnly })),
    mean: calcConfidence({ data: 'rtp-only', metric: 'mean', method: 'published' }).level,
    distribution: calcConfidence({ data: 'rtp-only', metric: 'distribution', method: 'exact' }).level },
};
console.log(JSON.stringify({ passwdFallback, presets, sides, smallShoes, dealer,
  blackjack: { round: blackjackRound, ev: bj.evExact.toString(), variance: bj.variance },
  A, D, E, F, seed, extremes, provenance, explanation }, (_key, value) => typeof value === 'bigint' ? String(value) : value));
"""


def read_engine():
    root = Path(__file__).resolve().parents[3]
    process = run(['node', '--input-type=module', '-'], input=PROBE, capture_output=True,
                  encoding='utf-8', cwd=root, check=False, timeout=120)
    if process.returncode:
        raise RuntimeError(process.stderr)
    return loads(process.stdout)


def main():
    start = perf_counter()
    output = Path(__file__).with_suffix('.json')
    engine = read_engine()
    engine['elapsedSeconds'] = round(perf_counter() - start, 3)
    output.write_text(dumps(engine, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    print(f'{output.name}: {engine["elapsedSeconds"]:.3f}s')


if __name__ == '__main__':
    main()
