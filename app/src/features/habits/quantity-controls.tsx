import {useState} from 'react';
import {View} from 'react-native';
import type {DecoratedHabit} from '../../core/db/account-store.ts';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {Banner,Button,Input,Sheet,Touch,Type} from '../../ui/primitives.tsx';
import type {Journey} from '../journey/journey.ts';
import {habitGlyph} from './catalog.ts';
import {parseHabitAmount} from './domain/quantitative.ts';

export type HabitType='binary'|'quantitative'|'negative';
const typeTexts:Readonly<Record<HabitType,readonly [label:string,explanation:string]>>={
 binary:[pt.binaryHabit,pt.binaryExplanation],quantitative:[pt.quantitativeHabit,pt.quantitativeExplanation],negative:[pt.negativeHabit,pt.negativeExplanation]};
type Quantity=NonNullable<DecoratedHabit['quantitative']>;
type QuantitativeHabit=DecoratedHabit&{quantitative:Quantity};

export function habitTargetNotices(habit:DecoratedHabit):string[] {
 const quantity=habit.quantitative;
 if(!quantity) return [];
 const {targetProposal}=habit,{nextTarget,unit}=quantity;
 return [
  ...(targetProposal?[pt.habitTargetPending(targetProposal.targetAmount,unit,targetProposal.replaceable)]:[]),
  ...(nextTarget?[pt.habitTargetScheduled(nextTarget.targetAmount,unit,nextTarget.effectiveDayKey)]:[]),
 ];
}

export function HabitTypeFields({type,writable,fixed,streaks,onChange}:{type:HabitType;writable:boolean;fixed:boolean;streaks:boolean;onChange:(type:HabitType)=>void}) {
 const t=useTheme(),choices:readonly HabitType[]=fixed?[type]:['binary','quantitative','negative'];
 return <View style={{gap:t.space.small}}>
  <Type size="label" semibold>{pt.habitType}</Type>
  {choices.map(choice=>{
   const [label,text]=typeTexts[choice];
   // REQ-GAM-013: no streak copy while the person hides the streaks.
   const explanation=choice==='negative'&&!streaks?pt.negativeExplanationPlain:text;
   const content=<><Type semibold>{label}</Type><Type size="status" tone="secondary">{explanation}</Type></>;
   const selected=choice===type;
   const style={gap:t.space.tiny,minHeight:t.metrics.habitRow,paddingHorizontal:t.space.inputInset,paddingVertical:t.space.small,
    borderWidth:t.metrics.controlBorder,borderRadius:t.radius.inner,borderColor:selected?t.accent.text:t.border.interactive,
    backgroundColor:selected?t.bg.welcomeAccentSoft:t.bg.transparent};
   return fixed?<View key={choice} style={style}>{content}</View>:
    <Touch key={choice} accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{checked:selected,disabled:!writable}}
     disabled={!writable} onPress={()=>onChange(choice)} style={style}>{content}</Touch>;
  })}
 </View>;
}

export function QuantitativeHabitRow({habit,writable,open,index,streak,status}:{habit:QuantitativeHabit;writable:boolean;
 open:()=>void;index:number;streak:number;status:string}) {
 const t=useTheme(),{amount,target,unit}=habit.quantitative,progress=pt.habitQuantityProgress(amount,target,unit);
 return <Touch accessibilityRole="button" accessibilityLabel={pt.habitQuantityLabel(habit.title,progress)}
  accessibilityState={{disabled:!writable}} disabled={!writable} dimWhenDisabled={false} onPress={open} dialogKey={'quantity:'+habit.habitId}
  style={{minHeight:t.metrics.habitRow,paddingVertical:t.space.compact,gap:t.space.controlGap,flexDirection:'row',alignItems:'center',
   borderTopWidth:index?t.metrics.border:t.space.none,borderTopColor:t.border.decorative}}>
  <Type size="tile">{habitGlyph(habit.iconKey)}</Type>
  <View style={{flex:1,gap:t.space.tiny}}>
   <Type>{habit.title}</Type><Type size="caption" mono tone="secondary">{progress}</Type>
   {habit.done&&<Type size="caption" tone="secondary">{habit.limitReached?pt.habitDoneWithoutXp:pt.habitTargetReached}</Type>}
   {status!==pt.operationStates.acknowledged&&<Type size="caption" mono tone="secondary">{status}</Type>}
   {streak>0&&<Type size="caption" mono tone="secondary">{pt.habitStreak(streak)}</Type>}
  </View>
  <Type tone="secondary">{pt.symbols.chevron}</Type>
 </Touch>;
}

export function HabitContributionSheet({habit,journey,writable,error,close,day}:{habit:QuantitativeHabit;journey:Journey;
 writable:boolean;error:string|null;close:()=>void;day?:{dayKey:string;label:string}|undefined}) {
 const t=useTheme(),[input,setInput]=useState(''),{amount,target,unit,lastAmount,contributions}=habit.quantitative;
 const canSave=writable&&parseHabitAmount(input)!==null;
 // Q293: from the history, the sheet records on the chosen day instead of today.
 const save=()=>{if(canSave&&journey.addHabitContribution(habit.habitId,input,day?.dayKey)) close();};
 return <Sheet label={pt.habitRegistration} onClose={close}>
  <Type semibold>{habit.title}</Type><Type tone="secondary">{pt.habitQuantityProgress(amount,target,unit)}</Type>
  <Input label={pt.habitRegisteredValue} value={input} onChangeText={setInput} editable={writable}
   keyboardType="decimal-pad" maxLength={13} onSubmitEditing={save}
   caption={input&&parseHabitAmount(input)===null?pt.invalidHabitAmount:undefined}/>
  {lastAmount&&<Button compact secondary disabled={!writable} label={pt.useLastHabitValue(lastAmount,unit)}
   onPress={()=>setInput(pt.habitAmount(lastAmount))}/>}
  {error&&<Banner message={error} error/>}
  <Button label={pt.saveHabitContribution} disabled={!canSave} onPress={save}/>
  {contributions.length>0&&<View style={{gap:t.space.small}}>
   <Type size="label" semibold header>{day?pt.habitEntriesOn(day.label):pt.habitEntriesToday}</Type>
   {contributions.map(({contributionId,amount:value},index)=><View key={contributionId} style={{gap:t.space.tiny,
    paddingTop:t.space.small,borderTopWidth:t.metrics.border,borderTopColor:t.border.decorative}}>
    <Type size="body">{pt.habitAmount(value)} {unit}</Type>
    <Button compact secondary disabled={!writable} label={pt.undoHabitContribution(index,value,unit)}
     displayLabel={pt.habitUndoContribution} onPress={()=>journey.revertHabitContribution(habit.habitId,contributionId,day?.dayKey)}/>
   </View>)}
  </View>}
  <Button label={pt.close} secondary onPress={close}/>
 </Sheet>;
}
