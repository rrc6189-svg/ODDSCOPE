/**
 * Learning lab (PHASE 3, STEP 5-2/5-3): interactive experiments on independence, streaks, patterns,
 * "regression to the mean" misconceptions, sampling without replacement and the law of large numbers.
 * Every number comes from the engine (`@oddscope/simulation` learning module) run in a Web Worker; theory lines
 * are exact formulas. Nothing here predicts a future result.
 */
import type { ComputeArgs, ComputeName, ComputeResult } from '@oddscope/simulation';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChartCard } from '../charts/ChartCard';
import {
  dilutionCharts,
  llnCharts,
  longestRunChart,
  replacementChart,
  streakChart,
} from '../charts/builders';
import { Button, Card, Notice, PageHeader, Segmented, Term } from '../components/ui';
import { ms, pct } from '../lib/format';
import { CancelledError, runCompute } from '../sim/pool';

/** Run one learning computation in a worker; re-running cancels the previous one. */
function useExperiment<K extends ComputeName>(fn: K, args: ComputeArgs<K>) {
  const [value, setValue] = useState<ComputeResult<K> | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const handle = useRef<{ cancel(): void } | null>(null);
  const argsRef = useRef(args);
  argsRef.current = args;
  const run = useCallback(() => {
    handle.current?.cancel();
    setBusy(true);
    setError(null);
    const h = runCompute(fn, argsRef.current);
    handle.current = h;
    h.promise.then(
      (r) => {
        setValue(r.value);
        setElapsed(r.elapsedMs);
        setBusy(false);
      },
      (e: Error) => {
        if (e instanceof CancelledError) return;
        setError(e.message);
        setBusy(false);
      },
    );
  }, [fn]);
  useEffect(() => () => handle.current?.cancel(), []);
  return { value, elapsed, busy, error, run };
}

function RunRow(props: {
  busy: boolean;
  onRun: () => void;
  elapsed: number;
  hasValue: boolean;
  seed: number;
  onReseed: () => void;
  testId: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {props.children}
      <Button variant="primary" onClick={props.onRun} testId={props.testId}>
        {props.busy ? '다시 실행 (계산 중…)' : '실험 실행'}
      </Button>
      <Button variant="ghost" onClick={props.onReseed} className="border border-line">
        다른 시드로
      </Button>
      <span className="num text-[13px] text-muted">
        시드 {props.seed}
        {props.hasValue ? ` · ${ms(props.elapsed)}` : ''}
      </span>
    </div>
  );
}

const nextSeed = (s: number) => (Math.imul(s, 1_103_515_245) + 12_345) >>> 0;
const KLink = ({ id, children }: { id: string; children: ReactNode }) => (
  <Link to={`/knowledge?a=${id}`} className="text-teal underline">
    {children}
  </Link>
);

function StreakSection() {
  const [spins, setSpins] = useState<'100000' | '1000000'>('1000000');
  const [seed, setSeed] = useState(1);
  const exp = useExperiment('streak', {
    target: 'black',
    streakOf: 'red',
    spins: Number(spins),
    seed,
    maxK: 8,
  });
  const { run } = exp;
  useEffect(() => run(), [run, spins, seed]);
  const built = useMemo(() => (exp.value ? streakChart(exp.value.rows, '검정', '빨강') : null), [exp.value]);
  return (
    <Card title="1. 연속 결과 뒤에도 확률은 같다 — 도박사의 오류" id="learn-streak">
      <div className="prose-measure space-y-2 text-[15px] leading-relaxed text-ink-2">
        <p>
          유럽식 룰렛(0 하나, 37칸)을 가상으로 수십만~백만 번 돌리고, “빨강이 k번 연속 나온 직후”만 골라
          다음이 검정이었던 비율을 셉니다. 스핀이 <Term id="independence">독립</Term>이면 k와 상관없이 18/37 ≈{' '}
          {pct(18 / 37, 2)}입니다.
        </p>
      </div>
      <div className="mt-3">
        <RunRow
          busy={exp.busy}
          onRun={exp.run}
          elapsed={exp.elapsed}
          hasValue={!!exp.value}
          seed={seed}
          onReseed={() => setSeed(nextSeed(seed))}
          testId="learn-streak-run"
        >
          <Segmented
            label="스핀 수"
            value={spins}
            onChange={setSpins}
            options={[
              { value: '100000', label: '10만' },
              { value: '1000000', label: '100만' },
            ]}
          />
        </RunRow>
      </div>
      {exp.error && <Notice tone="caution">{exp.error}</Notice>}
      {built && (
        <div className="mt-3">
          <ChartCard
            id="chart-learn-streak"
            title="빨강 k연속 직후 다음이 검정일 비율"
            option={built.option}
            table={built.table}
            exact={false}
            note="점은 시뮬레이션 비율과 95% 신뢰구간, 선은 독립 시행의 정확한 확률입니다. 긴 연속일수록 표본이 적어 구간이 넓어질 뿐, 중심은 움직이지 않습니다."
          />
        </div>
      )}
      <p className="mt-3 text-[14px] text-muted">
        더 읽기: <KLink id="gamblers-fallacy">도박사의 오류</KLink> ·{' '}
        <KLink id="independence">독립 시행</KLink>
      </p>
    </Card>
  );
}

const THRESHOLDS = [3, 4, 5, 6, 7, 8, 9, 10];

function PatternSection() {
  const [spins, setSpins] = useState<'50' | '100' | '200'>('100');
  const [seed, setSeed] = useState(7);
  const exp = useExperiment('longestRun', {
    of: 'red',
    spins: Number(spins),
    sequences: 20_000,
    seed,
    p: 18 / 37,
    thresholds: THRESHOLDS,
  });
  const { run } = exp;
  useEffect(() => run(), [run, spins, seed]);
  const built = useMemo(
    () => (exp.value ? longestRunChart(exp.value.count, exp.value.sequences, exp.value.exactAtLeast) : null),
    [exp.value],
  );
  const example = exp.value?.example.slice(0, 100) ?? [];
  const mark = { red: 'R', black: 'B', green: '0' } as Record<string, string>;
  const p5 = exp.value?.exactAtLeast.find((x) => x.L === 5)?.p;
  return (
    <Card title="2. 무작위에도 ‘패턴’은 흔하다 — 가장 긴 연속" id="learn-pattern">
      <p className="prose-measure text-[15px] leading-relaxed text-ink-2">
        {spins}번 돌린 결과 안에서 빨강이 가장 길게 이어진 길이를 2만 번 반복해 셉니다. 사람은 긴 연속을
        “이상한 흐름”으로 느끼지만, 독립 시행에서도 자주 나옵니다.
        {p5 !== undefined
          ? ` 예: ${spins}번 중 빨강 5연속 이상이 한 번이라도 나올 정확한 확률은 ${pct(p5, 1)}입니다.`
          : ''}
      </p>
      <div className="mt-3">
        <RunRow
          busy={exp.busy}
          onRun={exp.run}
          elapsed={exp.elapsed}
          hasValue={!!exp.value}
          seed={seed}
          onReseed={() => setSeed(nextSeed(seed))}
          testId="learn-pattern-run"
        >
          <Segmented
            label="한 수열의 스핀 수"
            value={spins}
            onChange={setSpins}
            options={[
              { value: '50', label: '50번' },
              { value: '100', label: '100번' },
              { value: '200', label: '200번' },
            ]}
          />
        </RunRow>
      </div>
      {exp.error && <Notice tone="caution">{exp.error}</Notice>}
      {example.length > 0 && (
        <div className="mt-3">
          <p className="mb-1 text-[13px] text-muted">
            첫 번째 가상 수열 (R 빨강 · B 검정 · 0 초록, 처음 {example.length}개)
          </p>
          <p
            className="num rounded-lg border border-line bg-bg p-3 text-[13px] leading-6 tracking-[0.15em] break-all text-ink-2"
            data-testid="learn-example"
          >
            {example.map((c) => mark[c] ?? '?').join('')}
          </p>
        </div>
      )}
      {built && (
        <div className="mt-3">
          <ChartCard
            id="chart-learn-longest"
            title="수열 안에서 가장 긴 빨강 연속의 분포"
            option={built.option}
            table={built.table}
            exact={false}
            note="막대는 시뮬레이션 비율, 표의 ‘이론’ 열은 마르코프 연쇄로 계산한 정확한 확률(그 길이 이상)입니다."
          />
        </div>
      )}
    </Card>
  );
}

function DilutionSection() {
  const [seed, setSeed] = useState(11);
  const exp = useExperiment('dilution', { target: 'red', streak: 10, spins: 100_000, sequences: 200, seed });
  const { run } = exp;
  useEffect(() => run(), [run, seed]);
  const built = useMemo(
    () => (exp.value ? dilutionCharts(exp.value.points, exp.value.p, exp.value.theoreticalDeficit) : null),
    [exp.value],
  );
  return (
    <Card title="3. ‘평균으로 돌아간다’는 보상이 아니라 희석이다" id="learn-dilution">
      <p className="prose-measure text-[15px] leading-relaxed text-ink-2">
        빨강이 아닌 결과가 이미 10번 연속 나온 상태에서 시작해 이후 스핀을 이어 갑니다. 빨강의{' '}
        <strong className="text-ink">비율</strong>은 점점 {pct(18 / 37, 1)}에 가까워지지만, 기대보다 모자란
        빨강의 <strong className="text-ink">개수</strong>는 평균적으로 줄지 않습니다(이론값 10 × 18/37 ≈{' '}
        {((10 * 18) / 37).toFixed(2)}개). 과거는 메워지지 않고 많은 새 결과에 묻힐 뿐입니다.
      </p>
      <div className="mt-3">
        <RunRow
          busy={exp.busy}
          onRun={exp.run}
          elapsed={exp.elapsed}
          hasValue={!!exp.value}
          seed={seed}
          onReseed={() => setSeed(nextSeed(seed))}
          testId="learn-dilution-run"
        />
      </div>
      {exp.error && <Notice tone="caution">{exp.error}</Notice>}
      {built && (
        <div className="mt-3 grid gap-3 xl:grid-cols-2">
          <ChartCard
            id="chart-learn-share"
            title="빨강 비율 — 확률에 가까워짐"
            option={built.share.option}
            table={built.share.table}
            exact={false}
            note="200개 가상 수열의 평균입니다."
          />
          <ChartCard
            id="chart-learn-deficit"
            title="모자란 빨강 개수 — 줄어들지 않음"
            option={built.deficit.option}
            table={built.deficit.table}
            exact={false}
            note="점선은 독립 시행의 이론값입니다. 표본 평균이라 약간 흔들립니다."
          />
        </div>
      )}
      <p className="mt-3 text-[14px] text-muted">
        더 읽기: <KLink id="law-of-large-numbers">큰 수의 법칙</KLink>
      </p>
    </Card>
  );
}

function ReplacementSection() {
  const [decks, setDecks] = useState<'1' | '8'>('1');
  const [seed, setSeed] = useState(3);
  const exp = useExperiment('replacement', { decks: Number(decks), maxK: 10, trials: 20_000, seed });
  const { run } = exp;
  useEffect(() => run(), [run, decks, seed]);
  const built = useMemo(
    () => (exp.value ? replacementChart(exp.value, Number(decks)) : null),
    [exp.value, decks],
  );
  return (
    <Card title="4. 카드를 다시 넣지 않을 때(비복원)만 확률이 바뀐다" id="learn-replacement">
      <div className="prose-measure space-y-2 text-[15px] leading-relaxed text-ink-2">
        <p>
          카드 묶음에서 검은 카드가 k장 먼저 빠지면, 남은 카드 중 빨강의 비율이 조금 올라갑니다. 이것은
          룰렛·주사위 같은 독립 시행과 다른 경우입니다. 덱이 많을수록 변화는 작아집니다.
        </p>
        <p className="text-[14px] text-muted">
          ODDSCOPE의 바카라 모델은 한 라운드 안의 카드는 비복원으로 정확히 계산하지만, 라운드마다 가득 찬
          슈(덱 {8}벌)에서 시작한다고 가정합니다. 실제 슈에서 이전 라운드 카드가 빠지는 효과(카드 카운팅
          영역)는 모델에 포함하지 않으며, 그 효과는 이 도구로 예측에 쓸 수 없습니다.
        </p>
      </div>
      <div className="mt-3">
        <RunRow
          busy={exp.busy}
          onRun={exp.run}
          elapsed={exp.elapsed}
          hasValue={!!exp.value}
          seed={seed}
          onReseed={() => setSeed(nextSeed(seed))}
          testId="learn-replacement-run"
        >
          <Segmented
            label="덱 수"
            value={decks}
            onChange={setDecks}
            options={[
              { value: '1', label: '1덱' },
              { value: '8', label: '8덱' },
            ]}
          />
        </RunRow>
      </div>
      {exp.error && <Notice tone="caution">{exp.error}</Notice>}
      {built && (
        <div className="mt-3">
          <ChartCard
            id="chart-learn-replacement"
            title={`검은 카드 k장이 빠진 뒤 다음 카드가 빨강일 확률 (${decks}덱)`}
            option={built.option}
            table={built.table}
            exact={false}
            note="실선은 비복원 정확값, 점선은 독립 시행(복원) 0.5, 빈 점은 비복원 시뮬레이션입니다."
          />
        </div>
      )}
      <p className="mt-3 text-[14px] text-muted">
        더 읽기: <KLink id="sampling-without-replacement">복원·비복원 추출</KLink>
      </p>
    </Card>
  );
}

const LLN_GAMES = {
  eu: {
    label: '유럽식 룰렛 빨강',
    outcomes: [
      { value: 1, p: 18 / 37 },
      { value: -1, p: 19 / 37 },
    ],
  },
  us: {
    label: '미국식 룰렛 빨강',
    outcomes: [
      { value: 1, p: 18 / 38 },
      { value: -1, p: 20 / 38 },
    ],
  },
} as const;

function LLNSection() {
  const [game, setGame] = useState<keyof typeof LLN_GAMES>('eu');
  const [rounds, setRounds] = useState<'10000' | '100000'>('10000');
  const [seed, setSeed] = useState(5);
  const exp = useExperiment('lln', {
    outcomes: LLN_GAMES[game].outcomes,
    rounds: Number(rounds),
    paths: 40,
    seed,
  });
  const { run } = exp;
  useEffect(() => run(), [run, game, rounds, seed]);
  const built = useMemo(() => (exp.value ? llnCharts(exp.value) : null), [exp.value]);
  const lastAhead = exp.value ? exp.value.aheadShare[exp.value.aheadShare.length - 1] : null;
  return (
    <Card title="5. 큰 수의 법칙 — 평균은 모이고, 누적 손실은 커진다" id="learn-lln">
      <p className="prose-measure text-[15px] leading-relaxed text-ink-2">
        1단위씩 계속 베팅하는 가상 플레이어 40명의 경로입니다. 회차당 평균 결과는 기대값(
        {exp.value ? exp.value.expected.toFixed(4) : '…'}단위)으로 모이지만, 누적 손익은 기대값 × 회차만큼
        아래로 내려가고 흩어짐도 √회차로 커집니다.
        {lastAhead !== null && lastAhead !== undefined
          ? ` 마지막 회차에 이익 상태인 경로 비율: ${pct(lastAhead, 0)} (40개 경로 기준).`
          : ''}
      </p>
      <div className="mt-3">
        <RunRow
          busy={exp.busy}
          onRun={exp.run}
          elapsed={exp.elapsed}
          hasValue={!!exp.value}
          seed={seed}
          onReseed={() => setSeed(nextSeed(seed))}
          testId="learn-lln-run"
        >
          <Segmented
            label="게임"
            value={game}
            onChange={setGame}
            options={(Object.keys(LLN_GAMES) as (keyof typeof LLN_GAMES)[]).map((k) => ({
              value: k,
              label: LLN_GAMES[k].label,
            }))}
          />
          <Segmented
            label="회차"
            value={rounds}
            onChange={setRounds}
            options={[
              { value: '10000', label: '1만' },
              { value: '100000', label: '10만' },
            ]}
          />
        </RunRow>
      </div>
      {exp.error && <Notice tone="caution">{exp.error}</Notice>}
      {built && (
        <div className="mt-3 grid gap-3 xl:grid-cols-2">
          <ChartCard
            id="chart-learn-lln-mean"
            title="회차당 평균 결과 (단위 베팅 대비)"
            option={built.mean.option}
            table={built.mean.table}
            exact={false}
            note="음영은 기대값 ± 1.96·σ/√n (정확한 95% 범위), 가는 선은 개별 가상 경로입니다."
          />
          <ChartCard
            id="chart-learn-lln-total"
            title="누적 손익 (단위)"
            option={built.total.option}
            table={built.total.table}
            exact={false}
            note="음영은 n·기대값 ± 1.96·σ·√n입니다. 회차가 늘수록 기대 손실이 쌓입니다."
          />
        </div>
      )}
      <p className="mt-3 text-[14px] text-muted">
        더 읽기: <KLink id="law-of-large-numbers">큰 수의 법칙</KLink> ·{' '}
        <KLink id="house-edge">하우스 엣지</KLink> · <KLink id="variance">분산</KLink>
      </p>
    </Card>
  );
}

export function Learn() {
  return (
    <div>
      <PageHeader
        title="학습 실험실"
        actions={<Link to="/reality" className="text-teal underline">리얼리티 랩</Link>}
        lead="확률에 대한 흔한 착각을 직접 실험해 봅니다. 모든 결과는 가상 시뮬레이션이며, 이론선은 정확한 공식입니다. 어떤 실험도 다음 결과를 예측하지 않습니다."
      />
      <div className="space-y-4">
        <StreakSection />
        <PatternSection />
        <DilutionSection />
        <ReplacementSection />
        <LLNSection />
      </div>
    </div>
  );
}
