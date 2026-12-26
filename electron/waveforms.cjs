const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const {Worker}=require('node:worker_threads');
class Waveforms {
 constructor(root){this.root=root;this.pending=new Map();}
 async key(file){const s=await fs.stat(file);return crypto.createHash('sha256').update(JSON.stringify([file,s.size,s.mtimeMs])).digest('hex');}
 valid(data){return data&&Array.isArray(data.peaks)&&data.peaks.length===1400&&data.peaks.every(v=>Number.isFinite(v)&&v>=0&&v<=1);}
 async save(file,data,key=null){if(!this.valid(data))throw Error('波形缓存无效');const current=await this.key(file);if(key&&current!==key)return;await fs.mkdir(this.root,{recursive:true});const target=path.join(this.root,current+'.json'),temp=target+'.'+crypto.randomUUID()+'.tmp';try{await fs.writeFile(temp,JSON.stringify({peaks:data.peaks,duration:data.duration??null}));await fs.rename(temp,target);}finally{await fs.rm(temp,{force:true});}const names=(await fs.readdir(this.root)).filter(n=>/^[a-f0-9]{64}\.json$/.test(n));if(names.length>200){const rows=await Promise.all(names.map(async name=>({name,at:(await fs.stat(path.join(this.root,name))).mtimeMs})));rows.sort((a,b)=>b.at-a.at);await Promise.all(rows.slice(200).map(r=>fs.rm(path.join(this.root,r.name),{force:true})));}}
 async get(file){const key=await this.key(file);try{const data=JSON.parse(await fs.readFile(path.join(this.root,key+'.json'),'utf8'));if(this.valid(data))return {...data,cached:true};}catch{}
  if(path.extname(file).toLowerCase()!=='.wav')return null;
  if(!this.pending.has(key)){const job=new Promise((resolve,reject)=>{const worker=new Worker(path.join(__dirname,'waveform-worker.cjs'),{workerData:{file}});worker.once('message',r=>r.error?reject(Error(r.error)):resolve(r.result));worker.once('error',reject);worker.once('exit',code=>{if(code)reject(Error('波形分析进程退出'));});}).then(async data=>{if(data)await this.save(file,data,key);return data;}).finally(()=>this.pending.delete(key));this.pending.set(key,job);}
  return this.pending.get(key);
 }
}
module.exports={Waveforms};
