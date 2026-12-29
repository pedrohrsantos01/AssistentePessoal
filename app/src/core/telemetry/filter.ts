// REQ-NFR-002/003 (Q166, Q354, Q356): what may leave the device in an error report. This is an allow list: a report is
// rebuilt from the fields named here, so a new field of the SDK never leaves by accident.
export type Frame={filename?:string;function?:string;lineno?:number;colno?:number;in_app?:boolean};
export type Report={event_id?:string;timestamp?:number;platform?:string;level?:string;release?:string;dist?:string;environment?:string;sdk?:unknown;
 tags?:Record<string,unknown>;exception?:{values?:{type?:string;value?:string;mechanism?:{type?:string;handled?:boolean};stacktrace?:{frames?:Frame[]}}[]};
 breadcrumbs?:Crumb[]};
export type Crumb={category?:string;message?:string;timestamp?:number};
export const SCREEN_CRUMB='ritmo.screen';
const TAGS=['os','osVersion','where'] as const;
const NAME=/^[A-Za-z_$][\w$.]{0,79}$/,CODE=/^[a-z]+(_[a-z0-9]+)+$/,SCREEN=/^[a-zA-Z]{1,30}$/,TAG=/^[\w.-]{1,40}$/;
/** Our own codes ("invalid_appearance") say nothing about the person; any other text may carry a title and is dropped. */
const code=(value:unknown)=>typeof value==='string'&&value.length<=64&&CODE.test(value)?value:undefined;
/** Only the file name: a path may carry a user name of the machine or an app container id. */
const file=(value:unknown)=>typeof value==='string'?value.split(/[?#]/)[0]!.split(/[\\/]/).pop()!.slice(0,120):undefined;
type Defined<T>={[K in keyof T as undefined extends T[K]?never:K]:T[K]}&{[K in keyof T as undefined extends T[K]?K:never]?:Exclude<T[K],undefined>};
const defined=<T extends object>(value:T)=>Object.fromEntries(Object.entries(value).filter(([,item])=>item!==undefined)) as Defined<T>;

export function filterCrumb(crumb:Crumb):Crumb|null {
 return crumb.category===SCREEN_CRUMB&&typeof crumb.message==='string'&&SCREEN.test(crumb.message)
  ?defined({category:SCREEN_CRUMB,message:crumb.message,timestamp:crumb.timestamp}):null;
}
export function filterReport(event:Report):Report|null {
 const errors=event.exception?.values;
 if(!errors?.length) return null; // Q356: errors only, never loose messages.
 const tags=Object.fromEntries(TAGS.flatMap(key=>{const value=event.tags?.[key];return typeof value==='string'&&TAG.test(value)?[[key,value]]:[];}));
 return defined({event_id:event.event_id,timestamp:event.timestamp,platform:event.platform,level:event.level,release:event.release,dist:event.dist,
  environment:event.environment,sdk:event.sdk,tags,
  exception:{values:errors.map(error=>defined({type:typeof error.type==='string'&&NAME.test(error.type)?error.type:'Error',value:code(error.value),
   mechanism:error.mechanism&&defined({type:error.mechanism.type??'generic',handled:error.mechanism.handled}),
   stacktrace:error.stacktrace?.frames&&{frames:error.stacktrace.frames.map(frame=>defined({filename:file(frame.filename),
    function:typeof frame.function==='string'&&NAME.test(frame.function)?frame.function:undefined,lineno:frame.lineno,colno:frame.colno,in_app:frame.in_app}))}}))},
  breadcrumbs:(event.breadcrumbs??[]).map(filterCrumb).filter((crumb):crumb is Crumb=>crumb!==null).slice(-20)});
}
/** Q166: the EU region only. Empty means the build sends nothing (Q93). */
export function errorReportsDsn(value:string|undefined):string|null {
 if(!value) return null;
 let url:URL;
 try {url=new URL(value);} catch {throw new Error('error_reports_dsn_invalid');}
 if(url.protocol!=='https:'||!/^[0-9a-f]{32}$/.test(url.username)||url.password||!/^o\d+\.ingest\.de\.sentry\.io$/.test(url.host)||!/^\/\d+$/.test(url.pathname)||url.search||url.hash)
  throw new Error('error_reports_dsn_invalid');
 return value;
}
