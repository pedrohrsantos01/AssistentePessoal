import Constants from 'expo-constants';
import {HttpIdentity} from './http-identity.ts';
import {openExpoSession} from './open-expo-session.ts';
import {startExpoSync} from '../sync/start-expo-sync.ts';
import {createExpoNotificationRuntime} from '../notifications/expo-scheduler.ts';
import {CLIENT} from '../sync/client-version.ts';
import {createDeviceTimezone} from '../preferences/timezone.ts';
import {connectGoogle,type ConnectionAccess} from '../agenda/consent.ts';
import {expoConsentBrowser} from '../agenda/expo-consent.ts';
import {expoRecognizer} from '../voice/expo-recognizer.ts';
import {expoExportFiles} from '../account/expo-export-files.ts';

// Keep the owner even when installation opening fails; recovery must not need a new UI/runtime.
export async function openExpoRuntime(origin:string) {
  let identity:HttpIdentity|undefined,sync:ReturnType<typeof startExpoSync>|undefined,closed=false;
  // The server's compatibility floor follows the released app version (Q262).
  const client={...CLIENT,appVersion:Constants.expoConfig?.version??CLIENT.appVersion};
  const owner=await openExpoSession(compatibility=>identity=new HttpIdentity(origin,compatibility),client);
  const notifications=createExpoNotificationRuntime(()=>owner.notificationPreferences);
  const start=()=>{if(!owner.recovery()||owner.recovery()?.scope==='account') sync??=startExpoSync(owner.session,origin);};
  try {start();} catch(error) {notifications.close();owner.close();throw error;}
  return {
    notifications,
    timezone:createDeviceTimezone(()=>owner.timezonePreferences),
    agenda:{connect:(access?:ConnectionAccess)=>connectGoogle(owner.session.agenda(origin),expoConsentBrowser,access),disconnect:()=>owner.session.agenda(origin).disconnect()},
    // REQ-CTA-011/012: online account actions; the session erases a deleted account's local data.
    // REQ-IA-001: the assistant's online endpoints; the local writes stay with the journey.
    assistant:()=>owner.session.assistant(origin),
    voice:expoRecognizer(),
    account:{download:()=>owner.session.exportAccount(origin),delete:(password:string)=>owner.session.deleteAccount(origin,password),files:expoExportFiles},
    get session(){return owner.session;},
    get identity(){if(!identity) throw new Error('installation_locked');return identity;},
    get sync(){if(!sync) throw new Error('installation_locked');return sync.scheduler;},
    recovery:()=>owner.recovery(),
    async retryDatabase(){if(closed) throw new Error('session_locked');await owner.retryDatabase();if(!closed) start();},
    close(){if(closed) return;closed=true;notifications.close();sync?.close();owner.close();},
  };
}
