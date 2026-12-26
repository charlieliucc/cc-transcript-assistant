import {isMemo,memoType} from './memos.mjs';

export const barrageMemos=notes=>notes.filter(n=>isMemo(n)&&memoType(n)==='jotting');

// Crossing a timestamp and seeking to it are separate operations: a seek must
// never replay all the notes in the skipped interval.
export function memoPlaybackTracker(){
 let previous=null;const shown=new Set();
 const timed=notes=>notes.filter(n=>Number.isFinite(n.time)&&n.time>=0).sort((a,b)=>a.time-b.time);
 function take(notes){const fresh=notes.filter(n=>!shown.has(n.id));for(const n of fresh)shown.add(n.id);return fresh.slice(-2);}
 return {
  reset(time=null){previous=time;shown.clear();},
  mark(id){shown.add(id);},
  seek(notes,time){
   for(const n of notes)if(n.time>=time-.5)shown.delete(n.id);
   previous=time;return take(timed(notes).filter(n=>Math.abs(n.time-time)<=.5));
  },
  advance(notes,time){
   if(previous!==null&&time<previous)return this.seek(notes,time);
   const start=previous;previous=time;
   return take(timed(notes).filter(n=>start===null?Math.abs(n.time-time)<=.25:n.time>start&&n.time<=time));
  }
 };
}

export function memoBarrageUI(ctx){
 const lane=ctx.$('#memoBarrage'),pane=ctx.$('.document-pane'),audio=ctx.getAudio(),tracker=memoPlaybackTracker();
 const pending=new Set(),entries=new Map();let documentId=null,generation=null,enabled=true;
 const pendingKey=(id,noteId)=>id+':'+noteId;
 const notes=()=>barrageMemos(ctx.getDocument()?.notes||[]).filter(n=>!pending.has(pendingKey(documentId,n.id)));
 function remove(entry){
  clearTimeout(entry.timer);clearTimeout(entry.removal);cancelAnimationFrame(entry.frame);
  entry.element.remove();entries.delete(entry.id);layout();
 }
 function clear(){for(const entry of [...entries.values()])remove(entry);}
 function layout(){pane.classList.toggle('has-memo-barrage',entries.size>0);}
 function dismiss(entry){
  if(entry.element.matches(':hover,:focus-within'))return;
  entry.element.classList.remove('is-visible');entry.element.inert=true;
  entry.removal=setTimeout(()=>remove(entry),200);
 }
 function schedule(entry){clearTimeout(entry.timer);entry.timer=setTimeout(()=>dismiss(entry),4000);}
 function content(entry,note){
  entry.text=note.text;entry.time=note.time;
  entry.element.innerHTML=ctx.icon('note')+(Number.isFinite(note.time)?`<span class="memo-barrage-time">${ctx.esc(ctx.timeLabel(note.time))}</span>`:'')+`<span class="memo-barrage-text">${ctx.esc(note.text)}</span>`;
  entry.element.setAttribute('aria-label','查看随手记'+(Number.isFinite(note.time)?'，'+ctx.timeLabel(note.time):'')+'：'+note.text);
 }
 function show(note){
  if(!enabled||!ctx.getDocument()||!barrageMemos([note]).length)return;
  const existing=entries.get(note.id);if(existing){remove(existing);}
  while(entries.size>=2)remove(entries.values().next().value);
  const element=document.createElement('button');element.type='button';element.className='memo-barrage-item';element.dataset.memoId=note.id;
  const entry={id:note.id,element};content(entry,note);entries.set(note.id,entry);lane.append(element);layout();
  element.addEventListener('click',()=>ctx.openMemo(note.id));
  element.addEventListener('pointerenter',()=>clearTimeout(entry.timer));
  element.addEventListener('pointerleave',()=>{if(!element.matches(':focus-within'))schedule(entry);});
  element.addEventListener('focus',()=>clearTimeout(entry.timer));element.addEventListener('blur',()=>{if(!element.matches(':hover'))schedule(entry);});
  // Establish the initial opacity before changing state; the transition can be
  // interrupted without restarting an animation or delaying the input itself.
  element.getBoundingClientRect();entry.frame=requestAnimationFrame(()=>{element.classList.add('is-visible');schedule(entry);});
 }
 function sync(){
  const doc=ctx.getDocument(),nextGeneration=ctx.getAudioGeneration();
  if((doc?.id||null)!==documentId||nextGeneration!==generation){documentId=doc?.id||null;generation=nextGeneration;clear();tracker.reset();}
  const nextEnabled=ctx.getSettings()?.memoBarrage!==false;
  if(enabled!==nextEnabled){clear();tracker.reset(audio.currentTime);enabled=nextEnabled;}
  lane.hidden=!doc||!enabled;
  const current=notes();
  for(const entry of [...entries.values()]){
   const note=current.find(n=>n.id===entry.id);if(!note)remove(entry);else if(entry.text!==note.text||entry.time!==note.time)content(entry,note);
  }
 }
 function playback(seek=false){
  sync();if(!enabled||!documentId||!audio.src||audio.error||!Number.isFinite(audio.duration)||audio.seeking)return;
  if(!seek&&audio.paused)return;
  const due=seek?tracker.seek(notes(),audio.currentTime):tracker.advance(notes(),audio.currentTime);
  for(const note of due)show(note);
 }
 audio.addEventListener('timeupdate',()=>playback());
 audio.addEventListener('play',()=>playback());
 audio.addEventListener('seeking',clear);
 audio.addEventListener('seeked',()=>playback(true));
 audio.addEventListener('emptied',()=>{clear();tracker.reset();});
 new ResizeObserver(([entry])=>pane.style.setProperty('--quick-memo-height',entry.target.getBoundingClientRect().height+'px')).observe(ctx.$('.quick-memo'));
 sync();return {
  sync,
  pending(doc,note){pending.add(pendingKey(doc.id,note.id));},
  recorded(doc,note){pending.delete(pendingKey(doc.id,note.id));sync();if(documentId===doc.id){tracker.mark(note.id);show(note);}}
 };
}
