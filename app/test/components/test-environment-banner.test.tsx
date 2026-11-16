import {act,fireEvent,render,screen} from '@testing-library/react-native';
import {StyleSheet} from 'react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {ThemeProvider} from '../../src/theme/theme.tsx';
import {tokens} from '../../src/theme/tokens.ts';
import {JourneyView} from '../../src/features/journey/screens.tsx';
import {useNavigation} from '../../src/features/journey/navigation.ts';
import {TestEnvironmentBanner} from '../../src/ui/TestEnvironmentBanner.tsx';
import {pt} from '../../src/i18n/pt-BR.ts';
import {fixture} from './fixture.ts';
import type {Journey} from '../../src/features/journey/journey.ts';
const flag='EXPO_PUBLIC_RITMO_TEST_ENVIRONMENT';
const mount=(journey:Journey)=>render(<SafeAreaProvider initialMetrics={{frame:{x:0,y:0,width:390,height:844},insets:{top:0,left:0,right:0,bottom:0}}}><ThemeProvider value={tokens('dark')}><JourneyView journey={journey}/></ThemeProvider></SafeAreaProvider>);
const expectBanner=()=>{
 const banner=screen.getByLabelText(pt.testEnvironment);
 expect(banner).toBeOnTheScreen();expect(banner.props.accessibilityRole).toBe('text');expect(banner.props.pointerEvents).toBe('none');
 expect(screen.getByText(pt.symbols.warning)).toBeOnTheScreen();expect(screen.getByText(pt.testEnvironment)).toBeOnTheScreen();
};
beforeEach(()=>{jest.useFakeTimers();useNavigation.setState({key:null,gate:null,surface:'welcome',privacy:false,logout:false,draft:'',editingId:null,formFrom:'briefing'});});
afterEach(()=>{delete process.env[flag];jest.useRealTimers();});
test('with the flag, the fixed banner is present and accessible on entry, account forms and recovery',async()=>{
 process.env[flag]='1';const f=fixture();try {
  await mount(f.journey);expectBanner();
  await fireEvent.press(screen.getByRole('button',{name:pt.register}));expect(screen.getByLabelText(pt.name)).toBeOnTheScreen();expectBanner();
  await fireEvent.press(screen.getByRole('button',{name:pt.back}));await fireEvent.press(screen.getByRole('button',{name:pt.hasAccount}));expectBanner();
  await fireEvent.press(screen.getByRole('button',{name:pt.forgotPassword}));expect(screen.getByLabelText(pt.email)).toBeOnTheScreen();expectBanner();
 } finally {f.close();}
},30000);
test('with the flag, the banner stays on onboarding, Briefing, management and settings',async()=>{
 process.env[flag]='1';const f=fixture();try {
  await act(async()=>{await f.session.login('a@example.test','password');});await mount(f.journey);
  expect(screen.getByRole('button',{name:pt.continue})).toBeOnTheScreen();expectBanner();
  await fireEvent.press(screen.getByRole('button',{name:pt.continue}));await fireEvent.press(screen.getByRole('button',{name:pt.skip}));
  expect(screen.getByRole('header',{name:pt.emptyTitle})).toBeOnTheScreen();expectBanner();
  await fireEvent.press(screen.getByRole('tab',{name:pt.habits}));expect(screen.getByRole('header',{name:pt.habits})).toBeOnTheScreen();expectBanner();
  await fireEvent.press(screen.getByRole('tab',{name:pt.settings}));expect(screen.getByRole('header',{name:pt.settings})).toBeOnTheScreen();expectBanner();
 } finally {f.close();}
},30000);
test('without the flag nothing is rendered on entry',async()=>{
 const f=fixture();try {
  await mount(f.journey);expect(screen.getByRole('button',{name:pt.register})).toBeOnTheScreen();expect(screen.queryByTestId('test-environment-banner')).toBeNull();expect(screen.queryByText(pt.testEnvironment)).toBeNull();
 } finally {f.close();}
},30000);
test('without the flag nothing is rendered on onboarding, Briefing and management',async()=>{
 const f=fixture();try {
  await act(async()=>{await f.session.login('a@example.test','password');});await mount(f.journey);
  expect(screen.queryByTestId('test-environment-banner')).toBeNull();
  await fireEvent.press(screen.getByRole('button',{name:pt.continue}));await fireEvent.press(screen.getByRole('button',{name:pt.skip}));expect(screen.queryByTestId('test-environment-banner')).toBeNull();
  await fireEvent.press(screen.getByRole('tab',{name:pt.habits}));expect(screen.queryByTestId('test-environment-banner')).toBeNull();
 } finally {f.close();}
},30000);
test('the banner uses warning tokens, has no dismiss control and wraps at 200% text',async()=>{
 const t=tokens('light');await render(<ThemeProvider value={t}><TestEnvironmentBanner enabled/></ThemeProvider>);
 const banner=screen.getByTestId('test-environment-banner'),style=StyleSheet.flatten(banner.props.style);
 expect(style.backgroundColor).toBe(t.bg.warning);expect(style.borderBottomColor).toBe(t.status.warning);expect(style.height).toBeUndefined();expect(style.maxHeight).toBeUndefined();
 expect(screen.queryByRole('button')).toBeNull();
 const text=screen.getByText(pt.testEnvironment);expect(text.props.numberOfLines).toBeUndefined();expect(StyleSheet.flatten(text.props.style).flex).toBe(1);
 expect(screen.getByText(pt.symbols.warning).props.style.color).toBe(t.status.warning);
 
});
test('an explicitly disabled banner renders nothing',async()=>{
 await render(<ThemeProvider value={tokens('dark')}><TestEnvironmentBanner enabled={false}/></ThemeProvider>);expect(screen.queryByTestId('test-environment-banner')).toBeNull();
});
