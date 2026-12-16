import {View} from 'react-native';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {habitPickerColors} from '../../theme/tokens.ts';
import {Card,Link,Type} from '../../ui/primitives.tsx';
import type {BriefingCardProvider} from '../briefing/providers.tsx';
import type {AgendaCard} from './domain/briefing.ts';
import type {AgendaEntry} from './domain/events.ts';
import {clockTime,eventStatus} from './format.ts';

/** Spec/08: high when there is an event today; without one the card is not shown. */
export const AGENDA_CARD_PRIORITY=100;

/** REQ-AGD-008 (Q338): "Agenda de hoje" in the Briefing. Hidden without a connection, a selected calendar or an event today. */
export function agendaCardProvider(open:()=>void):BriefingCardProvider {
 return {id:'agenda.today',module:'agenda',priority:data=>data.state.agenda?.card?AGENDA_CARD_PRIORITY:null,
  render:data=>data.state.agenda?.card?<AgendaTodayCard card={data.state.agenda.card} timezone={data.state.agenda.timezone} open={open}/>:null};
}

export function AgendaTodayCard({card,timezone,open}:{card:AgendaCard;timezone:string;open:()=>void}) {
 const t=useTheme();
 return <Card style={{gap:t.space.compact,paddingBottom:t.space.compact}}>
  <View style={{flexDirection:'row',gap:t.space.controlGap,alignItems:'center'}}>
   <Type>{pt.tabSymbols.agenda}</Type><Type semibold header style={{flex:1}}>{pt.agendaTodayTitle}</Type>
  </View>
  {card.allDay.length>0&&<Type size="context" tone="secondary">{pt.agendaAllDayLine(card.allDay.map(entry=>entry.title??pt.agendaUntitled))}</Type>}
  {card.events.map((entry,index)=>card.next?.eventId===entry.eventId?
   <Highlight key={entry.eventId} entry={entry} minutes={card.next.minutes} timezone={timezone}/>:
   <Row key={entry.eventId} entry={entry} timezone={timezone} divider={index>0}/>)}
  <Link label={pt.agendaSeeAll} onPress={open}/>
 </Card>;
}

const range=(entry:AgendaEntry,timezone:string)=>pt.agendaTimeRange(clockTime(entry.start,timezone),clockTime(entry.end,timezone));

function Dot({entry}:{entry:AgendaEntry}) {
 const t=useTheme();
 return <View accessible={false} importantForAccessibility="no-hide-descendants" style={{width:t.metrics.colorDot,height:t.metrics.colorDot,borderRadius:t.metrics.swatchRadius,
  backgroundColor:entry.color?habitPickerColors[entry.color]:t.bg.track,borderWidth:t.metrics.border,borderColor:t.border.decorative}}/>;
}

function Row({entry,timezone,divider}:{entry:AgendaEntry;timezone:string;divider:boolean}) {
 const t=useTheme(),status=eventStatus(entry),title=entry.title??pt.agendaUntitled,time=range(entry,timezone);
 return <View accessible accessibilityLabel={pt.agendaCardEvent(title,time,entry.location,status)}
  style={{flexDirection:'row',alignItems:'center',gap:t.space.small,paddingVertical:t.space.small,borderTopWidth:divider?t.metrics.border:t.space.none,borderTopColor:t.border.decorative}}>
  <Dot entry={entry}/>
  <Type size="status" mono tone="secondary">{clockTime(entry.start,timezone)}</Type>
  <View style={{flex:1,gap:t.space.micro}}>
   <Type>{title}</Type>
   {(entry.location||status)&&<Type size="caption" tone="secondary">{[entry.location,status].filter(Boolean).join(' · ')}</Type>}
  </View>
 </View>;
}

/** REQ-AGD-008: the next event, starting within one hour, with a countdown. */
function Highlight({entry,minutes,timezone}:{entry:AgendaEntry;minutes:number;timezone:string}) {
 const t=useTheme(),status=eventStatus(entry),title=entry.title??pt.agendaUntitled,time=range(entry,timezone);
 return <View accessible accessibilityLabel={pt.agendaCardNext(pt.agendaStartsIn(minutes),title,time,entry.location,status)}
  style={{gap:t.space.tiny,padding:t.space.small,borderRadius:t.radius.inner,backgroundColor:t.bg.accentSoft,borderWidth:t.metrics.border,borderColor:t.accent.line}}>
  <Type size="caption" mono semibold tone="accent">{pt.agendaStartsIn(minutes)}</Type>
  <View style={{flexDirection:'row',alignItems:'center',gap:t.space.small}}>
   <Dot entry={entry}/>
   <View style={{flex:1,gap:t.space.micro}}>
    <Type size="tile" semibold>{title}</Type>
    <Type size="caption" tone="secondary">{[time,entry.location,status].filter(Boolean).join(' · ')}</Type>
   </View>
  </View>
 </View>;
}
