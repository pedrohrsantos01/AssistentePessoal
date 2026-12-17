import {useEffect,useState} from 'react';
import {View} from 'react-native';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {Banner,Button,Card,Sheet,Type} from '../../ui/primitives.tsx';
import type {Journey,JourneyState} from './journey.ts';

type NotificationProps={journey:Journey;state:JourneyState};
function hasFeedback(state:JourneyState) {
 return state.notificationOfferPending||state.notificationPrompt||state.notificationDeniedNotice;
}

/** Hold a committed form in place for the inline denial result and prevent sending the draft again. */
export function useReminderSave({journey,state}:NotificationProps,close:()=>void) {
 const [saved,setSaved]=useState(false),feedback=hasFeedback(state);
 useEffect(()=>{if(saved&&!feedback) close();},[saved,feedback,close]);
 function finish(hasReminder:boolean) {
  if(hasReminder&&hasFeedback(journey.state())) setSaved(true);
  else close();
 }
 return {saved,finish};
}

export function NotificationPermissionSheet({journey}:{journey:Journey}) {
 const respond=(request:boolean)=>{void journey.resolveNotificationPrompt(request);};
 return <Sheet onClose={()=>respond(false)} label={pt.notificationPermissionPrompt}>
  <Type tone="secondary">{pt.notificationPermissionBody}</Type>
  <Button label={pt.allowNotifications} onPress={()=>respond(true)}/>
  <Button secondary label={pt.deferNotifications} onPress={()=>respond(false)}/>
 </Sheet>;
}

export function NotificationDeniedNotice({journey,state}:NotificationProps) {
 const t=useTheme();
 if(!state.notificationDeniedNotice) return null;
 return <View style={{gap:t.space.small}}>
  <Banner message={pt.notificationPermissionDenied}/>
  <View style={{flexDirection:'row',flexWrap:'wrap',gap:t.space.small}}>
   <Button compact secondary label={pt.openNotificationSettings} onPress={()=>{void journey.openNotificationSettings();}}/>
   <Button compact secondary label={pt.dismissNotificationNotice} displayLabel={pt.close} onPress={()=>journey.dismissNotificationDeniedNotice()}/>
  </View>
 </View>;
}

export function NotificationSettings({journey,state}:NotificationProps) {
 const t=useTheme(),permission=state.notificationPermission;
 return <View style={{gap:t.space.small}}>
  <Type size="caption" mono medium header tone="secondary" style={{letterSpacing:t.metrics.sectionLetter,marginHorizontal:t.space.micro}}>{pt.notificationsSection}</Type>
  <Card decorated={false} style={{paddingHorizontal:t.space.inputInset,paddingVertical:t.space.small,gap:t.space.small}}>
   <Type size="context">{pt.notificationPermissionStates[permission]}</Type>
   <Button compact secondary label={pt.openNotificationSettings} disabled={permission==='unknown'||permission==='unavailable'} onPress={()=>{void journey.openNotificationSettings();}}/>
  </Card>
 </View>;
}
