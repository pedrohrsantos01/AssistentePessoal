import {useRef} from 'react';
/**
 * Audit of 18/12/2026: two taps in the same frame both see the title before the field is cleared. Once a title was
 * submitted, it is not submitted again until the person changes the field, which then starts over.
 */
export function useSubmitOnce(title:string,setTitle:(value:string)=>void,submit:(title:string)=>boolean) {
 const sent=useRef<string|null>(null);
 return {
  submit:()=>{if(sent.current===title) return;if(submit(title)) {sent.current=title;setTitle('');}},
  change:(next:string)=>{sent.current=null;setTitle(next);},
 };
}
