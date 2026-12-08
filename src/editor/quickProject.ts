import {newProject,clipFor,contentLabel,type Owner,type Asset,type ContentType} from './model';
export function quickProject(owner:Owner,asset:Asset,type:ContentType='moment',communityEntityId?:string){
  if(asset.kind==='audio')throw Error(`Choose a photo or video for your ${contentLabel(type)}.`);
  const project=newProject(owner,type,communityEntityId);project.name=asset.name.replace(/\.[^.]+$/,'')||project.name;project.assets=[asset];project.orientation=asset.width>asset.height?'landscape':'portrait';
  // Quick sharing preserves the complete frame; filling/cropping is an
  // intentional editing choice available after continuing into Studio.
  project.clips=[clipFor(asset,0)];return project;
}
