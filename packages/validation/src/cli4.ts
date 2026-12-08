/** Live PHASE 4 verification. Run through pnpm verify. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Rational, estimateProportion, sessionRng, wilsonInterval } from '@oddscope/core';
import { analyzeSideBet, buildModel, createShoeRules, dealBaccarat, findPreset, ShuffledShoe } from '@oddscope/games';
import { ENGINE_VERSION } from '@oddscope/shared';
import { defineSession, replacementExperiment, shoePositionExperiment, shoeVsIid, tryExactSession } from '@oddscope/simulation';
import { PHASE4_SIDE_REFERENCES, registryRtpChecks } from './registryCheck';
import { exactReducedBaccarat, exactReducedDragonTiger } from './shoeChecks';

const lines: string[] = [];
const out = (s = '') => lines.push(s);
const pct = (x: number) => `${(100 * x).toFixed(4)}%`;
const interval = (l: number, u: number, format = (x: number) => x.toFixed(2)) => `[${format(l)}, ${format(u)}]`;
let checks = 0;
let failures = 0;
function check(ok: boolean): string {
  checks++;
  if (!ok) failures++;
  return ok ? '통과' : '**실패**';
}

out('# ODDSCOPE PHASE 4 — 유한 슈·사이드 베팅 검증');
out();
out(`엔진 ${ENGINE_VERSION} · ` + '생성 명령 `pnpm verify`');
out();
out('## 1. 축소 슈의 정확 열거');
out();
const baccarat = exactReducedBaccarat();
const dt = exactReducedDragonTiger();
out(`- 드래곤 타이거는 4장 순열 ${dt.n}개에서 첫 판과 둘째 판이 모든 결과에서 새 슈 확률과 같습니다. ${check(dt.rows.every((r) => r.fresh.equals(r.first) && r.first.equals(r.second)))}`);
out(`- 바카라는 A, 8, 10 각 4장인 슈의 순열 ${baccarat.n}개를 열거했습니다. 번과 컷이 없으면 둘째 판까지 항상 진행됩니다. 첫 판은 새 슈 정확 열거와 일치합니다. ${check(baccarat.rows.every((r) => r.fresh.equals(r.round1)))}`);
out(`- 컷 뒤 7장 가정에서 둘째 판에 도달한 순열은 ${baccarat.nWithCut}개입니다. 컷 적용 열의 차이는 도달한 슈만 집계한 결과입니다.`);
out();
out('| 결과 | 첫 판 | 둘째 판 | 둘째−첫째 | 컷 적용 둘째 판 | 컷 적용 둘째−첫째 |');
out('|---|---:|---:|---:|---:|---:|');
for (const r of baccarat.rows) out(`| ${r.outcome} | ${r.round1} | ${r.round2} | ${r.difference} | ${r.withCut} | ${r.cutDifference} |`);
out();
out(`이 구성에서 컷 없는 차이가 모두 0 ${check(baccarat.rows.every((r) => r.difference.equals(Rational.ZERO)))}. 컷 적용 차이가 순서대로 31/18942, 13/56826, 53/28413, −106/28413 ${check(baccarat.rows.map((r) => String(r.cutDifference)).join(',') === '31/18942,13/56826,53/28413,-106/28413')}.`);
out();

out('## 2. 8덱 바카라의 판 위치별 결과');
out();
const position = await shoePositionExperiment({ game: 'baccarat', trials: 40_000, seed: 47, positions: [1, 10, 35, 60, 75, 80] });
out(`무작위 슈 ${position.trials.toLocaleString('en-US')}개, 시드 ${position.seed}. 컷 뒤 ${position.rules.cutRemaining}장 및 번 적용은 연구 가정입니다. 번은 첫 카드와 그 값만큼 추가로 버립니다. 컷을 지난 판을 마치면 새 슈로 전환합니다.`);
out('번 전 새 슈의 정확 기준값과 해당 위치에 도달한 슈의 빈도를 비교합니다. 위치별 95% 구간은 개별 구간입니다. 조건부 범위는 별도로 표본추출한 슈에서 정확 열거한 확률의 관측 최솟값·최댓값입니다.');
out();
out('| 위치 | 결과 | 새 슈 기준 | 관측 n | 빈도 [95% CI] | 기준 포함 | 조건부 n | 조건부 평균 [95% CI] | 조건부 SD / 최솟값~최댓값 |');
out('|---:|---|---:|---:|---|---|---:|---|---|');
let nominal = 0;
let observed = 0;
const early = position.rows.filter((r) => r.position <= 75).flatMap((r) => r.outcomes);
const familyConfidence = 1 - 0.01 / early.length;
for (const row of position.rows) {
  for (const o of row.outcomes) {
    const e = o.estimate;
    const c = o.conditional;
    if (e) observed++;
    if (o.referenceInsideInterval) nominal++;
    out(`| ${row.position} | ${o.outcome} | ${pct(o.freshProbability)} | ${e?.n ?? '—'} | ${e ? `${pct(e.p)} ${interval(e.lower, e.upper, pct)}` : '—'} | ${o.referenceInsideInterval === null ? '—' : o.referenceInsideInterval ? '예' : '아니오'} | ${c?.n ?? '—'} | ${c ? `${pct(c.mean)} ${interval(c.lower, c.upper, pct)}` : '—'} | ${c ? `${pct(c.sd)} / ${interval(c.min, c.max, pct)}` : '—'} |`);
  }
}
out();
out(`개별 95% 구간 포함 ${nominal}/${observed}. 1~75판의 표에 나온 ${early.length}개 셀은 가족 단위 99% Bonferroni 구간으로 확인 ${check(early.every((o) => {
  if (!o.estimate) return false;
  const ci = wilsonInterval(o.estimate.k, o.estimate.n, familyConfidence);
  return ci.lower <= o.freshProbability && o.freshProbability <= ci.upper;
}))}. 80판은 도달 조건이 있는 비교로 별도 해석합니다.`);
out();

out('## 3. 같은 전략의 유한 슈 vs 독립 시행');
out();
const session = defineSession({ initialBankroll: 1_000_000, betId: 'player' });
session.stop.maxRounds = 60;
const comparison = await shoeVsIid({ config: { ...session, model: { game: 'baccarat' } }, sessions: 30_000, seed: 89 });
const dp = tryExactSession({ ...session, model: buildModel({ game: 'baccarat', shoe: {} }) });
out(`- ${comparison.sessions.toLocaleString('en-US')}쌍, 시드 ${comparison.seed}, 고정 1,000 단위 플레이어 베팅 60판, 시작자금 1,000,000. 같은 세션 인덱스의 RNG 시드를 양쪽에 적용했습니다.`);
out(`- 정확 DP 전환 ${check(dp.method === 'monte-carlo' && dp.reason === 'finite-shoe')} ${dp.method === 'monte-carlo' ? dp.message : ''}`);
out('- 평균과 분산의 95% 구간은 큰 표본의 정규 근사이며 차이는 쌍별 변동을 사용합니다. 손실확률 차이는 불일치 쌍에 대한 두 Wilson 구간을 결합한 보수적 구간입니다.');
out();
out('| 지표 | 독립 시행 [95% CI] | 유한 슈 [95% CI] | 유한 슈−독립 시행 [95% CI] |');
out('|---|---|---|---|');
const { iid, finiteShoe, difference } = comparison;
const display = (v: number, a: { lower: number; upper: number }, f = (x: number) => x.toFixed(2)) => `${f(v)} ${interval(a.lower, a.upper, f)}`;
out(`| 평균 손익 | ${display(iid.mean.mean, iid.mean)} | ${display(finiteShoe.mean.mean, finiteShoe.mean)} | ${display(difference.mean.mean, difference.mean)} |`);
out(`| 손익 분산 | ${display(iid.variance.value, iid.variance)} | ${display(finiteShoe.variance.value, finiteShoe.variance)} | ${display(difference.variance.value, difference.variance)} |`);
out(`| 손실 확률 | ${display(iid.loss.p, iid.loss, pct)} | ${display(finiteShoe.loss.p, finiteShoe.loss, pct)} | ${display(difference.loss.value, difference.loss, pct)} |`);
out();

out('## 4. 학습 실험과 같은 비복원 추출');
out();
const replacement = replacementExperiment({ decks: 1, maxK: 3, trials: 50_000, seed: 17 });
const redRules = createShoeRules(1, 'dragon-tiger');
const redCounts = replacement.map(() => ({ n: 0, hits: 0 }));
for (let i = 0; i < 50_000; i++) {
  const shoe = new ShuffledShoe(redRules, sessionRng(103, i));
  for (const r of redCounts) {
    r.n++;
    if (shoe.draw() % 4 >= 2) {
      r.hits++;
      break;
    }
  }
}
out('1덱 무작위 슈 50,000개, 슈 시드 103과 학습 실험 시드 17. 첫 k장이 검정인 경우 다음 카드가 빨강일 확률을 비교합니다.');
out();
out('| k | 정확 | ShuffledShoe n | ShuffledShoe [95% CI] | replacementExperiment n | replacementExperiment [95% CI] |');
out('|---:|---:|---:|---|---:|---|');
for (const r of replacement) {
  const count = redCounts[r.k]!;
  const e = estimateProportion(count.hits, count.n);
  const expected = new Rational(26, 52 - r.k).toNumber();
  out(`| ${r.k} | ${pct(expected)} | ${e.n} | ${display(e.p, e, pct)} | ${r.simulated.n} | ${display(r.simulated.p, r.simulated, pct)} |`);
  const within = (k: number, n: number) => {
    const ci = wilsonInterval(k, n, 0.99875);
    return ci.lower <= expected && expected <= ci.upper;
  };
  check(expected === r.withoutReplacement && within(e.k, e.n) && within(r.simulated.k, r.simulated.n));
}
out();
out('검사는 두 실험의 전체 8개 비교에 99% Bonferroni 구간을 적용합니다.');
out();

out('## 5. 사이드 베팅의 정확값과 몬테카를로');
out();
out('배당은 [Evolution 바카라 허브](https://games.evolution.com/live-casino/live-baccarat/), [노커미션 바카라](https://games.evolution.com/live-casino/live-baccarat/no-commission-baccarat/), [드래곤 타이거](https://games.evolution.com/live-casino/dragon-tiger/)에서 확인했습니다. 8덱 기준의 조합 수는 [바카라 페어 표](https://wizardofodds.com/games/baccarat/basics/), [뱅커 6 조합 표](https://wizardofodds.com/games/baccarat/appendix/6/) 및 카드별 8중복에서 대조합니다.');
out();
out('| 베팅 | 적중 | 하우스 엣지 | 표준편차 | 메인과 공분산 | 상관계수 | 정확값 대조 |');
out('|---|---:|---:|---:|---:|---:|---|');
for (const r of PHASE4_SIDE_REFERENCES) {
  const model = buildModel(findPreset(r.presetKey)!.spec);
  const x = analyzeSideBet(model, { mainBetId: r.main, sideBetId: r.side, rounds: [] });
  if (!x.available || !x.comparison.available) {
    out(`| ${r.side} | — | — | — | — | — | ${check(false)} |`);
    continue;
  }
  const p = new Rational(r.numerator, r.denominator);
  const ev = p.mul(new Rational(r.payout + 1)).sub(Rational.ONE).mul(new Rational(x.stake));
  out(`| ${r.side} | ${pct(x.side.pHit)} | ${pct(x.side.houseEdge)} | ${x.side.sd.toFixed(3)} | ${x.comparison.covariance.toFixed(4)} | ${x.comparison.correlation?.toFixed(5)} | ${check(x.side.pHitExact === p.toString() && x.side.evExact === ev.toString())} |`);
}
out();
out(`공개 RTP 표의 페어 두 행과 Evolution 수티드 타이 ${check(registryRtpChecks().filter((r) => r.betId.endsWith('-pair') || r.presetKey === 'dragontiger-evolution').every((r) => r.consistent))}. 베팅당 100 최소 단위로 계산했습니다.`);
out();
const pairModel = buildModel({ game: 'baccarat-player-banker-pair' });
const pairOpts = { mainBetId: 'banker', sideBetId: 'player-pair', seed: 31 };
const pair = analyzeSideBet(pairModel, pairOpts);
const pairMc = analyzeSideBet(pairModel, { ...pairOpts, rounds: [10], maxConvolutionOps: 0 });
if (pair.available && pair.cumulative.available && pairMc.available && pairMc.cumulative.available) {
  const mc = pairMc.cumulative.horizons[0];
  const exact = pair.cumulative.horizons[0];
  const same = exact?.method === 'exact' && mc?.method === 'monte-carlo' && mc.pLoss.lower <= exact.pLoss && exact.pLoss <= mc.pLoss.upper;
  out(`10판 손실 확률의 합성곱과 몬테카를로 대조 ${check(same)}.`);
  if (mc?.method === 'monte-carlo') out(`10판 교차검증 표본 ${mc.trials.toLocaleString('en-US')}개, 시드 ${mc.seed}, ${display(mc.pLoss.p, mc.pLoss, pct)}.`);
  out();
  out('| 플레이어 페어 판 수 | 신뢰도 | 손실 확률 | p01 / p05 / p50 / p95 |');
  out('|---:|---|---|---|');
  for (const h of pair.cumulative.horizons) {
    const loss = h.method === 'exact' ? pct(h.pLoss) : `${display(h.pLoss.p, h.pLoss, pct)}, n=${h.trials}`;
    const q = h.quantiles.map((v) => `${v.value}${'lower' in v ? ` ${interval(Number(v.lower), Number(v.upper), String)}` : ''}`).join(' / ');
    out(`| ${h.rounds} | ${h.confidence.level} | ${loss} | ${q} |`);
  }
} else {
  out(`누적 분포 ${check(false)}.`);
}
let dealtPair = 0;
const pairRules = createShoeRules(8, 'baccarat', { burn: false });
for (let i = 0; i < 30_000; i++) {
  const shoe = new ShuffledShoe(pairRules, sessionRng(59, i));
  if (dealBaccarat(() => shoe.draw()).playerPair) dealtPair++;
}
const dealt = estimateProportion(dealtPair, 30_000);
out();
out(`실제 카드 셔플로 페어 적중률 확인, 시드 59, n=${dealt.n}, ${display(dealt.p, dealt, pct)}. 6448/86320 포함 ${check(dealt.lower <= 6448 / 86320 && 6448 / 86320 <= dealt.upper)}.`);
out();
out(`## 검사 ${checks}건 · 실패 ${failures}건`);

const target = resolve(dirname(fileURLToPath(import.meta.url)), '../../../docs/reports/PHASE4-VERIFICATION.md');
mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, lines.join('\n') + '\n', 'utf8');
console.log(`PHASE4-VERIFICATION.md written: ${checks} checks, ${failures} failures`);
if (failures) process.exitCode = 1;
