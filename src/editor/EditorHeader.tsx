import type {ReactNode} from 'react';
import {ArrowUpRight,Check,Download} from 'lucide-react';
import {Avatar,Brand} from '../App';
import type {Session} from '../platform/client';
import {contentLabel,type ContentType} from './model';

interface Props {
  name:string;
  type:ContentType;
  saved:string;
  session:Session;
  themeButton:ReactNode;
  disabled:boolean;
  shareWarning?:string;
  onRename:(name:string)=>void;
  onExport:()=>void;
  onShare:()=>void;
  onLeave:()=>void;
}

export default function EditorHeader({name,type,saved,session,themeButton,disabled,shareWarning,onRename,onExport,onShare,onLeave}:Props){
  const label=contentLabel(type);
  return <header className="app-header editor-header">
    <Brand onNavigate={onLeave}/>
    <div className="project-summary">
      <div className="project-title">
        <label className="project-name">
          <span aria-hidden="true">{name||`Untitled ${type}`}</span>
          <input aria-label="Project name" value={name} maxLength={80} onChange={event=>onRename(event.target.value)}/>
        </label>
        <span className="project-type">{label}</span>
      </div>
      <span className="save-status" role="status"><Check size={12}/>{saved==='All changes saved'?`${label} draft saved on this device`:saved}{session.preview&&<span className="preview-label"> · Preview</span>}</span>
    </div>
    <div className="header-actions">
      {themeButton}
      <button title="Export video" aria-label="Export video" className="export-button" disabled={disabled} onClick={onExport}><Download size={17}/><span>Export</span></button>
      <button className="primary share-button" title={shareWarning??(session.preview?'Preview sharing options (publishing disabled)':`Share ${label}`)} disabled={disabled||!!shareWarning} onClick={onShare}><ArrowUpRight size={17}/><span>Share</span></button>
      <Avatar session={session}/>
    </div>
  </header>;
}
