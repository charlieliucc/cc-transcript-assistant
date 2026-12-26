// Persistent operation records are separate from the undo stack and snapshots.
export function auditState(doc,prior=null,blockIds=null) {
 const state=structuredClone({name:doc.name,summary:doc.summary,caseId:doc.caseId,interview:doc.interview,caseOrigin:doc.caseOrigin,notes:doc.notes,speakers:doc.speakers,fileTerms:doc.fileTerms,convention:doc.convention,projectId:doc.projectId,reviewer:doc.reviewer,sharingRules:doc.sharingRules,audio:doc.audio?{name:doc.audio.name,size:doc.audio.size,modified:doc.audio.modified}:null,snapshots:doc.snapshots.map(s=>({id:s.id,label:s.label,at:s.at}))});
 if(prior&&blockIds){const old=new Map(prior.blocks.map(b=>[b.id,b])),changed=new Set(blockIds);state.blocks=doc.blocks.map(b=>changed.has(b.id)||!old.has(b.id)?structuredClone(b):old.get(b.id));}
 else state.blocks=structuredClone(doc.blocks);
 return state;
}
const equal=(a,b)=>a===b||JSON.stringify(a)===JSON.stringify(b);
export function appendAudit(doc,before,action='edit',blockIds=null) {
 const after=auditState(doc,before,blockIds),changes=[];
 for(const key of ['blocks','notes']){
  const old=new Map((before?.[key]||[]).map(v=>[v.id,v])),next=new Map(after[key].map(v=>[v.id,v]));
  for(const id of new Set([...old.keys(),...next.keys()])){
   const a=old.get(id),b=next.get(id);if(equal(a,b))continue;
   changes.push({entity:key==='blocks'?'paragraph':(b??a).kind==='memo'?'memo':'annotation',id,before:a??null,after:b??null});
  }
  if(!equal((before?.[key]||[]).map(v=>v.id),after[key].map(v=>v.id)))changes.push({entity:key+'Order',before:(before?.[key]||[]).map(v=>v.id),after:after[key].map(v=>v.id)});
 }
 for(const key of ['summary','caseId','interview','caseOrigin','name','speakers','fileTerms','convention','projectId','reviewer','sharingRules','audio','snapshots'])if(!equal(before?.[key],after[key]))changes.push({entity:key,before:before?.[key]??null,after:after[key]??null});
 const last=doc.audit.at(-1),at=Date.now();
 if(action==='summary.edit'&&changes.length===1&&changes[0].entity==='summary'&&last?.action===action&&last.reviewer===doc.reviewer&&at-last.at<2000&&last.changes.length===1&&last.changes[0].entity==='summary'){
  last.changes[0].after=changes[0].after;last.at=at;
 }else if(changes.length)doc.audit.push({id:crypto.randomUUID(),at,action,reviewer:doc.reviewer,profile:{id:doc.convention.profile.id,version:doc.convention.profile.version},changes});
 return after;
}
export function validateAudit(records) {
 if(!Array.isArray(records))throw Error('操作记录无效');
 const ids=new Set();
 for(const r of records){if(!r||typeof r.id!=='string'||ids.has(r.id)||!Number.isFinite(r.at)||typeof r.action!=='string'||typeof r.reviewer!=='string'||!r.profile||typeof r.profile.id!=='string'||!Number.isInteger(r.profile.version)||r.profile.version<1||!Array.isArray(r.changes)||!r.changes.length||r.changes.some(c=>!c||typeof c.entity!=='string'||!Object.hasOwn(c,'before')||!Object.hasOwn(c,'after')))throw Error('操作记录无效');ids.add(r.id);}
}
