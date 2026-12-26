import {makeAnchor,isReview} from './review.mjs';

export const memoTypes={jotting:'随手记',analytic:'分析想法',reflexive:'研究者反思',method:'方法与决定',question:'后续问题'};
export const memoPrompts={jotting:'记下刚刚注意到的细节或一闪而过的想法…',analytic:'这可能意味着什么？还有其他解释吗？',reflexive:'我的经验、预设或提问方式可能影响了什么？',method:'我决定怎样处理？为什么做出这个决定？',question:'接下来需要追问、比较或讨论什么？'};
export const isMemo=n=>!isReview(n);
export const memoType=n=>n.memoType||'jotting';
export const memoVisibility=n=>n.visibility||'private';

// Memo is a distinct record kind in the existing annotation envelope. This keeps
// quotations, undo, snapshots and portable backups on the same persistence path.
export function writeMemo(doc,fields,existing=null){
 if(!fields.text?.trim())throw Error('请先写下笔记内容。');
 if(!Object.hasOwn(memoTypes,fields.memoType)||!['private','shareable'].includes(fields.visibility))throw Error('研究笔记类型或可见性无效。');
 if(fields.time!==null&&(!Number.isFinite(fields.time)||fields.time<0))throw Error('请输入有效的音频时间。');
 const block=doc.blocks.find(b=>b.id===fields.blockId),range=fields.range;
 if(fields.blockId&&!block)throw Error('关联段落已变化，请重新选择关联位置。');
 const at=Date.now();
 const n=existing||{id:crypto.randomUUID(),kind:'memo',status:'normal',createdAt:at,pinned:false};
 if(!isMemo(n))throw Error('这条记录不是研究笔记。');
 Object.assign(n,{text:fields.text.trim(),memoType:fields.memoType,visibility:fields.visibility,time:fields.time,updatedAt:at});
 if(!existing){
  Object.assign(n,{blockId:block?.id??null,quote:range?.text||'',anchor:null,needsReview:false,reviewReason:''});
  if(range?.text){
   if(!block||range.blockId!==block.id||!Number.isInteger(range.start)||!Number.isInteger(range.end)||range.start<0||range.end<=range.start||block.text.slice(range.start,range.end)!==range.text){n.needsReview=true;n.reviewReason='记录期间正文已变化，请重新关联引用。';}
   else n.anchor=makeAnchor(block.text,range.start,range.end);
  }
  doc.notes.push(n);
 }
 return n;
}

export function findMemos(notes,{query='',type='',sort='created'}={}){
 const q=query.trim().toLocaleLowerCase();
 return notes.filter(isMemo).filter(n=>(!type||memoType(n)===type)&&(!q||[n.text,n.quote,memoTypes[memoType(n)]].join('\n').toLocaleLowerCase().includes(q))).sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned)||(sort==='audio'?(a.time??Infinity)-(b.time??Infinity):0)||(b.createdAt??0)-(a.createdAt??0));
}

export function memoExportText(doc,notes,{quotes=true,times=true}={}){
 const lines=['研究笔记',doc.name,''];
 for(const n of notes.filter(isMemo)){
  lines.push(`${memoTypes[memoType(n)]} · ${memoVisibility(n)==='private'?'私人':'可分享'}`,
   `创建：${n.createdAt?new Date(n.createdAt).toLocaleString('zh-CN'):'创建日期未知'}${n.updatedAt?' · 修改：'+new Date(n.updatedAt).toLocaleString('zh-CN'):''}`);
  if(times&&n.time!==null){const t=Math.floor(n.time);lines.push('记录时播放位置：'+[Math.floor(t/3600),Math.floor(t/60)%60,t%60].map(v=>String(v).padStart(2,'0')).join(':'));}
  if(quotes&&n.quote)lines.push('引用：'+n.quote);
  if(quotes&&n.needsReview)lines.push('引用待复核：'+n.reviewReason);
  lines.push(n.text,'');
 }
 return lines.join('\n');
}
