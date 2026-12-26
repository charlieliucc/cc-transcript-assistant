// Application preferences; omitted values preserve the existing controls.
export const playbackStepFields=[
 {name:'readingBack',label:'后退秒数',value:5,min:.1,max:600,step:.1,unit:'秒',group:'reading'},
 {name:'readingForward',label:'前进秒数',value:5,min:.1,max:600,step:.1,unit:'秒',group:'reading'},
 {name:'readingRate',label:'倍速步长',value:.25,min:.05,max:1,step:.05,unit:'倍',group:'reading'},
 {name:'playerBack',label:'后退秒数',value:5,min:.1,max:600,step:.1,unit:'秒',group:'player'},
 {name:'playerForward',label:'前进秒数',value:5,min:.1,max:600,step:.1,unit:'秒',group:'player'},
 {name:'playerBackLarge',label:'大步后退秒数',value:15,min:.1,max:600,step:.1,unit:'秒',group:'player'},
 {name:'playerForwardLarge',label:'大步前进秒数',value:15,min:.1,max:600,step:.1,unit:'秒',group:'player'},
 {name:'playerRate',label:'倍速步长',value:.25,min:.05,max:1,step:.05,unit:'倍',group:'player'}
];
const valid=(v,f)=>typeof v==='number'&&Number.isFinite(v)&&v>=f.min&&v<=f.max&&Math.abs(v/f.step-Math.round(v/f.step))<1e-7;
export function playbackSteps(settings){return Object.fromEntries(playbackStepFields.map(f=>[f.name,valid(settings?.playbackSteps?.[f.name],f)?settings.playbackSteps[f.name]:f.value]));}
export function validatePlaybackSteps(value){
 if(value===undefined)return;
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('回听步进设置无效');
 for(const f of playbackStepFields)if(Object.hasOwn(value,f.name)&&!valid(value[f.name],f))throw Error(`${f.label}需为 ${f.min}–${f.max} ${f.unit}，以 ${f.step} 为步长。`);
}
export const steppedRate=(rate,delta)=>Math.max(.25,Math.min(3,Math.round((rate+delta)*100)/100));
