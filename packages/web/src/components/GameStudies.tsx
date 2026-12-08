import { PHASE4_TEXT } from '@oddscope/content';
import { DEFERRED_GAMES, GAME_RULE_REGISTRY, MODEL_PRESETS, buildModel, findPreset, type ShoeModelSpec } from '@oddscope/games';
import type { CalcConfidenceResult } from '@oddscope/shared';
import { useEffect, useRef, useState } from 'react';
import { ChartCard } from '../charts/ChartCard';
import { moneyHistogram, realityPercent, shoePositionChart, sideCumulativeChart, sideRiskChart } from '../charts/builders';
import { num } from '../lib/format';
import { runCompute } from '../sim/pool';
import { DEFAULT_INPUTS, toConfig } from '../state/lab';
import { Basis, Button, Card, DataTable, Disclosure, Field, Notice, Select } from './ui';

function useStudy<T>() {
  const [result, setResult] = useState<T>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const cancel = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => {
    const stop = cancel.current;
    cancel.current = undefined;
    stop?.();
  }, []);
  const clear = () => {
    cancel.current?.();
    cancel.current = undefined;
    setBusy(false);
    setError('');
    setResult(undefined);
  };
  const run = (promise: Promise<T>, stop: () => void) => {
    clear();
    cancel.current = stop;
    setBusy(true);
    void promise.then((value) => {
      if (cancel.current === stop) setResult(value);
    }, (err: Error) => {
      if (cancel.current === stop) {
        stop();
        setError(err.message);
      }
    }).finally(() => {
      if (cancel.current !== stop) return;
      cancel.current = undefined;
      setBusy(false);
    });
  };
  return { result, error, busy, run, clear };
}

function Unavailable({ value }: { value: { reason: { ko: string }; confidence: CalcConfidenceResult } }) {
  return <Notice tone="caution"><Basis confidence={value.confidence} /> {value.reason.ko}</Notice>;
}

type SideResult = Awaited<ReturnType<typeof runCompute<'side-bet'>>['promise']>['value'];
const sidePresets = MODEL_PRESETS.filter((p) => p.spec.game !== 'blackjack' && buildModel(p.spec).bets.some((b) => b.group === 'side'));
const sideDeferred = [...new Map(GAME_RULE_REGISTRY.flatMap((r) => r.unavailableSideBets ?? [])
  .filter((b) => DEFERRED_GAMES.some((d) => d.id === b.id)).map((b) => [b.id, b])).values()];
const betOptions = (bets: ReturnType<typeof buildModel>['bets']) => bets.map((b) => ({ value: b.id, label: b.name.ko }));

export function SideBetStudy() {
  const [game, setGame] = useState('baccarat-player-banker-pair');
  const [sideId, setSideId] = useState('');
  const [mainId, setMainId] = useState('');
  const [rounds, setRounds] = useState('10');
  const study = useStudy<SideResult>();
  const preset = findPreset(game)!;
  const model = buildModel(preset.spec);
  const side = betOptions(model.bets.filter((b) => b.group === 'side'));
  const main = betOptions(model.bets.filter((b) => b.group !== 'side'));
  const selectedSide = sideId || side[0]!.value;
  const selectedMain = mainId || preset.defaultBet;
  const result = study.result;
  const risks = result?.available ? sideRiskChart(result) : null;
  const horizon = result?.available && result.cumulative.available ? result.cumulative.horizons[0] : undefined;
  const cumulative = horizon && sideCumulativeChart(horizon);
  return (
    <div className="space-y-3" data-testid="side-bet-study">
      <Card id="side-settings" title="사이드 베팅 분석">
        <p className="mb-3 text-sm text-ink-2">{PHASE4_TEXT.sidePurpose}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="게임 · 배당 규칙">{(id) => <Select id={id} testId="side-game" value={game}
            options={sidePresets.map((p) => ({ value: p.key, label: p.short.ko }))}
            onChange={(v) => { setGame(v); setSideId(''); setMainId(''); study.clear(); }} />}</Field>
          <Field label="사이드 베팅">{(id) => <Select id={id} testId="side-bet" value={selectedSide}
            options={side} onChange={(v) => { setSideId(v); study.clear(); }} />}</Field>
          <Field label="메인 베팅">{(id) => <Select id={id} value={selectedMain}
            options={main} onChange={(v) => { setMainId(v); study.clear(); }} />}</Field>
          <Field label="누적 판 수">{(id) => <Select id={id} testId="side-rounds" value={rounds}
            options={[1, 10, 100, 1000].map((n) => ({ value: String(n), label: num(n) }))}
            onChange={(v) => { setRounds(v); study.clear(); }} />}</Field>
        </div>
        <Button className="mt-3" testId="side-run" disabled={study.busy} onClick={() => {
          const task = runCompute('side-bet', { model: preset.spec, options: {
            sideBetId: selectedSide, mainBetId: selectedMain, stake: 100, rounds: [Number(rounds)],
          } });
          study.run(task.promise.then((res) => res.value), task.cancel);
        }}>{study.busy ? '계산 중…' : '계산 실행'}</Button>
      </Card>
      {study.error && <Notice tone="caution">{study.error}</Notice>}
      {result && !result.available && <Unavailable value={result} />}
      {result?.available && risks && (
        <>
          <Card id="side-comparison" title="메인과 사이드 위험 비교" actions={<Basis confidence={result.confidence} />}>
            <p className="mb-2 text-sm text-muted">각각 {num(result.stake)}원 기준 · 한 판 정산</p>
            <DataTable caption="한 판 위험 비교" testId="side-risk-table" {...risks.table} horizontal />
            {result.comparison.available ? <p className="mt-2 text-sm" data-testid="side-correlation">
              같은 판의 메인·사이드 손익 상관계수 {result.comparison.correlation === null ? '분산 0으로 계산 불가' : num(result.comparison.correlation, 6)}
            </p> : <Unavailable value={result.comparison} />}
          </Card>
          <ChartCard id="chart-side-risk" title="한 판 손익의 표준편차" {...risks} confidence={result.confidence} horizontalTable />
          {!result.cumulative.available && <Unavailable value={result.cumulative} />}
          {horizon && cumulative && <ChartCard id="chart-side-cumulative" title={`${num(horizon.rounds)}판 사이드 누적 손익`}
            {...cumulative} confidence={horizon.confidence} note={horizon.method === 'exact'
              ? `독립 시행 정확 합성곱 · 손실 확률 ${realityPercent(horizon.pLoss)}`
              : `몬테카를로 ${num(horizon.trials)}세션 · 시드 ${horizon.seed} · 손실 확률 ${realityPercent(horizon.pLoss.p)} (95% 구간 ${realityPercent(horizon.pLoss.lower)} ~ ${realityPercent(horizon.pLoss.upper)})`} />}
        </>
      )}
      <Disclosure title="자료 부족 사이드 베팅" testId="side-deferred">
        <DataTable caption="보류 사이드 베팅" head={['베팅', '자료 부족 사유']}
          rows={sideDeferred.map((b) => [DEFERRED_GAMES.find((g) => g.id === b.id)!.name.ko, b.reason])} />
      </Disclosure>
    </div>
  );
}

const SHOE_OPTIONS = [{ value: 'baccarat', label: '바카라 · 뱅커' }, { value: 'dragon-tiger', label: '드래곤 타이거 · 드래곤' }];
const OUTCOME_LABELS: Record<string, string> = {
  PLAYER: '플레이어 승리', BANKER: '뱅커 승리', TIE: '무승부',
  DRAGON: '드래곤 승리', TIGER: '타이거 승리', SUITED_TIE: '같은 무늬 무승부', UNSUITED_TIE: '다른 무늬 무승부',
};
type PositionResult = Awaited<ReturnType<typeof runCompute<'shoe-position'>>['promise']>['value'];
type ComparisonResult = Awaited<ReturnType<typeof runCompute<'shoe-vs-iid'>>['promise']>['value'];

export function ShoeStudy() {
  const [game, setGame] = useState<'baccarat' | 'dragon-tiger'>('baccarat');
  const [outcome, setOutcome] = useState('0');
  const study = useStudy<[PositionResult, ComparisonResult]>();
  const result = study.result;
  const positions = result?.[0];
  const comparison = result?.[1];
  const outcomes = positions?.rows[0]?.outcomes ?? [];
  const label = outcomes[Number(outcome)]?.outcome;
  const positionChart = positions && label && shoePositionChart(positions, Number(outcome), OUTCOME_LABELS[label] ?? label);
  const comparisonChart = comparison && moneyHistogram('원', [
    { name: '독립 시행', histogram: comparison.iid.histogram },
    { name: '유한 슈', histogram: comparison.finiteShoe.histogram },
  ], { axis: '20판 순손익 (원)' });
  return (
    <div className="space-y-3" data-testid="finite-shoe-study">
      <Notice>{PHASE4_TEXT.shoePurpose}</Notice>
      <Card id="shoe-settings" title="유한 슈와 독립 시행">
        <Field label="게임">{(id) => <Select id={id} testId="shoe-game" value={game} options={SHOE_OPTIONS}
          onChange={(v) => { setGame(v === 'baccarat' ? v : 'dragon-tiger'); setOutcome('0'); study.clear(); }} />}</Field>
        <p className="my-2 text-sm text-muted">8덱 · 기본 번·컷 규칙 · 고정 100원 · 세션당 최대 20판 · 표본 2,000개씩 · 시드 20261124</p>
        <Button testId="shoe-run" disabled={study.busy} onClick={() => {
          const model: ShoeModelSpec = game === 'baccarat' ? { game } : { game, variant: 'evolution' };
          const config = toConfig({ ...DEFAULT_INPUTS, betId: game === 'baccarat' ? 'banker' : 'dragon',
            baseUnit: 100, minBet: 100, chip: 100, initialBankroll: 10_000,
            stopLoss: null, targetProfit: null, maxRounds: 20 });
          const args = { seed: DEFAULT_INPUTS.seed, shoe: {} };
          const byPosition = runCompute('shoe-position', { ...args, game, decks: 8, trials: 2000, positions: [1, 5, 10, 15, 20, 30, 40, 50, 60] });
          const vsIid = runCompute('shoe-vs-iid', { ...args, config: { ...config, model }, sessions: 2000 });
          study.run(Promise.all([byPosition.promise.then((r) => r.value), vsIid.promise.then((r) => r.value)]),
            () => { byPosition.cancel(); vsIid.cancel(); });
        }}>{study.busy ? '계산 중…' : '실험 실행'}</Button>
      </Card>
      {study.error && <Notice tone="caution">{study.error}</Notice>}
      {positions && positionChart && (
        <>
          <Field label="위치별로 볼 결과">{(id) => <Select id={id} value={outcome} onChange={setOutcome}
            options={outcomes.map((o, index) => ({ value: String(index), label: OUTCOME_LABELS[o.outcome] ?? o.outcome }))} />}</Field>
          <ChartCard id="chart-shoe-position" title="판 위치별 결과 확률" {...positionChart} confidence={positions.confidence}
            note={`시뮬레이션 ${num(positions.trials)}개 슈 · 각 위치에 도달한 표본만 집계 · 새 슈는 정확 열거 기준`} />
        </>
      )}
      {comparison && comparisonChart && (
        <ChartCard id="chart-shoe-compare" title="독립 시행과 유한 슈의 세션 손익 분포" {...comparisonChart} confidence={comparison.confidence}
          note={<>
            몬테카를로 각 {num(comparison.sessions)}세션 · 동일 시드 · 같은 금액 구간
            <DataTable caption="모델별 추정 평균과 손실 확률" head={['모델', '평균 순손익 (원) 및 95% 구간', '손실 확률 및 95% 구간']}
              rows={([['독립 시행', comparison.iid], ['유한 슈', comparison.finiteShoe]] as const).map(([name, { mean, loss }]) => {
                return [name, `${num(mean.mean, 2)} (${num(mean.lower, 2)} ~ ${num(mean.upper, 2)})`,
                  `${realityPercent(loss.p)} (${realityPercent(loss.lower)} ~ ${realityPercent(loss.upper)})`];
              })} />
          </>} />
      )}
    </div>
  );
}
