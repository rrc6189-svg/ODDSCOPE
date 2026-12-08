import { ORIGINAL_30, RULE_GUIDE, STRATEGY_GUIDE, TERMINATION_RISK_METRICS, terminationProbability, type StrategyGuide } from '@oddscope/content';
import { analyzeBet, buildModel } from '@oddscope/games';
import { compileSession, materializeConfig } from '@oddscope/simulation';
import { STRATEGY_DEFINITIONS, getStrategyDefinition, strategyGraph, type SequenceParams } from '@oddscope/strategies';
import { useMemo, useRef, useState } from 'react';
import { ChartCard } from '../charts/ChartCard';
import { StrategyBuilder } from '../components/StrategyBuilder';
import {
  evComparison,
  lossChainChart,
  riskRadar,
  strategyStateGraph,
  type CompareEntry,
} from '../charts/builders';
import {
  Basis,
  Button,
  Card,
  DataTable,
  Notice,
  PageHeader,
  ProgressBar,
  Select,
  TabPanel,
  Tabs,
} from '../components/ui';
import { money } from '../lib/format';
import { configCalculationSource, resultConfidence } from '../lib/confidence';
import { detectDevice } from '../sim/device';
import { runExact, runPoolSummarized } from '../sim/pool';
import { toConfig, translateProblem, useLab } from '../state/lab';
import { useSettings } from '../state/settings';
import { useSavedStrategies } from '../state/strategies';

const CATEGORY_LABEL: Record<StrategyGuide['category'], string> = {
  'bet-sizing': '베팅액 결정 전략',
  'stop-rule': '종료 조건',
  constraint: '제약',
  composite: '복합 전략',
  reference: '기준선',
};

const GUIDE_FIELDS: [keyof StrategyGuide, string][] = [
  ['history', '역사와 개념'],
  ['mechanism', '작동 규칙'],
  ['sizing', '베팅 금액 변경'],
  ['suitableBets', '적합한 게임·베팅'],
  ['math', '수학적 원리'],
  ['expectedValue', '기대손익'],
  ['targetVsEv', '목표 달성 확률과 기대값'],
  ['lossStructure', '손실 발생 구조'],
  ['maxLoss', '최대 손실 위험'],
  ['limitations', '한계와 가정'],
  ['comparison', '다른 전략과의 비교'],
];

function Encyclopedia() {
  const [id, setId] = useState<string>('martingale');
  const mode = useSettings((s) => s.mode);
  const g = STRATEGY_GUIDE[id]!;
  const def = getStrategyDefinition(id);
  const fields =
    mode === 'beginner'
      ? GUIDE_FIELDS.filter(([k]) =>
          ['mechanism', 'expectedValue', 'targetVsEv', 'lossStructure', 'maxLoss'].includes(k),
        )
      : GUIDE_FIELDS;
  const groups = ['bet-sizing', 'composite', 'reference'] as const;
  return (
    <div className="grid gap-3 lg:grid-cols-[240px_minmax(0,1fr)]">
      <nav aria-label="전략 목록" className="rounded-lg border border-line bg-surface p-2">
        {groups.map((cat) => (
          <div key={cat} className="mb-2">
            <h3 className="px-2 py-1 text-[11px] font-semibold tracking-wide text-muted uppercase">
              {CATEGORY_LABEL[cat]}
            </h3>
            <ul>
              {STRATEGY_DEFINITIONS.filter((d) => STRATEGY_GUIDE[d.id]?.category === cat).map((d) => (
                <li key={d.id}>
                  <button
                    type="button"
                    onClick={() => setId(d.id)}
                    aria-current={id === d.id ? 'true' : undefined}
                    data-testid={`strategy-${d.id}`}
                    className={`w-full cursor-pointer rounded px-2 py-1.5 text-left text-[13px] ${id === d.id ? 'bg-surface-3 text-teal' : 'text-ink-2 hover:bg-surface-2 hover:text-ink'}`}
                  >
                    {d.name.ko}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      <Card title={def.name.ko} id="strategy-guide">
        <p className="mb-3 text-[13px] text-muted">
          {CATEGORY_LABEL[g.category]} · {def.summary.ko}
        </p>
        <Notice tone="caution">
          베팅 금액을 조절하는 방식은 음의 기대값을 양수로 바꾸지 못합니다. 기대손실 = 하우스 엣지 × 누적
          베팅액입니다.
        </Notice>
        <dl className="mt-3 space-y-3" data-testid="guide-fields">
          {fields.map(([k, label]) => (
            <div key={k}>
              <dt className="text-[12px] font-semibold text-teal">{label}</dt>
              <dd className="mt-0.5 text-[14px] leading-relaxed text-ink-2">{g[k]}</dd>
            </div>
          ))}
        </dl>
      </Card>
    </div>
  );
}

interface CompareState {
  running: boolean;
  index: number;
  done: number;
  total: number;
  entries: CompareEntry[];
  skipped: string[];
  source?: ReturnType<typeof configCalculationSource>;
}

const DEFAULT_COMPARE = ['flat', 'martingale', 'dalembert', 'fibonacci', 'paroli', 'no-play'];

function Comparison() {
  const inputs = useLab((s) => s.inputs);
  const saved = useSavedStrategies();
  const unit = useSettings((s) => s.unit);
  const settings = useSettings();
  const [selected, setSelected] = useState<string[]>(DEFAULT_COMPARE);
  const [sessions, setSessions] = useState(10_000);
  const [st, setSt] = useState<CompareState>({
    running: false,
    index: 0,
    done: 0,
    total: 0,
    entries: [],
    skipped: [],
  });
  const cancelRef = useRef<() => void>(() => {});
  const cancelled = useRef(false);
  const built = useMemo(
    () => (st.entries.length ? evComparison(st.entries, unit) : null),
    [st.entries, unit],
  );
  const radar = useMemo(
    () => (st.entries.length >= 2 ? riskRadar(st.entries, unit) : null),
    [st.entries, unit],
  );

  const toggle = (id: string) =>
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= 8 ? s : [...s, id]));

  const run = async () => {
    cancelled.current = false;
    const device = detectDevice();
    const workers = settings.workers > 0 ? settings.workers : device.workers;
    const entries: CompareEntry[] = [];
    const skipped: string[] = [];
    const source = configCalculationSource(toConfig(inputs).model, inputs.presetKey);
    setSt({ running: true, index: 0, done: 0, total: selected.length, entries, skipped, source });
    for (let k = 0; k < selected.length && !cancelled.current; k++) {
      const key = selected[k]!;
      const custom = saved.find((item) => item.id === key);
      if (!custom && key.startsWith('strategy.sequence.')) continue;
      const id = custom ? 'sequence' : key;
      const label = custom?.name ?? getStrategyDefinition(id).name.ko;
      const strategyParams = custom ? { ...custom.params }
        : id === inputs.strategyId && !inputs.savedStrategyId ? inputs.strategyParams
          : inputs.paramsByStrategy?.[id] ?? {};
      const cfg = toConfig({
        ...inputs,
        strategyId: id,
        strategyParams,
      });
      try {
        // validate before launching workers
        compileSession(materializeConfig(cfg));
      } catch (e) {
        const problems = (e as { problems?: string[] }).problems;
        skipped.push(
          `${label}: ${problems ? problems.map(translateProblem).join(' ') : (e as Error).message}`,
        );
        continue;
      }
      // Monte Carlo (common random numbers: same seed for every strategy) …
      // Aggregation and summary run in a worker (PHASE 3), not on the UI thread.
      const handle = runPoolSummarized(
        {
          config: cfg,
          sessions,
          seed: inputs.seed,
          workers,
          memoryLimitSessions: device.memoryLimitSessions,
          intervalMs: 60_000,
          collect: { samplePaths: 0, bandSessions: 0, memoryLimitSessions: device.memoryLimitSessions },
        },
        (p) => setSt((s) => ({ ...s, index: k, done: p.done, total: sessions })),
      );
      const ex = runExact(cfg, 60_000, 1_500);
      cancelRef.current = () => {
        handle.cancel();
        ex.cancel();
      };
      try {
        const res = await handle.promise;
        if (!res.summary) throw new Error('완료된 세션이 없습니다.');
        const s = res.summary;
        const attempt = await ex.promise.catch(() => null);
        const exact = attempt && attempt.method === 'exact' ? attempt.result : null;
        const reasons = exact ? { ...exact, reasonProbabilities: exact.reasonProbabilities as Record<string, number> } : null;
        entries.push({
          label,
          mean: exact ? exact.expectedProfit : s.profit.mean,
          lower: exact ? exact.expectedProfit : s.profit.lower,
          upper: exact ? exact.expectedProfit : s.profit.upper,
          exact: !!exact,
          pTarget: exact ? (exact.reasonProbabilities.TARGET_REACHED ?? 0) : s.probabilities.targetReached.p,
          pStop: terminationProbability(s, reasons, TERMINATION_RISK_METRICS.lossLimit.reasons).p,
          pRuin: terminationProbability(s, reasons, TERMINATION_RISK_METRICS.fundsExhausted.reasons).p,
          confidence: resultConfidence(source, exact ? 'exact' : 'monte-carlo').level,
          cvar: s.profit.tail.cvar,
          wagered: exact ? exact.expectedWagered : s.wagered.mean,
          sd: s.profit.sd,
          drawdown: s.maxDrawdown.mean,
        });
        setSt((x) => ({ ...x, entries: [...entries] }));
      } catch (e) {
        skipped.push(`${label}: ${(e as Error).message}`);
      }
    }
    setSt((x) => ({ ...x, running: false, entries: [...entries], skipped: [...skipped] }));
  };

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(280px,340px)_minmax(0,1fr)]">
      <Card title="비교할 전략" id="compare-setup">
        <p className="mb-2 text-[12px] text-muted">
          현재 시뮬레이션 랩의 게임·자금·종료 조건을 그대로 쓰고, 모든 전략에 같은 난수(시드 {inputs.seed})를
          적용합니다. 최대 8개.
        </p>
        <ul className="grid max-h-72 grid-cols-1 gap-0.5 overflow-y-auto pr-1">
          {[...STRATEGY_DEFINITIONS.map((d) => ({ id: d.id, name: d.name.ko })),
            ...saved.map((item) => ({ id: item.id, name: item.name }))].map((d) => (
            <li key={d.id}>
              <label className="flex min-h-8 cursor-pointer items-center gap-2 rounded px-1.5 text-[13px] text-ink-2 hover:bg-surface-2">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-[#2dd4bf]"
                  disabled={st.running}
                  checked={selected.includes(d.id)}
                  onChange={() => toggle(d.id)}
                />
                {d.name}
              </label>
            </li>
          ))}
        </ul>
        <label className="mt-3 block text-[13px] text-ink-2">
          전략당 세션 수
          <select
            className="num mt-1 h-10 w-full rounded-md border border-line-strong bg-bg px-2 text-ink"
            value={sessions}
            onChange={(e) => setSessions(Number(e.target.value))}
          >
            {[5_000, 10_000, 50_000].map((n) => (
              <option key={n} value={n}>
                {n.toLocaleString()}
              </option>
            ))}
          </select>
        </label>
        <div className="mt-3 flex gap-2">
          {st.running ? (
            <Button
              variant="danger"
              onClick={() => {
                cancelled.current = true;
                cancelRef.current();
              }}
            >
              취소
            </Button>
          ) : (
            <Button
              variant="primary"
              onClick={() => void run()}
              disabled={selected.length === 0}
              testId="compare-run"
            >
              비교 실행
            </Button>
          )}
        </div>
        {st.running && (
          <div className="mt-3" aria-live="polite">
            <ProgressBar
              value={st.index + (st.total ? st.done / st.total : 0)}
              max={selected.length}
              label="전략 비교 진행률"
            />
            <p className="mt-1 text-[12px] text-muted">
              {st.index + 1} / {selected.length} 전략 실행 중
            </p>
          </div>
        )}
      </Card>
      <div className="min-w-0 space-y-3">
        {built ? (
          <ChartCard
            id="chart-ev-compare"
            code="B"
            title="전략별 기대손익과 위험 (95% 신뢰구간)"
            option={built.option}
            table={built.table}
            height={Math.max(220, st.entries.length * 40 + 40)}
            note={
              <>
                막대는 기대손익(정확 계산이 가능하면 정확값), 선은 몬테카를로 95% 신뢰구간입니다. 표에서 목표
                도달 확률·손실 한도 확률·CVaR를 함께 확인하세요. 기대손익이 0보다 큰 전략은 없습니다 —
                ‘플레이하지 않음’이 항상 가장 높습니다.
              </>
            }
          />
        ) : (
          <Card>
            <p className="py-8 text-center text-[14px] text-muted">
              전략을 고르고 “비교 실행”을 누르면 같은 조건에서 결과를 비교합니다.
            </p>
          </Card>
        )}
        {radar && (
          <ChartCard
            id="chart-radar"
            code="H"
            title="위험 프로필 레이더 (상대 비교)"
            option={radar.option}
            table={radar.table}
            confidence={st.source && resultConfidence(st.source, 'monte-carlo')}
            height={340}
            note={
              <>
                정규화 방법: 각 축의 값을 비교한 전략 중 그 축의 최댓값으로 나눕니다(1 = 이 비교에서 가장 큼,
                0 = 없음). 축마다 기준이 달라 면적이나 합계는 의미가 없으며, 종합 점수나 순위를 만들지
                않습니다. 원래 값은 표 보기에서 확인하세요.
                {' '}변동성·낙폭·CVaR는
                시뮬레이션 추정값입니다.
              </>
            }
          />
        )}
        {st.entries.length > 0 && st.source && (
          <p className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
            <Basis confidence={resultConfidence(st.source, 'exact')} /> DP {st.entries.filter((e) => e.exact).length}개 ·{' '}
            <Basis confidence={resultConfidence(st.source, 'monte-carlo')} /> 몬테카를로 {st.entries.filter((e) => !e.exact).length}개
          </p>
        )}
        {st.skipped.length > 0 && (
          <Notice tone="caution" title="실행하지 못한 전략">
            <ul className="list-disc pl-4">
              {st.skipped.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
          </Notice>
        )}
      </div>
    </div>
  );
}

/** Strategy rule visualisation: the real strategy object driven by win/loss results (STEP 5-1). */
function RuleGraph({ draft }: { draft?: SequenceParams }) {
  const inputs = useLab((s) => s.inputs);
  const unit = useSettings((s) => s.unit);
  const [selected, setId] = useState(inputs.strategyId);
  const id = draft ? 'sequence' : selected;
  const cfg = useMemo(() => toConfig(inputs), [inputs]);
  const result = useMemo(() => {
    try {
      const model = buildModel(cfg.model);
      const a = analyzeBet(model, cfg.betId);
      const env = {
        baseUnit: cfg.baseUnit,
        bet: {
          pWin: a.pWin,
          pLoss: a.pLoss,
          pPush: a.pPush,
          winPayout: a.winPayout ? a.winPayout.num / a.winPayout.den : null,
          isBinary: a.isBinary,
        },
      };
      return {
        graph: strategyGraph(id, draft ? { ...draft } : id === inputs.strategyId ? inputs.strategyParams : inputs.paramsByStrategy?.[id] ?? {}, env, {
          maxNodes: draft ? 65 : 40,
          maxDepth: draft ? 64 : 8,
          chain: 12,
        }),
        error: null,
      };
    } catch (e) {
      return { graph: null, error: (e as Error).message };
    }
  }, [cfg, id, draft, inputs.strategyId, inputs.strategyParams, inputs.paramsByStrategy]);
  const g = result.graph;
  const graphChart = useMemo(() => (g && g.stateful ? strategyStateGraph(g) : null), [g]);
  const chainChart = useMemo(() => (g && g.stateful ? lossChainChart(g.lossChain) : null), [g]);
  const bankUnits = cfg.initialBankroll / cfg.baseUnit;
  const lossLimitUnits = cfg.stop.stopLoss !== null ? cfg.stop.stopLoss / cfg.baseUnit : bankUnits;
  const maxUnits = cfg.table.maxBet !== null ? cfg.table.maxBet / cfg.baseUnit : null;
  const firstOverLimit = g?.lossChain.find((c) => c.cumulativeLossUnits + c.stakeUnits > lossLimitUnits);
  const firstOverTable = maxUnits !== null ? g?.lossChain.find((c) => c.stakeUnits > maxUnits) : undefined;
  const def = getStrategyDefinition(id);
  const u = (v: number) => `${+v.toFixed(2)}u`;
  return (
    <div className="space-y-3" data-testid="rule-graph">
      {!draft && <Card title="규칙 시각화" id="rule-graph-setup">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,320px)_minmax(0,1fr)] sm:items-end">
          <label className="block">
            <span className="mb-1.5 block text-[14px] font-medium text-ink-2">전략</span>
            <Select
              id="graph-strategy"
              value={id}
              onChange={setId}
              testId="graph-strategy"
              options={STRATEGY_DEFINITIONS.map((d) => ({ value: d.id, label: d.name.ko }))}
            />
          </label>
          <p className="text-[14px] leading-relaxed text-muted">
            실제 전략 코드(시뮬레이터와 같은 코드)에 승·패 결과를 차례로 넣어 상태와 다음 베팅액을 그립니다.
            베팅액은 기본 단위({money(cfg.baseUnit, unit)})의 배수(u)로 표시합니다.
            {id === inputs.strategyId
              ? ' 시뮬레이션 랩의 매개변수를 사용합니다.'
              : ' 이 전략의 설정을 사용합니다.'}
          </p>
        </div>
      </Card>}
      {result.error && <Notice tone="caution">이 조건에서는 규칙을 그릴 수 없습니다: {result.error}</Notice>}
      {g && !g.stateful && (
        <Notice>
          {def.name.ko}: 내부 상태가 없고 매 회차 그때의 자금에 비례해 베팅액을 정합니다(또는 베팅하지
          않습니다). 승·패에 따른 상태 전이 그래프가 없으며, 베팅액 변화는 자금 경로에 따라 달라지므로
          시뮬레이션 결과(자금 변화 그래프)로 확인하세요.
        </Notice>
      )}
      {g && g.stateful && graphChart && chainChart && (
        <>
          <div className="grid gap-3 xl:grid-cols-2">
            <ChartCard
              id="chart-rule-graph"
              title="상태 전이 — 승·패에 따라 다음 베팅액이 바뀌는 방식"
              option={graphChart.option}
              table={graphChart.table}
              exact
              height={360}
              note={`원은 상태(안의 숫자는 다음 베팅액), 화살표는 승리·패배 시 이동입니다. 사각형은 전략 자체 규칙으로 세션을 멈추는 상태입니다.${g.truncated ? ' 상태가 많아 처음 일부(노드 40개·깊이 8)만 그렸습니다 — 실제 상태는 더 많습니다.' : ''}`}
            />
            <ChartCard
              id="chart-loss-chain"
              title="연패가 이어질 때 다음 베팅액과 누적 손실"
              option={chainChart.option}
              table={chainChart.table}
              exact
              note="자금·테이블 한도를 적용하지 않은 전략 규칙 그대로의 값입니다. 실제 세션에서는 아래 한도에서 멈추거나 베팅액이 줄어듭니다."
            />
          </div>
          <Card title="노출 한계와 종료 조건" id="rule-exposure">
            <ul className="space-y-2 text-[15px] leading-relaxed text-ink-2" data-testid="rule-exposure">
              <li>
                손실 허용 범위:{' '}
                {cfg.stop.stopLoss !== null
                  ? `손실 한도 ${money(cfg.stop.stopLoss, unit)}`
                  : `초기 자금 ${money(cfg.initialBankroll, unit)}`}{' '}
                = {u(lossLimitUnits)}.{' '}
                {firstOverLimit
                  ? `${firstOverLimit.losses}연패 뒤 다음 베팅(${u(firstOverLimit.stakeUnits)})을 하면 누적 손실이 이 범위를 넘습니다 — 엔진은 이 지점에서 베팅을 줄이거나 세션을 끝냅니다(제약 처리 정책).`
                  : `규칙상 처음 ${g.lossChain.length - 1}연패까지는 이 범위 안에 있습니다.`}
              </li>
              <li>
                테이블 최대 베팅:{' '}
                {maxUnits !== null ? `${money(cfg.table.maxBet!, unit)} = ${u(maxUnits)}. ` : '설정 없음. '}
                {firstOverTable
                  ? `${firstOverTable.losses}연패 뒤 요구 베팅액 ${u(firstOverTable.stakeUnits)}가 한도를 넘습니다.`
                  : maxUnits !== null
                    ? '표시한 연패 범위에서는 한도를 넘지 않습니다.'
                    : ''}
              </li>
              <li>
                세션 종료 조건: 최대 {cfg.stop.maxRounds.toLocaleString()}회차
                {cfg.stop.targetProfit !== null ? ` · 목표 이익 ${money(cfg.stop.targetProfit, unit)}` : ''}
                {cfg.stop.stopLoss !== null ? ` · 손실 한도 ${money(cfg.stop.stopLoss, unit)}` : ''}
                {cfg.stop.maxLosingStreak !== null ? ` · ${cfg.stop.maxLosingStreak}연패 시 종료` : ''}
                {cfg.stop.maxWinningStreak !== null ? ` · ${cfg.stop.maxWinningStreak}연승 시 종료` : ''}.
              </li>
            </ul>
            <p className="mt-3 text-[14px] text-muted">
              수학적 한계: 베팅액을 바꾸는 규칙은 매 판의 확률과 지급률을 바꾸지 못합니다. 기대손실 = 하우스
              엣지 × 누적 베팅액이므로, 연패 뒤 베팅액을 키우는 규칙은 작은 이익을 자주 만들고 드물지만 큰
              손실을 남깁니다.
            </p>
          </Card>
        </>
      )}
    </div>
  );
}

type LabTab = 'guide' | 'graph' | 'builder' | 'compare' | 'rules';

export function StrategyLab() {
  const [tab, setTab] = useState<LabTab>('guide');
  return (
    <div>
      <PageHeader
        title="전략 랩"
        lead="베팅 전략의 작동 방식과 수학적 성질을 살펴보고, 같은 조건에서 결과 분포를 비교합니다. 이 내용은 교육용이며 어떤 전략도 추천하지 않습니다."
      />
      <Tabs
        label="전략 랩 보기"
        idPrefix="stratlab"
        value={tab}
        onChange={setTab}
        tabs={[
          ['guide', '전략 백과'],
          ['graph', '규칙 시각화'],
          ['builder', '전략 빌더'],
          ['compare', '전략 비교'],
          ['rules', '종료 조건·제약 · 30개 항목'],
        ]}
      />
      <TabPanel idPrefix="stratlab" value={tab}>
        {tab === 'guide' && <Encyclopedia />}
        {tab === 'graph' && <RuleGraph />}
        {tab === 'builder' && <StrategyBuilder preview={(draft) => <RuleGraph draft={draft} />} />}
        {/* Kept mounted so comparison results survive tab switches. */}
        <div hidden={tab !== 'compare'}>
          <Comparison />
        </div>
        {tab === 'rules' && (
          <div className="space-y-3">
            <Card title="종료 조건과 제약 (베팅 전략이 아닌 규칙)" id="rule-guide" dense>
              <DataTable
                caption="종료 조건과 제약"
                head={['규칙', '분류', '작동', '효과', '할 수 없는 것']}
                rows={RULE_GUIDE.map((r) => [
                  r.name,
                  r.category === 'stop-rule' ? '종료 조건' : '제약',
                  r.mechanism,
                  r.effect,
                  r.cannot,
                ])}
              />
            </Card>
            <Card title="기획서 전략 후보 30개 추적" id="tracking-30" dense>
              <DataTable
                caption="원래 30개 항목의 구현 위치"
                testId="tracking-table"
                head={['#', '항목', '분류', '구현', '상태', '비고']}
                numericCols={[0]}
                rows={ORIGINAL_30.map((t) => [
                  t.no,
                  t.name,
                  {
                    'bet-sizing': '베팅액 결정',
                    'money-management': '자금 관리',
                    'stop-rule': '종료 조건',
                    composite: '복합',
                  }[t.classification],
                  <code key="c" className="num text-[12px] text-ink-2">
                    {t.implementedAs}
                  </code>,
                  { implemented: '구현', merged: '통합 (동일 전략)', parameter: '매개변수로 구현' }[t.status],
                  t.note,
                ])}
              />
            </Card>
          </div>
        )}
      </TabPanel>
    </div>
  );
}
