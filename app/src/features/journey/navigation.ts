import {create} from 'zustand';
import type {JourneyState} from './journey.ts';
// Navigation/drafts only. Domain data always comes from Journey/SQLite.
export type Surface='welcome'|'register'|'login'|'briefing'|'agenda'|'tasks'|'tasksDone'|'habits'|'settings'|'create'|'reauth'|'edit'|'sync'|'time'
 // Issue 04: dedicated task edition and tag management.
 |'taskEdit'|'tags'
 // Issue 06 of habitos-ampliados: detail of one habit, opened from management.
 |'habitDetail'
 // REQ-CTA-011: the account deletion, opened from Ajustes.
 |'deleteAccount'
 // REQ-BRF-004: "Organizar cards", opened from Ajustes.
 |'briefingCards'
 // REQ-IA-019: the person's own AI key, opened from Ajustes → Assistente.
 |'assistantKey';
export const useNavigation=create<{key:string|null;gate:JourneyState['gate']|null;surface:Surface;syncFrom:'briefing'|'settings';privacy:boolean;logout:boolean;draft:string;editingId:string|null;formFrom:'briefing'|'habits';edit:(id:string)=>void;create:()=>void;go:(surface:Surface)=>void;bind:(key:string|null,gate:JourneyState['gate'])=>void;setPrivacy:(value:boolean)=>void;setLogout:(value:boolean)=>void;setDraft:(value:string)=>void;
 editingTaskId:string|null;taskFrom:'tasks'|'tasksDone'|'briefing';editTask:(id:string)=>void;
 quantityHabitId:string|null;openQuantity:(id:string)=>void;closeQuantity:()=>void;detailHabitId:string|null;openDetail:(id:string)=>void;
 /** Spec/08 §7 item 1: "Adicionar tarefa" of the first use opens Tarefas with the creation field focused. */
 taskCreateFocus:boolean;createTask:()=>void}>(set=>({
 key:null,gate:null,surface:'welcome',syncFrom:'briefing',privacy:false,logout:false,draft:'',editingId:null,formFrom:'briefing',
 edit:editingId=>set({editingId,surface:'edit',formFrom:'habits'}),create:()=>set(state=>({surface:'create',editingId:null,formFrom:state.surface==='habits'?'habits':'briefing'})),
 go:surface=>set(state=>surface==='sync'?{surface,quantityHabitId:null,taskCreateFocus:false,syncFrom:state.surface==='settings'?'settings':'briefing'}:{surface,quantityHabitId:null,taskCreateFocus:false}),
 bind:(key,gate)=>set(state=>state.key===key&&state.gate===gate?state:{key,gate,surface:key?'briefing':'welcome',syncFrom:'briefing',privacy:false,logout:false,draft:'',editingId:null,formFrom:'briefing',editingTaskId:null,taskFrom:'tasks',quantityHabitId:null,detailHabitId:null,taskCreateFocus:false}),
 taskCreateFocus:false,createTask:()=>set({surface:'tasks',quantityHabitId:null,taskCreateFocus:true}),
 setPrivacy:privacy=>set({privacy}),setLogout:logout=>set({logout}),setDraft:draft=>set({draft}),
 editingTaskId:null,taskFrom:'tasks',
 editTask:editingTaskId=>set(state=>({editingTaskId,surface:'taskEdit',quantityHabitId:null,taskFrom:state.surface==='tasksDone'||state.surface==='briefing'?state.surface:'tasks'})),
 quantityHabitId:null,openQuantity:quantityHabitId=>set({surface:'briefing',quantityHabitId}),closeQuantity:()=>set({quantityHabitId:null}),
 detailHabitId:null,openDetail:detailHabitId=>set({surface:'habitDetail',detailHabitId,quantityHabitId:null}),
}));
