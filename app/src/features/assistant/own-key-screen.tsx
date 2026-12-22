import {useEffect,useState,useSyncExternalStore,type ReactNode} from 'react';
import {View} from 'react-native';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {Banner,Button,Card,Input,Page,Touch,Type} from '../../ui/primitives.tsx';
import type {Assistant} from './assistant.ts';
import {findModels} from './own-key.ts';

const country=(code:string)=>pt.countries[code]??code;

/** Ajustes → Assistente: the use of the day and the way to the own key (REQ-IA-015, REQ-IA-019). */
export function OwnKeyRow({assistant,open}:{assistant:Assistant;open:()=>void}) {
 const t=useTheme();
 useSyncExternalStore(assistant.subscribe,assistant.state);
 const usage=assistant.usage();
 if(!assistant.ownKey.supported) return null;
 return <Card decorated={false} style={{paddingHorizontal:t.space.inputInset,paddingVertical:t.space.tiny,gap:t.space.none}}>
  {usage&&<View style={{minHeight:t.metrics.preferenceRow,justifyContent:'center',borderBottomWidth:t.metrics.border,borderBottomColor:t.border.decorative}}><Type size="status" tone="secondary">{pt.ownKey.usage(usage.used,usage.limit)}</Type></View>}
  <Touch accessibilityRole="button" accessibilityLabel={pt.ownKey.title} accessibilityHint={pt.ownKey.rowHelp} onPress={open}
   style={{minHeight:t.metrics.preferenceRow,paddingVertical:t.space.small,flexDirection:'row',alignItems:'center',gap:t.space.medium}}>
   <View style={{flex:1,gap:t.space.tiny}}><Type>{pt.ownKey.title}</Type><Type size="status" tone="secondary" style={{lineHeight:t.typeSize.status*t.line.context}}>{pt.ownKey.rowHelp}</Type></View>
   <Type tone="secondary">{pt.symbols.chevron}</Type>
  </Touch>
 </Card>;
}

function Choice({label,detail,selected,disabled,divider,onPress}:{label:string;detail?:string|undefined;selected:boolean;disabled:boolean;divider:boolean;onPress:()=>void}) {
 const t=useTheme();
 return <Touch accessibilityRole="radio" accessibilityLabel={detail?label+pt.symbols.separator+detail:label} accessibilityState={{checked:selected,disabled}} disabled={disabled} onPress={onPress}
  style={{minHeight:t.metrics.preferenceRow,paddingVertical:t.space.small,flexDirection:'row',alignItems:'center',gap:t.space.medium,borderTopWidth:divider?t.metrics.border:t.space.none,borderTopColor:t.border.decorative}}>
  <View style={{flex:1,gap:t.space.tiny}}><Type semibold={selected}>{label}</Type>{detail&&<Type size="status" tone="secondary">{detail}</Type>}</View>
  <Type tone="accent">{selected?pt.symbols.check:''}</Type>
 </Touch>;
}

/** REQ-IA-019/020/021: provider, hidden key, model from the provider's own list, the last 4 of the saved key and its removal. */
export function OwnKeyScreen({assistant,online,back,footer,notice}:{assistant:Assistant;online:boolean;back:()=>void;footer?:ReactNode;notice?:ReactNode}) {
 const t=useTheme(),own=assistant.ownKey,view=useSyncExternalStore(own.subscribe,own.state);
 const [chosen,setChosen]=useState<string|null>(null),[key,setKey]=useState(''),[model,setModel]=useState<string|null>(null),[search,setSearch]=useState(''),[removing,setRemoving]=useState(false);
 useEffect(()=>{own.reset();return ()=>own.reset();},[own]);
 const loaded=view.state!==null;
 useEffect(()=>{if(online&&!loaded) void own.load();},[own,online,loaded]);
 const {state,busy,models}=view,credential=state?.credential??null;
 const provider=state?.providers.find(item=>item.id===(chosen??credential?.provider.id))??state?.providers[0]??null;
 const keeps=credential!==null&&credential.provider.id===provider?.id;
 const list=models?findModels(models,search):null,selected=models?.some(item=>item.id===model)?model:null;
 const edited=()=>{own.edited();setModel(null);setSearch('');};
 const save=async()=>{if(provider&&selected&&await own.save(provider.id,selected,key)) {setKey('');setModel(null);setSearch('');}};
 const remove=async()=>{if(await own.remove()) {setKey('');setModel(null);setChosen(null);setRemoving(false);}};
 return <Page back={back} footer={footer}>{notice}
  <Type size="title" semibold header>{pt.ownKey.title}</Type>
  <Type tone="secondary">{pt.ownKey.intro}</Type>
  {!online&&<Banner message={pt.ownKey.offline}/>}
  {view.notice&&<Banner message={view.notice==='removed'?pt.ownKey.removed:assistant.consent()?pt.ownKey.saved:pt.ownKey.savedConsent}/>}
  {!state&&busy==='loading'&&<View accessibilityRole="progressbar" accessibilityLabel={pt.ownKey.loading}><Type tone="secondary">{pt.ownKey.loading}</Type></View>}
  {!state&&view.error&&online&&<><Banner message={view.error} error/><Button secondary label={pt.assistantRetry} onPress={()=>{void own.load();}}/></>}
  {state&&credential&&<Card decorated={false} style={{gap:t.space.small}}>
   <Type semibold header>{pt.ownKey.current}</Type>
   <Type>{pt.ownKey.currentProvider(credential.provider.label,country(credential.provider.country))}</Type>
   <Type size="status" tone="secondary">{pt.ownKey.currentModel(credential.model)}</Type>
   <Type size="status" tone="secondary">{pt.ownKey.currentKey(credential.keyLast4)}</Type>
   {removing?<>
    <View accessibilityRole="alert" accessibilityLiveRegion="polite"><Type>{pt.ownKey.removeConfirm}</Type></View>
    <Button label={busy==='remove'?pt.ownKey.removing:pt.ownKey.removeYes} busy={busy==='remove'} disabled={!online||busy!==null} onPress={()=>{void remove();}}/>
    <Button secondary label={pt.ownKey.removeNo} disabled={busy==='remove'} onPress={()=>setRemoving(false)}/>
   </>:<Button compact secondary label={pt.ownKey.remove} disabled={!online||busy!==null} onPress={()=>setRemoving(true)}/>}
  </Card>}
  {state&&!state.available&&<Banner message={pt.ownKey.unavailable}/>}
  {state&&view.error&&!state.available&&<Banner message={view.error} error/>}
  {state?.available&&provider&&<>
   <Type size="section" semibold header>{credential?pt.ownKey.changeTitle:pt.ownKey.newTitle}</Type>
   <View style={{gap:t.space.compact}}>
    <Type size="label" semibold>{pt.ownKey.provider}</Type>
    <Card decorated={false} style={{paddingHorizontal:t.space.inputInset,paddingVertical:t.space.tiny,gap:t.space.none}}><View accessibilityRole="radiogroup" accessibilityLabel={pt.ownKey.provider}>
     {state.providers.map((item,index)=><Choice key={item.id} label={item.label} detail={country(item.country)} selected={item.id===provider.id} divider={index>0} disabled={busy==='save'||busy==='remove'}
      onPress={()=>{if(item.id!==provider.id) {setChosen(item.id);setKey('');edited();}}}/>)}
    </View></Card>
   </View>
   {provider.country==='CN'&&<Banner message={pt.ownKey.china(provider.label)}/>}
   <Type size="status" tone="secondary" style={{lineHeight:t.typeSize.status*t.line.context}}>{pt.ownKey.training(provider.label)}</Type>
   <View style={{gap:t.space.compact}}>
    <Input label={pt.ownKey.key} value={key} onChangeText={value=>{setKey(value);edited();}} secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="off"
     importantForAutofill="no" textContentType="none" maxLength={600} editable={busy!=='save'&&busy!=='remove'}/>
    <Type size="status" tone="secondary" style={{lineHeight:t.typeSize.status*t.line.context}}>{keeps?pt.ownKey.keyKeep(credential.keyLast4):pt.ownKey.keyHelp}</Type>
   </View>
   {!models&&<Button secondary label={busy==='models'?pt.ownKey.listing:pt.ownKey.list} busy={busy==='models'} disabled={!online||busy!==null||!keeps&&!key.trim()} onPress={()=>{void own.listModels(provider.id,key);}}/>}
   {list&&models&&(models.length===0?<Banner message={pt.ownKey.modelEmpty}/>:<View style={{gap:t.space.compact}}>
    <Input label={pt.ownKey.modelSearch} value={search} onChangeText={setSearch} autoCapitalize="none" autoCorrect={false} autoComplete="off"/>
    {list.shown.length===0?<Type tone="secondary">{pt.ownKey.modelNone}</Type>:
     <Card decorated={false} style={{paddingHorizontal:t.space.inputInset,paddingVertical:t.space.tiny,gap:t.space.none}}><View accessibilityRole="radiogroup" accessibilityLabel={pt.ownKey.model}>
      {list.shown.map((item,index)=><Choice key={item.id} label={item.label} detail={item.label===item.id?undefined:item.id} selected={item.id===selected} divider={index>0} disabled={busy!==null} onPress={()=>setModel(item.id)}/>)}
     </View></Card>}
    {list.more>0&&<Type size="status" tone="secondary">{pt.ownKey.modelMore(list.more)}</Type>}
   </View>)}
   {view.error&&<Banner message={view.error} error/>}
   {models&&models.length>0&&<>
    <Type size="status" tone="secondary">{pt.ownKey.saveHelp}</Type>
    <Button label={busy==='save'?pt.ownKey.saving:pt.ownKey.save} busy={busy==='save'} disabled={!online||!selected||busy!==null} onPress={()=>{void save();}}/>
   </>}
  </>}
 </Page>;
}
