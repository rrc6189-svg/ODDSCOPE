import { BLACKJACK_ASSUMED_S17, type BlackjackRules } from '@oddscope/games';
import { PHASE4_TEXT } from '@oddscope/content';
import { Disclosure, Field, Select } from './ui';

const BINARY_OPTIONS = [{ value: 'yes', label: '허용' }, { value: 'no', label: '불가' }];
const values = (options: Record<string, string>) => Object.entries(options).map(([value, label]) => ({ value, label }));

export function BlackjackRuleFields({ rules = BLACKJACK_ASSUMED_S17, onChange }: {
  rules?: BlackjackRules;
  onChange: (rules: BlackjackRules) => void;
}) {
  return (
    <Disclosure title="블랙잭 가정 규칙" summary={PHASE4_TEXT.blackjack} testId="blackjack-rules">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="딜러 소프트 17">
          {(id) => <Select id={id} testId="blackjack-soft17" value={rules.dealerHitsSoft17 ? 'h17' : 's17'} options={values({ s17: '스탠드 (S17)', h17: '히트 (H17)' })} onChange={(v) => onChange({ ...rules, dealerHitsSoft17: v === 'h17' })} />}
        </Field>
        <Field label="내추럴 블랙잭 지급 배당">
          {(id) => <Select id={id} value={rules.blackjackPays.join(':')} options={values({ '3:2': '3:2', '6:5': '6:5' })} onChange={(v) => onChange({ ...rules, blackjackPays: v === '3:2' ? [3, 2] : [6, 5] })} />}
        </Field>
        <Field label="첫 두 장 더블">
          {(id) => <Select id={id} value={rules.doubleOn} options={values({ any2: '모든 첫 두 장', '9-11': '합계 9~11', '10-11': '합계 10~11' })} onChange={(v) => onChange({ ...rules, doubleOn: v as BlackjackRules['doubleOn'] })} />}
        </Field>
        <Field label="스플릿 후 더블">
          {(id) => <Select id={id} value={rules.doubleAfterSplit ? 'yes' : 'no'} options={BINARY_OPTIONS} onChange={(v) => onChange({ ...rules, doubleAfterSplit: v === 'yes' })} />}
        </Field>
        <Field label="서렌더">
          {(id) => <Select id={id} value={rules.surrender} options={values({ none: '없음', late: '레이트' })} onChange={(v) => onChange({ ...rules, surrender: v === 'late' ? 'late' : 'none' })} />}
        </Field>
        <Field label="딜러 블랙잭 확인">
          {(id) => <Select id={id} value={rules.dealerPeek ? 'peek' : 'enhc'} options={values({ peek: '행동 전에 확인 (Peek)', enhc: '홀 카드 없음 (ENHC)' })} onChange={(v) => onChange({ ...rules, dealerPeek: v === 'peek' })} />}
        </Field>
      </div>
      <p className="mt-2 text-sm text-muted">{PHASE4_TEXT.blackjackExposure}</p>
    </Disclosure>
  );
}
