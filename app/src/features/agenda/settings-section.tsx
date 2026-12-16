import {View} from 'react-native';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {Button,Card,Type} from '../../ui/primitives.tsx';
import type {AgendaNotice,JourneyState} from '../journey/journey.ts';

type AgendaActions={connect:()=>void;disconnect:()=>void;dismiss:()=>void};
const failures:readonly AgendaNotice[]=['failed','offline','unavailable'];

/** REQ-AGD-005a (Q334, Q335): "Agenda Google" in Ajustes — connect, the connected account, and disconnect. */
export function AgendaSettings({state,actions}:{state:JourneyState;actions:AgendaActions}) {
 const t=useTheme(),agenda=state.agenda;
 if(!agenda) return null;
 const {connection,busy,notice}=agenda;
 return <View style={{gap:t.space.small}}>
  <Type size="caption" mono medium header tone="secondary" style={{letterSpacing:t.metrics.sectionLetter,marginHorizontal:t.space.micro}}>{pt.agendaGoogle}</Type>
  <Card decorated={false} style={{gap:t.space.small}}>
   {connection?<View style={{gap:t.space.tiny}}>
    <Type>{pt.agendaConnectedAs}</Type>
    <Type size="caption" mono tone="secondary">{connection.email}</Type>
   </View>:<Type tone="secondary">{pt.agendaDisconnectedBody}</Type>}
   {notice&&<View accessibilityLiveRegion="polite" style={{gap:t.space.tiny}}>
    <Type size="context" tone={failures.includes(notice)?'error':'primary'}>{pt.agendaNotice[notice]}</Type>
    <Button compact secondary label={pt.dismissAgendaNotice} displayLabel={pt.close} onPress={actions.dismiss} style={{alignSelf:'flex-start'}}/>
   </View>}
   {connection?<Button secondary label={pt.agendaDisconnectLabel(connection.email)} displayLabel={pt.agendaDisconnect} busy={busy} disabled={busy} onPress={actions.disconnect}/>:
    <Button label={pt.agendaConnect} busy={busy} disabled={busy} onPress={actions.connect}/>}
  </Card>
 </View>;
}
