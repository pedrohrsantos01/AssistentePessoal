#!/usr/bin/env node
// Validates site/.well-known/assetlinks.json before publication (issues 05/16).
// Only the Play App Signing key of dev.ritmo.app belongs here (Q89, Q216): no preview package, no placeholder.
import {readFileSync} from 'node:fs';

export function verifyAssetLinks(text) {
  const errors=[];
  let statements;
  try {statements=JSON.parse(text);} catch {return ['invalid_json'];}
  if(!Array.isArray(statements)||statements.length!==1) return ['expected_exactly_one_statement'];
  const [statement]=statements;
  const relation=statement?.relation,target=statement?.target;
  if(!Array.isArray(relation)||relation.length!==1||relation[0]!=='delegate_permission/common.handle_all_urls') errors.push('unexpected_relation');
  if(target?.namespace!=='android_app') errors.push('unexpected_namespace');
  if(target?.package_name!=='dev.ritmo.app') errors.push('unexpected_package');
  const fingerprints=target?.sha256_cert_fingerprints;
  if(!Array.isArray(fingerprints)||fingerprints.length===0) errors.push('missing_fingerprint');
  else for(const value of fingerprints) if(typeof value!=='string'||!/^[0-9A-F]{2}(:[0-9A-F]{2}){31}$/.test(value)) errors.push('invalid_fingerprint');
  return errors;
}

if(import.meta.url===`file://${process.argv[1]}`) {
  const path=process.argv[2];
  if(!path) {console.error('usage: verify-assetlinks.mjs <assetlinks.json>');process.exit(2);}
  const errors=verifyAssetLinks(readFileSync(path,'utf8'));
  if(errors.length) {console.error(`assetlinks inválido: ${errors.join(', ')}`);process.exit(1);}
  console.log('assetlinks válido');
}
