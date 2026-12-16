// REQ-HAB-011 (Q137, Q179, Q327–Q330): when the Briefing asks to update the zone of the profile.

/** Same IANA identifier, ignoring letter case. Zones with the same offset today can differ in daylight saving time. */
export function sameTimezone(a:string,b:string) {
 const resolve=(zone:string)=>{try {return new Intl.DateTimeFormat('en-US',{timeZone:zone}).resolvedOptions().timeZone;} catch {return zone;}};
 return resolve(a)===resolve(b);
}

/** The banner shows while the device is in a zone other than the profile's and other than the one kept with "Manter". */
export function asksTimezoneChange(device:string,profile:string,kept:string|null) {
 return !sameTimezone(device,profile)&&(kept===null||!sameTimezone(device,kept));
}

/** Q328: back in the zone of the profile, "Manter" no longer applies; a later trip to the same zone asks again. */
export function keepsTimezoneMark(device:string,profile:string) {
 return !sameTimezone(device,profile);
}
