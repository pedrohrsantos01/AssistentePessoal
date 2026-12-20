import {pt} from '../../i18n/pt-BR.ts';
import {Card,Type} from '../../ui/primitives.tsx';
import type {BriefingCardProvider} from './providers.tsx';

export const welcomeBackCard:BriefingCardProvider={
 id:'gamification.welcome-back',
 module:'gamification',
 pinned:true,
 priority:({state})=>state.local?.showWelcomeBack?150:null,
 render:()=><Card decorated={false}>
  <Type size="tile" header semibold>{pt.welcomeBackTitle}</Type>
  <Type size="context" tone="secondary">{pt.welcomeBackBody}</Type>
 </Card>,
};
