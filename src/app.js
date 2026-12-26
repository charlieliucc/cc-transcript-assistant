import {summaryUI} from './summary-ui.mjs';
import {caseUI} from './case-ui.mjs';
import {assignCase} from './case-study.mjs';
import {issueListening} from './issue-listening.mjs';
import {workflowUI} from './workflow-ui.mjs';
import {reviewQueue,subtitleText as exportSubtitles} from './workflow.mjs';
import {withBuiltinFillers,nonOverlappingFillers} from './filler-library.mjs';
import {speakerLabelDialog} from './speaker-label-ui.mjs';
import {speakerBaseline} from './speaker-labels.mjs';
import {playbackStepFields,playbackSteps,steppedRate} from './playback-settings.mjs';
import mammoth from 'mammoth/mammoth.browser.js';
import {wordBytes,lastTextRevision} from './word-export.mjs';
import {diffChars} from 'diff';
import {uid,newDocument,validateDocument,parseTranscript,parseSubtitles,decodeText,parseTime,timeLabel,snapshot,repairReferences,restoreSnapshot,editBlock,scanRules,applyHits,documentText,blockAtTime} from './core.mjs';
import {issueCategories,isIssue,isAnnotation,isReview,makeAnchor,createIssue,reconcileAnnotations,reanchorAnnotation,completeIssue,splitAnnotationAnchors,mergeAnnotationAnchors} from './review.mjs';
import {auditState,appendAudit} from './audit.mjs';
import {researchUI} from './research-ui.mjs';
import {libraryUI} from './library-ui.mjs';
import {moveToProject} from './projects.mjs';
import {memoUI} from './memo-ui.mjs';
import {quickMemoUI} from './quick-memo-ui.mjs';
import {memoBarrageUI} from './memo-barrage.mjs';
import {selectionTools} from './selection-tools.mjs';
import {toolbarMenus} from './toolbar-menus.mjs';
import {revisionUI} from './revision-ui.mjs';
import {revertRevision} from './revisions.mjs';
import {positionPopover} from './surface-position.mjs';
import {readingPlayback} from './reading-playback.mjs';
import {isMemo} from './memos.mjs';
import {ensurePlainSource,plainLayout,plainText,plainPosition,editPlainText,originalPlainText} from './plain-transcript.mjs';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)], api=window.desktop;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
document.documentElement.dataset.platform=window.desktopPlatform||'web';
function icon(name){return `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;}
function syncPanels(){
 const shell=$('.shell');
 $('#fileLibrary').setAttribute('aria-hidden',String(shell.classList.contains('hide-library')));
 $('#reviewInspector').setAttribute('aria-hidden',String(shell.classList.contains('hide-side')));
 $('#fileLibrary').inert=shell.classList.contains('hide-library');
 $('#reviewInspector').inert=shell.classList.contains('hide-side');
 $('#libraryToggle').setAttribute('aria-expanded',String(!shell.classList.contains('hide-library')));
 $('#sideToggle').setAttribute('aria-expanded',String(!shell.classList.contains('hide-side')));
}
const audio=$('#audio'); let doc=null,settings,tab='notes',active=null,selection=null,hits=[],undo=[],redo=[],timer,maxTimer,dirty=false,revision=0,saveQueue=Promise.resolve(),editPaused=false,loop=null,peaks=null,waveformReference=1,audioGeneration=0,playbackTick=0,composing=false;
let recentGeneration=0,auditBaseline=null,newTranscriptProjectId=null,newTranscriptCaseId=null;
const research=researchUI({api,modal,esc,notify,fail,getDocument:()=>doc,getActive:()=>active,getSelection:()=>getSelectionRange()||selection,isComposing:()=>composing,getAudio:()=>audio,getLoop:()=>loop,editableTime,parseTime,issueTimeError,remember,changed,save,render:()=>{renderSide();refreshReviewHighlights();},renderRecent,openDocument:id=>switchTo(()=>api.load(id)),selectTab,jumpBlock,listenIssue});
const library=libraryUI({root:$('#recent'),search:$('#librarySearch'),esc,icon,fail,getSettings:()=>settings,getCurrent:()=>doc,saveSettings:s=>api.saveSettings(s),open:id=>switchTo(()=>api.load(id)),remove:removeRecent,fileAction:libraryFileAction,projectAction:libraryProjectAction,caseAction:(projectId,id)=>cases.overview(projectId,id),recover:id=>workflow.recovery(id)});
const memos=memoUI({$,esc,api,modal,notify,fail,getDocument:()=>doc,getActive:()=>active,getSelection:()=>getSelectionRange()||selection,getAudio:()=>audio,getAudioGeneration:()=>audioGeneration,isComposing:()=>composing,editableTime,parseTime,timeLabel,remember,changed,render:renderSide,selectTab:t=>{if(t==='notes')researchModes.set(doc.id,'memos');selectTab(t);},jumpBlock,seekTo,play,restoreSelection:restoreEditorSelection,annotationWarning,bindReanchor,exportFile,save,isManualSave:()=>settings?.autosave===false,updateBadges:updateMemoBadges,getHighlighted:()=>highlightedNote,getReturnToPending:()=>returnToPending,clearReturnToPending:()=>returnToPending=false,closePanel:()=>setPanel('side',false)});
const selectionToolbar=selectionTools({icon,api,getDocument:()=>doc,getSelection:getSelectionRange,isComposing:()=>composing,restoreSelection:restoreEditorSelection,addNote,addIssue,addAnnotation:()=>research.annotationEditor(),fail});
const revisions=revisionUI({root:$('#revisionView'),toggle:$('#revisionToggle'),esc,getDocument:()=>doc,isComposing:()=>composing||memos.isComposing()||quickMemos.isComposing(),hideSelection:()=>selectionToolbar.hide(),setVisible:value=>{$('#paragraphs').hidden=value;$('.document-end').hidden=value;$('.document-pane').classList.toggle('revision-mode',value);$('#revisionView').style.setProperty('--editor-font',(doc?.preferences.font||18)+'px');},composition:value=>composing=value,beforeEdit:pauseForTranscriptEdit,edit:(model,si,text)=>{requireDoc();pauseForTranscriptEdit();remember();if(model.kind==='raw'){ensurePlainSource(doc);editPlainText(doc,text);}else editBlock(doc.blocks.find(b=>b.id===model.sections[si].blockId),text);hits=[];changed();renderSide();},returnToEditor:()=>{if(doc){renderBlocks();restoreEditorSelection(selection||{blockId:active,start:0,end:0});}},revert:(model,si,ci)=>{requireDoc();if(composing)return;remember();revertRevision(doc,model,si,ci);selection=null;hits=[];changed('revision.revert');renderBlocks();renderSide();notify('已撤回这一处修改，其他修改保留。可撤销。');},fail});
const workflow=workflowUI({api,modal,esc,notify,fail,getDocument:()=>doc,getDuration:()=>Number.isFinite(audio.duration)?audio.duration:null,getProject:()=>research.getProject(),getProjects:()=>research.getProjects(),getSelection:()=>getSelectionRange()||selection,save,refresh:async()=>{await research.refresh();await renderRecent();},openDocument:id=>switchTo(async()=>{const next=await api.load(id);if(!next)throw Error('引用的转写不在当前文件库中，请恢复对应备份。');return next;}),reloadIfCurrent:async ids=>{if(doc&&ids.includes(doc.id)){const next=await api.load(doc.id);doc.audio=next.audio;doc.audioManifest=next.audioManifest;doc.audit=next.audit;doc.savedAt=next.savedAt;auditBaseline=auditState(doc);await attachAudio();updateEnabled();}},locate:async r=>{if(r.kind==='summary'){openSummary();return;}if(r.blockId&&doc?.blocks.some(b=>b.id===r.blockId)){jumpBlock(r.blockId);restoreEditorSelection({blockId:r.blockId,start:r.offset??0,end:r.offset??0});}if(r.noteId){const n=doc?.notes.find(n=>n.id===r.noteId);if(isIssue(n||{}))await openIssue(n.id,{listen:false});else if(isAnnotation(n||{}))await research.showAnnotation(n.id);else if(n)memos.reveal(n.id);}if(Number.isFinite(r.time)&&audio.src)seekTo(r.time);},exportFile,setSharingRules:rules=>{remember();doc.sharingRules=rules;changed('sharing.rules');}});
const interfaceStates=new Map();
const memoBarrage=memoBarrageUI({$,esc,icon,getDocument:()=>doc,getAudio:()=>audio,getAudioGeneration:()=>audioGeneration,getSettings:()=>settings,timeLabel,openMemo:id=>{highlightedNote=id;returnToPending=false;memos.reveal(id);}});
const quickMemos=quickMemoUI({$,getDocument:()=>doc,getAudio:()=>audio,getSettings:()=>settings,timeLabel,remember,changed,save,onPending:memoBarrage.pending,onRecorded:memoBarrage.recorded,refresh:()=>{updateMemoBadges();if(tab==='notes')renderSide();}});
const researchModes=new Map();
const summaries=summaryUI({$,esc,modal,fail,getDocument:()=>doc,isManualSave:()=>settings?.autosave===false,changed,save,exportFile});
const cases=caseUI({api,modal,esc,save,refresh:async()=>{await research.refresh();await renderRecent();},getProjects:()=>research.getProjects(),newTranscript,importTranscripts:importProjectTranscripts,openDocument:id=>switchTo(()=>api.load(id)),openSummary,search:(projectId,caseId)=>workflow.search(projectId,caseId),exportFile});
function openSummary(){requireDoc();if(composing||summaries.isComposing()||memos.isComposing())return;researchModes.set(doc.id,'summary');selectTab('notes');$('#summaryText')?.focus({preventScroll:true});}
const readingControls=readingPlayback({root:$('#readingPlayback'),pane:$('.document-pane'),audio,getDocument:()=>doc,getSettings:()=>settings,isComposing:()=>composing,seekTo,setRate:setPlaybackRate,togglePlay:()=>Promise.resolve().then(play).catch(fail),fail});
const listening=issueListening({audio,getDocument:()=>doc,getGeneration:()=>audioGeneration,getLoop:()=>loop,setLoop:value=>{loop=value;syncLoop();},seekTo,startPlayback,onRate:updateSpeedButtons,remember,changed,notify,esc,formatTime:editableTime,fail});
const documentMenus=toolbarMenus({isComposing:()=>composing||memos.isComposing()||quickMemos.isComposing()});
let sideDocument=null,sideTab=null,noticeTimer,stickyNotice=false,followSuspended=false;
let highlightedNote=null,returnToPending=false,modalPending=null;
let activeIssue=null,reviewFilter='pending',reviewOptions={category:'',position:'',audio:'',sort:'document',query:'',autoNext:false,later:false};
const reviewDrafts=new Map();
let toolTask='find';
let findState={query:'',scope:'all',blockId:null,range:null,index:0},findMatches=[];
function captureSide(){
 if(!sideDocument||!sideTab)return;
 const state=interfaceStates.get(sideDocument)||{panes:{}};
 state.toolTask=toolTask;state.tab=sideTab;state.find=structuredClone(findState);state.activeIssue=activeIssue;state.reviewFilter=reviewFilter;state.reviewOptions={...reviewOptions};state.panes[sideTab]={scroll:$('#inspectorBody').scrollTop,sections:[...$('#inspectorBody').querySelectorAll('details[id]')].map(e=>({id:e.id,open:e.open})),values:[...$('#inspectorBody').querySelectorAll('input[id],select[id],textarea[id]')].filter(e=>e.id!=='alternate'&&!e.hasAttribute('data-review-field')&&!e.hasAttribute('data-summary-field')&&!e.hasAttribute('data-memo-field')&&!e.hasAttribute('data-review-option')).map(e=>({id:e.id,value:e.value,checked:e.checked}))};
 interfaceStates.set(sideDocument,state);
}
function restoreSide(){
 sideDocument=doc?.id;sideTab=tab;
 const pane=interfaceStates.get(sideDocument)?.panes[tab];
 for(const v of pane?.values||[]){const e=document.getElementById(v.id);if(e){e.value=v.value;if(e.type==='checkbox')e.checked=v.checked;}}
 for(const v of pane?.sections||[]){const e=document.getElementById(v.id);if(e)e.open=v.open;}
 $('#inspectorBody').scrollTop=pane?.scroll||0;
}
function setPanel(panel,open,{remember=false,returnFocus=false}={}){
 if(panel==='side'&&!open)listening.stop();
 const library=panel==='library',name=library?'hide-library':'hide-side';
 $('.shell').classList.toggle(name,!open);
 if(open&&(window.matchMedia('(max-width:1050px)').matches||!library&&innerWidth-260-354<500))$('.shell').classList.add(library?'hide-side':'hide-library');
 syncPanels();
 if(library&&open)renderRecent().catch(fail);
 if(returnFocus)$(library?'#libraryToggle':'#sideToggle').focus({preventScroll:true});
 if(remember&&library&&settings&&!window.matchMedia('(max-width:1050px)').matches){settings.libraryVisible=open;api.saveSettings(settings).catch(fail);}
}
function restoreEditorSelection(saved){
 if(!saved||composing||!doc?.blocks.some(b=>b.id===saved.blockId))return;
 const scroll=$('#documentScroll').scrollTop;
 if($('#plainEditor')){const row=plainLayout(doc.blocks).find(r=>r.block.id===saved.blockId);if(!row)return;setPlainSelection(row.start+saved.start,saved.crossBlock?saved.plainEnd:row.start+saved.end);selection=getSelectionRange();$('#documentScroll').scrollTop=scroll;return;}
 focusEditor(saved.blockId,saved.start);
 const sel=getSelection(),r=sel.getRangeAt(0),ed=r.startContainer.nodeType===1?r.startContainer:r.startContainer.parentElement.closest('.editor');
 const walker=document.createTreeWalker(ed,NodeFilter.SHOW_TEXT);let node,left=saved.end;
 while((node=walker.nextNode())){if(left<=node.length)break;left-=node.length;}
 if(node)r.setEnd(node,left);else{const tail=document.createRange();tail.selectNodeContents(ed);r.setEnd(tail.endContainer,tail.endOffset);}
 sel.removeAllRanges();sel.addRange(r);selection=getSelectionRange();$('#documentScroll').scrollTop=scroll;
}
function updateBlockMetadata(id){
 const b=doc.blocks.find(b=>b.id===id),el=$$('.paragraph').find(e=>e.dataset.id===id);if(!b||!el)return;
 el.dataset.status=b.status;el.querySelector('.state').value=b.status;el.querySelector('.speaker').value=b.speaker;el.querySelector('.speaker').hidden=!b.speaker;
 let time=el.querySelector('.time');if(b.start!==null){if(!time){time=document.createElement('button');time.className='time';time.title='点击回听；右键编辑时间标记';time.onclick=()=>seekTo(b.start);time.oncontextmenu=e=>{e.preventDefault();editTimestamp(id).catch(fail);};el.querySelector('.state').before(time);}time.textContent=timeLabel(b.start);}else time?.remove();
}
function updatePlayerState(){
 const ready=!!(doc?.audio&&!doc.audio.missing&&audio.src&&Number.isFinite(audio.duration)&&!audio.error);
 $('.player').dataset.hasAudio=String(!!(doc?.audio&&!doc.audio.missing));
 $('#audioName').title=$('#audioName').textContent;
 if($('#memoPlayback')){$('#memoPlayback').disabled=!ready;$('#memoPlayback').textContent=(audio.paused?'播放':'暂停')+'音频';}
 const state=!doc?.audio?'尚未关联音频':doc.audio.missing?'音频未找到，请重新关联':audio.error?'音频无法播放，请更换音频':!ready?'正在加载音频…':editPaused?'已因修改暂停':audio.ended?'播放结束':audio.paused?'已暂停':'播放中';
 if($('#playerState').textContent!==state)$('#playerState').textContent=state;
 $('.player').dataset.state=editPaused&&ready?'editing':ready?'ready':'unavailable';
 const back=doc?.preferences.rewindEnabled===false?0:Number(doc?.preferences.rewind)||0;
 $('#compactResume').hidden=!(editPaused&&ready);
 for(const id of ['resume','compactResume']){const e=$('#'+id);e.classList.toggle('primary',editPaused&&ready);e.textContent=editPaused?(back?'回退 '+back+' 秒并续播':'完成修改并续播'):(id==='resume'?'完成修改并续播':'续播');}
 $('#resumeFollow').hidden=!ready||!followSuspended||!doc?.preferences.follow;
 const hasTimestamps=!!doc?.blocks.some(b=>b.start!==null);
 $('#wave').tabIndex=ready?0:-1;$('#followTime').disabled=!ready||!hasTimestamps;
 $('.follow-control').title=!hasTimestamps?'添加段落时间后，可让文稿滚动播放。':!ready?'关联可播放的音频后可用。':'播放时，高亮对应段落，并自动滚动到该段落。';
 $('#playerOptions').disabled=!doc;
 listening.sync();
 $('#clearLoop').disabled=!loop;
 $('#loopBadge').hidden=!loop;$('#loopBadge').textContent=loop?'循环 '+timeLabel(loop.start)+' – '+timeLabel(loop.end):'';
}
function clearLoopError(){for(const id of ['loopStart','loopEnd'])$('#'+id).removeAttribute('aria-invalid');$('#loopInfo').textContent='';}
function syncLoop(){if(listening.activeId()&&loop?.issueId!==listening.activeId())listening.stop({pause:false});clearLoopError();if(loop){$('#loopStart').value=timeLabel(loop.start);$('#loopEnd').value=timeLabel(loop.end);$('#loopInfo').textContent='循环已启用';}updatePlayerState();drawWave();}

// File switches and record removal must finish in order, including waveform loading.
// Otherwise a removal can clear doc while the previous switch is still rendering it.
let documentQueue=Promise.resolve();
function documentAction(action){const job=documentQueue.catch(()=>{}).then(action);documentQueue=job;return job;}
function switchTo(loader){return documentAction(()=>switchDocument(loader));}
function removeRecent(id){return documentAction(()=>removeRecord(id));}
const statusNames={unreviewed:'未校对',pending:'待核实',verified:'已校对'};
function notify(message,{persistent=false,error=false,force=false}={}){
 if(stickyNotice&&message&&!persistent&&!force)return;
 clearTimeout(noticeTimer);stickyNotice=persistent;
 const notice=$('#notice');notice.textContent=message;notice.hidden=!message;notice.classList.toggle('error',error);
 if(message){const dismiss=document.createElement('button');dismiss.className='dismiss-notice';dismiss.setAttribute('aria-label','关闭提示');dismiss.innerHTML=icon('close');dismiss.onclick=()=>{notice.hidden=true;stickyNotice=false;clearTimeout(noticeTimer);};notice.append(dismiss);if(!persistent)noticeTimer=setTimeout(()=>notice.hidden=true,4500);}
}
function fail(e){notify(e.message||String(e),{persistent:true,error:true});console.error(e);}
function on(id,fn){$(id).addEventListener('click',()=>Promise.resolve().then(fn).catch(fail));}
function requireDoc(){if(!doc)throw Error('请先打开或新建转写文件');}
async function showAudit(){
 requireDoc();const labels={'metadata.rename':'重命名转写',edit:'编辑记录',create:'创建文件',undo:'撤销',redo:'重做','snapshot.restore':'恢复快照','project.attach':'加入项目','project.detach':'移出项目','convention.file':'修改文件约定','convention.adopt':'采用项目约定','annotation.create':'新增转写标注','annotation.edit':'编辑转写标注','annotation.save':'更新标注状态','annotation.reanchor':'重新关联标注','annotation.delete':'删除标注','memo.create':'新增研究笔记','memo.edit':'编辑研究笔记','memo.delete':'删除研究笔记','memo.pin':'更改笔记置顶','issue.export':'修改疑点的正文导出设置','speaker.labels':'设置文稿说话人标签','speaker.assign':'设置段落说话人','revision.revert':'撤回一处文字修改','summary.edit':'编辑文稿总结','interview.edit':'编辑访谈信息',import:'导入副本'};
 const v=await modal('操作记录',`<input name="action" type="hidden" value="close"><p class="hint">共 ${doc.audit.length} 条，显示最近 80 条。完整记录随进度备份保存，也可单独导出。记录自本文件创建开始；署名由研究者填写，不是身份认证。</p><button type="button" id="exportAudit">导出完整操作记录 JSON</button><div class="audit-list">${doc.audit.slice(-80).reverse().map(r=>`<details><summary>${esc(labels[r.action]||r.action)} · ${esc(r.reviewer||'未署名')} · ${new Date(r.at).toLocaleString('zh-CN')}</summary><p class="hint">约定版本：v${r.profile.version} · ${r.changes.length} 项变化</p><pre>${esc(JSON.stringify(r.changes,null,2))}</pre></details>`).join('')||'<p class="hint">还没有记录。</p>'}</div>`,'关闭',{wide:true,setup:()=>{$('#exportAudit').onclick=()=>{$('[name=action]').value='export';$('#modal form').requestSubmit();};}});
 if(v?.action==='export'){const ok=await api.export({name:doc.name.replace(/\.[^.]+$/,'')+'_操作记录.json',bytes:new TextEncoder().encode(JSON.stringify({kind:'transcript-audit',schema:1,documentId:doc.id,convention:doc.convention,records:doc.audit},null,2))});if(ok)notify('完整操作记录已导出，包含修改前后内容，请作为内部研究资料保管。');}
}
function remember(){if(!doc)return;undo.push(structuredClone({name:doc.name,summary:doc.summary,blocks:doc.blocks,notes:doc.notes,speakers:doc.speakers,checkpoint:doc.checkpoint,convention:doc.convention,caseId:doc.caseId,interview:doc.interview,projectId:doc.projectId,reviewer:doc.reviewer,sharingRules:doc.sharingRules}));undo=undo.slice(-80);redo=[];}
function changed(action='edit',blockIds=null){if(!doc)return;if(action==='summary.edit')for(const state of [...undo,...redo])state.summary=structuredClone(doc.summary);updateStudyHeader();reconcileAnnotations(doc);auditBaseline=appendAudit(doc,auditBaseline,action,blockIds);research.updateBadge();refreshReviewHighlights();dirty=true;revision++;doc.updatedAt=Date.now();$('#saved').textContent='等待保存…';$('#saved').classList.remove('error');$('#saved').removeAttribute('role');$('#saved').removeAttribute('tabindex');if(settings?.autosave===false){$('#saved').textContent='未保存 · ⌘ / Ctrl S 保存';updateProgress();return;}clearTimeout(timer);timer=setTimeout(()=>save().catch(fail),1000);if(!maxTimer)maxTimer=setTimeout(()=>save().catch(fail),5000);updateProgress();}
function syncSavedStatus(){
 const status=$('#saved'),automatic=settings?.autosave!==false;
 status.classList.remove('error');status.removeAttribute('role');status.removeAttribute('tabindex');status.removeAttribute('title');
 const at=new Date(doc?.savedAt);
 if(!Number.isFinite(doc?.savedAt)||!Number.isFinite(at.getTime())){status.textContent=automatic?'进度自动保存到本机':'手动保存模式 · ⌘ / Ctrl S';return;}
 const today=new Date(),sameDay=at.toDateString()===today.toDateString();
 const clock=at.toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
 status.textContent=(automatic?'已自动保存 · ':'进度已保存 · ')+(sameDay?'':at.toLocaleDateString('zh-CN',{month:'numeric',day:'numeric'})+' ')+clock;
 status.title='上次保存到本机：'+at.toLocaleString('zh-CN',{hour12:false});
}
async function save(){
 clearTimeout(timer);clearTimeout(maxTimer);maxTimer=null;if(!doc||!dirty)return saveQueue;
 const current=doc,rev=revision,copy=structuredClone(doc);
 copy.audio=copy.audio?Object.fromEntries(Object.entries(copy.audio).filter(([k])=>!['url','missing'].includes(k))):null;
 delete copy.sourceChanged;delete copy.sourceMissing;delete copy.incoming;delete copy.recovered;
 $('#saved').textContent='保存中…';
 const job=saveQueue.catch(()=>{}).then(()=>api.save(copy));saveQueue=job;
 try{
  const savedAt=await job;current.savedAt=savedAt;summaries.saved(current,copy.summary);
  if(doc===current&&revision===rev){dirty=false;syncSavedStatus();}
  await renderRecent();
 }catch(e){
  if(doc===current){$('#saved').textContent='保存失败 · 点击重试';$('#saved').classList.add('error');$('#saved').setAttribute('role','button');$('#saved').tabIndex=0;}
  throw e;
 }
}
async function modal(title,body,ok='确定',{validate,setup,wide=false,commit}={}){
 const dialog=$('#modal'),form=dialog.querySelector('form'),trigger=document.activeElement;
 if(dialog.open)throw Error('请先完成当前对话框');
 // A native close event is queued. Finish its cleanup before reusing the form.
 if(modalPending)await modalPending;
 if(dialog.open)throw Error('请先完成当前对话框');
 const editorSelection=getSelectionRange()||selection;
 const returnToEditor=!!trigger?.closest('.editor')||['添加笔记','编辑笔记'].includes(title);
 $('#modalBody').innerHTML=`<h2>${esc(title)}</h2>${body}<p id="modalError" class="field-error" role="alert" hidden></p>`;
 $('#modalOK').textContent=ok;$('#modalOK').disabled=false;
 const cancel=form.querySelector('[value=cancel]');cancel.hidden=['关闭','知道了'].includes(ok);cancel.onclick=()=>dialog.close('cancel');
 const values=()=>Object.fromEntries([...$('#modalBody').querySelectorAll('[name]')].map(e=>[e.name,e.type==='checkbox'?e.checked:e.value]));
 let submitting=false;
 const preventCancel=e=>{if(submitting)e.preventDefault();};dialog.addEventListener('cancel',preventCancel);
 const submit=async e=>{
  e.preventDefault();if(composing||e.isComposing||submitting)return;
  const error=validate?.(values());
  if(error){const el=$('#modalBody').querySelector(`[name="${error.field}"]`);$('#modalError').textContent=error.message;$('#modalError').hidden=false;if(el){el.setAttribute('aria-invalid','true');el.setAttribute('aria-describedby','modalError');el.focus();}return;}
  if(commit){
   const controls=[...$('#modalBody').querySelectorAll('input,select,textarea,button')].map(el=>({el,disabled:el.disabled})),submittedValues=values();
   controls.forEach(({el})=>el.disabled=true);submitting=true;$('#modalOK').disabled=true;cancel.disabled=true;$('#modalOK').textContent='保存中…';
   try{await commit(submittedValues);}catch(error){$('#modalError').textContent=error.message||String(error);$('#modalError').hidden=false;return;}
   finally{controls.forEach(({el,disabled})=>el.disabled=disabled);submitting=false;$('#modalOK').disabled=false;cancel.disabled=false;$('#modalOK').textContent=ok;}
  }
  dialog.close('ok');
 };
 form.addEventListener('submit',submit);
 dialog.classList.toggle('research-dialog',wide);dialog.returnValue='';dialog.showModal();$('#modalBody h2').tabIndex=-1;
 const cleanup=setup?.();
 $('#modalBody').scrollTop=0;const initialFocus=$('#modalBody [autofocus]')||$('#modalBody h2');initialFocus.focus({preventScroll:true});if(initialFocus.hasAttribute('autofocus'))initialFocus.scrollIntoView({block:'nearest'});
 const completion=new Promise(resolve=>dialog.addEventListener('close',()=>{dialog.removeEventListener('cancel',preventCancel);form.removeEventListener('submit',submit);cleanup?.();const result=dialog.returnValue==='ok'?values():null;if(returnToEditor)restoreEditorSelection(editorSelection);else if(trigger?.isConnected&&!trigger.closest('[inert]'))trigger.focus({preventScroll:true});resolve(result);},{once:true}));
 modalPending=completion;
 return completion.finally(()=>{if(modalPending===completion)modalPending=null;});
}
function syncSaveCopy(){
 const automatic=settings?.autosave!==false;
 $('#librarySaveMode').textContent=automatic?'自动保存在本机':'手动保存模式';
 $('#welcomeSaveMode').textContent=automatic?'专注聆听与修改，进度交给自动保存。':'专注聆听与修改，用 ⌘ / Ctrl S 保存进度。';
}
function updateProgress(){memoBarrage.sync();if(!doc)return;
 const characters=doc.blocks.reduce((n,b)=>n+b.text.replace(/\s/g,'').length,0);
 $('#documentStats').textContent=settings?.paragraphCards===false?`${plainText(doc.blocks).replace(/\s/g,'').length.toLocaleString('zh-CN')} 字 · 原文模式`:`${doc.blocks.length} 段 · ${characters.toLocaleString('zh-CN')} 字${doc.blocks.some(b=>b.status==='pending')?' · '+doc.blocks.filter(b=>b.status==='pending').length+' 段待核实':''}`;
 const notes=doc.notes.filter(n=>!isReview(n)).length,issues=doc.notes.filter(n=>isReview(n)&&n.status==='pending').length;$('#inspectorCount').textContent=[notes?notes+' 条笔记':'',issues?issues+' 个疑点':''].filter(Boolean).join(' · ')||'随文记录';const done=doc.blocks.filter(b=>b.status==='verified').length,pending=doc.blocks.filter(b=>b.status==='pending').length;$('#progress').textContent=`已校对 ${done} / ${doc.blocks.length} 段${pending?' · 待核实 '+pending+' 段':''}`;if(!doc.preferences.reviewStatus){const at=doc.blocks.findIndex(b=>b.id===doc.checkpoint);$('#progress').textContent=(at>=0?'已记住位置：第 '+(at+1)+' 段':(settings?.autosave===false?'可直接编辑 · 手动保存':'可直接编辑 · 自动保存'))+(pending?' · '+pending+' 段待核实':'');}if(doc.preferences.reviewStatus&&doc.checkpoint){const at=doc.blocks.findIndex(b=>b.id===doc.checkpoint);if(at>=0)$('#progress').textContent+=' · 记住第 '+(at+1)+' 段';}$('.shell').classList.toggle('hide-review',!doc.preferences.reviewStatus);syncDocumentToolbar();$('#workflow').hidden=Boolean(doc.audio&&!doc.audio.missing);$('#undo').disabled=!undo.length;$('#redo').disabled=!redo.length;updateMemoBadges();updateEnabled();}
function syncDocumentToolbar(){
 revisions.sync();
 const at=doc.blocks.findIndex(b=>b.id===doc.checkpoint),waiting=doc.notes.filter(n=>isReview(n)?n.status==='pending'||n.needsReview:n.status==='pending').length+doc.blocks.filter(b=>b.status==='pending').length;
 $('#returnPosition').hidden=at<0;$('#returnPosition').textContent='返回这里';$('#returnPosition').title=at<0?'':'返回已记住的第 '+(at+1)+' 段';
 $('#nextPending').hidden=!waiting;$('#nextPending').textContent='待处理 '+waiting;
 $('#readingFont').textContent=doc.preferences.font;$('#smaller').disabled=doc.preferences.font<=12;$('#larger').disabled=doc.preferences.font>=32;
 $('#readingPlain').setAttribute('aria-pressed',String(settings.paragraphCards===false));$('#readingCards').setAttribute('aria-pressed',String(settings.paragraphCards!==false));
}
function rememberPosition(){
 requireDoc();if(composing)return;const saved=getSelectionRange()||selection;
 remember();doc.checkpoint=active;changed();restoreEditorSelection(saved);
 notify('已记住第 '+(doc.blocks.findIndex(b=>b.id===active)+1)+' 段的位置。');
}
function returnPosition(){
 requireDoc();if(composing||!doc.blocks.some(b=>b.id===doc.checkpoint))return;
 const id=doc.checkpoint;followSuspended=true;updatePlayerState();focusEditor(id,0);jumpBlock(id);
}
function markVerified(through=false){
 requireDoc();if(composing)return;const saved=getSelectionRange()||selection;remember();
 if(through){for(const b of doc.blocks){if(b.status!=='pending')b.status='verified';if(b.id===active)break;}}
 else doc.blocks.find(b=>b.id===active).status='verified';
 changed();doc.blocks.forEach(b=>updateBlockMetadata(b.id));if(tab==='pending')renderSide();restoreEditorSelection(saved);
 notify(through?'已将本段及之前标为已校对，保留待核实段落。可撤销。':'本段已标为已校对，可撤销。');
}
function changeFont(delta){
 requireDoc();doc.preferences.font=Math.max(12,Math.min(32,doc.preferences.font+delta));changed();$('#paragraphs').style.setProperty('--editor-font',doc.preferences.font+'px');syncDocumentToolbar();
}
async function changeReadingMode(cards){
 requireDoc();if(composing||summaries.isComposing()||memos.isComposing()||quickMemos.isComposing())return;
 if((settings.paragraphCards!==false)===cards)return;
 const saved=getSelectionRange()||selection,next={...settings,paragraphCards:cards};
 $('#readingPlain').disabled=true;$('#readingCards').disabled=true;
 try{await api.saveSettings(next);settings.paragraphCards=cards;documentMenus.close();renderBlocks();renderSide();if(saved)restoreEditorSelection(saved);notify(cards?'已切换为段落卡片。':'已切换为连续正文。');}
 finally{$('#readingPlain').disabled=!doc;$('#readingCards').disabled=!doc;}
}
function openOriginal(){
 requireDoc();selectTab('history');$('#inspectorBody').scrollTop=0;$('#comparisonTitle').focus({preventScroll:true});
}
function openToolSection(id,focus){
 requireDoc();toolTask=id==='cleanupSection'?'fillers':'terms';selectTab('tools');const section=$('#'+id);section.open=true;section.scrollIntoView({block:'start'});$('#'+focus).focus({preventScroll:true});
}
function openPending(){
 requireDoc();activeIssue=null;reviewFilter='pending';selectTab('pending');$('#inspectorBody').scrollTop=0;$('#newIssue').focus({preventScroll:true});
}
function updateProjectPath(){
 const projectId=doc?.projectId||newTranscriptProjectId,project=research.getProjects().find(p=>p.id===projectId),study=project?.cases?.find(c=>c.id===(doc?.caseId||newTranscriptCaseId)),path=$('#projectPath');
 path.hidden=!projectId;path.textContent=[project?.name||(projectId?'未关联的项目':''),study?(study.code?study.code+' · ':'')+study.name:''].filter(Boolean).join(' › ');path.title=path.textContent;
}
function updateStudyHeader(){
 const summary=$('#openSummary');summary.disabled=!doc;summary.title=doc?.summary?.text.trim()?'查看或继续撰写本次访谈总结':'撰写整份访谈的总结';
 const interview=$('#interviewInfo');interview.disabled=!doc;interview.hidden=!doc||!doc.caseId&&!doc.interview?.label&&!doc.interview?.date;interview.textContent=doc?[doc.interview?.label,doc.interview?.date].filter(Boolean).join(' · ')||'访谈信息':'访谈信息';
}
async function renderRecent(){
 const generation=++recentGeneration,list=await api.list();if(generation!==recentGeneration)return;
 library.render(list,research.getProjects());updateProjectPath();updateStudyHeader();
}
function clearActiveDocument(){
 captureSide();selectionToolbar.hide();memos.stopPlaybackSession();sideDocument=null;
 clearTimeout(timer);clearTimeout(maxTimer);maxTimer=null;
 doc=null;auditBaseline=null;dirty=false;undo=[];redo=[];hits=[];active=null;selection=null;
 activeIssue=null;highlightedNote=null;returnToPending=false;editPaused=false;followSuspended=false;
 loop=null;peaks=null;++audioGeneration;audio.pause();audio.removeAttribute('src');audio.load();
 $('#playerOptionsPane').hidden=true;$('#playerOptions').setAttribute('aria-expanded','false');
 $('#loopStart').value='';$('#loopEnd').value='';clearLoopError();
 $('#paragraphs').innerHTML='';$('#workflow').hidden=true;
 $('#audioName').textContent='尚未关联音频';$('#audioOpen').textContent='关联音频';$('#audioOpen').classList.remove('primary');
 research.updateBadge();refreshReviewHighlights();renderSide();drawWave();updateEnabled();
}
function applyNewTranscriptProject(next){
 if(!newTranscriptProjectId)return next;
 const project=research.getProjects().find(p=>p.id===newTranscriptProjectId);
 if(!project)throw Error('项目不存在，请重新选择新建位置');
 const before=auditState(next);moveToProject(next,project,{adopt:true});assignCase(next,project,newTranscriptCaseId);appendAudit(next,before,'project.attach');
 return next;
}
function newTranscript(projectId=null,caseId=null){return documentAction(async()=>{
 if(composing||summaries.isComposing()||memos.isComposing()||quickMemos.isComposing())throw Error('请先完成当前中文输入');
 const project=projectId?research.getProjects().find(p=>p.id===projectId):null;
 if(projectId&&!project)throw Error('项目不存在，请刷新后重试');
 if(caseId&&!project?.cases.some(c=>c.id===caseId))throw Error('个案不存在，请刷新后重试');
 if(doc){doc.cursor={blockId:active,scroll:$('#documentScroll').scrollTop};dirty=true;}
 audio.pause();await save();
 clearActiveDocument();newTranscriptProjectId=projectId;newTranscriptCaseId=caseId;
 $('#empty').hidden=true;$('#newTranscript').hidden=false;$('.shell').classList.add('is-new','hide-side');
 if(window.matchMedia('(max-width:1050px)').matches)$('.shell').classList.add('hide-library');
 $('#newTranscriptContext').textContent=project?'新建转写 · '+project.name+(caseId?' › '+project.cases.find(c=>c.id===caseId).name:''):'新建转写';
 $('#filename').textContent='新建转写';$('#saved').textContent=project?'导入后将加入此项目':'导入文字稿或音频，开始一份新的转写';
 updateProjectPath();syncPanels();await renderRecent();notify('',{force:true});
 $('#documentScroll').scrollTop=0;$('#newTranscriptHeading').focus({preventScroll:true});
});}
async function createInlineTranscript(){
 const button=$('#createTranscript');if(button.disabled)return;
 button.disabled=true;
 try{await documentAction(async()=>{
  const next=applyNewTranscriptProject(createDoc($('#newTranscriptName').value.trim()||'未命名转写.txt',$('#newTranscriptText').value));
  await switchDocument(async()=>next);changed();await save();
  $('#newTranscriptForm').reset();$('#newPaste').open=false;
  $('.editor')?.focus({preventScroll:true});
 });}finally{button.disabled=false;}
}
async function libraryProjectAction(action,id){
 const project=research.getProjects().find(p=>p.id===id);if(!project)throw Error('项目不存在');
 if(action==='case')return cases.edit(id);
 if(action==='new')return newTranscript(id);
 if(action==='import')return importProjectTranscripts(id);
 if(action==='edit')return research.editProject(project);
 if(action==='research')return workflow.projectTools(id);
 if(action==='convention')return research.showConvention(project);
 if(action==='backup')return research.exportProject(project);
}
function libraryFileAction(action,id){return documentAction(async()=>{
 if(composing||summaries.isComposing()||memos.isComposing()||quickMemos.isComposing())throw Error('请先完成当前中文输入');
 if(action==='summary'){if(doc?.id!==id)await switchDocument(()=>api.load(id));openSummary();return;}
 const current=doc?.id===id;
 await save();const record=current?doc:await api.load(id);if(!record)throw Error('转写记录不存在');
 const projects=research.getProjects();
 if(action==='interview'){await cases.interview(record,interview=>updateLibraryRecord(record,current,'interview.edit',next=>next.interview=interview));updateStudyHeader();await renderRecent();return;}
 const v=action==='rename'?await modal('重命名转写',`<label>转写名称<input name="name" value="${esc(record.name)}" maxlength="240" autofocus></label>`,'保存名称',{validate:v=>!v.name.trim()?{field:'name',message:'请填写转写名称。'}:null,commit:async v=>{await updateLibraryRecord(record,current,'metadata.rename',next=>next.name=v.name.trim());}}):
 await modal('整理转写归属',`<p class="hint">${esc(record.name)}</p><label>所属项目<select name="project" autofocus><option value="">独立转写</option>${projects.map(p=>`<option value="${esc(p.id)}" ${p.id===record.projectId?'selected':''}>${esc(p.name)}</option>`).join('')}</select></label><label>所属个案<select name="caseId"></select></label><p class="hint">个案用于整理同一位受访者的多次访谈。未分配个案的文稿也可以直接使用。</p><label><input type="checkbox" name="adopt">同时采用目标项目的最新转写约定</label><p class="hint">默认保留正文、音频、笔记和当前约定。选择“独立转写”即可移出项目。</p>`,'保存归属',{setup:()=>{
  const projectField=$('[name=project]'),caseField=$('[name=caseId]');const update=()=>{const p=projects.find(p=>p.id===projectField.value);caseField.innerHTML='<option value="">未分配个案</option>'+(p?.cases||[]).map(c=>`<option value="${esc(c.id)}" ${p.id===record.projectId&&c.id===record.caseId?'selected':''}>${esc(c.code?c.code+' · '+c.name:c.name)}</option>`).join('');caseField.disabled=!p;};projectField.onchange=update;update();
 },commit:async v=>{
  const target=projects.find(p=>p.id===v.project)||null;
  if(v.project&&!target)throw Error('目标项目不存在');
  await updateLibraryRecord(record,current,target?'project.attach':'project.detach',next=>{moveToProject(next,target,{adopt:v.adopt});assignCase(next,target,v.caseId||null);});
 }});
 if(!v)return;
 if(current)$('#filename').textContent=doc.name;
 await renderRecent();notify(action==='rename'?'转写名称已更新。':v.project?'转写已归入项目。':'转写已移至独立转写。');
 });}
async function updateLibraryRecord(record,current,action,mutate){
 if(current){if(action==='metadata.rename')remember();mutate(doc);changed(action);await save();if(action==='interview.edit')for(const state of [...undo,...redo])state.interview=structuredClone(doc.interview);if(action==='project.attach'||action==='project.detach'){for(const state of [...undo,...redo]){state.projectId=doc.projectId;state.caseId=doc.caseId;state.convention=structuredClone(doc.convention);}}return;}
 const next=structuredClone(record),before=auditState(next);mutate(next);appendAudit(next,before,action);next.updatedAt=Date.now();await api.save(next);
}
async function importProjectTranscripts(projectId,caseId=null){
 return documentAction(async()=>{
  await save();const project=research.getProjects().find(p=>p.id===projectId);if(!project)throw Error('项目不存在');
  const inputs=await api.openTexts();if(!inputs)return;
  const failures=[];let imported=0,lastId=null;
  for(const result of inputs){
   try{
    if(result.error)throw Error(result.error);
    const input=result.input;
    // Existing work keeps its identity, content and adopted rules when organized.
    const record=input.existing||await readText(input);if(!record)continue;
    if(input.existing?.sourceChanged)throw Error('源文件已有变化，请通过“导入转写文件”选择恢复已有稿或导入副本。');
    await updateLibraryRecord(record,record.id===doc?.id,'project.attach',next=>{moveToProject(next,project,{adopt:!input.existing});if(caseId)assignCase(next,project,caseId);});
    imported++;lastId=record.id;
   }catch(error){failures.push({name:result.name,message:error.message});}
  }
  library.reveal(projectId);await renderRecent();if(lastId)await switchDocument(()=>api.load(lastId));
  if(failures.length)await modal('导入结果',`<p>已将 ${imported} 份转写加入“${esc(project.name)}”。</p><div class="import-failures">${failures.map(f=>`<p><strong>${esc(f.name)}</strong><br>${esc(f.message)}</p>`).join('')}</div><p class="hint">成功的转写已经保存。可再次导入失败的文件，已有记录会继续保留。</p>`,'关闭',{wide:true});
  else notify(`已将 ${imported} 份转写加入“${project.name}”。`);
 });
}
async function removeRecord(id){
 if(!api.remove){notify('删除操作需要新版桌面进程，请先保存并关闭开发版，再运行 npm start。');return;}
 const list=await api.list(),record=list.find(r=>r.id===id);if(!record)return;
 const current=doc?.id===id;
 if(current){audio.pause();await save();}
 const token=await api.remove(id);
 if(current){captureSide();sideDocument=null;editPaused=false;followSuspended=false;$('#playerOptionsPane').hidden=true;$('#playerOptions').setAttribute('aria-expanded','false');clearTimeout(timer);clearTimeout(maxTimer);maxTimer=null;doc=null;auditBaseline=null;research.updateBadge();activeIssue=null;refreshReviewHighlights();dirty=false;undo=[];redo=[];active=null;selection=null;loop=null;peaks=null;++audioGeneration;audio.removeAttribute('src');audio.load();$('#paragraphs').innerHTML='';$('#empty').hidden=false;$('#workflow').hidden=true;$('#filename').textContent='新建或导入转写';updateProjectPath();syncSavedStatus();$('#audioName').textContent='未导入音频';$('#audioOpen').textContent='导入音频';$('#audioOpen').classList.add('primary');$('#progress').textContent='从导入文本或音频开始';$('.shell').classList.remove('hide-library');renderSide();drawWave();updateEnabled();}
 await renderRecent();notify(`已删除“${record.name}”的校对记录，原文本与音频保留。`,{persistent:true});
 const restore=document.createElement('button');restore.id='undoDelete';restore.textContent='撤销删除';$('#notice').append(' ',restore);
 restore.onclick=async()=>{try{await api.restore(token);await renderRecent();$('.shell').classList.remove('hide-library');syncPanels();notify('已恢复转写，可从侧栏继续。',{force:true});}catch(e){fail(e);}};
}
function updateEnabled(){
 syncFocusMode();
 readingControls.sync();syncPlaybackSteps();
 quickMemos.sync();
 memoBarrage.sync();
 syncSaveCopy();
 $('.shell').classList.toggle('plain-transcript',settings?.paragraphCards===false);$('.shell').classList.toggle('is-empty',!doc);$('#documentContent').hidden=!doc;syncPanels();
 for(const id of ['saveNow','export','viewMemos','addNote','stamp','markThrough','nextUnreviewed','nextPending','smaller','larger','sideToggle','findOpen','addIssue','addAnnotation','convention','compareOriginal','speakerLabels','languageOpen','revisionToggle','rememberPosition','returnPosition','readingOptions','readingPlain','readingCards','toolbarMore','cleanupOpen','verifyBlock','deliveryCheck','shareCopy'])$("#"+id).disabled=!doc;
 const ready=Boolean(doc?.audio&&!doc.audio.missing&&audio.src&&Number.isFinite(audio.duration)&&!audio.error);
 for(const id of ['play','back15','back','forward','forward15','resume','compactResume','setLoop'])$('#'+id).disabled=!ready;
 $('#stamp').disabled=!doc;$('#undo').disabled=!doc||!undo.length;$('#redo').disabled=!doc||!redo.length;$$('[data-speed]').forEach(b=>b.disabled=!doc);$('#moreSpeed').disabled=!doc;$('#pauseEdit').disabled=!doc;$('#rewind').disabled=!doc;updateClock();updatePlayerState();$('#clock').title=ready?'当前播放时间':doc?.audio&&!doc.audio.missing?'正在加载音频…':'请先导入音频';if(doc)syncDocumentToolbar();
}
async function switchDocument(loader){documentMenus.close();listening.stop();if(composing||summaries.isComposing()||memos.isComposing()||quickMemos.isComposing())throw Error('请先完成当前中文输入');if(doc){doc.cursor={blockId:active,scroll:$('#documentScroll').scrollTop};dirty=true;}audio.pause();await save();const next=await loader();if(!next)return;validateDocument(next);captureSide();selectionToolbar.hide();memos.stopPlaybackSession();sideDocument=null;doc=next;newTranscriptProjectId=null;newTranscriptCaseId=null;$('#newTranscript').hidden=true;$('.shell').classList.remove('is-new');library.reveal(doc.projectId,doc.caseId);auditBaseline=auditState(doc);repairReferences(doc);research.updateBadge();findState=structuredClone(interfaceStates.get(doc.id)?.find||{query:'',scope:'all',blockId:null,range:null,index:0});highlightedNote=null;returnToPending=false;activeIssue=interfaceStates.get(doc.id)?.activeIssue||null;reviewFilter=interfaceStates.get(doc.id)?.reviewFilter||'pending';reviewOptions={category:'',position:'',audio:'',sort:'document',query:'',autoNext:false,later:false,...interfaceStates.get(doc.id)?.reviewOptions};tab=interfaceStates.get(doc.id)?.tab||'notes';toolTask=interfaceStates.get(doc.id)?.toolTask||'find';followSuspended=false;$('#playerOptionsPane').hidden=true;$('#playerOptions').setAttribute('aria-expanded','false');$('#loopStart').value='';$('#loopEnd').value='';clearLoopError();doc.preferences={...defaultPreferences,...doc.preferences};undo=[];redo=[];hits=[];selection=null;active=doc.cursor?.blockId||doc.blocks[0]?.id;loop=null;peaks=null;editPaused=false;$('#empty').hidden=true;if(settings.focusMode===true||window.matchMedia('(max-width:1050px)').matches||settings.libraryVisible===false)$('.shell').classList.add('hide-library');else $('.shell').classList.remove('hide-library');$('#filename').textContent=doc.name;syncSavedStatus();$('#followTime').checked=!!doc.preferences.follow;$('#pauseEdit').checked=doc.preferences.pauseOnEdit;$('#rewind').value=doc.preferences.rewind;updateSpeedButtons();renderBlocks();renderSide();await attachAudio();await renderRecent();notify(doc.recovered?'已从上一份有效记录恢复，请检查后保存。':doc.sourceChanged?'原文件在外部发生了变化。当前恢复的是已保存的校对稿；重新打开源文件可选择重新导入。':doc.sourceMissing?'原文本文件未找到，已恢复保存的校对稿。':'',{persistent:!!(doc.recovered||doc.sourceChanged||doc.sourceMissing)});const savedScroll=doc.cursor?.scroll||0;$('#documentScroll').scrollTop=savedScroll;}
async function readText(input){
 let text;
 if(input.ext==='docx'){const result=await mammoth.extractRawText({arrayBuffer:new Uint8Array(input.bytes).buffer});text=result.value;}
 else{
  const bytes=new Uint8Array(input.bytes);
  const encoding=bytes[0]===0xff&&bytes[1]===0xfe?'utf-16le':bytes[0]===0xfe&&bytes[1]===0xff?'utf-16be':'utf-8';
  try{text=decodeText(bytes,encoding);}catch{
   const v=await modal('选择文本编码',`<p>“${esc(input.name)}”无法按 UTF-8 正确读取。请选择编码，确认预览文字后导入。</p><label>文本编码<select name="encoding" autofocus><option value="gb18030">简体中文（GBK / GB18030）</option><option value="utf-16le">UTF-16 LE</option><option value="utf-16be">UTF-16 BE</option><option value="utf-8">UTF-8</option></select></label><pre id="encodingPreview" class="import-preview" aria-label="文字预览"></pre><p id="encodingError" class="field-error" role="status"></p>`,'使用此编码导入',{
    validate:v=>{try{decodeText(bytes,v.encoding);return null;}catch{return {field:'encoding',message:'此编码无法完整读取文件，请选择其他编码。'};}},
    setup:()=>{const update=()=>{try{$('#encodingPreview').textContent=decodeText(bytes,$('[name=encoding]').value).slice(0,4000);$('#encodingError').textContent='';$('#modalOK').disabled=false;}catch{$('#encodingPreview').textContent='';$('#encodingError').textContent='此编码无法完整读取文件。';$('#modalOK').disabled=true;}};$('[name=encoding]').onchange=update;update();}
   });
   if(!v)return null;text=decodeText(bytes,v.encoding);
  }
 }
 const d=createDoc(input.name,text,input.ext);
 if(['srt','vtt'].includes(input.ext)&&settings?.paragraphCards!==false){
  const parsed=parseSubtitles(text,input.ext);d.blocks=parsed.blocks;d.originalBlocks=structuredClone(parsed.blocks);d.speakers=[...new Set(parsed.blocks.map(b=>b.speaker).filter(Boolean))];
  if(!parsed.total)throw Error('文件中没有找到字幕内容');
  if(parsed.issues.length){
   const v=await modal('检查字幕导入',`<p>共 ${parsed.total} 条字幕：${parsed.total-parsed.issues.length} 条时间有效，${parsed.issues.length} 条需要检查。</p><div class="import-issues">${parsed.issues.map(issue=>`<p><strong>第 ${issue.index} 条 · ${esc(issue.reason)}</strong><br>${esc(issue.text)}</p>`).join('')}</div><label>异常字幕<select name="action"><option value="keep">保留为无时间正文，并标记待核实</option><option value="skip">跳过异常字幕</option></select></label><p class="hint">完整导入原文会保留，可在修改记录面板查看。</p>`,'导入字幕');
   if(!v)return null;
   if(v.action==='skip'){const bad=new Set(parsed.issues.map(i=>i.blockId));d.blocks=d.blocks.filter(b=>!bad.has(b.id));if(!d.blocks.length)d.blocks=newDocument('','').blocks;}
  }
 }
 d.source=input.source;return d;
}
function openText(provided=null){return documentAction(async()=>{await save();const input=provided||await api.openText();return input?openTextDocument(input):false;});}
async function openTextDocument(input,{completeAudioDocument=true}={}){
 await save();
 if(input.existing){
  if(input.existing.sourceChanged){
   const v=await modal('原文件已更新','<p>恢复已保存的校对稿，或把更新后的源文件导入为新副本。旧稿都会保留。</p><select name="action"><option value="resume">继续已有校对稿</option><option value="fresh">重新导入为副本</option></select>','打开');
   if(!v)return false;
   if(v.action==='fresh'){const d=await readText(input.existing.incoming);if(!d)return false;d.name+='（更新副本）';return showImportedText(d,{completeAudioDocument});}
  }
  return showImportedText(input.existing,{completeAudioDocument,resumeExisting:true});
 }
 const incoming=await readText(input);return incoming?showImportedText(incoming,{completeAudioDocument}):false;
}
async function showImportedText(incoming,{completeAudioDocument=true,resumeExisting=false}={}){
 let completedDraft=null;
 await switchDocument(async()=>{
  // An audio-first record is the same work in progress when its transcript arrives.
  // Keep its identity, listening notes and playback preferences; never replace edited text.
  if(completeAudioDocument&&doc?.audio&&!doc.source&&!doc.originalBlocks.length&&doc.blocks.every(b=>!b.text.trim())){
   const oldIds=new Set(doc.blocks.map(b=>b.id));
   const notes=doc.notes.map(n=>oldIds.has(n.blockId)?{...n,blockId:incoming.blocks[0].id}:n);
   if(resumeExisting){
    // Resume the source's saved edits and move the audio draft into that record.
    // Only retire the temporary record after the combined record is saved.
    completedDraft=doc.id;
    const noteIds=new Set(incoming.notes.map(n=>n.id));
    return {...incoming,audio:doc.audio,playback:{...doc.playback},
     notes:[...incoming.notes,...notes.map(n=>noteIds.has(n.id)?{...n,id:uid()}:n)],
     speakers:[...new Set([...incoming.speakers,...doc.speakers])],fileTerms:[...incoming.fileTerms,...doc.fileTerms],
     audit:[...incoming.audit,...doc.audit.filter(a=>!incoming.audit.some(b=>b.id===a.id))],snapshots:[...incoming.snapshots,...doc.snapshots].sort((a,b)=>b.at-a.at).slice(0,20)};
   }
   return {...doc,name:incoming.name,source:incoming.source,blocks:incoming.blocks,originalBlocks:incoming.originalBlocks,originalText:incoming.originalText,
    speakers:[...new Set([...doc.speakers,...incoming.speakers])],notes,cursor:null,checkpoint:null};
  }
  return resumeExisting?incoming:applyNewTranscriptProject(incoming);
 });
 if(!resumeExisting||completedDraft){changed();await save();}
 if(completedDraft){await api.remove(completedDraft);await renderRecent();}
 return true;
}
function speakerOptions(s){return `<option value="">清除本段说话人</option>`+doc.speakers.map(x=>`<option value="${esc(x)}" ${x===s?'selected':''}>${esc(x)}</option>`).join('')+'<option data-manage>添加／管理说话人…</option>';}
function setPlainSelection(start,end=start){
 const ed=$('#plainEditor');if(!ed)return;ed.focus({preventScroll:true});
 const point=offset=>{const walker=document.createTreeWalker(ed,NodeFilter.SHOW_TEXT);let node,left=Math.max(0,offset);while((node=walker.nextNode())){if(left<=node.length)return [node,left];left-=node.length;}return [ed,ed.childNodes.length];};
 const range=document.createRange();range.setStart(...point(start));range.setEnd(...point(end));getSelection().removeAllRanges();getSelection().addRange(range);
}
function pauseForTranscriptEdit(){if(doc?.preferences.pauseOnEdit&&!audio.paused){editPaused=true;audio.pause();updatePlayerState();}}
function renderPlainEditor(root,saved,scroll){
 root.innerHTML='<div id="plainEditor" class="editor" contenteditable="plaintext-only" role="textbox" aria-multiline="true" aria-label="全文正文" spellcheck="false"></div>';
 ensurePlainSource(doc);const ed=$('#plainEditor');ed.textContent=plainText(doc.blocks);let historyAt=0;
 function beforeEdit(){if(Date.now()-historyAt>700){remember();historyAt=Date.now();}pauseForTranscriptEdit();}
 function syncText(){
  const s=getSelection(),range=s.rangeCount?s.getRangeAt(0):null,before=range?.cloneRange();let caret=null;
  if(before&&ed.contains(range.startContainer)){before.selectNodeContents(ed);before.setEnd(range.startContainer,range.startOffset);caret=before.toString().length;}
  const text=ed.innerText.replace(/\r/g,'');editPlainText(doc,text);
  if(ed.textContent!==text||ed.children.length){ed.textContent=text;if(caret!==null)setPlainSelection(caret);}
  const pos=plainPosition(doc.blocks,caret??0);setActive(pos.blockId);selection=getSelectionRange();hits=[];$('#scanResults')?.replaceChildren();changed();refreshFind();followPlayback(false);if(['history','pending','notes','annotations'].includes(tab))renderSide();
 }
 function insertText(text){
  const sel=getSelection();if(!sel.rangeCount||!ed.contains(sel.getRangeAt(0).commonAncestorContainer))return;
  beforeEdit();const range=sel.getRangeAt(0);range.deleteContents();const node=document.createTextNode(text);range.insertNode(node);range.setStartAfter(node);range.collapse(true);sel.removeAllRanges();sel.addRange(range);syncText();
 }
 ed.addEventListener('beforeinput',e=>{if(!composing&&!e.isComposing&&e.inputType==='insertText'&&e.data!==null){e.preventDefault();insertText(e.data);}else if(!composing&&['insertParagraph','insertLineBreak'].includes(e.inputType)){e.preventDefault();insertText('\n');}else beforeEdit();});
 ed.addEventListener('input',()=>{if(!composing)syncText();});
 ed.addEventListener('compositionstart',()=>composing=true);
 ed.addEventListener('compositionend',()=>{composing=false;syncText();});
 ed.addEventListener('keydown',e=>{if(!composing&&!e.isComposing&&e.keyCode!==229&&e.key==='Enter'&&!e.ctrlKey&&!e.metaKey&&!e.altKey){e.preventDefault();insertText('\n');}});
 ed.addEventListener('paste',e=>{if(composing)return;e.preventDefault();insertText(e.clipboardData.getData('text/plain').replace(/\r\n?/g,'\n'));});
 updateProgress();followPlayback(false);refreshFind();refreshReviewHighlights();if(saved)restoreEditorSelection(saved);$('#documentScroll').scrollTop=scroll;
}
function renderBlocks(){if(composing)return;revisions.sync();if(!doc.blocks.some(b=>b.id===active))active=doc.blocks[0]?.id;const saved=document.activeElement?.closest('.editor')?getSelectionRange():null;const scroll=$('#documentScroll').scrollTop;const root=$('#paragraphs');root.style.setProperty('--editor-font',doc.preferences.font+'px');if(settings?.paragraphCards===false){renderPlainEditor(root,saved,scroll);return;}root.innerHTML=doc.blocks.map((b,i)=>`<article class="paragraph ${b.id===active?'active':''}" data-id="${esc(b.id)}" data-status="${b.status}"><div class="paragraph-meta"><span>${String(i+1).padStart(2,'0')}</span><select aria-label="第 ${i+1} 段说话人" class="speaker" ${b.speaker?'':'hidden'}>${speakerOptions(b.speaker)}</select>${b.start===null?'':`<button class="time" title="跳转音频">${timeLabel(b.start)}</button>`}<span class="listening-label" hidden>当前回听</span><select class="state" aria-label="第 ${i+1} 段校对状态">${Object.entries(statusNames).map(([v,s])=>`<option value="${v}" ${v===b.status?'selected':''}>${s}</option>`).join('')}</select><span class="grow"></span><button class="note-add" title="为这段添加笔记">＋ 笔记</button><details class="paragraph-more"><summary title="段落操作" aria-label="段落操作">⋯</summary><div><button class="speaker-assign">设置说话人…</button><button class="issue-add">标记所选文字的问题…</button><button class="edit-time">${b.start===null?'添加音频时间…':'编辑音频时间…'}</button><button class="split">在光标处拆分</button><button class="merge" ${i===doc.blocks.length-1?'disabled':''}>合并下一段</button></div></details></div><div class="editor" contenteditable="plaintext-only" role="textbox" aria-multiline="true" aria-label="第 ${i+1} 段正文" spellcheck="false">${esc(b.text)}</div></article>`).join('');
 const blockIndex=new Map(doc.blocks.map(b=>[b.id,b]));for(const el of $$('.paragraph')){const id=el.dataset.id,b=blockIndex.get(id),ed=el.querySelector('.editor');el.addEventListener('focusin',()=>setActive(id));ed.addEventListener('compositionstart',()=>composing=true);ed.addEventListener('compositionend',()=>{composing=false;syncText();});let historyAt=0;ed.addEventListener('beforeinput',()=>{if(Date.now()-historyAt>700){remember();historyAt=Date.now();}pauseForTranscriptEdit();});function syncText(){editBlock(b,ed.innerText.replace(/\r/g,''));updateBlockMetadata(id);hits=[];$('#scanResults')?.replaceChildren();changed('edit',[b.id]);refreshFind();if(['history','pending','notes','annotations'].includes(tab))renderSide();}ed.addEventListener('input',()=>{if(!composing)syncText();});ed.addEventListener('keydown',e=>editorKeydown(e,id));el.querySelector('.speaker').onchange=e=>{if(e.target.selectedOptions[0]?.hasAttribute('data-manage')){e.target.value=b.speaker;manageSpeakers(id).catch(fail);return;}remember();b.speaker=e.target.value;changed();updateBlockMetadata(id);};el.querySelector('.state').onchange=e=>{remember();b.status=e.target.value;updateBlockMetadata(id);changed();if(tab==='pending')renderSide();};el.querySelector('.time')?.addEventListener('click',()=>seekTo(b.start));el.querySelector('.time')?.addEventListener('contextmenu',e=>{e.preventDefault();editTimestamp(id).catch(fail);});el.querySelector('.speaker-assign').onclick=()=>assignSpeaker(id).catch(fail);el.querySelector('.issue-add').onclick=()=>addIssue(id).catch(fail);el.querySelector('.edit-time').onclick=()=>editTimestamp(id).catch(fail);el.querySelector('.split').onclick=()=>splitBlock(id);el.querySelector('.merge').onclick=()=>mergeBlock(id);el.querySelector('.note-add').onclick=()=>addNote(id).catch(fail);}
 updateProgress();followPlayback(false);refreshFind();refreshReviewHighlights();if(saved)restoreEditorSelection(saved);$('#documentScroll').scrollTop=scroll;}
function setActive(id){const previous=active;active=id;$$('.paragraph').forEach(e=>e.classList.toggle('active',e.dataset.id===id));if(doc){doc.cursor={blockId:id,scroll:$('#documentScroll').scrollTop};}if(previous!==id&&tab==='history'&&!$('.shell').classList.contains('hide-side'))renderSide();}
function jumpBlock(id){if(revisions.isEnabled())revisions.close();if($('#plainEditor')){setActive(id);const r=editorRange(id,0,doc.blocks.find(b=>b.id===id)?.text.length||0)?.getBoundingClientRect(),view=$('#documentScroll').getBoundingClientRect();if(r)$('#documentScroll').scrollTop+=r.top-view.top-view.height/3;return;}const el=$$('.paragraph').find(e=>e.dataset.id===id);if(el){setActive(id);el.scrollIntoView({block:'center',behavior:'instant'});}}
function getSelectionRange(){const s=window.getSelection();if(!s?.rangeCount)return null;const r=s.getRangeAt(0);const start=r.startContainer.nodeType===1?r.startContainer:r.startContainer.parentElement;const ed=start.closest?.('.editor');if(!ed||!ed.contains(r.endContainer))return null;const before=r.cloneRange();before.selectNodeContents(ed);before.setEnd(r.startContainer,r.startOffset);if(ed.id==='plainEditor'){const offset=before.toString().length,end=offset+r.toString().length,pos=plainPosition(doc.blocks,offset),tail=plainPosition(doc.blocks,end);return {blockId:pos.blockId,start:pos.offset,end:pos.offset+r.toString().length,text:r.toString(),plainEnd:end,crossBlock:pos.blockId!==tail.blockId};}return {blockId:ed.closest('.paragraph').dataset.id,start:before.toString().length,end:before.toString().length+r.toString().length,text:r.toString()};}
function editableTime(time){const ms=Math.round(time*1000);return timeLabel(Math.floor(ms/1000))+(ms%1000?'.'+String(ms%1000).padStart(3,'0'):'');}
function stampCurrent(id){
 requireDoc();if(composing)return;if(!audio.src||!Number.isFinite(audio.duration))throw Error('请先关联可播放的音频');
 const b=doc.blocks.find(b=>b.id===id);if(!b)return;remember();b.start=audio.currentTime;if(b.end!==null&&b.end<=b.start)b.end=null;
 changed();updateBlockMetadata(id);followPlayback(false);restoreEditorSelection(selection);
}
async function editTimestamp(id){
 requireDoc();if(composing)return;const b=doc.blocks.find(b=>b.id===id);if(!b)return;const savedSelection=getSelectionRange()||selection;
 const ready=audio.src&&Number.isFinite(audio.duration);
 const v=await modal('编辑段落时间',`<p class="hint">时间用于定位这一段。支持 HH:MM:SS、MM:SS 和毫秒；留空可移除标记。</p><label>起始时间<input name="start" value="${b.start===null?'':editableTime(b.start)}" placeholder="00:00:00" autofocus></label><label>结束时间（可选）<input name="end" value="${b.end===null?'':editableTime(b.end)}" placeholder="留空则不限定结束时间"></label><div class="row time-actions"><button type="button" id="timestampCurrent" ${ready?'':'disabled'}>设为当前播放时间</button><button type="button" id="timestampClear">移除时间标记</button></div>`,'保存时间',{
  validate:v=>{const start=v.start.trim()?parseTime(v.start):null,end=v.end.trim()?parseTime(v.end):null;if(v.start.trim()&&start===null)return {field:'start',message:'请输入有效的起始时间，例如 01:18 或 00:01:18.500。'};if(v.end.trim()&&(end===null||start===null||end<=start))return {field:'end',message:'结束时间需晚于起始时间。'};return null;},
  setup:()=>{$('#timestampCurrent').onclick=()=>{$('[name=start]').value=editableTime(audio.currentTime);if(parseTime($('[name=end]').value)<=audio.currentTime)$('[name=end]').value='';};$('#timestampClear').onclick=()=>{$('[name=start]').value='';$('[name=end]').value='';};}
 });
 if(!v){restoreEditorSelection(savedSelection);return;}remember();b.start=v.start.trim()?parseTime(v.start):null;b.end=v.end.trim()?parseTime(v.end):null;changed();updateBlockMetadata(id);followPlayback(false);restoreEditorSelection(savedSelection);
}
document.addEventListener('selectionchange',()=>{const s=getSelectionRange();if(s&&(s.text||document.activeElement?.closest('.editor'))){selection=s;if($('#plainEditor')&&document.activeElement===$('#plainEditor')&&!composing)setActive(s.blockId);}});
document.addEventListener('pointerdown',()=>{const s=getSelectionRange();if(s)selection=s;},true);
function splitBlock(id){
 if(composing)return;
 const stampTime=audio.src&&Number.isFinite(audio.duration)&&(!audio.paused||doc.preferences.autoStamp)?audio.currentTime:null;
 const b=doc.blocks.find(b=>b.id===id),s=getSelectionRange()||selection,source=b.text;
 const at=s?.blockId===id?s.start:b.text.length,end=s?.blockId===id?s.end:at;
 reconcileAnnotations(doc);remember();const previousStatus=b.status;
 let sourceOffset=0,editedOffset=0;
 for(const part of diffChars(b.original,b.text)){if(part.removed){sourceOffset+=part.value.length;continue;}if(editedOffset+part.value.length>=at){if(!part.added)sourceOffset+=at-editedOffset;break;}editedOffset+=part.value.length;if(!part.added)sourceOffset+=part.value.length;}
 const headOriginal=b.original.slice(0,sourceOffset),tailOriginal=b.original.slice(sourceOffset);
 editBlock(b,source.slice(0,at));b.original=headOriginal;
 const speaker=doc.preferences.alternate&&doc.speakers.length===2?doc.speakers.find(x=>x!==b.speaker):b.speaker;
 const n={id:uid(),text:source.slice(end),original:tailOriginal,start:stampTime,end:null,speaker:speaker||'',status:previousStatus==='verified'?'pending':'unreviewed'};
 if(typeof b.plainPrefix==='string'){n.plainPrefix='\n'+[n.speaker,n.start===null?'':timeLabel(n.start)].filter(Boolean).join('  ')+(n.speaker||n.start!==null?'\n':'');n.plainSuffix=b.plainSuffix??'';b.plainSuffix='';}
 splitAnnotationAnchors(doc,b.id,n.id,at,end,source);
 b.end=null;doc.blocks.splice(doc.blocks.indexOf(b)+1,0,n);if(doc.checkpoint===b.id)doc.checkpoint=n.id;
 active=n.id;selection=null;hits=[];changed();renderBlocks();renderSide();jumpBlock(n.id);focusEditor(n.id,0);
}
function mergeBlock(id){
 if(composing)return;
 const saved=getSelectionRange()||selection,i=doc.blocks.findIndex(b=>b.id===id),a=doc.blocks[i],b=doc.blocks[i+1];if(!b)return;
 reconcileAnnotations(doc);remember();const offset=a.text.length+1,pending=a.status==='pending'||b.status==='pending',verified=a.status==='verified'||b.status==='verified';
 editBlock(a,a.text+'\n'+b.text);a.original=a.original+'\n'+b.original;a.status=pending||verified?'pending':'unreviewed';a.end=null;if(b.plainSuffix!==undefined)a.plainSuffix=b.plainSuffix;
 mergeAnnotationAnchors(doc,a.id,b.id,offset,a.text);doc.blocks.splice(i+1,1);repairReferences(doc,{[b.id]:a.id});active=a.id;hits=[];changed();renderBlocks();renderSide();
 if(saved?.blockId===a.id)restoreEditorSelection(saved);else focusEditor(a.id,offset-1);
}
// One Backspace joins paragraphs; held keys stop at each paragraph boundary.
function editorKeydown(e,id){
 if(e.isComposing||composing||e.keyCode===229)return;
 if(e.key==='Enter'&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey&&!e.altKey){e.preventDefault();if(!e.repeat)splitBlock(id);return;}
 const s=getSelectionRange();
 if(e.key!=='Backspace'||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey||!s||s.blockId!==id||s.start!==0||s.end!==0){return;}
 if(doc.blocks.findIndex(b=>b.id===id)<1)return;
 e.preventDefault();if(e.repeat)return;
 joinPrevious(id);
}
function focusEditor(id,offset){
 if($('#plainEditor')){const row=plainLayout(doc.blocks).find(r=>r.block.id===id);if(row)setPlainSelection(row.start+offset);return;}
 const ed=$$('.paragraph').find(e=>e.dataset.id===id)?.querySelector('.editor');if(!ed)return;
 ed.focus({preventScroll:true});const walker=document.createTreeWalker(ed,NodeFilter.SHOW_TEXT);let node,left=offset;
 while((node=walker.nextNode())){if(left<=node.length)break;left-=node.length;}
 const range=document.createRange();if(node)range.setStart(node,left);else{range.selectNodeContents(ed);range.collapse(false);}range.collapse(true);const sel=window.getSelection();sel.removeAllRanges();sel.addRange(range);
}
function joinPrevious(id){
 const i=doc.blocks.findIndex(b=>b.id===id);if(i<1)return;reconcileAnnotations(doc);remember();const a=doc.blocks[i-1],b=doc.blocks[i],offset=a.text.length;
 editBlock(a,a.text+b.text);a.original+=b.original;a.status=a.status==='unreviewed'&&b.status==='unreviewed'?'unreviewed':'pending';a.end=null;if(b.plainSuffix!==undefined)a.plainSuffix=b.plainSuffix;
 mergeAnnotationAnchors(doc,a.id,b.id,offset,a.text);
 if(doc.checkpoint===b.id)doc.checkpoint=a.id;
 doc.blocks.splice(i,1);active=a.id;selection=null;hits=[];changed();renderBlocks();renderSide();jumpBlock(a.id);focusEditor(a.id,offset);
}
function followPlayback(scroll=true){if(revisions.isEnabled())return;
 const id=doc&&audio.src?blockAtTime(doc.blocks,audio.currentTime)?.id:null;
 $('.shell').classList.toggle('following-time',!!doc?.preferences.follow);
 if($('#plainEditor')){CSS.highlights?.delete('playing-text');const b=doc?.blocks.find(b=>b.id===id),range=b&&editorRange(id,0,b.text.length);if(range&&doc.preferences.follow&&CSS.highlights)CSS.highlights.set('playing-text',new Highlight(range));if(scroll&&range&&doc.preferences.follow&&!followSuspended&&!composing&&!$('#modal').open&&!document.activeElement?.closest('.editor,#memoComposer')){const r=range.getBoundingClientRect(),container=$('#documentScroll'),view=container.getBoundingClientRect();if(r.top<view.top+12||r.top>view.bottom-60)container.scrollTop+=r.top-view.top-24;}return;}
 CSS.highlights?.delete('playing-text');
 for(const el of $$('.paragraph')){
  const playing=el.dataset.id===id,current=playing&&!!doc?.preferences.follow;
  el.classList.toggle('playing',playing);el.querySelector('.listening-label').hidden=!current;
  if(current)el.setAttribute('aria-current','true');else el.removeAttribute('aria-current');
 }
 if(!scroll||document.activeElement?.closest('#memoComposer')||followSuspended||!id||!doc.preferences.follow||composing||$('#modal').open||document.activeElement?.closest('.editor'))return;
 const el=$$('.paragraph').find(e=>e.dataset.id===id),container=$('#documentScroll');if(!el)return;
 const r=el.getBoundingClientRect(),view=container.getBoundingClientRect();
 if(r.top<view.top+12||r.top>view.bottom-60)container.scrollTop+=r.top-view.top-24;
}
$('#followTime').onchange=e=>{if(!doc)return;doc.preferences.follow=e.target.checked;followSuspended=false;changed();followPlayback();};
async function addNote(id=active){requireDoc();memos.open(id);}
function updateMemoBadges(){
 const notes=doc?.notes.filter(isMemo)||[],counts=new Map();for(const n of notes)counts.set(n.blockId,(counts.get(n.blockId)||0)+1);
 $('#viewMemos').textContent='⌄';$('#viewMemos').title='查看全部研究笔记 · '+notes.length+' 条';$('#viewMemos').setAttribute('aria-label','查看全部研究笔记，'+notes.length+' 条');$('#viewMemos').disabled=!doc;
 for(const el of $$('.paragraph')){const id=el.dataset.id,count=counts.get(id)||0,button=el.querySelector('.note-add');if(button){button.textContent=count?'笔记 '+count:'＋ 笔记';button.classList.toggle('has-memos',count>0);}}
}
function selectedReviewRange(id=active){
 const range=getSelectionRange()||selection,block=doc?.blocks.find(b=>b.id===(range?.blockId||id));
 if(range?.text&&range.blockId===id&&block?.text.slice(range.start,range.end)===range.text)return {...range};
 return null;
}
function refreshReviewHighlights(){
 CSS.highlights?.delete('review-issues');CSS.highlights?.delete('review-current');
 if(!doc||!CSS.highlights)return;
 const ranges=[],current=[];
 for(const n of doc.notes){
  if(!isReview(n)||n.status==='resolved'||n.needsReview||!n.anchor)continue;
  const range=editorRange(n.blockId,n.anchor.start,n.anchor.end);if(range){ranges.push(range);if(n.id===activeIssue)current.push(range);}
 }
 CSS.highlights.set('review-issues',new Highlight(...ranges));CSS.highlights.set('review-current',new Highlight(...current));
 const byBlock=new Map();for(const n of doc.notes.filter(isAnnotation)){if(!byBlock.has(n.blockId))byBlock.set(n.blockId,[]);byBlock.get(n.blockId).push(n);}
 for(const el of $$('.paragraph')){
  let markers=el.querySelector('.annotation-markers');const notes=byBlock.get(el.dataset.id)||[];
  if(!notes.length){markers?.remove();continue;}if(!markers){markers=document.createElement('div');markers.className='annotation-markers';el.append(markers);}
  markers.replaceChildren(...notes.map(n=>{const button=document.createElement('button');button.type='button';button.textContent=(n.needsReview?'位置待复核 · ':'')+(n.value||n.quote||'音频标注')+(n.status==='retained'?' · 保留不确定':n.status==='resolved'?' · 已解决':'');button.title='查看转写标注';button.onclick=()=>research.showAnnotation(n.id).catch(fail);return button;}));
 }
}
const candidateList=value=>value.split('\n').map(s=>s.trim()).filter(Boolean);
function issueTimeError(v){
 const start=v.start.trim()?parseTime(v.start):null,end=v.end.trim()?parseTime(v.end):null;
 if(!v.start.trim()&&!v.end.trim())return null;
 if(start===null)return {field:'start',message:'请输入有效起点，或将起止时间同时留空。'};
 if(end===null||end<=start)return {field:'end',message:'终点需晚于起点，例如 00:01:22。'};
 if(audio.src&&Number.isFinite(audio.duration)&&end>audio.duration)return {field:'end',message:'片段终点不能超过音频总时长。'};
 return null;
}
function issueForm(fields){
 const ready=audio.src&&Number.isFinite(audio.duration)&&!audio.error;
 return `<blockquote class="review-quote">${esc(fields.quote)}</blockquote><label>需要核实什么<select name="category" autofocus>${Object.entries(issueCategories).map(([value,label])=>`<option value="${value}" ${fields.category===value?'selected':''}>${label}</option>`).join('')}</select></label><label><input name="inTranscript" type="checkbox" ${fields.inTranscript?'checked':''}>按转写约定呈现在导出正文（听不清、听辨存疑或说话人存疑）</label><label><input name="listenLater" type="checkbox" ${fields.listenLater?'checked':''}>稍后集中回听</label><label>问题说明（可选）<textarea name="text" rows="2" placeholder="哪里需要听清或查证？">${esc(fields.text||'')}</textarea></label><label>候选写法（每行一个，可选）<textarea name="candidates" rows="2">${esc((fields.candidates||[]).join('\n'))}</textarea></label><fieldset class="review-time"><legend>关联音频片段（可选）</legend><div class="review-time-fields"><label>起点<input name="start" value="${fields.time===null?'':editableTime(fields.time)}" placeholder="00:01:18"></label><label>终点<input name="end" value="${fields.endTime===null?'':editableTime(fields.endTime)}" placeholder="00:01:22"></label></div><div class="row"><button type="button" id="issueUsePosition" ${ready?'':'disabled'}>取当前播放位置前后 2 秒</button><button type="button" id="issueClearTime">移除片段</button></div><p class="hint">有循环范围时优先使用该范围；否则按播放位置预填，可自行调整。没有自动音文对齐。</p></fieldset>`;
}
function setupIssueForm(){
 $('#issueUsePosition').onclick=()=>{$('[name=start]').value=editableTime(Math.max(0,audio.currentTime-2));$('[name=end]').value=editableTime(Math.min(audio.duration,audio.currentTime+2));};
 $('#issueClearTime').onclick=()=>{$('[name=start]').value='';$('[name=end]').value='';};
}
async function addIssue(id=active){
 requireDoc();if(composing)return;if(revisions.isEnabled()){notify('请先返回编辑，再选择要标记的文字。');return;}
 const range=selectedReviewRange(id);
 if(!range){notify('请先在正文选中需要核实的几个字，再点“标记问题”。');return;}
 const ready=audio.src&&Number.isFinite(audio.duration)&&!audio.error;
 const fields={quote:range.text,category:'inaudible',time:ready?(loop?.start??Math.max(0,audio.currentTime-2)):null,endTime:ready?(loop?.end??Math.min(audio.duration,audio.currentTime+2)):null};
 const v=await modal('标记问题',issueForm(fields),'保存问题',{validate:issueTimeError,setup:setupIssueForm});if(!v)return;
 remember();const n=createIssue(doc,range,{category:v.category,listenLater:v.listenLater===true,inTranscript:v.inTranscript&&['inaudible','uncertain','speaker'].includes(v.category),text:v.text.trim(),candidates:candidateList(v.candidates),time:v.start.trim()?parseTime(v.start):null,endTime:v.end.trim()?parseTime(v.end):null});
 activeIssue=n.id;reviewFilter='pending';changed();selectTab('pending');refreshReviewHighlights();restoreEditorSelection(range);
}
async function editIssue(n){
 const v=await modal('编辑疑点',issueForm(n),'保存疑点',{validate:issueTimeError,setup:setupIssueForm});if(!v)return;
 remember();Object.assign(n,{category:v.category,listenLater:v.listenLater===true,inTranscript:v.inTranscript&&['inaudible','uncertain','speaker'].includes(v.category),text:v.text.trim(),candidates:candidateList(v.candidates),time:v.start.trim()?parseTime(v.start):null,endTime:v.end.trim()?parseTime(v.end):null});
 reviewDrafts.delete(doc.id+':'+n.id);if(loop?.issueId===n.id)stopIssueAudio(n.id);changed();renderSide();
}
function stopIssueAudio(id){if(listening.activeId()===id)listening.stop();else if(loop?.issueId===id){loop=null;audio.pause();syncLoop();}}
async function listenIssue(n){await listening.listen(n);}
async function openIssue(id,{listen=true,preserveFilters=false}={}){
 const n=doc.notes.find(n=>n.id===id&&isIssue(n));if(!n)return;
 if(listening.activeId()&&listening.activeId()!==id)listening.stop();
 if(loop?.issueId&&loop.issueId!==id)stopIssueAudio(loop.issueId);
 activeIssue=id;reviewOptions.cursor=id;if(!preserveFilters)reviewFilter=n.status==='retained'?'resolved':n.status;selectTab('pending');jumpBlock(n.blockId);refreshReviewHighlights();
 if(n.anchor&&!n.needsReview){restoreEditorSelection({blockId:n.blockId,start:n.anchor.start,end:n.anchor.end});jumpBlock(n.blockId);}
 $('#reviewDetailTitle')?.focus({preventScroll:true});
 const inspector=$('#inspectorBody'),detail=$('.issue-detail');if(detail)inspector.scrollTop+=detail.getBoundingClientRect().top-inspector.getBoundingClientRect().top-8;
 if(listen&&n.time!==null)await listenIssue(n);
}
function annotationWarning(n){return n.needsReview?`<div class="review-warning" role="status"><strong>引用待复核</strong><p>${esc(n.reviewReason)}</p><button type="button" data-reanchor="${esc(n.id)}">关联当前选中文字</button></div>`:'';}
function bindReanchor(){
 $$('[data-reanchor]').forEach(button=>button.onclick=()=>{try{
  const n=doc.notes.find(n=>n.id===button.dataset.reanchor),range=getSelectionRange()||selection;
  const block=doc.blocks.find(b=>b.id===range?.blockId);
  if(!range?.text||!block||block.text.slice(range.start,range.end)!==range.text)throw Error('请先在正文选中要关联的文字，再点此按钮。');
  remember();reanchorAnnotation(doc,n,range);if(n.kind==='memo')n.updatedAt=Date.now();changed();renderSide();notify('已重新关联。请继续复核并记录处理结果。');
 }catch(e){fail(e);}});
}
async function openReviewItem(id){
 const n=doc.notes.find(n=>n.id===id);if(!n)return;reviewOptions.cursor=id;
 if(listening.activeId()&&listening.activeId()!==id)listening.stop();
 if(isIssue(n))return openIssue(id,{listen:false,preserveFilters:true});
 activeIssue=null;const before=n.status;await research.showAnnotation(id);if(reviewOptions.autoNext&&before==='pending'&&['resolved','retained'].includes(n.status)){const remaining=reviewQueue(doc,{status:reviewFilter,...reviewOptions});if(remaining[0])return openReviewItem(remaining[0].id);}renderSide();
}
function renderPending(){
 listening.reconcile();
 const body=$('#inspectorBody'),issues=doc.notes.filter(isIssue),annotations=doc.notes.filter(isAnnotation);
 const waiting=n=>n.status==='pending'||n.needsReview,processed=n=>['resolved','retained'].includes(n.status)&&!n.needsReview;
 const matches=n=>reviewFilter==='all'||(reviewFilter==='pending'?waiting(n):processed(n));
 const queue=reviewQueue(doc,{status:reviewFilter,...reviewOptions}),visibleIssues=queue.filter(isIssue),visibleAnnotations=queue.filter(isAnnotation);
 const chosen=visibleIssues.find(n=>n.id===activeIssue),key=chosen?doc.id+':'+chosen.id:null;
 if(listening.activeId()&&listening.activeId()!==chosen?.id)listening.stop();
 const draft=chosen?(reviewDrafts.get(key)||{candidates:chosen.candidates.join('\n'),resolution:['resolved','retained'].includes(chosen.status)?chosen.resolution:(chosen.proposal||''),explanation:chosen.resolutionNote}):null;
 const showLegacy=!reviewOptions.later&&!reviewOptions.category&&!reviewOptions.position&&!reviewOptions.audio,query=reviewOptions.query.toLocaleLowerCase();const legacy=showLegacy?doc.notes.filter(n=>!isReview(n)&&n.status==='pending'&&n.text.toLocaleLowerCase().includes(query)):[],blocks=showLegacy?doc.blocks.filter(b=>b.status==='pending'&&b.text.toLocaleLowerCase().includes(query)):[];
 const records=[...issues,...annotations],extra=blocks.length+legacy.length;
 body.innerHTML=`<div class="review-create"><button id="newIssue">＋ 标记问题</button><button id="newAnnotation" title="记录听不清、停顿、笑声等">＋ 转写标注</button></div><div class="review-filters" role="group" aria-label="标注核查状态"><button data-review-filter="pending" aria-pressed="${reviewFilter==='pending'}">待核实 ${records.filter(waiting).length+extra}</button><button data-review-filter="all" aria-pressed="${reviewFilter==='all'}">全部 ${records.length+extra}</button><button data-review-filter="resolved" aria-pressed="${reviewFilter==='resolved'}">已处理 ${records.filter(processed).length}</button></div>`+
 `<div class="review-listening-filter"><button id="reviewListenLater" data-review-option aria-pressed="${reviewOptions.later}">稍后回听 <span>${records.filter(n=>n.listenLater&&waiting(n)).length}</span></button><span>仅筛选，不自动播放</span></div><details class="review-advanced" id="reviewAdvanced"><summary>筛选与连续复核 · ${queue.length} 条</summary><div class="research-grid"><label>问题类型<select id="reviewCategory" data-review-option>${Object.entries({'':'全部类型',...issueCategories,description:'转录者描述',nonverbal:'非语言行为'}).map(([k,l])=>`<option value="${k}" ${reviewOptions.category===k?'selected':''}>${l}</option>`).join('')}</select></label><label>位置<select id="reviewPosition" data-review-option><option value="">全部位置</option><option value="stale" ${reviewOptions.position==='stale'?'selected':''}>引用或位置待复核</option></select></label><label>音频<select id="reviewAudio" data-review-option><option value="">全部记录</option><option value="linked" ${reviewOptions.audio==='linked'?'selected':''}>有关联片段</option><option value="missing" ${reviewOptions.audio==='missing'?'selected':''}>无关联片段</option></select></label><label>排序<select id="reviewSort" data-review-option>${[['document','正文顺序'],['time','音频时间'],['created','创建顺序']].map(([k,l])=>`<option value="${k}" ${reviewOptions.sort===k?'selected':''}>${l}</option>`).join('')}</select></label></div><div class="row"><input id="reviewQuery" data-review-option aria-label="查找疑点与标注" value="${esc(reviewOptions.query)}" placeholder="查找引用、说明或候选"><button id="reviewSearch">查找</button></div><label><input id="reviewAutoNext" data-review-option type="checkbox" ${reviewOptions.autoNext?'checked':''}>解决后继续下一项</label></details><div class="review-navigation"><button id="reviewPrevious" ${queue.length?'':'disabled'}>上一项</button><span>${queue.length?Math.max(0,queue.findIndex(n=>n.id===(activeIssue||reviewOptions.cursor))+1)+' / '+queue.length:'没有匹配项'}</span><button id="reviewNext" ${queue.length?'':'disabled'}>下一项</button></div>`+
 (chosen?`<section class="issue-detail" data-review="${esc(chosen.id)}"><div class="review-detail-heading"><h3 id="reviewDetailTitle" tabindex="-1">${issueCategories[chosen.category]}</h3><button id="closeIssue" class="quiet" aria-label="收起疑点详情">收起</button></div><span class="review-state">${chosen.status==='retained'?'已核查 · 保留不确定':chosen.status==='resolved'?'已解决':'待处理'}</span><blockquote class="review-quote">${esc(chosen.quote)}</blockquote>${chosen.originalQuote!==chosen.quote?`<details><summary>最初引用</summary><p>${esc(chosen.originalQuote)}</p></details>`:''}${annotationWarning(chosen)}${chosen.text?`<p class="review-description">${esc(chosen.text)}</p>`:''}${listening.render(chosen)}<label class="review-later-choice"><input id="issueListenLater" data-review-option type="checkbox" ${chosen.listenLater?'checked':''}>稍后集中回听</label>${['inaudible','uncertain','speaker'].includes(chosen.category)?`<label><input id="reviewInTranscript" type="checkbox" ${chosen.inTranscript?'checked':''}>按约定呈现在导出正文</label>`:''}<label>候选写法（每行一个）<textarea id="reviewCandidates" data-review-field rows="2">${esc(draft.candidates)}</textarea></label><label>${chosen.status==='retained'?'核查时保留的文字':'最终写法'}<input id="reviewResolution" data-review-field ${chosen.status!=='pending'?'readonly':''} value="${esc(draft.resolution)}" placeholder="填写后可替换所选原文"></label><label>处理说明<textarea id="reviewExplanation" data-review-field rows="2" placeholder="记录核实依据或保留原文的原因">${esc(draft.explanation)}</textarea></label><p id="reviewError" class="field-error" role="alert" hidden></p><div class="review-actions"><button id="saveIssueDraft">保存记录</button>${chosen.status!=='pending'?'<button id="reopenIssue">重新打开</button>':`<button id="skipIssue">暂时跳过</button><button id="retainIssue" ${chosen.needsReview?'disabled':''}>已核查，保留不确定</button><button id="keepIssue" ${chosen.needsReview?'disabled':''}>保留原文并解决</button><button id="replaceIssue" class="primary" ${chosen.needsReview||!draft.resolution.trim()?'disabled':''}>替换并解决</button>`}</div>${chosen.resolution?`<p class="review-last-result">最近处理：${chosen.decision==='retained'?'保留不确定':chosen.decision==='replaced'?'替换正文':'保留原文'} · ${esc(chosen.resolution)}</p>`:''}<button id="deleteIssue" class="text-link danger">删除疑点</button></section>`:'')+
 `<div class="issue-list" aria-label="文字疑点">${visibleIssues.map(n=>`<button class="issue-row ${n.id===activeIssue?'is-selected':''}" data-review-open="${esc(n.id)}"><span class="issue-row-meta">${issueCategories[n.category]}${n.status==='retained'?' · 保留不确定':''}${n.listenLater?' · 稍后回听':''}${n.needsReview?' · 引用待复核':''}</span><span class="issue-row-quote">${esc(n.quote)}</span><span class="issue-row-time">${n.time===null?'无音频片段':editableTime(n.time)+' – '+editableTime(n.endTime)}<span>打开复核 →</span></span></button>`).join('')||(visibleAnnotations.length||extra&&reviewFilter!=='resolved'?'':'<p class="review-empty">当前没有'+(reviewFilter==='pending'?'待核实':reviewFilter==='resolved'?'已处理':'标注或疑点')+'记录。</p>')}</div>`+
 (visibleAnnotations.length?research.annotationList({list:visibleAnnotations,create:false}):'')+
 (reviewFilter!=='resolved'&&(blocks.length||legacy.length)?`<details class="legacy-pending" open><summary>段落与笔记标记（${blocks.length+legacy.length}）</summary>${blocks.length?'<h3>待核实段落</h3>':''}${blocks.map(b=>`<button class="wide pending-jump" data-id="${esc(b.id)}">${esc(b.text.slice(0,55)||'空段落')}</button>`).join('')}${legacy.length?'<h3>待核实笔记</h3>':''}${legacy.map(n=>`<button class="wide pending-note" data-id="${esc(n.id)}">${esc(n.text.slice(0,55))}</button>`).join('')}</details>`:'');
 on('#newIssue',()=>addIssue());
 on('#reviewListenLater',()=>{listening.stop();reviewOptions.later=!reviewOptions.later;reviewFilter='pending';activeIssue=null;renderSide();});
 $$('[data-review-filter]').forEach(b=>b.onclick=()=>{listening.stop();reviewFilter=b.dataset.reviewFilter;renderSide();});
 for(const [id,key] of [['reviewCategory','category'],['reviewPosition','position'],['reviewAudio','audio'],['reviewSort','sort']])$('#'+id).onchange=e=>{reviewOptions[key]=e.target.value;renderSide();};
 $('#reviewAutoNext').onchange=e=>reviewOptions.autoNext=e.target.checked;
 const searchReview=()=>{reviewOptions.query=$('#reviewQuery').value;renderSide();};on('#reviewSearch',searchReview);$('#reviewQuery').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();searchReview();}};
 const navigate=delta=>{listening.stop();const at=queue.findIndex(n=>n.id===(activeIssue||reviewOptions.cursor)),next=queue[(at<0?(delta<0?queue.length-1:0):(at+delta+queue.length)%queue.length)];if(next)openReviewItem(next.id).catch(fail);};on('#reviewPrevious',()=>navigate(-1));on('#reviewNext',()=>navigate(1));
 $$('[data-review-open]').forEach(b=>b.onclick=()=>openIssue(b.dataset.reviewOpen,{preserveFilters:true}).catch(fail));
 $$('.pending-jump').forEach(e=>e.onclick=()=>jumpBlock(e.dataset.id));$$('.pending-note').forEach(e=>e.onclick=()=>openPendingNote(e.dataset.id));bindReanchor();research.bindAnnotations();
 if(!chosen)return;
 const fields=()=>({candidates:candidateList($('#reviewCandidates').value),resolution:$('#reviewResolution').value,explanation:$('#reviewExplanation').value});
 for(const field of $$('[data-review-field]'))field.addEventListener('input',()=>{reviewDrafts.set(key,{candidates:$('#reviewCandidates').value,resolution:$('#reviewResolution').value,explanation:$('#reviewExplanation').value});if($('#replaceIssue'))$('#replaceIssue').disabled=chosen.needsReview||!$('#reviewResolution').value.trim();});
 if($('#reviewInTranscript'))$('#reviewInTranscript').onchange=e=>{remember();chosen.inTranscript=e.target.checked;changed('issue.export');};
 listening.bind(chosen);
 if($('#skipIssue'))on('#skipIssue',()=>navigate(1));
 $('#issueListenLater').onchange=e=>{remember();chosen.listenLater=e.target.checked;changed('issue.listen-later');renderSide();};
 on('#closeIssue',()=>{stopIssueAudio(chosen.id);activeIssue=null;renderSide();refreshReviewHighlights();});on('#editIssue',()=>editIssue(chosen));
 on('#saveIssueDraft',()=>{const v=fields();remember();chosen.candidates=v.candidates;if(chosen.status==='pending')chosen.proposal=v.resolution;chosen.resolutionNote=v.explanation;reviewDrafts.delete(key);changed();renderSide();notify('疑点记录已更新。');});
 const finish=(replace,retain=false)=>{try{const v=fields();if(chosen.needsReview)throw Error('请先检查引用并重新关联文字。');remember();completeIssue(doc,chosen,{replacement:replace?v.resolution:null,explanation:v.explanation,candidates:v.candidates,retain});reviewDrafts.delete(key);stopIssueAudio(chosen.id);activeIssue=null;changed();renderBlocks();renderSide();notify(retain?'已记录核查结果并保留不确定，可在“已处理”中查看。':'疑点已解决，可在“已处理”中查看处理记录。');if(reviewOptions.autoNext){const remaining=reviewQueue(doc,{status:reviewFilter,...reviewOptions}),at=queue.findIndex(n=>n.id===chosen.id),next=queue.slice(at+1).find(n=>remaining.some(r=>r.id===n.id))||remaining[0];if(next)openReviewItem(next.id).catch(fail);}}catch(e){$('#reviewError').textContent=e.message;$('#reviewError').hidden=false;}};
 if($('#retainIssue'))on('#retainIssue',()=>finish(false,true));if($('#keepIssue'))on('#keepIssue',()=>finish(false));if($('#replaceIssue'))on('#replaceIssue',()=>finish(true));
 if($('#reopenIssue'))on('#reopenIssue',()=>{remember();chosen.status='pending';chosen.resolvedAt=null;reviewFilter='pending';changed();renderSide();});
 on('#deleteIssue',()=>{remember();stopIssueAudio(chosen.id);doc.notes=doc.notes.filter(n=>n.id!==chosen.id);reviewDrafts.delete(key);activeIssue=null;changed();renderSide();notify('疑点已删除，可撤销。');});
}
function selectTab(t){
 if(summaries.isComposing()||memos.isComposing())return;
 if(t!=='pending'&&t!=='annotations')listening.stop();
 if(t==='annotations'){t='pending';reviewFilter='all';}
 captureSide();setPanel('side',true);sideDocument=null;tab=t;
 $$('[data-tab]').forEach(e=>{const selected=e.dataset.tab===t;e.setAttribute('aria-selected',String(selected));e.tabIndex=selected?0:-1;});
 $('#inspectorBody').setAttribute('aria-label',$(`[data-tab="${t}"]`).textContent);syncPanels();renderSide();
}
$('.tabs').addEventListener('keydown',e=>{
 const tabs=$$('[data-tab]'),at=tabs.indexOf(document.activeElement);if(at<0)return;
 const index=e.key==='Home'?0:e.key==='End'?tabs.length-1:e.key==='ArrowRight'?(at+1)%tabs.length:e.key==='ArrowLeft'?(at+tabs.length-1)%tabs.length:null;
 if(index!==null){e.preventDefault();selectTab(tabs[index].dataset.tab);tabs[index].focus();}
});
function renderSide(){if(summaries.isComposing()||doc?.id===sideDocument&&tab==='notes'&&researchModes.get(doc?.id)==='summary'&&document.activeElement?.id==='summaryText')return;$('#inspectorBody').setAttribute('aria-labelledby','tab-'+tab);captureSide();renderSideContent();restoreSide();$('[data-filler-search]')?.dispatchEvent(new Event('input'));if(tab==='tools'&&doc&&toolTask!=='find'){$('#termSection').open=toolTask==='terms';$('#cleanupSection').open=toolTask!=='terms';}if(tab==='tools'&&doc){findState.query=$('#findText').value;findState.scope=$('#findScope').value;refreshFind();}$$('[data-tab]').forEach(e=>{e.setAttribute('aria-selected',String(e.dataset.tab===tab));e.tabIndex=e.dataset.tab===tab?0:-1;});$('#inspectorBody').setAttribute('aria-label',$(`[data-tab="${tab}"]`).textContent);syncFocusMode();}
function openPendingNote(id){
 const n=doc.notes.find(n=>n.id===id);if(!n)return;
 highlightedNote=id;returnToPending=true;memos.reveal(id);jumpBlock(n.blockId);
 if(n.time!==null&&audio.src&&Number.isFinite(audio.duration))seekTo(n.time);
 const el=$$('[data-note]').find(e=>e.dataset.note===id);el?.scrollIntoView({block:'nearest'});el?.focus({preventScroll:true});
}
function renderNotes(){
 const summary=researchModes.get(doc.id)==='summary';
 if(summary){
  summaries.render();$('#inspectorBody').insertAdjacentHTML('afterbegin',`<div class="research-switch" role="group" aria-label="研究内容"><button id="researchSummary" aria-pressed="true">文稿总结</button><button id="researchMemos" aria-pressed="false">写笔记</button><button id="researchMemoList" aria-pressed="false">全部笔记 · ${doc.notes.filter(isMemo).length}</button></div>`);
  $('#researchMemos').onclick=()=>{if(!summaries.isComposing())memos.open();};$('#researchMemoList').onclick=()=>{if(!summaries.isComposing())memos.view();};
 }else{memos.render();$('.memo-workspace-nav').insertAdjacentHTML('afterbegin','<button id="researchSummary" aria-pressed="false">文稿总结</button>');}
 $('#researchSummary').onclick=openSummary;
}
function renderSideContent(){const body=$('#inspectorBody');delete body.dataset.toolTask;if(!doc){body.innerHTML='<p class="hint">打开文件后，在这里记录和整理。</p>';return;}if(tab==='notes'){
 renderNotes();
 }else if(tab==='pending'){
 renderPending();
 }else if(tab==='history'){
 body.innerHTML='<div class="comparison-heading"><h3 id="comparisonTitle" tabindex="-1">对照原稿</h3><button id="compareReturn" class="text-link">返回正文</button></div><p class="hint">'+(settings.paragraphCards===false?'对照整篇导入原文与当前完整正文。':'对照当前段落；选择其他段落可继续查看。')+'</p><button id="saveCopy" class="wide">另存校对副本</button><div id="diffs"></div><h3>操作恢复点</h3><button id="snapshotNow">建立恢复点</button>'+doc.snapshots.map(s=>`<div class="snapshot"><strong>${esc(s.label)}</strong><p class="hint">${new Date(s.at).toLocaleString('zh-CN')}</p><button data-snapshot="${esc(s.id)}">恢复此记录</button></div>`).join('');$('#diffs').innerHTML=settings.paragraphCards===false?`<div class="original-comparison"><h4>导入原文</h4><p class="comparison-before">${esc(doc.originalText??doc.originalBlocks.map(b=>b.text).join('\n\n'))}</p><h4>当前正文</h4><p class="comparison-after">${esc(plainText(doc.blocks))}</p></div>`:doc.blocks.filter(b=>b.id===active).map(b=>`<div class="diff-block"><small>第 ${doc.blocks.findIndex(x=>x.id===b.id)+1} 段</small><div class="original-comparison"><h4>导入原文</h4><p class="comparison-before">${esc(b.original)||'（空段落）'}</p><h4>当前正文</h4><p class="comparison-after">${esc(b.text)||'（空段落）'}</p></div><button data-restore="${esc(b.id)}">恢复本段原文</button></div>`).join('')+'<details><summary>查看完整导入原文</summary><p style="white-space:pre-wrap">'+esc(doc.originalText??doc.originalBlocks.map(b=>[b.speaker,b.start===null?'':timeLabel(b.start),b.text].filter(Boolean).join(' ')).join('\n\n'))+'</p></details>';on('#compareReturn',()=>{setPanel('side',false);restoreEditorSelection(selection||{blockId:active,start:0,end:0});});$$('[data-restore]').forEach(e=>e.onclick=()=>{remember();const b=doc.blocks.find(b=>b.id===e.dataset.restore);editBlock(b,b.original);b.status='pending';changed();renderBlocks();renderSide();restoreEditorSelection(selection?.blockId===b.id?selection:{blockId:b.id,start:0,end:0});});$$('[data-snapshot]').forEach(e=>e.onclick=()=>{remember();const s=doc.snapshots.find(s=>s.id===e.dataset.snapshot);snapshot(doc,'恢复前');restoreSnapshot(doc,s);if(s.summary===undefined)notify('这个旧恢复点不含总结，已保留当前总结。');active=doc.cursor?.blockId||doc.blocks[0]?.id;changed('snapshot.restore');renderBlocks();renderSide();restoreEditorSelection(doc.blocks.some(b=>b.id===selection?.blockId)?selection:{blockId:active,start:0,end:0});});on('#snapshotNow',()=>{snapshot(doc,'手动恢复点');changed();renderSide();});on('#saveCopy',async()=>{const copy=structuredClone(doc);copy.id=uid();copy.name+='（副本）';copy.source=null;await switchTo(async()=>copy);changed();await save();});
 body.insertAdjacentHTML('beforeend',`<h3>持久操作记录 · ${doc.audit.length}</h3><p class="hint">撤销和恢复作为新操作记录，不删除之前的历史。署名由研究者填写。</p><button id="viewAudit" class="wide">查看与导出操作记录</button>`);on('#viewAudit',showAudit);
 }else renderTools();}
const scopeOptions='<option value="all">全文</option><option value="block">当前段落</option><option value="selection">所选文字</option>';
function scanScope(id){
 const scope=$('#'+id).value;
 if(scope==='all')return {};
 if(id==='findScope'){
  if(scope==='block')return {onlyId:findState.blockId||active};
  const r=findState.range,b=doc.blocks.find(b=>b.id===r?.blockId);
  if(!r?.text||!b||b.text.slice(r.start,r.end)!==r.text)throw Error('请重新选择正文文字，再选择“所选文字”范围。');
  return {onlyId:r.blockId,range:r};
 }
 if(scope==='block')return {onlyId:active};
 const b=doc.blocks.find(b=>b.id===selection?.blockId);
 if(!selection?.text||!b||b.text.slice(selection.start,selection.end)!==selection.text)throw Error('请先在正文选择需要处理的文字。');
 return {onlyId:selection.blockId,range:selection};
}
function previewRules(rules,scopeId){const {onlyId,range}=scanScope(scopeId);hits=scanRules(doc.blocks,rules,onlyId,range);renderHits();}
function openFind(){requireDoc();if(revisions.isEnabled())revisions.close();toolTask='find';selectTab('tools');$('#findText').scrollIntoView({block:'nearest'});$('#findText').focus();$('#findText').select();}
function editorRange(id,start,end){
 const plain=$('#plainEditor'),row=plain&&plainLayout(doc.blocks).find(r=>r.block.id===id);
 const ed=plain||$$('.paragraph').find(e=>e.dataset.id===id)?.querySelector('.editor');if(!ed||plain&&!row||row?.block.plainBody!==undefined)return null;if(row){start+=row.start;end+=row.start;}
 const point=offset=>{const walker=document.createTreeWalker(ed,NodeFilter.SHOW_TEXT);let node,left=offset;while((node=walker.nextNode())){if(left<=node.length)return [node,left];left-=node.length;}return [ed,ed.childNodes.length];};
 const r=document.createRange();r.setStart(...point(start));r.setEnd(...point(end));return r;
}
function refreshFind(){
 CSS.highlights?.delete('find-matches');CSS.highlights?.delete('find-current');findMatches=[];
 if(!doc||!findState.query){if($('#findStatus'))$('#findStatus').textContent='输入文字即可查找';for(const id of ['findPrevious','findNext'])if($('#'+id))$('#'+id).disabled=true;return;}
 let onlyId=null,range=null,error='';
 if(findState.scope==='block')onlyId=findState.blockId||active;
 if(findState.scope==='selection'){
  range=findState.range;onlyId=range?.blockId;
  const b=doc.blocks.find(b=>b.id===onlyId);
  if(!range?.text||!b||b.text.slice(range.start,range.end)!==range.text)error='选区已变化，请重新选择正文范围。';
 }
 if(!error)findMatches=scanRules(doc.blocks,[{from:findState.query,to:findState.query}],onlyId,range);
 findState.index=Math.max(0,Math.min(findState.index,findMatches.length-1));
 if(typeof Highlight!=='undefined'&&CSS.highlights){
  const ranges=findMatches.map(h=>editorRange(h.blockId,h.offset,h.offset+h.from.length)).filter(Boolean);
  CSS.highlights.set('find-matches',new Highlight(...ranges));
  if(ranges[findState.index])CSS.highlights.set('find-current',new Highlight(ranges[findState.index]));
 }
 if($('#findStatus'))$('#findStatus').textContent=error||(findMatches.length?`${findState.index+1} / ${findMatches.length} 处匹配`:'没有找到匹配文字');
 for(const id of ['findPrevious','findNext'])if($('#'+id))$('#'+id).disabled=!findMatches.length;
}
function navigateFind(delta=0){
 refreshFind();if(!findMatches.length)return;
 findState.index=(findState.index+delta+findMatches.length)%findMatches.length;refreshFind();
 const h=findMatches[findState.index];setActive(h.blockId);
 const range=editorRange(h.blockId,h.offset,h.offset+h.from.length),r=range?.getBoundingClientRect(),container=$('#documentScroll'),view=container.getBoundingClientRect();
 if(r&&(r.top<view.top+12||r.bottom>view.bottom-12))container.scrollTop+=r.top-view.top-view.height/3;
}
function renderTools(){
 const body=$('#inspectorBody');
 body.dataset.toolTask=toolTask;
 body.innerHTML=`<div id="languageNav" class="language-nav" role="group" aria-label="语言规整"><h3>语言规整</h3><p class="hint">选择要整理的内容，预览后逐项应用。</p><div>${[['terms','统一用词'],['fillers','语气词'],['spaces','标点与空白']].map(([task,label])=>`<button data-language-task="${task}" aria-pressed="${toolTask===task}">${label}</button>`).join('')}</div></div><section class="find-section"><h3>查找与替换 <kbd>⌘ / Ctrl F</kbd></h3><div class="stack"><input id="findText" placeholder="查找文字" aria-label="查找文字" value="${esc(findState.query)}"><div class="find-navigation"><span id="findStatus" role="status">输入文字即可查找</span><button id="findPrevious" aria-label="上一个匹配">↑</button><button id="findNext" aria-label="下一个匹配">↓</button></div><label>查找与替换范围<select id="findScope">${scopeOptions}</select></label><input id="replaceText" placeholder="替换为（可留空）" aria-label="替换文字"><button id="findScan">预览匹配 / 替换</button></div></section><div id="scanResults"></div>
 <details id="cleanupSection" class="tool-section"><summary>语气词与空白清理</summary><div class="filler-options"><input type="search" data-filler-search aria-label="搜索语气词" placeholder="搜索词库"><div class="filler-selection-actions"><span data-filler-count class="hint" role="status"></span><div><button type="button" id="selectAllFillers" class="text-link">全选</button><button type="button" id="clearFillers" class="text-link">取消全选</button></div></div><div id="fillers" role="group" aria-label="本次要检查的语气词">${settings.fillers.map(f=>`<label class="chip"><input id="filler-${esc(f)}" type="checkbox" checked value="${esc(f)}">${esc(f)}</label>`).join('')}</div><div class="filler-library-help"><p class="hint">词库保存在本机，所有转写共用。默认全选，可取消不需要检查的词语，预览后再应用。</p><button id="manageFillers" class="text-link">管理词库…</button></div></div><label class="spaces-option"><input id="spaces" type="checkbox">整理多余空格、空行和重复标点</label><label>清理范围<select id="scope">${scopeOptions}</select></label><p class="hint">当前约定：${esc(doc.convention.profile.name)}；填充词处理：${doc.convention.profile.preferences.fillers==='preserve'?'保留':doc.convention.profile.preferences.fillers==='selective'?'选择性删减':'人工确认后删减'}。所有命中均为候选，请结合上下文判断。</p><button id="fillerScan" class="wide">预览清理</button></details>
 <details id="termSection" class="tool-section"><summary>统一用词</summary><p class="hint">统一人名、机构名或专业术语。先预览命中位置，再选择应用。</p><div class="stack"><input id="termFrom" placeholder="常见误写" aria-label="常见误写"><input id="termTo" placeholder="推荐写法" aria-label="推荐写法"><label>术语保存到<select id="termScope"><option value="file">当前文件</option><option value="personal">个人常用</option></select></label><button id="addTerm">添加术语</button></div><p class="hint">${research.getProject()?.terms?.length?`同时预览项目共享术语 ${research.getProject().terms.length} 项。`:""}</p><div id="termList">${[...doc.fileTerms.map((t,i)=>({...t,key:'f'+i})),...settings.terms.map((t,i)=>({...t,key:'p'+i}))].map(t=>`<div class="row hint">${esc(t.from)} → ${esc(t.to)}<button data-term="${t.key}" aria-label="删除术语">×</button></div>`).join('')}</div><label>术语处理范围<select id="termScanScope">${scopeOptions}</select></label><button id="termScan" class="wide">预览术语统一</button></details>
 <details id="speakerSection" class="tool-section"><summary>说话人与常用标记</summary><button id="speakers" class="wide">管理说话人</button><label><input id="alternate" type="checkbox" ${doc.preferences.alternate?'checked':''}>新段落交替说话人（两位时）</label><div class="row">${['[听不清]','[存疑]',...settings.snippets].map(s=>`<button class="snippet">${esc(s)}</button>`).join('')}</div><div class="row"><input id="customSnippet" placeholder="自定义标记" aria-label="自定义标记"><button id="addSnippet">添加</button></div></details>
 <details id="sourceSection" class="tool-section"><summary>重新导入</summary><p class="hint">重新识别时间标记时使用，已有校对稿保留。</p><button id="reimport" class="wide">重新导入文本为新副本</button></details>`;
 $('#findScope').value=findState.scope;
 if(toolTask!=='find')$('#'+(toolTask==='terms'?'termSection':'cleanupSection')).open=true;
 if(toolTask==='spaces')$('#spaces').checked=true;
 $$('[data-language-task]').forEach(button=>button.onclick=()=>{toolTask=button.dataset.languageTask;hits=[];renderSide();if(toolTask==='spaces')$('#spaces').checked=true;$('#languageNav [aria-pressed=true]').focus({preventScroll:true});});
 $('#findText').oninput=e=>{findState.query=e.target.value;findState.index=0;refreshFind();};
 $('#findScope').onchange=e=>{const live=getSelectionRange(),range=live?.text?live:selection;findState.scope=e.target.value;findState.blockId=active;findState.range=range?structuredClone(range):null;findState.index=0;refreshFind();};
 $('#findText').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing&&!composing){e.preventDefault();navigateFind(e.shiftKey?-1:1);}};
 on('#findPrevious',()=>navigateFind(-1));on('#findNext',()=>navigateFind(1));
 on('#findScan',()=>{if(!$('#findText').value)throw Error('请输入查找文字');previewRules([{from:$('#findText').value,to:$('#replaceText').value}],'findScope');});
 on('#reimport',async()=>{const input=await api.openText();if(!input)return;const source=input.existing?.incoming||input;const next=await readText(source);if(!next)return;next.name+='（重新导入）';await switchTo(async()=>next);changed();await save();});
 const filterFillers=()=>{
  const query=$('[data-filler-search]').value.trim(),chips=$$('#fillers .chip');let visible=0;
  for(const el of chips){el.hidden=!el.querySelector('input').value.includes(query);if(!el.hidden)visible++;}
  const chosen=$$('#fillers input:checked').length;
  $('[data-filler-count]').textContent=`已选 ${chosen} / ${chips.length}`+(query?` · 找到 ${visible} 个`: '');
  $('#selectAllFillers').textContent=query?'全选搜索结果':'全选';$('#clearFillers').textContent=query?'取消选择搜索结果':'取消全选';
  $('#selectAllFillers').disabled=!chips.some(el=>!el.hidden&&!el.querySelector('input').checked);$('#clearFillers').disabled=!chips.some(el=>!el.hidden&&el.querySelector('input').checked);
  if(toolTask==='fillers')$('#fillerScan').disabled=!chosen;
 };
 const selectionChanged=()=>{hits=[];$('#scanResults').replaceChildren();filterFillers();};
 $('[data-filler-search]').addEventListener('input',filterFillers);$('#fillers').addEventListener('change',selectionChanged);
 for(const [id,checked] of [['selectAllFillers',true],['clearFillers',false]])on('#'+id,()=>{$$('#fillers .chip').filter(el=>!el.hidden).forEach(el=>el.querySelector('input').checked=checked);selectionChanged();});
 filterFillers();
 on('#manageFillers',()=>showSettings('fillers'));
 on('#fillerScan',()=>{
  const rules=(toolTask==='spaces'?[]:$$('#fillers input:checked')).map(e=>({from:e.value,to:''})),{onlyId,range}=scanScope('scope');hits=nonOverlappingFillers(scanRules(doc.blocks,rules,onlyId,range));
  if(toolTask!=='fillers'&&$('#spaces').checked)for(const b of doc.blocks){if(onlyId&&b.id!==onlyId)continue;for(const m of b.text.matchAll(/[ \t]{2,}|\n{3,}|([，。！？；、])\1+/g)){if(range&&(m.index<range.start||m.index+m[0].length>range.end))continue;hits.push({id:uid(),blockId:b.id,from:m[0],to:m[1]||(m[0].includes('\n')?'\n\n':' '),offset:m.index,before:b.text,context:b.text.slice(Math.max(0,m.index-10),m.index+m[0].length+10),checked:true});}}
  renderHits();
 });
 on('#addTerm',async()=>{const t={from:$('#termFrom').value.trim(),to:$('#termTo').value.trim()};if(!t.from||!t.to)throw Error('请填写误写和推荐写法');if($('#termScope').value==='personal'){settings.terms.push(t);await api.saveSettings(settings);}else{doc.fileTerms.push(t);changed();}renderSide();});
 $$('[data-term]').forEach(e=>e.onclick=async()=>{try{const k=e.dataset.term;if(k[0]==='f'){doc.fileTerms.splice(+k.slice(1),1);changed();}else{settings.terms.splice(+k.slice(1),1);await api.saveSettings(settings);}renderSide();}catch(e){fail(e);}});
 on('#termScan',()=>previewRules([...doc.fileTerms,...settings.terms,...(research.getProject()?.terms||[])].filter((r,i,all)=>all.findIndex(t=>t.from===r.from&&t.to===r.to)===i),'termScanScope'));on('#speakers',()=>manageSpeakers());
 $('#alternate').onchange=e=>{doc.preferences.alternate=e.target.checked;changed();};$$('.snippet').forEach(e=>e.onclick=()=>insertSnippet(e.textContent));
 on('#addSnippet',async()=>{const text=$('#customSnippet').value.trim();if(text){settings.snippets.push(text);await api.saveSettings(settings);renderSide();}});
 if(hits.length)renderHits();refreshFind();
}
function renderHits(){const target=$('#scanResults');target.innerHTML=`<h3>预览 · ${hits.length} 处候选</h3><p class="hint">可逐条取消。正文变更后需重新扫描。</p>${hits.length?'':'<p class="hint">未找到匹配，可调整条件后重试。</p>'}<button id="applyScan" class="primary" ${hits.some(h=>h.checked)?'':'disabled'}>应用勾选项（${hits.filter(h=>h.checked).length}）</button>`+hits.map(h=>`<div class="hit"><label><input type="checkbox" data-hit="${h.id}" ${h.checked?'checked':''}><span>${esc(h.from)} → ${h.to?esc(h.to):'删除'}</span></label><p class="hint">${esc(h.context)}</p><button data-locate="${h.id}">查看正文</button></div>`).join('');$$('[data-hit]').forEach(e=>e.onchange=()=>{hits.find(h=>h.id===e.dataset.hit).checked=e.checked;const count=hits.filter(h=>h.checked).length;$('#applyScan').disabled=!count;$('#applyScan').textContent='应用勾选项（'+count+'）';});$$('[data-locate]').forEach(e=>e.onclick=()=>jumpBlock(hits.find(h=>h.id===e.dataset.locate).blockId));on('#applyScan',()=>{if(!hits.some(h=>h.checked))return;remember();const n=applyHits(doc,hits);hits=[];changed();renderBlocks();renderSide();notify(`已处理 ${n} 处，可撤销或从修改记录面板恢复。`);});}
function insertSnippet(value){requireDoc();const b=doc.blocks.find(b=>b.id===active);if(!b||composing)return;remember();const s=selection?.blockId===b.id?selection:null;const at=s?.start??b.text.length;const text=value==='[听不清]'?`[听不清 ${timeLabel(audio.currentTime)}]`:value;editBlock(b,b.text.slice(0,at)+text+b.text.slice(s?.end??at));if(value==='[听不清]'||value==='[存疑]')b.status='pending';selection=null;changed();renderBlocks();focusEditor(b.id,at+text.length);}
async function assignSpeaker(id){
 requireDoc();if(composing)return;const b=doc.blocks.find(b=>b.id===id);if(!b)return;
 const v=await modal('设置说话人',`<label>说话人名称<input name="speaker" list="speakerSuggestions" value="${esc(b.speaker)}" maxlength="80" autofocus placeholder="输入名称，或选择已有说话人"></label><datalist id="speakerSuggestions">${doc.speakers.map(n=>`<option value="${esc(n)}"></option>`).join('')}</datalist><p class="hint">用于当前段落。留空可清除说话人。</p>`,'保存');if(!v)return;
 remember();b.speaker=v.speaker.trim();if(b.speaker&&!doc.speakers.includes(b.speaker))doc.speakers.push(b.speaker);changed('speaker.assign');renderBlocks();
}
on('#speakerLabels',()=>{requireDoc();if(composing)return;return speakerLabelDialog({doc,esc,modal,selection:getSelectionRange()||selection,remember,changed,render:()=>{renderBlocks();renderSide();},notify});});
async function manageSpeakers(assignTo=null){
 const original=[...doc.speakers];
 const rows=original.map((name,i)=>`<label>${esc(name)}<input name="speaker_${i}" value="${esc(name)}" aria-label="修改 ${esc(name)} 的名称"></label>`).join('');
 const v=await modal('管理说话人',`<p class="hint">直接修改名称会更新本文件中的标签。清空名称只移除这一位的标签。</p><div class="stack">${rows}<label>添加说话人（每行一位）<textarea name="newNames" placeholder="例如：受访者 A"></textarea></label></div>`,'保存',{validate:v=>{const names=[...original.map((_,i)=>v['speaker_'+i].trim()),...v.newNames.split('\n').map(s=>s.trim())].filter(Boolean);return new Set(names).size!==names.length?{field:'newNames',message:'说话人名称不能重复，请修改后保存。'}:null;}});if(!v)return;
 const mapped=original.map((_,i)=>v['speaker_'+i].trim());const names=[...mapped.filter(Boolean),...v.newNames.split('\n').map(s=>s.trim()).filter(Boolean)];
 if(new Set(names).size!==names.length)throw Error('说话人名称不能重复');remember();for(const b of doc.blocks){const i=original.indexOf(b.speaker);if(i>=0)b.speaker=mapped[i];}doc.speakers=names;if(assignTo){const b=doc.blocks.find(b=>b.id===assignTo);const added=names.filter(n=>!mapped.includes(n));if(b&&!b.speaker&&added.length===1)b.speaker=added[0];}changed();renderBlocks();
}
let waveformAbort=null,waveformContext=null;
async function attachAudio(resumePlaying=false){
 listening.stop();loop=null;syncLoop();
 const gen=++audioGeneration;waveformAbort?.abort();waveformContext?.close().catch(()=>{});waveformContext=null;peaks=null;audio.onloadedmetadata=null;audio.removeAttribute('src');audio.load();audio.playbackRate=doc.playback.rate;audio.preservesPitch=true;
 $('#audioName').textContent=doc.audio?.name||'未导入音频';$('#audioOpen').classList.toggle('primary',!doc.audio||doc.audio.missing);$('#workflow').hidden=Boolean(doc.audio&&!doc.audio.missing);$('#audioOpen').textContent=doc.audio?'更换音频':'导入音频';
 if(!doc.audio||doc.audio.missing){$('#waveStatus').textContent=doc.audioManifest?'请重新关联音频：'+doc.audioManifest.name:'关联音频后可定位回听';updateEnabled();$('#audioName').textContent=doc.audio?'音频未找到或已变化，请重新关联':'尚未关联音频';drawWave();return;}
 const meta={...doc.audio},restored=doc.preferences.rememberPosition===false?0:doc.playback.time;
 audio.onloadedmetadata=()=>{if(gen!==audioGeneration)return;audio.currentTime=Math.min(restored,audio.duration||0);audio.playbackRate=doc.playback.rate;if(resumePlaying)startPlayback().catch(fail);updateEnabled();drawWave();loadWaveform(gen,meta).catch(e=>{if(gen===audioGeneration&&e.name!=='AbortError'){$('#waveStatus').textContent='波形未生成，可继续播放和使用时间轴：'+e.message;drawWave();}});};
 audio.src=meta.url;$('#waveStatus').textContent='正在加载音频…';updateEnabled();drawWave();
}
async function loadWaveform(gen,meta){
 if(settings.waveform===false){$('#waveStatus').textContent='波形已在设置中关闭 · 可点击时间轴定位';return;}
 $('#waveStatus').textContent='正在分析音频波形…';
 const cached=await api.waveform?.(meta.url);if(gen!==audioGeneration)return;
 if(cached?.peaks){peaks=cached.peaks;}else{
  if(meta.size>180*1024*1024||audio.duration*48000*2*4>256*1024*1024){$('#waveStatus').textContent='音频较长，保留时间轴导航以节省内存；仍可正常回听。';return;}
  waveformAbort=new AbortController();const response=await fetch(meta.url,{signal:waveformAbort.signal});if(!response.ok)throw Error('读取音频失败');const buffer=await response.arrayBuffer();if(gen!==audioGeneration)return;
  if(buffer.byteLength>180*1024*1024)throw Error('大音频保留时间轴导航');const context=new AudioContext();waveformContext=context;
  try{const decoded=await context.decodeAudioData(buffer);if(gen!==audioGeneration)return;const count=1400,step=Math.max(1,Math.floor(decoded.length/count)),next=Array(count).fill(0),channels=Array.from({length:decoded.numberOfChannels},(_,i)=>decoded.getChannelData(i));for(let i=0;i<count;i++)for(let j=i*step;j<Math.min(decoded.length,(i+1)*step);j+=Math.max(1,Math.floor(step/100)))for(const samples of channels)next[i]=Math.max(next[i],Math.abs(samples[j]));peaks=next.map(v=>Math.min(1,v));api.saveWaveform?.({url:meta.url,peaks,size:meta.size,modified:meta.modified}).catch(()=>{});}finally{if(waveformContext===context)waveformContext=null;await context.close().catch(()=>{});}
 }
 if(gen!==audioGeneration)return;const levels=[...peaks].sort((a,b)=>a-b);waveformReference=Math.max(.02,levels[Math.floor(levels.length*.95)]||1);$('#waveStatus').textContent='点击或拖动定位 · Shift 拖动选择循环范围';drawWave();
}

function drawWave(){
 const c=$('#wave'),r=c.getBoundingClientRect(),dpr=window.devicePixelRatio||1;
 if(!r.width||!r.height)return;
 c.width=Math.round(r.width*dpr);c.height=Math.round(r.height*dpr);
 const ctx=c.getContext('2d');ctx.scale(dpr,dpr);
 const w=r.width,h=r.height,d=Number.isFinite(audio.duration)?audio.duration:1;
 const position=audio.currentTime/d*w;
 ctx.clearRect(0,0,w,h);ctx.fillStyle='#edf2fa';ctx.fillRect(0,0,w,h);
 if(loop){ctx.fillStyle='#2268db20';ctx.fillRect(loop.start/d*w,0,(loop.end-loop.start)/d*w,h);}
 if(peaks){
  for(let x=0;x<w;x+=3){
   const value=peaks[Math.min(peaks.length-1,Math.floor(x/w*peaks.length))]||0;
   // Normalize only the drawing to make quiet recordings readable; audio is unchanged.
   const amplitude=Math.max(1,Math.min(1,Math.sqrt(value/waveformReference))*(h-6));
   ctx.fillStyle=x<position?'#477cc3':'#8da8cc';
   ctx.fillRect(x,(h-amplitude)/2,2,amplitude);
  }
 }else{ctx.fillStyle='#a3b7d2';ctx.fillRect(0,Math.floor(h/2),w,1);}
 if(audio.src){
  const x=Math.max(1,Math.min(w-2,position));ctx.fillStyle='#205fbf';ctx.fillRect(x-1,0,2,h);
  ctx.beginPath();ctx.moveTo(x-4,0);ctx.lineTo(x+4,0);ctx.lineTo(x,5);ctx.fill();
 }
 c.setAttribute('aria-disabled',String(!audio.src||!Number.isFinite(audio.duration)));c.setAttribute('aria-valuemax',String(Number.isFinite(audio.duration)?audio.duration:0));c.setAttribute('aria-valuenow',String(audio.currentTime||0));c.setAttribute('aria-valuetext',timeLabel(audio.currentTime));
}
function updatePlayIcon(playing){
 $('#play').innerHTML=`<svg class="play-glyph" viewBox="0 0 24 24" aria-hidden="true">${playing?'<rect x="7" y="5" width="3" height="14" rx="1"/><rect x="14" y="5" width="3" height="14" rx="1"/>':'<path d="M9 5 20 12 9 19Z"/>'}</svg>`;
 $('#play').setAttribute('aria-label',playing?'暂停':'播放');
}
function setPlayerCompact(compact,persist=true){
 const player=$('.player'),button=$('#playerCollapse'),collapsed=!!compact;
 player.classList.toggle('is-compact',collapsed);
 button.setAttribute('aria-expanded',String(!collapsed));
 button.setAttribute('aria-label',collapsed?'展开播放器':'收起播放器');
 button.title=collapsed?'展开播放器':'收起播放器，仅保留进度条';
 if(collapsed&&player.contains(document.activeElement)&&document.activeElement!==button)button.focus();
 if(!persist)return;
 settings.playerCompact=collapsed;api.saveSettings(settings).catch(fail);
}

function seekTo(t){if(!audio.src||!Number.isFinite(audio.duration)){notify('请先关联可播放的音频。');return;}const next=Math.max(0,Math.min(audio.duration,t));if(loop&&(next<loop.start||next>=loop.end)){loop=null;$('#loopInfo').textContent='';syncLoop();}audio.currentTime=next;drawWave();}
async function startPlayback(){const source=audio.src;try{await audio.play();}catch(error){if(error.name==='AbortError'&&(audio.paused||audio.src!==source))return;throw error;}}
async function play(){memos.stopPlaybackSession();if(!audio.src)throw Error('请先关联音频');if(audio.paused){if(loop&&(audio.currentTime<loop.start||audio.currentTime>=loop.end))audio.currentTime=loop.start;await startPlayback();}else audio.pause();}
async function resume(){requireDoc();if(composing)return;const back=doc.preferences.rewindEnabled===false?0:Number(doc.preferences.rewind)||0;if(editPaused){seekTo(audio.currentTime-back);editPaused=false;}updatePlayerState();if(audio.src)await startPlayback();else throw Error('请先关联音频');}
function updateClock(){
 $('#clockCurrent').textContent=timeLabel(audio.currentTime||0);
 $('#clockDuration').textContent=timeLabel(Number.isFinite(audio.duration)?audio.duration:0);
}
audio.addEventListener('ratechange',()=>{updateSpeedButtons();listening.sync();});
function updateTime(){if(loop&&audio.currentTime>=loop.end)audio.currentTime=loop.start;const t=audio.currentTime;updateClock();followPlayback();if(doc){doc.playback.time=t;if(Date.now()-playbackTick>5000){playbackTick=Date.now();changed();}}drawWave();}
audio.addEventListener('timeupdate',updateTime);audio.addEventListener('play',()=>{if(!audio.paused)editPaused=false;updatePlayIcon(!audio.paused);updatePlayerState();});audio.addEventListener('pause',()=>{updatePlayIcon(false);updatePlayerState();if(doc&&audio.src){doc.playback.time=audio.currentTime;changed();}});audio.addEventListener('error',()=>{updateEnabled();if(audio.src)notify('此音频无法播放，请检查格式或重新关联文件。',{persistent:true,error:true});});audio.addEventListener('ended',()=>{if(loop){audio.currentTime=loop.start;startPlayback().catch(fail);}updatePlayerState();});audio.addEventListener('seeked',()=>{followPlayback();if(doc){doc.playback.time=audio.currentTime;changed();}});window.addEventListener('resize',drawWave);new ResizeObserver(drawWave).observe($('#wave'));
let drag=null;const wave=$('#wave');function waveTime(e){const r=wave.getBoundingClientRect();return Math.max(0,Math.min(1,(e.clientX-r.left)/r.width))*(audio.duration||0);}wave.addEventListener('pointerdown',e=>{if(!Number.isFinite(audio.duration))return;wave.setPointerCapture(e.pointerId);drag={start:waveTime(e),select:e.shiftKey};if(!drag.select)seekTo(drag.start);});wave.addEventListener('pointermove',e=>{if(!drag)return;const t=waveTime(e);if(drag.select){loop={start:Math.min(t,drag.start),end:Math.max(t,drag.start)};drawWave();}else seekTo(t);});function endDrag(){if(drag?.select&&loop){if(loop.end-loop.start<.1)loop=null;else{$('#loopStart').value=timeLabel(loop.start);$('#loopEnd').value=timeLabel(loop.end);$('#loopInfo').textContent='循环已启用';syncLoop();seekTo(loop.start);}}drag=null;}wave.addEventListener('pointerup',endDrag);wave.addEventListener('pointercancel',endDrag);wave.addEventListener('keydown',e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();seekTo(audio.currentTime+(e.key==='ArrowLeft'?-playbackSteps(settings).playerBack:playbackSteps(settings).playerForward));}});
async function exportFile(text,name,format,options={}){
 name=name.replace(/[\\/:*?"<>|]/g,'_');
 const bytes=format==='docx'?await wordBytes(text,options):new TextEncoder().encode(text);
 const result=await api.export({name:name+'.'+format,bytes});if(result)notify(settings.autosave===false?(dirty?'文本已导出；校对进度尚未保存，请用 ⌘ / Ctrl S 保存。':'文本已导出；校对进度已保存在本机。'):'已导出。校对进度由自动保存单独保存。');return result;
}
async function exportTranscript(v,plain){
 const tracked=v.format==='tracked',name=doc.name.replace(/\.[^.]+$/,'')+(tracked?'_修订稿':'_校对后');
 const copy=structuredClone(doc);ensurePlainSource(copy);
 if(tracked){
  // Use identical export options on both versions: labels and supplemental
  // records are retained but never misreported as textual revisions.
  const baseline=structuredClone(copy);baseline.blocks=speakerBaseline(copy,structuredClone(copy.originalBlocks));
  for(const b of baseline.blocks){b.text=b.original;}
  const after=exportProjection(copy,v);
  if(!plain){baseline.notes=structuredClone(copy.notes);}
  const before=exportProjection(baseline,{...v,annotations:false},true);
  await exportFile(after,name,'docx',{before,...lastTextRevision(doc)});
 }else await exportFile(exportProjection(copy,v),name,v.format);
}
function exportProjection(copy,v,original=false){
 if(v.content!=='literal')return documentText(copy,v);
 const body=original?originalPlainText(copy):plainText(copy.blocks);
 const appendix=documentText(copy,{...v,mode:'notes',annotations:false});
 return [v.mode!=='notes'?body:'',v.mode!=='body'||v.key||v.includeMemos||v.includeSummary?appendix:''].filter(Boolean).join('\n\n');
}
async function exportText(){
 requireDoc();
 const v=await modal('导出文稿',`<div class="stack"><label>格式<select name="format"><option value="docx">Word (.docx)</option><option value="tracked">Word · 保留修订 (.docx)</option><option value="txt">纯文本 (.txt)</option><option value="srt">字幕 (.srt)</option><option value="vtt">字幕 (.vtt)</option></select></label><label>正文来源<select name="content"><option value="literal" ${settings.paragraphCards===false?'selected':''}>当前完整文字 · 保留原有排版</option><option value="structured" ${settings.paragraphCards!==false?'selected':''}>按段落与转写约定整理</option></select></label><p id="exportSourceHelp" class="hint"></p><label>内容<select name="mode"><option value="both">正文、疑点与转写标注</option><option value="body" ${settings.paragraphCards===false?'selected':''}>仅正文</option><option value="notes">仅疑点与转写标注记录</option></select></label><label><input name="speakers" type="checkbox" checked>保留说话人标签</label><label><input name="annotations" type="checkbox" checked>按转写约定在正文呈现标注</label><label><input name="key" type="checkbox" ${settings.paragraphCards===false?'':'checked'}>附转写约定与符号说明</label><label><input name="anonymous" type="checkbox">说话人标签改为匿名编号</label><label><input name="includeSummary" type="checkbox">附文稿总结 Summary</label><label><input name="includeMemos" type="checkbox">附研究笔记（可分享）</label><label><input name="includePrivate" type="checkbox" disabled>同时包含私人研究笔记</label><p class="hint">研究笔记默认不附带。匿名编号仅处理段落标签，正文身份信息可通过“生成分享副本”逐处处理。</p><button type="button" id="exportDeliveryCheck">先查看交付前检查…</button><input name="action" type="hidden" value="export"></div>`,'导出',{wide:true,setup:()=>{
  if(revisions.isEnabled())$('[name=format]').value='tracked';
  const sync=()=>{const subtitle=['srt','vtt'].includes($('[name=format]').value),literal=$('[name=content]').value==='literal';for(const name of ['content','mode','key','includeMemos','includeSummary'])$('[name='+name+']').disabled=subtitle;for(const name of ['speakers','annotations','anonymous'])$('[name='+name+']').disabled=subtitle||literal;$('[name=includePrivate]').disabled=subtitle||!$('[name=includeMemos]').checked;$('#exportSourceHelp').textContent=subtitle?'字幕仅输出当前段落文字及已有起止时间，不推测结束时间。':literal?'完整文字保留正文内嵌的标签与时间。疑点、标注和约定说明可附在文后；需要正文符号呈现时选择按段落整理。':'按现有段落、说话人与时间整理；显示方式不会限制这些选项。';};
  $('[name=content]').onchange=sync;$('[name=format]').onchange=sync;$('[name=includeMemos]').onchange=()=>{if(!$('[name=includeMemos]').checked)$('[name=includePrivate]').checked=false;sync();};sync();
  $('#exportDeliveryCheck').onclick=()=>{$('[name=action]').value='check';$('#modal form').requestSubmit();};
 }});if(!v)return;if(v.action==='check'){await workflow.delivery();return;}
 if(['srt','vtt'].includes(v.format)){const copy=structuredClone(doc);ensurePlainSource(copy);await exportFile(exportSubtitles(copy,v.format),doc.name.replace(/\.[^.]+$/,'')+'_校对后',v.format);return;}
 await exportTranscript(v,false);
}
on('#export',exportText);on('#audioOpen',async()=>{const meta=await api.pickAudio();if(meta)await importAudio(meta);});on('#play',play);on('#playerCollapse',()=>setPlayerCompact(!$('.player').classList.contains('is-compact')));on('#back15',()=>seekTo(audio.currentTime-playbackSteps(settings).playerBackLarge));on('#back',()=>seekTo(audio.currentTime-playbackSteps(settings).playerBack));on('#forward',()=>seekTo(audio.currentTime+playbackSteps(settings).playerForward));on('#forward15',()=>seekTo(audio.currentTime+playbackSteps(settings).playerForwardLarge));on('#resume',resume);on('#addNote',()=>addNote());on('#addIssue',()=>addIssue());on('#stamp',()=>editTimestamp(active));on('#setLoop',()=>{const start=parseTime($('#loopStart').value),end=parseTime($('#loopEnd').value);clearLoopError();if(start===null||end===null||end<=start||!Number.isFinite(audio.duration)||end>audio.duration){$('#loopInfo').textContent='请输入有效起止时间，终点需晚于起点且不超过总时长。';for(const id of ['loopStart','loopEnd'])$('#'+id).setAttribute('aria-invalid','true');$('#loopEnd').focus();return;}loop={start,end};$('#loopInfo').textContent='循环已启用';syncLoop();seekTo(start);});on('#clearLoop',()=>{loop=null;$('#loopInfo').textContent='';syncLoop();drawWave();});
function syncPlaybackSteps(){
 const steps=playbackSteps(settings);
 for(const [id,key,back] of [['back','playerBack',true],['back15','playerBackLarge',true],['forward','playerForward',false],['forward15','playerForwardLarge',false]]){const b=$('#'+id);b.textContent=(back?'−':'＋')+steps[key];b.title=(back?'后退':'前进')+' '+steps[key]+' 秒';b.setAttribute('aria-label',b.title);}
 for(const b of $$('[data-player-rate]')){const down=Number(b.dataset.playerRate)<0;b.textContent=(down?'−':'+')+steps.playerRate+'×';b.title=(down?'降低':'提高')+'播放速度，每次 '+steps.playerRate+' 倍';b.setAttribute('aria-label',b.title);b.disabled=!doc||(down?audio.playbackRate<=.25:audio.playbackRate>=3);}
}
$$('[data-player-rate]').forEach(b=>b.onclick=()=>{try{setPlaybackRate(steppedRate(audio.playbackRate,Number(b.dataset.playerRate)*playbackSteps(settings).playerRate));}catch(e){fail(e);}});
function updateSpeedButtons(){readingControls.sync();syncPlaybackSteps();const speed=audio.src?audio.playbackRate:(doc?.playback.rate||1);let found=false;$$('[data-speed]').forEach(b=>{const selected=Number(b.dataset.speed)===speed;found ||= selected;b.setAttribute('aria-checked',String(selected));b.tabIndex=selected?0:-1;});$('#moreSpeed').textContent=found?'更多':speed+'×';if(!found)$('[data-speed="1"]').tabIndex=0;$$('[data-menu-speed]').forEach(b=>b.setAttribute('aria-checked',String(Number(b.dataset.menuSpeed)===speed)));}
function setPlaybackRate(value){requireDoc();doc.playback.rate=value;audio.playbackRate=value;listening.adoptRate();changed();updateSpeedButtons();listening.sync();}
$$('[data-speed]').forEach(b=>b.onclick=()=>{try{setPlaybackRate(Number(b.dataset.speed));}catch(e){fail(e);}});
$('#rate').addEventListener('keydown',e=>{const buttons=$$('[data-speed]');const at=buttons.indexOf(document.activeElement);if(at<0)return;const delta=e.key==='ArrowRight'||e.key==='ArrowDown'?1:e.key==='ArrowLeft'||e.key==='ArrowUp'?-1:0;if(delta&&!e.altKey&&!e.ctrlKey&&!e.metaKey){e.preventDefault();e.stopPropagation();const next=buttons[(at+delta+buttons.length)%buttons.length];next.focus();next.click();}});
const speedMenu=$('#speedMenu');
speedMenu.innerHTML=[.25,.5,.75,1,1.25,1.5,2,2.5,3].map(value=>`<button type="button" role="menuitemradio" aria-checked="false" tabindex="-1" data-menu-speed="${value}">${value}×</button>`).join('');
function closeSpeedMenu(returnFocus=false){if(!speedMenu.matches(':popover-open'))return;speedMenu.hidePopover();if(returnFocus)$('#moreSpeed').focus({preventScroll:true});}
function positionSpeedMenu(){
 if(!speedMenu.matches(':popover-open'))return;
 positionPopover(speedMenu,$('#moreSpeed'),{side:'top',edge:12});
}
function openSpeedMenu(edge){
 requireDoc();updateSpeedButtons();speedMenu.showPopover();positionSpeedMenu();
 const items=$$('[data-menu-speed]');
 (edge==='first'?items[0]:edge==='last'?items.at(-1):speedMenu.querySelector('[aria-checked=true]')||items[0]).focus({preventScroll:true});
}
speedMenu.addEventListener('beforetoggle',e=>{const opening=e.newState==='open';$('#moreSpeed').setAttribute('aria-expanded',String(opening));if(opening)updateSpeedButtons();});
speedMenu.addEventListener('toggle',e=>{if(e.newState==='open'){positionSpeedMenu();if(!speedMenu.contains(document.activeElement))(speedMenu.querySelector('[aria-checked=true]')||speedMenu.firstElementChild).focus({preventScroll:true});}});
speedMenu.addEventListener('click',e=>{const item=e.target.closest('[data-menu-speed]');if(!item)return;try{setPlaybackRate(Number(item.dataset.menuSpeed));closeSpeedMenu(true);}catch(error){fail(error);}});
speedMenu.addEventListener('keydown',e=>{
 e.stopPropagation();if(e.isComposing||composing)return;
 if(e.key==='Tab'){closeSpeedMenu(true);return;}
 const items=$$('[data-menu-speed]'),at=items.indexOf(document.activeElement);
 if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();const next=e.key==='Home'?0:e.key==='End'?items.length-1:(at+(e.key==='ArrowDown'?1:-1)+items.length)%items.length;items[next].focus();}
 else if(['Enter',' '].includes(e.key)){e.preventDefault();if(!e.repeat&&at>=0)items[at].click();}
});
$('#moreSpeed').setAttribute('popovertarget','speedMenu');
$('#moreSpeed').addEventListener('keydown',e=>{if(['ArrowDown','ArrowUp'].includes(e.key)&&!e.altKey&&!e.ctrlKey&&!e.metaKey){e.preventDefault();e.stopPropagation();try{openSpeedMenu(e.key==='ArrowDown'?'first':'last');}catch(error){fail(error);}}});
window.addEventListener('resize',positionSpeedMenu);
$('#pauseEdit').onchange=e=>{if(!doc)return;doc.preferences.pauseOnEdit=e.target.checked;changed();};$('#rewind').onchange=e=>{if(!doc)return;doc.preferences.rewind=Math.max(0,Math.min(15,Number(e.target.value)||0));e.target.value=doc.preferences.rewind;changed();updatePlayerState();};
function historyAction(back){requireDoc();if(composing||summaries.isComposing())return;const saved=getSelectionRange()||selection;const from=back?undo:redo,to=back?redo:undo;if(!from.length)return;to.push(structuredClone({name:doc.name,summary:doc.summary,blocks:doc.blocks,notes:doc.notes,speakers:doc.speakers,checkpoint:doc.checkpoint,convention:doc.convention,caseId:doc.caseId,interview:doc.interview,projectId:doc.projectId,reviewer:doc.reviewer,sharingRules:doc.sharingRules}));Object.assign(doc,from.pop());if(doc.caseId&&!research.getProjects().find(p=>p.id===doc.projectId)?.cases.some(c=>c.id===doc.caseId))doc.caseId=null;$('#filename').textContent=doc.name;repairReferences(doc);changed(back?'undo':'redo');renderBlocks();renderSide();if(saved)restoreEditorSelection(doc.blocks.some(b=>b.id===saved.blockId)?saved:{blockId:active=doc.blocks[0].id,start:0,end:0});}
on('#undo',()=>historyAction(true));on('#redo',()=>historyAction(false));
on('#smaller',()=>changeFont(-1));on('#larger',()=>changeFont(1));
on('#rememberPosition',rememberPosition);on('#returnPosition',returnPosition);
on('#nextPending',openPending);on('#verifyBlock',()=>markVerified());on('#markThrough',()=>markVerified(true));
on('#nextUnreviewed',()=>{requireDoc();const index=doc.blocks.findIndex(b=>b.id===active),ordered=[...doc.blocks.slice(index+1),...doc.blocks.slice(0,index+1)],b=ordered.find(b=>b.status==='unreviewed');if(b)jumpBlock(b.id);else notify('没有未校对段落。');});
on('#compareOriginal',openOriginal);on('#languageOpen',()=>{requireDoc();if(toolTask==='find')toolTask='terms';selectTab('tools');$('#languageNav').scrollIntoView({block:'start'});$('#languageNav [aria-pressed=true]').focus({preventScroll:true});});on('#cleanupOpen',()=>openToolSection('cleanupSection','fillerScan'));
on('#readingPlain',()=>changeReadingMode(false));on('#readingCards',()=>changeReadingMode(true));
$$('[data-tab]').forEach(e=>e.onclick=()=>selectTab(e.dataset.tab));
on('#viewMemos',()=>memos.view());
on('#openSummary',openSummary);
on('#interviewInfo',()=>libraryFileAction('interview',doc.id));
on('#sideToggle',()=>setPanel('side',$('.shell').classList.contains('hide-side')));
on('#libraryClose',()=>setPanel('library',false,{returnFocus:true}));
on('#inspectorClose',()=>setPanel('side',false,{returnFocus:true}));
on('#libraryToggle',()=>setPanel('library',$('.shell').classList.contains('hide-library'),{remember:true}));
document.addEventListener('click',e=>{if(window.matchMedia('(max-width:1050px)').matches&&!$('.shell').classList.contains('hide-library')&&!e.target.closest('.library,#libraryToggle,#undoDelete'))setPanel('library',false);});
document.addEventListener('keydown',e=>{if(e.key!=='Escape'||$('#modal').open||e.isComposing||composing)return;
 const menu=document.querySelector('.paragraph-more[open]');
 if(speedMenu.matches(':popover-open'))closeSpeedMenu(true);
 else if(menu){menu.open=false;menu.querySelector('summary').focus();}
 else if(!$('#playerOptionsPane').hidden)closePlayerOptions(true);
 else if(window.matchMedia('(max-width:1050px)').matches&&!$('.shell').classList.contains('hide-library'))setPanel('library',false,{returnFocus:true});
 else if(window.matchMedia('(max-width:1050px)').matches&&!$('.shell').classList.contains('hide-side'))setPanel('side',false,{returnFocus:true});
 else return;
 e.preventDefault();e.stopImmediatePropagation();
},true);
$('#saved').addEventListener('keydown',e=>{if($('#saved').classList.contains('error')&&['Enter',' '].includes(e.key)){e.preventDefault();$('#saved').click();}});
on('#resumeFollow',()=>{followSuspended=false;updatePlayerState();followPlayback();});
function suspendFollow(){if(doc?.preferences.follow){followSuspended=true;updatePlayerState();}}
$('#documentScroll').addEventListener('wheel',suspendFollow,{passive:true});
$('#documentScroll').addEventListener('touchmove',suspendFollow,{passive:true});
$('#documentScroll').addEventListener('pointerdown',e=>{if(e.target===$('#documentScroll'))suspendFollow();});
$('#documentScroll').addEventListener('keydown',e=>{if(!e.target.closest('.editor')&&['PageUp','PageDown','Home','End','ArrowUp','ArrowDown'].includes(e.key))suspendFollow();});
let compactLayout=window.matchMedia('(max-width:1050px)').matches;
window.addEventListener('resize',()=>{const compact=window.matchMedia('(max-width:1050px)').matches;if(compact!==compactLayout){compactLayout=compact;$('.shell').classList.toggle('hide-library',compact||settings?.libraryVisible!==true);syncPanels();}});
new ResizeObserver(()=>{document.querySelector('main').style.setProperty('--player-height',$('.player').getBoundingClientRect().height+'px');}).observe($('.player'));
document.addEventListener('click',e=>$$('.paragraph-more[open]').forEach(menu=>{if(!menu.contains(e.target))menu.open=false;}));$('#saved').onclick=()=>save().then(()=>{if($('#notice').classList.contains('error'))notify('进度已保存。',{force:true});}).catch(fail);$('#documentScroll').addEventListener('scroll',()=>{if(doc){doc.cursor={blockId:active,scroll:$('#documentScroll').scrollTop};}},{passive:true});
on('#help',()=>modal('快捷键与使用说明','<p>⌘ / Ctrl ＋ O：打开文件<br>⌘ / Ctrl ＋ S：立即保存<br>⌘ / Ctrl ＋ F：查找文字（Enter 下一处，Shift Enter 上一处）<br>⌘ / Ctrl ＋ Z：撤销<br>⌘ / Ctrl ＋ Shift ＋ Z：重做<br>⌘ / Ctrl ＋ Enter：完成修改并续播<br>⌘ / Ctrl ＋ Shift ＋ J：段落时间设为当前播放时间<br>⌘ / Ctrl ＋ Shift ＋ N：写研究笔记<br>选中文字：悬浮条可记笔记、标疑点、复制；Alt F10 聚焦悬浮条<br>笔记输入区 ⌘ / Ctrl ＋ Enter：保存并返回正文<br>正文底部悬浮随手记：Enter 记录，音频继续播放<br>⌘ / Ctrl ＋ Shift ＋ U：标记所选文字疑点<br>Alt ＋ 1 / 2：指定说话人<br>Esc：暂停 / 播放（正文内也可用；优先关闭菜单和对话框）<br>Alt ＋ ← / →：按播放区设置后退 / 前进<br>Alt ＋ ↓ / ↑：按播放区步长降低 / 提高倍速<br>空格、左右箭头：编辑区外控制播放；正文内空格正常输入<br>Enter：拆段，播放时记录当前时间；Shift ＋ Enter：段内换行<br>段首按一次 Backspace：接回上一段；空段直接删除（可撤销，长按不连续合段）</p><p class="hint">时间格式支持 HH:MM:SS 和 MM:SS。E2-1  00:01:18 这种行会识别说话人和时间。Shift 拖动波形选择循环范围。开启“文稿滚动播放”后按段落时间滚动，正文聚焦时暂缓滚动。原稿保留在本地，校对进度保存在本机，下次从侧栏打开即可继续。</p>','知道了'));
window.addEventListener('keydown',e=>{if(e.defaultPrevented||e.isComposing||composing||(memos.isComposing()||quickMemos.isComposing())||$('#modal').open)return;const mod=e.ctrlKey||e.metaKey,k=e.key.toLowerCase();const input=e.target.closest('input,textarea,select,[contenteditable]');let action=null;if(mod&&k==='o')action=openText;else if(mod&&k==='s')action=save;else if(mod&&k==='z'){if(input&&!e.target.closest('.editor,.revision-copy'))return;action=()=>historyAction(!e.shiftKey);}else if(mod&&k==='f')action=openFind;else if(mod&&k===',')action=showSettings;else if(settings?.shortcuts===false)return;else if(mod&&e.key==='Enter')action=resume;else if(e.key==='Escape'&&(!input||e.target.closest('.editor,.revision-copy')))action=play;else if(e.altKey&&!mod&&['ArrowLeft','ArrowRight'].includes(e.key))action=()=>seekTo(audio.currentTime+(e.key==='ArrowLeft'?-playbackSteps(settings).playerBack:playbackSteps(settings).playerForward));else if(e.altKey&&!mod&&['ArrowUp','ArrowDown'].includes(e.key))action=()=>setPlaybackRate(steppedRate(audio.playbackRate,(e.key==='ArrowUp'?1:-1)*playbackSteps(settings).playerRate));else if(mod&&e.shiftKey&&k==='j')action=()=>stampCurrent(active);else if(mod&&e.shiftKey&&k==='n')action=()=>addNote();else if(mod&&e.shiftKey&&k==='u')action=()=>addIssue();else if(e.altKey&&['1','2'].includes(k)&&doc){action=()=>{const b=doc.blocks.find(b=>b.id===active),s=doc.speakers[Number(k)-1];if(b&&s){remember();b.speaker=s;changed();updateBlockMetadata(b.id);}};}else if(!input){if(e.key===' '||e.key==='Escape')action=play;if(e.key==='ArrowLeft')action=()=>seekTo(audio.currentTime-playbackSteps(settings).playerBack);if(e.key==='ArrowRight')action=()=>seekTo(audio.currentTime+playbackSteps(settings).playerForward);}if(action){e.preventDefault();if(e.repeat)return;Promise.resolve().then(action).catch(fail);}});
window.addEventListener('edit-command',e=>{const input=document.activeElement?.closest('input,textarea,select,[contenteditable]');if(input&&!input.closest('.editor,.revision-copy'))api.editText(e.detail).catch(fail);else if(doc&&!$('#modal').open)historyAction(e.detail==='undo');});
window.addEventListener('prepare-close',async()=>{try{if(composing||summaries.isComposing()||(memos.isComposing()||quickMemos.isComposing()))throw Error('请完成当前中文输入后关闭');if(doc){doc.cursor={blockId:active,scroll:$('#documentScroll').scrollTop};dirty=true;}await save();window.closeReply(true);}catch(e){fail(e);window.closeReply(false);}});
window.addEventListener('unhandledrejection',e=>{e.preventDefault();fail(e.reason);});
function bindFileActions(){
 on('#newProject',()=>research.editProject(null));on('#projects',()=>research.showProjects());on('#convention',()=>research.showConvention());on('#addAnnotation',()=>research.annotationEditor());
 on('#emptyOpen',openText);on('#newOpen',openText);on('#newAudio',()=>$('#audioOpen').click());
 let creatingComposition=false;
 $('#newTranscriptForm').addEventListener('compositionstart',()=>creatingComposition=true);
 $('#newTranscriptForm').addEventListener('compositionend',()=>creatingComposition=false);
 $('#newTranscriptForm').addEventListener('keydown',e=>{if(e.key==='Enter'&&(e.isComposing||creatingComposition||e.keyCode===229))e.preventDefault();});
 $('#newTranscriptForm').addEventListener('submit',e=>{e.preventDefault();if(!creatingComposition)createInlineTranscript().catch(fail);});
 on('#new',()=>newTranscript());
 on('#saveNow',async()=>{requireDoc();if(!dirty)changed();await save();notify('进度已保存在本机。下次从侧栏打开，即可继续校对。');});
}
bindFileActions();
async function init(){if(window.matchMedia('(max-width:1050px)').matches)$('.shell').classList.add('hide-library');syncPanels();$$('[data-tab]').forEach(e=>{e.id='tab-'+e.dataset.tab;e.setAttribute('aria-controls','inspectorBody');});$('#inspectorBody').setAttribute('aria-labelledby','tab-'+tab);if(!api){notify('请使用 npm start 启动桌面版。');return;}settings=await api.settings();const seeded=withBuiltinFillers(settings);if(seeded!==settings){await api.saveSettings(seeded);settings=seeded;}setPlayerCompact(settings.focusMode===true||settings.playerCompact===true,false);syncFocusMode();await research.refresh();if(settings.focusMode===true||!window.matchMedia('(max-width:1050px)').matches&&settings.libraryVisible===false)$('.shell').classList.add('hide-library');syncPanels();await renderRecent();renderSide();drawWave();updateEnabled();const restored=sessionStorage.getItem('reloadDocument');sessionStorage.removeItem('reloadDocument');if(restored)await switchTo(()=>api.load(restored));if(!api.remove||!window.importDroppedFiles)notify('桌面接口已更新。请保存后关闭开发版，再运行 npm start，启用删除和拖拽导入。');}init().catch(fail);
const defaultPreferences={reviewStatus:false,font:18,pauseOnEdit:false,pauseOnMemo:false,rewind:2,rewindEnabled:true,alternate:false,autoStamp:true,follow:false,rememberPosition:true};
function createDoc(name,text,ext='txt'){const d=newDocument(name,text,ext);d.preferences={...defaultPreferences,...settings?.defaults};return d;}
let focusSnapshot=null;
function syncFocusMode(){
 const enabled=settings?.focusMode===true;$('.shell').classList.toggle('focus-mode',enabled);$('#focusMode').setAttribute('aria-pressed',String(enabled));$('#exitFocus').hidden=!enabled;$('#autoHideQuickMemo').checked=settings?.autoHideQuickMemo===true;
 $('.shell').classList.toggle('writing-full-memo',settings?.autoHideQuickMemo===true&&tab==='notes'&&!!$('#memoComposer')&&!$('#memoComposer').hidden);
}
async function toggleFocus(){
 documentMenus.close();const enabled=settings.focusMode!==true,next={...settings,focusMode:enabled};await api.saveSettings(next);settings=next;
 if(enabled){focusSnapshot={library:!$('.shell').classList.contains('hide-library'),side:!$('.shell').classList.contains('hide-side'),compact:$('.player').classList.contains('is-compact')};setPanel('library',false);setPanel('side',false);setPlayerCompact(true,false);}
 else{if(focusSnapshot){setPanel('library',focusSnapshot.library);setPanel('side',focusSnapshot.side);setPlayerCompact(focusSnapshot.compact,false);}else setPlayerCompact(settings.playerCompact===true,false);focusSnapshot=null;}
 syncFocusMode();notify(enabled?'已进入专注校对；可随时打开工具或退出专注。':'已恢复常用显示。');
}
on('#focusMode',toggleFocus);on('#exitFocus',toggleFocus);$('#autoHideQuickMemo').onchange=async e=>{const next={...settings,autoHideQuickMemo:e.target.checked};try{await api.saveSettings(next);settings=next;syncFocusMode();}catch(error){e.target.checked=settings.autoHideQuickMemo===true;fail(error);}};
async function showSettings(target=null){
 const hadWaveform=settings.waveform!==false,savedEditorSelection=getSelectionRange()||selection;
 const p={...defaultPreferences,...settings.defaults,...doc?.preferences};
 const fileScope=doc?'当前转写':'新转写默认';
 const scopeLabel=scope=>`<span class="setting-scope">${scope==='app'?'应用':fileScope}</span>`;
 const toggle=(name,label,checked,help='',scope='file')=>`<div class="setting-row"><label class="setting-copy" for="setting-${name}"><span class="setting-title"><strong>${label}</strong>${scopeLabel(scope)}</span>${help?`<span class="setting-help" id="setting-${name}-help">${help}</span>`:''}</label><input id="setting-${name}" name="${name}" type="checkbox" ${checked?'checked':''} aria-label="${label}" ${help?`aria-describedby="setting-${name}-help"`:''}></div>`;
 const number=(name,label,value,min,max,unit,scope='file',step=1)=>`<div class="setting-row setting-number"><label class="setting-copy" for="setting-${name}"><span class="setting-title"><strong>${label}</strong>${scopeLabel(scope)}</span></label><div class="setting-number-value"><input id="setting-${name}" name="${name}" type="number" min="${min}" max="${max}" step="${step}" required value="${value}" aria-label="${label}"><span>${unit}</span></div></div>`;
 const steps=playbackSteps(settings);
 const stepGroup=group=>playbackStepFields.filter(f=>f.group===group).map(f=>number(f.name,f.label,steps[f.name],f.min,f.max,f.unit,'app',f.step)).join('');
 const groups=[
  {id:'general',title:'通用',body:
   toggle('autosave','自动保存',settings.autosave!==false,'关闭后可用 ⌘ / Ctrl S 保存，退出时仍会保存。','app')+
   toggle('shortcuts','播放与校对快捷键',settings.shortcuts!==false,'文件操作和撤销快捷键始终可用。','app')},
  {id:'reading',title:'阅读与显示',body:
   toggle('paragraphCards','段落卡片',settings.paragraphCards!==false,'关闭后以连续文本显示完整原文，保留说话人、时间和其他标记。识别不准确时可使用此模式。','app')+
   number('font','正文字号',p.font,12,32,'px')+
   toggle('reviewStatus','显示逐段校对状态',p.reviewStatus,'关闭后仍可记住校对位置和标记问题。')},
  {id:'playback',title:'播放与回听',body:
   toggle('readingPlayback','正文两侧回听控制',settings.readingPlayback!==false,'左右按钮可前进、后退和调整倍速；窄窗口自动横向排列。','app')+
   toggle('waveform','显示音频波形',settings.waveform!==false,'关闭后保留简洁时间轴，节省解码资源。','app')+
   toggle('rememberPosition','恢复上次播放位置',p.rememberPosition!==false)+
   toggle('rewindEnabled','续播前稍微回退',p.rewindEnabled!==false,'从刚听过的内容接上，方便确认上下文。')+
   number('rewind','回退秒数',p.rewind,0,15,'秒')},
  {id:'readingSteps',title:'左右回听面板',body:stepGroup('reading')},
  {id:'playerSteps',title:'底部播放区',body:stepGroup('player')+'<p class="hint">方向键与 Alt 播放快捷键使用这组步进；快捷倍速选项仍可直接选择。</p>'},
  {id:'editing',title:'正文编辑',body:
   toggle('pauseOnEdit','修改正文时暂停',p.pauseOnEdit,'开始输入时暂停，完成后手动续播。')+
   toggle('autoStamp','新段落插入当前时间',p.autoStamp,'播放时始终记录回车时刻；此项同时用于暂停时拆段。')+
   toggle('alternate','新段落交替说话人',p.alternate,'仅在文件中设置两位说话人时生效。')},
  {id:'fillers',title:'语气词库',body:`<div class="setting-library"><label for="setting-fillerWords"><strong>语气词</strong>${scopeLabel('app')}</label><p id="fillerLibraryHelp" class="hint">保存在本机，所有转写项目共用。每行一个词语，保存时自动去重。词库更新不会自动修改文稿。</p><textarea id="setting-fillerWords" name="fillerWords" rows="7" ${target==='fillers'?'autofocus':''} aria-describedby="fillerLibraryHelp">${esc(settings.fillers.join('\n'))}</textarea></div>`},
  {id:'notes',title:'研究笔记',body:
   toggle('quickMemo','显示快捷随手记',settings.quickMemo!==false,'显示正文底部的随手记输入条；关闭后保留未提交草稿。','app')+
   toggle('memoBarrage','显示笔记弹幕',settings.memoBarrage!==false,'提交随手记后显示内容，回听到记录时间时再次浮现。','app')+
   toggle('pauseOnMemo','记笔记时自动暂停',p.pauseOnMemo,'提交笔记成功后自动继续播放；进入笔记前已暂停时保持暂停。')}
 ];
 const v=await modal('设置',`<div class="settings-page"><p class="settings-intro">${doc?`正在设置：<strong>${esc(doc.name)}</strong>。标为“当前转写”的选项仅影响这份文件。`:'标为“新转写默认”的选项用于之后新建的转写，已有文件保留各自偏好。'}<br>标为“应用”的选项对所有转写生效。</p><nav class="settings-nav" aria-label="设置分类">${groups.map(g=>`<button type="button" data-settings-target="${g.id}" aria-controls="settings-${g.id}">${g.title}</button>`).join('')}</nav>${groups.map(g=>`<section class="settings-group" id="settings-${g.id}" aria-labelledby="settings-heading-${g.id}"><h3 id="settings-heading-${g.id}" tabindex="-1">${g.title}</h3><div class="settings-group-body">${g.body}</div></section>`).join('')}${doc?'<label class="settings-defaults"><input name="useDefaults" type="checkbox"><span><strong>同时设为新转写默认值</strong><small>将本次的“当前转写”选项用于之后新建的转写。</small></span></label>':''}<p class="settings-footer">语气词库用于所有转写；术语和常用标记可在整理面板管理。</p></div>`,'保存设置',{wide:true,setup:()=>{
  for(const button of $$('[data-settings-target]'))button.onclick=()=>{
   const section=$('#settings-'+button.dataset.settingsTarget);
   section.querySelector('h3').focus({preventScroll:true});section.scrollIntoView({block:'start'});
  };
  const syncRewind=()=>$('#setting-rewind').disabled=!$('#setting-rewindEnabled').checked;
  $('#setting-rewindEnabled').addEventListener('change',syncRewind);syncRewind();
  if(target==='fillers'){const section=$('#settings-fillers');section.scrollIntoView({block:'start'});$('#setting-fillerWords').focus({preventScroll:true});}
 },commit:async v=>{
  const prefs={...p,reviewStatus:v.reviewStatus,pauseOnEdit:v.pauseOnEdit,pauseOnMemo:v.pauseOnMemo,rewindEnabled:v.rewindEnabled,rewind:Math.max(0,Math.min(15,Number(v.rewind)||0)),alternate:v.alternate,autoStamp:v.autoStamp,rememberPosition:v.rememberPosition,font:Math.max(12,Math.min(32,Number(v.font)||18))};
  const next={...settings,playbackSteps:Object.fromEntries(playbackStepFields.map(f=>[f.name,Number(v[f.name])])),fillers:[...new Set(v.fillerWords.split(/\r?\n/).map(s=>s.trim()).filter(Boolean))]};
  for(const key of ['autosave','paragraphCards','waveform','readingPlayback','shortcuts','quickMemo','memoBarrage'])next[key]=v[key];
  if(!doc||v.useDefaults)next.defaults=prefs;
  // Persist before committing any live settings or document preferences. A
  // failed application write leaves this form and the editor unchanged.
  await api.saveSettings(next);
  try{
   if(doc&&next.autosave!==false){
    await save();const copy=structuredClone(doc);copy.preferences=prefs;copy.updatedAt=Date.now();
    const job=saveQueue.catch(()=>{}).then(()=>api.save(copy));saveQueue=job;await job;
   }
  }catch(error){
   saveQueue=saveQueue.catch(()=>{});
   try{await api.saveSettings(settings);}catch(rollback){throw Error('当前转写的设置未能写入；应用设置已写入，但恢复原设置失败。请重试保存设置。'+error.message+'；'+rollback.message);}
   throw error;
  }
  // Finish the live-state handoff while the modal still owns input. Once it
  // closes, later synchronization must not overwrite newly entered memo text.
  settings=next;syncPlaybackSteps();syncSaveCopy();$('.shell').classList.toggle('plain-transcript',!settings.paragraphCards);readingControls.sync();quickMemos.sync();memoBarrage.sync();
  if(!prefs.pauseOnMemo)memos.stopPlaybackSession();
  if(doc){doc.preferences=prefs;$('#pauseEdit').checked=prefs.pauseOnEdit;$('#rewind').value=prefs.rewind;changed();renderBlocks();hits=[];renderSide();}
  if(!settings.autosave){clearTimeout(timer);clearTimeout(maxTimer);maxTimer=null;}
 }});
 if(!v)return;if(savedEditorSelection&&doc)restoreEditorSelection(savedEditorSelection);
 if(doc?.audio&&hadWaveform!==(settings.waveform!==false)){const playing=!audio.paused;doc.playback.time=audio.currentTime;audio.pause();await attachAudio(playing);}
 notify(doc&&settings.autosave===false?'应用设置已保存；当前转写的设置请随进度一起保存。':'设置已保存。');
}
async function showAbout(){const info=await api.appInfo();await modal('关于',`<div class="about-page"><div class="about-hero"><span class="brand-mark"><img src="assets/logo.svg" width="66" height="66" alt="" draggable="false"></span><h2>CC转写校对助手</h2><p>版本 ${esc(info.version)} (${esc(info.date)}) · Build ${esc(info.build)}</p><details><summary>更新日志</summary><div class="release-note"><h3>0.3.1 · 2026 年 12 月 26 日</h3><ul><li>以 CC转写校对助手（CC Transcript Assistant）开源发布，macOS 使用系统标题栏。</li></ul><h3>0.3.0 · 2026 年 11 月 13 日</h3><ul><li>新增项目个案和访谈信息，可按受访者组织多次访谈并检索、导出个案总结汇总。</li><li>新增文稿总结、提示模板和本机草稿恢复，支持单独导出或附在文稿导出中。</li><li>新增疑点片段循环回听、临时范围与倍速调整，以及稍后集中回听筛选；保存范围需要明确操作。</li><li>新增“已核查，保留不确定”状态，保留正文和核查依据，并在交付检查及导出中区分。</li><li>扩展备份、恢复与项目整理，保留个案和总结；旧格式仍可读取，新格式数据应使用新版打开。</li><li>改进波形处理、保存与恢复流程，以及界面和工作流的稳定性。</li></ul></div><div class="release-note"><h3>0.2.0 · 2026 年 11 月 2 日</h3><ul><li>新增可编辑的修订模式：显示相对于导入原稿的增删痕迹，支持逐处定位、撤回修改及撤销重做。</li><li>新增“Word · 保留修订”导出，可在 Word 中继续接受或拒绝修改；普通 Word 和 TXT 仍导出当前正文。</li><li>“语言规整”集中提供统一用词、语气词、标点与空白整理，先预览再选择应用。</li><li>新增共用语气词库管理、词条搜索及批量勾选；更新词库不会自动改写文稿。</li><li>新增说话人标签预览与批量指定，未指定说话人的段落收起选择框，保留原稿并支持撤销。</li><li>新增正文左右回听面板与可折叠的底部播放器；前进、后退秒数及倍速步长可分别设置。</li><li>“文稿跟随播放”更名为“文稿滚动播放”，开关与“恢复跟随”移到正文工具栏，播放器收起后仍可操作。</li><li>优化正文工具栏、显示设置、保存时间提示、浮层与窄窗口布局，并支持减少动态效果偏好。</li></ul></div><div class="release-note"><h3>0.1.0 · 2026 年 10 月 29 日</h3><p>单文件进度与自动恢复；逐段核验、说话人、时间戳笔记；原稿对照与恢复点；语气词和术语预览整理；时间标记、波形、循环播放；可选编辑暂停与续播。</p></div></details></div><div class="about-card"><h3>使用指南</h3><p>打开转写文本，关联音频，逐段校对。文件修改和笔记默认自动保存在本机，下次从侧栏打开即可继续；也可点击“保存进度”或按 ⌘ / Ctrl S 立即保存。</p><p class="hint">正文中的时间可点击跳转。支持 E2-1  00:01:18、SRT 与 VTT。普通文本没有逐词音频对齐。</p></div><div class="about-card"><h3>开发者 @Charlieliucc</h3><p class="muted">GitHub</p><button type="button" id="githubLink" class="text-link">CC Transcript Assistant ↗</button><hr><p class="muted">邮箱</p><button type="button" id="emailLink" class="text-link">charlieliucc@outlook.com ↗</button></div><div class="about-card"><h3>隐私与致谢</h3><p>音频、文本和笔记在本地处理。仅在主动点击开发者链接时打开外部应用。</p><p class="hint">使用 Electron、Mammoth、docx、jsdiff 与 esbuild。感谢开源社区。</p><p class="hint">Electron ${esc(info.electron)} · ${esc(info.platform)}<br>MIT License · 开源版，安装包未经开发者签名。</p></div></div>`,'关闭');}
on('#settings',showSettings);on('#about',showAbout);document.addEventListener('click',e=>{if(e.target.id==='githubLink')api.openLink('github').catch(fail);if(e.target.id==='emailLink')api.openLink('email').catch(fail);});
window.addEventListener('app-page',e=>{if($('#modal').open)return;if(e.detail==='settings')showSettings().catch(fail);if(e.detail==='about')$('#about').click();});

function closePlayerOptions(returnFocus=false){$('#playerOptionsPane').hidden=true;$('#playerOptions').setAttribute('aria-expanded','false');if(returnFocus)$('#playerOptions').focus({preventScroll:true});}
on('#playerOptions',()=>{if(!$('#playerOptionsPane').hidden){closePlayerOptions(true);return;}$('#playerOptionsPane').hidden=false;$('#playerOptions').setAttribute('aria-expanded','true');$('#pauseEdit').focus({preventScroll:true});});on('#playerOptionsClose',()=>closePlayerOptions(true));on('#findOpen',openFind);
document.addEventListener('click',e=>{if(!$('#playerOptionsPane').hidden&&!e.target.closest('#playerOptionsPane,#playerOptions'))closePlayerOptions();});on('#compactResume',resume);

on('#workflowAudio',()=>$('#audioOpen').click());on('#emptyAudio',()=>$('#audioOpen').click());

window.addEventListener('prepare-reload',async()=>{try{if(composing||summaries.isComposing()||(memos.isComposing()||quickMemos.isComposing()))throw Error('请先完成当前中文输入');if(doc){doc.cursor={blockId:active,scroll:$('#documentScroll').scrollTop};dirty=true;}await save();if(doc)sessionStorage.setItem('reloadDocument',doc.id);window.reloadReply();}catch(e){fail(e);}});

function importAudio(meta){return documentAction(()=>importAudioDocument(meta));}
async function importAudioDocument(meta){editPaused=false;if(!doc)await switchDocument(async()=>applyNewTranscriptProject(createDoc(meta.name.replace(/\.[^.]+$/,'')+'.txt','')));audio.pause();doc.audio=meta;delete doc.audioManifest;loop=null;$('#loopInfo').textContent='';syncLoop();changed();await attachAudio();updateProgress();}
let dragDepth=0;
const dropping=e=>[...(e.dataTransfer?.types||[])].includes('Files');
window.addEventListener('dragenter',e=>{if(!dropping(e))return;e.preventDefault();if($('#modal').open)return;dragDepth++;$('#dropOverlay').hidden=false;});
window.addEventListener('dragover',e=>{if(!dropping(e))return;e.preventDefault();if(e.dataTransfer)e.dataTransfer.dropEffect=$('#modal').open?'none':'copy';});
window.addEventListener('dragleave',e=>{if(!dropping(e))return;e.preventDefault();dragDepth=Math.max(0,dragDepth-1);if(!dragDepth)$('#dropOverlay').hidden=true;});
window.addEventListener('drop',e=>{
 if(!dropping(e))return;e.preventDefault();dragDepth=0;$('#dropOverlay').hidden=true;if($('#modal').open)return;
 // Capture native File objects now; process consecutive drops in the document queue.
 const files=[...e.dataTransfer.files];
 documentAction(async()=>{
  if($('#modal').open)throw Error('请先完成当前对话框，再拖入文件');
  if(!window.importDroppedFiles)throw Error('拖拽导入需要重启新版开发进程');
  notify('正在导入拖入的文件…');
  const result=await window.importDroppedFiles(files);
  if(result.progress)await switchDocument(async()=>result.progress);
  if(result.text&&!await openTextDocument(result.text,{completeAudioDocument:!result.audio})){notify('已取消导入，原校对稿保持不变。');return;}
  if(result.audio)await importAudioDocument(result.audio);
  await save();notify('已导入'+(result.text||result.progress?'转写文本':'')+(result.audio?(result.text||result.progress?'和':'')+'音频':'')+'，可以开始校对。');
 }).catch(fail);
});
