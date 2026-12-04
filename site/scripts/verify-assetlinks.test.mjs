import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {verifyAssetLinks} from './verify-assetlinks.mjs';

const synthetic=Array.from({length:32},(_,index)=>index.toString(16).padStart(2,'0').toUpperCase()).join(':');
const statement=fingerprints=>JSON.stringify([{relation:['delegate_permission/common.handle_all_urls'],target:{namespace:'android_app',package_name:'dev.ritmo.app',sha256_cert_fingerprints:fingerprints}}]);

test('the versioned template fails until the real fingerprint replaces the placeholder',()=>{
  assert.deepEqual(verifyAssetLinks(readFileSync(new URL('../.well-known/assetlinks.json',import.meta.url),'utf8')),['invalid_fingerprint']);
});
test('a synthetic 32-byte fingerprint is accepted',()=>{
  assert.deepEqual(verifyAssetLinks(statement([synthetic])),[]);
});
test('malformed fingerprints, other packages and extra statements are rejected',()=>{
  assert.deepEqual(verifyAssetLinks(statement([synthetic.toLowerCase()])),['invalid_fingerprint']);
  assert.deepEqual(verifyAssetLinks(statement([synthetic.slice(3)])),['invalid_fingerprint']);
  assert.deepEqual(verifyAssetLinks(statement([])),['missing_fingerprint']);
  assert.deepEqual(verifyAssetLinks(statement([synthetic]).replace('dev.ritmo.app','dev.ritmo.preview')),['unexpected_package']);
  assert.deepEqual(verifyAssetLinks('['+statement([synthetic]).slice(1,-1)+','+statement([synthetic]).slice(1,-1)+']'),['expected_exactly_one_statement']);
  assert.deepEqual(verifyAssetLinks('{'),['invalid_json']);
});
