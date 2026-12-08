import { createContext, useContext, useEffect, useId, useState, type KeyboardEvent, type ReactNode } from 'react';
import { GLOSSARY } from '@oddscope/content';
import { CALC_CONFIDENCE_LABELS, calcConfidence, type CalcConfidenceResult } from '@oddscope/shared';

export function Card(props: {
  title?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
  dense?: boolean;
  headingLevel?: 'h2' | 'h3';
}) {
  const Heading = props.headingLevel ?? 'h2';
  return (
    <section
      id={props.id}
      aria-labelledby={props.id && props.title ? `${props.id}-h` : undefined}
      className={`min-w-0 rounded-xl border border-line bg-surface ${props.dense ? 'p-3 sm:p-4' : 'p-4 sm:p-5'} ${props.className ?? ''}`}
    >
      {(props.title || props.actions) && (
        <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {props.title && (
            <Heading
              id={props.id ? `${props.id}-h` : undefined}
              className="text-[17px] leading-snug font-semibold text-ink"
            >
              {props.title}
            </Heading>
          )}
          {props.actions && <div className="flex flex-wrap items-center gap-2">{props.actions}</div>}
        </header>
      )}
      {props.children}
    </section>
  );
}

export function PageHeader(props: { title: string; lead?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-[22px] font-semibold tracking-tight text-ink sm:text-[28px]">{props.title}</h1>
        {props.lead && (
          <p className="mt-1.5 max-w-3xl text-[15px] leading-relaxed text-ink-2">{props.lead}</p>
        )}
      </div>
      {props.actions && <div className="flex flex-wrap gap-2">{props.actions}</div>}
    </header>
  );
}

const BASIS_SYMBOL = { EXACT: '✓', ESTIMATED: '≈', PARTIAL: '◐', UNVERIFIED: '?', UNAVAILABLE: '—' };

/** A boolean basis is used for experiments with known input probabilities. */
export function Basis(props: { exact?: boolean; confidence?: CalcConfidenceResult; title?: string }) {
  const { level, reasons, method, methodLabel, dataLabel } = props.confidence ?? calcConfidence({
    data: 'exact-computed', method: props.exact ? 'exact' : 'monte-carlo',
  });
  const tone = level === 'EXACT' ? 'border-teal/50 text-teal'
    : level === 'UNAVAILABLE' ? 'border-line-strong text-muted' : 'border-amber/50 text-amber';
  return (
    <span
      title={props.title ?? [`계산 방법: ${methodLabel.ko}`, `자료: ${dataLabel.ko}`, ...reasons.map((r) => r.ko)].join('\n')}
      data-confidence={level}
      data-method={method}
      className={`inline-flex items-center gap-1 rounded border px-1.5 py-px text-[12px] font-medium whitespace-nowrap ${tone}`}
    >
      <span aria-hidden="true">{BASIS_SYMBOL[level]}</span>
      {method === 'mixed' ? `혼합 계산 · ${CALC_CONFIDENCE_LABELS[level].ko}` : CALC_CONFIDENCE_LABELS[level].ko}
    </span>
  );
}

export function BasisDetails({ confidence }: { confidence: CalcConfidenceResult }) {
  return (
    <span className="block text-[12px] leading-snug text-muted" data-testid="calculation-basis">
      <span className="block">계산 방법: {confidence.methodLabel.ko}</span>
      <span className="block">자료: {confidence.dataLabel.ko}{confidence.reasons.length > 1 && ` · ${confidence.reasons.slice(1).map((r) => r.ko).join(' · ')}`}</span>
    </span>
  );
}

export function Stat(props: {
  label: ReactNode;
  value: ReactNode;
  sub?: ReactNode;
  tone?: 'neutral' | 'caution' | 'good';
  basis?: boolean | CalcConfidenceResult;
  testId?: string;
  text?: boolean;
}) {
  const tone = props.tone === 'caution' ? 'text-amber' : props.tone === 'good' ? 'text-teal' : 'text-ink';
  return (
    <div
      className="min-w-0 rounded-lg border border-line bg-surface-2 px-3.5 py-3"
      data-testid={props.testId}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[13px] leading-tight text-ink-2">
        <span className="min-w-0">{props.label}</span>
        {props.basis !== undefined && (typeof props.basis === 'boolean'
          ? <Basis exact={props.basis} />
          : <Basis confidence={props.basis} />)}
      </div>
      <div
        className={`${props.text ? 'text-[17px] sm:text-lg' : 'num text-xl sm:text-2xl'} mt-1.5 font-semibold leading-tight ${tone}`}
      >
        {props.value}
      </div>
      {props.sub && <div className="mt-1 text-[13px] leading-snug text-muted">{props.sub}</div>}
    </div>
  );
}

export function Button(props: {
  children: ReactNode;
  onClick?: () => void;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  disabled?: boolean;
  type?: 'button' | 'submit';
  testId?: string;
  ariaLabel?: string;
  className?: string;
}) {
  const v = props.variant ?? 'secondary';
  const cls =
    v === 'primary'
      ? 'bg-teal text-bg hover:bg-[#5ee3d2] disabled:bg-surface-3 disabled:text-muted'
      : v === 'danger'
        ? 'border border-critical/60 text-critical hover:bg-critical/10'
        : v === 'ghost'
          ? 'text-ink-2 hover:bg-surface-2'
          : 'border border-line-strong text-ink hover:bg-surface-2';
  return (
    <button
      type={props.type ?? 'button'}
      onClick={props.onClick}
      disabled={props.disabled}
      data-testid={props.testId}
      aria-label={props.ariaLabel}
      className={`inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg px-4 text-[15px] font-medium transition-colors duration-150 disabled:cursor-not-allowed ${cls} ${props.className ?? ''}`}
    >
      {props.children}
    </button>
  );
}

export function Field(props: {
  label: ReactNode;
  help?: ReactNode;
  error?: string;
  children: (id: string) => ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <div className={`min-w-0 ${props.className ?? ''}`}>
      <label htmlFor={id} className="mb-1.5 block text-[14px] font-medium text-ink-2">
        {props.label}
      </label>
      {props.children(id)}
      {props.help && <p className="mt-1 text-[13px] leading-snug text-muted">{props.help}</p>}
      {props.error && (
        <p role="alert" className="mt-1 text-[13px] text-critical">
          {props.error}
        </p>
      )}
    </div>
  );
}

const inputCls =
  'num h-11 w-full rounded-lg border border-line-strong bg-bg px-3 text-[16px] text-ink placeholder:text-muted/70 focus:border-teal focus:outline-none';

export const InputDraftContext = createContext<((id: string, error: string | null) => void) | null>(null);

export function useInputDraftError(id: string, error: string | null): void {
  const report = useContext(InputDraftContext);
  useEffect(() => {
    report?.(id, error);
    return () => report?.(id, null);
  }, [report, id, error]);
}

export function NumberInput(props: {
  id: string;
  value: number | null;
  onChange: (v: number | null) => void;
  min?: number;
  max?: number;
  step?: number;
  nullable?: boolean;
  placeholder?: string;
  testId?: string;
  suffix?: string;
}) {
  const [text, setText] = useState<string | null>(null);
  const report = useContext(InputDraftContext);
  const [error, setError] = useState<string | null>(null);
  useInputDraftError(props.id, error);
  const shown = text ?? (props.value === null ? '' : String(props.value));
  return (
    <div className="relative">
      <input
        id={props.id}
        type="number"
        inputMode="numeric"
        className={`${inputCls} ${props.suffix ? 'pr-10' : ''}`}
        value={shown}
        min={props.min}
        max={props.max}
        step={props.step ?? 1}
        placeholder={props.placeholder ?? (props.nullable ? '없음' : undefined)}
        data-testid={props.testId}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${props.id}-draft-error` : undefined}
        onChange={(e) => {
          const field = e.currentTarget;
          setText(field.value);
          const raw = field.value.trim();
          if (report) {
            // Spinner steps are relative to the HTML minimum. The engine validates chip multiples and integer fields.
            const { badInput, rangeOverflow, rangeUnderflow } = field.validity;
            const invalid = badInput || rangeOverflow || rangeUnderflow || (!props.nullable && raw === '');
            setError(invalid ? '입력 범위와 숫자 형식을 확인해 주세요.' : null);
            if (invalid) return;
          }
          if (raw === '') {
            if (props.nullable) props.onChange(null);
            return;
          }
          const v = Number(raw);
          if (Number.isFinite(v)) props.onChange(v);
        }}
        onBlur={() => { if (!error) setText(null); }}
      />
      {error && <p id={`${props.id}-draft-error`} role="alert" className="mt-1 text-[13px] text-critical">{error}</p>}
      {props.suffix && (
        <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-[13px] text-muted">
          {props.suffix}
        </span>
      )}
    </div>
  );
}

export function Select<T extends string>(props: {
  id: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; group?: string; disabled?: boolean }[];
  testId?: string;
  disabled?: boolean;
}) {
  const groups = [...new Set(props.options.map((o) => o.group ?? ''))];
  return (
    <select
      id={props.id}
      value={props.value}
      disabled={props.disabled}
      data-testid={props.testId}
      onChange={(e) => props.onChange(e.target.value as T)}
      className={`${inputCls.replace('num ', '')} cursor-pointer pr-8`}
    >
      {groups.map((g) =>
        g ? (
          <optgroup key={g} label={g}>
            {props.options
              .filter((o) => o.group === g)
              .map((o) => (
                <option key={o.value} value={o.value} disabled={o.disabled}>
                  {o.label}
                </option>
              ))}
          </optgroup>
        ) : (
          props.options
            .filter((o) => !o.group)
            .map((o) => (
              <option key={o.value} value={o.value} disabled={o.disabled}>
                {o.label}
              </option>
            ))
        ),
      )}
    </select>
  );
}

export function Segmented<T extends string>(props: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  testId?: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={props.label}
      className="inline-flex rounded-lg border border-line-strong p-0.5"
      data-testid={props.testId}
    >
      {props.options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={props.value === o.value}
          onClick={() => props.onChange(o.value)}
          className={`min-h-10 cursor-pointer rounded-md px-3 text-[14px] font-medium transition-colors ${props.value === o.value ? 'bg-surface-3 text-teal' : 'text-ink-2 hover:text-ink'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Inline glossary help: a term with a disclosure explaining it. */
export function Term(props: { id: string; children?: ReactNode }) {
  const term = GLOSSARY.find((g) => g.id === props.id);
  const [open, setOpen] = useState(false);
  const did = useId();
  if (!term) return <>{props.children}</>;
  return (
    <span className="relative inline">
      <span>{props.children ?? term.term}</span>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={did}
        aria-label={`${term.term} 설명`}
        onClick={() => setOpen(!open)}
        className="hit-area relative ml-1 inline-flex h-5 w-5 cursor-help items-center justify-center rounded-full border border-muted/60 align-[1px] text-[11px] text-muted hover:border-teal hover:text-teal"
      >
        ?
      </button>
      {open && (
        <span
          id={did}
          role="note"
          className="absolute top-7 left-0 z-30 block w-64 max-w-[80vw] rounded-lg border border-line-strong bg-surface-3 p-3 text-left text-[13px] leading-snug font-normal text-ink shadow-lg"
        >
          <strong className="block text-teal">{term.term}</strong>
          {term.definition}
        </span>
      )}
    </span>
  );
}

export function Notice(props: { tone?: 'info' | 'caution'; children: ReactNode; title?: string }) {
  const caution = props.tone === 'caution';
  return (
    <div
      role={caution ? 'alert' : 'note'}
      className={`rounded-lg border px-3.5 py-2.5 text-[14px] leading-relaxed ${caution ? 'border-amber/50 bg-amber/5 text-ink' : 'border-line bg-surface-2 text-ink-2'}`}
    >
      {props.title && (
        <strong className={`mb-0.5 block ${caution ? 'text-amber' : 'text-ink'}`}>{props.title}</strong>
      )}
      {props.children}
    </div>
  );
}

export function ProgressBar(props: { value: number; max: number; label: string }) {
  const p = props.max > 0 ? Math.min(1, props.value / props.max) : 0;
  return (
    <div>
      <div
        role="progressbar"
        aria-label={props.label}
        aria-valuemin={0}
        aria-valuemax={props.max}
        aria-valuenow={props.value}
        className="h-2 overflow-hidden rounded-full bg-surface-3"
      >
        <div
          className="h-full rounded-full bg-teal transition-[width] duration-200"
          style={{ width: `${(p * 100).toFixed(1)}%` }}
        />
      </div>
    </div>
  );
}

export function DataTable(props: {
  caption: string;
  head: ReactNode[];
  rows: ReactNode[][];
  numericCols?: number[];
  testId?: string;
  focusable?: boolean;
  horizontal?: boolean;
}) {
  const hintId = useId();
  return (
    <>
    {props.horizontal && <p id={hintId} className="mb-1 text-xs text-muted sm:hidden">↔ 표를 좌우로 스크롤할 수 있습니다.</p>}
    <div
      className="max-w-full overflow-x-auto rounded-lg border border-line"
      data-testid={props.testId}
      {...((props.focusable || props.horizontal) && { tabIndex: 0, role: 'region', 'aria-label': props.caption })}
      aria-describedby={props.horizontal ? hintId : undefined}
    >
      <table className={`w-full border-collapse text-[14px] ${props.horizontal ? 'whitespace-nowrap' : ''}`}>
        <caption className="sr-only">{props.caption}</caption>
        <thead className="bg-surface-2 text-muted">
          <tr>
            {props.head.map((h, i) => (
              <th
                key={i}
                scope="col"
                className={`px-3 py-2.5 font-medium whitespace-nowrap ${props.numericCols?.includes(i) ? 'text-right' : 'text-left'}`}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {props.rows.map((r, i) => (
            <tr key={i} className="border-t border-line">
              {r.map((c, j) => (
                <td
                  key={j}
                  className={`px-3 py-2 align-top ${props.numericCols?.includes(j) ? 'num text-right whitespace-nowrap' : ''}`}
                >
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  );
}

/** Progressive disclosure: native <details> (keyboard and screen-reader friendly without extra script). */
export function Disclosure(props: {
  title: ReactNode;
  summary?: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  testId?: string;
  id?: string;
}) {
  return (
    <details
      className="disclosure rounded-xl border border-line bg-surface"
      open={props.defaultOpen}
      data-testid={props.testId}
      id={props.id}
    >
      <summary className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl px-4 py-2 select-none hover:bg-surface-2 sm:px-5">
        <svg aria-hidden className="chev shrink-0 text-teal" width="14" height="14" viewBox="0 0 14 14">
          <path
            d="M5 2.5 9.5 7 5 11.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <span className="min-w-0 flex-1">
          <span className="block text-[16px] font-semibold text-ink">{props.title}</span>
          {props.summary && (
            <span className="block text-[13px] leading-snug text-muted">{props.summary}</span>
          )}
        </span>
      </summary>
      <div className="border-t border-line px-4 py-4 sm:px-5">{props.children}</div>
    </details>
  );
}

/** Accessible tabs (roving focus with arrow keys, Home/End). */
export function Tabs<T extends string>(props: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  tabs: readonly (readonly [T, string])[];
  idPrefix: string;
  className?: string;
}) {
  const keys = props.tabs.map(([k]) => k);
  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const i = keys.indexOf(props.value);
    let n = -1;
    if (e.key === 'ArrowRight') n = (i + 1) % keys.length;
    else if (e.key === 'ArrowLeft') n = (i - 1 + keys.length) % keys.length;
    else if (e.key === 'Home') n = 0;
    else if (e.key === 'End') n = keys.length - 1;
    if (n < 0) return;
    e.preventDefault();
    props.onChange(keys[n]!);
    document.getElementById(`${props.idPrefix}-tab-${keys[n]}`)?.focus();
  };
  return (
    <div
      role="tablist"
      aria-label={props.label}
      className={`mb-4 flex gap-1 overflow-x-auto border-b border-line ${props.className ?? ''}`}
    >
      {props.tabs.map(([k, l]) => (
        <button
          key={k}
          id={`${props.idPrefix}-tab-${k}`}
          role="tab"
          type="button"
          aria-selected={props.value === k}
          aria-controls={`${props.idPrefix}-panel`}
          tabIndex={props.value === k ? 0 : -1}
          data-testid={`tab-${k}`}
          onKeyDown={onKey}
          onClick={() => props.onChange(k)}
          className={`-mb-px min-h-11 shrink-0 cursor-pointer border-b-2 px-3.5 text-[15px] whitespace-nowrap ${props.value === k ? 'border-teal font-medium text-teal' : 'border-transparent text-ink-2 hover:text-ink'}`}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

export function TabPanel(props: { idPrefix: string; value: string; children: ReactNode }) {
  return (
    <div
      role="tabpanel"
      id={`${props.idPrefix}-panel`}
      aria-labelledby={`${props.idPrefix}-tab-${props.value}`}
      className="outline-none"
    >
      {props.children}
    </div>
  );
}

export type RegistryStatusValue =
  'VERIFIED' | 'PARTIALLY_VERIFIED' | 'SOURCE_CONFLICT' | 'INSUFFICIENT_DATA' | 'NOT_IMPLEMENTED';

/** Verification-status badge for the game rule registry: text + mark, never colour alone. */
export function StatusBadge(props: { status: RegistryStatusValue }) {
  const map = {
    VERIFIED: ['검증됨', 'border-teal/60 text-teal', '●'],
    PARTIALLY_VERIFIED: ['부분 검증', 'border-teal/40 text-ink-2', '◐'],
    SOURCE_CONFLICT: ['출처 불일치', 'border-amber/60 text-amber', '▲'],
    INSUFFICIENT_DATA: ['데이터 부족', 'border-line-strong text-muted', '○'],
    NOT_IMPLEMENTED: ['미구현', 'border-line-strong text-muted', '–'],
  } as const;
  const [label, cls, mark] = map[props.status];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded border px-1.5 py-px text-[12px] whitespace-nowrap ${cls}`}
      title={props.status}
      data-status={props.status}
    >
      <span aria-hidden>{mark}</span>
      {label}
    </span>
  );
}
