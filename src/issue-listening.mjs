// Listening adjustments are session state; only an explicit save changes evidence.
export function listeningRange(note,duration,before=0,after=0){
 if(!Number.isFinite(duration)||duration<=0||!Number.isFinite(note.time)||!Number.isFinite(note.endTime)||note.time<0||note.endTime<=note.time||note.endTime>duration)return null;
 return {start:Math.max(0,note.time-before),end:Math.min(duration,note.endTime+after)};
}

export function issueListening({audio,getDocument,getGeneration,getLoop,setLoop,seekTo,startPlayback,onRate,remember,changed,notify,esc,formatTime,fail}){
 let session=null;
 const ready=()=>!!audio.src&&Number.isFinite(audio.duration)&&!audio.error;
 const current=n=>session?.documentId===getDocument()?.id&&session.generation===getGeneration()&&session.id===n.id&&session.baseStart===n.time&&session.baseEnd===n.endTime;
 function stop({pause=true}={}){
  const old=session;session=null;
  if(!old)return;
  if(old.documentId===getDocument()?.id&&old.generation===getGeneration()){
   if(getLoop()?.issueId===old.id){if(pause)audio.pause();setLoop(null);}
   if(old.appliedRate!==null&&audio.playbackRate===old.appliedRate){audio.playbackRate=old.previousRate;onRate();}
  }
  sync();
 }
 function begin(n){
  if(!ready())throw Error('请先关联可播放的音频，再回听这个疑点。');
  const range=listeningRange(n,audio.duration);
  if(!range)throw Error(n.time===null?'这个疑点还没有音频片段，可在“编辑疑点”中设置。':'片段超出了当前音频，请检查关联音频或调整起止时间。');
  if(!current(n)){stop();session={id:n.id,documentId:getDocument().id,generation:getGeneration(),baseStart:n.time,baseEnd:n.endTime,...range,previousRate:audio.playbackRate,appliedRate:null};}
  return session;
 }
 async function listen(n){
  const s=begin(n);setLoop({start:s.start,end:s.end,issueId:n.id});seekTo(s.start);await startPlayback();sync();
 }
 function range(n){return current(n)?{start:session.start,end:session.end}:listeningRange(n,audio.duration);}
 function render(n){
  return `<section class="issue-listening" data-listening="${esc(n.id)}" aria-label="疑点回听"><div class="listening-heading"><strong>片段回听</strong><span data-listening-state>未播放</span></div><p class="listening-range" data-listening-range></p><div class="listening-transport"><button id="listenIssue" class="primary">循环回听</button><button id="stopIssueListening">结束回听</button></div><div class="listening-context" role="group" aria-label="扩展回听上下文"><button id="listenExpandBefore">前扩 2 秒</button><button id="listenExpandAfter">后扩 2 秒</button><button id="listenResetRange">恢复范围</button></div><div class="listening-speed-row"><span>速度</span><div class="listening-speeds" role="group" aria-label="片段回听速度">${[1,.75,.5].map(v=>`<button type="button" data-listening-rate="${v}" aria-pressed="false">${v===1?'原速':v+'×'}</button>`).join('')}</div></div><p class="listening-help" data-listening-help role="status"></p><div class="listening-footer"><button id="saveListeningRange" class="text-link" hidden>保存此范围</button><button id="editIssue" class="text-link">编辑疑点与片段</button></div></section>`;
 }
 function sync(){
  const root=document.querySelector('[data-listening]');if(!root)return;
  const n=getDocument()?.notes.find(n=>n.id===root.dataset.listening);if(!n)return;
  const r=range(n),available=ready()&&!!r,owned=current(n),playing=owned&&getLoop()?.issueId===n.id&&!audio.paused;
  root.querySelector('.listening-speed-row>span').textContent=available?'速度 · '+audio.playbackRate+'×':'速度';
  const adjusted=r&&(r.start!==n.time||r.end!==n.endTime);
  root.querySelector('[data-listening-range]').textContent=r?`${formatTime(r.start)} — ${formatTime(r.end)}`:n.time===null?'尚未关联音频片段':`${formatTime(n.time)} — ${formatTime(n.endTime)}`;
  root.querySelector('[data-listening-state]').textContent=playing?'循环中':owned?'已暂停':'未播放';
  root.querySelector('#listenIssue').textContent=playing?'暂停回听':'循环回听';
  root.querySelector('#listenIssue').disabled=!available;
  root.querySelector('#stopIssueListening').disabled=!owned;
  root.querySelector('#listenExpandBefore').disabled=!available||r.start===0;
  root.querySelector('#listenExpandAfter').disabled=!available||r.end===audio.duration;
  root.querySelector('#listenResetRange').disabled=!adjusted;
  root.querySelector('#saveListeningRange').hidden=!adjusted;
  root.querySelector('[data-listening-help]').textContent=!available?'关联有效音频片段后可回听。':adjusted?'范围已临时扩展，原疑点记录未改变。':'前后扩展只用于本次回听；结束后恢复原倍速。';
  for(const b of root.querySelectorAll('[data-listening-rate]')){b.disabled=!available;b.setAttribute('aria-pressed',String(available&&audio.playbackRate===Number(b.dataset.listeningRate)));}
 }
 function bind(n){
  const root=document.querySelector('[data-listening]');if(!root)return;
  const on=(selector,fn)=>root.querySelector(selector).onclick=()=>Promise.resolve().then(fn).catch(fail);
  on('#listenIssue',()=>{if(current(n)&&getLoop()?.issueId===n.id&&!audio.paused){audio.pause();sync();}else return listen(n);});
  on('#stopIssueListening',()=>stop());
  function expand(before,after){const s=begin(n);s.start=Math.max(0,s.start-before);s.end=Math.min(audio.duration,s.end+after);updateLoop();}
  function updateLoop(){const s=session;if(getLoop()?.issueId===n.id){setLoop({start:s.start,end:s.end,issueId:n.id});if(audio.currentTime<s.start||audio.currentTime>=s.end)seekTo(s.start);}sync();}
  on('#listenExpandBefore',()=>expand(2,0));on('#listenExpandAfter',()=>expand(0,2));
  on('#listenResetRange',()=>{const s=begin(n);s.start=n.time;s.end=n.endTime;updateLoop();});
  for(const b of root.querySelectorAll('[data-listening-rate]'))b.onclick=()=>{try{const s=begin(n);audio.preservesPitch=true;s.appliedRate=Number(b.dataset.listeningRate);audio.playbackRate=s.appliedRate;onRate();sync();}catch(e){fail(e);}};
  on('#saveListeningRange',()=>{const s=begin(n);remember();n.time=s.start;n.endTime=s.end;s.baseStart=n.time;s.baseEnd=n.endTime;changed('issue.audio-range');sync();notify('疑点片段范围已更新，可撤销。');});
  sync();
 }
 // A deliberate change in the main player supersedes temporary comparison speed.
 function adoptRate(){if(session){session.previousRate=audio.playbackRate;session.appliedRate=null;}}
 function reconcile(){if(session){const n=getDocument()?.notes.find(n=>n.id===session.id);if(!n||!current(n))stop();}}
 return {render,bind,sync,listen,stop,adoptRate,reconcile,activeId:()=>session?.id};
}
