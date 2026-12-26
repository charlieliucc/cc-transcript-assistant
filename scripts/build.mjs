import {build} from 'esbuild';
import {mkdir,copyFile,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
await mkdir('dist',{recursive:true});
await build({entryPoints:['src/app.js'],bundle:true,outfile:'dist/app.js',platform:'browser',format:'esm',target:'chrome130'});
await Promise.all(['index.html','style.css'].map(f=>copyFile('src/'+f,'dist/'+f)));
await mkdir('dist/assets',{recursive:true});
await copyFile('assets/logo.svg','dist/assets/logo.svg');
// A saved reload must never mix a new document structure with cached older assets.
let html=await readFile('dist/index.html','utf8');
for(const file of ['style.css','app.js']){
 const version=createHash('sha256').update(await readFile('dist/'+file)).digest('hex').slice(0,12);
 html=html.replace(`"${file}"`,`"${file}?v=${version}"`);
}
await writeFile('dist/index.html',html);
