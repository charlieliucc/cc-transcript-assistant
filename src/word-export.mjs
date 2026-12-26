import {Document,Paragraph,TextRun,InsertedTextRun,DeletedTextRun,Packer} from 'docx';
import {textRevisions} from './revisions.mjs';

// Legacy w:date is displayed literally by Word for Mac. Keep its wall clock
// in the system zone and store the absolute instant separately in dateUtc.
export function wordLocalDate(instant){
 const d=new Date(instant);if(!Number.isFinite(d.getTime()))throw Error('修订时间无效');
 const pad=n=>String(n).padStart(2,'0');
 return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
export function lastTextRevision(doc){
 const record=[...(doc.audit||[])].reverse().find(r=>r.changes.some(c=>c.entity==='paragraph'&&c.before?.text!==c.after?.text));
 return {date:new Date(record?.at??doc.createdAt).toISOString(),author:record?.reviewer||doc.reviewer||'校对者'};
}
function revisionDates(xml){
 if(!xml||typeof xml!=='object')return;
 for(const [key,children] of Object.entries(xml)){
  if((key==='w:ins'||key==='w:del')&&Array.isArray(children)){
   const attrs=children.find(c=>c._attr)?._attr;
   if(attrs?.['w:date']){const utc=new Date(attrs['w:date']).toISOString();attrs['w:date']=wordLocalDate(utc);attrs['xmlns:w16du']='http://schemas.microsoft.com/office/word/2023/wordml/word16du';attrs['w16du:dateUtc']=utc;attrs['xmlns:mc']='http://schemas.openxmlformats.org/markup-compatibility/2006';attrs['mc:Ignorable']='w16du';}
  }
  if(Array.isArray(children))children.forEach(revisionDates);
 }
}
class RevisionParagraph extends Paragraph {
 prepForXml(context){const xml=super.prepForXml(context);revisionDates(xml);return xml;}
}

// Paragraph marks themselves must be tracked, so accept/reject also restores
// inserted/deleted line breaks, including empty and trailing paragraphs.
export async function wordBytes(after,{before=null,author='校对者',date=new Date().toISOString()}={}){
 let id=0,children=[],paragraphs=[];
 const attrs=()=>({id:id++,author,date});
 const flush=kind=>{paragraphs.push(new RevisionParagraph({children,run:kind?{[kind==='insert'?'insertion':'deletion']:attrs()}:undefined}));children=[];};
 const append=(text,kind)=>{const lines=text.split('\n');lines.forEach((text,i)=>{if(text){const opts={text,font:'Microsoft YaHei',size:24};children.push(kind==='insert'?new InsertedTextRun({...opts,...attrs()}):kind==='delete'?new DeletedTextRun({...opts,...attrs()}):new TextRun(opts));}if(i<lines.length-1)flush(kind);});};
 if(before===null)append(after);else for(const part of textRevisions(before,after).segments){if(part.change){append(part.change.removed,'delete');append(part.change.added,'insert');}else append(part.text);}
 flush();return new Uint8Array(await Packer.toArrayBuffer(new Document({features:{trackRevisions:before!==null},sections:[{children:paragraphs}]})));
}
