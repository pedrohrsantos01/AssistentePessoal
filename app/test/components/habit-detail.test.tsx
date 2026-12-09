import {act,fireEvent,render,screen} from '@testing-library/react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {ThemeProvider} from '../../src/theme/theme.tsx';
import {tokens} from '../../src/theme/tokens.ts';
import {JourneyView} from '../../src/features/journey/screens.tsx';
import {useNavigation} from '../../src/features/journey/navigation.ts';
import {pt} from '../../src/i18n/pt-BR.ts';
import {shiftDayKey} from '../../src/features/gamification/domain/streak.ts';
import {fixture} from './fixture.ts';

const frame={frame:{x:0,y:0,width:390,height:844},insets:{top:0,left:0,right:0,bottom:0}};
const theme=tokens('dark');
const mount=(f:ReturnType<typeof fixture>)=>render(<SafeAreaProvider initialMetrics={frame}>
 <ThemeProvider value={theme}><JourneyView journey={f.journey}/></ThemeProvider>
</SafeAreaProvider>);
beforeEach(()=>{
 jest.useFakeTimers();
 useNavigation.setState({key:null,gate:null,surface:'welcome',privacy:false,logout:false,draft:'',editingId:null,formFrom:'briefing',editingTaskId:null,taskFrom:'tasks'});
});
afterEach(()=>jest.useRealTimers());

async function seeded(f:ReturnType<typeof fixture>,quantitative:boolean) {
 await f.session.login('a@example.test','password');f.journey.skip();
 const today=f.journey.state().day!,start=shiftDayKey(today,-3),store=f.session.account(),context=store.profile().timeContext;
 const base={type:'habit.create' as const,habitId:'01996300-0000-7000-8000-000000000777',title:'Ler',startDayKey:start,timeContext:context,
  iconKey:null,colorToken:null,sortOrder:0,reminderTimes:[]};
 await act(()=>{store.enqueue(quantitative?{...base,habitType:'quantitative',scheduleKind:'daily',unit:'pág',targetAmount:'10.000'}:
  {...base,habitType:'binary',scheduleKind:'daily'},'01996300-0000-7000-8000-000000000778',start+'T12:00:00Z');});
 await mount(f);
 await fireEvent.press(screen.getByRole('tab',{name:pt.habits}));
 await fireEvent.press(screen.getByRole('button',{name:pt.historyLabel('Ler')}));
 return {today,start,store};
}

test('the management opens the history, whose last 7 days record a missed day retroactively',async()=>{
 const f=fixture();
 try {
  const {start,store}=await seeded(f,false);
  expect(screen.getByText(pt.lastSevenDays)).toBeOnTheScreen();
  expect(screen.getByText(pt.currentStreak)).toBeOnTheScreen();
  expect(screen.getByRole('image',{name:/^Dias cumpridos por mês/})).toBeOnTheScreen();
  const outside=screen.getAllByRole('checkbox',{name:new RegExp(pt.dayStates.outside+'$')});
  expect(outside).toHaveLength(3);
  expect(outside[0]).toBeDisabled();
  const missed=screen.getAllByRole('checkbox',{name:new RegExp(pt.dayStates.missed+'$')});
  expect(missed).toHaveLength(3);
  await fireEvent.press(missed[0]!);
  expect(store.operations().at(-1)?.command).toMatchObject({type:'habit.mark',dayKey:start});
  expect(screen.getAllByRole('checkbox',{name:new RegExp(', '+pt.dayStates.done+'$'),checked:true})).toHaveLength(1);
  await fireEvent.press(screen.getByRole('checkbox',{name:new RegExp(', '+pt.dayStates.done+'$')}));
  expect(store.operations().at(-1)?.command).toMatchObject({type:'habit.unmark',dayKey:start});
 } finally {f.close();}
});

test('Q293: a quantitative day opens its own quantity sheet and records on that day',async()=>{
 const f=fixture();
 try {
  const {start,store}=await seeded(f,true);
  const days=screen.getAllByRole('button',{name:new RegExp(pt.dayStates.missed+'$')});
  await fireEvent.press(days[0]!);
  await fireEvent.changeText(screen.getByLabelText(pt.habitRegisteredValue),'4');
  await fireEvent.press(screen.getByRole('button',{name:pt.saveHabitContribution}));
  expect(store.operations().at(-1)?.command).toMatchObject({type:'habit.addContribution',dayKey:start,amount:'4.000'});
  expect(screen.getAllByRole('button',{name:new RegExp(pt.dayStates.partial+'$')})).toHaveLength(1);
 } finally {f.close();}
});
