import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {entityKey,type Entity} from '../src/core/sync/protocol.ts';
import {PullResponse,PushResponse} from '../src/core/sync/generated/validate.cjs';
import {project} from '../src/features/habits/domain/project.ts';
import {id,day,at} from './support/scheduler.ts';

type Example={name:string;schema:string;valid:boolean;value:unknown};
const examples=JSON.parse(readFileSync(new URL('../../contracts/primeiro-marco/examples.json',import.meta.url),'utf8')) as Example[];

test('the generated validators accept the additive task kinds from the contract',()=>{
  const pull=examples.find(example=>example.name==='pull-tasks');
  assert.ok(pull);assert.equal(PullResponse(pull.value),true);
  for(const example of examples.filter(item=>item.schema==='PullResponse'||item.schema==='PushResponse'))
    assert.equal((example.schema==='PullResponse'?PullResponse:PushResponse)(example.value),example.valid,example.name);
});

test('entity keys separate XP budgets by module and identify tasks, tags and task decisions',()=>{
  const budget=(module:'habits'|'tasks'):Entity=>({kind:'xpBudget',value:{dayKey:day,module,consumed:0,dueHabitCount:0,limit:150,revision:'1'}});
  assert.equal(entityKey(budget('habits')),day+':habits');
  assert.equal(entityKey(budget('tasks')),day+':tasks');
  assert.equal(entityKey({kind:'tag',value:{tagId:id(41),name:'Casa',colorToken:null,createdAt:at,updatedAt:at,deletedAt:null,revision:'1'}}),id(41));
  assert.equal(entityKey({kind:'xpDecision',value:{habitDayId:id(4),outcome:'granted',grantId:id(5),revision:'1'}}),id(4));
  assert.equal(entityKey({kind:'xpDecision',value:{sourceType:'task_completion',sourceId:id(40),outcome:'granted',grantId:id(44),revision:'1'}}),id(40));
});

test('the total XP counts every active grant, including the tasks module',()=>{
  const base:Entity[]=[
    {kind:'xpGrant',value:{grantId:id(5),sourceType:'habit_log',sourceId:id(4),habitDayId:id(4),amount:10,dayKey:day,module:'habits',budgetCost:10,active:true,revision:'1'}},
    {kind:'xpGrant',value:{grantId:id(44),sourceType:'task_completion',sourceId:id(40),amount:12,dayKey:day,module:'tasks',budgetCost:24,active:true,revision:'1'}},
    {kind:'xpGrant',value:{grantId:id(46),sourceType:'task_completion',sourceId:id(47),amount:5,dayKey:day,module:'tasks',budgetCost:5,active:false,revision:'1'}}];
  assert.equal(project(base,[],day).totalXp,22);
});
