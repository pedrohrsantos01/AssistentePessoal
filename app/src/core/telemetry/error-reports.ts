import {SCREEN_CRUMB,type Crumb} from './filter.ts';
// Q354: a choice of this installation, on by default, read before anything is sent and untouched by login or logout.
export type ReportStorage={get:()=>string|null;set:(value:string)=>void};
export type ReportSender={start:()=>void;stop:()=>void;capture:(error:unknown,where:string)=>void;crumb:(crumb:Crumb)=>void};
export type ReportState={enabled:boolean;error:'read'|'write'|null};
/** One broken screen can fail on every render; the free plan is small and repeated reports add nothing. */
export const REPORTS_PER_OPENING=20;
export class ErrorReports {
 private snapshot:ReportState={enabled:false,error:null};private listeners=new Set<()=>void>();private sent=0;
 constructor(private storage:ReportStorage,private sender:ReportSender) {}
 state=()=>this.snapshot;
 subscribe=(listener:()=>void)=>{this.listeners.add(listener);return ()=>this.listeners.delete(listener);};
 private publish(state:ReportState) {this.snapshot=state;for(const listener of this.listeners)listener();}
 load=() => {
  let enabled:boolean;
  // An unreadable choice may have been "off": nothing is sent until it can be read.
  try {enabled=this.storage.get()!=='off';} catch {this.publish({enabled:false,error:'read'});return;}
  if(enabled) this.sender.start();
  this.publish({enabled,error:null});
 };
 choose=(enabled:boolean)=>{
  // Off takes effect at once, even if the choice cannot be saved; on only after it is saved.
  if(!enabled) this.sender.stop();
  try {this.storage.set(enabled?'on':'off');} catch {this.publish({enabled:false,error:'write'});return;}
  if(enabled&&!this.snapshot.enabled) this.sender.start();
  this.publish({enabled,error:null});
 };
 capture=(error:unknown,where:string)=>{if(this.snapshot.enabled&&this.sent<REPORTS_PER_OPENING) {this.sent++;this.sender.capture(error,where);}};
 screen=(name:string)=>{if(this.snapshot.enabled) this.sender.crumb({category:SCREEN_CRUMB,message:name});};
}
let current:ErrorReports|null=null;
/** Null when this build has no destination configured: there is nothing to turn off. */
export const errorReports=()=>current;
export const installErrorReports=(reports:ErrorReports|null)=>{current=reports;};
export const reportError=(error:unknown,where:string)=>{current?.capture(error,where);};
