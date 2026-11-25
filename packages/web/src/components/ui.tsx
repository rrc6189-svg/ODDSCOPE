import { useId, useState, type ReactNode } from 'react';
import { GLOSSARY } from '@oddscope/content';

export function Card(props: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; id?: string; dense?: boolean }) {
  return (
    <section
      id={props.id}
      aria-labelledby={props.id && props.title ? `${props.id}-h` : undefined}
      className={`min-w-0 rounded-lg border border-line bg-surface ${props.dense ? 'p-3' : 'p-4'} ${props.className ?? ''}`}
    >
      {(props.title || props.actions) && (
        <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {props.title && (
            <h2 id={props.id ? `${props.id}-h` : undefined} className="text-[15px] font-semibold text-ink">
              {props.title}
            </h2>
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
        <h1 className="text-xl font-semibold tracking-tight text-ink sm:text-2xl">{props.title}</h1>
        {props.lead && <p className="mt-1 max-w-3xl text-sm text-muted">{props.lead}</p>}
      </div>
      {props.actions && <div className="flex flex-wrap gap-2">{props.actions}</div>}
    </header>
  );
}

/** Exact vs estimate label — every number on screen carries one. */
export function Basis(props: { exact: boolean; title?: string }) {
  return props.exact ? (
    <span title={props.title ?? '정확 계산(동적 계획법·조합 열거) 결과'} className="inline-flex items-center gap-1 rounded border border-teal/50 px-1.5 py-px text-[11px] font-medium text-teal">
      <svg aria-hidden width="10" height="10" viewBox="0 0 10 10"><path d="M1.5 5.2 4 7.5 8.5 2.5" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
      정확값
    </span>
  ) : (
    <span title={props.title ?? '몬테카를로 추정값 (신뢰구간 참고)'} className="inline-flex items-center gap-1 rounded border border-amber/50 px-1.5 py-px text-[11px] font-medium text-amber">
      <svg aria-hidden width="10" height="10" viewBox="0 0 10 10"><path d="M1 5h8" stroke="currentColor" strokeWidth="1.6" strokeDasharray="2 1.5" /></svg>
      추정값
    </span>
  );
}

export function Stat(props: { label: ReactNode; value: ReactNode; sub?: ReactNode; tone?: 'neutral' | 'caution' | 'good'; basis?: boolean; testId?: string; text?: boolean }) {
  const tone = props.tone === 'caution' ? 'text-amber' : props.tone === 'good' ? 'text-teal' : 'text-ink';
  return (
    <div className="min-w-0 rounded-md border border-line bg-surface-2 px-3 py-2.5" data-testid={props.testId}>
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[12px] leading-tight text-muted">
        <span className="min-w-0">{props.label}</span>
        {props.basis !== undefined && <Basis exact={props.basis} />}
      </div>
      <div className={`${props.text ? 'text-base sm:text-lg' : 'num text-lg sm:text-xl'} mt-1 font-semibold leading-tight ${tone}`}>{props.value}</div>
      {props.sub && <div className="mt-0.5 text-[12px] leading-snug text-muted">{props.sub}</div>}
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
      className={`inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-md px-3.5 text-sm font-medium transition-colors duration-150 disabled:cursor-not-allowed ${cls} ${props.className ?? ''}`}
    >
      {props.children}
    </button>
  );
}

export function Field(props: { label: ReactNode; help?: ReactNode; error?: string; children: (id: string) => ReactNode; className?: string }) {
  const id = useId();
  return (
    <div className={`min-w-0 ${props.className ?? ''}`}>
      <label htmlFor={id} className="mb-1 block text-[13px] font-medium text-ink-2">
        {props.label}
      </label>
      {props.children(id)}
      {props.help && <p className="mt-1 text-[12px] leading-snug text-muted">{props.help}</p>}
      {props.error && (
        <p role="alert" className="mt-1 text-[12px] text-critical">
          {props.error}
        </p>
      )}
    </div>
  );
}

const inputCls =
  'num h-10 w-full rounded-md border border-line-strong bg-bg px-3 text-[14px] text-ink placeholder:text-muted/70 focus:border-teal focus:outline-none';

export function NumberInput(props: { id: string; value: number | null; onChange: (v: number | null) => void; min?: number; max?: number; step?: number; nullable?: boolean; placeholder?: string; testId?: string; suffix?: string }) {
  const [text, setText] = useState<string | null>(null);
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
        onChange={(e) => {
          setText(e.target.value);
          const raw = e.target.value.trim();
          if (raw === '') {
            if (props.nullable) props.onChange(null);
            return;
          }
          const v = Number(raw);
          if (Number.isFinite(v)) props.onChange(v);
        }}
        onBlur={() => setText(null)}
      />
      {props.suffix && <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-[12px] text-muted">{props.suffix}</span>}
    </div>
  );
}

export function Select<T extends string>(props: { id: string; value: T; onChange: (v: T) => void; options: { value: T; label: string; group?: string }[]; testId?: string }) {
  const groups = [...new Set(props.options.map((o) => o.group ?? ''))];
  return (
    <select id={props.id} value={props.value} data-testid={props.testId} onChange={(e) => props.onChange(e.target.value as T)} className={`${inputCls.replace('num ', '')} cursor-pointer pr-8`}>
      {groups.map((g) =>
        g ? (
          <optgroup key={g} label={g}>
            {props.options
              .filter((o) => o.group === g)
              .map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
          </optgroup>
        ) : (
          props.options
            .filter((o) => !o.group)
            .map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))
        ),
      )}
    </select>
  );
}

export function Segmented<T extends string>(props: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; testId?: string }) {
  return (
    <div role="radiogroup" aria-label={props.label} className="inline-flex rounded-md border border-line-strong p-0.5" data-testid={props.testId}>
      {props.options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={props.value === o.value}
          onClick={() => props.onChange(o.value)}
          className={`min-h-9 cursor-pointer rounded px-3 text-[13px] font-medium transition-colors ${props.value === o.value ? 'bg-surface-3 text-teal' : 'text-ink-2 hover:text-ink'}`}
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
        className="ml-1 inline-flex h-4 w-4 cursor-help items-center justify-center rounded-full border border-muted/60 align-[1px] text-[10px] text-muted hover:border-teal hover:text-teal"
      >
        ?
      </button>
      {open && (
        <span id={did} role="note" className="absolute top-6 left-0 z-30 block w-64 rounded-md border border-line-strong bg-surface-3 p-2.5 text-left text-[12px] leading-snug font-normal text-ink shadow-lg">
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
    <div role={caution ? 'alert' : 'note'} className={`rounded-md border px-3 py-2 text-[13px] leading-snug ${caution ? 'border-amber/50 bg-amber/5 text-ink' : 'border-line bg-surface-2 text-ink-2'}`}>
      {props.title && <strong className={`mb-0.5 block ${caution ? 'text-amber' : 'text-ink'}`}>{props.title}</strong>}
      {props.children}
    </div>
  );
}

export function ProgressBar(props: { value: number; max: number; label: string }) {
  const p = props.max > 0 ? Math.min(1, props.value / props.max) : 0;
  return (
    <div>
      <div role="progressbar" aria-label={props.label} aria-valuemin={0} aria-valuemax={props.max} aria-valuenow={props.value} className="h-2 overflow-hidden rounded-full bg-surface-3">
        <div className="h-full rounded-full bg-teal transition-[width] duration-200" style={{ width: `${(p * 100).toFixed(1)}%` }} />
      </div>
    </div>
  );
}

export function DataTable(props: { caption: string; head: ReactNode[]; rows: ReactNode[][]; numericCols?: number[]; testId?: string }) {
  return (
    <div className="max-w-full overflow-x-auto rounded-md border border-line" data-testid={props.testId}>
      <table className="w-full border-collapse text-[13px]">
        <caption className="sr-only">{props.caption}</caption>
        <thead className="bg-surface-2 text-muted">
          <tr>
            {props.head.map((h, i) => (
              <th key={i} scope="col" className={`px-2.5 py-2 font-medium whitespace-nowrap ${props.numericCols?.includes(i) ? 'text-right' : 'text-left'}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {props.rows.map((r, i) => (
            <tr key={i} className="border-t border-line">
              {r.map((c, j) => (
                <td key={j} className={`px-2.5 py-1.5 align-top ${props.numericCols?.includes(j) ? 'num text-right whitespace-nowrap' : ''}`}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
