import {caseFold} from '../../habits/domain/case-fold.ts';
// Search normalization (REQ-TAR-009, edge case 8): compatibility decomposition, combining
// diacritics removed, Unicode full case folding, whitespace collapsed. Emoji are untouched.
export function normalizeSearchText(text:string):string {
  const stripped=text.normalize('NFKD').replace(/[̀-ͯ]/g,'');
  const folded=Array.from(stripped,character=>caseFold[character.codePointAt(0)!]??character).join('');
  return folded.normalize('NFC').replace(/\p{White_Space}+/gu,' ').replace(/^ | $/g,'');
}

export function matchesTaskSearch(query:string,task:{title:string;notes:string|null}):boolean {
  const needle=normalizeSearchText(query);
  if(needle==='') return true;
  return normalizeSearchText(task.title).includes(needle)||(task.notes!==null&&normalizeSearchText(task.notes).includes(needle));
}
