"""Rebuild the M1 transport contract. No application or server is implemented here."""
import copy
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
S = {}
def ref(name): return {"$ref": f"#/components/schemas/{name}"}
def obj(props, optional=()):
    return {"type": "object", "properties": props,
            "required": [k for k in props if k not in optional], "additionalProperties": False}
def arr(item, maximum=500, minimum=0, unique=False):
    return {"type": "array", "items": item, "minItems": minimum, "maxItems": maximum, **({"uniqueItems": True} if unique else {})}
def text(maximum=120, minimum=1): return {"type": "string", "minLength": minimum, "maxLength": maximum}
def enum(*values): return {"type": "string", "enum": list(values)}
def nullable(schema): return {"anyOf": [schema, {"type": "null"}]}
def integer(low=0, high=2147483647): return {"type": "integer", "minimum": low, "maximum": high}

S['Id'] = {"type": "string", "format": "uuid", "pattern": "^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$"}
S['Revision'] = {"type": "string", "pattern": "^(0|[1-9][0-9]{0,18})$", "description": "Decimal signed int64, additionally <= 9223372036854775807; compare numerically."}
S['Instant'] = {"type": "string", "format": "date-time", "pattern": "Z$"}
S['Day'] = {"type": "string", "format": "date", "pattern": "^[0-9]{4}-[0-9]{2}-[0-9]{2}$"}
S['Opaque'] = {**text(2048, 16), "pattern": "^[A-Za-z0-9_.-]+$"}
S['Secret'] = {**text(4096, 32), "writeOnly": True, "description": "Credential, never log. Fixtures use fake values."}
S['TimeContext'] = obj({'timezone': text(100), 'dayStartHour': integer(0,23)})
S['Email'] = {**text(254,3), 'format':'email', 'description':'ASCII email, normalized per README; no Gmail-specific aliases.'}
S['Password'] = {**text(128,8), 'writeOnly':True, 'description':'Count Unicode code points. Never trim or normalize.'}
S['ReminderTimesInput'] = {"type":"array", "items":{"type":"string"}, "description":"Up to three HH:MM entries. The server returns a validation_failed receipt when it rejects their count or format."}
S['ReminderTimes'] = arr(ref('LocalTime'),3)
# Q134/Q298: archivedAt archives at the client instant; null reactivates, possibly with a new title in the same patch.
S['MetadataPatch'] = {**obj({'title':text(), 'iconKey':nullable(text(64)), 'colorToken':nullable(text(64)), 'sortOrder':integer(0,1000000), 'reminderTimes':ref('ReminderTimesInput'), 'archivedAt':nullable(ref('Instant'))}, ('title','iconKey','colorToken','sortOrder','reminderTimes','archivedAt')), 'minProperties':1}
S['OnboardingCommand'] = obj({'type':{'const':'profile.setOnboarding'}, 'timeContext':ref('TimeContext'), 'completed':{'type':'boolean'}, 'analyticsConsent':{'type':'boolean'}})
# Q146/Q361: card ids are open so a module that arrives later needs no contract change; null = automatic order.
S['BriefingCardId'] = {**text(64), 'pattern':'^[a-z][a-z0-9_]*([.][a-z][a-z0-9_]*)+$'}
S['BriefingLayoutItem'] = obj({'card':ref('BriefingCardId'),'hidden':{'type':'boolean'}})
S['BriefingLayout'] = {**arr(ref('BriefingLayoutItem'),32,1), 'description':'Ordered list; the first entry of a repeated card wins.'}
PROFILE_PREFERENCES = {'streaksEnabled':{'type':'boolean'},'streakReminderTime':nullable(ref('LocalTime')),
    'briefingLayout':nullable(ref('BriefingLayout')),'briefingTime':nullable(ref('LocalTime'))}
S['PatchProfileCommand'] = obj({'type':{'const':'profile.patch'},'patch':{**obj(PROFILE_PREFERENCES,tuple(PROFILE_PREFERENCES)),'minProperties':1}})
S['HabitAmount'] = {'type':'string','pattern':r'^(0\.(?!000)[0-9]{3}|[1-9][0-9]{0,8}\.[0-9]{3})$',
    'description':'Positive numeric(12,3), encoded as a fixed-point decimal string.'}
DAILY_HABIT = {'scheduleKind':{'const':'daily'}}
S['HabitWeekdays'] = {**arr(integer(1,7),7,unique=True),'minItems':1}
FIXED_WEEKDAYS = {'scheduleKind':{'const':'weekdays'},'weekdays':ref('HabitWeekdays')}
S['HabitIntervalDays'] = integer(2,365)
INTERVAL_HABIT = {'scheduleKind':{'const':'interval'},'intervalDays':ref('HabitIntervalDays')}
S['HabitTimesPerWeek'] = integer(1,6)
WEEKLY_HABIT = {'scheduleKind':{'const':'times_per_week'},'timesPerWeek':ref('HabitTimesPerWeek')}
S['HabitSchedule'] = {'oneOf':[obj(DAILY_HABIT),obj(FIXED_WEEKDAYS),obj(INTERVAL_HABIT),obj(WEEKLY_HABIT)]}
CREATE_HABIT = {'type':{'const':'habit.create'},'habitId':ref('Id'),'title':text(),'scheduleKind':{'const':'daily'},'startDayKey':ref('Day'),'timeContext':ref('TimeContext'),'iconKey':nullable(text(64)),'colorToken':nullable(text(64)),'sortOrder':integer(0,1000000),'reminderTimes':ref('ReminderTimesInput')}
S['CreateHabitCommand'] = {'oneOf':[
    obj({**CREATE_HABIT,'habitType':{'const':'binary'}},('reminderTimes',)),
    obj({**CREATE_HABIT,**FIXED_WEEKDAYS,'habitType':{'const':'binary'}},('reminderTimes',)),
    obj({**CREATE_HABIT,**INTERVAL_HABIT,'habitType':{'const':'binary'}},('reminderTimes',)),
    obj({**CREATE_HABIT,**WEEKLY_HABIT,'habitType':{'const':'binary'}},('reminderTimes',)),
    obj({**CREATE_HABIT,'habitType':{'const':'quantitative'},'unit':text(20),'targetAmount':ref('HabitAmount')},('reminderTimes',)),
    # REQ-HAB-012 / Q310: a negative habit is always daily.
    obj({**CREATE_HABIT,'habitType':{'const':'negative'}},('reminderTimes',))]}
# REQ-HAB-007 / Q130 / Q323: the whole configuration of a habit without records, replaced at once. Same shapes as a creation.
CORRECT_TYPE = {'type':{'const':'habit.correctType'},'habitId':ref('Id'),'timeContext':ref('TimeContext')}
S['CorrectHabitTypeCommand'] = {'oneOf':[
    obj({**CORRECT_TYPE,**DAILY_HABIT,'habitType':{'const':'binary'}}),
    obj({**CORRECT_TYPE,**FIXED_WEEKDAYS,'habitType':{'const':'binary'}}),
    obj({**CORRECT_TYPE,**INTERVAL_HABIT,'habitType':{'const':'binary'}}),
    obj({**CORRECT_TYPE,**WEEKLY_HABIT,'habitType':{'const':'binary'}}),
    obj({**CORRECT_TYPE,**DAILY_HABIT,'habitType':{'const':'quantitative'},'unit':text(20),'targetAmount':ref('HabitAmount')}),
    obj({**CORRECT_TYPE,**DAILY_HABIT,'habitType':{'const':'negative'}})]}
CONTRIBUTION_CONTEXT = {'habitId':ref('Id'),'contributionId':ref('Id'),'dayKey':ref('Day'),'timeContext':ref('TimeContext')}
S['AddHabitContributionCommand'] = obj({'type':{'const':'habit.addContribution'},**CONTRIBUTION_CONTEXT,'amount':ref('HabitAmount')})
S['RevertHabitContributionCommand'] = obj({'type':{'const':'habit.revertContribution'},**CONTRIBUTION_CONTEXT})
S['PatchHabitCommand'] = obj({'type':{'const':'habit.patchMetadata'},'habitId':ref('Id'),'patch':ref('MetadataPatch')})
PROPOSE_HABIT_RULE = {'type':{'const':'habit.proposeRule'},'habitId':ref('Id')}
S['ProposeHabitRuleCommand'] = {'oneOf':[
    obj({**PROPOSE_HABIT_RULE,'targetAmount':ref('HabitAmount')}),
    obj({**PROPOSE_HABIT_RULE,'schedule':ref('HabitSchedule')})]}
S['MarkCommand'] = obj({'type':{'const':'habit.mark'},'habitId':ref('Id'),'dayKey':ref('Day'),'timeContext':ref('TimeContext'),'observedUndoIds':arr(ref('Id'),4096,unique=True),'source':enum('manual','notification')}, ('source',))
S['UnmarkCommand'] = obj({'type':{'const':'habit.unmark'},'habitId':ref('Id'),'dayKey':ref('Day'),'timeContext':ref('TimeContext')})
# Q133 / Q312: the two explicit records of a negative habit's day are exclusive; the last accepted one prevails.
S['NegativeHabitStatus'] = enum('resisted','relapse')
S['RecordNegativeHabitCommand'] = obj({'type':{'const':'habit.recordNegative'},'habitId':ref('Id'),'dayKey':ref('Day'),'timeContext':ref('TimeContext'),'status':ref('NegativeHabitStatus')})
S['DeleteHabitCommand'] = obj({'type':{'const':'habit.delete'},'habitId':ref('Id')})
# Slice 6 tasks foundation (spec/06 §8, REQ-TAR-008b): additive commands; series commands arrive with issue 07.
S['Priority'] = enum('none','low','medium','high')
S['TaskTitle'] = text(500)
S['TaskNotes'] = nullable(text(5000))
S['TagIds'] = arr(ref('Id'),20,unique=True)
S['TagName'] = text(40)
# Issue 07 (REQ-TAR-005, Q101, Q103, Q105, Q193, Q208): a series is born from its first occurrence (task.create)
# or from an existing open task (series.split). The rule is the Q208 RRULE subset, validated by the server engine.
S['RRule'] = {**text(500), 'pattern':'^FREQ=(DAILY|WEEKLY|MONTHLY)(;[A-Z]+=[A-Z0-9,]+)*$'}
S['NewTaskSeries'] = obj({'seriesId':ref('Id'),'rrule':ref('RRule'),'anchorDate':ref('Day')})
S['LocalTime'] = {'type':'string','pattern':'^([01][0-9]|2[0-3]):[0-5][0-9]$'}
# Q194: the successor and the copies of the template subtasks get client ids (UUID v7), in template order.
SUCCESSOR = {'successorTaskId':nullable(ref('Id')),'successorSubtaskIds':arr(ref('Id'),50,unique=True)}
# Q94: the deadline is one field: dueDate (civil date) XOR dueAt (instant), never both.
ONE_DEADLINE = {'not':{'properties':{'dueDate':{'type':'string'},'dueAt':{'type':'string'}},'required':['dueDate','dueAt']}}
S['CreateTaskCommand'] = {**obj({'type':{'const':'task.create'},'taskId':ref('Id'),'title':ref('TaskTitle'),'notes':ref('TaskNotes'),'priority':ref('Priority'),
    'dueDate':nullable(ref('Day')),'dueAt':nullable(ref('Instant')),'parentId':nullable(ref('Id')),'tagIds':ref('TagIds'),
    'reminderEnabled':{'type':'boolean'},'sortOrder':integer(0,1000000),'createdAt':ref('Instant'),'series':nullable(ref('NewTaskSeries'))},('series',)),**ONE_DEADLINE}
S['TaskPatch'] = {**obj({'title':ref('TaskTitle'),'notes':ref('TaskNotes'),'status':enum('todo','doing','canceled'),'priority':ref('Priority'),
    'dueDate':nullable(ref('Day')),'dueAt':nullable(ref('Instant')),'tagIds':ref('TagIds'),'reminderEnabled':{'type':'boolean'},'sortOrder':integer(0,1000000)},
    ('title','notes','status','priority','dueDate','dueAt','tagIds','reminderEnabled','sortOrder')),'minProperties':1,
    'dependentRequired':{'dueDate':['dueAt'],'dueAt':['dueDate']},**ONE_DEADLINE}
# Q237 (16/11/2026): canceling the open occurrence of a series generates the next one like "pular esta", so the patch
# may carry the time context and the client ids of that successor (optional, older builds send none).
S['PatchTaskCommand'] = obj({'type':{'const':'task.patch'},'taskId':ref('Id'),'patch':ref('TaskPatch'),'timeContext':ref('TimeContext'),**SUCCESSOR},
    ('timeContext',)+tuple(SUCCESSOR))
S['CompleteTaskCommand'] = obj({'type':{'const':'task.complete'},'taskId':ref('Id'),'completedAt':ref('Instant'),'dayKey':ref('Day'),'timeContext':ref('TimeContext'),**SUCCESSOR},tuple(SUCCESSOR))
S['UncompleteTaskCommand'] = obj({'type':{'const':'task.uncomplete'},'taskId':ref('Id')})
S['DeleteTaskCommand'] = obj({'type':{'const':'task.delete'},'taskId':ref('Id')})
S['CreateTagCommand'] = obj({'type':{'const':'tag.create'},'tagId':ref('Id'),'name':ref('TagName'),'colorToken':nullable(text(64))})
S['TagPatch'] = {**obj({'name':ref('TagName'),'colorToken':nullable(text(64))},('name','colorToken')),'minProperties':1}
S['PatchTagCommand'] = obj({'type':{'const':'tag.patch'},'tagId':ref('Id'),'patch':ref('TagPatch')})
S['DeleteTagCommand'] = obj({'type':{'const':'tag.delete'},'tagId':ref('Id')})
S['SkipOccurrenceCommand'] = obj({'type':{'const':'task.skipOccurrence'},'taskId':ref('Id'),'timeContext':ref('TimeContext'),**SUCCESSOR})
S['SplitSeriesCommand'] = obj({'type':{'const':'series.split'},'taskId':ref('Id'),'seriesId':ref('Id'),'rrule':ref('RRule'),'anchorDate':ref('Day')})
S['EndSeriesCommand'] = obj({'type':{'const':'series.end'},'seriesId':ref('Id')})
TASK_COMMANDS = ('CreateTaskCommand','PatchTaskCommand','CompleteTaskCommand','UncompleteTaskCommand','DeleteTaskCommand','CreateTagCommand','PatchTagCommand','DeleteTagCommand',
    'SkipOccurrenceCommand','SplitSeriesCommand','EndSeriesCommand')
# REQ-AGD-006 (Q143): select or unselect one calendar; LWW by acceptance order.
S['CalendarSelectCommand'] = obj({'type':{'const':'calendar.select'},'calendarId':ref('Id'),'selected':{'type':'boolean'}})
S['Command'] = {'oneOf':[ref(x) for x in ('OnboardingCommand','PatchProfileCommand','CreateHabitCommand','PatchHabitCommand','MarkCommand','UnmarkCommand','DeleteHabitCommand','AddHabitContributionCommand','RevertHabitContributionCommand','ProposeHabitRuleCommand','RecordNegativeHabitCommand','CorrectHabitTypeCommand','CalendarSelectCommand')+TASK_COMMANDS]}
S['Operation'] = obj({'operationId':ref('Id'),'deviceId':ref('Id'),'clientSequence':integer(1,9007199254740991),'occurredAt':ref('Instant'),'dependsOn':arr(ref('Id'),4096,unique=True),'supersedesOperationId':nullable(ref('Id')),'command':ref('Command')},('supersedesOperationId',))
S['AccountProfile'] = obj({'accountId':ref('Id'),'displayName':text(80),'timeContext':ref('TimeContext'),'plan':{'const':'free'},'onboardedAt':nullable(ref('Instant')),'analyticsConsentAt':nullable(ref('Instant')),'revision':ref('Revision'),**PROFILE_PREFERENCES},tuple(PROFILE_PREFERENCES))
HABIT_FIELDS = {'habitId':ref('Id'),'title':text(),'scheduleKind':{'const':'daily'},'startDayKey':ref('Day'),'creationTimeContext':ref('TimeContext'),'iconKey':nullable(text(64)),'colorToken':nullable(text(64)),'sortOrder':integer(0,1000000),'createdAt':ref('Instant'),'updatedAt':ref('Instant'),'deletedAt':nullable(ref('Instant')),'revision':ref('Revision'),'reminderTimes':ref('ReminderTimes')}
# Q134/Q301: archivedAt is present only while archived; seriesStartDayKey and previousArchivedAt, the archiving it undid,
# after a reactivation. The days between the two belong to no series.
HABIT_ARCHIVE = {'archivedAt':ref('Instant'),'seriesStartDayKey':ref('Day'),'previousArchivedAt':ref('Instant')}
# Q323: present after a type correction. Earlier days count only with a record, and rules of an earlier revision are void.
HABIT_ARCHIVE = {**HABIT_ARCHIVE,'typeStartDayKey':ref('Day'),'typeRevision':ref('Revision')}
HABIT_OPTIONAL = ('reminderTimes',*HABIT_ARCHIVE)
S['Habit'] = {'oneOf':[
    obj({**HABIT_FIELDS,**HABIT_ARCHIVE,'habitType':{'const':'binary'},'scheduleKind':enum('daily','weekdays','interval','times_per_week')},HABIT_OPTIONAL),
    obj({**HABIT_FIELDS,**HABIT_ARCHIVE,'habitType':{'const':'quantitative'},'unit':text(20)},HABIT_OPTIONAL),
    obj({**HABIT_FIELDS,**HABIT_ARCHIVE,'habitType':{'const':'negative'}},HABIT_OPTIONAL)]}
# status is present only on the recorded days of a negative habit; done is then true for `resisted` (Q133).
S['HabitDay'] = obj({'habitDayId':ref('Id'),'habitId':ref('Id'),'dayKey':ref('Day'),'done':{'type':'boolean'},'knownUndoIds':arr(ref('Id'),4096,unique=True),'revision':ref('Revision'),'status':ref('NegativeHabitStatus')},('status',))
HABIT_RULE = {'habitRuleId':ref('Id'),'habitId':ref('Id'),'effectiveDayKey':ref('Day'),'proposedAt':ref('Instant'),
    'acceptedAt':ref('Instant'),'revision':ref('Revision')}
S['HabitRule'] = {'oneOf':[
    obj({**HABIT_RULE,**DAILY_HABIT,'targetAmount':nullable(ref('HabitAmount'))}),
    obj({**HABIT_RULE,**FIXED_WEEKDAYS,'targetAmount':{'type':'null'}}),
    obj({**HABIT_RULE,**INTERVAL_HABIT,'targetAmount':{'type':'null'}}),
    obj({**HABIT_RULE,**WEEKLY_HABIT,'targetAmount':{'type':'null'}})]}
S['HabitContribution'] = obj({'contributionId':ref('Id'),'habitId':ref('Id'),'dayKey':ref('Day'),'amount':ref('HabitAmount'),
    'occurredAt':ref('Instant'),'revertedAt':nullable(ref('Instant')),'revision':ref('Revision')})
# sourceType/sourceId are additive: optional on habit grants/decisions (habitDayId keeps the M1 identity), required on task ones.
def reward_grant(origin, source, amounts):
    return obj({'grantId':ref('Id'),'sourceType':{'const':origin},'sourceId':source,
        'amount':{'type':'integer','enum':amounts},'dayKey':ref('Day'),'module':{'const':'achievements'},
        'budgetCost':{'const':0},'active':{'const':True},'revision':ref('Revision')})
# Milestone source is a derived name-based UUID, independent of the UUIDv7 of its grant.
MILESTONE_SOURCE = {'type':'string','pattern':r'^[0-9a-f]{8}-[0-9a-f]{4}-3[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'}
S['RewardXpGrant'] = {'oneOf':[reward_grant('achievement',ref('Id'),[30,50,100,200,300,500]),
    reward_grant('streak_milestone',MILESTONE_SOURCE,[50,200,500,2000])]}
S['XpGrant'] = {'oneOf':[
    obj({'grantId':ref('Id'),'sourceType':{'const':'habit_log'},'sourceId':ref('Id'),'habitDayId':ref('Id'),'amount':{'type':'integer','const':10},'dayKey':ref('Day'),'module':{'const':'habits'},'budgetCost':{'type':'integer','const':10},'active':{'type':'boolean'},'revision':ref('Revision')},('sourceType','sourceId')),
    obj({'grantId':ref('Id'),'sourceType':{'const':'task_completion'},'sourceId':ref('Id'),'amount':{'type':'integer','enum':[5,8,12]},'dayKey':ref('Day'),'module':{'const':'tasks'},'budgetCost':{'type':'integer','enum':[5,8,10,12,16,24]},'active':{'type':'boolean'},
        # Issue 11 / Q196: anchor of the 24 h window (completedAt of the granting completion), so the app reverts like the server.
        'anchorAt':ref('Instant'),'revision':ref('Revision')},('anchorAt',)),ref('RewardXpGrant')]}
S['XpDecision'] = {'oneOf':[
    obj({'sourceType':{'const':'habit_log'},'sourceId':ref('Id'),'habitDayId':ref('Id'),'outcome':{'const':'granted'},'grantId':ref('Id'),'revision':ref('Revision')},('sourceType','sourceId')),
    obj({'sourceType':{'const':'habit_log'},'sourceId':ref('Id'),'habitDayId':ref('Id'),'outcome':{'const':'limit_reached'},'grantId':{'type':'null'},'revision':ref('Revision')},('sourceType','sourceId')),
    obj({'sourceType':{'const':'task_completion'},'sourceId':ref('Id'),'outcome':{'const':'granted'},'grantId':ref('Id'),'revision':ref('Revision')}),
    obj({'sourceType':{'const':'task_completion'},'sourceId':ref('Id'),'outcome':{'const':'limit_reached'},'grantId':{'type':'null'},'revision':ref('Revision')})]}
S['XpTransition'] = obj({'operationId':ref('Id'),'grantId':ref('Id'),'kind':enum('grant','reverse','restore'),'acceptedAt':ref('Instant'),'revision':ref('Revision')})
S['XpBudget'] = obj({'dayKey':ref('Day'),'module':enum('habits','tasks'),'consumed':integer(),'dueHabitCount':integer(),'limit':integer(150),'revision':ref('Revision')})
S['Task'] = {**obj({'taskId':ref('Id'),'title':ref('TaskTitle'),'notes':ref('TaskNotes'),'status':enum('todo','doing','done','canceled','skipped'),'priority':ref('Priority'),
    'dueDate':nullable(ref('Day')),'dueAt':nullable(ref('Instant')),'parentId':nullable(ref('Id')),'seriesId':nullable(ref('Id')),'seriesPosition':nullable(integer(1)),
    'generatedUntouched':{'type':'boolean'},'reminderEnabled':{'type':'boolean'},'tagIds':ref('TagIds'),'completedAt':nullable(ref('Instant')),'completionDayKey':nullable(ref('Day')),'sortOrder':integer(0,1000000),
    'withdrawnAt':nullable(ref('Instant')),'createdAt':ref('Instant'),'updatedAt':ref('Instant'),'deletedAt':nullable(ref('Instant')),'revision':ref('Revision')},
    ('withdrawnAt','completionDayKey',)),**ONE_DEADLINE}
S['TaskSeries'] = obj({'seriesId':ref('Id'),'rrule':ref('RRule'),'anchorDate':ref('Day'),'untilDate':nullable(ref('Day')),'count':nullable(integer(1)),
    'endedAt':nullable(ref('Instant')),
    # Issue 11 / Q243: why the series stopped (split = "esta e as próximas", ended = series.end); null while active or before V9.
    'endReason':nullable(enum('split','ended')),'templateTitle':ref('TaskTitle'),'templateNotes':ref('TaskNotes'),'templatePriority':ref('Priority'),
    'templateTagIds':ref('TagIds'),'templateDueTime':nullable(ref('LocalTime')),'templateSubtasks':arr(ref('TaskTitle'),50),
    'createdAt':ref('Instant'),'updatedAt':ref('Instant'),'deletedAt':nullable(ref('Instant')),'revision':ref('Revision')},('endReason',))
S['Tag'] = obj({'tagId':ref('Id'),'name':ref('TagName'),'colorToken':nullable(text(64)),'createdAt':ref('Instant'),'updatedAt':ref('Instant'),'deletedAt':nullable(ref('Instant')),'revision':ref('Revision')})
# Q271 (21/11/2026): the tombstone of a series occurrence keeps its seriesId/seriesPosition (optional, additive), so a
# device that only receives the tombstone after a snapshot applies the undo rule of REQ-TAR-005b exactly as the server.
S['Tombstone'] = obj({'entityKind':enum('habit','task','tag'),'entityId':ref('Id'),'deletedAt':ref('Instant'),'revision':ref('Revision'),
    'seriesId':ref('Id'),'seriesPosition':integer(1)},('seriesId','seriesPosition'))
S['Tombstone']['dependentRequired']={'seriesId':['seriesPosition'],'seriesPosition':['seriesId']}
S['StreakProtection'] = obj({'protectionId':ref('Id'),'dayKey':ref('Day'),'releasedAt':nullable(ref('Instant')),'revision':ref('Revision')})
S['StreakProtectionEntity'] = obj({'kind':{'const':'streakProtection'},'value':ref('StreakProtection')})
S['Achievement'] = obj({'achievementId':ref('Id'),'code':text(80),'dayKey':ref('Day'),'unlockedAt':ref('Instant'),'revision':ref('Revision')})
# REQ-HAB-009 / Q135 / Q295: the server-derived record of a habit, in the unit of the rule in force.
S['HabitStreak'] = obj({'habitId':ref('Id'),'longestStreak':integer(0,100000),'revision':ref('Revision')})
S['RewardEntity'] = {'oneOf':[obj({'kind':{'const':'achievement'},'value':ref('Achievement')}),
    obj({'kind':{'const':'xpGrant'},'value':ref('RewardXpGrant')}),obj({'kind':{'const':'habitStreak'},'value':ref('HabitStreak')})]}
# Spec/12 (Q181, Q335): the Google connection without secrets. A disconnection publishes the row with deletedAt.
S['CalendarAccount'] = obj({'calendarAccountId':ref('Id'),'provider':enum('google'),'status':enum('active','disconnected','error'),
    'email':text(254),'scopes':arr(text(200),20,0,True),'deletedAt':nullable(ref('Instant')),'revision':ref('Revision')})
# REQ-AGD-006/007 (Q138, Q337): color is Google's and only informative; the app colors selected calendars from its palette.
S['Calendar'] = obj({'calendarId':ref('Id'),'calendarAccountId':ref('Id'),'name':text(200),'color':nullable({'type':'string','pattern':'^#[0-9A-Fa-f]{6}$'}),
    'isPrimary':{'type':'boolean'},'isSelected':{'type':'boolean'},'deletedAt':nullable(ref('Instant')),'revision':ref('Revision')})
# REQ-AGD-009/010/011/017a (Q143, Q144, Q192): an event of the window -30/+90 days, a read-only cache in the app. Timed
# events carry instants (endsAt null: no end, estimated as one hour); all-day events carry civil dates, end exclusive.
# Google ids, tokens and the recurrence rule stay on the server. A removal keeps no content.
S['CalendarEvent'] = {**obj({'calendarEventId':ref('Id'),'calendarId':ref('Id'),'title':nullable(text(500)),'description':nullable(text(8000)),
    'location':nullable(text(1000)),'allDay':{'type':'boolean'},'startsAt':nullable(ref('Instant')),'endsAt':nullable(ref('Instant')),
    'startDate':nullable(ref('Day')),'endDate':nullable(ref('Day')),'timeZone':nullable(text(64)),'status':enum('confirmed','tentative','cancelled'),
    'cancelledAt':nullable(ref('Instant')),'origin':enum('google','local'),'syncStatus':nullable(enum('pending','failed')),
    'deletedAt':nullable(ref('Instant')),'revision':ref('Revision')}),
    'if':{'properties':{'allDay':{'const':True}}},
    'then':{'properties':{'startDate':ref('Day'),'endDate':ref('Day'),'startsAt':{'type':'null'},'endsAt':{'type':'null'},'timeZone':{'type':'null'}}},
    'else':{'properties':{'startsAt':ref('Instant'),'startDate':{'type':'null'},'endDate':{'type':'null'}}}}
S['AgendaEntity'] = {'oneOf':[obj({'kind':{'const':'calendarAccount'},'value':ref('CalendarAccount')}),obj({'kind':{'const':'calendar'},'value':ref('Calendar')}),
    obj({'kind':{'const':'calendarEvent'},'value':ref('CalendarEvent')})]}
KINDS = {'achievement':'Achievement','profile':'AccountProfile','habit':'Habit','habitDay':'HabitDay',
    'habitRule':'HabitRule','habitContribution':'HabitContribution','xpGrant':'XpGrant','xpDecision':'XpDecision',
    'xpTransition':'XpTransition','xpBudget':'XpBudget','task':'Task','taskSeries':'TaskSeries','tag':'Tag',
    'tombstone':'Tombstone','streakProtection':'StreakProtection','habitStreak':'HabitStreak','calendarAccount':'CalendarAccount','calendar':'Calendar','calendarEvent':'CalendarEvent'}
S['Entity'] = {'oneOf':[obj({'kind':{'const':kind},'value':ref(schema)}) for kind,schema in KINDS.items()]}
S['FieldError'] = obj({'path':text(200),'code':enum('required','invalid','too_long','out_of_range','not_unique')})
BUSINESS = ('validation_failed','title_unavailable','resource_inaccessible','day_invalid','id_content_conflict','dependency_rejected','dependency_cycle','context_limit_reached','successor_in_use',
    # Q130/Q324 and Q326: a correction refused by an existing record, and a command of the type before an accepted correction.
    'habit_type_locked','habit_type_changed')
S['OperationHash'] = {'type':'string','pattern':'^[0-9a-f]{64}$'}
S['IdentityConflict'] = obj({'kind':enum('operation','sequence'),'originalOperationId':ref('Id'),'originalOperationHash':ref('OperationHash')})
S['BusinessError'] = obj({'code':enum(*BUSINESS),'fields':arr(ref('FieldError'),50),'dependencyIds':arr(ref('Id'),4096,unique=True),'identityConflict':ref('IdentityConflict')},('identityConflict',))
S['Receipt'] = obj({'operationId':ref('Id'),'status':enum('accepted','reconciled'),'acceptedRevision':ref('Revision'),'operationHash':ref('OperationHash')},('operationHash',))
S['RejectedReceipt'] = obj({'operationId':ref('Id'),'status':{'const':'rejected'},'error':ref('BusinessError'),'operationHash':ref('OperationHash')},('operationHash',))
S['AcceptedResult'] = obj({'receipt':ref('Receipt'),'replayed':{'type':'boolean'},'projections':arr(ref('Entity'),32)})
S['RejectedResult'] = obj({'receipt':ref('RejectedReceipt'),'replayed':{'type':'boolean'}})
S['DeferredResult'] = obj({'operationId':ref('Id'),'status':{'const':'deferred'},'missingDependencyIds':arr(ref('Id'),4096,1,True)})
S['PushRequest'] = obj({'operations':arr(ref('Operation'),50,1)})
S['PushResponse'] = obj({'results':arr({'oneOf':[ref('AcceptedResult'),ref('RejectedResult'),ref('DeferredResult')]},50,1),'serverTime':ref('Instant')})
S['ChangeEnvelope'] = {'oneOf':[
    obj({'revision':ref('Revision'),'operationResults':arr(ref('Receipt'),50,1),'entities':arr(ref('Entity'),32)}),
    obj({'revision':ref('Revision'),'operationResults':arr(ref('Receipt'),0),'entities':arr(ref('StreakProtectionEntity'),32,1)}),
    obj({'revision':ref('Revision'),'operationResults':arr(ref('Receipt'),0),'entities':arr(ref('RewardEntity'),32,1)}),
    obj({'revision':ref('Revision'),'operationResults':arr(ref('Receipt'),0),'entities':arr(ref('AgendaEntity'),32,1)}),
]}
S['PullResponse'] = obj({'changes':arr(ref('ChangeEnvelope'),500),'nextCursor':ref('Opaque'),'hasMore':{'type':'boolean'},'highWaterRevision':ref('Revision'),'serverTime':ref('Instant'),'streakProtectionsThrough':ref('Day')},('streakProtectionsThrough',))
S['SnapshotManifest'] = obj({'snapshotId':ref('Id'),'highWaterRevision':ref('Revision'),'expiresAt':ref('Instant'),'entityCount':integer(),'firstPageCursor':ref('Opaque')})
S['SnapshotPage'] = obj({'snapshotId':ref('Id'),'highWaterRevision':ref('Revision'),'entities':arr(ref('Entity'),500),'nextPageCursor':nullable(ref('Opaque')),'complete':{'type':'boolean'},'pullCursor':nullable(ref('Opaque'))})
S['ReceiptsRequest'] = obj({'snapshotId':ref('Id'),'operationIds':arr(ref('Id'),50,1,True)})
S['ReceiptsResponse'] = obj({'snapshotId':ref('Id'),'highWaterRevision':ref('Revision'),'results':arr({'oneOf':[ref('Receipt'),ref('RejectedReceipt'),obj({'operationId':ref('Id'),'status':{'const':'notProcessedAtH'}})]},50,1)})
HTTP_CODES = ('invalid_request','invalid_credentials','email_unavailable','session_invalid','reset_invalid','rate_limited','unsupported_version','idempotency_key_conflict','payload_too_large','resync_required','snapshot_expired','temporarily_unavailable','resource_inaccessible','account_deleted')
S['ApiError'] = obj({'error':obj({'code':enum(*HTTP_CODES),'requestId':ref('Id'),'fields':arr(ref('FieldError'),50),'retryAfterSeconds':nullable(integer(1,300))})})
S['RegisterRequest'] = obj({'email':ref('Email'),'password':ref('Password'),'displayName':text(80),'deviceId':ref('Id')})
S['LoginRequest'] = obj({'email':ref('Email'),'password':ref('Password'),'deviceId':ref('Id')})
S['RefreshRequest'] = obj({'refreshToken':ref('Secret')})
S['RevokeRequest'] = obj({'revokeToken':ref('Secret')})
S['ResetRequest'] = obj({'email':ref('Email')})
S['ResetConfirmRequest'] = obj({'resetToken':ref('Secret'),'newPassword':ref('Password')})
S['SessionResponse'] = obj({'accountId':ref('Id'),'sessionId':ref('Id'),'accessToken':text(4096,32),'accessExpiresAt':ref('Instant'),'refreshToken':text(4096,32),'refreshExpiresAt':ref('Instant'),'revokeToken':text(4096,32),'profile':ref('AccountProfile')})
S['RefreshResponse'] = obj({k:v for k,v in S['SessionResponse']['properties'].items() if k != 'revokeToken'})
S['EmptyRequest'] = obj({})
# REQ-CTA-011 (Q169, G269): deletion needs the current password and the typed word; wrong password answers 403, never 401.
S['AccountDeletionRequest'] = obj({'password':ref('Password'),'confirmation':{'type':'string','const':'EXCLUIR'}})
# REQ-CTA-012 (Q168, G272): ritmo-export-v1, the account's entities without Agenda events, tombstones or sync records.
S['AccountExport'] = obj({'format':{'type':'string','const':'ritmo-export-v1'},'exportedAt':ref('Instant'),'accountId':ref('Id'),'email':ref('Email'),'profile':ref('AccountProfile'),'entities':arr(ref('Entity'),1000000)})
# REQ-AGD-001a (Q140): the consent address, and the completion by the app with the session that started it.
S['CalendarConnectionStart'] = obj({'authorizationUrl':{'type':'string','minLength':1,'maxLength':4096,'pattern':'^https?://'}})
S['CalendarConnectionCompletion'] = obj({'code':{'type':'string','minLength':1,'maxLength':512,'pattern':'^[!-~]+$'},'state':{'type':'string','minLength':1,'maxLength':1024,'pattern':'^[A-Za-z0-9_.-]+$'}})

def response(schema, description='Success'):
    return {'description':description, **({'content':{'application/json':{'schema':ref(schema)}}} if schema else {})}
def endpoint(operation_id, request, result, status='200', auth=True, errors=(), parameters=()):
    v={'operationId':operation_id,'security':[{'bearerAuth':[]}] if auth else [],'responses':{status:response(result)},'parameters':list(parameters)}
    if request: v['requestBody']={'required':True,'content':{'application/json':{'schema':ref(request)}}}
    for err in sorted(set(errors)|{400,413,429,503}|({401,426} if auth else set())):
        v['responses'][str(err)]=response('ApiError','Typed error; never include credentials or original payload.')
    return v
def param(name,loc,schema,required=True): return {'name':name,'in':loc,'required':required,'schema':schema}
paths={}
def add(path,method,*args,**kwargs): paths[path]={method:endpoint(*args,**kwargs)}
add('/auth/register','post','register','RegisterRequest','SessionResponse','201',False,(409,))
add('/auth/login','post','login','LoginRequest','SessionResponse',auth=False,errors=(401,))
add('/auth/refresh','post','refresh','RefreshRequest','RefreshResponse',auth=False,errors=(401,))
add('/auth/revoke','post','revoke','RevokeRequest',None,'204',False)
add('/auth/password-reset/request','post','requestReset','ResetRequest',None,'202',False)
add('/auth/password-reset/confirm','post','confirmReset','ResetConfirmRequest',None,'204',False,(401,))
add('/sync/push','post','push','PushRequest','PushResponse',errors=(409,),parameters=(param('Idempotency-Key','header',ref('Id')),))
add('/sync/pull','get','pull',None,'PullResponse',errors=(409,),parameters=(param('cursor','query',ref('Opaque'),False),))
add('/sync/snapshots','post','createSnapshot','EmptyRequest','SnapshotManifest','201')
add('/sync/snapshots/{snapshotId}','get','snapshotPage',None,'SnapshotPage',errors=(404,410),parameters=(param('snapshotId','path',ref('Id')),param('cursor','query',ref('Opaque'))))
add('/sync/receipts','post','receipts','ReceiptsRequest','ReceiptsResponse',errors=(404,410))
add('/agenda/google/connect','post','startCalendarConnection','EmptyRequest','CalendarConnectionStart')
add('/agenda/google/complete','post','completeCalendarConnection','CalendarConnectionCompletion',None,'204')
add('/agenda/google','delete','disconnectCalendar',None,None,'204')
add('/account/export','get','exportAccount',None,'AccountExport')
add('/account/delete','post','deleteAccount','AccountDeletionRequest',None,'204',errors=(403,))
for path,method in [('/sync/pull','get'),('/sync/snapshots','post'),('/sync/snapshots/{snapshotId}','get')]:
    paths[path][method]['parameters'].append(param('X-Ritmo-Streak-Protections','header',{'type':'string','const':'1'},False))
    # Spec/12: the client stores the Agenda kinds; without it the Agenda stream is withheld.
    paths[path][method]['parameters'].append(param('X-Ritmo-Agenda','header',{'type':'string','const':'1'},False))
for path,method in (('/sync/push','post'),('/sync/pull','get'),('/sync/snapshots','post'),('/sync/snapshots/{snapshotId}','get')):
    paths[path][method]['parameters'].append(param('X-Ritmo-Achievement-Rewards','header',{'type':'string','const':'1'},False))
for pathitem in paths.values():
    for op in pathitem.values():
        op['parameters'].append(param('X-Ritmo-Protocol','header',{'type':'string','const':'m1.1'}))
        op['parameters'].append(param('X-App-Version','header',{**text(64),'pattern':r'^(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})(?:-((?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$'}))
        op['responses'].setdefault('426',response('ApiError','Unsupported protocol/app version; preserve local data.'))
# REQ-AGD-001a: Google returns through the browser, without protocol headers or credentials; the signed state is checked.
paths['/agenda/google/callback']={'get':{'operationId':'calendarConsentCallback','security':[],'parameters':[
    param('code','query',{'type':'string','maxLength':512},False),param('state','query',{'type':'string','maxLength':1024}),
    param('error','query',{'type':'string','maxLength':200},False)],
    'responses':{'302':{'description':'Redirects to ritmo://agenda/connected with code and state, or with error=denied|failed.'},
    '400':response('ApiError','Invalid or expired state.'),'429':response('ApiError','Rate limited.'),'503':response('ApiError','Unavailable.')}}}
# REQ-AGD-004a (Q141): Google's push notification, without body or protocol headers; checked by channel token.
paths['/agenda/google/notifications']={'post': {'operationId': 'calendarChangeNotification', 'security': [], 'description': 'REQ-AGD-004a (Q141): Google push notification for a watched calendar, without body. Accepted only for a channel of this server whose X-Goog-Channel-Token matches the stored hash and whose resource matches; otherwise refused without effect.', 'parameters': [{'name': 'X-Goog-Channel-ID', 'in': 'header', 'required': False, 'schema': {'type': 'string', 'maxLength': 64}}, {'name': 'X-Goog-Channel-Token', 'in': 'header', 'required': False, 'schema': {'type': 'string', 'maxLength': 256}}, {'name': 'X-Goog-Resource-ID', 'in': 'header', 'required': False, 'schema': {'type': 'string', 'maxLength': 1024}}, {'name': 'X-Goog-Resource-State', 'in': 'header', 'required': False, 'schema': {'type': 'string', 'maxLength': 32}}], 'responses': {'204': {'description': 'Accepted; a change requests a refresh of the account.'}, '404': {'description': 'Unknown channel, wrong token or resource.', 'content': {'application/json': {'schema': {'$ref': '#/components/schemas/ApiError'}}}}, '429': {'description': 'Rate limited.', 'content': {'application/json': {'schema': {'$ref': '#/components/schemas/ApiError'}}}}, '503': {'description': 'Unavailable.', 'content': {'application/json': {'schema': {'$ref': '#/components/schemas/ApiError'}}}}}}}
API={'openapi':'3.1.1','info':{'title':'Ritmo — primeiro marco','version':'0.1.0','description':'Executable transport specification. No live server. Semantics and invariants: README.md.'},'servers':[{'url':'/api/v1'}],'paths':paths,'components':{'securitySchemes':{'bearerAuth':{'type':'http','scheme':'bearer','bearerFormat':'JWT'}},'schemas':S}}

ID=lambda n: f'01996300-0000-7000-8000-{n:012d}'
TIME='2026-09-25T13:00:00Z'
TC={'timezone':'America/Sao_Paulo','dayStartHour':4}
PROFILE={'accountId':ID(1),'displayName':'Pessoa de teste','timeContext':TC,'plan':'free','onboardedAt':TIME,'analyticsConsentAt':None,'revision':'1'}
HABIT={'habitId':ID(3),'title':'Caminhar','habitType':'binary','scheduleKind':'daily','startDayKey':'2026-09-25','creationTimeContext':TC,'iconKey':None,'colorToken':None,'sortOrder':0,'createdAt':TIME,'updatedAt':TIME,'deletedAt':None,'revision':'2'}
DAY={'habitDayId':ID(4),'habitId':ID(3),'dayKey':'2026-09-25','done':True,'knownUndoIds':[],'revision':'3'}
GRANT={'grantId':ID(5),'habitDayId':ID(4),'amount':10,'dayKey':'2026-09-25','module':'habits','budgetCost':10,'active':True,'revision':'3'}
DECISION={'habitDayId':ID(4),'outcome':'granted','grantId':ID(5),'revision':'3'}
BUDGET={'dayKey':'2026-09-25','module':'habits','consumed':10,'dueHabitCount':1,'limit':150,'revision':'3'}
RECEIPT={'operationId':ID(10),'status':'accepted','acceptedRevision':'3'}
ENTITIES=[{'kind':k,'value':v} for k,v in [('habitDay',DAY),('xpGrant',GRANT),('xpDecision',DECISION),('xpBudget',BUDGET),('xpTransition',{'operationId':ID(10),'grantId':ID(5),'kind':'grant','acceptedAt':TIME,'revision':'3'})]]
OP={'operationId':ID(10),'deviceId':ID(2),'clientSequence':3,'occurredAt':TIME,'dependsOn':[],'command':{'type':'habit.mark','habitId':ID(3),'dayKey':'2026-09-25','timeContext':TC,'observedUndoIds':[]}}
SESSION={'accountId':ID(1),'sessionId':ID(6),'accessToken':'fixture.access.token.not.a.credential','accessExpiresAt':'2026-09-25T13:15:00Z','refreshToken':'fixture_refresh_token_not_a_credential','refreshExpiresAt':'2026-10-25T13:00:00Z','revokeToken':'fixture_revoke_token_not_a_credential','profile':PROFILE}
EX=[]
def example(name,schema,value,valid=True): EX.append({'name':name,'schema':schema,'valid':valid,'value':copy.deepcopy(value)})
example('register','RegisterRequest',{'email':'person@example.test','password':'fixture-password','displayName':'Pessoa de teste','deviceId':ID(2)})
example('login','LoginRequest',{'email':'person@example.test','password':'fixture-password','deviceId':ID(2)})
example('refresh','RefreshRequest',{'refreshToken':SESSION['refreshToken']})
example('revoke','RevokeRequest',{'revokeToken':SESSION['revokeToken']})
example('reset-request','ResetRequest',{'email':'person@example.test'})
example('reset-confirm','ResetConfirmRequest',{'resetToken':'fixture_reset_token_not_a_credential','newPassword':'changed-fixture-password'})
example('session','SessionResponse',SESSION)
example('refreshed-session','RefreshResponse',{k:v for k,v in SESSION.items() if k != 'revokeToken'})
example('push','PushRequest',{'operations':[OP]})
example('patch-streak-preference','Operation',{**OP,'command':{'type':'profile.patch','patch':{'streaksEnabled':False}}})
example('reject-non-boolean-streak-preference','Operation',{**OP,'command':{'type':'profile.patch','patch':{'streaksEnabled':0}}},False)
example('profile-streaks-disabled','AccountProfile',{**PROFILE,'streaksEnabled':False})
for value in ('23:00',None):
    example(f'patch-streak-reminder-{value}','Operation',{**OP,'command':{'type':'profile.patch','patch':{'streakReminderTime':value}}})
example('reject-streak-reminder-incorrect-time','Operation',{**OP,'command':{'type':'profile.patch','patch':{'streakReminderTime':'24:00'}}},False)
example('patch-briefing-layout','Operation',{**OP,'command':{'type':'profile.patch','patch':{'briefingLayout':[{'card':'tasks.today','hidden':False},{'card':'agenda.today','hidden':True}]}}})
example('patch-briefing-layout-automatic','Operation',{**OP,'command':{'type':'profile.patch','patch':{'briefingLayout':None}}})
example('reject-empty-briefing-layout','Operation',{**OP,'command':{'type':'profile.patch','patch':{'briefingLayout':[]}}},False)
example('reject-briefing-card-without-module','Operation',{**OP,'command':{'type':'profile.patch','patch':{'briefingLayout':[{'card':'today','hidden':False}]}}},False)
for value in ('07:00',None):
    example(f'patch-briefing-time-{value}','Operation',{**OP,'command':{'type':'profile.patch','patch':{'briefingTime':value}}})
example('reject-briefing-time-with-seconds','Operation',{**OP,'command':{'type':'profile.patch','patch':{'briefingTime':'07:00:00'}}},False)
example('profile-briefing-preferences','AccountProfile',{**PROFILE,'briefingLayout':[{'card':'habits.today','hidden':False}],'briefingTime':'06:30'})
example('reject-empty-profile-patch','Operation',{**OP,'command':{'type':'profile.patch','patch':{}}},False)
example('mark-by-notification','Operation',{**OP,'command':{**OP['command'],'source':'notification'}})
example('reject-mark-source-outside-notification-slice','Operation',{**OP,'command':{**OP['command'],'source':'assistant_voice'}},False)
example('ack','PushResponse',{'results':[{'receipt':RECEIPT,'replayed':False,'projections':ENTITIES}],'serverTime':TIME})
example('retry','PushResponse',{'results':[{'receipt':RECEIPT,'replayed':True,'projections':ENTITIES}],'serverTime':TIME})
for code in ('title_unavailable','dependency_rejected','id_content_conflict','successor_in_use','habit_type_locked','habit_type_changed'):
    example(code,'PushResponse',{'results':[{'receipt':{'operationId':ID(10),'status':'rejected','error':{'code':code,'fields':[],'dependencyIds':[ID(9)] if code=='dependency_rejected' else []}},'replayed':False}],'serverTime':TIME})
example('deferred','PushResponse',{'results':[{'operationId':ID(10),'status':'deferred','missingDependencyIds':[ID(9)]}],'serverTime':TIME})
example('pull','PullResponse',{'changes':[{'revision':'3','operationResults':[RECEIPT],'entities':ENTITIES}],'nextCursor':'fixture_cursor_after_3','hasMore':False,'highWaterRevision':'3','serverTime':TIME})
example('pull-server-protection','PullResponse',{'changes':[{'revision':'3','operationResults':[],'entities':[{'kind':'streakProtection',
    'value':{'protectionId':ID(60),'dayKey':'2026-09-24','releasedAt':None,'revision':'3'}}]}],
    'nextCursor':'fixture_cursor_after_3','hasMore':False,'highWaterRevision':'3','serverTime':TIME,'streakProtectionsThrough':'2026-09-24'})
example('reject-client-entities-without-receipt','ChangeEnvelope',{'revision':'3','operationResults':[],'entities':ENTITIES},False)
example('snapshot-request','EmptyRequest',{})
example('snapshot-manifest','SnapshotManifest',{'snapshotId':ID(20),'highWaterRevision':'3','expiresAt':'2026-09-25T13:15:00Z','entityCount':7,'firstPageCursor':'fixture_snapshot_page_0'})
example('snapshot-page','SnapshotPage',{'snapshotId':ID(20),'highWaterRevision':'3','entities':[{'kind':'profile','value':PROFILE},{'kind':'habit','value':HABIT}]+ENTITIES,'nextPageCursor':None,'complete':True,'pullCursor':'fixture_cursor_after_3'})
example('receipts-request','ReceiptsRequest',{'snapshotId':ID(20),'operationIds':[ID(10),ID(11)]})
example('receipts-response','ReceiptsResponse',{'snapshotId':ID(20),'highWaterRevision':'3','results':[RECEIPT,{'operationId':ID(11),'status':'notProcessedAtH'}]})
for code in HTTP_CODES:
    example(code,'ApiError',{'error':{'code':code,'requestId':ID(30),'fields':[],'retryAfterSeconds':2 if code in ('rate_limited','temporarily_unavailable') else None}})
for name,command in [('delete',{'type':'habit.delete','habitId':ID(3)}),('create',{'type':'habit.create','habitId':ID(3),'title':'Caminhar','habitType':'binary','scheduleKind':'daily','startDayKey':'2026-09-25','timeContext':TC,'iconKey':None,'colorToken':None,'sortOrder':0}),('patch',{'type':'habit.patchMetadata','habitId':ID(3),'patch':{'title':'Caminhada'}}),('unmark',{'type':'habit.unmark','habitId':ID(3),'dayKey':'2026-09-25','timeContext':TC}),('onboarding',{'type':'profile.setOnboarding','timeContext':TC,'completed':True,'analyticsConsent':False})]:
    op=copy.deepcopy(OP); op['command']=command; example(name,'Operation',op)
    if name=='create': example('create-with-reminders','Operation',{**op,'command':{**command,'reminderTimes':['07:30','21:00']}})
example('clear-reminders','MetadataPatch',{'reminderTimes':[]})
example('habit-with-reminders','Habit',{**HABIT,'reminderTimes':['07:30','21:00']})
example('reject-invalid-reminder-projection','Habit',{**HABIT,'reminderTimes':['24:00']},False)
example('reject-too-many-reminders-in-projection','Habit',{**HABIT,'reminderTimes':['00:00','07:30','16:15','23:59']},False)
bad=copy.deepcopy(OP); bad['userId']=ID(99); example('reject-client-owner','Operation',bad,False)
bad=copy.deepcopy(OP); bad['command']['totalXp']=100; example('reject-client-xp','Operation',bad,False)
bad=copy.deepcopy(OP); bad['command']['dayKey']='2026-02-30'; example('reject-invalid-date','Operation',bad,False)
example('reject-numeric-revision','Revision',9007199254740993,False)
example('reject-empty-patch','MetadataPatch',{},False)
example('reject-empty-batch','PushRequest',{'operations':[]},False)
example('reject-large-batch','PushRequest',{'operations':[OP]*51},False)
bad=copy.deepcopy(OP); bad['command']['type']='xp.setTotal'; example('reject-unknown-command','Operation',bad,False)
example('reject-unknown-result','PushResponse',{'results':[{'status':'success'}],'serverTime':TIME},False)
TASK={'taskId':ID(40),'title':'Pagar conta','notes':None,'status':'todo','priority':'high','dueDate':'2026-09-26','dueAt':None,'parentId':None,'seriesId':None,'seriesPosition':None,
    'generatedUntouched':False,'reminderEnabled':True,'tagIds':[ID(41)],'completedAt':None,'sortOrder':0,'createdAt':TIME,'updatedAt':TIME,'deletedAt':None,'revision':'4'}
TAG={'tagId':ID(41),'name':'Casa','colorToken':None,'createdAt':TIME,'updatedAt':TIME,'deletedAt':None,'revision':'4'}
TASK_CREATE={'type':'task.create','taskId':ID(40),'title':'Pagar conta','notes':None,'priority':'high','dueDate':'2026-09-26','dueAt':None,'parentId':None,'tagIds':[ID(41)],'reminderEnabled':True,'sortOrder':0,'createdAt':TIME}
TASK_COMPLETE={'type':'task.complete','taskId':ID(40),'completedAt':TIME,'dayKey':'2026-09-25','timeContext':TC}
for name,command in [('task-create',TASK_CREATE),('task-create-timed',{**TASK_CREATE,'dueDate':None,'dueAt':'2026-09-26T12:00:00Z'}),
        ('task-create-subtask',{**TASK_CREATE,'taskId':ID(42),'dueDate':None,'parentId':ID(40),'tagIds':[]}),
        ('task-create-title-500',{**TASK_CREATE,'title':'\U0001F600'*500}),
        ('task-patch',{'type':'task.patch','taskId':ID(40),'patch':{'title':'Pagar a conta','tagIds':[]}}),
        ('task-patch-deadline',{'type':'task.patch','taskId':ID(40),'patch':{'dueDate':None,'dueAt':'2026-09-27T12:00:00Z'}}),
        ('task-patch-status',{'type':'task.patch','taskId':ID(40),'patch':{'status':'doing'}}),
        ('task-complete',TASK_COMPLETE),
        ('task-create-series',{**TASK_CREATE,'series':{'seriesId':ID(43),'rrule':'FREQ=WEEKLY;BYDAY=MO,TH;COUNT=10','anchorDate':'2026-09-26'}}),
        ('task-complete-successor',{**TASK_COMPLETE,'successorTaskId':ID(47),'successorSubtaskIds':[ID(48)]}),
        ('task-cancel-occurrence',{'type':'task.patch','taskId':ID(40),'patch':{'status':'canceled'},'timeContext':TC,'successorTaskId':ID(47),'successorSubtaskIds':[]}),
        ('task-skip-occurrence',{'type':'task.skipOccurrence','taskId':ID(40),'timeContext':TC,'successorTaskId':ID(47),'successorSubtaskIds':[]}),
        ('task-skip-last-occurrence',{'type':'task.skipOccurrence','taskId':ID(40),'timeContext':TC,'successorTaskId':None,'successorSubtaskIds':[]}),
        ('series-split',{'type':'series.split','taskId':ID(40),'seriesId':ID(49),'rrule':'FREQ=DAILY;INTERVAL=2;COUNT=3','anchorDate':'2026-09-26'}),
        ('series-end',{'type':'series.end','seriesId':ID(43)}),
        ('task-uncomplete',{'type':'task.uncomplete','taskId':ID(40)}),('task-delete',{'type':'task.delete','taskId':ID(40)}),
        ('tag-create',{'type':'tag.create','tagId':ID(41),'name':'Casa','colorToken':None}),
        ('tag-patch',{'type':'tag.patch','tagId':ID(41),'patch':{'colorToken':'accent'}}),('tag-delete',{'type':'tag.delete','tagId':ID(41)})]:
    op=copy.deepcopy(OP); op['command']=command; example(name,'Operation',op)
for name,command in [('reject-task-both-deadlines',{**TASK_CREATE,'dueAt':'2026-09-26T12:00:00Z'}),('reject-task-title-501',{**TASK_CREATE,'title':'a'*501}),
        ('reject-task-unknown-field',{**TASK_CREATE,'xp':12}),('reject-task-empty-title',{**TASK_CREATE,'title':''}),
        ('reject-task-notes-5001',{**TASK_CREATE,'notes':'n'*5001}),('reject-task-21-tags',{**TASK_CREATE,'tagIds':[ID(100+i) for i in range(21)]}),
        ('reject-task-missing-created-at',{k:v for k,v in TASK_CREATE.items() if k!='createdAt'}),
        ('reject-task-patch-empty',{'type':'task.patch','taskId':ID(40),'patch':{}}),
        ('reject-task-patch-half-deadline',{'type':'task.patch','taskId':ID(40),'patch':{'dueDate':'2026-09-27'}}),
        ('reject-task-patch-both-deadlines',{'type':'task.patch','taskId':ID(40),'patch':{'dueDate':'2026-09-27','dueAt':'2026-09-27T12:00:00Z'}}),
        ('reject-task-patch-done',{'type':'task.patch','taskId':ID(40),'patch':{'status':'done'}}),
        ('reject-task-patch-unknown-field',{'type':'task.patch','taskId':ID(40),'patch':{'generatedUntouched':True}}),
        ('reject-task-complete-without-day',{'type':'task.complete','taskId':ID(40),'completedAt':TIME,'timeContext':TC}),
        ('reject-task-uncomplete-unknown-field',{'type':'task.uncomplete','taskId':ID(40),'dayKey':'2026-09-25'}),
        ('reject-task-delete-unknown-field',{'type':'task.delete','taskId':ID(40),'cascade':False}),
        ('reject-tag-name-41',{'type':'tag.create','tagId':ID(41),'name':'t'*41,'colorToken':None}),
        ('reject-tag-empty-name',{'type':'tag.create','tagId':ID(41),'name':'','colorToken':None}),
        ('reject-tag-patch-empty',{'type':'tag.patch','tagId':ID(41),'patch':{}}),
        ('reject-tag-delete-unknown-field',{'type':'tag.delete','tagId':ID(41),'tasks':[]}),
        ('reject-task-series-without-anchor',{**TASK_CREATE,'series':{'seriesId':ID(43),'rrule':'FREQ=DAILY'}}),
        ('reject-task-series-lowercase-rule',{**TASK_CREATE,'series':{'seriesId':ID(43),'rrule':'freq=daily','anchorDate':'2026-09-26'}}),
        ('reject-task-complete-51-subtask-ids',{**TASK_COMPLETE,'successorTaskId':ID(47),'successorSubtaskIds':[ID(200+i) for i in range(51)]}),
        ('reject-task-skip-without-successor-fields',{'type':'task.skipOccurrence','taskId':ID(40),'timeContext':TC}),
        ('reject-series-split-without-rule',{'type':'series.split','taskId':ID(40),'seriesId':ID(43),'anchorDate':'2026-09-26'}),
        ('reject-series-end-unknown-field',{'type':'series.end','seriesId':ID(43),'deleteOpen':True})]:
    op=copy.deepcopy(OP); op['command']=command; example(name,'Operation',op,False)
TASK_GRANT={'grantId':ID(44),'sourceType':'task_completion','sourceId':ID(40),'amount':12,'dayKey':'2026-09-25','module':'tasks','budgetCost':24,'active':True,'revision':'5'}
TASK_ENTITIES=[{'kind':'task','value':{**TASK,'status':'done','completedAt':TIME,'revision':'5'}},{'kind':'tag','value':{**TAG,'revision':'5'}},
    {'kind':'xpGrant','value':TASK_GRANT},{'kind':'xpGrant','value':{**GRANT,'sourceType':'habit_log','sourceId':ID(4),'revision':'5'}},
    {'kind':'xpDecision','value':{'sourceType':'task_completion','sourceId':ID(40),'outcome':'granted','grantId':ID(44),'revision':'5'}},
    {'kind':'xpDecision','value':{**DECISION,'sourceType':'habit_log','sourceId':ID(4),'revision':'5'}},
    {'kind':'xpBudget','value':{'dayKey':'2026-09-25','module':'tasks','consumed':24,'dueHabitCount':0,'limit':150,'revision':'5'}},
    {'kind':'tombstone','value':{'entityKind':'task','entityId':ID(45),'deletedAt':TIME,'revision':'5'}},
    {'kind':'tombstone','value':{'entityKind':'tag','entityId':ID(46),'deletedAt':TIME,'revision':'5'}}]
example('pull-tasks','PullResponse',{'changes':[{'revision':'5','operationResults':[{**RECEIPT,'acceptedRevision':'5'}],'entities':TASK_ENTITIES}],'nextCursor':'fixture_cursor_after_5','hasMore':False,'highWaterRevision':'5','serverTime':TIME})
SERIES={'seriesId':ID(43),'rrule':'FREQ=WEEKLY;BYDAY=MO,TH;COUNT=10','anchorDate':'2026-09-26','untilDate':None,'count':10,'endedAt':None,
    'templateTitle':'Pagar conta','templateNotes':None,'templatePriority':'high','templateTagIds':[ID(41)],'templateDueTime':'09:30',
    'templateSubtasks':['Separar boleto'],'createdAt':TIME,'updatedAt':TIME,'deletedAt':None,'revision':'5'}
example('task-series-entity','TaskSeries',SERIES)
example('task-series-entity-split','TaskSeries',{**SERIES,'endedAt':TIME,'endReason':'split'})
example('reject-task-series-entity-end-reason','TaskSeries',{**SERIES,'endedAt':TIME,'endReason':'deleted'},False)
example('reject-task-series-entity-seconds','TaskSeries',{**SERIES,'templateDueTime':'09:30:00'},False)
example('reject-task-series-entity-51-subtasks','TaskSeries',{**SERIES,'templateSubtasks':['s']*51},False)
example('pull-task-series','PullResponse',{'changes':[{'revision':'5','operationResults':[{**RECEIPT,'status':'reconciled','acceptedRevision':'5'}],
    'entities':[{'kind':'taskSeries','value':SERIES},{'kind':'task','value':{**TASK,'seriesId':ID(43),'seriesPosition':2,'generatedUntouched':True,'revision':'5'}}]}],
    'nextCursor':'fixture_cursor_after_5','hasMore':False,'highWaterRevision':'5','serverTime':TIME})
example('task-entity','Task',TASK)
example('completed-task-logical-day','Task',{**TASK,'status':'done','completedAt':TIME,'completionDayKey':'2026-09-25'})
example('reject-task-completion-day-as-instant','Task',{**TASK,'status':'done','completedAt':TIME,'completionDayKey':TIME},False)
# Issue 08 / Q195: the undo of a completion withdraws the untouched successor (no tombstone); redo restores it.
example('pull-task-withdrawn','PullResponse',{'changes':[{'revision':'6','operationResults':[{**RECEIPT,'acceptedRevision':'6'}],
    'entities':[{'kind':'task','value':{**TASK,'seriesId':ID(43),'seriesPosition':2,'generatedUntouched':True,'withdrawnAt':TIME,'revision':'6'}}]}],
    'nextCursor':'fixture_cursor_after_6','hasMore':False,'highWaterRevision':'6','serverTime':TIME})
example('reject-task-entity-withdrawn-date','Task',{**TASK,'withdrawnAt':'2026-09-26'},False)
example('reject-task-entity-both-deadlines','Task',{**TASK,'dueAt':'2026-09-26T12:00:00Z'},False)
example('task-grant-anchor','XpGrant',{**TASK_GRANT,'anchorAt':TIME})
example('reject-task-grant-anchor-date','XpGrant',{**TASK_GRANT,'anchorAt':'2026-09-25'},False)
example('reject-task-grant-habit-amount','XpGrant',{**TASK_GRANT,'amount':10,'budgetCost':10},False)
example('reject-task-grant-habit-module','XpGrant',{**TASK_GRANT,'module':'habits'},False)
example('reject-budget-achievements','XpBudget',{'dayKey':'2026-09-25','module':'achievements','consumed':0,'dueHabitCount':0,'limit':150,'revision':'5'},False)
example('reject-tombstone-series','Tombstone',{'entityKind':'taskSeries','entityId':ID(45),'deletedAt':TIME,'revision':'5'},False)
example('tombstone-series-occurrence','Tombstone',{'entityKind':'task','entityId':ID(45),'deletedAt':TIME,'revision':'5','seriesId':ID(43),'seriesPosition':2})
example('reject-tombstone-series-without-position','Tombstone',{'entityKind':'task','entityId':ID(45),'deletedAt':TIME,'revision':'5','seriesId':ID(43)},False)
QUANTITATIVE_HABIT = {'type':'habit.create','habitId':ID(3),'title':'Beber','habitType':'quantitative',
    'scheduleKind':'daily','startDayKey':'2026-09-25','timeContext':TC,'iconKey':None,'colorToken':None,'sortOrder':0}
example('reject-quantitative-habit-without-target-and-unit','CreateHabitCommand',QUANTITATIVE_HABIT,False)
example('create-quantitative-habit','Command',{**QUANTITATIVE_HABIT,'targetAmount':'2.000','unit':'L'})
WEEKDAY_HABIT = {**QUANTITATIVE_HABIT,'title':'Caminhar','habitType':'binary','scheduleKind':'weekdays','weekdays':[1,3,5]}
example('create-fixed-weekday-habit','Command',WEEKDAY_HABIT)
example('reject-empty-fixed-weekdays','Command',{**WEEKDAY_HABIT,'weekdays':[]},False)
example('reject-repeated-fixed-weekdays','Command',{**WEEKDAY_HABIT,'weekdays':[1,1]},False)
example('reject-out-of-range-fixed-weekdays','Command',{**WEEKDAY_HABIT,'weekdays':[0,8]},False)
example('propose-habit-schedule','Command',{'type':'habit.proposeRule','habitId':ID(3),'schedule':{'scheduleKind':'weekdays','weekdays':[2,4]}})
example('fixed-weekday-rule','HabitRule',{'habitId':ID(3),'habitRuleId':ID(24),'scheduleKind':'weekdays','weekdays':[1,3,5],
    'targetAmount':None,'effectiveDayKey':'2026-09-25','proposedAt':TIME,'acceptedAt':TIME,'revision':'5'})
# Issue 04 / Q277–Q278: only the dated rule carries the recurrence details in canonical projections.
INTERVAL_CREATE = {**QUANTITATIVE_HABIT,'title':'Caminhar','habitType':'binary','scheduleKind':'interval'}
INTERVAL_PROPOSAL = {'type':'habit.proposeRule','habitId':ID(3),'schedule':{'scheduleKind':'interval','intervalDays':365}}
example('create-interval-habit-minimum','Command',{**INTERVAL_CREATE,'intervalDays':2})
example('propose-interval-habit-maximum','Command',INTERVAL_PROPOSAL)
example('reject-interval-habit-without-days','Command',INTERVAL_CREATE,False)
example('reject-interval-habit-one-day','Command',{**INTERVAL_CREATE,'intervalDays':1},False)
example('reject-interval-habit-fractional','Command',{**INTERVAL_CREATE,'intervalDays':2.5},False)
example('reject-interval-habit-with-weekdays','Command',{**INTERVAL_CREATE,'intervalDays':3,'weekdays':[1]},False)
example('reject-quantitative-interval-habit','Command',{**INTERVAL_CREATE,'habitType':'quantitative','intervalDays':3,'unit':'L','targetAmount':'2.000'},False)
example('reject-interval-proposal-over-maximum','Command',{**INTERVAL_PROPOSAL,'schedule':{'scheduleKind':'interval','intervalDays':366}},False)
example('reject-interval-proposal-string-days','Command',{**INTERVAL_PROPOSAL,'schedule':{'scheduleKind':'interval','intervalDays':'3'}},False)
INTERVAL_RULE = {'habitId':ID(3),'habitRuleId':ID(24),'scheduleKind':'interval','intervalDays':3,'targetAmount':None,
    'effectiveDayKey':'2026-09-25','proposedAt':TIME,'acceptedAt':TIME,'revision':'5'}
example('reject-interval-rule-without-anchor','HabitRule',{k:v for k,v in INTERVAL_RULE.items() if k!='effectiveDayKey'},False)
INTERVAL_ENTITIES = [{'kind':'habit','value':{**HABIT,'scheduleKind':'interval','revision':'5'}},
    {'kind':'habitRule','value':INTERVAL_RULE}]
INTERVAL_RECEIPT = {**RECEIPT,'acceptedRevision':'5'}
example('push-interval-habit','PushResponse',{'results':[{'receipt':INTERVAL_RECEIPT,'replayed':False,
    'projections':INTERVAL_ENTITIES}],'serverTime':TIME})
example('pull-interval-habit','PullResponse',{'changes':[{'revision':'5','operationResults':[INTERVAL_RECEIPT],
    'entities':INTERVAL_ENTITIES}],'nextCursor':'fixture_cursor_after_5','hasMore':False,'highWaterRevision':'5','serverTime':TIME})
example('snapshot-interval-habit','SnapshotPage',{'snapshotId':ID(20),'highWaterRevision':'5','entities':INTERVAL_ENTITIES,
    'nextPageCursor':None,'complete':True,'pullCursor':'fixture_cursor_after_5'})
# Issue 05 / Q286: N times per logical week (Monday to Sunday), 1 to 6; seven times stays daily.
WEEKLY_CREATE = {**QUANTITATIVE_HABIT,'title':'Nadar','habitType':'binary','scheduleKind':'times_per_week'}
WEEKLY_PROPOSAL = {'type':'habit.proposeRule','habitId':ID(3),'schedule':{'scheduleKind':'times_per_week','timesPerWeek':6}}
example('create-weekly-habit-minimum','Command',{**WEEKLY_CREATE,'timesPerWeek':1})
example('propose-weekly-habit-maximum','Command',WEEKLY_PROPOSAL)
example('reject-weekly-habit-without-quota','Command',WEEKLY_CREATE,False)
example('reject-weekly-habit-zero','Command',{**WEEKLY_CREATE,'timesPerWeek':0},False)
example('reject-weekly-habit-seven','Command',{**WEEKLY_CREATE,'timesPerWeek':7},False)
example('reject-weekly-habit-fractional','Command',{**WEEKLY_CREATE,'timesPerWeek':2.5},False)
example('reject-weekly-habit-with-interval','Command',{**WEEKLY_CREATE,'timesPerWeek':3,'intervalDays':3},False)
example('reject-quantitative-weekly-habit','Command',{**WEEKLY_CREATE,'habitType':'quantitative','timesPerWeek':3,'unit':'L','targetAmount':'2.000'},False)
example('reject-weekly-proposal-string-quota','Command',{**WEEKLY_PROPOSAL,'schedule':{'scheduleKind':'times_per_week','timesPerWeek':'3'}},False)
WEEKLY_RULE = {'habitId':ID(3),'habitRuleId':ID(24),'scheduleKind':'times_per_week','timesPerWeek':3,'targetAmount':None,
    'effectiveDayKey':'2026-09-28','proposedAt':TIME,'acceptedAt':TIME,'revision':'5'}
example('reject-weekly-rule-with-target','HabitRule',{**WEEKLY_RULE,'targetAmount':'2.000'},False)
WEEKLY_ENTITIES = [{'kind':'habit','value':{**HABIT,'scheduleKind':'times_per_week','revision':'5'}},
    {'kind':'habitRule','value':WEEKLY_RULE}]
example('push-weekly-habit','PushResponse',{'results':[{'receipt':INTERVAL_RECEIPT,'replayed':False,
    'projections':WEEKLY_ENTITIES}],'serverTime':TIME})
example('pull-weekly-habit','PullResponse',{'changes':[{'revision':'5','operationResults':[INTERVAL_RECEIPT],
    'entities':WEEKLY_ENTITIES}],'nextCursor':'fixture_cursor_after_5','hasMore':False,'highWaterRevision':'5','serverTime':TIME})
example('snapshot-weekly-habit','SnapshotPage',{'snapshotId':ID(20),'highWaterRevision':'5','entities':WEEKLY_ENTITIES,
    'nextPageCursor':None,'complete':True,'pullCursor':'fixture_cursor_after_5'})
# Issue 06 / Q135 / Q295: records travel with the reward stream and in the snapshot.
HABIT_STREAK = {'habitId':ID(3),'longestStreak':12,'revision':'7'}
example('pull-habit-streak-record','PullResponse',{'changes':[{'revision':'7','operationResults':[],'entities':[{'kind':'habitStreak','value':HABIT_STREAK}]}],
    'nextCursor':'fixture_cursor_after_7','hasMore':False,'highWaterRevision':'7','serverTime':TIME})
example('snapshot-habit-streak-record','SnapshotPage',{'snapshotId':ID(20),'highWaterRevision':'7','entities':[{'kind':'habitStreak','value':HABIT_STREAK}],
    'nextPageCursor':None,'complete':True,'pullCursor':'fixture_cursor_after_7'})
example('reject-negative-habit-streak','HabitStreak',{**HABIT_STREAK,'longestStreak':-1},False)
example('reject-habit-streak-with-unit','HabitStreak',{**HABIT_STREAK,'unit':'weeks'},False)
# Issue 07 / Q134 / Q298 / Q301: archive and reactivation through the metadata patch.
example('archive-habit','Command',{'type':'habit.patchMetadata','habitId':ID(3),'patch':{'archivedAt':TIME}})
example('reactivate-habit-with-new-title','Command',{'type':'habit.patchMetadata','habitId':ID(3),'patch':{'archivedAt':None,'title':'Caminhar de manhã'}})
example('reject-archive-with-day','Command',{'type':'habit.patchMetadata','habitId':ID(3),'patch':{'archivedAt':'2026-09-25'}},False)
example('archived-habit','Habit',{**HABIT,'archivedAt':TIME})
example('reactivated-habit','Habit',{**HABIT,'seriesStartDayKey':'2026-09-28'})
example('reject-archived-habit-null-instant','Habit',{**HABIT,'archivedAt':None},False)
ADD_CONTRIBUTION = {'type':'habit.addContribution','habitId':ID(3),'contributionId':ID(23),'dayKey':'2026-09-25','timeContext':TC}
example('add-quantitative-contribution','Command',{**ADD_CONTRIBUTION,'amount':'0.500'})
example('reject-zero-contribution','Command',{**ADD_CONTRIBUTION,'amount':'0.000'},False)
example('reject-contribution-with-extra-precision','Command',{**ADD_CONTRIBUTION,'amount':'0.1234'},False)
example('revert-quantitative-contribution','Command',{**ADD_CONTRIBUTION,'type':'habit.revertContribution'})
PROPOSE_TARGET = {'type':'habit.proposeRule','habitId':ID(3),'targetAmount':'2.000'}
example('propose-quantitative-target','Command',PROPOSE_TARGET)
example('reject-client-chosen-target-date','Command',{**PROPOSE_TARGET,'effectiveDayKey':'2026-09-25'},False)
# REQ-HAB-012 / Q133 / Q310: negative habit, always daily, with two exclusive explicit records.
NEGATIVE_CREATE = {**QUANTITATIVE_HABIT,'title':'Fumar','habitType':'negative'}
example('create-negative-habit','Command',NEGATIVE_CREATE)
example('reject-negative-fixed-weekdays','Command',{**NEGATIVE_CREATE,'scheduleKind':'weekdays','weekdays':[1,3]},False)
example('reject-negative-with-target','Command',{**NEGATIVE_CREATE,'unit':'cigarro','targetAmount':'1.000'},False)
RECORD_NEGATIVE = {'type':'habit.recordNegative','habitId':ID(3),'dayKey':'2026-09-25','timeContext':TC}
example('record-negative-resisted','Command',{**RECORD_NEGATIVE,'status':'resisted'})
example('record-negative-relapse','Command',{**RECORD_NEGATIVE,'status':'relapse'})
example('reject-negative-without-status','Command',RECORD_NEGATIVE,False)
example('reject-negative-unknown-status','Command',{**RECORD_NEGATIVE,'status':'done'},False)
NEGATIVE_HABIT = {**HABIT,'title':'Fumar','habitType':'negative','revision':'5'}
NEGATIVE_ENTITIES = [{'kind':'habit','value':NEGATIVE_HABIT},{'kind':'habitDay','value':{**DAY,'done':False,'status':'relapse','revision':'5'}}]
example('push-negative-habit','PushResponse',{'results':[{'receipt':INTERVAL_RECEIPT,'replayed':False,
    'projections':NEGATIVE_ENTITIES}],'serverTime':TIME})
example('pull-negative-habit','PullResponse',{'changes':[{'revision':'5','operationResults':[INTERVAL_RECEIPT],
    'entities':NEGATIVE_ENTITIES}],'nextCursor':'fixture_cursor_after_5','hasMore':False,'highWaterRevision':'5','serverTime':TIME})
example('snapshot-negative-habit','SnapshotPage',{'snapshotId':ID(20),'highWaterRevision':'5','entities':NEGATIVE_ENTITIES,
    'nextPageCursor':None,'complete':True,'pullCursor':'fixture_cursor_after_5'})
example('reactivated-negative-habit','Habit',{**NEGATIVE_HABIT,'seriesStartDayKey':'2026-09-28','previousArchivedAt':TIME})
example('reject-negative-habit-weekly','Habit',{**NEGATIVE_HABIT,'scheduleKind':'times_per_week'},False)
example('reactivated-binary-habit','Habit',{**HABIT,'seriesStartDayKey':'2026-09-28','previousArchivedAt':TIME})
# REQ-HAB-007 / Q323-Q326: type and unit corrected before the first record.
CORRECTION = {'type':'habit.correctType','habitId':ID(3),'timeContext':TC,'scheduleKind':'daily'}
example('correct-type-to-negative','Command',{**CORRECTION,'habitType':'negative'})
example('correct-type-to-quantitative','Command',{**CORRECTION,'habitType':'quantitative','unit':'L','targetAmount':'2.000'})
example('correct-type-to-weekly-binary','Command',{**CORRECTION,'habitType':'binary','scheduleKind':'times_per_week','timesPerWeek':3})
example('reject-correct-type-without-unit','Command',{**CORRECTION,'habitType':'quantitative','targetAmount':'2.000'},False)
example('reject-correct-type-negative-weekdays','Command',{**CORRECTION,'habitType':'negative','scheduleKind':'weekdays','weekdays':[1]},False)
example('reject-correct-type-without-time-context','Command',{k:v for k,v in {**CORRECTION,'habitType':'negative'}.items() if k!='timeContext'},False)
example('reject-correct-type-with-title','Command',{**CORRECTION,'habitType':'negative','title':'Fumar'},False)
example('corrected-negative-habit','Habit',{**NEGATIVE_HABIT,'seriesStartDayKey':'2026-09-28','typeStartDayKey':'2026-09-28','typeRevision':'5'})
REWARD_GRANT={'grantId':ID(61),'sourceType':'achievement','sourceId':ID(62),'amount':30,'dayKey':'2026-09-25',
    'module':'achievements','budgetCost':0,'active':True,'revision':'7'}
example('server-achievement-and-award','PullResponse',{'changes':[{'revision':'7','operationResults':[],'entities':[
    {'kind':'achievement','value':{'achievementId':ID(62),'code':'perfect_day','dayKey':'2026-09-25','unlockedAt':TIME,'revision':'7'}},
    {'kind':'xpGrant','value':REWARD_GRANT}]}],'nextCursor':'fixture_cursor_after_7','hasMore':False,'highWaterRevision':'7','serverTime':TIME})
example('reject-budgeted-reward','XpGrant',{**REWARD_GRANT,'budgetCost':30},False)
example('reject-reversed-reward','XpGrant',{**REWARD_GRANT,'active':False},False)
MILESTONE_GRANT={**REWARD_GRANT,'sourceType':'streak_milestone','sourceId':'a9a281df-ec79-332d-99bb-98b8b9f4da91','amount':50}
example('milestone-grant','XpGrant',MILESTONE_GRANT)
example('reject-milestone-with-unknown-prize','XpGrant',{**MILESTONE_GRANT,'amount':30},False)
# Legacy examples deliberately omit the optional proof; current API fixtures include it.
PROOF='672c1f30d1f6b4e70bd791cfb00e90a2a75aa80205fcaaf895794e376db15629'
example('receipt-with-proof','Receipt',{**RECEIPT,'operationHash':PROOF})
for kind in ('operation','sequence'):
    conflict={'operationId':ID(10),'operationHash':PROOF,'status':'rejected','error':{'code':'id_content_conflict','fields':[],'dependencyIds':[],
        'identityConflict':{'kind':kind,'originalOperationId':ID(11) if kind=='sequence' else ID(10),'originalOperationHash':'0'*64}}}
    example('identity-'+kind,'RejectedReceipt',conflict)
bad={**RECEIPT,'operationHash':'Z'*64};example('reject-invalid-operation-hash','Receipt',bad,False)
bad={**RECEIPT,'operationHash':'a'*63};example('reject-short-operation-hash','Receipt',bad,False)
bad=copy.deepcopy(conflict);bad['error']['identityConflict']['kind']='entity';example('reject-unknown-identity-kind','RejectedReceipt',bad,False)
bad=copy.deepcopy(conflict);del bad['error']['identityConflict']['originalOperationHash'];example('reject-incomplete-identity-proof','RejectedReceipt',bad,False)
# Spec/12 (Q181): the Google connection travels in its own opt-in stream (X-Ritmo-Agenda), never with a secret.
CALENDAR_ACCOUNT={'calendarAccountId':ID(70),'provider':'google','status':'active','email':'pessoa@example.test',
    'scopes':['https://www.googleapis.com/auth/calendar.readonly'],'deletedAt':None,'revision':'8'}
example('pull-calendar-account','PullResponse',{'changes':[{'revision':'8','operationResults':[],'entities':[{'kind':'calendarAccount','value':CALENDAR_ACCOUNT}]}],
    'nextCursor':'fixture_cursor_after_8','hasMore':False,'highWaterRevision':'8','serverTime':TIME})
example('pull-calendar-disconnected','PullResponse',{'changes':[{'revision':'9','operationResults':[],'entities':[{'kind':'calendarAccount','value':{**CALENDAR_ACCOUNT,'deletedAt':TIME,'revision':'9'}}]}],
    'nextCursor':'fixture_cursor_after_9','hasMore':False,'highWaterRevision':'9','serverTime':TIME})
example('snapshot-calendar-account','SnapshotPage',{'snapshotId':ID(20),'highWaterRevision':'8','entities':[{'kind':'calendarAccount','value':CALENDAR_ACCOUNT}],
    'nextPageCursor':None,'complete':True,'pullCursor':'fixture_cursor_after_8'})
example('reject-calendar-account-with-token','CalendarAccount',{**CALENDAR_ACCOUNT,'refreshToken':'fixture_not_a_credential'},False)
example('reject-calendar-account-other-provider','CalendarAccount',{**CALENDAR_ACCOUNT,'provider':'outlook'},False)
CALENDAR={'calendarId':ID(71),'calendarAccountId':ID(70),'name':'pessoa@example.test','color':'#9FE1E7','isPrimary':True,'isSelected':True,'deletedAt':None,'revision':'8'}
example('pull-calendars','PullResponse',{'changes':[{'revision':'8','operationResults':[],'entities':[{'kind':'calendar','value':CALENDAR},
    {'kind':'calendar','value':{**CALENDAR,'calendarId':ID(72),'name':'Feriados no Brasil','color':None,'isPrimary':False,'isSelected':False}}]}],
    'nextCursor':'fixture_cursor_after_8','hasMore':False,'highWaterRevision':'8','serverTime':TIME})
SELECT_RECEIPT={'operationId':ID(10),'status':'accepted','acceptedRevision':'9'}
example('push-calendar-select','PushResponse',{'results':[{'receipt':SELECT_RECEIPT,'replayed':False,'projections':[{'kind':'calendar','value':{**CALENDAR,'isSelected':False,'revision':'9'}}]}],'serverTime':TIME})
example('calendar-select','Operation',{**OP,'command':{'type':'calendar.select','calendarId':ID(71),'selected':False}})
example('reject-calendar-select-without-choice','Operation',{**OP,'command':{'type':'calendar.select','calendarId':ID(71)}},False)
example('reject-calendar-select-with-color','Operation',{**OP,'command':{'type':'calendar.select','calendarId':ID(71),'selected':True,'color':'#000000'}},False)
example('reject-calendar-bad-color','Calendar',{**CALENDAR,'color':'red'},False)
EVENT={'calendarEventId':ID(73),'calendarId':ID(71),'title':'Daily','description':None,'location':'Sala 2','allDay':False,
    'startsAt':'2026-12-16T13:00:00.000Z','endsAt':'2026-12-16T13:30:00.000Z','startDate':None,'endDate':None,'timeZone':'America/Sao_Paulo',
    'status':'confirmed','cancelledAt':None,'origin':'google','syncStatus':None,'deletedAt':None,'revision':'10'}
ALL_DAY={**EVENT,'calendarEventId':ID(74),'title':'Viagem','location':None,'allDay':True,'startsAt':None,'endsAt':None,
    'startDate':'2026-12-15','endDate':'2026-12-18','timeZone':None}
example('pull-calendar-events','PullResponse',{'changes':[{'revision':'10','operationResults':[],'entities':[{'kind':'calendarEvent','value':EVENT},
    {'kind':'calendarEvent','value':ALL_DAY},
    {'kind':'calendarEvent','value':{**EVENT,'calendarEventId':ID(75),'title':'Sem fim','endsAt':None,'status':'tentative'}},
    {'kind':'calendarEvent','value':{**EVENT,'calendarEventId':ID(76),'title':'Semanal','status':'cancelled','cancelledAt':TIME}},
    {'kind':'calendarEvent','value':{**EVENT,'calendarEventId':ID(77),'title':None,'location':None,'deletedAt':TIME}}]}],
    'nextCursor':'fixture_cursor_after_10','hasMore':False,'highWaterRevision':'10','serverTime':TIME})
example('reject-calendar-event-with-google-id','CalendarEvent',{**EVENT,'externalId':'abc_20261216T130000Z'},False)
example('reject-calendar-event-all-day-with-instant','CalendarEvent',{**ALL_DAY,'startsAt':'2026-12-15T00:00:00.000Z'},False)
example('reject-calendar-event-timed-without-start','CalendarEvent',{**EVENT,'startsAt':None},False)
example('reject-calendar-event-unknown-status','CalendarEvent',{**EVENT,'status':'declined'},False)
example('calendar-connection-start','CalendarConnectionStart',{'authorizationUrl':'https://accounts.google.com/o/oauth2/v2/auth?state=fixture'})
example('calendar-connection-completion','CalendarConnectionCompletion',{'code':'4/fixture-code','state':'eyJmaXh0dXJlIjp0cnVlfQ.c2lnbmF0dXJl'})
example('reject-calendar-completion-without-state','CalendarConnectionCompletion',{'code':'4/fixture-code'},False)
for name,data in [('openapi.json',API),('examples.json',EX)]:
    (ROOT/name).write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n',encoding='utf-8', newline='\n')
print(f'Generated {len(S)} schemas, {len(paths)} endpoints, {len(EX)} fixtures.')
