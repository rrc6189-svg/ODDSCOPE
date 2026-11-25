/**
 * Single-thread throughput benchmark. Usage: pnpm bench
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildModel } from '@oddscope/games';
import { DPStateLimitError, DPTimeLimitError, defineSession, exactSession, simulate, type SessionConfig } from '@oddscope/simulation';

export interface BenchResult {
  label: string;
  sessions: number;
  rounds: number;
  ms: number;
  roundsPerSecond: number;
  sessionsPerSecond: number;
}

function stop(maxRounds: number, extra: Partial<SessionConfig['stop']> = {}): SessionConfig['stop'] {
  return { targetProfit: null, stopLoss: null, maxRounds, maxLosingStreak: null, maxWinningStreak: null, time: null, ...extra };
}

export function runBenchmarks(scale = 1): BenchResult[] {
  const cases: { label: string; cfg: SessionConfig; sessions: number }[] = [
    { label: '플랫 · 뱅커 · 100회차', cfg: defineSession({ initialBankroll: 1_000_000, stop: stop(100) }), sessions: 100_000 * scale },
    { label: '플랫 · 뱅커 · 1,000회차', cfg: defineSession({ initialBankroll: 10_000_000, stop: stop(1000) }), sessions: 10_000 * scale },
    {
      label: '마틴게일 · 플레이어 · 목표/손실 한도 · 최대 1,000회차',
      cfg: defineSession({ betId: 'player', initialBankroll: 127_000, strategy: { id: 'martingale' }, stop: stop(1000, { targetProfit: 20_000 }) }),
      sessions: 100_000 * scale,
    },
    {
      label: '라부셰르 · 뱅커 · 손실 한도 · 300회차',
      cfg: defineSession({ initialBankroll: 200_000, strategy: { id: 'labouchere' }, stop: stop(300, { stopLoss: 100_000, targetProfit: 30_000 }) }),
      sessions: 50_000 * scale,
    },
  ];
  // warm-up
  simulate({ config: cases[0]!.cfg, sessions: 2000, seed: 1, collect: { bandSessions: 0, samplePaths: 0 } });
  return cases.map(({ label, cfg, sessions }) => {
    const t0 = performance.now();
    const s = simulate({ config: cfg, sessions, seed: 1, collect: { bandSessions: 2000, samplePaths: 20 } });
    const ms = performance.now() - t0;
    const rounds = s.rounds.mean * s.meta.sessions;
    return { label, sessions, rounds, ms, roundsPerSecond: rounds / (ms / 1000), sessionsPerSecond: sessions / (ms / 1000) };
  });
}

export interface DPBenchRow {
  label: string;
  rounds: number;
  mode: 'compressed' | 'phase2';
  ms: number | null;
  maxLiveStates: number | null;
  expectedProfit: number | null;
  outcome: 'ok' | 'time-limit' | 'state-limit';
}

/** Lab default (baccarat banker, flat 10,000, bankroll 1,000,000, target +200,000, stop loss 500,000). */
function labDefault(rounds: number, strategy = 'flat'): SessionConfig {
  return defineSession({
    initialBankroll: 1_000_000,
    baseUnit: 10_000,
    strategy: { id: strategy },
    table: { minBet: 10_000, maxBet: 5_000_000, chip: 1_000 },
    stop: stop(rounds, { targetProfit: 200_000, stopLoss: 500_000 }),
    policies: { insufficientFunds: 'bet-remaining' } as SessionConfig['policies'],
  });
}

/**
 * Exact DP: PHASE 3 compressed state space vs the PHASE 2 representation (compress: false), same build, same machine.
 * The PHASE 2 mode gets a time budget so the benchmark terminates; a budget hit is reported, never extrapolated.
 */
export function runDPBenchmarks(phase2BudgetMs = 60_000): DPBenchRow[] {
  const cases: { label: string; rounds: number; cfg: SessionConfig }[] = [
    ...[30, 60, 100, 200, 500].map((n) => ({ label: '바카라 뱅커 · 플랫 (랩 기본값)', rounds: n, cfg: labDefault(n) })),
    { label: '바카라 뱅커 · 마틴게일 (랩 기본값)', rounds: 200, cfg: labDefault(200, 'martingale') },
    { label: '바카라 뱅커 · 라부셰르 (랩 기본값)', rounds: 100, cfg: labDefault(100, 'labouchere') },
    { label: '바카라 뱅커 · 오스카 그라인드 (랩 기본값)', rounds: 100, cfg: labDefault(100, 'oscars-grind') },
    {
      label: '유럽식 룰렛 레드 · 달랑베르',
      rounds: 200,
      cfg: defineSession({ model: buildModel({ game: 'roulette', variant: 'european' }), betId: 'red', initialBankroll: 100_000, strategy: { id: 'dalembert' }, stop: stop(200, { stopLoss: 50_000 }) }),
    },
  ];
  const rows: DPBenchRow[] = [];
  for (const { label, rounds, cfg } of cases) {
    for (const mode of ['compressed', 'phase2'] as const) {
      const t0 = performance.now();
      try {
        const r = exactSession(cfg, { compress: mode === 'compressed', maxMillis: mode === 'phase2' ? phase2BudgetMs : 120_000, maxStates: 5_000_000 });
        rows.push({ label, rounds, mode, ms: performance.now() - t0, maxLiveStates: r.maxLiveStates, expectedProfit: r.expectedProfit, outcome: 'ok' });
      } catch (e) {
        if (!(e instanceof DPTimeLimitError || e instanceof DPStateLimitError)) throw e;
        rows.push({ label, rounds, mode, ms: null, maxLiveStates: null, expectedProfit: null, outcome: e instanceof DPTimeLimitError ? 'time-limit' : 'state-limit' });
      }
    }
  }
  return rows;
}

const isMain = typeof process !== 'undefined' && process.argv[1]?.replace(/\\/g, '/').endsWith('validation/src/bench.ts');
if (isMain) {
  const mc = runBenchmarks();
  for (const r of mc) {
    console.log(
      `${r.label}: ${r.sessions.toLocaleString()} sessions, ${Math.round(r.rounds).toLocaleString()} rounds, ` +
        `${(r.ms / 1000).toFixed(2)} s → ${(r.roundsPerSecond / 1e6).toFixed(2)} M rounds/s`,
    );
  }
  const dp = runDPBenchmarks();
  for (const r of dp) {
    const t = r.ms === null ? `예산 초과(${r.outcome})` : `${r.ms.toFixed(0)} ms, 최대 상태 ${r.maxLiveStates}, E[손익] ${r.expectedProfit!.toFixed(3)}`;
    console.log(`DP ${r.label} · ${r.rounds}회차 · ${r.mode}: ${t}`);
  }
  const out = resolve(process.cwd(), 'docs/reports/phase3-bench.json');
  writeFileSync(out, JSON.stringify({ measuredAt: new Date().toISOString(), node: process.version, platform: process.platform, monteCarlo: mc, dp }, null, 2));
  console.log(`saved ${out}`);
}
