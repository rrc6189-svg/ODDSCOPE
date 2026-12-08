import { describe, expect, it } from 'vitest';
import { SEQUENCE_DEFAULTS, SequenceStrategy, sequenceWarnings, strategyGraph, validateSequenceParams, type SequenceParams } from '../src';

const params: SequenceParams = {
  ...SEQUENCE_DEFAULTS,
  units: [1, 2, 4],
  onComplete: 'stop',
  moves: [{ win: 2, loss: 'next' }, { win: 'reset', loss: 'complete' }, { win: 'complete', loss: 'stay' }],
};
const win = 'win' as const;
const loss = 'loss' as const;

describe('per-step custom sequences', () => {
  it('applies distinct transitions and resumes serialized state', () => {
    const strategy = new SequenceStrategy('sequence', params);
    strategy.onResult(win);
    expect(strategy.step).toBe(2);
    const restored = new SequenceStrategy('sequence', params);
    restored.setState(strategy.getState());
    restored.onResult(loss);
    expect(restored.step).toBe(2);
    restored.onResult(win);
    expect(restored.wantsStop).toBe(true);
    strategy.reset();
    strategy.onResult(loss);
    expect(strategy.step).toBe(1);
    strategy.onResult(win);
    expect(strategy.step).toBe(0);
  });

  it('warns about reachable cycles and rejects invalid or missing destinations', () => {
    expect(validateSequenceParams(params)).toEqual([]);
    expect(sequenceWarnings(params)).toHaveLength(1);
    expect(sequenceWarnings(params, { win: true, loss: false })).toEqual([]);
    expect(validateSequenceParams({ ...params, moves: [{ win: 64, loss: 'next' }, ...params.moves!.slice(1)] })).toHaveLength(1);
    expect(validateSequenceParams({ ...params, moves: [] })).toHaveLength(1);
  });

  it('shows zero next stake after completion while retaining the accumulated loss', () => {
    const graph = strategyGraph('sequence', { ...params }, {
      baseUnit: 1,
      bet: { pWin: 0.45, pLoss: 0.45, pPush: 0.1, winPayout: 1, isBinary: true },
    });
    expect(graph.lossChain.map(({ stakeUnits, cumulativeLossUnits }) => [stakeUnits, cumulativeLossUnits]))
      .toEqual([[1, 0], [2, 1], [0, 3]]);
    expect(graph.nodes.filter((node) => node.stopsSession).every((node) => node.stakeUnits === 0)).toBe(true);
  });
});
