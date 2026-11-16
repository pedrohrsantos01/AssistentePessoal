import {useRef,type ReactNode} from 'react';
import {View,Vibration,type AccessibilityActionEvent,type LayoutChangeEvent} from 'react-native';
import {Gesture,GestureDetector} from 'react-native-gesture-handler';
import Animated,{useAnimatedStyle,useSharedValue,withTiming} from 'react-native-reanimated';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {Type} from '../../ui/primitives.tsx';
// Manual order by dragging (REQ-TAR-003, Q207): a handle beside each open task. The drop target is counted in rows of
// the same group; the domain refuses a target outside the slot of same priority and time, with a light haptic. The
// handle also exposes "Mover para cima/baixo" as accessibility actions, the alternative without a gesture.
// Android vibration is the light haptic (VIBRATE is in the default Expo manifest); M1 ships Android only (Q80).
export const REFUSAL_HAPTIC_MS=12;

export function refuseHaptic() {Vibration.vibrate(REFUSAL_HAPTIC_MS);}

export function ReorderableRow({taskId,title,index,writable,move,children}:{taskId:string;title:string;index:number;writable:boolean;
  move:(taskId:string,target:number)=>boolean;children:ReactNode}) {
  const t=useTheme(),offset=useSharedValue(0),lifted=useSharedValue(0),height=useRef(0);
  const drop=(target:number)=>{if(target!==index&&!move(taskId,target)) refuseHaptic();};
  const pan=Gesture.Pan().withTestId('reorder-'+taskId).enabled(writable).runOnJS(true).activeOffsetY([-t.space.small,t.space.small])
    .onStart(()=>{lifted.value=1;})
    .onUpdate(event=>{offset.value=event.translationY;})
    .onEnd(event=>{drop(index+Math.round(event.translationY/(height.current||t.metrics.habitRow)));})
    .onFinalize(()=>{lifted.value=0;offset.value=withTiming(0,{duration:t.motion.state});});
  const style=useAnimatedStyle(()=>({transform:[{translateY:offset.value}],zIndex:lifted.value,opacity:lifted.value?t.metrics.pressedOpacity:1}));
  const action=(event:AccessibilityActionEvent)=>{
    const target=event.nativeEvent.actionName==='moveUp'?index-1:event.nativeEvent.actionName==='moveDown'?index+1:null;
    if(target!==null) drop(target);
  };
  return <Animated.View style={style} onLayout={(event:LayoutChangeEvent)=>{height.current=event.nativeEvent.layout.height;}}>
    <View style={{flexDirection:'row',alignItems:'center'}}>
      <View style={{flex:1}}>{children}</View>
      <GestureDetector gesture={pan}>
        <View accessible accessibilityLabel={pt.taskReorder(title)} accessibilityHint={pt.taskReorderHint}
          accessibilityState={{disabled:!writable}} accessibilityActions={writable?[{name:'moveUp',label:pt.taskMoveUp},{name:'moveDown',label:pt.taskMoveDown}]:[]}
          onAccessibilityAction={action}
          style={{width:t.metrics.touch,minHeight:t.metrics.touch,alignItems:'center',justifyContent:'center',opacity:writable?1:t.metrics.disabledOpacity}}>
          <Type tone="secondary">{pt.taskReorderHandle}</Type>
        </View>
      </GestureDetector>
    </View>
  </Animated.View>;
}
