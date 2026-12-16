import {test} from 'node:test';
import assert from 'node:assert/strict';
import {asksTimezoneChange,keepsTimezoneMark,sameTimezone} from '../src/features/habits/domain/timezone-change.ts';

// REQ-HAB-011 (Q137, Q179, Q327–Q330).
test('the banner asks while the device is in another zone, unless that zone was kept with "Manter"',()=>{
 assert.equal(asksTimezoneChange('America/Sao_Paulo','America/Sao_Paulo',null),false);
 assert.equal(asksTimezoneChange('Asia/Tokyo','America/Sao_Paulo',null),true);
 assert.equal(asksTimezoneChange('Asia/Tokyo','America/Sao_Paulo','Asia/Tokyo'),false);
 // Another zone than the refused one asks again (Q179).
 assert.equal(asksTimezoneChange('Europe/Lisbon','America/Sao_Paulo','Asia/Tokyo'),true);
});

test('the identifier decides, not the offset of today; letter case does not',()=>{
 // Same offset in December, different daylight saving rules.
 assert.equal(sameTimezone('America/Sao_Paulo','America/Argentina/Buenos_Aires'),false);
 assert.equal(asksTimezoneChange('America/Argentina/Buenos_Aires','America/Sao_Paulo',null),true);
 assert.equal(sameTimezone('asia/tokyo','Asia/Tokyo'),true);
});

test('Q328: the mark of "Manter" lasts only while the device stays away from the zone of the profile',()=>{
 assert.equal(keepsTimezoneMark('Asia/Tokyo','America/Sao_Paulo'),true);
 assert.equal(keepsTimezoneMark('America/Sao_Paulo','America/Sao_Paulo'),false);
});
