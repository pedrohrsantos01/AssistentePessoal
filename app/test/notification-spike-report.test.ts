import {test} from 'node:test';
import assert from 'node:assert/strict';
import {summarizeSpike,percentile} from '../harness/notification-spike-report.ts';

// Q246: a scenario passes only with every scheduled action recorded exactly once. Q247: delay is measured, never gated.
const at=(seconds:number)=>new Date(Date.UTC(2026,10,21,12,0,seconds)).toISOString();
const scheduled=[1,2,3].map(n=>({habitId:'h'+n,scheduledAt:at(n*10)}));

test('nearest-rank percentiles over delays',()=>{
  assert.equal(percentile([],50),null);
  assert.equal(percentile([5],95),5);
  assert.equal(percentile([4,1,3,2],50),2);
  assert.equal(percentile(Array.from({length:20},(_,i)=>i+1),95),19);
  assert.equal(percentile(Array.from({length:10},(_,i)=>i+1),95),10);
});

test('all actions recorded once pass, with delay between scheduled and delivered instants',()=>{
  const responses=scheduled.map((s,i)=>({habitId:s.habitId,deliveredAt:new Date(Date.parse(s.scheduledAt)+(i+1)*1000).toISOString(),respondedAt:at(99),outcome:'recorded'}));
  const summary=summarizeSpike(scheduled,responses,new Map([['h1',1],['h2',1],['h3',1]]));
  assert.deepEqual(summary,{scheduled:3,recorded:3,missing:[],duplicates:0,handlerRuns:3,delivered:3,delaySeconds:{median:2,p95:3},passed:true});
});

test('a missing action or a duplicate fulfilment fails the scenario',()=>{
  const missing=summarizeSpike(scheduled,[],new Map([['h1',1],['h2',1]]));
  assert.equal(missing.passed,false);assert.deepEqual(missing.missing,['h3']);assert.deepEqual(missing.delaySeconds,{median:null,p95:null});
  const duplicate=summarizeSpike(scheduled,[],new Map([['h1',2],['h2',1],['h3',1]]));
  assert.equal(duplicate.passed,false);assert.equal(duplicate.duplicates,1);
});

test('a repeated delivery of one notification counts the delay once, by its first delivery',()=>{
  const first={habitId:'h1',deliveredAt:at(15),respondedAt:at(20),outcome:'recorded'};
  const summary=summarizeSpike(scheduled.slice(0,1),[first,{...first,respondedAt:at(30),outcome:'already_done'}],new Map([['h1',1]]));
  assert.equal(summary.handlerRuns,2);assert.equal(summary.delivered,1);assert.deepEqual(summary.delaySeconds,{median:5,p95:5});assert.equal(summary.passed,true);
});
