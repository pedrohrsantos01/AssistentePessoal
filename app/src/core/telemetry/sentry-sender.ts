import * as Sentry from '@sentry/react-native';
import type {ReportSender} from './error-reports.ts';
import {filterCrumb,filterReport,type Crumb,type Report} from './filter.ts';
type Options=NonNullable<Parameters<typeof Sentry.init>[0]>;
export type SenderSetup={dsn:string;release:string;environment:string;os:string;osVersion:string;transport?:Options['transport']};
// Q356: errors only, with no tracing, replay, screenshots or logs. The native layer stays off because on Android its reports
// do not pass through beforeSend, so their text could not be filtered; Android vitals keeps covering native crashes (Q93).
export function sentrySender(setup:SenderSetup):ReportSender {
 return {
  start:()=>{
   Sentry.init({dsn:setup.dsn,release:setup.release,environment:setup.environment,...(setup.transport?{transport:setup.transport}:{}),
    enableNative:false,enableNativeNagger:false,enableAutoSessionTracking:false,sendDefaultPii:false,sendClientReports:false,
    attachScreenshot:false,attachViewHierarchy:false,enableCaptureFailedRequests:false,maxBreadcrumbs:20,
    beforeSend:event=>filterReport(event as Report) as typeof event|null,
    beforeSendTransaction:()=>null,
    beforeBreadcrumb:crumb=>filterCrumb(crumb as Crumb) as typeof crumb|null,
    initialScope:{tags:{os:setup.os,osVersion:setup.osVersion}}});
  },
  stop:()=>{const client=Sentry.getClient();if(client) client.getOptions().enabled=false;void Sentry.close();},
  capture:(error,where)=>{Sentry.captureException(error,{tags:{where}});},
  crumb:crumb=>{Sentry.addBreadcrumb(crumb);},
 };
}
