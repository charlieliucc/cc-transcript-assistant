const {app,BrowserWindow,ipcMain,dialog,protocol,net,Menu,session,shell} = require('electron');
const fs=require('node:fs/promises'), path=require('node:path'), {pathToFileURL}=require('node:url'),crypto=require('node:crypto');
const {Store}=require('./store.cjs');
const {Maintenance,backupDue}=require('./maintenance.cjs');
const {Waveforms}=require('./waveforms.cjs');
if(process.env.TRANSCRIPT_DATA_DIR) app.setPath('userData',path.resolve(process.env.TRANSCRIPT_DATA_DIR));
protocol.registerSchemesAsPrivileged([{scheme:'transcript',privileges:{standard:true,secure:true,supportFetchAPI:true,stream:true}}]);
const assetRoot=process.env.TRANSCRIPT_ASSET_DIR||path.join(__dirname,'../dist');
const appIcon=path.join(__dirname,'../assets',process.platform==='darwin'?'icon.png':'logo.png');
let win,store,projects,maintenance,maintenanceStore,waveforms,backupTimer,backupRunning=false,allowClose=false;const backupPreviews=new Map(),relinkPreviews=new Map(); const allowedAudio=new Map();
const validSender=e=>{if(e.sender!==win.webContents || !e.senderFrame?.url.startsWith('transcript://app/')) throw Error('无权调用');};
const handle=(name,fn)=>ipcMain.handle(name,async(e,...args)=>{validSender(e);return fn(...args);});
// Serialize project membership edits with case deletion so validation cannot race a save.
let recordQueue=Promise.resolve();
const recordAction=action=>{const job=recordQueue.catch(()=>{}).then(action);recordQueue=job;return job;};
async function saveProjectRecord(p){
 const {validateProject}=await import('../src/projects.mjs');const clean=validateProject(p),prior=await projects.read(clean.id);
 const removed=new Set((prior?.cases||[]).filter(c=>!clean.cases.some(n=>n.id===c.id)).map(c=>c.id)),rows=await store.list();
 if(rows.some(r=>r.projectId===clean.id&&r.caseId&&!clean.cases.some(c=>c.id===r.caseId)||removed.size&&r.damaged))throw Error('个案仍有关联文稿或存在需要恢复的记录，请先整理文稿后再删除');
 await projects.save(clean.id,clean);return clean;
}
async function fingerprint(file) {const hash=crypto.createHash('sha256');for await(const chunk of require('node:fs').createReadStream(file))hash.update(chunk);return hash.digest('hex');}
async function audioInfo(meta) {if(!meta?.path) return null; try {const s=await fs.stat(meta.path); if(s.size !== meta.size || s.mtimeMs !== meta.modified) return {...meta,missing:true}; const key=crypto.randomUUID();allowedAudio.set(key,meta.path);return {...meta,url:`transcript://app/audio/${key}`};}catch{return {...meta,missing:true};}}
async function load(id) {let d=await store.read(id); if(d) {if(!Number.isFinite(d.savedAt)){const savedFile=store.file(id)+(d.recovered?'.bak':'');d.savedAt=(await fs.stat(savedFile)).mtimeMs;}d.audio=await audioInfo(d.audio);if(d.source?.path) {try{d.sourceChanged=await fingerprint(d.source.path)!==d.source.hash;}catch{d.sourceMissing=true;}}}return d;}
async function textInput(file){const data=await fs.readFile(file);const hash=crypto.createHash('sha256').update(data).digest('hex');const result={name:path.basename(file),ext:path.extname(file).slice(1).toLowerCase(),bytes:new Uint8Array(data),source:{path:file,hash}};const existing=(await store.list()).find(d=>d.source?.path===file);if(existing){const saved=await load(existing.id);saved.sourceChanged=existing.source.hash!==hash;saved.incoming=result;return {existing:saved};}return result;}
async function progressInput(file){const s=await fs.stat(file);if(s.size>100*1024*1024)throw Error('进度文件过大');const {importPortable}=await import('../src/portable.mjs');const d=importPortable(JSON.parse(await fs.readFile(file,'utf8')));await store.save(d.id,d);return load(d.id);}
async function importProjectFile(file){
 const info=await fs.stat(file);if(info.size>100*1024*1024)throw Error('项目备份过大');
 const {importBundle}=await import('../src/portable.mjs');const b=importBundle(JSON.parse(await fs.readFile(file,'utf8'))),written=[];
 try{for(const d of b.documents){await store.save(d.id,d);written.push(store.file(d.id));}await projects.save(b.project.id,b.project);}catch(error){for(const f of written)await fs.rm(f,{force:true});throw error;}
 return {project:b.project,documentId:b.documents[0]?.id||null};
}
async function pickedAudio(file){const s=await fs.stat(file);return audioInfo({path:file,name:path.basename(file),size:s.size,modified:s.mtimeMs});}
app.whenReady().then(async()=>{
 if(process.platform==='darwin')app.dock.setIcon(appIcon);
 store=new Store(path.join(app.getPath('userData'),'files'));projects=new Store(path.join(app.getPath('userData'),'projects'),'project');maintenance=new Maintenance(store,projects);maintenanceStore=new Store(path.join(app.getPath('userData'),'maintenance'));waveforms=new Waveforms(path.join(app.getPath('userData'),'waveforms'));
 backupTimer=setInterval(()=>automaticBackup().catch(()=>{}),60000);backupTimer.unref();
 protocol.handle('transcript',async request=>{
  const u=new URL(request.url);let file;
  if(u.hostname==='app'&&u.pathname.startsWith('/audio/')) {
   file=allowedAudio.get(u.pathname.slice(7));if(!file)return new Response('Not found',{status:404});
   const {size}=await fs.stat(file);let start=0,end=size-1,status=200;const range=request.headers.get('range');
   if(range){const m=range.match(/^bytes=(\d*)-(\d*)$/);if(!m||(!m[1]&&!m[2]))return new Response(null,{status:416,headers:{'Content-Range':`bytes */${size}`}});if(!m[1])start=Math.max(0,size-Number(m[2]));else{start=Number(m[1]);if(m[2])end=Math.min(end,Number(m[2]));}if(start>end||start>=size)return new Response(null,{status:416,headers:{'Content-Range':`bytes */${size}`}});status=206;}
   const mime={'.wav':'audio/wav','.mp3':'audio/mpeg','.m4a':'audio/mp4','.mp4':'video/mp4','.ogg':'audio/ogg','.flac':'audio/flac','.aac':'audio/aac'}[path.extname(file).toLowerCase()]||'application/octet-stream';
   const headers={'Content-Type':mime,'Content-Length':String(end-start+1),'Accept-Ranges':'bytes'};if(status===206)headers['Content-Range']=`bytes ${start}-${end}/${size}`;
   const stream=require('node:stream').Readable.toWeb(require('node:fs').createReadStream(file,{start,end}));return new Response(stream,{status,headers});
  }
  else if(u.hostname==='app') {const name=u.pathname==='/'?'index.html':u.pathname.slice(1);if(!['index.html','app.js','style.css','assets/logo.svg'].includes(name))return new Response('Not found',{status:404});file=path.join(assetRoot,name);}
  if(!file)return new Response('Not found',{status:404});
  const response=await net.fetch(pathToFileURL(file).href,{headers:request.headers});const headers=new Headers(response.headers);headers.set('Cache-Control','no-store');return new Response(response.body,{status:response.status,headers});
 });
 handle('appInfo',()=>({version:app.getVersion(),build:'0001',date:'20261226',electron:process.versions.electron,platform:process.platform}));
 handle('openLink',key=>{const links={github:'https://github.com/charlieliucc/cc-transcript-assistant',email:'mailto:charlieliucc@outlook.com'};if(!links[key])throw Error('链接不可用');return shell.openExternal(links[key]);});
 handle('listProjects',()=>projects.list());
 handle('saveProject',p=>recordAction(()=>saveProjectRecord(p)));
 handle('caseAction',request=>recordAction(async()=>{
  if(!request||!['save','delete'].includes(request.action)||request.action==='delete'&&!request.id)throw Error('个案操作无效');
  const p=await projects.read(request.projectId);if(!p)throw Error('项目不存在');
  const {recordProject}=await import('../src/projects.mjs'),{newCase}=await import('../src/case-study.mjs');
  const before=structuredClone(p.cases),prior=p.cases.find(c=>c.id===request.id);
  if(request.id&&!prior)throw Error('个案已不存在，请刷新后重试');
  if(prior&&prior.updatedAt!==request.expectedUpdatedAt)throw Error('个案资料已变化，请重新打开后编辑');
  if(request.action==='delete')p.cases=p.cases.filter(c=>c.id!==request.id);
  else{const c=prior||newCase();Object.assign(c,{name:request.name?.trim(),code:request.code?.trim(),description:request.description?.trim(),updatedAt:Math.max(Date.now(),(prior?.updatedAt||0)+1)});if(!prior)p.cases.push(c);}
  recordProject(p,{cases:before},request.action==='delete'?'case.delete':prior?'case.edit':'case.create');return saveProjectRecord(p);
 }));
 handle('projectBackup',async id=>{const project=await projects.read(id);if(!project)throw Error('项目不存在');const docs=[];for(const row of await store.list())if(row.projectId===id)docs.push(await store.read(row.id));const {projectBundle}=await import('../src/portable.mjs');return projectBundle(project,docs);});
 handle('importProject',async()=>{const r=await dialog.showOpenDialog(win,{filters:[{name:'项目备份',extensions:['tproject']}],properties:['openFile']});return r.canceled?null:recordAction(()=>importProjectFile(r.filePaths[0]));});
 handle('remove',id=>recordAction(()=>store.remove(id)));handle('restore',token=>recordAction(()=>store.restore(token,async d=>{
  if(d.caseId){const project=await projects.read(d.projectId);if(!project?.cases.some(c=>c.id===d.caseId)){const {auditState,appendAudit}=await import('../src/audit.mjs'),before=auditState(d);d.caseId=null;d.updatedAt=Date.now();appendAudit(d,before,'case.restore.unassigned');}}
  return d;
 })));handle('list',()=>store.list());handle('load',load);
 handle('save',d=>recordAction(async()=>{const {validateDocument}=await import('../src/core.mjs');const clean=validateDocument(d);for(const key of ['sourceChanged','sourceMissing','incoming','recovered'])delete clean[key];if(clean.audio)for(const key of ['url','missing'])delete clean.audio[key];if(clean.id==='settings')throw Error('无效文件标识');if(clean.source) {const old=await store.read(d.id);clean.source=old?.source || clean.source;}const {validateCaseAssociation}=await import('../src/case-study.mjs');const project=clean.projectId?await projects.read(clean.projectId):null;validateCaseAssociation(clean,project);if(clean.caseId){const c=project.cases.find(c=>c.id===clean.caseId);clean.caseOrigin={name:c.name,code:c.code,projectName:project.name};}clean.savedAt=Date.now();await store.save(d.id,clean);return clean.savedAt;}));
 handle('openText',async()=>{const r=await dialog.showOpenDialog(win,{filters:[{name:'转写文本',extensions:['docx','txt','srt','vtt']}],properties:['openFile']});return r.canceled?null:textInput(r.filePaths[0]);});
 handle('openTexts',async()=>{const r=await dialog.showOpenDialog(win,{filters:[{name:'转写文本',extensions:['docx','txt','srt','vtt']}],properties:['openFile','multiSelections']});if(r.canceled)return null;const results=[];for(const file of r.filePaths){try{results.push({name:path.basename(file),input:await textInput(file)});}catch(error){results.push({name:path.basename(file),error:error.message});}}return results;});
 handle('openProgress',async()=>{const r=await dialog.showOpenDialog(win,{filters:[{name:'校对进度',extensions:['tcheck','json']}],properties:['openFile']});return r.canceled?null:progressInput(r.filePaths[0]);});
 handle('pickAudio',async()=>{const r=await dialog.showOpenDialog(win,{filters:[{name:'音频',extensions:['mp3','wav','m4a','aac','ogg','flac','mp4']}],properties:['openFile']});return r.canceled?null:pickedAudio(r.filePaths[0]);});
 handle('importDropped',async paths=>{if(!Array.isArray(paths)||!paths.length||paths.length>2||!paths.every(p=>typeof p==='string'&&path.isAbsolute(p)))throw Error('一次请拖入一份文本和一份音频');const text=[],media=[];for(const file of paths){if(!(await fs.stat(file)).isFile())throw Error('请拖入文件，不支持文件夹');const ext=path.extname(file).slice(1).toLowerCase();if(['docx','txt','srt','vtt','tcheck','json'].includes(ext))text.push(file);else if(['mp3','wav','m4a','aac','ogg','flac','mp4'].includes(ext))media.push(file);else throw Error('不支持该格式，请使用 DOCX、TXT、SRT、VTT、校对进度或常用音频');}if(text.length>1||media.length>1)throw Error('一次请拖入一份文本和一份音频，以免关联错误');const audio=media[0]?await pickedAudio(media[0]):null;const isProgress=text[0]&&['.tcheck','.json'].includes(path.extname(text[0]).toLowerCase());return {text:text[0]&&!isProgress?await textInput(text[0]):null,progress:isProgress?await progressInput(text[0]):null,audio};});
 handle('export',async({name,bytes})=>{if(typeof name!=='string'||name!==path.basename(name)||!(bytes instanceof Uint8Array))throw Error('导出参数无效');const r=await dialog.showSaveDialog(win,{defaultPath:name});if(r.canceled)return false;await fs.writeFile(r.filePath,bytes);return true;});

 const audioFile=url=>{const u=new URL(url);const file=u.protocol==='transcript:'&&u.hostname==='app'&&u.pathname.startsWith('/audio/')?allowedAudio.get(u.pathname.slice(7)):null;if(!file)throw Error('音频未授权');return file;};
 handle('waveform',url=>waveforms.get(audioFile(url)));
 handle('saveWaveform',async({url,peaks,size,modified})=>{const file=audioFile(url),s=await fs.stat(file);if(s.size!==size||s.mtimeMs!==modified)return;return waveforms.save(file,{peaks});});
 handle('recordDiagnostics',async({id,type='document'})=>(type==='project'?projects:store).diagnostics(id));
 handle('recoverRecord',({id,type='document'})=>recordAction(async()=>{
  if(type==='project'){const {validateProject}=await import('../src/projects.mjs'),backup=validateProject(JSON.parse(await fs.readFile(projects.file(id)+'.bak','utf8'))),rows=await store.list();if(rows.some(r=>r.projectId===id&&r.caseId&&!backup.cases.some(c=>c.id===r.caseId)))throw Error('这个项目备份缺少现有文稿使用的个案，请改用完整工作区备份恢复');}
  await(type==='project'?projects:store).recover(id);return true;
 }));
 handle('revealRecord',({id,type='document'})=>shell.showItemInFolder((type==='project'?projects:store).file(id)));
 handle('damagedRecords',async()=>[...(await store.list()).filter(r=>r.damaged||r.recovered).map(r=>({...r,type:'document'})),...(await projects.list({includeErrors:true})).filter(r=>r.damaged||r.recovered).map(r=>({...r,type:'project'}))]);
 handle('backupInfo',async()=>{const config=await maintenanceStore.read('settings')||{};try{return {...config,files:await maintenance.list(config)};}catch(e){return {...config,files:[],directoryError:e.message};}});
 handle('chooseBackupDirectory',async()=>{const r=await dialog.showOpenDialog(win,{properties:['openDirectory','createDirectory']});if(r.canceled)return null;const config=await maintenanceStore.read('settings')||{};config.directory=r.filePaths[0];await maintenanceStore.save('settings',config);return config.directory;});
 handle('configureBackups',async v=>{if(!v||typeof v.enabled!=='boolean'||!Number.isFinite(v.intervalHours)||v.intervalHours<1||v.intervalHours>720||!Number.isInteger(v.retain)||v.retain<1||v.retain>100)throw Error('备份设置无效');const current=await maintenanceStore.read('settings')||{};if(v.enabled&&!current.directory)throw Error('请先选择备份目录');const next={...current,enabled:v.enabled,intervalHours:v.intervalHours,retain:v.retain};await maintenanceStore.save('settings',next);return next;});
 handle('backupNow',()=>runBackup());
 handle('previewBackup',async name=>{
  let file;if(name){if(typeof name!=='string'||name!==path.basename(name)||!/^transcript-backup-.*\.tbackup$/.test(name))throw Error('备份名称无效');const config=await maintenanceStore.read('settings');if(!config?.directory)throw Error('请先选择备份目录');file=path.join(config.directory,name);}
  else{const r=await dialog.showOpenDialog(win,{filters:[{name:'工作区备份',extensions:['tbackup']}],properties:['openFile']});if(r.canceled)return null;file=r.filePaths[0];}
  const bundle=await maintenance.inspect(file),token=crypto.randomUUID();backupPreviews.clear();backupPreviews.set(token,bundle);
  return {token,at:bundle.exportedAt,projects:bundle.projects.map(p=>({name:p.name})),documents:bundle.documents.map(d=>({name:d.name,audio:d.audioManifest||null}))};
 });
 handle('restoreBackup',async token=>{const bundle=backupPreviews.get(token);if(!bundle)throw Error('恢复预览已失效，请重新选择备份');const result=await recordAction(()=>maintenance.restore(bundle));backupPreviews.delete(token);return result;});
 handle('projectSearch',async({projectId,caseId=null,query,scope})=>{const {searchDocuments}=await import('../src/workflow.mjs'),results=[],failures=[];let total=0;for(const row of await store.list()){if(row.damaged){failures.push(row.name);continue;}if((projectId==='*'||(row.projectId||'')===projectId)&&(!caseId||row.caseId===caseId))try{const d=await store.read(row.id),r=searchDocuments([d],String(query||'').slice(0,500),{scope,limit:Math.max(0,200-results.length)});total+=r.total;results.push(...r.results);}catch{failures.push(row.name);}}return {results,total,failures};});
 handle('audioRelinkCandidates',async()=>{
  const r=await dialog.showOpenDialog(win,{filters:[{name:'音频',extensions:['mp3','wav','m4a','aac','ogg','flac','mp4']}],properties:['openFile','multiSelections']});if(r.canceled)return null;
  const rows=await store.list(),matches=[],unmatched=[];
  for(const file of r.filePaths){const stat=await fs.stat(file),name=path.basename(file);const docs=[];
   for(const row of rows.filter(r=>!r.damaged)){const d=await store.read(row.id),hint=d.audioManifest||d.audio;if(hint&&hint.name===name&&hint.size===stat.size)docs.push({id:d.id,name:d.name});}
   if(docs.length)matches.push({token:crypto.randomUUID(),path:file,name,size:stat.size,modified:stat.mtimeMs,documents:docs});else unmatched.push(name);
  }
  relinkPreviews.clear();for(const m of matches)relinkPreviews.set(m.token,m);return {matches:matches.map(({path,...m})=>m),unmatched};
 });
 handle('applyAudioRelinks',async choices=>{if(!Array.isArray(choices))throw Error('音频选择无效');const seen=new Set(),jobs=[];for(const c of choices){const m=relinkPreviews.get(c.token);if(!m||!m.documents.some(d=>d.id===c.id)||seen.has(c.id))throw Error('音频关联预览失效或重复');seen.add(c.id);const d=await store.read(c.id);const hint=d.audioManifest||d.audio;const stat=await fs.stat(m.path);if(!hint||hint.name!==m.name||hint.size!==m.size||stat.size!==m.size||stat.mtimeMs!==m.modified)throw Error('音频或转写已变化，请重新预览');jobs.push({d,m});}const {auditState,appendAudit}=await import('../src/audit.mjs');const saved=[];for(const {d,m} of jobs){try{const before=auditState(d);d.audio={path:m.path,name:m.name,size:m.size,modified:m.modified};delete d.audioManifest;appendAudit(d,before,'audio.relink');await store.save(d.id,d);saved.push(d.id);}catch(e){return {saved,error:e.message};}}return {saved};});
 handle('editText',action=>{if(!['undo','redo','copy','cut','paste'].includes(action))throw Error('编辑命令无效');win.webContents[action]();});
 handle('settings',async()=>await store.read('settings')||{terms:[],fillers:['啊','呃','额','嗯','呢','吧'],snippets:['[笑]','[停顿]','[重叠发言]']});
 handle('saveSettings',async s=>{if(!Array.isArray(s.terms)||!Array.isArray(s.fillers)||!Array.isArray(s.snippets))throw Error('设置无效');const {validatePlaybackSteps}=await import('../src/playback-settings.mjs');validatePlaybackSteps(s.playbackSteps);return store.save('settings',s);});
 session.defaultSession.setPermissionRequestHandler((_w,_p,cb)=>cb(false));
 win=new BrowserWindow({show:process.env.TRANSCRIPT_TEST_MODE!=='1',width:1440,height:960,minWidth:850,minHeight:650,title:'CC转写校对助手',icon:appIcon,backgroundColor:'#f7f8fa',webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}));win.webContents.on('will-navigate',e=>e.preventDefault());
 win.webContents.on('context-menu',async(_event,params)=>{
  if(!params.isEditable&&!params.selectionText)return;
  const history=await win.webContents.executeJavaScript(`(()=>{const editor=document.activeElement?.closest('.editor,.revision-copy');return editor&&!document.querySelector('#modal').open?{undo:!document.querySelector('#undo').disabled,redo:!document.querySelector('#redo').disabled}:null;})()`).catch(()=>null);
  if(win.isDestroyed())return;
  const edit=command=>()=>win.webContents.send('edit-command',command);
  Menu.buildFromTemplate([...(params.isEditable?[{label:'撤销',enabled:history?history.undo:params.editFlags.canUndo,click:edit('undo')},{label:'重做',enabled:history?history.redo:params.editFlags.canRedo,click:edit('redo')},{type:'separator'},{label:'剪切',role:'cut',enabled:params.editFlags.canCut}]:[]),{label:'复制',role:'copy',enabled:params.editFlags.canCopy},...(params.isEditable?[{label:params.selectionText?'粘贴并替换所选文字':'粘贴',role:'paste',enabled:params.editFlags.canPaste}]:[]),{type:'separator'},{label:'全选',role:'selectAll'}]).popup({window:win});
 });
 win.on('close',e=>{if(!allowClose){e.preventDefault();win.webContents.send('prepare-close');}});
 ipcMain.on('reload-ready',e=>{validSender(e);win.webContents.reloadIgnoringCache();});
 ipcMain.on('close-ready',(e,ok)=>{validSender(e);if(ok){allowClose=true;win.close();}});
 Menu.setApplicationMenu(Menu.buildFromTemplate([...(process.platform==='darwin'?[{label:'CC转写校对助手',submenu:[{label:'关于CC转写校对助手',click:()=>win.webContents.send('page','about')},{label:'设置…',accelerator:'CmdOrCtrl+,',click:()=>win.webContents.send('page','settings')},{type:'separator'},{role:'hide'},{role:'hideOthers'},{role:'unhide'},{type:'separator'},{role:'quit'}]}]:[]),{label:'文件',submenu:[{label:'关闭窗口',accelerator:'CmdOrCtrl+W',click:()=>win.close()}]},{label:'编辑',submenu:[{label:'撤销',accelerator:'CmdOrCtrl+Z',click:()=>win.webContents.send('edit-command','undo')},{label:'重做',accelerator:'CmdOrCtrl+Shift+Z',click:()=>win.webContents.send('edit-command','redo')},{type:'separator'},{role:'cut'},{role:'copy'},{role:'paste'},{role:'selectAll'}]},{label:'帮助',submenu:[{label:'关于CC转写校对助手',click:()=>win.webContents.send('page','about')},{label:'设置',click:()=>win.webContents.send('page','settings')}]},{label:'视图',submenu:[{label:'重新载入',accelerator:'CmdOrCtrl+R',click:()=>win.webContents.send('prepare-reload')},{role:'toggleDevTools'},{role:'resetZoom'},{role:'zoomIn'},{role:'zoomOut'},{role:'togglefullscreen'}]}]));
 await win.loadURL('transcript://app/');automaticBackup().catch(()=>{});
});
async function runBackup(){
 if(backupRunning)throw Error('备份正在进行，请稍候');backupRunning=true;
 try{const config=await maintenanceStore.read('settings')||{};await maintenanceStore.save('settings',{...config,lastAttempt:Date.now()});const result=await maintenance.create(config);const latest=await maintenanceStore.read('settings')||{};if(latest.directory===config.directory)await maintenanceStore.save('settings',{...latest,lastSuccess:result.at,lastError:null});return result;}
 catch(e){const latest=await maintenanceStore.read('settings')||{};await maintenanceStore.save('settings',{...latest,lastError:e.message}).catch(()=>{});throw e;}finally{backupRunning=false;}
}
async function automaticBackup(){const config=await maintenanceStore.read('settings')||{};if(!backupRunning&&backupDue(config)){await runBackup().catch(e=>{if(e.message!==config.lastError&&win&&!win.isDestroyed())win.webContents.send('backup-error',e.message);});}}
app.on('window-all-closed',()=>{clearInterval(backupTimer);app.quit();});
