import test from 'node:test';
import assert from 'node:assert/strict';
import {shouldWelcomeBack} from '../src/features/briefing/welcome-back.ts';

test('the account returns after seven closed logical days without activity',()=>{
 const habits=[{days:['2026-10-01']}];
 assert.equal(shouldWelcomeBack('2026-10-08',habits,[]),false);
 assert.equal(shouldWelcomeBack('2026-10-09',habits,[]),true);
 assert.equal(shouldWelcomeBack('2026-10-09',habits,['2026-10-08']),false);
 assert.equal(shouldWelcomeBack('2026-10-09',[],['2026-10-01']),true);
});

test('an account without known activity has no return card and a future record is not activity yet',()=>{
 assert.equal(shouldWelcomeBack('2026-10-09',[],[]),false);
 assert.equal(shouldWelcomeBack('2026-10-09',[],['2026-10-10']),false);
 assert.equal(shouldWelcomeBack('2026-10-09',[{days:['2026-10-01']}],['2026-10-10']),true);
 assert.equal(shouldWelcomeBack('2026-10-09',[],['2026-10-01','2026-10-09']),false);
});
