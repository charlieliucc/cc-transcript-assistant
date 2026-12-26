import {approaches,annotationTypes,preferenceLabels,preferenceOptions,newProfile,validateProfile,reviseProfile} from './conventions.mjs';
import {newProject,currentProfile,recordProject,updateProjectProfile,adoptProject,detachProject,profileOutdated} from './projects.mjs';
import {createAnnotation,setAnnotationStatus,annotationStatus} from './annotations.mjs';
import {isAnnotation,reanchorAnnotation} from './review.mjs';

export function researchUI(ctx) {
 const {api,modal,esc,notify}=ctx;let projects=[];
 const doc=()=>ctx.getDocument(),options=(values,value)=>Object.entries(values).map(([key,label])=>`<option value="${esc(key)}" ${key===value?'selected':''}>${esc(label)}</option>`).join('');
 const getProject=()=>projects.find(p=>p.id===doc()?.projectId);
 async function refresh(){projects=await api.listProjects();updateBadge();return projects;}
 function updateBadge(){
  const button=document.querySelector('#convention');if(!button)return;button.disabled=!doc();if(!doc()){button.textContent='转写约定';button.title='打开文件后设置';return;}
  const p=getProject(),outdated=p&&profileOutdated(doc(),p);button.textContent=`${doc().convention.profile.name} · v${doc().convention.profile.version}${outdated?' · 有更新':''}`;
  button.title=`${p?'项目：'+p.name:'独立转写'}；${doc().convention.scope==='project'?'采用项目约定':'文件独立约定'}。点击查看或修改。`;
 }
 async function commit(action,mutate){ctx.remember();mutate(doc());ctx.changed(action);updateBadge();ctx.render();await ctx.save();}
 function projectName(id){return projects.find(p=>p.id===id)?.name||'未关联的项目';}
 async function showProjects(selectedId=doc()?.projectId){
  await refresh();const files=await api.list();
  const result=await modal('研究项目',`<p class="hint">项目用于共享转写约定与整理转写。项目可选，独立转写也可以直接校对。</p>
   <input name="action" type="hidden" value="close"><label>选择项目<select name="project" autofocus><option value="">请选择</option>${projects.map(p=>`<option value="${esc(p.id)}" ${p.id===selectedId?'selected':''}>${esc(p.name)} · ${files.filter(f=>f.projectId===p.id).length} 份转写</option>`).join('')}</select></label>
   <div id="projectSummary" class="research-summary"></div><div class="research-actions">
   <button type="button" data-project-action="new">新建项目</button><button type="button" data-project-action="edit">编辑项目资料</button><button type="button" data-project-action="convention">编辑项目转写约定</button>
   <button type="button" data-project-action="attach" ${doc()?'':'disabled'}>将当前文件加入并采用约定</button><button type="button" data-project-action="detach" ${doc()?.projectId?'':'disabled'}>将当前文件移出项目</button>
   <button type="button" data-project-action="backup">导出项目备份</button><button type="button" data-project-action="import">导入项目备份</button></div>
   <p class="hint">项目备份包含原文、私人笔记和完整操作历史，属于内部研究资料；不包含音频，导入后需重新关联。</p>`,'关闭',{
    wide:true,setup:()=>{
     const select=document.querySelector('[name=project]');
     const update=()=>{const p=projects.find(p=>p.id===select.value);document.querySelector('#projectSummary').textContent=p?`${p.description||'尚未填写项目说明'}\n校对者：${p.reviewer||'未填写'}\n当前约定：${currentProfile(p).name} · v${currentProfile(p).version}`:'新建一个项目，或导入已有项目备份。';for(const b of document.querySelectorAll('[data-project-action]'))if(['edit','convention','attach','backup'].includes(b.dataset.projectAction))b.disabled=!p||(b.dataset.projectAction==='attach'&&!doc());};
     select.onchange=update;update();for(const b of document.querySelectorAll('[data-project-action]'))b.onclick=()=>{document.querySelector('[name=action]').value=b.dataset.projectAction;document.querySelector('#modal form').requestSubmit();};
     document.querySelector('#modalOK').onclick=()=>{document.querySelector('[name=action]').value='close';};return ()=>document.querySelector('#modalOK').onclick=null;
    }
   });
  if(!result||result.action==='close')return;const selected=projects.find(p=>p.id===result.project);
  if(result.action==='new'||result.action==='edit')return editProject(result.action==='edit'?selected:null);
  if(result.action==='convention')return showConvention(selected);
  if(result.action==='attach'){await commit('project.attach',d=>adoptProject(d,selected));await ctx.renderRecent();notify('当前文件已加入项目，并采用项目当前约定。');}
  if(result.action==='detach'){await commit('project.detach',detachProject);await ctx.renderRecent();notify('已移出项目，保留当前约定为文件独立约定。');}
  if(result.action==='backup'){
   await ctx.save();const bundle=await api.projectBackup(selected.id);if(await api.export({name:selected.name.replace(/[\\/:*?"<>|]/g,'_')+'.tproject',bytes:new TextEncoder().encode(JSON.stringify(bundle,null,2))}))notify('已导出项目备份。原音频需单独保管。');
  }
  if(result.action==='import'){
   await ctx.save();const imported=await api.importProject();if(imported){await refresh();await ctx.renderRecent();if(imported.documentId)await ctx.openDocument(imported.documentId);notify('已导入为独立项目副本；音频需重新关联。');}
  }
 }
 async function editProject(project){
  let p=project?structuredClone(project):newProject('新研究项目');
  const v=await modal(project?'编辑项目资料':'新建研究项目',`<label>项目名称<input name="name" maxlength="160" value="${esc(p.name)}" autofocus></label><label>项目说明<textarea name="description" rows="3">${esc(p.description)}</textarea></label><label>校对者<input name="reviewer" value="${esc(p.reviewer)}" placeholder="姓名或研究代号，可留空"></label>${!project&&doc()?'<label><input name="attach" type="checkbox">将当前文件加入项目并采用项目约定</label>':''}<p class="hint">校对者是操作记录中的署名，不是身份认证。修改项目署名不会追改已有文件的署名。</p>`,'保存项目',{validate:v=>!v.name.trim()?{field:'name',message:'请填写项目名称。'}:null,commit:async v=>{
   const next=structuredClone(p),before=project?{name:p.name,description:p.description,reviewer:p.reviewer}:null;
   Object.assign(next,{name:v.name.trim(),description:v.description.trim(),reviewer:v.reviewer.trim()});recordProject(next,before,project?'metadata':'create');await api.saveProject(next);p=next;
  }});
  if(!v)return;await refresh();
  if(v.attach&&doc())await commit('project.attach',d=>adoptProject(d,p));await ctx.renderRecent();notify('项目已保存。');
 }
 function profileForm(p){return `<p class="hint">起始模板可按研究目的修改。保存约定不会自动改写正文，也不表示各项要求已执行。</p>
  <div class="research-template"><label>起始模板<select name="template">${options(approaches,p.approach)}</select></label><button type="button" id="applyTemplate">载入模板</button></div>
  <label>约定名称<input name="name" maxlength="160" value="${esc(p.name)}" autofocus></label><label>研究方法<select name="approach">${options(approaches,p.approach)}</select></label>
  <div class="research-grid">${Object.entries(preferenceLabels).map(([key,label])=>`<label>${label}<select name="${key}">${options(preferenceOptions[key],p.preferences[key])}</select></label>`).join('')}</div>
  <p class="research-summary">语法与措辞：保留原有表达。删减只通过人工选择后的编辑或预览操作执行。</p>
  <details class="research-symbols" open><summary>导出标注符号</summary><p class="hint">{text} 表示标注内容。符号可自定义，不会替换正文中已有的括号。</p><div class="research-grid">${Object.entries(annotationTypes).map(([key,label])=>`<label>${label}<input name="symbol_${key}" value="${esc(p.symbols[key])}" maxlength="200"></label>`).join('')}</div></details>
  <label>补充约定<textarea name="description" rows="3" placeholder="例如：显著停顿如何定义，哪些重复需要保留。">${esc(p.description)}</textarea></label>`;}
 async function showConvention(project=null){
  if(!project&&!doc())throw Error('请先打开文件');await refresh();if(project)project=projects.find(p=>p.id===project.id);
  const p=structuredClone(project?currentProfile(project):doc().convention.profile),linked=getProject();
  const top=project?`<div class="research-summary">项目：${esc(project.name)} · 当前 v${p.version}<br>保存后生成新版本；已有文件继续使用各自采用的版本。</div>`:
   `<div class="research-summary">${linked?'项目：'+esc(linked.name):'独立转写'} · ${doc().convention.scope==='project'?'采用项目版本':'文件独立约定'} v${p.version}</div>${linked?`<label>本次操作<select name="operation"><option value="file">保存为当前文件的独立约定</option><option value="adopt">采用项目最新约定（${esc(currentProfile(linked).name)} · v${currentProfile(linked).version}）</option><option value="project">编辑项目共享约定…</option></select></label>`:''}<label>本文件校对者<input name="reviewer" value="${esc(doc().reviewer)}" placeholder="姓名或研究代号，可留空"></label>`;
  const v=await modal(project?'项目转写约定':'当前文件转写约定',top+`<div id="profileFields">${profileForm(p)}</div>`,'保存约定',{
   wide:true,commit:project?async v=>{const next=structuredClone(project);updateProjectProfile(next,readProfile(v,p));await api.saveProject(next);}:undefined,validate:v=>{if(v.operation==='adopt'||v.operation==='project')return null;try{readProfile(v,p);return null;}catch(error){return {field:!v.name.trim()?'name':'symbol_uncertain',message:error.message};}},
   setup:()=>{
    const operation=document.querySelector('[name=operation]');if(operation)operation.onchange=()=>{const disabled=operation.value!=='file';for(const el of document.querySelectorAll('#profileFields input,#profileFields select,#profileFields textarea,#profileFields button'))el.disabled=disabled;};
    document.querySelector('#applyTemplate').onclick=()=>{const next=newProfile(document.querySelector('[name=template]').value);for(const key of ['name','approach','description'])document.querySelector(`[name=${key}]`).value=next[key];for(const key of Object.keys(preferenceLabels))document.querySelector(`[name=${key}]`).value=next.preferences[key];for(const key of Object.keys(annotationTypes))document.querySelector(`[name=symbol_${key}]`).value=next.symbols[key];};
   }
  });if(!v)return;
  if(v.operation==='project')return showConvention(linked);
  if(project){await refresh();notify('项目约定已保存为新版本。已有文件需主动采用。');return;}
  if(v.operation==='adopt'){await commit('convention.adopt',d=>{adoptProject(d,linked);d.reviewer=v.reviewer.trim();});notify('当前文件已采用项目最新约定。');return;}
  const next=reviseProfile(p,readProfile(v,p));await commit('convention.file',d=>{d.convention={scope:'file',profile:next};d.reviewer=v.reviewer.trim();});notify('文件转写约定已保存；正文未自动修改。');
 }
 function readProfile(v,p){return validateProfile({...p,name:v.name.trim(),approach:v.approach,description:v.description.trim(),preferences:{...Object.fromEntries(Object.keys(preferenceLabels).map(key=>[key,v[key]])),grammar:'preserve'},symbols:Object.fromEntries(Object.keys(annotationTypes).map(key=>[key,v['symbol_'+key].trim()]))});}
 function rangeForAnnotation(){const d=doc(),range=ctx.getSelection();if(range&&d.blocks.some(b=>b.id===range.blockId))return range;const block=d.blocks.find(b=>b.id===ctx.getActive())||d.blocks[0];return {blockId:block.id,start:block.text.length,end:block.text.length,text:''};}
 async function annotationEditor(existing=null){
  if(!doc())throw Error('请先打开文件');if(ctx.isComposing())return;
  const range=rangeForAnnotation(),audio=ctx.getAudio(),ready=audio.src&&Number.isFinite(audio.duration),loop=ctx.getLoop();
  const n=existing||{category:'description',placement:range.text?'range':'point',value:'',text:'',candidates:[],time:ready?(loop?.start??Math.max(0,audio.currentTime-2)):null,endTime:ready?(loop?.end??Math.min(audio.duration,audio.currentTime+2)):null};
  const placement=existing?.placement||n.placement;
  const v=await modal(existing?'编辑转写标注':'添加转写标注',`<p class="hint">标注与正文分开保存。导出时，所选范围会用标注符号呈现；光标标注插入符号。描述记录无需作为错误解决。</p>
   <label>标注类型<select name="category" autofocus>${options(annotationTypes,n.category)}</select></label>
   ${existing?`<p class="research-summary">位置：${placement==='audio'?'仅音频区间':placement==='point'?'光标插入位置':'所选文字'}${n.quote?' · '+esc(n.quote):''}</p>`:`<label>关联位置<select name="placement"><option value="${range.text?'range':'point'}">${range.text?'所选文字：'+esc(range.text):'当前光标位置（无光标时为当前段末）'}</option><option value="audio">仅关联音频区间，不猜测正文位置</option></select></label>`}
   <label>标注内容<input name="value" value="${esc(n.value)}" placeholder="例如：笑、长时间沉默、可能听到的词"></label><label>候选内容（每行一个，可选）<textarea name="candidates" rows="2">${esc(n.candidates.join('\n'))}</textarea></label>
   <label>补充说明<textarea name="text" rows="2">${esc(n.text)}</textarea></label>
   <fieldset class="review-time"><legend>音频区间（可选）</legend><div class="review-time-fields"><label>起点<input name="start" value="${n.time===null?'':ctx.editableTime(n.time)}" placeholder="00:01:18"></label><label>终点<input name="end" value="${n.endTime===null?'':ctx.editableTime(n.endTime)}" placeholder="00:01:22"></label></div><div class="row"><button type="button" id="annotationUsePosition" ${ready?'':'disabled'}>取当前播放位置前后 2 秒</button><button type="button" id="annotationClearTime">移除片段</button></div></fieldset>`, '保存标注',{
    wide:true,validate:v=>{if(['description','nonverbal'].includes(v.category)&&!v.value.trim())return {field:'value',message:'请填写描述内容。'};const error=ctx.issueTimeError(v);if(error)return error;if((v.placement||placement)==='audio'&&!v.start.trim())return {field:'start',message:'仅音频标注需要有效的起止时间。'};return null;},
    setup:()=>{document.querySelector('#annotationUsePosition').onclick=()=>{document.querySelector('[name=start]').value=ctx.editableTime(Math.max(0,audio.currentTime-2));document.querySelector('[name=end]').value=ctx.editableTime(Math.min(audio.duration,audio.currentTime+2));};document.querySelector('#annotationClearTime').onclick=()=>{document.querySelector('[name=start]').value='';document.querySelector('[name=end]').value='';};}
   });if(!v)return;
  const fields={category:v.category,placement:v.placement||placement,value:v.value.trim(),text:v.text.trim(),candidates:v.candidates.split('\n').map(s=>s.trim()).filter(Boolean),time:v.start.trim()?ctx.parseTime(v.start):null,endTime:v.end.trim()?ctx.parseTime(v.end):null};
  ctx.remember();if(existing){const wasDescription=['description','nonverbal'].includes(existing.category),isDescription=['description','nonverbal'].includes(fields.category);Object.assign(existing,fields);if(wasDescription!==isDescription||['resolved','retained'].includes(existing.status)){existing.status=isDescription?'normal':'pending';existing.resolvedAt=null;}}else createAnnotation(doc(),range,fields);
  ctx.changed(existing?'annotation.edit':'annotation.create');ctx.render();ctx.selectTab('annotations');notify('转写标注已保存。导出时可按约定附上符号。');
 }
 function annotationList({list=doc().notes.filter(isAnnotation),create=true}={}){return `<section class="annotation-list"><div class="research-section-heading"><h3>转写标注 · ${list.length}</h3>${create?'<button type="button" id="newAnnotation">＋ 添加</button>':''}</div>${list.map(n=>`<button type="button" class="annotation-row" data-annotation="${esc(n.id)}"><span>${annotationTypes[n.category]} · ${annotationStatus[n.status]}${n.needsReview?' · 位置待复核':''}</span><strong>${esc(n.value||n.quote||'音频标注')}</strong><small>${n.placement==='audio'?'仅音频区间':n.placement==='point'?'光标位置':'所选文字'}${n.time===null?'':' · '+ctx.editableTime(n.time)+' – '+ctx.editableTime(n.endTime)}</small></button>`).join('')||'<p class="hint">记录停顿、非语言行为和无法确定的内容。标注不改写原文。</p>'}</section>`;}
 function bindAnnotations(){document.querySelector('#newAnnotation')?.addEventListener('click',()=>annotationEditor().catch(ctx.fail));for(const b of document.querySelectorAll('[data-annotation]'))b.onclick=()=>showAnnotation(b.dataset.annotation).catch(ctx.fail);}
 async function showAnnotation(id){
  const n=doc().notes.find(n=>n.id===id&&isAnnotation(n));if(!n)return;ctx.jumpBlock(n.blockId);
  const v=await modal('转写标注',`<input name="action" type="hidden" value="save"><div class="research-summary">${annotationTypes[n.category]} · ${annotationStatus[n.status]}<br>${esc(n.value||n.quote||'仅关联音频')}</div>
   ${n.needsReview?`<p class="review-warning">${esc(n.reviewReason)} 请先在正文选中位置或文字，再重新关联。</p>`:''}
   ${n.candidates.length?`<p>候选：${esc(n.candidates.join(' / '))}</p>`:''}${n.text?`<p>${esc(n.text)}</p>`:''}
   <label>处理状态<select name="status">${options(annotationStatus,n.status)}</select></label><label>核查说明<textarea name="explanation">${esc(n.resolutionNote)}</textarea></label>
   <div class="research-actions"><button type="button" data-annotation-action="edit">编辑内容与音频区间</button><button type="button" data-annotation-action="listen" ${n.time===null?'disabled':''}>循环回听</button><button type="button" data-annotation-action="reanchor">关联当前选中文字或光标</button><button type="button" data-annotation-action="delete" class="danger">删除标注</button></div><p class="hint">“已核查 · 保留不确定”仍会在正文导出中保留符号；“已解决”移出符号显示，但保留记录。描述记录使用“描述记录”状态。</p>`,'保存状态',{
    validate:v=>v.action==='save'&&n.needsReview&&v.status!=='pending'?{field:'status',message:'请先重新关联正文位置。'}:null,
    setup:()=>{for(const b of document.querySelectorAll('[data-annotation-action]'))b.onclick=()=>{document.querySelector('[name=action]').value=b.dataset.annotationAction;document.querySelector('#modal form').requestSubmit();};}
   });if(!v)return;
  if(v.action==='edit')return annotationEditor(n);if(v.action==='listen')return ctx.listenIssue(n);
  ctx.remember();if(v.action==='delete')doc().notes=doc().notes.filter(x=>x.id!==id);
  else if(v.action==='reanchor'){reanchorAnnotation(doc(),n,rangeForAnnotation());}
  else setAnnotationStatus(doc(),n,v.status,v.explanation.trim());
  ctx.changed('annotation.'+v.action);ctx.render();notify(v.action==='delete'?'标注已删除，可撤销。':'标注记录已更新。');
 }
 async function exportProject(project){await ctx.save();const bundle=await api.projectBackup(project.id);if(await api.export({name:project.name.replace(/[\\/:*?"<>|]/g,'_')+'.tproject',bytes:new TextEncoder().encode(JSON.stringify(bundle,null,2))}))notify('项目备份已导出，原音频需单独保管。');}
 return {refresh,updateBadge,editProject,exportProject,showProjects,showConvention,annotationEditor,showAnnotation,annotationList,bindAnnotations,projectName,getProject,getProjects:()=>projects};
}
