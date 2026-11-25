/**
 * Generates docs/reports/PHASE2-VERIFICATION.md from live computations (run by `pnpm verify`).
 * Published reference values are quoted with their source; everything else is computed when the command runs.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Rational, estimateProportion } from '@oddscope/core';
import { MODEL_PRESETS, analyzeBet, buildModel, expectedSettledProfit, findBet, type ModelSpec } from '@oddscope/games';
import { ENGINE_VERSION } from '@oddscope/shared';
import { defineSession, exactSession, simulate, tryExactSession, type SessionConfig } from '@oddscope/simulation';
import { crossCheckStrategy, stopConfig } from './crosscheck';

const lines: string[] = [];
const out = (s = '') => lines.push(s);
const pct = (x: number, d = 4) => `${(x * 100).toFixed(d)}%`;
let failures = 0;
const check = (b: boolean) => {
  if (!b) failures++;
  return b ? '통과' : '**실패**';
};
const startedMs = performance.now();

out('# ODDSCOPE PHASE 2 — 신규 게임·엔진 확장 수학 검증 보고서 (자동 생성)');
out();
out(`- 생성 시각: ${new Date().toISOString()}`);
out(`- 엔진 버전: ${ENGINE_VERSION} · Node ${process.version} · ${process.platform}`);
out('- 생성 방법: `pnpm verify` (PHASE 1 보고서와 함께 재생성). 기준값은 모두 Wizard of Odds 해당 게임 페이지(2026-11-24 확인)의 인쇄값입니다.');
out();

// ------------------------------------------------------------------------------------------------
out('## 1. 게임별 하우스 엣지 — 엔진 정확값 vs 공개 기준값');
out();
const REF: { spec: ModelSpec; bet: string; published: number; digits: number; src: string }[] = [
  { spec: { game: 'roulette', variant: 'european' }, bet: 'red', published: 0.027027, digits: 6, src: 'roulette/basics (1/37)' },
  { spec: { game: 'roulette', variant: 'european' }, bet: 'straight-17', published: 0.027027, digits: 6, src: 'roulette/basics' },
  { spec: { game: 'roulette', variant: 'american' }, bet: 'red', published: 0.052632, digits: 6, src: 'roulette/basics (1/19)' },
  { spec: { game: 'roulette', variant: 'american' }, bet: 'first-five', published: 0.078947, digits: 6, src: 'roulette/basics (7.89%)' },
  { spec: { game: 'roulette', variant: 'french-la-partage' }, bet: 'red', published: 0.01351351, digits: 8, src: 'roulette/basics (French −0.01351351)' },
  { spec: { game: 'roulette', variant: 'french-en-prison' }, bet: 'red', published: 0.01387874, digits: 8, src: 'roulette/basics (single imprisonment −0.01387874)' },
  { spec: { game: 'sic-bo', paytable: 'macau' }, bet: 'big', published: 0.0278, digits: 4, src: 'sic-bo' },
  { spec: { game: 'sic-bo', paytable: 'macau' }, bet: 'total-4', published: 0.2917, digits: 4, src: 'sic-bo' },
  { spec: { game: 'sic-bo', paytable: 'macau' }, bet: 'total-9', published: 0.1898, digits: 4, src: 'sic-bo' },
  { spec: { game: 'sic-bo', paytable: 'macau' }, bet: 'any-triple', published: 0.3056, digits: 4, src: 'sic-bo' },
  { spec: { game: 'sic-bo', paytable: 'macau' }, bet: 'single-1', published: 0.0787, digits: 4, src: 'sic-bo' },
  { spec: { game: 'sic-bo', paytable: 'macau' }, bet: 'domino-1-2', published: 0.1667, digits: 4, src: 'sic-bo' },
  { spec: { game: 'sic-bo', paytable: 'atlantic-city' }, bet: 'total-4', published: 0.1528, digits: 4, src: 'sic-bo' },
  { spec: { game: 'sic-bo', paytable: 'atlantic-city' }, bet: 'triple-1', published: 0.162, digits: 4, src: 'sic-bo' },
  { spec: { game: 'sic-bo', paytable: 'atlantic-city' }, bet: 'double-1', published: 0.1852, digits: 4, src: 'sic-bo' },
  { spec: { game: 'dragon-tiger', variant: 'pragmatic' }, bet: 'dragon', published: 0.0373, digits: 4, src: 'dragon-tiger' },
  { spec: { game: 'dragon-tiger', variant: 'sa-gaming' }, bet: 'tie', published: 0.3277, digits: 4, src: 'dragon-tiger (8:1)' },
  { spec: { game: 'dragon-tiger', variant: 'deltin' }, bet: 'tie', published: 0.1783, digits: 4, src: 'dragon-tiger (10:1)' },
  { spec: { game: 'dragon-tiger', variant: 'pragmatic' }, bet: 'tie', published: 0.1036, digits: 4, src: 'dragon-tiger (11:1)' },
  { spec: { game: 'dragon-tiger', variant: 'pragmatic' }, bet: 'suited-tie', published: 0.1398, digits: 4, src: 'dragon-tiger (50:1)' },
  { spec: { game: 'dragon-tiger', variant: 'pragmatic' }, bet: 'dragon-big', published: 0.0769, digits: 4, src: 'dragon-tiger' },
  { spec: { game: 'fan-tan' }, bet: 'fan-1', published: 0.0375, digits: 4, src: 'fan-tan' },
  { spec: { game: 'fan-tan' }, bet: 'nim-1-2', published: 0.025, digits: 4, src: 'fan-tan' },
  { spec: { game: 'fan-tan' }, bet: 'kwok-1-2', published: 0.025, digits: 4, src: 'fan-tan' },
  { spec: { game: 'fan-tan' }, bet: 'nga-tan-1-2-3', published: 0.0125, digits: 4, src: 'fan-tan' },
  { spec: { game: 'fan-tan' }, bet: 'ssh-1-2-3', published: 0.0125, digits: 4, src: 'fan-tan' },
  { spec: { game: 'bac-bo' }, bet: 'player', published: 0.011265, digits: 6, src: 'bac-bo' },
  { spec: { game: 'bac-bo' }, bet: 'tie', published: 0.044753, digits: 6, src: 'bac-bo (표 기준, 출처 내부 불일치)' },
  { spec: { game: 'andar-bahar' }, bet: 'andar-090', published: 0.0215, digits: 4, src: 'andar-bahar' },
  { spec: { game: 'andar-bahar' }, bet: 'andar-085', published: 0.0472, digits: 4, src: 'andar-bahar' },
  { spec: { game: 'andar-bahar' }, bet: 'bahar-100', published: 0.03, digits: 4, src: 'andar-bahar' },
  { spec: { game: 'andar-bahar' }, bet: 'bahar-095', published: 0.0543, digits: 4, src: 'andar-bahar' },
  { spec: { game: 'baccarat-either-pair', options: { decks: 8 } }, bet: 'either-pair', published: 0.137099, digits: 6, src: 'baccarat/side-bets (8덱)' },
  { spec: { game: 'baccarat-either-pair', options: { decks: 6 } }, bet: 'either-pair', published: 0.145365, digits: 6, src: 'baccarat/side-bets (6덱)' },
];
out('| 모델 | 베팅 | 엔진 (정확값) | 공개값 | 허용 오차 | 판정 | 출처 |');
out('| --- | --- | --- | --- | --- | --- | --- |');
for (const r of REF) {
  const m = buildModel(r.spec);
  const he = analyzeBet(m, r.bet).houseEdge;
  const tol = 0.5 * 10 ** -r.digits + 1e-12;
  out(`| ${m.name.ko} | ${findBet(m, r.bet).name.ko} | ${pct(he, r.digits - 2 + 1)} | ${pct(r.published, r.digits - 2)} | ±${(tol * 100).toExponential(0)}%p | ${check(Math.abs(he - r.published) <= tol)} | ${r.src} |`);
}
out();

// ------------------------------------------------------------------------------------------------
out('## 2. 확률 합 = 1 (유리수 정확 합) 과 결과 공간');
out();
out('| 프리셋 | 결과 수 | 정확 합 | 모든 베팅 EV < 0 | 배당표 검증 상태 | 판정 |');
out('| --- | --- | --- | --- | --- | --- |');
for (const p of MODEL_PRESETS) {
  const m = buildModel(p.spec);
  const sum = m.outcomes.reduce((s, o) => s.add(o.exact!), Rational.ZERO);
  const allNeg = m.bets.every((b) => analyzeBet(m, b.id).ev < 0);
  out(`| ${p.short.ko} | ${m.outcomes.length} | ${sum.toString()} | ${allNeg ? '예' : '아니오'} | ${m.paytable?.status ?? '-'} | ${check(sum.equals(Rational.ONE) && allNeg)} |`);
}
out();

// ------------------------------------------------------------------------------------------------
out('## 3. 커미션·반올림을 반영한 실효 기대값');
out();
out('비율 지급(0.95배, 2.85배, 0.475배, 절반 손실 등)은 최소 단위 미만을 내림(하우스 유리)합니다. 아래는 베팅액별 실제 정산 기대값입니다.');
out();
out('| 모델 | 베팅 | 베팅액 | 이론 기대손익 | 실효 기대손익 (정산 반올림 포함) | 실효 엣지 |');
out('| --- | --- | --- | --- | --- | --- |');
const ROUNDING: [ModelSpec, string, number[]][] = [
  [{ game: 'baccarat' }, 'banker', [1_000, 1_010, 1_019]],
  [{ game: 'fan-tan' }, 'fan-1', [1_000, 1_007]],
  [{ game: 'fan-tan' }, 'nga-tan-1-2-3', [1_000, 1_003]],
  [{ game: 'roulette', variant: 'french-la-partage' }, 'red', [1_000, 1_001]],
  [{ game: 'dragon-tiger', variant: 'pragmatic' }, 'dragon', [1_000, 1_001]],
];
for (const [spec, bet, stakes] of ROUNDING) {
  const m = buildModel(spec);
  const ev = analyzeBet(m, bet).ev;
  for (const stake of stakes) {
    const eff = expectedSettledProfit(m, bet, stake);
    out(`| ${m.name.ko} | ${findBet(m, bet).name.ko} | ${stake.toLocaleString()} | ${(ev * stake).toFixed(4)} | ${eff.toFixed(4)} | ${pct(-eff / stake, 4)} |`);
  }
}
out();
out(`실효 기대손익 ≤ 이론 기대손익 (내림은 플레이어에게 불리): ${check(ROUNDING.every(([spec, bet, stakes]) => stakes.every((s) => expectedSettledProfit(buildModel(spec), bet, s) <= analyzeBet(buildModel(spec), bet).ev * s + 1e-9)))}`);
out();

// ------------------------------------------------------------------------------------------------
const MC = 20_000;
const rowCheck = (label: string, cfg: SessionConfig, sessions = MC, seed = 1) => {
  const r = crossCheckStrategy(cfg, sessions, seed);
  const ep = r.means.find((m) => m.label === 'E[profit]')!;
  const worstZ = Math.max(...r.proportions.map((p) => Math.abs(p.z)), ...r.means.map((m) => Math.abs(m.z)));
  out(`| ${label} | ${ep.exact.toFixed(2)} | ${ep.estimate.toFixed(2)} ± ${(1.96 * ep.se).toFixed(2)} | ${worstZ.toFixed(2)} | ${r.invariantZ.toFixed(2)} | ${r.dpIdentityError.toExponential(1)} | ${check(r.pass)} |`);
};
const head = () => {
  out('| 시나리오 | E[손익] 정확 (DP) | E[손익] MC ± 95% | 최대 \\|z\\| (종료 사유·평균) | 불변식 z | DP 항등식 오차 | 판정 |');
  out('| --- | --- | --- | --- | --- | --- | --- |');
};

out('## 4. 모든 신규 게임 모델의 세션 엔진 교차 검증 (정확 DP ⇄ 몬테카를로)');
out();
out(`각 프리셋의 기본 베팅, 플랫 100원, 자금 5,000원, 30회차, MC ${MC.toLocaleString()}세션. 판정 기준: |z| ≤ 4.5, 불변식 |z| ≤ 4, DP 항등식 E[손익] = E[Σ 회차별 조건부 기대손익] 오차 < 10⁻⁶.`);
out();
head();
for (const p of MODEL_PRESETS) {
  const cfg = defineSession({
    model: buildModel(p.spec),
    betId: p.defaultBet,
    initialBankroll: 5_000,
    baseUnit: 100,
    strategy: { id: 'flat' },
    stop: stopConfig({ maxRounds: 30 }),
    table: { minBet: 100, maxBet: null, chip: 100 },
  });
  rowCheck(p.short.ko, cfg);
}
out();

out('## 5. 같은 라운드의 복수 베팅 (상관관계 정확 반영)');
out();
head();
rowCheck(
  '유럽식 룰렛: 레드 (플랫) + 블랙 100 사이드',
  defineSession({ model: buildModel({ game: 'roulette', variant: 'european' }), betId: 'red', sideWagers: [{ betId: 'black', stake: 100 }], initialBankroll: 5_000, baseUnit: 100, strategy: { id: 'flat' }, stop: stopConfig({ maxRounds: 50 }), table: { minBet: 100, maxBet: null, chip: 100 } }),
);
rowCheck(
  '바카라: 뱅커 (마틴게일) + 이더 페어 100 사이드',
  defineSession({ model: buildModel({ game: 'baccarat-either-pair' }), betId: 'banker', sideWagers: [{ betId: 'either-pair', stake: 100 }], initialBankroll: 10_000, baseUnit: 1_000, strategy: { id: 'martingale' }, stop: stopConfig({ stopLoss: 8_000, maxRounds: 20 }), table: { minBet: 1_000, maxBet: null, chip: 100 }, policies: { insufficientFunds: 'bet-remaining' } as SessionConfig['policies'] }),
);
rowCheck(
  '식보 마카오: 빅 (피보나치) + 애니 트리플 100 사이드',
  defineSession({ model: buildModel({ game: 'sic-bo', paytable: 'macau' }), betId: 'big', sideWagers: [{ betId: 'any-triple', stake: 100 }], initialBankroll: 10_000, baseUnit: 100, strategy: { id: 'fibonacci' }, stop: stopConfig({ stopLoss: 5_000, maxRounds: 30 }), table: { minBet: 100, maxBet: null, chip: 100 }, policies: { insufficientFunds: 'bet-remaining' } as SessionConfig['policies'] }),
);
out();

// ------------------------------------------------------------------------------------------------
out('## 6. 손실 한도 적용 방식 비교 — 사전 예약 vs 라운드 후 판정');
out();
out('마틴게일, 플레이어 베팅, 자금 20,000, 손실 한도 5,000, 40회차. "사전 예약"은 바닥을 넘는 베팅을 줄이거나(남은 금액 베팅) 베팅 전에 종료하고, "라운드 후 판정"은 라운드가 끝난 뒤 손실을 확인합니다.');
out();
out('| 방식 | 자금 부족 정책 | 최대 실현 손실 (DP) | P(손실 한도) | P(자금 부족) | E[손익] | 손실 ≤ 한도 보장 |');
out('| --- | --- | --- | --- | --- | --- | --- |');
for (const [mode, pol] of [
  ['reserve', 'bet-remaining'],
  ['reserve', 'stop'],
  ['after-round', 'stop'],
] as const) {
  const cfg = defineSession({ betId: 'player', initialBankroll: 20_000, baseUnit: 1_000, strategy: { id: 'martingale' }, stop: stopConfig({ stopLoss: 5_000, stopLossMode: mode, maxRounds: 40 }), policies: { insufficientFunds: pol } as SessionConfig['policies'] });
  const dp = exactSession(cfg);
  const worst = 20_000 - Math.min(...dp.finalDistribution.keys());
  const guaranteed = worst <= 5_000;
  out(`| ${mode === 'reserve' ? '사전 예약' : '라운드 후 판정'} | ${pol === 'stop' ? '종료' : '남은 금액 베팅'} | ${worst.toLocaleString()} | ${pct(dp.reasonProbabilities.STOP_LOSS ?? 0, 2)} | ${pct(dp.reasonProbabilities.INSUFFICIENT_FUNDS ?? 0, 2)} | ${dp.expectedProfit.toFixed(2)} | ${mode === 'reserve' ? check(guaranteed) : guaranteed ? '예' : '아니오 (설계상 초과 가능)'} |`);
}
out();

out('## 7. 신규 전략·종료 조건 교차 검증 (정확 DP ⇄ 몬테카를로)');
out();
head();
const scen = (strategy: SessionConfig['strategy'], extra: Partial<SessionConfig['stop']> = {}) =>
  defineSession({ betId: 'player', initialBankroll: 20_000, baseUnit: 1_000, strategy, stop: stopConfig({ targetProfit: 5_000, stopLoss: 15_000, maxRounds: 25, ...extra }), policies: { insufficientFunds: 'bet-remaining' } as SessionConfig['policies'] });
rowCheck('1-3-2-6', scen({ id: '1-3-2-6' }), 40_000, 13);
rowCheck('사용자 정의 수열 [1,2,4] (패배→다음, 완료→종료)', scen({ id: 'sequence', params: { units: [1, 2, 4], onWin: 'reset', onLoss: 'next', onComplete: 'stop' } }), 40_000, 13);
rowCheck('복합: 플랫 → 2연패 후 달랑베르', scen({ id: 'composite', params: { phases: [{ strategy: { id: 'flat' }, switchWhen: { lossStreakAtLeast: 2 } }, { strategy: { id: 'dalembert' } }] } }), 40_000, 13);
rowCheck('플랫 + 트레일링 스톱 (+3,000 이후 2,000 반납 시 종료)', defineSession({ betId: 'player', initialBankroll: 20_000, baseUnit: 1_000, strategy: { id: 'flat' }, stop: stopConfig({ trailingStop: { activateAt: 3_000, giveBack: 2_000 }, stopLoss: 10_000, maxRounds: 60 }) }), 40_000, 12);
{
  const dp = exactSession(defineSession({ strategy: { id: 'no-play' } }));
  out(`| 플레이하지 않음 | ${dp.expectedProfit.toFixed(2)} | — | — | — | — | ${check(dp.expectedProfit === 0 && dp.reasonProbabilities.STRATEGY_DECLINED === 1)} |`);
}
out();

// ------------------------------------------------------------------------------------------------
out('## 8. 희귀 사건 추정');
out();
{
  const m = buildModel({ game: 'dragon-tiger', variant: 'pragmatic' });
  const p = analyzeBet(m, 'suited-tie').pWin;
  const one = (betId: string, sessions: number, seed: number, model = m) =>
    simulate({ config: defineSession({ model, betId, initialBankroll: 100, baseUnit: 100, strategy: { id: 'flat' }, stop: stopConfig({ maxRounds: 1 }), table: { minBet: 100, maxBet: null, chip: 100 } }), sessions, seed }).probabilities.profitPositive;
  const e = one('suited-tie', 50_000, 31);
  out(`- 드래곤 타이거 수티드 타이 (정확 p = ${pct(p, 4)}): 50,000세션 추정 ${e.display}, 95% Wilson ${pct(e.lower, 3)}–${pct(e.upper, 3)} → 정확값 포함 ${check(e.lower <= p && p <= e.upper)}`);
  const sb = buildModel({ game: 'sic-bo', paytable: 'macau' });
  const pt = analyzeBet(sb, 'triple-6').pWin;
  const z = estimateProportion(0, 200);
  out(`- 식보 특정 트리플 (정확 p = 1/216 = ${pct(pt, 4)}): 표본이 작아 0건이 관찰되면 "0%"가 아니라 단측 상한으로 표시합니다. 예: 200세션 0건 → ${z.display} (방법: ${z.method}).`);
}
out();

// ------------------------------------------------------------------------------------------------
out('## 9. 정확 DP 상태 공간과 몬테카를로 전환');
out();
out('브라우저에서는 정확 DP를 Worker에서 상태 150,000개·6초 예산으로 시도하고, 초과하면 몬테카를로 추정값으로 전환하며 화면에 사유를 표시합니다.');
out();
out('| 설정 | 결과 | 최대 상태 수 | 시간 |');
out('| --- | --- | --- | --- |');
const DP_CASES: [string, SessionConfig][] = [
  ['바카라 플랫, 자금 1,000,000 / 단위 10,000, 30회차', defineSession({ initialBankroll: 1_000_000, baseUnit: 10_000, strategy: { id: 'flat' }, stop: stopConfig({ targetProfit: 200_000, stopLoss: 500_000, maxRounds: 30 }), table: { minBet: 10_000, maxBet: 5_000_000, chip: 1_000 } })],
  ['같은 설정, 100회차', defineSession({ initialBankroll: 1_000_000, baseUnit: 10_000, strategy: { id: 'flat' }, stop: stopConfig({ targetProfit: 200_000, stopLoss: 500_000, maxRounds: 100 }), table: { minBet: 10_000, maxBet: 5_000_000, chip: 1_000 } })],
  ['룰렛 레드 마틴게일, 자금 100,000, 200회차', defineSession({ model: buildModel({ game: 'roulette', variant: 'european' }), betId: 'red', initialBankroll: 100_000, baseUnit: 1_000, strategy: { id: 'martingale' }, stop: stopConfig({ targetProfit: 20_000, stopLoss: 50_000, maxRounds: 200 }) })],
  ['라부셰르, 자금 1,000,000, 2,000회차', defineSession({ strategy: { id: 'labouchere' }, initialBankroll: 1_000_000, stop: stopConfig({ maxRounds: 2_000 }) })],
];
for (const [label, cfg] of DP_CASES) {
  const t = performance.now();
  const a = tryExactSession(cfg, { maxStates: 150_000, maxMillis: 6_000 });
  out(`| ${label} | ${a.method === 'exact' ? '정확값' : `몬테카를로 전환 (${a.reason === 'state-limit' ? '상태 수 초과' : '시간 초과'})`} | ${a.method === 'exact' ? a.result.maxLiveStates.toLocaleString() : '—'} | ${((performance.now() - t) / 1000).toFixed(2)} s |`);
}
out();

out('## 판정');
out();
out(failures === 0 ? '**모든 검증 항목 통과.**' : `**실패 ${failures}건** — 위 표의 실패 항목을 확인하세요.`);

const here = dirname(fileURLToPath(import.meta.url));
const target = resolve(here, '../../../docs/reports/PHASE2-VERIFICATION.md');
mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, lines.join('\n') + '\n', 'utf8');
console.log(`wrote ${target} — ${failures === 0 ? 'all checks passed' : `${failures} FAILED`} (${((performance.now() - startedMs) / 1000).toFixed(1)} s)`);
if (failures > 0) process.exitCode = 1;
