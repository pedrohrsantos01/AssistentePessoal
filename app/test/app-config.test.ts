import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {ExpoConfig} from 'expo/config';
import base from '../app.json' with {type:'json'};
import eas from '../eas.json' with {type:'json'};
import pkg from '../package.json' with {type:'json'};
import {devClientEnv} from '../scripts/dev-client-env.mjs';
import {inexactAlarmBlockedPermissions,productBlockedPermissions,resolveAppConfig,speechServicePackages} from '../app.config.ts';

const origin='https://ritmo.phsdev.com';
const config=()=>({...base.expo}) as ExpoConfig;
const resolve=(env:Record<string,string>)=>resolveAppConfig(config(),env);
const harnessPlugin=(resolved:ExpoConfig)=>resolved.plugins?.find(plugin=>Array.isArray(plugin)&&plugin[0]==='./harness/with-http-harness.cjs');
const devClientPlugin=(resolved:ExpoConfig)=>resolved.plugins?.find(plugin=>Array.isArray(plugin)&&plugin[0]==='expo-dev-client');

test('product resolves dev.ritmo.app 0.2.0 with blocked permissions and no HTTP harness',()=>{
 const resolved=resolve({EXPO_PUBLIC_RITMO_API_ORIGIN:origin});
 assert.equal(resolved.android?.package,'dev.ritmo.app');
 assert.equal(resolved.version,'0.2.0');
 assert.equal(resolved.name,'Ritmo');
 assert.deepEqual(resolved.android?.blockedPermissions,[...inexactAlarmBlockedPermissions,...productBlockedPermissions]);
 assert.deepEqual(harnessPlugin(resolved),['./harness/with-http-harness.cjs',{enabled:false}]);
});

test('every variant with the assistant carries the speech plugin with the two Google services only (REQ-IA-009)',()=>{
 for(const env of [{EXPO_PUBLIC_RITMO_API_ORIGIN:origin},{EXPO_PUBLIC_RITMO_API_ORIGIN:origin,RITMO_APP_VARIANT:'preview'},{EXPO_PUBLIC_RITMO_API_ORIGIN:origin,RITMO_APP_VARIANT:'development'},{EXPO_PUBLIC_RITMO_JOURNEY_TEST:'1'}]) {
  const resolved=resolve(env);
  assert.deepEqual(resolved.plugins?.filter(plugin=>Array.isArray(plugin)&&plugin[0]==='expo-speech-recognition'),
   [['expo-speech-recognition',{androidSpeechServicePackages:['com.google.android.googlequicksearchbox','com.google.android.tts']}]]);
  assert.equal(resolved.android?.blockedPermissions?.includes('android.permission.RECORD_AUDIO'),false);
 }
 assert.equal(speechServicePackages.length,2);
 assert.match(pkg.dependencies['expo-speech-recognition'],/^\d+\.\d+\.\d+$/);
});

for(const [label,value] of [['missing',undefined],['http','http://ritmo.phsdev.com'],['path','https://ritmo.phsdev.com/api'],['trailing slash','https://ritmo.phsdev.com/'],['query','https://ritmo.phsdev.com?x=1'],['credentials','https://user@ritmo.phsdev.com'],['not a URL','ritmo.phsdev.com']] as const)
 test('product rejects '+label+' API origin',()=>{
  const env:Record<string,string>=value===undefined?{}:{EXPO_PUBLIC_RITMO_API_ORIGIN:value};
  assert.throws(()=>resolve(env),/product_api_origin_(required|invalid)/);
  assert.throws(()=>resolve({...env,RITMO_APP_VARIANT:'preview'}),/product_api_origin_(required|invalid)/);
 });

test('product declares exactly one verified App Link for the exact reset path of the configured host',()=>{
 const filters=resolve({EXPO_PUBLIC_RITMO_API_ORIGIN:origin}).android?.intentFilters??[];
 assert.equal(filters.length,1);
 const filter=filters[0]!;
 assert.equal(filter.autoVerify,true);
 assert.equal(filter.action,'VIEW');
 assert.deepEqual([...(filter.category as string[])].sort(),['BROWSABLE','DEFAULT']);
 const data=Array.isArray(filter.data)?filter.data:[filter.data];
 assert.deepEqual(data,[{scheme:'https',host:'ritmo.phsdev.com',path:'/password-reset'}]);
 for(const entry of data) {assert.ok(entry&&!('pathPrefix' in entry)&&!('pathPattern' in entry));}
 const other=resolve({EXPO_PUBLIC_RITMO_API_ORIGIN:'https://other.example'}).android?.intentFilters??[];
 assert.equal((Array.isArray(other[0]?.data)?other[0]?.data[0]:other[0]?.data)?.host,'other.example');
});

test('preview uses its own package, same origin rules and no verified App Links',()=>{
 const resolved=resolve({EXPO_PUBLIC_RITMO_API_ORIGIN:origin,RITMO_APP_VARIANT:'preview'});
 assert.equal(resolved.android?.package,'dev.ritmo.preview');
 assert.equal(resolved.android?.intentFilters,undefined);
 assert.deepEqual(resolved.android?.blockedPermissions,[...inexactAlarmBlockedPermissions,...productBlockedPermissions]);
 assert.throws(()=>resolve({EXPO_PUBLIC_RITMO_API_ORIGIN:origin,RITMO_APP_VARIANT:'staging'}),/unknown_app_variant/);
 assert.throws(()=>resolve({EXPO_PUBLIC_RITMO_JOURNEY_TEST:'1',RITMO_APP_VARIANT:'preview'}),/isolated_preview_variant_required/);
});

test('development uses its own package, the product origin rules and no verified App Links',()=>{
 const env={EXPO_PUBLIC_RITMO_API_ORIGIN:origin,RITMO_APP_VARIANT:'development'};
 const resolved=resolve(env);
 assert.equal(resolved.android?.package,'dev.ritmo.development');
 assert.equal(resolved.name,'Ritmo — desenvolvimento');
 assert.equal(resolved.version,'0.2.0');
 assert.equal(resolved.android?.intentFilters,undefined);
 // Debug tooling keeps its own permissions; the inexact-alarm rule holds for every Android build (Q114).
 assert.deepEqual(resolved.android?.blockedPermissions,[...inexactAlarmBlockedPermissions]);
 assert.deepEqual(harnessPlugin(resolved),['./harness/with-http-harness.cjs',{enabled:false}]);
 assert.deepEqual(resolve({...env,RITMO_EAS_PROJECT_ID:'synthetic-id'}).extra,{eas:{projectId:'synthetic-id'}});
 // Only this variant registers the launcher scheme; product, preview and harnesses keep their manifests.
 assert.deepEqual(devClientPlugin(resolved),['expo-dev-client',{addGeneratedScheme:true}]);
 for(const other of [{EXPO_PUBLIC_RITMO_API_ORIGIN:origin},{EXPO_PUBLIC_RITMO_API_ORIGIN:origin,RITMO_APP_VARIANT:'preview'},{EXPO_PUBLIC_RITMO_JOURNEY_TEST:'1'}])
  assert.deepEqual(devClientPlugin(resolve(other)),['expo-dev-client',{addGeneratedScheme:false}]);
 assert.throws(()=>resolve({RITMO_APP_VARIANT:'development'}),/product_api_origin_required/);
 assert.throws(()=>resolve({...env,EXPO_PUBLIC_RITMO_API_ORIGIN:'http://127.0.0.1:8080'}),/product_api_origin_invalid/);
 assert.throws(()=>resolve({EXPO_PUBLIC_RITMO_JOURNEY_TEST:'1',RITMO_APP_VARIANT:'development'}),/isolated_preview_variant_required/);
});

test('EAS project id is read from the environment only for release builds',()=>{
 assert.equal(resolve({EXPO_PUBLIC_RITMO_API_ORIGIN:origin}).extra,undefined);
 assert.deepEqual(resolve({EXPO_PUBLIC_RITMO_API_ORIGIN:origin,RITMO_EAS_PROJECT_ID:'synthetic-id'}).extra,{eas:{projectId:'synthetic-id'}});
});

for(const [flag,expectedPackage,httpEnabled] of [['EXPO_PUBLIC_RITMO_JOURNEY_TEST','dev.ritmo.journeytest',true],['EXPO_PUBLIC_RITMO_HTTP_HARNESS','dev.ritmo.httpharness',true],['EXPO_PUBLIC_RITMO_TECHNICAL_HARNESS','dev.ritmo.foundationharness',false]] as const)
 test(flag+' keeps its harness package without product origin, product permission blocks or App Links',()=>{
  const resolved=resolve({[flag]:'1'});
  assert.equal(resolved.android?.package,expectedPackage);
  assert.deepEqual(resolved.android?.blockedPermissions,[...inexactAlarmBlockedPermissions]);
  assert.equal(resolved.android?.intentFilters,undefined);
  assert.deepEqual(harnessPlugin(resolved),['./harness/with-http-harness.cjs',{enabled:httpEnabled}]);
 });

test('notification spike and journey keep their isolated packages beside the release variants',()=>{
 const spike=resolve({EXPO_PUBLIC_RITMO_NOTIFICATION_SPIKE:'1'});
 assert.equal(spike.android?.package,'dev.ritmo.notificationspike');
 assert.equal(spike.android?.intentFilters,undefined);
 const journey=resolve({EXPO_PUBLIC_RITMO_JOURNEY_TEST:'1',EXPO_PUBLIC_RITMO_NOTIFICATION_JOURNEY_TEST:'1'});
 assert.equal(journey.android?.package,'dev.ritmo.notificationsjourney');
 assert.throws(()=>resolve({EXPO_PUBLIC_RITMO_NOTIFICATION_SPIKE:'1',RITMO_APP_VARIANT:'preview'}),/isolated_preview_variant_required/);
});

test('read-only variants keep their own versions',()=>{
 assert.equal(resolve({EXPO_PUBLIC_RITMO_JOURNEY_TEST:'1',EXPO_PUBLIC_RITMO_READONLY_TEST:'1'}).version,'0.1.0');
 assert.equal(resolve({EXPO_PUBLIC_RITMO_JOURNEY_TEST:'1',EXPO_PUBLIC_RITMO_READONLY_TEST:'1',EXPO_PUBLIC_RITMO_READONLY_UPDATED:'1'}).version,'0.1.1');
 assert.equal(resolve({EXPO_PUBLIC_RITMO_JOURNEY_TEST:'1',EXPO_PUBLIC_RITMO_READONLY_TEST:'1'}).android?.package,'dev.ritmo.readonlytest');
});

test('eas.json builds an internal-track AAB and a preview APK against the production origin',()=>{
 assert.equal(eas.cli.appVersionSource,'remote');
 assert.equal(eas.build.production.android.buildType,'app-bundle');
 assert.equal(eas.build.production.autoIncrement,true);
 assert.equal(eas.build.production.env.EXPO_PUBLIC_RITMO_API_ORIGIN,origin);
 assert.equal(eas.build.production.env.EXPO_PUBLIC_RITMO_TEST_ENVIRONMENT,'1');
 assert.equal(eas.build.preview.android.buildType,'apk');
 assert.equal(eas.build.preview.distribution,'internal');
 assert.equal(eas.build.preview.env.RITMO_APP_VARIANT,'preview');
 assert.equal(eas.build.preview.env.EXPO_PUBLIC_RITMO_API_ORIGIN,origin);
 assert.deepEqual(eas.submit.production.android,{track:'internal'});
 // Credential paths stay out of the repository; EAS holds the service account.
 assert.doesNotMatch(JSON.stringify(eas),/serviceAccountKeyPath|\.json"/);
 for(const profile of [eas.build.production.env,eas.build.preview.env]) productOriginIsExact(profile.EXPO_PUBLIC_RITMO_API_ORIGIN);
});

test('eas.json builds an internal development client APK for the development variant against the production origin',()=>{
 const profile=eas.build.development;
 assert.equal(profile.developmentClient,true);
 assert.equal(profile.distribution,'internal');
 assert.equal(profile.android.buildType,'apk');
 assert.deepEqual(profile.env,{RITMO_APP_VARIANT:'development',EXPO_PUBLIC_RITMO_API_ORIGIN:origin,EXPO_PUBLIC_RITMO_TEST_ENVIRONMENT:'1'});
 assert.equal(resolve(profile.env).android?.package,'dev.ritmo.development');
 // Only the development profile ships the launcher; the published profiles stay release builds.
 assert.equal('developmentClient' in eas.build.production,false);
 assert.equal('developmentClient' in eas.build.preview,false);
});

test('pnpm start serves Metro with the variables of the EAS development profile',()=>{
 assert.equal(pkg.scripts.start,'node scripts/start-dev-client.mjs');
 assert.deepEqual(devClientEnv(eas,{PATH:'/bin',RITMO_APP_VARIANT:'preview'}),{PATH:'/bin',...eas.build.development.env,EXPO_NO_TYPESCRIPT_SETUP:'1'});
});
function productOriginIsExact(value:string) {assert.doesNotThrow(()=>resolve({EXPO_PUBLIC_RITMO_API_ORIGIN:value}));}
