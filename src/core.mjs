import {validateStudyFields,validateSummary} from './case-study.mjs';
import {validateIdentityRules} from './workflow.mjs';
import {validateAnnotations,reconcileAnnotations,isIssue,isReview,isAnnotation,issueExportLines} from './review.mjs';
import {newProfile,validateProfile,conventionLines,formatAnnotation} from './conventions.mjs';
import {validateAudit,appendAudit} from './audit.mjs';
import {annotatedTranscript,annotationLines} from './annotations.mjs';
import {memoExportText,memoVisibility} from './memos.mjs';
export const uid = () => globalThis.crypto.randomUUID();
export function parseTime(value) {
  const m = String(value).trim().match(/^(?:(\d{1,3}):)?([0-5]?\d):([0-5]\d)(?:[.,](\d{1,3}))?$/);
  return m ? Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(`0.${m[4] || 0}`) : null;
}
export function timeLabel(t = 0) {
  t = Math.max(0, Math.floor(t));
  return [Math.floor(t / 3600), Math.floor(t / 60) % 60, t % 60].map(v => String(v).padStart(2, '0')).join(':');
}
const stamp = /(?:\d{1,3}:)?[0-5]?\d:[0-5]\d(?:[.,]\d{1,3})?/;
export function decodeText(bytes, encoding = 'utf-8') {
  return new TextDecoder(encoding, { fatal: true }).decode(new Uint8Array(bytes));
}
export function subtitleText(text) {
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', lrm: '\u200e', rlm: '\u200f' };
  // Remove markup before decoding entities so escaped angle brackets remain text.
  return text.replace(/<[^>]*>/g, '').replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp|lrm|rlm);/gi, (entity, key) => {
    if (key[0] !== '#') return entities[key.toLowerCase()] ?? entity;
    const n = key[1].toLowerCase() === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1));
    return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : entity;
  });
}
export function parseSubtitles(text, extension = 'srt') {
  const blocks = [], issues = [], sources = [];
  const normalized=text.replace(/\r/g,'');let cursor=normalized.startsWith('\uFEFF')?1:0;
  let total = 0;
  for (const cue of normalized.replace(/^\uFEFF/, '').split(/\n\s*\n/)) {
    const cueStart=normalized.indexOf(cue,cursor);cursor=cueStart+cue.length;
    const raw = cue.trim();
    if (!raw || (extension.toLowerCase() === 'vtt' && /^(WEBVTT(?:\s|$)|NOTE(?:\s|$)|STYLE(?:\s|$)|REGION(?:\s|$))/.test(raw))) continue;
    const lines = raw.split('\n'), i = lines.findIndex(l => l.includes('-->'));
    total++;
    const ts = i < 0 ? [] : lines[i].split('-->').map(s => s.trim().split(/\s/)[0]);
    const start = parseTime(ts[0] ?? ''), end = parseTime(ts[1] ?? '');
    const valid = start !== null && end !== null && end > start;
    const content = (i < 0 ? lines.filter((l, index) => index !== 0 || !/^\d+$/.test(l)) : lines.slice(i + 1)).join('\n');
    const speaker = content.match(/^<v\s+([^>]+)>/)?.[1] || '';
    const body = subtitleText(content);
    const block = { id: uid(), text: body.trim(), original: body.trim(), start: valid ? start : null, end: valid ? end : null, speaker, status: valid ? 'unreviewed' : 'pending' };
    // Even a malformed cue remains available for review and in the raw import.
    if (!valid && !block.text) block.text = block.original = raw;
    blocks.push(block);
    const rawStart=cueStart+cue.length-cue.trimStart().length;
    sources.push({start:rawStart+(block.text===raw&&!content.trim()?0:raw.length-content.length),end:rawStart+raw.length});
    if (!valid) issues.push({ index: total, blockId: block.id, reason: i < 0 ? '缺少时间范围' : '时间范围无效', text: block.text });
  }
  return { blocks, issues, total, sources };
}
export function parseTranscript(text, extension = '') {
  const blocks = [];
  const add = (body, start = null, end = null, speaker = '') => {
    if (body.trim() || start !== null) blocks.push({ id: uid(), text: body.trim(), original: body.trim(), start, end, speaker, status: 'unreviewed' });
  };
  if (['srt', 'vtt'].includes(extension.toLowerCase())) {
    return parseSubtitles(text, extension).blocks;
  }
  let pending = null;
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    const line = raw.trim(); if (!line) continue;
    const m = line.match(new RegExp(`^(.{0,50}?)\\s*[\\[（(#]?(${stamp.source})[\\]）)#]?\\s*[:：]?\\s*(.*)$`));
    if (m) {
      const prefix = m[1].trim().replace(/[：:]$/, '');
      // Only short speaker-like prefixes, not timestamps embedded in prose.
      if (!prefix || /^(?:[A-Za-z0-9][A-Za-z0-9_ .-]{0,29}|[\p{Script=Han}·]{1,3}[A-Za-z0-9]?)$/u.test(prefix)) {
        pending = { start: parseTime(m[2]), speaker: prefix };
        if (m[3].trim()) { add(m[3], pending.start, null, prefix); pending = null; }
        continue;
      }
    }
    add(line, pending?.start ?? null, null, pending?.speaker || ''); pending = null;
  }
  if (pending) add('', pending.start, null, pending.speaker);
  return blocks;
}
export function newDocument(name, text, ext = 'txt') {
  const blocks = parseTranscript(text, ext);
  const doc={ schema: 3, caseId:null, interview:{date:'',label:''}, summary:{text:'',updatedAt:null}, id: uid(), name, createdAt: Date.now(), updatedAt: Date.now(), projectId:null,reviewer:'',convention:{scope:'file',profile:newProfile()},audit:[],blocks: blocks.length ? blocks : [{id:uid(),text:'',original:'',start:null,end:null,speaker:'',status:'unreviewed'}], originalText: text, originalBlocks: structuredClone(blocks), notes: [], speakers: [...new Set(blocks.map(b => b.speaker).filter(Boolean))], snapshots: [], playback: { time: 0, rate: 1 }, audio: null, fileTerms: [], preferences: { font: 18, pauseOnEdit: false, rewind: 2, follow: false, alternate: false }, cursor: null, source: null };
  appendAudit(doc,null,'create');return doc;
}
export function validateDocument(input) {
  if(input?.schema===2){input=structuredClone(input);input.schema=3;input.caseId??=null;input.interview??={date:'',label:''};input.summary??={text:'',updatedAt:null};}
  if (!input || input.schema !== 3 || typeof input.id !== 'string' || !/^[\w-]{1,80}$/.test(input.id) || ['settings','__proto__','constructor','prototype'].includes(input.id)|| typeof input.name !== 'string' || !Array.isArray(input.blocks) || !input.blocks.length||input.blocks.length > 100000) throw Error('不支持的进度格式；仅支持格式 2、3 的进度文件');
  if(!(input.projectId===null||typeof input.projectId==='string'&&/^[\w-]{1,80}$/.test(input.projectId))||typeof input.reviewer!=='string'||!input.convention||!['file','project'].includes(input.convention.scope)||input.convention.scope==='project'&&!input.projectId)throw Error('项目关联或转写约定无效');
  validateStudyFields(input);validateProfile(input.convention.profile);validateAudit(input.audit);
  const checkBlocks = blocks => {
    if (!Array.isArray(blocks)) throw Error('段落数据无效');
    const ids = new Set();
    for (const b of blocks) {
      if (!b || typeof b.id !== 'string' || ids.has(b.id) || typeof b.text !== 'string' || typeof b.original !== 'string' || typeof b.speaker !== 'string' || !['unreviewed', 'pending', 'verified'].includes(b.status)) throw Error('段落内容无效');
      ids.add(b.id);
      for (const k of ['plainPrefix','plainSuffix','plainBody','speakerLabel']) if(b[k]!==undefined&&typeof b[k]!=='string') throw Error('原文排版数据无效');
      for (const k of ['start', 'end']) if (b[k] !== null && (!Number.isFinite(b[k]) || b[k] < 0)) throw Error('时间标记无效');
      if (b.end !== null && (b.start === null || b.end <= b.start)) throw Error('时间范围无效');
    }
  };
  checkBlocks(input.blocks); checkBlocks(input.originalBlocks);
  if(input.sharingRules!==undefined)validateIdentityRules(input.sharingRules);
  if (input.originalText !== undefined && typeof input.originalText !== 'string') throw Error('导入原文无效');
  if(input.audioManifest!==undefined&&(!input.audioManifest||typeof input.audioManifest.name!=='string'||input.audioManifest.size!==null&&(!Number.isFinite(input.audioManifest.size)||input.audioManifest.size<0)||input.audioManifest.modified!==null&&!Number.isFinite(input.audioManifest.modified)))throw Error('音频清单无效');
  if (!Array.isArray(input.notes) || !Array.isArray(input.speakers) || !input.speakers.every(s => typeof s === 'string') || !Array.isArray(input.fileTerms) || !Array.isArray(input.snapshots) || input.snapshots.length > 20) throw Error('校对状态无效');
  validateAnnotations(input.notes);
  if (!input.playback || !Number.isFinite(input.playback.time) || input.playback.time < 0 || !Number.isFinite(input.playback.rate) || input.playback.rate < .25 || input.playback.rate > 3) throw Error('播放状态无效');
  if (!input.preferences || !Number.isFinite(input.preferences.font) || input.preferences.font < 12 || input.preferences.font > 32) throw Error('显示设置无效');
  for (const s of input.snapshots) { if(s.summary!==undefined)validateSummary(s.summary);if(s.sharingRules!==undefined)validateIdentityRules(s.sharingRules);checkBlocks(s.blocks); validateAnnotations(s.notes);if(!s.convention||!['file','project'].includes(s.convention.scope))throw Error('恢复点约定无效');validateProfile(s.convention.profile); }
  for (const t of input.fileTerms) if (typeof t.from !== 'string' || typeof t.to !== 'string' || !t.from) throw Error('术语无效');
  return structuredClone(input);
}
export function snapshot(doc, label) {
  doc.snapshots.unshift({ id: uid(), at: Date.now(), label, summary:structuredClone(doc.summary), blocks: structuredClone(doc.blocks), notes: structuredClone(doc.notes), speakers: [...doc.speakers], projectId:doc.projectId,convention:structuredClone(doc.convention),sharingRules:structuredClone(doc.sharingRules),checkpoint: doc.checkpoint ?? null, cursor: structuredClone(doc.cursor) });
  doc.snapshots = doc.snapshots.slice(0, 20);
}
export function repairReferences(doc, aliases = {}) {
  const ids = new Set(doc.blocks.map(b => b.id));
  const mapped = id => ids.has(id) ? id : ids.has(aliases[id]) ? aliases[id] : null;
  doc.checkpoint = mapped(doc.checkpoint);
  if (doc.cursor) doc.cursor = { ...doc.cursor, blockId: mapped(doc.cursor.blockId) || doc.blocks[0]?.id, scroll: Math.max(0, Number(doc.cursor.scroll) || 0) };
  for (const note of doc.notes) {
    if(note.kind==='memo'&&note.blockId===null)continue;
    const next=mapped(note.blockId);
    if(!next&&!(isAnnotation(note)&&note.placement==='audio')&&(note.quote||isReview(note))){note.needsReview=true;note.reviewReason='原段落已不存在，请重新关联正文。';note.anchor=null;if(isReview(note))note.status='pending';}
    note.blockId=next||(note.kind==='memo'?null:doc.blocks[0]?.id);
  }
  reconcileAnnotations(doc);
}
export function restoreSnapshot(doc, record) {
  if(record.summary!==undefined)doc.summary=structuredClone(record.summary);
  doc.sharingRules=structuredClone(record.sharingRules);
  doc.blocks = structuredClone(record.blocks);
  doc.notes = structuredClone(record.notes);
  doc.speakers = [...record.speakers];
  doc.convention=structuredClone(record.convention);if(doc.convention.scope==='project'&&(!doc.projectId||record.projectId!==doc.projectId))doc.convention.scope='file';
  doc.checkpoint = record.checkpoint ?? null;
  doc.cursor = structuredClone(record.cursor ?? null);
  repairReferences(doc);
}
export function editBlock(block, text) { if (block.text !== text) { block.text = text; if (block.status === 'verified') block.status = 'pending'; } }
export function scanRules(blocks, rules, onlyId = null, range = null) {
  const hits = [];
  for (const b of blocks) {
    if (onlyId && b.id !== onlyId) continue;
    for (const r of rules) {
      if (!r.from) continue;
      let pos = 0;
      while ((pos = b.text.indexOf(r.from, pos)) >= 0) {
        if (!range || (pos >= range.start && pos + r.from.length <= range.end)) hits.push({ id: uid(), blockId: b.id, from: r.from, to: r.to || '', offset: pos, before: b.text, context: b.text.slice(Math.max(0, pos - 16), pos + r.from.length + 16), checked: true });
        pos += r.from.length;
      }
    }
  }
  return hits;
}
export function applyHits(doc, hits) {
  const chosen = hits.filter(h => h.checked); const grouped = new Map();
  for (const h of chosen) { const b = doc.blocks.find(b => b.id === h.blockId); if (!b || b.text !== h.before) throw Error('正文已经变化，请重新扫描'); if (!grouped.has(b.id)) grouped.set(b.id, []); grouped.get(b.id).push(h); }
  for (const list of grouped.values()) { list.sort((a,b) => a.offset - b.offset); for(let i = 1; i < list.length; i++) if(list[i].offset < list[i-1].offset + list[i-1].from.length) throw Error('规则命中重叠，请取消重叠项后应用'); }
  snapshot(doc, '批量修改前');
  for (const [id,list] of grouped) { const b = doc.blocks.find(b => b.id === id); let text = b.text; for (const h of list.reverse()) text = text.slice(0,h.offset) + h.to + text.slice(h.offset+h.from.length); editBlock(b, text); }
  return chosen.length;
}
export function documentText(doc, { mode = 'both', speakers = true, anonymous = false, annotations=true, key=false, includeMemos=false, includePrivate=false, includeSummary=false } = {}) {
  const lines = [];
  const view=annotations&&mode!=='notes'?annotatedTranscript(doc):null;
  if(view?.warnings.length)throw Error(view.warnings.join('；'));
  if (mode !== 'notes') for (const b of doc.blocks) { let speaker = b.speaker; if (anonymous && speaker) speaker = `说话人 ${doc.speakers.indexOf(speaker)+1}`; lines.push([speakers ? speaker : '', b.start === null ? '' : timeLabel(b.start)].filter(Boolean).join('  '), view?view.texts.get(b.id):b.text, ''); }
  if(view?.audioOnly.length){lines.push('【仅关联音频的标注】','以下标注没有正文插入位置，未猜测其在正文中的位置。');for(const n of view.audioOnly)lines.push(`${timeLabel(n.time)} – ${timeLabel(n.endTime)}  ${formatAnnotation(n,doc.convention.profile)} · ${n.status==='retained'?'已核查，保留不确定':n.status==='normal'?'描述记录':'待核实'}`);}
  if (mode !== 'body') {
    const issues=doc.notes.filter(isIssue),annotations=doc.notes.filter(isAnnotation);
    if(issues.length){lines.push('','【疑点复核】');for(const n of issues)lines.push(...issueExportLines(n,timeLabel));}
    if(annotations.length){lines.push('','【转写标注记录】');for(const n of annotations)lines.push(...annotationLines(n,timeLabel));}
  }
  if(includeMemos){const notes=doc.notes.filter(n=>!isReview(n)&&(includePrivate||memoVisibility(n)==='shareable'));if(notes.length)lines.push('',memoExportText(doc,notes));}
  if(includeSummary&&doc.summary?.text.trim())lines.push('','【文稿总结】',doc.summary.text);
  if(key)lines.push('',...conventionLines(doc.convention.profile));
  return lines.filter((v,i,a) => v || a[i-1]).join('\n');
}

// Choose by time, rather than document order: manual splits can have unsorted stamps.
export function blockAtTime(blocks,time){
 let match=null;
 for(const b of blocks)if(b.start!==null&&b.start<=time&&(!match||b.start>=match.start))match=b;
 return match&&(match.end===null||time<match.end)?match:null;
}
