const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const backupName=/^transcript-backup-[\da-f]{16}-\d{13}-[\da-f-]+\.tbackup$/;
function backupDue(config,now=Date.now()) {return config?.enabled===true&&now-(config.lastSuccess||0)>=(config.intervalHours||24)*3600000&&now-(config.lastAttempt||0)>=15*60000;}
class Maintenance {
 constructor(store,projects){this.store=store;this.projects=projects;this.queue=Promise.resolve();this.workspaceId=crypto.createHash('sha256').update(path.resolve(store.root)).digest('hex').slice(0,16);}
 owns(name){return backupName.test(name)&&name.startsWith(`transcript-backup-${this.workspaceId}-`);}
 run(action){const job=this.queue.catch(()=>{}).then(action);this.queue=job;return job;}
 async capture(){return this.store.withLock(()=>this.projects.withLock(async()=>{
  const rows=await this.store.list(),ps=await this.projects.list({includeErrors:true});
  if([...rows,...ps].some(r=>r.damaged))throw Error('存在损坏记录，请先恢复；未创建可能遗漏资料的备份');
  const documents=[];for(const row of rows)documents.push(await this.store.read(row.id));
  const {portableDocument}=await import('../src/portable.mjs');
  return {kind:'transcript-workspace',schema:2,workspaceId:this.workspaceId,exportedAt:Date.now(),projects:ps,documents:documents.map(portableDocument)};
 }));}
 async validate(input){
  if(!input||input.kind!=='transcript-workspace'||![1,2].includes(input.schema)||!Number.isFinite(input.exportedAt)||!Array.isArray(input.projects)||!Array.isArray(input.documents)||input.projects.length>10000||input.documents.length>10000)throw Error('备份格式无效');
  const {validateDocument}=await import('../src/core.mjs'),{validateProject}=await import('../src/projects.mjs');
  input=structuredClone(input);input.schema=2;input.projects=input.projects.map(validateProject);input.documents=input.documents.map(validateDocument);
  const {validateCaseAssociation}=await import('../src/case-study.mjs');const byProject=new Map(input.projects.map(p=>[p.id,p]));
  const ids=new Set(),projects=new Set();for(const p of input.projects){validateProject(p);if(projects.has(p.id))throw Error('重复的项目');projects.add(p.id);}
  for(const d of input.documents){validateCaseAssociation(d,byProject.get(d.projectId));if(ids.has(d.id)||d.projectId&&!projects.has(d.projectId))throw Error('备份的项目关联无效');ids.add(d.id);}
  return input;
 }
 async create(config){return this.run(async()=>{
  if(!config?.directory||!path.isAbsolute(config.directory))throw Error('请先选择备份目录');
  const directory=path.resolve(config.directory);await fs.mkdir(directory,{recursive:true});
  const real=await fs.realpath(directory);
  for(const root of [this.store.root,this.projects.root]){const base=await fs.realpath(root).catch(()=>path.resolve(root));if(real===base||real.startsWith(base+path.sep))throw Error('请选择校对记录目录之外的备份位置');}
  const bundle=await this.capture();await this.validate(bundle);
  const name=`transcript-backup-${this.workspaceId}-${Date.now()}-${crypto.randomUUID()}.tbackup`,file=path.join(directory,name),temp=file+'.tmp';
  try{const h=await fs.open(temp,'wx');try{await h.writeFile(JSON.stringify(bundle));await h.sync();}finally{await h.close();}await fs.rename(temp,file);}finally{await fs.rm(temp,{force:true});}
  const keep=Math.max(1,Math.min(100,Number(config.retain)||10));
  const own=(await fs.readdir(directory)).filter(n=>this.owns(n)).sort().reverse();
  for(const old of own.slice(keep))await fs.rm(path.join(directory,old));
  return {name,at:bundle.exportedAt,documents:bundle.documents.length,projects:bundle.projects.length};
 });}
 async list(config){if(!config?.directory)return [];const names=await fs.readdir(config.directory).catch(e=>{if(e.code==='ENOENT')return [];throw e;});return names.filter(n=>this.owns(n)).sort().reverse();}
 async inspect(file){const s=await fs.stat(file);if(s.size>500*1024*1024)throw Error('备份超过 500 MiB');const bundle=await this.validate(JSON.parse(await fs.readFile(file,'utf8')));return bundle;}
 async restore(bundle){return this.run(async()=>{
  bundle=await this.validate(bundle);const {remapCases}=await import('../src/case-study.mjs');const caseIds=new Map();const {portableDocument}=await import('../src/portable.mjs'),{appendAudit,auditState}=await import('../src/audit.mjs');
  const map=new Map(bundle.projects.map(p=>[p.id,crypto.randomUUID()])),ps=bundle.projects.map(p=>{const next=structuredClone(p);next.id=map.get(p.id);next.name+='（恢复副本）';caseIds.set(p.id,remapCases(next));next.createdAt=next.updatedAt=Date.now();next.audit.push({id:crypto.randomUUID(),at:Date.now(),reviewer:next.reviewer,action:'backup.restore',before:{projectId:p.id},after:{projectId:next.id}});return next;});
  const docs=bundle.documents.map(d=>{const next=portableDocument(d),before=auditState(next);next.id=crypto.randomUUID();next.name+='（恢复副本）';next.projectId=map.get(d.projectId)||null;next.caseId=caseIds.get(d.projectId)?.get(d.caseId)||null;for(const s of next.snapshots)if(map.has(s.projectId))s.projectId=map.get(s.projectId);next.createdAt=next.updatedAt=Date.now();appendAudit(next,before,'backup.restore');return next;});
  const {remapJournal}=await import('../src/projects.mjs');const documentIds=new Map(bundle.documents.map((d,i)=>[d.id,docs[i].id]));for(const p of ps)remapJournal(p,documentIds);
  // New IDs only; rollback removes only records created by this restore.
  const written=[];try{for(const p of ps){await this.projects.save(p.id,p);written.push(this.projects.file(p.id));}for(const d of docs){await this.store.save(d.id,d);written.push(this.store.file(d.id));}}catch(e){for(const file of written)await fs.rm(file,{force:true});throw e;}
  return {documents:docs.length,projects:ps.length,documentId:docs[0]?.id||null};
 });}
}
module.exports={Maintenance,backupDue};
