import type {AiProposal} from '../../../core/sync/protocol.ts';
import {civilDistance} from '../../tasks/domain/groups.ts';
// REQ-IA-003 / REQ-IA-002a: when the whole list waits for one explicit confirmation. Pure.

/** More than this many items is a batch. */
export const BATCH_LIMIT=3;
/** A date farther than this many days from today, before or after. */
export const DISTANT_DAYS=7;

/** The dates a proposal acts on: deadlines are civil dates, habit records are logical days. */
function datesOf(proposal:AiProposal):{civil:string[];logical:string[]} {
  switch(proposal.tool) {
    case 'create_task': return {civil:proposal.args.dueDate?[proposal.args.dueDate]:[],logical:[]};
    case 'update_task': return {civil:typeof proposal.args.patch.dueDate==='string'?[proposal.args.patch.dueDate]:[],logical:[]};
    case 'log_habit': return {civil:[],logical:proposal.args.dayKey?[proposal.args.dayKey]:[]};
    default: return {civil:[],logical:[]};
  }
}

/** Why one proposal asks for confirmation on its own, or null. `query_data` only reads, so its date never asks. */
export function confirmationReason(proposal:AiProposal,today:{civil:string;logical:string}):'delete'|'habit'|'event'|'distant'|null {
  if(proposal.tool==='delete_entity') return 'delete';
  if(proposal.tool==='create_habit') return 'habit';
  // Issue 04: an event leaves the Ritmo for the person's Google calendar.
  if(proposal.tool==='create_event') return 'event';
  const {civil,logical}=datesOf(proposal);
  // A date that is not a real calendar day cannot be checked, so it asks too.
  const far=(date:string,base:string)=>{try {return Math.abs(civilDistance(date,base))>DISTANT_DAYS;} catch {return true;}};
  return civil.some(date=>far(date,today.civil))||logical.some(date=>far(date,today.logical))?'distant':null;
}

/**
 * The app recomputes the rules of the server and never relaxes what came: any flag of the server, any deletion, any habit, any event,
 * any date more than 7 days away, or more than 3 items. One item that asks makes the whole list ask (REQ-IA-002a).
 */
export function needsConfirmation(proposals:readonly AiProposal[],today:{civil:string;logical:string}):boolean {
  return proposals.length>BATCH_LIMIT||proposals.some(proposal=>proposal.requiresConfirmation||confirmationReason(proposal,today)!==null);
}
