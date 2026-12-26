import {diffChars} from 'diff';

export const issueCategories = {inaudible:'听不清',uncertain:'听辨存疑',person:'人名待查',term:'术语待查',speaker:'说话人存疑'};
export const isIssue = note => note.kind === 'issue';
export const isAnnotation = note => note.kind === 'annotation';
export const isReview = note => isIssue(note)||isAnnotation(note);
export const makeAnchor = (text,start,end) => ({start,end,text:text.slice(start,end),source:text});

function flagChanged(note,reason) {
  note.needsReview = true;
  note.reviewReason = reason;
  if (isReview(note)) note.status = 'pending';
}

// Track the selected occurrence through edits. Never guess among identical phrases.
function updateAnchor(note,text) {
  const a=note.anchor;
  if(a.source===text)return;
  let old=0,start=a.start,end=a.end,touched=false;
  const changes=diffChars(a.source,text);
  for(const part of changes){
    const length=part.value.length;
    if(part.added){
      if(old<=a.start){start+=length;end+=length;}
      else if(old<a.end){end+=length;touched=true;}
    }else if(part.removed){
      const to=old+length;
      start-=Math.max(0,Math.min(to,a.start)-old);
      end-=Math.max(0,Math.min(to,a.end)-old);
      if(old<a.end&&to>a.start)touched=true;
      old=to;
    }else old+=length;
  }
  note.anchor=makeAnchor(text,Math.max(0,start),Math.max(start,end));
  if(touched)flagChanged(note,'引用文字已被修改，请检查对应关系。');
}

export function reconcileAnnotations(doc) {
  const blocks=new Map(doc.blocks.map(b=>[b.id,b]));
  for(const note of doc.notes){
    const block=blocks.get(note.blockId);
    if(isAnnotation(note)&&note.placement==='audio')continue;
    if(!block){if(note.quote||isReview(note))flagChanged(note,'原段落已不存在，请重新关联正文。');continue;}
    if(note.anchor){updateAnchor(note,block.text);continue;}
    if(!note.quote)continue;
    const at=block.text.indexOf(note.quote);
    if(!note.needsReview&&at>=0&&block.text.indexOf(note.quote,at+1)<0)note.anchor=makeAnchor(block.text,at,at+note.quote.length);
    else flagChanged(note,'原引用已变化或出现多次，请选中文字重新关联。');
  }
}

export function createIssue(doc,range,fields={}) {
  const block=doc.blocks.find(b=>b.id===range?.blockId);
  if(!block||!Number.isInteger(range.start)||!Number.isInteger(range.end)||range.start<0||range.end<=range.start||range.end>block.text.length||block.text.slice(range.start,range.end)!==range.text)throw Error('选中文字已经变化，请重新选择。');
  if(!Object.hasOwn(issueCategories,fields.category))throw Error('请选择疑点类型。');
  const note={id:crypto.randomUUID(),kind:'issue',blockId:block.id,quote:range.text,originalQuote:range.text,
    text:fields.text||'',category:fields.category,listenLater:fields.listenLater===true,candidates:fields.candidates||[],time:fields.time??null,endTime:fields.endTime??null,
    status:'pending',anchor:makeAnchor(block.text,range.start,range.end),needsReview:false,reviewReason:'',
    resolution:'',resolutionNote:'',decision:'',inTranscript:fields.inTranscript===true&&['inaudible','uncertain','speaker'].includes(fields.category),createdAt:Date.now(),resolvedAt:null};
  validateAnnotations([note]);doc.notes.push(note);return note;
}

export function reanchorAnnotation(doc,note,range) {
  const block=doc.blocks.find(b=>b.id===range?.blockId);
  if(!block||!Number.isInteger(range.start)||!Number.isInteger(range.end)||range.start<0||range.end<range.start||range.end>block.text.length||(!range.text&&!isAnnotation(note))||block.text.slice(range.start,range.end)!==range.text)throw Error('请先在正文选中要关联的文字。');
  note.originalQuote??=note.quote;note.quote=range.text;note.blockId=block.id;
  note.anchor=makeAnchor(block.text,range.start,range.end);note.needsReview=false;note.reviewReason='';
  if(isAnnotation(note))note.placement=range.start===range.end?'point':'range';
  if(isReview(note)){note.status='pending';note.resolvedAt=null;}
}

export function completeIssue(doc,note,{replacement=null,explanation='',candidates=note.candidates,retain=false}={}) {
  reconcileAnnotations(doc);
  const block=doc.blocks.find(b=>b.id===note.blockId),a=note.anchor;
  if(!isIssue(note)||note.needsReview||!block||!a||a.start===a.end||block.text.slice(a.start,a.end)!==a.text)throw Error('引用对应关系需要检查，请选中文字重新关联后再完成复核。');
  if(retain&&replacement!==null)throw Error('保留不确定时不能替换正文。');
  if(replacement!==null&&!replacement.trim())throw Error('请填写最终写法。');
  if(replacement!==null){
    const start=a.start,text=block.text.slice(0,a.start)+replacement+block.text.slice(a.end);
    block.text=text;if(block.status==='verified')block.status='pending';
    reconcileAnnotations(doc);
    note.anchor=makeAnchor(text,start,start+replacement.length);
  }
  note.resolution=replacement??a.text;note.resolutionNote=explanation;note.candidates=[...candidates];
  note.decision=retain?'retained':replacement===null?'kept':'replaced';note.status=retain?'retained':'resolved';note.needsReview=false;note.reviewReason='';note.resolvedAt=Date.now();
}

export function splitAnnotationAnchors(doc,id,nextId,at,end,source) {
  for(const note of doc.notes.filter(n=>n.blockId===id)){
    const a=note.anchor;
    if(!a)continue;
    if(a.start>=end){note.blockId=nextId;note.anchor=makeAnchor(source.slice(end),a.start-end,a.end-end);}
    else if(a.end<=at)note.anchor=makeAnchor(source.slice(0,at),a.start,a.end);
    else{note.anchor=makeAnchor(source.slice(0,at),Math.min(a.start,at),at);flagChanged(note,'引用跨越拆分位置或所选文字已被删除，请重新关联。');}
  }
}

export function mergeAnnotationAnchors(doc,id,removedId,offset,text) {
  for(const note of doc.notes){
    if(note.blockId!==id&&note.blockId!==removedId)continue;
    const shift=note.blockId===removedId?offset:0;
    if(note.anchor)note.anchor=makeAnchor(text,note.anchor.start+shift,note.anchor.end+shift);
    note.blockId=id;
  }
}

export function validateAnnotations(notes) {
  if(!Array.isArray(notes))throw Error('笔记数据无效');
  const ids=new Set();
  for(const n of notes){
    if(!n||typeof n.id!=='string'||ids.has(n.id)||typeof n.text!=='string'||typeof n.quote!=='string'||!['normal','pending','retained','resolved'].includes(n.status)||(n.time!==null&&(!Number.isFinite(n.time)||n.time<0)))throw Error('笔记数据无效');
    ids.add(n.id);
    if(n.anchor!==undefined&&n.anchor!==null){const a=n.anchor;if(typeof a.source!=='string'||typeof a.text!=='string'||!Number.isInteger(a.start)||!Number.isInteger(a.end)||a.start<0||a.end<a.start||a.end>a.source.length||a.source.slice(a.start,a.end)!==a.text)throw Error('引用位置无效');}
    if(n.needsReview!==undefined&&typeof n.needsReview!=='boolean')throw Error('引用复核状态无效');
    if(n.reviewReason!==undefined&&typeof n.reviewReason!=='string')throw Error('引用复核说明无效');
    if(n.kind!==undefined&&!['issue','annotation','memo'].includes(n.kind))throw Error('笔记类型无效');
    if(n.kind==='memo'){
      if(!['jotting','analytic','reflexive','method','question'].includes(n.memoType)||!['private','shareable'].includes(n.visibility)||!Number.isFinite(n.createdAt)||!Number.isFinite(n.updatedAt)||typeof n.pinned!=='boolean'||n.status!=='normal'||!(n.blockId===null||typeof n.blockId==='string'))throw Error('研究笔记数据无效');
    }
    if(isAnnotation(n)){
      if(!['inaudible','uncertain','description','nonverbal','speaker'].includes(n.category)||!['range','point','audio'].includes(n.placement)||typeof n.value!=='string'||!Array.isArray(n.candidates)||!n.candidates.every(c=>typeof c==='string')||typeof n.resolutionNote!=='string'||typeof n.resolution!=='string'||!Number.isFinite(n.createdAt)||!(n.resolvedAt===null||Number.isFinite(n.resolvedAt)))throw Error('转写标注无效');
      if(n.placement==='audio'?n.anchor!==null||n.time===null:!n.anchor&&!n.needsReview)throw Error('标注位置无效');
      if(n.anchor&&!n.needsReview&&((n.placement==='point')!==(n.anchor.start===n.anchor.end)))throw Error('标注位置类型无效');
      if((n.time===null)!==(n.endTime===null)||n.endTime!==null&&(!Number.isFinite(n.endTime)||n.endTime<=n.time))throw Error('标注音频范围无效');
      continue;
    }
    if(!isIssue(n))continue;
    if(n.inTranscript!==undefined&&(typeof n.inTranscript!=='boolean'||n.inTranscript&&!['inaudible','uncertain','speaker'].includes(n.category)))throw Error('疑点的正文导出设置无效');
    if(n.listenLater!==undefined&&typeof n.listenLater!=='boolean')throw Error('稍后回听标记无效');
    if(!Object.hasOwn(issueCategories,n.category)||!['pending','resolved','retained'].includes(n.status)||!Array.isArray(n.candidates)||!n.candidates.every(c=>typeof c==='string')||typeof n.resolution!=='string'||typeof n.resolutionNote!=='string')throw Error('疑点复核数据无效');
    if((n.time===null)!==(n.endTime===null)||n.endTime!==null&&(!Number.isFinite(n.endTime)||n.endTime<=n.time))throw Error('疑点音频范围无效');
    if(n.originalQuote!==undefined&&typeof n.originalQuote!=='string')throw Error('疑点原引用无效');
    if(n.resolvedAt!==null&&!Number.isFinite(n.resolvedAt))throw Error('疑点完成时间无效');
  }
}

export function issueExportLines(note,formatTime) {
  return [
    `${issueCategories[note.category]} · ${note.status==='retained'?'已核查 · 保留不确定':note.status==='resolved'?'已解决':'待处理'}${note.needsReview?' · 引用待复核':''}`,
    ...(note.time===null?[]:[`音频：${formatTime(note.time)} – ${formatTime(note.endTime)}`]),
    `引用：${note.quote}`,
    ...(note.originalQuote&&note.originalQuote!==note.quote?[`最初引用：${note.originalQuote}`]:[]),
    ...(note.text?[`问题：${note.text}`]:[]),
    ...(note.candidates.length?[`候选写法：${note.candidates.join(' / ')}`]:[]),
    ...(note.resolution?[`最近处理：${note.decision==='retained'?'保留不确定':note.decision==='replaced'?'替换正文':'保留原文'}；${note.status==='retained'?'保留文字':'最终写法'}：${note.resolution}`]:[]),
    ...(note.resolutionNote?[`处理说明：${note.resolutionNote}`]:[]),
    ...(note.needsReview?[`需要检查：${note.reviewReason}`]:[]),''
  ];
}
