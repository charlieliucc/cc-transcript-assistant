import {previewSpeakerLabels,applySpeakerLabels} from './speaker-labels.mjs';

export async function speakerLabelDialog(ctx){
 const {doc,esc,modal}=ctx,stored=[...new Map(doc.blocks.filter(b=>b.speakerLabel).map(b=>[b.speakerLabel,{label:b.speakerLabel,name:b.speaker}])).values()];
 const sample=ctx.selection?.text?.trim();if(sample&&sample.length<=80&&!/[\r\n]/.test(sample)&&!stored.some(r=>r.label===sample))stored.push({label:sample,name:''});
 if(!stored.length)stored.push({label:'',name:''});let count=0,preview=null;
 const row=r=>{const i=count++;return `<div class="speaker-label-row"><label>文稿中的标签<input name="tag_${i}" value="${esc(r.label)}" placeholder="例如：[说话人1]" maxlength="80"></label><label>显示名称（可选）<input name="name_${i}" value="${esc(r.name)}" placeholder="默认沿用标签名称" maxlength="80"></label><button type="button" class="quiet speaker-label-remove" aria-label="移除这条标签">×</button></div>`;};
 const v=await modal('说话人标签',`<p class="hint">指定文稿使用的标签，预览后应用到当前文稿。只匹配段首的完整标签，原稿保留。</p><div id="speakerLabelRows">${stored.map(row).join('')}</div><button type="button" id="speakerLabelAdd" class="text-link">＋ 添加标签</button><div id="speakerLabelPreview" class="speaker-label-preview" role="status" aria-live="polite"></div>`,'应用到当前文稿',{wide:true,setup:()=>{
  const rows=document.querySelector('#speakerLabelRows'),out=document.querySelector('#speakerLabelPreview'),ok=document.querySelector('#modalOK');
  const read=()=>[...rows.querySelectorAll('.speaker-label-row')].map(el=>({label:el.querySelector('[name^=tag_]').value,name:el.querySelector('[name^=name_]').value}));
  const update=()=>{try{preview=previewSpeakerLabels(doc,read());const n=preview.matches.length;out.innerHTML=`<p><strong>${n?'找到 '+n+' 处可应用的标签':'填写标签后，这里会显示匹配结果'}</strong></p>${preview.matches.slice(0,5).map(m=>`<div class="speaker-label-match"><small>第 ${m.index+1} 段 · ${esc(m.label)} → ${esc(m.name)}</small><p>${esc(m.before.slice(0,100))}</p></div>`).join('')}${n>5?`<p class="hint">另有 ${n-5} 处匹配。</p>`:''}${preview.conflicts.length?`<p class="hint">${preview.conflicts.length} 段已指定其他说话人，将保留原设置。</p>`:''}`;if(!n&&read().some(r=>r.label.trim()))out.querySelector('strong').textContent='没有需要更新的匹配标签';ok.disabled=!n;}catch(e){preview=null;ok.disabled=true;out.textContent=e.message;}};
  rows.addEventListener('input',update);rows.addEventListener('click',e=>{if(e.target.closest('.speaker-label-remove')){e.target.closest('.speaker-label-row').remove();update();}});
  document.querySelector('#speakerLabelAdd').onclick=()=>{rows.insertAdjacentHTML('beforeend',row({label:'',name:''}));rows.lastElementChild.querySelector('input').focus();update();};update();
 }});
 if(!v||!preview?.matches.length)return false;
 ctx.remember();const n=applySpeakerLabels(doc,preview);ctx.changed('speaker.labels');ctx.render();ctx.notify(`已设置 ${n} 段的说话人标签，可撤销。`);return true;
}
