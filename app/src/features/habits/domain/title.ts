import {caseFold} from './case-fold.ts';
// The same normalization version as contracts/primeiro-marco and ICU4J on the server.
export function titleKey(title:string):string {
 const folded=Array.from(title.normalize('NFKC'),character=>caseFold[character.codePointAt(0)!]??character).join('');
 return folded.replace(/\p{White_Space}+/gu,' ').replace(/^ +| +$/g,'');
}
/** A habit title already normalized (NFC, trimmed): 1 to 120 characters and no lone surrogate. */
export function validHabitTitle(title:string) {
 const characters=Array.from(title);
 return characters.length>0&&characters.length<=120&&!characters.some(character=>/^[\uD800-\uDFFF]$/.test(character));
}
