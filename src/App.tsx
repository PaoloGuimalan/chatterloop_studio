import {useEffect,useRef,useState,useCallback} from 'react';
import {Plus,SunMoon,Trash2,Film,Home,CheckCircle2,X} from 'lucide-react';
import StudioIcon from './StudioIcon';
import SessionGate from './SessionGate';
import {config,credentials,createClient,AuthenticationError,type Session,type Client} from './platform/client';
import {avatarBlob,listDrafts,loadDraft,removeDraft,saveDraft} from './platform/storage';
import {route,navigate,leaveStudio,projectPath} from './platform/routes';
import {composeType,entryContext,entryQuery,shareDestination,shareDestinationLabel} from './platform/entry';
import {defaultPublishingLimits,publishingLimits,type PublishingLimits} from './platform/mediaConfig';
import {cancelRender} from './engine/render';
import {contentLabel,newProject,type Project} from './editor/model';
import Editor from './editor/Editor';
import QuickShareModal from './editor/QuickShareModal';
import {rememberShared,consumeShared} from './platform/shareNotice';
import {appVersion} from './platform/version';

export function Brand({onNavigate}:{onNavigate?:()=>void}={}){return <a className="brand" href="/studio/" onClick={e=>{e.preventDefault();if(onNavigate)onNavigate();else navigate('/studio/');}}><span className="brand-icon"><StudioIcon size={22}/></span><strong>chatterloop<span>studio</span></strong></a>;}
export function Avatar({session}:{session:Session}){
  const [photo,setPhoto]=useState('');
  useEffect(()=>{let live=true,url='';setPhoto('');void avatarBlob(session.entityId).then(blob=>{if(live&&blob){url=URL.createObjectURL(blob);setPhoto(url);}}).catch(()=>{});return()=>{live=false;if(url)URL.revokeObjectURL(url);};},[session.entityId]);
  const words=session.name.trim().split(/\s+/);const initials=(words.length>1?words.slice(0,2).map(word=>word[0]).join(''):session.name.slice(0,2)).toUpperCase();
  return <span className="avatar" title={session.name}>{photo?<img alt={session.name} src={photo}/>:initials}</span>;
}
export default function App(){
  const [path,setPath]=useState(location.pathname+location.search),[session,setSession]=useState<Session>(),[client,setClient]=useState<Client>(),[error,setError]=useState(''),[attempt,setAttempt]=useState(0);
  const [dark,setDark]=useState(()=>localStorage.getItem('cl_theme')==='dark'||(!localStorage.getItem('cl_theme')&&matchMedia('(prefers-color-scheme: dark)').matches));
  const [project,setProject]=useState<Project>(),[drafts,setDrafts]=useState<Project[]>([]),[loading,setLoading]=useState(true);
  const [deleteTarget,setDeleteTarget]=useState<Project>(),[deleting,setDeleting]=useState(false);const creating=useRef<Project>();
  const [temporary,setTemporary]=useState<Project>();const exitGuard=useRef<()=>boolean>(),latestPath=useRef(path);latestPath.current=path;
  const [notice,setNotice]=useState('');
  const [mediaConfig,setMediaConfig]=useState<{client:Client;limits:PublishingLimits}>();
  const limits=mediaConfig?.client===client?mediaConfig?.limits??defaultPublishingLimits:defaultPublishingLimits;
  const publishingClient=mediaConfig?.client===client?client:undefined;
  const registerExitGuard=useCallback((guard:(()=>boolean)|undefined)=>{exitGuard.current=guard;},[]);
  const search=path.includes('?')?path.slice(path.indexOf('?')):'',entry=entryContext(search),composing=composeType(search),current=route(path);
  const communityId=current.kind==='home'&&composing==='scene'?entry.communityEntityId:project?.communityEntityId;
  const [community,setCommunity]=useState<{entity_id:string;name:string}>();
  const preview=import.meta.env.DEV&&new URLSearchParams(location.search).get('preview')==='1';
  useEffect(()=>{document.documentElement.dataset.theme=dark?'dark':'light';localStorage.setItem('cl_theme',dark?'dark':'light');},[dark]);
  useEffect(()=>{if(session&&current.kind==='home'&&!composing){const message=consumeShared('scene',session.entityId,'studio')??consumeShared('moment',session.entityId,'studio');if(message)setNotice(message);}},[session,path,composing]);
  useEffect(()=>{if(!notice)return;const timer=setTimeout(()=>setNotice(''),6000);return()=>clearTimeout(timer);},[notice]);
  useEffect(()=>{
    if(!client)return;
    const controller=new AbortController();
    const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(5000)]);
    void client.request('/media/config','GET',undefined,signal).then(result=>publishingLimits(result?.limits)).catch(()=>defaultPublishingLimits).then(limits=>{if(!controller.signal.aborted)setMediaConfig({client,limits});});
    return()=>controller.abort();
  },[client]);
  useEffect(()=>{
    setCommunity(undefined);if(!client||!communityId)return;
    const controller=new AbortController();
    void client.community(communityId,controller.signal).then(result=>{if(!controller.signal.aborted)setCommunity(result);}).catch(()=>{});
    return()=>controller.abort();
  },[client,communityId]);
  useEffect(()=>{const onPop=()=>{if(exitGuard.current&&!exitGuard.current()){history.pushState({},'',latestPath.current);return;}setPath(location.pathname+location.search);setError('');};addEventListener('popstate',onPop);return()=>removeEventListener('popstate',onPop);},[]);
  useEffect(()=>{
    let live=true;setError('');setLoading(true);setSession(undefined);setClient(undefined);const initial=credentials();
    if(preview){setSession({accountId:'local-preview',entityId:'preview-entity',token:'',device:'',name:'Preview',handle:'preview',canPublish:false,preview:true});return()=>{live=false;};}
    if(!initial.token||!initial.device){location.replace('/login');return;}
    try{const api=createClient(config(),initial);void api.session().then(value=>{if(live){setClient(api);setSession(value);}}).catch(e=>{if(live){if(e instanceof AuthenticationError)location.replace('/login');else{setError(e.message);setLoading(false);}}});}catch(e){setError((e as Error).message);setLoading(false);}
    const changed=()=>{const next=credentials();if(next.token!==initial.token||next.device!==initial.device){exitGuard.current=undefined;cancelRender();setTemporary(undefined);setSession(undefined);setClient(undefined);setProject(undefined);setError('');setLoading(true);navigate('/studio/');setAttempt(value=>value+1);}};
    addEventListener('storage',changed);addEventListener('focus',changed);
    return()=>{live=false;removeEventListener('storage',changed);removeEventListener('focus',changed);};
  },[attempt,preview]);
  useEffect(()=>{
    if(!session)return;let live=true;setLoading(true);setProject(undefined);const current=route(path);
    if(current.kind!=='new'||creating.current?.contentType!==current.contentType)creating.current=undefined;
    const load=async()=>{
      if(current.kind==='home')setDrafts(await listDrafts(session));
      else if(current.kind==='new'){
        const fresh=creating.current??=newProject(session,current.contentType);await saveDraft(fresh);if(live){const destination=`${projectPath(fresh.contentType,`drafts/${fresh.id}`)}${preview?'?preview=1':''}`;history.replaceState({},'',destination);setPath(destination);}
      }else if(current.kind==='draft'){const draft=await loadDraft(current.id,session);if(draft.contentType!==current.contentType)throw Error('This draft does not match the project type.');if(live)setProject(draft);}
      else if(current.kind==='edit'){
        if(temporary?.contentType===current.contentType){if(live)setProject(temporary);}else{const query=entryQuery(entry),destination=`/studio/?compose=${current.contentType}${query?`&${query}`:''}${preview?'&preview=1':''}`;history.replaceState({},'',destination);if(live)setPath(destination);}
      }
    };
    void load().catch(e=>{if(live)setError(e.message);}).finally(()=>{if(live)setLoading(false);});return()=>{live=false;};
  },[path,session,attempt,temporary]);
  function retryAuthentication(){setSession(undefined);setClient(undefined);setError('');setLoading(true);setAttempt(value=>value+1);}
  const themeButton=<button className="icon-button" aria-label={dark?'Use light theme':'Use dark theme'} title="Change theme" onClick={()=>setDark(!dark)}><SunMoon size={18}/></button>;
  const communityName=community&&community.entity_id===communityId?community.name:undefined;
  if(session&&project&&!loading)return <Editor key={project.id} initial={project} session={session} client={publishingClient} themeButton={themeButton} limit={limits[project.contentType]} communityName={communityName} entry={current.kind==='edit'?{...entry,autosave:false}:entryContext('')} registerExitGuard={registerExitGuard} onExit={()=>{if(entry.origin==='studio')setTemporary(undefined);}}/>;
  return <SessionGate authenticated={!!session} error={error} onRetry={retryAuthentication}><div className="landing"><header className="app-header"><Brand/><div className="header-actions"><a className="home-link" href="/" title="Chatterloop Home"><Home size={16}/><span>Home</span></a>{themeButton}{session&&<Avatar session={session}/>}</div></header>
    <main className="landing-content">{preview&&<p className="preview-badge">Local design preview · publishing disabled</p>}
      {error?<section className="empty-state"><h1>Studio couldn’t open</h1><p role="alert">{error}</p><button className="primary" onClick={retryAuthentication}>Try again</button><button onClick={()=>navigate('/studio/')}>Back to Studio</button></section>:loading?<section className="empty-state"><span className="spinner"/><p>Opening your studio…</p></section>:current.kind==='missing'?<section className="empty-state"><h1>This project path isn’t available</h1><button onClick={()=>navigate('/studio/')}>Back to Studio</button></section>:<>
        <div className="welcome"><div><p className="eyebrow">YOUR CREATIVE SPACE</p><h1>A little moment. Your whole story.</h1><p>Bring your photos, clips and ideas together.</p></div><StudioIcon size={58}/></div>
        <div className="creation-options"><button className="create-card" onClick={()=>navigate(projectPath('moment','new'))}><span className="create-symbol"><Plus/></span><strong>Create a Moment</strong><span>Photos, video, text and music</span></button><button className="create-card" onClick={()=>navigate(projectPath('scene','new'))}><span className="create-symbol"><Film/></span><strong>Create a Scene</strong><span>Video posts for the feed</span></button></div>
        <div className="section-heading"><h2>Your drafts</h2><span>Saved on this device</span></div>
        {!drafts.length?<div className="draft-empty">Create a Moment or Scene to start a draft.</div>:<div className="draft-grid">{drafts.map(draft=><article key={draft.id} className="draft-card"><button onClick={()=>navigate(projectPath(draft.contentType,`drafts/${draft.id}`))}><StudioIcon size={28}/><strong>{draft.name}</strong><span>{new Date(draft.updatedAt).toLocaleDateString()} · {contentLabel(draft.contentType)}</span></button><button className="icon-button" title={`Delete ${draft.name}`} aria-label={`Delete ${draft.name}`} onClick={()=>setDeleteTarget(draft)}><Trash2 size={15}/></button></article>)}</div>}
      </>}
    </main>{notice&&<div className="studio-success-alert" role="status"><div className="studio-success-header"><CheckCircle2 size={25} fill="#fff" stroke="#45ef56" aria-hidden="true"/><strong>Success</strong><button aria-label="Dismiss success message" onClick={()=>setNotice('')}><X size={20}/></button></div><p>{notice}</p></div>}<footer className="landing-footer"><span>Chatterloop Studio · Make it yours.</span><span className="app-version">{appVersion()}</span></footer>
    {session&&!loading&&!error&&current.kind==='home'&&composing&&<QuickShareModal key={`${composing}:${communityId??''}:${entry.profileTag?.entityId??''}`} session={session} client={publishingClient} type={composing} limit={limits[composing]} communityEntityId={communityId} communityName={communityName} profileTag={entry.profileTag} destination={shareDestinationLabel(entry,composing)} onClose={()=>leaveStudio(entry.backTo)} onShared={pending=>{rememberShared(composing,session.entityId,entry.origin,pending);leaveStudio(shareDestination(entry,composing));}} onEdit={value=>{setTemporary(value);const query=entryQuery(entry);navigate(projectPath(composing,`edit${query?`?${query}`:''}`));}}/>}
    {deleteTarget&&<div className="modal-backdrop"><section className="modal" role="dialog" aria-modal="true" aria-labelledby="delete-title"><h2 id="delete-title">Delete this draft?</h2><p className="help-text">“{deleteTarget.name}” and its imported media will be removed from this device. This cannot be undone.</p><div className="modal-actions"><button autoFocus disabled={deleting} onClick={()=>setDeleteTarget(undefined)}>Cancel</button><button className="primary" disabled={deleting} onClick={()=>{setDeleting(true);void removeDraft(deleteTarget.id,session!).then(()=>{setDrafts(items=>items.filter(d=>d.id!==deleteTarget.id));setDeleteTarget(undefined);}).catch(e=>{setError(e.message);setDeleteTarget(undefined);}).finally(()=>setDeleting(false));}}>Delete draft</button></div></section></div>}</div></SessionGate>;}
