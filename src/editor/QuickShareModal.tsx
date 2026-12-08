import {useEffect,useRef,useState} from 'react';
import {ArrowUpRight,Clapperboard,ImagePlus,X,Upload,Loader2} from 'lucide-react';
import {Avatar} from '../App';
import type {Client,SceneCommunity,Session} from '../platform/client';
import type {EntryContext} from '../platform/entry';
import {AuthenticationError} from '../platform/client';
import {publishProject} from '../platform/publish';
import {durationLabel,type PublishingLimit} from '../platform/mediaConfig';
import {failureMessage} from '../platform/errors';
import {importAsset,posterFromVideo} from '../engine/media';
import {probeMedia,cancelRender} from '../engine/render';
import {PublishRender} from '../engine/share';
import {quickProject} from './quickProject';
import {contentLabel,duration,type Project,type PublishForm,type ContentType} from './model';
import './quick-share.css';
import ShareSuccess from './ShareSuccess';
import SceneTagsField from './SceneTagsField';
import SceneDestinationField from './SceneDestinationField';

export default function QuickShareModal({session,client,type,limit,communityEntityId:initialCommunityId,communityName:initialCommunityName,profileTag,destination,onClose,onEdit,onShared}:{session:Session;client?:Client;type:ContentType;limit:PublishingLimit;communityEntityId?:string;communityName?:string;profileTag?:EntryContext['profileTag'];destination:string;onClose:()=>void;onEdit:(project:Project)=>void;onShared:(pending:boolean)=>void}){
  const [project,setProject]=useState<Project>(),[mediaUrl,setMediaUrl]=useState(''),[thumbnail,setThumbnail]=useState('');
  const [form,setForm]=useState<PublishForm>({caption:'',privacy:'connections',allowReplies:true});
  const [communityEntityId,setCommunityEntityId]=useState(initialCommunityId),[chosenCommunity,setChosenCommunity]=useState<SceneCommunity>();
  const communityName=chosenCommunity?.name??(communityEntityId===initialCommunityId?initialCommunityName:undefined);
  const tagEntityId=type==='scene'?profileTag?.entityId:undefined,tagHandle=profileTag?.handle;
  const [resolvingTag,setResolvingTag]=useState(!!tagEntityId&&!session.preview),[tagError,setTagError]=useState('');
  const [busy,setBusy]=useState(false),[opening,setOpening]=useState(false),[error,setError]=useState(''),[label,setLabel]=useState(''),[progress,setProgress]=useState(0),[drag,setDrag]=useState(false);
  const [shared,setShared]=useState<{pending:boolean}>();
  const labelType=contentLabel(type),maxDuration=durationLabel(limit.maxSeconds),tooLong=!!project&&duration(project)>limit.maxSeconds,inCommunity=type==='scene'&&!!communityEntityId;
  const input=useRef<HTMLInputElement>(null),panel=useRef<HTMLElement>(null),job=useRef(new PublishRender()),controller=useRef<AbortController>(),run=useRef(0),locked=useRef(false),close=useRef(onClose);
  close.current=onClose;
  useEffect(()=>{
    if(!client||!tagEntityId||!tagHandle)return;
    const abort=new AbortController();
    const query=`@${tagHandle.replace(/^@/,'')}`;
    void client.searchTaggableEntities(query,undefined,abort.signal).then(results=>{
      if(abort.signal.aborted)return;
      const owner=results.find(entity=>entity.entity_id===tagEntityId);
      if(!owner){setTagError('This profile could not be tagged.');return;}
      setForm(previous=>({...previous,tagged:[owner,...(previous.tagged??[]).filter(entity=>entity.entity_id!==tagEntityId)]}));
    }).catch(()=>{
      if(!abort.signal.aborted)setTagError('This profile could not be tagged.');
    }).finally(()=>{if(!abort.signal.aborted)setResolvingTag(false);});
    return()=>abort.abort();
  },[client,tagEntityId,tagHandle]);
  useEffect(()=>()=>{run.current++;controller.current?.abort();cancelRender();job.current.clear();},[]);
  useEffect(()=>{const before=document.activeElement as HTMLElement,overflow=document.body.style.overflow;document.body.style.overflow='hidden';panel.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const key=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!locked.current&&!shared){event.preventDefault();close.current();}if(event.key!=='Tab')return;const controls=[...panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled)')??[]].filter(node=>node.getClientRects().length);const first=controls[0],last=controls.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}};
    document.addEventListener('keydown',key);return()=>{document.removeEventListener('keydown',key);document.body.style.overflow=overflow;if(before?.isConnected)before.focus();};
  },[shared]);
  useEffect(()=>{if(!project)return;const url=URL.createObjectURL(project.assets[0].file);setMediaUrl(url);return()=>URL.revokeObjectURL(url);},[project]);
  useEffect(()=>{if(!project||project.assets[0].kind!=='video'){setThumbnail('');return;}const asset=project.assets[0],abort=new AbortController();let url='';
    void posterFromVideo(asset.file,Math.max(1,Math.round(asset.width*Math.min(1,720/asset.height))),Math.min(720,asset.height),abort.signal).then(blob=>{if(!abort.signal.aborted){url=URL.createObjectURL(blob);setThumbnail(url);}}).catch(()=>{});
    return()=>{abort.abort();if(url)URL.revokeObjectURL(url);setThumbnail('');};
  },[project]);
  async function choose(files:FileList|null){
    if(!files?.length||locked.current)return;if(files.length!==1){setError('Choose one photo or video, or combine media in Studio Editor.');return;}
    locked.current=true;setOpening(true);setProject(undefined);job.current.clear();setError('');setLabel('Opening your media…');const id=++run.current;
    try{const asset=await importAsset(files[0]);if(id!==run.current)return;
      const draft=quickProject(session,asset,type,communityEntityId);
      if(asset.kind==='video')Object.assign(asset,await probeMedia(asset,import.meta.env.BASE_URL,setLabel));
      if(id!==run.current)return;job.current.clear();setProject(draft);
    }catch(e){if(id===run.current)setError(failureMessage(e,'The media could not be opened.'));}finally{if(id===run.current){locked.current=false;setOpening(false);if(input.current)input.current.value='';}}
  }
  function cancel(){run.current++;controller.current?.abort();cancelRender();locked.current=false;setBusy(false);setOpening(false);setLabel('Cancelled');}
  async function share(){
    if(!project||!client||session.preview||locked.current||tooLong||resolvingTag)return;locked.current=true;setBusy(true);setError('');setProgress(0);controller.current=new AbortController();const id=++run.current,signal=controller.current.signal;
    try{const output=await job.current.prepare(project,{edge:1080,limit,handle:session.handle,base:import.meta.env.BASE_URL,signal,onProgress:(p,text)=>{if(id===run.current){setProgress(p*.7);setLabel(text);}}});
      signal.throwIfAborted();setLabel(`Uploading your ${labelType}…`);
      const result=await publishProject(client,session,{...project,communityEntityId},output,form,signal,p=>{if(id===run.current)setProgress(.7+p*.3);},limit);if(id===run.current&&!signal.aborted)setShared({pending:type==='scene'&&result.result?.approval===0});
    }catch(e){if(id===run.current&&!signal.aborted){if(e instanceof AuthenticationError)location.replace('/login');else setError(failureMessage(e,`Your ${labelType} could not be shared. Please retry.`));}}finally{if(id===run.current){locked.current=false;setBusy(false);}}
  }
  if(shared)return <ShareSuccess onContinue={()=>onShared(shared.pending)} destination={destination} type={type} pending={shared.pending}/>;
  return <div className="modal-backdrop"><section ref={panel} className="modal quick-share" role="dialog" aria-modal="true" aria-labelledby="quick-title">
    <div className="quick-preview" onDragOver={e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();setDrag(true);}}} onDragLeave={()=>setDrag(false)} onDrop={e=>{if(!e.dataTransfer.types.includes('Files'))return;e.preventDefault();setDrag(false);void choose(e.dataTransfer.files);}} data-drag={drag}>
      <div className="quick-identity">{!form.isAnonymous&&<Avatar session={session}/>}<strong>{form.isAnonymous?'Anonymous member':`Your ${labelType}`}</strong></div>
      {project&&mediaUrl?(project.assets[0].kind==='image'?<img src={mediaUrl} alt={`Your selected ${labelType}`}/>:<video src={mediaUrl} poster={thumbnail||undefined} playsInline preload="metadata"/>):<div className="quick-placeholder"><Upload size={30}/><p>Drop a photo or video here</p><span>Share up to {maxDuration} · Trim longer videos in Studio</span></div>}
      <button className="quick-choose" disabled={busy||opening} onClick={()=>input.current?.click()}><ImagePlus size={17}/> {project?'Choose another file':'Choose media'}</button>
    </div>
    <div className="quick-details"><div className="section-heading"><h2 id="quick-title">Create {labelType}</h2><button className="icon-button" aria-label={`Close Create ${labelType}`} disabled={busy||opening} onClick={onClose}><X size={19}/></button></div>
      <input hidden type="file" ref={input} accept="image/*,video/*" onChange={e=>void choose(e.target.files)}/>
      {tooLong&&<p className="quick-duration-warning" role="alert">This video is longer than {maxDuration}. Open Studio Editor to trim it before sharing.</p>}
      <label className="field"><span>{type==='moment'?`Caption · ${[...form.caption].length}/120`:'Caption'}</span><textarea rows={3} placeholder="Say something about it…" disabled={busy||opening} value={form.caption} onChange={e=>setForm({...form,caption:type==='moment'?[...e.target.value].slice(0,120).join(''):e.target.value})}/></label>
      {type==='scene'&&<SceneDestinationField client={client} communityId={communityEntityId} communityName={communityName}
        tagged={form.tagged??[]} disabled={busy||opening||resolvingTag} onChange={community=>{
          setChosenCommunity(community);setCommunityEntityId(community?.entity_id);
          setForm(previous=>({...previous,isAnonymous:false}));
        }}/>}
      {inCommunity?<label className="check-field"><input type="checkbox" disabled={busy||opening} checked={form.isAnonymous??false} onChange={e=>setForm({...form,isAnonymous:e.target.checked})}/>Post anonymously</label>:<label className="field"><span>Who can see this?</span><select disabled={busy||opening} value={form.privacy} onChange={e=>setForm({...form,privacy:e.target.value as PublishForm['privacy']})}><option value="public">Public · Anyone on Chatterloop</option><option value="connections">Contacts · People in your contacts</option>{type==='scene'&&<option value="private">Only me</option>}</select></label>}
      {type==='scene'&&client&&<SceneTagsField client={client} communityId={communityEntityId} value={form.tagged??[]}
        disabled={busy||opening||resolvingTag} onChange={tagged=>setForm(previous=>({...previous,tagged}))}/>}
      {tagError&&<p className="help-text" role="status">{tagError}</p>}
      {type==='moment'&&<label className="check-field"><input type="checkbox" disabled={busy||opening} checked={form.allowReplies} onChange={e=>setForm({...form,allowReplies:e.target.checked})}/>Allow replies &amp; reactions</label>}
      <button className="quick-edit" disabled={!project||busy||opening||resolvingTag} onClick={()=>project&&onEdit({...project,communityEntityId,publishForm:form})}><Clapperboard size={17}/><span>Edit in Studio<small>Add text, layers, music and finishing touches</small></span></button>
      {error&&<p className="error-message" role="alert">{error}</p>}{(busy||opening)&&<div className={`progress-status${opening&&!busy?' opening-status':''}`} role="status">{busy?<progress max={1} value={progress}/>:<Loader2 size={16} className="spin"/>}<span>{label}{busy?` · ${Math.round(progress*100)}%`:''}</span></div>}
      <div className="quick-footer">{type==='moment'&&<small>Disappears from the feed after 24 hours</small>}<div className="modal-actions">{busy||opening?<button onClick={cancel}>Cancel</button>:<><button onClick={onClose}>Cancel</button><button className="primary" disabled={!project||!client||session.preview||tooLong||resolvingTag} onClick={()=>void share()}><ArrowUpRight size={16}/>{error?'Retry sharing':`Share ${labelType}`}</button></>}</div></div>
    </div>
  </section></div>;
}
