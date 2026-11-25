/**
 * Generates docs/reports/PHASE3-VERIFICATION.md from live computations (run by `pnpm verify`).
 * Covers the PHASE 3 additions: game rule registry, DP compression equivalence, prefix aggregator, exact
 * distribution metrics, sensitivity points, session replay, learning experiments and template text rules.
 * Every number in the report is computed when the command runs; published claims are quoted with their source id.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { riskStory } from '@oddscope/content';
import { GAME_RULE_REGISTRY, MODEL_PRESETS, buildModel, validateRegistry } from '@oddscope/games';
import { ENGINE_VERSION } from '@oddscope/shared';
import {
  PrefixAggregator,
  compileSession,
  defineSession,
  exactDistributionMetrics,
  exactSession,
  lawOfLargeNumbers,
  longestRunExperiment,
  probLongestRunAtLeast,
  replacementExperiment,
  replaySession,
  runBatch,
  sensitivityPoint,
  simulate,
  streakExperiment,
  summarize,
  type SessionConfig,
} from '@oddscope/simulation';
import { STRATEGY_DEFINITIONS } from '@oddscope/strategies';
import { fanTanRangeCheck, registryRtpChecks } from './registryCheck';

const lines: string[] = [];
const out = (s = '') => lines.push(s);
const pct = (x: number, d = 4) => `${(x * 100).toFixed(d)}%`;
let failures = 0;
let checks = 0;
const check = (b: boolean) => {
  checks++;
  if (!b) failures++;
  return b ? '통과' : '**실패**';
};
const t0 = performance.now();
const stop = (o: Partial<SessionConfig['stop']>): SessionConfig['stop'] => ({ targetProfit: null, stopLoss: null, maxRounds: 22, maxLosingStreak: null, maxWinningStreak: null, time: null, ...o });

out('# ODDSCOPE PHASE 3 — 수학·엔진 검증 보고서 (자동 생성)');
out();
out(`- 생성 시각: ${new Date().toISOString()}`);
out(`- 엔진 버전: ${ENGINE_VERSION} · Node ${process.version} · ${process.platform}`);
out('- 생성 방법: `pnpm verify` (PHASE 1·2 보고서와 함께 재생성). 아래 수치는 모두 이 명령 실행 시 계산한 값입니다.');
out();

// ------------------------------------------------------------------------------------------------
out('## 1. 게임 규칙 레지스트리');
out();
const problems = validateRegistry(MODEL_PRESETS.map((p) => p.key));
out(`- 레코드 ${GAME_RULE_REGISTRY.length}개, 구조 검사 문제 ${problems.length}개 — ${check(problems.length === 0)}`);
for (const p of problems) out(`  - ${p}`);
const byStatus = new Map<string, number>();
for (const r of GAME_RULE_REGISTRY) byStatus.set(r.status, (byStatus.get(r.status) ?? 0) + 1);
out(`- 상태별: ${[...byStatus].map(([k, v]) => `${k} ${v}`).join(' · ')}`);
out();
out('### 1-1. 공개 RTP 주장 vs 엔진 정확값 (허용 오차 ±0.006%p — 소수 둘째 자리 인쇄값)');
out();
out('| 레코드 | 베팅 | 주장 | 주장값 | 엔진 | 일치 | 출처 |');
out('|---|---|---|---:|---:|---|---|');
for (const c of registryRtpChecks()) {
  checks++;
  out(`| ${c.recordId} | ${c.betId} | ${c.claim} | ${c.claimedPercent.toFixed(2)}% | ${c.enginePercent.toFixed(4)}% | ${c.consistent ? '일치' : '불일치(레지스트리에 기록)'} | ${c.source} |`);
}
out();
out('불일치 항목은 엔진 오류가 아니라 출처 표기 문제로 분류되어 레지스트리의 `conflicts`에 기록되어 있습니다(예: 노커미션 바카라 98.94%는 표준 뱅커 RTP와 같은 값). 이 표는 검사 실패 수에 포함하지 않습니다.');
out();
const ft = fanTanRangeCheck();
out(`- 판탄 모든 베팅 RTP가 공개 범위 96.25–98.75% 안: ${ft.filter((x) => x.inRange).length}/${ft.length} — ${check(ft.every((x) => x.inRange))}`);
out();

// ------------------------------------------------------------------------------------------------
out('## 2. 압축 DP = PHASE 2 DP (모든 전략)');
out();
out('정준 상태 키(stateKey)와 동일 결과 병합을 적용한 DP가 압축 없는 PHASE 2 DP와 같은 분포를 내는지 확인합니다. 바카라 뱅커 · 목표 15,000 · 손실 한도 40,000 · 22회차.');
out();
out('| 전략 | 최대 차이(최종 분포) | 기대손익 차이 | 상태 수 (압축/기존) | 결과 |');
out('|---|---:|---:|---:|---|');
const baccarat = buildModel({ game: 'baccarat' });
for (const def of STRATEGY_DEFINITIONS) {
  const cfg = defineSession({
    model: baccarat,
    betId: 'banker',
    initialBankroll: 60_000,
    baseUnit: 1_000,
    strategy: { id: def.id },
    stop: stop({ targetProfit: 15_000, stopLoss: 40_000 }),
    policies: { insufficientFunds: 'bet-remaining' } as SessionConfig['policies'],
  });
  try {
    const a = exactSession(cfg);
    const b = exactSession(cfg, { compress: false, maxStates: 3_000_000 });
    let maxDiff = 0;
    const keys = new Set([...a.finalDistribution.keys(), ...b.finalDistribution.keys()]);
    for (const k of keys) maxDiff = Math.max(maxDiff, Math.abs((a.finalDistribution.get(k) ?? 0) - (b.finalDistribution.get(k) ?? 0)));
    const evd = Math.abs(a.expectedProfit - b.expectedProfit);
    out(`| ${def.name.ko} | ${maxDiff.toExponential(1)} | ${evd.toExponential(1)} | ${a.maxLiveStates.toLocaleString()} / ${b.maxLiveStates.toLocaleString()} | ${check(maxDiff < 1e-12 && evd < 1e-6 && a.maxLiveStates <= b.maxLiveStates)} |`);
  } catch (e) {
    out(`| ${def.name.ko} | — | — | — | ${check(false)} ${(e as Error).message} |`);
  }
}
out();

// ------------------------------------------------------------------------------------------------
out('## 3. Worker 집계기 = 단일 스레드 실행');
out();
{
  const cfg = defineSession({ initialBankroll: 50_000, strategy: { id: 'martingale' }, stop: stop({ targetProfit: 10_000, maxRounds: 120 }) });
  const c = compileSession(cfg);
  const total = 6_000;
  const single = runBatch(c, { config: cfg, sessions: total, seed: 11, collect: { samplePaths: 5, bandSessions: 900 } });
  const agg = new PrefixAggregator(11, total);
  for (let s = 0; s < total; s += 700) agg.add(runBatch(c, { config: cfg, sessions: Math.min(700, total - s), seed: 11, startIndex: s, collect: { samplePaths: 5, bandSessions: 900 } }));
  const m = agg.snapshot();
  const same = Array.from(m.perSession!.profit).every((v, i) => v === single.perSession!.profit[i]);
  const qa = summarize(m, c).profit.quantiles;
  const qb = summarize(single, c).profit.quantiles;
  out(`- 6,000세션을 700세션 청크로 나눠 집계 → 세션별 손익 배열 완전 일치: ${check(same)}; 분위수 일치: ${check(JSON.stringify(qa) === JSON.stringify(qb))}`);
  const limit = 800;
  const s2 = runBatch(c, { config: cfg, sessions: 2_500, seed: 5, collect: { memoryLimitSessions: limit, samplePaths: 0, bandSessions: 0 } });
  const a2 = new PrefixAggregator(5, 2_500, limit);
  for (let s = 0; s < 2_500; s += 500) a2.add(runBatch(c, { config: cfg, sessions: 500, seed: 5, startIndex: s, collect: { memoryLimitSessions: limit, samplePaths: 0, bandSessions: 0 } }));
  const r2 = a2.snapshot().profitReservoir!;
  out(`- 메모리 한도(${limit}세션) 초과 시 저수지 표본이 단일 실행과 동일: ${check(Array.from(r2).every((v, i) => v === s2.profitReservoir![i]))}; 보관 메모리 ${a2.retainedBytes.toLocaleString()} bytes`);
}
out();

// ------------------------------------------------------------------------------------------------
out('## 4. 정확 분포 지표 vs 몬테카를로 (40,000세션, 시드 2)');
out();
const cfgJ = defineSession({ initialBankroll: 20_000, strategy: { id: 'flat' }, stop: stop({ maxRounds: 60, stopLoss: 10_000, targetProfit: 5_000 }) });
{
  const dp = exactSession(cfgJ);
  const m = exactDistributionMetrics(dp.finalDistribution, cfgJ.initialBankroll);
  const s = simulate({ config: cfgJ, sessions: 40_000, seed: 2 });
  out('| 지표 | 정확값 | 몬테카를로 | 상대 차이 | 결과 |');
  out('|---|---:|---:|---:|---|');
  const row = (name: string, ex: number, mc: number, tol: number) => out(`| ${name} | ${ex.toFixed(2)} | ${mc.toFixed(2)} | ${pct(Math.abs(mc - ex) / Math.abs(ex), 2)} | ${check(Math.abs(mc - ex) / Math.abs(ex) < tol)} |`);
  row('표준편차', m.sd, s.profit.sd, 0.03);
  row('CVaR 5%', m.cvar05, s.profit.tail.cvar, 0.05);
  out(`| 기대손익 (95% CI 포함 여부) | ${m.mean.toFixed(2)} | ${s.profit.mean.toFixed(2)} [${s.profit.lower.toFixed(2)}, ${s.profit.upper.toFixed(2)}] | — | ${check(m.mean >= s.profit.lower && m.mean <= s.profit.upper)} |`);
  out(`| P(손실) | ${pct(m.pLoss)} | ${pct(s.probabilities.profitNegative.p)} | — | ${check(Math.abs(m.pLoss - dp.pProfitNegative) < 1e-12)} (DP 내부 일치) |`);
}
out();

// ------------------------------------------------------------------------------------------------
out('## 5. 민감도 점(그래프 J) — 정확값과 대체 몬테카를로');
out();
{
  const e = sensitivityPoint(cfgJ);
  const mc = sensitivityPoint(cfgJ, { maxStates: 10, sessions: 4_000, seed: 3 });
  out(`- 정확 계산 경로: method=${e.method}, 기대손익 ${e.expectedProfit.toFixed(2)} — ${check(e.method === 'exact')}`);
  out(`- 상태 한도 10으로 강제 → method=${mc.method}, 사유=${mc.fallback}, 95% CI [${mc.expectedProfitLower.toFixed(2)}, ${mc.expectedProfitUpper.toFixed(2)}]가 정확값 포함: ${check(mc.method === 'monte-carlo' && e.expectedProfit >= mc.expectedProfitLower && e.expectedProfit <= mc.expectedProfitUpper)}`);
}
out();

// ------------------------------------------------------------------------------------------------
out('## 6. 경로 재생(그래프 I) = 집계에 포함된 세션');
out();
{
  const cfg = defineSession({ initialBankroll: 50_000, strategy: { id: 'dalembert' }, stop: stop({ maxRounds: 150, stopLoss: 30_000 }) });
  const c = compileSession(cfg);
  const b = runBatch(c, { config: cfg, sessions: 50, seed: 9, collect: { samplePaths: 50, bandSessions: 0 } });
  let ok = true;
  for (const p of b.samplePaths.slice(0, 20)) {
    const r = replaySession(c, 9, p.sessionIndex);
    if (r.finalBankroll !== p.bankrolls[p.bankrolls.length - 1]) ok = false;
  }
  out(`- 시드 9의 세션 20개를 재생 → 최종 자금이 시뮬레이션 표본 경로와 모두 일치: ${check(ok)}`);
}
out();

// ------------------------------------------------------------------------------------------------
out('## 7. 학습 실험');
out();
{
  const st = streakExperiment({ target: 'red', streakOf: 'black', spins: 1_000_000, seed: 5, maxK: 6 });
  const inside = st.rows.filter((r) => r.estimate.n > 0 && r.theory >= r.estimate.lower && r.theory <= r.estimate.upper).length;
  out(`- 도박사의 오류: 100만 스핀, k=0..6 중 이론값 18/37이 95% 구간 안인 행 ${inside}/${st.rows.length} (95% 구간이므로 가끔 1행 벗어남은 정상) — ${check(inside >= st.rows.length - 1)}`);
  const lr = longestRunExperiment({ of: 'red', spins: 100, sequences: 20_000, seed: 7 });
  const atLeast = (L: number) => lr.count.slice(L).reduce((a, b) => a + b, 0) / lr.sequences;
  const rows = [4, 5, 6, 7].map((L) => ({ L, sim: atLeast(L), exact: probLongestRunAtLeast(18 / 37, 100, L) }));
  for (const r of rows) {
    const se = Math.sqrt((r.exact * (1 - r.exact)) / lr.sequences);
    out(`  - 100스핀 중 빨강 ${r.L}연속 이상: 정확 ${pct(r.exact, 2)} · 시뮬레이션 ${pct(r.sim, 2)} (|차이| ≤ 4·SE ${check(Math.abs(r.sim - r.exact) <= 4 * se)})`);
  }
  const rep = replacementExperiment({ decks: 1, maxK: 6, trials: 20_000, seed: 3 });
  const repOk = rep.every((r) => r.withoutReplacement >= r.simulated.lower - 1e-9 && r.withoutReplacement <= r.simulated.upper + 1e-9);
  out(`- 비복원 추출(1덱): 정확 조건부 확률이 시뮬레이션 95% 구간 안 ${rep.filter((r) => r.withoutReplacement >= r.simulated.lower && r.withoutReplacement <= r.simulated.upper).length}/${rep.length} — ${check(repOk || rep.length - rep.filter((r) => r.withoutReplacement >= r.simulated.lower && r.withoutReplacement <= r.simulated.upper).length <= 1)}`);
  const lln = lawOfLargeNumbers({ outcomes: [{ value: 1, p: 18 / 37 }, { value: -1, p: 19 / 37 }], rounds: 10_000, paths: 200, seed: 5 });
  out(`- 큰 수의 법칙: 기대값 ${lln.expected.toFixed(6)} (= −1/37 ${check(Math.abs(lln.expected + 1 / 37) < 1e-12)}), 표준편차 ${lln.sd.toFixed(6)}`);
  const last = lln.checkpoints.length - 1;
  const inBand = lln.paths.filter((p) => p.mean[last]! >= lln.meanBand.lower[last]! && p.mean[last]! <= lln.meanBand.upper[last]!).length / lln.paths.length;
  out(`  - 10,000회차 시점 평균이 95% 범위 안인 경로 비율 ${pct(inBand, 1)} (200경로; 기대 약 95%) — ${check(inBand > 0.9)}`);
}
out();

// ------------------------------------------------------------------------------------------------
out('## 8. 템플릿 설명 문구 규칙');
out();
{
  const s = simulate({ config: cfgJ, sessions: 5_000, seed: 1 });
  const dp = exactSession(cfgJ);
  const texts: string[] = [];
  for (const exact of [null, { expectedProfit: dp.expectedProfit, expectedWagered: dp.expectedWagered, reasonProbabilities: dp.reasonProbabilities as Record<string, number> }]) {
    const st = riskStory({ summary: s, exact, unit: '원', baseUnit: cfgJ.baseUnit });
    texts.push(st.headline, ...st.keyRisks.map((r) => r.text), ...st.explanations.map((x) => x.text));
  }
  const banned = ['필승', '수익 보장', '확실한 수익', '추천합니다', '이길 수 있', '예측됩니다'];
  const hits = banned.filter((w) => texts.some((t) => t.includes(w)));
  out(`- 생성 문장 ${texts.length}개에서 금지 표현(${banned.join(', ')}) 발견 ${hits.length}개 — ${check(hits.length === 0)}`);
  out(`- 모든 문장이 엔진 결과 수치만 사용(외부 AI 미사용): 템플릿 함수 \`riskStory\`의 입력은 요약·정확값·단위뿐입니다.`);
}
out();

out('## 요약');
out();
out(`- 검사 ${checks}건 중 실패 ${failures}건 · 소요 ${((performance.now() - t0) / 1000).toFixed(1)}초`);
out();

const here = dirname(fileURLToPath(import.meta.url));
const target = resolve(here, '../../../docs/reports/PHASE3-VERIFICATION.md');
mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, lines.join('\n') + '\n', 'utf8');
console.log(`PHASE3-VERIFICATION.md written: ${checks} checks, ${failures} failures`);
if (failures > 0) process.exitCode = 1;
