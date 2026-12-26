import {validateCases} from './case-study.mjs';
import {validateIdentityRules} from './workflow.mjs';
import {newProfile,validateProfile,reviseProfile} from './conventions.mjs';
export function newProject(name,reviewer='') {
 const at=Date.now();return {kind:'project',schema:2,cases:[],id:crypto.randomUUID(),name:name.trim(),description:'',reviewer,createdAt:at,updatedAt:at,profiles:[newProfile()],audit:[],identityProcessing:{enabled:false,entries:[]}};
}
export function validateProject(p) {
 if(p?.schema===1){p=structuredClone(p);p.schema=2;p.cases??=[];}
 if(!p||p.kind!=='project'||p.schema!==2||typeof p.id!=='string'||!/^[\w-]{1,80}$/.test(p.id)||['settings','__proto__','constructor','prototype'].includes(p.id)||typeof p.name!=='string'||!p.name.trim()||p.name.length>160||typeof p.description!=='string'||typeof p.reviewer!=='string'||!Number.isFinite(p.createdAt)||!Number.isFinite(p.updatedAt)||!Array.isArray(p.profiles)||!p.profiles.length||p.profiles[0]?.version!==1||!Array.isArray(p.audit)||!p.identityProcessing||p.identityProcessing.enabled!==false||!Array.isArray(p.identityProcessing.entries)||p.identityProcessing.entries.length)throw Error('项目数据无效');
 validateCases(p.cases);
 if(p.terms!==undefined&&(!Array.isArray(p.terms)||p.terms.some(t=>!t||typeof t.from!=='string'||!t.from.trim()||typeof t.to!=='string')))throw Error('项目术语无效');
 if(p.sharingRules!==undefined)validateIdentityRules(p.sharingRules);
 if(p.journal!==undefined&&(!Array.isArray(p.journal)||new Set(p.journal.map(n=>n?.id)).size!==p.journal.length||p.journal.some(n=>!n||typeof n.id!=='string'||typeof n.text!=='string'||!n.text.trim()||!Number.isFinite(n.at)||n.citation&&(![null,'string'].includes(n.citation.documentId===null?null:typeof n.citation.documentId)||typeof n.citation.blockId!=='string'||typeof n.citation.quote!=='string'||n.citation.time!==null&&!Number.isFinite(n.citation.time)))))throw Error('项目研究日志无效');
 for(let i=0;i<p.profiles.length;i++){validateProfile(p.profiles[i]);if(i&&(p.profiles[i].id!==p.profiles[0].id||p.profiles[i].version!==p.profiles[i-1].version+1))throw Error('项目约定版本无效');}
 const ids=new Set();for(const r of p.audit){if(!r||typeof r.id!=='string'||ids.has(r.id)||!Number.isFinite(r.at)||typeof r.reviewer!=='string'||typeof r.action!=='string'||!Object.hasOwn(r,'before')||!Object.hasOwn(r,'after'))throw Error('项目操作记录无效');ids.add(r.id);}
 return structuredClone(p);
}
export const currentProfile=project=>project.profiles.at(-1);
export function recordProject(project,before,action) {
 project.updatedAt=Date.now();project.audit.push({id:crypto.randomUUID(),at:project.updatedAt,reviewer:project.reviewer,action,before,after:{cases:structuredClone(project.cases||[]),name:project.name,description:project.description,reviewer:project.reviewer,profile:structuredClone(currentProfile(project)),terms:structuredClone(project.terms||[]),journal:structuredClone(project.journal||[]),sharingRules:structuredClone(project.sharingRules||[])}});
}
export function updateProjectProfile(project,changes) {
 const before=structuredClone(currentProfile(project)),next=reviseProfile(before,changes);project.profiles.push(next);recordProject(project,before,'convention');return next;
}
export function adoptProject(doc,project) {
 validateProject(project);if(doc.projectId!==project.id)doc.caseId=null;doc.projectId=project.id;doc.convention={scope:'project',profile:structuredClone(currentProfile(project))};if(!doc.reviewer)doc.reviewer=project.reviewer;
}
export function detachProject(doc) {doc.projectId=null;doc.caseId=null;doc.convention.scope='file';}
// Organizing a transcript must not silently replace its adopted transcription rules.
export function moveToProject(doc,project=null,{adopt=false}={}) {
 if(project)validateProject(project);
 if(adopt&&project){adoptProject(doc,project);return;}
 if(doc.projectId!==project?.id){doc.convention.scope='file';doc.caseId=null;}
 doc.projectId=project?.id||null;
}
export function profileOutdated(doc,project) {return doc.convention.scope==='project'&&doc.projectId===project?.id&&(doc.convention.profile.id!==currentProfile(project).id||doc.convention.profile.version!==currentProfile(project).version);}

export function remapJournal(project,documentIds){
 for(const entry of project.journal||[]){if(!entry.citation)continue;const old=entry.citation.documentId;entry.citation={...entry.citation,originalDocumentId:entry.citation.originalDocumentId||old,documentId:documentIds.get(old)||null};}
 return project;
}
