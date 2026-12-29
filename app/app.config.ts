import type {ConfigContext,ExpoConfig} from 'expo/config';
import {errorReportsDsn} from './src/core/telemetry/filter.ts';
type Env=Readonly<Record<string,string|undefined>>;
type AndroidIntentFilter=NonNullable<NonNullable<ExpoConfig['android']>['intentFilters']>[number];
// Permissions that Expo/RN dependencies merge in but the published product never needs (Q173).
export const productBlockedPermissions=['android.permission.SYSTEM_ALERT_WINDOW','android.permission.READ_EXTERNAL_STORAGE','android.permission.WRITE_EXTERNAL_STORAGE'] as const;
// Q114: local notifications use inexact alarms in every Android build.
export const inexactAlarmBlockedPermissions=['android.permission.SCHEDULE_EXACT_ALARM','android.permission.USE_EXACT_ALARM'] as const;
// REQ-IA-009 / Q187: the only speech services the app declares and uses; the plugin also adds RECORD_AUDIO.
export const speechServicePackages=['com.google.android.googlequicksearchbox','com.google.android.tts'] as const;
export const passwordResetPath='/password-reset';
// The published product only talks to an exact HTTPS origin: no path, query, fragment, credentials or trailing slash.
export function productOrigin(value:string|undefined):string {
 if(!value) throw new Error('product_api_origin_required');
 let url:URL;
 try {url=new URL(value);} catch {throw new Error('product_api_origin_invalid');}
 if(url.protocol!=='https:'||url.username||url.password||url.origin!==value) throw new Error('product_api_origin_invalid');
 return url.origin;
}
// App Links for password recovery: exactly one verified HTTPS filter for the configured host and the exact path (Q89).
export function passwordResetIntentFilter(origin:string):AndroidIntentFilter {
 return {action:'VIEW',autoVerify:true,category:['BROWSABLE','DEFAULT'],data:[{scheme:'https',host:new URL(origin).host,path:passwordResetPath}]};
}
export function resolveAppConfig(config:ExpoConfig,env:Env):ExpoConfig {
 const http=env.EXPO_PUBLIC_RITMO_HTTP_HARNESS==='1';
 const technical=env.EXPO_PUBLIC_RITMO_TECHNICAL_HARNESS==='1';
 const journey=env.EXPO_PUBLIC_RITMO_JOURNEY_TEST==='1';
 const readOnly=env.EXPO_PUBLIC_RITMO_READONLY_TEST==='1',updated=env.EXPO_PUBLIC_RITMO_READONLY_UPDATED==='1';
 const performance=env.EXPO_PUBLIC_RITMO_PERF_TEST==='1';
 const performanceMode=env.EXPO_PUBLIC_RITMO_PERF_MODE;
 const notificationJourney=env.EXPO_PUBLIC_RITMO_NOTIFICATION_JOURNEY_TEST==='1';
 const notificationSpike=env.EXPO_PUBLIC_RITMO_NOTIFICATION_SPIKE==='1';
 const variant=env.RITMO_APP_VARIANT;
 if(notificationJourney&&(!journey||http||technical||readOnly||performance||notificationSpike)) throw new Error('isolated_notification_journey_required');
 if(notificationSpike&&(http||technical||journey||readOnly||performance)) throw new Error('isolated_notification_spike_required');
 if(performance&&(performanceMode!=='lightweight'&&performanceMode!=='detailed')||!performance&&performanceMode)throw new Error('explicit_performance_mode_required');
 if(performance&&!readOnly)throw new Error('isolated_performance_variant_required');
 if(readOnly&&(!journey||http||technical)||updated&&!readOnly) throw new Error('isolated_readonly_variant_required');
 if(variant!==undefined&&variant!=='preview'&&variant!=='development') throw new Error('unknown_app_variant');
 const harness=http||technical||journey||readOnly||notificationSpike;
 if(variant&&harness) throw new Error('isolated_preview_variant_required');
 // Product and preview share the release configuration; only the product declares verified App Links (Q216).
 // Development is the product served by Metro through a development client: same origin rules, own package, debug tooling kept.
 const release=!harness,preview=variant==='preview',development=variant==='development';
 const origin=release?productOrigin(env.EXPO_PUBLIC_RITMO_API_ORIGIN):undefined;
 errorReportsDsn(env.EXPO_PUBLIC_RITMO_SENTRY_DSN); // Q166: a wrong address stops the build instead of failing silently on the device.
 const projectId=env.RITMO_EAS_PROJECT_ID;
 const androidPackage=notificationSpike?'dev.ritmo.notificationspike':notificationJourney?'dev.ritmo.notificationsjourney':http?'dev.ritmo.httpharness':technical?'dev.ritmo.foundationharness':readOnly?'dev.ritmo.readonlytest':journey?'dev.ritmo.journeytest':preview?'dev.ritmo.preview':development?'dev.ritmo.development':'dev.ritmo.app';
 return {...config,...(readOnly?{version:updated?'0.1.1':'0.1.0'}:{}),name:notificationSpike?'Ritmo — spike de notificação':notificationJourney?'Ritmo — ensaio de notificações':readOnly?'Ritmo — ensaio de leitura':http?'Ritmo HTTP harness':technical?'Ritmo — harness técnico':development?'Ritmo — desenvolvimento':'Ritmo',slug:'ritmo',scheme:'ritmo',userInterfaceStyle:'automatic',
  android:{...config.android,package:androidPackage,
   blockedPermissions:[...inexactAlarmBlockedPermissions,...(release&&!development?productBlockedPermissions:[])],
   ...(release&&!preview&&!development&&origin?{intentFilters:[passwordResetIntentFilter(origin)]}:{})},
  ...(release&&projectId?{extra:{...config.extra,eas:{projectId}}}:{}),
  // Listed explicitly so Expo does not auto-apply it: only the development variant gets the exp+ritmo launcher scheme.
  plugins:[...(config.plugins??[]),['expo-dev-client',{addGeneratedScheme:development}],'expo-router','expo-font','expo-system-ui','expo-notifications',['expo-speech-recognition',{androidSpeechServicePackages:[...speechServicePackages]}],'expo-status-bar','expo-web-browser',['./harness/with-performance-probe.cjs',{enabled:performance,detailed:performanceMode==='detailed'}],'./plugins/with-font-licenses.cjs',['./harness/with-http-harness.cjs',{enabled:http||journey}]],
 };
}
export default ({config}:ConfigContext):ExpoConfig=>resolveAppConfig(config as ExpoConfig,process.env);
