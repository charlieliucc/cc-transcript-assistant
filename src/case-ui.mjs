import {newCase,interviewOrder,caseSummaryText,validInterviewDate} from './case-study.mjs';

export function caseUI(ctx){
 const {api,modal,esc}=ctx;
 const actions=()=>{for(const b of document.querySelectorAll('[data-case-action]'))b.onclick=()=>{document.querySelector('[name=action]').value=b.dataset.caseAction;document.querySelector('#modal form').requestSubmit();};};
 async function edit(projectId,id=null){
  await ctx.save();await ctx.refresh();const project=ctx.getProjects().find(p=>p.id===projectId);if(!project)throw Error('项目不存在');
  const study=id?project.cases.find(c=>c.id===id):newCase();if(!study)throw Error('个案已不存在');
  await modal(id?'编辑个案资料':'新建个案',`<p class="case-context">${esc(project.name)} <span>› 个案 Case</span></p><label>个案名称<input name="name" maxlength="160" value="${esc(study.name)}" placeholder="例如：林老师" autofocus required></label><label>个案编号 <span class="muted">可选</span><input name="code" maxlength="80" value="${esc(study.code)}" placeholder="例如：P01"></label><label>个案说明<textarea name="description" rows="4" maxlength="50000" placeholder="背景、研究相关情况，或需要持续关注的内容…">${esc(study.description)}</textarea></label><p class="hint">同一位受访者的多次访谈放在同一个案中。名称可使用化名。</p>`,'保存个案',{
   validate:v=>!v.name.trim()?{field:'name',message:'请填写个案名称。'}:project.cases.some(c=>c.id!==id&&v.code.trim()&&c.code.trim().toLocaleLowerCase()===v.code.trim().toLocaleLowerCase())?{field:'code',message:'这个编号已被当前项目的另一个案使用。'}:null,
   commit:async v=>{await api.caseAction({projectId,id,expectedUpdatedAt:study.updatedAt,action:'save',...v});await ctx.refresh();}
  });
 }
 async function overview(projectId,id){
  await ctx.save();await ctx.refresh();const project=ctx.getProjects().find(p=>p.id===projectId),study=project?.cases.find(c=>c.id===id);if(!study)throw Error('个案已不存在');
  const rows=(await api.list()).filter(d=>d.projectId===projectId&&d.caseId===id).sort(interviewOrder);
  const v=await modal('个案访谈',`<input name="action" type="hidden" value="close"><div class="case-overview-heading"><span class="case-avatar" aria-hidden="true">${esc((study.code||study.name).slice(0,2))}</span><div><span class="eyebrow">${esc(study.code||'CASE')}</span><h3>${esc(study.name)}</h3><p>${rows.length} 次访谈 · ${rows.filter(d=>d.hasSummary).length} 份总结</p></div></div>${study.description?`<p class="case-description preserve-lines">${esc(study.description)}</p>`:''}<div class="research-actions"><button type="button" data-case-action="new" class="primary">＋ 新建访谈</button><button type="button" data-case-action="import">导入访谈…</button><button type="button" data-case-action="edit">个案资料…</button><button type="button" data-case-action="search">检索个案…</button></div><div class="case-interviews">${rows.map(d=>`<button type="button" data-case-action="open:${esc(d.id)}"><span><strong>${esc(d.name)}</strong><small>${esc([d.interview?.label,d.interview?.date||'日期未填写'].filter(Boolean).join(' · '))}</small></span><span class="case-summary-state ${d.hasSummary?'filled':''}">${d.hasSummary?'已填写总结':'未填写总结'}<span aria-hidden="true"> ›</span></span></button>`).join('')||'<div class="case-empty"><strong>从第一次访谈开始</strong><p>新建或导入文稿，也可以将已有文稿归入这个案。</p></div>'}</div><div class="case-overview-footer"><button type="button" data-case-action="export" ${rows.length?'':'disabled'}>导出个案总结汇总…</button><button type="button" class="quiet danger" data-case-action="delete" ${rows.length?'disabled':''} title="${rows.length?'请先移出关联文稿，再删除空个案':'删除空个案'}">删除空个案</button></div>`,'关闭',{
   wide:true,setup:actions,commit:async v=>{if(v.action==='delete'){await api.caseAction({projectId,id,expectedUpdatedAt:study.updatedAt,action:'delete'});await ctx.refresh();}}
  });
  if(!v||['close','delete'].includes(v.action))return;
  if(v.action==='edit')return edit(projectId,id);
  if(v.action==='new')return ctx.newTranscript(projectId,id);
  if(v.action==='import')return ctx.importTranscripts(projectId,id);
  if(v.action==='search')return ctx.search(projectId,id);
  if(v.action.startsWith('open:')){await ctx.openDocument(v.action.slice(5));return ctx.openSummary();}
  if(v.action==='export'){
   const format=await modal('导出个案总结汇总',`<p class="hint">按访谈日期汇集每份文稿的总结，日期未填写的访谈排在后面。未填写总结的文稿会保留占位说明。</p><label>格式<select name="format"><option value="docx">Word (.docx)</option><option value="txt">纯文本 (.txt)</option></select></label>`,'导出');
   if(format){const docs=[];for(const row of rows){const d=await api.load(row.id);if(!d)throw Error('访谈已变化，请重新打开个案后导出');docs.push(d);}await ctx.exportFile(caseSummaryText(project,study,docs),(study.code?study.code+'_':'')+study.name+'_个案总结',format.format);}
  }
 }
 async function interview(doc,commit){
  await modal('访谈信息',`<p class="case-context">${esc(doc.name)}</p><label>访谈日期 <span class="muted">可选</span><input name="date" type="date" value="${esc(doc.interview.date)}"></label><label>场次标签 <span class="muted">可选</span><input name="label" maxlength="160" value="${esc(doc.interview.label)}" placeholder="例如：第一次访谈、半年后回访"></label><p class="hint">访谈日期独立于文件创建和导入时间，留空表示尚未填写。</p>`,'保存访谈信息',{validate:v=>!validInterviewDate(v.date)?{field:'date',message:'请填写有效日期，或留空。'}:null,commit:async v=>commit({date:v.date,label:v.label.trim()})});
 }
 return {edit,overview,interview};
}
