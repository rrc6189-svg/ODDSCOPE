import { useState, type ReactNode } from 'react';
import type { CalcConfidenceResult } from '@oddscope/shared';
import { CHART_GUIDES, PHASE4_TEXT } from '@oddscope/content';
import { Basis, BasisDetails, Card, DataTable, Disclosure } from '../components/ui';
import { useSettings } from '../state/settings';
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
  horizontalTable?: boolean;
}) {
  const [showTable, setShowTable] = useState(false);
  const beginner = useSettings((s) => s.mode === 'beginner');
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
        <DataTable caption={props.title} head={props.table.head} rows={props.table.rows} numericCols={props.table.numericCols} testId={`${props.id}-table`} focusable={props.keyboardTable} horizontal={props.horizontalTable} />
      ) : (
        <EChart option={props.option} height={props.height} ariaLabel={props.title} testId={`${props.id}-chart`} />
      )}
      {props.note && <div className="mt-2 text-[12px] leading-snug text-muted">{props.note}</div>}
      {props.confidence && <div className="mt-2"><BasisDetails confidence={props.confidence} /></div>}
      {beginner && (
        <div className="mt-2">
          <Disclosure title={PHASE4_TEXT.chartGuide} testId={`${props.id}-guide`}>
            <p className="text-sm text-ink-2">
              {CHART_GUIDES[props.id] ?? `${PHASE4_TEXT.chartAxes} ${props.table.head.join(' · ')}. ${PHASE4_TEXT.chartInterpretation}`}
            </p>
            <p className="mt-1 text-sm text-muted">{PHASE4_TEXT.chartTableGuide}</p>
          </Disclosure>
        </div>
      )}
    </Card>
  );
}
