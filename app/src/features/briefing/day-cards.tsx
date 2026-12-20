import {View} from 'react-native';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {Card,Type} from '../../ui/primitives.tsx';
import type {JourneyState} from '../journey/journey.ts';
import {dayClosing,isDayOff,type DayClosing} from './domain/day.ts';
import type {BriefingCardProvider} from './providers.tsx';

/**
 * Choices of this slice: at night the closing comes first among the configurable cards; the day-off card takes the place
 * of the habits card (Q362), with the same priority.
 */
export const DAY_CARD_PRIORITY={closing:120,off:100} as const;

/** Today's events of the Agenda's local copy, cancelled ones aside; the Agenda's day is the device's (Q144). */
function eventsToday(agenda:JourneyState['agenda']):number {
 const today=agenda?.days.find(day=>day.dayKey===agenda.today);
 return today?[...today.bands,...today.timed].filter(entry=>!entry.cancelled).length:0;
}

/** REQ-BRF-005b and spec/08 §7 item 3 for the current state; the day-off card never shows next to the closing. */
export function briefingDay({local,instant,agenda}:JourneyState):{closing:DayClosing|null;off:boolean} {
 if(!local) return {closing:null,off:false};
 const closing=dayClosing({now:instant,timeContext:local.profile.timeContext,habits:local.habits,tasks:local.taskDetails.tasks,xp:local.todayXp});
 const off=!closing&&isDayOff({activeHabits:local.managementHabits.filter(habit=>!habit.archived).length,dueHabits:local.habits.length,
  dueTasks:local.tasks.dueCount,eventsToday:eventsToday(agenda)});
 return {closing,off};
}

function DayHeader({symbol,title}:{symbol:string;title:string}) {
 const t=useTheme();
 return <View style={{flexDirection:'row',gap:t.space.controlGap,alignItems:'center'}}>
  <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"><Type>{symbol}</Type></View>
  <Type semibold header style={{flex:1}}>{title}</Type>
 </View>;
}

export function DayClosingCard({closing}:{closing:DayClosing}) {
 const t=useTheme();
 return <Card style={{gap:t.space.compact}}>
  <DayHeader symbol={pt.symbols.dayClosing} title={pt.briefingCardNames['day.closing']}/>
  <View accessibilityLiveRegion="polite" style={{gap:t.space.tiny}}>
   <Type size="tile" semibold>{pt.dayClosingDone}</Type>
   <Type size="context" tone="secondary">{pt.dayClosingSummary(closing.habits,closing.tasks)}</Type>
  </View>
  <Type size="caption" mono tone="accent">{pt.dayClosingXp(closing.xp)}</Type>
 </Card>;
}

/** Spec/08 §7 item 3: a neutral tone, nothing that suggests the day is unproductive. */
export function DayOffCard() {
 const t=useTheme();
 return <Card decorated={false} style={{gap:t.space.compact}}>
  <DayHeader symbol={pt.symbols.dayOff} title={pt.briefingCardNames['day.off']}/>
  <Type size="context" tone="secondary">{pt.dayOffBody}</Type>
 </Card>;
}

export const dayClosingProvider:BriefingCardProvider={id:'day.closing',module:'briefing',
 priority:({state})=>briefingDay(state).closing?DAY_CARD_PRIORITY.closing:null,
 render:({state})=>{const closing=briefingDay(state).closing;return closing?<DayClosingCard closing={closing}/>:null;}};

export const dayOffProvider:BriefingCardProvider={id:'day.off',module:'briefing',
 priority:({state})=>briefingDay(state).off?DAY_CARD_PRIORITY.off:null,
 render:()=><DayOffCard/>};
