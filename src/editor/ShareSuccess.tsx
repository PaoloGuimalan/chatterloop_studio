import {useEffect,useRef} from 'react';
import {CheckCircle2} from 'lucide-react';
import {contentLabel,type ContentType} from './model';
import {publicationMessage} from '../platform/shareNotice';

export default function ShareSuccess({onContinue,destination,type,pending=false}:{onContinue:()=>void;destination:string;type:ContentType;pending?:boolean}){
  const next=useRef(onContinue),continued=useRef(false),button=useRef<HTMLButtonElement>(null);next.current=onContinue;
  function finish(){if(!continued.current){continued.current=true;next.current();}}
  useEffect(()=>{button.current?.focus();const timer=setTimeout(finish,pending?5000:1200);return()=>clearTimeout(timer);},[pending]);
  return <div className="modal-backdrop"><section className="modal share-complete" role="dialog" aria-modal="true" aria-labelledby="shared-title" onKeyDown={e=>{if(e.key==='Tab'){e.preventDefault();button.current?.focus();}else if(e.key==='Escape')finish();}}><CheckCircle2 size={40} aria-hidden="true"/><h2 id="shared-title">{contentLabel(type)} {pending?'submitted':'shared'}</h2><p className="help-text" role="status">{publicationMessage(type,pending)}</p><p className="help-text">Returning to {destination}…</p><button ref={button} className="primary" onClick={finish}>Continue</button></section></div>;
}
