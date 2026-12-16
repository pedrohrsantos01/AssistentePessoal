import {act,fireEvent,render,screen} from '@testing-library/react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {ThemeProvider} from '../../src/theme/theme.tsx';
import {tokens} from '../../src/theme/tokens.ts';
import {JourneyView} from '../../src/features/journey/screens.tsx';
import {useNavigation} from '../../src/features/journey/navigation.ts';
import {pt} from '../../src/i18n/pt-BR.ts';
import {fixture} from './fixture.ts';

// REQ-HAB-011 (Q137, Q179, Q327–Q330): the Briefing asks to update the zone of the profile after a trip.
const frame={frame:{x:0,y:0,width:390,height:844},insets:{top:0,left:0,right:0,bottom:0}};
const mount=(f:ReturnType<typeof fixture>)=>render(<SafeAreaProvider initialMetrics={frame}>
 <ThemeProvider value={tokens('dark')}><JourneyView journey={f.journey}/></ThemeProvider>
</SafeAreaProvider>);
const home='America/Sao_Paulo',trip='Asia/Tokyo';
const title=()=>screen.queryByText(pt.timezoneChangeTitle);
beforeEach(()=>{
 useNavigation.setState({key:null,gate:null,surface:'welcome',privacy:false,logout:false,draft:'',editingId:null,formFrom:'briefing',editingTaskId:null,taskFrom:'tasks'});
});

test('the zone read when the app opens is compared only after onboarding; "Manter" lasts until the device leaves that zone',async()=>{
 const device={zone:trip},f=fixture(undefined,device);
 try {
  await f.session.login('a@example.test','password');
  expect(f.journey.state().timezoneChange).toBeFalsy();
  f.journey.confirmTime({timezone:home,dayStartHour:4});
  expect(f.journey.state().timezoneChange).toBeFalsy();
  await act(()=>{f.journey.skip();});
  await mount(f);
  expect(title()).toBeOnTheScreen();
  expect(screen.getByText(pt.timezoneChangeBody(trip,home))).toBeOnTheScreen();
  const before=f.session.account().operations().length;
  await fireEvent.press(screen.getByRole('button',{name:pt.timezoneKeepLabel(home)}));
  expect(title()).toBeNull();
  expect(f.session.account().operations()).toHaveLength(before);
  expect(f.session.account().profile().timeContext.timezone).toBe(home);

  // The device is read again only on return to the foreground (spec/02 edge 14).
  await act(()=>{f.journey.sampleDeviceTimezone();});
  expect(title()).toBeNull();
  device.zone='Europe/Lisbon';
  expect(title()).toBeNull();
  await act(()=>{f.journey.sampleDeviceTimezone();});
  expect(screen.getByText(pt.timezoneChangeBody('Europe/Lisbon',home))).toBeOnTheScreen();

  // Q328: back home, the mark is gone and the next trip to the refused zone asks again.
  device.zone=home;
  await act(()=>{f.journey.sampleDeviceTimezone();});
  expect(title()).toBeNull();
  device.zone=trip;
  await act(()=>{f.journey.sampleDeviceTimezone();});
  expect(title()).toBeOnTheScreen();
 } finally {f.close();}
});

test('only the last zone refused with "Manter" is kept (Q179)',async()=>{
 const device={zone:trip},f=fixture(undefined,device);
 try {
  await f.session.login('a@example.test','password');
  f.journey.confirmTime({timezone:home,dayStartHour:4});
  await act(()=>{f.journey.skip();});
  expect(f.journey.keepTimezone()).toBe(true);
  expect(f.journey.state().timezoneChange).toBeFalsy();
  device.zone='Europe/Lisbon';
  await act(()=>{f.journey.sampleDeviceTimezone();});
  expect(f.journey.keepTimezone()).toBe(true);
  device.zone=trip;
  await act(()=>{f.journey.sampleDeviceTimezone();});
  // Lisbon replaced Tokyo as the refused zone: Tokyo asks again.
  expect(f.journey.state().timezoneChange).toEqual({device:trip,profile:home});
 } finally {f.close();}
});

test('"Atualizar" changes only the zone, offline, and explains how to fill the day left behind',async()=>{
 const device={zone:trip},f=fixture(undefined,device);
 try {
  await f.session.login('a@example.test','password');
  f.journey.confirmTime({timezone:home,dayStartHour:6});
  await act(()=>{f.journey.skip();});
  await mount(f);
  await fireEvent.press(screen.getByRole('button',{name:pt.timezoneUpdateLabel(trip)}));
  expect(f.session.account().operations().at(-1)?.command).toMatchObject({type:'profile.setOnboarding',timeContext:{timezone:trip,dayStartHour:6},completed:true});
  expect(f.session.account().profile().timeContext).toEqual({timezone:trip,dayStartHour:6});
  expect(title()).toBeNull();
  expect(screen.getByText(pt.timezoneUpdated)).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button',{name:pt.dismissTimezoneNotice}));
  expect(screen.queryByText(pt.timezoneUpdated)).toBeNull();
  await act(()=>{f.journey.sampleDeviceTimezone();});
  expect(title()).toBeNull();
 } finally {f.close();}
});

test('without the zone of the device (tests and recovery), the Briefing never asks',async()=>{
 const f=fixture();
 try {
  await f.session.login('a@example.test','password');
  f.journey.confirmTime({timezone:home,dayStartHour:4});
  await act(()=>{f.journey.skip();});
  await act(()=>{f.journey.sampleDeviceTimezone();});
  expect(f.journey.state().timezoneChange).toBeFalsy();
 } finally {f.close();}
});
