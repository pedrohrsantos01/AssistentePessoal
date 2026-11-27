import type {ConfigContext} from 'expo/config';
export default ({config}:ConfigContext)=>{
 const http=process.env.EXPO_PUBLIC_RITMO_HTTP_HARNESS==='1';
 const technical=process.env.EXPO_PUBLIC_RITMO_TECHNICAL_HARNESS==='1';
 const journey=process.env.EXPO_PUBLIC_RITMO_JOURNEY_TEST==='1';
 const notificationJourney=process.env.EXPO_PUBLIC_RITMO_NOTIFICATION_JOURNEY_TEST==='1';
 const readOnly=process.env.EXPO_PUBLIC_RITMO_READONLY_TEST==='1',updated=process.env.EXPO_PUBLIC_RITMO_READONLY_UPDATED==='1';
 const performance=process.env.EXPO_PUBLIC_RITMO_PERF_TEST==='1';
 const performanceMode=process.env.EXPO_PUBLIC_RITMO_PERF_MODE;
 // Spike REQ-HAB-008b: isolated, serverless package; never combined with another variant.
 const notificationSpike=process.env.EXPO_PUBLIC_RITMO_NOTIFICATION_SPIKE==='1';
 if(notificationJourney&&(!journey||http||technical||readOnly||performance||notificationSpike)) throw new Error('isolated_notification_journey_required');
 if(notificationSpike&&(http||technical||journey||readOnly||performance)) throw new Error('isolated_notification_spike_required');
 if(performance&&(performanceMode!=='lightweight'&&performanceMode!=='detailed')||!performance&&performanceMode)throw new Error('explicit_performance_mode_required');
 if(performance&&!readOnly)throw new Error('isolated_performance_variant_required');
 if(readOnly&&(!journey||http||technical)||updated&&!readOnly) throw new Error('isolated_readonly_variant_required');
 return {...config,version:readOnly?(updated?'0.1.1':'0.1.0'):config.version,name:notificationSpike?'Ritmo — spike de notificação':notificationJourney?'Ritmo — ensaio de notificações':readOnly?'Ritmo — ensaio de leitura':http?'Ritmo HTTP harness':technical?'Ritmo — harness técnico':'Ritmo',slug:'ritmo',scheme:'ritmo',userInterfaceStyle:'automatic',
  android:{...config.android,
   // Q114: inexact alarms only, whatever a dependency declares.
   blockedPermissions:['android.permission.SCHEDULE_EXACT_ALARM','android.permission.USE_EXACT_ALARM'],
   package:notificationSpike?'dev.ritmo.notificationspike':notificationJourney?'dev.ritmo.notificationsjourney':http?'dev.ritmo.httpharness':technical?'dev.ritmo.foundationharness':readOnly?'dev.ritmo.readonlytest':journey?'dev.ritmo.journeytest':'dev.ritmo.app'},
  plugins:[...(config.plugins??[]),'expo-router','expo-font','expo-system-ui','expo-notifications',['./harness/with-performance-probe.cjs',{enabled:performance,detailed:performanceMode==='detailed'}],'./plugins/with-font-licenses.cjs',['./harness/with-http-harness.cjs',{enabled:http||journey}]],
 };
};
