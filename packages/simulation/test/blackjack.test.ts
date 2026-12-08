import { ScriptedUniform } from '@oddscope/core';
import { describe, expect, it } from 'vitest';
import {
  buildModel, compileSession, createWorkerHandler, defineSession, exactSession, resolveStake, runSession, settleMain,
  type WorkerResponse,
} from '../src';

const model = buildModel({ game: 'blackjack' });
const config = defineSession({
  model, betId: 'main', initialBankroll: 404, baseUnit: 101,
  table: { minBet: 1, chip: 1, maxBet: null },
});

describe('blackjack session exposure', () => {
  it('reserves four main stakes plus side exposure and scales to a whole chip', () => {
    const sideBet = { ...model.bets[0]!, id: 'fixed-side', maxLossMultiple: undefined,
      payouts: Object.fromEntries(model.outcomes.map((o) => [o.id, { num: -1, den: 1 }])) };
    const cfg = defineSession({
      ...config, model: { ...model, bets: [...model.bets, sideBet] },
      baseUnit: 100, table: { minBet: 50, chip: 10, maxBet: null }, sideWagers: [{ betId: 'fixed-side', stake: 20 }],
    });
    const compiled = compileSession(cfg);
    expect(resolveStake(compiled, 100, 419)).toEqual({ reason: 'INSUFFICIENT_FUNDS' });
    expect(resolveStake(compiled, 100, 420)).toEqual({ stake: 100 });
    const flexible = compileSession({ ...cfg, policies: { ...cfg.policies, insufficientFunds: 'bet-remaining' } });
    expect(resolveStake(flexible, 100, 419)).toEqual({ stake: 90 });
    expect(resolveStake(flexible, 100, 219)).toEqual({ reason: 'INSUFFICIENT_FUNDS' });
  });

  it('uses integer settlement for a four-unit loss and an odd-unit natural', () => {
    const compiled = compileSession(config);
    const outcome = (id: string) => model.outcomes.findIndex((o) => o.id === id);
    expect(settleMain(compiled, 101, outcome('3/2'))).toBe(151);
    const result = runSession(compiled, new ScriptedUniform([0]));
    expect(result).toMatchObject({ rounds: 1, profit: -404, finalBankroll: 0, reason: 'BANKRUPT' });
    const singleRound = { ...config, stop: { ...config.stop, maxRounds: 1 } };
    expect(exactSession(singleRound).finalDistribution.get(0)).toBe(model.outcomes[outcome('-4')]!.probability);
  });

  it('honors the reserve floor in session, exact DP and a worker using a serialized model spec', async () => {
    const cfg = { ...config, initialBankroll: 500, stop: { ...config.stop, stopLoss: 403 } };
    expect(runSession(compileSession(cfg), new ScriptedUniform([0])).rounds).toBe(0);
    expect(exactSession(cfg).reasonProbabilities.INSUFFICIENT_FUNDS).toBe(1);

    const messages: WorkerResponse[] = [];
    const handle = createWorkerHandler((message) => messages.push(message));
    await handle({ type: 'exact', taskId: 'blackjack', config: { ...cfg, model: { game: 'blackjack' } } });
    expect(messages).toContainEqual(expect.objectContaining({ type: 'exact-result', attempt: expect.objectContaining({
      method: 'exact', result: expect.objectContaining({ reasonProbabilities: { INSUFFICIENT_FUNDS: 1 } }),
    }) }));
  });
});
