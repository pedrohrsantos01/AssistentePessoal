/** What the recognizer has heard in one session. Pure. */
export type Heard={readonly finals:readonly string[];readonly partial:string;readonly settled:boolean};
export const NOTHING_HEARD:Heard={finals:[],partial:'',settled:false};
const clean=(text:string)=>text.replace(/\s+/gu,' ').trim();

export const hearPartial=(heard:Heard,text:string):Heard=>({...heard,partial:clean(text),settled:false});
/**
 * A final replaces the partial it completes. Some services repeat the last final when they close, alone or with everything heard
 * so far: with no new partial since then, it takes the place of what it repeats instead of being added.
 */
export function hearFinal(heard:Heard,text:string):Heard {
  const value=clean(text);
  if(!value) return heard;
  const all=heard.finals.join(' '),last=heard.finals.at(-1);
  const finals=heard.settled&&value.startsWith(all)?[value]:heard.settled&&last!==undefined&&value.startsWith(last)?[...heard.finals.slice(0,-1),value]:[...heard.finals,value];
  return {finals,partial:'',settled:true};
}
export const heardText=(heard:Heard)=>[...heard.finals,heard.partial].filter(Boolean).join(' ');

/** The text already in the field is kept as it is; the speech goes after it, up to the limit of the field. */
export function appendSpeech(current:string,speech:string,limit:number):{text:string;cut:boolean} {
  const joined=current===''||/\s$/u.test(current)?current+speech:current+' '+speech;
  if(joined.length<=limit) return {text:joined,cut:false};
  // Never half of a character made of two units.
  return {text:joined.slice(0,limit).replace(/[\uD800-\uDBFF]$/u,''),cut:true};
}
