import type {TaskListPolicy} from './present.ts';
// BLOQUEIO Q143 / Q144 (issue 03 of slice 6): spec/03 does not define the range of "Próximos 7 dias", whether a
// "Mais tarde" group exists, nor where date-only tasks go against timed ones in the same priority.
// This is the only place the app picks values for them, so that no task disappears from the list while
// Pedro decides. Replace it by the decision; the pending tests in test/tasks-present.test.ts name the cases.
// - nextDaysThrough 7: "Próximos 7 dias" = today+2 … today+7; later dates go to a provisional "Mais tarde".
// - untimed 'timedFirst': tasks with a time come before date-only tasks of the same priority.
export const PROVISIONAL_TASK_LIST_POLICY:TaskListPolicy={nextDaysThrough:7,untimed:'timedFirst'};
