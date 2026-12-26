import {existsSync,readdirSync,readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
export function electronPath(){
 if(process.env.TRANSCRIPT_ELECTRON_BINARY&&existsSync(process.env.TRANSCRIPT_ELECTRON_BINARY))return process.env.TRANSCRIPT_ELECTRON_BINARY;
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
 const relative=process.platform==='darwin'?'dist/Electron.app/Contents/MacOS/Electron':process.platform==='win32'?'dist/electron.exe':'dist/electron';
 const local=path.join(root,'node_modules/electron',relative);
 if(existsSync(local))return local;
 const parent=path.dirname(root), expected=JSON.parse(readFileSync(path.join(root,'node_modules/electron/package.json'))).version;
 for(const entry of readdirSync(parent,{withFileTypes:true})){if(!entry.isDirectory())continue;const pkg=path.join(parent,entry.name,'node_modules/electron');try{if(JSON.parse(readFileSync(path.join(pkg,'package.json'))).version===expected&&existsSync(path.join(pkg,relative)))return path.join(pkg,relative);}catch{}}
 throw Error('未找到兼容的本地 Electron 运行时，请运行 node node_modules/electron/install.js');
}
