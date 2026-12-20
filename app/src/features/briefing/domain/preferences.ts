import type {BriefingLayout,ProfilePreferences} from '../../../core/sync/protocol.ts';
// The Briefing preferences of the profile (REQ-BRF-004/006, Q146, Q148). V33 gives every account, the existing ones
// included, `briefing_time` 07:00 without changing the profile revision, so a profile cached before it has no field:
// absent means the server default. Null is the person's choice: automatic order, or the morning briefing turned off.

/** Q148: the server default of `users.briefing_time`. */
export const DEFAULT_BRIEFING_TIME='07:00';

export function briefingTimeOf(profile:Partial<Pick<ProfilePreferences,'briefingTime'>>):string|null {
  return profile.briefingTime===undefined?DEFAULT_BRIEFING_TIME:profile.briefingTime;
}

export function briefingLayoutOf(profile:Partial<Pick<ProfilePreferences,'briefingLayout'>>):BriefingLayout|null {
  return profile.briefingLayout??null;
}
