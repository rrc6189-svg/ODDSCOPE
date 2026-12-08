import { MODEL_PRESETS, analyzeBet, buildModel, findPreset } from '@oddscope/games';
import { STRATEGY_DEFINITIONS, getStrategyDefinition } from '@oddscope/strategies';
import { useMemo, useState } from 'react';
import { STRATEGY_GUIDE } from '@oddscope/content';
import { money, pct } from '../lib/format';
import { labModelSpec, useLab, type LabInputs } from '../state/lab';
import { useSettings } from '../state/settings';
import { useSavedStrategies } from '../state/strategies';
import { Field, NumberInput, Notice, Segmented, Select, Term, useInputDraftError } from './ui';
import { BlackjackRuleFields } from './BlackjackRules';

const GAME_GROUP: Record<string, string> = {
  baccarat: '바카라',
  roulette: '룰렛',
  'sic-bo': '식보',
  'dragon-tiger': '드래곤 타이거',
  'fan-tan': '판탄',
  'bac-bo': '박보',
  'andar-bahar': '안다르 바하르',
  blackjack: '블랙잭',
};

const FAMILY_LABEL: Record<string, string> = {
  fixed: '고정',
  proportional: '비율',
  'negative-progression': '손실 추격형',
  'positive-progression': '승리 활용형',
  generalized: '사용자 정의',
  composite: '복합',
  reference: '기준선',
};

export function presetOptions() {
  return MODEL_PRESETS.map((p) => ({
    value: p.key,
    label: p.short.ko,
    group: GAME_GROUP[p.gameId] ?? p.gameId,
  }));
}

export function strategyOptions() {
  return STRATEGY_DEFINITIONS.map((d) => ({
    value: d.id as string,
    label: d.name.ko,
    group: FAMILY_LABEL[d.family] ?? d.family,
  }));
}

export function GameBetFields({ compact }: { compact?: boolean }) {
  const inputs = useLab((s) => s.inputs);
  const update = useLab((s) => s.update);
  const setPreset = useLab((s) => s.setPreset);
  const { presetKey, blackjackRules } = inputs;
  const spec = useMemo(() => labModelSpec({ presetKey, blackjackRules }), [presetKey, blackjackRules]);
  const model = useMemo(() => buildModel(spec), [spec]);
  const bet = model.bets.find((b) => b.id === inputs.betId);
  const a = bet ? analyzeBet(model, bet.id) : null;
  return (
    <div className={`grid gap-3 ${compact ? '' : 'sm:grid-cols-2'}`}>
      <Field label="게임 · 규칙 변형">
        {(id) => (
          <Select
            id={id}
            testId="preset-select"
            value={inputs.presetKey}
            onChange={setPreset}
            options={presetOptions()}
          />
        )}
      </Field>
      <Field
        label="베팅"
        help={
          a ? (
            <>
              하우스 엣지 <span className="num text-ink-2">{pct(a.houseEdge, 2)}</span> · 이길 확률{' '}
              <span className="num text-ink-2">{pct(a.pWin, 1)}</span>
            </>
          ) : undefined
        }
      >
        {(id) => (
          <Select
            id={id}
            testId="bet-select"
            value={inputs.betId}
            onChange={(v) => update({ betId: v, sideBets: inputs.sideBets.filter((s) => s.betId !== v) })}
            options={model.bets.map((b) => ({ value: b.id, label: b.name.ko }))}
          />
        )}
      </Field>
      {spec.game === 'blackjack' && (
        <div className="min-w-0 sm:col-span-2">
          <BlackjackRuleFields rules={spec.rules} onChange={(rules) => update({ blackjackRules: rules })} />
        </div>
      )}
    </div>
  );
}

export function MoneyFields({ expert }: { expert: boolean }) {
  const i = useLab((s) => s.inputs);
  const update = useLab((s) => s.update);
  const unit = useSettings((s) => s.unit);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="초기 자금" help={money(i.initialBankroll, unit)}>
        {(id) => (
          <NumberInput
            id={id}
            testId="bankroll-input"
            value={i.initialBankroll}
            min={1}
            onChange={(v) => update({ initialBankroll: v ?? 0 })}
            suffix={unit === 'unit' ? '' : '원'}
          />
        )}
      </Field>
      <Field label="기본 베팅 단위" help={`${money(i.baseUnit, unit)} — 전략이 1단위로 거는 금액`}>
        {(id) => (
          <NumberInput
            id={id}
            testId="unit-input"
            value={i.baseUnit}
            min={1}
            step={i.chip}
            onChange={(v) => update({ baseUnit: v ?? 0 })}
          />
        )}
      </Field>
      {expert && (
        <>
          <Field label="테이블 최소 베팅">
            {(id) => (
              <NumberInput id={id} value={i.minBet} min={1} onChange={(v) => update({ minBet: v ?? 0 })} />
            )}
          </Field>
          <Field label="테이블 최대 베팅" help="비우면 제한 없음">
            {(id) => (
              <NumberInput id={id} nullable value={i.maxBet} onChange={(v) => update({ maxBet: v })} />
            )}
          </Field>
          <Field label="칩 단위" help="모든 베팅은 이 금액의 배수">
            {(id) => (
              <NumberInput id={id} value={i.chip} min={1} onChange={(v) => update({ chip: v ?? 1 })} />
            )}
          </Field>
        </>
      )}
    </div>
  );
}

export function StopFields({ expert }: { expert: boolean }) {
  const i = useLab((s) => s.inputs);
  const update = useLab((s) => s.update);
  const unit = useSettings((s) => s.unit);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field
        label="목표 수익 (도달 시 종료)"
        help={i.targetProfit !== null ? money(i.targetProfit, unit) : '비우면 목표 없음'}
      >
        {(id) => (
          <NumberInput
            id={id}
            testId="target-input"
            nullable
            value={i.targetProfit}
            onChange={(v) => update({ targetProfit: v })}
          />
        )}
      </Field>
      <Field
        label={<Term id="stop-loss">손실 한도 (도달 시 종료)</Term>}
        help={i.stopLoss !== null ? money(i.stopLoss, unit) : '비우면 자금 소진까지'}
      >
        {(id) => (
          <NumberInput
            id={id}
            testId="stoploss-input"
            nullable
            value={i.stopLoss}
            onChange={(v) => update({ stopLoss: v })}
          />
        )}
      </Field>
      <Field label="최대 회차" help="모든 세션은 이 회차 안에서 끝납니다">
        {(id) => (
          <NumberInput
            id={id}
            testId="rounds-input"
            value={i.maxRounds}
            min={1}
            onChange={(v) => update({ maxRounds: v ?? 1 })}
          />
        )}
      </Field>
      {expert ? (
        <>
          <Field
            label="손실 한도 적용 방식"
            help={
              i.stopLossMode === 'reserve'
                ? '바닥을 넘는 베팅을 줄이거나 베팅 전에 종료 — 손실이 한도를 넘지 않음'
                : '라운드가 끝난 뒤 판정 — 마지막 베팅만큼 한도를 넘을 수 있음'
            }
          >
            {(id) => (
              <Select
                id={id}
                testId="stoploss-mode"
                value={i.stopLossMode}
                onChange={(v) => update({ stopLossMode: v })}
                options={[
                  { value: 'reserve', label: '사전 예약 (손실 한도 엄수)' },
                  { value: 'after-round', label: '라운드 후 판정 (초과 가능)' },
                ]}
              />
            )}
          </Field>
          <Field label="연속 패배 제한">
            {(id) => (
              <NumberInput
                id={id}
                nullable
                value={i.maxLosingStreak}
                min={1}
                onChange={(v) => update({ maxLosingStreak: v })}
              />
            )}
          </Field>
          <Field label="연속 승리 제한">
            {(id) => (
              <NumberInput
                id={id}
                nullable
                value={i.maxWinningStreak}
                min={1}
                onChange={(v) => update({ maxWinningStreak: v })}
              />
            )}
          </Field>
          <Field
            label={<Term id="trailing-stop">트레일링 스톱 활성화 수익</Term>}
            help="이 수익에 도달한 뒤부터 작동"
          >
            {(id) => (
              <NumberInput
                id={id}
                nullable
                value={i.trailing?.activateAt ?? null}
                onChange={(v) =>
                  update({
                    trailing:
                      v === null
                        ? null
                        : {
                            activateAt: v,
                            giveBack: i.trailing?.giveBack ?? Math.max(i.baseUnit, Math.round(v / 2)),
                          },
                  })
                }
              />
            )}
          </Field>
          <Field label="트레일링 스톱 반납 한도" help="최고 잔액에서 이만큼 떨어지면 종료">
            {(id) => (
              <NumberInput
                id={id}
                nullable
                value={i.trailing?.giveBack ?? null}
                onChange={(v) =>
                  update({ trailing: v === null || !i.trailing ? null : { ...i.trailing, giveBack: v } })
                }
              />
            )}
          </Field>
          <Field label="시간 제한 (분)" help={`시간당 ${i.roundsPerHour}판 가정`}>
            {(id) => (
              <NumberInput
                id={id}
                nullable
                value={i.timeMinutes}
                min={1}
                onChange={(v) => update({ timeMinutes: v })}
              />
            )}
          </Field>
          <Field label="시간당 판 수 (가정)">
            {(id) => (
              <NumberInput
                id={id}
                value={i.roundsPerHour}
                min={1}
                onChange={(v) => update({ roundsPerHour: v ?? 60 })}
              />
            )}
          </Field>
        </>
      ) : null}
    </div>
  );
}

export function PolicyFields() {
  const i = useLab((s) => s.inputs);
  const update = useLab((s) => s.update);
  const p = i.policies;
  const set = (patch: Partial<LabInputs['policies']>) => update({ policies: { ...p, ...patch } });
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="자금이 부족할 때">
        {(id) => (
          <Select
            id={id}
            value={p.insufficientFunds}
            onChange={(v) => set({ insufficientFunds: v })}
            options={[
              { value: 'bet-remaining', label: '남은 금액만 베팅' },
              { value: 'stop', label: '종료' },
            ]}
          />
        )}
      </Field>
      <Field label="테이블 최대 초과 시">
        {(id) => (
          <Select
            id={id}
            value={p.tableMax}
            onChange={(v) => set({ tableMax: v })}
            options={[
              { value: 'stop', label: '종료' },
              { value: 'cap', label: '최대 베팅으로 제한' },
            ]}
          />
        )}
      </Field>
      <Field label="테이블 최소 미만 시">
        {(id) => (
          <Select
            id={id}
            value={p.tableMin}
            onChange={(v) => set({ tableMin: v })}
            options={[
              { value: 'raise', label: '최소 베팅으로 올림' },
              { value: 'stop', label: '종료' },
            ]}
          />
        )}
      </Field>
      <Field label="무승부(push) 시 전략 상태">
        {(id) => (
          <Select
            id={id}
            value={p.push}
            onChange={(v) => set({ push: v })}
            options={[
              { value: 'hold', label: '유지' },
              { value: 'reset', label: '초기화' },
            ]}
          />
        )}
      </Field>
    </div>
  );
}

export function SideBetFields() {
  const i = useLab((s) => s.inputs);
  const update = useLab((s) => s.update);
  const model = useMemo(() => buildModel(findPreset(i.presetKey)!.spec), [i.presetKey]);
  const candidates = model.bets.filter((b) => b.id !== i.betId);
  const [pick, setPick] = useState(candidates[0]?.id ?? '');
  return (
    <div className="space-y-2">
      <p className="text-[12px] text-muted">
        같은 라운드에 매번 고정 금액으로 함께 거는 베팅입니다. 같은 결과로 정산되므로 상관관계가 정확히
        반영됩니다.
      </p>
      {i.sideBets.map((s, k) => (
        <div key={s.betId} className="flex items-end gap-2">
          <Field className="flex-1" label={model.bets.find((b) => b.id === s.betId)?.name.ko ?? s.betId}>
            {(id) => (
              <NumberInput
                id={id}
                value={s.stake}
                min={0}
                onChange={(v) =>
                  update({ sideBets: i.sideBets.map((x, j) => (j === k ? { ...x, stake: v ?? 0 } : x)) })
                }
              />
            )}
          </Field>
          <button
            type="button"
            className="mb-0.5 h-10 cursor-pointer rounded-md border border-line-strong px-3 text-[13px] text-ink-2 hover:text-critical"
            onClick={() => update({ sideBets: i.sideBets.filter((_, j) => j !== k) })}
          >
            삭제
          </button>
        </div>
      ))}
      {candidates.length > 0 && (
        <div className="flex items-end gap-2">
          <Field className="flex-1" label="사이드 베팅 추가">
            {(id) => (
              <Select
                id={id}
                value={pick}
                onChange={setPick}
                options={candidates
                  .filter((b) => !i.sideBets.some((s) => s.betId === b.id))
                  .map((b) => ({ value: b.id, label: b.name.ko }))}
              />
            )}
          </Field>
          <button
            type="button"
            className="mb-0.5 h-10 cursor-pointer rounded-md border border-line-strong px-3 text-[13px] text-ink hover:bg-surface-2"
            onClick={() =>
              pick &&
              !i.sideBets.some((s) => s.betId === pick) &&
              update({ sideBets: [...i.sideBets, { betId: pick, stake: i.chip }] })
            }
          >
            추가
          </button>
        </div>
      )}
    </div>
  );
}

export function StrategyFields({ expert }: { expert: boolean }) {
  const i = useLab((s) => s.inputs);
  const selectStrategy = useLab((s) => s.selectStrategy);
  const saved = useSavedStrategies();
  const selected = i.savedStrategyId ? saved.find((s) => s.id === i.savedStrategyId) : undefined;
  const options = [
    ...strategyOptions(),
    ...saved.map((s) => ({ value: s.id, label: s.name, group: '저장한 전략' })),
    ...(i.savedStrategyId && !selected ? [{ value: i.savedStrategyId, label: '현재 불러온 사용자 전략', group: '사용자 정의' }] : []),
  ];
  const def = getStrategyDefinition(i.strategyId);
  const guide = STRATEGY_GUIDE[i.strategyId];
  return (
    <div className="space-y-3">
      <Field label="베팅 전략" help={def.summary.ko}>
        {(id) => (
          <Select
            id={id}
            testId="strategy-select"
            value={i.savedStrategyId ?? i.strategyId}
            onChange={(v) => {
              const item = saved.find((s) => s.id === v);
              if (item) selectStrategy('sequence', { ...item.params }, item.id);
              else selectStrategy(v);
            }}
            options={options}
          />
        )}
      </Field>
      {guide && !expert && <Notice>{guide.lossStructure}</Notice>}
      {expert && !i.savedStrategyId && <StrategyParams />}
      {i.savedStrategyId && <p className="text-sm text-muted">불러온 설정 · {i.strategyParams.units instanceof Array
        ? i.strategyParams.units.join(' → ') : ''}배</p>}
    </div>
  );
}

/** Generic parameter editor driven by the strategy's defaults. */
export function StrategyParams() {
  const i = useLab((s) => s.inputs);
  const update = useLab((s) => s.update);
  const def = getStrategyDefinition(i.strategyId);
  if (i.strategyId === 'sequence' && Array.isArray(i.strategyParams.moves)) {
    return <p className="text-[12px] text-muted">단계별 이동 규칙은 전략 랩의 전략 빌더에서 편집합니다.</p>;
  }
  const params = { ...def.defaults, ...i.strategyParams } as Record<string, unknown>;
  // `reverse` is fixed by the strategy id (Labouchere vs reverse Labouchere).
  const keys = Object.keys(def.defaults).filter((k) => k !== 'reverse');
  if (keys.length === 0) return <p className="text-[12px] text-muted">설정할 매개변수가 없습니다.</p>;
  const set = (k: string, v: unknown) => update({ strategyParams: { ...useLab.getState().inputs.strategyParams, [k]: v } });
  const isNumberList = (v: unknown) => Array.isArray(v) && v.every((x) => typeof x === 'number');
  const complex = keys.filter((k) => {
    const d = (def.defaults as Record<string, unknown>)[k];
    return d !== null && typeof d === 'object' && !isNumberList(d);
  });
  const label = (k: string) => PARAM_LABELS[k] ?? k;
  const choices = (k: string, d: string) =>
    k === 'onComplete' && (i.strategyId === 'labouchere' || i.strategyId === 'reverse-labouchere')
      ? ['restart', 'stop']
      : (STRING_CHOICES[k] ?? [d]);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {keys
        .filter((k) => !complex.includes(k))
        .map((k) => {
          const d = (def.defaults as Record<string, unknown>)[k];
          const v = params[k];
          if (Array.isArray(d)) {
            return (
              <StrategyTextParam
                key={`${i.strategyId}:${k}`}
                label={label(k)}
                help="쉼표로 구분한 정수 목록"
                value={Array.isArray(v) ? v.join(', ') : String(v)}
                onChange={(x) => set(k, x)}
              />
            );
          }
          if (typeof d === 'boolean') {
            return (
              <Field key={`${i.strategyId}:${k}`} label={label(k)}>
                {(id) => (
                  <Select
                    id={id}
                    value={String(v)}
                    onChange={(x) => set(k, x === 'true')}
                    options={[
                      { value: 'true', label: '예' },
                      { value: 'false', label: '아니오' },
                    ]}
                  />
                )}
              </Field>
            );
          }
          if (typeof d === 'string') {
            const opts = choices(k, d);
            return (
              <Field key={`${i.strategyId}:${k}`} label={label(k)}>
                {(id) => (
                  <Select
                    id={id}
                    value={String(v)}
                    onChange={(x) => set(k, x)}
                    options={opts.map((o) => ({ value: o, label: CHOICE_LABELS[o] ?? o }))}
                  />
                )}
              </Field>
            );
          }
          return (
            <Field key={`${i.strategyId}:${k}`} label={label(k)}>
              {(id) => (
                <NumberInput
                  id={id}
                  nullable={d === null}
                  value={(v as number | null) ?? null}
                  step={typeof d === 'number' && !Number.isInteger(d) ? 0.01 : 1}
                  onChange={(x) => set(k, x)}
                />
              )}
            </Field>
          );
        })}
      {complex.map((k) => (
        <StrategyTextParam
          key={`${i.strategyId}:${k}`}
          json
          label={`${label(k)} (JSON)`}
          help={
            k === 'phases'
              ? '예: [{ "strategy": { "id": "flat" }, "switchWhen": { "profitAtMost": -50000 } }, { "strategy": { "id": "dalembert" } }]'
              : '예: { "kind": "multiply", "factor": 2 } · same · reset · add'
          }
          value={JSON.stringify(params[k], null, 1)}
          onChange={(x) => set(k, x)}
        />
      ))}
    </div>
  );
}

function StrategyTextParam(props: { label: string; help: string; value: string; json?: boolean; onChange: (value: unknown) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useInputDraftError(props.label, error);
  const onChange = (text: string) => {
    setDraft(text);
    let value: unknown;
    try {
      if (props.json) value = JSON.parse(text);
      else {
        const list = text.split(/[,\s]+/).filter(Boolean).map(Number);
        if (!list.length || !list.every(Number.isSafeInteger)) throw new Error();
        value = list;
      }
    } catch {
      setError(props.json ? 'JSON 형식이 올바르지 않습니다.' : '쉼표로 구분한 정수 목록을 입력해 주세요.');
      return;
    }
    setError(null);
    props.onChange(value);
  };
  return (
    <Field label={props.label} help={props.help} error={error ?? undefined} className={props.json ? 'sm:col-span-2' : undefined}>
      {(id) => {
        const attrs = {
          id, value: draft ?? props.value, 'aria-invalid': error ? true : undefined,
          onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(e.target.value),
          onBlur: () => { if (!error) setDraft(null); },
        };
        return props.json
          ? <textarea {...attrs} className="num min-h-20 w-full rounded-md border border-line-strong bg-bg p-2 text-[13px] text-ink" />
          : <input {...attrs} className="num h-10 w-full rounded-md border border-line-strong bg-bg px-3 text-[14px] text-ink" />;
      }}
    </Field>
  );
}

const PARAM_LABELS: Record<string, string> = {
  initialUnits: '시작 단위 수',
  onWin: '승리 시 규칙',
  onLoss: '패배 시 규칙',
  minUnits: '최소 단위 수',
  maxUnits: '최대 단위 수',
  lossStreakCap: '연패 상한',
  onLossStreakCap: '연패 상한 도달 시',
  winStreakCap: '연승 상한',
  onWinStreakCap: '연승 상한 도달 시',
  winStepBack: '승리 시 뒤로 가는 칸 수',
  maxIndex: '최대 수열 위치',
  onCap: '상한 도달 시',
  sequence: '시작 수열',
  maxLength: '최대 목록 길이',
  onMaxLength: '최대 길이 도달 시',
  onComplete: '수열 완료 시',
  goalUnits: '사이클 목표 (단위)',
  fraction: '베팅 비율 (0~1)',
  multiplier: '켈리 배수',
  units: '단계별 단위 배수',
  phases: '단계 구성',
};

const CHOICE_LABELS: Record<string, string> = {
  reset: '처음으로',
  stop: '종료',
  hold: '유지',
  'stay-last': '마지막 단계 유지',
  restart: '새 목록으로 다시 시작',
  next: '다음 단계',
  stay: '현재 단계 유지',
  back: '이전 단계',
};

const STRING_CHOICES: Record<string, string[]> = {
  onLossStreakCap: ['reset', 'stop', 'hold'],
  onWinStreakCap: ['reset', 'stop', 'hold'],
  onCap: ['reset', 'stop', 'hold'],
  onMaxLength: ['reset', 'stop'],
  onComplete: ['reset', 'stop', 'stay-last'],
  onWin: ['next', 'reset', 'stay', 'back'],
  onLoss: ['next', 'reset', 'stay', 'back'],
};

export function SessionsFields() {
  const i = useLab((s) => s.inputs);
  const update = useLab((s) => s.update);
  const mode = useSettings((s) => s.mode);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="가상 세션 수" help="많을수록 추정이 정확해지고 시간이 오래 걸립니다">
        {(id) =>
          mode === 'beginner' ? (
            <Select
              id={id}
              testId="sessions-select"
              value={String(i.sessions)}
              onChange={(v) => update({ sessions: Number(v) })}
              options={[
                { value: '5000', label: '빠르게 (5,000)' },
                { value: '20000', label: '표준 (20,000)' },
                { value: '100000', label: '정밀 (100,000)' },
              ].concat(
                [5000, 20000, 100000].includes(i.sessions)
                  ? []
                  : [{ value: String(i.sessions), label: i.sessions.toLocaleString() }],
              )}
            />
          ) : (
            <NumberInput
              id={id}
              testId="sessions-input"
              value={i.sessions}
              min={100}
              max={1_000_000}
              onChange={(v) => update({ sessions: v ?? 0 })}
            />
          )
        }
      </Field>
      {mode === 'expert' && (
        <Field label={<Term id="seed">시드</Term>} help="같은 시드·설정 → 같은 결과">
          {(id) => (
            <NumberInput
              id={id}
              testId="seed-input"
              value={i.seed}
              min={0}
              onChange={(v) => update({ seed: v ?? 0 })}
            />
          )}
        </Field>
      )}
    </div>
  );
}

export function ModeNote() {
  const mode = useSettings((s) => s.mode);
  const set = useSettings((s) => s.set);
  return (
    <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
      <span>
        {mode === 'beginner'
          ? '초보자 모드: 핵심 항목만 보입니다.'
          : '전문가 모드: 모든 매개변수를 보여줍니다.'}
      </span>
      <Segmented
        label="입력 모드"
        value={mode}
        options={[
          { value: 'beginner', label: '초보자' },
          { value: 'expert', label: '전문가' },
        ]}
        onChange={(v) => set('mode', v)}
      />
    </div>
  );
}
