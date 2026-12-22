import {test} from 'node:test';
import assert from 'node:assert/strict';
import {NOTHING_HEARD,appendSpeech,hearFinal,hearPartial,heardText,type Heard} from '../src/features/assistant/domain/transcript.ts';
// Spec/05 §3: what the recognizer says in pieces becomes one text, without repeating anything.

const hear=(...steps:[kind:'partial'|'final',text:string][])=>heardText(steps.reduce<Heard>((heard,[kind,text])=>(kind==='partial'?hearPartial:hearFinal)(heard,text),NOTHING_HEARD));

test('the final replaces the partial it completes; a pause starts another stretch',()=>{
 assert.equal(hear(['partial','comprar'],['partial','comprar pão'],['final','comprar pão']),'comprar pão');
 assert.equal(hear(['partial','comprar'],['final','comprar pão'],['partial','e lei'],['final','e leite']),'comprar pão e leite');
 assert.equal(hear(['partial','comprar pão']),'comprar pão');
});
test('a final repeated at the end is not duplicated, alone or with everything heard so far',()=>{
 assert.equal(hear(['final','comprar pão'],['final','comprar pão']),'comprar pão');
 assert.equal(hear(['final','comprar'],['partial','pão'],['final','pão'],['final','comprar pão']),'comprar pão');
 assert.equal(hear(['final','comprar'],['partial','pão'],['final','pão'],['final','pão']),'comprar pão');
});
test('the same words said again after a pause are kept, and empty results change nothing',()=>{
 assert.equal(hear(['final','não'],['partial','não'],['final','não']),'não não');
 assert.equal(hear(['partial','oi'],['final','  ']),'oi');
 assert.equal(hear(['final','  dois \n espaços ']),'dois espaços');
});
test('the speech goes after the text of the field, which is kept as it is',()=>{
 assert.deepEqual(appendSpeech('','comprar pão',20),{text:'comprar pão',cut:false});
 assert.deepEqual(appendSpeech('Hoje:','comprar pão',20),{text:'Hoje: comprar pão',cut:false});
 assert.deepEqual(appendSpeech('Hoje:\n','comprar pão',20),{text:'Hoje:\ncomprar pão',cut:false});
});
test('the limit of the field cuts the speech, never the existing text nor half of a character',()=>{
 assert.deepEqual(appendSpeech('abc','defgh',6),{text:'abc de',cut:true});
 assert.deepEqual(appendSpeech('abcd','😀',6),{text:'abcd ',cut:true});
});
