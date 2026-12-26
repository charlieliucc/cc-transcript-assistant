import {annotationTypes,formatAnnotation} from './conventions.mjs';
import {makeAnchor,validateAnnotations,isAnnotation,isIssue,reconcileAnnotations} from './review.mjs';
export const annotationStatus={normal:'描述记录',pending:'待核实',retained:'已核查 · 保留不确定',resolved:'已解决'};
export function createAnnotation(doc,range,fields) {
 const block=doc.blocks.find(b=>b.id===range?.blockId);
 if(!block||!Object.hasOwn(annotationTypes,fields.category))throw Error('请选择标注类型与正文位置');
 const placement=fields.placement||((range.start===range.end)?'point':'range');
 if(placement!=='audio'&&(!Number.isInteger(range.start)||!Number.isInteger(range.end)||range.start<0||range.end<range.start||range.end>block.text.length||block.text.slice(range.start,range.end)!==range.text))throw Error('正文位置已变化，请重新选择');
 const descriptive=['description','nonverbal'].includes(fields.category);
 if(descriptive&&!fields.value?.trim())throw Error('请填写描述内容');
 const n={id:crypto.randomUUID(),kind:'annotation',category:fields.category,placement,blockId:block.id,
  quote:placement==='audio'?'':range.text,originalQuote:placement==='audio'?'':range.text,anchor:placement==='audio'?null:makeAnchor(block.text,range.start,range.end),
  value:fields.value?.trim()||'',text:fields.text||'',candidates:fields.candidates||[],time:fields.time??null,endTime:fields.endTime??null,
  status:descriptive?'normal':'pending',needsReview:false,reviewReason:'',resolution:'',resolutionNote:'',decision:'',createdAt:Date.now(),resolvedAt:null};
 validateAnnotations([n]);doc.notes.push(n);return n;
}
export function setAnnotationStatus(doc,n,status,explanation='') {
 reconcileAnnotations(doc);
 if(!isAnnotation(n)||!Object.hasOwn(annotationStatus,status))throw Error('标注状态无效');
 if(n.needsReview&&status!=='pending')throw Error('请先重新关联正文位置');
 n.status=status;n.resolutionNote=explanation;n.resolvedAt=['resolved','retained'].includes(status)?Date.now():null;
}
const include=n=>(isAnnotation(n)&&n.status!=='resolved')||(isIssue(n)&&n.inTranscript===true&&n.status!=='resolved');
// Build an export view; never insert convention symbols into the working text.
export function annotatedTranscript(doc) {
 const texts=new Map(),warnings=[],audioOnly=[];
 for(const b of doc.blocks){
  const notes=doc.notes.filter(n=>n.blockId===b.id&&include(n));
  const positioned=[];
  for(const n of notes){
   if(n.needsReview){warnings.push('标注“'+(n.value||n.quote||annotationTypes[n.category])+'”需要重新关联正文');continue;}
   if(n.placement==='audio'){audioOnly.push(n);continue;}
   const a=n.anchor;
   if(!a||a.source!==b.text||b.text.slice(a.start,a.end)!==a.text){warnings.push('标注位置已变化，请重新关联');continue;}
   positioned.push(n);
  }
  positioned.sort((a,b)=>a.anchor.start-b.anchor.start||a.anchor.end-b.anchor.end||doc.notes.indexOf(a)-doc.notes.indexOf(b));
  let end=-1;
  for(const n of positioned){if(n.anchor.start<end)warnings.push('第 '+(doc.blocks.indexOf(b)+1)+' 段的标注位置重叠，请调整后导出');end=Math.max(end,n.anchor.end);}
  let text=b.text;
  // Reverse application preserves offsets; point annotations at the same offset keep creation order.
  for(const n of [...positioned].reverse())text=text.slice(0,n.anchor.start)+formatAnnotation(n,doc.convention.profile)+text.slice(n.anchor.end);
  texts.set(b.id,text);
 }
 for(const n of doc.notes.filter(include))if(!doc.blocks.some(b=>b.id===n.blockId))warnings.push('存在丢失段落关联的标注');
 return {texts,warnings:[...new Set(warnings)],audioOnly};
}
export function annotationLines(n,timeLabel) {
 return [`${annotationTypes[n.category]} · ${annotationStatus[n.status]}${n.needsReview?' · 位置待复核':''}`,
  `位置：${n.placement==='audio'?'仅音频区间':n.placement==='point'?'光标插入位置':'所选文字'}${n.time===null?'':`；音频 ${timeLabel(n.time)} – ${timeLabel(n.endTime)}`}`,
  ...(n.quote?[`引用：${n.quote}`]:[]),...(n.originalQuote&&n.originalQuote!==n.quote?[`最初引用：${n.originalQuote}`]:[]),...(n.value?[`标注内容：${n.value}`]:[]),
  ...(n.text?[`说明：${n.text}`]:[]),...(n.candidates.length?[`候选：${n.candidates.join(' / ')}`]:[]),...(n.resolutionNote?[`核查说明：${n.resolutionNote}`]:[]),...(n.needsReview?[`需要检查：${n.reviewReason}`]:[]),''];
}
