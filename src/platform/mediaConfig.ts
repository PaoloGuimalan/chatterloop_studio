import {contentLabel,type ContentType} from '../editor/model';

export interface PublishingLimit {maxBytes:number;maxSeconds:number}
export type PublishingLimits=Record<ContentType,PublishingLimit>;
const mib=1024*1024;
export const defaultPublishingLimits:PublishingLimits={
  moment:{maxBytes:100*mib,maxSeconds:120},
  scene:{maxBytes:250*mib,maxSeconds:600},
};

export function publishingLimits(limits?:Partial<Record<ContentType,{maxMB?:unknown;maxSeconds?:unknown}>>):PublishingLimits{
  function limitFor(type:ContentType):PublishingLimit{
    const fallback=defaultPublishingLimits[type];
    const {maxMB,maxSeconds}=limits?.[type]??{};
    return {
      maxBytes:typeof maxMB==='number'&&Number.isSafeInteger(Math.floor(maxMB*mib))&&maxMB*mib>=1?Math.floor(maxMB*mib):fallback.maxBytes,
      maxSeconds:typeof maxSeconds==='number'&&Number.isSafeInteger(maxSeconds)&&maxSeconds>0?maxSeconds:fallback.maxSeconds,
    };
  }
  return {moment:limitFor('moment'),scene:limitFor('scene')};
}

export function durationLabel(seconds:number){
  const minutes=Math.floor(seconds/60),remaining=seconds%60;
  const parts=[];
  if(minutes)parts.push(`${minutes} ${minutes===1?'minute':'minutes'}`);
  if(remaining)parts.push(`${remaining} ${remaining===1?'second':'seconds'}`);
  return parts.join(' ');
}

export function trimToShare(type:ContentType,limit:PublishingLimit){
  return `Trim this ${contentLabel(type)} to ${durationLabel(limit.maxSeconds)} or less before sharing.`;
}
