import {useState,type ReactNode} from 'react';
import {View} from 'react-native';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {habitPickerColors} from '../../theme/tokens.ts';
import {Button,Card,Page,Sheet,Touch,Type} from '../../ui/primitives.tsx';
import type {JourneyState} from '../journey/journey.ts';
import {AgendaFailures,AgendaHealth,AgendaNoticeLine,type FailureActions} from './connection-notice.tsx';
import type {AgendaDay,AgendaEntry} from './domain/events.ts';
import {dayLabel,eventStatus,eventWhen,plainText} from './format.ts';

type Actions=FailureActions&{connect:()=>void;openSettings:()=>void};
/**
 * REQ-AGD-009/009a/010/011 (Q333, Q334, Q336): the Agenda tab. A read-only list by day in the device's time zone, from
 * today to 90 days ahead and, on request, the 30 days before; works offline from the local cache. An event created in the
 * Ritmo is shown at once, marked until Google has it (REQ-AGD-014).
 */
export function AgendaScreen({state,footer,notice,actions}:{state:JourneyState;footer:ReactNode;notice:ReactNode;actions:Actions}) {
 const t=useTheme(),agenda=state.agenda,[earlier,setEarlier]=useState(false),[open,setOpen]=useState<AgendaEntry|null>(null);
 let body:ReactNode=null;
 if(agenda&&!agenda.connection) body=<Card decorated={false} style={{gap:t.space.medium}}>
  <Type size="lead" semibold header>{pt.agendaEmptyTitle}</Type>
  <Type tone="secondary">{pt.agendaEmptyBody}</Type>
  {agenda.notice&&<AgendaNoticeLine notice={agenda.notice} dismiss={actions.dismiss}/>}
  <Button label={pt.agendaConnect} busy={agenda.busy} disabled={agenda.busy} onPress={actions.connect}/>
 </Card>;
 // An event created here is listed even with every calendar off, until Google has it.
 else if(agenda&&!agenda.calendars.some(calendar=>calendar.isSelected)&&!agenda.days.some(day=>[...day.bands,...day.timed].some(entry=>entry.sync))) body=<Card decorated={false} style={{gap:t.space.medium}}>
  <Type size="lead" semibold header>{pt.agendaNoCalendars}</Type>
  <Type tone="secondary">{pt.agendaNoCalendarsBody}</Type>
  <Button secondary label={pt.agendaOpenSettings} onPress={actions.openSettings}/>
 </Card>;
 else if(agenda) {
  const hasEarlier=agenda.days.some(day=>day.dayKey<agenda.today);
  body=<>
   {hasEarlier&&<Button compact secondary label={earlier?pt.agendaHideEarlier:pt.agendaShowEarlier} onPress={()=>setEarlier(!earlier)} style={{alignSelf:'flex-start'}}/>}
   {agenda.days.filter(day=>earlier||day.dayKey>=agenda.today).map(day=><Day key={day.dayKey} day={day} today={agenda.today} timezone={agenda.timezone} open={setOpen}/>)}
  </>;
 }
 return <Page briefing footer={footer}>
  {notice}
  <Type size="title" semibold header style={{paddingTop:t.space.micro,paddingHorizontal:t.space.tiny}}>{pt.agenda}</Type>
  {/* REQ-AGD-005: the cache stays readable; the state of the connection is said above it. */}
  {agenda?.connection&&agenda.connection.status!=='active'&&<Card decorated={false}><AgendaHealth agenda={agenda} reconnect={actions.connect} dismiss={actions.dismiss}/></Card>}
  {agenda&&agenda.failed.length>0?<Card decorated={false}><AgendaFailures agenda={agenda} giveAccess={actions.giveAccess} retry={actions.retry} discard={actions.discard} dismiss={actions.dismiss}/></Card>:
   agenda?.connection&&(agenda.notice==='access'||agenda.notice==='accessRefused')&&<Card decorated={false}><AgendaNoticeLine notice={agenda.notice} dismiss={actions.dismiss}/></Card>}
  {body}
  {open&&agenda&&<EventSheet entry={open} timezone={agenda.timezone} close={()=>setOpen(null)}/>}
 </Page>;
}

function Day({day,today,timezone,open}:{day:AgendaDay;today:string;timezone:string;open:(entry:AgendaEntry)=>void}) {
 const t=useTheme(),empty=day.bands.length===0&&day.timed.length===0;
 return <View style={{gap:t.space.small}}>
  <Type size="label" semibold header tone={day.dayKey===today?'accent':'primary'} style={{marginHorizontal:t.space.micro}}>{dayLabel(day.dayKey,today)}</Type>
  <Card decorated={false} style={{gap:t.space.none,paddingVertical:t.space.tiny}}>
   {empty&&<Type tone="secondary" style={{paddingVertical:t.space.small}}>{pt.agendaNothingToday}</Type>}
   {/* REQ-AGD-010 / §8.8: all-day events, and those of a day or more, are bands on top, never in the timeline. */}
   {day.bands.map((entry,index)=><Row key={entry.eventId} entry={entry} timezone={timezone} band divider={index>0} open={open}/>)}
   {day.timed.map((entry,index)=><Row key={entry.eventId} entry={entry} timezone={timezone} band={false} divider={index>0||day.bands.length>0} open={open}/>)}
  </Card>
 </View>;
}

function Row({entry,timezone,band,divider,open}:{entry:AgendaEntry;timezone:string;band:boolean;divider:boolean;open:(entry:AgendaEntry)=>void}) {
 const t=useTheme(),title=entry.title??pt.agendaUntitled,when=eventWhen(entry,timezone),status=eventStatus(entry);
 return <Touch accessibilityRole="button" accessibilityLabel={pt.agendaOpenEvent(title,when,status)} onPress={()=>open(entry)}
  style={{minHeight:t.metrics.touch,flexDirection:'row',alignItems:'center',gap:t.space.small,paddingVertical:t.space.small,
   borderTopWidth:divider?t.metrics.border:t.space.none,borderTopColor:t.border.decorative,backgroundColor:band?t.bg.track:t.bg.transparent,
   borderRadius:band?t.radius.inner:t.space.none,paddingHorizontal:band?t.space.small:t.space.none}}>
  {/* Q337: the color of the calendar, from the app palette. */}
  <View accessible={false} importantForAccessibility="no-hide-descendants" style={{width:t.metrics.colorDot,height:t.metrics.colorDot,borderRadius:t.metrics.swatchRadius,
   backgroundColor:entry.color?habitPickerColors[entry.color]:t.bg.track,borderWidth:t.metrics.border,borderColor:t.border.decorative}}/>
  <View style={{flex:1,gap:t.space.micro}}>
   <Type tone={entry.cancelled?'secondary':'primary'} style={entry.cancelled?{textDecorationLine:'line-through'}:{}}>{title}</Type>
   <Type size="caption" tone="secondary">{status?`${when} · ${status}`:when}</Type>
   {entry.location&&<Type size="caption" tone="secondary">{entry.location}</Type>}
   {entry.originZone&&<Type size="caption" tone="secondary">{pt.agendaOriginZone(entry.originZone)}</Type>}
  </View>
 </Touch>;
}

/** Q336: a read-only sheet with title, time, place, description and calendar (Q340: the primary one as "Principal"). */
function EventSheet({entry,timezone,close}:{entry:AgendaEntry;timezone:string;close:()=>void}) {
 const t=useTheme(),status=eventStatus(entry),when=eventWhen(entry,timezone);
 return <Sheet label={entry.title??pt.agendaUntitled} onClose={close}>
  <Detail label={pt.agendaWhen} value={status?`${when} · ${status}`:when}/>
  {entry.originZone&&<Type size="caption" tone="secondary">{pt.agendaOriginZone(entry.originZone)}</Type>}
  {entry.location&&<Detail label={pt.agendaWhere} value={entry.location}/>}
  <Detail label={pt.agendaCalendar} value={entry.primaryCalendar?pt.agendaPrimaryName:entry.calendarName}/>
  {entry.description&&<Detail label={pt.agendaDescription} value={plainText(entry.description)}/>}
  <Type size="caption" tone="secondary">{entry.sync==='pending'?pt.agendaPendingHelp:entry.sync==='failed'?pt.agendaFailedHelp:pt.agendaReadOnly}</Type>
  <Button secondary label={pt.agendaCloseEvent} displayLabel={pt.close} onPress={close} style={{marginTop:t.space.small}}/>
 </Sheet>;
}

function Detail({label,value}:{label:string;value:string}) {
 const t=useTheme();
 return <View style={{gap:t.space.micro}}>
  <Type size="caption" mono medium tone="secondary" style={{letterSpacing:t.metrics.sectionLetter}}>{label}</Type>
  <Type>{value}</Type>
 </View>;
}
