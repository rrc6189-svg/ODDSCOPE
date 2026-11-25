/**
 * Deterministic session tests with scripted outcomes: stop rules, priorities, constraints, policies.
 */
import { ScriptedUniform } from '@oddscope/core';
import { createBaccaratModel } from '@oddscope/games';
import { describe, expect, it } from 'vitest';
import { ConfigError, compileSession, defineSession, resolveStake, runSession, type SessionConfig } from '../src';

const model = createBaccaratModel();
// Outcome order: BANKER, BANKER_SIX, PLAYER, TIE. Uniform values that select each outcome:
const U = { B: 0.1, P: 0.6, T: 0.99 };
const script = (s: string) => new ScriptedUniform([...s].map((ch) => U[ch as 'B' | 'P' | 'T']));

function cfg(over: Partial<SessionConfig> & { stop?: Partial<SessionConfig['stop']> } = {}): SessionConfig {
  return defineSession({ model, betId: 'player', initialBankroll: 10_000, ...over } as Partial<SessionConfig>);
}

describe('session engine with scripted outcomes', () => {
  it('flat player bets: P wins +1000, B loses −1000, T pushes', () => {
    const c = compileSession(cfg({ stop: { maxRounds: 5 } as SessionConfig['stop'] }));
    const r = runSession(c, script('PPBTB'));
    expect(r.rounds).toBe(5);
    expect(r.profit).toBe(1000 + 1000 - 1000 + 0 - 1000);
    expect(r.reason).toBe('MAX_ROUNDS');
    expect([r.wins, r.losses, r.pushes]).toEqual([2, 2, 1]);
    expect(r.wagered).toBe(5000);
    expect(r.maxDrawdown).toBe(2000);
  });

  it('banker win pays 0.95 with floor rounding', () => {
    const c = compileSession(cfg({ betId: 'banker', baseUnit: 1000, stop: { maxRounds: 2 } as SessionConfig['stop'] }));
    expect(runSession(c, script('BB')).profit).toBe(1900);
  });

  it('target profit ends the session', () => {
    const c = compileSession(cfg({ stop: { targetProfit: 2000, maxRounds: 100 } as SessionConfig['stop'] }));
    const r = runSession(c, script('PBPP'));
    expect(r.reason).toBe('TARGET_REACHED');
    expect(r.rounds).toBe(4);
  });

  it('target reached on the last allowed round: TARGET_REACHED has priority over MAX_ROUNDS', () => {
    const c = compileSession(cfg({ stop: { targetProfit: 2000, maxRounds: 2 } as SessionConfig['stop'] }));
    expect(runSession(c, script('PP')).reason).toBe('TARGET_REACHED');
  });

  it('stop-loss is a floor that is never crossed, and wins priority over a losing-streak limit', () => {
    const c = compileSession(
      cfg({ stop: { stopLoss: 3000, maxLosingStreak: 3, maxRounds: 100 } as SessionConfig['stop'] }),
    );
    const r = runSession(c, script('BBB'));
    expect(r.finalBankroll).toBe(7000);
    expect(r.reason).toBe('STOP_LOSS');
  });

  it('without a stop-loss, losing everything is BANKRUPT', () => {
    const c = compileSession(cfg({ initialBankroll: 2000, stop: { maxRounds: 100 } as SessionConfig['stop'] }));
    expect(runSession(c, script('BB')).reason).toBe('BANKRUPT');
  });

  it('losing and winning streak limits', () => {
    const c1 = compileSession(cfg({ stop: { maxLosingStreak: 3, maxRounds: 100 } as SessionConfig['stop'] }));
    const r1 = runSession(c1, script('BTBB'));
    expect(r1.reason).toBe('LOSING_STREAK_LIMIT'); // a tie does not break the streak
    expect(r1.rounds).toBe(4);
    const c2 = compileSession(cfg({ stop: { maxWinningStreak: 2, maxRounds: 100 } as SessionConfig['stop'] }));
    expect(runSession(c2, script('PBPP')).reason).toBe('WINNING_STREAK_LIMIT');
  });

  it('time limit converts minutes to rounds', () => {
    const c = compileSession(cfg({ stop: { maxRounds: 1000, time: { roundsPerHour: 60, maxMinutes: 3 } } as SessionConfig['stop'] }));
    const r = runSession(c, script('PB'));
    expect(r.reason).toBe('TIME_LIMIT');
    expect(r.rounds).toBe(3);
  });

  it('martingale: insufficient funds (stop) vs bet-remaining', () => {
    // 7,000 bankroll covers 1+2+4 = 7 units; the 4th bet (8) is not affordable.
    const base = { initialBankroll: 7000, strategy: { id: 'martingale' }, stop: { maxRounds: 100 } as SessionConfig['stop'] };
    const stop = compileSession(cfg(base));
    const r = runSession(stop, script('BBB'));
    expect(r.reason).toBe('BANKRUPT'); // 7 units lost exactly
    const stop2 = compileSession(cfg({ ...base, initialBankroll: 9000 }));
    const r2 = runSession(stop2, script('BBBB'));
    expect(r2.reason).toBe('INSUFFICIENT_FUNDS');
    expect(r2.finalBankroll).toBe(2000);
    const rem = compileSession(cfg({ ...base, initialBankroll: 9000, policies: { insufficientFunds: 'bet-remaining' } as SessionConfig['policies'] }));
    const r3 = runSession(rem, script('BBBB'));
    expect(r3.reason).toBe('BANKRUPT');
    expect(r3.wagered).toBe(9000);
  });

  it('table maximum: stop vs cap', () => {
    const base = { initialBankroll: 100_000, strategy: { id: 'martingale' }, stop: { maxRounds: 100 } as SessionConfig['stop'] };
    const stop = compileSession(cfg({ ...base, table: { minBet: 1000, maxBet: 4000, chip: 1000 } }));
    const r = runSession(stop, script('BBB'));
    expect(r.reason).toBe('TABLE_LIMIT');
    expect(r.rounds).toBe(3); // 1, 2, 4 placed; 8 exceeds the maximum
    const cap = compileSession(cfg({ ...base, table: { minBet: 1000, maxBet: 4000, chip: 1000 }, policies: { tableMax: 'cap' } as SessionConfig['policies'], stop: { maxRounds: 5 } as SessionConfig['stop'] }));
    const r2 = runSession(cap, script('BBBBB'));
    expect(r2.wagered).toBe(1000 + 2000 + 4000 + 4000 + 4000);
  });

  it('push policy: hold keeps the martingale level, reset returns to one unit', () => {
    const stakes: number[] = [];
    const rec = { onRound: (_r: number, _b: number, s: number) => stakes.push(s) };
    const base = { strategy: { id: 'martingale' }, initialBankroll: 100_000, stop: { maxRounds: 3 } as SessionConfig['stop'] };
    runSession(compileSession(cfg(base)), script('BTB'), rec);
    expect(stakes).toEqual([1000, 2000, 2000]);
    stakes.length = 0;
    runSession(compileSession(cfg({ ...base, policies: { push: 'reset' } as SessionConfig['policies'] })), script('BTB'), rec);
    expect(stakes).toEqual([1000, 2000, 1000]);
  });

  it('Kelly declines before the first round', () => {
    const r = runSession(compileSession(cfg({ strategy: { id: 'kelly' } })), script('P'));
    expect(r.reason).toBe('STRATEGY_DECLINED');
    expect(r.rounds).toBe(0);
    expect(r.profit).toBe(0);
  });

  it('table minimum: raise vs stop (fixed fraction on a small bankroll)', () => {
    const base = { strategy: { id: 'fixed-fraction', params: { fraction: 0.05 } }, initialBankroll: 10_000 };
    const raise = runSession(compileSession(cfg({ ...base, stop: { maxRounds: 1 } as SessionConfig['stop'] })), script('P'));
    expect(raise.wagered).toBe(1000); // 500 desired → raised to the 1,000 minimum
    const stop = runSession(compileSession(cfg({ ...base, policies: { tableMin: 'stop' } as SessionConfig['policies'] })), script('P'));
    expect(stop.reason).toBe('TABLE_LIMIT');
  });

  it('side wagers are settled on the same outcome and counted as wagered', () => {
    const c = compileSession(cfg({ sideWagers: [{ betId: 'tie', stake: 1000 }], stop: { maxRounds: 2 } as SessionConfig['stop'] }));
    const r = runSession(c, script('TP'));
    expect(r.profit).toBe(8000 + 0 + 1000 - 1000);
    expect(r.wagered).toBe(4000);
  });

  it('expectedProfitSum accumulates exact per-round expectations', () => {
    const c = compileSession(cfg({ stop: { maxRounds: 3 } as SessionConfig['stop'] }));
    const r = runSession(c, script('PBT'));
    expect(r.expectedProfitSum).toBeCloseTo(-c.bet.houseEdge * 3000, 9);
  });

  it('stake resolution order', () => {
    const c = compileSession(cfg({ table: { minBet: 1000, maxBet: 5000, chip: 1000 } }));
    expect(resolveStake(c, 0, 10_000)).toEqual({ reason: 'STRATEGY_DECLINED' });
    expect(resolveStake(c, 9000, 3000)).toEqual({ reason: 'TABLE_LIMIT' }); // table limit checked before funds
    expect(resolveStake(c, 4000, 3000)).toEqual({ reason: 'INSUFFICIENT_FUNDS' });
    expect(resolveStake(c, 2500, 10_000)).toEqual({ stake: 2000 }); // floor to chip
  });

  it('invalid configurations are rejected with explanations', () => {
    const bad = (o: Partial<SessionConfig>) => () => compileSession(cfg(o));
    expect(bad({ initialBankroll: 1000.5 })).toThrow(ConfigError);
    expect(bad({ betId: 'nope' })).toThrow(ConfigError);
    expect(bad({ baseUnit: 1500 })).toThrow(/multiple of the chip/);
    expect(bad({ stop: { maxRounds: 0 } as SessionConfig['stop'] })).toThrow(/maxRounds/);
    expect(bad({ strategy: { id: 'bold-play' } })).toThrow(/requires a target/);
    expect(bad({ strategy: { id: 'no-such' } })).toThrow(/unknown strategy/);
    expect(bad({ stop: { stopLoss: 20_000 } as SessionConfig['stop'] })).toThrow(/stopLoss/);
    // found by property-based testing: 30 rounds/h × 1 min = 0.5 rounds → no round can be played
    expect(bad({ stop: { maxRounds: 10, time: { roundsPerHour: 30, maxMinutes: 1 } } as SessionConfig['stop'] })).toThrow(/time limit/);
  });
});
