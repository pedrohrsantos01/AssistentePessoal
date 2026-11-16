import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {Button,Card,Type} from '../../ui/primitives.tsx';
import {manyOverdue} from './domain/reschedule.ts';
// "Muitas atrasadas (> 20)" (spec/03 §2, edge case 6, Q199): one action reschedules every overdue task to today in a
// single local transaction. No success message: the list itself shows the result, and a storage failure surfaces as
// the screen error (spec/13 §3).
export function OverdueBatch({count,writable,reschedule}:{count:number;writable:boolean;reschedule:()=>void}) {
  const t=useTheme();
  if(!manyOverdue(count)) return null;
  return <Card decorated={false} style={{gap:t.space.compact,borderColor:t.status.warning}}>
    <Type size="tile" semibold tone="warning">{pt.manyOverdueTitle(count)}</Type>
    <Type size="context" tone="secondary">{pt.manyOverdueBody}</Type>
    <Button secondary label={pt.rescheduleOverdue} disabled={!writable} onPress={reschedule}/>
  </Card>;
}
