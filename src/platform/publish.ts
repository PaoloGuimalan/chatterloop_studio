import type {Client,Session} from './client';
import {contentLabel,momentSource,hasSound,duration,type Project,type PublishForm} from '../editor/model';
import {defaultPublishingLimits,trimToShare} from './mediaConfig';
type UploadContext={community_entity_id:string;is_anonymous:boolean};
const cancelUpload=(client:Client,id:string)=>client.request(`/media/uploads/${encodeURIComponent(id)}`,'DELETE').catch(()=>{});
async function upload(client:Client,blob:Blob,name:string,purpose:string,signal:AbortSignal,onProgress:(progress:number)=>void,context?:UploadContext){
  const created=await client.request('/media/uploads','POST',{purpose,files:[{name,size:blob.size,type:blob.type}],...(context?{context}:{})},signal);
  const plan=created.uploads?.[0];if(!plan?.uploadID)throw Error('Upload could not be prepared.');
  try{
    if(plan.mode==='single'){
      const response=await fetch(plan.url,{method:plan.method||'PUT',headers:plan.headers,body:blob,signal});if(!response.ok)throw Error('The storage upload failed.');onProgress(1);
    }else{
      const partSize=Number(plan.partSize);if(!partSize||!Array.isArray(plan.parts))throw Error('Unsupported upload plan.');
      for(let index=0;index<plan.parts.length;index++){
        const part=plan.parts[index];const response=await fetch(part.url,{method:part.method||'PUT',headers:part.headers,body:blob.slice(index*partSize,Math.min(blob.size,(index+1)*partSize)),signal});if(!response.ok)throw Error('A storage upload part failed. Please retry.');onProgress((index+1)/plan.parts.length);
      }
    }
    const completed=await client.request('/media/uploads/complete','POST',{uploads:[{uploadID:plan.uploadID}]},signal);
    if(!completed.results?.[0]?.ok)throw Error(completed.results?.[0]?.message||'Upload could not be confirmed.');
    return{url:plan.fileUrl,uploadID:plan.uploadID};
  }catch(error){void cancelUpload(client,plan.uploadID);throw error;}
}
export async function publishProject(client:Client,session:Session,project:Project,output:{video:Blob;poster:Blob|null;width:number;height:number},form:PublishForm,signal:AbortSignal,onProgress:(progress:number)=>void,limit=defaultPublishingLimits[project.contentType]){
  if(session.preview)throw Error('Publishing is unavailable in local preview.');
  if(project.owner.accountId!==session.accountId||project.owner.entityId!==session.entityId)throw Error('This draft belongs to a different acting account.');
  const type=project.contentType,label=contentLabel(type);
  if(duration(project)>limit.maxSeconds)throw Error(trimToShare(type,limit));
  if(type==='moment'&&[...form.caption].length>120)throw Error('Keep the caption within 120 characters.');
  if(!output.poster)throw Error(`The ${label} poster is missing. Render this ${label} again before sharing.`);
  if(output.video.size>limit.maxBytes)throw Error(`This ${label} exceeds the upload size limit. Try 720p or shorten the edit.`);

  let context:UploadContext|undefined;
  if(type==='scene'&&project.communityEntityId){
    const community=await client.community(project.communityEntityId,signal);
    if(community.entity_id!==project.communityEntityId||!community.is_member)throw Error('Join this community before posting in it.');
    if(community.capabilities?.can_submit_posts===false)throw Error('You do not have permission to post in this community.');
    context={community_entity_id:community.entity_id,is_anonymous:form.isAnonymous===true};
  }
  const name=`${type}.mp4`;
  const tags=type==='scene'?form.tagged?.map(entity=>entity.entity_id)??[]:[];
  const video=await upload(client,output.video,name,type,signal,p=>onProgress(p*.85),context);
  let poster:Awaited<ReturnType<typeof upload>>|undefined,token:string;
  try{
    poster=await upload(client,output.poster,'poster.jpg',`${type}_poster`,signal,p=>onProgress(.85+p*.14),context);
    const payload={content:{reference:{reference:video.url,referenceMediaType:'video/mp4',name},data:form.caption},privacy:{status:form.privacy},tagging:{isTagged:tags.length>0,users:tags},poster:{url:poster.url,w:output.width,h:output.height},
      ...(type==='moment'?{allowReplies:form.allowReplies,source:momentSource(project),hasAudio:hasSound(project)}:context),
    };
    token=await client.sign(payload);
    signal.throwIfAborted();
  }catch(error){
    if(type==='scene'){void cancelUpload(client,video.uploadID);if(poster)void cancelUpload(client,poster.uploadID);}
    throw error;
  }
  return client.request(`/posts/${type}s/create`,'POST',{token},signal);
}
