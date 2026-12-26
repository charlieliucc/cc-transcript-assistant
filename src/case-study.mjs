// Case studies organize repeated interviews; they never infer speaker identity.
const validId=id=>typeof id==='string'&&/^[\w-]{1,80}$/.test(id)&&!['settings','__proto__','constructor','prototype'].includes(id);
export const summaryTemplate='本次访谈概述：\n\n主要内容与关键事件：\n\n值得关注的主题：\n\n与前次访谈相比的变化：\n\n后续追问：\n';
export function newCase(name='新个案') {
 const at=Date.now();return {id:crypto.randomUUID(),name,code:'',description:'',createdAt:at,updatedAt:at};
}
export function validateCases(cases) {
 if(!Array.isArray(cases)||cases.length>10000)throw Error('个案数据无效');
 const ids=new Set(),codes=new Set();
 for(const c of cases){
  if(!c||!validId(c.id)||ids.has(c.id)||typeof c.name!=='string'||!c.name.trim()||c.name.length>160||typeof c.code!=='string'||c.code.length>80||typeof c.description!=='string'||c.description.length>50000||!Number.isFinite(c.createdAt)||!Number.isFinite(c.updatedAt))throw Error('个案资料无效');
  const code=c.code.trim().toLocaleLowerCase();if(code&&codes.has(code))throw Error('同一项目中的个案编号不能重复');
  ids.add(c.id);if(code)codes.add(code);
 }
}
export function validInterviewDate(value) {
 if(value==='')return true;
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value<'0001-01-01')return false;
 const d=new Date(value+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value;
}
export function validateSummary(summary) {
 if(!summary||typeof summary.text!=='string'||summary.text.length>200000||!(summary.updatedAt===null||Number.isFinite(summary.updatedAt)))throw Error('文稿总结无效（最多 20 万字）');
}
export function validateStudyFields(doc) {
 if(!(doc.caseId===null||validId(doc.caseId))||doc.caseId&&!doc.projectId)throw Error('个案关联无效');
 if(!doc.interview||!validInterviewDate(doc.interview.date)||typeof doc.interview.label!=='string'||doc.interview.label.length>160)throw Error('访谈日期或场次无效');
 validateSummary(doc.summary);
 if(doc.caseOrigin!==undefined&&(!doc.caseOrigin||typeof doc.caseOrigin.name!=='string'||typeof doc.caseOrigin.code!=='string'||typeof doc.caseOrigin.projectName!=='string'))throw Error('原个案来源无效');
}
export function validateCaseAssociation(doc,project) {
 if(doc.caseId&&(!project||doc.projectId!==project.id||!project.cases?.some(c=>c.id===doc.caseId)))throw Error('个案不属于当前项目或已不存在，请重新选择文稿归属');
}
export function assignCase(doc,project,caseId=null) {
 validateCaseAssociation({...doc,caseId},project);doc.caseId=caseId;
 if(caseId){const c=project.cases.find(c=>c.id===caseId);doc.caseOrigin={name:c.name,code:c.code,projectName:project.name};}
}
export const interviewOrder=(a,b)=>(a.interview?.date||'9999').localeCompare(b.interview?.date||'9999')||(a.createdAt||0)-(b.createdAt||0)||a.id.localeCompare(b.id);
export function summaryText(doc) {
 return ['文稿总结',doc.name,[doc.interview?.label,doc.interview?.date].filter(Boolean).join(' · '),'',doc.summary?.text||'（尚未填写总结）'].join('\n');
}
export function caseSummaryText(project,study,documents) {
 return [`个案访谈总结汇总`,project.name,`${study.code?study.code+' · ':''}${study.name}`,study.description||'',...documents.filter(d=>d.projectId===project.id&&d.caseId===study.id).sort(interviewOrder).map(d=>'\n────────────────────\n'+summaryText(d))].join('\n');
}
// Portable copies receive fresh IDs, including every case, before documents link to them.
export function remapCases(project) {
 const ids=new Map();for(const c of project.cases||[]){const old=c.id;c.id=crypto.randomUUID();ids.set(old,c.id);}return ids;
}
