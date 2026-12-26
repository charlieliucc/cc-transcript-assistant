const { contextBridge, ipcRenderer, webUtils } = require('electron');
contextBridge.exposeInMainWorld('desktopPlatform',process.platform);
contextBridge.exposeInMainWorld('desktop',Object.fromEntries(['caseAction','waveform','saveWaveform','recordDiagnostics','recoverRecord','revealRecord','damagedRecords','backupInfo','chooseBackupDirectory','configureBackups','backupNow','previewBackup','restoreBackup','projectSearch','audioRelinkCandidates','applyAudioRelinks','listProjects','saveProject','projectBackup','importProject','editText','openText','openTexts','openProgress','pickAudio','load','list','save','export','settings','saveSettings','appInfo','openLink','remove','restore'].map(name=>[name,(...args)=>ipcRenderer.invoke(name,...args)])));
ipcRenderer.on('prepare-close',()=>window.dispatchEvent(new Event('prepare-close')));
contextBridge.exposeInMainWorld('closeReply', ok=>ipcRenderer.send('close-ready',Boolean(ok)));

ipcRenderer.on('page',(_e,page)=>window.dispatchEvent(new CustomEvent('app-page',{detail:page})));

ipcRenderer.on('prepare-reload',()=>window.dispatchEvent(new Event('prepare-reload')));
contextBridge.exposeInMainWorld('reloadReply',()=>ipcRenderer.send('reload-ready'));

contextBridge.exposeInMainWorld('importDroppedFiles',files=>{if(!Array.isArray(files)||!files.length||files.length>2)return Promise.reject(Error('一次请拖入一份文本和一份音频'));const paths=files.map(file=>webUtils.getPathForFile(file));if(paths.some(p=>!p))return Promise.reject(Error('请从电脑文件夹拖入真实文件'));return ipcRenderer.invoke('importDropped',paths);});

ipcRenderer.on('edit-command',(_e,command)=>window.dispatchEvent(new CustomEvent('edit-command',{detail:command})));

ipcRenderer.on('backup-error',(_e,message)=>window.dispatchEvent(new CustomEvent('backup-error',{detail:message})));
