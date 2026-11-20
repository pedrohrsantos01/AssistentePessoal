import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {getDayKey} from '../src/features/gamification/domain/day-key.ts';
import {civilDueDate,nextGroupBoundaryAt,taskGroup} from '../src/features/tasks/domain/groups.ts';
import {compareTasks,type OrderedTask} from '../src/features/tasks/domain/order.ts';
import {TASK_XP_CAP,completeTaskXp,revertTaskXp,taskBudgetCost,taskXpAmount,type TaskPriority,type TaskXpGrant} from '../src/features/tasks/domain/xp.ts';
import {TASK_NOTES_MAX,TASK_TITLE_MAX,normalizeTaskTitle,taskTitleCounter} from '../src/features/tasks/domain/title.ts';
import {pt} from '../src/i18n/pt-BR.ts';
import {evaluateTitleExpression} from '../src/features/tasks/domain/expression.ts';
import {matchesTaskSearch,normalizeSearchText} from '../src/features/tasks/domain/search.ts';

type Segments=[string,number][];
type FixtureGrant={decision:'granted'|'limit_reached';amount:number;dayKey:string;budgetCost:number;anchor:string;active:boolean};
type Step={action:'complete'|'uncomplete'|'cancel'|'delete';at:string;dayKey?:string;transition:string;consumption:number;grant:FixtureGrant|null};
type Fixtures={
  xpAmount:{priority:TaskPriority;subtask:boolean;expected:number}[];
  budgetCost:{amount:number;createdAt:string;completedAt:string;expected:number}[];
  xpSequences:{name:string;priority:TaskPriority;subtask:boolean;createdAt:string;consumed:Record<string,number>;steps:Step[];finalConsumed:Record<string,number>}[];
  title:{input?:string;segments?:Segments;normalized?:string;length:number;remaining:number;valid:boolean}[];
  expression:{title?:string;segments?:Segments;expression?:string|null;expressionSegments?:Segments;result:string|null}[];
};
const fixtures=JSON.parse(readFileSync(new URL('../../contracts/primeiro-marco/task-fixtures.json',import.meta.url),'utf8')) as Fixtures;
const build=(segments:Segments)=>segments.map(([text,count])=>text.repeat(count)).join('');
const ms=(iso:string)=>Date.parse(iso);
const asFixture=(grant:TaskXpGrant|null):FixtureGrant|null=>grant&&{...grant,anchor:new Date(grant.anchor).toISOString().replace('.000Z','Z')};
const normalizeIso=(iso:string)=>new Date(iso).toISOString().replace('.000Z','Z');

// ---- XP (shared fixtures, REQ-TAR-004, REQ-GAM-002/002a/003a/005/006, Q95/Q96/Q196/Q197)

test('task XP amount follows priority and subtasks never earn (shared fixtures)',()=>{
  for(const {priority,subtask,expected} of fixtures.xpAmount) assert.equal(taskXpAmount(priority,subtask),expected,`${priority}/${subtask}`);
  assert.equal(TASK_XP_CAP,150);
});

test('completion under 10 s doubles the budget cost (shared fixtures)',()=>{
  for(const c of fixtures.budgetCost) assert.equal(taskBudgetCost(c.amount,ms(c.createdAt),ms(c.completedAt)),c.expected);
});

for(const sequence of fixtures.xpSequences) test('XP sequence: '+sequence.name,()=>{
  const consumed=new Map(Object.entries(sequence.consumed));
  let grant:TaskXpGrant|null=null;
  for(const [index,step] of sequence.steps.entries()) {
    if(step.action==='complete') {
      const outcome=completeTaskXp(grant,{priority:sequence.priority,subtask:sequence.subtask,createdAt:ms(sequence.createdAt),completedAt:ms(step.at),dayKey:step.dayKey!,consumed:consumed.get(step.dayKey!)??0});
      assert.equal(outcome.transition,step.transition,`step ${index}`);
      assert.equal(outcome.consumption,step.consumption,`step ${index}`);
      if(outcome.consumption>0) consumed.set(outcome.grant!.dayKey,(consumed.get(outcome.grant!.dayKey)??0)+outcome.consumption);
      grant=outcome.grant;
    } else {
      const outcome=revertTaskXp(grant,ms(step.at));
      assert.equal(outcome.transition,step.transition,`step ${index}`);
      assert.equal(step.consumption,0);
      grant=outcome.grant;
    }
    assert.deepEqual(asFixture(grant),step.grant&&{...step.grant,anchor:normalizeIso(step.grant.anchor)},`step ${index}`);
  }
  assert.deepEqual(Object.fromEntries(consumed),sequence.finalConsumed);
});

test('XP decisions never mutate the previous grant',()=>{
  const first=completeTaskXp(null,{priority:'high',subtask:false,createdAt:0,completedAt:60000,dayKey:'2026-11-12',consumed:0});
  const frozen=structuredClone(first.grant);
  revertTaskXp(first.grant,120000);
  assert.deepEqual(first.grant,frozen);
});

test('consumption never exceeds the cap even when the day is already over it',()=>{
  const outcome=completeTaskXp(null,{priority:'none',subtask:false,createdAt:0,completedAt:60000,dayKey:'2026-11-12',consumed:151});
  assert.equal(outcome.transition,'limit_reached');
  assert.equal(outcome.consumption,0);
});

// ---- Notes (Q201, issue 11 criterion 5): one domain limit, shown by the edit screen counter.

test('notes accept up to 5,000 code points through a single domain constant',()=>{
  assert.equal(TASK_NOTES_MAX,5000);
  assert.equal(pt.notesCount(12,TASK_NOTES_MAX),'12/5000');
});

// ---- Title (shared fixtures, edge case 7)

test('title is NFC + Unicode trim with a 1–500 code point counter (shared fixtures)',()=>{
  assert.equal(TASK_TITLE_MAX,500);
  for(const c of fixtures.title) {
    const input=c.input??build(c.segments!);
    const counter=taskTitleCounter(input);
    if(c.normalized!==undefined) assert.equal(normalizeTaskTitle(input),c.normalized);
    assert.deepEqual(counter,{length:c.length,remaining:c.remaining,valid:c.valid},JSON.stringify(c).slice(0,80));
  }
});

test('edge case 7: 2,000 characters are invalid and the counter shows 1,500 over the 500 limit',()=>{
  const counter=taskTitleCounter('a'.repeat(2000));
  assert.equal(counter.valid,false);
  assert.equal(counter.remaining,-1500);
});

// ---- Expression (shared fixtures, REQ-TAR-008a, Q200)

test('title expressions follow the restricted grammar without eval (shared fixtures)',()=>{
  for(const c of fixtures.expression) {
    const title=c.title??build(c.segments!);
    const expected=c.result===null?null:{expression:c.expression??build(c.expressionSegments!),result:c.result};
    assert.deepEqual(evaluateTitleExpression(title),expected,(c.title??'segments').slice(0,60));
  }
});

test('evaluating never changes the original title and hostile input never throws',()=>{
  const title='comprar tinta =3*89,90';
  const result=evaluateTitleExpression(title);
  assert.equal(title,'comprar tinta =3*89,90');
  assert.equal(result?.result,'269,70');
  for(const hostile of ['=constructor','=__proto__','=1e999','=(((','='+'('.repeat(10000),'='+'9'.repeat(10000)+'/0','=\u0000','=💥'])
    assert.doesNotThrow(()=>assert.equal(evaluateTitleExpression(hostile),null));
});

// ---- Search (edge case 8, REQ-TAR-009)

test('edge case 8: search ignores accents and case and keeps emoji searchable',()=>{
  assert.equal(normalizeSearchText('  Reunião   com  TIME '),'reuniao com time');
  assert.equal(normalizeSearchText('Ａção'),'acao');
  assert.equal(normalizeSearchText('Straße'),'strasse');
  assert.equal(normalizeSearchText('Festa 🎉 👍🏽'),'festa 🎉 👍🏽');
  assert.equal(matchesTaskSearch('reuniao',{title:'Reunião com time',notes:null}),true);
  assert.equal(matchesTaskSearch('REUNIÃO',{title:'reuniao',notes:''}),true);
  assert.equal(matchesTaskSearch('pauta',{title:'Reunião',notes:'Levar a PAUTA impressa'}),true);
  assert.equal(matchesTaskSearch('🎉',{title:'Festa 🎉',notes:null}),true);
  assert.equal(matchesTaskSearch('👍🏽',{title:'ok 👍🏽',notes:null}),true);
  assert.equal(matchesTaskSearch('café',{title:'Café da manhã',notes:null}),true);
  assert.equal(matchesTaskSearch('almoço',{title:'Reunião',notes:'pauta'}),false);
  assert.equal(matchesTaskSearch('   ',{title:'qualquer',notes:null}),true);
});

// ---- Groups (REQ-TAR-003, REQ-TAR-006, R4-Q18, edge case 1)

const SP='America/Sao_Paulo';

test('edge case 1: a due date in the past is overdue',()=>{
  assert.deepEqual(taskGroup({dueDate:'2020-01-01',dueAt:null},ms('2026-11-12T15:00:00Z'),SP),{group:'overdue'});
  assert.deepEqual(taskGroup({dueDate:null,dueAt:ms('2026-11-12T10:00:00Z')},ms('2026-11-12T15:00:00Z'),SP),{group:'today'});
});

test('at 00:30 on Friday a Thursday date-only task is overdue while the XP day is still Thursday',()=>{
  const friday0030=ms('2026-11-13T03:30:00Z'); // 00:30 in Sao Paulo (UTC-3)
  assert.deepEqual(taskGroup({dueDate:'2026-11-12',dueAt:null},friday0030,SP),{group:'overdue'});
  assert.equal(getDayKey(new Date(friday0030),SP,4),'2026-11-12');
  assert.deepEqual(taskGroup({dueDate:'2026-11-12',dueAt:null},ms('2026-11-13T03:00:00Z')-1,SP),{group:'today'});
});

test('groups by civil distance: today, tomorrow, future with days ahead, no date',()=>{
  const now=ms('2026-11-12T15:00:00Z');
  assert.deepEqual(taskGroup({dueDate:'2026-11-12',dueAt:null},now,SP),{group:'today'});
  assert.deepEqual(taskGroup({dueDate:'2026-11-13',dueAt:null},now,SP),{group:'tomorrow'});
  assert.deepEqual(taskGroup({dueDate:'2026-11-14',dueAt:null},now,SP),{group:'future',daysAhead:2});
  assert.deepEqual(taskGroup({dueDate:'2026-11-19',dueAt:null},now,SP),{group:'future',daysAhead:7});
  assert.deepEqual(taskGroup({dueDate:'2027-01-01',dueAt:null},now,SP),{group:'future',daysAhead:50});
  assert.deepEqual(taskGroup({dueDate:null,dueAt:null},now,SP),{group:'noDate'});
  assert.deepEqual(taskGroup({},now,SP),{group:'noDate'});
});

test('a date-only due keeps its civil date after a timezone change; a timed due keeps its instant',()=>{
  const now=ms('2026-11-12T23:30:00Z'); // 20:30 in Sao Paulo, 08:30 on the 13th in Tokyo
  const dateOnly={dueDate:'2026-11-12',dueAt:null};
  assert.equal(civilDueDate(dateOnly,SP),'2026-11-12');
  assert.equal(civilDueDate(dateOnly,'Asia/Tokyo'),'2026-11-12');
  assert.deepEqual(taskGroup(dateOnly,now,SP),{group:'today'});
  assert.deepEqual(taskGroup(dateOnly,now,'Asia/Tokyo'),{group:'overdue'});
  const timed={dueDate:null,dueAt:ms('2026-11-13T01:00:00Z')}; // 22:00 SP on the 12th, 10:00 Tokyo on the 13th
  assert.equal(civilDueDate(timed,SP),'2026-11-12');
  assert.equal(civilDueDate(timed,'Asia/Tokyo'),'2026-11-13');
  assert.deepEqual(taskGroup(timed,now,SP),{group:'today'});
  assert.deepEqual(taskGroup(timed,now,'Asia/Tokyo'),{group:'today'});
  assert.deepEqual(taskGroup(timed,now,'Pacific/Honolulu'),{group:'today'});
  assert.equal(civilDueDate(timed,'Pacific/Honolulu'),'2026-11-12');
  assert.equal(civilDueDate({dueDate:null,dueAt:null},SP),null);
});

test('30 and 45 minute offsets place the midnight boundary exactly',()=>{
  // Kolkata +05:30: midnight of the 13th is 18:30Z on the 12th.
  assert.deepEqual(taskGroup({dueDate:'2026-11-12',dueAt:null},ms('2026-11-12T18:29:59.999Z'),'Asia/Kolkata'),{group:'today'});
  assert.deepEqual(taskGroup({dueDate:'2026-11-12',dueAt:null},ms('2026-11-12T18:30:00Z'),'Asia/Kolkata'),{group:'overdue'});
  assert.equal(nextGroupBoundaryAt(ms('2026-11-12T10:00:00Z'),'Asia/Kolkata'),ms('2026-11-12T18:30:00Z'));
  // Kathmandu +05:45 and Chatham +13:45 (DST in November).
  assert.equal(nextGroupBoundaryAt(ms('2026-11-12T10:00:00Z'),'Asia/Kathmandu'),ms('2026-11-12T18:15:00Z'));
  assert.equal(nextGroupBoundaryAt(ms('2026-11-12T00:00:00Z'),'Pacific/Chatham'),ms('2026-11-12T10:15:00Z'));
  assert.equal(civilDueDate({dueDate:null,dueAt:ms('2026-11-12T10:15:00Z')},'Pacific/Chatham'),'2026-11-13');
  assert.equal(civilDueDate({dueDate:null,dueAt:ms('2026-11-12T10:14:59.999Z')},'Pacific/Chatham'),'2026-11-12');
});

test('DST transitions at midnight: the next boundary is the first valid instant of the civil day',()=>{
  // Santiago skips 00:00–01:00 on 2026-09-06; the day begins at 04:00Z (01:00 -03).
  assert.equal(nextGroupBoundaryAt(ms('2026-09-05T12:00:00Z'),'America/Santiago'),ms('2026-09-06T04:00:00Z'));
  assert.deepEqual(taskGroup({dueDate:'2026-09-05',dueAt:null},ms('2026-09-06T03:59:59.999Z'),'America/Santiago'),{group:'today'});
  assert.deepEqual(taskGroup({dueDate:'2026-09-05',dueAt:null},ms('2026-09-06T04:00:00Z'),'America/Santiago'),{group:'overdue'});
  // Adelaide (+09:30 → +10:30 on 2026-10-04 at 02:00): midnight boundaries on both sides.
  assert.equal(nextGroupBoundaryAt(ms('2026-10-03T12:00:00Z'),'Australia/Adelaide'),ms('2026-10-03T14:30:00Z'));
  assert.equal(nextGroupBoundaryAt(ms('2026-10-04T12:00:00Z'),'Australia/Adelaide'),ms('2026-10-04T13:30:00Z'));
  // New York fall back: a timed due during the repeated hour stays on its civil date.
  assert.equal(civilDueDate({dueDate:null,dueAt:ms('2026-11-01T05:30:00Z')},'America/New_York'),'2026-11-01');
  assert.equal(civilDueDate({dueDate:null,dueAt:ms('2026-11-01T06:30:00Z')},'America/New_York'),'2026-11-01');
  assert.equal(nextGroupBoundaryAt(ms('2026-11-01T06:30:00Z'),'America/New_York'),ms('2026-11-02T05:00:00Z'));
});

test('group helpers reject invalid input instead of guessing',()=>{
  assert.throws(()=>taskGroup({dueDate:'2026-13-40',dueAt:null},0,SP),RangeError);
  assert.throws(()=>taskGroup({dueDate:'2026/11/12',dueAt:null},0,SP),RangeError);
  assert.throws(()=>taskGroup({dueDate:'2026-11-12',dueAt:ms('2026-11-12T10:00:00Z')},0,SP),RangeError);
  assert.throws(()=>taskGroup({dueDate:null,dueAt:NaN},0,SP),RangeError);
  assert.throws(()=>taskGroup({dueDate:'2026-11-12',dueAt:null},0,'Invalid/Zone'),RangeError);
});

// ---- Order (REQ-TAR-003)

const task=(id:string,priority:TaskPriority,dueAt:number|null,sortOrder:number):OrderedTask=>({id,priority,dueAt,sortOrder});

test('order is priority high to none, then due time, then sort_order, then id',()=>{
  const tasks=[
    task('a','none',null,0),task('b','high',null,5),task('c','low',null,0),task('d','medium',null,0),
    task('e','high',ms('2026-11-12T12:00:00Z'),9),task('f','high',ms('2026-11-12T09:00:00Z'),9),
    task('h','high',null,1),task('g','high',null,1),
  ];
  assert.deepEqual([...tasks].sort((l,r)=>compareTasks(l,r,'timedFirst')).map(t=>t.id),['f','e','g','h','b','d','c','a']);
  assert.deepEqual([...tasks].sort((l,r)=>compareTasks(l,r,'untimedFirst')).map(t=>t.id),['g','h','b','f','e','d','c','a']);
  assert.equal(compareTasks(task('x','low',1,1),task('x','low',1,1),'timedFirst'),0);
  assert.equal(compareTasks(task('y','low',1,1),task('x','low',1,1),'timedFirst'),1);
  assert.equal(compareTasks(task('x','low',1,1),task('y','low',null,1),'timedFirst'),-1);
  assert.equal(compareTasks(task('x','low',1,1),task('y','low',null,1),'untimedFirst'),1);
  assert.equal(compareTasks(task('x','low',null,1),task('y','low',1,1),'timedFirst'),1);
  assert.equal(compareTasks(task('x','low',null,1),task('y','low',1,1),'untimedFirst'),-1);
});
