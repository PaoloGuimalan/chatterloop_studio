import {useEffect,useState} from 'react';
import type {Client} from '../platform/client';
import type {TaggedEntity} from './model';

export default function SceneTagsField({client,communityId,value,onChange,disabled,focusSearch=false}: {
  client: Client;
  communityId?: string;
  value: TaggedEntity[];
  onChange: (value: TaggedEntity[]) => void;
  disabled: boolean;
  focusSearch?: boolean;
}) {
  const [query,setQuery]=useState('');
  const [matches,setMatches]=useState<TaggedEntity[]>([]);
  const [message,setMessage]=useState('');

  useEffect(()=>{
    setMatches([]);
    setMessage('');
    const term=query.trim();
    if(!term||term==='@'||disabled)return;
    setMessage('Searching…');
    const abort=new AbortController();
    const timer=setTimeout(()=>{
      void client.searchTaggableEntities(term,communityId,abort.signal).then(results=>{
        if(abort.signal.aborted)return;
        setMatches(results);
        setMessage(results.length===0?'No matching profiles.':'');
      }).catch(()=>{
        if(!abort.signal.aborted)setMessage('Could not search for profiles.');
      });
    },350);
    return()=>{clearTimeout(timer);abort.abort();};
  },[query,client,communityId,disabled]);

  return <div className="scene-tags-field">
    <label className="field">
      <span>Tag people, pages or bots</span>
      <input type="search" value={query} placeholder="Search names or handles" autoFocus={focusSearch} disabled={disabled} onChange={event=>setQuery(event.target.value)} />
    </label>
    {value.length>0&&<div className="scene-tag-list" aria-label="Tagged profiles">
      {value.map(entity=><button type="button" key={entity.entity_id} disabled={disabled}
        aria-label={`Remove ${entity.display_name}`}
        onClick={()=>onChange(value.filter(item=>item.entity_id!==entity.entity_id))}>{entity.display_name} ×</button>)}
    </div>}
    {matches.length>0&&<div className="scene-tag-list" aria-label="Matching profiles">
      {matches.filter(entity=>!value.some(item=>item.entity_id===entity.entity_id)).map(entity=><button
        type="button" key={entity.entity_id} disabled={disabled} onClick={()=>{
          onChange([...value,entity]);setQuery('');
        }}>{entity.display_name}</button>)}
    </div>}
    {message&&<p className="help-text" role="status">{message}</p>}
  </div>;
}
