import {playbackSteps,steppedRate} from './playback-settings.mjs';
// Parallel playback controls: pointer use must leave the editor's caret alone.
export function readingPlayback({root,pane,audio,getDocument,getSettings,isComposing,seekTo,setRate,togglePlay,fail}){
 let feedbackTimer;
 const ready=()=>!!(getDocument()?.audio&&!getDocument().audio.missing&&audio.src&&Number.isFinite(audio.duration)&&!audio.error);
 const status=root.querySelector('[data-reading-status]');
 const playButtons=[...root.querySelectorAll('[data-reading-play]')];
 const glyph=playing=>`<svg class="play-glyph" viewBox="0 0 24 24" aria-hidden="true">${playing?'<rect x="7" y="5" width="3" height="14" rx="1"/><rect x="14" y="5" width="3" height="14" rx="1"/>':'<path d="M9 5 20 12 9 19Z"/>'}</svg>`;
 function syncPlay(available){
  const playing=!audio.paused;
  for(const button of playButtons){
   button.disabled=!available;
   if(button.dataset.state===String(playing))continue;
   button.dataset.state=String(playing);button.innerHTML=glyph(playing);button.setAttribute('aria-label',playing?'暂停':'播放');
  }
 }
 function sync(){
  const visible=!!getDocument()&&getSettings()?.readingPlayback!==false;
  root.hidden=!visible;pane.classList.toggle('has-reading-playback',visible);
  const rate=audio.src?audio.playbackRate:(getDocument()?.playback.rate||1),available=ready(),steps=playbackSteps(getSettings());
  root.querySelectorAll('[data-reading-seek]').forEach(b=>{const back=Number(b.dataset.readingSeek)<0,delta=back?-steps.readingBack:steps.readingForward;b.dataset.readingSeek=String(delta);b.querySelector('strong').textContent=(back?'−':'+')+Math.abs(delta);b.title=(back?'后退':'前进')+' '+Math.abs(delta)+' 秒';b.setAttribute('aria-label',b.title);});
  root.querySelectorAll('[data-reading-rate]').forEach(b=>{const down=Number(b.dataset.readingRate)<0;b.dataset.readingRate=String((down?-1:1)*steps.readingRate);b.title=(down?'降低':'提高')+'播放速度，每次 '+steps.readingRate+' 倍';b.setAttribute('aria-label',b.title);});
  root.querySelectorAll('[data-reading-seek]').forEach(b=>b.disabled=!available);
  root.querySelectorAll('[data-reading-rate]').forEach(b=>b.disabled=!available||(Number(b.dataset.readingRate)<0?rate<=.25:rate>=3));
  root.querySelectorAll('[data-reading-reset]').forEach(b=>b.disabled=!available||rate===1);
  root.querySelectorAll('[data-reading-current]').forEach(e=>e.textContent=rate+'×');
  syncPlay(available);
  if(!visible){clearTimeout(feedbackTimer);status.textContent='';status.hidden=true;}
 }
 root.addEventListener('pointerdown',e=>{if(e.button===0&&e.pointerType==='mouse'&&e.target.closest('button'))e.preventDefault();});
 root.addEventListener('click',e=>{
  const button=e.target.closest('button');if(!button||button.disabled||!ready()||isComposing())return;
  try{
   let message;
   if(button.hasAttribute('data-reading-play')){
    const paused=audio.paused;togglePlay();message=paused?'播放':'暂停';
   }else if(button.hasAttribute('data-reading-seek')){
    const delta=Number(button.dataset.readingSeek);seekTo(audio.currentTime+delta);
    message=(delta<0?'后退':'前进')+' '+Math.abs(delta)+' 秒';
   }else if(button.hasAttribute('data-reading-reset')){
    setRate(1);message='播放速度 1×';
   }else{
    const next=steppedRate(audio.playbackRate,Number(button.dataset.readingRate));
    setRate(next);message='播放速度 '+next+'×';
   }
   clearTimeout(feedbackTimer);root.querySelectorAll('.is-confirmed').forEach(b=>b.classList.remove('is-confirmed'));button.classList.add('is-confirmed');status.textContent=message;status.hidden=false;
   feedbackTimer=setTimeout(()=>{button.classList.remove('is-confirmed');status.hidden=true;status.textContent='';},700);
   sync();
  }catch(e){fail(e);}
 });
 new ResizeObserver(entries=>pane.classList.toggle('reading-playback-compact',entries[0].contentRect.width<680)).observe(pane);
 for(const type of ['play','pause','loadedmetadata'])audio.addEventListener(type,()=>syncPlay(ready()));
 return {sync};
}
