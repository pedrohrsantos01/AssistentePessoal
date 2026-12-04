import assert from 'node:assert/strict';
import {test} from 'node:test';
import {levelProgress, xpForLevel} from '../src/features/gamification/domain/level.ts';

test('the approved cumulative XP curve starts at zero and rounds to the nearest ten',()=>{
  const expected = [[1,0],[2,280],[5,1120],[10,3160],[20,8940],[50,35360]] as const;
  for (const [level,xp] of expected) assert.equal(xpForLevel(level),xp);
});

test('progress uses the interval between rounded thresholds and resets at each new level',()=>{
  assert.deepEqual(levelProgress(0),{level:1,earned:0,target:280});
  assert.deepEqual(levelProgress(279),{level:1,earned:279,target:280});
  assert.deepEqual(levelProgress(280),{level:2,earned:0,target:240});
  assert.equal(levelProgress(1119).level,4);
  assert.equal(levelProgress(1120).level,5);
});
