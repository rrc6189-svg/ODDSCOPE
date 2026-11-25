/**
 * Single-thread throughput benchmark. Usage: pnpm bench
 */
import { defineSession, simulate, type SessionConfig } from '@oddscope/simulation';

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

const isMain = typeof process !== 'undefined' && process.argv[1]?.replace(/\\/g, '/').endsWith('validation/src/bench.ts');
if (isMain) {
  for (const r of runBenchmarks()) {
    console.log(
      `${r.label}: ${r.sessions.toLocaleString()} sessions, ${Math.round(r.rounds).toLocaleString()} rounds, ` +
        `${(r.ms / 1000).toFixed(2)} s → ${(r.roundsPerSecond / 1e6).toFixed(2)} M rounds/s`,
    );
  }
}
