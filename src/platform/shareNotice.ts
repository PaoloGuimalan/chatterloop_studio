import type {ContentType} from '../editor/model';
type Destination='studio'|'webapp';
export const publicationMessage=(type:ContentType,pending=false)=>type==='moment'?'Your Moment is live for 24 hours.':pending?'Your Scene was submitted for approval.':'Your Scene is live.';
export function rememberShared(type:ContentType,entityId:string,destination:Destination,pending=false,now=Date.now()){
  try{sessionStorage.setItem(`chatterloop:studio:${type}-shared`,JSON.stringify({version:1,entityId,destination,createdAt:now,...(pending?{pending}:{})}));}catch{/* The success dialog still confirms publication when storage is blocked. */}
}
export function consumeShared(type:ContentType,entityId:string,destination:Destination,now=Date.now()):string|null{
  try{const key=`chatterloop:studio:${type}-shared`,raw=sessionStorage.getItem(key);if(!raw)return null;sessionStorage.removeItem(key);const notice=JSON.parse(raw);
    return notice.version===1&&notice.entityId===entityId&&notice.destination===destination&&Number.isFinite(notice.createdAt)&&now>=notice.createdAt&&now-notice.createdAt<=300000?publicationMessage(type,notice.pending===true):null;
  }catch{return null;}
}
