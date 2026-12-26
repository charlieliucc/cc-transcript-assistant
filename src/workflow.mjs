import {isReview,isIssue,isAnnotation} from './review.mjs';
import {annotatedTranscript} from './annotations.mjs';

export function reviewQueue(doc,{status='pending',category='',position='',audio='',sort='document',query='',later=false}={}) {
 const order=new Map(doc.blocks.map((b,i)=>[b.id,i])),term=query.trim().toLocaleLowerCase();
 return doc.notes.filter(isReview).filter(n=>{
  const waiting=n.status==='pending'||n.needsReview;
  return (status==='all'||(status==='pending'?waiting:['resolved','retained'].includes(n.status)&&!n.needsReview))&&
   (!later||n.listenLater===true)&&(!category||n.category===category)&&(!position||position==='stale'&&n.needsReview)&&
   (!audio||(audio==='linked'?n.time!==null:n.time===null))&&
   (!term||[n.quote,n.value,n.text,...(n.candidates||[])].join('\n').toLocaleLowerCase().includes(term));
 }).sort((a,b)=>sort==='time'?(a.time??Infinity)-(b.time??Infinity)||(order.get(a.blockId)??Infinity)-(order.get(b.blockId)??Infinity)||a.id.localeCompare(b.id):sort==='created'?(a.createdAt??0)-(b.createdAt??0)||a.id.localeCompare(b.id):(order.get(a.blockId)??Infinity)-(order.get(b.blockId)??Infinity)||(a.anchor?.start??0)-(b.anchor?.start??0)||a.id.localeCompare(b.id));
}

export function deliveryCheck(doc,{duration=null,project=null}={}) {
 const entries=[],add=(kind,message,blockId=null,noteId=null)=>entries.push({kind,message,blockId,noteId});
 for(const [i,b] of doc.blocks.entries()){
  if(b.status==='unreviewed')add('unreviewed',`第 ${i+1} 段未标记已校对`,b.id);
  if(b.status==='pending')add('pending',`第 ${i+1} 段待核实`,b.id);
  if(b.start!==null&&(!Number.isFinite(b.start)||b.start<0||Number.isFinite(duration)&&b.start>duration)||b.end!==null&&(b.start===null||b.end<=b.start||Number.isFinite(duration)&&b.end>duration))add('time',`第 ${i+1} 段时间范围异常`,b.id);
 }
 for(const n of doc.notes){
  if(n.needsReview)add('anchor','引用或位置需要重新关联：'+(n.quote||n.value||n.text||'记录'),n.blockId,n.id);
  if(isReview(n)&&n.status==='pending')add('pending','待核实：'+(n.quote||n.value||n.text||'标注'),n.blockId,n.id);
  if(n.time!==null&&n.time!==undefined&&(!Number.isFinite(n.time)||n.time<0||n.endTime!==null&&n.endTime!==undefined&&(n.endTime<=n.time||Number.isFinite(duration)&&n.endTime>duration)))add('time','记录的音频范围异常',n.blockId,n.id);
 }
 if(!doc.audio)add('audio',doc.audioManifest?'音频尚未重新关联：'+doc.audioManifest.name:'未关联音频');
 else if(doc.audio.missing)add('audio','关联的音频未找到或已变化');
 for(const message of annotatedTranscript(doc).warnings)add('symbols',message);
 if(project&&doc.convention.scope==='project'&&doc.convention.profile.version!==project.profiles.at(-1).version)add('convention','文件采用的项目约定有新版本；是否采用由研究者决定');
 const counts={};for(const e of entries)counts[e.kind]=(counts[e.kind]||0)+1;
 return {name:doc.name,at:Date.now(),convention:`${doc.convention.profile.name} · v${doc.convention.profile.version}`,counts,entries,retained:doc.notes.filter(n=>isReview(n)&&n.status==='retained'&&!n.needsReview).length,verified:doc.blocks.filter(b=>b.status==='verified').length,total:doc.blocks.length};
}
export function deliveryText(report) {
 return [`交付前检查：${report.name}`,`检查时间：${new Date(report.at).toLocaleString('zh-CN')}`,`转写约定：${report.convention}`,`人工标记已校对：${report.verified} / ${report.total} 段`,`已核查并保留不确定：${report.retained} 条`,'工作位置、播放位置不作为已核查证据。','保留不确定性可以是主动的研究决定；以下清单不构成质量认证。','',...report.entries.map(e=>'• '+e.message)].join('\n');
}

export function searchDocuments(documents,query,{scope='all',limit=200}={}) {
 const term=query.trim().toLocaleLowerCase();if(!term)return {results:[],total:0};
 const results=[];let total=0;
 const add=(doc,block,note,text,offset,kind=note?'memo':'body')=>{total++;if(results.length<limit)results.push({documentId:doc.id,name:doc.name,caseId:doc.caseId||null,blockId:block?.id||null,noteId:note?.id||null,speaker:block?.speaker||'',time:note?.time??block?.start??null,offset,quote:text.slice(Math.max(0,offset-35),offset+query.length+65),kind});};
 for(const doc of documents){
  if(scope==='all'||scope==='body')for(const block of doc.blocks){let at=0;const value=block.text.toLocaleLowerCase();while((at=value.indexOf(term,at))>=0){add(doc,block,null,block.text,at);at+=term.length;}}
  if(scope==='all'||scope==='memos')for(const note of doc.notes.filter(n=>!isReview(n))){const text=[note.text,note.quote].filter(Boolean).join('\n'),at=text.toLocaleLowerCase().indexOf(term);if(at>=0)add(doc,doc.blocks.find(b=>b.id===note.blockId),note,text,at);}
  if(scope==='all'||scope==='summary'){const text=doc.summary?.text||'';let at=0;while((at=text.toLocaleLowerCase().indexOf(term,at))>=0){add(doc,null,null,text,at,'summary');at+=term.length;}}
 }
 return {results,total};
}

export function validateIdentityRules(rules) {
 if(!Array.isArray(rules)||rules.length>1000)throw Error('替换清单最多 1000 项');
 const seen=new Set();
 for(const r of rules){if(!r||typeof r.from!=='string'||!r.from.trim()||r.from.length>500||typeof r.to!=='string'||!r.to.trim()||r.to.length>500||seen.has(r.from))throw Error('请填写不重复的原写法和替换写法');seen.add(r.from);}
 return rules.map(r=>({from:r.from,to:r.to}));
}
// Candidates bind to the exact export text. Applying a stale preview must fail.
export function identityPreview(text,rules) {
 validateIdentityRules(rules);const candidates=[];
 for(const [ri,rule] of rules.entries()){let at=0;while((at=text.indexOf(rule.from,at))>=0){candidates.push({id:`${ri}:${at}`,start:at,end:at+rule.from.length,from:rule.from,to:rule.to,context:text.slice(Math.max(0,at-24),at+rule.from.length+24)});at+=rule.from.length;}}
 return {source:text,candidates:candidates.sort((a,b)=>a.start-b.start||b.end-a.end)};
}
export function applyIdentityPreview(text,preview,ids) {
 if(text!==preview.source)throw Error('导出内容已变化，请重新预览');
 const selected=new Set(ids),hits=preview.candidates.filter(c=>selected.has(c.id));let end=-1;
 for(const h of hits){if(h.start<end)throw Error('所选替换位置重叠，请取消重叠项');if(text.slice(h.start,h.end)!==h.from)throw Error('替换位置已变化');end=h.end;}
 for(const h of [...hits].reverse())text=text.slice(0,h.start)+h.to+text.slice(h.end);
 return text;
}
export function subtitleText(doc,format='srt') {
 const formatTime=t=>{const ms=Math.round(t*1000),h=Math.floor(ms/3600000),m=Math.floor(ms/60000)%60,s=Math.floor(ms/1000)%60;return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}${format==='vtt'?'.':','}${String(ms%1000).padStart(3,'0')}`;};
 if(!['srt','vtt'].includes(format))throw Error('字幕格式无效');
 if(doc.blocks.some(b=>b.start===null||b.end===null||b.end<=b.start))throw Error('字幕导出需要每段有效的起止时间，请补充结束时间或导出 Word / TXT');
 return (format==='vtt'?'WEBVTT\n\n':'')+doc.blocks.map((b,i)=>`${i+1}\n${formatTime(b.start)} --> ${formatTime(b.end)}\n${b.text}`).join('\n\n')+'\n';
}
