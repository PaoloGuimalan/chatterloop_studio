import type {ContentType} from '../editor/model';
export interface EntryContext {origin:'studio'|'webapp';autosave:boolean;backTo:string;communityEntityId?:string;profileTag?:{entityId:string;handle:string}}
export function safeReturnTo(value:string|null){
  if(!value||!value.startsWith('/')||value.startsWith('//')||/[\\\u0000-\u0020]/.test(value))return '/';
  try{const path=decodeURIComponent(value.split(/[?#]/)[0]);if(path.startsWith('//')||path.includes('\\')||/^\/(studio|login|register)(?:\/|$)/i.test(path))return '/';}catch{return '/';}
  return value;
}
export function entryContext(search:string):EntryContext{
  const query=new URLSearchParams(search),communityEntityId=query.get('community')?.trim();
  const entityId=query.get('tagEntityId')?.trim(),handle=query.get('tagHandle')?.trim();
  return query.get('from')==='webapp'?
    {origin:'webapp',autosave:false,backTo:safeReturnTo(query.get('returnTo')),
      ...(communityEntityId?{communityEntityId}:entityId&&handle?{profileTag:{entityId,handle}}:{})}:
    {origin:'studio',autosave:true,backTo:'/studio/'};
}
export const composeType=(search:string):ContentType|undefined=>{const type=new URLSearchParams(search).get('compose');return type==='moment'||type==='scene'?type:undefined;};
export const shareDestination=(entry:EntryContext,type:ContentType='moment')=>entry.origin==='webapp'?(type==='scene'&&entry.communityEntityId?entry.backTo:'/'):'/studio/';
export const shareDestinationLabel=(entry:EntryContext,type:ContentType)=>entry.origin==='studio'?'Studio':type==='scene'&&entry.communityEntityId?'your community':'Chatterloop Home';
export const entryQuery=(entry:EntryContext)=>entry.origin==='webapp'?`from=webapp&returnTo=${encodeURIComponent(entry.backTo)}${entry.communityEntityId?`&community=${encodeURIComponent(entry.communityEntityId)}`:''}${entry.profileTag?`&tagEntityId=${encodeURIComponent(entry.profileTag.entityId)}&tagHandle=${encodeURIComponent(entry.profileTag.handle)}`:''}`:'';
export const shouldWarnBeforeUnload=(state:{leaving:boolean;unsaved:boolean;busy:boolean;importing:boolean})=>!state.leaving&&(state.unsaved||state.busy||state.importing);
