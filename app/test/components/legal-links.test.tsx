import {fireEvent,render,screen} from '@testing-library/react-native';
import {openBrowserAsync} from 'expo-web-browser';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {ThemeProvider} from '../../src/theme/theme.tsx';
import {tokens} from '../../src/theme/tokens.ts';
import {JourneyView} from '../../src/features/journey/screens.tsx';
import {useNavigation} from '../../src/features/journey/navigation.ts';
import {pt} from '../../src/i18n/pt-BR.ts';
import {fixture} from './fixture.ts';
import type {Journey} from '../../src/features/journey/journey.ts';
jest.mock('expo-web-browser',()=>({openBrowserAsync:jest.fn()}));
const origin='EXPO_PUBLIC_RITMO_API_ORIGIN';
const mount=(journey:Journey)=>render(<SafeAreaProvider initialMetrics={{frame:{x:0,y:0,width:390,height:844},insets:{top:0,left:0,right:0,bottom:0}}}><ThemeProvider value={tokens('dark')}><JourneyView journey={journey}/></ThemeProvider></SafeAreaProvider>);
const openPrivacy=async()=>{await fireEvent.press(screen.getByRole('button',{name:pt.register}));await fireEvent.press(screen.getByRole('button',{name:pt.registrationNoticeLabel}));expect(screen.getByRole('header',{name:pt.privacyTitle})).toBeOnTheScreen();};
beforeEach(()=>{jest.useFakeTimers();jest.mocked(openBrowserAsync).mockReset();useNavigation.setState({key:null,gate:null,surface:'welcome',privacy:false,logout:false,draft:'',editingId:null,formFrom:'briefing'});});
afterEach(()=>{delete process.env[origin];jest.useRealTimers();});
test('before registration the privacy sheet opens the policy and the terms on the product origin in the browser',async()=>{
 process.env[origin]='https://ritmo.phsdev.com';jest.mocked(openBrowserAsync).mockResolvedValue({type:'dismiss'} as Awaited<ReturnType<typeof openBrowserAsync>>);const f=fixture();try {
  await mount(f.journey);await openPrivacy();
  await fireEvent.press(screen.getByRole('button',{name:pt.openPrivacyPolicy}));expect(openBrowserAsync).toHaveBeenLastCalledWith('https://ritmo.phsdev.com/privacidade');
  await fireEvent.press(screen.getByRole('button',{name:pt.openTerms}));expect(openBrowserAsync).toHaveBeenLastCalledWith('https://ritmo.phsdev.com/termos');
  expect(screen.queryByText(pt.legalOpenFailure)).toBeNull();
 } finally {f.close();}
},30000);
test('a browser failure is reported in the sheet and the sheet still closes',async()=>{
 process.env[origin]='https://ritmo.phsdev.com';jest.mocked(openBrowserAsync).mockRejectedValue(new Error('fixture'));const f=fixture();try {
  await mount(f.journey);await openPrivacy();
  await fireEvent.press(screen.getByRole('button',{name:pt.openPrivacyPolicy}));expect(await screen.findByText(pt.legalOpenFailure)).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button',{name:pt.close}));expect(screen.queryByRole('header',{name:pt.privacyTitle})).toBeNull();
 } finally {f.close();}
},30000);
test('without an HTTPS product origin the sheet offers no external link',async()=>{
 process.env[origin]='http://127.0.0.1:18766';const f=fixture();try {
  await mount(f.journey);await openPrivacy();
  expect(screen.queryByRole('button',{name:pt.openPrivacyPolicy})).toBeNull();expect(screen.queryByRole('button',{name:pt.openTerms})).toBeNull();
 } finally {f.close();}
},30000);
