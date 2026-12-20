import {test} from 'node:test';
import assert from 'node:assert/strict';
import {HABIT_HORIZON_DAYS,NOTIFICATION_BUDGET,planNotifications} from '../src/core/notifications/plan.ts';
import type {DesiredNotification,PlanHabit,PlanInput,PlanTask} from '../src/core/notifications/types.ts';
// REQ-HAB-008/008a, REQ-TAR-006/010 (spec fatia 8 §4, Q110, Q249, Q250, Q258, Q260): pure planner of local notifications.

const SP={timezone:'America/Sao_Paulo',dayStartHour:0};
const habit=(habitId:string,reminderTimes:string[],extra:Partial<PlanHabit>={}):PlanHabit=>({habitId,title:'Hábito '+habitId,sortOrder:0,startDayKey:'2026-01-01',reminderTimes,...extra});
const task=(taskId:string,extra:Partial<PlanTask>={}):PlanTask=>({taskId,title:'Tarefa '+taskId,status:'todo',priority:'none',parentId:null,reminderEnabled:true,dueDate:null,dueAt:null,deletedAt:null,...extra});
const input=(extra:Partial<PlanInput>):PlanInput=>({profile:SP,now:new Date('2026-11-22T10:00:00Z'),habits:[],tasks:[],completions:[],...extra});
/** `count` tasks with distinct future instants, one hour apart from 2026-11-23T12:00Z. */
const timedTasks=(count:number,prefix='t')=>Array.from({length:count},(_,index)=>task(prefix+String(index).padStart(3,'0'),{dueAt:new Date(Date.parse('2026-11-23T12:00:00Z')+index*3_600_000).toISOString()}));
/** Habit slots count individual reminders and grouped ones (Q275). */
const kinds=(plan:DesiredNotification[])=>({habits:plan.filter(item=>item.kind!=='task').length,tasks:plan.filter(item=>item.kind==='task').length});
const groups=(plan:DesiredNotification[])=>plan.flatMap(item=>item.kind==='habitGroup'?[item]:[]);
const individualsOn=(plan:DesiredNotification[],dayKey:string)=>plan.flatMap(item=>item.kind==='habit'&&item.dayKey===dayKey?[item.habitId]:[]);
/** 10 habits × 3 times = 30 reminders a day, 210 in the 7-day horizon (all future at 07:00 local). */
const heavy=Array.from({length:10},(_,index)=>habit('h'+index,['08:00','12:00','21:00'],{sortOrder:index}));
const keys=(plan:DesiredNotification[])=>plan.map(item=>item.key);

// ---- Budget (REQ-HAB-008a step 1, Q110): 64 = 40 + 24, each quota lends its unused share to the other.

test('budget 64 = 40 habits + 23 tasks + 1 morning briefing (Q363)',()=>{
  assert.deepEqual(NOTIFICATION_BUDGET,{total:64,habits:40,tasks:23,briefing:1});
});

test('the global streak reminder fits only in a free slot and accepts an explicitly chosen night hour',()=>{
  const streakReminder={time:'23:00',atRisk:true};
  const expected={kind:'streak',key:'streak:2026-11-22',dayKey:'2026-11-22',
    at:'2026-11-23T02:00:00.000Z',channel:'gamification',quickAction:false};
  const withSlot=planNotifications(input({streakReminder,habits:heavy,tasks:timedTasks(23)}));
  assert.equal(withSlot.length,64);assert.deepEqual(withSlot.find(item=>item.kind==='streak'),expected);
  const full=input({habits:heavy,tasks:timedTasks(24)});
  assert.deepEqual(planNotifications({...full,streakReminder}),planNotifications(full));
  assert.deepEqual(planNotifications(input({streakReminder:{...streakReminder,atRisk:false}})),[]);
});

test('a reminder scheduled after midnight still belongs to the current logical day',()=>{
  const current=input({profile:{...SP,dayStartHour:4},streakReminder:{time:'02:00',atRisk:true}});
  const plan=planNotifications(current);
  assert.equal(plan[0]?.key,'streak:2026-11-22');
  assert.equal(plan[0]?.at,'2026-11-23T05:00:00.000Z');
  assert.deepEqual(planNotifications({...current,now:new Date('2026-11-23T05:01:00.000Z')}),[]);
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

test('habit horizon (Q275): one daily reminder is planned only for 7 logical days, today + 6',()=>{
  const plan=planNotifications(input({habits:[habit('a',['20:00'])]}));
  assert.deepEqual(keys(plan),['22','23','24','25','26','27','28'].map(day=>`habit:a:2026-11-${day}:20:00`));
  assert.equal(HABIT_HORIZON_DAYS,7);
});

test('horizon follows the logical day: with day_start_hour 4 the 02:00 after the last day is out',()=>{
  const plan=planNotifications(input({profile:{timezone:'America/Sao_Paulo',dayStartHour:4},habits:[habit('a',['02:00'])]}));
  assert.deepEqual(plan.map(item=>item.kind==='habit'?item.dayKey:''),['2026-11-22','2026-11-23','2026-11-24','2026-11-25','2026-11-26','2026-11-27','2026-11-28']);
});

test('habits never borrow task slots (Q276): fixed cap of 40, groups included',()=>{
  const plan=planNotifications(input({habits:heavy,tasks:timedTasks(10)}));
  assert.deepEqual(kinds(plan),{habits:40,tasks:10});
});

test('habits lend their unused quota to tasks; a full habit horizon keeps tasks at 24',()=>{
  assert.deepEqual(kinds(planNotifications(input({habits:[habit('silent',[])],tasks:timedTasks(30)}))),{habits:0,tasks:30});
  assert.deepEqual(kinds(planNotifications(input({habits:[habit('a',['20:00'])],tasks:timedTasks(60)}))),{habits:7,tasks:57});
  const plan=planNotifications(input({habits:heavy,tasks:timedTasks(30)}));
  assert.deepEqual(kinds(plan),{habits:40,tasks:24});
  assert.deepEqual(plan.filter(item=>item.kind==='task').map(item=>item.key.split(':')[1]),timedTasks(24).map(item=>item.taskId));
});

test('never more than 64 with many habits and tasks',()=>{
  for(const count of [0,10,24,100]) {
    const plan=planNotifications(input({habits:heavy,tasks:timedTasks(count)}));
    assert.ok(plan.length<=64,`${count} tasks`);
    assert.equal(new Set(keys(plan)).size,plan.length);
  }
  assert.deepEqual(kinds(planNotifications(input({habits:heavy,tasks:timedTasks(100)}))),{habits:40,tasks:24});
  assert.deepEqual(kinds(planNotifications(input({habits:heavy}))),{habits:40,tasks:0});
});

// ---- Grouping (Q251, Q275): a group slot per day with excess is reserved before the individual reminders.

test('210 candidates in 7 days: today individual, then the excess of each day grouped, 40 habit slots',()=>{
  const plan=planNotifications(input({habits:heavy,tasks:timedTasks(24)}));
  assert.deepEqual(kinds(plan),{habits:40,tasks:24});
  // Reserve 6 group slots for the next days: today keeps its 30; tomorrow 5 − 1 = 4 individuals + 1 group; then groups only.
  assert.equal(individualsOn(plan,'2026-11-22').length,30);
  assert.deepEqual(individualsOn(plan,'2026-11-23'),['h0','h1','h2','h3']);
  assert.deepEqual(groups(plan).map(group=>[group.key,group.at,group.count]),[
    ['habit-group:2026-11-23','2026-11-23T11:00:00.000Z',26],
    ...['24','25','26','27','28'].map(day=>[`habit-group:2026-11-${day}`,`2026-11-${day}T11:00:00.000Z`,30])]);
});

test('group carries no quick action, habits channel and its logical day',()=>{
  const [group]=groups(planNotifications(input({habits:heavy,tasks:timedTasks(24)})));
  assert.deepEqual(group,{kind:'habitGroup',key:'habit-group:2026-11-23',at:'2026-11-23T11:00:00.000Z',channel:'habits',dayKey:'2026-11-23',count:26,quickAction:false});
});

test('habits: today and tomorrow before later days; same day by time, then sort_order',()=>{
  // 21 habits at 09:00, 24 tasks: today 21 (34 available after reserving 6 groups); tomorrow 13 + group; then groups.
  const habits=Array.from({length:21},(_,index)=>habit('h'+String(index).padStart(2,'0'),['09:00'],{sortOrder:20-index}));
  const plan=planNotifications(input({habits,tasks:timedTasks(24)}));
  assert.equal(individualsOn(plan,'2026-11-22').length,21);
  const tomorrow=individualsOn(plan,'2026-11-23');
  assert.equal(tomorrow.length,13);
  assert.ok(['h20','h08'].every(id=>tomorrow.includes(id))&&!tomorrow.includes('h07'),'lowest sort_order kept');
  assert.deepEqual(groups(plan).map(group=>group.count),[8,21,21,21,21,21]);
});

test('habits: an earlier time wins over a lower sort_order; the group fires at the first excess',()=>{
  // Only the last horizon day has candidates: 38 fillers + x + y + z = 41 for 40 slots → 39 individuals + group of 2.
  const start={startDayKey:'2026-11-28'};
  const fillers=Array.from({length:38},(_,index)=>habit('f'+String(index).padStart(2,'0'),['06:00'],{sortOrder:index,...start}));
  const habits=[...fillers,habit('y',['08:00'],{sortOrder:0,...start}),habit('x',['07:30'],{sortOrder:99,...start}),habit('z',['23:00'],{sortOrder:-1,...start})];
  const plan=planNotifications(input({habits,tasks:timedTasks(24)}));
  const ids=individualsOn(plan,'2026-11-28');
  assert.equal(ids.length,39);
  assert.ok(ids.includes('x')&&!ids.includes('y')&&!ids.includes('z'));
  assert.deepEqual(groups(plan).map(group=>[group.at,group.count]),[['2026-11-28T11:00:00.000Z',2]]);
});

test('habits: an active streak (optional input) wins on the cut day',()=>{
  const start={startDayKey:'2026-11-28'};
  const fillers=Array.from({length:39},(_,index)=>habit('f'+String(index).padStart(2,'0'),['08:00'],{sortOrder:index,...start}));
  const base={habits:[...fillers,habit('late',['22:00'],{sortOrder:50,...start}),habit('early',['07:00'],{sortOrder:51,...start})],tasks:timedTasks(24)};
  const plain=individualsOn(planNotifications(input(base)),'2026-11-28');
  assert.ok(plain.includes('early')&&!plain.includes('late'));
  const streak=individualsOn(planNotifications(input({...base,activeStreakHabitIds:new Set(['late'])})),'2026-11-28');
  assert.ok(streak.includes('late')&&streak.includes('early')&&!streak.includes('f38'),'streak first, then time and sort_order');
});

test('tasks are never grouped: excess tasks are only cut',()=>{
  const plan=planNotifications(input({habits:heavy,tasks:timedTasks(100)}));
  assert.ok(plan.every(item=>item.kind!=='habitGroup'||item.channel==='habits'));
  assert.equal(plan.filter(item=>item.channel==='tasks').length,24);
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
