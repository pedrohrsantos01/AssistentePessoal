import {test} from 'node:test';
import assert from 'node:assert/strict';
import {legalPageUrl} from '../src/core/legal/legal-pages.ts';
test('legal pages live on the exact HTTPS product origin',()=>{
  assert.equal(legalPageUrl('https://ritmo.phsdev.com','privacidade'),'https://ritmo.phsdev.com/privacidade');
  assert.equal(legalPageUrl('https://ritmo.phsdev.com','termos'),'https://ritmo.phsdev.com/termos');
});
test('missing, cleartext or non-origin values produce no link',()=>{
  for(const origin of [undefined,'','http://ritmo.phsdev.com','http://127.0.0.1:18766','https://ritmo.phsdev.com/','https://ritmo.phsdev.com/api','nonsense']) assert.equal(legalPageUrl(origin,'privacidade'),null,String(origin));
});
