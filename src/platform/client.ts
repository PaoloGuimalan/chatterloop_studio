import {decodePayload,nonce,signBody} from './protocol';
import type {TaggedEntity} from '../editor/model';
export interface Session {accountId:string;entityId:string;name:string;handle:string;canPublish:boolean;token:string;device:string;preview?:boolean}
export interface Config {hash:string;apiBase:string}
export interface SceneCommunity {entity_id:string;name:string;is_member:boolean;capabilities?:{can_submit_posts?:boolean}}
export class AuthenticationError extends Error {}
export function credentials(){return{token:localStorage.getItem('authtoken')||'',device:localStorage.getItem('device')||''};}
export function config():Config {
  const node=document.getElementById('studio-runtime');
  if(!node?.textContent)throw Error('Studio is temporarily unavailable.');
  const parsed=JSON.parse(node.textContent);if(!parsed.hash||!parsed.apiBase)throw Error('Studio is temporarily unavailable.');
  return parsed;
}
export function createClient(settings:Config,identity:{token:string;device:string}){
  async function authHeaders(){
    if(!identity.token||!identity.device)throw new AuthenticationError('Please sign in again.');
    const snapshot=credentials();
    if(snapshot.token!==identity.token||snapshot.device!==identity.device)throw new AuthenticationError('Your acting account changed.');
    let claims;try{claims=decodePayload(identity.token);}catch{throw new AuthenticationError('Please sign in again.');}
    return {'x-access-token':identity.token,'Device-Token':identity.device,'X-Nonce':await nonce(String(claims.userID),settings.hash)};
  }
  async function request(path:string,method='GET',body?:unknown,signal?:AbortSignal){
    const headers=await authHeaders();
    const timer=AbortSignal.timeout(30000);
    const response=await fetch(`${settings.apiBase}${path}`,{method,mode:'cors',credentials:'omit',headers:{...headers,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,signal:signal?AbortSignal.any([signal,timer]):timer});
    const result=await response.json().catch(()=>null);
    if(response.status===401||(response.ok&&path==='/auth/jwtchecker'&&result?.status===false)||(!response.ok&&result?.message?.includes('Device'))||result?.message==='jwt expired'||result?.message==='invalid signature')throw new AuthenticationError('Please sign in again.');
    if(!response.ok||result?.status===false)throw Error(result?.message||result?.error||'Request failed. Please try again.');
    return result;
  }
  async function session():Promise<Session>{
    const response=await request('/auth/jwtchecker');const current=response.result?.active_entity;
    if(!current?.id)throw Error('The current account could not be resolved.');
    const user=decodePayload(response.result.usertoken),claims=decodePayload(identity.token);
    return{accountId:String(claims.userID),entityId:current.id,name:current.name||user.fullname?.firstName||user.userID||'Your account',handle:current.slug||user.userID||'',canPublish:true,...identity};
  }
  async function requestUserService(path:string,signal?:AbortSignal){
    const headers=await authHeaders();
    const base=settings.apiBase.replace(/\/$/,'').replace(/\/rt$/,'/us');
    const timer=AbortSignal.timeout(30000);
    const response=await fetch(`${base}${path}`,{mode:'cors',credentials:'omit',headers,signal:signal?AbortSignal.any([signal,timer]):timer});
    if(response.status===401)throw new AuthenticationError('Please sign in again.');
    if(!response.ok)throw Error('Request failed. Please try again.');
    return response.json();
  }
  async function community(entityId:string,signal?:AbortSignal){
    const {result}=await requestUserService(`/api/realm/communities/${encodeURIComponent(entityId)}`,signal);
    if(result?.entity_id!==entityId)throw Error('This community could not be opened.');
    return result as SceneCommunity;
  }
  async function joinedCommunities(taggedIds:string[],signal:AbortSignal):Promise<SceneCommunity[]>{
    const params=new URLSearchParams({joined:'true',page_size:'100'});
    if(taggedIds.length)params.set('tagged_entities',taggedIds.join(','));
    const communities:SceneCommunity[]=[];
    for(let page=1;;page++){
      params.set('page',String(page));
      const {results,next}=await requestUserService(`/api/realm/communities?${params}`,signal);
      if(!Array.isArray(results)||results.length===0)break;
      communities.push(...results.filter((item):item is SceneCommunity=>
        item?.is_member===true&&item.capabilities?.can_submit_posts!==false&&
        typeof item.entity_id==='string'&&typeof item.name==='string'));
      if(!next)break;
    }
    return communities;
  }
  async function searchTaggableEntities(term:string,communityId?:string,signal?:AbortSignal):Promise<TaggedEntity[]>{
    const params=new URLSearchParams({page:'1',page_size:'15',types:'user,realm,bot',realm_types:'page'});
    if(communityId)params.set('community_entity_id',communityId);
    const {results}=await requestUserService(`/api/entity/search/${encodeURIComponent(term)}/?${params}`,signal);
    return Array.isArray(results)?results.filter((item):item is TaggedEntity=>
      typeof item?.entity_id==='string'&&typeof item?.display_name==='string'):[];
  }
  return{request,session,community,joinedCommunities,searchTaggableEntities,sign:(value:Record<string,unknown>)=>signBody(value,settings.hash)};
}
export type Client=ReturnType<typeof createClient>;
