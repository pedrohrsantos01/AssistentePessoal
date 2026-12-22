import {useEffect,useSyncExternalStore,type ReactNode} from 'react';
import {View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {Banner,Button,Card,Input,Sheet,Touch,Type} from '../../ui/primitives.tsx';
import {getDayKey} from '../gamification/domain/day-key.ts';
import type {JourneyState} from '../journey/journey.ts';
import type {Assistant,AssistantItem,AssistantView} from './assistant.ts';
import {answerText,describe,type Lookup} from './present.ts';
import {VoiceEntry,useVoiceBusy} from './voice-entry.tsx';
import type {VoiceInput} from './voice.ts';
import type {AiScreen} from '../../core/sync/protocol.ts';

/** Spec/05 §6: the button tells when there is no internet, and then the text becomes a simple task. */
export function AssistantFab({assistant,online,screen}:{assistant:Assistant;online:boolean;screen:AiScreen}) {
 const t=useTheme(),insets=useSafeAreaInsets();
 return <Touch testID="assistant-fab" accessibilityRole="button" accessibilityLabel={online?pt.assistantOpen:pt.assistantOpenOffline}
  onPress={()=>assistant.open(screen)}
  style={{position:'absolute',right:t.space.briefing,bottom:insets.bottom+t.metrics.tabHeight+t.space.large,width:t.metrics.fab,height:t.metrics.fab,
   borderRadius:t.radius.fab,backgroundColor:online?t.accent.fill:t.bg.elevated,borderWidth:online?t.space.none:t.metrics.controlBorder,
   borderColor:t.accent.text,alignItems:'center',justifyContent:'center',gap:t.space.none,boxShadow:t.decoration.fabShadow}}>
  <View accessible={false} importantForAccessibility="no-hide-descendants" style={{alignItems:'center'}}>
   <Type size="mark" style={{color:online?t.text.onAccent:t.accent.text,lineHeight:t.metrics.fabIcon}}>{pt.assistantSymbol}</Type>
   {!online&&<Type size="tab" mono tone="accent">{pt.assistantFabOffline}</Type>}
  </View>
 </Touch>;
}

function lookupOf(state:JourneyState):Lookup {
 const local=state.local,agenda=state.agenda;
 return {
  ...(agenda?{agenda:{timezone:agenda.timezone,today:agenda.today,hidden:agenda.calendars.some(calendar=>calendar.isPrimary&&!calendar.isSelected)}}:{}),
  taskTitle:taskId=>local?.taskDetails.tasks.find(task=>task.taskId===taskId)?.title??null,
  habit:habitId=>{const habit=local?.managementHabits.find(item=>item.habitId===habitId);return habit?{title:habit.title,unit:habit.quantitative?.unit??null}:null;},
 };
}
const statusText:Record<AssistantItem['status'],string|null>={proposed:null,executed:pt.assistantDone,held:pt.assistantHeld,answered:null,failed:null,
 undone:pt.assistantUndone,rejected:pt.assistantRejected};

function ItemRow({item,index,view,assistant,lookup,timezone,today,civilToday,agendaToday}:{item:AssistantItem;index:number;view:AssistantView;assistant:Assistant;
 lookup:Lookup;timezone:string;today:string;civilToday:string;agendaToday:string}) {
 const t=useTheme(),{summary,details}=describe(item.proposal,lookup,timezone,{civil:civilToday,logical:today});
 const canUndo=item.undoUntil!==null&&view.now<=item.undoUntil&&(item.status==='executed'||item.status==='held');
 const status=item.status==='failed'?[pt.assistantFailedPrefix,item.error].filter(Boolean).join(pt.symbols.separator):item.status==='held'&&item.proposal.tool==='create_event'?item.error?null:pt.assistantEventHeld:statusText[item.status];
 return <View testID={'assistant-item-'+index} style={{gap:t.space.tiny,paddingVertical:t.space.compact,borderTopWidth:index?t.metrics.border:t.space.none,borderTopColor:t.border.decorative}}>
  <Type>{summary}</Type>
  {details.map(detail=><Type key={detail} size="status" tone="secondary">{detail}</Type>)}
  {item.answer&&answerText(item.answer,item.answer.intent==='agenda_day'?agendaToday:item.answer.intent==='tasks_due'?civilToday:today).map(line=><Type key={line} size="context">{line}</Type>)}
  {status&&<Type size="caption" mono tone={item.status==='failed'?'error':'secondary'}>{status}</Type>}
  {item.status!=='failed'&&item.error&&<Type size="caption" mono tone="error">{item.error}</Type>}
  {(canUndo||item.status==='failed')&&<View style={{flexDirection:'row',flexWrap:'wrap',gap:t.space.small}}>
   {canUndo&&<Button compact secondary label={pt.assistantUndoLabel(summary)} displayLabel={pt.assistantUndo} onPress={()=>assistant.undo(index)}/>}
   {item.taskInstead&&<Button compact label={pt.assistantEventAsTaskLabel(summary)} displayLabel={pt.assistantCreateTask} onPress={()=>assistant.createTaskInstead(index)}/>}
   {item.status==='failed'&&<Button compact secondary label={pt.assistantRetryLabel(summary)} displayLabel={pt.assistantRetry} onPress={()=>assistant.retry(index)}/>}
  </View>}
 </View>;
}

function Clarify({view,assistant}:{view:AssistantView;assistant:Assistant}) {
 const t=useTheme(),clarify=view.clarify;
 if(!clarify) return null;
 // G277: the message is shown as text, never interpreted; each candidate is a button resolved here.
 return <Card decorated={false} style={{gap:t.space.small}}>
  <View accessibilityLiveRegion="polite"><Type>{clarify.message}</Type></View>
  {clarify.candidates.map((candidate,position)=><Button key={position} secondary label={pt.assistantClarifyLabel(candidate.label)} displayLabel={candidate.label} onPress={()=>assistant.choose(position)}/>)}
  {clarify.reason!=='ambiguous'&&<Button secondary label={pt.assistantAsTask} onPress={()=>assistant.createTask()}/>}
  <Button secondary label={pt.assistantClarifyNone} onPress={()=>assistant.dismissClarify()}/>
 </Card>;
}

function Created({view,assistant}:{view:AssistantView;assistant:Assistant}) {
 const t=useTheme(),created=view.created;
 if(!view.notice) return null;
 return <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:t.space.medium,padding:t.space.inputInset,
  borderWidth:t.metrics.border,borderColor:t.border.interactive,borderRadius:t.radius.inner,backgroundColor:t.bg.elevated}}>
  <Type style={{flex:1}}>{view.notice}</Type>
  {created&&view.now<=created.undoUntil&&<Button compact label={pt.assistantUndoLabel(pt.assistantTaskCreated(created.title))} displayLabel={pt.assistantUndo} onPress={()=>assistant.undoCreated()}/>}
 </View>;
}

/** The sheet of the assistant: consent, text, proposals with one confirmation, results with undo, and every failure (spec/05). */
export function AssistantSheet({assistant,voice,state}:{assistant:Assistant;voice:VoiceInput;state:JourneyState}) {
 const view=useSyncExternalStore(assistant.subscribe,assistant.state),t=useTheme(),hearing=useVoiceBusy(voice);
 if(!view.open||!state.local) return null;
 const local=state.local,{timezone,dayStartHour}=local.profile.timeContext,now=new Date(view.now);
 const today=state.day??getDayKey(now,timezone,dayStartHour),civilToday=getDayKey(now,timezone,0),lookup=lookupOf(state);
 const field=(label:string,editable:boolean)=><Input label={label} value={view.text} onChangeText={text=>assistant.setText(text)} multiline maxLength={2000}
  placeholder={pt.assistantTextExample} editable={editable} autoFocus/>;
 let body;
 switch(view.stage) {
  case 'checking': body=<View accessibilityRole="progressbar" accessibilityLabel={pt.assistantChecking}><Type tone="secondary">{pt.assistantChecking}</Type></View>;break;
  case 'consent': {
   const {provider,fallback}=view,country=(code:string)=>pt.countries[code]??code;
   body=<>
    <Type style={{lineHeight:t.typeSize.body*t.line.onboarding}}>{pt.assistantConsentBody}</Type>
    {provider&&<Type semibold>{pt.assistantConsentProvider(provider.label,country(provider.country))}</Type>}
    {fallback&&<Type semibold>{pt.assistantConsentFallback(fallback.label,country(fallback.country))}</Type>}
    {[provider,fallback].filter(item=>item?.country==='CN').map(item=><Banner key={item!.id} message={pt.assistantConsentChina(item!.label)}/>)}
    <Type size="status" tone="secondary">{pt.assistantConsentRevocable}</Type>
    <Button label={pt.assistantAccept} busy={view.busy} disabled={!provider} onPress={()=>{void assistant.accept();}}/>
    <Button secondary label={pt.assistantDecline} onPress={()=>assistant.decline()}/>
   </>;
   break;
  }
  case 'manual': body=<>
   <Type tone="secondary">{pt.assistantManualBody}</Type>
   {field(pt.assistantTaskTitle,state.writable)}
   <Button label={pt.assistantCreateTask} disabled={!state.writable||!view.text.trim()} onPress={()=>assistant.createTask()}/>
   {state.online&&<Button secondary label={pt.assistantReconsent} onPress={()=>assistant.reconsent()}/>}
  </>;break;
  case 'offline': body=<>
   <Type tone="secondary">{pt.assistantOfflineBody}</Type>
   {field(pt.assistantText,state.writable)}
   {state.writable&&<VoiceEntry voice={voice}/>}
   <Button label={pt.assistantCreateTask} disabled={!state.writable||hearing||!view.text.trim()} onPress={()=>assistant.createTask()}/>
  </>;break;
  case 'input': case 'sending': body=<>
   {field(pt.assistantText,view.stage==='input')}
   {view.stage==='input'&&state.writable&&<VoiceEntry voice={voice}/>}
   <Button label={view.stage==='sending'?pt.assistantSending:pt.assistantSend} busy={view.stage==='sending'} disabled={!view.text.trim()||!state.writable||hearing} onPress={()=>{void assistant.send();}}/>
   <Button secondary label={pt.assistantAsTask} disabled={!view.text.trim()||!state.writable||view.stage==='sending'||hearing} onPress={()=>assistant.createTask()}/>
  </>;break;
  case 'error': body=<>
   <Banner message={view.error??pt.assistantErrors.failed} error/>
   {field(pt.assistantText,true)}
   {state.writable&&<VoiceEntry voice={voice}/>}
   <Button label={pt.assistantRetry} disabled={!view.text.trim()||hearing} onPress={()=>{void assistant.send();}}/>
   <Button secondary label={pt.assistantAsTask} disabled={!view.text.trim()||!state.writable||hearing} onPress={()=>assistant.createTask()}/>
  </>;break;
  case 'list': {
   const waiting=view.items.filter(item=>item.status==='proposed').length;
   body=<>
    {view.awaitingConfirmation&&<Type semibold>{pt.assistantReviewIntro(waiting)}</Type>}
    {view.discarded>0&&<Banner message={pt.assistantDiscarded(view.discarded)} error/>}
    {view.items.length>0&&<Card decorated={false} style={{gap:t.space.none,paddingVertical:t.space.tiny}}>
     {view.items.map((item,index)=><ItemRow key={item.proposal.proposalId} item={item} index={index} view={view} assistant={assistant} lookup={lookup}
      timezone={timezone} today={today} civilToday={civilToday} agendaToday={state.agenda?.today??civilToday}/>)}
    </Card>}
    <Clarify view={view} assistant={assistant}/>
    {view.awaitingConfirmation?<>
     <Button label={pt.assistantConfirm(waiting)} disabled={!state.writable} onPress={()=>assistant.confirm()}/>
     <Button secondary label={pt.assistantCancel} onPress={()=>assistant.cancel()}/>
     <Button secondary label={pt.assistantEditText} onPress={()=>assistant.editText()}/>
    </>:<Button secondary label={pt.assistantNewCommand} onPress={()=>assistant.newCommand()}/>}
   </>;
   break;
  }
 }
 return <Sheet label={pt.assistant} onClose={()=>assistant.close()}>
  {view.stage!=='consent'&&view.notice&&!view.created&&<Banner message={view.notice}/>}
  <Created view={view} assistant={assistant}/>
  {view.error&&view.stage!=='error'&&<Banner message={view.error} error/>}
  {body}
  <Button secondary label={pt.assistantClose} onPress={()=>assistant.close()}/>
 </Sheet>;
}

/** Ajustes → Assistente: who processes the requests, and the revocation that is valid here at once (REQ-IA-013, Q185).
 * `children` are the other parts of the section, like the own key (REQ-IA-019). */
export function AssistantSettings({assistant,state,children}:{assistant:Assistant;state:JourneyState;children?:ReactNode}) {
 const t=useTheme();
 useSyncExternalStore(assistant.subscribe,assistant.state);
 const consent=assistant.consent(),online=state.online;
 useEffect(()=>{if(online) void assistant.refreshStatus();},[assistant,online]);
 if(!assistant.available) return null;
 const known=(consent&&assistant.providers())||[];
 const [main,second]=known.map(item=>pt.assistantProviderLabel(item.label,pt.countries[item.country]??item.country));
 const providerLabel=main?second?pt.assistantProviderWithFallback(main,second):main:consent?.provider??'';
 return <View style={{gap:t.space.small}}>
  <Type size="caption" mono medium header tone="secondary" style={{letterSpacing:t.metrics.sectionLetter,marginHorizontal:t.space.micro}}>{pt.assistantSection}</Type>
  <Card decorated={false} style={{paddingHorizontal:t.space.inputInset,paddingVertical:t.space.small,gap:t.space.small}}>
   <Type>{pt.assistant}</Type>
   <Type size="status" tone="secondary" style={{lineHeight:t.typeSize.status*t.line.context}}>
    {consent?pt.assistantSettingsOn(providerLabel):state.aiConsentRevocationPending?pt.assistantSettingsPending:pt.assistantSettingsOff}</Type>
   {consent&&<>
    <Button compact secondary label={pt.assistantRevoke} disabled={!state.writable} onPress={()=>{assistant.revoke();}}/>
    <Type size="status" tone="secondary">{pt.assistantRevokeHelp}</Type>
   </>}
  </Card>
  {children}
 </View>;
}
