import {useState,type ReactNode} from 'react';
import {View} from 'react-native';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {habitPickerColors} from '../../theme/tokens.ts';
import {Back,Banner,Button,Card,Input,Sheet,Touch,Type} from '../../ui/primitives.tsx';
import type {Journey,JourneyState} from '../journey/journey.ts';
import {TaskShell} from './list.tsx';
import {TASK_TAG_LIMIT,tagNameCounter,type ProjectedTag} from './domain/tags.ts';
// Tags (REQ-TAR-008, Q108, Q201): create, rename, colour (colorToken of the palette, spec/11), delete without
// deleting tasks, select up to 20 per task and filter the list by one tag.
const COLORS=Object.keys(habitPickerColors) as (keyof typeof habitPickerColors)[];

function Chip({label,display,selected,disabled=false,color,onPress}:{label:string;display:string;selected:boolean;disabled?:boolean;color?:string|null;onPress:()=>void}) {
 const t=useTheme(),tone=color?t.habitColor(color):t.accent.text;
 return <Touch accessibilityRole="button" accessibilityLabel={label} accessibilityState={{selected,disabled}} disabled={disabled} onPress={onPress}
  style={{minHeight:t.metrics.touch,paddingHorizontal:t.space.medium,paddingVertical:t.space.small,borderRadius:t.metrics.pillRadius,borderWidth:t.metrics.controlBorder,
   borderColor:selected?tone:t.border.interactive,backgroundColor:selected?t.habitSoft(tone):t.bg.transparent,flexDirection:'row',alignItems:'center',gap:t.space.small}}>
  {color&&<View accessible={false} style={{width:t.space.small,height:t.space.small,borderRadius:t.metrics.pillRadius,backgroundColor:tone}}/>}
  <Type size="label">{display}</Type>
 </Touch>;
}

/** Filter of the task list by one tag; "Todas" clears it. */
export function TagFilter({tags,selected,select}:{tags:readonly ProjectedTag[];selected:string|null;select:(tagId:string|null)=>void}) {
 const t=useTheme();
 if(!tags.length) return null;
 return <View style={{flexDirection:'row',flexWrap:'wrap',gap:t.space.small}}>
  <Chip label={pt.filterLabel(pt.filterAll,selected===null)} display={pt.filterAll} selected={selected===null} onPress={()=>select(null)}/>
  {tags.map(tag=><Chip key={tag.tagId} label={pt.filterLabel(tag.name,selected===tag.tagId)} display={tag.name} color={tag.colorToken} selected={selected===tag.tagId} onPress={()=>select(selected===tag.tagId?null:tag.tagId)}/>)}
 </View>;
}

/** Tag set of a task in the edit screen (≤ 20, Q201). */
export function TagPicker({tags,selected,writable,toggle}:{tags:readonly ProjectedTag[];selected:readonly string[];writable:boolean;toggle:(tagId:string)=>void}) {
 const t=useTheme(),full=selected.length>=TASK_TAG_LIMIT;
 return <View style={{gap:t.space.small}}>
  <Type size="label" semibold>{pt.taskTags}</Type>
  {tags.length?<View style={{flexDirection:'row',flexWrap:'wrap',gap:t.space.small}}>
   {tags.map(tag=>{const chosen=selected.includes(tag.tagId);return <Chip key={tag.tagId} label={pt.tagChoice(tag.name,chosen)} display={tag.name} color={tag.colorToken} selected={chosen}
    disabled={!writable||(!chosen&&full)} onPress={()=>toggle(tag.tagId)}/>;})}
  </View>:<Type size="context" tone="secondary">{pt.noTags}</Type>}
  {full&&<Type size="status" tone="secondary">{pt.tagLimit}</Type>}
 </View>;
}

function ColorChoice({tag,value,writable,choose}:{tag:string;value:string|null;writable:boolean;choose:(color:string|null)=>void}) {
 const t=useTheme();
 return <View style={{flexDirection:'row',flexWrap:'wrap',gap:t.space.small}}>
  <Chip label={pt.tagColorChoice(tag,pt.tagNoColor,value===null)} display={pt.tagNoColor} selected={value===null} disabled={!writable} onPress={()=>choose(null)}/>
  {COLORS.map(color=><Chip key={color} label={pt.tagColorChoice(tag,pt.colors[color],value===color)} display={pt.colors[color]} color={color} selected={value===color} disabled={!writable} onPress={()=>choose(color)}/>)}
 </View>;
}

function TagEditor({journey,state,tag,remove}:{journey:Journey;state:JourneyState;tag:ProjectedTag;remove:()=>void}) {
 const t=useTheme(),[name,setName]=useState(tag.name),counter=tagNameCounter(name),writable=state.writable;
 return <View style={{gap:t.space.small,paddingVertical:t.space.compact}}>
  <Input label={pt.renameTag(tag.name)} displayLabel={pt.tagName} caption={pt.tagCount(counter.length)} value={name} onChangeText={setName} editable={writable}
   accessory={<Button compact secondary label={pt.saveTagName} disabled={!writable||!counter.valid||counter.name===tag.name} onPress={()=>{journey.patchTag(tag.tagId,{name});}} style={{minHeight:t.metrics.input}}/>}/>
  <ColorChoice tag={tag.name} value={tag.colorToken} writable={writable} choose={colorToken=>{journey.patchTag(tag.tagId,{colorToken});}}/>
  <Button compact secondary label={pt.deleteTagLabel(tag.name)} displayLabel={pt.deleteTag} disabled={!writable} onPress={remove}/>
 </View>;
}

/** Tag management (REQ-TAR-008): deleting asks for confirmation and never deletes tasks. */
export function TagsScreen({journey,state,footer,notice,back}:{journey:Journey;state:JourneyState;footer:ReactNode;notice?:ReactNode;back:()=>void}) {
 const t=useTheme(),[name,setName]=useState(''),[color,setColor]=useState<string|null>(null),[removing,setRemoving]=useState<ProjectedTag|null>(null);
 const counter=tagNameCounter(name),tags=state.local?.taskDetails.tags??null,writable=state.writable;
 const add=()=>{if(counter.valid&&journey.createTag(name,color)) {setName('');setColor(null);}};
 return <TaskShell title={pt.manageTags} footer={footer} notice={notice} back={<Back onPress={back}/>}>
  <Card decorated={false} style={{gap:t.space.small}}>
   <Input label={pt.tagName} caption={pt.tagCount(counter.length)} value={name} onChangeText={setName} onSubmitEditing={add} editable={writable} returnKeyType="done"
    accessory={<Button compact label={pt.createTag} displayLabel={pt.createTagShort} disabled={!writable||!counter.valid} onPress={add} style={{minHeight:t.metrics.input}}/>}/>
   <Type size="label" semibold>{pt.tagColor}</Type>
   <ColorChoice tag={counter.name||pt.tagName} value={color} writable={writable} choose={setColor}/>
  </Card>
  {state.error&&<Banner message={state.error} error/>}
  {!tags?<Type tone="secondary">{pt.loading}</Type>:tags.length?<Card decorated={false} style={{gap:t.space.none}}>
   {tags.map((tag,index)=><View key={tag.tagId} style={{borderTopWidth:index?t.metrics.border:t.space.none,borderTopColor:t.border.decorative}}>
    <TagEditor key={tag.tagId+':'+tag.name} journey={journey} state={state} tag={tag} remove={()=>{journey.clearError();setRemoving(tag);}}/>
   </View>)}
  </Card>:<Type size="context" tone="secondary">{pt.tagsEmpty}</Type>}
  {removing&&<Sheet onClose={()=>setRemoving(null)} label={pt.deleteTagTitle}>
   <Type semibold>{removing.name}</Type><Type tone="secondary">{pt.deleteTagBody}</Type>
   <Button label={pt.deleteTag} disabled={!writable} onPress={()=>{if(journey.deleteTag(removing.tagId)) setRemoving(null);}}/>
   <Button secondary label={pt.cancel} onPress={()=>setRemoving(null)}/>
  </Sheet>}
 </TaskShell>;
}
