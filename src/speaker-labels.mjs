import {ensurePlainSource} from './plain-transcript.mjs';

function rulesFor(rows){
 const seen=new Set();return rows.filter(r=>r.label.trim()||r.name.trim()).map(r=>{
  const label=r.label.trim(),name=r.name.trim()||label;
  if(!label||label.length>80||name.length>80||/[\r\n]/.test(label+name))throw Error('请填写单行标签和名称，长度不超过 80 字。');
  if(seen.has(label))throw Error('同一个文稿标签只能设置一次。');seen.add(label);return {label,name};
 }).sort((a,b)=>b.label.length-a.label.length);
}
// Literal labels only, at a paragraph's beginning. Bare names require a word
// boundary; closed brackets supply that boundary even without a following space.
export function leadingSpeakerLabel(text,label){
 const leading=text.match(/^[\t ]*/)[0].length;if(!text.startsWith(label,leading))return null;
 const tail=text.slice(leading+label.length);
 if(tail&&!/^[\s:：]/.test(tail)&&!/[\]）)】>》]$/.test(label))return null;
 const gap=tail.match(/^[\t ]*[:：]?[\t ]*/)[0];
 return text.slice(0,leading+label.length+gap.length);
}
export function previewSpeakerLabels(doc,rows){
 const rules=rulesFor(rows),matches=[],conflicts=[];
 doc.blocks.forEach((b,index)=>{
  const known=rules.find(r=>b.speakerLabel===r.label),rule=known||rules.find(r=>leadingSpeakerLabel(b.text,r.label)!==null);if(!rule)return;
  if(!known&&b.speaker&&b.speaker!==rule.name){conflicts.push({index,blockId:b.id});return;}
  const prefix=known?'':leadingSpeakerLabel(b.text,rule.label);
  if(known&&b.speaker===rule.name)return;
  matches.push({blockId:b.id,index,before:b.text,speakerBefore:b.speaker,labelBefore:b.speakerLabel,prefix,label:rule.label,name:rule.name,after:b.text.slice(prefix.length)});
 });
 return {documentId:doc.id,matches,conflicts};
}
export function applySpeakerLabels(doc,preview){
 if(preview.documentId!==doc.id||preview.matches.some(m=>{const b=doc.blocks.find(b=>b.id===m.blockId);return !b||b.text!==m.before||b.speaker!==m.speakerBefore||b.speakerLabel!==m.labelBefore;}))throw Error('文稿已变化，请重新预览。');
 if(!preview.matches.length)return 0;
 ensurePlainSource(doc);
 for(const m of preview.matches){const b=doc.blocks.find(b=>b.id===m.blockId);
  if(m.prefix){if(b.plainBody===undefined)b.plainPrefix+=m.prefix;b.text=m.after;const originalPrefix=leadingSpeakerLabel(b.original,m.label);if(originalPrefix!==null)b.original=b.original.slice(originalPrefix.length);}
  b.speaker=m.name;b.speakerLabel=m.label;if(!doc.speakers.includes(m.name))doc.speakers.push(m.name);
 }
 return preview.matches.length;
}
// Export projection only: normalize original paragraph labels with the same
// mapping so moving a label into metadata does not become a textual revision.
export function speakerBaseline(doc,blocks){
 for(const b of blocks){const current=doc.blocks.find(c=>c.id===b.id);if(!current?.speakerLabel)continue;const prefix=leadingSpeakerLabel(b.text,current.speakerLabel);if(prefix===null)continue;b.text=b.text.slice(prefix.length);b.original=b.text;b.speaker=current.speaker;}
 return blocks;
}
