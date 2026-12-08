import { findPreset } from '@oddscope/games';
import { ENGINE_VERSION } from '@oddscope/shared';
import { type SerializableSessionConfig, type SimulationSummary } from '@oddscope/simulation';
import { getStrategyDefinition } from '@oddscope/strategies';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, DataTable, Field, Notice, PageHeader, Segmented, Select } from '../components/ui';
import { money, ms } from '../lib/format';
import { detectDevice } from '../sim/device';
import { runPoolSummarized } from '../sim/pool';
import { APP_SCHEMA_VERSION, clearAll, deleteRun, exportAll, importAll, listRuns, storageEstimate, type SavedRun } from '../state/db';
import { toConfig, useLab } from '../state/lab';
import { useRun } from '../state/run';
import { useSettings } from '../state/settings';

type Comparable = Pick<SimulationSummary, 'reasons' | 'profit' | 'wagered' | 'meta'>;

/**
 * Two runs agree when every per-session-derived value is identical (termination counts, quantiles, min, max)
 * and streamed moments agree up to floating-point summation order (different chunkings merge in a different
 * order, which can change the last bits of a mean or SD).
 */
export function compareSummaries(a: Comparable, b: Comparable): { same: boolean; momentRelDiff: number } {
  const rel = (x: number, y: number) => Math.abs(x - y) / Math.max(1, Math.abs(x), Math.abs(y));
  const exact =
    a.meta.sessions === b.meta.sessions &&
    JSON.stringify(a.reasons) === JSON.stringify(b.reasons) &&
    JSON.stringify(a.profit.quantiles) === JSON.stringify(b.profit.quantiles) &&
    a.profit.min === b.profit.min &&
    a.profit.max === b.profit.max;
  const momentRelDiff = Math.max(rel(a.profit.mean, b.profit.mean), rel(a.profit.sd, b.profit.sd), rel(a.wagered.mean, b.wagered.mean));
  return { same: exact && momentRelDiff < 1e-9, momentRelDiff };
}

async function runOnce(config: SerializableSessionConfig, sessions: number, seed: number, workers: number) {
  const h = runPoolSummarized({ config, sessions, seed, workers, memoryLimitSessions: 1_000_000, intervalMs: 60_000, collect: { samplePaths: 0, bandSessions: 0 } }, () => {});
  const res = await h.promise;
  if (!res.summary) throw new Error('no result');
  return res.summary;
}

function SavedRuns() {
  const [runs, setRuns] = useState<SavedRun[] | null>(null);
  const [msg, setMsg] = useState<Record<string, string>>({});
  const loadSaved = useRun((s) => s.loadSaved);
  const runId = useRun((s) => s.runId);
  const unit = useSettings((s) => s.unit);
  const nav = useNavigate();
  const refresh = () => void listRuns().then(setRuns);
  useEffect(refresh, [runId]);
  const reproduce = async (r: SavedRun) => {
    setMsg((m) => ({ ...m, [r.id]: '재현 중…' }));
    try {
      const s = await runOnce(r.config, r.sessions, r.seed, detectDevice().workers);
      const c = compareSummaries(s, r.summary);
      setMsg((m) => ({
        ...m,
        [r.id]: c.same ? `재현 일치 — 같은 시드·설정에서 동일한 결과 (모멘트 상대 차이 ${c.momentRelDiff.toExponential(1)})` : '불일치 — 엔진 버전 또는 설정 차이를 확인하세요',
      }));
    } catch (e) {
      setMsg((m) => ({ ...m, [r.id]: `오류: ${(e as Error).message}` }));
    }
  };
  if (!runs) return <p className="text-[13px] text-muted">불러오는 중…</p>;
  if (runs.length === 0) return <p className="text-[13px] text-muted" data-testid="no-runs">저장된 실행이 없습니다. 시뮬레이션을 실행하면 자동으로 이 기기에 저장됩니다.</p>;
  return (
    <DataTable
      caption="최근 실행"
      testId="runs-table"
      head={['시각', '게임', '전략', '세션', '시드', '기대손익', '']}
      numericCols={[3, 4, 5]}
      rows={runs.map((r) => [
        new Date(r.createdAt).toLocaleString('ko-KR'),
        findPreset(r.presetKey)?.short.ko ?? r.modelId,
        getStrategyDefinition(r.strategyId).name.ko,
        `${r.sessions.toLocaleString()}${r.cancelled ? ' (취소)' : ''}`,
        r.seed,
        money(r.exact?.expectedProfit ?? r.summary.profit.mean, unit, { signed: true }),
        <div key="a" className="flex flex-wrap gap-1">
          <button type="button" className="cursor-pointer rounded border border-line-strong px-2 py-1 text-[12px] hover:text-teal" onClick={() => { loadSaved(r); nav('/simulation'); }}>
            불러오기
          </button>
          <button type="button" className="cursor-pointer rounded border border-line-strong px-2 py-1 text-[12px] hover:text-teal" onClick={() => void reproduce(r)} data-testid="reproduce">
            재현 검증
          </button>
          <button type="button" className="cursor-pointer rounded border border-line-strong px-2 py-1 text-[12px] hover:text-critical" onClick={() => void deleteRun(r.id).then(refresh)} data-testid="delete-run">
            삭제
          </button>
          {msg[r.id] && <span className="block w-full text-[11px] text-muted" data-testid="reproduce-msg">{msg[r.id]}</span>}
        </div>,
      ])}
    />
  );
}

function ParallelCheck() {
  const inputs = useLab((s) => s.inputs);
  const [state, setState] = useState<{ running: boolean; text: string | null; ok?: boolean }>({ running: false, text: null });
  const run = async () => {
    const device = detectDevice();
    const n = Math.max(2, device.workers);
    setState({ running: true, text: '실행 중…' });
    try {
      const cfg = toConfig(inputs);
      const t0 = performance.now();
      const a = await runOnce(cfg, 20_000, inputs.seed, 1);
      const t1 = performance.now();
      const b = await runOnce(cfg, 20_000, inputs.seed, n);
      const t2 = performance.now();
      const c = compareSummaries(a, b);
      setState({
        running: false,
        ok: c.same,
        text: `${c.same ? '일치' : '불일치'} — 종료 사유·분위수·최솟값·최댓값 동일${c.same ? '' : ' 여부 확인 필요'}, 평균·표준편차 상대 차이 ${c.momentRelDiff.toExponential(1)}. Worker 1개 ${ms(t1 - t0)}, Worker ${n}개 ${ms(t2 - t1)}.`,
      });
    } catch (e) {
      setState({ running: false, text: `오류: ${(e as Error).message}`, ok: false });
    }
  };
  return (
    <div className="space-y-2">
      <p className="text-[13px] text-ink-2">현재 입력으로 20,000세션을 Worker 1개와 여러 개로 각각 실행해 결과가 비트 단위로 같은지 확인합니다.</p>
      <Button onClick={() => void run()} disabled={state.running} testId="parallel-check">
        단일·병렬 결과 비교
      </Button>
      {state.text && (
        <p role="status" data-testid="parallel-result" className={`text-[13px] ${state.ok ? 'text-teal' : state.ok === false ? 'text-amber' : 'text-muted'}`}>
          {state.text}
        </p>
      )}
    </div>
  );
}

export function SettingsPage() {
  const s = useSettings();
  const resetLab = useLab((x) => x.reset);
  const device = useMemo(detectDevice, []);
  const [est, setEst] = useState<{ usage: number; quota: number } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => void storageEstimate().then(setEst), []);

  const download = async () => {
    const json = await exportAll();
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `oddscope-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <PageHeader title="설정" lead="모든 설정과 실행 기록은 이 기기의 브라우저 저장소(IndexedDB)에만 저장되며 외부 서버로 전송되지 않습니다." />
      {notice && (
        <div className="mb-3">
          <Notice>{notice}</Notice>
        </div>
      )}
      <div className="grid gap-3 lg:grid-cols-2">
        <Card title="표시" id="display">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="언어 (화면 메뉴)" help="긴 설명 콘텐츠는 현재 한국어만 제공합니다.">
              {(id) => <Select id={id} value={s.locale} onChange={(v) => s.set('locale', v)} options={[{ value: 'ko', label: '한국어' }, { value: 'en', label: 'English (menu only)' }]} />}
            </Field>
            <Field label="금액 표시 단위">
              {(id) => <Select id={id} value={s.unit} onChange={(v) => s.set('unit', v)} options={[{ value: '원', label: '원' }, { value: 'KRW', label: 'KRW' }, { value: 'unit', label: '숫자만' }]} />}
            </Field>
            <Field label="테마">
              {(id) => <Select id={id} testId="theme-select" value={s.theme} onChange={(v) => s.set('theme', v)} options={[{ value: 'observatory', label: '관측소 (기본 어두운 테마)' }, { value: 'contrast', label: '고대비' }]} />}
            </Field>
            <Field label="애니메이션 줄이기">
              {(id) => <Select id={id} value={s.reducedMotion ? 'on' : 'off'} onChange={(v) => s.set('reducedMotion', v === 'on')} options={[{ value: 'off', label: '시스템 설정 따름' }, { value: 'on', label: '항상 줄이기' }]} />}
            </Field>
          </div>
          <div className="mt-3">
            <span className="mb-1 block text-[13px] font-medium text-ink-2">보기 모드</span>
            <Segmented label="보기 모드" value={s.mode} onChange={(v) => s.set('mode', v)} options={[{ value: 'beginner', label: '초보자' }, { value: 'expert', label: '전문가' }]} />
            <p className="mt-1 text-[12px] text-muted">모드를 바꿔도 입력값과 결과는 그대로 유지됩니다.</p>
          </div>
        </Card>

        <Card title="시뮬레이션" id="sim-settings">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Worker 수" help={`자동: 이 기기에서 ${device.workers}개 (코어 ${device.cores}개${device.mobile ? ', 모바일 제한' : ''})`}>
              {(id) => (
                <Select
                  id={id}
                  value={String(s.workers)}
                  onChange={(v) => s.set('workers', Number(v))}
                  options={[{ value: '0', label: '자동' }, ...Array.from({ length: Math.min(8, device.cores) }, (_, i) => ({ value: String(i + 1), label: `${i + 1}개` }))]}
                />
              )}
            </Field>
            <Field label="시드 정책" help={s.seedPolicy === 'fixed' ? '입력한 시드를 그대로 사용 (재현 가능)' : '실행할 때마다 새 시드 (기록에 저장됨)'}>
              {(id) => <Select id={id} value={s.seedPolicy} onChange={(v) => s.set('seedPolicy', v)} options={[{ value: 'fixed', label: '고정 시드' }, { value: 'random', label: '매번 새 시드' }]} />}
            </Field>
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-1 text-[12px] text-muted">
            <dt>최대 세션 (이 기기)</dt>
            <dd className="num text-right text-ink-2">{device.maxSessions.toLocaleString()}</dd>
            <dt>정확 분위수 보관 한도</dt>
            <dd className="num text-right text-ink-2">{device.memoryLimitSessions.toLocaleString()}세션</dd>
            <dt>엔진 버전 / 저장 스키마</dt>
            <dd className="num text-right text-ink-2">{ENGINE_VERSION} / v{APP_SCHEMA_VERSION}</dd>
          </dl>
          <div className="mt-4 border-t border-line pt-3">
            <ParallelCheck />
          </div>
        </Card>

        <Card title="최근 실행 (이 기기)" id="runs" className="lg:col-span-2">
          <SavedRuns />
        </Card>

        <Card title="데이터 관리" id="data">
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void download()} testId="export">
              JSON 내보내기
            </Button>
            <Button onClick={() => file.current?.click()}>JSON 가져오기</Button>
            <input
              ref={file}
              type="file"
              accept="application/json"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                try {
                  const n = await importAll(await f.text());
                  setNotice(`${n}개의 실행 기록을 가져왔습니다.`);
                } catch (err) {
                  setNotice(`가져오기 실패: ${(err as Error).message}`);
                }
                e.target.value = '';
              }}
            />
            <Button variant="ghost" onClick={() => { resetLab(); s.reset(); setNotice('입력값과 설정을 기본값으로 되돌렸습니다.'); }}>
              입력·설정 초기화
            </Button>
            <Button
              variant="danger"
              testId="clear-all"
              onClick={() => {
                if (window.confirm('이 기기에 저장된 모든 설정, 사용자 전략과 실행 기록을 삭제할까요? 되돌릴 수 없습니다.')) {
                  void clearAll().then(() => {
                    setNotice('모든 데이터를 삭제했습니다.');
                    location.reload();
                  });
                }
              }}
            >
              모든 데이터 삭제
            </Button>
          </div>
          {est && <p className="num mt-3 text-[12px] text-muted">사용 중 {(est.usage / 1024).toFixed(0)} KB / 허용 {(est.quota / 1024 / 1024).toFixed(0)} MB</p>}
          <p className="mt-2 text-[12px] text-muted">공유 URL·고급 내보내기(CSV·PDF)는 이후 단계에서 이 내보내기 형식을 바탕으로 추가합니다.</p>
        </Card>

        <Card title="개인정보와 책임 있는 이용" id="privacy">
          <ul className="list-disc space-y-1 pl-5 text-[13px] text-ink-2">
            <li>외부 서버·분석 도구·AI 서비스와 통신하지 않습니다. 결과 설명은 템플릿으로 만듭니다.</li>
            <li>실제 베팅, 카지노 링크, 실시간 결과 추적, 승패 예측 기능이 없습니다.</li>
            <li>만 19세 이상 대상. 도박 문제 상담: 한국도박문제예방치유원 1336 (24시간 무료).</li>
          </ul>
        </Card>
      </div>
    </div>
  );
}
