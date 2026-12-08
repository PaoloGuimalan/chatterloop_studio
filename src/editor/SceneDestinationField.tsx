import {useEffect,useState} from 'react';
import type {Client,SceneCommunity} from '../platform/client';
import type {TaggedEntity} from './model';

export default function SceneDestinationField({client,communityId,communityName,tagged,disabled,onChange}: {
  client?: Client;
  communityId?: string;
  communityName?: string;
  tagged: TaggedEntity[];
  disabled: boolean;
  onChange: (community?: SceneCommunity) => void;
}) {
  const tagKey=tagged.map(entity=>entity.entity_id).sort().join(',');
  const [retry,setRetry]=useState(0);
  const [result,setResult]=useState<{tagKey:string;communities:SceneCommunity[];failed:boolean}>();
  useEffect(()=>{
    if(!client)return;
    const abort=new AbortController();
    setResult(undefined);
    void client.joinedCommunities(tagKey?tagKey.split(','):[],abort.signal).then(communities=>{
      if(!abort.signal.aborted)setResult({tagKey,communities,failed:false});
    }).catch(()=>{
      if(!abort.signal.aborted)setResult({tagKey,communities:[],failed:true});
    });
    return()=>abort.abort();
  },[client,tagKey,retry]);
  const current=result?.tagKey===tagKey?result:undefined;
  const communities=current?.communities??[];
  return <div>
    <label className="field">
      <span>Post in</span>
      <select value={communityId??''} disabled={disabled||!client} onChange={event=>{
        const id=event.target.value;
        onChange(communities.find(community=>community.entity_id===id));
      }}>
        <option value="">Your timeline</option>
        {communityId&&!communities.some(community=>community.entity_id===communityId)&&
          <option value={communityId}>{communityName??'Your community'}</option>}
        {communities.map(community=><option key={community.entity_id} value={community.entity_id}>{community.name}</option>)}
      </select>
    </label>
    {current?.failed&&<p className="help-text">Could not load communities. <button type="button" disabled={disabled} onClick={()=>setRetry(value=>value+1)}>Retry</button></p>}
  </div>;
}
