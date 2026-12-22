import {useState} from 'react';
import {View} from 'react-native';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {Button,Card,Sheet,Type} from '../../ui/primitives.tsx';
import type {BriefingCardProvider} from '../briefing/providers.tsx';
import type {AgendaNotice,JourneyState} from '../journey/journey.ts';
import {eventWhen} from './format.ts';

type Agenda=NonNullable<JourneyState['agenda']>;
const failures:readonly AgendaNotice[]=['failed','offline','unavailable','accessRefused'];

/** The outcome of the last connect/disconnect, until closed. */
export function AgendaNoticeLine({notice,dismiss}:{notice:AgendaNotice;dismiss:()=>void}) {
 const t=useTheme();
 return <View accessibilityLiveRegion="polite" style={{gap:t.space.tiny}}>
  <Type size="context" tone={failures.includes(notice)?'error':'primary'}>{pt.agendaNotice[notice]}</Type>
  <Button compact secondary label={pt.dismissAgendaNotice} displayLabel={pt.close} onPress={dismiss} style={{alignSelf:'flex-start'}}/>
 </View>;
}

/**
 * REQ-AGD-005: never a silent failure. Access revoked at Google (`disconnected`) asks to reconnect; a transient Google
 * failure (`error`) only says the server keeps trying. Nothing while the connection is active.
 */
export function AgendaHealth({agenda,reconnect,dismiss}:{agenda:Agenda;reconnect:()=>void;dismiss:()=>void}) {
 const t=useTheme(),connection=agenda.connection;
 if(connection?.status==='error') return <View accessibilityLiveRegion="polite"><Type size="context" tone="secondary">{pt.agendaSyncError}</Type></View>;
 if(connection?.status!=='disconnected') return null;
 return <View style={{gap:t.space.small}}>
  <View accessibilityLiveRegion="polite" style={{gap:t.space.tiny}}>
   <Type size="tile" header semibold>{pt.agendaRevokedTitle}</Type>
   <Type size="context" tone="secondary">{pt.agendaRevokedBody}</Type>
  </View>
  {agenda.notice&&<AgendaNoticeLine notice={agenda.notice} dismiss={dismiss}/>}
  <Button compact label={pt.agendaReconnectLabel(connection.email)} displayLabel={pt.agendaReconnect} busy={agenda.busy} disabled={agenda.busy} onPress={reconnect}
   style={{alignSelf:'flex-start'}}/>
 </View>;
}

export type FailureActions={giveAccess:()=>void;retry:(eventId:string)=>void;discard:(eventId:string)=>void;dismiss:()=>void};
/**
 * REQ-AGD-014a: the events Google did not take, never in silence. Without the permission, one "Dar acesso" sends them all;
 * with it, each one is tried again. Without a live connection, the connection comes first. Any of them can be given up, after
 * a confirmation, because it is the only copy (REQ-AGD-014b).
 */
export function AgendaFailures({agenda,giveAccess,retry,discard,dismiss}:{agenda:Agenda}&FailureActions) {
 const t=useTheme(),[asked,setAsked]=useState<string|null>(null),{failed,connection,writable,timezone}=agenda,live=connection!==null&&connection.status!=='disconnected';
 const leaving=failed.find(entry=>entry.eventId===asked);
 return <View style={{gap:t.space.small}}>
  <View accessibilityLiveRegion="polite" style={{gap:t.space.tiny}}>
   <Type size="tile" header semibold>{pt.agendaFailedTitle(failed.length)}</Type>
   <Type size="context" tone="secondary">{!live?pt.agendaFailedConnect:writable?pt.agendaFailedRetry:pt.agendaFailedAccess}</Type>
  </View>
  {failed.map(entry=>{const title=entry.title??pt.agendaUntitled;return <View key={entry.eventId} style={{gap:t.space.tiny}}>
   <Type>{title}</Type><Type size="caption" tone="secondary">{eventWhen(entry,timezone)}</Type>
   <View style={{flexDirection:'row',flexWrap:'wrap',gap:t.space.small}}>
    {live&&writable&&<Button compact secondary label={pt.agendaRetryEventLabel(title)} displayLabel={pt.agendaRetryEvent} onPress={()=>retry(entry.eventId)}/>}
    <Button compact secondary label={pt.agendaDiscardEventLabel(title)} displayLabel={pt.agendaDiscardEvent} onPress={()=>setAsked(entry.eventId)}/>
   </View>
  </View>;})}
  {leaving&&<Sheet label={pt.agendaDiscardTitle} onClose={()=>setAsked(null)}>
   <Type semibold>{leaving.title??pt.agendaUntitled}</Type><Type tone="secondary">{pt.agendaDiscardBody}</Type>
   <Button label={pt.agendaDiscardEvent} onPress={()=>{setAsked(null);discard(leaving.eventId);}}/>
   <Button secondary label={pt.agendaKeepEvent} onPress={()=>setAsked(null)}/>
  </Sheet>}
  {live&&agenda.notice&&<AgendaNoticeLine notice={agenda.notice} dismiss={dismiss}/>}
  {live&&!writable&&<Button compact label={pt.agendaGiveAccessLabel} displayLabel={pt.agendaGiveAccess} busy={agenda.busy} disabled={agenda.busy} onPress={giveAccess} style={{alignSelf:'flex-start'}}/>}
 </View>;
}

/** REQ-AGD-014a: the same notice in the Briefing, while the account is connected; without it, only in the Agenda tab. */
export function agendaFailuresProvider(actions:FailureActions):BriefingCardProvider {
 return {id:'agenda.failed',module:'agenda',pinned:true,
  priority:({state})=>state.agenda?.failed.length&&state.agenda.connection&&state.agenda.connection.status!=='disconnected'?100:null,
  render:({state})=>state.agenda?<Card decorated={false}><AgendaFailures agenda={state.agenda} {...actions}/></Card>:null};
}

/** REQ-AGD-005: the Agenda card leaves the Briefing and this non-blocking notice takes its place until reconnected. */
export function agendaReconnectProvider(actions:{reconnect:()=>void;dismiss:()=>void}):BriefingCardProvider {
 return {id:'agenda.reconnect',module:'agenda',pinned:true,priority:({state})=>state.agenda?.connection?.status==='disconnected'?100:null,
  render:({state})=>state.agenda?<Card decorated={false}><AgendaHealth agenda={state.agenda} {...actions}/></Card>:null};
}
