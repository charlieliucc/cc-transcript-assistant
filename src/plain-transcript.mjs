import {diffChars} from 'diff';
import {editBlock,repairReferences,timeLabel,parseSubtitles,subtitleText} from './core.mjs';
import {reconcileAnnotations,mergeAnnotationAnchors} from './review.mjs';

// Keep the source's literal labels, punctuation, indentation and separators.
// Recognition only provides optional anchors; it never gates the fallback view.
export function ensurePlainSource(doc){
 const legacyBody=doc.blocks[0]?.plainBody===(doc.originalText??'').replace(/\r\n?/g,'\n')&&doc.blocks.slice(1).every(b=>b.plainBody==='');
 if(doc.blocks.every(b=>typeof b.plainPrefix==='string')&&!legacyBody)return;
 const stored=doc.originalBlocks.length?doc.originalBlocks:doc.blocks;
 const raw=(doc.originalText??stored.map(b=>[[b.speaker,b.start===null?'':timeLabel(b.start)].filter(Boolean).join('  '),b.text].filter(Boolean).join('\n')).join('\n\n')).replace(/\r\n?/g,'\n'),source=new Map();let cursor=0,matched=true;
 for(const original of doc.originalBlocks){
  if(!original.text){matched=false;break;}
  let at=raw.indexOf(original.text,cursor);
  // Prefer a body occurrence ending its source line over text in a label.
  while(at>=0&&!/^[\t ]*(?:\n|$)/.test(raw.slice(at+original.text.length)))at=raw.indexOf(original.text,at+1);
  if(at<0){matched=false;break;}
  source.set(original.id,{prefix:raw.slice(cursor,at)});cursor=at+original.text.length;
 }
 if(!matched||!doc.originalBlocks.length&&raw.trim()){
  const parsed=parseSubtitles(raw,/^\uFEFF?WEBVTT/.test(raw)?'vtt':'srt');
  if(parsed.blocks.length===doc.originalBlocks.length&&parsed.blocks.every((b,i)=>b.text===doc.originalBlocks[i].text)){
   const layout=new Map();let at=0;
   doc.originalBlocks.forEach((b,i)=>{const span=parsed.sources[i];layout.set(b.id,{prefix:raw.slice(at,span.start),body:raw.slice(span.start,span.end)});at=span.end;});
   doc.blocks.forEach((b,i)=>{const span=layout.get(b.id);b.plainPrefix=span?.prefix??(i?'\n\n':'');b.plainSuffix=i===doc.blocks.length-1?raw.slice(at):'';if(span)b.plainBody=span.body;else delete b.plainBody;});return;
  }
  // If literal source positions cannot be established, retain the current
  // editable bodies. The complete import remains in originalText for comparison.
  doc.blocks.forEach((b,i)=>{b.plainPrefix=i?'\n\n':'';b.plainSuffix='';delete b.plainBody;});return;
 }
 doc.blocks.forEach((b,i)=>{
  if(typeof b.plainPrefix==='string')return;
  const known=source.get(b.id);
  b.plainPrefix=known?.prefix??[(i?'\n\n':''),[b.speaker,b.start===null?'':timeLabel(b.start)].filter(Boolean).join('  ')].join('');
  if(!known&&(b.speaker||b.start!==null))b.plainPrefix+='\n';
  b.plainSuffix=i===doc.blocks.length-1?raw.slice(cursor):'';
 });
}

// Map decoded characters back to source tokens. Keep tags and unchanged entity
// spellings; apply only actual text changes, including repeated phrases.
function subtitleBody(raw,text){
 const tokens=[];let decoded='';
 for(const match of raw.matchAll(/<[^>]*>|&(?:#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp|lrm|rlm);|[\s\S]/gi)){
  const value=subtitleText(match[0]);tokens.push({start:match.index,end:match.index+match[0].length,from:decoded.length,to:decoded.length+value.length});decoded+=value;
 }
 const source=decoded.trim();if(source===text)return raw;
 const leading=decoded.length-decoded.trimStart().length,removed=new Set(),insertions=new Map();let offset=leading;
 const escape=value=>value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
 for(const part of diffChars(source,text)){
  if(part.added){const at=tokens.find(t=>t.to>offset)?.start??tokens.findLast(t=>t.to>t.from)?.end??raw.length;insertions.set(at,(insertions.get(at)||'')+escape(part.value));}
  else{if(part.removed)tokens.forEach(t=>{if(t.to>t.from&&t.from<offset+part.value.length&&t.to>offset)removed.add(t);});offset+=part.value.length;}
 }
 return tokens.map(t=>(insertions.get(t.start)||'')+(removed.has(t)?'':raw.slice(t.start,t.end))).join('')+(insertions.get(raw.length)||'');
}
const body=block=>block.plainBody===undefined?block.text:subtitleBody(block.plainBody,block.text);
export function originalPlainText(doc){
 if(typeof doc.originalText==='string')return doc.originalText.replace(/\r\n?/g,'\n');
 const copy=structuredClone(doc);copy.blocks=structuredClone(doc.originalBlocks);ensurePlainSource(copy);return plainText(copy.blocks);
}
export function plainLayout(blocks){
 let offset=0;
 return blocks.map((block,i)=>{const prefix=block.plainPrefix??(i?'\n\n':''),suffix=block.plainSuffix??'',row={block,prefix,fullStart:offset,start:offset+prefix.length,end:offset+prefix.length+body(block).length};offset=row.end+suffix.length;row.fullEnd=offset;return row;});
}
export const plainText=blocks=>plainLayout(blocks).map(r=>r.prefix+body(r.block)+(r.block.plainSuffix??'')).join('');
export function plainPosition(blocks,offset){
 const rows=plainLayout(blocks);
 const row=rows.find(r=>offset<=r.end)||rows.at(-1);
 return {blockId:row.block.id,offset:Math.max(0,Math.min(row.block.text.length,offset-row.start))};
}
export function editPlainText(doc,text){
 const before=plainText(doc.blocks);if(before===text)return;
 let start=0,end=before.length,nextEnd=text.length;
 while(start<end&&start<nextEnd&&before[start]===text[start])start++;
 while(end>start&&nextEnd>start&&before[end-1]===text[nextEnd-1]){end--;nextEnd--;}
 const rows=plainLayout(doc.blocks);
 let first=rows.findIndex((r,i)=>start<(rows[i+1]?.fullStart??Infinity));
 let last=first;while(last<rows.length-1&&end>rows[last].fullEnd)last++;
 const head=rows[first],tail=rows[last],block=head.block,aliases={};
 reconcileAnnotations(doc);
 // Editing only a source label or trailing whitespace does not alter the body.
 if(last===first&&end<=head.start&&start<head.start){block.plainPrefix=before.slice(head.fullStart,start)+text.slice(start,nextEnd)+before.slice(end,head.start);return;}
 if(last===first&&start>=head.end&&end>head.end){block.plainSuffix=before.slice(head.end,start)+text.slice(start,nextEnd)+before.slice(end,head.fullEnd);return;}
 if(last===first&&block.plainBody!==undefined&&start>=head.start&&end<=head.end){
  const raw=before.slice(head.start,start)+text.slice(start,nextEnd)+before.slice(end,head.end);
  block.plainBody=raw;editBlock(block,subtitleText(raw).trim());reconcileAnnotations(doc);return;
 }
 if(rows.slice(first,last+1).some(r=>r.block.plainBody!==undefined)){
  // An edit crossing subtitle headers changes the literal structure. Keep the
  // unaffected cues and conservatively require review for affected quotations.
  const affected=new Set(rows.slice(first,last+1).map(r=>r.block.id));
  for(const note of doc.notes)if(affected.has(note.blockId)&&note.anchor){note.needsReview=true;note.reviewReason='字幕结构已改变，请重新关联正文。';note.anchor=null;}
  for(const row of rows.slice(first,last+1)){row.block.text=body(row.block);delete row.block.plainBody;}
 }
 let merged=block.text;
 for(let i=first+1;i<=last;i++){
  const removed=rows[i].block,gap=before.slice(rows[i-1].end,rows[i].start),offset=merged.length+gap.length;merged+=gap+removed.text;
  mergeAnnotationAnchors(doc,block.id,removed.id,offset,merged);
  block.original+='\n\n'+removed.original;aliases[removed.id]=block.id;
  if(removed.status!=='unreviewed')block.status='pending';
 }
 if(last>first){block.end=null;doc.blocks.splice(first+1,last-first);}
 const newPrefix=start<head.start?before.slice(head.fullStart,start):before.slice(head.fullStart,head.start);
 const newSuffix=end>tail.end?before.slice(end,tail.fullEnd):before.slice(tail.end,tail.fullEnd);
 block.plainPrefix=newPrefix;block.plainSuffix=newSuffix;
 editBlock(block,before.slice(Math.min(head.start,start),start)+text.slice(start,nextEnd)+before.slice(end,Math.max(end,tail.end)));
 repairReferences(doc,aliases);
 reconcileAnnotations(doc);
}
