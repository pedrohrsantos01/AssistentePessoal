import {View} from 'react-native';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {Button,Card,Type} from '../../ui/primitives.tsx';
import type {BriefingCardProvider,BriefingContext} from './providers.tsx';

// REQ-HAB-011 (Q137, Q327–Q330): the device changed zone. It stays above the other cards until answered.
function TimezoneCard({state,timezone}:BriefingContext) {
 const t=useTheme(),change=state.timezoneChange;
 if(change) return <Card decorated={false}>
  <View accessibilityLiveRegion="polite" style={{gap:t.space.small}}>
   <Type size="tile" header semibold>{pt.timezoneChangeTitle}</Type>
   <Type size="context" tone="secondary">{pt.timezoneChangeBody(change.device,change.profile)}</Type>
  </View>
  <View style={{flexDirection:'row',flexWrap:'wrap',gap:t.space.small}}>
   <Button compact label={pt.timezoneUpdateLabel(change.device)} displayLabel={pt.timezoneUpdate} onPress={timezone.update}/>
   <Button compact secondary label={pt.timezoneKeepLabel(change.profile)} displayLabel={pt.timezoneKeep} onPress={timezone.keep}/>
  </View>
 </Card>;
 return <Card decorated={false}>
  <View accessibilityLiveRegion="polite"><Type size="context">{pt.timezoneUpdated}</Type></View>
  <Button compact secondary label={pt.dismissTimezoneNotice} displayLabel={pt.close} onPress={timezone.dismiss} style={{alignSelf:'flex-start'}}/>
 </Card>;
}

export const timezoneCard:BriefingCardProvider={
 id:'habits.timezone',
 module:'habits',
 pinned:true,
 priority:({state})=>state.timezoneChange||state.timezoneUpdated?200:null,
 render:context=><TimezoneCard {...context}/>,
};
