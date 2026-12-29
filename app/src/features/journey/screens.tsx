import {performanceTest,performanceMark} from '../../core/diagnostics/performance.ts';
import {AppearanceSection} from '../preferences/appearance-section.tsx';
import {PasswordRecoveryScreen,passwordStrength} from './password-recovery-screen.tsx';
import {memo,useCallback,useEffect,useLayoutEffect,useState,useSyncExternalStore} from 'react';
import {AccessibilityInfo,BackHandler,Image,useWindowDimensions,View} from 'react-native';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {habitPickerColors,type HabitColor} from '../../theme/tokens.ts';
import {Back,Banner,Button,Card,Decoration,Input,Link,Loading,Page,Sheet,Touch,Type} from '../../ui/primitives.tsx';
import {habitGlyph,habitIcons,habitPickerIcons,type HabitIcon} from '../habits/catalog.ts';
import {BriefingCards,type BriefingCardProvider} from '../briefing/providers.tsx';
import {welcomeBackCard} from '../briefing/welcome-back-card.tsx';
import {timezoneCard} from '../briefing/timezone-card.tsx';
import {briefingDay,dayClosingProvider,dayOffProvider} from '../briefing/day-cards.tsx';
import {BriefingSettings} from '../briefing/settings-section.tsx';
import {BriefingLayoutScreen} from '../briefing/layout-screen.tsx';
import {briefingLayoutOf,briefingTimeOf} from '../briefing/domain/preferences.ts';
import {CelebrationBanner,LevelSummary} from '../gamification/level-feedback.tsx';
import {GlobalStreak,StreakProtectionNotice,StreakSettings} from '../gamification/streak-controls.tsx';
import {AgendaSettings} from '../agenda/settings-section.tsx';
import {AgendaScreen} from '../agenda/agenda-screen.tsx';
import {agendaCardProvider} from '../agenda/briefing-card.tsx';
import {agendaFailuresProvider,agendaReconnectProvider} from '../agenda/connection-notice.tsx';
import {useNavigation,type Surface} from './navigation.ts';
import type {Journey,JourneyState,HabitDraft} from './journey.ts';
import checkIcon from '../../../assets/icons/check.png';
import {DialogFocusScope} from '../../ui/dialog-focus.tsx';
import {openBrowserAsync} from 'expo-web-browser';
import {legalPageUrl,productOrigin} from '../../core/legal/legal-pages.ts';
import {DeleteConfirmation,HabitManagement,HabitReminderFields,type HabitReminderRow} from '../habits/management.tsx';
import {NegativeHabitRow,RelapseUndo} from '../habits/negative-controls.tsx';
import {HabitContributionSheet,HabitTypeFields,QuantitativeHabitRow,habitTargetNotices,type HabitType} from '../habits/quantity-controls.tsx';
import type {HabitSchedule} from '../../core/sync/protocol.ts';
import {DAILY_HABIT,sameHabitSchedule} from '../habits/domain/schedule.ts';
import {HabitDetail} from '../habits/detail.tsx';
import {HabitScheduleFields,habitScheduleDraft,habitScheduleLabel,habitScheduleNotices,parseHabitSchedule,type ScheduleDraft} from '../habits/schedule-controls.tsx';
import {parseHabitAmount} from '../habits/domain/quantitative.ts';
import {validReminderTimes} from '../habits/domain/reminder-times.ts';
import {NotificationDeniedNotice,NotificationPermissionSheet,NotificationSettings,useReminderSave} from './notification-controls.tsx';
import {SyncPill,SyncPanel,InitialCopy,itemStatus,taskStatus} from './sync-state.tsx';
import {TasksCard,tasksCardPriority} from '../tasks/briefing-card.tsx';
import {TasksScreen} from '../tasks/list.tsx';
import {TasksDoneScreen} from '../tasks/done.tsx';
import {DeletionUndo,TaskEditScreen} from '../tasks/edit.tsx';
import {TagsScreen} from '../tasks/tags.tsx';
import {ParentCompletionDialog,taskToggle} from '../tasks/subtasks.tsx';
import {SessionNotice,OpeningFailure} from './session-state.tsx';
import {ErrorReportsSection} from '../preferences/error-reports-section.tsx';
import {errorReports} from '../../core/telemetry/error-reports.ts';
import {AccountDataSettings,AccountDeletedNotice,DeleteAccountScreen} from './account-data.tsx';
import {AssistantFab,AssistantSettings,AssistantSheet} from '../assistant/assistant-sheet.tsx';
import {OwnKeyRow,OwnKeyScreen} from '../assistant/own-key-screen.tsx';
function AccountForm({journey,kind,reauth=false}:{journey:Journey;kind:'login'|'register';reauth?:boolean}) {
 const state=useSyncExternalStore(journey.subscribe,journey.state),nav=useNavigation(),t=useTheme();
 const [name,setName]=useState(''),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[show,setShow]=useState(false);
 const submit=()=>{void journey.authenticate(kind,email,password,name);};
 return <Page back={()=>{journey.clearError();nav.go(state.key?'briefing':'welcome');}}><SessionNotice state={state} journey={journey} showAuthentication={!reauth}/><Type size="title" semibold header>{reauth?pt.reauth:kind==='register'?pt.register:pt.login}</Type>{reauth&&<Type size="label" tone="secondary">{pt.reauthHelp}</Type>}
  {kind==='register'&&<Input label={pt.name} displayLabel={pt.displayName} value={name} onChangeText={setName} autoComplete="name" editable={!state.busy}/>}
  <Input label={pt.email} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" maxLength={254} editable={!state.busy}/>
  <View style={{gap:t.space.compact}}><Input label={pt.password} caption={kind==='register'?passwordStrength(password):undefined} value={password} onChangeText={setPassword} secureTextEntry={!show} autoComplete={kind==='register'?'new-password':'current-password'} autoCapitalize="none" autoCorrect={false} editable={!state.busy} onSubmitEditing={submit} accessory={<Button compact secondary textSize="label" label={show?pt.hide:pt.show} onPress={()=>setShow(!show)} style={{minWidth:t.metrics.passwordToggle,minHeight:t.metrics.input}}/>}/>
  {kind==='register'&&<Type size="status" tone="secondary" style={{lineHeight:t.typeSize.status*t.line.hint}}>{pt.passwordHint}</Type>}</View>
  {kind==='register'&&<Touch accessibilityRole="button" accessibilityLabel={pt.registrationNoticeLabel} dialogKey="register-privacy" onPress={()=>nav.setPrivacy(true)} style={{minHeight:t.metrics.touch,justifyContent:'center'}}><Type size="label" tone="secondary">{pt.registrationNotice.before}<Type size="label" style={{color:t.text.link,textDecorationLine:'underline'}}>{pt.registrationNotice.link}</Type>{pt.registrationNotice.after}</Type></Touch>}
  {state.error&&<Banner message={state.error} error/>}{!state.online&&<Banner message={pt.offlineAuth}/>}
  <Button label={state.busy?(kind==='register'?pt.creating:pt.loggingIn):(kind==='register'?pt.register:pt.login)} onPress={submit} busy={state.busy}/>
  {kind==='login'&&<Link center label={pt.forgotPassword} disabled={state.busy} onPress={()=>{journey.clearError();journey.passwordRecovery.request();}}/>}
  {!reauth&&<Link center label={kind==='register'?pt.hasAccount:pt.register} onPress={()=>{journey.clearError();nav.go(kind==='register'?'login':'register');}}/>}
 </Page>;
}
function Step({step}:{step:number}) {
 const t=useTheme();return <View style={{gap:t.space.small}}><Type size="caption" mono tone="secondary" style={{letterSpacing:t.metrics.sectionLetter}}>{pt.step(step)}</Type><View style={{flexDirection:'row',gap:t.space.compact}}>{[1,2].map(index=><View key={index} style={{flex:1,height:t.metrics.stepTrack,borderRadius:t.space.tiny,backgroundColor:index<=step?t.accent.fill:t.bg.track}}/>)}</View></View>;
}
function ExitOnboarding() {const nav=useNavigation(),t=useTheme();return <View style={{alignItems:'flex-end'}}><Touch accessibilityRole="button" accessibilityLabel={pt.logout} dialogKey="onboarding-logout" onPress={()=>nav.setLogout(true)} style={{minHeight:t.metrics.touch,justifyContent:'center'}}><Type size="label" tone="secondary" style={{textDecorationLine:'underline'}}>{pt.logout}</Type></Touch></View>;}
function TimeForm({journey,state,onConfirmed,editing=false}:{journey:Journey;state:JourneyState;onConfirmed?:()=>void;editing?:boolean}) {
 const nav=useNavigation(),t=useTheme(),[detected]=useState(()=>Intl.DateTimeFormat().resolvedOptions().timeZone),[timezone,setTimezone]=useState(editing||state.local!.step==='first_habit'?state.local!.profile.timeContext.timezone:detected),[hour,setHour]=useState(state.local!.profile.timeContext.dayStartHour),[more,setMore]=useState(hour>6);
 const presets=[...(detected&&!pt.timezones.some(item=>item.id===detected)?[{id:detected,label:detected}]:[]),...pt.timezones];
 const hours=Array.from({length:more?24:7},(_,index)=>index),rows=Array.from({length:Math.ceil(hours.length/t.metrics.hourColumns)},(_,index)=>hours.slice(index*t.metrics.hourColumns,(index+1)*t.metrics.hourColumns));
 return <Page variant="onboarding" back={editing?()=>{journey.clearError();nav.go('settings');}:undefined}><SessionNotice state={state} journey={journey}/>{!editing&&<Step step={1}/>}<Type size="title" semibold header accessibilityLabel={pt.onboarding}>{pt.onboardingTitle()}</Type><Type tone="secondary" style={{lineHeight:t.typeSize.body*t.line.onboarding}}>{pt.timeExplanation}</Type>
  <View style={{gap:t.space.compact}}><Input label={pt.timezone} editable={state.writable} value={timezone} onChangeText={setTimezone} autoCapitalize="none" autoCorrect={false}/><Type size="status" tone="secondary">{timezone===detected?pt.detectedTimezone:pt.timezoneHelp}</Type><View style={{flexDirection:'row',flexWrap:'wrap',gap:t.space.small}}>{presets.map(preset=><Touch key={preset.id} accessibilityRole="button" accessibilityLabel={pt.timezonePreset(preset.label,preset.id)} accessibilityState={{selected:timezone.trim()===preset.id,disabled:!state.writable}} disabled={!state.writable} onPress={()=>setTimezone(preset.id)} style={{minHeight:t.metrics.touch,paddingHorizontal:t.space.medium,paddingVertical:t.space.small,borderRadius:t.metrics.pillRadius,borderWidth:t.metrics.controlBorder,borderColor:timezone.trim()===preset.id?t.accent.text:t.border.interactive,backgroundColor:timezone.trim()===preset.id?t.bg.welcomeAccentSoft:t.bg.transparent,justifyContent:'center'}}><Type size="label">{preset.label}</Type></Touch>)}</View></View>
  <View style={{gap:t.space.small}}><Type size="label" semibold>{pt.dayStart}</Type><View style={{gap:t.space.compact}}>{rows.map((row,index)=><View key={index} style={{flexDirection:'row',gap:t.space.compact}}>{Array.from({length:t.metrics.hourColumns},(_,column)=>{const value=row[column];return value===undefined?<View key={column} style={{flex:1}}/>:<Touch key={value} accessibilityRole="radio" accessibilityLabel={pt.hour(value)} accessibilityState={{checked:hour===value,disabled:!state.writable}} disabled={!state.writable} onPress={()=>setHour(value)} style={{flex:1,minHeight:t.metrics.input,paddingVertical:t.space.small,borderWidth:t.metrics.controlBorder,borderRadius:t.radius.inner,borderColor:hour===value?t.accent.text:t.border.interactive,backgroundColor:hour===value?t.bg.welcomeAccentSoft:t.bg.transparent,alignItems:'center',justifyContent:'center'}}><Type size="label" mono>{pt.hour(value)}</Type></Touch>;})}</View>)}</View><Link label={more?pt.fewerHours:pt.otherHours} onPress={()=>setMore(!more)}/></View>
  <View style={{paddingVertical:t.space.controlGap,paddingHorizontal:t.space.medium,borderWidth:t.metrics.border,borderStyle:'dashed',borderColor:t.border.interactive,borderRadius:t.radius.inner}}><Type size="label">{pt.timezoneHint(hour)}</Type></View>
  {state.error&&<Banner message={state.error} error/>}<View style={{flex:1}}/><Button label={editing?pt.saveHabit:pt.continue} disabled={!state.writable} onPress={()=>{if(journey.confirmTime({timezone:timezone.trim(),dayStartHour:hour})) onConfirmed?.();}}/>{!editing&&<ExitOnboarding/>}
 </Page>;
}
function HabitEditor({journey,state,habitId}:{journey:Journey;state:JourneyState;habitId:string|null}) {
 const nav=useNavigation(),[initial]=useState(()=>state.local?.managementHabits.find(habit=>habit.habitId===habitId));
 if(!initial) return <Page><Back onPress={()=>{journey.clearError();nav.go('habits');}}/><Banner message={pt.habitUnavailable} error/></Page>;
 return <HabitForm journey={journey} state={state} onboarding={false} initial={{habitId:initial.habitId,title:initial.title,iconKey:initial.iconKey??null,
  colorToken:initial.colorToken??null,reminderTimes:[...(initial.reminderTimes??[])],
  schedule:initial.scheduleProposal?.schedule??initial.nextSchedule?.schedule??initial.schedule??DAILY_HABIT,
  ...(initial.negative?{negative:true}:{}),
  ...(initial.quantitative?{quantity:{targetAmount:pt.habitAmount(initial.targetProposal?.targetAmount??
   initial.quantitative.nextTarget?.targetAmount??initial.quantitative.target),unit:initial.quantitative.unit}}:{})}}/>;
}
function HabitForm({journey,state,onboarding,initial,onBackTime,draft}:{journey:Journey;state:JourneyState;onboarding:boolean;
 initial?:HabitDraft&{habitId:string;schedule:HabitSchedule;negative?:boolean;quantity?:{targetAmount:string;unit:string}};draft?:HabitDraft|undefined;onBackTime?:(draft:HabitDraft)=>void}) {
 const nav=useNavigation(),t=useTheme(),[baseline]=useState(initial),[title,setTitle]=useState(initial?.title??draft?.title??nav.draft),[icon,setIcon]=useState<string|null>(initial?initial.iconKey:draft?.iconKey??'meditation'),[color,setColor]=useState<string|null>(initial?initial.colorToken:draft?.colorToken??'accent'),[confirmDelete,setConfirmDelete]=useState(false);
 const current=baseline?state.local!.managementHabits.find(habit=>habit.habitId===baseline.habitId):undefined;
 // Q130/Q324: with a record, even one received while the form is open, the type and the unit go back to the stored ones.
 const baselineType:HabitType=baseline?.quantity?'quantitative':baseline?.negative?'negative':'binary',typeFixed=Boolean(baseline)&&current?.typeLocked!==false;
 const [chosenType,setHabitType]=useState<HabitType>(baselineType),habitType=typeFixed?baselineType:chosenType;
 const [targetAmount,setTargetAmount]=useState(initial?.quantity?.targetAmount??''),[chosenUnit,setUnit]=useState(initial?.quantity?.unit??''),unit=typeFixed?baseline?.quantity?.unit??'':chosenUnit;
 const correcting=Boolean(baseline)&&!typeFixed&&(habitType!==baselineType||habitType==='quantitative'&&unit.normalize('NFC').trim()!==baseline?.quantity?.unit);
 const [schedule,setSchedule]=useState<ScheduleDraft>(()=>habitScheduleDraft(initial?.schedule??DAILY_HABIT)),parsedSchedule=parseHabitSchedule(schedule);
 const validGoal=habitType==='binary'?parsedSchedule!==null:habitType==='negative'||Boolean(parseHabitAmount(targetAmount)&&unit.trim()&&Array.from(unit.trim()).length<=20);
 const [reminderRows,setReminderRows]=useState<HabitReminderRow[]>(()=> (initial?.reminderTimes??[]).map((time,id)=>({id,time})));
 const [checkedTimes,setCheckedTimes]=useState(false),reminderTimes=reminderRows.map(row=>row.time.trim()),validTimes=validReminderTimes(reminderTimes);
 const {saved,finish}=useReminderSave({journey,state},()=>{nav.setDraft('');nav.go(baseline?'habits':onboarding?'briefing':nav.formFrom);});
 const available=!baseline||Boolean(current),writable=state.writable&&available&&!saved;
 const canEditTarget=writable&&(correcting||current?.targetProposal?.replaceable!==false);
 const canEditSchedule=writable&&(correcting||current?.scheduleProposal?.replaceable!==false);
 const back=()=>{journey.clearError();if(saved) journey.dismissNotificationDeniedNotice();nav.go(baseline?'habits':nav.formFrom);};
 const save=()=>{
  if(!writable||!validGoal) return;
  if(!validTimes) {setCheckedTimes(true);return;}
  const targetChanged=!correcting&&habitType==='quantitative'&&baseline?.quantity&&parseHabitAmount(targetAmount)!==parseHabitAmount(baseline.quantity.targetAmount);
  const proposedSchedule=parsedSchedule??DAILY_HABIT,scheduleChanged=!correcting&&baseline&&habitType==='binary'&&!sameHabitSchedule(proposedSchedule,baseline.schedule);
  const committed=baseline?journey.edit(baseline.habitId,baseline,{title,iconKey:icon,colorToken:color,reminderTimes},targetChanged?targetAmount:undefined,scheduleChanged?proposedSchedule:undefined,
    !correcting?undefined:habitType==='quantitative'?{habitType,targetAmount,unit}:habitType==='binary'?{habitType,schedule:proposedSchedule}:{habitType}):
   journey.create(title,icon!,color!,onboarding,reminderTimes,habitType==='quantitative'?{targetAmount,unit}:undefined,habitType==='binary'?proposedSchedule:DAILY_HABIT,habitType==='negative');
  if(committed) finish(!onboarding&&reminderTimes.length>0);
 };
 const keys=[...habitPickerIcons,...(baseline?.iconKey&&Object.hasOwn(habitIcons,baseline.iconKey)&&!habitPickerIcons.includes(baseline.iconKey as HabitIcon)?[baseline.iconKey as HabitIcon]:[])],colors=[...Object.keys(habitPickerColors),...(baseline?.colorToken&&Object.hasOwn(t.habitColors,baseline.colorToken)&&!Object.hasOwn(habitPickerColors,baseline.colorToken)?[baseline.colorToken]:[])],{fontScale}=useWindowDimensions();
 return <><Page hidden={confirmDelete} variant={onboarding?'onboarding':'habit'} footer={onboarding?undefined:<Footer surface="habits" go={nav.go}/>} back={onboarding?undefined:back}><SessionNotice state={state} journey={journey}/>{onboarding&&<Step step={2}/>}<Type size="title" semibold header>{baseline?pt.editHabit:onboarding?pt.firstHabit:pt.newHabit}</Type>{(onboarding||Boolean(baseline))&&<Type tone="secondary" style={{lineHeight:t.typeSize.body*t.line.onboarding}}>{baseline?pt.editExplanation:pt.habitExplanation}</Type>}
  {onboarding&&<View style={{flexDirection:'row',flexWrap:'wrap',gap:t.space.small}}>{pt.suggestions.map(suggestion=><Touch key={suggestion.title} accessibilityRole="button" accessibilityLabel={pt.suggestionLabel(suggestion.title,habitGlyph(suggestion.icon))} accessibilityState={{selected:title===suggestion.title,disabled:!writable}} disabled={!writable} onPress={()=>{setTitle(suggestion.title);setIcon(suggestion.icon);}} style={{minHeight:t.metrics.touch,paddingHorizontal:t.space.inputInset,paddingVertical:t.space.small,borderRadius:t.metrics.pillRadius,borderWidth:t.metrics.controlBorder,borderColor:title===suggestion.title?t.accent.text:t.border.interactive,backgroundColor:title===suggestion.title?t.bg.welcomeAccentSoft:t.bg.transparent,justifyContent:'center'}}><Type size="context">{pt.suggestionLabel(suggestion.title,habitGlyph(suggestion.icon))}</Type></Touch>)}</View>}
  <Input label={pt.habitName} displayLabel={onboarding?pt.habitName:pt.name} caption={pt.habitCount(Array.from(title).length)} value={title} onChangeText={setTitle} onSubmitEditing={save} editable={writable}/>
  {!onboarding&&<><HabitTypeFields type={habitType} writable={writable} fixed={typeFixed} streaks={state.local?.profile.streaksEnabled!==false} onChange={setHabitType}/>
  {baseline&&<View accessibilityLiveRegion="polite"><Type size="status" tone="secondary">{typeFixed?pt.habitTypeFixed:correcting?pt.habitTypeRestart:pt.habitTypeEditable}</Type></View>}
  {habitType==='binary'&&<><HabitScheduleFields schedule={schedule} writable={canEditSchedule} onChange={setSchedule} editing={Boolean(baseline)&&!correcting} current={correcting?undefined:current?.schedule}/>
   {current&&!correcting&&<View style={{gap:t.space.tiny}}>
    <Type size="status" tone="secondary">{pt.habitScheduleCurrent(habitScheduleLabel(current.schedule??DAILY_HABIT))}</Type>
    {habitScheduleNotices(current).map(message=><Type key={message} size="status" tone="secondary">{message}</Type>)}
   </View>}</>}
  {habitType==='quantitative'&&<><Input label={pt.habitTarget} value={targetAmount} onChangeText={setTargetAmount}
    editable={canEditTarget} keyboardType="decimal-pad" maxLength={13}
    caption={targetAmount&&!parseHabitAmount(targetAmount)?pt.invalidHabitAmount:baseline&&canEditTarget&&!correcting?pt.habitTargetHelp:undefined}/>
   {current?.quantitative&&!correcting&&<View style={{gap:t.space.tiny}}>
    <Type size="status" tone="secondary">{pt.habitTargetCurrent(current.quantitative.target,current.quantitative.unit)}</Type>
    {habitTargetNotices(current).map(message=><Type key={message} size="status" tone="secondary">{message}</Type>)}
   </View>}
   <Input label={pt.habitUnit} value={unit} onChangeText={setUnit} editable={writable&&!typeFixed} maxLength={40}
    caption={Array.from(unit.trim()).length>20?pt.invalidHabitUnit:undefined}/></>}
  <View style={{gap:t.space.small}}><Type size="label" semibold>{pt.icon}</Type>{Array.from({length:Math.ceil(keys.length/t.metrics.iconColumns)},(_,index)=>keys.slice(index*t.metrics.iconColumns,(index+1)*t.metrics.iconColumns)).map((row,index)=><View key={index} style={{flexDirection:'row',gap:t.space.compact}}>{row.map(key=><Touch key={key} accessibilityRole="radio" accessibilityLabel={pt.icons[key]} disabled={!writable} accessibilityState={{checked:icon===key,disabled:!writable}} onPress={()=>setIcon(key)} style={{flex:1,minHeight:t.metrics.button,borderRadius:t.radius.inner,borderWidth:t.metrics.controlBorder,borderColor:icon===key?t.accent.text:t.border.interactive,backgroundColor:icon===key?t.bg.welcomeAccentSoft:t.bg.transparent,alignItems:'center',justifyContent:'center'}}><Type size="section">{habitIcons[key]}</Type></Touch>)}{Array.from({length:t.metrics.iconColumns-row.length},(_,column)=><View key={column} style={{flex:1}}/>)}</View>)}</View>
  <View style={{gap:t.space.small}}><Type size="label" semibold>{pt.color}</Type>{Array.from({length:Math.ceil(colors.length/t.metrics.iconColumns)},(_,index)=>colors.slice(index*t.metrics.iconColumns,(index+1)*t.metrics.iconColumns)).map((row,index)=><View key={index} style={{flexDirection:'row',gap:t.space.compact}}>{row.map(key=><Touch key={key} accessibilityRole="radio" accessibilityLabel={pt.colors[key as keyof typeof pt.colors]} disabled={!writable} accessibilityState={{checked:color===key,disabled:!writable}} onPress={()=>setColor(key)} style={{flex:1,minHeight:t.metrics.colorChoice,paddingVertical:t.space.small,gap:t.space.micro,borderRadius:t.radius.inner,borderWidth:t.metrics.controlBorder,borderColor:color===key?t.habitColor(key):t.border.interactive,backgroundColor:color===key?t.habitSoft(t.habitColor(key)):t.bg.transparent,alignItems:'center',justifyContent:'center'}}><View accessible={false} style={{width:t.metrics.colorDot,height:t.metrics.colorDot,borderRadius:t.metrics.swatchRadius,backgroundColor:Object.hasOwn(habitPickerColors,key)?habitPickerColors[key as keyof typeof habitPickerColors]:t.habitColors[key as HabitColor]}}/><Type size="tab" style={{textAlign:'center'}}>{pt.colors[key as keyof typeof pt.colors]}</Type></Touch>)}{Array.from({length:t.metrics.iconColumns-row.length},(_,column)=><View key={column} style={{flex:1}}/>)}</View>)}</View></>}
  {baseline&&((icon!==null&&!Object.hasOwn(habitIcons,icon))||(color!==null&&!Object.hasOwn(t.habitColors,color)&&!Object.hasOwn(habitPickerColors,color)))&&<Type size="label" tone="secondary">{pt.metadataPreserved}</Type>}
  {!onboarding&&<View style={{flexDirection:'row',alignItems:'center',gap:t.space.controlGap,paddingVertical:t.space.medium,paddingHorizontal:t.space.inputInset,borderWidth:t.metrics.border,borderStyle:'dashed',borderColor:t.habitColor(color),backgroundColor:t.habitSoft(t.habitColor(color)),borderRadius:t.radius.inner}}><View accessible={false} style={{width:t.space.small,height:t.space.small,borderRadius:t.metrics.pillRadius,backgroundColor:t.habitColor(color)}}/><Type size="tile">{habitGlyph(icon)}</Type><View style={{flex:1,flexDirection:fontScale>t.metrics.reflowScale?'column':'row',alignItems:fontScale>t.metrics.reflowScale?'flex-start':'center',gap:t.space.medium}}><Type style={{flex:fontScale>t.metrics.reflowScale?undefined:1,lineHeight:t.typeSize.body*t.line.row}}>{title.trim()||pt.habitExample}</Type><Type size="caption" mono tone="secondary" >{habitType!=='binary'?habitScheduleLabel(DAILY_HABIT):parsedSchedule?habitScheduleLabel(parsedSchedule):
   schedule.scheduleKind==='interval'?pt.habitScheduleInterval:schedule.scheduleKind==='times_per_week'?pt.habitScheduleWeekly:pt.habitScheduleWeekdays}</Type></View></View>}
  {!onboarding&&<><HabitReminderFields rows={reminderRows} writable={writable} invalid={checkedTimes&&!validTimes} update={setReminderRows}/>
   <NotificationDeniedNotice journey={journey} state={state}/></>}
  {onboarding&&<View style={{flex:1}}/>}
  {!available&&<Banner message={pt.habitUnavailable} error/>}{state.error&&<Banner message={state.error} error/>}<Button dialogKey="habit-save" label={baseline?pt.saveHabit:onboarding?pt.firstHabitAction:pt.createHabit} disabled={!writable||!title.trim()||!validGoal} onPress={save}/>
  {/* Q300: archiving is reversible, so it needs no confirmation; management offers Desfazer. */}
  {baseline&&<Button label={pt.archiveHabit} secondary disabled={!writable} onPress={()=>{journey.clearError();if(journey.archiveHabit(baseline.habitId)) nav.go('habits');}}/>}
  {baseline&&<Button dialogKey={'delete:'+baseline.habitId} label={pt.deleteHabit} secondary disabled={!writable} onPress={()=>{journey.clearError();setConfirmDelete(true);}}/>}
  {onboarding&&<><Link center label={pt.skip} disabled={!state.writable} onPress={()=>journey.skip()}/><Link center label={pt.back} onPress={()=>{nav.setDraft(title);onBackTime?.({title,iconKey:icon,colorToken:color});}}/><ExitOnboarding/></>}
 </Page>{confirmDelete&&baseline&&<DeleteConfirmation journey={journey} state={state} habit={baseline} close={()=>setConfirmDelete(false)} deleted={()=>{setConfirmDelete(false);nav.go('habits');}}/>}</>;
}
const formatters=new Map<string,{hour:Intl.DateTimeFormat;date:Intl.DateTimeFormat}>();
function briefingFormatters(timeZone:string) {
 let cached=formatters.get(timeZone);
 if(!cached) {cached={hour:new Intl.DateTimeFormat('en-US',{timeZone,hour:'numeric',hourCycle:'h23'}),date:new Intl.DateTimeFormat('pt-BR',{timeZone,weekday:'long',day:'numeric',month:'long'})};formatters.set(timeZone,cached);}
 return cached;
}
const HabitRow=memo(function HabitRow({habitId,title,done,iconKey,colorToken,limitReached,streak,weekly,weeklyStreak=false,writable,status,journey,index}:{habitId:string;title:string;done:boolean;iconKey:string|null|undefined;colorToken:string|null|undefined;limitReached:boolean;streak:number;weekly?:{done:number;quota:number;earnsXp:boolean}|undefined;weeklyStreak?:boolean;writable:boolean;status:string;journey:Journey;index:number}) {
 useLayoutEffect(()=>{performanceMark('toggle.react');},[done]);
 const t=useTheme(),color=t.habitColor(colorToken),hasCustomColor=Boolean(colorToken&&Object.hasOwn(t.habitColors,colorToken));
 // Q132/Q289: a met weekly quota collapses the row; it stays tappable for today and an extra earns no XP.
 const collapsed=Boolean(weekly&&weekly.done>=weekly.quota),withoutXp=limitReached||Boolean(weekly&&!weekly.earnsXp);
 // An extra beyond the weekly quota shares the server outcome of the daily cap; only the daily cap shows its notice.
 const overQuota=Boolean(weekly&&weekly.done>weekly.quota);
 const progress=weekly?(collapsed?pt.habitWeekDone(weekly.done,weekly.quota):pt.habitWeekProgress(weekly.done,weekly.quota)):undefined;
 const streakText=streak>0?(weeklyStreak?pt.habitWeekStreakHint(streak,done):pt.habitStreakHint(streak,done)):pt.toggleHint(done);
 return <Touch testID={performanceTest?(done?'ritmo.perf.habit.done':'ritmo.perf.habit.open'):undefined} accessibilityRole="checkbox" accessibilityLabel={pt.habitLabel(title,done)} accessibilityHint={progress?progress+'. '+streakText:streakText} accessibilityState={{checked:done,disabled:!writable}} disabled={!writable} dimWhenDisabled={false} onPress={event=>{performanceMark('toggle.handler',event?.nativeEvent?.timestamp);journey.toggle(habitId,done);}} style={{minHeight:t.metrics.habitRow,paddingVertical:t.space.compact,gap:t.space.controlGap,flexDirection:'row',alignItems:'center',borderTopWidth:index?t.metrics.border:t.space.none,borderTopColor:t.border.decorative}}>
  <View accessible={false} importantForAccessibility="no-hide-descendants" style={{opacity:writable?1:t.metrics.disabledOpacity,width:t.metrics.touch,minHeight:t.metrics.touch,marginLeft:-t.space.small,alignItems:'center',justifyContent:'center'}}><View style={{width:t.metrics.check,height:t.metrics.check,borderRadius:t.radius.check,borderWidth:t.metrics.controlBorder,borderColor:done||hasCustomColor?color:t.border.interactive,backgroundColor:done?color:t.bg.transparent,alignItems:'center',justifyContent:'center'}}><Image source={checkIcon} tintColor={done?t.text.onAccent:t.bg.transparent} style={{width:t.space.large,height:t.space.large}}/></View></View>
  <Type size="tile">{habitGlyph(iconKey)}</Type><View style={{flex:1,gap:t.space.tiny}}>{collapsed?<Type tone="secondary" style={{lineHeight:t.typeSize.body*t.line.row}}>{title}</Type>:<Type style={{lineHeight:t.typeSize.body*t.line.row}}>{title}</Type>}{progress&&<Type size="caption" mono tone="secondary">{progress}</Type>}{(!collapsed||done||status!==pt.operationStates.acknowledged)&&<Type size="caption" mono tone="secondary">{status===pt.operationStates.acknowledged?(done?(withoutXp?pt.habitDoneWithoutXp:pt.habitDone):pt.habitIdle):status}</Type>}{streak>0&&<Type size="caption" mono tone="secondary">{weeklyStreak?pt.habitWeekStreak(streak):pt.habitStreak(streak)}</Type>}{limitReached&&done&&!overQuota&&<Type size="caption" mono tone="secondary">{pt.xpLimit}</Type>}</View>
 </Touch>;
});
function CardTitle({xp=false,count}:{xp?:boolean;count?:string}) {const t=useTheme();return <View style={{flexDirection:'row',gap:t.space.controlGap,alignItems:'center'}}><Type>{xp?pt.symbols.xp:pt.symbols.habits}</Type><Type semibold header style={{flex:1}}>{xp?pt.xp:pt.todayHabits}</Type>{count!==undefined&&<Type size="status" mono tone="secondary">{count}</Type>}</View>;}
function HabitsCard({state,journey}:{state:JourneyState;journey:Journey}) {
 const local=state.local!,t=useTheme(),openQuantity=useNavigation(nav=>nav.openQuantity);
 // A met weekly quota leaves nothing pending today (Q132).
 const done=local.habits.filter(habit=>habit.done||habit.weekly&&habit.weekly.done>=habit.weekly.quota).length;
 return <Card style={{gap:t.space.none,paddingBottom:t.space.compact}}><View testID={performanceTest?'ritmo.perf.local-cards':undefined} style={{marginBottom:t.space.micro}}><CardTitle count={pt.ratio(done,local.habits.length)}/></View>
  {local.habits.map((habit,index)=>{
   const streak=local.profile.streaksEnabled===false?0:local.streaks.habits.get(habit.habitId)??0;
   return habit.negative?<NegativeHabitRow key={habit.habitId} habit={{...habit,negative:habit.negative}} index={index} journey={journey}
    streak={local.profile.streaksEnabled===false?null:streak} writable={state.writable} status={itemStatus(state,habit.habitId,state.day??undefined)}/>:
    habit.quantitative?<QuantitativeHabitRow key={habit.habitId} habit={{...habit,quantitative:habit.quantitative}}
    index={index} streak={streak} writable={state.writable} status={itemStatus(state,habit.habitId,state.day??undefined)}
    open={()=>{journey.clearError();openQuantity(habit.habitId);}}/>:
    <HabitRow key={habit.habitId} index={index} habitId={habit.habitId} title={habit.title} done={habit.done} iconKey={habit.iconKey}
      colorToken={habit.colorToken} limitReached={habit.limitReached} streak={streak} weekly={habit.weekly}
      weeklyStreak={local.streaks.weeklyHabits.has(habit.habitId)} writable={state.writable}
      status={itemStatus(state,habit.habitId,state.day??undefined)} journey={journey}/>;
  })}
 </Card>;
}
function NoDue() {return <Card><CardTitle/><Type size="tile" semibold header>{pt.noDueTitle}</Type><Type size="context" tone="secondary">{pt.noDueBody}</Type></Card>;}
/**
 * Spec/08 §7 item 1: the first use offers three actions. Q334: the Briefing never invites to connect the Agenda, so the
 * third is a ready habit suggestion created in one tap (Pedro, 20/12/2026).
 */
const FIRST_USE_SUGGESTION=pt.suggestions.find(suggestion=>suggestion.icon==='water')!;
function Empty({create,addTask,suggest,writable}:{create:()=>void;addTask:()=>void;suggest:()=>void;writable:boolean}) {
 const t=useTheme();
 return <Card style={{gap:t.space.none,paddingBottom:t.space.compact}}><CardTitle count={pt.ratio(0,0)}/><View style={{gap:t.space.controlGap,paddingTop:t.space.compact,paddingBottom:t.space.inputInset}}>
  <Type size="context" tone="secondary" header>{pt.emptyTitle}</Type>
  <Button secondary label={pt.firstHabitCreate} onPress={create} style={{minHeight:t.metrics.input}}/>
  <Button secondary label={pt.firstUseSuggestion(FIRST_USE_SUGGESTION.title)} disabled={!writable} onPress={suggest} style={{minHeight:t.metrics.input}}/>
  <Button secondary label={pt.firstUseTask} onPress={addTask} style={{minHeight:t.metrics.input}}/>
 </View></Card>;
}
function Footer({surface,go}:{surface:Surface;go:(surface:Surface)=>void}) {
 const t=useTheme();return <View style={{backgroundColor:t.bg.tab,borderTopWidth:t.metrics.border,borderTopColor:t.border.decorative}}><View style={{flexDirection:'row',width:t.metrics.full,maxWidth:t.metrics.contentMaxWidth,alignSelf:'center',paddingHorizontal:t.space.medium,paddingTop:t.space.compact}}>{(['briefing','agenda','tasks','habits','settings'] as const).map(tab=><Touch accessibilityRole="tab" accessibilityLabel={pt[tab]} accessibilityState={{selected:tab===surface}} onPress={()=>go(tab)} key={tab} style={{flex:1,minHeight:t.metrics.touch,minWidth:t.metrics.touch,paddingHorizontal:t.space.micro,alignItems:'center',justifyContent:'center',gap:t.metrics.tabGap}}><Type size="lead" tone={tab===surface?'accent':'secondary'} style={{lineHeight:t.metrics.tabIcon}}>{pt.tabSymbols[tab]}</Type><Type size="tab" semibold fit tone={tab===surface?'accent':'secondary'}>{pt[tab]}</Type></Touch>)}</View></View>;
}
function ProfileRow({label,value,index}:{label:string;value:string;index:number}) {const t=useTheme();return <View style={{minHeight:t.metrics.profileRow,flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:t.space.medium,paddingVertical:t.space.compact,borderTopWidth:index?t.metrics.border:t.space.none,borderTopColor:t.border.decorative}}><Type size="context" tone="secondary" style={{flexGrow:1,minWidth:t.metrics.profileLabel}}>{label}</Type><Type size="context" style={{flexShrink:1}}>{value}</Type></View>;}
function Dashboard({state,journey,surface}:{state:JourneyState;journey:Journey;surface:Surface}) {
 const nav=useNavigation(),t=useTheme(),local=state.local!,create=()=>{journey.clearError();nav.create();};
 // The permission notice shows once, next to the reminder that was just saved.
 const [noticeAt,setNoticeAt]=useState<'streak'|'briefing'>('streak'),deniedNotice=<NotificationDeniedNotice journey={journey} state={state}/>;
 // Q362: on a day with nothing due the day-off card takes the place of "nenhum hábito devido".
 const provider:BriefingCardProvider={id:'habits.today',module:'habits',priority:data=>briefingDay(data.state).off&&!data.state.local!.habits.length?null:100,
  render:data=>data.state.local!.habits.length?<HabitsCard state={data.state} journey={journey}/>:
  // Q134: archived habits are not waiting for their start day; with none active the Briefing invites a new one.
  data.state.local!.managementHabits.some(habit=>!habit.archived)?<NoDue/>:
   <Empty create={data.create} addTask={()=>{journey.clearError();nav.createTask();}} writable={data.state.writable}
    suggest={()=>{journey.clearError();journey.create(FIRST_USE_SUGGESTION.title,FIRST_USE_SUGGESTION.icon,'accent',false);}}/>};
 // Q205: the tasks card is always present; it only moves down when nothing is due.
 const tasksProvider:BriefingCardProvider={id:'tasks.today',module:'tasks',priority:data=>tasksCardPriority(data.state.local!.tasks),
  render:data=><TasksCard tasks={data.state.local!.tasks} writable={data.state.writable} status={id=>taskStatus(data.state,id)} create={title=>journey.createTask(title)} toggle={taskToggle(journey,data.state)} open={()=>{journey.clearError();nav.go('tasks');}}/>};
 const fmt=briefingFormatters(local.profile.timeContext.timezone),now=new Date(state.instant);
 const hour=Number(fmt.hour.format(now));
 const greeting=pt.greeting(hour<12?'morning':hour<18?'afternoon':'evening',local.profile.displayName);
 const date=fmt.date.format(now).replace('-feira','').toLocaleUpperCase('pt-BR');
 return <Page briefing footer={<Footer surface={surface} go={nav.go}/>}><SessionNotice state={state} journey={journey}/>
  {surface!=='settings'&&<NotificationDeniedNotice journey={journey} state={state}/>}
  {surface==='settings'?<><Type size="title" semibold header style={{paddingTop:t.space.micro,paddingHorizontal:t.space.tiny}}>{pt.settings}</Type><View style={{gap:t.space.small}}><Type size="caption" mono medium header tone="secondary" style={{letterSpacing:t.metrics.sectionLetter,marginHorizontal:t.space.micro}}>{pt.profile}</Type><Card decorated={false} style={{paddingHorizontal:t.space.inputInset,paddingVertical:t.space.tiny,gap:t.space.none}}><ProfileRow label={pt.name} value={local.profile.displayName} index={0}/><ProfileRow label={pt.timezone} value={local.profile.timeContext.timezone} index={1}/><ProfileRow label={pt.dayStart} value={pt.hour(local.profile.timeContext.dayStartHour)} index={2}/><Touch accessibilityRole="button" accessibilityLabel={pt.editTimeContext} disabled={!state.writable} accessibilityState={{disabled:!state.writable}} onPress={()=>{journey.clearError();nav.go('time');}} style={{minHeight:t.metrics.preferenceRow,paddingVertical:t.space.small,flexDirection:'row',alignItems:'center',borderTopWidth:t.metrics.border,borderTopColor:t.border.decorative,gap:t.space.medium}}><Type style={{flex:1,color:t.text.link}}>{pt.editTimeContext}</Type><Type tone="secondary" style={{opacity:state.writable?1:t.metrics.disabledOpacity}}>{pt.symbols.chevron}</Type></Touch></Card></View><AppearanceSection/><NotificationSettings journey={journey} state={state}/>
   <BriefingSettings time={briefingTimeOf(local.profile)} writable={state.writable} onTimeChange={value=>{setNoticeAt('briefing');return journey.setBriefingTime(value);}}
    openCards={()=>{journey.clearError();nav.go('briefingCards');}} notice={noticeAt==='briefing'?deniedNotice:null}/><StreakSettings enabled={local.profile.streaksEnabled??true} writable={state.writable} remaining={local.streaks.monthlyRemaining} achievements={local.achievements} reminderTime={local.profile.streakReminderTime??null}
    onChange={value=>journey.setStreaksEnabled(value)} onReminderChange={value=>{setNoticeAt('streak');return journey.setStreakReminderTime(value);}}
    notice={noticeAt==='streak'?deniedNotice:null}/><AgendaSettings state={state} actions={{connect:()=>{void journey.connectGoogle();},disconnect:()=>{void journey.disconnectGoogle();},dismiss:()=>journey.dismissAgendaNotice(),select:(calendarId,selected)=>{journey.selectCalendar(calendarId,selected);}}}/><AssistantSettings assistant={journey.assistant} state={state}><OwnKeyRow assistant={journey.assistant} open={()=>{journey.clearError();nav.go('assistantKey');}}/></AssistantSettings><View style={{gap:t.space.small}}><Type size="caption" mono medium header tone="secondary" style={{letterSpacing:t.metrics.sectionLetter,marginHorizontal:t.space.micro}}>{pt.app}</Type><Card decorated={false} style={{paddingHorizontal:t.space.inputInset,paddingVertical:t.space.tiny,gap:t.space.none}}><View style={{paddingVertical:t.space.small,minHeight:t.metrics.preferenceRow,gap:t.space.small}}><View style={{gap:t.space.tiny}}><Type>{pt.sync}</Type><Type size="caption" mono tone="secondary">{state.remote}</Type></View><Button dialogKey="settings-sync" compact secondary label={pt.syncDetails} onPress={()=>nav.go('sync')}/></View>{state.remote!==pt.synced&&<Touch accessibilityRole="button" accessibilityLabel={pt.retry} disabled={!state.canRetry} accessibilityState={{disabled:!state.canRetry}} onPress={()=>{void journey.retry();}} style={{minHeight:t.metrics.preferenceRow,paddingVertical:t.space.small,justifyContent:'center',borderTopWidth:t.metrics.border,borderTopColor:t.border.decorative}}><Type style={{color:state.canRetry?t.text.link:t.text.secondary}}>{pt.retry}</Type></Touch>}<Touch accessibilityRole="button" accessibilityLabel={pt.privacy} dialogKey="settings-privacy" onPress={()=>nav.setPrivacy(true)} style={{minHeight:t.metrics.preferenceRow,paddingVertical:t.space.small,flexDirection:'row',alignItems:'center',borderTopWidth:t.metrics.border,borderTopColor:t.border.decorative,gap:t.space.medium}}><Type style={{flex:1}}>{pt.privacy}</Type><Type tone="secondary">{pt.symbols.chevron}</Type></Touch></Card></View><AccountDataSettings state={state} journey={journey} openDeletion={()=>{journey.clearError();journey.clearDeletionProblem();nav.go('deleteAccount');}}/><ErrorReportsSection/><Button dialogKey="settings-logout" label={pt.logout} secondary onPress={()=>nav.setLogout(true)}/></>:
  <><View testID={performanceTest?'ritmo.perf.briefing':undefined} style={{paddingTop:t.space.micro,paddingHorizontal:t.space.tiny,gap:t.space.compact}}><Type size="caption" mono tone="secondary" style={{letterSpacing:t.metrics.stepLetter}}>{date}</Type><Type size="title" semibold header style={{lineHeight:t.typeSize.title*t.line.briefing}}>{greeting}</Type><LevelSummary totalXp={local.totalXp} status={<>{local.profile.streaksEnabled!==false&&<GlobalStreak count={local.streaks.global}/>}<SyncPill compact state={state}/></>}/>{local.pendingCount>0&&<Type size="caption" mono tone="secondary">{pt.xpProvisional}</Type>}</View>
   {local.profile.streaksEnabled!==false&&local.streaks.recent&&<StreakProtectionNotice {...local.streaks.recent}/>}
   <RelapseUndo state={state} journey={journey}/>
   <BriefingCards providers={[timezoneCard,welcomeBackCard,agendaCardProvider(()=>{journey.clearError();nav.go('agenda');}),
    agendaReconnectProvider({reconnect:()=>{void journey.connectGoogle();},dismiss:()=>journey.dismissAgendaNotice()}),
    agendaFailuresProvider({giveAccess:()=>{void journey.giveEventAccess();},retry:eventId=>{journey.retryEvent(eventId);},discard:eventId=>{journey.discardEvent(eventId);},dismiss:()=>journey.dismissAgendaNotice()}),provider,tasksProvider,dayClosingProvider,dayOffProvider]}
    layout={briefingLayoutOf(local.profile)} context={{state,create,toggle:(id,done)=>journey.toggle(id,done),
    timezone:{update:()=>journey.updateTimezone(),keep:()=>journey.keepTimezone(),dismiss:()=>journey.dismissTimezoneNotice()}}}/>
  </>}
  {state.error&&<Banner message={state.error} error/>}
 </Page>;
}
function LegalLinks() {
 const [failed,setFailed]=useState(false),origin=productOrigin();
 const links=([['privacidade',pt.openPrivacyPolicy],['termos',pt.openTerms]] as const).map(([page,label])=>[legalPageUrl(origin,page),label] as const).filter((link):link is readonly [string,string]=>link[0]!==null);
 if(!links.length)return null;
 return <>{links.map(([url,label])=><Button key={url} secondary label={label} onPress={()=>{setFailed(false);openBrowserAsync(url).catch(()=>setFailed(true));}}/>)}{failed&&<Banner message={pt.legalOpenFailure} error/>}</>;
}
function Sheets({journey}:{journey:Journey}) {
 const nav=useNavigation(),open=nav.privacy||nav.logout;
 return <Sheet visible={open} onClose={()=>{nav.setPrivacy(false);nav.setLogout(false);}} label={nav.privacy?pt.privacyTitle:pt.logoutTitle}><Type tone="secondary">{nav.privacy?pt.privacyBody:pt.logoutBody}</Type>
  {nav.privacy?<><LegalLinks/><Button label={pt.close} onPress={()=>nav.setPrivacy(false)}/></>:<><Button label={pt.logout} onPress={()=>{nav.setLogout(false);void journey.logout();}}/><Button label={pt.cancel} secondary onPress={()=>nav.setLogout(false)}/></>}
 </Sheet>;
}

export function JourneyView({journey}:{journey:Journey}) {
 const state=useSyncExternalStore(journey.subscribe,journey.state),reset=useSyncExternalStore(journey.passwordRecovery.subscribe,journey.passwordRecovery.state),nav=useNavigation(),t=useTheme(),[timeBack,setTimeBack]=useState<string|null>(null),[firstDraft,setFirstDraft]=useState<{key:string|null;draft:HabitDraft}|null>(null);
 const focusScope=useCallback(()=>{const current=journey.state();return JSON.stringify([current.key,current.gate,!!journey.passwordRecovery.state().view]);},[journey]);
 useEffect(()=>{if(state.gate==='account'||state.gate==='initial') AccessibilityInfo.announceForAccessibility(state.remote);},[state.remote,state.key,state.gate]);
 useEffect(()=>nav.bind(state.key,state.gate),[state.key,state.gate,nav.bind]);
 const surface=nav.key===state.key&&nav.gate===state.gate?nav.surface:state.key?'briefing':'welcome';
 useEffect(()=>{errorReports()?.screen(surface);},[surface]);
 const readyForNotification=!reset.view&&state.gate==='account'&&state.local?.step==='complete'&&nav.key===state.key&&nav.gate==='account'&&
  !nav.privacy&&!nav.logout&&surface!=='sync'&&!state.notificationPrompt&&!state.notificationOfferPending;
 useEffect(()=>{
  if(!readyForNotification) return;
  return journey.subscribeNotificationTap(target=>{
   const current=journey.state(),navigation=useNavigation.getState();
   if(current.key!==state.key||current.gate!=='account'||navigation.key!==current.key) return;
   if(target.kind==='briefing') navigation.go('briefing');
   else if(target.kind==='habit.quantity') {journey.clearError();navigation.openQuantity(target.habitId);}
   else if(current.local?.taskDetails.tasks.some(task=>task.taskId===target.taskId)) navigation.editTask(target.taskId);
  });
 },[journey,readyForNotification,state.key]);
 useEffect(()=>{const subscription=BackHandler.addEventListener('hardwareBackPress',()=>{
  if(reset.view){journey.passwordRecovery.close();return true;}
  // taskEdit owns its back (confirmation of unsaved changes, issue 04).
  if(['register','login','create','reauth','edit','sync','time','tasksDone','tags','habitDetail','deleteAccount','briefingCards','assistantKey'].includes(surface)) {journey.clearError();nav.go(state.key?(surface==='edit'||surface==='habitDetail'?'habits':surface==='create'?nav.formFrom:surface==='time'||surface==='deleteAccount'||surface==='briefingCards'||surface==='assistantKey'?'settings':surface==='tasksDone'||surface==='tags'?'tasks':'briefing'):'welcome');return true;}return false;
 });return ()=>subscription.remove();},[surface,state.key,journey,nav.go,reset.view]);
 let content;
 if(state.gate==='database') content=<OpeningFailure key={state.recovery!.scope} journey={journey} state={state}/>;
 else if(state.gate==='logout') content=<Page><Type size="title" semibold header>{state.busy?pt.loggingOut:pt.logoutIncomplete}</Type><Type tone="secondary">{pt.logoutLocked}</Type>{state.error&&<Banner message={state.error} error/>}<Button label={pt.finishLogout} busy={state.busy} onPress={()=>{void journey.retry();}}/></Page>;
 else if(state.gate==='initial'&&surface!=='reauth'&&!reset.view) content=<InitialCopy journey={journey} state={state}/ >;
 else if(reset.view) content=<PasswordRecoveryScreen key={reset.view} journey={journey} state={state} login={()=>{nav.setPrivacy(false);nav.setLogout(false);nav.go(state.key?'reauth':'login');}}/>;
 else if(surface==='register'||surface==='login'||surface==='reauth') content=<AccountForm key={state.key} journey={journey} kind={surface==='register'?'register':'login'} reauth={surface==='reauth'}/>;
 else if(state.gate==='entry') content=<Page variant="welcome"><SessionNotice state={state} journey={journey}/>{state.accountDeleted&&<AccountDeletedNotice journey={journey}/>}<View style={{flex:1,minHeight:t.metrics.welcomeMin,justifyContent:'center',gap:t.space.large}}><View style={{width:t.metrics.brandMark,height:t.metrics.brandMark,borderRadius:t.radius.card,backgroundColor:t.bg.transparent,borderWidth:t.metrics.controlBorder,borderColor:t.accent.fill,boxShadow:[{offsetX:t.space.none,offsetY:t.space.none,blurRadius:t.metrics.logoGlow,color:t.accent.line}],alignItems:'center',justifyContent:'center'}}><Decoration corners={false}/><Type size="title" mono bold tone="accent">{pt.symbols.logo}</Type></View><Type size="brand" bold header style={{letterSpacing:t.metrics.brandLetter}}>{pt.brand}</Type><Type size="tile" tone="secondary" style={{lineHeight:t.typeSize.tile*t.line.onboarding}}>{pt.welcome}</Type><Type size="tab" mono tone="secondary" style={{letterSpacing:t.metrics.provisionalLetter}}>{pt.provisionalName}</Type></View><View style={{gap:t.space.medium}}><Button label={pt.register} onPress={()=>nav.go('register')}/><Button label={pt.hasAccount} secondary onPress={()=>nav.go('login')}/></View></Page>;
 else if((state.local?.step==='time_context'||(state.local?.step==='first_habit'&&timeBack===state.key)||surface==='time')) content=<TimeForm key={state.key+':'+surface} journey={journey} state={state} editing={surface==='time'} onConfirmed={()=>{setTimeBack(null);if(surface==='time') nav.go('settings');}}/>;
 else if(state.local?.step==='first_habit'||surface==='create') content=<HabitForm key={state.key} journey={journey} state={state} onboarding={state.local?.step==='first_habit'} draft={firstDraft?.key===state.key?firstDraft.draft:undefined} onBackTime={draft=>{setFirstDraft({key:state.key,draft});setTimeBack(state.key);}}/>;
 else if(state.local&&surface==='sync') content=<Dashboard key={state.key} journey={journey} state={state} surface={nav.syncFrom}/ >;
 else if(state.local&&surface==='edit') content=<HabitEditor key={state.key+':'+nav.editingId} journey={journey} state={state} habitId={nav.editingId}/>;
 else if(state.local&&surface==='habits') content=<HabitManagement key={state.key} journey={journey} state={state} footer={<Footer surface={surface} go={nav.go}/>} notice={<SessionNotice state={state} journey={journey}/>} create={()=>{journey.clearError();nav.create();}} edit={id=>{journey.clearError();nav.edit(id);}} detail={id=>{journey.clearError();nav.openDetail(id);}}/>;
 else if(state.local&&surface==='habitDetail') content=<HabitDetail key={state.key+':'+nav.detailHabitId} journey={journey} state={state} habitId={nav.detailHabitId}
  back={()=>{journey.clearError();nav.go('habits');}} footer={<Footer surface="habits" go={nav.go}/>}/>;
 else if(state.local&&(surface==='tasks'||surface==='tasksDone')) {
  const props={tasks:state.local.tasks,writable:state.writable,status:(id:string)=>taskStatus(state,id),error:state.error,toggle:taskToggle(journey,state),
   footer:<Footer surface="tasks" go={nav.go}/>,notice:<><SessionNotice state={state} journey={journey}/><NotificationDeniedNotice journey={journey} state={state}/><DeletionUndo deletion={state.taskDeletion} undo={()=>journey.undoDeletion()}/></>,
   edit:(id:string)=>{journey.clearError();nav.editTask(id);}};
  content=surface==='tasks'?<TasksScreen key={state.key} {...props} create={title=>journey.createTask(title)} showDone={()=>{journey.clearError();nav.go('tasksDone');}}
   tags={state.local.taskDetails.tags} manageTags={()=>{journey.clearError();nav.go('tags');}}
   search={query=>journey.searchTasks(query)} move={(id,target)=>journey.moveTask(id,target)} reschedule={taskIds=>{journey.rescheduleOverdue(taskIds);}}
   focusCreate={nav.taskCreateFocus}/>
   :<TasksDoneScreen key={state.key} {...props} back={()=>{journey.clearError();nav.go('tasks');}}/>;
 }
 else if(state.local&&surface==='taskEdit') content=<TaskEditScreen key={state.key+':'+nav.editingTaskId} journey={journey} state={state} taskId={nav.editingTaskId}
  status={id=>taskStatus(state,id)} footer={<Footer surface="tasks" go={nav.go}/>} notice={<><SessionNotice state={state} journey={journey}/><DeletionUndo deletion={state.taskDeletion} undo={()=>journey.undoDeletion()}/></>}
  close={()=>{journey.clearError();nav.go(nav.taskFrom);}}/>;
 else if(state.local&&surface==='tags') content=<TagsScreen key={state.key} journey={journey} state={state} footer={<Footer surface="tasks" go={nav.go}/>}
  notice={<SessionNotice state={state} journey={journey}/>} back={()=>{journey.clearError();nav.go('tasks');}}/>;
 else if(state.local&&surface==='deleteAccount') content=<DeleteAccountScreen key={state.key} journey={journey} state={state} notice={<SessionNotice state={state} journey={journey}/>}
  back={()=>{journey.clearError();journey.clearDeletionProblem();nav.go('settings');}}/>;
 else if(state.local&&surface==='assistantKey') content=<OwnKeyScreen key={state.key} assistant={journey.assistant} online={state.online} back={()=>nav.go('settings')}
  footer={<Footer surface="settings" go={nav.go}/>} notice={<SessionNotice state={state} journey={journey}/>}/>;
 else if(state.local&&surface==='briefingCards') content=<BriefingLayoutScreen key={state.key} layout={briefingLayoutOf(state.local.profile)} writable={state.writable}
  error={state.error} save={layout=>journey.setBriefingLayout(layout)} back={()=>{journey.clearError();nav.go('settings');}}
  footer={<Footer surface="settings" go={nav.go}/>} notice={<SessionNotice state={state} journey={journey}/>}/>;
 else if(state.local&&surface==='agenda') content=<AgendaScreen key={state.key} state={state} footer={<Footer surface="agenda" go={nav.go}/>} notice={<SessionNotice state={state} journey={journey}/>}
  actions={{connect:()=>{void journey.connectGoogle();},giveAccess:()=>{void journey.giveEventAccess();},retry:eventId=>{journey.retryEvent(eventId);},discard:eventId=>{journey.discardEvent(eventId);},dismiss:()=>journey.dismissAgendaNotice(),openSettings:()=>{journey.clearError();nav.go('settings');}}}/>;
 else if(state.local) content=<Dashboard key={state.key} state={state} journey={journey} surface={surface}/>;
 else content=<Loading message={pt.loading}/>;
 const sheetsAllowed=!reset.view&&nav.key===state.key&&nav.gate===state.gate&&(state.gate==='entry'||state.gate==='account');
 const syncAllowed=sheetsAllowed&&state.gate==='account'&&surface==='sync';
 const permissionAllowed=sheetsAllowed&&state.gate==='account'&&state.local?.step==='complete'&&!nav.privacy&&!nav.logout&&!syncAllowed&&state.notificationPrompt;
 const registration=sheetsAllowed&&surface==='briefing'&&!nav.privacy&&!nav.logout&&!permissionAllowed?
  state.local?.habits.find(habit=>habit.habitId===nav.quantityHabitId):undefined;
 const backgroundHidden=sheetsAllowed&&(nav.privacy||nav.logout||syncAllowed||permissionAllowed||Boolean(registration?.quantitative));
 // Spec/05: the assistant button on the Briefing and the tabs of use; only for an open account past onboarding.
 const assistantScreen=journey.assistant.available&&sheetsAllowed&&state.gate==='account'&&state.local?.step==='complete'&&
  (surface==='briefing'||surface==='habits'||surface==='tasks'||surface==='agenda')?surface:null;
 return <DialogFocusScope identity={journey} scope={focusScope}><View style={{flex:1}} accessibilityElementsHidden={backgroundHidden} importantForAccessibility={backgroundHidden?'no-hide-descendants':'auto'}>{content}{assistantScreen&&<AssistantFab assistant={journey.assistant} online={state.online} screen={assistantScreen}/>}{!backgroundHidden&&state.celebration&&<CelebrationBanner key={state.celebration.id} message={state.celebration.message} dismissLabel={state.celebration.dismissLabel} dismiss={journey.dismissCelebration}/>}</View>
  {sheetsAllowed&&state.gate==='account'&&<AssistantSheet assistant={journey.assistant} voice={journey.voice} state={state}/>}
  {sheetsAllowed&&<Sheets journey={journey}/>}{sheetsAllowed&&state.local&&!permissionAllowed&&<ParentCompletionDialog journey={journey} state={state}/>}
  {syncAllowed&&<SyncPanel key={state.key} journey={journey} state={state}/ >}{permissionAllowed&&<NotificationPermissionSheet journey={journey}/>}
  {registration?.quantitative&&<HabitContributionSheet key={state.key+':'+registration.habitId}
   habit={{...registration,quantitative:registration.quantitative}} journey={journey} writable={state.writable} error={state.error}
   close={()=>{journey.clearError();nav.closeQuantity();}}/>}
 </DialogFocusScope>;
}
