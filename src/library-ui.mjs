import {interviewOrder} from './case-study.mjs';
import {positionPopover} from './surface-position.mjs';

// The library owns navigation state only. Transcripts remain independent documents.
export function libraryGroups(rows,projects,query='') {
 const term=query.trim().toLocaleLowerCase();
 const matches=name=>String(name).toLocaleLowerCase().includes(term);
 const order=(a,b)=>(b.createdAt||0)-(a.createdAt||0)||a.id.localeCompare(b.id);
 const known=new Set(projects.map(p=>p.id));
 const sorted=[...rows].sort(order);
 return [...[...projects].sort((a,b)=>(a.createdAt||0)-(b.createdAt||0)||a.id.localeCompare(b.id)).map(project=>{
  const members=sorted.filter(r=>r.projectId===project.id);
  const cases=(project.cases||[]).filter(c=>!term||matches(project.name)||matches(c.name)||matches(c.code)||members.some(r=>r.caseId===c.id&&matches(r.name)));
  return {id:project.id,name:project.name,project,cases,rows:term&&!matches(project.name)?members.filter(r=>matches(r.name)||cases.some(c=>c.id===r.caseId&&(matches(c.name)||matches(c.code)))):members,total:members.length};
 }),{id:'',name:'转写',rows:sorted.filter(r=>!r.projectId||!known.has(r.projectId)).filter(r=>!term||matches(r.name)),total:sorted.filter(r=>!r.projectId||!known.has(r.projectId)).length}].filter(g=>!term||g.rows.length||g.project&&(matches(g.name)||g.cases.length));
}

export function libraryUI(ctx) {
 const {root,search,esc,icon,fail}=ctx;
 let rows=[],projects=[],query='',signature='',expanded=new Set(),menuTrigger=null,pendingReveal=null;
 const state=()=>ctx.getSettings()?.libraryState||{};
 const closed=()=>new Set(Array.isArray(state().collapsed)?state().collapsed:[]);
 const key=id=>id?'project-'+id:'standalone';
 function persist(collapsed){const settings=ctx.getSettings();settings.libraryState={...state(),collapsed:[...collapsed]};ctx.saveSettings(settings).catch(fail);}
 function render(nextRows=rows,nextProjects=projects,{force=false}={}) {
  rows=nextRows;projects=nextProjects;
  const active=ctx.getCurrent();
  const next=JSON.stringify([rows.map(r=>[r.id,r.name,r.projectId,r.createdAt,r.caseId,r.interview,r.hasSummary,r.done,r.total,r.reviewStatus,r.checkpoint,r.location,r.damaged,r.recovered]),projects.map(p=>[p.id,p.name,p.createdAt,p.cases]),active?.id,active?.projectId,query,[...closed()],[...expanded]]);
  // Keep a menu usable while background saves update the library metadata.
  if(!force&&root.querySelector('[popover]:popover-open'))return;
  if(!force&&signature===next)return;signature=next;
  const focus=root.contains(document.activeElement)?{id:document.activeElement.dataset.focus}:null;
  const scroll=root.scrollTop;
  root.querySelectorAll('[popover]:popover-open').forEach(e=>e.hidePopover());
  const groups=libraryGroups(rows,projects,query),isSearching=!!query.trim();
  const row=r=>r.damaged?`<div class="recent-row damaged-record"><button class="recent" data-recover="${esc(r.id)}"><span class="transcript-label"><span>${esc(r.name)}</span><small>记录无法读取 · 点击恢复</small></span></button></div>`:`<div class="recent-row ${active?.id===r.id?'active':''}"><button class="recent" data-id="${esc(r.id)}" data-focus="file-${esc(r.id)}" ${active?.id===r.id?'aria-current="page"':''} title="${esc(r.location||r.name)}">${icon('file')}<span class="transcript-label"><span>${esc(r.name)}</span><small>${r.interview?.label||r.interview?.date?esc([r.interview?.label,r.interview?.date].filter(Boolean).join(' · '))+' · ':''}${r.recovered?'已回读备份 · 请检查':r.reviewStatus?r.done+' / '+r.total+' 段已校对':r.checkpoint?'校对至第 '+r.checkpoint+' 段':'可继续编辑'}</small></span></button><button class="library-more icon-button" data-library-menu="file-${esc(r.id)}" data-focus="menu-${esc(r.id)}" aria-label="${esc(r.name)}的操作" aria-haspopup="menu" aria-expanded="false">···</button><div class="library-menu" id="menu-file-${esc(r.id)}" popover role="menu" aria-label="转写操作"><button role="menuitem" data-file-action="rename" data-file="${esc(r.id)}">重命名</button><button role="menuitem" data-file-action="interview" data-file="${esc(r.id)}">访谈信息…</button><button role="menuitem" data-file-action="summary" data-file="${esc(r.id)}">文稿总结…</button><button role="menuitem" data-file-action="move" data-file="${esc(r.id)}">整理项目与个案…</button><div class="menu-separator"></div><button role="menuitem" class="danger recent-delete" data-delete="${esc(r.id)}">删除转写记录</button></div></div>`;
  const caseRows=g=>g.cases.map(c=>{
   const id='case-'+c.id,open=isSearching||!closed().has(id),members=g.rows.filter(r=>r.caseId===c.id).sort(interviewOrder),all=isSearching||expanded.has(id),visible=all?members:members.slice(0,10);
   return `<section class="library-case" data-case="${esc(c.id)}"><div class="library-case-heading"><button class="library-group-toggle" data-group="${esc(id)}" data-focus="group-${esc(id)}" aria-expanded="${open}" aria-controls="group-${esc(id)}"><span class="disclosure" aria-hidden="true">›</span><span>${esc(c.code?c.code+' · '+c.name:c.name)}</span><small>${members.length}</small></button><button class="library-more icon-button" data-case-open="${esc(c.id)}" data-project-id="${esc(g.id)}" aria-label="查看${esc(c.name)}的访谈与资料" title="查看个案">···</button></div><div class="library-case-content" id="group-${esc(id)}" ${open?'':'hidden'}>${visible.map(row).join('')}${members.length>visible.length?`<button class="library-show-all" data-show-all="${esc(id)}">查看全部 ${members.length} 次访谈</button>`:''}${!members.length?`<button class="library-add" data-case-open="${esc(c.id)}" data-project-id="${esc(g.id)}">添加第一次访谈</button>`:''}</div></section>`;
  }).join('');
  root.innerHTML=groups.map(g=>{
   const id=key(g.id),open=isSearching||!closed().has(id),all=isSearching||expanded.has(id),visible=all?g.rows:g.rows.slice(0,10),containsActive=g.rows.some(r=>r.id===active?.id);
   return `<section class="library-group ${containsActive?'contains-current':''}" data-project="${esc(g.id)}"><div class="library-group-heading"><button class="library-group-toggle" data-group="${esc(id)}" data-focus="group-${esc(id)}" aria-expanded="${open}" aria-controls="group-${esc(id)}"><span class="disclosure" aria-hidden="true">›</span>${g.project?icon('folder'):''}<span>${esc(g.name)}</span><small>${g.total}</small>${!open&&containsActive?'<i class="current-project-dot" aria-label="当前转写位于此项目"></i>':''}</button>${g.project?`<button class="library-more icon-button" data-library-menu="project-${esc(g.id)}" data-focus="project-menu-${esc(g.id)}" aria-label="${esc(g.name)}的项目操作" aria-haspopup="menu" aria-expanded="false">···</button><div class="library-menu" id="menu-project-${esc(g.id)}" popover role="menu" aria-label="项目操作"><button role="menuitem" data-library-project-action="case" data-project-id="${esc(g.id)}">新建个案…</button><button role="menuitem" data-library-project-action="new" data-project-id="${esc(g.id)}">新建转写</button><button role="menuitem" data-library-project-action="import" data-project-id="${esc(g.id)}">导入转写文件…</button><div class="menu-separator"></div><button role="menuitem" data-library-project-action="research" data-project-id="${esc(g.id)}">研究工具…</button><button role="menuitem" data-library-project-action="edit" data-project-id="${esc(g.id)}">项目资料…</button><button role="menuitem" data-library-project-action="convention" data-project-id="${esc(g.id)}">转写约定…</button><button role="menuitem" data-library-project-action="backup" data-project-id="${esc(g.id)}">导出项目备份…</button></div>`:''}</div><div class="library-group-content" id="group-${esc(id)}" ${open?'':'hidden'}>${g.cases?.length?caseRows(g)+(g.rows.some(r=>!g.project.cases.some(c=>c.id===r.caseId))?'<div class="library-unassigned">未分配个案</div>':'')+g.rows.filter(r=>!g.project.cases.some(c=>c.id===r.caseId)).map(row).join(''):visible.map(row).join('')}${!g.cases?.length&&g.rows.length>visible.length?`<button class="library-show-all" data-show-all="${esc(id)}">查看全部 ${g.rows.length} 份转写</button>`:''}${g.project&&!isSearching?`<button class="library-add" data-library-project-action="new" data-project-id="${esc(g.id)}">${icon('plus')}<span>${g.total?'添加转写':'新建第一份转写'}</span></button>`:''}${!g.project&&!g.rows.length&&!isSearching?'<p class="recent-empty">直接新建或导入转写<br>也可以稍后归入项目</p>':''}</div></section>`;
  }).join('')||'<p class="recent-empty">没有找到项目或转写<br>试试其他关键词</p>';
  root.scrollTop=scroll;
  if(focus?.id)[...root.querySelectorAll('[data-focus]')].find(e=>e.dataset.focus===focus.id)?.focus({preventScroll:true});
  if(!projects.length&&!isSearching)root.insertAdjacentHTML('afterbegin','<p class="project-empty-hint">项目可选，用来整理相关转写。</p>');
  if(pendingReveal){const current=[...root.querySelectorAll('.recent')].find(e=>e.dataset.id===pendingReveal);if(current?.getClientRects().length){current.scrollIntoView({block:'nearest'});pendingReveal=null;}}
 }
 function closeMenus({restore=false}={}){const opened=[...root.querySelectorAll('[popover]:popover-open')];for(const e of opened)e.hidePopover();root.querySelectorAll('[data-library-menu]').forEach(e=>e.setAttribute('aria-expanded','false'));if(restore&&menuTrigger?.isConnected)menuTrigger.focus();return !!opened.length;}
 root.addEventListener('click',e=>{
  const button=e.target.closest('button');if(!button)return;
  if(button.dataset.libraryMenu){
   const menu=document.getElementById('menu-'+button.dataset.libraryMenu),wasOpen=menu.matches(':popover-open');closeMenus();if(wasOpen)return;
   menuTrigger=button;menu.showPopover();positionPopover(menu,button,{align:'start',gap:5});button.setAttribute('aria-expanded','true');menu.querySelector('button')?.focus({preventScroll:true});return;
  }
  if(button.dataset.group){const collapsed=closed();collapsed.has(button.dataset.group)?collapsed.delete(button.dataset.group):collapsed.add(button.dataset.group);persist(collapsed);render();return;}
  if(button.dataset.showAll){expanded.add(button.dataset.showAll);render();return;}
  const action=button.dataset.libraryProjectAction,fileAction=button.dataset.fileAction;
  closeMenus();
  if(button.dataset.caseOpen)ctx.caseAction(button.dataset.projectId,button.dataset.caseOpen).catch(fail);
  else if(button.dataset.recover)ctx.recover(button.dataset.recover).catch(fail);
  else if(button.dataset.id)ctx.open(button.dataset.id).catch(fail);
  else if(button.dataset.delete)ctx.remove(button.dataset.delete).catch(fail);
  else if(fileAction)ctx.fileAction(fileAction,button.dataset.file).catch(fail);
  else if(action)ctx.projectAction(action,button.dataset.projectId).catch(fail);
 });
 root.addEventListener('keydown',e=>{
  const menu=e.target.closest('[role=menu]');
  if(menu&&['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();const items=[...menu.querySelectorAll('button:not(:disabled)')],index=items.indexOf(document.activeElement);items[e.key==='Home'?0:e.key==='End'?items.length-1:(index+(e.key==='ArrowUp'?-1:1)+items.length)%items.length]?.focus();}
  const toggle=e.target.closest('[data-group]');if(toggle&&['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();const open=toggle.getAttribute('aria-expanded')==='true';if(e.key==='ArrowRight'&&!open||e.key==='ArrowLeft'&&open)toggle.click();}
 });
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&root.querySelector('[popover]:popover-open')){e.preventDefault();e.stopImmediatePropagation();closeMenus({restore:true});}},true);
 root.addEventListener('toggle',e=>{if(e.target.hasAttribute('popover')&&e.newState==='closed'){if(menuTrigger?.isConnected)menuTrigger.setAttribute('aria-expanded','false');render();}},true);
 search.addEventListener('input',()=>{query=search.value;if(!query)pendingReveal=ctx.getCurrent()?.id;render();});
 search.addEventListener('keydown',e=>{if(e.key==='Escape'&&query){e.preventDefault();e.stopPropagation();query='';search.value='';render();}});
 function reveal(projectId,caseId=null){const collapsed=closed(),id=key(projectId);let changed=collapsed.delete(id);if(caseId){changed=collapsed.delete('case-'+caseId)||changed;expanded.add('case-'+caseId);}if(changed)persist(collapsed);expanded.add(id);pendingReveal=ctx.getCurrent()?.id;}
 return {render,reveal,closeMenus};
}
