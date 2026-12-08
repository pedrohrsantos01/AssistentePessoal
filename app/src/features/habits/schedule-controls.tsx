import {View} from 'react-native';
import type {DecoratedHabit} from '../../core/db/account-store.ts';
import type {HabitSchedule} from '../../core/sync/protocol.ts';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {Input,Touch,Type} from '../../ui/primitives.tsx';
import {validHabitSchedule} from './domain/schedule.ts';

const weekdayKeys=['MO','TU','WE','TH','FR','SA','SU'] as const;
export type ScheduleDraft=Exclude<HabitSchedule,{scheduleKind:'interval'}>|{scheduleKind:'interval';intervalDays:string};

export function habitScheduleDraft(schedule:HabitSchedule):ScheduleDraft {
 return schedule.scheduleKind==='interval'?{scheduleKind:'interval',intervalDays:String(schedule.intervalDays)}:schedule;
}

export function parseHabitSchedule(draft:ScheduleDraft):HabitSchedule|null {
 if(draft.scheduleKind!=='interval') return validHabitSchedule(draft)?draft:null;
 const days=draft.intervalDays.trim();
 if(!/^\d+$/.test(days)) return null;
 const schedule:HabitSchedule={scheduleKind:'interval',intervalDays:Number(days)};
 return validHabitSchedule(schedule)?schedule:null;
}

export function habitScheduleLabel(schedule:HabitSchedule) {
 switch(schedule.scheduleKind) {
  case 'daily':return pt.habitScheduleDaily;
  case 'weekdays':return weekdayKeys.filter((_,index)=>schedule.weekdays.includes(index+1)).map(key=>pt.weekdayShort[key]).join(' · ');
  case 'interval':return pt.habitIntervalCadence(schedule.intervalDays);
 }
}

export function habitScheduleNotices(habit:DecoratedHabit) {
 const {scheduleProposal,nextSchedule}=habit;
 return [
  ...(scheduleProposal?[pt.habitSchedulePending(habitScheduleLabel(scheduleProposal.schedule),scheduleProposal.replaceable)]:[]),
  ...(nextSchedule?[pt.habitScheduleScheduled(habitScheduleLabel(nextSchedule.schedule),nextSchedule.effectiveDayKey)]:[]),
 ];
}

export function HabitScheduleFields({schedule,writable,onChange,editing=false}:{schedule:ScheduleDraft;writable:boolean;
 onChange:(schedule:ScheduleDraft)=>void;editing?:boolean}) {
 const t=useTheme(),daily=schedule.scheduleKind==='daily',fixed=schedule.scheduleKind==='weekdays',interval=schedule.scheduleKind==='interval';
 const choice=(selected:boolean)=>({
  minHeight:t.metrics.touch,minWidth:t.metrics.touch,paddingHorizontal:t.space.medium,paddingVertical:t.space.small,
  borderRadius:t.metrics.pillRadius,borderWidth:t.metrics.controlBorder,borderColor:selected?t.accent.text:t.border.interactive,
  backgroundColor:selected?t.bg.welcomeAccentSoft:t.bg.transparent,justifyContent:'center' as const,alignItems:'center' as const,
 });
 return <View style={{gap:t.space.small}}>
  <Type size="label" semibold header>{pt.habitSchedule}</Type>
  <View style={{flexDirection:'row',flexWrap:'wrap',gap:t.space.small}}>
   <Touch accessibilityRole="radio" accessibilityLabel={pt.habitScheduleDaily} accessibilityState={{checked:daily,disabled:!writable}}
    disabled={!writable} onPress={()=>onChange({scheduleKind:'daily'})} style={choice(daily)}><Type size="label">{pt.habitScheduleDaily}</Type></Touch>
   <Touch accessibilityRole="radio" accessibilityLabel={pt.habitScheduleWeekdays} accessibilityState={{checked:fixed,disabled:!writable}}
    disabled={!writable} onPress={()=>{if(!fixed) onChange({scheduleKind:'weekdays',weekdays:[]});}}
    style={choice(fixed)}><Type size="label">{pt.habitScheduleWeekdays}</Type></Touch>
   <Touch accessibilityRole="radio" accessibilityLabel={pt.habitScheduleInterval} accessibilityState={{checked:interval,disabled:!writable}}
    disabled={!writable} onPress={()=>{if(!interval) onChange({scheduleKind:'interval',intervalDays:''});}}
    style={choice(interval)}><Type size="label">{pt.habitScheduleInterval}</Type></Touch>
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
  {interval&&<Input label={pt.habitIntervalDays} value={schedule.intervalDays} onChangeText={intervalDays=>onChange({scheduleKind:'interval',intervalDays})}
   editable={writable} keyboardType="number-pad"/>}
  {!parseHabitSchedule(schedule)?<Type size="status" tone="secondary">{pt.invalidHabitSchedule(schedule.scheduleKind)}</Type>:
   editing&&writable&&<Type size="status" tone="secondary">{pt.habitScheduleHelp}</Type>}
 </View>;
}
