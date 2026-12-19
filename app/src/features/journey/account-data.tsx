import {useState,type ReactNode} from 'react';
import {View} from 'react-native';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {Banner,Button,Card,Input,Link,Page,Touch,Type} from '../../ui/primitives.tsx';
import {DELETION_CONFIRMATION} from '../../core/account/http-account.ts';
import type {AccountProblem} from '../../core/account/failure.ts';
import type {ExportNotice,Journey,JourneyState} from './journey.ts';

function problemMessage(problem:AccountProblem|{kind:'confirmation'}):string {
 return problem.kind==='rateLimited'?pt.accountRateLimited(problem.minutes):pt.accountProblems[problem.kind];
}
function ExportNoticeLine({notice,dismiss}:{notice:ExportNotice;dismiss:()=>void}) {
 const t=useTheme();
 return <View style={{gap:t.space.compact}}><Banner message={notice.kind==='shared'?pt.exportDone:problemMessage(notice)} error={notice.kind!=='shared'}/>
  <Link label={pt.dismissExportNotice} onPress={dismiss}/></View>;
}
function Row({label,help,onPress,disabled=false,divider=false,danger=false}:{label:string;help?:string;onPress:()=>void;disabled?:boolean;divider?:boolean;danger?:boolean}) {
 const t=useTheme();
 return <Touch accessibilityRole="button" accessibilityLabel={label} accessibilityHint={help} disabled={disabled} accessibilityState={{disabled,busy:disabled}} onPress={onPress}
  style={{minHeight:t.metrics.preferenceRow,paddingVertical:t.space.small,flexDirection:'row',alignItems:'center',gap:t.space.medium,borderTopWidth:divider?t.metrics.border:t.space.none,borderTopColor:t.border.decorative}}>
  <View style={{flex:1,gap:t.space.tiny}}><Type tone={danger?'error':'primary'}>{label}</Type>{help&&<Type size="status" tone="secondary" style={{lineHeight:t.typeSize.status*t.line.context}}>{help}</Type>}</View>
  <Type tone="secondary">{pt.symbols.chevron}</Type>
 </Touch>;
}

/** REQ-CTA-011/012: "Exportar meus dados" and "Excluir conta" in Ajustes. */
export function AccountDataSettings({state,journey,openDeletion}:{state:JourneyState;journey:Journey;openDeletion:()=>void}) {
 const t=useTheme(),data=state.accountData;
 if(!data) return null;
 return <View style={{gap:t.space.small}}>
  <Type size="caption" mono medium header tone="secondary" style={{letterSpacing:t.metrics.sectionLetter,marginHorizontal:t.space.micro}}>{pt.yourDataSection}</Type>
  <Card decorated={false} style={{paddingHorizontal:t.space.inputInset,paddingVertical:t.space.tiny,gap:t.space.none}}>
   <Row label={data.exporting?pt.exportingData:pt.exportData} help={pt.exportDataHelp} disabled={data.exporting} onPress={()=>{void journey.exportData();}}/>
   {data.exportNotice&&<View style={{paddingBottom:t.space.small}}><ExportNoticeLine notice={data.exportNotice} dismiss={()=>journey.dismissExportNotice()}/></View>}
   <Row label={pt.deleteAccount} danger divider onPress={openDeletion}/>
  </Card>
 </View>;
}

/** REQ-CTA-011 (Q349): plain explanation, export first, current password and the word EXCLUIR. */
export function DeleteAccountScreen({journey,state,back,notice}:{journey:Journey;state:JourneyState;back:()=>void;notice?:ReactNode}) {
 const t=useTheme(),[password,setPassword]=useState(''),[word,setWord]=useState(''),[show,setShow]=useState(false);
 const data=state.accountData,deleting=data?.deleting??false,exporting=data?.exporting??false;
 const ready=password.length>0&&word.trim()===DELETION_CONFIRMATION;
 const edit=(change:()=>void)=>{change();journey.clearDeletionProblem();};
 const submit=()=>{if(ready) void journey.deleteAccount(password,word);};
 return <Page back={deleting?undefined:back}>{notice}
  <Type size="title" semibold header>{pt.deleteAccount}</Type>
  <Type>{pt.deleteAccountIntro}</Type>
  <View style={{gap:t.space.compact}}>{pt.deleteAccountPoints.map(point=><Type key={point} tone="secondary">{pt.bullet(point)}</Type>)}</View>
  <Card decorated={false} style={{gap:t.space.small}}>
   <Type size="label" tone="secondary">{pt.deleteAccountExportHint}</Type>
   <Button secondary label={exporting?pt.exportingData:pt.exportFirst} busy={exporting} disabled={deleting} onPress={()=>{void journey.exportData();}}/>
   {data?.exportNotice&&<ExportNoticeLine notice={data.exportNotice} dismiss={()=>journey.dismissExportNotice()}/>}
  </Card>
  <Input label={pt.deletePassword} value={password} onChangeText={value=>edit(()=>setPassword(value))} secureTextEntry={!show} autoComplete="current-password" autoCapitalize="none" autoCorrect={false} editable={!deleting}
   accessory={<Button compact secondary textSize="label" label={show?pt.hide:pt.show} onPress={()=>setShow(!show)} style={{minWidth:t.metrics.passwordToggle,minHeight:t.metrics.input}}/>}/>
  <Input label={pt.deleteConfirmLabel} value={word} onChangeText={value=>edit(()=>setWord(value))} autoCapitalize="characters" autoCorrect={false} autoComplete="off" editable={!deleting} onSubmitEditing={submit}/>
  {data?.deletionProblem&&<Banner message={problemMessage(data.deletionProblem)} error/>}
  <Button label={deleting?pt.deletingAccount:pt.deleteAccount} busy={deleting} disabled={!ready} onPress={submit}/>
 </Page>;
}

/** Q351/G271: shown at the entry after this device erased the account it was using. */
export function AccountDeletedNotice({journey}:{journey:Journey}) {
 const t=useTheme();
 return <Card decorated={false} style={{gap:t.space.small}}>
  <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={{gap:t.space.tiny}}>
   <Type size="context" semibold header>{pt.accountDeletedTitle}</Type>
   <Type size="label" tone="secondary">{pt.accountDeletedBody}</Type>
  </View>
  <Button compact secondary label={pt.accountDeletedDismiss} onPress={()=>journey.dismissAccountDeleted()}/>
 </Card>;
}
