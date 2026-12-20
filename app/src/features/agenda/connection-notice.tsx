import {View} from 'react-native';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {Button,Card,Type} from '../../ui/primitives.tsx';
import type {BriefingCardProvider} from '../briefing/providers.tsx';
import type {AgendaNotice,JourneyState} from '../journey/journey.ts';

type Agenda=NonNullable<JourneyState['agenda']>;
const failures:readonly AgendaNotice[]=['failed','offline','unavailable'];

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

/** REQ-AGD-005: the Agenda card leaves the Briefing and this non-blocking notice takes its place until reconnected. */
export function agendaReconnectProvider(actions:{reconnect:()=>void;dismiss:()=>void}):BriefingCardProvider {
 return {id:'agenda.reconnect',module:'agenda',pinned:true,priority:({state})=>state.agenda?.connection?.status==='disconnected'?100:null,
  render:({state})=>state.agenda?<Card decorated={false}><AgendaHealth agenda={state.agenda} {...actions}/></Card>:null};
}
