import {isMemo,writeMemo} from './memos.mjs';

// A persistent, single-line capture surface. It never owns audio playback.
export function quickMemoUI(ctx){
 const {$}=ctx,input=$('#quickMemoText'),button=$('#quickMemoRecord'),status=$('#quickMemoStatus'),time=$('#quickMemoTime');
 const drafts=new Map();let composing=false,compositionEndedAt=0;
 const key=id=>'transcript-quick-memo:'+id;
 const empty=()=>({text:'',time:null,started:false,pendingId:null,saving:false,message:'',error:false});
 function state(){
  const doc=ctx.getDocument();if(!doc)return null;
  if(!drafts.has(doc.id)){
   const d=empty();
   try{
    const raw=localStorage.getItem(key(doc.id)),v=raw?JSON.parse(raw):null;
    if(v&&typeof v.text==='string'&&(v.time===null||Number.isFinite(v.time)&&v.time>=0)&&typeof v.started==='boolean'&&(v.pendingId===null||typeof v.pendingId==='string')){
     const saved=doc.notes.find(n=>n.id===v.pendingId&&isMemo(n));
     if(saved&&saved.text===v.text.trim()&&saved.time===v.time)localStorage.removeItem(key(doc.id));
     else Object.assign(d,{text:v.text,time:v.time,started:v.started,pendingId:v.pendingId,message:'已恢复草稿 · Enter 记录'});
    }
   }catch{d.message='草稿恢复失败，请检查本机存储';d.error=true;}
   drafts.set(doc.id,d);
  }
  return drafts.get(doc.id);
 }
 function persist(id,d){
  try{if(d.text||d.pendingId)localStorage.setItem(key(id),JSON.stringify({text:d.text,time:d.time,started:d.started,pendingId:d.pendingId}));else localStorage.removeItem(key(id));}
  catch{d.message='草稿暂存失败，请点击记录保存';d.error=true;}
 }
 function sync(){
  $('.quick-memo').hidden=ctx.getSettings()?.quickMemo===false;
  const d=state();input.disabled=!d;input.readOnly=!!d?.saving;button.disabled=!d||d.saving||!d.text.trim();
  if(input.value!==(d?.text||''))input.value=d?.text||'';
  button.textContent=d?.saving?'记录中…':'记录';
  $('.quick-memo').dataset.feedback=String(!!d?.message);
  status.textContent=d?.message||'私人笔记 · Enter 记录';status.classList.toggle('is-error',!!d?.error);
  input.setAttribute('aria-invalid',String(!!d?.error));
  time.hidden=!d?.started||d.time===null;time.textContent=d?.time===null||!d?'':ctx.timeLabel(d.time);
 }
 function capture(d){
  if(d.started)return;
  const a=ctx.getAudio();d.time=a.src&&Number.isFinite(a.duration)&&!a.error?a.currentTime:null;d.started=true;
 }
 input.addEventListener('beforeinput',()=>{const d=state();if(d&&!d.saving)capture(d);});
 input.addEventListener('input',()=>{
  const d=state();if(!d||d.saving)return;
  if(input.value)capture(d);
  d.text=input.value;d.message='';d.error=false;
  if(!d.text&&!d.pendingId){d.started=false;d.time=null;}
  persist(ctx.getDocument().id,d);sync();
 });
 input.addEventListener('paste',e=>{
  if(input.readOnly||input.disabled){e.preventDefault();return;}
  const text=e.clipboardData?.getData('text/plain');if(!text)return;
  // Preserve the separation between pasted lines in this single-line field.
  e.preventDefault();input.setRangeText(text.replace(/[\r\n\u2028\u2029]+/g,' '),input.selectionStart,input.selectionEnd,'end');input.dispatchEvent(new Event('input',{bubbles:true}));
 });
 input.addEventListener('compositionstart',()=>{composing=true;const d=state();if(d)capture(d);});
 input.addEventListener('compositionend',()=>{composing=false;compositionEndedAt=Date.now();});
 input.addEventListener('keydown',e=>{
  if(e.key!=='Enter')return;
  e.stopPropagation();
  if(e.isComposing||composing||e.keyCode===229||Date.now()-compositionEndedAt<80)return;
  e.preventDefault();if(!e.repeat)void submit();
 });
 button.addEventListener('click',()=>void submit());
 async function submit(){
  const origin=ctx.getDocument(),d=state();
  if(!origin||!d||d.saving||composing||!d.text.trim())return;
  d.saving=true;d.message='正在保存…';d.error=false;sync();input.focus({preventScroll:true});
  try{
   capture(d);
   const existing=origin.notes.find(n=>n.id===d.pendingId&&isMemo(n));
   ctx.remember();const n=writeMemo(origin,{text:d.text,memoType:'jotting',visibility:'private',time:d.time,blockId:null,range:null},existing);
   ctx.onPending(origin,n);
   d.pendingId=n.id;persist(origin.id,d);ctx.changed(existing?'memo.edit':'memo.create');
   ctx.refresh();
   // Keep the recovery draft and pending ID until the document write succeeds.
   await ctx.save();
   Object.assign(d,empty());persist(origin.id,d);ctx.onRecorded(origin,n);
  }catch{
   d.message='保存失败 · Enter 重试';d.error=true;
  }finally{
   d.saving=false;if(ctx.getDocument()===origin)sync();
  }
 }
 sync();return {sync,isComposing:()=>composing};
}
