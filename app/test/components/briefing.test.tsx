import {act,fireEvent,render,screen} from '@testing-library/react-native';
import {StyleSheet} from 'react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {ThemeProvider} from '../../src/theme/theme.tsx';
import {tokens} from '../../src/theme/tokens.ts';
import {JourneyView} from '../../src/features/journey/screens.tsx';
import {useNavigation} from '../../src/features/journey/navigation.ts';
import {BriefingCards,type BriefingCardProvider} from '../../src/features/briefing/providers.tsx';
import {Type} from '../../src/ui/primitives.tsx';
import {pt} from '../../src/i18n/pt-BR.ts';
import type {SyncClock} from '../../src/core/sync/scheduler.ts';
import {fixture} from './fixture.ts';

// REQ-BRF-004/005b/006/007 and spec/08 §7: the complete Briefing. The profile is in UTC with the day starting at 04:00.
const frame={frame:{x:0,y:0,width:390,height:844},insets:{top:0,left:0,right:0,bottom:0}};
const theme=tokens('dark');
const wrap=(children:React.ReactElement)=><SafeAreaProvider initialMetrics={frame}><ThemeProvider value={theme}>{children}</ThemeProvider></SafeAreaProvider>;
beforeEach(()=>{
 useNavigation.setState({key:null,gate:null,surface:'welcome',privacy:false,logout:false,draft:'',editingId:null,formFrom:'briefing',editingTaskId:null,taskFrom:'tasks'});
});
/** A clock the test moves; what the app schedules runs only when its moment comes. */
function controlledClock(start:string) {
 let now=Date.parse(start);const timers:{at:number;run:()=>void}[]=[];
 const clock:SyncClock={now:()=>now,schedule:(delay,run)=>{const timer={at:now+delay,run};timers.push(timer);return ()=>{const index=timers.indexOf(timer);if(index>=0) timers.splice(index,1);};}};
 const advance=(to:string)=>act(()=>{
  now=Date.parse(to);
  for(let due=timers.find(timer=>timer.at<=now);due;due=timers.find(timer=>timer.at<=now)) {timers.splice(timers.indexOf(due),1);due.run();}
 });
 return {clock,advance};
}
async function open(clock?:SyncClock) {
 const f=fixture(clock);
 await f.session.login('a@example.test','password');
 f.journey.confirmTime({timezone:'UTC',dayStartHour:4});
 await act(()=>{f.journey.create('Ler','reading','blue',true);});
 await render(wrap(<JourneyView journey={f.journey}/>));
 return f;
}
const lastPatch=(f:ReturnType<typeof fixture>)=>f.session.account().operations().at(-1)?.command;
const headers=()=>screen.getAllByRole('header').map(node=>node.props.children as unknown);

test('at 21:30 with a due habit open there is no closing; doing it shows the summary until the turn of the day (§7 item 7)',async()=>{
 const time=controlledClock('2026-10-09T20:59:00Z');
 const f=await open(time.clock);
 try {
  const habit=screen.getByRole('checkbox',{name:pt.habitLabel('Ler',false)});
  await fireEvent.press(habit);
  expect(screen.queryByRole('header',{name:pt.briefingCardNames['day.closing']})).toBeNull();
  await time.advance('2026-10-09T21:00:00Z');
  expect(screen.getByRole('header',{name:pt.briefingCardNames['day.closing']})).toBeOnTheScreen();
  expect(screen.getByText(pt.dayClosingSummary(1,0))).toBeOnTheScreen();
  expect(screen.getByText(pt.dayClosingXp(10))).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('checkbox',{name:pt.habitLabel('Ler',true)}));
  expect(screen.queryByRole('header',{name:pt.briefingCardNames['day.closing']})).toBeNull();
  await time.advance('2026-10-09T21:30:00Z');
  await fireEvent.press(screen.getByRole('checkbox',{name:pt.habitLabel('Ler',false)}));
  expect(screen.getByRole('header',{name:pt.briefingCardNames['day.closing']})).toBeOnTheScreen();
  await time.advance('2026-10-10T01:00:00Z');
  expect(screen.getByRole('header',{name:pt.briefingCardNames['day.closing']})).toBeOnTheScreen();
  await time.advance('2026-10-10T04:00:00Z');
  expect(screen.queryByRole('header',{name:pt.briefingCardNames['day.closing']})).toBeNull();
 } finally {f.close();}
});

test('Organizar cards moves, hides and returns to the automatic order through local profile patches',async()=>{
 const f=await open();
 try {
  expect(headers().indexOf(pt.todayHabits)).toBeLessThan(headers().indexOf(pt.todayTasks));
  await fireEvent.press(screen.getByRole('tab',{name:pt.settings}));
  await fireEvent.press(screen.getByRole('button',{name:pt.briefingCards}));
  expect(screen.getByText(pt.briefingCardsAutomatic)).toBeOnTheScreen();
  expect(screen.queryByRole('button',{name:pt.briefingCardsReset})).toBeNull();
  expect(screen.getByRole('button',{name:pt.moveCardUp(pt.briefingCardNames['agenda.today'])})).toBeDisabled();
  const down=screen.getByRole('button',{name:pt.moveCardDown(pt.briefingCardNames['tasks.today'])});
  expect(StyleSheet.flatten(down.props.style).minHeight).toBeGreaterThanOrEqual(theme.metrics.touch);
  await fireEvent.press(screen.getByRole('button',{name:pt.moveCardUp(pt.briefingCardNames['tasks.today'])}));
  await fireEvent.press(screen.getByRole('button',{name:pt.moveCardUp(pt.briefingCardNames['tasks.today'])}));
  expect(lastPatch(f)).toEqual({type:'profile.patch',patch:{briefingLayout:['tasks.today','agenda.today','habits.today','day.closing','day.off'].map(card=>({card,hidden:false}))}});
  expect(screen.getByText(pt.briefingCardsCustom)).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('switch',{name:pt.briefingCardNames['day.off'],checked:true}));
  expect(lastPatch(f)).toMatchObject({type:'profile.patch',patch:{briefingLayout:expect.arrayContaining([{card:'day.off',hidden:true}])}});
  expect(screen.getByRole('switch',{name:pt.briefingCardNames['day.off'],checked:false})).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('tab',{name:pt.briefing}));
  expect(headers().indexOf(pt.todayTasks)).toBeLessThan(headers().indexOf(pt.todayHabits));
  await act(()=>{f.journey.setBriefingLayout([{card:'tasks.today',hidden:true}]);});
  expect(screen.queryByRole('header',{name:pt.todayTasks})).toBeNull();
  await fireEvent.press(screen.getByRole('tab',{name:pt.settings}));
  await fireEvent.press(screen.getByRole('button',{name:pt.briefingCards}));
  await fireEvent.press(screen.getByRole('button',{name:pt.briefingCardsReset}));
  expect(lastPatch(f)).toEqual({type:'profile.patch',patch:{briefingLayout:null}});
  expect(screen.queryByRole('button',{name:pt.briefingCardsReset})).toBeNull();
  await fireEvent.press(screen.getByRole('button',{name:pt.back}));
  expect(useNavigation.getState().surface).toBe('settings');
 } finally {f.close();}
});

test('the morning briefing turns off in one tap and keeps a chosen time offline (REQ-BRF-006/007)',async()=>{
 const f=await open();
 try {
  await fireEvent.press(screen.getByRole('tab',{name:pt.settings}));
  const toggle=screen.getByRole('switch',{name:pt.briefingMorning,checked:true});
  expect(screen.getByLabelText(pt.briefingTime)).toHaveDisplayValue('07:00');
  await fireEvent.press(toggle);
  expect(lastPatch(f)).toEqual({type:'profile.patch',patch:{briefingTime:null}});
  expect(screen.queryByLabelText(pt.briefingTime)).toBeNull();
  await fireEvent.press(screen.getByRole('switch',{name:pt.briefingMorning,checked:false}));
  expect(lastPatch(f)).toEqual({type:'profile.patch',patch:{briefingTime:'07:00'}});
  await fireEvent.changeText(screen.getByLabelText(pt.briefingTime),'25:00');
  await fireEvent.press(screen.getByRole('button',{name:pt.briefingTimeSave}));
  expect(screen.getByText(pt.briefingTimeInvalid)).toBeOnTheScreen();
  await fireEvent.changeText(screen.getByLabelText(pt.briefingTime),'06:45');
  await fireEvent.press(screen.getByRole('button',{name:pt.briefingTimeSave}));
  expect(lastPatch(f)).toEqual({type:'profile.patch',patch:{briefingTime:'06:45'}});
  expect(screen.getByLabelText(pt.briefingTime)).toHaveDisplayValue('06:45');
 } finally {f.close();}
});

test('more than seven configurable cards show seven and "Ver mais"; notices stay on top outside the limit (§7 item 6)',async()=>{
 const f=fixture();
 try {
  await f.session.login('a@example.test','password');
  const card=(index:number):BriefingCardProvider=>({id:'test.card'+index,module:'briefing',priority:()=>index,render:()=><Type>{'Card '+index}</Type>});
  const notice:BriefingCardProvider={id:'test.notice',module:'briefing',pinned:true,priority:()=>1,render:()=><Type>{'Aviso'}</Type>};
  const providers=[notice,...Array.from({length:9},(_,index)=>card(index+1))];
  const context={state:f.journey.state(),create:()=>{},toggle:()=>{},timezone:{update:()=>{},keep:()=>{},dismiss:()=>{}}};
  await render(wrap(<BriefingCards providers={providers} context={context}/>));
  expect(screen.getAllByText(/^(Aviso|Card \d)$/).map(node=>node.props.children as unknown)).toEqual(['Aviso','Card 9','Card 8','Card 7','Card 6','Card 5','Card 4','Card 3']);
  await fireEvent.press(screen.getByRole('button',{name:pt.briefingSeeMoreLabel(2)}));
  expect(screen.getByText('Card 1')).toBeOnTheScreen();
  expect(screen.queryByRole('button',{name:pt.briefingSeeMoreLabel(2)})).toBeNull();
 } finally {f.close();}
});
