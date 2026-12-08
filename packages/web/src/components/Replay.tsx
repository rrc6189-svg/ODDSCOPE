/**
 * Graph I — step replay of ONE already-simulated session (same config, seed and session index as the Monte Carlo
 * run, so it is exactly a session that was counted). Educational: a plain line that grows round by round.
 */
import type { SerializableSessionConfig, SimulationSummary } from '@oddscope/simulation';
import { TERMINATION_LABELS, type TerminationReason } from '@oddscope/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ChartCard } from '../charts/ChartCard';
import { replayChart, type ReplayData } from '../charts/builders';
import { money } from '../lib/format';
import { configCalculationSource, resultConfidence } from '../lib/confidence';
import { CancelledError, runCompute } from '../sim/pool';
import { useSettings } from '../state/settings';
import { Button, Field, Notice, NumberInput } from './ui';

export function ReplayPanel({
  config,
  summary,
}: {
  config: SerializableSessionConfig;
  summary: SimulationSummary;
}) {
  const unit = useSettings((s) => s.unit);
  const reducedMotion = useSettings((s) => s.reducedMotion);
  const maxIndex = summary.meta.sessions - 1;
  const picks = useMemo(() => {
    const paths = summary.samplePaths;
    if (!paths.length) return [];
    const final = (p: (typeof paths)[number]) => p.bankrolls[p.bankrolls.length - 1] ?? 0;
    const worst = paths.reduce((a, b) => (final(b) < final(a) ? b : a));
    const best = paths.reduce((a, b) => (final(b) > final(a) ? b : a));
    return [
      { label: '첫 번째 세션', index: 0 },
      { label: '표본 중 손실이 가장 큰 세션', index: worst.sessionIndex },
      { label: '표본 중 이익이 가장 큰 세션', index: best.sessionIndex },
    ];
  }, [summary]);
  const [index, setIndex] = useState(0);
  const [data, setData] = useState<ReplayData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<1 | 2 | 4>(1);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    setData(null);
    setErr(null);
    setPlaying(false);
    const h = runCompute('replay', {
      config,
      seed: summary.meta.seed,
      sessionIndex: Math.min(Math.max(0, index), maxIndex),
    });
    h.promise.then(
      ({ value }) => {
        setData(value as unknown as ReplayData);
        setStep(0);
      },
      (e: Error) => {
        if (!(e instanceof CancelledError)) setErr(e.message);
      },
    );
    return () => h.cancel();
  }, [config, summary.meta.seed, index, maxIndex]);

  const total = data?.rounds.length ?? 0;
  useEffect(() => {
    if (!playing || !data) return;
    // A whole session plays in about 12 s at 1×, whatever its length.
    const perTick = Math.max(1, Math.ceil((total / 120) * speed));
    timer.current = window.setInterval(() => {
      setStep((s) => {
        const n = Math.min(total, s + perTick);
        if (n >= total) setPlaying(false);
        return n;
      });
    }, 100);
    return () => {
      if (timer.current !== null) window.clearInterval(timer.current);
    };
  }, [playing, data, total, speed]);

  const reasonLabel = data ? (TERMINATION_LABELS[data.reason as TerminationReason]?.ko ?? data.reason) : '';
  const built = useMemo(
    () => (data ? replayChart(data, step, unit, reasonLabel) : null),
    [data, step, unit, reasonLabel],
  );
  const cur = data && step > 0 ? data.rounds[step - 1] : null;
  const ended = !!data && step >= total;

  return (
    <div className="space-y-3" data-testid="replay-panel">
      <div className="flex flex-wrap items-end gap-2">
        <Field label={`세션 번호 (0 ~ ${maxIndex.toLocaleString()})`} className="w-48">
          {(id) => (
            <NumberInput
              id={id}
              value={index}
              min={0}
              max={maxIndex}
              onChange={(v) => setIndex(Math.min(maxIndex, Math.max(0, Math.floor(v ?? 0))))}
              testId="replay-index"
            />
          )}
        </Field>
        {picks.map((p) => (
          <Button
            key={p.label}
            variant="ghost"
            onClick={() => setIndex(p.index)}
            className="border border-line"
          >
            {p.label}
          </Button>
        ))}
      </div>
      {err && <Notice tone="caution">재생 데이터를 만들지 못했습니다: {err}</Notice>}
      {data && total === 0 && <Notice>이 세션은 첫 베팅 전에 종료되었습니다({reasonLabel}).</Notice>}
      {data && total > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="재생 조작">
            <Button
              variant="primary"
              onClick={() => (ended ? (setStep(0), setPlaying(true)) : setPlaying(!playing))}
              testId="replay-play"
            >
              {playing ? '일시정지' : ended ? '처음부터 재생' : '재생'}
            </Button>
            <Button
              onClick={() => setStep((s) => Math.max(0, s - 1))}
              disabled={playing || step === 0}
              ariaLabel="한 회차 뒤로"
            >
              ◀ 1회차
            </Button>
            <Button
              onClick={() => setStep((s) => Math.min(total, s + 1))}
              disabled={playing || ended}
              ariaLabel="한 회차 앞으로"
              testId="replay-next"
            >
              1회차 ▶
            </Button>
            <Button variant="ghost" onClick={() => (setPlaying(false), setStep(0))} testId="replay-reset">
              초기화
            </Button>
            <Button variant="ghost" onClick={() => (setPlaying(false), setStep(total))} testId="replay-end">
              끝으로
            </Button>
            <label className="ml-auto flex items-center gap-2 text-[14px] text-ink-2">
              속도
              <select
                className="h-11 rounded-lg border border-line-strong bg-bg px-2 text-ink"
                value={speed}
                onChange={(e) => setSpeed(Number(e.target.value) as 1 | 2 | 4)}
              >
                <option value={1}>1×</option>
                <option value={2}>2×</option>
                <option value={4}>4×</option>
              </select>
            </label>
          </div>
          <label className="block text-[14px] text-ink-2">
            <span className="sr-only">재생 위치</span>
            <input
              type="range"
              min={0}
              max={total}
              value={step}
              onChange={(e) => (setPlaying(false), setStep(Number(e.target.value)))}
              className="h-11 w-full cursor-pointer accent-[#2dd4bf]"
              aria-valuetext={`${step}회차 / ${total}회차`}
              data-testid="replay-seek"
            />
          </label>
          <p
            className="num text-[14px] text-ink-2"
            aria-live={playing ? 'off' : 'polite'}
            data-testid="replay-status"
          >
            {step} / {total}회차
            {cur
              ? ` · 누적 손익 ${money(cur.cumulativeProfit, unit, { signed: true })} · 고점 대비 ${money(-cur.drawdown, unit, { signed: true })} · 최대 낙폭 ${money(cur.maxDrawdownSoFar, unit)}`
              : ''}
            {ended ? ` · 종료: ${reasonLabel}` : ''}
          </p>
          {built && (
            <ChartCard
              id="chart-replay"
              code="I"
              title={`세션 #${data.sessionIndex} 경로 재생`}
              option={built.option}
              table={built.table}
              confidence={resultConfidence(configCalculationSource(config.model), 'monte-carlo')}
              height={300}
              note={`이미 계산된 가상 세션 하나를 회차 순서대로 다시 보여줍니다(시드 ${summary.meta.seed}, 세션 번호 ${data.sessionIndex}). 개별 세션은 평균과 크게 다를 수 있으며 다음 결과를 예측하지 않습니다.${reducedMotion ? ' 애니메이션 줄이기 설정 중에는 재생 버튼 대신 이동 버튼과 슬라이더를 사용하세요.' : ''}`}
            />
          )}
        </>
      )}
      {!data && !err && <p className="text-[14px] text-muted">세션을 불러오는 중…</p>}
    </div>
  );
}
