/**
 * Strategy registry. Strategies that differ only by parameters share one engine (see ProgressionStrategy).
 */
import { MAX_CONFIG_MONEY, MAX_SESSION_ROUNDS } from '@oddscope/shared';
import {
  PROGRESSION_DEFAULTS,
  ProgressionStrategy,
  type ProgressionParams,
} from './progression';
import {
  BoldPlayStrategy,
  FIXED_FRACTION_DEFAULTS,
  FixedFractionStrategy,
  KELLY_DEFAULTS,
  KellyStrategy,
  type FixedFractionParams,
  type KellyParams,
} from './proportional';
import {
  FIBONACCI_DEFAULTS,
  FibonacciStrategy,
  LABOUCHERE_DEFAULTS,
  LabouchereStrategy,
  OSCARS_GRIND_DEFAULTS,
  OscarsGrindStrategy,
  type FibonacciParams,
  type LabouchereParams,
  type OscarsGrindParams,
} from './sequences';
import {
  NoPlayStrategy,
  ONE_THREE_TWO_SIX,
  SEQUENCE_DEFAULTS,
  SequenceStrategy,
  type SequenceParams,
} from './custom';
import type { BetResult, Strategy, StrategyContext, StrategyDefinition, StrategyEnv } from './types';

function progression(
  id: string,
  family: StrategyDefinition['family'],
  name: StrategyDefinition['name'],
  summary: StrategyDefinition['summary'],
  preset: Partial<ProgressionParams>,
): StrategyDefinition<ProgressionParams> {
  const defaults: ProgressionParams = { ...PROGRESSION_DEFAULTS, ...preset };
  return {
    id,
    family,
    name,
    summary,
    defaults,
    create: (params) => new ProgressionStrategy(id, { ...defaults, ...params }),
  };
}

export const flat = progression(
  'flat',
  'fixed',
  { ko: '플랫 베팅', en: 'Flat betting' },
  { ko: '매 판 같은 금액(기본 단위)을 베팅합니다. 고정 금액 베팅과 같습니다.', en: 'Bet the same base unit every round (same as fixed-amount betting).' },
  {},
);

export const martingale = progression(
  'martingale',
  'negative-progression',
  { ko: '마틴게일', en: 'Martingale' },
  { ko: '지면 베팅액을 두 배로, 이기면 기본 단위로 돌아갑니다. 연패가 길어지면 베팅액이 기하급수적으로 커집니다.', en: 'Double after a loss, return to one unit after a win. Stakes grow exponentially in a losing streak.' },
  { onLoss: { kind: 'multiply', factor: 2 }, onWin: { kind: 'reset' } },
);

export const cappedMartingale = progression(
  'capped-martingale',
  'negative-progression',
  { ko: '제한형 마틴게일', en: 'Capped martingale' },
  { ko: '마틴게일과 같지만 정해진 연패 횟수에 도달하면 손실을 확정하고 기본 단위로 돌아갑니다(또는 중단).', en: 'Martingale that accepts the loss and resets (or stops) after a set number of consecutive losses.' },
  { onLoss: { kind: 'multiply', factor: 2 }, onWin: { kind: 'reset' }, lossStreakCap: 6, onLossStreakCap: 'reset' },
);

export const grandMartingale = progression(
  'grand-martingale',
  'negative-progression',
  { ko: '그랜드 마틴게일', en: 'Grand martingale' },
  { ko: '지면 두 배에 한 단위를 더합니다. 마틴게일보다 더 빠르게 베팅액이 커집니다.', en: 'After a loss double the stake and add one unit; grows faster than martingale.' },
  { onLoss: { kind: 'multiply', factor: 2, addUnits: 1 }, onWin: { kind: 'reset' } },
);

export const dAlembert = progression(
  'dalembert',
  'negative-progression',
  { ko: '달랑베르', en: "d'Alembert" },
  { ko: '지면 한 단위 올리고, 이기면 한 단위 내립니다(최소 1단위).', en: 'Add one unit after a loss, remove one after a win (minimum one unit).' },
  { onLoss: { kind: 'add', units: 1 }, onWin: { kind: 'add', units: -1 } },
);

export const contraDAlembert = progression(
  'contra-dalembert',
  'positive-progression',
  { ko: '역달랑베르', en: "Contra d'Alembert" },
  { ko: '이기면 한 단위 올리고, 지면 한 단위 내립니다.', en: 'Add one unit after a win, remove one after a loss.' },
  { onWin: { kind: 'add', units: 1 }, onLoss: { kind: 'add', units: -1 } },
);

export const reverseMartingale = progression(
  'reverse-martingale',
  'positive-progression',
  { ko: '리버스 마틴게일', en: 'Reverse martingale' },
  { ko: '이기면 두 배로, 지면 기본 단위로 돌아갑니다.', en: 'Double after a win, return to one unit after a loss.' },
  { onWin: { kind: 'multiply', factor: 2 }, onLoss: { kind: 'reset' } },
);

export const paroli = progression(
  'paroli',
  'positive-progression',
  { ko: '파롤리', en: 'Paroli' },
  { ko: '이기면 두 배로 올리되 3연승하면 기본 단위로 돌아갑니다. 지면 기본 단위로 돌아갑니다.', en: 'Double after a win, bank the run after three wins; reset after a loss.' },
  { onWin: { kind: 'multiply', factor: 2 }, onLoss: { kind: 'reset' }, winStreakCap: 3, onWinStreakCap: 'reset' },
);

export const genericProgression = progression(
  'progression',
  'generalized',
  { ko: '일반화 승수형·가산형', en: 'Generalized progression' },
  { ko: '승리·패배 시 베팅액을 곱하거나 더하는 규칙, 상한, 연승·연패 처리를 직접 지정합니다.', en: 'Define multiply/add rules on win and loss, bounds and streak caps yourself.' },
  {},
);

export const fixedFraction: StrategyDefinition<FixedFractionParams> = {
  id: 'fixed-fraction',
  family: 'proportional',
  name: { ko: '고정 비율 베팅', en: 'Fixed-fraction betting' },
  summary: { ko: '현재 잔액의 일정 비율을 베팅합니다(잔액 비례 베팅과 같음).', en: 'Stake a fixed fraction of the current bankroll.' },
  defaults: FIXED_FRACTION_DEFAULTS,
  create: (params) => new FixedFractionStrategy('fixed-fraction', { ...FIXED_FRACTION_DEFAULTS, ...params }),
};

function kellyDefinition(id: string, defaults: KellyParams, name: StrategyDefinition['name']): StrategyDefinition<KellyParams> {
  return {
    id,
    family: 'proportional',
    name,
    summary: {
      ko: '켈리 기준은 기대값이 양수일 때만 베팅을 권합니다. 카지노 베팅은 기대값이 음수이므로 최적 베팅액은 0이며, 이 전략은 베팅하지 않습니다.',
      en: 'Kelly only bets when the edge is positive. Casino bets have negative EV, so the optimal stake is 0 and this strategy does not bet.',
    },
    defaults,
    requires: { binaryBet: true },
    create: (params, env: StrategyEnv) => new KellyStrategy(id, { ...defaults, ...params }, env.bet),
  };
}

export const kelly = kellyDefinition('kelly', KELLY_DEFAULTS, { ko: '켈리 기준', en: 'Kelly criterion' });
export const fractionalKelly = kellyDefinition('fractional-kelly', { multiplier: 0.5 }, { ko: '분수 켈리', en: 'Fractional Kelly' });

export const fibonacci: StrategyDefinition<FibonacciParams> = {
  id: 'fibonacci',
  family: 'negative-progression',
  name: { ko: '피보나치', en: 'Fibonacci' },
  summary: { ko: '피보나치 수열(1,1,2,3,5,…) 단위로 베팅합니다. 지면 다음 항, 이기면 두 항 뒤로 갑니다.', en: 'Stake along 1,1,2,3,5,…; one step forward after a loss, two back after a win.' },
  defaults: FIBONACCI_DEFAULTS,
  create: (params) => new FibonacciStrategy('fibonacci', { ...FIBONACCI_DEFAULTS, ...params }),
};

export const labouchere: StrategyDefinition<LabouchereParams> = {
  id: 'labouchere',
  family: 'negative-progression',
  name: { ko: '라부셰르', en: 'Labouchere' },
  summary: { ko: '숫자 목록의 처음과 끝을 더한 만큼 베팅합니다. 이기면 두 숫자를 지우고, 지면 베팅액을 목록 끝에 추가합니다.', en: 'Stake first + last of a list; cross both off on a win, append the stake on a loss.' },
  defaults: LABOUCHERE_DEFAULTS,
  create: (params) => new LabouchereStrategy('labouchere', { ...LABOUCHERE_DEFAULTS, ...params, reverse: false }),
};

export const reverseLabouchere: StrategyDefinition<LabouchereParams> = {
  id: 'reverse-labouchere',
  family: 'positive-progression',
  name: { ko: '역라부셰르', en: 'Reverse Labouchere' },
  summary: { ko: '라부셰르의 반대입니다. 이기면 베팅액을 추가하고, 지면 처음과 끝을 지웁니다.', en: 'Mirror of Labouchere: append on a win, cross off on a loss.' },
  defaults: { ...LABOUCHERE_DEFAULTS, reverse: true },
  create: (params) => new LabouchereStrategy('reverse-labouchere', { ...LABOUCHERE_DEFAULTS, ...params, reverse: true }),
};

export const oscarsGrind: StrategyDefinition<OscarsGrindParams> = {
  id: 'oscars-grind',
  family: 'negative-progression',
  name: { ko: '오스카 그라인드', en: "Oscar's Grind" },
  summary: { ko: '사이클마다 1단위 이익을 목표로, 이기면 한 단위 올리고 지면 유지합니다. 목표를 넘는 베팅은 하지 않습니다.', en: 'Aim for +1 unit per cycle; raise one unit after a win, hold after a loss, never overshoot the goal.' },
  defaults: OSCARS_GRIND_DEFAULTS,
  create: (params) => new OscarsGrindStrategy('oscars-grind', { ...OSCARS_GRIND_DEFAULTS, ...params }),
};

export const boldPlay: StrategyDefinition<Record<string, never>> = {
  id: 'bold-play',
  family: 'reference',
  name: { ko: '볼드 플레이 (이론 기준선)', en: 'Bold play (reference)' },
  summary: {
    ko: '목표까지 한 번에 도달하는 금액 또는 가진 전부를 베팅합니다. 불리한 게임에서 목표 도달 확률의 이론적 상한을 보여주는 기준선이며, 추천 전략이 아닙니다.',
    en: 'Stake what reaches the target in one win, or everything. A reference for the highest achievable target probability in a subfair game — not a recommendation.',
  },
  defaults: {},
  requires: { target: true, binaryBet: true },
  create: (_params, env) => {
    if (env.bet.winPayout === null) throw new Error('bold play needs a binary bet');
    return new BoldPlayStrategy('bold-play', env.bet.winPayout);
  },
};

export const sequence: StrategyDefinition<SequenceParams> = {
  id: 'sequence',
  family: 'generalized',
  name: { ko: '사용자 정의 단계 수열', en: 'Custom step sequence' },
  summary: {
    ko: '단위 배수 목록(예: 1, 2, 3)을 정하고, 이기거나 질 때 다음 단계·처음·유지·이전 단계로 이동하는 규칙을 직접 지정합니다.',
    en: 'Define a list of unit multipliers and where to move on a win or loss (next, first, stay, back).',
  },
  defaults: SEQUENCE_DEFAULTS,
  create: (params, env) => new SequenceStrategy('sequence', { ...SEQUENCE_DEFAULTS, ...params }, env.baseUnit, {
    win: env.bet.pWin > 0, loss: env.bet.pLoss > 0,
  }),
};

export const oneThreeTwoSix: StrategyDefinition<SequenceParams> = {
  id: '1-3-2-6',
  family: 'positive-progression',
  name: { ko: '1-3-2-6 시스템', en: '1-3-2-6 system' },
  summary: {
    ko: '1, 3, 2, 6 단위 순서로 베팅합니다. 이기면 다음 단계, 지면 처음으로, 네 번 연속 이기면 처음으로 돌아갑니다.',
    en: 'Stake 1, 3, 2, 6 units; advance on a win, restart on a loss or after completing four wins.',
  },
  defaults: ONE_THREE_TWO_SIX,
  create: (params, env) => new SequenceStrategy('1-3-2-6', { ...ONE_THREE_TWO_SIX, ...params }, env.baseUnit, {
    win: env.bet.pWin > 0, loss: env.bet.pLoss > 0,
  }),
};

export const noPlay: StrategyDefinition<Record<string, never>> = {
  id: 'no-play',
  family: 'reference',
  name: { ko: '플레이하지 않음 (기준선)', en: 'No play (baseline)' },
  summary: {
    ko: '베팅하지 않습니다. 손익은 항상 0이며, 다른 전략의 결과를 비교하는 기준선입니다.',
    en: 'Never bets. Profit is always 0 — the baseline every other strategy is compared with.',
  },
  defaults: {},
  create: () => new NoPlayStrategy('no-play'),
};

// ------------------------------------------------------------------------------------------------
// Composite: run strategies in phases and switch to the next phase when a condition is met.
// ------------------------------------------------------------------------------------------------

export interface CompositeSwitch {
  /** Switch after this many decided (non-push) rounds in the phase. */
  afterRounds?: number;
  /** Switch when session profit ≥ this (minor units). */
  profitAtLeast?: number;
  /** Switch when session profit ≤ this (minor units, usually negative). */
  profitAtMost?: number;
  /** Switch after this many consecutive losses in the phase. */
  lossStreakAtLeast?: number;
}

export interface CompositePhase {
  strategy: { id: string; params?: Record<string, unknown> };
  /** Condition to move to the next phase (ignored for the last phase). */
  switchWhen?: CompositeSwitch;
}

export interface CompositeParams {
  phases: CompositePhase[];
}

export const COMPOSITE_DEFAULTS: CompositeParams = {
  phases: [
    { strategy: { id: 'flat' }, switchWhen: { profitAtMost: -5_000 } },
    { strategy: { id: 'dalembert' } },
  ],
};

interface CompositeState {
  phase: number;
  rounds: number;
  ls: number;
  children: string[];
}

const SWITCH_LIMITS = {
  afterRounds: [1, MAX_SESSION_ROUNDS],
  lossStreakAtLeast: [1, MAX_SESSION_ROUNDS],
  profitAtLeast: [-MAX_CONFIG_MONEY, MAX_CONFIG_MONEY],
  profitAtMost: [-MAX_CONFIG_MONEY, MAX_CONFIG_MONEY],
} as const;

function validateSwitch(sw: CompositeSwitch | undefined, phase: number): void {
  if (sw === undefined) return;
  if (!sw || typeof sw !== 'object' || Array.isArray(sw)) {
    throw new Error(`복합 전략 ${phase}단계의 전환 조건은 객체여야 합니다.`);
  }
  for (const [key, value] of Object.entries(sw)) {
    if (!Object.hasOwn(SWITCH_LIMITS, key)) throw new Error(`복합 전략 ${phase}단계의 전환 조건 ${key}을(를) 알 수 없습니다.`);
    const [min, max] = SWITCH_LIMITS[key as keyof CompositeSwitch];
    if (!Number.isSafeInteger(value) || value < min || value > max) {
      throw new Error(`복합 전략 ${phase}단계의 ${key} 값은 ${min}부터 ${max}까지의 정수여야 합니다.`);
    }
  }
}

export class CompositeStrategy implements Strategy {
  readonly warnings: string[] = [];
  private phase = 0;
  private rounds = 0;
  private ls = 0;
  private readonly children: Strategy[];
  constructor(
    readonly id: string,
    private readonly p: CompositeParams,
    env: StrategyEnv,
  ) {
    if (!Array.isArray(p.phases) || p.phases.length === 0 || p.phases.length > 8) throw new Error('composite: 1..8 phases');
    let earliestRound = 0;
    let blocked = false;
    this.children = p.phases.map((ph, i) => {
      if (!ph || typeof ph.strategy?.id !== 'string') throw new Error(`복합 전략 ${i + 1}단계의 전략을 지정해야 합니다.`);
      validateSwitch(ph.switchWhen, i + 1);
      if (ph.strategy.id === 'composite') throw new Error('composite: nesting is not supported');
      if (blocked) this.warnings.push(`복합 전략 ${i + 1}단계에 도달할 수 없습니다. 앞 단계의 전환 조건과 최대 회차를 확인하세요.`);
      const child = getStrategyDefinition(ph.strategy.id).create(ph.strategy.params, env);
      this.warnings.push(...(child.warnings ?? []));
      const sw = ph.switchWhen;
      const earliestSwitch = Math.min(
        sw?.afterRounds ?? Infinity,
        env.bet.pLoss > 0 ? (sw?.lossStreakAtLeast ?? Infinity) : Infinity,
        sw?.profitAtLeast !== undefined || (sw?.profitAtMost !== undefined && sw.profitAtMost >= (env.minProfit ?? -Infinity)) ? 1 : Infinity,
      );
      earliestRound += earliestSwitch;
      blocked ||= !Number.isFinite(earliestRound) || ph.strategy.id === 'no-play' || earliestRound >= (env.maxRounds ?? Infinity);
      return child;
    });
  }
  private get current(): Strategy {
    return this.children[this.phase]!;
  }
  get wantsStop(): boolean {
    return this.current.wantsStop;
  }
  get phaseIndex(): number {
    return this.phase;
  }
  nextStake(ctx: StrategyContext): number {
    return this.current.nextStake(ctx);
  }
  onResult(result: BetResult, stake: number, profit: number, ctx: StrategyContext): void {
    this.current.onResult(result, stake, profit, ctx);
    this.rounds++;
    this.ls = result === 'loss' ? this.ls + 1 : 0;
    const sw = this.p.phases[this.phase]!.switchWhen;
    if (!sw || this.phase === this.children.length - 1) return;
    const sessionProfit = ctx.bankroll - ctx.initialBankroll;
    const hit =
      (sw.afterRounds !== undefined && this.rounds >= sw.afterRounds) ||
      (sw.profitAtLeast !== undefined && sessionProfit >= sw.profitAtLeast) ||
      (sw.profitAtMost !== undefined && sessionProfit <= sw.profitAtMost) ||
      (sw.lossStreakAtLeast !== undefined && this.ls >= sw.lossStreakAtLeast);
    if (hit) {
      this.phase++;
      this.rounds = 0;
      this.ls = 0;
      this.current.reset();
    }
  }
  reset(): void {
    this.phase = 0;
    this.rounds = 0;
    this.ls = 0;
    for (const c of this.children) c.reset();
  }
  getState(): string {
    const s: CompositeState = { phase: this.phase, rounds: this.rounds, ls: this.ls, children: this.children.map((c) => c.getState()) };
    return JSON.stringify(s);
  }
  /** Phase counters matter only while a switch condition of the current phase reads them. */
  stateKey(): string {
    const last = this.phase === this.children.length - 1;
    const sw = last ? undefined : this.p.phases[this.phase]!.switchWhen;
    const rounds = sw?.afterRounds !== undefined ? this.rounds : 0;
    const ls = sw?.lossStreakAtLeast !== undefined ? this.ls : 0;
    // Earlier phases never run again and later phases are reset when entered, so only the current child matters.
    const cur = this.current;
    return `${this.phase}|${rounds}|${ls}|${cur.stateKey ? cur.stateKey() : cur.getState()}`;
  }
  setState(state: string): void {
    const s = JSON.parse(state) as CompositeState;
    this.phase = s.phase;
    this.rounds = s.rounds;
    this.ls = s.ls;
    s.children.forEach((c, i) => this.children[i]!.setState(c));
  }
}

export const composite: StrategyDefinition<CompositeParams> = {
  id: 'composite',
  family: 'composite',
  name: { ko: '복합 전략 (단계 전환)', en: 'Composite (phase switching)' },
  summary: {
    ko: '여러 전략을 단계별로 실행하고, 회차·손익·연패 조건이 되면 다음 전략으로 전환합니다. 전환 규칙도 기대값을 바꾸지 못합니다.',
    en: 'Run strategies in phases and switch on rounds, profit or losing-streak conditions. Switching cannot change the expected value either.',
  },
  defaults: COMPOSITE_DEFAULTS,
  create: (params, env) => new CompositeStrategy('composite', { ...COMPOSITE_DEFAULTS, ...params }, env),
};

export const STRATEGY_DEFINITIONS = [
  flat,
  fixedFraction,
  kelly,
  fractionalKelly,
  martingale,
  cappedMartingale,
  grandMartingale,
  dAlembert,
  contraDAlembert,
  fibonacci,
  labouchere,
  reverseLabouchere,
  oscarsGrind,
  reverseMartingale,
  paroli,
  genericProgression,
  boldPlay,
  oneThreeTwoSix,
  sequence,
  composite,
  noPlay,
] as const;

export type StrategyId = (typeof STRATEGY_DEFINITIONS)[number]['id'];

export function getStrategyDefinition(id: string): StrategyDefinition<Record<string, unknown>> {
  const d = STRATEGY_DEFINITIONS.find((s) => s.id === id);
  if (!d) throw new Error(`unknown strategy "${id}"`);
  return d as unknown as StrategyDefinition<Record<string, unknown>>;
}
