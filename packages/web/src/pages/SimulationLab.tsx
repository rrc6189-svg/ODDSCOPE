import { useCallback, useEffect, useMemo, useState } from 'react';
import { PHASE4_TEXT } from '@oddscope/content';
import { Link } from 'react-router-dom';
import {
  GameBetFields,
  MoneyFields,
  PolicyFields,
  SessionsFields,
  SideBetFields,
  StopFields,
  StrategyFields,
  StrategyParams,
} from '../components/ConfigForm';
import { ReplayPanel } from '../components/Replay';
import {
  DetailedStats,
  Explanation,
  KeyStats,
  MethodAndSources,
  ResultCharts,
  RiskStoryView,
  Warnings,
} from '../components/Results';
import {
  Basis,
  BasisDetails,
  Button,
  Card,
  Disclosure,
  InputDraftContext,
  Notice,
  PageHeader,
  ProgressBar,
  TabPanel,
  Tabs,
} from '../components/ui';
import { ms } from '../lib/format';
import { configCalculationSource, resultConfidence } from '../lib/confidence';
import { detectDevice } from '../sim/device';
import { inspectInputs, useLab } from '../state/lab';
import { useRun } from '../state/run';
import { useSettings } from '../state/settings';

const STEPS = ['게임과 베팅', '자금', '베팅 전략', '종료 조건'] as const;

function BeginnerSteps() {
  const [step, setStep] = useState(0);
  return (
    <div>
      <ol className="mb-3 grid grid-cols-4 gap-1" aria-label="입력 단계">
        {STEPS.map((s, i) => (
          <li key={s}>
            <button
              type="button"
              onClick={() => setStep(i)}
              aria-current={i === step ? 'step' : undefined}
              className={`w-full cursor-pointer rounded-md border px-1 py-1.5 text-center text-[12px] leading-tight ${i === step ? 'border-teal text-teal' : 'border-line text-muted hover:text-ink'}`}
            >
              <span className="num block text-[11px]">{i + 1}</span>
              {s}
            </button>
          </li>
        ))}
      </ol>
      <div className="min-h-44">
        {step === 0 && <GameBetFields compact />}
        {step === 1 && <MoneyFields expert={false} />}
        {step === 2 && <StrategyFields expert={false} />}
        {step === 3 && <StopFields expert={false} />}
      </div>
      <div className="mt-3 flex justify-between">
        <Button variant="ghost" disabled={step === 0} onClick={() => setStep(step - 1)}>
          이전
        </Button>
        <Button
          variant="ghost"
          disabled={step === STEPS.length - 1}
          onClick={() => setStep(step + 1)}
          testId="step-next"
        >
          다음
        </Button>
      </div>
    </div>
  );
}

function ExpertForm() {
  return (
    <div className="space-y-4">
      <fieldset>
        <legend className="mb-2 text-[13px] font-semibold text-ink">게임·베팅</legend>
        <GameBetFields compact />
      </fieldset>
      <fieldset>
        <legend className="mb-2 text-[13px] font-semibold text-ink">사이드 베팅 (같은 라운드)</legend>
        <SideBetFields />
      </fieldset>
      <fieldset>
        <legend className="mb-2 text-[13px] font-semibold text-ink">자금·테이블</legend>
        <MoneyFields expert />
      </fieldset>
      <fieldset>
        <legend className="mb-2 text-[13px] font-semibold text-ink">전략</legend>
        <StrategyFields expert={false} />
        <div className="mt-3">
          <StrategyParams />
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-2 text-[13px] font-semibold text-ink">종료 조건</legend>
        <StopFields expert />
      </fieldset>
      <fieldset>
        <legend className="mb-2 text-[13px] font-semibold text-ink">제약 처리 정책</legend>
        <PolicyFields />
      </fieldset>
    </div>
  );
}

export function RunControls({ draftErrors = [] }: { draftErrors?: string[] }) {
  const inputs = useLab((s) => s.inputs);
  const update = useLab((s) => s.update);
  const settings = useSettings();
  const run = useRun();
  const validation = useMemo(() => inspectInputs(inputs), [inputs]);
  const problems = [...new Set([...draftErrors, ...validation.problems])];
  const device = useMemo(detectDevice, []);
  const workers = settings.workers > 0 ? settings.workers : device.workers;
  const tooMany = inputs.sessions > device.maxSessions;
  const start = () => {
    if (problems.length || tooMany) return;
    const seed = settings.seedPolicy === 'random' ? Math.floor(Math.random() * 0xffffffff) : inputs.seed;
    if (seed !== inputs.seed) update({ seed });
    run.start(inputs, { workers, seed });
  };
  const running = run.status === 'running';
  return (
    <div className="space-y-3">
      <SessionsFields />
      {problems.length > 0 && (
        <Notice tone="caution" title="입력을 확인해 주세요">
          <ul className="list-disc pl-4" data-testid="input-errors">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </Notice>
      )}
      {validation.warnings.length > 0 && (
        <Notice tone="caution" title="전략 설정 경고">
          <ul className="list-disc pl-4">
            {validation.warnings.map((warning) => <li key={warning}>{warning}</li>)}
          </ul>
        </Notice>
      )}
      {tooMany && (
        <Notice tone="caution">
          이 기기에서는 {device.maxSessions.toLocaleString()}세션 이하를 권장합니다(메모리 보호).
        </Notice>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {running ? (
          <Button variant="danger" onClick={run.cancel} testId="cancel-button">
            취소
          </Button>
        ) : (
          <Button
            variant="primary"
            onClick={start}
            disabled={problems.length > 0 || tooMany}
            testId="run-button"
          >
            시뮬레이션 실행
          </Button>
        )}
        <span className="text-[12px] text-muted">
          Worker {workers}개 · 코어 {device.cores}개{device.memoryGb ? ` · 메모리 ${device.memoryGb}GB` : ''}
        </span>
      </div>
      {(running || run.status === 'done' || run.status === 'cancelled') && (
        <div aria-live="polite" data-testid="run-status">
          <ProgressBar value={run.done} max={run.total} label="시뮬레이션 진행률" />
          <p className="num mt-1 text-[12px] text-muted">
            {run.status === 'running' ? '실행 중' : run.status === 'cancelled' ? '취소됨' : '완료'} ·{' '}
            {run.done.toLocaleString()} / {run.total.toLocaleString()} 세션 · {ms(run.elapsedMs)}
            {run.exactStatus === 'running' ? ' · 정확 계산 중…' : ''}
          </p>
        </div>
      )}
      {run.status === 'error' && (
        <Notice tone="caution" title="오류">
          {run.error}
        </Notice>
      )}
      {run.status === 'cancelled' && run.error && <Notice tone="caution">{run.error}</Notice>}
    </div>
  );
}

export function ExactStatus() {
  const run = useRun();
  if (run.exactStatus === 'idle' && !run.exact) return null;
  const source = run.config ? configCalculationSource(run.config.model) : { data: 'exact-computed' as const };
  const confidence = resultConfidence(source, run.exact ? 'exact' : run.exactFallback ? 'monte-carlo' : 'unavailable', undefined, 'dp');
  return (
    <p className="flex flex-wrap items-center gap-2 text-[12px] text-muted" data-testid="exact-status">
      {run.exact ? (
        <>
          <Basis confidence={confidence} /> 정확 계산(동적 계획법) 완료 — 상태 {run.exact.maxLiveStates.toLocaleString()}개,{' '}
          {ms(run.exact.elapsedMs)}.
        </>
      ) : run.exactStatus === 'running' ? (
        '정확 계산 시도 중…'
      ) : run.exactFallback ? (
        <>
          <Basis confidence={confidence} /> 상태 공간이 커서 정확 계산 대신 몬테카를로 추정값을 표시합니다(
          {run.exactFallback === 'state-limit' ? '상태 수 한도 초과' : '시간 한도 초과'}).
        </>
      ) : (
        <><Basis confidence={confidence} /> 정확 계산을 사용할 수 없습니다.</>
      )}
      {run.exactStatus !== 'running' && <BasisDetails confidence={confidence} />}
    </p>
  );
}

/** Results in the beginner reading order: summary → key risks → plain explanation → key charts → details → method. */
export function ResultsFlow() {
  const mode = useSettings((s) => s.mode);
  const summary = useRun((s) => s.summary);
  const exact = useRun((s) => s.exact);
  const config = useRun((s) => s.config);
  const presetKey = useRun((s) => s.presetKey);
  if (!summary) return null;
  const expert = mode === 'expert';
  const baseUnit = config?.baseUnit ?? 1;
  return (
    <div className="min-w-0 space-y-3" data-testid="results-flow">
      <ExactStatus />
      <RiskStoryView s={summary} exact={exact} baseUnit={baseUnit} />
      <KeyStats s={summary} exact={exact} />
      {!expert && (
        <>
          <Card title={PHASE4_TEXT.evVsWinTitle} id="ev-vs-win" dense>
            <p className="text-sm text-ink-2">{PHASE4_TEXT.evVsWin}</p>
          </Card>
          <Disclosure title={PHASE4_TEXT.riskGuideTitle} testId="risk-plain-guide">
            <p className="text-sm text-ink-2">{PHASE4_TEXT.riskGuide}</p>
          </Disclosure>
        </>
      )}
      <Warnings s={summary} />
      <ResultCharts s={summary} which="key" />
      <Disclosure
        title="상세 통계"
        summary="위험 지표 정의·신뢰구간·종료 사유 묶음·추가 그래프"
        defaultOpen={expert}
        testId="details-stats"
      >
        <div className="space-y-4">
          <DetailedStats s={summary} exact={exact} />
          <Explanation s={summary} exact={!!exact} />
          <ResultCharts s={summary} which="rest" />
        </div>
      </Disclosure>
      {config && (
        <Disclosure
          title="세션 경로 재생 (그래프 I)"
          summary="계산된 가상 세션 하나를 회차 순서대로 다시 봅니다"
          defaultOpen={expert}
          testId="details-replay"
        >
          <ReplayPanel config={config} summary={summary} />
        </Disclosure>
      )}
      <Disclosure
        title="계산 방법 및 출처"
        summary="계산 방식·시드·수렴 상태·게임 규칙 출처·가정"
        defaultOpen={expert}
        testId="details-method"
      >
        <MethodAndSources s={summary} exact={exact} baseUnit={baseUnit} presetKey={presetKey} />
      </Disclosure>
      <p className="text-[13px] text-muted">
        더 많은 위험 지표(손실 초과 확률, 생존 곡선, 연패 분포, 민감도 분석)는{' '}
        <Link className="text-teal underline" to="/risk">
          위험 랩
        </Link>
        에서 확인하세요.
      </p>
    </div>
  );
}

type Pane = 'inputs' | 'results';

/** Small-screen progress + cancel shown above the results while a run is in progress. */
function MobileRunStatus() {
  const run = useRun();
  return (
    <div className="mb-3 space-y-2 rounded-xl border border-line bg-surface p-4 lg:hidden" aria-live="polite">
      <ProgressBar value={run.done} max={run.total} label="시뮬레이션 진행률" />
      <div className="flex items-center justify-between gap-2">
        <p className="num text-[14px] text-muted">
          {run.done.toLocaleString()} / {run.total.toLocaleString()} 세션 · {ms(run.elapsedMs)}
        </p>
        <Button variant="danger" onClick={run.cancel}>
          취소
        </Button>
      </div>
    </div>
  );
}

export function SimulationLab() {
  const mode = useSettings((s) => s.mode);
  const summary = useRun((s) => s.summary);
  const status = useRun((s) => s.status);
  const [pane, setPane] = useState<Pane>('inputs');
  const [draftErrors, setDraftErrors] = useState<Record<string, string>>({});
  const reportDraft = useCallback((id: string, error: string | null) => {
    setDraftErrors((previous) => {
      if (error) return previous[id] === error ? previous : { ...previous, [id]: error };
      if (!(id in previous)) return previous;
      const next = { ...previous };
      delete next[id];
      return next;
    });
  }, []);
  // On small screens, jump to the results pane as soon as a run starts.
  useEffect(() => {
    if (status === 'running') setPane('results');
  }, [status]);
  return (
    <div>
      <PageHeader
        title="시뮬레이션 랩"
        lead="조건을 입력하고 가상 세션을 반복 실행해 손익 분포와 위험을 확인합니다. 결과는 예측이 아니라 확률 모델에 따른 가능한 결과의 분포입니다."
      />
      <div className="lg:hidden">
        <Tabs
          label="입력과 결과"
          idPrefix="simpane"
          value={pane}
          onChange={setPane}
          tabs={[
            ['inputs', '입력'],
            ['results', summary ? '결과' : '결과 (없음)'],
          ]}
        />
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(320px,400px)_minmax(0,1fr)]">
        <div className={`space-y-4 ${pane === 'inputs' ? '' : 'max-lg:hidden'}`}>
          <InputDraftContext.Provider value={reportDraft}>
          <Card title="입력" id="inputs">
            {mode === 'beginner' ? <BeginnerSteps /> : <ExpertForm />}
          </Card>
          <Card title="실행" id="run">
            <RunControls draftErrors={Object.values(draftErrors)} />
          </Card>
          </InputDraftContext.Provider>
        </div>
        <div className={`min-w-0 ${pane === 'results' ? '' : 'max-lg:hidden'}`}>
          <div className="lg:hidden">
            <TabPanel idPrefix="simpane" value={pane}>
              <span className="sr-only">결과</span>
            </TabPanel>
          </div>
          {status === 'running' && <MobileRunStatus />}
          {summary ? (
            <ResultsFlow />
          ) : (
            <Card>
              <div className="py-10 text-center text-muted" data-testid="empty-results">
                <p className="text-[15px] text-ink-2">아직 실행한 시뮬레이션이 없습니다.</p>
                <p className="mt-1 text-[14px]">
                  <span className="max-lg:hidden">왼쪽에서</span>
                  <span className="lg:hidden">“입력” 탭에서</span> 조건을 확인한 뒤 “시뮬레이션 실행”을
                  누르세요.
                </p>
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
