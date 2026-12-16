import * as WebBrowser from 'expo-web-browser';
import {CONSENT_RETURN,consentFromReturn,type ConsentBrowser} from './consent.ts';

/** The system browser (Custom Tabs) with the app link as return; closing it is a cancellation. */
export const expoConsentBrowser:ConsentBrowser=async url=>{
  const result=await WebBrowser.openAuthSessionAsync(url,CONSENT_RETURN);
  return result.type==='success'?consentFromReturn(result.url):{kind:'cancelled'};
};
