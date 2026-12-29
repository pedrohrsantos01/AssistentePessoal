import {SQLiteStorage} from 'expo-sqlite/kv-store';
import Constants from 'expo-constants';
import {Platform} from 'react-native';
import {ErrorReports,installErrorReports,type ReportStorage} from './error-reports.ts';
import {errorReportsDsn} from './filter.ts';
import {sentrySender} from './sentry-sender.ts';
function storage():ReportStorage {
 const file=new SQLiteStorage('ritmo-preferences.db');
 return {get:()=>file.getItemSync('error-reports'),set:value=>file.setItemSync('error-reports',value)};
}
/** Runs before the router, so a failure of the first screen is already covered. Never prevents the app from opening. */
export function startErrorReports():void {
 try {
  const dsn=errorReportsDsn(process.env.EXPO_PUBLIC_RITMO_SENTRY_DSN);
  if(!dsn) return;
  const reports=new ErrorReports(storage(),sentrySender({dsn,release:'ritmo-app@'+(Constants.expoConfig?.version??'0'),
   environment:process.env.EXPO_PUBLIC_RITMO_TEST_ENVIRONMENT==='1'?'test':'production',os:Platform.OS,osVersion:String(Platform.Version)}));
  reports.load();installErrorReports(reports);
 } catch {installErrorReports(null);}
}
