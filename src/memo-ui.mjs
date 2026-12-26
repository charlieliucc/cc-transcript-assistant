import {memoTypes,memoPrompts,isMemo,memoType,memoVisibility,findMemos,writeMemo,memoExportText} from './memos.mjs';

export function memoUI(ctx){
 const {$,esc,api}=ctx,states=new Map();let composing=false,playbackSession=null;
 const doc=ctx.getDocument;
 const state=()=>{if(!states.has(doc().id)){let editing=null;try{editing=localStorage.getItem('transcript-memo-editor:'+doc().id);}catch{}states.set(doc().id,{editing,query:'',type:'',sort:'created',saving:false,view:'compose'});}return states.get(doc().id);};
 function setEditing(id){state().editing=id;try{if(id)localStorage.setItem('transcript-memo-editor:'+doc().id,id);else localStorage.removeItem('transcript-memo-editor:'+doc().id);}catch{ctx.fail(Error('笔记编辑位置暂存失败，当前输入仍保留在窗口中。'));}}
 const key=()=>`transcript-memo-draft:${doc().id}:${state().editing||'new'}`;
 const drafts=new Map();
 function syncPlaybackHint(){const hint=$('#memoPauseHint');if(hint)hint.hidden=!(playbackSession?.documentId===doc()?.id&&doc()?.preferences.pauseOnMemo);}
 function pauseForMemo(){
  const a=ctx.getAudio();if(!doc()?.preferences.pauseOnMemo||a.paused||!a.src||!Number.isFinite(a.duration))return;
  playbackSession={documentId:doc().id,generation:ctx.getAudioGeneration()};a.pause();syncPlaybackHint();
 }
 async function continueAfterSubmit(origin){
  const session=playbackSession;playbackSession=null;syncPlaybackHint();
  if(!session||doc()!==origin||!origin.preferences.pauseOnMemo||session.documentId!==origin.id||session.generation!==ctx.getAudioGeneration())return;
  const a=ctx.getAudio();if(!a.src||!Number.isFinite(a.duration)||a.error||!a.paused)return;
  try{await ctx.play();}catch(e){ctx.fail(Error('笔记已保存，但音频未能继续播放：'+e.message));}
 }
 function readDraft(){
  if(drafts.has(key()))return drafts.get(key());
  let d=null;
  try{const raw=localStorage.getItem(key());if(raw){const v=JSON.parse(raw);if(v&&typeof v.text==='string'&&Object.hasOwn(memoTypes,v.memoType)&&['private','shareable'].includes(v.visibility)&&typeof v.time==='string'&&(v.blockId===null||typeof v.blockId==='string')){const saved=doc().notes.find(n=>n.id===v.pendingId);if(saved&&saved.text===v.text.trim()&&memoType(saved)===v.memoType&&memoVisibility(saved)===v.visibility&&saved.time===(v.time.trim()?ctx.parseTime(v.time):null))localStorage.removeItem(key());else d=v;}}}catch{ctx.fail(Error('笔记草稿恢复失败，请检查本机存储空间。'));}
  if(!d&&state().editing){const n=doc().notes.find(n=>n.id===state().editing&&isMemo(n));if(n)d={text:n.text,memoType:memoType(n),visibility:memoVisibility(n),time:n.time===null?'':ctx.editableTime(n.time),blockId:n.blockId,range:null,returnRange:null};else state().editing=null;}
  if(!d)d={text:'',memoType:'jotting',visibility:'private',time:'',blockId:null,range:null,returnRange:null};
  drafts.set(key(),d);return d;
 }
 function persist(){const d=readDraft();try{if(d.text||state().editing)localStorage.setItem(key(),JSON.stringify(d));else localStorage.removeItem(key());const hint=$('#memoDraftState');if(hint)hint.textContent=d.text?'草稿已在本机暂存 · 尚未加入笔记':'写下一句话也可以';}catch{if($('#memoDraftState'))$('#memoDraftState').textContent='草稿暂存失败 · 请保存笔记后重试';ctx.fail(Error('笔记草稿暂存失败，当前输入仍保留在窗口中。'));}}
 function clearDraft(draftKey=key()){drafts.delete(draftKey);try{localStorage.removeItem(draftKey);}catch{ctx.fail(Error('草稿缓存清理失败，请稍后重试。'));}}
 function capture(d,id=ctx.getActive()){
  const range=ctx.getSelection(),block=doc().blocks.find(b=>b.id===id);
  d.blockId=block?.id??null;d.returnRange=range?.blockId===id?structuredClone(range):block?{blockId:id,start:block.text.length,end:block.text.length,text:''}:null;
  d.range=range?.blockId===id&&range.text?structuredClone(range):null;
  const a=ctx.getAudio();d.time=a.src&&Number.isFinite(a.duration)&&!a.error?ctx.editableTime(a.currentTime):'';
 }
 function open(id=ctx.getActive()){
  if(!doc())throw Error('请先打开或新建转写文件');if(ctx.isComposing()||composing)return;
  const s=state();if(s.saving)return;s.view='compose';setEditing(null);const d=readDraft();
  if(!d.text.trim())capture(d,id);else ctx.notify('继续尚未保存的草稿，保留原来的引用与时间。');
  pauseForMemo();
  ctx.selectTab('notes');$('#inspectorBody').scrollTop=0;$('#memoText').focus({preventScroll:true});
 }
 const date=n=>n.createdAt?new Date(n.createdAt).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'创建日期未知';
 const options=(items,value)=>Object.entries(items).map(([v,label])=>`<option value="${v}" ${v===value?'selected':''}>${label}</option>`).join('');
 function contextHTML(d){
  const existing=state().editing?doc().notes.find(n=>n.id===state().editing):null,quote=existing?.quote||d.range?.text;
  return `${quote?`<blockquote class="memo-quote">${esc(quote)}</blockquote>`:''}${!existing&&d.range?'<button type="button" id="memoRemoveQuote" class="text-link">移除引用</button>':''}<span class="memo-context-label">${d.blockId?'关联第 '+(doc().blocks.findIndex(b=>b.id===d.blockId)+1)+' 段':'整份访谈笔记'}${d.time?' · 记录时 '+esc(d.time):''}</span>`;
 }
 function render(){
  const s=state(),d=readDraft(),all=doc().notes.filter(isMemo),list=findMemos(doc().notes,s),existing=doc().notes.find(n=>n.id===s.editing);
  $('#inspectorBody').innerHTML=`${ctx.getReturnToPending()?'<button id="backToPending" class="text-link">← 返回待核实列表</button>':''}
   <div class="memo-workspace-nav" role="group" aria-label="研究笔记视图"><button id="memoComposeView" aria-pressed="${s.view==='compose'}">${existing?'编辑笔记':d.text.trim()?'继续草稿':'写笔记'}</button><button id="memoListView" aria-pressed="${s.view==='list'}">全部笔记 · ${all.length}</button></div>
   <section id="memoComposer" class="memo-compose" aria-label="研究笔记快速记录" ${s.view==='list'?'hidden':''}>
    <div class="memo-compose-heading"><strong>${existing?'编辑研究笔记':'写一条研究笔记'}</strong><button id="memoPlayback" type="button" class="text-link" ${!ctx.getAudio().src?'disabled':''}>${ctx.getAudio().paused?'播放':'暂停'}音频</button></div>
    <div class="memo-compose-body"><div class="memo-fields"><label class="sr-only" for="memoType">笔记类型</label><select id="memoType" data-memo-field>${options(memoTypes,d.memoType)}</select><label class="sr-only" for="memoVisibility">笔记可见性</label><select id="memoVisibility" data-memo-field>${options({private:'私人',shareable:'可分享'},d.visibility)}</select></div>
    <div id="memoContext" class="memo-context">${contextHTML(d)}</div><p id="memoPauseHint" class="memo-playback-hint" ${playbackSession?.documentId===doc().id&&doc().preferences.pauseOnMemo?'':'hidden'}>已为记笔记暂停 · 提交成功后续播</p>
    <label class="sr-only" for="memoText">研究笔记内容</label><textarea id="memoText" data-memo-field rows="4" placeholder="${memoPrompts[d.memoType]}">${esc(d.text)}</textarea>
    <details class="memo-details"><summary>关联与时间</summary>${!existing?`<label>关联范围<select id="memoScope" data-memo-field><option value="paragraph" ${d.blockId?'selected':''}>当前段落</option><option value="file" ${!d.blockId?'selected':''}>整份访谈</option></select></label>`:''}<label>记录时播放位置<input id="memoTime" data-memo-field value="${esc(d.time)}" placeholder="可留空，例如 01:18"></label><p class="hint">这是记录想法时的播放位置，不代表引用文字的对齐时间。</p></details>
    <p id="memoError" class="field-error" role="alert" hidden></p><p id="memoDraftState" class="memo-draft-state" role="status">${d.text?'草稿已恢复 · 尚未加入笔记':'写下一句话也可以'}</p>${ctx.isManualSave()?'<p class="memo-save-hint">保存笔记会同时保存当前稿件进度。</p>':''}
    </div><div class="memo-save-row"><button id="memoSave" class="primary">${existing?'保存修改':'保存笔记'}</button><button id="memoSaveReturn" title="⌘ / Ctrl Enter">保存并返回正文</button></div>
    ${existing?'<button id="memoCancelEdit" class="text-link">返回新笔记草稿</button>':''}
   </section>
   <section class="memo-library" aria-label="已记录的研究笔记" ${s.view==='compose'?'hidden':''}><div class="memo-list-heading"><h3>研究笔记 <span>${all.length}</span></h3><button id="newNote" class="text-link">＋ 新笔记</button><button id="memoExport" class="text-link" ${all.length?'':'disabled'}>导出…</button></div>
   <label class="sr-only" for="memoSearch">搜索研究笔记与引用</label><input id="memoSearch" data-memo-field type="search" value="${esc(s.query)}" placeholder="搜索笔记与引用…"><div class="memo-filters"><label class="sr-only" for="memoFilter">筛选笔记类型</label><select id="memoFilter" data-memo-field><option value="">全部类型</option>${options(memoTypes,s.type)}</select><label class="sr-only" for="memoSort">笔记排序</label><select id="memoSort" data-memo-field>${options({created:'最近记录',audio:'音频位置'},s.sort)}</select></div>
   <div id="memoList">${listHTML(list,all.length)}</div></section>`;
  bind();
 }
 function listHTML(list,total){return list.map(n=>`<article class="note memo-card ${n.id===ctx.getHighlighted()?'is-selected':''}" data-note="${esc(n.id)}" tabindex="-1"><div class="memo-card-heading"><span class="memo-type">${memoTypes[memoType(n)]}</span><span class="memo-private">${memoVisibility(n)==='private'?'私人':'可分享'}</span><button data-action="pin" class="memo-pin ${n.pinned?'is-pinned':''}" aria-pressed="${!!n.pinned}" aria-label="${n.pinned?'取消置顶':'置顶笔记'}">${n.pinned?'已置顶':'置顶'}</button></div><div class="memo-card-date">${date(n)}</div>${n.quote?`<blockquote>${esc(n.quote)}</blockquote>`:''}${ctx.annotationWarning(n)}<details class="memo-reading"><summary>展开全文</summary><p>${esc(n.text)}</p></details><p class="memo-preview">${esc(n.text)}</p><div class="memo-card-links">${n.time===null?'':`<button data-action="seek">${ctx.timeLabel(n.time)} 回听</button>`}${n.blockId?'<button data-action="locate">定位正文</button>':'<span>整份访谈</span>'}</div>${n.kind!=='memo'?`<div class="memo-legacy"><label>原笔记状态<select class="note-state" aria-label="笔记状态">${options({normal:'普通',pending:'待核实',resolved:'已解决'},n.status)}</select></label>${n.status==='pending'?'<button data-action="resolve">标为已解决</button>':''}</div>`:''}<div class="memo-card-actions"><button data-action="edit">编辑</button><button data-action="delete" class="danger">删除</button></div></article>`).join('')||`<div class="memo-empty"><span>✎</span><strong>${total?'没有匹配的笔记':'让想法留在这里'}</strong><p>${total?'试试其他关键词或类型。':'一个细节、一种解释、一个新问题。<br>不必完整，先记下来。'}</p></div>`;}
 function bindCards(){
  for(const card of document.querySelectorAll('[data-note]')){
   const n=doc().notes.find(n=>n.id===card.dataset.note);
   card.querySelector('.note-state')?.addEventListener('change',e=>{ctx.remember();n.status=e.target.value;ctx.changed('memo.legacyStatus');ctx.render();});
   for(const b of card.querySelectorAll('[data-action]'))b.onclick=()=>{
    const a=b.dataset.action;
    if(a==='seek')return ctx.seekTo(n.time);
    if(a==='locate')return ctx.jumpBlock(n.blockId);
    if(a==='edit'){if(state().saving)return;state().view='compose';setEditing(n.id);ctx.render();$('#inspectorBody').scrollTop=0;$('#memoText').focus({preventScroll:true});return;}
    ctx.remember();if(a==='pin'){n.pinned=!n.pinned;if(n.kind==='memo')n.updatedAt=Date.now();}
    if(a==='resolve')n.status='resolved';
    if(a==='delete'){state().view='list';doc().notes=doc().notes.filter(v=>v.id!==n.id);if(state().editing===n.id)setEditing(null);}
    ctx.changed('memo.'+a);ctx.render();if(a==='delete')ctx.notify('笔记已删除，可以撤销。');
   };
  }
  ctx.bindReanchor();
 }
 function bind(){
  const d=readDraft();
  $('#memoComposeView').onclick=()=>{if(state().saving||composing)return;state().view='compose';ctx.render();$('#inspectorBody').scrollTop=0;$('#memoText').focus({preventScroll:true});};
  $('#memoListView').onclick=()=>view();
  const removeQuote=()=>{const b=$('#memoRemoveQuote');if(b)b.onclick=()=>{d.range=null;persist();$('#memoContext').innerHTML=contextHTML(d);};};removeQuote();
  $('#memoText').addEventListener('focus',()=>{
   pauseForMemo();if(!d.text&&!state().editing&&!d.returnRange){capture(d);$('#memoContext').innerHTML=contextHTML(d);$('#memoTime').value=d.time;$('#memoScope').value=d.blockId?'paragraph':'file';removeQuote();}
   const body=$('.memo-compose-body'),field=$('#memoText').getBoundingClientRect(),view=body.getBoundingClientRect();
   if(field.top<view.top)body.scrollTop+=field.top-view.top;
   else if(field.bottom>view.bottom)body.scrollTop+=Math.min(field.top-view.top,field.bottom-view.bottom);
  });
  $('#memoText').addEventListener('beforeinput',()=>{const a=ctx.getAudio();if(!d.text&&doc().preferences.pauseOnMemo&&!a.paused){d.time=ctx.editableTime(a.currentTime);$('#memoContext').innerHTML=contextHTML(d);$('#memoTime').value=d.time;removeQuote();}pauseForMemo();});
  $('#memoText').addEventListener('compositionstart',()=>composing=true);$('#memoText').addEventListener('compositionend',()=>{composing=false;d.text=$('#memoText').value;persist();});
  $('#memoText').oninput=e=>{d.text=e.target.value;persist();};
  $('#memoType').onchange=e=>{d.memoType=e.target.value;$('#memoText').placeholder=memoPrompts[d.memoType];persist();};
  $('#memoVisibility').onchange=e=>{d.visibility=e.target.value;persist();};
  $('#memoTime').oninput=e=>{d.time=e.target.value;persist();$('#memoContext').innerHTML=contextHTML(d);removeQuote();};
  $('#memoScope')?.addEventListener('change',e=>{if(e.target.value==='file'){d.blockId=null;d.range=null;}else{capture(d);$('#memoTime').value=d.time;}persist();$('#memoContext').innerHTML=contextHTML(d);removeQuote();});
  $('#memoPlayback').onclick=()=>{playbackSession=null;syncPlaybackHint();Promise.resolve(ctx.play()).then(()=>{if($('#memoPlayback'))$('#memoPlayback').textContent=(ctx.getAudio().paused?'播放':'暂停')+'音频';}).catch(ctx.fail);};
  $('#memoSave').onclick=()=>submit(false);$('#memoSaveReturn').onclick=()=>submit(true);
  $('#memoComposer').addEventListener('keydown',e=>{if(e.isComposing||composing||ctx.isComposing())return;if((e.metaKey||e.ctrlKey)&&e.key==='Enter'){e.preventDefault();e.stopPropagation();submit(true);}});
  $('#newNote').onclick=()=>open();$('#memoCancelEdit')?.addEventListener('click',()=>{if(!state().saving){state().view='compose';setEditing(null);ctx.render();}});
  const refreshList=()=>{$('#memoList').innerHTML=listHTML(findMemos(doc().notes,state()),doc().notes.filter(isMemo).length);bindCards();};
  $('#memoSearch').oninput=e=>{state().query=e.target.value;refreshList();};$('#memoFilter').onchange=e=>{state().type=e.target.value;refreshList();};$('#memoSort').onchange=e=>{state().sort=e.target.value;refreshList();};
  $('#memoExport').onclick=()=>exportMemos().catch(ctx.fail);
  $('#backToPending')?.addEventListener('click',()=>{ctx.clearReturnToPending();ctx.selectTab('pending');});bindCards();
 }
 async function submit(returnToEditor){
  if(composing||ctx.isComposing())return;
  const s=state();if(s.saving)return;
  const d=readDraft(),origin=doc(),draftKey=key(),retry=!!d.pendingId,existing=doc().notes.find(n=>n.id===(s.editing||d.pendingId)),time=d.time.trim()?ctx.parseTime(d.time):null;
  const error=!d.text.trim()?'请先写下笔记内容。':d.time.trim()&&time===null?'请输入有效时间，例如 01:18 或 00:01:18。':s.editing&&!existing?'原笔记已被删除，请返回新笔记草稿。':null;
  if(error){$('#memoError').textContent=error;$('#memoError').hidden=false;$(error.startsWith('请输入')?'#memoTime':'#memoText').focus();return;}
  const back=d.returnRange||ctx.getSelection();
  try{
   ctx.remember();const n=writeMemo(doc(),{...d,time},existing);d.pendingId=n.id;persist();ctx.changed(existing?'memo.edit':'memo.create');s.saving=true;
   for(const e of document.querySelectorAll('#memoComposer input,#memoComposer select,#memoComposer textarea,#memoComposer button'))e.disabled=true;
   // Explicit Save is durable in both automatic and manual document modes.
   // Retain the recovery draft until the atomic document write succeeds.
   await ctx.save();clearDraft(draftKey);s.editing=null;s.query='';s.type='';s.saving=false;s.view='list';
   try{localStorage.removeItem('transcript-memo-editor:'+origin.id);}catch{}
   if(doc()!==origin)return;
   ctx.render();ctx.updateBadges();if(retry)ctx.notify('研究笔记已保存，草稿已清理。',{force:true});if(returnToEditor){if(window.matchMedia('(max-width:1050px)').matches)ctx.closePanel();ctx.restoreSelection(back||{blockId:ctx.getActive(),start:0,end:0});}else{const card=[...document.querySelectorAll('[data-note]')].find(e=>e.dataset.note===n.id);card?.focus({preventScroll:true});$('#inspectorBody').scrollTop=0;}await continueAfterSubmit(origin);
  }catch(e){s.saving=false;if(doc()===origin){ctx.render();$('#memoError').textContent='保存失败，草稿已保留。请重试保存笔记。';$('#memoError').hidden=false;}ctx.fail(e);}
 }
 async function exportMemos(){
  const notes=findMemos(doc().notes),v=await ctx.modal('导出研究笔记',`<p class="hint">选择要带走的笔记。私人笔记需逐条勾选；此导出不包含操作历史。</p><label>格式<select name="format"><option value="docx">Word (.docx)</option><option value="txt">纯文本 (.txt)</option></select></label><label><input name="quotes" type="checkbox" checked>包含正文引用</label><label><input name="times" type="checkbox" checked>包含记录时播放位置</label><div class="memo-export-list">${notes.map(n=>`<label><input name="memo_${esc(n.id)}" type="checkbox" ${memoVisibility(n)==='shareable'?'checked':''}><span><strong>${memoVisibility(n)==='private'?'私人':'可分享'} · ${memoTypes[memoType(n)]}</strong><small>${esc(n.text.slice(0,100))}</small></span></label>`).join('')}</div>`,'导出',{validate:v=>notes.some(n=>v['memo_'+n.id])?null:{field:'format',message:'请至少选择一条笔记。'}});
  if(!v)return;const selected=notes.filter(n=>v['memo_'+n.id]),text=memoExportText(doc(),selected,v);await ctx.exportFile(text,doc().name.replace(/\.[^.]+$/,'')+'_研究笔记',v.format);
 }
 function view(){if(state().saving||composing)return;state().view='list';ctx.selectTab('notes');$('#inspectorBody').scrollTop=0;$('#memoSearch').focus({preventScroll:true});}
 function reveal(id){
  const s=state();s.view='list';s.query='';s.type='';ctx.selectTab('notes');
  const card=[...document.querySelectorAll('[data-note]')].find(e=>e.dataset.note===id);if(!card)return;
  card.querySelector('.memo-reading').open=true;card.scrollIntoView({block:'nearest'});card.focus({preventScroll:true});
 }
 return {open,view,reveal,render,exportMemos,isComposing:()=>composing,stopPlaybackSession:()=>{playbackSession=null;syncPlaybackHint();}};
}
