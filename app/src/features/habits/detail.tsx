import {useState,type ReactNode} from 'react';
import {ScrollView,View} from 'react-native';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {Banner,Button,Card,Input,Page,Touch,Type} from '../../ui/primitives.tsx';
import type {Journey,JourneyState} from '../journey/journey.ts';
import {habitGlyph} from './catalog.ts';
import type {HabitDayState} from './domain/history.ts';
import {DeleteConfirmation} from './management.tsx';
import {NegativeDaySheet,RelapseUndo} from './negative-controls.tsx';
import {HabitContributionSheet} from './quantity-controls.tsx';
import {habitScheduleLabel} from './schedule-controls.tsx';

// REQ-HAB-009 / REQ-HAB-006 (Q135, Q136, Q291–Q296): one habit's history. The grid is read-only; the last 7 days are
// 44 pt targets for retroactive records. Days are logical day keys, formatted without a time zone shift.
const dayFormat=new Intl.DateTimeFormat('pt-BR',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'});
const shortDay=new Intl.DateTimeFormat('pt-BR',{weekday:'narrow',timeZone:'UTC'});
const monthFormat=new Intl.DateTimeFormat('pt-BR',{month:'long',year:'numeric',timeZone:'UTC'});
const asDate=(dayKey:string)=>new Date(dayKey+'T00:00:00Z');
const fulfilled=(state:HabitDayState)=>state==='done'||state==='restDone'||state==='resisted'||state==='clean';
/** Days filled with the habit color, whose text uses the tone for that background. */
const solid=(state:HabitDayState)=>state==='done'||state==='resisted';

export function HabitDetail({journey,state,habitId,back,footer}:{journey:Journey;state:JourneyState;habitId:string|null;back:()=>void;footer:ReactNode}) {
 const t=useTheme(),local=state.local!,habit=local.managementHabits.find(item=>item.habitId===habitId);
 const detail=habitId?journey.habitDetail(habitId):null,[sheetDay,setSheetDay]=useState<string|null>(null);
 const [confirmDelete,setConfirmDelete]=useState(false),[newTitle,setNewTitle]=useState<string|null>(null);
 if(!habit||!detail) return <Page back={back} footer={footer}><Banner message={pt.habitUnavailable} error/></Page>;
 const weekly=local.streaks.weeklyHabits.has(habit.habitId),unit=weekly?'weeks' as const:'days' as const;
 const streak=local.profile.streaksEnabled===false?0:local.streaks.habits.get(habit.habitId)??0;
 // The server record can lag an offline series; the current one is a record too (Q135).
 const record=Math.max(detail.record,streak),color=t.habitColor(habit.colorToken);
 const fill=(state:HabitDayState)=>solid(state)?color:state==='clean'?t.heatmap.clean(color):state==='restDone'?t.heatmap.restDone(color):state==='partial'?t.heatmap.partial(color):
  state==='missed'||state==='relapse'?t.heatmap.missed:state==='outside'||state==='rest'?t.bg.transparent:t.heatmap.empty;
 const weeks:{dayKey:string;state:HabitDayState}[][]=[];
 detail.cells.forEach((cell,index)=>{if(index%7===0) weeks.push([]);weeks.at(-1)!.push(cell);});
 const months=detail.months.map(({month,done})=>pt.heatmapMonth(monthFormat.format(asDate(month+'-01')),done));
 const sheetHabit=sheetDay&&habit.quantitative?journey.habitQuantityOn(habit.habitId,sheetDay):null;
 // Q293/Q312: these types answer a day with more than a check, so a tap opens a sheet.
 const choices=Boolean(habit.quantitative||habit.negative),sheetNegative=sheetDay!==null&&habit.negative;
 const stat=(label:string,value:string,caption?:string)=><View accessible accessibilityLabel={[label,value,caption].filter(Boolean).join(', ')}
  style={{flex:1,minWidth:t.metrics.touch,gap:t.space.tiny}}>
  <Type size="status" tone="secondary">{label}</Type><Type size="tile" semibold>{value}</Type>
  {caption&&<Type size="caption" mono tone="secondary">{caption}</Type>}
 </View>;
 return <><Page back={back} footer={footer} hidden={Boolean(sheetHabit||sheetNegative)||confirmDelete}>
  <View style={{flexDirection:'row',alignItems:'center',gap:t.space.controlGap}}>
   <Type size="tile">{habitGlyph(habit.iconKey)}</Type>
   <View style={{flex:1,gap:t.space.tiny}}>
    <Type size="title" semibold header>{habit.title}</Type>
    <Type size="status" tone="secondary">{habit.quantitative?pt.quantitativeManagementCaption:habit.negative?pt.negativeManagementCaption:habitScheduleLabel(habit.schedule??{scheduleKind:'daily'})}</Type>
   </View>
  </View>
  <RelapseUndo state={state} journey={journey}/>
  {state.error&&<Banner message={state.error} error/>}
  {detail.archived&&<Card style={{gap:t.space.small}}>
   <Type tone="secondary">{pt.habitArchivedNotice}</Type>
   {newTitle!==null&&<><Banner message={pt.reactivationTitleTaken}/>
    <Input label={pt.habitName} caption={pt.habitCount(Array.from(newTitle).length)} value={newTitle} onChangeText={setNewTitle} editable={state.writable}/></>}
   <Button label={newTitle===null?pt.reactivateHabit:pt.reactivateWithTitle} disabled={!state.writable} onPress={()=>{
    journey.clearError();
    // Q298: a title in use by an active habit asks for another before reactivating.
    if(newTitle===null&&journey.reactivationTitleTaken(habit.habitId)) {setNewTitle(habit.title);return;}
    if(journey.reactivateHabit(habit.habitId,newTitle??undefined)) setNewTitle(null);
   }}/>
   <Button label={pt.deleteHabit} secondary disabled={!state.writable} onPress={()=>{journey.clearError();setConfirmDelete(true);}}/>
  </Card>}
  <Card style={{flexDirection:'row',flexWrap:'wrap',gap:t.space.medium}}>
   {stat(pt.currentStreak,pt.streakCount(streak,unit))}
   {stat(pt.streakRecord,pt.streakCount(record,unit))}
   {stat(pt.complianceRate,pt.rateValue(detail.rate.done,detail.rate.total),pt.rateCaption(detail.rate.done,detail.rate.total,detail.rate.unit))}
  </Card>
  <Card style={{gap:t.space.small}}>
   <Type size="label" semibold header>{pt.lastSevenDays}</Type>
   {!detail.archived&&<Type size="status" tone="secondary">{habit.negative?pt.negativeRetroHelp:pt.historyRetroHelp}</Type>}
   <View style={{flexDirection:'row',gap:t.space.tiny}}>
    {detail.lastDays.map(({dayKey,state:dayState})=>{
     const label=pt.historyDayLabel(dayFormat.format(asDate(dayKey)),pt.dayStates[dayState]),done=fulfilled(dayState);
     // Q299/Q302: read-only while archived, and only from the series of a reactivated habit.
     const writable=state.writable&&dayState!=='outside'&&!detail.archived&&dayKey>=detail.retroFrom;
     return <Touch key={dayKey} accessibilityRole={choices?'button':'checkbox'} accessibilityLabel={label}
      accessibilityState={{checked:choices?undefined:done,disabled:!writable}} disabled={!writable}
      onPress={()=>{journey.clearError();if(choices) setSheetDay(dayKey);else journey.toggleDay(habit.habitId,dayKey,done);}}
      style={{flex:1,minHeight:t.metrics.touch,minWidth:t.metrics.touch,borderRadius:t.radius.inner,borderWidth:t.metrics.controlBorder,
       borderColor:dayState==='open'?t.border.interactive:t.border.decorative,backgroundColor:fill(dayState),alignItems:'center',justifyContent:'center'}}>
      <Type size="caption" mono tone={solid(dayState)?'primary':'secondary'} style={solid(dayState)?{color:t.text.onAccent}:{}}>
       {shortDay.format(asDate(dayKey))}</Type>
      <Type size="label" semibold style={solid(dayState)?{color:t.text.onAccent}:{}}>{String(asDate(dayKey).getUTCDate())}</Type>
     </Touch>;
    })}
   </View>
  </Card>
  <Card style={{gap:t.space.small}}>
   <Type size="label" semibold header>{pt.lastTwelveMonths}</Type>
   <ScrollView horizontal showsHorizontalScrollIndicator={false}>
    <View accessible accessibilityRole="image" accessibilityLabel={pt.heatmapDescription(months)} style={{flexDirection:'row',gap:t.metrics.heatmapGap}}>
     {weeks.map(week=><View key={week[0]!.dayKey} style={{gap:t.metrics.heatmapGap}}>
      {week.map(cell=><View key={cell.dayKey} style={{width:t.metrics.heatmapCell,height:t.metrics.heatmapCell,borderRadius:t.metrics.heatmapGap,
       backgroundColor:fill(cell.state),borderWidth:cell.state==='rest'?t.metrics.border:t.space.none,borderColor:t.border.decorative}}/>)}
     </View>)}
    </View>
   </ScrollView>
  </Card>
 </Page>
 {confirmDelete&&<DeleteConfirmation journey={journey} state={state} habit={habit} close={()=>setConfirmDelete(false)} deleted={()=>{setConfirmDelete(false);back();}}/>}
 {sheetHabit&&sheetDay&&<HabitContributionSheet key={habit.habitId+':'+sheetDay} habit={{...habit,quantitative:sheetHabit}} journey={journey}
  writable={state.writable} error={state.error} day={{dayKey:sheetDay,label:dayFormat.format(asDate(sheetDay))}}
  close={()=>{journey.clearError();setSheetDay(null);}}/>}
 {sheetDay&&habit.negative&&<NegativeDaySheet habit={{...habit,negative:habit.negative}} journey={journey} writable={state.writable} error={state.error}
  day={{dayKey:sheetDay,label:dayFormat.format(asDate(sheetDay))}} close={()=>{journey.clearError();setSheetDay(null);}}/>}</>;
}
