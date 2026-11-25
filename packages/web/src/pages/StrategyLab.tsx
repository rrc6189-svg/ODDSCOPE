import { ORIGINAL_30, RULE_GUIDE, STRATEGY_GUIDE, type StrategyGuide } from '@oddscope/content';
import { compileSession, materializeConfig, summarize } from '@oddscope/simulation';
import { STRATEGY_DEFINITIONS, getStrategyDefinition } from '@oddscope/strategies';
import { useMemo, useRef, useState } from 'react';
import { ChartCard } from '../charts/ChartCard';
import { evComparison, type CompareEntry } from '../charts/builders';
import { Basis, Button, Card, DataTable, Notice, PageHeader, ProgressBar } from '../components/ui';
import { detectDevice } from '../sim/device';
import { runExact, runPool } from '../sim/pool';
import { toConfig, translateProblem, useLab } from '../state/lab';
import { useSettings } from '../state/settings';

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
  const fields = mode === 'beginner' ? GUIDE_FIELDS.filter(([k]) => ['mechanism', 'expectedValue', 'targetVsEv', 'lossStructure', 'maxLoss'].includes(k)) : GUIDE_FIELDS;
  const groups = ['bet-sizing', 'composite', 'reference'] as const;
  return (
    <div className="grid gap-3 lg:grid-cols-[240px_minmax(0,1fr)]">
      <nav aria-label="전략 목록" className="rounded-lg border border-line bg-surface p-2">
        {groups.map((cat) => (
          <div key={cat} className="mb-2">
            <h3 className="px-2 py-1 text-[11px] font-semibold tracking-wide text-muted uppercase">{CATEGORY_LABEL[cat]}</h3>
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
        <p className="mb-3 text-[13px] text-muted">{CATEGORY_LABEL[g.category]} · {def.summary.ko}</p>
        <Notice tone="caution">베팅 금액을 조절하는 방식은 음의 기대값을 양수로 바꾸지 못합니다. 기대손실 = 하우스 엣지 × 누적 베팅액입니다.</Notice>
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
}

const DEFAULT_COMPARE = ['flat', 'martingale', 'dalembert', 'fibonacci', 'paroli', 'no-play'];

function Comparison() {
  const inputs = useLab((s) => s.inputs);
  const unit = useSettings((s) => s.unit);
  const settings = useSettings();
  const [selected, setSelected] = useState<string[]>(DEFAULT_COMPARE);
  const [sessions, setSessions] = useState(10_000);
  const [st, setSt] = useState<CompareState>({ running: false, index: 0, done: 0, total: 0, entries: [], skipped: [] });
  const cancelRef = useRef<() => void>(() => {});
  const cancelled = useRef(false);
  const built = useMemo(() => (st.entries.length ? evComparison(st.entries, unit) : null), [st.entries, unit]);

  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= 8 ? s : [...s, id]));

  const run = async () => {
    cancelled.current = false;
    const device = detectDevice();
    const workers = settings.workers > 0 ? settings.workers : device.workers;
    const entries: CompareEntry[] = [];
    const skipped: string[] = [];
    setSt({ running: true, index: 0, done: 0, total: selected.length, entries, skipped });
    for (let k = 0; k < selected.length && !cancelled.current; k++) {
      const id = selected[k]!;
      const label = getStrategyDefinition(id).name.ko;
      const cfg = toConfig({ ...inputs, strategyId: id, strategyParams: id === inputs.strategyId ? inputs.strategyParams : {} });
      let compiled;
      try {
        compiled = compileSession(materializeConfig(cfg));
      } catch (e) {
        const problems = (e as { problems?: string[] }).problems;
        skipped.push(`${label}: ${problems ? problems.map(translateProblem).join(' ') : (e as Error).message}`);
        continue;
      }
      // Monte Carlo (common random numbers: same seed for every strategy) …
      const handle = runPool({ config: cfg, sessions, seed: inputs.seed, workers, collect: { samplePaths: 0, bandSessions: 0 } }, (p) =>
        setSt((s) => ({ ...s, index: k, done: p.done, total: sessions })),
      );
      const ex = runExact(cfg, 60_000, 1_500);
      cancelRef.current = () => {
        handle.cancel();
        ex.cancel();
      };
      try {
        const snap = await handle.promise;
        const s = summarize(snap, compiled);
        const attempt = await ex.promise.catch(() => null);
        const exact = attempt && attempt.method === 'exact' ? attempt.result : null;
        entries.push({
          label,
          mean: exact ? exact.expectedProfit : s.profit.mean,
          lower: exact ? exact.expectedProfit : s.profit.lower,
          upper: exact ? exact.expectedProfit : s.profit.upper,
          exact: !!exact,
          pTarget: exact ? (exact.reasonProbabilities.TARGET_REACHED ?? 0) : s.probabilities.targetReached.p,
          pStop: exact ? (exact.reasonProbabilities.STOP_LOSS ?? 0) + (exact.reasonProbabilities.BANKRUPT ?? 0) : s.probabilities.stopLossOrBankrupt.p,
          cvar: s.profit.tail.cvar,
          wagered: exact ? exact.expectedWagered : s.wagered.mean,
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
        <p className="mb-2 text-[12px] text-muted">현재 시뮬레이션 랩의 게임·자금·종료 조건을 그대로 쓰고, 모든 전략에 같은 난수(시드 {inputs.seed})를 적용합니다. 최대 8개.</p>
        <ul className="grid max-h-72 grid-cols-1 gap-0.5 overflow-y-auto pr-1">
          {STRATEGY_DEFINITIONS.map((d) => (
            <li key={d.id}>
              <label className="flex min-h-8 cursor-pointer items-center gap-2 rounded px-1.5 text-[13px] text-ink-2 hover:bg-surface-2">
                <input type="checkbox" className="h-4 w-4 accent-[#2dd4bf]" checked={selected.includes(d.id)} onChange={() => toggle(d.id)} />
                {d.name.ko}
              </label>
            </li>
          ))}
        </ul>
        <label className="mt-3 block text-[13px] text-ink-2">
          전략당 세션 수
          <select className="num mt-1 h-10 w-full rounded-md border border-line-strong bg-bg px-2 text-ink" value={sessions} onChange={(e) => setSessions(Number(e.target.value))}>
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
            <Button variant="primary" onClick={() => void run()} disabled={selected.length === 0} testId="compare-run">
              비교 실행
            </Button>
          )}
        </div>
        {st.running && (
          <div className="mt-3" aria-live="polite">
            <ProgressBar value={st.index + (st.total ? st.done / st.total : 0)} max={selected.length} label="전략 비교 진행률" />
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
                막대는 기대손익(정확 계산이 가능하면 정확값), 선은 몬테카를로 95% 신뢰구간입니다. 표에서 목표 도달 확률·손실 한도 확률·CVaR를 함께 확인하세요. 기대손익이 0보다 큰 전략은 없습니다 —
                ‘플레이하지 않음’이 항상 가장 높습니다.
              </>
            }
          />
        ) : (
          <Card>
            <p className="py-8 text-center text-[14px] text-muted">전략을 고르고 “비교 실행”을 누르면 같은 조건에서 결과를 비교합니다.</p>
          </Card>
        )}
        {st.entries.length > 0 && (
          <p className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
            <Basis exact /> 정확 계산 {st.entries.filter((e) => e.exact).length}개 · <Basis exact={false} /> 추정 {st.entries.filter((e) => !e.exact).length}개 (CVaR는 항상 시뮬레이션 추정)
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

export function StrategyLab() {
  const [tab, setTab] = useState<'guide' | 'compare' | 'rules'>('guide');
  return (
    <div>
      <PageHeader title="전략 랩" lead="베팅 전략의 작동 방식과 수학적 성질을 살펴보고, 같은 조건에서 결과 분포를 비교합니다. 이 내용은 교육용이며 어떤 전략도 추천하지 않습니다." />
      <div role="tablist" aria-label="전략 랩 보기" className="mb-3 flex flex-wrap gap-1 border-b border-line">
        {(
          [
            ['guide', '전략 백과'],
            ['compare', '전략 비교'],
            ['rules', '종료 조건·제약 · 30개 항목'],
          ] as const
        ).map(([k, l]) => (
          <button
            key={k}
            role="tab"
            type="button"
            aria-selected={tab === k}
            data-testid={`tab-${k}`}
            onClick={() => setTab(k)}
            className={`-mb-px min-h-10 cursor-pointer border-b-2 px-3 text-[14px] ${tab === k ? 'border-teal text-teal' : 'border-transparent text-ink-2 hover:text-ink'}`}
          >
            {l}
          </button>
        ))}
      </div>
      {tab === 'guide' && <Encyclopedia />}
      {tab === 'compare' && <Comparison />}
      {tab === 'rules' && (
        <div className="space-y-3">
          <Card title="종료 조건과 제약 (베팅 전략이 아닌 규칙)" id="rule-guide" dense>
            <DataTable
              caption="종료 조건과 제약"
              head={['규칙', '분류', '작동', '효과', '할 수 없는 것']}
              rows={RULE_GUIDE.map((r) => [r.name, r.category === 'stop-rule' ? '종료 조건' : '제약', r.mechanism, r.effect, r.cannot])}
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
                { 'bet-sizing': '베팅액 결정', 'money-management': '자금 관리', 'stop-rule': '종료 조건', composite: '복합' }[t.classification],
                <code key="c" className="num text-[12px] text-ink-2">{t.implementedAs}</code>,
                { implemented: '구현', merged: '통합 (동일 전략)', parameter: '매개변수로 구현' }[t.status],
                t.note,
              ])}
            />
          </Card>
        </div>
      )}
    </div>
  );
}
