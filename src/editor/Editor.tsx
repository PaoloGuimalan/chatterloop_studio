import {useEffect,useRef,useState,type ReactNode,type CSSProperties} from 'react';
import {Image as ImageIcon,Type,Layers,Music,BoxSelect as SquareDashed,ArrowLeft,Plus,Download,ArrowUpRight,Undo2,Redo2,Check,Loader2,X,HardDrive} from 'lucide-react';
import EditorHeader from './EditorHeader';
import Timeline,{type Selection,type TimelineAction} from './Timeline';
import Properties from './Properties';
import {completeGesture,type EditHistory} from './history';
import {normalizeProject,insertionTime,insertClips,placeItem,removeItem,slideItem,resizeItem,splitItem,duplicateTimelineItem,liftClip,dropLayer,restackItem,anchorItem,reorderClip,moveItem,orderedOverlays,withAutoFades,type TimelineKind,type Pick} from './timelineRules';
import {fillScale,defaultScale} from './geometry';
import {type Session,type Client,type SceneCommunity,AuthenticationError} from '../platform/client';
import {saveDraft,removeDraft} from '../platform/storage';
import {leaveStudio} from '../platform/routes';
import {entryContext,shareDestination,shareDestinationLabel,shouldWarnBeforeUnload,type EntryContext} from '../platform/entry';
import {publishProject} from '../platform/publish';
import {trimToShare,type PublishingLimit} from '../platform/mediaConfig';
import {failureMessage} from '../platform/errors';
import {importAsset} from '../engine/media';
import {loadEngine,render,cancelRender,probeMedia} from '../engine/render';
import {PublishRender} from '../engine/share';
import {rememberShared} from '../platform/shareNotice';
import SceneTagsField from './SceneTagsField';
import SceneDestinationField from './SceneDestinationField';
import ShareSuccess from './ShareSuccess';
import {contentLabel,duration,exportFrameRate,uid,clipFor,validateProject,type Project,type Asset,type TextLayer,type PublishForm,type TaggedEntity} from './model';
import Preview,{timecode} from './Preview';

type Tab='Media'|'Text'|'Layers'|'Audio'|'Canvas';
const tabs=[{name:'Media' as Tab,Icon:ImageIcon},{name:'Text' as Tab,Icon:Type},{name:'Layers' as Tab,Icon:Layers},{name:'Audio' as Tab,Icon:Music},{name:'Canvas' as Tab,Icon:SquareDashed}];
function useUrls(assets:Asset[]){const [urls,setUrls]=useState<Record<string,string>>({});useEffect(()=>{const next=Object.fromEntries(assets.map(asset=>[asset.id,URL.createObjectURL(asset.file)]));setUrls(next);return()=>Object.values(next).forEach(URL.revokeObjectURL);},[assets]);return urls;}

export default function Editor({initial,session,client,themeButton,limit,communityName:initialCommunityName,entry=entryContext(''),registerExitGuard,onExit}:{initial:Project;session:Session;client?:Client;themeButton:ReactNode;limit:PublishingLimit;communityName?:string;entry?:EntryContext;registerExitGuard?:(guard:(()=>boolean)|undefined)=>void;onExit?:()=>void}){
  const [history,setHistory]=useState(()=>({past:[] as Project[],now:normalizeProject(initial),future:[] as Project[]})),project=history.now,latest=useRef(project);latest.current=project;
  const [communityEntityId,setCommunityEntityId]=useState(initial.communityEntityId),[chosenCommunity,setChosenCommunity]=useState<SceneCommunity>();
  const destinationId=useRef(communityEntityId);destinationId.current=communityEntityId;
  const communityName=chosenCommunity?.name??(communityEntityId===initial.communityEntityId?initialCommunityName:undefined);
  const type=project.contentType,label=contentLabel(type),inCommunity=type==='scene'&&!!communityEntityId;
  const trimMessage=trimToShare(type,limit);
  const [exportFile,setExportFile]=useState<{url:string;name:string}|null>(null),downloadLink=useRef<HTMLAnchorElement>(null);
  useEffect(()=>{if(!exportFile)return;downloadLink.current?.click();return()=>URL.revokeObjectURL(exportFile.url);},[exportFile]);
  const [timelineHeight,setTimelineHeight]=useState(275),[focusPreview,setFocusPreview]=useState(false);
  const gesture=useRef<EditHistory>(),importTarget=useRef<Exclude<TimelineKind,'texts'>>('clips'),mutedLevels=useRef(new Map<string,number>());
  const [tab,setTab]=useState<Tab>('Media'),[selection,setSelection]=useState<Selection>(null),[time,setTime]=useState(0),[playing,setPlaying]=useState(false),[saved,setSaved]=useState('Saving…'),[error,setError]=useState(''),[importing,setImporting]=useState(false),[engineState,setEngineState]=useState('Loading engine…');
  const [importLabel,setImportLabel]=useState('Opening files…'),importRun=useRef(0);
  const [dialog,setDialog]=useState<'export'|'share'|null>(null),[busy,setBusy]=useState(false),[progress,setProgress]=useState(0),[progressLabel,setProgressLabel]=useState(''),[edge,setEdge]=useState<720|1080>(720),[caption,setCaption]=useState(initial.publishForm?.caption??''),[privacy,setPrivacy]=useState<PublishForm['privacy']>(initial.publishForm?.privacy??'public'),[allowReplies,setAllowReplies]=useState(initial.publishForm?.allowReplies??true),[success,setSuccess]=useState('');
  const [leaveOpen,setLeaveOpen]=useState(false),[leavingBusy,setLeavingBusy]=useState(false),[dragging,setDragging]=useState(false),persistAllowed=useRef(entry.autosave),leaving=useRef(false),executeLock=useRef(false),shareJob=useRef(new PublishRender());
  const [shared,setShared]=useState<{pending:boolean}>(),[isAnonymous,setAnonymous]=useState(initial.publishForm?.isAnonymous??false);
  const [tagged,setTagged]=useState(initial.publishForm?.tagged??[]),[tagsOpen,setTagsOpen]=useState(false);
  function updateTags(value:TaggedEntity[]){dirty.current=true;setTagged(value);}
  function updateDestination(community?:SceneCommunity){
    dirty.current=true;setChosenCommunity(community);setCommunityEntityId(community?.entity_id);setAnonymous(false);
  }
  const latestForm=useRef<PublishForm>({caption,privacy,allowReplies});latestForm.current={caption,privacy,allowReplies,...(inCommunity?{isAnonymous}:{}),...(type==='scene'?{tagged}:{})};
  function draftWithPublishSettings(){
    const draft=latest.current;
    return {...draft,...(draft.contentType==='scene'?{communityEntityId:destinationId.current}:{}),publishForm:latestForm.current};
  }
  const controller=useRef<AbortController>(),fileInput=useRef<HTMLInputElement>(null),saveTimer=useRef<ReturnType<typeof setTimeout>>(),runId=useRef(0),mounted=useRef(true),dirty=useRef(false);const urls=useUrls(project.assets),total=duration(project);
  const selected=selection?project[selection.kind].find(item=>item.id===selection.id):undefined;
  const selectedAsset=selected&&'assetId'in selected?project.assets.find(a=>a.id===selected.assetId):undefined;
  function change(update:(value:Project)=>Project){const grouped=!!gesture.current;dirty.current=true;setError('');setHistory(h=>{const next=update(h.now);return next===h.now?h:{past:grouped?h.past:[...h.past,h.now].slice(-30),now:{...withAutoFades(next),updatedAt:Date.now()},future:[]};});}
  function beginGesture(){setPlaying(false);if(!gesture.current)gesture.current={...history,now:latest.current};}
  function endGesture(cancel=false){const before=gesture.current;gesture.current=undefined;if(!before)return;setHistory(h=>completeGesture(h,before,cancel));}
  function patchItem(pick:Pick,patch:Record<string,unknown>){change(p=>{
    const item=p[pick.kind].find(x=>x.id===pick.id);if(!item)return p;
    if(typeof patch.start==='number')return slideItem(p,pick.kind,pick.id,patch.start-item.start);
    if(typeof patch.duration==='number')return resizeItem(p,pick.kind,pick.id,'tail',patch.duration-item.duration);
    if(typeof patch.trimStart==='number'&&'trimStart'in item)return resizeItem(p,pick.kind,pick.id,'head',patch.trimStart-item.trimStart);
    if(typeof patch.lane==='number')return moveItem(p,pick.kind,pick.id,item.start,patch.lane);
    return {...p,[pick.kind]:p[pick.kind].map(x=>x.id===pick.id?{...x,...patch,...('fadeIn'in patch||'fadeOut'in patch?{autoFades:false}:{})}:x)};
  });}
  function updateSelected(patch:Record<string,unknown>){if(selection)patchItem(selection,patch);}
  function action(name:TimelineAction){if(!selection)return;setPlaying(false);const pick=selection;
    if(name==='delete'){change(p=>removeItem(p,pick.kind,pick.id));setSelection(null);}
    else if(name==='split'){const next=splitItem(project,pick.kind,pick.id,time);if(next===project)setError('Move the playhead inside the selected item, at least half a second from each end.');else change(()=>next);}
    else if(name==='duplicate'){const next=duplicateTimelineItem(project,pick.kind,pick.id),copy=next[pick.kind].find(x=>!project[pick.kind].some(y=>y.id===x.id));change(()=>next);if(copy)setSelection({kind:pick.kind,id:copy.id});}
    else if(name==='lift'&&pick.kind==='clips'){change(p=>liftClip(p,pick.id));setSelection({kind:'layers',id:pick.id});}
    else if(name==='main'&&pick.kind==='layers'){const next=dropLayer(project,pick.id);change(()=>next);setSelection({kind:'clips',id:pick.id});setTime(next.clips.find(x=>x.id===pick.id)!.start);}
    else if((name==='forward'||name==='backward')&&(pick.kind==='layers'||pick.kind==='texts'))change(p=>restackItem(p,pick.kind as 'layers'|'texts',pick.id,name==='forward'));
    else if(name==='previous'||name==='next')change(p=>anchorItem(p,pick.kind,pick.id,name==='next'));
    else if((name==='earlier'||name==='later')&&pick.kind==='clips'){const i=project.clips.findIndex(x=>x.id===pick.id);change(p=>reorderClip(p,pick.id,Math.max(0,Math.min(p.clips.length-1,i+(name==='earlier'?-1:1)))));}
    else if(name==='mute'&&selected&&'volume'in selected){if(selected.volume)mutedLevels.current.set(pick.id,selected.volume);updateSelected({volume:selected.volume?0:mutedLevels.current.get(pick.id)||1});}
  }
  function frame(action:'fit'|'fill'|'rotate'|'reset'){
    if(!selection||!selected||!('x'in selected))return;
    if(action==='rotate'){updateSelected({rotation:((Math.floor((selected.rotation??0)/90)+1)*90)%360});return;}
    updateSelected({x:.5,y:.5,rotation:0,scale:action==='fill'&&selectedAsset?fillScale(selectedAsset.width/selectedAsset.height,project.orientation==='portrait'?9/16:16/9):action==='reset'?(selection.kind==='layers'?.6:selectedAsset?defaultScale(selectedAsset,project.orientation):1):1});
  }
  useEffect(()=>{let active=true;mounted.current=true;void loadEngine(import.meta.env.BASE_URL).then(()=>{if(active)setEngineState('Engine ready');}).catch(()=>{if(active)setEngineState('Engine loads again on export');});return()=>{active=false;mounted.current=false;runId.current++;importRun.current++;controller.current?.abort();cancelRender();shareJob.current.clear();if(dirty.current&&persistAllowed.current&&!leaving.current)void saveDraft(draftWithPublishSettings()).catch(()=>{});};},[]);
  useEffect(()=>{if(!entry.autosave){setSaved('Not saved as a draft');return;}if(!dirty.current){setSaved('All changes saved');return;}setSaved('Saving…');let current=true;saveTimer.current=setTimeout(()=>{void saveDraft(draftWithPublishSettings()).then(()=>{if(current){dirty.current=false;setSaved('All changes saved');}}).catch(()=>{if(current){setSaved('Not saved');setError('Draft storage is unavailable or full. Export your edit before leaving.');}});},800);return()=>{current=false;clearTimeout(saveTimer.current);};},[project,caption,privacy,allowReplies,isAnonymous,tagged,communityEntityId,entry.autosave]);
  useEffect(()=>{if(!playing)return;let id=0,previous=performance.now();const tick=(now:number)=>{const delta=(now-previous)/1000;previous=now;setTime(t=>{if(t+delta>=duration(latest.current)){setPlaying(false);return duration(latest.current);}return t+delta;});id=requestAnimationFrame(tick);};id=requestAnimationFrame(tick);return()=>cancelAnimationFrame(id);},[playing]);
  useEffect(()=>{setTime(t=>Math.min(t,total));},[total]);
  useEffect(()=>{const key=(event:KeyboardEvent)=>{const target=event.target as HTMLElement;if(event.code==='Space'&&!dialog&&!busy&&!['INPUT','TEXTAREA','SELECT','BUTTON','SUMMARY'].includes(target.tagName)&&!target.isContentEditable){event.preventDefault();if(total){if(time>=total)setTime(0);setPlaying(value=>!value);}}};addEventListener('keydown',key);return()=>removeEventListener('keydown',key);},[dialog,busy,total,time]);
  useEffect(()=>{const warn=(e:BeforeUnloadEvent)=>{if(shouldWarnBeforeUnload({leaving:leaving.current,unsaved:saved!=='All changes saved',busy,importing})){e.preventDefault();e.returnValue='';}};addEventListener('beforeunload',warn);return()=>removeEventListener('beforeunload',warn);},[saved,busy,importing]);
  async function finishLeave(keep:boolean){setLeavingBusy(true);try{clearTimeout(saveTimer.current);if(keep)await saveDraft({...draftWithPublishSettings(),updatedAt:Date.now()});dirty.current=false;persistAllowed.current=false;leaving.current=true;onExit?.();leaveStudio(entry.backTo);}catch{setError('The draft could not be saved. Keep editing and try again.');}finally{setLeavingBusy(false);}}
  function leave(){if(busy||importing||leavingBusy)return;setPlaying(false);if(entry.autosave)void finishLeave(true);else if(project.assets.length||total||dirty.current)setLeaveOpen(true);else void finishLeave(false);}
  useEffect(()=>{registerExitGuard?.(()=>{if(leaving.current)return true;leave();return false;});return()=>registerExitGuard?.(undefined);},[registerExitGuard,busy,importing,leavingBusy,entry.autosave,project]);
  function requestAdd(kind:TimelineKind){if(busy||importing)return;if(kind==='texts'){addText();return;}importTarget.current=kind;setTab(kind==='layers'?'Layers':kind==='audio'?'Audio':'Media');if(fileInput.current){fileInput.current.accept=kind==='audio'?'audio/*':'image/*,video/*';fileInput.current.click();}}
  function putAsset(p:Project,asset:Asset,kind:Exclude<TimelineKind,'texts'>,at:number,index?:number){
    if(asset.kind==='audio'){const remaining=Math.max(0,duration(p)-at),length=remaining>=.5?Math.min(asset.duration,remaining):asset.duration;const track={id:uid(),assetId:asset.id,start:at,duration:length,trimStart:0,volume:1,fadeIn:0,fadeOut:0,autoFades:true};return{next:placeItem(p,'audio',track,at),pick:{kind:'audio' as const,id:track.id}};}
    const clip=clipFor(asset,at);clip.scale=kind==='layers'?.6:defaultScale(asset,p.orientation);
    return{next:kind==='layers'?placeItem(p,'layers',clip,at):insertClips(p,[clip],index),pick:{kind:kind==='layers'?'layers' as const:'clips' as const,id:clip.id}};
  }
  async function importFiles(files:FileList|File[]|null,target=importTarget.current){
    if(!files?.length||busy||importing)return;setImporting(true);setError('');setPlaying(false);
    const id=++importRun.current;let next=latest.current,at=insertionTime(next,time),index=selection?.kind==='clips'?next.clips.findIndex(x=>x.id===selection.id)+1:next.clips.length,last:Pick|undefined,failure='';
    try{for(const file of Array.from(files)){setImportLabel('Opening media information…');const asset=await importAsset(file);if(!mounted.current||id!==importRun.current)return;if(target==='audio'&&asset.kind!=='audio')throw Error('Drop audio files in the Audio panel; use Media for photos and videos.');if(asset.kind==='video')Object.assign(asset,await probeMedia(asset,import.meta.env.BASE_URL,setImportLabel));if(!mounted.current||id!==importRun.current)return;
      next={...next,assets:[...next.assets,asset]};const added=putAsset(next,asset,target,at,index);next=added.next;last=added.pick;const placed=next[last.kind].find(x=>x.id===last!.id)!;at=placed.start+placed.duration;index++;
    }setEngineState('Engine ready');}catch(e){failure=(e as Error).message||String(e);}finally{if(mounted.current&&id===importRun.current){if(next!==latest.current){change(()=>next);if(last){setSelection(last);setTime(next[last.kind].find(x=>x.id===last!.id)!.start);}}setImporting(false);if(failure)setError(failure);if(fileInput.current)fileInput.current.value='';}}
  }
  function cancelImport(){importRun.current++;cancelRender();setImporting(false);setImportLabel('Opening files…');setEngineState('Engine loads again on export');if(fileInput.current)fileInput.current.value='';}
  function addAsset(asset:Asset,overlay=false){const added=putAsset(project,asset,overlay?'layers':'clips',insertionTime(project,time),selection?.kind==='clips'?project.clips.findIndex(x=>x.id===selection.id)+1:undefined);change(()=>added.next);setSelection(added.pick);setTime(added.next[added.pick.kind].find(x=>x.id===added.pick.id)!.start);}
  function addText(){const layer:TextLayer={id:uid(),text:'Your story starts here',start:insertionTime(project,time),duration:3,x:.5,y:.5,size:64,color:'#ffffff',bold:true,boxed:false,align:'center',scale:1,rotation:0};change(p=>placeItem(p,'texts',layer,layer.start));setSelection({kind:'texts',id:layer.id});setTime(layer.start);setTab('Text');}
  const undo=()=>{dirty.current=true;setPlaying(false);setSelection(null);setHistory(h=>h.past.length?{past:h.past.slice(0,-1),now:{...h.past[h.past.length-1],updatedAt:Date.now()},future:[h.now,...h.future]}:h);};
  const redo=()=>{dirty.current=true;setSelection(null);setHistory(h=>h.future.length?{past:[...h.past,h.now],now:{...h.future[0],updatedAt:Date.now()},future:h.future.slice(1)}:h);};
  function openDialog(kind:'export'|'share'){setPlaying(false);setError('');setSuccess('');setExportFile(null);try{validateProject(project);if(kind==='share'&&total>limit.maxSeconds)throw Error(`${trimMessage} Export can keep the full edit.`);setDialog(kind);}catch(e){setError((e as Error).message);}}
  async function execute(){
    if(dialog==='share'&&duration(latest.current)>limit.maxSeconds){setError(`${trimMessage} Export can keep the full edit.`);return;}
    if(executeLock.current||!dialog)return;executeLock.current=true;const mode=dialog,id=++runId.current;setBusy(true);setError('');setProgress(0);setProgressLabel('Preparing…');controller.current=new AbortController();
    try{
      const options={edge,handle:session.handle,base:import.meta.env.BASE_URL,signal:controller.current.signal,onMetadata:(assets:Asset[])=>{if(id===runId.current){dirty.current=true;setHistory(h=>({...h,now:{...h.now,assets}}));}},onProgress:(p:number,label:string)=>{if(id===runId.current){setProgress(p*(mode==='share'?.7:1));setProgressLabel(label);}}};
      const output=mode==='share'?await shareJob.current.prepare(project,{...options,limit}):await render(project,{...options,publish:false});
      if(id!==runId.current||controller.current.signal.aborted)return;
      if(mode==='share'){
        if(!client||session.preview)throw Error('Sharing is disabled in local preview.');
        setProgressLabel(`Uploading your ${label}…`);const result=await publishProject(client,session,draftWithPublishSettings(),output,latestForm.current,controller.current.signal,p=>{if(id===runId.current)setProgress(.7+p*.3);},limit);
        if(id!==runId.current||controller.current.signal.aborted)return;
        clearTimeout(saveTimer.current);persistAllowed.current=false;dirty.current=false;leaving.current=true;if(entry.autosave)await removeDraft(project.id,session).catch(()=>{});
        if(id!==runId.current)return;const pending=type==='scene'&&result.result?.approval===0;rememberShared(type,session.entityId,entry.origin,pending);setDialog(null);setShared({pending});
      }else{
        setExportFile({url:URL.createObjectURL(output.video),name:`${project.name.replace(/[^\p{L}\p{N} _-]/gu,'').trim()||type}.mp4`});setSuccess('Your export is ready. If the download did not start, use Download video below.');
      }
      setProgress(1);setEngineState('Engine ready');
    }catch(e){if(id===runId.current){if(e instanceof AuthenticationError)location.replace('/login');else if(!controller.current?.signal.aborted)setError(failureMessage(e,mode==='share'?`Your ${label} could not be shared. Please retry.`:'The export could not finish. Please retry.'));}}finally{if(id===runId.current){executeLock.current=false;setBusy(false);}}
  }
  function cancel(){runId.current++;controller.current?.abort();cancelRender();executeLock.current=false;setBusy(false);setProgress(0);setProgressLabel('Cancelled');setEngineState('Engine loads again on export');}
  const inspector=<fieldset className="properties-fields" disabled={busy||importing}><Properties project={project} pick={selection} item={selected} asset={selectedAsset} onPatch={updateSelected} onFrame={frame} onGestureStart={beginGesture} onGestureEnd={endGesture}/></fieldset>;
  const shareWarning=total>limit.maxSeconds?trimMessage:undefined;
  return <div className="studio-shell" onDragOver={e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault();}} onDrop={e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault();}}><EditorHeader name={project.name} type={type} saved={saved} session={session} themeButton={themeButton} disabled={busy||importing} shareWarning={shareWarning} onLeave={leave} onRename={name=>change(p=>({...p,name}))} onExport={()=>openDialog('export')} onShare={()=>openDialog('share')}/>
    <input ref={fileInput} hidden type="file" accept="image/*,video/*,audio/*" multiple onChange={e=>void importFiles(e.target.files)}/>
    {importing&&<div className="import-status" role="status"><Loader2 size={15} className="spin"/><span>{importLabel}</span><button onClick={cancelImport}>Cancel import</button></div>}
    {type==='scene'&&(inCommunity||tagged.length>0||client)&&<div className="scene-editor-context">
      {inCommunity&&<p>Posting in <strong>{communityName??'your community'}</strong></p>}
      {tagged.length>0&&<div className="scene-editor-tags">
        <span>Tagged</span>
        <ul aria-label="Tagged profiles">
          {tagged.map(entity=><li key={entity.entity_id} title={entity.display_name}>{entity.display_name}</li>)}
        </ul>
      </div>}
      {client&&<button className="scene-editor-tag-button" type="button" aria-expanded={tagsOpen}
        disabled={busy||importing} onClick={()=>{setPlaying(false);setTagsOpen(open=>!open);}}>Tag people, pages or bots</button>}
      {tagsOpen&&client&&<SceneTagsField client={client} communityId={communityEntityId} value={tagged}
        disabled={busy||importing} focusSearch onChange={updateTags}/>}
    </div>}
    <div className={`editor-grid ${focusPreview?'preview-focused':''} ${busy||importing?'editor-busy':''}`} style={{'--timeline-height':`${timelineHeight}px`} as CSSProperties}><nav className="tool-rail" aria-label="Editing tools">{tabs.map(({name,Icon})=><button key={name} className={tab===name?'active':''} aria-pressed={tab===name} onClick={()=>setTab(name)}><Icon size={19}/><span>{name}</span></button>)}<button className="back-button" onClick={()=>void leave()} disabled={busy||importing}><ArrowLeft size={18}/><span>Back</span></button></nav>
      <aside className={`library ${dragging?'drop-active':''}`} aria-label="Media library" onDragOver={e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();if(!busy&&!importing)setDragging(true);}}} onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))setDragging(false);}} onDrop={e=>{if(!e.dataTransfer.types.includes('Files'))return;e.preventDefault();e.stopPropagation();setDragging(false);void importFiles(e.dataTransfer.files,tab==='Audio'?'audio':tab==='Layers'?'layers':'clips');}}>{dragging&&<div className="drop-label">Drop {tab==='Audio'?'audio':'media'} to add to your edit</div>}<div className="section-heading"><h3>{tab==='Media'?'Your media':tab}</h3>{(tab==='Media'||tab==='Audio')&&<span>{project.assets.filter(a=>tab!=='Audio'||a.kind==='audio').length} files</span>}</div>
        {(tab==='Media'||tab==='Audio')&&<><button className="add-media" disabled={importing||busy} onClick={()=>requestAdd(tab==='Audio'?'audio':'clips')}>{importing?<Loader2 size={16} className="spin"/>:<Plus size={17}/>} {importing?'Opening files…':tab==='Audio'?'Add audio':'Add media'}</button><div className="media-grid">{project.assets.filter(a=>tab!=='Audio'||a.kind==='audio').map(asset=><div className={`media-card ${selectedAsset?.id===asset.id?'selected':''}`} key={asset.id}><button title={`Add ${asset.name} to timeline`} disabled={busy||importing} onClick={()=>addAsset(asset)}><span className="media-thumb">{asset.kind==='image'?<img src={urls[asset.id]} alt=""/>:asset.kind==='video'?<video src={urls[asset.id]} muted preload="metadata"/>:<Music size={26}/>}<small>{Math.round(asset.duration)}s</small></span><span className="media-name" title={asset.name}>{asset.name}</span></button>{asset.kind!=='audio'&&<button className="overlay-add" title={`Add ${asset.name} as a layer`} onClick={()=>addAsset(asset,true)} disabled={busy||importing}>+ Layer</button>}</div>)}</div>{!project.assets.length&&<p className="help-text">Bring in your photos, video clips and music. Your files stay on this device until you share.</p>}<p className="library-note"><HardDrive size={14}/>Files stay on this device</p></>}
        {tab==='Text'&&<><button className="add-media" disabled={busy||importing} onClick={addText}><Plus size={17}/>Add text</button>{project.texts.map(item=><button className={`layer-item ${selection?.id===item.id?'selected':''}`} key={item.id} onClick={()=>setSelection({kind:'texts',id:item.id})}><Type size={16}/><span>{item.text||'Empty text'}</span></button>)}</>}
        {tab==='Layers'&&<><button className="add-media" disabled={busy||importing} onClick={()=>requestAdd('layers')}><Plus size={17}/>Add layer</button><p className="help-text">Layers stack above the main clips. Higher timeline rows appear on top.</p>{orderedOverlays(project).reverse().map(({kind,item})=><button key={item.id} className={`layer-item ${selection?.id===item.id?'selected':''}`} title={'text'in item?item.text:project.assets.find(a=>a.id===('assetId'in item?item.assetId:''))?.name} onClick={()=>{setSelection({kind,id:item.id});setTime(item.start);}}><Layers size={16}/><span>{'text'in item?item.text:project.assets.find(a=>a.id===('assetId'in item?item.assetId:''))?.name}</span><small>{(item.lane??0)+1}</small></button>)}{!!project.assets.some(a=>a.kind!=='audio')&&<><h4>From your media</h4>{project.assets.filter(a=>a.kind!=='audio').map(asset=><button className="layer-item" key={asset.id} title={asset.name} disabled={busy||importing} onClick={()=>addAsset(asset,true)}><Plus size={14}/><span>{asset.name}</span></button>)}</>}</>}
        {tab==='Canvas'&&<><label className="field"><span>Orientation</span><select disabled={busy||importing} value={project.orientation} onChange={e=>change(p=>({...p,orientation:e.target.value as Project['orientation']}))}><option value="portrait">Portrait · 9:16</option><option value="landscape">Landscape · 16:9</option></select></label><label className="field"><span>Background</span><select disabled={busy||importing} value={project.background.type} onChange={e=>change(p=>({...p,background:{...p.background,type:e.target.value as 'blur'|'color'}}))}><option value="blur">Blurred media</option><option value="color">Solid color</option></select></label><label className="field"><span>Canvas color</span><input type="color" disabled={busy||importing} value={project.background.color} onChange={e=>change(p=>({...p,background:{...p.background,color:e.target.value}}))}/></label></>}
        <div className="mobile-inspector">{inspector}</div>
      </aside>
      <Preview project={project} time={time} playing={playing} setTime={setTime} setPlaying={setPlaying} selection={selection} busy={busy||importing} shareWarning={shareWarning} onSelect={setSelection} onTransform={(pick,transform)=>patchItem(pick,transform)} onGestureStart={beginGesture} onGestureEnd={endGesture} focusPreview={focusPreview} onToggleFocus={()=>setFocusPreview(value=>!value)} onOrientationChange={orientation=>change(p=>({...p,orientation}))} historyControls={<><button className="icon-button" aria-label="Undo" disabled={!history.past.length||busy||importing} onClick={undo}><Undo2 size={16}/></button><button className="icon-button" aria-label="Redo" disabled={!history.future.length||busy||importing} onClick={redo}><Redo2 size={16}/></button></>}/><aside className="inspector">{inspector}</aside>
      <Timeline project={project} time={time} selection={selection} urls={urls} busy={busy||importing} onSeek={value=>{setPlaying(false);setTime(value);}} onSelect={(next,value)=>{setSelection(next);setTime(value);setPlaying(false);}} onAction={action} onAdd={requestAdd} onEdit={next=>change(()=>next)} onGestureStart={beginGesture} onGestureEnd={endGesture} onResize={height=>setTimelineHeight(Math.max(200,Math.min(innerHeight*.65,height)))}/>
    </div><footer className="editor-footer"><span><i/>{saved}</span><span>{project.orientation==='portrait'?'1080 × 1920':'1920 × 1080'} · {exportFrameRate(project)} fps</span><span className="editor-shortcut"><kbd>Space</kbd> Play / pause</span><span className="engine-status">{engineState}</span><span>{label} draft · {Math.round(total*10)/10} sec</span></footer>
    {error&&!dialog&&<div className="toast" role="alert"><span>{error}</span><button className="icon-button" aria-label="Dismiss error" onClick={()=>setError('')}><X size={16}/></button></div>}
    {dialog&&<div className="modal-backdrop"><section className="modal" role="dialog" aria-modal="true" aria-labelledby="dialog-title">
      <div className="section-heading"><h2 id="dialog-title">{dialog==='export'?'Export your edit':`Share your ${label}`}</h2><button className="icon-button" aria-label="Close dialog" disabled={busy} onClick={()=>{setDialog(null);setError('');}}><X size={19}/></button></div>
      <p className="help-text">{dialog==='export'?'Save a video with your Chatterloop signature.':inCommunity?`Publish to ${communityName??'your community'} as ${isAnonymous?'an anonymous member':session.name}.`:`Publish to Chatterloop as ${session.name}.`} {timecode(total)} · {exportFrameRate(project)} fps · MP4</p>
      {success?<div className="export-result"><div className="success-message" role="status"><Check/>{success}</div>{exportFile&&<a ref={downloadLink} className="primary export-download" href={exportFile.url} download={exportFile.name}><Download size={16}/>Download video</a>}</div>:<>
        <label className="field"><span>Resolution</span><select disabled={busy} value={edge} onChange={e=>setEdge(Number(e.target.value) as 720|1080)}><option value="720">720p · Smaller file</option><option value="1080">1080p · Full HD</option></select></label>
        {dialog==='share'&&<>
          <label className="field"><span>{type==='moment'?`Caption · ${[...caption].length}/120`:'Caption'}</span><textarea rows={3} value={caption} disabled={busy} onChange={e=>{dirty.current=true;setCaption(type==='moment'?[...e.target.value].slice(0,120).join(''):e.target.value);}}/></label>
          {type==='scene'&&<SceneDestinationField client={client} communityId={communityEntityId} communityName={communityName}
            tagged={tagged} disabled={busy} onChange={updateDestination}/>}
          {inCommunity?<label className="check-field"><input type="checkbox" checked={isAnonymous} disabled={busy} onChange={e=>{dirty.current=true;setAnonymous(e.target.checked);}}/>Post anonymously</label>:<label className="field"><span>Who can see this?</span><select value={privacy} disabled={busy} onChange={e=>{dirty.current=true;setPrivacy(e.target.value as typeof privacy);}}><option value="public">Public</option><option value="connections">Connections</option>{type==='scene'&&<option value="private">Only me</option>}</select></label>}
          {type==='scene'&&client&&<SceneTagsField client={client} communityId={communityEntityId} value={tagged}
            disabled={busy} onChange={updateTags}/>}
          {type==='moment'&&<label className="check-field"><input type="checkbox" checked={allowReplies} disabled={busy} onChange={e=>{dirty.current=true;setAllowReplies(e.target.checked);}}/>Allow replies</label>}
        </>}
        {error&&<p className="error-message" role="alert">{error}</p>}{busy&&<div className="progress-status" role="status"><progress max={1} value={progress}/><span>{progressLabel} · {Math.round(progress*100)}%</span></div>}
        <div className="modal-actions">{busy?<button onClick={cancel}>Cancel</button>:<button className="primary" disabled={dialog==='share'&&(!client||session.preview||!!shareWarning)} onClick={()=>void execute()}>{dialog==='export'?<Download size={16}/>:<ArrowUpRight size={16}/>} {error?(dialog==='export'?'Retry export':'Retry sharing'):(dialog==='export'?'Export video':`Share ${label}`)}</button>}</div>
      </>}
    </section></div>}
    {shared&&<ShareSuccess type={type} destination={shareDestinationLabel(entry,type)} pending={shared.pending} onContinue={()=>{onExit?.();leaveStudio(shareDestination(entry,type));}}/>}
    {leaveOpen&&<div className="modal-backdrop"><section className="modal" role="dialog" aria-modal="true" aria-labelledby="leave-title"><h2 id="leave-title">Leave this edit?</h2><p className="help-text">Keep your draft to continue later, or discard it.</p>{error&&<p className="error-message" role="alert">{error}</p>}<div className="modal-actions leave-actions"><button autoFocus disabled={leavingBusy} onClick={()=>setLeaveOpen(false)}>Keep editing</button><button className="danger-button" disabled={leavingBusy} onClick={()=>void finishLeave(false)}>Discard</button><button className="primary" disabled={leavingBusy} onClick={()=>void finishLeave(true)}>Keep draft</button></div></section></div>}
  </div>;
}
