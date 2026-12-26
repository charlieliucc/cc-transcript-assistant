export const approaches = {custom:'自定义',thematic:'主题分析',ipa:'解释现象学分析（IPA）',ca:'会话分析（CA）',discourse:'话语分析'};
export const annotationTypes = {inaudible:'听不清',uncertain:'听辨存疑',description:'转录者描述',nonverbal:'非语言行为',speaker:'说话人存疑'};
export const preferenceLabels = {fillers:'填充词',repetitions:'重复',pauses:'停顿',nonverbal:'非语言行为'};
export const preferenceOptions = {
 fillers:{preserve:'保留',selective:'按研究目的选择性删减',remove:'经人工确认后删减'},
 repetitions:{preserve:'保留',selective:'按研究目的选择性删减',remove:'经人工确认后删减'},
 pauses:{none:'不要求标记',significant:'标记显著停顿',duration:'记录停顿时长'},
 nonverbal:{none:'不要求标记',selective:'选择性记录',detailed:'详细记录'}
};
export function newProfile(approach='custom') {
 if(!Object.hasOwn(approaches,approach))throw Error('未知的研究方法');
 const detailed=approach==='ca'||approach==='discourse';
 return {id:crypto.randomUUID(),version:1,name:approach==='custom'?'自定义转写约定':approaches[approach]+' · 起始模板',approach,
  preferences:{fillers:'preserve',repetitions:'preserve',grammar:'preserve',pauses:detailed?'duration':'significant',nonverbal:detailed?'detailed':'selective'},
  symbols:{inaudible:'[听不清]',uncertain:'({text}?)',description:'(({text}))',nonverbal:'(({text}))',speaker:'[说话人存疑：{text}]'},
  description:'',createdAt:Date.now()};
}
export function validateProfile(p) {
 if(!p||typeof p.id!=='string'||!p.id||!Number.isInteger(p.version)||p.version<1||typeof p.name!=='string'||!p.name.trim()||p.name.length>160||!Object.hasOwn(approaches,p.approach)||typeof p.description!=='string'||!Number.isFinite(p.createdAt)||!p.preferences||p.preferences.grammar!=='preserve'||!p.symbols)throw Error('转写约定无效');
 for(const [key,options] of Object.entries(preferenceOptions))if(!Object.hasOwn(options,p.preferences[key]))throw Error('转写偏好无效');
 for(const key of Object.keys(annotationTypes)){
  const pattern=p.symbols[key];
  if(typeof pattern!=='string'||!pattern.trim()||pattern.length>200||/[\r\n]/.test(pattern)||(/\{(?!text\})|(?<!\{text)\}/.test(pattern)))throw Error('标注符号只能使用 {text} 占位符');
  if(key!=='inaudible'&&!pattern.includes('{text}'))throw Error('此类标注符号需要包含 {text}');
 }
 return structuredClone(p);
}
export function reviseProfile(previous,changes) {
 return validateProfile({...structuredClone(previous),...changes,id:previous.id,version:previous.version+1,createdAt:Date.now()});
}
export function formatAnnotation(note,profile) {
 const text=note.value||(note.kind==='issue'?note.proposal:'')||note.anchor?.text||note.quote||annotationTypes[note.category];
 return profile.symbols[note.category].replaceAll('{text}',()=>text);
}
export function conventionLines(profile) {
 return ['【转写约定与符号说明】',`${profile.name} · v${profile.version}`,`研究方法：${approaches[profile.approach]}（由研究者选择；模板可修改）`,
  ...Object.entries(preferenceLabels).map(([key,label])=>`${label}：${preferenceOptions[key][profile.preferences[key]]}`),'语法与措辞：保留原有表达',
  ...Object.entries(annotationTypes).map(([key,label])=>`${label}：${profile.symbols[key]}`),...(profile.description?[`补充约定：${profile.description}`]:[]),
  '上述内容为当前采用的转写约定，不表示每项要求均已执行或核实。'];
}
