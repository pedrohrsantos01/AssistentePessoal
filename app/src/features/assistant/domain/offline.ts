import {TASK_TITLE_MAX,normalizeTaskTitle} from '../../tasks/domain/title.ts';
// Spec/05 §6: without internet, what was written becomes a simple task, titled by a local heuristic and without AI. Pure.

/** Openings that ask for a task rather than name it ("me lembra de ligar…" → "Ligar…"); the longest match wins. */
const OPENINGS=[
  'me lembra de','me lembre de','me lembrar de','lembra de','lembre de','lembrar de','lembrete de','lembrete para','lembrete pra',
  'cria uma tarefa de','cria uma tarefa para','cria uma tarefa pra','criar uma tarefa de','criar uma tarefa para','criar tarefa de','criar tarefa para',
  'cria uma tarefa','criar uma tarefa','cria tarefa','criar tarefa','nova tarefa','adiciona uma tarefa','adicionar tarefa','adiciona tarefa','adicionar',
  'adiciona','anota que','anota','anotar','tarefa de','tarefa para','tarefa pra','tarefa:','tarefa','preciso','tenho que','não esquecer de','nao esquecer de',
].sort((a,b)=>b.length-a.length);

/**
 * The title of the offline task: the text without an opening that only asks for a task, without the final period, with the
 * first letter in upper case and at most 500 code points (REQ-TAR-001). Null when nothing is left.
 */
export function offlineTaskTitle(text:string):string|null {
  let title=normalizeTaskTitle(text).replace(/\s+/gu,' ');
  const lower=title.toLocaleLowerCase('pt-BR');
  const opening=OPENINGS.find(prefix=>lower===prefix||lower.startsWith(prefix+' ')||prefix.endsWith(':')&&lower.startsWith(prefix));
  if(opening&&title.length>opening.length) title=title.slice(opening.length).replace(/^[\s:,-]+/u,'');
  title=title.replace(/[.!\s]+$/u,'');
  const characters=Array.from(title);
  if(!characters.length) return null;
  characters[0]=characters[0]!.toLocaleUpperCase('pt-BR');
  return characters.slice(0,TASK_TITLE_MAX).join('').trim()||null;
}
