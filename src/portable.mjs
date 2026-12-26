import {validateCaseAssociation,remapCases} from './case-study.mjs';
import {validateDocument} from './core.mjs';
import {validateProject,remapJournal} from './projects.mjs';
import {auditState,appendAudit} from './audit.mjs';
export function portableDocument(doc) {
 const copy=validateDocument(doc);if(copy.audio)copy.audioManifest={name:copy.audio.name||String(copy.audio.path||'原音频').split(/[\\/]/).at(-1),size:copy.audio.size??null,modified:copy.audio.modified??null};copy.source=null;copy.audio=null;
 for(const key of ['incoming','sourceChanged','sourceMissing','recovered'])delete copy[key];
 return copy;
}
export function projectBundle(project,documents) {
 project=validateProject(project);
 const docs=documents.map(portableDocument);
 if(docs.some(d=>d.projectId!==project.id))throw Error('项目备份包含其他项目的文件');
 return validateBundle({kind:'transcript-project',schema:2,exportedAt:Date.now(),project:structuredClone(project),documents:docs});
}
export function validateBundle(b) {
 if(!b||b.kind!=='transcript-project'||![1,2].includes(b.schema)||!Number.isFinite(b.exportedAt)||!Array.isArray(b.documents)||b.documents.length>10000)throw Error('不支持的项目备份格式');
 b=structuredClone(b);b.schema=2;b.project=validateProject(b.project);b.documents=b.documents.map(validateDocument);const ids=new Set();
 for(const d of b.documents){validateCaseAssociation(d,b.project);if(d.projectId!==b.project.id||ids.has(d.id))throw Error('项目备份中的文件关联无效');ids.add(d.id);}
 return structuredClone(b);
}
export function importPortable(doc) {
 const copy=portableDocument(doc),before=auditState(copy);copy.id=crypto.randomUUID();copy.name+='（导入副本）';copy.projectId=null;copy.caseId=null;copy.convention.scope='file';copy.createdAt=Date.now();copy.updatedAt=Date.now();appendAudit(copy,before,'import');return copy;
}
export function importBundle(bundle) {
 const b=validateBundle(bundle),oldId=b.project.id;b.project.id=crypto.randomUUID();b.project.name+='（导入副本）';b.project.createdAt=b.project.updatedAt=Date.now();const caseIds=remapCases(b.project);
 b.project.audit.push({id:crypto.randomUUID(),at:Date.now(),reviewer:b.project.reviewer,action:'import',before:{projectId:oldId},after:{projectId:b.project.id}});
 b.documents=b.documents.map(d=>{const next=portableDocument(d),before=auditState(next);next.id=crypto.randomUUID();next.projectId=b.project.id;next.caseId=caseIds.get(next.caseId)||null;for(const s of next.snapshots)if(s.projectId===oldId)s.projectId=b.project.id;next.createdAt=next.updatedAt=Date.now();appendAudit(next,before,'import');return next;});
 remapJournal(b.project,new Map(bundle.documents.map((d,i)=>[d.id,b.documents[i].id])));
 return validateBundle(b);
}
