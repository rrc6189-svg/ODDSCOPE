/**
 * Generates docs/reports/PHASE1-VERIFICATION.md from live computations. Usage: pnpm verify
 * Every number in the report is computed when the command runs; nothing is typed in by hand
 * except the published reference values, which are quoted with their source.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Rational } from '@oddscope/core';
import { analyzeBet, baccaratCounts, createBaccaratModel } from '@oddscope/games';
import { ENGINE_VERSION } from '@oddscope/shared';
import {
  defineSession,
  exactSession,
  gamblersRuin,
  martingaleCycle,
  simulate,
} from '@oddscope/simulation';
import { runBenchmarks } from './bench';
import { P1_STRATEGIES, compareProportion, crossCheckStrategy, standardScenario, stopConfig } from './crosscheck';

const lines: string[] = [];
const out = (s = '') => lines.push(s);
const pct = (x: number, d = 4) => `${(x * 100).toFixed(d)}%`;
const num = (x: number, d = 2) => x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const ok = (b: boolean) => (b ? '통과' : '**실패**');
let failures = 0;
const check = (b: boolean) => {
  if (!b) failures++;
  return ok(b);
};

const started = new Date();
const startedMs = performance.now();
out('# ODDSCOPE PHASE 1 — 수학 검증 보고서 (자동 생성)');
out();
out(`- 생성 시각: ${started.toISOString()}`);
out(`- 엔진 버전: ${ENGINE_VERSION} · Node ${process.version} · ${process.platform}`);
out('- 생성 방법: `pnpm verify` — 이 문서의 모든 수치는 명령 실행 시점에 다시 계산됩니다.');
out();

// ------------------------------------------------------------------------------------------------
out('## 1. 바카라 8덱 — 정확 조합 열거 vs 공개 기준값');
out();
const PUB = {
  total: 4998398275503360n,
  bankerWins: 2292252566437888n,
  playerWins: 2230518282592256n,
  ties: 475627426473216n,
  bankerWinsWithSix: 269232304455680n,
};
const t0 = performance.now();
const c = baccaratCounts(8);
const enumMs = performance.now() - t0;
out('기준값 출처: [Wizard of Odds — Baccarat basics, Eight-Deck Analysis](https://wizardofodds.com/games/baccarat/basics/), [Appendix 6](https://wizardofodds.com/games/baccarat/appendix/6/) (2026-11-23 확인).');
out();
out('| 항목 | ODDSCOPE 엔진 (정수) | 공개 기준값 | 판정 |');
out('| --- | --- | --- | --- |');
for (const [k, label] of [
  ['total', '전체 조합 수'],
  ['bankerWins', '뱅커 승'],
  ['playerWins', '플레이어 승'],
  ['ties', '타이'],
  ['bankerWinsWithSix', '뱅커 6으로 승'],
] as const) {
  out(`| ${label} | ${c[k].toLocaleString('en-US')} | ${PUB[k].toLocaleString('en-US')} | ${check(c[k] === PUB[k])} (정수 일치) |`);
}
out();
out(`열거 시간: ${enumMs.toFixed(0)} ms (최초 1회 계산 후 캐시).`);
out();
const m = createBaccaratModel();
const nc = createBaccaratModel({ variant: 'no-commission' });
const m9 = createBaccaratModel({ tiePays: 9 });
const prob = (id: string) => new Rational(id === 'B' ? c.bankerWins : id === 'P' ? c.playerWins : c.ties, c.total);
out('| 지표 | 정확값 (유리수 → 소수) | 공개값 | 판정 (소수 6자리) |');
out('| --- | --- | --- | --- |');
const rows: [string, number, number][] = [
  ['P(뱅커 승)', prob('B').toNumber(), 0.458597],
  ['P(플레이어 승)', prob('P').toNumber(), 0.446247],
  ['P(타이)', prob('T').toNumber(), 0.095156],
  ['하우스 엣지 — 뱅커 (5% 커미션)', analyzeBet(m, 'banker').houseEdge, 0.010579],
  ['하우스 엣지 — 플레이어', analyzeBet(m, 'player').houseEdge, 0.012351],
  ['하우스 엣지 — 타이 8:1', analyzeBet(m, 'tie').houseEdge, 0.143596],
  ['하우스 엣지 — 노커미션 뱅커 (6 승리 1:2)', analyzeBet(nc, 'banker').houseEdge, 0.014581],
];
for (const [label, v, pub] of rows) {
  out(`| ${label} | ${v.toFixed(10)} | ${pub.toFixed(6)} | ${check(Math.abs(v - pub) < 5e-7)} |`);
}
out(`| 하우스 엣지 — 타이 9:1 (참고) | ${analyzeBet(m9, 'tie').houseEdge.toFixed(10)} | — | 계산값 |`);
out();
out('모델 가정: 각 라운드는 새 슈와 같은 고정 확률의 독립 시행입니다(카드 제거 효과 미반영, 향후 확장). 타이는 뱅커·플레이어 베팅에 push. 커미션의 1원 미만은 내림(하우스 유리).');
out();

// ------------------------------------------------------------------------------------------------
const model = m;
const pP = model.outcomes.find((o) => o.id === 'PLAYER')!.probability;
const pB = model.outcomes.filter((o) => o.id.startsWith('BANKER')).reduce((s, o) => s + o.probability, 0);
const pT = 1 - pP - pB;

out("## 2. 해석해 ⇄ DP ⇄ 몬테카를로 — 도박사의 파산 (플랫 1,000원, 플레이어, 10단위 → 0 또는 20단위)");
out();
{
  const cfg = defineSession({ model, betId: 'player', initialBankroll: 10_000, stop: stopConfig({ targetProfit: 10_000, maxRounds: 3000 }) });
  const a = gamblersRuin({ pWin: pP, pLoss: pB, start: 10, target: 20 });
  const dp = exactSession(cfg);
  const s = simulate({ config: cfg, sessions: 100_000, seed: 20261123, collect: { bandSessions: 0, samplePaths: 0 } });
  const cmp = compareProportion('target', a.pTarget, s, 'TARGET_REACHED');
  out('| 지표 | 해석해 | DP 정확해 | 몬테카를로 (n = 100,000, 95% CI) | 판정 |');
  out('| --- | --- | --- | --- | --- |');
  out(`| P(목표 도달) | ${pct(a.pTarget)} | ${pct(dp.reasonProbabilities.TARGET_REACHED!)} | ${pct(cmp.estimate)} [${pct(cmp.lower)}, ${pct(cmp.upper)}] | ${check(Math.abs(dp.reasonProbabilities.TARGET_REACHED! - a.pTarget) < 1e-9 && cmp.pass)} |`);
  out(`| E[회차] | ${num(a.expectedRounds)} | ${num(dp.expectedRounds)} | ${num(s.rounds.mean)} ± ${num(1.96 * s.rounds.se)} | ${check(Math.abs(dp.expectedRounds - a.expectedRounds) < 1e-6 && Math.abs(s.rounds.mean - a.expectedRounds) < 4.5 * s.rounds.se)} |`);
  out(`| E[손익] (원) | — | ${num(dp.expectedProfit)} | ${num(s.profit.mean)} ± ${num(1.96 * s.profit.se)} | ${check(Math.abs(s.profit.mean - dp.expectedProfit) < 4.5 * s.profit.se)} |`);
  out(`| −HE × E[누적 베팅] (원) | — | ${num(-analyzeBet(model, 'player').houseEdge * dp.expectedWagered)} | — | ${check(Math.abs(dp.expectedProfit + analyzeBet(model, 'player').houseEdge * dp.expectedWagered) < 1e-6)} |`);
  out();
}

out('## 3. 마틴게일 사이클 — 해석해 ⇄ DP ⇄ 몬테카를로 (플레이어, 127단위 = 7단계, 목표 +1단위)');
out();
{
  const cfg = defineSession({
    model,
    betId: 'player',
    initialBankroll: 127_000,
    strategy: { id: 'capped-martingale', params: { lossStreakCap: 7, onLossStreakCap: 'stop' } },
    stop: stopConfig({ targetProfit: 1000, maxRounds: 10_000 }),
  });
  const a = martingaleCycle({ pWin: pP, pLoss: pB, levels: 7 });
  const dp = exactSession(cfg);
  const s = simulate({ config: cfg, sessions: 200_000, seed: 7, collect: { bandSessions: 0, samplePaths: 0 } });
  const cmp = compareProportion('fail', a.pFail, s, 'BANKRUPT');
  out('| 지표 | 해석해 | DP 정확해 | 몬테카를로 (n = 200,000) | 판정 |');
  out('| --- | --- | --- | --- | --- |');
  out(`| P(사이클 실패 = 7연패) | ${pct(a.pFail)} | ${pct(dp.reasonProbabilities.BANKRUPT!)} | ${pct(cmp.estimate)} [${pct(cmp.lower)}, ${pct(cmp.upper)}] | ${check(Math.abs(dp.reasonProbabilities.BANKRUPT! - a.pFail) < 1e-12 && cmp.pass)} |`);
  out(`| E[손익] (단위) | ${a.evPerCycle.toFixed(6)} | ${(dp.expectedProfit / 1000).toFixed(6)} | ${(s.profit.mean / 1000).toFixed(4)} ± ${((1.96 * s.profit.se) / 1000).toFixed(4)} | ${check(Math.abs(dp.expectedProfit / 1000 - a.evPerCycle) < 1e-9 && Math.abs(s.profit.mean - dp.expectedProfit) < 4.5 * s.profit.se)} |`);
  out(`| E[누적 베팅] (단위, push 포함) | ${(a.expectedWageredPerCycle / (1 - pT)).toFixed(6)} | ${(dp.expectedWagered / 1000).toFixed(6)} | ${(s.wagered.mean / 1000).toFixed(4)} | ${check(Math.abs(dp.expectedWagered / 1000 - a.expectedWageredPerCycle / (1 - pT)) < 1e-9)} |`);
  out();
  out(`참고: 해석해의 누적 베팅(결정된 베팅만) ${a.expectedWageredPerCycle.toFixed(4)}단위 ÷ (1 − P(타이)) = push 라운드의 베팅액까지 포함한 값. 엔진은 push 라운드의 베팅도 누적 베팅액으로 집계합니다.`);
  out();
  const cfg20 = { ...cfg, stop: stopConfig({ targetProfit: 20_000, maxRounds: 600 }) };
  const dp20 = exactSession(cfg20);
  out(`**목표 달성 확률 ≠ 기대수익 (DP 정확해)**: 같은 설정에서 목표 +20단위 → P(목표 달성) = ${pct(dp20.reasonProbabilities.TARGET_REACHED!, 2)}, E[손익] = ${num(dp20.expectedProfit, 0)}원 (음수), E[누적 베팅] = ${num(dp20.expectedWagered, 0)}원.`);
  out();
}

out('## 4. 전략별 교차 검증 — DP 정확해 ⇄ 몬테카를로');
out();
out('시나리오: 8덱 바카라 뱅커 베팅(0.95 지급 + 내림), 자금 20,000원, 기본 단위 1,000원, 목표 +5,000원, 손실 한도 15,000원, 최대 25회차, 잔액 부족 시 남은 금액 베팅. 몬테카를로 n = 50,000, 시드 고정. 판정 기준: 모든 확률·평균이 |z| ≤ 4.5, 일반화 불변식 |z| ≤ 4, DP 항등식 오차 < 10⁻⁶.');
out();
out('| 전략 | P(목표) 정확 | P(목표) MC [95% CI] | P(손실 한도) 정확 | P(손실 한도) MC | E[손익] 정확 (원) | E[손익] MC ± 1.96·SE | 불변식 z | 판정 |');
out('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
for (const strategy of P1_STRATEGIES) {
  const r = crossCheckStrategy(standardScenario(strategy), 50_000, 99);
  const t = r.proportions.find((p) => p.label === 'TARGET_REACHED');
  const sl = r.proportions.find((p) => p.label === 'STOP_LOSS');
  const ep = r.means.find((x) => x.label === 'E[profit]')!;
  const fmt = (p?: (typeof r.proportions)[number]) => (p ? pct(p.exact, 2) : '0');
  const fmtMc = (p?: (typeof r.proportions)[number]) => (p ? `${pct(p.estimate, 2)} [${pct(p.lower, 2)}, ${pct(p.upper, 2)}]` : '—');
  out(`| ${strategy.id} | ${fmt(t)} | ${fmtMc(t)} | ${fmt(sl)} | ${sl ? pct(sl.estimate, 2) : '—'} | ${num(ep.exact)} | ${num(ep.estimate)} ± ${num(1.96 * ep.se)} | ${r.invariantZ.toFixed(2)} | ${check(r.pass)} |`);
}
out();
out('켈리·분수 켈리: 음수 기대값에서 최적 베팅액이 0이므로 첫 라운드 전에 STRATEGY_DECLINED로 종료되며, 손익 0이 정확값입니다.');
out();

out('## 5. 신뢰구간 포함률 (CI coverage)');
out();
{
  const small = defineSession({ betId: 'banker', initialBankroll: 10_000, strategy: { id: 'martingale' }, stop: stopConfig({ targetProfit: 3000, maxRounds: 30 }) });
  const exact = exactSession(small).reasonProbabilities.TARGET_REACHED!;
  const runs = 1000;
  let covered = 0;
  for (let i = 0; i < runs; i++) {
    const s = simulate({ config: small, sessions: 400, seed: 100_000 + i, collect: { bandSessions: 0, samplePaths: 0 } });
    const e = s.reasons.TARGET_REACHED;
    if (e.lower <= exact && exact <= e.upper) covered++;
  }
  const rate = covered / runs;
  out(`마틴게일·뱅커·목표 +3,000원·30회차, 정확값 P(목표) = ${pct(exact, 3)}. 독립 실행 ${runs}회(각 400세션)에서 95% Wilson 구간이 정확값을 포함한 비율: **${pct(rate, 1)}** (기대 95%, 허용 93.0–97.0%) → ${check(rate >= 0.93 && rate <= 0.97)}`);
  out();
}

out('## 6. 성능 (단일 스레드, 이 컴퓨터)');
out();
out('| 시나리오 | 세션 | 총 라운드 | 시간 | 처리량 |');
out('| --- | --- | --- | --- | --- |');
for (const b of runBenchmarks()) {
  out(`| ${b.label} | ${b.sessions.toLocaleString()} | ${Math.round(b.rounds).toLocaleString()} | ${(b.ms / 1000).toFixed(2)} s | ${(b.roundsPerSecond / 1e6).toFixed(2)} M rounds/s |`);
}
out();
out('브라우저 Web Worker 풀의 병렬 실행과 단일·병렬 결과 일치는 PHASE 2에서 실제 브라우저로 검증했습니다 (docs/reports/PHASE2-DEVELOPMENT-REPORT.md).');
out();

out('## 판정');
out();
out(failures === 0 ? '**모든 검증 항목 통과.**' : `**실패 ${failures}건** — 위 표의 실패 항목을 확인하세요.`);

const here = dirname(fileURLToPath(import.meta.url));
const target = resolve(here, '../../../docs/reports/PHASE1-VERIFICATION.md');
mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, lines.join('\n') + '\n', 'utf8');
console.log(`wrote ${target} — ${failures === 0 ? 'all checks passed' : `${failures} FAILED`} (${((performance.now() - startedMs) / 1000).toFixed(1)} s)`);
if (failures > 0) process.exitCode = 1;
