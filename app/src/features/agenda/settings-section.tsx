import {View} from 'react-native';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {Button,Card,SwitchRow,Type} from '../../ui/primitives.tsx';
import {habitPickerColors} from '../../theme/tokens.ts';
import type {JourneyState} from '../journey/journey.ts';
import {AgendaHealth,AgendaNoticeLine} from './connection-notice.tsx';

type AgendaActions={connect:()=>void;disconnect:()=>void;dismiss:()=>void;select:(calendarId:string,selected:boolean)=>void};

/** REQ-AGD-005a (Q334, Q335): "Agenda Google" in Ajustes — connect, the connected account, and disconnect. */
export function AgendaSettings({state,actions}:{state:JourneyState;actions:AgendaActions}) {
 const t=useTheme(),agenda=state.agenda;
 if(!agenda) return null;
 const {connection,busy,notice}=agenda;
 return <View style={{gap:t.space.small}}>
  <Type size="caption" mono medium header tone="secondary" style={{letterSpacing:t.metrics.sectionLetter,marginHorizontal:t.space.micro}}>{pt.agendaGoogleSection}</Type>
  <Card decorated={false} style={{gap:t.space.small}}>
   {connection?<View style={{gap:t.space.tiny}}>
    <Type>{pt.agendaConnectedAs}</Type>
    <Type size="caption" mono tone="secondary">{connection.email}</Type>
   </View>:<Type tone="secondary">{pt.agendaDisconnectedBody}</Type>}
   {connection&&<AgendaHealth agenda={agenda} reconnect={actions.connect} dismiss={actions.dismiss}/>}
   {connection&&agenda.calendars.length>0&&<View style={{gap:t.space.none}}>
    <Type size="label" semibold header>{pt.agendaCalendars}</Type>
    <Type size="caption" tone="secondary">{pt.agendaCalendarsHelp}</Type>
    {agenda.calendars.map((calendar,index)=><View key={calendar.calendarId} style={{flexDirection:'row',alignItems:'center',gap:t.space.small}}>
     {/* Q337: the selected calendars take the app palette, in order. */}
     <View accessible={false} importantForAccessibility="no-hide-descendants" style={{width:t.metrics.colorDot,height:t.metrics.colorDot,borderRadius:t.metrics.swatchRadius,
      backgroundColor:calendar.color?habitPickerColors[calendar.color]:t.bg.track,borderWidth:t.metrics.border,borderColor:t.border.decorative}}/>
     <View style={{flex:1}}><SwitchRow label={calendar.name} description={calendar.isPrimary?pt.agendaPrimaryCalendar:pt.agendaOtherCalendar} checked={calendar.isSelected}
      disabled={!state.writable} divider={index>0} onPress={()=>actions.select(calendar.calendarId,!calendar.isSelected)}/></View>
    </View>)}
   </View>}
   {/* When revoked, the notice is said next to "Reconectar". */}
   {notice&&connection?.status!=='disconnected'&&<AgendaNoticeLine notice={notice} dismiss={actions.dismiss}/>}
   {connection?<Button secondary label={pt.agendaDisconnectLabel(connection.email)} displayLabel={pt.agendaDisconnect} busy={busy} disabled={busy} onPress={actions.disconnect}/>:
    <Button label={pt.agendaConnect} busy={busy} disabled={busy} onPress={actions.connect}/>}
  </Card>
 </View>;
}
