import {summaryTemplate,summaryText} from './case-study.mjs';

export function summaryUI(ctx) {
 const {$,esc}=ctx;let composing=false;
 const key=id=>'transcript-summary-draft:'+id;
 function readDraft(doc){try{const raw=localStorage.getItem(key(doc.id));if(!raw)return null;const draft=JSON.parse(raw);return typeof draft.text==='string'&&draft.text.length<=200000?draft:null;}catch{ctx.fail(Error('总结草稿恢复失败，请检查本机存储空间。'));return null;}}
 function saved(doc,summary){
  try{const draft=readDraft(doc);if(draft?.text===summary?.text)localStorage.removeItem(key(doc.id));}catch{ctx.fail(Error('总结已保存，草稿缓存暂未清理。'));}
  if(ctx.getDocument()===doc&&$('#summarySaveState'))$('#summarySaveState').textContent=doc.summary.text===summary?.text?'已保存到本机':'有新的修改等待保存';
 }
 function render(){
  const doc=ctx.getDocument(),draft=readDraft(doc),recovery=draft&&draft.text!==doc.summary.text;
  $('#inspectorBody').innerHTML=`<section class="summary-workspace" aria-label="文稿总结">
   <div class="summary-heading"><div><span class="eyebrow">SUMMARY</span><h3>文稿总结</h3></div><button id="summaryExport" class="quiet" ${doc.summary.text.trim()?'':'disabled'}>导出…</button></div>
   <p class="summary-intro">写下这次访谈的重点，留待下一次回看。</p>${!doc.caseId&&doc.caseOrigin?`<p class="hint summary-origin">原个案：${esc([doc.caseOrigin.projectName,doc.caseOrigin.code,doc.caseOrigin.name].filter(Boolean).join(' · '))}（来源记录）</p>`:''}
   ${recovery?`<div class="summary-recovery" role="status"><strong>发现本机恢复草稿</strong><details><summary>查看草稿</summary><p class="preserve-lines">${esc(draft.text)||'（空总结）'}</p></details><div class="row"><button id="summaryRestore">恢复草稿</button><button id="summaryKeep" class="quiet">保留当前总结</button></div></div>`:''}
   <div class="summary-editor-tools"><button id="summaryTemplate" class="text-link">＋ 插入提示模板</button><span id="summaryCount">${Array.from(doc.summary.text).length} 字</span></div>
   <label class="sr-only" for="summaryText">自由撰写文稿总结</label><textarea id="summaryText" data-summary-field maxlength="200000" placeholder="这次访谈主要谈了什么？哪些细节、变化或后续问题值得记住？">${esc(doc.summary.text)}</textarea>
   <div class="summary-footer"><p id="summarySaveState" role="status">${ctx.isManualSave()?'手动保存模式 · ⌘ / Ctrl S':doc.summary.updatedAt?'修改后自动保存到本机':'可留空，随时回来继续写'}</p><button id="summarySave">保存总结</button></div>
   <p class="hint">总结独立于正文与研究笔记；导出文稿时可选择附带。</p>
  </section>`;
  const field=$('#summaryText');
  const input=()=>{
   if(!composing)doc.summary={text:field.value,updatedAt:Date.now()};
   try{localStorage.setItem(key(doc.id),JSON.stringify({text:field.value,at:Date.now()}));}catch{ctx.fail(Error('总结草稿暂存失败，当前输入仍保留，请保存总结。'));}
   $('#summaryCount').textContent=Array.from(field.value).length+' 字';$('#summaryExport').disabled=!field.value.trim();
   $('#summarySaveState').textContent=ctx.isManualSave()?'草稿已在本机暂存 · ⌘ / Ctrl S 保存':'草稿已在本机暂存 · 等待保存';
   if(!composing)ctx.changed('summary.edit');
  };
  field.addEventListener('compositionstart',()=>composing=true);
  field.addEventListener('compositionend',()=>{composing=false;input();});
  field.addEventListener('input',input);
  // Keep Enter and native text undo local to this editor; document shortcuts still save.
  field.addEventListener('keydown',e=>{if((e.metaKey||e.ctrlKey)&&['z','Enter'].includes(e.key)){if(e.key==='Enter'){e.preventDefault();if(!composing)ctx.save().catch(ctx.fail);}e.stopPropagation();}});
  $('#summarySave').onclick=async()=>{if(composing)return;try{await ctx.save();saved(doc,doc.summary);}catch(e){$('#summarySaveState').textContent='保存失败 · 输入与草稿已保留，请重试';ctx.fail(e);}};
  $('#summaryTemplate').onclick=()=>{if(composing)return;field.focus();const at=field.selectionEnd,before=field.value,prefix=at&&field.value[at-1]!=='\n'?'\n\n':'';field.setSelectionRange(at,at);document.execCommand('insertText',false,prefix+summaryTemplate);if(field.value===before){field.setRangeText(prefix+summaryTemplate,at,at,'end');input();}};
  $('#summaryRestore')?.addEventListener('click',()=>{field.value=draft.text;input();$('.summary-recovery').remove();field.focus();});
  $('#summaryKeep')?.addEventListener('click',()=>{try{localStorage.removeItem(key(doc.id));$('.summary-recovery').remove();}catch(e){ctx.fail(e);}});
  $('#summaryExport').onclick=async()=>{if(composing)return;try{const v=await ctx.modal('导出文稿总结','<label>格式<select name="format"><option value="docx">Word (.docx)</option><option value="txt">纯文本 (.txt)</option></select></label>','导出');if(v)await ctx.exportFile(summaryText(doc),doc.name.replace(/\.[^.]+$/,'')+'_总结',v.format);}catch(e){ctx.fail(e);}};
 }
 return {render,saved,isComposing:()=>composing};
}
