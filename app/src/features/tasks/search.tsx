import {View} from 'react-native';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {Banner,Button,Input,Type} from '../../ui/primitives.tsx';
import type {SearchHit} from './domain/search-index.ts';
import {TaskRow} from './rows.tsx';
// REQ-TAR-009 / Q204: search field at the top of the list over the local index. Results include tasks of any status;
// a matching subtask is shown under its parent. Only tasks present in the list or in "Concluídas" keep the quick
// switch; the others are shown read-only.

export function TaskSearchField({query,setQuery}:{query:string;setQuery:(query:string)=>void}) {
  const t=useTheme();
  return <Input label={pt.taskSearch} displayLabel={pt.taskSearch} placeholder={pt.taskSearchPlaceholder} value={query} onChangeText={setQuery}
    returnKeyType="search" autoCorrect={false} autoCapitalize="none"
    accessory={query?<Button compact secondary label={pt.taskSearchClear} displayLabel={pt.taskSearchClearShort} onPress={()=>setQuery('')}
      style={{minHeight:t.metrics.input}}/>:undefined}/>;
}

export function TaskSearchSummary({hits}:{hits:SearchHit[]|null}) {
  const t=useTheme();
  if(hits===null) return <Banner message={pt.taskSearchError} error/>;
  return <Type size="context" tone="secondary" style={{paddingHorizontal:t.space.micro}}>{hits.length?pt.taskSearchCount(hits.length):pt.taskSearchEmpty}</Type>;
}

export function TaskSearchHit({hit,index,writable,available,status,toggle}:{hit:SearchHit;index:number;writable:boolean;available:boolean;
  status:string;toggle:(taskId:string,done:boolean)=>void}) {
  const t=useTheme();
  return <View>
    <TaskRow index={index} task={{taskId:hit.taskId,title:hit.title,status:hit.status,limitReached:false}} writable={writable&&available&&hit.status!=='skipped'}
      status={hit.status==='skipped'?pt.taskSkipped:status} toggle={toggle}/>
    {hit.subtasks.map(subtask=><Type key={subtask.taskId} size="context" tone="secondary" style={{paddingLeft:t.metrics.touch,paddingBottom:t.space.compact}}>{pt.taskSearchSubtask(subtask.title)}</Type>)}
  </View>;
}
