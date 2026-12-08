/**
 * Strategy rule visualisation (PHASE 3, STEP 5-1): explore a strategy's state machine by applying win / loss
 * results from its initial state. The graph is produced by running the real strategy object (the same code the
 * simulator uses), so the picture can never disagree with the engine.
 *
 * Bankroll is fixed at a large nominal value and table limits are ignored; the graph shows the strategy's own
 * rule. Bankroll-proportional strategies (fixed fraction, Kelly, bold play) have no internal state: they are
 * reported as such instead of drawing a meaningless one-node graph.
 */
import { getStrategyDefinition } from './registry';
import type { StrategyContext, StrategyEnv } from './types';

export interface StrategyNode {
  id: number;
  /** Canonical behaviour key (stateKey or getState). */
  key: string;
  /** Stake requested in this state, in base units. */
  stakeUnits: number;
  /** Shortest number of results from the start to reach this state. */
  depth: number;
  /** Losses on the shortest path that reaches this state (for layout and exposure). */
  lossesOnPath: number;
  /** The strategy's own stop rule fires in this state (e.g. capped martingale configured to stop). */
  stopsSession: boolean;
}

export interface StrategyEdge {
  from: number;
  to: number;
  result: 'win' | 'loss';
}

export interface LossChainStep {
  losses: number;
  stakeUnits: number;
  /** Total units lost after `losses` consecutive losses from the start. */
  cumulativeLossUnits: number;
}

export interface StrategyGraph {
  strategyId: string;
  stateful: boolean;
  nodes: StrategyNode[];
  edges: StrategyEdge[];
  /** True when exploration stopped at the node or depth limit (the real machine has more states). */
  truncated: boolean;
  /** Consecutive-loss chain from the start: stake and cumulative loss in units. */
  lossChain: LossChainStep[];
  /** Consecutive-win chain from the start: stake per step in units. */
  winChain: number[];
}

const PROPORTIONAL = new Set(['fixed-fraction', 'kelly', 'fractional-kelly', 'bold-play', 'no-play']);

export function strategyGraph(
  strategyId: string,
  params: Record<string, unknown> | undefined,
  env: StrategyEnv,
  limits: { maxNodes?: number; maxDepth?: number; chain?: number } = {},
): StrategyGraph {
  const maxNodes = limits.maxNodes ?? 40;
  const maxDepth = limits.maxDepth ?? 10;
  const chain = limits.chain ?? 12;
  const def = getStrategyDefinition(strategyId);
  const s = def.create(params, env);
  const unit = env.baseUnit;
  const big = unit * 1e9;
  const ctx: StrategyContext = { bankroll: big, initialBankroll: big, available: big, baseUnit: unit, chip: 1, round: 0, targetBankroll: null };
  const keyOf = () => (s.stateKey ? s.stateKey() : s.getState());
  const stake = () => s.wantsStop ? 0 : s.nextStake(ctx) / unit;

  // chains are computed for every strategy (proportional ones get stake 0 / fraction-based values)
  const lossChain: LossChainStep[] = [];
  s.reset();
  let cum = 0;
  for (let k = 0; k <= chain; k++) {
    const u = stake();
    lossChain.push({ losses: k, stakeUnits: u, cumulativeLossUnits: cum });
    if (s.wantsStop) break;
    s.onResult('loss', u * unit, -u * unit, ctx);
    cum += u;
  }
  const winChain: number[] = [];
  s.reset();
  for (let k = 0; k <= chain; k++) {
    const u = stake();
    winChain.push(u);
    if (s.wantsStop) break;
    s.onResult('win', u * unit, u * unit, ctx);
  }

  if (PROPORTIONAL.has(strategyId)) {
    return { strategyId, stateful: false, nodes: [], edges: [], truncated: false, lossChain, winChain };
  }

  s.reset();
  const nodes: StrategyNode[] = [];
  const edges: StrategyEdge[] = [];
  const index = new Map<string, number>();
  const full = new Map<number, string>();
  const add = (depth: number, losses: number): number => {
    const k = keyOf();
    const hit = index.get(k);
    if (hit !== undefined) return hit;
    const id = nodes.length;
    nodes.push({ id, key: k, stakeUnits: stake(), depth, lossesOnPath: losses, stopsSession: s.wantsStop });
    index.set(k, id);
    full.set(id, s.getState());
    return id;
  };
  add(0, 0);
  let truncated = false;
  for (let q = 0; q < nodes.length; q++) {
    const node = nodes[q]!;
    if (node.stopsSession) continue;
    if (node.depth >= maxDepth) {
      truncated = true;
      continue;
    }
    for (const result of ['win', 'loss'] as const) {
      s.setState(full.get(node.id)!);
      const u = stake();
      s.onResult(result, u * unit, result === 'win' ? u * unit : -u * unit, ctx);
      if (!index.has(keyOf()) && nodes.length >= maxNodes) {
        truncated = true;
        continue;
      }
      const to = add(node.depth + 1, node.lossesOnPath + (result === 'loss' ? 1 : 0));
      edges.push({ from: node.id, to, result });
    }
  }
  return { strategyId, stateful: true, nodes, edges, truncated, lossChain, winChain };
}
