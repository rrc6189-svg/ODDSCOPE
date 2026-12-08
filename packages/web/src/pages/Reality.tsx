import { REALITY_CONTENT, REALITY_LEAD } from '@oddscope/content';
import { MODEL_PRESETS, findPreset } from '@oddscope/games';
import type { CalcConfidenceResult, SourceRef } from '@oddscope/shared';
import {
  REALITY_BASE_STAKE, REALITY_JACKPOTS,
  type ComputeArgs, type ComputeName, type ComputeResult, type RealityMeasure,
} from '@oddscope/simulation';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChartCard } from '../charts/ChartCard';
import {
  realityJackpotCharts, realityJackpotHitText, realityLongRunCharts, realityMartingaleChart, realityMeasureText,
  realityOpportunityCharts, realityPercent, realityShoeChart, realitySurvivorshipChart, streakChart,
  type Built,
} from '../charts/builders';
import { Basis, Button, Card, DataTable, Notice, PageHeader } from '../components/ui';
import { money, num, realityMoney as won } from '../lib/format';
import { useT } from '../lib/i18n';
import { CancelledError, runCompute } from '../sim/pool';
import { useSettings } from '../state/settings';

type Module = keyof typeof REALITY_CONTENT;
const DEFAULT_BET = { preset: 'baccarat-standard', betId: 'banker', stake: 1_000 };
const percent = (v: RealityMeasure) => v.interval && v.value === 0
  ? `표본에서 미관측(95% 상한 ${realityPercent(v.interval.upper)})`
  : realityPercent(v.value);
const fieldClass = 'mt-1 min-h-11 w-full rounded-md border border-line-strong bg-bg px-2.5 text-sm text-ink';
const linkClass = 'text-sm text-teal underline underline-offset-2';

function NumberField({ label, value, onChange, max, min = 1 }: {
  label: string; value: number; onChange: (value: number) => void; max: number; min?: number;
}) {
  return (
    <label className="min-w-0 text-sm text-ink-2">
      {label}
      <input className={`${fieldClass} num`} type="number" inputMode="numeric" min={min} max={max} step={1} required
        value={Number.isNaN(value) ? '' : value} onChange={(e) => onChange(e.target.valueAsNumber)} />
    </label>
  );
}

function BetFields({ value, onChange, stakeLabel }: {
  value: typeof DEFAULT_BET; onChange: (value: typeof DEFAULT_BET) => void; stakeLabel: string;
}) {
  const [bets, setBets] = useState<{ preset: string; values: ComputeResult<'reality-bets'> }>();
  const [error, setError] = useState('');
  const { preset, betId, stake } = value;
  useEffect(() => {
    const h = runCompute('reality-bets', { preset });
    h.promise.then(
      ({ value }) => { setBets({ preset, values: value }); setError(''); },
      (e: Error) => { if (!(e instanceof CancelledError)) setError(e.message); },
    );
    return () => h.cancel();
  }, [preset]);
  const options = bets?.preset === preset ? bets.values : [];
  return (
    <>
      <label className="min-w-0 text-sm text-ink-2">
        게임
        <select aria-label="게임" className={fieldClass} value={preset} onChange={(e) => {
          const next = findPreset(e.target.value)!;
          onChange({ ...value, preset: next.key, betId: next.defaultBet });
        }}>
          {MODEL_PRESETS.map((p) => <option key={p.key} value={p.key}>{p.short.ko}</option>)}
        </select>
      </label>
      <label className="min-w-0 text-sm text-ink-2">
        베팅
        <select aria-label="베팅" className={fieldClass} value={betId} onChange={(e) => onChange({ ...value, betId: e.target.value })}>
          {options.length ? options.map((b) => <option key={b.id} value={b.id}>{b.name.ko}</option>)
            : <option value={betId}>{error || '베팅 목록 불러오는 중'}</option>}
        </select>
      </label>
      <NumberField label={stakeLabel} value={stake} onChange={(stake) => onChange({ ...value, stake })} max={100_000_000} />
    </>
  );
}

function Experiment<K extends ComputeName>({ id, fn, args, fields, children }: {
  id: Module; fn: K; args: ComputeArgs<K>; fields: ReactNode; children: (result: ComputeResult<K>) => ReactNode;
}) {
  const [result, setResult] = useState<ComputeResult<K>>();
  const [status, setStatus] = useState<'idle' | 'running' | 'complete' | 'cancelled' | 'error'>('idle');
  const [error, setError] = useState('');
  const handle = useRef<{ cancel: () => void } | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const busy = status === 'running';
  const t = useT();
  const clear = () => {
    setResult(undefined);
    setStatus('idle');
  };
  function run(event: FormEvent) {
    event.preventDefault();
    if (handle.current) return;
    setResult(undefined);
    setStatus('running');
    const h = runCompute(fn, args);
    handle.current = h;
    h.promise.then(({ value }) => {
      if (handle.current !== h) return;
      handle.current = null;
      setResult(value);
      setStatus('complete');
    }, (e: Error) => {
      if (handle.current !== h) return;
      handle.current = null;
      setError(e.message);
      setStatus('error');
    });
  }
  function cancel() {
    handle.current?.cancel();
    handle.current = null;
    setStatus('cancelled');
  }
  useEffect(() => () => {
    handle.current?.cancel();
    handle.current = null;
  }, []);
  useEffect(() => {
    if (status === 'cancelled') form.current?.querySelector<HTMLButtonElement>('button[type="submit"]')?.focus();
  }, [status]);
  const statusText = { idle: '', running: '계산 중…', complete: '계산 완료', cancelled: '계산을 취소했습니다.', error: '계산 오류' }[status];
  return (
    <Card id={`reality-${id}`} className="scroll-mt-24" title={REALITY_CONTENT[id].title}>
      <form className="space-y-3" onSubmit={run} onChange={clear} ref={form}>
        <fieldset disabled={busy} className="grid min-w-0 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
          <legend className="sr-only">{REALITY_CONTENT[id].title} 실험 조건</legend>
          {fields}
        </fieldset>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" type="submit" disabled={busy} testId={`reality-${id}-run`}>계산 실행</Button>
          <Button disabled={!busy} onClick={cancel} testId={`reality-${id}-cancel`}>{t('cancel')}</Button>
          <span className="text-sm text-ink-2" role="status">{statusText}</span>
        </div>
      </form>
      {status === 'error' && <div className="mt-3" role="alert"><Notice tone="caution">{error}</Notice></div>}
      {result !== undefined && <div className="mt-4 space-y-3" data-testid={`reality-${id}-result`}>{children(result)}</div>}
    </Card>
  );
}

function Evidence({ id, seed, samples, sources, assumptions, children }: {
  id: Module; seed?: number | null; samples: ReactNode; sources: readonly SourceRef[];
  assumptions?: readonly { ko: string }[]; children?: ReactNode;
}) {
  const mode = useSettings((s) => s.mode);
  const content = REALITY_CONTENT[id];
  return (
    <>
      <p className="text-sm leading-relaxed text-ink-2"><strong className="text-ink">이 그래프 읽는 법</strong><br />{content.read[mode]}</p>
      <details key={mode} open={mode === 'expert'} className="rounded-lg border border-line bg-surface-2 p-3 text-sm text-ink-2">
        <summary className="cursor-pointer font-medium text-ink">계산 방법 · 가정 · 출처</summary>
        <div className="mt-2 space-y-2 leading-relaxed">
          <p>{content.method}</p>
          <p>{content.assumption}</p>
          {assumptions?.map((a) => <p key={a.ko}>{a.ko}</p>)}
          <p><strong>표본 수</strong> {samples} · <strong>시드</strong> {seed ?? '해당 없음'}</p>
          {children}
          {sources.length > 0 && (
            <ul className="list-disc space-y-1 ps-5">
              {[...new Map(sources.map((source) => [source.url, source])).values()].map((source) => (
                <li key={source.url}><a className={linkClass} href={source.url}>{source.title}</a> · 확인일 {source.accessed}</li>
              ))}
            </ul>
          )}
        </div>
      </details>
    </>
  );
}

function ResultChart({ id, title, built, confidence, note }: {
  id: string; title: string; built: Built; confidence: CalcConfidenceResult; note: ReactNode;
}) {
  return (
    <ChartCard id={`reality-chart-${id}`} title={title} {...built} confidence={confidence} height={254}
      note={note} className="bg-surface-2" headingLevel="h3" keyboardTable />
  );
}

const Summary = ({ children }: { children: ReactNode }) => (
  <p className="max-w-3xl border-s-2 border-teal/60 ps-3 text-[15px] font-medium leading-relaxed text-ink">{children}</p>
);

function LongRun() {
  const [bet, setBet] = useState(DEFAULT_BET);
  const mode = useSettings((s) => s.mode);
  return (
    <Experiment id="a" fn="reality-long-run" args={bet}
      fields={<BetFields value={bet} onChange={setBet} stakeLabel="1회 베팅액 (원)" />}>
      {(r) => {
        const charts = realityLongRunCharts(r);
        const short = r.rows[0]!;
        const long = r.rows.at(-1)!;
        const samples = r.rows.map((row) => `${num(row.rounds)}판 ${row.confidence.methodLabel.ko}${row.trials ? ` (n=${num(row.trials)})` : ''}`).join(' · ');
        return (
          <>
            <Summary>{REALITY_CONTENT.a.message[mode]({
              shortRounds: num(short.rounds), short: percent(short.positive),
              longRounds: num(long.rounds), long: percent(long.positive), ev: `${num(r.expectedPerRound, 2)}원`,
            })}</Summary>
            <ResultChart id="a" title="이익으로 끝날 확률" built={charts.chance} confidence={r.confidence}
              note={samples} />
            <ResultChart id="a-average" title="판당 평균 손익의 5~95% 분위수 띠" built={charts.average} confidence={r.confidence}
              note={samples} />
            <Evidence id="a" seed={r.rows.find((row) => row.seed !== null)?.seed} samples={samples} {...r}>
              {r.rows.some((row) => row.fallback) && <p>{r.rows.find((row) => row.fallback)?.fallback} · 몬테카를로로 전환했습니다.</p>}
              {r.positivePossible && r.rows.some((row) => row.method === 'monte-carlo' && row.positive.value === 0) && (
                <p>{REALITY_CONTENT.a.zeroObserved}</p>
              )}
            </Evidence>
          </>
        );
      }}
    </Experiment>
  );
}

function Survivorship() {
  const [rounds, setRounds] = useState(50);
  const [trials, setTrials] = useState(10_000);
  const mode = useSettings((s) => s.mode);
  return (
    <Experiment id="b" fn="reality-survivorship" args={{ rounds, trials }} fields={<>
      <NumberField label="세션당 회차 (판)" value={rounds} onChange={setRounds} max={500} />
      <NumberField label="시뮬레이션 세션 수" value={trials} onChange={setTrials} min={100} max={100_000} />
    </>}>
      {(r) => {
        const sample = `전체 n=${num(r.trials)} · 관찰 n=${num(r.observedMean?.interval?.n ?? 0)}`;
        return (
          <>
            <Summary>{r.observedMean ? REALITY_CONTENT.b.message[mode]({
              all: won(r.allMean.value), observed: won(r.observedMean.value), losses: percent(r.lossShare),
            }) : REALITY_CONTENT.b.none(won(r.allMean.value))}</Summary>
            <ResultChart id="b" title="전체와 이익 사례의 평균 손익" built={realitySurvivorshipChart(r)}
              confidence={r.confidence} note={`세션 몬테카를로 · ${sample}`} />
            <Evidence id="b" samples={sample} {...r}>
              <p>유럽식 룰렛 빨강 · 판당 베팅액 {money(r.stake)} · 세션당 {num(r.rounds)}판</p>
            </Evidence>
          </>
        );
      }}
    </Experiment>
  );
}

function Independence() {
  const [game, setGame] = useState<'roulette' | 'dice'>('roulette');
  const mode = useSettings((s) => s.mode);
  return (
    <Experiment id="c" fn="reality-independence" args={{ game }} fields={
      <label className="min-w-0 text-sm text-ink-2">독립 시행의 예
        <select className={fieldClass} value={game} onChange={(e) => setGame(e.target.value === 'dice' ? 'dice' : 'roulette')}>
          <option value="roulette">유럽식 룰렛</option>
          <option value="dice">공정한 6면 주사위</option>
        </select>
      </label>
    }>
      {(r) => {
        const independence = streakChart(r.streak.rows, r.game === 'dice' ? '짝수' : '검정', r.game === 'dice' ? '홀수' : '빨강');
        const samples = `독립 시행 ${num(r.streak.spins)}회 · 무작위 슈 ${num(r.shoe.trials)}개 · 조건별 n은 표에 표시`;
        return (
          <>
            <Summary>{REALITY_CONTENT.c.message[mode]({
              theory: realityPercent(r.streak.rows[0]!.theory), round: num(r.late.position),
              low: realityPercent(r.late.conditional?.min ?? NaN), high: realityPercent(r.late.conditional?.max ?? NaN),
            })}</Summary>
            <div className="grid gap-3 xl:grid-cols-2">
              <ResultChart id="c-independent" title="독립 시행" confidence={r.confidence}
                built={{ ...independence, option: { ...independence.option, animation: false } }}
                note={`${REALITY_CONTENT.c[r.game]} · y축 확률(%) · 관측 ${num(r.streak.spins)}회와 정확선`} />
              <ResultChart id="c-shoe" title="비복원 추출" confidence={r.shoe.confidence} built={realityShoeChart(r.shoe)}
                note={`드래곤 타이거 · 무작위 슈 ${num(r.shoe.trials)}개 · 위치별 빈도와 구성별 정확 계산`} />
            </div>
            <Evidence id="c" seed={r.streak.seed} samples={samples} sources={r.sources}>
              <p>드래곤 타이거 연구 슈 · {r.shoe.rules.decks}덱 · 컷 뒤 {r.shoe.rules.cutRemaining}장 · 번 카드 {r.shoe.rules.burn ? '사용' : '생략'}</p>
              {r.game === 'dice' && <p>주사위 모형은 여섯 면의 동일 확률과 홀짝의 면 수에서 유도합니다.</p>}
              <Link className={linkClass} to="/learn">학습 실험실의 연속 결과 및 비복원 추출 실험</Link>
            </Evidence>
          </>
        );
      }}
    </Experiment>
  );
}

function Martingale() {
  const [rounds, setRounds] = useState(8);
  const [tableMax, setTableMax] = useState(128_000);
  const [bankroll, setBankroll] = useState(255_000);
  const mode = useSettings((s) => s.mode);
  const content = REALITY_CONTENT.d;
  return (
    <Experiment id="d" fn="reality-martingale" args={{ rounds, tableMax, bankroll }} fields={<>
      <NumberField label="최대 회차 (판)" value={rounds} onChange={setRounds} max={500} />
      <NumberField label="테이블 최대 베팅액 (원)" value={tableMax} onChange={setTableMax} min={REALITY_BASE_STAKE} max={100_000_000} />
      <NumberField label="시작 자금 (원)" value={bankroll} onChange={setBankroll} min={REALITY_BASE_STAKE} max={100_000_000} />
    </>}>
      {(r) => {
        const estimated = r.method === 'monte-carlo';
        const samples = r.trials === null ? '전체 종료 분포' : `세션 n=${num(r.trials)}`;
        const chart = realityMartingaleChart(r);
        return (
          <>
            <Summary>{content.message[mode]({ target: percent(r.target), ev: won(r.profitMean.value), estimated })}</Summary>
            <ResultChart id="d" title="세션 종료 손익 분포" built={chart} confidence={r.confidence}
              note={<>{samples}{chart.rareLoss && <p className="mt-1 font-medium text-amber" data-testid="reality-d-rare-loss">{chart.rareLoss}</p>}</>} />
            <div className="space-y-2 rounded-lg border border-line bg-surface-2 p-3 text-sm leading-relaxed text-ink-2">
              <h3 className="font-semibold text-ink">목표 달성 확률과 기대손익</h3>
              <p>{content.goalVsMean}</p>
              <p>{content.identity[mode]}</p>
              <p className="num text-ink">{content.formula}</p>
              <DataTable caption="마틴게일 목표 도달과 기대손익 검산" head={['지표', '값']} focusable rows={[
                ['이익으로 끝날 확률', realityMeasureText(r.positive, realityPercent)],
                ['목표 달성 확률', realityMeasureText(r.target, realityPercent)],
                [estimated ? '관찰한 평균 손익' : '기대손익', realityMeasureText(r.profitMean, won)],
                ['하우스 엣지', realityPercent(r.houseEdge)],
                ['평균 누적 베팅액', realityMeasureText(r.wagered, won)],
                ['−HE × 평균 누적 베팅액', realityMeasureText(r.identity, won)],
                ['합산한 회차별 기대손익', realityMeasureText(r.roundExpectations, won)],
              ]} />
              {estimated && <p>{content.sampleIdentity}</p>}
            </div>
            <Evidence id="d" samples={samples} {...r}>
              <p>기본 베팅액 및 이익 목표 {money(r.stake)}.</p>
              {r.fallback && <p>DP {r.fallback === 'state-limit' ? '상태 수' : '시간'} 한도 초과 · 몬테카를로로 전환했습니다.</p>}
            </Evidence>
          </>
        );
      }}
    </Experiment>
  );
}

function Jackpot() {
  const [id, setId] = useState<string>(REALITY_JACKPOTS[0].id);
  const [rounds, setRounds] = useState(100);
  const [stake, setStake] = useState(1_000);
  const mode = useSettings((s) => s.mode);
  return (
    <Experiment id="e" fn="reality-jackpot" args={{ id, rounds, stake }} fields={<>
      <label className="min-w-0 text-sm text-ink-2">고배당 결과
        <select className={fieldClass} value={id} onChange={(e) => setId(e.target.value)}>
          {REALITY_JACKPOTS.map(({ id }) => <option value={id} key={id}>{REALITY_CONTENT.e.choices[id]}</option>)}
        </select>
      </label>
      <NumberField label="회차 (판)" value={rounds} onChange={setRounds} max={10_000} />
      <NumberField label="1회 베팅액 (원)" value={stake} onChange={setStake} max={100_000_000} />
    </>}>
      {(r) => {
        const charts = realityJackpotCharts(r);
        return (
          <>
            <Summary>{REALITY_CONTENT.e.message[mode]({
              p: realityPercent(r.p), oneIn: num(r.oneIn), rounds: num(r.rounds),
              atLeastOne: realityJackpotHitText(r.atLeastOne), loss: won(r.expectedLoss, false),
            })}</Summary>
            <div className="grid gap-3 xl:grid-cols-2">
              <ResultChart id="e" title="고배당 결과 적중 확률" built={charts.hit} confidence={r.confidence}
                note={`독립 시행 정확 공식 · ${num(r.rounds)}판 · 순배당 ${num(r.payout)}:1 · 전수 계산`} />
              <ResultChart id="e-mean" title="전체와 적중 사례의 평균 손익" built={charts.means} confidence={r.confidence}
                note="조건부 기댓값 · 전수 계산" />
            </div>
            <Evidence id="e" samples="전체 확률분포" {...r} />
          </>
        );
      }}
    </Experiment>
  );
}

function Opportunity() {
  const [bet, setBet] = useState(DEFAULT_BET);
  const [occasions, setOccasions] = useState(52);
  const [turns, setTurns] = useState(1);
  const mode = useSettings((s) => s.mode);
  return (
    <Experiment id="f" fn="reality-opportunity-cost" args={{ ...bet, occasions, turns }} fields={<>
      <BetFields value={bet} onChange={setBet} stakeLabel="회당 금액 (원)" />
      <NumberField label="지출 횟수 (회)" value={occasions} onChange={setOccasions} max={1_000} />
      <NumberField label="회당 같은 금액으로 베팅하는 횟수" value={turns} onChange={setTurns} max={10} />
      <p className="self-center text-sm text-ink-2">주 1회 × 52주는 지출 횟수 52회입니다.</p>
    </>}>
      {(r) => {
        const charts = realityOpportunityCharts(r);
        const sample = r.trials === null ? '전체 분포' : `몬테카를로 n=${num(r.trials)}`;
        return (
          <>
            <Summary>{REALITY_CONTENT.f.message[mode]({
              principal: money(r.principal), remaining: won(r.expectedRemaining, false), loss: won(r.expectedLoss, false),
            })}</Summary>
            <p className="flex flex-wrap items-center gap-2 text-sm text-ink-2">
              <Basis confidence={r.confidence} />
              <span>누적 베팅액 {money(r.turnover)} · {num(r.rounds)}판 · 정산 후 하우스 엣지 {realityPercent(r.houseEdge)}</span>
            </p>
            <div className="grid gap-3 xl:grid-cols-2">
              <ResultChart id="f" title="보유 금액과 기대 잔여 금액" built={charts.balance} confidence={r.expectationConfidence}
                note={`하우스 엣지 × 누적 베팅액 · 기대값 공식 · ${REALITY_CONTENT.f.nominal}`} />
              <ResultChart id="f-loss" title="누적 손실 분위수" built={charts.loss} confidence={r.confidence}
                note={`${r.method === 'exact' ? '정확 합성곱' : '합성곱 한도 초과로 몬테카를로 전환'} · ${sample}`} />
            </div>
            <Evidence id="f" samples={sample} {...r}>
              {r.fallback && <p>{r.fallback} · 몬테카를로로 전환했습니다.</p>}
            </Evidence>
          </>
        );
      }}
    </Experiment>
  );
}

export function Reality() {
  const [params] = useSearchParams();
  const t = useT();
  useEffect(() => {
    const module = params.get('module');
    if (module && Object.hasOwn(REALITY_CONTENT, module)) {
      document.getElementById(`reality-${module}`)?.scrollIntoView({ block: 'start' });
    }
  }, [params]);
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title={t('reality')} lead={REALITY_LEAD}
        actions={<Link to="/learn" className={linkClass}>{t('learn')}</Link>} />
      <nav aria-label="리얼리티 랩 실험" className="mb-4 flex flex-wrap gap-1.5">
        {(Object.keys(REALITY_CONTENT) as Module[]).map((id) => (
          <Link to={`/reality?module=${id}`} key={id}
            className="rounded-md border border-line bg-surface px-2.5 py-1.5 text-sm text-ink-2 hover:text-teal">
            {REALITY_CONTENT[id].title}
          </Link>
        ))}
      </nav>
      <div className="space-y-4">
        <LongRun />
        <Survivorship />
        <Independence />
        <Martingale />
        <Jackpot />
        <Opportunity />
      </div>
    </div>
  );
}
