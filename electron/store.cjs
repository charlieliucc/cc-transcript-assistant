const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
class Store {
  constructor(root,type='document') { this.root = root; this.type=type;this.queue = Promise.resolve();this.listCache=new Map(); }
  withLock(action) {const job=this.queue.catch(()=>{}).then(action);this.queue=job;return job;}
  file(id) { if (!/^[\w-]{1,80}$/.test(id)) throw Error('无效的文件标识'); return path.join(this.root, id + '.json'); }
  async validate(id,value){if(id==='settings'&&this.type==='document')return value;if(value?.id!==id)throw Error('记录标识与文件名不一致');const module=await import(this.type==='project'?'../src/projects.mjs':'../src/core.mjs');return (this.type==='project'?module.validateProject:module.validateDocument)(value);}
  async read(id) { const file = this.file(id); const parse = async target => { const value=JSON.parse(await fs.readFile(target,'utf8'));return await this.validate(id,value); }; try { return await parse(file); } catch(e) { try { return {...await parse(file+'.bak'),recovered:true}; } catch { if(e.code==='ENOENT')return null; throw e; } } }
  save(id,data) {
    const run=this.queue.catch(()=>{}).then(async()=>{
      data=await this.validate(id,data)||data;
      await fs.mkdir(this.root,{recursive:true});
      const file=this.file(id),temp=file+'.'+crypto.randomUUID()+'.tmp';
      try {
        const handle=await fs.open(temp,'wx');
        try{await handle.writeFile(JSON.stringify(data));await handle.sync();}finally{await handle.close();}
        let prior=null;
        try{prior=await fs.readFile(file,'utf8');}catch(error){if(error.code!=='ENOENT')throw error;}
        if(prior!==null){
          let valid=true;try{await this.validate(id,JSON.parse(prior));}catch{valid=false;}
          // Do not replace a good recovery file with a semantically corrupt record.
          if(valid)await fs.copyFile(file,file+'.bak');
        }
        await fs.rename(temp,file);
      }finally{await fs.rm(temp,{force:true}).catch(()=>{});}
    });
    this.queue=run;return run;
  }
  remove(id) { if(id==='settings')throw Error('不能删除应用设置');const file=this.file(id); const run=this.queue.catch(()=>{}).then(async()=>{const token=crypto.randomUUID();const directory=path.join(this.root,'removed',token);await fs.mkdir(directory,{recursive:true});await fs.rename(file,path.join(directory,id+'.json'));try{await fs.rename(file+'.bak',path.join(directory,id+'.json.bak'));}catch(e){if(e.code!=='ENOENT')throw e;}return {token,id};});this.queue=run;return run; }
  restore({token,id},transform=null) { this.file(token);const file=this.file(id);const run=this.queue.catch(()=>{}).then(async()=>{try{await fs.access(file);throw Error('同一记录已经存在，无法覆盖');}catch(e){if(e.code!=='ENOENT')throw e;}const directory=path.join(this.root,'removed',token);
    if(transform){
      const original=await this.validate(id,JSON.parse(await fs.readFile(path.join(directory,id+'.json'),'utf8'))),next=await this.validate(id,await transform(original)),temp=file+'.'+crypto.randomUUID()+'.tmp';
      try{const handle=await fs.open(temp,'wx');try{await handle.writeFile(JSON.stringify(next));await handle.sync();}finally{await handle.close();}await fs.rename(temp,file);}finally{await fs.rm(temp,{force:true});}
      // Keep the removed originals in their recovery directory; no stale association enters .bak.
    }else{await fs.rename(path.join(directory,id+'.json'),file);try{await fs.rename(path.join(directory,id+'.json.bak'),file+'.bak');}catch(e){if(e.code!=='ENOENT')throw e;}}
    return id;});this.queue=run;return run; }
  async diagnostics(id) {
    const file=this.file(id),files=[];
    for(const suffix of ['', '.bak']){try{const stat=await fs.stat(file+suffix);let error=null;try{await this.validate(id,JSON.parse(await fs.readFile(file+suffix,'utf8')));}catch(e){error=e.message;}files.push({name:path.basename(file+suffix),bytes:stat.size,modified:stat.mtimeMs,valid:!error,error});}catch(e){if(e.code!=='ENOENT')files.push({name:path.basename(file+suffix),valid:false,error:e.message});}}
    return {id,type:this.type,files};
  }
  async recover(id) {
    return this.withLock(async()=>{
      const file=this.file(id),backup=await this.validate(id,JSON.parse(await fs.readFile(file+'.bak','utf8')));
      const temp=file+'.'+crypto.randomUUID()+'.tmp';
      try{await fs.copyFile(file,file+'.damaged-'+Date.now());}catch(e){if(e.code!=='ENOENT')throw e;}
      try{const h=await fs.open(temp,'wx');try{await h.writeFile(JSON.stringify(backup));await h.sync();}finally{await h.close();}await fs.rename(temp,file);}finally{await fs.rm(temp,{force:true});}
      this.listCache.delete(id);return backup;
    });
  }
  async list({includeErrors=this.type==='document'}={}) {
    await fs.mkdir(this.root,{recursive:true});const out=[],names=await fs.readdir(this.root);
    const ids=[...new Set(names.filter(f=>/\.json(?:\.bak)?$/.test(f)&&!/^settings\.json/.test(f)).map(f=>f.replace(/\.json(?:\.bak)?$/,'')))].filter(id=>/^[\w-]{1,80}$/.test(id));
    for(const id of ids){
      try{
        const stats=await Promise.all(['','.bak'].map(s=>fs.stat(this.file(id)+s).then(s=>[s.mtimeMs,s.ctimeMs,s.size]).catch(e=>{if(e.code==='ENOENT')return null;throw e;}))),signature=JSON.stringify(stats),cached=this.listCache.get(id);
        if(cached?.signature===signature){out.push(structuredClone(cached.row));continue;}
        const d=await this.read(id);if(!d)throw Error('记录无法读取');
        const row=this.type==='project'?d:{id:d.id,name:d.name,createdAt:d.createdAt,updatedAt:d.updatedAt,projectId:d.projectId,caseId:d.caseId,interview:d.interview,hasSummary:Boolean(d.summary?.text.trim()),source:d.source,done:d.blocks.filter(b=>b.status==='verified').length,total:d.blocks.length,checkpoint:d.blocks.findIndex(b=>b.id===d.checkpoint)+1,reviewStatus:Boolean(d.preferences.reviewStatus),location:d.source?.path||null,recovered:d.recovered===true};
        this.listCache.set(id,{signature,row});out.push(structuredClone(row));
      }catch(e){this.listCache.delete(id);if(includeErrors)out.push({id,name:'需要恢复的'+(this.type==='project'?'项目':'转写')+' · '+id.slice(0,8),damaged:true,error:e.message,createdAt:0,updatedAt:0,total:0,done:0});}
    }
    for(const id of this.listCache.keys())if(!ids.includes(id))this.listCache.delete(id);
    return out.sort((a,b)=>b.updatedAt-a.updatedAt);
  }
}
module.exports={Store};
