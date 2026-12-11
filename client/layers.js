import { createRangeSelection } from './range-selection.js';
import { h, Icon, setIcon } from './ui/index.js';
import { rubberBand } from './text-format.js';
import { BOUNCE, spring } from './bounce.js';
import { createSectionSplit } from './layers-split.js';
export function deviceKind(preset,presets){return presets[preset]?.device??'custom';}
// Arrows and decisions are always drawn over everything else, so they sit in their own section at the top of the list: their
// rows can be chosen but not dragged or dropped between. A heading row (Arrows, Layers) only opens and closes its section.
const FIXED=new Set(['arrow','decision','heading']);
export function createLayerDrawer({root,presets,collapsed=false,width=0,onResize,onSelect,onDrop,onCollapse,onRename,onSelectMany,onFold,onAction,boards={},split=null,onSplit}){
  // Layers and Arrows are two lists in two sections of their own, each scrolling by itself; `sections` holds all three.
  const list=root.querySelector('#layers-list'),boardList=root.querySelector('#boards-list'),arrowList=root.querySelector('#arrows-list'),sections=root.querySelector('.layers-sections'),toggle=root.querySelector('#layers-toggle'),count=root.querySelector('#frames-count');
  const rows=new Map(),ghost=document.createElement('div');ghost.className='layer-ghost';ghost.hidden=true;ghost.setAttribute('aria-hidden','true');ghost.inert=true;document.body.append(ghost);
  let current=[],selected=new Set(),drag=null,scrollFrame=0,info=new Map(),folding=false;
  const FOLD_MS=180,FOLD_EASE='cubic-bezier(0.23, 1, 0.32, 1)';
  // A section opens and closes in the same time and on the same curve as the rows of a folder or section (FOLD_MS). canvas.css gives the Arrows arrow the same duration and curve.
  const SECTION_MS=FOLD_MS,SECTION_EASE=FOLD_EASE;let sectionMotion=null;
  // Each shown section's height and the room above it (a closed Arrows section floats to the bottom, so there can be some).
  function placeSections(){
    const places=new Map(),top=sections.getBoundingClientRect().top;let edge=top;
    for(const name of ['boards','layers','arrows']){
      const el=headSection.get(`group:${name}`);if(el.hidden)continue;
      const box=el.getBoundingClientRect();places.set(name,{height:box.height,gap:Math.max(0,box.top-edge)});edge=box.bottom;
    }
    return places;
  }
  // A section opening or closing, or the lines between sections going back to an equal share, glides: every section moves from where it
  // was to where it ends up on one curve. beginGlide() notes where they are and, from then on, gives the lists their final room at once
  // (no padding transition) so the end that is measured is the real one; endGlide() measures the end and moves the sections there.
  // `held` are rows that are only waiting to be removed when it is over. The sections' own edges are what move, so a closing section's
  // rows are cut off by it from below and its heading stays where it is.
  const reducedMotion=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
  function beginGlide(){
    const from=placeSections();
    sectionMotion?.cancel();sections.toggleAttribute('data-lifting',true);
    return {from,held:[]};
  }
  function endGlide(glide){
    // Sizes the person dragged are applied in the same step, not a moment later, so the end that is measured is the one that stays.
    sectionSplit.refresh();
    for(const row of glide.held)row.hidden=true;
    const to=placeSections();
    for(const row of glide.held)row.hidden=false;
    const slides=[];
    for(const [name,start] of glide.from){
      const end=to.get(name);if(!end)continue;
      // A section whose height changes blurs the rows at the edge that sweeps over them (canvas.css, data-sweeping).
      if(start.height!==end.height){const el=headSection.get(`group:${name}`);el.style.setProperty('--sweep-head',`${el.querySelector('.layer-heading-row')?.offsetHeight??0}px`);el.setAttribute('data-sweeping','');}
      const fixed={flex:'0 0 auto',minHeight:'0px',maxHeight:'none',overflow:'hidden'};
      slides.push(headSection.get(`group:${name}`).animate([{...fixed,height:`${start.height}px`,marginTop:`${start.gap}px`},{...fixed,height:`${end.height}px`,marginTop:`${end.gap}px`}],{duration:SECTION_MS,easing:SECTION_EASE}));
    }
    const slide=sectionMotion=Promise.all(slides.map(animation=>animation.finished));
    slide.cancel=()=>{for(const animation of slides)animation.cancel();};
    const done=()=>{for(const row of glide.held)row.remove();for(const el of headSection.values()){el.removeAttribute('data-sweeping');el.style.removeProperty('--sweep-head');}if(sectionMotion===slide){sectionMotion=null;sections.removeAttribute('data-lifting');}};
    slide.then(done,done);
  }
  const glideAround=change=>{if(reducedMotion()){change();return;}const glide=beginGlide();change();endGlide(glide);};
  function setCollapsed(value){
    root.toggleAttribute('data-collapsed',value);sections.hidden=value;
    toggle.setAttribute('aria-expanded',String(!value));toggle.setAttribute('aria-label',value?'Open sidebar':'Close sidebar');toggle.title=value?'Open sidebar':'Close sidebar';
    setIcon(toggle.querySelector('svg'),value?'sidebar-open':'sidebar-close');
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
    if(value)sections.hidden=false;
    const motion=collapseMotion=root.animate([{width:`${from.width}px`,height:`${from.height}px`},{width:`${to.width}px`,height:`${to.height}px`}],{duration:160,easing:'cubic-bezier(0.23, 1, 0.32, 1)'});
    motion.onfinish=()=>{if(collapseMotion===motion){collapseMotion=null;sections.hidden=root.hasAttribute('data-collapsed');}};
    motion.oncancel=()=>{if(collapseMotion===motion){collapseMotion=null;sections.hidden=root.hasAttribute('data-collapsed');}};
  }
  toggle.addEventListener('click',()=>{cancel();const value=!root.hasAttribute('data-collapsed');animateCollapse(value);onCollapse(value);});
  setCollapsed(collapsed);
  const headSection=new Map([['group:boards',sections.querySelector('[data-section="boards"]')],['group:arrows',sections.querySelector('[data-section="arrows"]')],['group:layers',sections.querySelector('[data-section="layers"]')]]);
  const sectionSplit=createSectionSplit({root:sections,sizes:split,onChange:onSplit,glide:glideAround});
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
  // Double click on the edge puts the width back to the default (--canvas-layers-default-width).
  grip.addEventListener('dblclick',event=>{
    event.preventDefault();stopSpring?.();collapseMotion?.cancel();
    const from=root.getBoundingClientRect().width,target=px('--canvas-layers-default-width');onResize?.(target);
    if(from===target)return;
    if(matchMedia('(prefers-reduced-motion: reduce)').matches)setWidth(target);
    else stopSpring=spring(from,target,setWidth,BOUNCE);
  });
  // Items run bottom to top: { id, kind: 'screen' | 'text' | 'section' | 'arrow' | 'decision' | 'board' | 'folder' | 'heading', title, preset, component, depth, parent, children, folded }.
  // `depth` is how many sections the item is inside; its row is indented by that much, and `parent` is the
  // layer id of the section it is in. A section with `children` (how many rows it holds) has a chevron that folds its rows away
  // (`folded`: they are left out of `items`). A component frame has its own icon. A text layer is named by
  // its content and cannot be renamed; `selection` is a set of layer ids.
  function update(items,selection){
    count.textContent=String(items.length);root.toggleAttribute('data-empty',!items.length);
    const focused=document.activeElement?.dataset.layerId;
    current=items.map(item=>item.id);selected=new Set(selection);info=new Map(items.map(item=>[item.id,item]));
    const wanted=new Set(current),motion=folding&&!matchMedia('(prefers-reduced-motion: reduce)').matches;folding=false;
    // A section opening or closing (a heading's arrow) glides as one piece, instead of every row opening on its own: `lift` holds what
    // that needs. The Arrows section is the last one, so it grows and shrinks from the bottom edge, its heading riding with its rows.
    const toggled=[...headSection].some(([headId,section])=>{const head=info.get(headId);return head&&!section.hidden&&section.hasAttribute('data-folded')!==!!head.folded;});
    const lift=motion&&toggled?beginGlide():null;
    const inList=row=>!row.classList.contains('layers-head');
    // Rows a fold hides close up and fade; rows it shows open and fade in (FOLD_MS).
    for(const [id,row] of rows)if(!wanted.has(id)){
      rows.delete(id);
      if(lift&&inList(row)){row.dataset.leaving='';row.inert=true;lift.held.push(row);continue;}
      if(!motion||row.classList.contains('layers-head')){row.remove();continue;}
      row.dataset.leaving='';row.inert=true;
      // fill: forwards keeps it closed until it is removed, or it would flash back for a frame.
      row.animate([{height:`${row.offsetHeight}px`,marginTop:getComputedStyle(row).marginTop,opacity:1},{height:'0px',marginTop:'0px',opacity:0}],{duration:FOLD_MS,easing:FOLD_EASE,fill:'forwards'}).finished.then(()=>row.remove(),()=>row.remove());
    }
    const fresh=new Set();
    const lastIn=new Map();
    for(const item of [...items].reverse()){
      const {id,title,preset,kind:itemKind}=item;let row=rows.get(id);
      if(!row){
        // A heading row starts with its own arrow (right when closed, down when open) in the slot a layer's icon takes, so the
        // heading's name lines up with the names under it; a heading can also carry buttons (`actions`: [{ name, icon, label }]) at its end.
        const heading=itemKind==='heading';
        const button=h('button',{type:'button',class:`layer-row ui-row${heading?' layer-heading-row':''}`,dataset:{layerId:id,rangeId:id}},
          heading?Icon('chevron-down',{className:'layer-chevron'}):Icon('custom',{className:'layer-device'}),
          h('span',{class:'layer-label'}),
          h('span',{class:'layer-dot',hidden:true,'aria-hidden':'true'}),
          h('span',{class:'layer-count',hidden:true}),
          h('span',{class:'layer-fold',dataset:{fold:''},role:'button','aria-label':'Fold','aria-expanded':'true',hidden:true},Icon('chevron-down')));
        row=h(heading?'div':'li',heading?{class:'layers-head'}:{},button);rows.set(id,row);if(!heading)fresh.add(row);
      }
      const button=row.firstElementChild,kind=itemKind==='text'?'text':itemKind==='section'?'section':itemKind==='arrow'?(item.arrowKind==='elbow'?'elbow':'arrow'):itemKind==='decision'?'decision':itemKind==='heading'?'chevron-down':itemKind==='folder'?(item.folded?'folder':'folder-open'):itemKind==='board'?'document':item.component?'component':item.state?'state':deviceKind(preset,presets);button.dataset.kind=itemKind;
      button.style.setProperty('--layer-depth',String(item.depth??0));
      const fold=button.querySelector('.layer-fold');fold.hidden=!item.children;
      if(item.children){fold.setAttribute('aria-expanded',String(!item.folded));fold.setAttribute('aria-label',`${item.folded?'Show':'Hide'} what is in ${title}`);fold.dataset.tooltip=item.folded?'Show contents':'Hide contents';}
      button.toggleAttribute('data-folded',!!item.folded);
      // A folded section or folder says how many rows it holds (`children`), in secondary text beside its arrow; a heading does not. A folded folder
      // with the open board inside it (`holdsOpenBoard`) also shows an accent dot before the count.
      const total=itemKind==='heading'?0:item.children??0,tally=button.querySelector('.layer-count');tally.hidden=!(item.folded&&total);if(!tally.hidden&&tally.textContent!==String(total))tally.textContent=String(total);
      button.querySelector('.layer-dot').hidden=!(item.folded&&item.holdsOpenBoard);
      if(itemKind==='heading'){
        // The buttons sit in one box that carries an empty tooltip, so pointing at the gaps between them shows nothing (not the heading's own).
        let box=button.querySelector('.layer-actions');
        if(!box){box=h('span',{class:'layer-actions'});box.dataset.tooltip='';button.append(box);}
        const wanted=new Set((item.actions??[]).map(action=>action.name));
        for(const old of box.querySelectorAll('.layer-action'))if(!wanted.has(old.dataset.action))old.remove();
        for(const {name,icon,label,shortcut} of item.actions??[]){
          let action=box.querySelector(`.layer-action[data-action="${name}"]`);
          if(!action){action=h('span',{class:'layer-action',dataset:{action:name},role:'button',tabindex:'0'},Icon(icon));action.dataset.icon=icon;}
          if(action.dataset.icon!==icon){setIcon(action.querySelector('svg'),icon);action.dataset.icon=icon;}
          action.setAttribute('aria-label',label);action.dataset.tooltip=label;if(shortcut)action.dataset.shortcut=shortcut;else delete action.dataset.shortcut;
          box.append(action);
        }
        box.hidden=!wanted.size;
        button.setAttribute('aria-expanded',String(!item.folded));
      }
      else if(button.dataset.device!==kind){setIcon(button.querySelector('.layer-device'),kind);button.dataset.device=kind;}
      if(!button.querySelector('.layer-label').isContentEditable && button.querySelector('.layer-label').textContent!==title)button.querySelector('.layer-label').textContent=title;delete button.dataset.tooltip;
      button.setAttribute('aria-label',`${title}, ${itemKind==='text'?'Text':itemKind==='section'?'Section':itemKind==='arrow'?'Arrow':itemKind==='decision'?'Decision':itemKind==='heading'?'Heading':itemKind==='folder'?(item.holdsOpenBoard&&item.folded?'Folder, holds the open board':'Folder'):itemKind==='board'?'Board':item.component?'Component':item.state?`State of ${item.stateOf}`:presets[preset]?.label??'Custom'}`);if(itemKind==='heading')button.removeAttribute('aria-pressed');else button.setAttribute('aria-pressed',String(selected.has(id)));
      // A board or folder picked with Shift or Command shows a faded accent; the open board shows a deeper one, but only when it was picked too.
      const picked=(itemKind==='board'||itemKind==='folder')&&!!item.chosen;
      button.toggleAttribute('data-chosen',picked&&!item.active);button.toggleAttribute('data-chosen-here',picked&&!!item.active);
      // A heading goes first in its section; every other row goes in its list, in order. Arrows and decisions have a list of their own.
      if(itemKind==='heading'){const section=headSection.get(id);if(row.parentNode!==section)section.insertBefore(row,section.querySelector('ol'));continue;}
      const target=itemKind==='arrow'||itemKind==='decision'?arrowList:itemKind==='board'||itemKind==='folder'?boardList:list,previous=lastIn.get(target);
      let next=previous?previous.nextElementSibling:target.firstElementChild;while(next?.hasAttribute('data-leaving'))next=next.nextElementSibling;
      if(next!==row)target.insertBefore(row,next);lastIn.set(target,row);
    }
    // The gap between rows is each row's top margin, so it closes and opens with the row.
    if(motion&&!lift)for(const row of fresh){const height=row.offsetHeight,margin=getComputedStyle(row).marginTop;row.animate([{height:'0px',marginTop:'0px',opacity:0},{height:`${height}px`,marginTop:margin,opacity:1}],{duration:FOLD_MS,easing:FOLD_EASE});}
    // A section shows only while its heading is there, and is closed when its heading says so. A list with no rows left (rows that are
    // closing up do not count) has no room under it, which closes up with the same 180ms as the rows.
    for(const [headId,section] of headSection){section.hidden=!rows.has(headId);section.toggleAttribute('data-folded',!!info.get(headId)?.folded);}
    for(const ol of [boardList,arrowList,list])ol.toggleAttribute('data-closed',![...ol.children].some(row=>row.tagName==='LI'&&!row.hasAttribute('data-leaving')));
    if(lift)endGlide(lift);
    if(focused && rows.has(focused) && document.activeElement?.dataset.layerId!==focused)rows.get(focused).firstElementChild.focus({preventScroll:true});
  }
  // The drop position is one line between two rows. It slides from gap to gap, and
  // a pointer outside the list keeps it at the nearest end instead of removing it.
  const line=document.createElement('div');line.className='layer-drop-line';line.setAttribute('aria-hidden','true');line.inert=true;line.hidden=true;list.append(line);
  function clearDrop(){line.hidden=true;}
  // Where a drop lands. Over the middle half of a section row: into that section, on top.
  // Otherwise in the gap nearest the pointer, at a nesting level picked by how far right the
  // pointer is: the gap under the last row of a section can be inside that section (indented)
  // or below the section itself (less indented), and the line shows which.
  const nest=()=>parseFloat(getComputedStyle(root).getPropertyValue('--canvas-layer-nest'))||16;
  const depthOf=id=>info.get(id)?.depth??0;
  // A section of the canvas or a folder of boards holds rows: a drop on its middle goes inside it.
  const isContainer=id=>['section','folder'].includes(info.get(id)?.kind);
  const isBoardRow=id=>['board','folder'].includes(info.get(id)?.kind);
  function targetAt(x,y){
    const moving=id=>{for(let at=id;at;at=info.get(at)?.parent)if(drag.ids.includes(at))return true;return false;};
    const visible=[...drag.list.children].filter(row=>row!==line&&!row.hasAttribute('data-leaving')).map(row=>row.firstElementChild.dataset.layerId).filter(id=>!moving(id)&&!FIXED.has(info.get(id)?.kind));
    if(!visible.length)return null;
    let gap=visible.length;
    for(const [index,id] of visible.entries()){
      const r=rows.get(id).getBoundingClientRect();if(y>=r.bottom)continue;
      if(isContainer(id) && y>r.top+r.height/4 && y<r.bottom-r.height/4)return{id,into:true};
      gap=y<r.top+r.height/2?index:index+1;break;
    }
    const above=visible[gap-1],below=visible[gap];
    const emptySection=id=>isContainer(id)&&!info.get(id)?.children;
    const min=below?depthOf(below):0,max=Math.max(min,above?depthOf(above)+(emptySection(above)?1:0):0);
    const first=rows.get(visible[0]).firstElementChild,base=first.getBoundingClientRect().left+parseFloat(getComputedStyle(first).paddingInlineStart)-depthOf(visible[0])*nest();
    const depth=Math.min(max,Math.max(min,Math.floor((x-base)/nest())));
    const place={gap,above,below,depth};
    if(below && depthOf(below)===depth)return{...place,id:below,before:true};
    if(above && depth===depthOf(above)+1)return{...place,id:above,into:true,end:true};
    let at=above;while(at && depthOf(at)>depth)at=info.get(at).parent;
    return at?{...place,id:at,before:false}:{...place,id:below,before:true};
  }
  function preview(){
    if(!drag?.moved)return;
    drag.target=targetAt(drag.pointerX,drag.y);
    const t=drag.target,onRow=!!t?.into&&!t.end;
    for(const row of rows.values())row.firstElementChild.toggleAttribute('data-drop-into',onRow&&row===rows.get(t.id));
    if(onRow||!t)clearDrop();
    else{
      // The line sits in the gap and starts where a row at the drop's level starts its icon.
      const half=parseFloat(getComputedStyle(root).getPropertyValue('--canvas-layer-gap'))/2;
      // Above the first row there is no room for the gap, and a line outside the list would be clipped: it stays at the list's top edge.
      const y=Math.max(0,(t.below?rows.get(t.below).offsetTop-half:rows.get(t.above).offsetTop+rows.get(t.above).offsetHeight+half)-line.offsetHeight/2);
      const show=line.hidden;
      if(show){line.style.transition='none';line.hidden=false;}
      line.style.transform=`translateY(${y}px)`;line.style.setProperty('--drop-depth',String(t.depth));
      if(show){line.offsetWidth;line.style.transition='';}
    }
    ghost.style.transform=`translate(${drag.pointerX-drag.offsetX}px,${drag.y-drag.offset}px)`;
  }
  function autoScroll(){
    scrollFrame=0;if(!drag?.moved)return;
    const rect=drag.list.getBoundingClientRect(),edge=24;
    const delta=drag.y<rect.top+edge?-10:drag.y>rect.bottom-edge?10:0;
    if(delta){drag.list.scrollTop+=delta;preview();}
    scrollFrame=requestAnimationFrame(autoScroll);
  }
  function cancel(){
    const old=drag;drag=null;cancelAnimationFrame(scrollFrame);clearDrop();for(const row of rows.values())row.firstElementChild.removeAttribute('data-drop-into');ghost.hidden=true;delete document.body.dataset.layerDrag;
    for(const row of rows.values())delete row.dataset.dragging;
    if(old && root.hasPointerCapture(old.pointer))root.releasePointerCapture(old.pointer);
  }
  const rangeSelection=createRangeSelection({root:sections,startTarget:'[data-layer-id]:not([data-kind="board"]):not([data-kind="folder"])',items:()=>[...current].filter(id=>info.get(id)?.kind!=='heading'&&!isBoardRow(id)).reverse(),selected:()=>[...selected],onChange:ids=>{const group=ids.find(id=>info.get(id)?.kind==='heading');if(group){folding=true;onFold?.(group);folding=false;}else onSelectMany(ids);},toggleModifiers:true});
  // Boards and folders are chosen the same way (Shift and Command or Ctrl add rows), but among themselves, top row first.
  const boardSelection=createRangeSelection({items:()=>[...current].filter(isBoardRow).reverse(),selected:()=>current.filter(id=>isBoardRow(id)&&info.get(id)?.chosen),onChange:ids=>boards.select?.(ids),toggleModifiers:true});
  // The chevron on a section row folds its contents away; it never selects or drags the row.
  sections.addEventListener('pointerdown',event=>{
    if(event.target.matches?.('.layer-actions')){event.preventDefault();event.stopPropagation();return;}
    const fold=event.target.closest?.('[data-fold],[data-action]');if(!fold)return;
    event.preventDefault();event.stopPropagation();
    folding=true;if(fold.dataset.action)onAction?.(fold.dataset.action);else onFold?.(fold.closest('[data-layer-id]').dataset.layerId);folding=false;
  },true);
  sections.addEventListener('click',event=>{if(event.target.matches?.('.layer-actions')||event.target.closest?.('[data-fold],[data-action]')){event.preventDefault();event.stopPropagation();}},true);
  // A name being renamed sits inside its row's button: a Space typed into it would also press the button (its pressed
  // look, and in some browsers a click that opens the board or folds the folder). The space is typed here instead.
  for(const type of ['keydown','keyup'])sections.addEventListener(type,event=>{
    if(event.key!==' '||!event.target.isContentEditable||!event.target.closest('[data-layer-id]'))return;
    event.preventDefault();if(type==='keydown')document.execCommand('insertText',false,' ');
  },true);
  // A button at the end of a heading is a span with a role, so Enter and Space press it here.
  sections.addEventListener('keydown',event=>{
    const action=event.target.closest?.('[data-action]');if(!action||event.target!==action||(event.key!=='Enter'&&event.key!==' '))return;
    event.preventDefault();event.stopPropagation();folding=true;onAction?.(action.dataset.action);folding=false;
  });
  // Enter or Space on a focused board or folder; the menu, Delete, F2 and a middle click are for boards and folders too.
  const boardButton=event=>{const button=event.target.closest?.('[data-layer-id]');return button&&isBoardRow(button.dataset.layerId)?button:null;};
  sections.addEventListener('click',event=>{
    // A space typed into a name being renamed also reaches its row as a keyboard click: it is part of the name, not a press.
    const button=event.detail===0?boardButton(event):null;if(!button||button.querySelector('[contenteditable]'))return;
    const id=button.dataset.layerId;if(info.get(id).kind==='board')boards.open?.(id);else{folding=true;onFold?.(id);folding=false;}
  });
  sections.addEventListener('auxclick',event=>{const button=event.button===1?boardButton(event):null;if(!button||info.get(button.dataset.layerId).kind!=='board')return;event.preventDefault();boards.open?.(button.dataset.layerId,{newTab:true});});
  sections.addEventListener('contextmenu',event=>{
    const button=boardButton(event);if(!button)return;
    event.preventDefault();cancel();
    const box=button.getBoundingClientRect(),keyboard=event.clientX===0&&event.clientY===0;
    boards.menu?.(button.dataset.layerId,keyboard?box.left+24:event.clientX,keyboard?box.bottom:event.clientY);
  });
  sections.addEventListener('keydown',event=>{
    const button=boardButton(event);if(!button||event.target!==button)return;
    const id=button.dataset.layerId;
    if(event.key==='Delete'||event.key==='Backspace'){event.preventDefault();event.stopPropagation();boards.remove?.(id);}
    else if(event.key==='F2'){event.preventDefault();onRename(id,button.querySelector('.layer-label'));}
  });
  sections.addEventListener('dblclick',event=>{
    const label=event.target.closest('.layer-label');
    if(!label || label.isContentEditable || label.closest('[data-kind="text"],[data-kind="arrow"],[data-kind="decision"],[data-kind="heading"]'))return;
    event.preventDefault();cancel();onRename(label.closest('[data-layer-id]').dataset.layerId,label);
  });
  sections.addEventListener('pointerdown',event=>{
    if(event.target.isContentEditable)return;
    const button=event.target.closest('[data-layer-id]');if(event.button!==0 || !button)return;
    const rect=button.getBoundingClientRect();drag={id:button.dataset.layerId,pointer:event.pointerId,x:event.clientX,pointerX:event.clientX,startY:event.clientY,y:event.clientY,left:rect.left,offsetX:event.clientX-rect.left,offset:event.clientY-rect.top,top:rect.top,bottom:rect.bottom,moved:false,list:button.closest('ol')??list,fixed:FIXED.has(info.get(button.dataset.layerId)?.kind),shiftKey:event.shiftKey,metaKey:event.metaKey,ctrlKey:event.ctrlKey};

  });
  root.addEventListener('pointermove',event=>{
    if(!drag || event.pointerId!==drag.pointer || drag.fixed)return;drag.y=event.clientY;drag.pointerX=event.clientX;
    if(!drag.moved && Math.hypot(event.clientX-drag.x,event.clientY-drag.startY)<4)return;
    event.preventDefault();
    if(!drag.moved){
      root.setPointerCapture(event.pointerId);
      drag.moved=true;
      // A board or folder moves with the boards and folders chosen with it, and a press on one that is not chosen takes just that one (a click would open it).
      if(isBoardRow(drag.id))drag.ids=info.get(drag.id)?.chosen?current.filter(id=>info.get(id)?.chosen&&isBoardRow(id)):[drag.id];
      else{
        if(!selected.has(drag.id))onSelect(drag.id,false);
        drag.ids=current.filter(id=>selected.has(id)&&!FIXED.has(info.get(id)?.kind)&&!isBoardRow(id));
      }
      if(line.parentNode!==drag.list)drag.list.append(line);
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
    // A board or folder let go over its own row, without going sideways (which picks a folder level), was a click
    // that wobbled: it would go back where it was, so it opens or chooses the row instead.
    if(old.moved&&isBoardRow(old.id)&&old.y>=old.top&&old.y<=old.bottom&&Math.abs(old.pointerX-old.x)<12)old.moved=false;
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
    else if(isBoardRow(old.id)){
      // Only Shift or Command (Ctrl) chooses a board or folder. A plain press lets go of the chosen rows, and opens a board;
      // on a folder it does nothing else (a folder folds only by its arrow, like a section).
      const modified=old.shiftKey||old.metaKey||old.ctrlKey;
      if(modified)boardSelection.select(old.id,old);
      else{boards.select?.([]);if(info.get(old.id).kind==='board')boards.open?.(old.id);}
    }
    else rangeSelection.select(old.id,old);
    rows.get(old.id)?.firstElementChild.focus({preventScroll:true});
  });
  root.addEventListener('pointercancel',cancel);root.addEventListener('lostpointercapture',()=>{if(drag)cancel();});window.addEventListener('blur',cancel);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel();});
  window.addEventListener('keydown',event=>{if(event.key==='Escape' && drag){event.preventDefault();event.stopImmediatePropagation();cancel();}},true);
  return {update,setCollapsed,sections:sectionSplit};
}
