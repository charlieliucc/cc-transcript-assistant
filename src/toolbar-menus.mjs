import {positionPopover} from './surface-position.mjs';

// Native popovers provide light dismissal without covering the document.
export function toolbarMenus({isComposing}) {
 const pairs=[['readingOptions','readingMenu'],['toolbarMore','toolbarMoreMenu']].map(([trigger,panel])=>({trigger:document.getElementById(trigger),panel:document.getElementById(panel)}));
 const items=panel=>[...panel.querySelectorAll('button:not(:disabled)')].filter(b=>b.getClientRects().length);
 function position({trigger,panel}) {
  positionPopover(panel,trigger);
 }
 function close(returnFocus=false) {
  const pair=pairs.find(({panel})=>panel.matches(':popover-open'));if(!pair)return false;
  pair.panel.hidePopover();if(returnFocus)pair.trigger.focus({preventScroll:true});return true;
 }
 for(const pair of pairs){
  const {trigger,panel}=pair;
  function open(last=false){if(trigger.disabled||isComposing())return;panel.showPopover();position(pair);(last?items(panel).at(-1):items(panel)[0])?.focus({preventScroll:true});}
  trigger.addEventListener('click',()=>{if(panel.matches(':popover-open'))panel.hidePopover();else open();});
  trigger.addEventListener('keydown',e=>{if(!['ArrowDown','ArrowUp'].includes(e.key))return;e.preventDefault();open(e.key==='ArrowUp');});
  panel.addEventListener('beforetoggle',e=>trigger.setAttribute('aria-expanded',String(e.newState==='open')));
  panel.addEventListener('keydown',e=>{
   if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
   const buttons=items(panel),at=buttons.indexOf(document.activeElement);e.preventDefault();e.stopPropagation();
   buttons[e.key==='Home'?0:e.key==='End'?buttons.length-1:(at+(e.key==='ArrowUp'?-1:1)+buttons.length)%buttons.length]?.focus({preventScroll:true});
  });
  // Dismiss before the item's handler opens/focuses its destination.
  if(panel.id==='toolbarMoreMenu')panel.addEventListener('click',e=>{if(e.target.closest('button')){panel.hidePopover();trigger.focus({preventScroll:true});}},true);
 }
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!e.isComposing&&!isComposing()&&!document.querySelector('#modal').open&&close(true)){e.preventDefault();e.stopImmediatePropagation();}},true);
 window.addEventListener('resize',()=>pairs.forEach(pair=>{if(pair.panel.matches(':popover-open'))position(pair);}));
 return {close};
}
