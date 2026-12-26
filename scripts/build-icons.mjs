import {_electron as electron} from 'playwright';
import {mkdtemp,readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {electronPath} from './runtime.mjs';

// Render the editable vector locally, then package the same artwork for each OS.
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const output=path.join(root,'assets');
const temporary=await mkdtemp(path.join(os.tmpdir(),'transcript-icons-'));
await mkdir(output,{recursive:true});
const main=path.join(temporary,'main.cjs');
await writeFile(main,`const {app,BrowserWindow}=require('electron');app.whenReady().then(()=>{new BrowserWindow({show:false,width:1024,height:1024,webPreferences:{offscreen:true}}).loadURL('about:blank');});app.on('window-all-closed',()=>app.quit());`);
let app;
try{
  app=await electron.launch({executablePath:electronPath(),args:[main],env:{...process.env,ELECTRON_RUN_AS_NODE:''}});
  const page=await app.firstWindow();
  const logo=await readFile(path.join(output,'logo.svg'),'utf8');
  const mac=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><defs><filter id="shadow" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="18" stdDeviation="15" flood-color="#173264" flood-opacity=".2"/></filter></defs><g filter="url(#shadow)">${logo.replace('<svg ', '<svg x="100" y="100" ').replace('width="1024" height="1024"','width="824" height="824"')}</g></svg>`;
  async function render(svg,size){
    await page.setViewportSize({width:size,height:size});
    await page.setContent(`<style>html,body{margin:0;background:transparent}body>svg{display:block;width:100vw;height:100vh}</style>${svg}`);
    return page.screenshot({omitBackground:true,scale:'css'});
  }
  await writeFile(path.join(output,'logo.png'),await render(logo,1024));
  const sizes=[16,32,64,128,256,512,1024];
  const macImages=new Map();
  for(const size of sizes)macImages.set(size,await render(mac,size));
  await writeFile(path.join(output,'icon.png'),macImages.get(1024));
  const chunks=[['icp4',16],['icp5',32],['icp6',64],['ic07',128],['ic08',256],['ic09',512],['ic10',1024],['ic11',32],['ic12',64],['ic13',256],['ic14',512]].map(([type,size])=>{
    const png=macImages.get(size),header=Buffer.alloc(8);header.write(type);header.writeUInt32BE(png.length+8,4);return Buffer.concat([header,png]);
  });
  const icnsHeader=Buffer.alloc(8);icnsHeader.write('icns');icnsHeader.writeUInt32BE(8+chunks.reduce((sum,chunk)=>sum+chunk.length,0),4);
  await writeFile(path.join(output,'icon.icns'),Buffer.concat([icnsHeader,...chunks]));
  const windowsSizes=[16,24,32,48,64,128,256];
  const windowsImages=[];
  for(const size of windowsSizes)windowsImages.push(await render(logo,size));
  const icoHeader=Buffer.alloc(6+16*windowsSizes.length);icoHeader.writeUInt16LE(1,2);icoHeader.writeUInt16LE(windowsSizes.length,4);
  let offset=icoHeader.length;
  windowsImages.forEach((png,index)=>{
    const entry=6+index*16,size=windowsSizes[index];
    icoHeader[entry]=size===256?0:size;icoHeader[entry+1]=icoHeader[entry];
    icoHeader.writeUInt16LE(1,entry+4);icoHeader.writeUInt16LE(32,entry+6);
    icoHeader.writeUInt32LE(png.length,entry+8);icoHeader.writeUInt32LE(offset,entry+12);offset+=png.length;
  });
  await writeFile(path.join(output,'icon.ico'),Buffer.concat([icoHeader,...windowsImages]));
  console.log('Created assets/logo.png, icon.png, icon.icns, and icon.ico from assets/logo.svg');
}finally{
  if(app)await app.close();
  await rm(temporary,{recursive:true,force:true});
}
