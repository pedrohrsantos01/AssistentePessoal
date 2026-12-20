import * as validate from '../../../core/sync/generated/validate.cjs';
import type {AiClarify,AiProposal} from '../../../core/sync/protocol.ts';
// What came back from /ai/interpret, read as untrusted input (REQ-IA-001b, REQ-IA-014; spec/13 §24). Pure.

/** Spec/13 §24: at most 10 proposals, and the candidates of `clarify` continue the numbering up to 14. */
export const MAX_PROPOSALS=10;
export const MAX_PROPOSAL_INDEX=14;

/**
 * Spec/05 §10 item 9 (Rodada 28): the id of a proposal is the id of the request with its last two hexadecimal digits replaced
 * by the index, in lowercase. Version 7 and the variant stay, so it is still a UUID v7.
 */
export function proposalIdOf(requestId:string,index:number):string {
  if(!Number.isInteger(index)||index<0||index>MAX_PROPOSAL_INDEX) throw new RangeError('proposal_index');
  return requestId.slice(0,-2)+index.toString(16).padStart(2,'0');
}

export type Interpretation={
  /** The valid proposals, in the order of the answer. */
  proposals:AiProposal[];
  /** Positions of the proposals (and of the candidates of `clarify`) dropped as invalid; each one is a visible failure. */
  discarded:{position:number;proposalId:string|null}[];
  clarify:AiClarify|null;
};

/**
 * Validates each proposal on its own with the validator generated from the contract (spec/05 says Zod; the app uses the AJV
 * validators of `pnpm contracts:generate`). A proposal whose id does not match the derivation is dropped too. Throws
 * `invalid_response` only when the answer as a whole is unreadable or belongs to another request.
 */
export function readInterpretation(requestId:string,body:unknown):Interpretation {
  if(!body||typeof body!=='object'||Array.isArray(body)) throw new Error('invalid_response');
  const answer=body as {requestId?:unknown;proposals?:unknown;clarify?:unknown};
  if(answer.requestId!==requestId||!Array.isArray(answer.proposals)||answer.proposals.length>MAX_PROPOSALS) throw new Error('invalid_response');
  if(answer.clarify!==null&&(typeof answer.clarify!=='object'||Array.isArray(answer.clarify))) throw new Error('invalid_response');
  const used=new Set<number>(),discarded:Interpretation['discarded']=[];
  const accept=(raw:unknown,position:number,expected:(index:number)=>boolean):AiProposal|null=>{
    if(validate.AiProposal(raw)) {
      const proposal=raw as AiProposal;
      if(expected(proposal.index)&&!used.has(proposal.index)&&proposal.proposalId===proposalIdOf(requestId,proposal.index)) {
        used.add(proposal.index);return proposal;
      }
    }
    const claimed=raw&&typeof raw==='object'&&'proposalId' in raw&&typeof raw.proposalId==='string'?raw.proposalId:null;
    discarded.push({position,proposalId:claimed});
    return null;
  };
  const proposals:AiProposal[]=[];
  answer.proposals.forEach((raw,position)=>{const proposal=accept(raw,position,index=>index===position);if(proposal) proposals.push(proposal);});
  let clarify:AiClarify|null=null;
  if(answer.clarify) {
    const raw=answer.clarify as {candidates?:unknown};
    const candidates=Array.isArray(raw.candidates)?raw.candidates:[];
    // The message and labels are checked without the proposals; each candidate proposal is checked like any other.
    const labels=candidates.map(candidate=>candidate&&typeof candidate==='object'&&'label' in candidate?{label:candidate.label}:{});
    if(validate.AiClarify({...raw,candidates:labels})) {
      const base=answer.clarify as AiClarify,first=answer.proposals.length;
      const kept:AiClarify['candidates']=[];
      candidates.forEach((candidate,offset)=>{
        const {label,proposal}=candidate as {label:string;proposal?:unknown};
        if(proposal===undefined) {kept.push({label});return;}
        const valid=accept(proposal,first+offset,index=>index>=first&&index<=MAX_PROPOSAL_INDEX);
        if(valid) kept.push({label,proposal:valid});
      });
      clarify={reason:base.reason,message:base.message,candidates:kept};
    } else discarded.push({position:answer.proposals.length,proposalId:null});
  }
  if(!proposals.length&&!clarify&&!discarded.length) throw new Error('invalid_response');
  return {proposals,discarded,clarify};
}
