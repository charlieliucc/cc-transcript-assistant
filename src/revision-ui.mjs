import {documentRevisions} from './revisions.mjs';

// DOM offsets always refer to the accepted text: deleted runs are evidence,
// never part of the editable value or the clipboard.
export function revisionUI(ctx){
 const {root,toggle,esc}=ctx;let enabled=false,model=null,index=0,documentId=null,signature=null,locations=[],composing=false,editing=false;
 const value=el=>{const copy=el.cloneNode(true);copy.querySelectorAll('del').forEach(n=>n.remove());return copy.textContent;};
 function offset(ed,node,at){const r=document.createRange();r.selectNodeContents(ed);r.setEnd(node,at);const box=document.createElement('div');box.append(r.cloneContents());return value(box).length;}
 function selection(ed){const s=getSelection();if(!s.rangeCount||!ed.contains(s.anchorNode)||!ed.contains(s.focusNode))return null;const r=s.getRangeAt(0);return {start:offset(ed,r.startContainer,r.startOffset),end:offset(ed,r.endContainer,r.endOffset)};}
 function restore(si,start,end=start){const ed=root.querySelector(`[data-section="${si}"]`);if(!ed)return;ed.focus({preventScroll:true});const point=at=>{const w=document.createTreeWalker(ed,NodeFilter.SHOW_TEXT,{acceptNode:n=>n.parentElement.closest('del')?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT});let n,last;while((n=w.nextNode())){last=n;if(at<=n.length)return [n,at];at-=n.length;}return last?[last,last.length]:[ed,0];};const r=document.createRange();r.setStart(...point(start));r.setEnd(...point(end));getSelection().removeAllRanges();getSelection().addRange(r);}
 function setEnabled(v){if(composing||ctx.isComposing())return;if(v&&!ctx.getDocument())return;enabled=v;signature=null;ctx.hideSelection();sync();if(enabled)restore(0,0);else ctx.returnToEditor();}
 function select(scroll=false){root.querySelectorAll('[data-revision]').forEach((el,i)=>{el.classList.toggle('is-selected',i===index);el.setAttribute('aria-current',String(i===index));});const status=root.querySelector('#revisionCount');if(status)status.textContent=locations.length?`${index+1} / ${locations.length} 处修改`:'没有文字修改';if(scroll)root.querySelector(`[data-revision="${index}"]`)?.scrollIntoView({block:'center'});}
 function edit(si,text,caret){try{if(text===model.sections[si].after)return;editing=true;ctx.edit(model,si,text);editing=false;signature=null;sync();restore(si,caret);}catch(e){editing=false;ctx.fail(e);signature=null;sync();}}
 function insert(ed,text,range=selection(ed)){if(!range)return;const si=Number(ed.dataset.section),before=model.sections[si].after;edit(si,before.slice(0,range.start)+text+before.slice(range.end),range.start+text.length);}
 function bind(ed){
  ed.addEventListener('beforeinput',e=>{if(composing||e.isComposing)return;const r=selection(ed);if(!r)return;const t=e.inputType,before=model.sections[Number(ed.dataset.section)].after;
   if(t.startsWith('insert')||t.startsWith('delete'))ctx.beforeEdit?.();
   if(['insertText','insertReplacementText','insertParagraph','insertLineBreak'].includes(t)){e.preventDefault();insert(ed,t==='insertParagraph'||t==='insertLineBreak'?'\n':e.data??'',r);}
   else if(t.startsWith('delete')){e.preventDefault();if(r.start===r.end){if(t.includes('Backward')){const left=before.slice(0,r.start);r.start-=t.includes('Word')?(left.match(/\s*\S+\s*$/u)?.[0].length||0):([...left].at(-1)?.length||0);}else{const right=before.slice(r.end);r.end+=t.includes('Word')?(right.match(/^\s*\S+\s*/u)?.[0].length||0):([...right][0]?.length||0);}}insert(ed,'',r);}
   else if(t.startsWith('format')||t==='insertFromDrop')e.preventDefault();
  });
  ed.addEventListener('input',()=>{if(composing)return;const r=selection(ed);edit(Number(ed.dataset.section),value(ed),r?.start??0);});
  ed.addEventListener('compositionstart',()=>{ctx.beforeEdit?.();composing=true;ctx.composition(true);});
  ed.addEventListener('compositionend',()=>{composing=false;ctx.composition(false);const r=selection(ed);edit(Number(ed.dataset.section),value(ed),r?.start??0);});
  ed.addEventListener('paste',e=>{if(composing)return;e.preventDefault();insert(ed,e.clipboardData.getData('text/plain').replace(/\r\n?/g,'\n'));});
  for(const type of ['copy','cut'])ed.addEventListener(type,e=>{const r=selection(ed);if(!r)return;e.preventDefault();e.clipboardData.setData('text/plain',model.sections[Number(ed.dataset.section)].after.slice(r.start,r.end));if(type==='cut')insert(ed,'',r);});
 }
 function sync(){
  const doc=ctx.getDocument();if(documentId!==doc?.id){enabled=false;signature=null;documentId=doc?.id;index=0;}
  toggle.disabled=!doc;toggle.setAttribute('aria-pressed',String(enabled));root.hidden=!enabled;ctx.setVisible(enabled);if(!enabled||!doc||composing||editing)return;
  const next=JSON.stringify([doc.originalText,doc.blocks.map(b=>[b.id,b.text,b.original,b.plainPrefix,b.plainSuffix,b.plainBody])]);if(signature===next)return;
  const focused=document.activeElement?.closest('[data-section]'),saved=focused&&selection(focused),si=focused?.dataset.section;
  signature=next;model=documentRevisions(doc);locations=[];
  const content=model.sections.map((section,si)=>`<div class="revision-copy" data-section="${si}" contenteditable="true" role="textbox" aria-multiline="true" aria-label="修订正文 ${si+1}" spellcheck="false">${section.segments.map(part=>{if(!part.change)return esc(part.text);const c=part.change,at=locations.length;locations.push([si,c.index]);return `<span class="revision-change" data-revision="${at}"><del contenteditable="false" aria-label="删除">${esc(c.removed)}</del><ins aria-label="新增">${esc(c.added)}</ins></span>`;}).join('')}</div>`).join('');
  index=Math.min(index,Math.max(0,locations.length-1));
  root.innerHTML=`<div class="revision-heading"><h3>修订模式 · 可直接编辑</h3><button id="revisionExit">关闭修订显示</button></div><p class="hint">直接输入、删除或替换文字，增删相对于导入原稿显示。导出 Word 可保留可接受、可拒绝的修订。</p><div class="revision-actions"><button id="revisionPrevious" ${locations.length?'':'disabled'} aria-label="上一处修改">↑</button><button id="revisionNext" ${locations.length?'':'disabled'} aria-label="下一处修改">↓</button><span id="revisionCount" role="status"></span><button id="revisionRevert" ${locations.length?'':'disabled'}>撤回这处修改</button></div>${content}`;
  root.querySelector('#revisionExit').onclick=()=>setEnabled(false);
  root.querySelector('#revisionPrevious').onclick=()=>{index=(index-1+locations.length)%locations.length;select(true);};root.querySelector('#revisionNext').onclick=()=>{index=(index+1)%locations.length;select(true);};
  root.querySelector('#revisionRevert').onclick=()=>{try{const [si,ci]=locations[index];ctx.revert(model,si,ci);signature=null;sync();select(true);}catch(e){ctx.fail(e);}};
  root.querySelectorAll('[data-revision]').forEach(el=>el.onclick=()=>{index=Number(el.dataset.revision);select();});root.querySelectorAll('[data-section]').forEach(bind);select();if(saved)restore(si,saved.start,saved.end);
 }
 toggle.addEventListener('click',()=>setEnabled(!enabled));return {sync,isEnabled:()=>enabled,close:()=>setEnabled(false)};
}
