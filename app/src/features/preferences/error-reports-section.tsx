import {useSyncExternalStore} from 'react';
import {View} from 'react-native';
import {useTheme} from '../../theme/theme.tsx';
import {Banner,Button,Card,SwitchRow,Type} from '../../ui/primitives.tsx';
import {pt} from '../../i18n/pt-BR.ts';
import {errorReports,type ErrorReports} from '../../core/telemetry/error-reports.ts';
function Choice({reports}:{reports:ErrorReports}) {
 const state=useSyncExternalStore(reports.subscribe,reports.state),t=useTheme();
 return <View style={{gap:t.space.small}}><Type size="caption" mono medium header tone="secondary" style={{letterSpacing:t.metrics.sectionLetter,marginHorizontal:t.space.micro}}>{pt.privacySection}</Type>
  <Card decorated={false} style={{paddingHorizontal:t.space.inputInset,paddingVertical:t.space.tiny,gap:t.space.none}}>
   <SwitchRow label={pt.errorReports} description={pt.errorReportsHelp} checked={state.enabled} disabled={state.error==='read'} onPress={()=>reports.choose(!state.enabled)}/>
  </Card>
  {state.error&&<Banner message={state.error==='read'?pt.errorReportsReadFailure:pt.errorReportsWriteFailure} error/>}
  {state.error==='read'&&<Button secondary compact label={pt.retry} onPress={reports.load}/>}
 </View>;
}
/** REQ-NFR-003 (Q166, Q354): "Relatórios de erro" in Ajustes. Absent when this build sends nothing. */
export function ErrorReportsSection() {const reports=errorReports();return reports?<Choice reports={reports}/>:null;}
