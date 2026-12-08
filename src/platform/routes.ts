import type {ContentType} from '../editor/model';
type StudioRoute={kind:'home'|'missing'}|{kind:'new'|'edit';contentType:ContentType}|{kind:'draft';contentType:ContentType;id:string};
export function route(path:string):StudioRoute{
  path=path.split(/[?#]/)[0];
  if(path==='/studio'||path==='/studio/')return{kind:'home'};
  const match=path.match(/^\/studio\/(moment|scene)s\/(new|edit|drafts\/([a-zA-Z0-9-]+))$/);
  if(!match)return{kind:'missing'};
  const contentType=match[1] as ContentType;
  return match[3]?{kind:'draft',contentType,id:match[3]}:{kind:match[2] as 'new'|'edit',contentType};
}
export const projectPath=(contentType:ContentType,path:string)=>`/studio/${contentType}s/${path}`;
export const navigate=(path:string)=>{if(new URLSearchParams(location.search).get('preview')==='1'&&!new URLSearchParams(path.split('?')[1]).has('preview'))path+=`${path.includes('?')?'&':'?'}preview=1`;history.pushState({},'',path);window.dispatchEvent(new PopStateEvent('popstate'));};
export const leaveStudio=(path:string)=>{if(path==='/studio/'||path.startsWith('/studio/'))navigate(path);else location.replace(path);};
