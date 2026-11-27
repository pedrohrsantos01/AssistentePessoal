/** REQ-HAB-008: zero to three wall-clock times in the profile timezone. */
export function validReminderTimes(times:readonly string[]):boolean {
  return times.length<=3&&times.every(time=>/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time));
}
