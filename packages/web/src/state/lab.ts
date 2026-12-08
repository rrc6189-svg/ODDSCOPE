/**
 * Simulation inputs shared by every lab. Switching beginner/expert mode never touches these values.
 */
import { MODEL_PRESETS, buildModel, findPreset, type BlackjackRules, type ModelSpec } from '@oddscope/games';
import { DEFAULT_POLICIES, SAFE_LIMITS, compileSession, materializeConfig, type SerializableSessionConfig, type SessionPolicies } from '@oddscope/simulation';
import { create } from 'zustand';
import { kvGet, kvSet } from './db';

export interface LabInputs {
  presetKey: string;
  blackjackRules?: BlackjackRules;
  betId: string;
  sideBets: { betId: string; stake: number }[];
  initialBankroll: number;
  baseUnit: number;
  strategyId: string;
  strategyParams: Record<string, unknown>;
  savedStrategyId?: string;
  paramsByStrategy?: Record<string, Record<string, unknown>>;
  targetProfit: number | null;
  stopLoss: number | null;
  stopLossMode: 'reserve' | 'after-round';
  maxRounds: number;
  maxLosingStreak: number | null;
  maxWinningStreak: number | null;
  trailing: { activateAt: number; giveBack: number } | null;
  timeMinutes: number | null;
  roundsPerHour: number;
  minBet: number;
  maxBet: number | null;
  chip: number;
  policies: SessionPolicies;
  sessions: number;
  seed: number;
}

export const DEFAULT_INPUTS: LabInputs = {
  presetKey: 'baccarat-standard',
  betId: 'banker',
  sideBets: [],
  initialBankroll: 1_000_000,
  baseUnit: 10_000,
  strategyId: 'flat',
  strategyParams: {},
  targetProfit: 200_000,
  stopLoss: 500_000,
  stopLossMode: 'reserve',
  maxRounds: 200,
  maxLosingStreak: null,
  maxWinningStreak: null,
  trailing: null,
  timeMinutes: null,
  roundsPerHour: 60,
  minBet: 10_000,
  maxBet: 5_000_000,
  chip: 1_000,
  policies: { ...DEFAULT_POLICIES, insufficientFunds: 'bet-remaining' },
  sessions: 20_000,
  seed: 20261124,
};

export function labModelSpec(i: Pick<LabInputs, 'presetKey' | 'blackjackRules'>): ModelSpec {
  const preset = findPreset(i.presetKey) ?? MODEL_PRESETS[0]!;
  return preset.spec.game === 'blackjack' && i.blackjackRules
    ? { game: 'blackjack', rules: i.blackjackRules }
    : preset.spec;
}

export function toConfig(i: LabInputs): SerializableSessionConfig {
  return {
    model: labModelSpec(i),
    betId: i.betId,
    sideWagers: i.sideBets.filter((b) => b.stake > 0),
    initialBankroll: i.initialBankroll,
    baseUnit: i.baseUnit,
    strategy: { id: i.strategyId, params: i.strategyParams },
    stop: {
      targetProfit: i.targetProfit,
      stopLoss: i.stopLoss,
      stopLossMode: i.stopLossMode,
      maxRounds: i.maxRounds,
      maxLosingStreak: i.maxLosingStreak,
      maxWinningStreak: i.maxWinningStreak,
      time: i.timeMinutes !== null ? { roundsPerHour: i.roundsPerHour, maxMinutes: i.timeMinutes } : null,
      trailingStop: i.trailing,
    },
    table: { minBet: i.minBet, maxBet: i.maxBet, chip: i.chip },
    policies: i.policies,
  };
}

/** Validation messages for the current inputs ([] = valid). Uses the engine's own validation. */
export function inspectInputs(i: LabInputs): { problems: string[]; warnings: readonly string[] } {
  const p: string[] = [];
  let warnings: readonly string[] = [];
  if (!(Number.isInteger(i.sessions) && i.sessions >= 100 && i.sessions <= 1_000_000)) p.push('세션 수는 100 ~ 1,000,000 사이의 정수여야 합니다.');
  if (!(Number.isInteger(i.seed) && i.seed >= 0 && i.seed <= 0xffffffff)) p.push('시드는 0 ~ 4,294,967,295 사이의 정수여야 합니다.');
  if (i.maxRounds > SAFE_LIMITS.maxRounds) p.push(`최대 회차는 ${SAFE_LIMITS.maxRounds.toLocaleString()} 이하여야 합니다.`);
  try {
    warnings = compileSession(materializeConfig(toConfig(i))).warnings;
  } catch (e) {
    const problems = (e as { problems?: string[] }).problems;
    p.push(...(problems ? problems.map(translateProblem) : [(e as Error).message]));
  }
  return { problems: p, warnings };
}

export function validateInputs(i: LabInputs): string[] {
  return inspectInputs(i).problems;
}

const PROBLEM_KO: [RegExp, string][] = [
  [/initialBankroll must be > 0/, '초기 자금은 0보다 커야 합니다.'],
  [/baseUnit must be a multiple of the chip/, '기본 단위는 칩 단위의 배수여야 합니다.'],
  [/table.minBet must be a multiple of the chip/, '최소 베팅은 칩 단위의 배수여야 합니다.'],
  [/table.maxBet must be ≥ minBet/, '최대 베팅은 최소 베팅 이상이어야 합니다.'],
  [/stopLoss must be in/, '손실 한도는 0보다 크고 초기 자금 이하여야 합니다.'],
  [/targetProfit must be > 0/, '목표 수익은 0보다 커야 합니다.'],
  [/maxRounds must be an integer ≥ 1/, '최대 회차는 1 이상의 정수여야 합니다.'],
  [/time limit allows no complete round/, '시간 제한이 너무 짧아 한 판도 진행할 수 없습니다.'],
  [/requires a target profit/, '이 전략은 목표 수익 설정이 필요합니다.'],
  [/requires a binary bet/, '이 전략은 이기면 한 가지 배당, 지면 전액 손실인 베팅에만 쓸 수 있습니다.'],
  [/must be a safe integer/, '금액은 정수여야 합니다.'],
  [/money values must be/, `금액은 ${SAFE_LIMITS.maxMoney.toLocaleString()} 이하여야 합니다.`],
  [/initialBankroll \/ baseUnit/, '초기 자금이 기본 단위에 비해 너무 큽니다.'],
  [/trailingStop/, '트레일링 스톱 값은 0보다 큰 정수여야 합니다.'],
  [/side bet .* stake must be a multiple of the chip/, '사이드 베팅 금액은 칩 단위의 배수여야 합니다.'],
];

export function translateProblem(p: string): string {
  for (const [re, ko] of PROBLEM_KO) if (re.test(p)) return ko;
  return p;
}

interface LabState {
  inputs: LabInputs;
  loaded: boolean;
  update(patch: Partial<LabInputs>): void;
  setPreset(key: string): void;
  selectStrategy(id: string, params?: Record<string, unknown>, savedStrategyId?: string): void;
  reset(): void;
  load(): Promise<void>;
}

const KEY = 'lab.inputs.v1';

export const useLab = create<LabState>((set, get) => ({
  inputs: DEFAULT_INPUTS,
  loaded: false,
  update(patch) {
    set({ inputs: { ...get().inputs, ...patch } });
    void kvSet(KEY, get().inputs);
  },
  setPreset(key) {
    const preset = findPreset(key);
    if (!preset) return;
    const model = buildModel(preset.spec);
    const cur = get().inputs;
    const betId = model.bets.some((b) => b.id === cur.betId) ? cur.betId : preset.defaultBet;
    const sideBets = cur.sideBets.filter((s) => model.bets.some((b) => b.id === s.betId) && s.betId !== betId);
    get().update({ presetKey: key, betId, sideBets });
  },
  selectStrategy(id, params, savedStrategyId) {
    const current = get().inputs;
    const paramsByStrategy = { ...current.paramsByStrategy };
    if (!current.savedStrategyId) paramsByStrategy[current.strategyId] = current.strategyParams;
    get().update({
      strategyId: id,
      strategyParams: params ?? paramsByStrategy[id] ?? {},
      savedStrategyId,
      paramsByStrategy,
    });
  },
  reset() {
    set({ inputs: DEFAULT_INPUTS });
    void kvSet(KEY, DEFAULT_INPUTS);
  },
  async load() {
    const saved = await kvGet<Partial<LabInputs>>(KEY);
    set({ inputs: { ...DEFAULT_INPUTS, ...(saved ?? {}) }, loaded: true });
  },
}));
