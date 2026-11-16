import {View} from 'react-native';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {Input,Touch,Type} from '../../ui/primitives.tsx';
import {formatCivilDate} from './domain/deadline.ts';
import {WEEKDAYS,type RecurrenceEnd,type RecurrenceForm,type RecurrenceKind} from './domain/series.ts';
// Recurrence editor of the edit screen (REQ-TAR-005, Q208): Diária / Semanal (dias) / Mensal (dia), interval and end
// (nunca, após N, até data). The anchor is the deadline date, or today without one (Q105), and is edited there.

const KINDS:readonly RecurrenceKind[]=['none','daily','weekly','monthly'];
const ENDS:readonly RecurrenceEnd[]=['never','count','until'];

/** A selectable option with a touch target of at least 44 pt; radio for exclusive choices, checkbox for weekdays. */
export function Choice({label,display,selected,disabled,onPress,role='radio'}:{label:string;display:string;selected:boolean;disabled:boolean;onPress:()=>void;role?:'radio'|'checkbox'}) {
 const t=useTheme();
 return <Touch accessibilityRole={role} accessibilityLabel={label} accessibilityState={{checked:selected,disabled}} disabled={disabled} onPress={onPress}
  style={{flexGrow:1,minHeight:t.metrics.touch,paddingHorizontal:t.space.medium,paddingVertical:t.space.small,borderRadius:t.radius.inner,borderWidth:t.metrics.controlBorder,
   borderColor:selected?t.accent.text:t.border.interactive,backgroundColor:selected?t.bg.welcomeAccentSoft:t.bg.transparent,alignItems:'center',justifyContent:'center'}}>
  <Type size="label">{display}</Type>
 </Touch>;
}

export function RecurrenceEditor({form,anchor,anchored,writable,change}:{form:RecurrenceForm;anchor:string;anchored:boolean;writable:boolean;change:(form:RecurrenceForm)=>void}) {
 const t=useTheme(),set=<K extends keyof RecurrenceForm>(key:K,value:RecurrenceForm[K])=>change({...form,[key]:value});
 const row={flexDirection:'row',flexWrap:'wrap',gap:t.space.small} as const;
 return <View style={{gap:t.space.small}}>
  <Type size="label" semibold header>{pt.recurrence}</Type>
  <View style={row}>{KINDS.map(kind=><Choice key={kind} label={pt.recurrenceKinds[kind]} display={pt.recurrenceKinds[kind]} selected={form.kind===kind} disabled={!writable} onPress={()=>set('kind',kind)}/>)}</View>
  {form.kind!=='none'&&<>
   <Type size="status" tone="secondary">{anchored?pt.recurrenceAnchor(formatCivilDate(anchor)):pt.recurrenceAnchorToday}</Type>
   <Input label={pt.recurrenceInterval(form.kind)} value={form.interval} onChangeText={value=>set('interval',value)} editable={writable} keyboardType="number-pad"/>
   {form.kind==='weekly'&&<>
    <Type size="label" semibold>{pt.recurrenceDays}</Type>
    <View style={row}>{WEEKDAYS.map(day=><Choice key={day} role="checkbox" label={pt.weekdayNames[day]} display={pt.weekdayShort[day]} selected={form.byDay.includes(day)} disabled={!writable}
     onPress={()=>set('byDay',form.byDay.includes(day)?form.byDay.filter(item=>item!==day):[...form.byDay,day])}/>)}</View>
    <Type size="status" tone="secondary">{pt.recurrenceDaysHint}</Type>
   </>}
   {form.kind==='monthly'&&<>
    <Input label={pt.recurrenceMonthDay} value={form.monthDay} onChangeText={value=>set('monthDay',value)} editable={writable} keyboardType="number-pad"/>
    <Type size="status" tone="secondary">{pt.recurrenceMonthDayHint}</Type>
   </>}
   <Type size="label" semibold>{pt.recurrenceEnd}</Type>
   <View style={row}>{ENDS.map(end=><Choice key={end} label={pt.recurrenceEnds[end]} display={pt.recurrenceEnds[end]} selected={form.end===end} disabled={!writable} onPress={()=>set('end',end)}/>)}</View>
   {form.end==='count'&&<Input label={pt.recurrenceCount} value={form.count} onChangeText={value=>set('count',value)} editable={writable} keyboardType="number-pad"/>}
   {form.end==='until'&&<Input label={pt.recurrenceUntil} placeholder={pt.deadlinePlaceholder} value={form.until} onChangeText={value=>set('until',value)} editable={writable} keyboardType="numbers-and-punctuation"/>}
  </>}
 </View>;
}
