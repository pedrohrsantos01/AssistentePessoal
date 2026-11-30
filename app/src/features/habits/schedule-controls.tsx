import {View} from 'react-native';
import type {DecoratedHabit} from '../../core/db/account-store.ts';
import type {HabitSchedule} from '../../core/sync/protocol.ts';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {Touch,Type} from '../../ui/primitives.tsx';
import {DAILY_HABIT,validHabitSchedule} from './domain/schedule.ts';

const weekdayKeys=['MO','TU','WE','TH','FR','SA','SU'] as const;

export function habitScheduleLabel(schedule:HabitSchedule) {
 return schedule.scheduleKind==='daily'?pt.habitScheduleDaily:weekdayKeys
  .filter((_,index)=>schedule.weekdays.includes(index+1)).map(key=>pt.weekdayShort[key]).join(' · ');
}

export function habitScheduleNotices(habit:DecoratedHabit) {
 const {scheduleProposal,nextSchedule}=habit;
 return [
  ...(scheduleProposal?[pt.habitSchedulePending(habitScheduleLabel(scheduleProposal.schedule),scheduleProposal.replaceable)]:[]),
  ...(nextSchedule?[pt.habitScheduleScheduled(habitScheduleLabel(nextSchedule.schedule),nextSchedule.effectiveDayKey)]:[]),
 ];
}

export function HabitScheduleFields({schedule,writable,onChange,editing=false}:{schedule:HabitSchedule;writable:boolean;
 onChange:(schedule:HabitSchedule)=>void;editing?:boolean}) {
 const t=useTheme(),fixed=schedule.scheduleKind==='weekdays';
 const choice=(selected:boolean)=>({
  minHeight:t.metrics.touch,minWidth:t.metrics.touch,paddingHorizontal:t.space.medium,paddingVertical:t.space.small,
  borderRadius:t.metrics.pillRadius,borderWidth:t.metrics.controlBorder,borderColor:selected?t.accent.text:t.border.interactive,
  backgroundColor:selected?t.bg.welcomeAccentSoft:t.bg.transparent,justifyContent:'center' as const,alignItems:'center' as const,
 });
 return <View style={{gap:t.space.small}}>
  <Type size="label" semibold header>{pt.habitSchedule}</Type>
  <View style={{flexDirection:'row',flexWrap:'wrap',gap:t.space.small}}>
   <Touch accessibilityRole="radio" accessibilityLabel={pt.habitScheduleDaily} accessibilityState={{checked:!fixed,disabled:!writable}}
    disabled={!writable} onPress={()=>onChange(DAILY_HABIT)} style={choice(!fixed)}><Type size="label">{pt.habitScheduleDaily}</Type></Touch>
   <Touch accessibilityRole="radio" accessibilityLabel={pt.habitScheduleWeekdays} accessibilityState={{checked:fixed,disabled:!writable}}
    disabled={!writable} onPress={()=>{if(!fixed) onChange({scheduleKind:'weekdays',weekdays:[]});}}
    style={choice(fixed)}><Type size="label">{pt.habitScheduleWeekdays}</Type></Touch>
  </View>
  {fixed&&<View style={{gap:t.space.small}}>
   <Type size="status" tone="secondary">{pt.recurrenceDays}</Type>
   <View style={{flexDirection:'row',flexWrap:'wrap',gap:t.space.small}}>
    {weekdayKeys.map((key,index)=>{
     const day=index+1,selected=schedule.weekdays.includes(day);
     return <Touch key={key} accessibilityRole="checkbox" accessibilityLabel={pt.weekdayNames[key]}
      accessibilityState={{checked:selected,disabled:!writable}} disabled={!writable} style={choice(selected)}
      onPress={()=>onChange({scheduleKind:'weekdays',weekdays:selected?schedule.weekdays.filter(value=>value!==day):
       [...schedule.weekdays,day].sort((a,b)=>a-b)})}><Type size="label">{pt.weekdayShort[key]}</Type></Touch>;
    })}
   </View>
  </View>}
  {!validHabitSchedule(schedule)?<Type size="status" tone="secondary">{pt.invalidHabitSchedule}</Type>:
   editing&&writable&&<Type size="status" tone="secondary">{pt.habitScheduleHelp}</Type>}
 </View>;
}
