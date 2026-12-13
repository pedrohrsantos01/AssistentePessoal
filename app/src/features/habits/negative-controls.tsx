import {useState} from 'react';
import {View} from 'react-native';
import type {DecoratedHabit} from '../../core/db/account-store.ts';
import type {NegativeStatus} from '../../core/sync/protocol.ts';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {Banner,Button,Sheet,Touch,Type} from '../../ui/primitives.tsx';
import type {Journey,JourneyState} from '../journey/journey.ts';
import {habitGlyph} from './catalog.ts';

type NegativeHabit=DecoratedHabit&{negative:NonNullable<DecoratedHabit['negative']>};

/** Q312: the two answers of a day, with the same weight and without a confirmation for the relapse. */
function NegativeOptions({title,writable,record,past=false}:{title:string;writable:boolean;record:(status:NegativeStatus)=>void;past?:boolean}) {
 const t=useTheme();
 return <View style={{flexDirection:'row',flexWrap:'wrap',gap:t.space.compact}}>
  <Button compact secondary disabled={!writable} label={past?pt.resistedDayLabel(title):pt.resistedLabel(title)} displayLabel={past?pt.resistedDay:pt.resistedToday} onPress={()=>record('resisted')} style={{flexGrow:1}}/>
  <Button compact secondary disabled={!writable} label={pt.relapseLabel(title)} displayLabel={pt.relapseToday} onPress={()=>record('relapse')} style={{flexGrow:1}}/>
 </View>;
}

/**
 * REQ-HAB-012 / Q315: without a record the row offers the two answers; afterwards it shows the answer alone, and a tap
 * brings the two back. `streak` is null when the person hides the streaks.
 */
export function NegativeHabitRow({habit,writable,index,streak,status,journey}:{habit:NegativeHabit;writable:boolean;index:number;
 streak:number|null;status:string;journey:Journey}) {
 const t=useTheme(),[reopened,setReopened]=useState(false),answer=habit.negative.status;
 const state=answer===null?null:answer==='relapse'?pt.relapseRecorded:habit.limitReached?pt.resistedWithoutXp:pt.resistedDone;
 const record=(value:NegativeStatus)=>{journey.clearError();if(journey.recordNegative(habit.habitId,value)) setReopened(false);};
 const heading=<><Type size="tile">{habitGlyph(habit.iconKey)}</Type><View style={{flex:1,gap:t.space.tiny}}>
  {answer==='resisted'?<Type tone="secondary">{habit.title}</Type>:<Type>{habit.title}</Type>}
  {state&&<Type size="caption" mono tone="secondary">{state}</Type>}
  {habit.limitReached&&answer==='resisted'&&<Type size="caption" mono tone="secondary">{pt.xpLimit}</Type>}
  {status!==pt.operationStates.acknowledged&&<Type size="caption" mono tone="secondary">{status}</Type>}
  {streak!==null&&(streak>0||answer==='relapse')&&<Type size="caption" mono tone="secondary">{pt.habitStreak(streak)}</Type>}
 </View></>;
 const row={minHeight:t.metrics.touch,flexDirection:'row' as const,alignItems:'center' as const,gap:t.space.controlGap};
 return <View style={{minHeight:t.metrics.habitRow,paddingVertical:t.space.compact,gap:t.space.compact,justifyContent:'center',
  borderTopWidth:index?t.metrics.border:t.space.none,borderTopColor:t.border.decorative}}>
  {state===null?<View style={row}>{heading}</View>:
   <Touch accessibilityRole="button" accessibilityLabel={pt.negativeReopen(habit.title,state)} accessibilityHint={pt.negativeReopenHint}
    accessibilityState={{expanded:reopened,disabled:!writable}} disabled={!writable} dimWhenDisabled={false} onPress={()=>setReopened(!reopened)} style={row}>{heading}</Touch>}
  {(state===null||reopened)&&<NegativeOptions title={habit.title} writable={writable} record={record}/>}
 </View>;
}

/** Q312: the same two answers for one of the last 7 days, from the history. */
export function NegativeDaySheet({habit,journey,writable,error,day,close}:{habit:NegativeHabit;journey:Journey;writable:boolean;error:string|null;
 day:{dayKey:string;label:string};close:()=>void}) {
 return <Sheet label={pt.negativeDayTitle(day.label)} onClose={close}>
  <Type semibold>{habit.title}</Type>
  {error&&<Banner message={error} error/>}
  <NegativeOptions title={habit.title} writable={writable} past
   record={status=>{if(journey.recordNegative(habit.habitId,status,day.dayKey)) close();}}/>
  <Button label={pt.close} secondary onPress={close}/>
 </Sheet>;
}

/** Q312/Q98: the notice of a relapse just recorded, undoable for 5 seconds. */
export function RelapseUndo({state,journey}:{state:JourneyState;journey:Journey}) {
 const t=useTheme(),relapse=state.relapse;
 if(!relapse) return null;
 return <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={{flexDirection:'row',alignItems:'center',gap:t.space.medium,padding:t.space.inputInset,
  borderWidth:t.metrics.border,borderColor:t.border.interactive,borderRadius:t.radius.inner,backgroundColor:t.bg.elevated}}>
  <Type style={{flex:1}}>{pt.relapseNotice(relapse.title)}</Type>
  <Button compact label={pt.undoRelapseLabel(relapse.title)} displayLabel={pt.undo} onPress={()=>journey.undoRelapse()}/>
 </View>;
}
