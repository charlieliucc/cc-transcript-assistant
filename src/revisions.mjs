import {diffChars,diffLines} from 'diff';
import {editBlock} from './core.mjs';
import {reconcileAnnotations} from './review.mjs';
import {ensurePlainSource,plainText,editPlainText,originalPlainText} from './plain-transcript.mjs';

export function textRevisions(before,after){
 const lines=diffLines(before,after,{timeout:1000})||[{removed:true,value:before},{added:true,value:after}],parts=[];
 for(let i=0;i<lines.length;){
  if(!lines[i].added&&!lines[i].removed){parts.push(lines[i++]);continue;}
  let removed='',added='';while(i<lines.length&&(lines[i].added||lines[i].removed)){const part=lines[i++];if(part.removed)removed+=part.value;else added+=part.value;}
  if(removed&&added)parts.push(...(diffChars(removed,added,{timeout:1000})||[{removed:true,value:removed},{added:true,value:added}]));
  else parts.push(removed?{removed:true,value:removed}:{added:true,value:added});
 }
 const segments=[],changes=[];let offset=0;
 for(let i=0;i<parts.length;){
  const part=parts[i];
  if(!part.added&&!part.removed){segments.push({text:part.value});offset+=part.value.length;i++;continue;}
  const change={start:offset,end:offset,removed:'',added:'',index:changes.length};
  while(i<parts.length&&(parts[i].added||parts[i].removed)){
   const p=parts[i++];if(p.removed)change.removed+=p.value;else{change.added+=p.value;offset+=p.value.length;}
  }
  change.end=offset;changes.push(change);segments.push({change});
 }
 return {before,after,segments,changes};
}

// Project on a copy: merely viewing changes must not alter the saved document.
export function documentRevisions(doc){
 const copy=structuredClone(doc);ensurePlainSource(copy);
 // Some subtitle formats have literal markup unlike their editable body. In
 // card view compare those bodies directly instead of guessing raw offsets.
 if(copy.blocks.some(b=>b.plainBody!==undefined)&&copy.blocks.some(b=>b.text!==b.original)){
  return {documentId:doc.id,kind:'blocks',sections:copy.blocks.map(b=>({blockId:b.id,...textRevisions(b.original,b.text)}))};
 }
 return {documentId:doc.id,kind:'raw',sections:[textRevisions(originalPlainText(doc),plainText(copy.blocks))]};
}

export function revertRevision(doc,model,sectionIndex,changeIndex){
 const fresh=documentRevisions(doc),section=model.sections[sectionIndex],change=section?.changes[changeIndex];
 if(!change||fresh.documentId!==model.documentId||fresh.kind!==model.kind||fresh.sections.length!==model.sections.length||fresh.sections.some((s,i)=>s.before!==model.sections[i].before||s.after!==model.sections[i].after||s.blockId!==model.sections[i].blockId))throw Error('正文已变化，请重新查看修订后再撤回。');
 const next=section.after.slice(0,change.start)+change.removed+section.after.slice(change.end);
 if(model.kind==='raw'){ensurePlainSource(doc);editPlainText(doc,next);}
 else{editBlock(doc.blocks.find(b=>b.id===section.blockId),next);reconcileAnnotations(doc);}
 return change.start;
}
