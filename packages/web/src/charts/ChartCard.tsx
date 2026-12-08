import { useState, type ReactNode } from 'react';
import type { CalcConfidenceResult } from '@oddscope/shared';
import { Basis, Card, DataTable } from '../components/ui';
import { EChart, type EOption } from './EChart';

export interface ChartTable {
  head: string[];
  rows: (string | number)[][];
  numericCols?: number[];
}

/** A chart with its data table (accessibility: identity never by colour alone; numbers always readable). */
export function ChartCard(props: {
  id: string;
  title: string;
  /** Brief code (A–J) this chart implements, shown for traceability. */
  code?: string;
  exact?: boolean;
  confidence?: CalcConfidenceResult;
  option: EOption;
  table: ChartTable;
  height?: number;
  note?: ReactNode;
  className?: string;
  headingLevel?: 'h2' | 'h3';
  keyboardTable?: boolean;
}) {
  const [showTable, setShowTable] = useState(false);
  return (
    <Card
      id={props.id}
      className={props.className}
      headingLevel={props.headingLevel}
      title={
        <span className="flex flex-wrap items-center gap-2">
          {props.code && <span className="num rounded bg-surface-3 px-1.5 text-[11px] text-muted">{props.code}</span>}
          {props.title}
        </span>
      }
      actions={
        <>
          {(props.exact !== undefined || props.confidence) && <Basis exact={props.exact} confidence={props.confidence} />}
          <button
            type="button"
            onClick={() => setShowTable(!showTable)}
            aria-pressed={showTable}
            className="min-h-8 cursor-pointer rounded border border-line-strong px-2 text-[12px] text-ink-2 hover:text-ink"
          >
            {showTable ? '그래프' : '표'}
          </button>
        </>
      }
    >
      {showTable ? (
        <DataTable caption={props.title} head={props.table.head} rows={props.table.rows} numericCols={props.table.numericCols} testId={`${props.id}-table`} focusable={props.keyboardTable} />
      ) : (
        <EChart option={props.option} height={props.height} ariaLabel={props.title} testId={`${props.id}-chart`} />
      )}
      {props.note && <div className="mt-2 text-[12px] leading-snug text-muted">{props.note}</div>}
    </Card>
  );
}
