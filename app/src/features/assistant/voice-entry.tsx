import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {AccessibilityInfo,View} from 'react-native';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {Button,Card,Touch,Type} from '../../ui/primitives.tsx';
import type {VoiceInput} from './voice.ts';

function useScreenReader() {
 const [enabled,setEnabled]=useState(false);
 useEffect(()=>{
  let mounted=true;
  const subscription=AccessibilityInfo.addEventListener('screenReaderChanged',setEnabled);
  void AccessibilityInfo.isScreenReaderEnabled().then(value=>{if(mounted) setEnabled(value);}).catch(()=>{});
  return ()=>{mounted=false;subscription.remove();};
 },[]);
 return enabled;
}
/** Whether the voice is still writing the text; it changes only at the start and at the end of a recording. */
export const useVoiceBusy=(voice:VoiceInput)=>useSyncExternalStore(voice.subscribe,voice.busy);

/** Spec/05 §3: the button to speak, the sound level and what is being heard, under the text field of the assistant. */
export function VoiceEntry({voice}:{voice:VoiceInput}) {
 const t=useTheme(),view=useSyncExternalStore(voice.subscribe,voice.state),reader=useScreenReader(),touched=useRef(false);
 useEffect(()=>()=>voice.cancel(),[voice]);
 if(!voice.available) return null;
 if(view.askOnline) return <Card decorated={false} style={{gap:t.space.small}}>
  <View accessibilityLiveRegion="polite"><Type>{pt.voice.onlineBody}</Type></View>
  <Button label={pt.voice.onlineAccept} onPress={()=>voice.acceptOnline()}/>
  <Button secondary label={pt.voice.onlineDecline} onPress={()=>voice.declineOnline()}/>
 </Card>;
 const active=view.phase!=='idle',listening=view.phase==='listening';
 const status=view.phase==='preparing'?pt.voice.preparing:listening?pt.voice.listening(view.secondsLeft):view.phase==='finishing'?pt.voice.finishing:
  view.notice?reader&&view.notice==='ready'?pt.voice.notices.readyToggle:pt.voice.notices[view.notice]:null;
 // A screen reader cannot hold: it only presses. Any other press without a finger (keyboard, switch) toggles too.
 // On a quick tap React Native delays `onPressOut` past `onPress`, so both release.
 return <View style={{gap:t.space.small}}>
  <Touch testID="voice-button" accessibilityRole="button" accessibilityLabel={active?pt.voice.stop:pt.voice.start} accessibilityHint={pt.voice.hint}
   accessibilityState={{disabled:view.phase==='finishing',busy:view.phase==='preparing'||view.phase==='finishing'}}
   cancelable={false} blockNativeResponder pressRetentionOffset={t.space.logo}
   onPressIn={()=>{if(reader) return;touched.current=true;voice.press();}}
   onPressOut={()=>{if(touched.current) voice.release();}}
   onPress={()=>{const held=touched.current&&!reader;touched.current=false;if(held) voice.release();else voice.toggle();}}
   style={{minHeight:t.metrics.button,minWidth:t.metrics.touch,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:t.space.small,
    paddingHorizontal:t.space.buttonInset,paddingVertical:t.space.medium,borderRadius:t.radius.button,borderWidth:t.metrics.controlBorder,
    borderColor:active?t.accent.fill:t.border.interactive,backgroundColor:active?t.bg.accentSoft:t.bg.transparent}}>
   <View accessible={false} importantForAccessibility="no-hide-descendants"><Type tone={active?'error':'accent'}>{pt.voice.symbol}</Type></View>
   <Type semibold>{reader?active?pt.voice.stop:pt.voice.start:pt.voice.hold}</Type>
  </Touch>
  {active&&<View testID="voice-level" accessible={false} importantForAccessibility="no-hide-descendants" style={{height:t.metrics.track,borderRadius:t.metrics.pillRadius,backgroundColor:t.bg.track,overflow:'hidden'}}>
   <View testID="voice-level-fill" style={{height:t.metrics.track,width:`${Math.round(view.level*100)}%`,backgroundColor:t.accent.fill}}/>
  </View>}
  {/* Read aloud only when it is over: the microphone would hear the screen reader. */}
  {status&&<View accessibilityLiveRegion={active?'none':'polite'}><Type size="status" tone="secondary">{status}</Type></View>}
  {active&&view.heard!==''&&<Type size="context">{view.heard}</Type>}
  {view.notice==='blocked'&&<Button compact secondary label={pt.voice.settings} onPress={()=>{void voice.openSettings();}}/>}
 </View>;
}
