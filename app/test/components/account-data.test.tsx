import {existsSync} from 'node:fs';
import {act,fireEvent,render,screen,waitFor} from '@testing-library/react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {ThemeProvider} from '../../src/theme/theme.tsx';
import {tokens} from '../../src/theme/tokens.ts';
import {JourneyView} from '../../src/features/journey/screens.tsx';
import {useNavigation} from '../../src/features/journey/navigation.ts';
import type {AccountActions} from '../../src/features/journey/journey.ts';
import type {Session} from '../../src/core/identity/session.ts';
import type {ExportFiles} from '../../src/core/account/export.ts';
import {SyncHttpError} from '../../src/core/sync/synchronize.ts';
import {pt} from '../../src/i18n/pt-BR.ts';
import {fixture} from './fixture.ts';

// REQ-CTA-011/012 (Q349–Q353): "Exportar meus dados" and "Excluir conta" in Ajustes, and the deletion screen.
const frame={frame:{x:0,y:0,width:390,height:844},insets:{top:0,left:0,right:0,bottom:0}};
const id=(n:number)=>'01996300-0000-7000-8000-'+String(n).padStart(12,'0');
const profile={accountId:id(1),displayName:'Pessoa A',timeContext:{timezone:'UTC',dayStartHour:4},plan:'free',onboardedAt:null,analyticsConsentAt:null,revision:'1'};
const body={format:'ritmo-export-v1',exportedAt:'2026-10-09T13:00:00Z',accountId:id(1),email:'a@example.test',profile,entities:[{kind:'profile',value:profile}]};
const originalFetch=globalThis.fetch;
beforeEach(()=>{
 useNavigation.setState({key:null,gate:null,surface:'welcome',privacy:false,logout:false,draft:'',editingId:null,formFrom:'briefing',editingTaskId:null,taskFrom:'tasks'});
});
afterEach(()=>{globalThis.fetch=originalFetch;});
function exportFiles() {
 const shared:string[]=[];
 const files:ExportFiles={clear:jest.fn(async()=>{}),write:jest.fn(async(name:string)=>'file:///cache/'+name),share:jest.fn(async(uri:string)=>{shared.push(uri);})};
 return {files,shared};
}
/** The deletion goes through the real session; only the server answer is simulated. */
function answer(status:number,code?:string,retryAfter?:string) {
 const response={status,ok:status>=200&&status<300,headers:{get:(name:string)=>name==='Retry-After'?retryAfter??null:null},
  json:async()=>code?{error:{code,requestId:id(50),fields:[],retryAfterSeconds:null}}:undefined};
 globalThis.fetch=jest.fn(async()=>response as unknown as Response);
}
async function open(download:AccountActions['download']=async()=>body) {
 const {files,shared}=exportFiles();
 const f=fixture(undefined,undefined,undefined,(session:Session)=>({download,files,delete:password=>session.deleteAccount('http://fixture.invalid',password)}));
 await f.session.login('a@example.test','password');
 f.journey.confirmTime({timezone:'UTC',dayStartHour:4});
 await act(()=>{f.journey.skip();});
 await render(<SafeAreaProvider initialMetrics={frame}><ThemeProvider value={tokens('dark')}><JourneyView journey={f.journey}/></ThemeProvider></SafeAreaProvider>);
 await fireEvent.press(screen.getByRole('tab',{name:pt.settings}));
 return {...f,files,shared};
}
async function openDeletion() {
 const f=await open();
 await act(()=>f.scheduler.update({active:true,online:true}));
 await fireEvent.press(screen.getByRole('button',{name:pt.deleteAccount}));
 return f;
}
async function fill(password:string,word:string) {
 await fireEvent.changeText(screen.getByLabelText(pt.deletePassword),password);
 await fireEvent.changeText(screen.getByLabelText(pt.deleteConfirmLabel),word);
}
const confirm=()=>screen.getAllByRole('button',{name:pt.deleteAccount}).at(-1)!;

test('Ajustes has both entries, with labels and touch targets; offline the export says so without downloading',async()=>{
 const download=jest.fn(async()=>body),f=await open(download);
 try {
  expect(screen.getByText(pt.yourDataSection)).toBeOnTheScreen();
  const exportRow=screen.getByRole('button',{name:pt.exportData});
  expect(exportRow).toHaveProp('accessibilityHint',pt.exportDataHelp);
  expect(screen.getByRole('button',{name:pt.deleteAccount})).toBeOnTheScreen();
  for(const row of [exportRow,screen.getByRole('button',{name:pt.deleteAccount})])
   expect(row).toHaveStyle({minHeight:tokens('dark').metrics.preferenceRow});
  expect(tokens('dark').metrics.preferenceRow).toBeGreaterThanOrEqual(44);
  await fireEvent.press(exportRow);
  expect(download).not.toHaveBeenCalled();
  expect(screen.getByText(pt.accountProblems.offline)).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button',{name:pt.dismissExportNotice}));
  expect(screen.queryByText(pt.accountProblems.offline)).toBeNull();
 } finally {f.close();}
});

test('online, the export writes the dated file and opens the share sheet; 429 and 503 say what to do',async()=>{
 const answers:(()=>Promise<unknown>)[]=[async()=>body,async()=>{throw new SyncHttpError(429,'rate_limited','120');},
  async()=>{throw new SyncHttpError(503,'temporarily_unavailable');}];
 const f=await open(()=>answers.shift()!());
 try {
  await act(()=>f.scheduler.update({active:true,online:true}));
  await fireEvent.press(screen.getByRole('button',{name:pt.exportData}));
  await waitFor(()=>expect(screen.getByText(pt.exportDone)).toBeOnTheScreen());
  expect(f.files.write).toHaveBeenCalledWith('ritmo-export-2026-10-09.json',expect.any(String));
  expect(f.shared).toEqual(['file:///cache/ritmo-export-2026-10-09.json']);
  for(const message of [pt.accountRateLimited(2),pt.accountProblems.unavailable]) {
   await fireEvent.press(screen.getByRole('button',{name:pt.exportData}));
   await waitFor(()=>expect(screen.getByText(message)).toBeOnTheScreen());
  }
  expect(f.shared).toHaveLength(1);
 } finally {f.close();}
});

test('the deletion screen explains, offers to export first and enables the button only with a password and EXCLUIR',async()=>{
 const f=await openDeletion();
 try {
  expect(screen.getByRole('header',{name:pt.deleteAccount})).toBeOnTheScreen();
  expect(screen.getByText(pt.deleteAccountIntro)).toBeOnTheScreen();
  for(const point of pt.deleteAccountPoints) expect(screen.getByText(pt.bullet(point))).toBeOnTheScreen();
  expect(screen.getByRole('button',{name:pt.exportFirst})).toBeOnTheScreen();
  expect(screen.getByLabelText(pt.deletePassword)).toHaveProp('secureTextEntry',true);
  expect(screen.getByLabelText(pt.deleteConfirmLabel)).toBeOnTheScreen();
  expect(confirm()).toBeDisabled();
  await fill('password','EXCLUI');expect(confirm()).toBeDisabled();
  await fill('','EXCLUIR');expect(confirm()).toBeDisabled();
  await fill('password','excluir');expect(confirm()).toBeDisabled();
  await fill('password','EXCLUIR');expect(confirm()).toBeEnabled();
  await fireEvent.press(screen.getByRole('button',{name:pt.exportFirst}));
  await waitFor(()=>expect(screen.getByText(pt.exportDone)).toBeOnTheScreen());
  expect(f.shared).toHaveLength(1);
  expect(f.journey.state().gate).toBe('account');
 } finally {f.close();}
});

test('a wrong password says "Senha incorreta." and keeps the account, its data and the session',async()=>{
 const f=await openDeletion();
 try {
  await act(()=>{f.journey.create('Ler','reading','blue',false);});
  answer(403,'invalid_credentials');
  await fill('errada-123','EXCLUIR');
  await fireEvent.press(confirm());
  await waitFor(()=>expect(screen.getByText(pt.accountProblems.wrongPassword)).toBeOnTheScreen());
  expect(f.journey.state().gate).toBe('account');
  expect(f.journey.state().authenticationRequired).toBe(false);
  expect(f.journey.state().local?.managementHabits.map(habit=>habit.title)).toEqual(['Ler']);
  expect(existsSync(f.path())).toBe(true);
  // Typing again clears the message.
  await fireEvent.changeText(screen.getByLabelText(pt.deletePassword),'password');
  expect(screen.queryByText(pt.accountProblems.wrongPassword)).toBeNull();
 } finally {f.close();}
});

test('too many attempts, the server down and no connection each say what to do, keeping everything',async()=>{
 const f=await openDeletion();
 try {
  await fill('password','EXCLUIR');
  for(const [status,code,retry,message] of [[429,'rate_limited','300',pt.accountRateLimited(5)],[503,'temporarily_unavailable',undefined,pt.accountProblems.unavailable]] as const) {
   answer(status,code,retry);
   await fireEvent.press(confirm());
   await waitFor(()=>expect(screen.getByText(message)).toBeOnTheScreen());
  }
  await act(()=>f.scheduler.update({active:true,online:false}));
  await fireEvent.press(confirm());
  expect(screen.getByText(pt.accountProblems.offline)).toBeOnTheScreen();
  expect(f.journey.state().gate).toBe('account');
  expect(existsSync(f.path())).toBe(true);
 } finally {f.close();}
});

test('a confirmed deletion erases the account here and the entry says "Esta conta foi excluída."',async()=>{
 const f=await openDeletion();
 try {
  await act(()=>{f.journey.create('Ler','reading','blue',false);});
  answer(204);
  await fill('password','EXCLUIR');
  await fireEvent.press(confirm());
  await waitFor(()=>expect(screen.getByText(pt.accountDeletedTitle)).toBeOnTheScreen());
  expect(screen.getByText(pt.accountDeletedBody)).toBeOnTheScreen();
  expect(screen.getByRole('button',{name:pt.register})).toBeOnTheScreen();
  expect(f.journey.state().gate).toBe('entry');
  expect(existsSync(f.path())).toBe(false);
  expect(f.files.clear).toHaveBeenCalled();
  const [request]=(globalThis.fetch as jest.Mock).mock.calls[0] as [string];
  expect(request).toBe('http://fixture.invalid/api/v1/account/delete');
  await fireEvent.press(screen.getByRole('button',{name:pt.accountDeletedDismiss}));
  expect(screen.queryByText(pt.accountDeletedTitle)).toBeNull();
 } finally {f.close();}
});
