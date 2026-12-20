import test from 'node:test';
import assert from 'node:assert/strict';
import {closingOpensAt,dayClosing,isDayOff,type DayHabit,type DayTask} from '../src/features/briefing/domain/day.ts';

// REQ-BRF-005b (Q147, Q362) and spec/08 §7 items 3 and 7. São Paulo (UTC−3), logical day turning at 04:00.
const timeContext={timezone:'America/Sao_Paulo',dayStartHour:4};
const at=(local:string)=>Date.parse(`${local}-03:00`);
const task=(extra:Partial<DayTask>):DayTask=>({parentId:null,status:'todo',dueDate:null,dueAt:null,completedAt:null,...extra});
const done={done:true},open={done:false};
const closing=(now:string,habits:DayHabit[]=[done,done],tasks:DayTask[]=[],xp=20)=>dayClosing({now:at(now),timeContext,habits,tasks,xp});

test('the card opens at 21:00 civil of the profile, not a minute before',()=>{
 assert.equal(closingOpensAt(at('2026-12-20T12:00:00'),timeContext),at('2026-12-20T21:00:00'));
 assert.equal(closing('2026-12-20T20:59:59'),null);
 assert.deepEqual(closing('2026-12-20T21:00:00'),{habits:2,tasks:0,xp:20});
});

test('after midnight it stays until the turn of the logical day',()=>{
 assert.equal(closingOpensAt(at('2026-12-21T01:30:00'),timeContext),at('2026-12-20T21:00:00'));
 assert.deepEqual(closing('2026-12-21T01:30:00'),{habits:2,tasks:0,xp:20});
 assert.equal(closing('2026-12-21T04:00:00'),null,'the new logical day starts before its own 21:00');
});

test('at 21:30 with a due habit still open there is no card; doing it makes the card appear (§7 item 7)',()=>{
 assert.equal(closing('2026-12-20T21:30:00',[done,open]),null);
 assert.deepEqual(closing('2026-12-20T21:30:00',[done,done]),{habits:2,tasks:0,xp:20});
});

test('a times_per_week habit stays out of what is due, and still counts in the summary when done',()=>{
 assert.deepEqual(closing('2026-12-20T22:00:00',[done,{done:false,weekly:{done:1,quota:3}}]),{habits:1,tasks:0,xp:20});
 assert.deepEqual(closing('2026-12-20T22:00:00',[done,{done:true,weekly:{done:2,quota:3}}]),{habits:2,tasks:0,xp:20});
});

test('tasks due that day must be done; earlier overdue ones do not block',()=>{
 const dueToday=task({dueDate:'2026-12-20'}),overdue=task({dueDate:'2026-12-18'});
 assert.equal(closing('2026-12-20T21:30:00',[done],[dueToday]),null);
 assert.equal(closing('2026-12-20T21:30:00',[done],[task({dueAt:new Date(at('2026-12-20T18:00:00')).toISOString()})]),null,'a timed deadline counts by its civil date');
 const finished=task({dueDate:'2026-12-20',status:'done',completedAt:new Date(at('2026-12-20T19:00:00')).toISOString(),completionDayKey:'2026-12-20'});
 assert.deepEqual(closing('2026-12-20T21:30:00',[done],[finished,overdue],28),{habits:1,tasks:1,xp:28});
 assert.deepEqual(closing('2026-12-20T21:30:00',[done],[task({dueDate:'2026-12-20',status:'canceled'})]),{habits:1,tasks:0,xp:20});
 assert.deepEqual(closing('2026-12-20T21:30:00',[done],[task({dueDate:'2026-12-20',parentId:'parent'})]),{habits:1,tasks:0,xp:20},'subtasks have no deadline of their own');
});

test('after midnight the tasks of the logical day are those due on its civil date',()=>{
 assert.equal(closing('2026-12-21T01:00:00',[done],[task({dueDate:'2026-12-20'})]),null);
 assert.deepEqual(closing('2026-12-21T01:00:00',[done],[task({dueDate:'2026-12-21'})]),{habits:1,tasks:0,xp:20},'the next date is not due yet');
});

test('the summary counts the tasks done on the logical day, deadline or not',()=>{
 const doneTonight=task({status:'done',completedAt:new Date(at('2026-12-21T00:30:00')).toISOString()});
 const doneYesterday=task({status:'done',completedAt:new Date(at('2026-12-19T12:00:00')).toISOString(),completionDayKey:'2026-12-19'});
 assert.deepEqual(closing('2026-12-21T01:00:00',[done],[doneTonight,doneYesterday]),{habits:1,tasks:1,xp:20});
});

test('a day with nothing due has no closing card; the day-off card covers it',()=>{
 assert.equal(closing('2026-12-20T22:00:00',[]),null);
 assert.equal(closing('2026-12-20T22:00:00',[{done:false,weekly:{done:0,quota:2}}]),null);
});

test('the day-off card needs an active habit and nothing due: habit, open task due or overdue, or event',()=>{
 const nothing={activeHabits:2,dueHabits:0,dueTasks:0,eventsToday:0};
 assert.equal(isDayOff(nothing),true);
 assert.equal(isDayOff({...nothing,activeHabits:0}),false,'without an active habit the first-use card stays');
 assert.equal(isDayOff({...nothing,dueHabits:1}),false);
 assert.equal(isDayOff({...nothing,dueTasks:1}),false);
 assert.equal(isDayOff({...nothing,eventsToday:1}),false);
});
