import {fireEvent,render,screen,waitFor} from '@testing-library/react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {ThemeProvider} from '../../src/theme/theme.tsx';
import {tokens} from '../../src/theme/tokens.ts';
import {pt} from '../../src/i18n/pt-BR.ts';
import {ErrorReportsSection} from '../../src/features/preferences/error-reports-section.tsx';
import {ErrorReports,installErrorReports,type ReportStorage} from '../../src/core/telemetry/error-reports.ts';
import {sentrySender,type SenderSetup} from '../../src/core/telemetry/sentry-sender.ts';
const SECRET='Consulta da Marina marina@example.com';
const mount=()=>render(<SafeAreaProvider initialMetrics={{frame:{x:0,y:0,width:390,height:844},insets:{top:0,left:0,right:0,bottom:0}}}><ThemeProvider value={tokens('dark')}><ErrorReportsSection/></ThemeProvider></SafeAreaProvider>);
const quiet={start:()=>{},stop:()=>{},capture:()=>{},crumb:()=>{}};
afterEach(()=>installErrorReports(null));
test('a build with no destination shows no switch',async()=>{await mount();expect(screen.queryByRole('switch')).toBeNull();});
test('the switch turns reports off and tells when the choice could not be saved',async()=>{
 let broken=false,value:string|null=null;const storage:ReportStorage={get:()=>value,set:next=>{if(broken)throw new Error('fixture');value=next;}};
 const reports=new ErrorReports(storage,quiet);reports.load();installErrorReports(reports);await mount();
 expect(screen.getByRole('switch',{name:pt.errorReports})).toBeChecked();
 await fireEvent.press(screen.getByRole('switch',{name:pt.errorReports}));expect(screen.getByRole('switch',{name:pt.errorReports})).not.toBeChecked();expect(value).toBe('off');
 broken=true;await fireEvent.press(screen.getByRole('switch',{name:pt.errorReports}));expect(screen.getByRole('switch',{name:pt.errorReports})).not.toBeChecked();expect(screen.getByText(pt.errorReportsWriteFailure)).toBeOnTheScreen();
});
test('an unreadable choice locks the switch and offers to read again',async()=>{
 let broken=true;const reports=new ErrorReports({get:()=>{if(broken)throw new Error('fixture');return 'off';},set:()=>{}},quiet);reports.load();installErrorReports(reports);await mount();
 expect(screen.getByRole('switch',{name:pt.errorReports})).toBeDisabled();broken=false;
 await fireEvent.press(screen.getByRole('button',{name:pt.retry}));expect(screen.getByRole('switch',{name:pt.errorReports})).toBeEnabled();expect(screen.queryByText(pt.errorReportsReadFailure)).toBeNull();
});
test('the real SDK sends only the filtered report, and nothing at all once turned off',async()=>{
 const sent:string[]=[];
 const transport:NonNullable<SenderSetup['transport']>=()=>({send:async envelope=>{sent.push(JSON.stringify(envelope));return {statusCode:200};},flush:async()=>true});
 const sender=sentrySender({dsn:'https://'+'a'.repeat(32)+'@o1.ingest.de.sentry.io/1',release:'ritmo-app@0.0.0',environment:'test',os:'android',osVersion:'36',transport});
 let value:string|null=null;const reports=new ErrorReports({get:()=>value,set:next=>{value=next;}},sender);
 const arrive=(count:number)=>waitFor(()=>expect(sent).toHaveLength(count),{timeout:5000}),pause=()=>new Promise(resolve=>{setTimeout(resolve,1000);});
 reports.load();reports.screen('tasks');console.info(SECRET);reports.capture(new TypeError(SECRET),'tasks');await arrive(1);
 expect(sent[0]).toContain('TypeError');expect(sent[0]).toContain('ritmo.screen');expect(sent[0]).not.toMatch(/Marina|example\.com/);
 reports.choose(false);reports.capture(new Error(SECRET),'tasks');sender.capture(new Error(SECRET),'tasks');await pause();expect(sent).toHaveLength(1);
 reports.choose(true);reports.capture(new RangeError(SECRET),'tasks');await arrive(2);expect(sent[1]).not.toMatch(/Marina|example\.com/);
 reports.choose(false);
},30000);
