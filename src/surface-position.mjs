// Measure layout dimensions, not the animated bounding box. A popover may be
// opening or reversing while it is repositioned (keyboard, resize, repeated tap).
export function positionPopover(panel,trigger,{side='bottom',align='end',gap=6,edge=8}={}) {
 const anchor=trigger.getBoundingClientRect(),width=panel.offsetWidth,height=panel.offsetHeight;
 const below=innerHeight-anchor.bottom-gap-edge,above=anchor.top-gap-edge;
 const topSide=side==='top'?height<=above||above>below:height>below&&above>below;
 const left=Math.max(edge,Math.min(align==='start'?anchor.left:anchor.right-width,innerWidth-width-edge));
 const top=Math.max(edge,Math.min(topSide?anchor.top-height-gap:anchor.bottom+gap,innerHeight-height-edge));
 const origin=Math.max(0,Math.min(width,(anchor.left+anchor.right)/2-left));
 panel.style.left=left+'px';panel.style.top=top+'px';
 panel.style.setProperty('--popover-origin',`${origin}px ${topSide?'bottom':'top'}`);
 panel.style.setProperty('--popover-shift',topSide?'4px':'-4px');
}
