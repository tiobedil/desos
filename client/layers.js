import { createRangeSelection } from './range-selection.js';
import { h, Icon, setIcon } from './ui/index.js';
import { rubberBand } from './text-format.js';
import { BOUNCE, spring } from './bounce.js';
export function deviceKind(preset,presets){return presets[preset]?.device??'custom';}
export function createLayerDrawer({root,presets,collapsed=false,width=0,onResize,onSelect,onDrop,onCollapse,onRename,onSelectMany}){
  const list=root.querySelector('ol'),toggle=root.querySelector('#layers-toggle'),count=root.querySelector('#screens-count');
  const rows=new Map(),ghost=document.createElement('div');ghost.className='layer-ghost';ghost.hidden=true;ghost.setAttribute('aria-hidden','true');ghost.inert=true;document.body.append(ghost);
  let current=[],selected=new Set(),drag=null,scrollFrame=0;
  function setCollapsed(value){
    root.toggleAttribute('data-collapsed',value);list.hidden=value;
    toggle.setAttribute('aria-expanded',String(!value));toggle.setAttribute('aria-label',`${value?'Expand':'Minimize'} Layers`);toggle.title=`${value?'Expand':'Minimize'} Layers`;
    setIcon(toggle.querySelector('svg'),value?'chevron-down':'chevron-up');
  }
  // The drawer is clipped (overflow: hidden), so animating its width and height
  // reveals or hides the list instead of snapping. One box, 160ms, ease-out-quint.
  let collapseMotion;
  function animateCollapse(value){
    collapseMotion?.cancel();
    const from=root.getBoundingClientRect();
    setCollapsed(value);
    if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    const to=root.getBoundingClientRect();
    if(from.width===to.width&&from.height===to.height)return;
    if(value)list.hidden=false;
    const motion=collapseMotion=root.animate([{width:`${from.width}px`,height:`${from.height}px`},{width:`${to.width}px`,height:`${to.height}px`}],{duration:160,easing:'cubic-bezier(0.23, 1, 0.32, 1)'});
    motion.onfinish=()=>{if(collapseMotion===motion){collapseMotion=null;list.hidden=root.hasAttribute('data-collapsed');}};
    motion.oncancel=()=>{if(collapseMotion===motion){collapseMotion=null;list.hidden=root.hasAttribute('data-collapsed');}};
  }
  toggle.addEventListener('click',()=>{cancel();const value=!root.hasAttribute('data-collapsed');animateCollapse(value);onCollapse(value);});
  setCollapsed(collapsed);
  // The right edge drags the expanded width. Past the min or max it gives less and
  // less (the text box curve), then springs back with the shared bounce.
  const grip=root.querySelector('.layers-grip'),px=name=>parseFloat(getComputedStyle(root).getPropertyValue(name));
  let stopSpring=null;
  // While resizing, the right outline glows accent in the middle, fading to
  // transparent at both ends. It covers only the straight part between the
  // rounded corners. Tuned in dev/prototypes/edge-glow.jsx.
  const glow=h('div',{class:'layers-glow','aria-hidden':'true'});
  document.body.append(grip,glow);
  const placeGrip=()=>{
    const r=root.getBoundingClientRect(),radius=parseFloat(getComputedStyle(root).borderTopRightRadius)||0;
    Object.assign(grip.style,{left:`${r.right}px`,top:`${r.top}px`,height:`${r.height}px`});
    Object.assign(glow.style,{left:`${r.right}px`,top:`${r.top+radius}px`,height:`${Math.max(0,r.height-2*radius)}px`});
  };
  new ResizeObserver(placeGrip).observe(root);addEventListener('resize',placeGrip);
  const setWidth=w=>{root.style.setProperty('--layers-width',`${w}px`);placeGrip();};
  if(width>0)setWidth(width);
  // Holding the edge still for 2 seconds shows the width above the pointer, and it then
  // follows the drag. Starting to drag straight away never shows it.
  const sizeTip=h('div',{class:'ui-tooltip layers-size',popover:'manual',role:'status'});document.body.append(sizeTip);
  const showSize=(x,y,w)=>{
    sizeTip.textContent=`${Math.round(w)} px`;
    if(!sizeTip.matches(':popover-open'))sizeTip.showPopover();
    Object.assign(sizeTip.style,{left:`${x-sizeTip.offsetWidth/2}px`,top:`${y-sizeTip.offsetHeight-12}px`});
  };
  grip.addEventListener('pointerdown',event=>{
    if(event.button!==0)return;
    stopSpring?.();collapseMotion?.cancel();grip.setPointerCapture(event.pointerId);document.body.dataset.layersResize='';placeGrip();
    const min=px('--canvas-layers-width'),max=Math.max(min,Math.min(px('--canvas-layers-max-width'),innerWidth-2*px('--canvas-panel-inset'))),pull=px('--canvas-layers-pull');
    const startX=event.clientX,startY=event.clientY,startW=root.getBoundingClientRect().width;let w=startW,shown=false;
    // The number stops at the min and max: the stretch past them springs back, so it never counts.
    const shownWidth=()=>Math.min(max,Math.max(min,w));
    const hold=setTimeout(()=>{shown=true;showSize(startX,startY,shownWidth());},2000);
    const move=e=>{
      if(!shown&&Math.hypot(e.clientX-startX,e.clientY-startY)>=3)clearTimeout(hold);
      const raw=startW+e.clientX-startX;w=raw>max?max+rubberBand(raw-max,pull):raw<min?min-rubberBand(min-raw,pull):raw;setWidth(w);
      if(shown)showSize(e.clientX,e.clientY,shownWidth());
    };
    const up=()=>{
      clearTimeout(hold);if(sizeTip.matches(':popover-open'))sizeTip.hidePopover();
      grip.removeEventListener('pointermove',move);delete document.body.dataset.layersResize;
      const target=Math.min(max,Math.max(min,w));onResize?.(target);
      if(target===w)return;
      if(matchMedia('(prefers-reduced-motion: reduce)').matches)setWidth(target);
      else stopSpring=spring(w,target,setWidth,BOUNCE);
    };
    grip.addEventListener('pointermove',move);
    grip.addEventListener('lostpointercapture',up,{once:true});
  });
  // Items run bottom to top: { id, kind: 'screen' | 'text' | 'section', title, preset, component, depth }. `depth` is how
  // many sections the item is inside; its row is indented by that much. A component frame has its own icon. A text layer is named by
  // its content and cannot be renamed; `selection` is a set of layer ids.
  function update(items,selection){
    count.textContent=String(items.length);root.toggleAttribute('data-empty',!items.length);
    const focused=document.activeElement?.dataset.layerId;
    current=items.map(item=>item.id);selected=new Set(selection);
    const wanted=new Set(current);
    for(const [id,row] of rows)if(!wanted.has(id)){row.remove();rows.delete(id);}
    let previous=null;
    for(const item of [...items].reverse()){
      const {id,title,preset,kind:itemKind}=item;let row=rows.get(id);
      if(!row){
        const button=h('button',{type:'button',class:'layer-row ui-row',dataset:{layerId:id,rangeId:id}},
          h('span',{class:'layer-grab',dataset:{reorder:true},'aria-hidden':'true'},Icon('grabber',{className:'layer-grabber'}),Icon('custom',{className:'layer-device'})),
          h('span',{class:'layer-label'}));
        row=h('li',{},button);rows.set(id,row);
      }
      const button=row.firstElementChild,kind=itemKind==='text'?'text':itemKind==='section'?'section':item.component?'component':deviceKind(preset,presets);button.dataset.kind=itemKind;
      button.style.setProperty('--layer-depth',String(item.depth??0));
      if(button.dataset.device!==kind){setIcon(button.querySelector('.layer-device'),kind);button.dataset.device=kind;}
      if(!button.querySelector('.layer-label').isContentEditable && button.querySelector('.layer-label').textContent!==title)button.querySelector('.layer-label').textContent=title;button.dataset.tooltip='Drag to select, or drag the grip to reorder';
      button.setAttribute('aria-label',`${title}, ${itemKind==='text'?'Text':itemKind==='section'?'Section':item.component?'Component':presets[preset]?.label??'Custom'}`);button.setAttribute('aria-pressed',String(selected.has(id)));
      const next=previous?previous.nextElementSibling:list.firstElementChild;
      if(next!==row)list.insertBefore(row,next);previous=row;
    }
    if(focused && rows.has(focused) && document.activeElement?.dataset.layerId!==focused)rows.get(focused).firstElementChild.focus({preventScroll:true});
  }
  // The drop position is one line between two rows. It slides from gap to gap, and
  // a pointer outside the list keeps it at the nearest end instead of removing it.
  const line=document.createElement('div');line.className='layer-drop-line';line.setAttribute('aria-hidden','true');line.inert=true;line.hidden=true;list.append(line);
  function clearDrop(){line.hidden=true;}
  function targetAt(y){
    const candidates=[...list.children].filter(row=>row!==line).map(row=>[row.firstElementChild.dataset.layerId,row]).filter(([id])=>!drag.ids.includes(id));
    for(const [id,row] of candidates){
      const r=row.getBoundingClientRect();if(y>=r.bottom)continue;
      // The middle half of a section row drops into the section.
      if(row.firstElementChild.dataset.kind==='section' && y>r.top+r.height/4 && y<r.bottom-r.height/4)return{id,into:true};
      return{id,before:y<r.top+r.height/2};
    }
    return candidates.length?{id:candidates.at(-1)[0],before:false}:null;
  }
  function preview(){
    if(!drag?.moved)return;
    drag.target=targetAt(drag.y);
    for(const row of rows.values())row.firstElementChild.toggleAttribute('data-drop-into',drag.target?.into===true&&row===rows.get(drag.target.id));
    if(drag.target?.into)clearDrop();
    else if(drag.target){
      const row=rows.get(drag.target.id),half=parseFloat(getComputedStyle(root).getPropertyValue('--canvas-layer-gap'))/2;
      const y=(drag.target.before?row.offsetTop-half:row.offsetTop+row.offsetHeight+half)-line.offsetHeight/2;
      const show=line.hidden;
      if(show){line.style.transition='none';line.hidden=false;}
      line.style.transform=`translateY(${y}px)`;
      if(show){line.offsetWidth;line.style.transition='';}
    }else clearDrop();
    ghost.style.transform=`translate(${drag.pointerX-drag.offsetX}px,${drag.y-drag.offset}px)`;
  }
  function autoScroll(){
    scrollFrame=0;if(!drag?.moved)return;
    const rect=list.getBoundingClientRect(),edge=24;
    const delta=drag.y<rect.top+edge?-10:drag.y>rect.bottom-edge?10:0;
    if(delta){list.scrollTop+=delta;preview();}
    scrollFrame=requestAnimationFrame(autoScroll);
  }
  function cancel(){
    const old=drag;drag=null;cancelAnimationFrame(scrollFrame);clearDrop();for(const row of rows.values())row.firstElementChild.removeAttribute('data-drop-into');ghost.hidden=true;delete document.body.dataset.layerDrag;
    for(const row of rows.values())delete row.dataset.dragging;
    if(old && root.hasPointerCapture(old.pointer))root.releasePointerCapture(old.pointer);
  }
  const rangeSelection=createRangeSelection({root:list,items:()=>[...current].reverse(),selected:()=>[...selected],onChange:onSelectMany,toggleModifiers:true});
  list.addEventListener('dblclick',event=>{
    const label=event.target.closest('.layer-label');
    if(!label || label.isContentEditable || label.closest('[data-kind="text"]'))return;
    event.preventDefault();cancel();onRename(label.closest('[data-layer-id]').dataset.layerId,label);
  });
  list.addEventListener('pointerdown',event=>{
    if(event.target.isContentEditable || !event.target.closest('[data-reorder]'))return;
    const button=event.target.closest('[data-layer-id]');if(event.button!==0 || !button)return;
    const rect=button.getBoundingClientRect();drag={id:button.dataset.layerId,pointer:event.pointerId,x:event.clientX,pointerX:event.clientX,startY:event.clientY,y:event.clientY,left:rect.left,offsetX:event.clientX-rect.left,offset:event.clientY-rect.top,moved:false,shiftKey:event.shiftKey,metaKey:event.metaKey,ctrlKey:event.ctrlKey};

  });
  root.addEventListener('pointermove',event=>{
    if(!drag || event.pointerId!==drag.pointer)return;drag.y=event.clientY;drag.pointerX=event.clientX;
    if(!drag.moved && Math.hypot(event.clientX-drag.x,event.clientY-drag.startY)<4)return;
    event.preventDefault();
    if(!drag.moved){
      root.setPointerCapture(event.pointerId);
      drag.moved=true;if(!selected.has(drag.id))onSelect(drag.id,false);
      drag.ids=current.filter(id=>selected.has(id));
      document.body.dataset.layerDrag='';
      const button=rows.get(drag.id).firstElementChild;
      const width=button.offsetWidth;
      for(const id of drag.ids)rows.get(id).dataset.dragging='';
      const cards=[...current].reverse().filter(id=>drag.ids.includes(id)).map(id=>{
        const card=rows.get(id).firstElementChild.cloneNode(true);
        card.removeAttribute('data-layer-id');card.removeAttribute('data-range-id');card.tabIndex=-1;
        return card;
      });
      ghost.replaceChildren(...cards);
      ghost.style.width=`${width}px`;ghost.hidden=false;
      scrollFrame=requestAnimationFrame(autoScroll);
    }
    preview();
  });
  // Focus moves to a row after a click, which a browser treats as keyboard focus.
  // Track the last input so a pointer selection draws no ring and the keyboard still does.
  root.addEventListener('pointerdown',()=>root.setAttribute('data-pointer',''),true);
  document.addEventListener('keydown',()=>root.removeAttribute('data-pointer'),true);
  root.addEventListener('pointerup',event=>{
    if(!drag || event.pointerId!==drag.pointer)return;
    const old=drag;cancel();
    if(old.moved){
      if(old.target){
        const tops=new Map([...rows].map(([id,row])=>[id,row.getBoundingClientRect().top]));
        onDrop(old.ids,old.target.id,old.target.before,old.target.into===true);
        if(!matchMedia('(prefers-reduced-motion: reduce)').matches)for(const [id,row] of rows){
          const delta=tops.get(id)-row.getBoundingClientRect().top;
          if(delta)row.animate([{transform:`translateY(${delta}px)`},{transform:'none'}],{duration:180,easing:'cubic-bezier(0.23, 1, 0.32, 1)'});
        }
      }
    }
    else rangeSelection.select(old.id,old);
    rows.get(old.id)?.firstElementChild.focus({preventScroll:true});
  });
  root.addEventListener('pointercancel',cancel);root.addEventListener('lostpointercapture',()=>{if(drag)cancel();});window.addEventListener('blur',cancel);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel();});
  window.addEventListener('keydown',event=>{if(event.key==='Escape' && drag){event.preventDefault();event.stopImmediatePropagation();cancel();}},true);
  return {update,setCollapsed};
}
