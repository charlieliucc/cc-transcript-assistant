// A contextual toolbar only for complete selections inside one transcript block.
// Capturing the range before moving focus keeps both mouse and keyboard actions
// attached to the exact occurrence, including repeated quotations.
export function selectionTools(ctx){
 const root=document.createElement('div');root.id='selectionToolbar';root.className='selection-toolbar';root.setAttribute('popover','manual');root.setAttribute('role','toolbar');root.setAttribute('aria-label','所选正文操作');
 root.innerHTML=`<button data-selection-action="memo" class="selection-memo">${ctx.icon('note')}记笔记</button><button data-selection-action="issue">${ctx.icon('flag')}标记问题</button><span class="selection-divider"></span><button data-selection-action="copy">复制</button><button id="selectionMore" aria-label="更多所选文字操作" aria-expanded="false">···</button><div class="selection-more" hidden><button data-selection-action="cut">剪切</button><button data-selection-action="paste">粘贴并替换所选文字</button><button data-selection-action="annotation">添加转写标注…</button></div>`;
 document.body.append(root);let captured=null,dragging=false,frame=0,suppressed=false;
 const visible=()=>root.matches(':popover-open');
 function hide(){if(visible())root.hidePopover();root.querySelector('.selection-more').hidden=true;root.querySelector('#selectionMore').setAttribute('aria-expanded','false');}
 function show(){
  frame=0;if(dragging||suppressed||ctx.isComposing()||!ctx.getDocument()||document.querySelector('#modal').open)return hide();
  const s=ctx.getSelection();if(!s?.text.trim()||s.crossBlock)return hide();
  const sel=getSelection();if(!sel.rangeCount)return hide();
  const range=sel.getRangeAt(0),rects=[...range.getClientRects()].filter(r=>r.width&&r.height),view=document.querySelector('#documentScroll').getBoundingClientRect();
  const first=rects.find(r=>r.bottom>view.top&&r.top<view.bottom);if(!first)return hide();
  captured=structuredClone(s);if(!visible())root.showPopover();
  const width=root.offsetWidth,height=40,anchor=first.top-height-9>=view.top?first.top-height-9:Math.min(view.bottom-height-4,first.bottom+9);
  root.style.left=Math.max(8,Math.min(window.innerWidth-width-8,first.left+Math.min(first.width,160)/2-width/2))+'px';root.style.top=Math.max(view.top+4,anchor)+'px';
  root.style.setProperty('--popover-origin',`${Math.max(0,Math.min(width,first.left+Math.min(first.width,160)/2-parseFloat(root.style.left)))}px ${anchor<first.top?'bottom':'top'}`);
  root.style.setProperty('--popover-shift',anchor<first.top?'4px':'-4px');
 }
 function schedule(){cancelAnimationFrame(frame);frame=requestAnimationFrame(show);}
 document.addEventListener('pointerdown',e=>{
  if(root.contains(e.target))return;
  suppressed=false;dragging=!!e.target.closest('.editor');hide();
 },true);
 document.addEventListener('pointerup',()=>{if(!dragging)return;dragging=false;suppressed=false;schedule();});
 document.addEventListener('selectionchange',()=>{if(root.contains(document.activeElement))return;if(document.activeElement?.closest('.editor'))schedule();else if(!root.matches(':hover'))hide();});
 document.addEventListener('compositionstart',()=>{suppressed=true;hide();});
 document.addEventListener('keydown',e=>{
  if(e.isComposing)return;
  if(e.key==='Escape'&&visible()){const focused=root.contains(document.activeElement);hide();suppressed=true;if(focused&&captured)ctx.restoreSelection(captured);e.preventDefault();e.stopImmediatePropagation();return;}
  if(e.altKey&&e.key==='F10'&&ctx.getSelection()?.text){e.preventDefault();suppressed=false;show();root.querySelector('button').focus();return;}
  if(e.target.closest('.editor')){if(e.shiftKey||['Shift','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){suppressed=false;schedule();}else{suppressed=true;hide();}}
 },true);
 document.querySelector('#documentScroll').addEventListener('scroll',()=>{if(!dragging)suppressed=true;hide();},{passive:true});
 window.addEventListener('resize',()=>{suppressed=true;hide();});
 root.addEventListener('pointerdown',e=>e.preventDefault());
 root.querySelector('#selectionMore').onclick=()=>{const menu=root.querySelector('.selection-more');menu.hidden=!menu.hidden;root.querySelector('#selectionMore').setAttribute('aria-expanded',String(!menu.hidden));};
 for(const button of root.querySelectorAll('[data-selection-action]'))button.onclick=async()=>{
  try{
   const d=ctx.getDocument(),b=d?.blocks.find(b=>b.id===captured?.blockId);
   if(!b||b.text.slice(captured.start,captured.end)!==captured.text)throw Error('选中文字已变化，请重新选择。');
   ctx.restoreSelection(captured);const action=button.dataset.selectionAction;hide();suppressed=true;
   if(action==='memo')await ctx.addNote(captured.blockId);
   else if(action==='issue')await ctx.addIssue(captured.blockId);
   else if(action==='annotation')await ctx.addAnnotation();
   else await ctx.api.editText(action);
  }catch(e){ctx.fail(e);}
 };
 root.addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;const buttons=[...root.querySelectorAll('button')].filter(b=>b.offsetParent!==null),i=buttons.indexOf(document.activeElement);e.preventDefault();buttons[e.key==='Home'?0:e.key==='End'?buttons.length-1:(i+(e.key==='ArrowLeft'?-1:1)+buttons.length)%buttons.length]?.focus();});
 return {hide};
}
