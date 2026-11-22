import {test} from 'node:test';
import assert from 'node:assert/strict';
import {NOTIFICATION_BUDGET,planNotifications} from '../src/core/notifications/plan.ts';
import type {DesiredNotification,PlanHabit,PlanInput,PlanTask} from '../src/core/notifications/types.ts';
// REQ-HAB-008/008a, REQ-TAR-006/010 (spec fatia 8 §4, Q110, Q249, Q250, Q258, Q260): pure planner of local notifications.

const SP={timezone:'America/Sao_Paulo',dayStartHour:0};
const habit=(habitId:string,reminderTimes:string[],extra:Partial<PlanHabit>={}):PlanHabit=>({habitId,title:'Hábito '+habitId,sortOrder:0,startDayKey:'2026-01-01',reminderTimes,...extra});
const task=(taskId:string,extra:Partial<PlanTask>={}):PlanTask=>({taskId,title:'Tarefa '+taskId,status:'todo',priority:'none',parentId:null,reminderEnabled:true,dueDate:null,dueAt:null,deletedAt:null,...extra});
const input=(extra:Partial<PlanInput>):PlanInput=>({profile:SP,now:new Date('2026-11-22T10:00:00Z'),habits:[],tasks:[],completions:[],...extra});
/** `count` tasks with distinct future instants, one hour apart from 2026-11-23T12:00Z. */
const timedTasks=(count:number,prefix='t')=>Array.from({length:count},(_,index)=>task(prefix+String(index).padStart(3,'0'),{dueAt:new Date(Date.parse('2026-11-23T12:00:00Z')+index*3_600_000).toISOString()}));
const kinds=(plan:DesiredNotification[])=>({habits:plan.filter(item=>item.kind==='habit').length,tasks:plan.filter(item=>item.kind==='task').length});
const keys=(plan:DesiredNotification[])=>plan.map(item=>item.key);

// ---- Budget (REQ-HAB-008a step 1, Q110): 64 = 40 + 24, each quota lends its unused share to the other.

test('budget 64 = 40 habits + 24 tasks',()=>{
  assert.deepEqual(NOTIFICATION_BUDGET,{total:64,habits:40,tasks:24});
});

test('tasks alone use the habit quota and never exceed 64 (0/1/24/40/41/64/65/100 candidates)',()=>{
  for(const [count,expected] of [[0,0],[1,1],[24,24],[40,40],[41,41],[64,64],[65,64],[100,64]] as const) {
    const plan=planNotifications(input({tasks:timedTasks(count)}));
    assert.equal(plan.length,expected,`${count} candidates`);
  }
});

test('the 64 kept tasks are the nearest ones',()=>{
  const plan=planNotifications(input({tasks:timedTasks(65).reverse()}));
  assert.deepEqual(keys(plan).map(key=>key.split(':')[1]),timedTasks(64).map(item=>item.taskId));
});

test('habits alone use the task quota: one daily reminder fills 64 consecutive days',()=>{
  const plan=planNotifications(input({habits:[habit('a',['20:00'])]}));
  assert.deepEqual(kinds(plan),{habits:64,tasks:0});
  assert.equal(plan[0]!.key,'habit:a:2026-11-22:20:00');
  assert.equal(plan[63]!.key,'habit:a:2027-01-24:20:00');
});

test('tasks lend their unused quota to habits',()=>{
  const plan=planNotifications(input({habits:[habit('a',['20:00'])],tasks:timedTasks(10)}));
  assert.deepEqual(kinds(plan),{habits:54,tasks:10});
});

test('habits lend their unused quota to tasks; with habit reminders tasks keep 24',()=>{
  assert.deepEqual(kinds(planNotifications(input({habits:[habit('silent',[])],tasks:timedTasks(30)}))),{habits:0,tasks:30});
  const plan=planNotifications(input({habits:[habit('a',['20:00'])],tasks:timedTasks(30)}));
  assert.deepEqual(kinds(plan),{habits:40,tasks:24});
  assert.deepEqual(plan.filter(item=>item.kind==='task').map(item=>item.key.split(':')[1]),timedTasks(24).map(item=>item.taskId));
});

test('never more than 64 with many habits and tasks',()=>{
  const habits=Array.from({length:10},(_,index)=>habit('h'+index,['07:00','12:00','21:00'],{sortOrder:index}));
  const plan=planNotifications(input({habits,tasks:timedTasks(100)}));
  assert.deepEqual(kinds(plan),{habits:40,tasks:24});
  assert.equal(new Set(keys(plan)).size,64);
});

// ---- Priority (REQ-HAB-008a steps 2–3, Q249; REQ-TAR-010).

test('habits: today and tomorrow before later days; same day by time, then sort_order',()=>{
  // 24 tasks take their quota; 21 habits at 09:00 → today (now 07:00 local) 21, tomorrow 19 of 21 by sort_order.
  const habits=Array.from({length:21},(_,index)=>habit('h'+String(index).padStart(2,'0'),['09:00'],{sortOrder:20-index}));
  const plan=planNotifications(input({habits,tasks:timedTasks(24)}));
  const days=plan.filter(item=>item.kind==='habit').map(item=>item.key.split(':')[2]);
  assert.equal(days.filter(day=>day==='2026-11-22').length,21);
  assert.equal(days.filter(day=>day==='2026-11-23').length,19);
  const tomorrow=plan.filter(item=>item.kind==='habit'&&item.dayKey==='2026-11-23').map(item=>item.kind==='habit'?item.habitId:'');
  assert.ok(!tomorrow.includes('h00')&&!tomorrow.includes('h01'),'highest sort_order left out');
});

test('habits: an earlier time wins over a lower sort_order on the cut day',()=>{
  // Now 23:30 local: nothing left today. Tomorrow 38 fillers + x + y + z = 41 candidates for 40 slots.
  const fillers=Array.from({length:38},(_,index)=>habit('f'+String(index).padStart(2,'0'),['06:00'],{sortOrder:index}));
  const habits=[...fillers,habit('y',['08:00'],{sortOrder:0}),habit('x',['07:30'],{sortOrder:99}),habit('z',['23:00'],{sortOrder:-1})];
  const plan=planNotifications(input({now:new Date('2026-11-23T02:30:00Z'),habits,tasks:timedTasks(24)}));
  const ids=plan.flatMap(item=>item.kind==='habit'?[item.habitId]:[]);
  assert.equal(ids.length,40);
  assert.ok(ids.includes('x')&&ids.includes('y')&&!ids.includes('z'),'latest time is the excess');
});

test('habits: an active streak (optional input) wins on the cut day',()=>{
  const fillers=Array.from({length:39},(_,index)=>habit('f'+String(index).padStart(2,'0'),['08:00'],{sortOrder:index}));
  const base={now:new Date('2026-11-23T02:30:00Z'),habits:[...fillers,habit('late',['22:00'],{sortOrder:50}),habit('early',['07:00'],{sortOrder:51})],tasks:timedTasks(24)};
  const plain=planNotifications(input(base)).flatMap(item=>item.kind==='habit'?[item.habitId]:[]);
  assert.ok(plain.includes('early')&&!plain.includes('late'));
  const streak=planNotifications(input({...base,activeStreakHabitIds:new Set(['late'])})).flatMap(item=>item.kind==='habit'?[item.habitId]:[]);
  assert.ok(streak.includes('late')&&streak.includes('early')&&!streak.includes('f38'),'streak first, then time and sort_order');
});

test('tasks: nearest deadline first, tie broken by priority',()=>{
  const at='2026-12-01T12:00:00Z';
  const tied=[task('low',{dueAt:at,priority:'low'}),task('high',{dueAt:at,priority:'high'}),task('none',{dueAt:at,priority:'none'})];
  const plan=planNotifications(input({tasks:[...timedTasks(62),...tied]}));
  const ids=plan.flatMap(item=>item.kind==='task'?[item.taskId]:[]);
  assert.equal(ids.length,64);
  assert.ok(ids.includes('high')&&ids.includes('low')&&!ids.includes('none'));
});

// ---- Habit days (REQ-HAB-008, Q112, Q250, suposição 5).

test('habit done on its logical day is not scheduled; the next day is',()=>{
  const plan=planNotifications(input({habits:[habit('a',['20:00'])],completions:[{habitId:'a',dayKey:'2026-11-22'}]}));
  assert.equal(plan[0]!.key,'habit:a:2026-11-23:20:00');
});

test('day_start_hour 4: a 02:00 reminder belongs to the previous logical day',()=>{
  const profile={timezone:'America/Sao_Paulo',dayStartHour:4};
  const open=planNotifications(input({profile,habits:[habit('a',['02:00'])]}));
  assert.equal(open[0]!.key,'habit:a:2026-11-22:02:00');
  assert.equal(open[0]!.at,'2026-11-23T05:00:00.000Z');
  const done=planNotifications(input({profile,habits:[habit('a',['02:00'])],completions:[{habitId:'a',dayKey:'2026-11-22'}]}));
  assert.equal(done[0]!.key,'habit:a:2026-11-23:02:00');
  assert.equal(done[0]!.at,'2026-11-24T05:00:00.000Z');
});

test('habit time is wall time in the profile timezone (Q250)',()=>{
  const plan=planNotifications(input({profile:{timezone:'Europe/Lisbon',dayStartHour:0},habits:[habit('a',['20:00'])]}));
  assert.equal(plan[0]!.at,'2026-11-22T20:00:00.000Z');
});

test('habit is not scheduled before its start day',()=>{
  const plan=planNotifications(input({habits:[habit('a',['20:00'],{startDayKey:'2026-11-25'})]}));
  assert.equal(plan[0]!.key,'habit:a:2026-11-25:20:00');
});

test('only future instants: a reminder earlier today is skipped',()=>{
  const plan=planNotifications(input({habits:[habit('a',['06:00','20:00'])]}));
  assert.deepEqual(keys(plan).slice(0,3),['habit:a:2026-11-22:20:00','habit:a:2026-11-23:06:00','habit:a:2026-11-23:20:00']);
});

test('night silence does not apply (Q116): a 23:00 reminder is scheduled',()=>{
  const plan=planNotifications(input({habits:[habit('a',['23:00'])],tasks:[task('t',{dueAt:'2026-11-23T02:00:00Z'})]}));
  assert.equal(plan.find(item=>item.kind==='habit')!.at,'2026-11-23T02:00:00.000Z');
  assert.equal(plan.find(item=>item.kind==='task')!.at,'2026-11-23T02:00:00.000Z');
});

test('DST: a gap hour moves forward and a repeated hour fires once',()=>{
  const ny={timezone:'America/New_York',dayStartHour:0};
  const spring=planNotifications(input({profile:ny,now:new Date('2026-03-07T12:00:00Z'),habits:[habit('a',['02:30'])]}));
  assert.deepEqual(spring.slice(0,3).map(item=>[item.key,item.at]),[
    ['habit:a:2026-03-08:02:30','2026-03-08T07:30:00.000Z'],
    ['habit:a:2026-03-09:02:30','2026-03-09T06:30:00.000Z'],
    ['habit:a:2026-03-10:02:30','2026-03-10T06:30:00.000Z']]);
  const fall=planNotifications(input({profile:ny,now:new Date('2026-10-31T12:00:00Z'),habits:[habit('a',['01:30'])]}));
  assert.deepEqual(fall.slice(0,3).map(item=>[item.key,item.at]),[
    ['habit:a:2026-11-01:01:30','2026-11-01T05:30:00.000Z'],
    ['habit:a:2026-11-02:01:30','2026-11-02T06:30:00.000Z'],
    ['habit:a:2026-11-03:01:30','2026-11-03T06:30:00.000Z']]);
});

// ---- Tasks (REQ-TAR-006/010, Q113, Q258, Q260).

test('date-only task fires at 09:00 of its civil date in the profile timezone; timed task at its instant',()=>{
  const tasks=[task('d',{dueDate:'2026-11-25'}),task('i',{dueAt:'2026-11-25T18:15:00Z'})];
  const sp=planNotifications(input({tasks}));
  assert.deepEqual(sp.map(item=>[item.key,item.at]),[['task:d:2026-11-25T12:00:00.000Z','2026-11-25T12:00:00.000Z'],['task:i:2026-11-25T18:15:00.000Z','2026-11-25T18:15:00.000Z']]);
  // Changing the profile timezone keeps 09:00 of the civil date and the instant of the timed task (REQ-TAR-006).
  const tokyo=planNotifications(input({profile:{timezone:'Asia/Tokyo',dayStartHour:0},tasks}));
  assert.deepEqual(tokyo.map(item=>item.at),['2026-11-25T00:00:00.000Z','2026-11-25T18:15:00.000Z']);
});

test('only future instants: overdue or past-09:00 tasks do not notify',()=>{
  const plan=planNotifications(input({now:new Date('2026-11-22T13:00:00Z'),tasks:[task('today',{dueDate:'2026-11-22'}),task('late',{dueAt:'2026-11-22T12:59:00Z'}),task('ok',{dueAt:'2026-11-22T13:01:00Z'})]}));
  assert.deepEqual(plan.flatMap(item=>item.kind==='task'?[item.taskId]:[]),['ok']);
});

test('excluded tasks: no deadline, reminder off, subtask, closed, withdrawn, deleted',()=>{
  const due={dueAt:'2026-11-30T12:00:00Z'};
  const plan=planNotifications(input({tasks:[
    task('none'),task('off',{...due,reminderEnabled:false}),task('sub',{...due,parentId:'open'}),task('open',due),task('doing',{...due,status:'doing'}),
    task('done',{...due,status:'done'}),task('canceled',{...due,status:'canceled'}),task('skipped',{...due,status:'skipped'}),
    task('withdrawn',{...due,withdrawnAt:'2026-11-22T09:00:00Z'}),task('deleted',{...due,deletedAt:'2026-11-22T09:00:00Z'})]}));
  assert.deepEqual(plan.flatMap(item=>item.kind==='task'?[item.taskId]:[]).sort(),['doing','open']);
});

test('series split ("esta e as próximas"): only the open occurrence notifies, nothing for the old one',()=>{
  const before=planNotifications(input({tasks:[task('occ1',{dueDate:'2026-11-25'})]}));
  const after=planNotifications(input({tasks:[task('occ1',{dueDate:'2026-11-25',status:'skipped'}),task('occ2',{dueDate:'2026-11-26'})]}));
  assert.deepEqual(keys(before),['task:occ1:2026-11-25T12:00:00.000Z']);
  assert.deepEqual(keys(after),['task:occ2:2026-11-26T12:00:00.000Z']);
});

test('quick actions: habit marks; task completes unless it has open subtasks (Q258)',()=>{
  const due={dueAt:'2026-11-30T12:00:00Z'};
  const plan=planNotifications(input({habits:[habit('a',['20:00'])],tasks:[
    task('parent',due),task('s1',{parentId:'parent'}),
    task('closedParent',due),task('s2',{parentId:'closedParent',status:'done'}),task('s3',{parentId:'closedParent',status:'canceled'})]}));
  const byKey=new Map(plan.map(item=>[item.kind==='task'?item.taskId:item.kind,item]));
  assert.equal(byKey.get('parent')!.quickAction,false);
  assert.equal(byKey.get('closedParent')!.quickAction,true);
  assert.equal(byKey.get('habit')!.quickAction,true);
});

test('content and channel are data: habit and task carry their names and deadline, no UI text',()=>{
  const [first,second]=planNotifications(input({habits:[habit('a',['20:00'])],tasks:[task('t',{dueDate:'2026-11-22',title:'Pagar conta'})],now:new Date('2026-11-22T11:00:00Z')}))
    .filter((item,index,all)=>all.findIndex(other=>other.kind===item.kind)===index);
  assert.deepEqual(first,{kind:'task',key:'task:t:2026-11-22T12:00:00.000Z',at:'2026-11-22T12:00:00.000Z',channel:'tasks',taskId:'t',title:'Pagar conta',dueDate:'2026-11-22',dueAt:null,quickAction:true});
  assert.deepEqual(second,{kind:'habit',key:'habit:a:2026-11-22:20:00',at:'2026-11-22T23:00:00.000Z',channel:'habits',habitId:'a',dayKey:'2026-11-22',title:'Hábito a',quickAction:true});
});

test('keys are stable: same input gives the same plan; a later now keeps the remaining keys',()=>{
  const state={habits:[habit('a',['08:00','20:00'])],tasks:timedTasks(5)};
  const first=planNotifications(input(state));
  assert.deepEqual(planNotifications(input(state)),first);
  const later=planNotifications(input({...state,now:new Date('2026-11-23T13:00:00Z')}));
  const firstKeys=new Set(keys(first));
  assert.ok(later.filter(item=>Date.parse(item.at)<=Date.parse(first.at(-1)!.at)).every(item=>firstKeys.has(item.key)));
});
