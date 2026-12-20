import {test} from 'node:test';
import assert from 'node:assert/strict';
import {NOTIFICATION_BUDGET,planNotifications} from '../src/core/notifications/plan.ts';
import type {BriefingPlan,DesiredNotification,PlanHabit,PlanInput,PlanTask} from '../src/core/notifications/types.ts';
// REQ-BRF-006/007 (Q148, Q363, Q364, Q116): the morning briefing in the pure planner.

const SP={timezone:'America/Sao_Paulo',dayStartHour:0};
// 22/11/2026 07:00 in São Paulo.
const NOW=new Date('2026-11-22T10:00:00Z');
const task=(taskId:string,extra:Partial<PlanTask>={}):PlanTask=>({taskId,title:'Tarefa '+taskId,status:'todo',priority:'none',parentId:null,reminderEnabled:false,dueDate:null,dueAt:null,deletedAt:null,...extra});
const briefing=(extra:Partial<BriefingPlan>={}):BriefingPlan=>({time:'08:00',habits:[{habitId:'h1',startDayKey:'2026-01-01'}],completions:[],...extra});
const input=(extra:Partial<PlanInput>={}):PlanInput=>({profile:SP,now:NOW,habits:[],tasks:[],completions:[],briefing:briefing(),...extra});
const morning=(plan:DesiredNotification[])=>plan.filter(item=>item.kind==='briefing');
/** The same input with the morning briefing turned off. */
const off=(extra:Partial<PlanInput>={}):PlanInput=>{const value=input(extra);delete value.briefing;return value;};
const only=(plan:DesiredNotification[])=>{const items=morning(plan);assert.equal(items.length,1);return items[0]!;};

test('only the next occurrence of the time, on the private briefing channel, without quick action',()=>{
  assert.deepEqual(only(planNotifications(input())),{kind:'briefing',key:'briefing:2026-11-22',at:'2026-11-22T11:00:00.000Z',channel:'briefing',
    date:'2026-11-22',headline:{kind:'habits',count:1},quickAction:false});
  const passed=only(planNotifications(input({briefing:briefing({time:'07:00'})})));
  assert.equal(passed.key,'briefing:2026-11-23','07:00 is not after now, so the next is tomorrow');
  assert.equal(passed.at,'2026-11-23T10:00:00.000Z');
  assert.equal(only(planNotifications(input({briefing:briefing({time:'23:30'})}))).at,'2026-11-23T02:30:00.000Z','no night silence (Q116)');
});

test('turned off, or a day with nothing due, schedules nothing (Q364)',()=>{
  assert.deepEqual(planNotifications(off()),[]);
  assert.deepEqual(planNotifications(input({briefing:briefing({habits:[]})})),[]);
  assert.deepEqual(planNotifications(input({briefing:briefing({habits:[{habitId:'h1',startDayKey:'2026-11-23'}]})})),[],'a habit that starts later is not due');
});

test('habits count on the logical day of the occurrence, without those already done or with the weekly quota met',()=>{
  const two:BriefingPlan['habits']=[{habitId:'h1',startDayKey:'2026-01-01'},{habitId:'h2',startDayKey:'2026-01-01'}];
  assert.deepEqual(only(planNotifications(input({briefing:briefing({habits:two})}))).headline,{kind:'habits',count:2});
  assert.deepEqual(only(planNotifications(input({briefing:briefing({habits:two,completions:[{habitId:'h1',dayKey:'2026-11-22'}]})}))).headline,{kind:'habits',count:1});
  // With the day starting at 09:00, 08:00 of the 22nd still belongs to the logical day of the 21st.
  const late={...SP,dayStartHour:9};
  assert.deepEqual(planNotifications(input({profile:late,briefing:briefing({completions:[{habitId:'h1',dayKey:'2026-11-21'}]})})),[]);
  const weekly:BriefingPlan['habits']=[{habitId:'w',startDayKey:'2026-01-01',scheduleVersions:[{effectiveDayKey:'2026-01-01',revision:'1',schedule:{scheduleKind:'times_per_week',timesPerWeek:1}}]}];
  assert.deepEqual(planNotifications(input({briefing:briefing({habits:weekly,completions:[{habitId:'w',dayKey:'2026-11-17'}]})})),[],'Monday 17 already met the quota');
  const weekdays:BriefingPlan['habits']=[{habitId:'d',startDayKey:'2026-01-01',scheduleVersions:[{effectiveDayKey:'2026-01-01',revision:'1',schedule:{scheduleKind:'weekdays',weekdays:[1]}}]}];
  assert.deepEqual(planNotifications(input({briefing:briefing({habits:weekdays})})),[],'Sunday is a rest day of a Monday habit');
});

test('tasks due on the civil date of the occurrence or overdue come before habits',()=>{
  const tasks=[task('today',{dueDate:'2026-11-22'}),task('late',{dueAt:'2026-11-20T15:00:00.000Z'}),task('tomorrow',{dueDate:'2026-11-23'}),
    task('done',{dueDate:'2026-11-22',status:'done'}),task('sub',{dueDate:'2026-11-22',parentId:'today'}),task('none')];
  assert.deepEqual(only(planNotifications(input({tasks}))).headline,{kind:'tasks',count:2});
  const tomorrow=only(planNotifications(input({tasks,briefing:briefing({time:'07:00'})})));
  assert.deepEqual(tomorrow.headline,{kind:'tasks',count:3},'on the 23rd the task of the 23rd is due too');
});

test('an event of the local Agenda on that date comes first, written in the zone of the Agenda',()=>{
  const agenda={timezone:'America/Sao_Paulo',days:[
    {dayKey:'2026-11-22',events:[{title:'Dentista',start:Date.parse('2026-11-22T13:00:00Z'),allDay:false,cancelled:false}]},
    {dayKey:'2026-11-23',events:[{title:'Reunião',start:Date.parse('2026-11-23T12:00:00Z'),allDay:false,cancelled:false}]}]};
  assert.deepEqual(only(planNotifications(input({tasks:[task('a',{dueDate:'2026-11-22'})],briefing:briefing({agenda})}))).headline,
    {kind:'event',title:'Dentista',start:Date.parse('2026-11-22T13:00:00Z'),timezone:'America/Sao_Paulo'});
  assert.deepEqual(only(planNotifications(input({briefing:briefing({time:'07:00',agenda,habits:[]})}))).headline,
    {kind:'event',title:'Reunião',start:Date.parse('2026-11-23T12:00:00Z'),timezone:'America/Sao_Paulo'},'an event alone is enough');
});

test('never twice on the same date: after a delivered briefing a new time goes to the next day (REQ-BRF-007)',()=>{
  const later=input({now:new Date('2026-11-22T12:00:00Z'),briefing:briefing({time:'10:00'})});
  assert.equal(only(planNotifications(later)).key,'briefing:2026-11-22');
  assert.equal(only(planNotifications(later,new Set(['briefing:2026-11-22']))).key,'briefing:2026-11-23');
});

test('the briefing has its reserved slot; without a briefing, tasks borrow it',()=>{
  const heavy:PlanHabit[]=Array.from({length:10},(_,index)=>({habitId:'h'+index,title:'H',sortOrder:index,startDayKey:'2026-01-01',reminderTimes:['08:00','12:00','21:00']}));
  const tasks=Array.from({length:40},(_,index)=>task('t'+String(index).padStart(3,'0'),{reminderEnabled:true,dueAt:new Date(Date.parse('2026-11-23T12:00:00Z')+index*3_600_000).toISOString()}));
  const full=planNotifications(input({habits:heavy,tasks}));
  assert.equal(full.length,NOTIFICATION_BUDGET.total);
  assert.equal(full.filter(item=>item.kind==='task').length,NOTIFICATION_BUDGET.tasks);
  assert.equal(morning(full).length,1);
  const withoutBriefing=planNotifications(off({habits:heavy,tasks}));
  assert.equal(withoutBriefing.length,NOTIFICATION_BUDGET.total);
  assert.equal(withoutBriefing.filter(item=>item.kind==='task').length,NOTIFICATION_BUDGET.tasks+NOTIFICATION_BUDGET.briefing);
  const streak=planNotifications(input({habits:heavy,tasks,streakReminder:{time:'23:00',atRisk:true}}));
  assert.equal(streak.some(item=>item.kind==='streak'),false,'the streak reminder only takes a free slot');
});
