// Task title (REQ-TAR-001, edge case 7): NFC, Unicode White_Space trim, 1–500 code points.
export const TASK_TITLE_MAX=500;

export function normalizeTaskTitle(input:string):string {
  return input.normalize('NFC').replace(/^\p{White_Space}+|\p{White_Space}+$/gu,'');
}

export function taskTitleCounter(input:string):{length:number;remaining:number;valid:boolean} {
  const length=Array.from(normalizeTaskTitle(input)).length; // code points, not UTF-16 units
  return {length,remaining:TASK_TITLE_MAX-length,valid:length>=1&&length<=TASK_TITLE_MAX};
}
