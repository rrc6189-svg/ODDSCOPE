import { SEQUENCE_DEFAULTS, validateSequenceParams, type SequenceParams } from '@oddscope/strategies';
import { liveQuery } from 'dexie';
import { useEffect, useState } from 'react';
import { db } from './db';

export interface SavedStrategy {
  id: string;
  name: string;
  params: SequenceParams;
}

const PREFIX = 'strategy.sequence.';

export function useSavedStrategies(): SavedStrategy[] {
  const [items, setItems] = useState<SavedStrategy[]>([]);
  useEffect(() => {
    const subscription = liveQuery(() => db.kv.where('key').startsWith(PREFIX).toArray()).subscribe({
      next(rows) {
        setItems(rows.flatMap(({ key, value }) => {
          const item = value as Partial<SavedStrategy> | null;
          if (!item || item.id !== key || typeof item.name !== 'string' || !item.params || validateSequenceParams(item.params).length) return [];
          return [{ id: key, name: item.name, params: item.params }];
        }));
      },
      error() { setItems([]); },
    });
    return () => subscription.unsubscribe();
  }, []);
  return items;
}

export async function saveStrategy(name: string, params: SequenceParams, id?: string): Promise<string> {
  const problems = validateSequenceParams(params);
  if (!name.trim() || problems.length) throw new Error('이름과 단계별 입력을 확인해 주세요.');
  const key = id ?? PREFIX + crypto.randomUUID();
  await db.kv.put({ key, value: { id: key, name: name.trim(), params } satisfies SavedStrategy });
  return key;
}

export function deleteStrategy(id: string): Promise<void> {
  return db.kv.delete(id);
}

export function freshSequence(): SequenceParams {
  return { ...SEQUENCE_DEFAULTS, units: [1], moves: [{ win: 'complete', loss: 'complete' }], onComplete: 'stop' };
}
