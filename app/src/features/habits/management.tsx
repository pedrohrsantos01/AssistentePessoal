import type {Dispatch,ReactNode,SetStateAction} from 'react';
import {FlatList,useWindowDimensions,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {Banner,Button,Card,Input,Sheet,Touch,Type} from '../../ui/primitives.tsx';
import {TestEnvironmentBanner} from '../../ui/TestEnvironmentBanner.tsx';
import type {Journey,JourneyState} from '../journey/journey.ts';
import {itemStatus} from '../journey/sync-state.tsx';
import {habitGlyph} from './catalog.ts';
import {habitScheduleLabel,habitScheduleNotices} from './schedule-controls.tsx';
import {habitTargetNotices} from './quantity-controls.tsx';
type ManagedHabit=NonNullable<JourneyState['local']>['managementHabits'][number];

export type HabitReminderRow={id:number;time:string};
export function HabitReminderFields({rows,writable,invalid,update}:{rows:HabitReminderRow[];writable:boolean;invalid:boolean;
 update:Dispatch<SetStateAction<HabitReminderRow[]>>}) {
 const t=useTheme(),{fontScale}=useWindowDimensions(),reflow=fontScale>t.metrics.reflowScale;
 return <View style={{gap:t.space.small}}>
  <Type size="label" semibold header>{pt.habitReminders}</Type>
  <Type size="status" tone="secondary">{pt.habitRemindersHelp}</Type>
  {rows.map((row,index)=>{
   const remove=<Button compact secondary label={pt.removeHabitReminderLabel(index)} displayLabel={pt.removeHabitReminder}
    disabled={!writable} onPress={()=>update(current=>current.filter(item=>item.id!==row.id))}/>;
   return <View key={row.id} style={{gap:t.space.compact}}>
    <Input label={pt.habitReminderLabel(index)} placeholder={pt.timePlaceholder} value={row.time}
     editable={writable} keyboardType="numbers-and-punctuation" maxLength={5}
     onChangeText={time=>update(current=>current.map(item=>item.id===row.id?{...item,time}:item))}
     accessory={reflow?undefined:remove}/>
    {reflow&&remove}
   </View>;
  })}
  {invalid&&<Banner message={pt.invalidReminderTimes} error/>}
  <Button compact secondary label={pt.addHabitReminder} disabled={!writable||rows.length>=3}
   onPress={()=>update(current=>current.length>=3?current:[...current,{id:(current.at(-1)?.id??-1)+1,time:''}])}/>
 </View>;
}

export function DeleteConfirmation({journey,state,habit,close,deleted}:{journey:Journey;state:JourneyState;habit:{habitId:string;title:string};close:()=>void;deleted:()=>void}) {
 const available=state.local?.managementHabits.some(item=>item.habitId===habit.habitId)??false;
 const cancel=()=>{journey.clearError();close();};
 return <Sheet onClose={cancel} label={pt.deleteTitle}><Type size="body" semibold>{habit.title}</Type><Type tone="secondary">{pt.deleteBody}</Type>
  {!available&&<Banner message={pt.habitUnavailable} error/>}{state.error&&<Banner message={state.error} error/>}
  <Button label={pt.deleteHabit} disabled={!state.writable||!available} onPress={()=>{if(journey.delete(habit.habitId)) deleted();}}/><Button label={pt.cancel} secondary onPress={cancel}/>
 </Sheet>;
}
export function HabitManagement({journey,state,footer,notice,create,edit,detail}:{journey:Journey;state:JourneyState;footer:ReactNode;notice?:ReactNode;create:()=>void;edit:(id:string)=>void;detail:(id:string)=>void}) {
 const t=useTheme(),all=state.local!.managementHabits,{fontScale}=useWindowDimensions(),reflow=fontScale>t.metrics.reflowScale;
 // Q134: archived habits leave the ordered list and stay under Arquivados.
 const habits=all.filter(habit=>!habit.archived),archived=all.filter(habit=>habit.archived),archival=state.habitArchival;
 const render=({item:habit,index}:{item:ManagedHabit;index:number})=>{
  const status=itemStatus(state,habit.habitId),notices=[...habitTargetNotices(habit),...habitScheduleNotices(habit)];
  return <View style={{minHeight:t.metrics.managementRow,flexDirection:reflow?'column':'row',alignItems:reflow?'stretch':'center',gap:t.space.medium,borderTopWidth:index?t.metrics.border:t.space.none,borderTopColor:t.border.decorative}}><Touch accessibilityRole="button" accessibilityLabel={pt.editLabel(habit.title)} accessibilityHint={[pt.position(index,habits.length),...notices].join(' ')} onPress={()=>edit(habit.habitId)} dimWhenDisabled={false} disabled={!state.writable} accessibilityState={{disabled:!state.writable}} style={{flex:reflow?undefined:1,minHeight:t.metrics.managementRow,flexDirection:'row',alignItems:'center',gap:t.space.medium,paddingVertical:t.space.small,paddingHorizontal:t.space.micro}}>
    <View accessible={false} style={{width:t.space.small,height:t.space.small,borderRadius:t.metrics.pillRadius,backgroundColor:t.habitColor(habit.colorToken)}}/><Type size="control">{habitGlyph(habit.iconKey)}</Type><View style={{flex:1,gap:t.space.tiny}}><Type style={{lineHeight:t.typeSize.body*t.line.row}}>{habit.title}</Type><Type size="status" tone="secondary">{habit.quantitative?pt.quantitativeManagementCaption:habit.negative?pt.negativeManagementCaption:habit.schedule&&habit.schedule.scheduleKind!=='daily'?habitScheduleLabel(habit.schedule):pt.managementHabitCaption}</Type>
    {notices.map(message=><Type key={message} size="status" tone="secondary">{message}</Type>)}
    {!habit.targetProposal&&!habit.scheduleProposal&&status!==pt.operationStates.acknowledged&&<Type size="caption" mono tone="secondary">{status}</Type>}</View><Type tone="secondary" style={{opacity:state.writable?1:t.metrics.disabledOpacity}}>{pt.symbols.chevron}</Type>
   </Touch><View style={{flexDirection:'row',alignItems:'center',gap:t.space.compact,alignSelf:reflow?'flex-end':undefined,paddingBottom:reflow?t.space.compact:t.space.none}}>
    <Button compact secondary displayLabel={pt.up} label={pt.moveLabel(habit.title,-1)} disabled={!state.writable||index===0} onPress={()=>journey.move(habit.habitId,-1)} style={{width:t.metrics.touch,paddingHorizontal:t.space.none,borderWidth:t.metrics.border}}/>
    <Button compact secondary displayLabel={pt.down} label={pt.moveLabel(habit.title,1)} disabled={!state.writable||index===habits.length-1} onPress={()=>journey.move(habit.habitId,1)} style={{width:t.metrics.touch,paddingHorizontal:t.space.none,borderWidth:t.metrics.border}}/>
    {/* Q296: the history opens from its own button, readable even while writing is unavailable. */}
    <Button compact secondary displayLabel={pt.historyShort} label={pt.historyLabel(habit.title)} onPress={()=>detail(habit.habitId)} style={{width:t.metrics.touch,paddingHorizontal:t.space.none,borderWidth:t.metrics.border}}/>
   </View></View>;
 };
 return <SafeAreaView style={{flex:1,backgroundColor:t.bg.base}}><TestEnvironmentBanner/><View style={{flex:1,width:t.metrics.full,maxWidth:t.metrics.contentMaxWidth,alignSelf:'center',paddingHorizontal:t.space.briefing,paddingTop:t.space.controlGap,paddingBottom:t.space.form,gap:t.space.inputInset}}>{notice}<View style={{flexDirection:'row',alignItems:'center',gap:t.space.controlGap,paddingTop:t.space.micro,paddingHorizontal:t.space.tiny}}><Type size="title" semibold header style={{flex:1}}>{pt.habits}</Type><Button compact textSize="label" label={pt.newHabit} displayLabel={pt.newShort} disabled={!state.writable} onPress={create} style={{paddingHorizontal:t.space.inputInset}}/></View>
  {state.error&&<Banner message={state.error} error/>}
  {archival&&<View accessibilityRole="alert" accessibilityLiveRegion="polite" style={{flexDirection:'row',alignItems:'center',gap:t.space.medium,padding:t.space.inputInset,
   borderWidth:t.metrics.border,borderColor:t.border.interactive,borderRadius:t.radius.inner,backgroundColor:t.bg.elevated}}>
   <Type style={{flex:1}}>{pt.habitArchived(archival.title)}</Type>
   <Button compact label={pt.undoArchiveLabel(archival.title)} displayLabel={pt.undo} onPress={()=>journey.undoArchive()}/>
  </View>}
  {habits.length?<Card decorated={false} style={{flexShrink:1,paddingVertical:t.space.tiny,paddingHorizontal:t.space.inputInset,gap:t.space.none}}><FlatList data={habits} keyExtractor={habit=>habit.habitId} renderItem={render} extraData={state} style={{flexGrow:0}} contentContainerStyle={{flexGrow:0}}/></Card>:<View style={{paddingVertical:t.space.form,paddingHorizontal:t.space.micro,gap:t.space.controlGap}}><Type size="tile" semibold header>{pt.emptyManagement}</Type><Type size="context" tone="secondary">{pt.managementHelp}</Type></View>}
  {archived.length>0&&<Card decorated={false} style={{paddingVertical:t.space.tiny,paddingHorizontal:t.space.inputInset,gap:t.space.none}}>
   <Type size="label" semibold header style={{paddingVertical:t.space.small}}>{pt.archivedHabits}</Type>
   {archived.map((habit,index)=><Touch key={habit.habitId} accessibilityRole="button" accessibilityLabel={pt.archivedHabitLabel(habit.title)}
    onPress={()=>detail(habit.habitId)} style={{minHeight:t.metrics.touch,flexDirection:'row',alignItems:'center',gap:t.space.medium,paddingVertical:t.space.small,
     borderTopWidth:index?t.metrics.border:t.space.none,borderTopColor:t.border.decorative}}>
    <Type size="control">{habitGlyph(habit.iconKey)}</Type><Type tone="secondary" style={{flex:1}}>{habit.title}</Type><Type tone="secondary">{pt.symbols.chevron}</Type>
   </Touch>)}
  </Card>}
 </View>{footer}</SafeAreaView>;
}
