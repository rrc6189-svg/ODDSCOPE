import { SEQUENCE_LIMITS, SequenceStrategy, validateSequenceParams, type SequenceMove, type SequenceParams } from '@oddscope/strategies';
import { useRef, useState, type ReactNode } from 'react';
import { useLab } from '../state/lab';
import { deleteStrategy, freshSequence, saveStrategy, useSavedStrategies } from '../state/strategies';
import { Button, Card, Field, Notice, Select } from './ui';

const MOVE_OPTIONS = [
  { value: 'next', label: '다음' },
  { value: 'reset', label: '처음' },
  { value: 'stay', label: '유지' },
  { value: 'back', label: '이전' },
  { value: 'complete', label: '완료' },
];
const COMPLETION = [
  { value: 'stop', label: '세션 종료' },
  { value: 'reset', label: '처음으로' },
  { value: 'stay-last', label: '마지막 단계 유지' },
];

export function StrategyBuilder({ preview }: { preview: (params: SequenceParams) => ReactNode }) {
  const saved = useSavedStrategies();
  const baseUnit = useLab((s) => s.inputs.baseUnit);
  const select = useLab((s) => s.selectStrategy);
  const [current, setCurrent] = useState('');
  const [name, setName] = useState('');
  const [draft, setDraft] = useState(freshSequence);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [keys, setKeys] = useState([0]);
  const nextKey = useRef(1);
  const moves = draft.moves!;
  const problems = validateSequenceParams(draft).map((problem) =>
    problem.startsWith('every step') ? '배수는 1~1,000,000 사이 정수여야 합니다.' : problem);
  let warnings: string[] = [];
  if (!problems.length) {
    try {
      warnings = new SequenceStrategy('sequence', draft, baseUnit).warnings;
    } catch (e) {
      problems.push((e as Error).message);
    }
  }
  const load = (id: string) => {
    const item = saved.find((s) => s.id === id);
    const params = item?.params ?? freshSequence();
    setDraft({ ...params, moves: params.moves ?? params.units.map(() => ({ win: params.onWin, loss: params.onLoss })) });
    setKeys(params.units.map(() => nextKey.current++));
    setName(item?.name ?? '');
    setCurrent(item?.id ?? '');
    setNotice('');
    setError('');
  };
  const updateOrder = (order: number[]) => {
    const remap = (move: SequenceMove) => typeof move === 'number' ? order.indexOf(move) : move;
    setDraft({
      ...draft,
      units: order.map((i) => draft.units[i]!),
      moves: order.map((i) => ({ win: remap(moves[i]!.win), loss: remap(moves[i]!.loss) })),
    });
    setKeys(order.map((i) => keys[i]!));
  };
  const reorder = (index: number, delta: number) => {
    const order = keys.map((_, i) => i);
    const target = index + delta;
    [order[index], order[target]] = [order[target]!, order[index]!];
    updateOrder(order);
  };
  const action = async (fn: () => Promise<void>, message: string) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await fn();
      setNotice(message);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const store = (duplicate = false) => action(async () => {
    const label = duplicate ? `${name.trim()} (복제)` : name;
    const id = await saveStrategy(label, draft, duplicate ? undefined : current || undefined);
    setName(label.trim());
    setCurrent(id);
  }, duplicate ? '전략을 복제했습니다.' : '전략을 저장했습니다.');
  const choiceOptions = [
    ...MOVE_OPTIONS,
    ...keys.map((_, i) => ({ value: String(i), label: `${i + 1}단계로 이동` })),
    { value: '-1', label: '대상 단계 다시 선택', disabled: true },
  ];
  const invalid = problems.length > 0 || !name.trim();

  return (
    <div className="min-w-0 space-y-3" data-testid="strategy-builder">
      <Card id="builder-editor" title="전략 빌더">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="저장한 전략">{(id) => <Select id={id} testId="builder-saved" value={current}
            onChange={load} disabled={busy}
            options={[{ value: '', label: '새 전략' }, ...saved.map((s) => ({ value: s.id, label: s.name }))]} />}</Field>
          <Field label="전략 이름">{(id) => <input id={id} data-testid="builder-name"
            className="min-h-10 w-full rounded-md border border-line-strong bg-bg px-2 text-ink"
            value={name} maxLength={80} disabled={busy} onChange={(e) => setName(e.target.value)} />}</Field>
        </div>
        <fieldset className="mt-4 min-w-0 space-y-2" disabled={busy}>
          <legend className="mb-2 text-sm font-semibold">단계별 베팅 (1~64단계)</legend>
          <ol className="space-y-2">
            {keys.map((key, i) => (
              <li key={key} data-testid="builder-step"
                className="grid min-w-0 items-end gap-2 rounded-lg border border-line bg-surface-2 p-3 md:grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
                <strong className="pb-2 text-sm">{i + 1}단계</strong>
                <Field label={`${i + 1}단계 배수`}>{(id) => (
                  <input id={id} data-testid={`builder-units-${i}`}
                    className="num min-h-10 w-full rounded-md border border-line-strong bg-bg px-2 text-ink"
                    type="number" min={1} max={SEQUENCE_LIMITS.maxUnits} step={1}
                    value={Number.isNaN(draft.units[i]) ? '' : draft.units[i]}
                    onChange={(event) => {
                      const value = event.target.valueAsNumber;
                      setDraft({ ...draft, units: draft.units.map((u, j) => i === j ? value : u) });
                    }} />
                )}</Field>
                {(['win', 'loss'] as const).map((result) => (
                  <Field key={result} label={`${i + 1}단계 ${result === 'win' ? '승리 시' : '패배 시'}`}>{(id) => (
                    <Select id={id} testId={`builder-${result}-${i}`} value={String(moves[i]![result])}
                      options={choiceOptions} onChange={(value) => setDraft({ ...draft,
                        moves: moves.map((row, j) => i === j ? { ...row, [result]: /^-?\d+$/.test(value) ? Number(value) : value } : row),
                      })} />
                  )}</Field>
                ))}
                <div className="flex flex-wrap gap-1">
                  <Button variant="ghost" disabled={i === 0} onClick={() => reorder(i, -1)} testId={`builder-up-${i}`}>위로</Button>
                  <Button variant="ghost" disabled={i === keys.length - 1} onClick={() => reorder(i, 1)} testId={`builder-down-${i}`}>아래로</Button>
                  <Button variant="ghost" disabled={keys.length === 1} onClick={() => updateOrder(keys.map((_, j) => j).filter((j) => i !== j))} testId={`builder-remove-${i}`}>제거</Button>
                </div>
              </li>
            ))}
          </ol>
          <Button testId="builder-add" disabled={keys.length >= SEQUENCE_LIMITS.maxSteps} onClick={() => {
            setDraft({ ...draft, units: [...draft.units, 1], moves: [...moves, { win: 'complete', loss: 'complete' }] });
            setKeys([...keys, nextKey.current++]);
          }}>단계 추가</Button>
          <Field label="완료 동작">{(id) => <Select id={id} testId="builder-complete" value={draft.onComplete}
            options={COMPLETION} onChange={(v) => setDraft({ ...draft, onComplete: v as SequenceParams['onComplete'] })} />}</Field>
        </fieldset>
        <div aria-live="polite" className="mt-3 space-y-1" data-testid="builder-validation">
          {problems.map((p) => <p className="text-sm text-amber" key={p}>{p}</p>)}
          {warnings.map((w) => <p className="text-sm text-amber" key={w}>{w}</p>)}
          {error && <Notice tone="caution">{error}</Notice>}
          {notice && <p className="text-sm text-teal">{notice}</p>}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="primary" testId="builder-save" disabled={busy || invalid} onClick={() => void store()}>저장</Button>
          <Button testId="builder-duplicate" disabled={busy || !current || invalid} onClick={() => void store(true)}>복제</Button>
          <Button variant="danger" testId="builder-delete" disabled={busy || !current} onClick={() => {
            if (!window.confirm('선택한 저장 전략을 삭제할까요?')) return;
            void action(async () => { await deleteStrategy(current); load(''); }, '전략을 삭제했습니다.');
          }}>삭제</Button>
          <Button testId="builder-reset" disabled={busy} onClick={() => load('')}>편집 초기화</Button>
          <Button testId="builder-apply" disabled={busy || !!problems.length} onClick={() => {
            select('sequence', { ...draft });
            setNotice('시뮬레이션 랩 입력에 편집 중인 설정을 적용했습니다.');
          }}>시뮬레이션에 적용</Button>
        </div>
      </Card>
      {problems.length === 0 && preview(draft)}
    </div>
  );
}
