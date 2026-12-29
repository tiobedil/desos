import './boot.js';
import { push as pushDocument, flush as flushDocument, holdWhile, updatedFromFile, boardKey, canvasId, boardId, boards as boardsListing, canvas as canvasInfo, onBoards, openBoard, goHome, refreshBoards, connected as serverConnected, lookOnly } from './document-sync.js';
import { call as callServer, canvasUrl } from './canvas-api.js';
import { canvasFileName } from './board-file.js';
import { middleParts, measurer } from './middle-ellipsis.js';
import './tooltip.js';
import './shortcuts.js';
import { settings } from './settings.js';
import './tips.js';
import {renderChangelog} from './changelog.js';
import {renderInstallGuide} from './install-guide.js';
import {version} from './version.js';
import {compareVersions,fetchLatestVersion,isLocalHost} from './update-check.js';
import {renderUpdate,renderUpdateMessage} from './update-guide.js';
import {createBoardsPanel} from './boards-panel.js';
import {watchToast} from './toast.js';
import './device-gate.js';
import { Button, DialPanel, menuKeys, openDialog, closeSelectMenus, positionSelectMenus } from './ui/index.js';
import { smartLayout, reorderSmartLayout, nearestSmartSlot } from './smart-selection.js';
import { createSmartHandles } from './smart-handles.js';
import { arrangeScreens, arrangeShortcut } from './arrange.js';
import { Spotlight } from './ui/index.js';
import { createPlacer } from './place-frames.js';
import { createUsage } from './component-usage.js';
import { createMeasure } from './measure.js';
import { enableScrub } from './scrub.js';
import { emptyPages, emptyComponents } from './pages-empty.js';
import { renderComponentIssues, issuesBanner } from './component-issues.js';
import { createSeen, watchComponents, changesText } from './component-refresh.js';
import { groupSpacing, spaceGroup, spacingApplies } from './spacing.js';
import { createFullscreen } from './fullscreen.js';
import { createLayerDrawer, deviceKind } from './layers.js';
import { createLayerSearch } from './layers-search.js';
import { layerShortcut, reorderLevels, dropLayers } from './layer-order.js';
import { createScreenLoader } from './screen-loader.js';
import { createLoadQueue } from './load-queue.js';
import { showFrameGlow } from './frame-glow.js';
import { screens, components, componentIssues as scanIssues, componentScan, states, presets, screenKinds, storageKey, pageFolders, componentFolders } from './screens.js';
import { componentTree } from './component-tree.js';
import { componentSourceId, normalizeControls, componentProps, stateSource } from './registry.js';
import { bootUrl, isStateOrigin } from './state/names.js';
import { Icon } from './ui/icons.js';
import { createDialFloat } from './dial-float.js';
import { bounds, intersects, snapRect, snapEdges, resizeBox, duplicateOffset, placedPagePositions, frameSize, pixelRect } from './geometry.js';
import { createHistory, historyShortcut } from './history.js';
import { h } from './ui/index.js';
import { createArrows } from './arrows.js';
import { createTexts } from './text.js';
import { extent } from './extent.js';
import { createEdgePan } from './edge-pan.js';
import { createSections } from './sections.js';
import { createToolbarDock } from './toolbar-dock.js';
import { treeOrder, layerRows, descendants } from './section-tree.js';

// The onboarding tour is gone; its saved "seen" mark is of no use any more.
try{localStorage.removeItem('desos:onboarding');}catch{}
const $ = selector => document.querySelector(selector);
const viewport = $('#viewport'), world = $('#world'), selection = $('#selection');
const key = boardKey, MIN_ZOOM_FLOOR = .01;
// Zoom out stops where the whole workspace fills the viewport.
const minScale = () => Math.max(MIN_ZOOM_FLOOR, Math.min(innerWidth / extent.width, innerHeight / extent.height));
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const finite = (n, fallback, min, max) => Number.isFinite(n) ? clamp(n, min, max) : fallback;
// A component is a source like a page: it is added from the picker and can be on
// the canvas many times. Its frame shows /desos/component.html, has no device
// preset (it is always resized by hand) and carries its dials inside, on the right.
const componentSources = components.map(component => ({ id: componentSourceId(component.id), kind: 'component', title: component.title, group: component.group ?? 'Components',
  src: `/desos/component.html?component=${encodeURIComponent(component.id)}`, x: 0, y: 0, width: component.width ?? 1100, height: component.height ?? 600, preset: 'custom' }));
const componentControls = new Map(components.map(component => [componentSourceId(component.id), normalizeControls(component.controls)]));
// The states of the pages (src/states), nested under their page in the Add pages panel. A state frame shows its
// page on a host of its own (s-….canvas.localhost), put into the state by its recipe; see client/state/.
const stateSources = states.filter(state => screens.some(screen => screen.id === state.page)).map(state => stateSource(state, screens.find(screen => screen.id === state.page)));
const sources = [...screens, ...componentSources, ...stateSources];
const isComponent = model => model.kind === 'component';
const isState = model => model.kind === 'state';
// Where each component is used and what it is made of: two tabs beside its dials.
const usage = createUsage({ components, pages: screens,
  present: () => new Set(entries.filter(entry => !entry.model.missing).map(sourceOf)),
  go: sourceId => goToSource(sourceId),
  open: url => window.open(new URL(url, location.origin).href, '_blank', 'noopener') });
// Pages, states and components are told apart by an icon; there are no pictures of them.
const iconOf = id => id.startsWith('component:') ? 'component' : id.startsWith('state:') ? 'state' : 'window';
// Where the canvas talks to a frame's page: its own origin for a state frame, this one for every other frame.
const frameOrigin = entry => entry.stateOrigin ?? location.origin;
const rootToken = name => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name));
let saved = {};
try { const raw = localStorage.getItem(key); if (raw?.length < 1000000) { const value = JSON.parse(raw); if (value.version === 1) saved = value; } } catch {}
const initialInset=parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--canvas-panel-inset'));
const initialX=$('#layers').getBoundingClientRect().right+initialInset-(screens[0]?.x??0)*.8;
const camera = { x: finite(saved.camera?.x, initialX, -extent.width * 2, extent.width), y: finite(saved.camera?.y, 60, -extent.height * 2, extent.height), scale: finite(saved.camera?.scale, .8, MIN_ZOOM_FLOOR, 2) };
let objectOrder=Array.isArray(saved.objectOrder)?saved.objectOrder.filter(id=>typeof id==='string'):[],objectRanks=new Map();
// The frames jumped from through a component's Uses and Used in lists, so the chip can go back; forgotten once something
// else is chosen than the frame last jumped to.
let trail = [], landed = null;
let selected = null, gesture = null, frameRequest = 0, saveTimer, pendingMove = null, discardSaves = false;
let cachedWorkArea = null, cameraMotion = null, arrowTool, textTool, sectionTool, measure;
const selectedEntries = new Set();
const groupGrab = document.createElement('div');groupGrab.id='group-grab';groupGrab.hidden=true;selection.prepend(groupGrab);
const marquee = document.createElement('div');marquee.id='marquee';marquee.hidden=true;viewport.append(marquee);
const guides = document.createElement('div');guides.id='guides';viewport.append(guides);
// The viewport never scrolls: the camera moves the canvas. A page in a frame can still scroll it (scrollIntoView or
// focus() inside a frame scroll the frame's scrolling ancestors too), which would shift everything drawn over the
// canvas (the marquee, guides, handles) away from the pointer. Put it straight back.
viewport.addEventListener('scroll',()=>{if(viewport.scrollTop||viewport.scrollLeft){viewport.scrollTop=0;viewport.scrollLeft=0;}},{passive:true});
const smartHandles=createSmartHandles({selection,viewport,onDrag:startReorder});
// A host overlay paints above every iframe layer, including native popovers.
const contact=document.createElement('div');contact.id='canvas-contact';contact.hidden=true;contact.setAttribute('aria-hidden','true');document.body.append(contact);
let contactState=null;
// A frame's theme is its own: it sets the frame's colour scheme, which is what the page inside sees as prefers-color-scheme. It is not saved.
// A component frame's dials take the frame's theme, so they match what the frame shows.
function applyScreenTheme(entry){
  // The dials switch with the component at once, without their colour transitions.
  entry.element.toggleAttribute('data-theme-switch',true);requestAnimationFrame(()=>requestAnimationFrame(()=>entry.element.removeAttribute('data-theme-switch')));
  if(entry.iframe)entry.iframe.style.colorScheme=entry.dark?'dark':'light';if(entry.dials){entry.dials.dataset.theme=entry.dark?'dark':'light';postComponent(entry);}}
// What a component frame draws: its props and its theme. The frame asks for them when it is ready (component-ready).
function postComponent(entry,target=entry.iframe?.contentWindow){target?.postMessage({type:'desos:component',props:entry.model.props,dark:entry.dark===true,reserve:dialReserve(entry)},frameOrigin(entry));}
// The open dials cover the right of the frame. The component is centred in what is left: the frame page keeps this much room free on its right.
function dialReserve(entry){return entry.model.dialsMinimized?0:rootToken('--canvas-dial-width')+rootToken('--canvas-dial-gap');}
function syncComponent(entry){
  if(!entry.dials)return;
  entry.dials.setValues(entry.model.props);entry.dials.setMinimized(entry.model.dialsMinimized===true);entry.dialFloat.sync();postComponent(entry);
}
function clearContact(){contactState=null;contact.hidden=true;}
window.addEventListener('pointermove',clearContact);
function renderContact(){
  const state=contactState,entry=state?.entry;
  if(document.body.dataset.gesture || document.body.hasAttribute('data-space') || !entry || !entries.includes(entry) || !entry.visible || !presets[entry.model.preset].touch || state.x<0 || state.y<0 || state.x>entry.model.width || state.y>entry.model.height){contact.hidden=true;return;}
  contact.hidden=false;contact.style.setProperty('--contact-scale',camera.scale);
  contact.style.transform=`translate(${camera.x+(entry.model.x+state.x)*camera.scale}px,${camera.y+(entry.model.y+state.y)*camera.scale}px) translate(-50%,-50%)`;
}
const HEADER_INSET=4,HEADER_HEIGHT=32,STATE_MARK=20;
// Zoomed out past HEADER_FLOOR, a frame's header stops keeping its size on screen: it shrinks
// with the canvas and holds no icons; the title shrinks with it. headerUnit is one header pixel in world units.
const TITLE_ROOM=40,HEADER_FLOOR=.1,headerUnit=()=>1/Math.max(camera.scale,HEADER_FLOOR);
// The top of a frame's header is the top of the canvas: a frame's body never sits higher than its header's height (it grows as the canvas zooms out).
const topLimit=()=>HEADER_HEIGHT*headerUnit();
// A frame as arrows see it: an arrow to its top side meets the top of its header strip (a fixed
// height on frame). Only that one side moves out: the others, and every point along a side,
// stay in world units, so zooming never changes an arrow's shape.
const withHeader=m=>({...m,inset:{top:-HEADER_HEIGHT*headerUnit()}});
function createEntry(definition, loadSaved = true) {
  const value = loadSaved ? saved.screens?.[definition.id] : null;
  const preset = Object.hasOwn(presets, value?.preset) ? value.preset : definition.preset;
  const model = { ...definition, preset, x: finite(value?.x, definition.x, 0, extent.width - 3840), y: finite(value?.y, definition.y, 0, extent.height - 3840), width: finite(value?.width, definition.width, 160, 3840), height: finite(value?.height, definition.height, 160, 3840) };
  Object.assign(model, frameSize(definition, preset, value, presets));
  Object.assign(model,pixelRect(model));
  model.x = Math.round(finite(value?.x, model.x, 0, extent.width-model.width));
  model.y = Math.round(finite(value?.y, model.y, 0, extent.height-model.height));
  if (typeof value?.name === 'string' && value.name.trim()) {model.name=value.name.trim().slice(0,200);model.title=model.name;}
  const controls = isComponent(model) ? componentControls.get(model.sourceId ?? model.id) ?? [] : null;
  if (controls) { model.props = componentProps(controls, value?.props ?? definition.props); model.dialsMinimized = (value?.dialsMinimized ?? definition.dialsMinimized) === true; }
  const element = document.createElement('section'); element.className = 'screen'; element.dataset.id = model.id;
  if (controls) element.dataset.kind = 'component';
  // A state frame loads its state's boot page on a host named after the frame, so every copy is a browser of its own.
  let stateMark = null, stateOrigin;
  if (isState(model)) {
    element.dataset.kind = 'state';
    model.frameSrc = bootUrl({ protocol: location.protocol, port: location.port, instance: model.id, state: model.sourceId, canvasOrigin: location.origin });
    stateOrigin = new URL(model.frameSrc).origin;
    // Left of the name: which frame this is a state of.
    stateMark = h('span', { class: 'screen-state', 'data-tooltip': `State of ${model.parentTitle}`, 'aria-label': `State of ${model.parentTitle}` }, Icon('state'));
    // Shown while its page does not run (only a dozen state frames keep a live page); the page covers it.
    element.append(h('span', { class: 'screen-resting', 'aria-hidden': 'true' }, Icon('state')));
  }
  // The header strip above a frame holds its title and icons. Pressing anywhere on it selects
  // and moves the frame, like the title; it is darker than a section so it shows inside one.
  const header = document.createElement('div'); header.className = 'screen-header'; header.setAttribute('aria-hidden', 'true');
  const title = document.createElement('button'); title.className = 'screen-title'; title.textContent = model.title; title.setAttribute('aria-label', `Select or move ${model.title}`);
  // The row of small controls above a screen: bare buttons that bring their own skin (canvas.css).
  const action=(name,icon,label,tooltip,pressed)=>Button({variant:'bare',className:`screen-action screen-${name}`,icon,label,title:tooltip,pressed});
  const refresh=action('refresh','refresh',`Refresh ${model.title}`,'Refresh');
  const theme=action('theme','theme',`Toggle dark mode for ${model.title}`,'Toggle theme',false);
  const more=action('more','dots-horizontal',`More actions for ${model.title}`,'More actions');
  const fullscreen=action('fullscreen','fullscreen',`Open ${model.title} fullscreen`,'Open fullscreen');
  const orientation=action('orientation','portrait');
  element.append(header,...(stateMark?[stateMark]:[]),title,orientation,theme,refresh,fullscreen,more); world.append(element);
  // A page the project no longer has: no page to show, only a note in its place.
  if (model.missing) {
    element.dataset.missing = '';
    element.append(h('div', { class: 'screen-missing', role: 'img', 'aria-label': `${model.title}: this frame was removed from the project` },
      h('p', { class: 'screen-missing-title' }, 'This frame was removed from the project'),
      h('p', { class: 'screen-missing-hint' }, 'Its place is kept in case the page comes back.')));
  }
  const entry = { model, element, title, orientation, theme, more, refresh, fullscreen, iframe: null, visible: false, stateMark, stateOrigin };
  // With several frames selected, a frame's theme or orientation button sets every selected frame to the same result.
  const targets=()=>selectedEntries.size>1&&selectedEntries.has(entry)?[...selectedEntries]:[entry];
  orientation.addEventListener('click',()=>{
    stop();const before=history.checkpoint();
    const landscape=model.height>model.width;
    for(const target of targets()){
      const m=target.model;
      if(!['phone','tablet'].includes(presets[m.preset]?.device)||(m.width>m.height)===landscape)continue;
      [m.width,m.height]=[m.height,m.width];
      m.x=clamp(m.x,0,extent.width-m.width);m.y=clamp(m.y,topLimit(),extent.height-m.height);
    }
    updateSelection();schedule();commitEdit(before);
  });
  fullscreen.addEventListener('click',()=>preview.enter(entry));
  // When the icon row is wider than the frame, one ... button stands in for all of it and opens a menu of them.
  more.setAttribute('aria-haspopup','menu');more.setAttribute('aria-expanded','false');
  more.addEventListener('click',()=>openScreenActions(entry));
  theme.addEventListener('click',()=>{
    const dark=!entry.dark;
    for(const target of targets()){target.dark=dark;target.theme.setAttribute('aria-pressed',String(dark));applyScreenTheme(target);}
  });
  title.title = model.title;
  refresh.addEventListener('click',()=>{
    stop();
    mount(entry,!!entry.iframe);
  });
  const grab = event => {
    if (title.isContentEditable || event.button !== 0 || document.body.hasAttribute('data-space')) return;
    const toggleAfterClick=event.shiftKey && selectedEntries.has(entry);
    if (event.shiftKey && !toggleAfterClick) select(entry, true);
    else if (!event.shiftKey && !selectedEntries.has(entry)) select(entry);
    if (selectedEntries.has(entry)){start('move', event, entry);if(toggleAfterClick)gesture.shiftToggle=entry;}
  };
  title.addEventListener('pointerdown', grab);header.addEventListener('pointerdown', grab);stateMark?.addEventListener('pointerdown', grab);
  header.addEventListener('dblclick', event => { event.preventDefault(); beginRename(entry); });
  title.addEventListener('click', event => { if (!title.isContentEditable && event.detail === 0) select(entry, event.shiftKey); });
  title.addEventListener('dblclick',event=>{event.preventDefault();beginRename(entry);});
  if (controls) {
    const lists = usage.lists((model.sourceId ?? model.id).slice('component:'.length));
    const dials = DialPanel({ title: sources.find(source => source.id === (model.sourceId ?? model.id))?.title ?? model.title, controls, values: model.props, minimized: model.dialsMinimized, tabs: lists.tabs });
    element.append(dials); entry.dials = dials; entry.dialFloat = createDialFloat(dials); lists.bind(dials);
    // A press on the dials selects their frame, so it is clear which component they drive.
    dials.addEventListener('pointerdown', event => { if (event.button === 0 && !document.body.hasAttribute('data-space') && !preview.entry && !selectedEntries.has(entry)) select(entry); });
    // A value that is still changing (typing, a slider on the move) is one edit: it is committed when it settles.
    let before = null;
    const set = (name, value) => { entry.model.props = { ...entry.model.props, [name]: value }; postComponent(entry); persist(); };
    dials.addEventListener('dial-input', event => { before ??= history.checkpoint(); set(event.detail.name, event.detail.value); });
    dials.addEventListener('dial-change', event => {
      const start = before ?? history.checkpoint(); before = null;
      set(event.detail.name, event.detail.value); commitEdit(start);
    });
    dials.addEventListener('dial-reset', () => {
      const start = history.checkpoint(); before = null;
      entry.model.props = componentProps(controls); dials.setValues(entry.model.props); postComponent(entry); commitEdit(start);
    });
    dials.addEventListener('dial-minimize', event => { entry.model.dialsMinimized = event.detail.minimized; entry.dialFloat.sync(); postComponent(entry); persist(); });
  }
  return entry;
}
// A first visit (nothing saved on this device) opens an empty canvas; pages are
// added from the picker. Saved state lives in this browser's localStorage only.
// A board shows the pages it holds, never every page of the project: a page added to pages.js later goes on no board until
// someone puts it there. A board saved by an older version without `order` still shows what it did (all but removedSources).
const onBoard = Array.isArray(saved.order) ? new Set(saved.order) : null;
const entries = saved.version===1 ? screens.filter(definition=>!onBoard||onBoard.has(definition.id)).map(definition=>createEntry(definition)) : [];
// Restore instances only from known local sources, never a stored URL.
// Copies keep the page's title: no number is added to a name. The count stays only to order the copies; when the
// original was removed, the lowest saved copy stands in as the first frame.
const titleFor = source => source.title;
const firstCopy = new Map();
const hasFirst = new Set((saved.instances ?? []).filter(instance => instance?.number === 0).map(instance => instance.sourceId));
if (Array.isArray(saved.instances) && Array.isArray(saved.removedSources)) for (const instance of saved.instances.slice(0, 200)) {
  if (!saved.removedSources.includes(instance?.sourceId) || hasFirst.has(instance.sourceId) || !Number.isInteger(instance.number) || instance.number < 1) continue;
  const lowest = firstCopy.get(instance.sourceId);
  if (!lowest || instance.number < lowest.number) firstCopy.set(instance.sourceId, instance);
}
// A component frame whose component is no longer found (renamed, moved, deleted) is
// kept aside with its place and props, never dropped: it comes back by itself once
// the component is found again, and until then the Components tab says so.
let orphans = [];
if (Array.isArray(saved.instances)) for (const instance of saved.instances.slice(0, 200)) {
  const source = sources.find(screen => screen.id === instance?.sourceId);
  if (!source && typeof instance?.sourceId === 'string' && instance.sourceId.startsWith(componentSourceId('')) && typeof instance.id === 'string' && saved.screens?.[instance.id]) { orphans.push({ instance, state: saved.screens[instance.id] }); continue; }
  if (!source || typeof instance.id !== 'string' || instance.id.length > 100 || entries.some(entry => entry.model.id === instance.id) || !Number.isInteger(instance.number) || instance.number < 0 || instance.number > 100000) continue;
  const number = firstCopy.get(source.id) === instance ? 0 : instance.number;
  entries.push(createEntry({ ...source, id: instance.id, sourceId: source.id, number, title: titleFor(source, number) }));
}
// A page the project no longer has (deleted, renamed, moved) stays on the canvas as a faded frame
// with its place and size, never dropped: it is kept in the board when saved, and becomes the
// real frame again once the page is back. Component frames have their own way (orphans, above).
if (Array.isArray(saved.order)) for (const id of saved.order.slice(0, 500)) {
  const state = saved.screens?.[id];
  if (typeof id !== 'string' || id.length > 100 || !state || typeof state !== 'object' || entries.some(entry => entry.model.id === id) || orphans.some(orphan => orphan.instance.id === id)) continue;
  const instance = saved.instances?.find?.(item => item?.id === id);
  const title = [instance?.title, state.name, state.title].find(value => typeof value === 'string' && value.trim());
  entries.push(createEntry({ id, kind: 'missing', missing: true, title: (title ?? 'Removed frame').trim().slice(0, 200), sourceId: typeof instance?.sourceId === 'string' ? instance.sourceId : id,
    number: Number.isInteger(instance?.number) ? instance.number : 0, x: 0, y: 0, width: 800, height: 600, preset: 'custom' }));
}
function missingIssues() {
  const bySource = new Map();
  for (const { instance } of orphans) {
    const id = instance.sourceId.slice(componentSourceId('').length);
    const issue = bySource.get(id) ?? { kind: 'missing-component', id, title: typeof instance.title === 'string' ? instance.title : id, count: 0 };
    issue.count++; bySource.set(id, issue);
  }
  return [...bySource.values()];
}
// Components that failed to draw in a frame on this board, by id: { title, message }.
const renderErrors = new Map();
let componentIssues = [...missingIssues(), ...scanIssues];
function refreshIssues(){componentIssues=[...missingIssues(),...[...renderErrors].map(([id,error])=>({kind:'render-error',id,...error})),...scanIssues];}
if (Array.isArray(saved.removedSources)) for (const id of saved.removedSources) {
  const index = entries.findIndex(entry => entry.model.id === id && !entry.model.sourceId);
  if (index >= 0) entries.splice(index,1)[0].element.remove();
}
if(Array.isArray(saved.order)){
  const order=new Map(saved.order.filter(id=>typeof id==='string').map((id,index)=>[id,index]));
  entries.sort((a,b)=>(order.get(a.model.id)??Infinity)-(order.get(b.model.id)??Infinity));
}
let layersCollapsed=saved.layersCollapsed===true,layersWidth=Number.isFinite(saved.layersWidth)?saved.layersWidth:0,layersSplit=saved.layersSplit&&typeof saved.layersSplit==='object'?saved.layersSplit:null;
// Sections folded in the Layers drawer (their section ids): only how this person views the list.
const layerFolds=new Set(Array.isArray(saved.layerFolds)?saved.layerFolds.filter(id=>typeof id==='string').slice(0,200):[]);
// The message above the toolbar; with `undo`, it has an Undo button until it goes away.
let toastUndo=null;
function say(message,undo){toastUndo=undo??null;$('#canvas-toast-undo').hidden=!undo;$('#canvas-status').textContent=message;}
$('#canvas-toast-undo').onclick=()=>{const run=toastUndo;$('#canvas-status').textContent='';run?.();};
// The Boards section of the panel: this canvas's boards and folders, drawn and handled by the panel like layers.
// Its Undo and Redo share the buttons with the edits in the board (`history`, below): the newest thing done is undone first.
const boardSession=Math.random().toString(36).slice(2);
const boardEdits={depth:()=>history.undoDepth,get canUndo(){return history.canUndo;},get canRedo(){return history.canRedo;},undo:()=>stepEdit('undo'),redo:()=>stepEdit('redo')};
function expandBoards(){if(!layerFolds.has(BOARD_CLOSED))return;layerFolds.delete(BOARD_CLOSED);syncLayers(true);persist();}
const boardsUi=createBoardsPanel({canvasId,currentId:boardId,listing:()=>boardsListing,refresh:refreshBoards,openBoard,goHome,say,changed:()=>syncLayers(true),expand:expandBoards,edits:boardEdits,session:boardSession,historyChanged:()=>updateHistory()});
const drawer=createLayerDrawer({root:$('#layers'),presets,collapsed:layersCollapsed,width:layersWidth,split:layersSplit,
  boards:{open:(id,options)=>boardsUi.open(id,options),select:ids=>boardsUi.select(ids),menu:(id,x,y)=>boardsUi.menu(id,x,y),remove:id=>boardsUi.remove(id)},
  onResize(value){layersWidth=value;cachedWorkArea=null;schedule();persist();},
  onSplit(value){layersSplit=value;persist();},
  onSelect(id,shift){
    // An arrow or a decision is chosen from the panel the same way, and stays where it is.
    if(isArrowLayer(id)||isDecisionLayer(id)){selectLayers(shift?[...currentLayerSelection(),id]:[id]);return;}
    if(isSectionLayer(id)){
      const model=sectionTool?.find(id.slice(8));if(!model)return;
      selectLayers(shift?[...currentLayerSelection(),id]:[id]);
      if(!shift){const x=camera.x+model.x*camera.scale,y=camera.y+model.y*camera.scale;if(x+model.width*camera.scale<=0||y+model.height*camera.scale<=0||x>=innerWidth||y>=innerHeight)fitEntries([{model}]);}
      return;
    }
    if(isTextLayer(id)){
      const model=textTool?.objects().find(t=>t.id===textLayerId(id));if(!model)return;
      selectLayers(shift?[...currentLayerSelection(),id]:[id]);
      if(!shift){const x=camera.x+model.x*camera.scale,y=camera.y+model.y*camera.scale;if(x+model.width*camera.scale<=0||y+model.height*camera.scale<=0||x>=innerWidth||y>=innerHeight)fitEntries([{model}]);}
      return;
    }
    const entry=entries.find(e=>e.model.id===id);if(!entry)return;
    if(shift)selectLayers([...currentLayerSelection(),id]);else select(entry,false);
    if(!shift && !entry.visible)fitEntries([entry]);
  },
  onSelectMany:selectLayers,
  onDrop(ids,target,before,into){
    if(ids.some(id=>id.startsWith('board:')||id.startsWith('folder:'))){boardsUi.drop(ids,target,before,into);return;}
    const keys=ids.map(layerKey),targetKey=layerKey(target);
    // Into a section row: inside that section, on top. Beside a row: in the same section as that row.
    const section=into?targetKey.slice(8):sectionTool?.parentOf(targetKey)??null;
    const next=into?[...objectOrder.filter(id=>!keys.includes(id)),...keys]:dropLayers(objectOrder,keys,targetKey,before);
    const moved=keys.some(key=>(sectionTool?.parentOf(key)??null)!==section);
    if(!moved){applyLayerOrder(next);return;}
    stop();const before_=history.checkpoint();objectOrder=next;sectionTool.place(keys,section);syncObjectOrder();
    entries.sort((a,b)=>objectRanks.get(`screen:${a.model.id}`)-objectRanks.get(`screen:${b.model.id}`));
    syncLayers(true);schedule();commitEdit(before_);
  },
  onRename:renameLayer,
  onCollapse(value){cameraMotion=null;layersCollapsed=value;cachedWorkArea=null;schedule();persist();},
  onFold(id){
    if(id.startsWith('folder:')){boardsUi.toggle(id);return;}
    const section=id===ARROWS_HEAD?ARROWS_OPEN:id===LAYERS_HEAD?LAYERS_CLOSED:id===BOARDS_HEAD?BOARD_CLOSED:id.slice(8);if(layerFolds.has(section))layerFolds.delete(section);else layerFolds.add(section);syncLayers(true);persist();},
  // The buttons at the end of a heading: fold every section at once (when any is open they all close, and when all are closed they all open), or add a board or a folder.
  onAction(name){
    if(name==='search'){layerSearch.open();return;}
    if(name==='new-board'||name==='new-folder'||name==='fold-folders'){boardsUi.action(name);return;}
    const ids=foldableSections();if(ids.some(id=>!layerFolds.has(id)))for(const id of ids)layerFolds.add(id);else for(const id of ids)layerFolds.delete(id);syncLayers(true);persist();
  }
});
// Search mode of this panel: a name is looked for among the frames, texts and sections (folded ones too), and choosing one selects it and fits it in the view.
function searchableLayers(){
  const byScreen=new Map(entries.map(entry=>[`screen:${entry.model.id}`,entry.model])),byText=new Map((textTool?.layers()??[]).map(text=>[`text:${text.id}`,text]));
  const parents=sectionTool?.parents??{},place=key=>parents[key]?sectionTool.titleOf(parents[key]):'';
  return layerRows(objectOrder.filter(id=>!id.startsWith('arrow:')),parents).flatMap(({key})=>{
    const model=byScreen.get(key);
    if(model)return [{id:model.id,title:model.title,icon:isComponent(model)?'component':deviceKind(model.preset,presets),place:place(key)}];
    if(byText.has(key))return [{id:key,title:textTitle(byText.get(key).html),icon:'text',place:place(key)}];
    if(isSectionLayer(key)&&sectionTool?.find(key.slice(8)))return [{id:key,title:sectionTool.titleOf(key.slice(8)),icon:'section',place:place(key)}];
    return [];
  });
}
const layerSearch=createLayerSearch({root:$('#layers'),items:searchableLayers,
  enabled:()=>!document.body.hasAttribute('data-fullscreen')&&!document.querySelector('dialog[open]')&&!document.documentElement.hasAttribute('data-device-blocked'),
  onOpen(){closeContext();stop();clearContact();delete document.body.dataset.space;refreshFolders();},
  onClose(){viewport.focus({preventScroll:true});},
  onChoose(id){selectLayers([id]);fitEntries(fitSelected());}});
const ARROW_LAYER=2000;
function syncObjectOrder(){
  const ids=[...entries.map(e=>`screen:${e.model.id}`),...(arrowTool?.ids??[]).map(id=>`arrow:${id}`),...(textTool?.ids??[]).map(id=>`text:${id}`),...(sectionTool?.ids??[]).map(id=>`section:${id}`)],wanted=new Set(ids);
  objectOrder=[...new Set(objectOrder.filter(id=>wanted.has(id)))];
  const existing=new Set(objectOrder);
  for(const id of ids)if(!existing.has(id)){objectOrder.push(id);existing.add(id);}
  // Drawn in the Layers order: each section right below what is inside it (section-tree.js), so a
  // section higher in the list covers a lower section and all inside it. Arrows go over all of it.
  sectionTool?.prune();
  objectRanks=ranksFor(sectionTool?.parents??{});
}
function ranksFor(parents){
  const drawn=treeOrder(objectOrder,parents);
  const arrow=id=>id.startsWith('arrow:');
  return new Map([...drawn.filter(id=>!arrow(id)),...drawn.filter(arrow)].map((id,index)=>[id,index+1]));
}
// While a drag holds things over a section they do not belong to yet, they stay drawn where their layers are (often
// behind that section) for 500 ms, then are drawn as if they were inside it. The Layers drawer keeps the real order,
// and they only join the section on release (adopt). `previewRanks` replaces objectRanks for drawing only.
let previewRanks=null;
const paintRank=key=>(previewRanks??objectRanks).get(key);
const DROP_PREVIEW_MS=500;
function previewDrop(g){
  if(!sectionTool)return;
  const keys=[...g.models.map(item=>`screen:${item.entry.model.id}`),...g.texts.map(t=>`text:${t.model.id}`),...sectionTool.selectedIds.map(id=>`section:${id}`)];
  const now=sectionTool.parents,next=sectionTool.parentsAfter(keys);
  const entering=keys.filter(key=>next[key]&&next[key]!==now[key]);
  const signature=entering.map(key=>`${key}>${next[key]}`).join('|');
  if(signature===g.dropSignature)return;
  g.dropSignature=signature;clearTimeout(g.dropTimer);
  if(previewRanks){previewRanks=null;schedule();}
  if(entering.length)g.dropTimer=setTimeout(()=>{if(gesture!==g)return;previewRanks=ranksFor(sectionTool.parentsAfter(keys));schedule();},DROP_PREVIEW_MS);
}
function endDropPreview(g){clearTimeout(g?.dropTimer);if(previewRanks){previewRanks=null;schedule();}}
// The Layers drawer lists sections, frames, texts, arrows and decisions. A frame's layer id is its model id; an arrow's is "arrow:" and its id, a decision's "decision:" and its id; a text's
// is "text:" and its id, a section's "section:" and its id.
const isTextLayer=id=>id.startsWith('text:'),textLayerId=id=>id.slice(5),isSectionLayer=id=>id.startsWith('section:');
const isArrowLayer=id=>id.startsWith('arrow:'),isDecisionLayer=id=>id.startsWith('decision:');
// The fold at the top of the list that holds every arrow and decision. Its id is also what layerFolds keeps when it is closed.
// The panel has three sections, each opened and closed by its heading row. What a person chose is kept with the folded
// sections in layerFolds: Arrows starts closed, so it keeps ARROWS_OPEN once opened; Page and Layers start open, so they keep
// BOARD_CLOSED and LAYERS_CLOSED once closed. The Boards section is the boards and folders of this canvas (boards-panel.js).
const BOARDS_HEAD='group:boards',ARROWS_HEAD='group:arrows',LAYERS_HEAD='group:layers',ARROWS_OPEN='group:connectors-open',LAYERS_CLOSED='group:layers-closed',BOARD_CLOSED='group:board-closed';
const foldableSections=()=>[...new Set(Object.values(sectionTool?.parents??{}))];
const layerKey=id=>isTextLayer(id)||isSectionLayer(id)||isArrowLayer(id)||isDecisionLayer(id)?id:`screen:${id}`;
const currentLayerSelection=()=>[...[...selectedEntries].map(entry=>entry.model.id),...(textTool?.selectedIds??[]).map(id=>`text:${id}`),...(sectionTool?.selectedIds??[]).map(id=>`section:${id}`),...(arrowTool?.selectedIds??[]).map(id=>`arrow:${id}`),...(arrowTool?.selectedDecisionIds??[]).map(id=>`decision:${id}`)];
function selectLayers(ids){
  const wanted=new Set(ids);
  selectedEntries.clear();for(const entry of entries)if(wanted.has(entry.model.id))selectedEntries.add(entry);
  arrowTool?.select(ids.filter(isArrowLayer).map(id=>id.slice(6)),ids.filter(isDecisionLayer).map(id=>id.slice(9)));
  textTool?.selectRect(null,ids.filter(isTextLayer).map(textLayerId));
  sectionTool?.select(ids.filter(isSectionLayer).map(id=>id.slice(8)));
  updateSelection(true);
}
// A text layer is named by its content on one line; a text with no content reads "Text".
const textTitles=new Map(),titleBox=document.createElement('template');
function textTitle(html){
  let title=textTitles.get(html);
  if(title===undefined){
    titleBox.innerHTML=html.replace(/<br\s*\/?>|<\/(?:div|p)>/gi,' ');
    title=titleBox.content.textContent.replace(/\s+/g,' ').trim().slice(0,200)||'Text';
    if(textTitles.size>500)textTitles.clear();
    textTitles.set(html,title);
  }
  return title;
}
let layerSignature='';
let layerSelectionSeen=new Set();
function syncLayers(force=false){
  const byScreen=new Map(entries.map(entry=>[`screen:${entry.model.id}`,entry.model])),byText=new Map((textTool?.layers()??[]).map(text=>[`text:${text.id}`,text]));
  const items=[];
  // Rows come top first, each section followed by what is inside it; the drawer takes them bottom first.
  const parents=sectionTool?.parents??{},rowsTop=layerRows(objectOrder.filter(id=>!id.startsWith('arrow:')),parents);
  const children=new Map();for(const {key} of rowsTop){const p=parents[key];if(p)children.set(p,(children.get(p)??0)+1);}
  const hidden=key=>{for(let p=parents[key];p;p=parents[`section:${p}`])if(layerFolds.has(p))return true;return false;};
  // A layer that just got selected opens the folded sections around it, so its row shows.
  const selection=currentLayerSelection();let opened=false;
  for(const id of selection)if(!layerSelectionSeen.has(id))for(let p=parents[layerKey(id)];p;p=parents[`section:${p}`])if(layerFolds.delete(p))opened=true;
  layerSelectionSeen=new Set(selection);if(opened)queueMicrotask(persist);
  for(const {key,depth} of rowsTop.reverse()){
    if(hidden(key))continue;
    const parent=parents[key]?`section:${parents[key]}`:null;
    const model=byScreen.get(key);
    if(model)items.push({id:model.id,kind:'screen',title:model.title,preset:model.preset,component:isComponent(model),...(isState(model)?{state:true,stateOf:model.parentTitle}:{}),depth,parent});
    else if(byText.has(key))items.push({id:key,kind:'text',title:textTitle(byText.get(key).html),depth,parent});
    else if(isSectionLayer(key)&&sectionTool?.find(key.slice(8))){const id=key.slice(8);items.push({id:key,kind:'section',title:sectionTool.titleOf(id),depth,parent,children:children.get(id)??0,folded:layerFolds.has(id)});}
  }
  // Arrows and decisions are drawn over everything else, so they sit in a section of their own above the layers: decisions
  // first, then arrows in their own order. Each section has a heading row that folds it (the Arrows one starts closed).
  const drawn=arrowTool?.layers()??{arrows:[],decisions:[]},arrowInfo=new Map(drawn.arrows.map(arrow=>[arrow.id,arrow])),decisionInfo=new Map(drawn.decisions.map(decision=>[decision.id,decision]));
  const decisionTitle=decision=>decision.text.replace(/\s+/g,' ').trim().slice(0,200)||'Decision';
  const nameOf=id=>{
    if(!id)return '';
    const frame=byScreen.get(`screen:${id}`);if(frame)return frame.title;
    if(byText.has(`text:${id}`))return textTitle(byText.get(`text:${id}`).html);
    if(sectionTool?.find(id))return sectionTool.titleOf(id);
    return decisionInfo.has(id)?decisionTitle(decisionInfo.get(id)):'';
  };
  const arrowTitle=arrow=>{
    const label=arrow.label.replace(/\s+/g,' ').trim().slice(0,200),from=nameOf(arrow.from),to=nameOf(arrow.to);
    if(label)return [from,label,to].filter(Boolean).join(' → ');
    return from&&to?`${from} → ${to}`:from?`${from} →`:to?`→ ${to}`:'Arrow';
  };
  // A decision is named after the arrow that leads into it: "Home \u2192 All gud?", or "Home \u2192 Yes \u2192 All gud?" when that arrow has text.
  const decisionLayerTitle=decision=>{
    const own=decisionTitle(decision),into=drawn.arrows.find(arrow=>arrow.to===decision.id&&nameOf(arrow.from));
    if(!into)return own;
    const label=into.label.replace(/\s+/g,' ').trim().slice(0,200);
    return [nameOf(into.from),label,own].filter(Boolean).join(' \u2192 ');
  };
  const layerItems=items.splice(0),layersFolded=layerFolds.has(LAYERS_CLOSED),arrowsFolded=!layerFolds.has(ARROWS_OPEN),inside=[];
  for(const id of objectOrder)if(id.startsWith('arrow:')&&arrowInfo.has(id.slice(6))){const arrow=arrowInfo.get(id.slice(6));inside.push({id,kind:'arrow',arrowKind:arrow.kind,title:arrowTitle(arrow),depth:0,parent:null});}
  for(const decision of drawn.decisions)inside.push({id:`decision:${decision.id}`,kind:'decision',title:decisionLayerTitle(decision),depth:0,parent:null});
  // Bottom first, like every list here: the arrows, their heading, the layers, their heading, then the boards. So the panel reads Boards, Layers, Arrows.
  if(inside.length){
    if(!arrowsFolded)items.push(...inside);
    items.push({id:ARROWS_HEAD,kind:'heading',title:'Arrows',depth:0,parent:null,folded:arrowsFolded});
  }
  if(!layersFolded)items.push(...layerItems);
  if(layerItems.length){
    const sections=foldableSections(),action=layersFolded||!sections.length?null:sections.some(id=>!layerFolds.has(id))?'collapse':'expand';
    items.push({id:LAYERS_HEAD,kind:'heading',title:'Layers',depth:0,parent:null,folded:layersFolded,actions:[{name:'search',icon:'search',label:'Search layers',shortcut:'mod+f'},...(action?[{name:'fold-all',icon:action==='collapse'?'collapse-all':'expand-all',label:action==='collapse'?'Collapse all sections':'Expand all sections'}]:[])]});
  }
  items.push(...boardsUi.items(layerFolds.has(BOARD_CLOSED)));
  const chosen=[...selection,...boardsUi.selected()],signature=JSON.stringify([items,chosen]);
  if(!force && signature===layerSignature)return;
  layerSignature=signature;drawer.update(items,chosen);layerSearch?.refresh();
}
function applyLayerOrder(next){
  if(next.every((id,index)=>id===objectOrder[index]))return;
  stop();const before=history.checkpoint();objectOrder=next;syncObjectOrder();
  entries.sort((a,b)=>objectRanks.get(`screen:${a.model.id}`)-objectRanks.get(`screen:${b.model.id}`));
  updateSelection(true);commitEdit(before);
}
function moveLayers(action){
  stop();const before=history.checkpoint();
  const chosen=[...[...selectedEntries].map(e=>`screen:${e.model.id}`),...(arrowTool?.selectedIds??[]).map(id=>`arrow:${id}`),...(textTool?.selectedIds??[]).map(id=>`text:${id}`)];
  // Arrows are always drawn over everything, so they are a level of their own.
  objectOrder=reorderLevels(objectOrder,chosen,action,key=>key.startsWith('arrow:')?'#arrows':sectionTool?.parentOf(key)??null);syncObjectOrder();
  entries.sort((a,b)=>objectRanks.get(`screen:${a.model.id}`)-objectRanks.get(`screen:${b.model.id}`));
  syncLayers(true);schedule();commitEdit(before);
}
function arrangeSelection(action){
  const items=groupItems();
  if(items.length<2)return;
  stop();const next=arrangeScreens(items.map(({rect})=>({x:rect.x,y:rect.y,width:rect.width,height:rect.height})),action);
  if(!next)return;
  const before=history.checkpoint(),moves=[];
  items.forEach((item,index)=>{
    if(item.section)moves.push({id:item.section,dx:next[index].x-item.rect.x,dy:next[index].y-item.rect.y});
    else{item.model.x=next[index].x;item.model.y=next[index].y;}
  });
  sectionTool?.shiftBy(moves);
  updateSelection(true);commitEdit(before);
}

// Option/Alt+H or V with one layer selected: centre it across the section holding it, or across
// the visible canvas when no section holds it. A section takes what is inside it along.
function centerSingle(action){
  const entry=[...selectedEntries][0],text=textTool?.selectedModels()[0],sectionId=sectionTool?.selectedIds[0];
  const key=entry?`screen:${entry.model.id}`:text?`text:${text.id}`:`section:${sectionId}`;
  const model=entry?.model??text??sectionTool.find(sectionId);if(!model)return;
  const parent=sectionTool?.find(sectionTool.parentOf(key)??'');
  const area=parent??{x:-camera.x/camera.scale,y:-camera.y/camera.scale,width:innerWidth/camera.scale,height:innerHeight/camera.scale};
  const [axis,size]=action==='horizontal-center'?['x','width']:['y','height'];
  const to=Math.round(Math.max(0,Math.min((extent[size]??Infinity)-model[size],area[axis]+(area[size]-model[size])/2))),delta=to-model[axis];
  if(!delta)return;
  stop();const before=history.checkpoint();
  if(sectionId)sectionTool.carry(axis==='x'?delta:0,axis==='y'?delta:0);else model[axis]=to;
  if(!parent)sectionTool?.adopt([key]);
  syncObjectOrder();syncLayers(true);updateSelection(true);commitEdit(before);
}
function captureDocument() {
  syncObjectOrder();
  return {objectOrder:[...objectOrder],sections:sectionTool?.capture(),sectionSelection:sectionTool?.selectedIds??[],arrows:arrowTool?.capture()??[],decisions:arrowTool?.captureDecisions()??[],arrowSelection:arrowTool?.selectedIds??[],texts:textTool?.capture()??[],textSelection:textTool?.selectedIds??[],models:entries.map(entry=>({...entry.model})),selection:[...selectedEntries].map(entry=>entry.model.id),sources:sources.map(source=>source.id)};
}
// Zooming out makes headers taller in the canvas, so what sits too high moves down (with all a section holds) to keep every header on the canvas.
let enforcedScale=null;
function keepBelowTop(){
  const top=topLimit();
  let moved=sectionTool?.keepBelowTop(top)??false;
  for(const entry of entries){
    const m=entry.model;
    if(sectionTool?.contains(`screen:${m.id}`)||m.y>=top)continue;
    m.y=Math.ceil(top);moved=true;
  }
  if(moved){updateSelection(true);schedule();}
}
function restoreDocument(snapshot) {
  enforcedScale=null;
  const wanted = new Set(snapshot.models.map(model=>model.id));
  // A newly registered source is outside the history of older edits.
  for (const entry of [...entries]) if((snapshot.sources.includes(sourceOf(entry))||entry.model.missing) && !wanted.has(entry.model.id)) {
    loader.dispose(entry);mountedStates.forget(entry);entry.element.remove();entries.splice(entries.indexOf(entry),1);
  }
  for (const model of snapshot.models) {
    let entry=entries.find(item=>item.model.id===model.id);
    if(entry){entry.model=pixelRect(model);syncTitle(entry);syncComponent(entry);}
    else {entry=createEntry({...model},false);entries.push(entry);}
  }
  const order=new Map(snapshot.models.map((m,i)=>[m.id,i]));
  entries.sort((a,b)=>(order.get(a.model.id)??Infinity)-(order.get(b.model.id)??Infinity));
  selectedEntries.clear();
  for(const entry of entries)if(snapshot.selection.includes(entry.model.id))selectedEntries.add(entry);
  updateSelection();arrowTool?.restore(snapshot.arrows,snapshot.arrowSelection,snapshot.decisions);textTool?.restore(snapshot.texts??[],snapshot.textSelection);sectionTool?.restore(snapshot.sections,snapshot.sectionSelection);objectOrder=[...(snapshot.objectOrder??[])];syncObjectOrder();persist();
}
const history=createHistory(captureDocument,restoreDocument);
function updateHistory() {
  $('#undo').disabled=!boardsUi.history.canUndo;$('#redo').disabled=!boardsUi.history.canRedo;
}
function commitEdit(before) {arrowTool?.follow();if(history.commit(before))boardsUi.history.clearRedo();arrowTool?.settle();updateHistory();persist();}
// An edit in the board; the steps done to boards and folders (boards-panel.js) take their turn through `boardsUi.history`.
function stepEdit(direction) {arrowTool?.cancel();textTool?.cancel();stop();history[direction]();}
function runHistory(direction) {const done=boardsUi.history[direction]();updateHistory();done.finally(updateHistory);}
function syncTitle(entry) {
  entry.title.textContent=entry.model.title;entry.title.title=entry.model.title;
  entry.title.setAttribute('aria-label',`Select or move ${entry.model.title}`);
  entry.fullscreen.setAttribute('aria-label',`Open ${entry.model.title} fullscreen`);
  entry.refresh.setAttribute('aria-label',`Refresh ${entry.model.title}`);entry.refresh.title='Refresh';
  if(entry.iframe)entry.iframe.title=entry.model.title;
}
function beginRename(entry, title=entry.title) {
  if(title.isContentEditable)return;
  stop();select(entry);
  const before=history.checkpoint();
  title.contentEditable='plaintext-only';title.spellcheck=false;title.setAttribute('role','textbox');title.setAttribute('aria-label','Frame name');
  title.focus();
  const range=document.createRange();range.selectNodeContents(title);
  const selection=window.getSelection();selection.removeAllRanges();selection.addRange(range);
  let cancelled=false;
  const onKey=event=>{
    if(event.key==='Enter'){event.preventDefault();title.blur();}
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();cancelled=true;title.blur();}
  };
  title.addEventListener('keydown',onKey);
  title.addEventListener('blur',()=>{
    const value=title.textContent.trim().slice(0,200);
    title.removeAttribute('contenteditable');title.removeAttribute('role');title.removeAttribute('aria-label');title.removeEventListener('keydown',onKey);
    if(!cancelled){
      const source=sources.find(source=>source.id===sourceOf(entry));
      const next=value||source?.title||entry.model.title;
      if(next!==entry.model.title){entry.model.name=next;entry.model.title=next;}
    }
    syncTitle(entry);syncLayers(true);if(!cancelled)commitEdit(before);
  },{once:true});
}
// Renaming a row of the panel: a board or folder, a section (its title) or a frame.
function renameLayer(id,label){
  if(id.startsWith('board:')||id.startsWith('folder:')){boardsUi.rename(id,label);return;}
  if(isSectionLayer(id)){beginSectionRename(id.slice(8),label);return;}
  const entry=entries.find(e=>e.model.id===id);if(entry)beginRename(entry,label);
}
// A section's layer name is its title: renaming one renames the other.
function beginSectionRename(id,label){
  if(label.isContentEditable)return;
  stop();sectionTool.select([id]);const before=history.checkpoint();
  label.contentEditable='plaintext-only';label.spellcheck=false;label.setAttribute('role','textbox');label.setAttribute('aria-label','Section title');label.focus();
  getSelection()?.selectAllChildren(label);
  let cancelled=false;
  const onKey=event=>{if(event.key==='Enter'){event.preventDefault();label.blur();}if(event.key==='Escape'){event.preventDefault();event.stopPropagation();cancelled=true;label.blur();}};
  label.addEventListener('keydown',onKey);
  label.addEventListener('blur',()=>{
    label.removeAttribute('contenteditable');label.removeAttribute('role');label.removeAttribute('aria-label');label.removeEventListener('keydown',onKey);
    const changed=!cancelled&&sectionTool.rename(id,label.textContent);
    label.textContent=sectionTool.titleOf(id)??label.textContent;syncLayers(true);schedule();if(changed)commitEdit(before);
  },{once:true});
}
function boardState() {
    syncObjectOrder();
    return { version: 1, camera, objectOrder, arrows:arrowTool?.capture()??[], decisions:arrowTool?.captureDecisions()??[], texts:textTool?.capture()??[], sections:sectionTool?.capture().sections??[], sectionParents:sectionTool?.capture().parents??{}, order:entries.map(e=>e.model.id),layersCollapsed,layersWidth:layersWidth||undefined,layersSplit:layersSplit??undefined,layerFolds:[...layerFolds].filter(id=>id.startsWith('group:')||sectionTool?.find(id)), removedSources: screens.filter(source => !entries.some(entry => entry.model.id === source.id)).map(source => source.id), instances: [...entries.filter(entry => entry.model.sourceId).map(({model:m}) => ({id:m.id,sourceId:m.sourceId,number:m.number,title:isComponent(m)?sources.find(source=>source.id===m.sourceId)?.title:m.title})), ...orphans.map(orphan => orphan.instance)], screens: Object.fromEntries([...entries.map(({model:m}) => [m.id, { x:m.x,y:m.y,width:m.width,height:m.height,preset:m.preset,name:m.name,title:m.title,props:m.props,dialsMinimized:m.dialsMinimized||undefined }]), ...orphans.map(orphan => [orphan.instance.id, orphan.state])]) };
}
function save() {
    if (discardSaves) return;
    try { const state = boardState(); localStorage.setItem(key, JSON.stringify(state)); pushDocument(state); } catch {}
}
// The file is not taken over a change of this canvas that is still waiting its 150ms to be saved.
holdWhile(()=>Boolean(saveTimer));
function persist() {
  usage.render();
  clearTimeout(saveTimer); saveTimer = setTimeout(() => { saveTimer = 0; save(); }, 150);
}
// A change made in the last 150ms would be lost if the tab closed now.
addEventListener('pagehide',()=>{if(saveTimer){clearTimeout(saveTimer);saveTimer=0;save();}flushDocument({leaving:true});});
function schedule() { if (!frameRequest) frameRequest = requestAnimationFrame(render); }
// The part of the canvas on screen (right of the left panel), in canvas units: moving things align only to what shows here.
function snapView(){const left=workArea().left;return{x:(left-camera.x)/camera.scale,y:-camera.y/camera.scale,width:(innerWidth-left)/camera.scale,height:innerHeight/camera.scale};}
function workArea(){
  if(cachedWorkArea)return cachedWorkArea;
  const inset=parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--canvas-panel-inset'));
  const left=layersCollapsed?0:Math.min($('#layers').getBoundingClientRect().right+inset,Math.max(0,innerWidth-160));
  return cachedWorkArea={left,width:innerWidth-left};
}
function flushMove() {
  const event=pendingMove;pendingMove=null;
  if(event)applyMove(event);
}
// While the camera moves, the browser scales one saved picture of the world, which is
// cheap but soft. Once it has been still for a moment, drop the layer hint for one frame
// so the text is drawn again at the final scale, then restore it. Costs nothing while moving.
let sharpenTimer = 0;
let paintedTransform='';
function sharpenWorldSoon() {
  clearTimeout(sharpenTimer);
  sharpenTimer = setTimeout(() => {
    if (cameraMotion || document.body.hasAttribute('data-fullscreen')) return;
    world.style.willChange = 'auto';
    requestAnimationFrame(() => requestAnimationFrame(() => { world.style.willChange = ''; }));
  }, 140);
}
function render(now) {
  if(cameraMotion){
    // Keep screen-space controls and iframe visibility in sync with every zoom frame.
    const {from,to,start,duration}=cameraMotion;
    const progress=matchMedia('(prefers-reduced-motion: reduce)').matches?1:clamp((now-start)/duration,0,1);
    const eased=1-(1-progress)**3;
    for(const axis of ['x','y','scale'])camera[axis]=from[axis]+(to[axis]-from[axis])*eased;
    if(progress===1){cameraMotion=null;persist();}
  }
  // Consume the newest pointer position once per paint, not once per event.
  // Keep the request marked as pending while flushing to avoid a second frame.
  flushMove();
  frameRequest = 0;
  if(!preview.entry)limitCamera();
  let dotSpacing=24*camera.scale;while(dotSpacing<12)dotSpacing*=2;
  viewport.style.backgroundSize=`${dotSpacing}px ${dotSpacing}px`;
  viewport.style.backgroundPosition=`${camera.x}px ${camera.y}px`;
  syncObjectOrder();
  syncLayers();
  loads.look(`${camera.x},${camera.y},${camera.scale}`,gesture!==null);
  // Compared with what was last written, not with style.transform: the browser reads it back rounded and spaced, so it
  // would never match, and every frame (even a drag with a still camera) would re-rasterize the whole canvas a moment
  // later, a flash of everything on it.
  const worldTransform = `translate(${camera.x}px,${camera.y}px) scale(${camera.scale})`;
  if (paintedTransform !== worldTransform) { paintedTransform = worldTransform; world.style.transform = worldTransform; sharpenWorldSoon(); }
  for (const entry of entries) {
    const {model:m,element,title} = entry;
    const order=paintRank(`screen:${m.id}`);
    if(entry.paintOrder!==order){element.style.zIndex=String(order);entry.paintOrder=order;}
    const geometry=`${m.x}:${m.y}:${m.width}:${m.height}`;
    if(entry.paintGeometry!==geometry){
      Object.assign(element.style, { left:`${m.x}px`,top:`${m.y}px`,width:`${m.width}px`,height:`${m.height}px` });
      entry.paintGeometry=geometry;
    }
    const canRotate=['phone','tablet'].includes(presets[m.preset].device);
    const landscape=m.width>m.height;
    // The rotate button is written only when what it says changes, not on every frame.
    const turn=`${canRotate}|${landscape}|${m.title}`;
    if(entry.paintTurn!==turn){
      entry.paintTurn=turn;
      entry.orientation.hidden=!canRotate;
      entry.orientation.setAttribute('aria-label',`Switch ${m.title} to ${landscape?'portrait':'landscape'}`);
      entry.orientation.title=`Switch to ${landscape?'portrait':'landscape'}`;
      entry.orientation.setAttribute('aria-pressed',String(landscape));
      entry.orientation.querySelector('svg').style.rotate=landscape?'0deg':'90deg';
    }
    // Every icon while the header has room for them and some of the title; otherwise only a ... button that opens a menu of them.
    const row=m.missing?[]:[entry.fullscreen,entry.refresh,entry.theme,...(canRotate?[entry.orientation]:[])];
    const roomy=m.width*camera.scale>=row.length*28+3*HEADER_INSET+TITLE_ROOM,folded=roomy?0:row.length,shown=row.length-folded;
    if(entry.paintScale!==camera.scale || entry.paintWidth!==m.width || entry.paintCanRotate!==canRotate || entry.paintShown!==shown){
      entry.paintCanRotate=canRotate;entry.paintShown=shown;
      element.toggleAttribute('data-folded',folded>0);
      // The header strip keeps HEADER_INSET frame pixels between its ends and the title and icons.
      row.forEach((b,i)=>{
        b.style.transform=`translate(${-(i*28+HEADER_INSET)/camera.scale}px,${-HEADER_INSET/camera.scale}px) scale(${1/camera.scale})`;
        b.toggleAttribute('data-fold',i>=shown);b.style.setProperty('--i',Math.max(0,i-shown));
      });
      entry.more.style.transform=`translate(${-(shown*28+HEADER_INSET)/camera.scale}px,${-HEADER_INSET/camera.scale}px) scale(${1/camera.scale})`;
      // Past HEADER_FLOOR the header shrinks with the canvas, and the title shrinks with it (one header pixel is `unit` world units).
      const unit=headerUnit(),tiny=camera.scale<HEADER_FLOOR;
      // A state frame's mark sits before the title and takes STATE_MARK header pixels of it.
      const mark=entry.stateMark&&!tiny?STATE_MARK:0;
      if(entry.stateMark)entry.stateMark.style.transform=`translateX(${HEADER_INSET*2*unit}px) scale(${unit})`;
      title.style.transform = `translateX(${(HEADER_INSET*2+mark)*unit}px) scale(${unit})`;
      title.style.maxWidth = `${tiny?Math.max(0,m.width/unit-2*HEADER_INSET-mark):Math.max(0,m.width*camera.scale-(shown+(folded?1:0))*28-4-3*HEADER_INSET-mark)}px`;
      element.style.setProperty('--screen-outline', `${1/camera.scale}px`);
      element.style.setProperty('--header-unit', `${headerUnit()}px`);element.toggleAttribute('data-tiny',camera.scale<HEADER_FLOOR);
      entry.paintScale=camera.scale;entry.paintWidth=m.width;
    }
    const x = camera.x+m.x*camera.scale, y = camera.y+m.y*camera.scale;
    const visible = preview.entry ? preview.entry===entry : x+m.width*camera.scale > 0 && y+m.height*camera.scale > 0 && x < innerWidth && y < innerHeight;
    if (visible && !entry.iframe) {
      if (mayLoad(entry)) mount(entry);
      // A page waiting for its turn shows the loading glow already. A state frame shows its icon instead.
      else if (!isState(m) && !m.missing) entry.glow??=glowFor(entry);
    }
    notifyInput(entry);
    if (entry.visible !== visible) { entry.visible = visible; notify(entry); if(visible && entry.iframe)mountedStates.touch(entry); }

  }
  syncGroupUi();
  const mixedTexts=textTool?.selectedModels()??[],mixedSections=sectionTool?.headedSelected()??[];
  if (selectedEntries.size || mixedTexts.length+mixedSections.length>1) {
    // Sections count from the top of their headers.
    const chosen=[...selectedEntries],box = bounds([...chosen.map(entry=>entry.model),...mixedTexts,...mixedSections]);
    // The outline takes in the header strip of a frame along the top.
    const unit=camera.scale*headerUnit(),lift=chosen.some(entry=>entry.model.y===box.y)?HEADER_HEIGHT*unit:0;
    Object.assign(selection.style,{left:`${camera.x+box.x*camera.scale}px`,top:`${camera.y+box.y*camera.scale-lift}px`,width:`${box.width*camera.scale}px`,height:`${box.height*camera.scale+lift}px`,borderRadius:lift?`${8*unit}px ${8*unit}px 0 0`:''});
    selection.toggleAttribute('data-single',chosen.length===1&&!mixedTexts.length&&!mixedSections.length);
    markOffscreenSelection(box);
    const reordering=gesture?.kind==='reorder';
    smartHandles.update(chosen,camera,box,{lift:lift,enabled:reordering || (!gesture && !mixedTexts.length && !mixedSections.length && !!smartLayout(chosen.map(entry=>entry.model))),active:reordering?gesture.entry:null,destination:reordering?gesture.plan?.[gesture.sourceIndex]:null});
  } else { smartHandles.update([],camera,null,{enabled:false}); markOffscreenSelection(null); }
  updateGap();
  renderContact();
  sectionTool?.render();
  if(camera.scale!==enforcedScale|sectionTool?.consumeLiftChange()){enforcedScale=camera.scale;keepBelowTop();}
  textTool?.render();
  arrowTool?.render();
  measure?.render();
  // After the arrow and text toolbars have their place, so the frame bars can stay clear of them.
  keepInspectorsInView();
  if (document.activeElement !== $('#zoom')) $('#zoom').value = `${Math.round(camera.scale*100)}%`;
  const zoomTarget=cameraMotion?.kind==='zoom'?cameraMotion.to.scale:camera.scale;
  $('#zoom-out').disabled=zoomTarget<=minScale()+1e-9;$('#zoom-in').disabled=zoomTarget>=2;
  for(const direction of ['out','in']){
    const button=$(`#zoom-${direction}`),label=`Zoom ${direction} by ${zoomStep(zoomTarget)*100}%`;
    button.title=label;button.setAttribute('aria-label',label);
  }
  syncViewMenu();
  positionSelectMenus();
  if(cameraMotion)schedule();
}
// Zoom to 100%, Fit all and Fit to frame live in the zoom toolbar's three-dots menu and are always listed.
// Each is disabled while it would do nothing; its tooltip says what turns it on.
function syncViewMenu(){
  const state={'zoom-reset':Math.abs(camera.scale-1)<1e-6,fit:!fitAll().length,'fit-screen':!fitSelected().length};
  for(const [id,off] of Object.entries(state)){const button=$(`#${id}`);if(button.disabled!==off)button.disabled=off;}
}
// The size toolbars hang under the selection. When the selection is partly off
// frame, they stop at the viewport edge, and beside the fixed panels (layers and
// the bottom toolbars) instead of behind them, all with the panels' inset.
function keepInspectorsInView(){
  const bars=[$('#inspector'),$('#group-inspector')];
  if(bars.every(bar=>bar.hidden)){for(const bar of bars)bar.style.translate='';return;}
  // The inset is a fixed token (read once at start): reading it here forced a style pass on every frame.
  const inset=initialInset||0;
  // Fixed bars: the layers, the bottom toolbars, and the arrow and text toolbars above them.
  const panels=[$('#layers'),...document.querySelectorAll('nav'),...[$('#arrow-inspector'),$('#text-inspector')].filter(el=>!el.hidden)].map(el=>el.getBoundingClientRect()).filter(r=>r.width>0&&r.height>0);
  for(const bar of bars){
    bar.style.translate='';
    if(bar.hidden)continue;
    const r=bar.getBoundingClientRect(),w=r.width,h=r.height;
    const minX=inset,maxX=Math.max(inset,innerWidth-inset-w),minY=inset,maxY=Math.max(inset,innerHeight-inset-h);
    let x=clamp(r.left,minX,maxX),y=clamp(r.top,minY,maxY);
    for(let pass=0;pass<3;pass++){
      const hit=panels.find(p=>x<p.right+inset&&x+w>p.left-inset&&y<p.bottom+inset&&y+h>p.top-inset);
      if(!hit)break;
      // Take the shortest way out that stays on frame.
      const moves=[[p=>p.left-inset-w,'x'],[p=>p.right+inset,'x'],[p=>p.top-inset-h,'y'],[p=>p.bottom+inset,'y']]
        .map(([to,axis])=>({axis,to:to(hit)}))
        .filter(m=>m.axis==='x'?m.to>=minX&&m.to<=maxX:m.to>=minY&&m.to<=maxY)
        .sort((m,n)=>Math.abs(m.to-(m.axis==='x'?x:y))-Math.abs(n.to-(n.axis==='x'?x:y)));
      if(!moves.length)break;
      if(moves[0].axis==='x')x=moves[0].to;else y=moves[0].to;
    }
    if(x!==r.left||y!==r.top)bar.style.translate=`${x-r.left}px ${y-r.top}px`;
  }
}
// When the whole selection is off frame, a line on the viewport edge spans the part
// of the edge it lies beyond. Past a corner it is an L at least 10px each way.
function markOffscreenSelection(box){
  const marker=$('#offscreen-selection');
  const l=box&&camera.x+box.x*camera.scale,t=box&&camera.y+box.y*camera.scale;
  const r=box&&l+box.width*camera.scale,b=box&&t+box.height*camera.scale;
  const W=innerWidth,H=innerHeight;
  const offLeft=box&&r<=0,offRight=box&&l>=W,offTop=box&&b<=0,offBottom=box&&t>=H;
  if(preview.entry||!(offLeft||offRight||offTop||offBottom)){marker.hidden=true;return;}
  const min=10,line='2px';
  const span=(a,z,size,before,after)=>{
    let from=clamp(a,0,size),to=clamp(z,0,size);
    if(to-from<min){if(before)from=0;else if(after)from=size-min;else from=Math.min(from,size-min);to=from+min;}
    return [from,to];
  };
  const [x0,x1]=offLeft||offRight?(offLeft?[0,min]:[W-min,W]):span(l,r,W);
  const [y0,y1]=offTop||offBottom?(offTop?[0,min]:[H-min,H]):span(t,b,H);
  const corner=(offLeft||offRight)&&(offTop||offBottom);
  Object.assign(marker.style,{left:`${x0}px`,top:`${y0}px`,width:`${x1-x0}px`,height:`${y1-y0}px`,
    borderLeftWidth:offLeft?line:'0',borderRightWidth:offRight?line:'0',
    borderTopWidth:offTop?line:'0',borderBottomWidth:offBottom?line:'0'});
  if(!corner&&(offLeft||offRight))marker.style.width=line;
  if(!corner&&(offTop||offBottom))marker.style.height=line;
  marker.hidden=false;
}
function notifyInput(entry,force=false) {
  if(!entry.iframe)return;
  const active=selected===entry,touch=presets[entry.model.preset].touch===true;
  const fullscreen=preview.entry===entry;
  const canArrange=selectedEntries.size>1;
  const state=`${active}:${touch}:${fullscreen}:${canArrange}`;if(!force && entry.inputState===state)return;
  entry.inputState=state;entry.iframe.contentWindow.postMessage({type:'desos:input',active,touch,fullscreen,canArrange},frameOrigin(entry));
}
function notify(entry) {
  entry.iframe?.contentWindow.postMessage({type:'desos:visibility', visible:entry.visible && !document.hidden}, frameOrigin(entry));
}
// While a frame's page loads, a glow covers it; when the page is ready it fades away and the page fades in (frame-glow.js).
const loads=createLoadQueue({redraw:schedule});
const glowFor=entry=>showFrameGlow(entry.element,{id:entry.model.id,width:entry.model.width,height:entry.model.height,dark:entry.dark??document.documentElement.hasAttribute('data-dark')});
const loader=createScreenLoader({
  onLoading(entry){entry.glow??=glowFor(entry);},
  onDispose(entry){entry.glow?.remove();entry.glow=null;loads.done(entry);},
  onReady(entry){loads.done(entry);entry.glow?.reveal(entry.iframe);entry.glow=null;if(entry.dark!==undefined)applyScreenTheme(entry);else if(entry.dials)postComponent(entry);notify(entry);notifyInput(entry,true);
    entry.refresh.title=entry.stateError?'Refresh to try the state again':'Refresh';$('#canvas-status').textContent=entry.stateError?`${entry.model.title}: ${entry.stateError}`:'';},
  onError(entry,message){entry.refresh.title=message;$('#canvas-status').textContent=message;}
});
function mount(entry,replacing=false){if(entry.model.missing)return;if(isState(entry.model)){entry.stateError=null;entry.element.removeAttribute('data-state-error');}loader.mount(entry,replacing);if(!replacing&&!isState(entry.model))loads.take(entry);mountedStates.touch(entry);}
function mayLoad(entry){
  if(preview.entry===entry)return true;
  // A state frame takes no turn: it starts once it is big enough to see and the view holds still.
  if(isState(entry.model))return entry.model.width*camera.scale>=STATE_MIN_PIXELS && loads.still();
  // `desos screenshot` takes its picture when the frames it finds have loaded, so there they all start at once.
  return lookOnly || (loads.still() && loads.free());
}
// Light with many states: a state frame runs its page only while it is big enough on screen to see (smaller, it shows
// an icon), and at most MAX_LIVE_STATES keep a live page; past that, the one out of view longest goes back to its icon.
const MAX_LIVE_STATES=12,STATE_MIN_PIXELS=180;
const mountedStates=(()=>{
  const live=[];
  const unmount=entry=>{loader.dispose(entry);entry.iframe?.remove();entry.iframe=null;entry.inputState=null;};
  return{
    touch(entry){
      if(!isState(entry.model))return;
      const at=live.indexOf(entry);if(at>=0)live.splice(at,1);live.push(entry);
      while(live.length>MAX_LIVE_STATES){const old=live.find(item=>!item.visible&&item!==preview.entry);if(!old)break;live.splice(live.indexOf(old),1);unmount(old);}
    },
    forget(entry){const at=live.indexOf(entry);if(at>=0)live.splice(at,1);},
  };
})();
// What a state frame's recipe did. A step that failed leaves the page where it got to, marks the frame and says why.
function stateResult(entry,data){
  if(data.again)return;
  entry.stateError=data.ok===true?null:String(data.error??'The state could not be reached.').slice(0,400);
  entry.element.toggleAttribute('data-state-error',Boolean(entry.stateError));
}
// Frames and texts share one selection box, one set of gap fields and one group drag.
// A section counts from the bottom of its header, like a frame, and moves together with what is inside it.
const groupItems=()=>[...[...selectedEntries].map(entry=>({rect:entry.model,model:entry.model})),...(textTool?.selectedModels()??[]).map(model=>({rect:model,model})),
  ...(sectionTool?.selectedRects()??[]).map(rect=>({section:rect.id,rect}))];
const groupModels=()=>groupItems().map(item=>item.rect);
function syncGroupUi(){
  const texts=textTool?.selectedModels().length??0,sections=sectionTool?.headedSelected().length??0,total=selectedEntries.size+texts+sections;
  selection.hidden=!(selectedEntries.size||texts+sections>1);
  groupGrab.hidden=total<2||!selectedEntries.size;
  $('#inspector').hidden=!selected||texts>0||sections>0;
  $('#group-inspector').hidden=total<2;
  // Two or more frames and nothing else (no component, text or section): one preset sets them all.
  const presetFrames=[...selectedEntries];
  const groupPreset=presetFrames.length>1&&!texts&&!sections&&presetFrames.every(entry=>!isComponent(entry.model)&&!entry.model.missing);
  $('#group-preset-field').hidden=$('#group-preset-divider').hidden=!groupPreset;
  if(groupPreset){const shared=new Set(presetFrames.map(entry=>entry.model.preset));$('#group-preset').value=shared.size===1?[...shared][0]:'';groupPresetField.sync();}
  selection.toggleAttribute('data-locked',!selected||selected.model.preset!=='custom'||texts>0||sections>0);
}
function updateSelection(preserveArrows=false) {
  closeSelectMenus();
  refreshJump();
  if(selectedEntries.size && !preserveArrows){arrowTool?.clearSelection();textTool?.clearSelection();sectionTool?.clearSelection();}
  selected = selectedEntries.size === 1 ? [...selectedEntries][0] : null;
  for (const item of entries) {
    item.element.toggleAttribute('data-selected', selectedEntries.has(item));
    item.element.toggleAttribute('data-input-active', item===selected);
  }
  syncGroupUi();
  updateGap();
  if (selected) {
    const m = selected.model;
    $('#preset').value = m.preset; presetField.sync(); $('#width').value = m.width; $('#height').value = m.height;
    $('#width').disabled = $('#height').disabled = m.preset !== 'custom';
    // A component frame has no device presets: only its size.
    $('#preset-field').hidden = $('#preset-divider').hidden = isComponent(m);
  }
  syncLayers(true);
  schedule();
}
function select(entry, toggle = false) {
  if (!toggle) {selectedEntries.clear();arrowTool?.clearSelection();textTool?.clearSelection();sectionTool?.clearSelection();}
  if (entry) {
    if (toggle && selectedEntries.has(entry)) selectedEntries.delete(entry);
    else selectedEntries.add(entry);
  }
  updateSelection(toggle);
}
function sourceOf(entry) { return entry.model.sourceId ?? entry.model.id; }
// Going somewhere from the Uses and Used in lists (see `trail` above).
// In a fullscreen preview the next frame takes its place there, and the canvas is already on it for when you leave.
function show(entry) {
  const fullscreen = Boolean(preview.entry);
  if (fullscreen) preview.exit();
  if (entry.dials && entry.model.dialsMinimized) { entry.model.dialsMinimized = false; syncComponent(entry); persist(); }
  select(entry); fitEntries([entry], { maxScale: 1, animated: !fullscreen });
  if (fullscreen) preview.enter(entry);
}
function goToSource(sourceId) {
  const from = preview.entry ?? entries.find(entry => entry.element.contains(document.activeElement)) ?? selected;
  stop();
  const centre = entry => ({ x: entry.model.x + entry.model.width / 2, y: entry.model.y + entry.model.height / 2 });
  const distance = entry => from ? Math.hypot(centre(entry).x - centre(from).x, centre(entry).y - centre(from).y) : 0;
  let target = entries.filter(entry => sourceOf(entry) === sourceId && !entry.model.missing).sort((a, b) => distance(a) - distance(b))[0];
  if (!target) {
    const source = sources.find(item => item.id === sourceId);
    if (!source) return;
    if (sourceCount() >= 200) { $('#canvas-status').textContent = 'The canvas is full. Remove frames to add more.'; return; }
    const size = frameSize(source, source.preset, null, presets), origin = from?.model ?? { x: snapView().x, y: snapView().y, width: 0, height: 0 };
    // Beside the frame it was asked from, where nothing else is.
    const offset = duplicateOffset({ x: origin.x, y: origin.y, ...size }, entries.map(entry => entry.model), extent) ?? { x: 0, y: origin.height + 100 };
    const before = history.checkpoint(), number = nextNumber(source.id);
    target = createEntry({ ...source, ...size, id: crypto.randomUUID(), sourceId: source.id, number, title: titleFor(source, number), x: Math.round(origin.x + offset.x), y: Math.round(origin.y + offset.y) }, false);
    entries.push(target);
    landed = target; select(target); commitEdit(before);
    $('#canvas-status').textContent = `Added “${source.title}” to this board.`;
  }
  if (from && from !== target) trail.push(from);
  landed = target;
  // Walking through components stays on the tab you were reading.
  if (from?.dials) target.dials?.setTab(from.dials.tab);
  show(target);
}
function refreshJump() {
  const chip = $('#jump-back');
  if (landed && !(selectedEntries.size === 1 && selectedEntries.has(landed))) { trail = []; landed = null; }
  const back = trail.at(-1);
  chip.hidden = !back || !entries.includes(back);
  if (!chip.hidden) chip.querySelector('span').textContent = `Back to ${back.model.name ?? back.model.title}`;
}
$('#jump-back').addEventListener('click', () => {
  const back = trail.pop();
  if (!back) return;
  landed = back; show(back); refreshJump();
});
// Nothing of this page on the canvas yet: the first frame has no number. Otherwise count on from the highest.
function nextNumber(sourceId) {
  const same = entries.filter(entry => sourceOf(entry) === sourceId);
  return same.length ? Math.max(...same.map(entry => entry.model.number ?? 0)) + 1 : 0;
}
function deletableEntries() {
  return [...selectedEntries];
}
function deleteSelection() {
  stop();const before=history.checkpoint();
  // A section goes with everything inside it: frames, texts, sections, arrows and decisions.
  if(sectionTool?.selectedIds.length){
    const {keys,boxes}=sectionTool.chooseContents();
    for(const entry of entries)if(keys.includes(`screen:${entry.model.id}`))selectedEntries.add(entry);
    const texts=keys.filter(key=>key.startsWith('text:')).map(key=>key.slice(5));
    if(texts.length)textTool.selectRect(null,[...textTool.selectedIds,...texts]);
    arrowTool?.selectInside(boxes);
  }
  for (const entry of deletableEntries()) {
    selectedEntries.delete(entry);loader.dispose(entry);mountedStates.forget(entry);entry.element.remove();entries.splice(entries.indexOf(entry),1);
  }
  arrowTool?.removeSelected();textTool?.removeSelected();sectionTool?.removeSelected();updateSelection();commitEdit(before);
}
function fillPresets(select){
  let presetGroup;
  for (const [id,preset] of Object.entries(presets)) {
    if (preset.group && preset.group !== presetGroup) {
      presetGroup = preset.group;
      const group = document.createElement('optgroup'); group.label = preset.group; select.append(group);
    }
    const option = document.createElement('option'); option.value=id; option.textContent=preset.label;
    (preset.group ? select.lastElementChild : select).append(option);
  }
}
fillPresets($('#preset'));fillPresets($('#group-preset'));
const presetField = $('#preset').closest('.ui-select-field'), groupPresetField = $('#group-preset').closest('.ui-select-field');
presetField.sync();groupPresetField.sync();
// A device preset sets the frame's size (custom keeps it), and the frame stays inside the canvas.
function setPreset(model,preset){
  model.preset=preset;
  if (preset !== 'custom') {
    Object.assign(model,{width:presets[preset].width,height:presets[preset].height});
    model.x=clamp(model.x,0,extent.width-model.width);
    model.y=clamp(model.y,topLimit(),extent.height-model.height);
  }
}
$('#preset').addEventListener('change', event => {
  if (!selected) return; const before=history.checkpoint();setPreset(selected.model,event.target.value);
  select(selected); commitEdit(before);
});
$('#group-preset').addEventListener('change', event => {
  if (selectedEntries.size<2 || !event.target.value) return;
  const before=history.checkpoint();
  for(const entry of selectedEntries)if(!isComponent(entry.model))setPreset(entry.model,event.target.value);
  updateSelection(true); commitEdit(before);
});
for (const axis of ['width','height']) $(`#${axis}`).addEventListener('change', event => {
  if (!selected || selected.model.preset !== 'custom') return;
  const before=history.checkpoint();
  const position = axis === 'width' ? 'x' : 'y';
  selected.model[axis] = Math.round(finite(event.target.valueAsNumber, selected.model[axis],160,Math.min(3840,Math.floor(extent[axis]-selected.model[position])))); select(selected); commitEdit(before);
});
function updateGap() {
  const models=groupModels();
  const horizontal=groupSpacing(models,extent,'x'),vertical=groupSpacing(models,extent,'y');
  // A gap only means something along an axis where the objects really sit one after another: two sections side by
  // side have a Gap X and no Gap Y, however differently their tops line up.
  const across=horizontal&&spacingApplies(models,horizontal),down=vertical&&spacingApplies(models,vertical);
  const primary=across?horizontal:down?vertical:horizontal??vertical;
  // The divider after the group preset only stands between it and a gap field.
  $('#group-preset-divider').hidden=$('#group-preset-field').hidden||!(horizontal||vertical);
  for(const [input,spacing] of [[$('#gap'),primary],[$('#gap-y'),across&&down?vertical:null]]){
    input.parentElement.hidden=!spacing;
    if(!spacing)continue;
    input.dataset.axis=spacing.axis;
    input.setAttribute('aria-label',`${spacing.axis==='x'?'Horizontal':'Vertical'} gap between selected objects`);
    if(input.id==='gap')$('#gap-label').textContent=spacing.axis==='x'?'Gap X':'Gap Y';
    input.disabled=spacing.max<0;
    input.max=String(Math.max(0,spacing.max));
    if(document.activeElement!==input){
      input.value=spacing.gap!==null && spacing.gap>=0?String(spacing.gap):'';
      input.placeholder=spacing.gap!==null && spacing.gap<0?'Overlap':'Mixed';
    }
  }
}
for(const input of [$('#gap'),$('#gap-y')])input.addEventListener('change',event=>{
  const items=groupItems(),axis=input.dataset.axis;
  const models=spaceGroup(items.map(item=>item.rect),input.valueAsNumber,extent,axis);
  if(!models){input.blur();updateGap();return;}
  const before=history.checkpoint();
  const moves=[];
  items.forEach((item,index)=>{
    if(item.section)moves.push({id:item.section,dx:models[index].x-item.rect.x,dy:models[index].y-item.rect.y});
    else Object.assign(item.model,{x:models[index].x,y:models[index].y});
  });
  sectionTool?.shiftBy(moves);
  input.value=String(groupSpacing(models,extent,axis).gap);
  updateSelection(true);commitEdit(before);
});
$('#group-inspector').addEventListener('submit',event=>event.preventDefault());
$('#inspector').addEventListener('submit',event=>event.preventDefault());
for (const [direction,x,y] of [['nw',0,0],['n',50,0],['ne',100,0],['e',100,50],['se',100,100],['s',50,100],['sw',0,100],['w',0,50]]) {
  const handle = document.createElement('button'); handle.type='button'; handle.className='handle'; handle.setAttribute('aria-label',`Resize ${direction}`);
  handle.style.cssText=`left:${x}%;top:${y}%;cursor:${direction}-resize`;
  if (direction.length === 1) handle.dataset.side = x===50?'horizontal':'vertical';
  handle.addEventListener('pointerdown',event=>{ if (event.button===0 && selected?.model.preset==='custom') start(direction,event,selected); });
  $('#handles').append(handle);
}
function start(kind,event,entry=null) {
  cameraMotion=null;arrowTool?.settle();
  closeContext();
  event.preventDefault?.();
  // A canvas gesture ends field editing even though pointer defaults are blocked.
  // Do not steal focus from an iframe forwarding a pan gesture.
  // Panning while typing in a text keeps the caret where it was.
  const typingInText=kind==='pan' && document.activeElement?.closest?.('.text-object[contenteditable="true"]');
  if(event.target instanceof Element && !typingInText)viewport.focus({preventScroll:true});
  gesture = { duplicate:kind==='move' && event.altKey, kind, x:event.screenX,y:event.screenY, camera:{...camera}, entry, model:entry?{...entry.model}:null,
    models: [...selectedEntries].map(item=>({entry:item,model:{...item.model}})),texts:kind==='move'?(textTool?.selectedModels()??[]).map(model=>({model,x:model.x,y:model.y})):[],
    clientX:event.clientX,clientY:event.clientY,initialArrows:event.shiftKey?(arrowTool?.selectedIds??[]):[],initialTexts:event.shiftKey?(textTool?.selectedIds??[]):[],initialSections:event.shiftKey?(sectionTool?.selectedIds??[]):[],initial: new Set(event.shiftKey ? selectedEntries : []),before:!['pan','marquee'].includes(kind)?history.checkpoint():null };
  if(kind==='marquee') {
    if(!event.shiftKey)select(null);
    // A press starts a fresh gesture, not a replay of the last rectangle.
    marquee.hidden=true;
    marquee.removeAttribute('style');
  }
  document.body.dataset.gesture = kind==='pan'?'pan':'resize';
}
function move(event) {
  if(!gesture)return;
  pendingMove={screenX:event.screenX,screenY:event.screenY,clientX:event.clientX,clientY:event.clientY,shiftKey:event.shiftKey,altKey:event.altKey,metaKey:event.metaKey,ctrlKey:event.ctrlKey};
  gesture.lastPointer=pendingMove;
  if(gesture.kind!=='pan' && event.clientX!==undefined)edgePan.track(event,move);
  schedule();
}
// The camera and frames share the same 0..extent workspace. Never pan
// beyond its edges; center only when an axis fits inside the viewport.
function limitCamera(){
  const panAxis = (position, viewportSize, size, inset=0) => {
    const room = viewportSize - inset - size * camera.scale;
    return room >= 0 ? inset+room / 2 : clamp(position, viewportSize-size*camera.scale, inset);
  };
  camera.scale = Math.max(camera.scale, minScale());
  camera.x = panAxis(camera.x, innerWidth, extent.width, workArea().left);
  camera.y = panAxis(camera.y, innerHeight, extent.height);
}
// Dragging near a window edge pans the canvas (see edge-pan.js); every drag shares it.
const edgePan=createEdgePan({camera,limit:limitCamera,schedule:()=>schedule()});
function applyMove(event) {
  if (!gesture) return;
  const g=gesture;
  // How far the canvas has panned under the drag (edge panning): the pointer moved that much
  // less across the canvas than across the frame.
  const px=g.kind==='pan'?0:camera.x-g.camera.x,py=g.kind==='pan'?0:camera.y-g.camera.y;
  const dx=event.screenX-g.x-px, dy=event.screenY-g.y-py;
  if (g.kind==='pan') { camera.x=g.camera.x+dx; camera.y=g.camera.y+dy; }
  else if (g.kind==='marquee') {
    const sx=g.clientX+px,sy=g.clientY+py,x=sx+dx,y=sy+dy;
    const box={x:Math.min(sx,x),y:Math.min(sy,y),width:Math.abs(dx),height:Math.abs(dy)};
    const dragging=(box.width>2 || box.height>2) && box.width>0 && box.height>0;
    marquee.hidden=!dragging;
    Object.assign(marquee.style,{left:`${box.x}px`,top:`${box.y}px`,width:`${box.width}px`,height:`${box.height}px`});
    const worldBox={x:(box.x-camera.x)/camera.scale,y:(box.y-camera.y)/camera.scale,width:box.width/camera.scale,height:box.height/camera.scale};
    const next=new Set(g.initial);
    if(dragging)for(const entry of entries)if(intersects(worldBox,entry.model))next.add(entry);
    if(next.size!==selectedEntries.size || [...next].some(entry=>!selectedEntries.has(entry))){
      selectedEntries.clear();for(const entry of next)selectedEntries.add(entry);
      updateSelection(true);
    }
    arrowTool?.selectRect(dragging?worldBox:null,g.initialArrows);
    textTool?.selectRect(dragging?worldBox:null,g.initialTexts);
    sectionTool?.selectRect(dragging?worldBox:null,g.initialSections,{x:(sx-camera.x)/camera.scale,y:(sy-camera.y)/camera.scale});
    absorbIntoSections();
  } else if(g.kind==='reorder'){
    if(!g.moved && Math.hypot(dx,dy)<3)return;
    g.moved=true;
    const model=g.models[g.sourceIndex].model;
    const target=nearestSmartSlot(g.layout,model.x+model.width/2+dx/camera.scale,model.y+model.height/2+dy/camera.scale);
    const plan=reorderSmartLayout(g.layout,g.sourceSlot,target,extent);
    if(plan){
      g.plan=plan;g.models.forEach((item,index)=>Object.assign(item.entry.model,plan[index]));
      g.entry.model.x=Math.round(clamp(model.x+dx/camera.scale,0,extent.width-model.width));
      g.entry.model.y=Math.round(clamp(model.y+dy/camera.scale,topLimit(),extent.height-model.height));
    }else{
      g.plan=null;g.models.forEach(item=>Object.assign(item.entry.model,item.model));
      $('#canvas-status').textContent='This order would exceed the canvas boundary.';
    }
  } else if (g.kind==='move') {
    if(!g.moved && Math.hypot(dx,dy)<3)return;
    // Option/Alt held while moving leaves the frames where they are and drags copies; letting go takes the copies away again and the frames carry on.
    if(event.altKey===true && !g.duplicated && !g.duplicateDenied){
      if(entries.filter(entry=>entry.model.sourceId).length+g.models.length>200){
        $('#canvas-status').textContent='The canvas supports up to 200 added frames.';g.duplicateDenied=true;
      }else{
        // Whatever was selected along (arrows, decisions, sections) stays with the originals.
        if(g.carried){arrowTool?.carry(-g.carried.x,-g.carried.y);sectionTool?.carry(-g.carried.x,-g.carried.y);g.carried={x:0,y:0};}
        g.originalModels=g.models;g.originalTexts=g.texts;
        const copies=g.models.map(({entry,model})=>{
          // A late Option press restores the original and continues with a copy.
          Object.assign(entry.model,{x:model.x,y:model.y});
          const copy=duplicate(entry,0);return{entry:copy,model:{...copy.model}};
        });
        selectedEntries.clear();copies.forEach(item=>selectedEntries.add(item.entry));
        g.models=copies;g.shiftToggle=null;g.duplicated=true;
        updateSelection(true);
        if(g.texts.length){
          g.texts.forEach(t=>{t.model.x=t.x;t.model.y=t.y;});
          const textCopies=textTool.duplicateSelected(0);
          if(textCopies)g.texts=textCopies.map(model=>({model,x:model.x,y:model.y}));
        }
      }
    }else if(event.altKey!==true){
      g.duplicateDenied=false;
      if(g.duplicated){
        discardScreens(g.models.map(item=>item.entry.model),g.originalModels.map(item=>item.entry.model));
        if(g.texts!==g.originalTexts){textTool?.discard(g.texts.map(t=>t.model.id));textTool?.selectRect(null,g.originalTexts.map(t=>t.model.id));}
        g.models=g.originalModels;g.texts=g.originalTexts;g.duplicated=false;g.carried={x:0,y:0};
      }
    }
    g.moved=true;
    const original=bounds([...g.models.map(item=>item.model),...g.texts.map(t=>({x:t.x,y:t.y,width:t.model.width,height:t.model.height}))]);
    // Re-evaluate the dominant direction from the drag origin while Shift is held.
    g.axis=event.shiftKey?(Math.abs(dx)>=Math.abs(dy)?'x':'y'):null;
    const proposal={...original,x:original.x+(g.axis==='y'?0:dx/camera.scale),y:original.y+(g.axis==='x'?0:dy/camera.scale)};
    // What moves along with the drag (frames and texts inside chosen sections) is never something to snap to: it would always line up.
    const carried=sectionTool?.carriedKeys()??new Set();
    const snap=snapRect(proposal,[...entries.filter(entry=>!selectedEntries.has(entry)&&!carried.has(`screen:${entry.model.id}`)).map(entry=>entry.model),...(textTool?.objects()??[]).filter(o=>!g.texts.some(t=>t.model.id===o.id)&&!carried.has(`text:${o.id}`)),...(sectionTool?.headedStill()??[])],6/camera.scale,{view:snapView()});
    sectionTool?.centerSnap(snap,proposal,6/camera.scale);
    if(g.axis==='x')snap.y=original.y;if(g.axis==='y')snap.x=original.x;
    // The frames among them keep their headers on the canvas; texts and sections (measured from the top of their headers) need no more than the edge.
    const lowest=g.models.length?topLimit()-(Math.min(...g.models.map(item=>item.model.y))-original.y):0;
    const x=Math.round(clamp(snap.x,0,extent.width-original.width))-original.x,y=Math.round(clamp(snap.y,Math.min(lowest,extent.height-original.height),extent.height-original.height))-original.y;
    for(const item of g.models){item.entry.model.x=item.model.x+x;item.entry.model.y=item.model.y+y;}
    for(const t of g.texts){t.model.x=t.x+x;t.model.y=t.y+y;}
    // Selected decisions and arrows go along; copies made with Option leave them where they are.
    if(!g.duplicated){g.carried??={x:0,y:0};arrowTool?.carry(x-g.carried.x,y-g.carried.y);sectionTool?.carry(x-g.carried.x,y-g.carried.y);g.carried={x,y};}
    const lines=g.axis?snap.guides.filter(line=>line.kind==='gap'?line.axis!==g.axis:line.axis===g.axis):snap.guides;
    if(g.axis){const horizontal=g.axis==='x';lines.push({axis:horizontal?'y':'x',value:original[horizontal?'y':'x']+original[horizontal?'height':'width']/2,from:Math.min(original[g.axis],original[g.axis]+(horizontal?x:y)),to:Math.max(original[g.axis]+original[horizontal?'width':'height'],original[g.axis]+(horizontal?x:y)+original[horizontal?'width':'height']),kind:'axis'});}
    drawGuides(lines);
    previewDrop(g);
  } else {
    const m=g.entry.model, base=g.model, x=dx/camera.scale,y=dy/camera.scale;
    // Shift keeps the aspect ratio, Option/Alt resizes around the middle; both can be held.
    const next=resizeBox(base,g.kind,x,y,{ratio:!!event.shiftKey,center:!!event.altKey,minWidth:160,minHeight:160,maxWidth:3840,maxHeight:3840});
    const width=Math.round(Math.min(next.width,extent.width)),height=Math.round(Math.min(next.height,extent.height));
    Object.assign(m,{width,height,x:Math.round(clamp(next.x,0,extent.width-width)),y:Math.round(clamp(next.y,topLimit(),extent.height-height))});
    // Same magnetic edges as moving: a dragged edge lines up with other objects' edges and centres.
    // Not while Shift or Option/Alt shape the box: snapping one edge would break the ratio or the mirror.
    const others=event.shiftKey||event.altKey?[]:[...entries.filter(entry=>entry!==g.entry).map(entry=>entry.model),...(textTool?.objects()??[])];
    const snap=snapEdges(m,{x:g.kind.includes('w')?'min':g.kind.includes('e')?'max':null,y:g.kind.includes('n')?'min':g.kind.includes('s')?'max':null},others,6/camera.scale,{view:snapView()});
    const lines=[];
    for(const [axis,size] of [['x','width'],['y','height']]){
      const length=Math.round(snap[size]),far=m[axis]+m[size];
      if(snap[size]===m[size]||length<160||length>3840||snap[axis]<0||snap[axis]+length>extent[size])continue;
      m[size]=length;m[axis]=snap[axis]===m[axis]?m[axis]:far-length;
      lines.push(...snap.guides.filter(line=>line.axis===axis));
    }
    drawGuides(lines);
    $('#width').value=m.width;$('#height').value=m.height;
  }
  schedule();
}
function drawGuides(lines) {
  guides.replaceChildren(...lines.map(line=>{
    const element=document.createElement('div');element.className=`guide ${line.kind}`;
    if(line.reference)element.dataset.reference='';
    const vertical=line.axis==='x';element.dataset.axis=vertical?'vertical':'horizontal';
    Object.assign(element.style,{left:`${camera.x+(vertical?line.value:line.from)*camera.scale}px`,top:`${camera.y+(vertical?line.from:line.value)*camera.scale}px`,width:vertical?'1px':`${(line.to-line.from)*camera.scale}px`,height:vertical?`${(line.to-line.from)*camera.scale}px`:'1px'});
    if(line.kind==='gap'){const label=document.createElement('span');label.textContent=String(Math.round(line.gap));element.append(label);}
    return element;
  }));
}
function startReorder(entry,event){
  const layout=smartLayout([...selectedEntries].map(item=>item.model));if(!layout)return;
  start('reorder',event,entry);
  gesture.layout=layout;gesture.sourceIndex=gesture.models.findIndex(item=>item.entry===entry);
  gesture.sourceSlot=layout.order.indexOf(gesture.sourceIndex);
  entry.element.setAttribute('data-reordering','');
  document.body.dataset.gesture='reorder';schedule();
}
function stop() {
  edgePan.stop();flushMove();const previous=gesture;gesture=null;endDropPreview(previous);
  if(previous?.kind==='reorder'){
    previous.entry.element.removeAttribute('data-reordering');
    previous.models.forEach((item,index)=>Object.assign(item.entry.model,previous.plan?.[index]??item.model));
    updateSelection();
  }
  // What was dragged now belongs to the section it was dropped in (or to none).
  if(previous?.kind==='move' && previous.moved)sectionTool?.adopt([...previous.models.map(item=>`screen:${item.entry.model.id}`),...previous.texts.map(t=>`text:${t.model.id}`),...(sectionTool?.selectedIds??[]).map(id=>`section:${id}`)]);
  if(previous?.shiftToggle && !previous.moved)select(previous.shiftToggle,true);
  if(previous?.emptyClick && !previous.moved)select(null);
  if(previous?.kind==='marquee' && previous.section && marquee.hidden){
    const ids=sectionTool.selectedIds;
    sectionTool.select(previous.shift?(ids.includes(previous.section)?ids.filter(id=>id!==previous.section):[...ids,previous.section]):[previous.section]);
  }
  if(previous?.before)commitEdit(previous.before);else if(previous)persist();
  marquee.hidden=true;guides.replaceChildren();delete document.body.dataset.gesture;if(previous)schedule();
}
function cancelReorder(){
  if(gesture?.kind!=='reorder')return false;
  edgePan.stop();pendingMove=null;const previous=gesture;gesture=null;endDropPreview(previous);
  previous.entry.element.removeAttribute('data-reordering');
  previous.models.forEach(item=>Object.assign(item.entry.model,item.model));
  delete document.body.dataset.gesture;updateSelection();return true;
}
function release() { if(!cancelReorder())stop();delete document.body.dataset.space; }
window.addEventListener('pointermove',move);window.addEventListener('pointerup',stop);window.addEventListener('pointercancel',release);window.addEventListener('blur',release);
viewport.addEventListener('pointerdown',event=>{
  if(preview.entry)return;
  if (event.button===1 || (event.button===0 && document.body.hasAttribute('data-space'))) start('pan',event);
  else if (event.button===0 && event.target.matches('.screen')) {
    const entry=entries.find(item=>item.element===event.target);
    if(!entry)return;
    event.preventDefault();select(entry,event.shiftKey);
    if(event.altKey && selectedEntries.has(entry))start('move',event,entry);
  }
  else if (event.button===0 && (event.target===viewport || event.target===world || event.target.matches('.section'))) {
    // On a section's body a drag draws a marquee over what it holds; a click selects the section.
    start('marquee',event);if(event.target.matches('.section')){gesture.section=event.target.dataset.sectionId;gesture.shift=event.shiftKey;}
  }
});
groupGrab.addEventListener('pointerdown',event=>{
  if(event.button!==0 || document.body.hasAttribute('data-space'))return;
  const x=(event.clientX-camera.x)/camera.scale,y=(event.clientY-camera.y)/camera.scale;
  const contains=entry=>x>=entry.model.x&&x<=entry.model.x+entry.model.width&&y>=entry.model.y&&y<=entry.model.y+entry.model.height;
  const unselected=event.shiftKey?[...entries].reverse().find(entry=>!selectedEntries.has(entry)&&contains(entry)):null;
  if(unselected){select(unselected,true);start('move',event,unselected);return;}
  const toggleAfterClick=event.shiftKey?[...selectedEntries].find(entry=>x>=entry.model.x&&x<=entry.model.x+entry.model.width&&y>=entry.model.y&&y<=entry.model.y+entry.model.height):null;
  const overText=(textTool?.selectedModels()??[]).some(m=>x>=m.x&&x<=m.x+m.width&&y>=m.y&&y<=m.y+m.height);
  const overSelected=[...selectedEntries].some(contains)||overText;
  start('move',event);if(toggleAfterClick)gesture.shiftToggle=toggleAfterClick;
  // A plain click on empty space inside the box lets go of the selection.
  if(!overSelected&&!event.shiftKey&&!event.altKey)gesture.emptyClick=true;
});
viewport.addEventListener('auxclick',event=>{if(event.button===1)event.preventDefault();});
let nudgeBefore=null;
function endNudge(){if(!nudgeBefore)return;const before=nudgeBefore;nudgeBefore=null;commitEdit(before);}
function nudgeSelection(event){
  const dx=event.key==='ArrowLeft'?-1:event.key==='ArrowRight'?1:0,dy=event.key==='ArrowUp'?-1:event.key==='ArrowDown'?1:0,step=event.shiftKey?20:10;
  const models=[...[...selectedEntries].map(entry=>entry.model),...(textTool?.selectedModels()??[]),...(sectionTool?.headedSelected()??[])];
  if(!models.length)return;
  const mx=Math.min(...models.map(m=>m.x)),my=Math.min(...models.map(m=>m.y)),Mx=Math.max(...models.map(m=>m.x+m.width)),My=Math.max(...models.map(m=>m.y+m.height));
  const frames=new Set(entries.map(entry=>entry.model)),floor=Math.max(...models.map(m=>(frames.has(m)?topLimit():0)-m.y));
  const ox=clamp(dx*step,-mx,extent.width-Mx),oy=clamp(dy*step,floor,extent.height-My);
  if(!ox&&!oy)return;
  stop();nudgeBefore??=history.checkpoint();
  models.forEach(m=>{m.x+=ox;m.y+=oy;});arrowTool?.carry(ox,oy);sectionTool?.carry(ox,oy);
  updateSelection(true);schedule();
}
function keyboard(event) {
  if(preview.entry || document.querySelector('dialog[open]'))return;
  if(document.body.hasAttribute('data-layer-drag'))return;
  // Shift and Option/Alt change a move or a resize the moment they are pressed or let go.
  const reshaping=gesture && gesture.lastPointer && !['pan','marquee','reorder'].includes(gesture.kind);
  if(event.key==='Shift' && reshaping)move({...gesture.lastPointer,shiftKey:event.type==='keydown'});
  if(event.key==='Alt' && reshaping)move({...gesture.lastPointer,altKey:event.type==='keydown'});
  const typing=event.target?.closest?.('input,textarea,select,.icon-options,[contenteditable]:not([contenteditable="false"])');
  if (event.code==='Space' && !typing && !event.target.closest?.('#layers,.ui-dial-panel')) { if(event.type==='keydown') {event.preventDefault();document.body.dataset.space='';} else delete document.body.dataset.space; }
  if(event.type==='keyup' && event.key.startsWith('Arrow'))endNudge();
  if(event.type==='keydown' && !typing && (selectedEntries.size || textTool?.selectedIds.length || sectionTool?.selectedIds.length) && ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key) && !event.metaKey && !event.ctrlKey && !event.target.closest?.('#layers,#screen-context,#layers-menu,dialog,select,.ui-dial-panel') && !gesture){event.preventDefault();nudgeSelection(event);return;}
  const arrangeAction=arrangeShortcut(event);
  if(event.type==='keydown' && !typing && arrangeAction && groupItems().length>1){event.preventDefault();if(!event.repeat)arrangeSelection(arrangeAction);return;}
  if(event.type==='keydown' && !typing && ['horizontal-center','vertical-center'].includes(arrangeAction) && selectedEntries.size+(textTool?.selectedIds.length??0)+(sectionTool?.selectedIds.length??0)===1){event.preventDefault();if(!event.repeat)centerSingle(arrangeAction);return;}
  // Shift+S: wrap what is selected in a new section.
  // Also from the Gap fields (numbers only, so S types nothing there): leaving the field first applies a gap typed into it.
  const inGap=event.target?.matches?.('#gap,#gap-y');
  if(event.type==='keydown' && (!typing||inGap) && event.shiftKey && event.code==='KeyS' && !event.metaKey && !event.ctrlKey && !event.altKey && (selectedEntries.size || textTool?.selectedIds.length || sectionTool?.selectedIds.length)){event.preventDefault();if(!event.repeat){if(inGap){event.target.blur();viewport.focus({preventScroll:true});}stop();sectionTool.wrapSelection();}return;}
  const layerAction=layerShortcut(event);
  if(event.type==='keydown' && !typing && event.shiftKey && ['Digit1','Digit2'].includes(event.code) && !event.metaKey && !event.ctrlKey && !event.altKey){event.preventDefault();if(!event.repeat)(event.code==='Digit1'?fitEntries(fitAll()):fitEntries(fitSelected(),{fullViewport:true}));}
  if(event.type==='keydown' && !typing && layerAction){event.preventDefault();moveLayers(layerAction);}
  if(event.type==='keydown' && !typing && (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase()==='a'){
    event.preventDefault();stop();
    entries.forEach(entry=>selectedEntries.add(entry));arrowTool?.selectAll();textTool?.selectRect(null,textTool.ids);sectionTool?.selectAll();absorbIntoSections();updateSelection(true);
    return;
  }
  const historyAction=historyShortcut(event);
  if(event.type==='keydown' && !typing && historyAction){event.preventDefault();runHistory(historyAction);}
  if (event.type === 'keydown' && (event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'd' && !typing && (selectedEntries.size || textTool?.selectedIds.length || sectionTool?.selectedIds.length)) {
    event.preventDefault(); if (!event.repeat) duplicateSelection();
  }
  if (event.type==='keydown' && !typing && ['Backspace','Delete'].includes(event.key) && (selectedEntries.size || arrowTool?.selectedIds.length || textTool?.selectedIds.length || sectionTool?.selectedIds.length)) {event.preventDefault();deleteSelection();}
  if(event.key==='Escape') cancelReorder();
}
window.addEventListener('keydown',keyboard);window.addEventListener('keyup',keyboard);window.addEventListener('blur',endNudge);
function moveCamera(to, animated, kind) {
  if(animated && !matchMedia('(prefers-reduced-motion: reduce)').matches){
    cameraMotion={from:{...camera},to,kind,start:performance.now(),duration:parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--canvas-camera-duration'))};
  }else{cameraMotion=null;Object.assign(camera,to);persist();}
  schedule();
}
function zoomAt(scale, x, y, animated=false) {
  if (![scale,x,y].every(Number.isFinite)) return;
  scale = clamp(scale,minScale(),2);
  const ratio = scale/camera.scale;
  const to={scale,
    x:clamp(x-(x-camera.x)*ratio,innerWidth-extent.width*scale,workArea().left),
    y:clamp(y-(y-camera.y)*ratio,innerHeight-extent.height*scale,0)};
  moveCamera(to,animated,'zoom');
}
const ZOOM_SENSITIVITY = .002;
const PINCH_ZOOM_SENSITIVITY = .008;
function wheelZoom(delta, mode, x, y, sensitivity = ZOOM_SENSITIVITY) {
  const pixels = delta * (mode === 1 ? 16 : mode === 2 ? innerHeight : 1);
  zoomAt(camera.scale*Math.exp(-clamp(pixels,-1000,1000)*sensitivity),x,y);
}
// A plain wheel or trackpad scroll pans. With the "sideways scroll zooms" setting on, scrolling sideways zooms at
// the pointer (right zooms in), scrolling up and down still pans, and panning sideways needs Shift held.
function wheelScroll(dx,dy,mode,shift,x,y) {
  if(!settings.horizontalScrollZoom){wheelPan(dx,dy,mode);return;}
  if(shift){wheelPan(dx||dy,0,mode);return;}
  if(Math.abs(dx)>Math.abs(dy))wheelZoom(-dx,mode,x,y);else wheelPan(0,dy,mode);
}
function wheelPan(dx,dy,mode) {
  cameraMotion=null;
  const unit=mode===1?16:mode===2?innerHeight:1;
  camera.x-=dx*(mode===2?innerWidth:unit);camera.y-=dy*unit;schedule();persist();
}
viewport.addEventListener('wheel',event=>{
  // The size toolbars stay on frame under the pointer, so the wheel pans through them,
  // except over a number field being typed in.
  if(preview.entry || (event.target.closest('#inspector,#group-inspector input') && event.target===document.activeElement)) return;
  // Dials that do not fit their frame scroll; a plain wheel over them scrolls the dials, not the canvas.
  const dialBody=event.target.closest('.ui-dial-body');
  if(dialBody && dialBody.scrollHeight>dialBody.clientHeight && !event.metaKey && !event.ctrlKey)return;
  event.preventDefault();
  if(event.metaKey || event.ctrlKey)wheelZoom(event.deltaY,event.deltaMode,event.clientX,event.clientY,event.ctrlKey && !event.metaKey ? PINCH_ZOOM_SENSITIVITY : ZOOM_SENSITIVITY);
  else wheelScroll(event.deltaX,event.deltaY,event.deltaMode,event.shiftKey,event.clientX,event.clientY);
},{passive:false});
window.addEventListener('message',event=>{
  // A state frame's page is on its own host; it may speak only for the frame that shows that host.
  if(event.origin!==location.origin){
    const owner=isStateOrigin(event.origin,location.origin)&&entries.find(item=>item.stateOrigin===event.origin&&(item.iframe?.contentWindow===event.source||item.pending?.contentWindow===event.source));
    if(!owner)return;
    if(event.data?.type==='desos:state'){stateResult(owner,event.data);if(event.data.ok!==true)loader.ready(event.source);return;}
  }
  if(event.data?.type==='desos:ready'){loader.ready(event.source);return;}
  // A component frame asks for its props as soon as its script runs, which is before a refreshed frame takes over.
  if(event.data?.type==='desos:component-error' || event.data?.type==='desos:component-drawn'){
    const component=components.find(item=>item.id===event.data.id);if(!component)return;
    if(event.data.type==='desos:component-drawn'){if(!renderErrors.delete(component.id))return;}
    else renderErrors.set(component.id,{title:component.title,module:component.module,message:String(event.data.message??'').slice(0,500)});
    refreshIssues();return;
  }
  if(event.data?.type==='desos:component-ready'){
    const owner=entries.find(item=>item.dials && (item.iframe?.contentWindow===event.source || item.pending?.contentWindow===event.source));
    if(owner)postComponent(owner,event.source);
    return;
  }
  const entry=entries.find(item=>item.iframe?.contentWindow===event.source);if(!entry)return;
  const data=event.data;
  if(document.querySelector('dialog[open]'))return;
  if(preview.entry){
    if(entry===preview.entry && data?.type==='desos:preview-pointer')preview.close();
    if(entry===preview.entry && data?.type==='desos:preview-escape')preview.close();
    return;
  }
  if(data?.type==='desos:context' && [data.x,data.y].every(Number.isFinite))openContext(entry,camera.x+(entry.model.x+data.x)*camera.scale,camera.y+(entry.model.y+data.y)*camera.scale);
  if(data?.type==='desos:alt-drag' && [data.screenX,data.screenY].every(Number.isFinite)){
    if(!selectedEntries.has(entry))select(entry);
    start('move',{...data,altKey:true},entry);
  }
  if(data?.type==='desos:contact'){
    if(data.visible===true && [data.x,data.y].every(Number.isFinite)){contactState={entry,x:data.x,y:data.y};renderContact();}
    else if(contactState?.entry===entry)clearContact();
  }
  if(data?.type==='desos:arrange')arrangeSelection(data.action);
  if(data?.type==='desos:fit-all')fitEntries(fitAll());
  if(data?.type==='desos:save')requestSave();
  if(data?.type==='desos:fit-selection')fitEntries(fitSelected(),{fullViewport:true});
  if(data?.type==='desos:layer' && ['above','below','top','bottom'].includes(data.action))moveLayers(data.action);
  if(data?.type==='desos:history' && ['undo','redo'].includes(data.direction))runHistory(data.direction);
  if(data?.type==='desos:select'){
    // Simulated touch can cancel native focus transfer out of a host field.
    // Only blur that host field; never steal focus from a project editor.
    if(document.activeElement?.matches('input,textarea,select,[contenteditable]'))document.activeElement.blur();
    select(entry,data.shift===true);
  }
  if(data?.type==='desos:duplicate') { if(!selectedEntries.size)select(entry);duplicateSelection(); }
  if(data?.type==='desos:delete') { if(!selectedEntries.size)select(entry);deleteSelection(); }
  if(data?.type==='desos:zoom' && [data.x,data.y,data.delta,data.mode].every(Number.isFinite)) {
    // Map iframe viewport coordinates into the host's screen-space camera.
    const m = entry.model;
    wheelZoom(data.delta,data.mode,camera.x+(m.x+data.x)*camera.scale,camera.y+(m.y+data.y)*camera.scale,data.ctrlKey === true ? PINCH_ZOOM_SENSITIVITY : ZOOM_SENSITIVITY);
  }
  if(data?.type==='desos:wheel-pan' && [data.dx,data.dy,data.mode].every(Number.isFinite)){
    const m=entry.model,x=Number.isFinite(data.x)?camera.x+(m.x+data.x)*camera.scale:innerWidth/2,y=Number.isFinite(data.y)?camera.y+(m.y+data.y)*camera.scale:innerHeight/2;
    wheelScroll(data.dx,data.dy,data.mode,data.shiftKey===true,x,y);
  }
  if(data?.type==='desos:pan') {start('pan',data);}
  if(data?.type==='desos:move') move(data);
  if(data?.type==='desos:stop') release();
  if(data?.type==='desos:space') document.body.toggleAttribute('data-space',data.down===true);
});
// A fit of the selection centres on the whole viewport, as with the Layers drawer
// closed; "Fit all" keeps to the area the drawer leaves free.
// A section is taken from the top of its header (its `lift`, in frame pixels).
const fitAll=()=>[...entries,...(textTool?.objects()??[]).map(model=>({model})),...(sectionTool?.fitTargets(true)??[])];
const fitSelected=()=>[...selectedEntries,...(textTool?.selectedModels()??[]).map(model=>({model})),...(sectionTool?.fitTargets(false)??[]),...(arrowTool?.fitTargets()??[]).map(model=>({model}))];
// A selected section stands for everything inside it: what lies in a selected section (frames,
// texts, sections, and the arrows and decisions in its area) leaves the selection, so a drag
// moves each thing once, with the section.
function absorbIntoSections(){
  const ids=sectionTool?.selectedIds??[];if(!ids.length)return;
  const inner=new Set(ids.flatMap(id=>descendants(id,sectionTool.parents)));
  const kept=ids.filter(id=>!inner.has(`section:${id}`));
  if(kept.length!==ids.length)sectionTool.select(kept);
  let changed=false;
  for(const entry of [...selectedEntries])if(inner.has(`screen:${entry.model.id}`)){selectedEntries.delete(entry);changed=true;}
  const texts=textTool?.selectedIds??[];if(texts.some(id=>inner.has(`text:${id}`)))textTool.selectRect(null,texts.filter(id=>!inner.has(`text:${id}`)));
  arrowTool?.deselectInside(kept.map(id=>sectionTool.find(id)).filter(Boolean));
  if(changed)updateSelection(true);
}
function fitEntries(targets,{fullViewport=false,animated=true,maxScale=2}={}) {
  if(!targets.length)return;
  const models=targets.map(target=>target.model);
  const minX=Math.min(...models.map(m=>m.x)),maxX=Math.max(...models.map(m=>m.x+m.width)),maxY=Math.max(...models.map(m=>m.y+m.height));
  const {left:availableLeft,width:availableWidth}=fullViewport?{left:0,width:innerWidth}:workArea();
  // A section's header sits above it and keeps its size on frame, so how much canvas it takes up depends on the zoom being found: settle on it in a few rounds.
  const topAt=scale=>Math.min(...targets.map(target=>target.model.y-(target.lift??0)/scale));
  let scale=1;
  for(let round=0;round<5;round++)scale=clamp(Math.min((availableWidth-160)/(maxX-minX),(innerHeight-280)/(maxY-topAt(scale))),minScale(),maxScale);
  const minY=topAt(scale);
  const to={scale,
    x:clamp(availableLeft+(availableWidth-(maxX-minX)*scale)/2-minX*scale,innerWidth-extent.width*scale,availableLeft),
    y:clamp((innerHeight-(maxY-minY)*scale)/2-minY*scale,innerHeight-extent.height*scale,0)};
  moveCamera(to,animated,'fit');
}
function duplicate(entry,offsetX,offsetY=0,keepName=false) {
  if (entries.filter(item => item.model.sourceId).length >= 200) return;
  const sourceId = entry.model.sourceId ?? entry.model.id;
  const source = sources.find(screen => screen.id === sourceId);
  // A frame for a removed page has no source to number from: its copy is another such frame.
  const number = entry.model.missing ? entry.model.number : nextNumber(sourceId);
  const model = { ...entry.model, id:crypto.randomUUID(),sourceId,number,name:keepName?entry.model.name:undefined,title:keepName||entry.model.missing?entry.model.title:titleFor(source,number),x:entry.model.x+offsetX,y:entry.model.y+offsetY };
  const copy = createEntry(model,false);entries.push(copy);return copy;
}
// A text-led Option drag carries the selected frames along; these copy and undo-copy them.
function duplicateScreensInPlace() {
  const originals=[...selectedEntries];
  if(!originals.length || entries.filter(entry=>entry.model.sourceId).length+originals.length>200)return [];
  const copies=originals.map(entry=>duplicate(entry,0)).filter(Boolean);
  selectedEntries.clear();copies.forEach(copy=>selectedEntries.add(copy));updateSelection(true);
  return copies.map(copy=>copy.model);
}
function discardScreens(copies,sources) {
  for(const entry of [...entries])if(copies.includes(entry.model)){selectedEntries.delete(entry);loader.dispose(entry);mountedStates.forget(entry);entry.element.remove();entries.splice(entries.indexOf(entry),1);}
  for(const entry of entries)if(sources.includes(entry.model))selectedEntries.add(entry);
  updateSelection(true);
}
function duplicateSelection() {
  stop();
  const originals=[...selectedEntries];
  // With sections chosen, everything chosen moves over by one offset, the copies staying behind.
  const sectionBox=sectionTool?.selectionBox();
  if(sectionBox){
    const pieces=[sectionBox,...originals.map(entry=>({...entry.model,y:entry.model.y-HEADER_HEIGHT*headerUnit(),height:entry.model.height+HEADER_HEIGHT*headerUnit()})),...textTool.objects().filter(t=>textTool.selectedIds.includes(t.id))];
    const others=[...entries.map(entry=>entry.model),...textTool.objects(),...sectionTool.objects()];
    const offset=duplicateOffset(bounds(pieces),others,extent);
    if(!offset || sourceCount()+originals.length>200)return;
    const before=history.checkpoint();
    const copies=originals.map(entry=>duplicate(entry,offset.x,offset.y)).filter(Boolean);
    if(textTool.selectedIds.length)textTool.duplicateSelected(offset.x,offset.y);
    if(!sectionTool.duplicateSelected(offset)){restoreDocument(before);return;}
    selectedEntries.clear();copies.forEach(copy=>selectedEntries.add(copy));updateSelection(true);syncObjectOrder();syncLayers(true);commitEdit(before);
    return;
  }
  if(!originals.length){
    if(!textTool?.selectedIds.length)return;
    const before=history.checkpoint();if(textTool.duplicateSelected())commitEdit(before);return;
  }
  const box=bounds(originals.map(entry=>entry.model));
  const offset=duplicateOffset(box,entries.map(entry=>entry.model),extent);
  if(!offset || entries.filter(entry=>entry.model.sourceId).length+originals.length>200)return;
  const before=history.checkpoint();
  const copies=originals.map(entry=>duplicate(entry,offset.x,offset.y)).filter(Boolean);
  if(!copies.length)return;
  selectedEntries.clear();copies.forEach(copy=>selectedEntries.add(copy));updateSelection(true);textTool?.duplicateSelected(offset.x,offset.y);fitEntries(copies);commitEdit(before);
}
const sourceCount=()=>entries.filter(entry=>entry.model.sourceId).length;
// Frames and components are added from one panel, each in its own tab.
const seenComponents=createSeen(storageKey,componentSources.map(source=>source.id));
let componentChanges=null;
watchComponents(components.map(component=>component.id),changes=>{componentChanges=changes;$('#add .ui-badge').hidden=false;});
// Components as the folders see them (component-tree.js): their id and the group each starts in.
const componentEntries=componentSources.map(source=>({id:source.id.slice('component:'.length),group:source.group}));
// The page folders as the page loaded them, then as the dev server has them each time the panel opens (the Page Manager or an
// agent may have moved pages since). A published copy has no server: it keeps what it was built with.
let liveFolders=pageFolders,liveComponentFolders=componentFolders;
function refreshFolders(){
  const read=(url,key)=>fetch(url,{cache:'no-store'}).then(response=>response.ok?response.json():null).then(body=>body?.[key]).catch(()=>null);
  Promise.all([read('/desos/api/pages','trees'),read('/desos/api/components','tree')]).then(([pages,parts])=>{
    let changed=false;
    if(pages&&JSON.stringify(pages)!==JSON.stringify(liveFolders)){liveFolders=pages;changed=true;}
    if(parts&&JSON.stringify(parts)!==JSON.stringify(liveComponentFolders)){liveComponentFolders=parts;changed=true;}
    if(changed)addPanel.refresh();
  });
}
const addPanel=Spotlight({id:'add-pages',label:'Add pages and components',placeholder:'Search',trigger:$('#add'),
  tabs:[
    {id:'pages',label:'Pages',noun:['page','pages'],
      groups:Object.entries(screenKinds).map(([id,label])=>({id,label})),
      // A page's states follow it, nested and folded: the page's row says how many it has and unfolds them. Pages and states
      // sit in the folders the Page Manager keeps (page-folders.json), which unfold in place.
      items:screens.flatMap(source=>[{id:source.id,group:source.kind,title:source.title},
        ...stateSources.filter(state=>state.parent===source.id).map(state=>({id:state.id,key:state.stateName,group:source.kind,title:state.stateTitle,parent:source.id}))]),
      trees:()=>liveFolders,
      nested:['state','states'],
      icon:item=>iconOf(item.id),
      count:id=>entries.filter(entry=>sourceOf(entry)===id).length,
      empty:emptyPages()},
    {id:'components',label:'Components',noun:['component','components'],
      // One list with no heading: components sit in the folders the Component Manager keeps (component-folders.json).
      groups:[{id:'components',label:''}],
      items:componentSources.map(source=>({id:source.id,key:source.id.slice('component:'.length),group:'components',title:source.title})),
      trees:()=>({components:componentTree(liveComponentFolders,componentEntries)}),
      icon:()=>'component',
      count:id=>entries.filter(entry=>sourceOf(entry)===id).length,
      empty:emptyComponents(componentScan),
      // What the scan could not settle: one notice, one prompt that covers all of it.
      isNew:id=>seenComponents.isNew(id),
      // A component added or removed while the page was open wins over the other notices: nothing else is right until a reload.
      banner:()=>componentChanges?{text:changesText(componentChanges),action:'Reload',onAction(){save();location.reload();}}:componentIssues.length?{text:issuesBanner(componentIssues),action:'Fix with a prompt',onAction(){addPanel.close();openGuide($('#component-issues'),renderIssues);}}:null},
  ],
  remaining:()=>200-sourceCount(),
  enabled:()=>!document.body.hasAttribute('data-fullscreen')&&!document.querySelector('dialog[open]')&&!document.documentElement.hasAttribute('data-device-blocked'),
  onOpen(){closeContext();stop();clearContact();delete document.body.dataset.space;refreshFolders();},
  onClose(){seenComponents.markAll();viewport.focus({preventScroll:true});},
  // Picking frames does not add them yet: a card follows the pointer until a click on the canvas places them.
  onAdd(ids,tabId){if(sourceCount()+ids.length>200)return false;placer.begin(ids,tabId,null,false);return true;},
  onDrag(ids,tabId,event){if(sourceCount()+ids.length>200)return false;placer.begin(ids,tabId,{x:event.clientX,y:event.clientY},true);return true;}
});
const placer=createPlacer({viewport,pan:event=>start('pan',event),
  icon:iconOf,
  place(ids,tabId,clientX,clientY){
    const added=ids.map(id=>sources.find(source=>source.id===id)).filter(Boolean);
    if(!added.length || sourceCount()+added.length>200)return false;
    // Each frame takes the size its preset sets, which can differ from the page's own: the row is laid out with those.
    const sized=added.map(source=>({...source,...frameSize(source,source.preset,null,presets)}));
    const positions=placedPagePositions(sized,{x:(clientX-camera.x)/camera.scale,y:(clientY-camera.y)/camera.scale},extent);
    if(!positions)return false;
    const before=history.checkpoint(),copies=[];
    for(const [index,source] of added.entries()){
      const number=nextNumber(source.id);
      const copy=createEntry({...source,id:crypto.randomUUID(),sourceId:source.id,number,title:titleFor(source,number),...positions[index]},false);
      entries.push(copy);copies.push(copy);
    }
    selectedEntries.clear();copies.forEach(copy=>selectedEntries.add(copy));updateSelection();commitEdit(before);return true;
  }
});
document.body.append(addPanel);
// Native popover dismissal and dialog focus handling keep overlays keyboard-safe.
// The ... menu of a frame whose icons do not fit: every one of them, by name.
const screenActions=$('#screen-actions-menu');let screenActionsFor=null;
function openScreenActions(entry){
  if(screenActionsFor===entry && screenActions.matches(':popover-open')){screenActions.hidePopover();return;}
  if(screenActionsFor===entry || (screenActionsClosed?.entry===entry && performance.now()-screenActionsClosed.time<500)){screenActionsClosed=null;screenActionsFor=null;syncScreenMores();return;}
  screenActionsFor=entry;
  const canRotate=!entry.orientation.hidden,landscape=entry.model.width>entry.model.height;
  const rotate=screenActions.querySelector('[data-screen-action="orientation"]');rotate.hidden=!canRotate;
  rotate.querySelector('.ui-button-label, span:last-child').textContent=landscape?'Switch to portrait':'Switch to landscape';
  screenActions.querySelector('[data-screen-action="theme"] span:last-child').textContent=entry.dark?'Light mode':'Dark mode';
  screenActions.showPopover();syncScreenMores();
  const r=entry.more.getBoundingClientRect();
  Object.assign(screenActions.style,{position:'fixed',margin:'0',left:`${Math.max(8,Math.min(innerWidth-screenActions.offsetWidth-8,r.right-screenActions.offsetWidth))}px`,top:`${Math.min(r.bottom+4,innerHeight-screenActions.offsetHeight-8)}px`});
  screenActions.focus({preventScroll:true});
}
// Only the ... button of the frame the open menu belongs to looks pressed (a late close event is checked, not trusted).
function syncScreenMores(){const open=screenActions.matches(':popover-open');for(const entry of entries)entry.more.setAttribute('aria-expanded',String(open&&entry===screenActionsFor));}
let screenActionsClosed=null;
screenActions.addEventListener('toggle',event=>{if(event.newState==='closed'&&!screenActions.matches(':popover-open')){screenActionsClosed={entry:screenActionsFor,time:performance.now()};screenActionsFor=null;}syncScreenMores();});
screenActions.addEventListener('click',event=>{
  const name=event.target.closest('[data-screen-action]')?.dataset.screenAction,entry=screenActionsFor;if(!name||!entry)return;
  screenActions.hidePopover();entry[name].click();
});
menuKeys(screenActions,{onEscape:()=>screenActions.hidePopover()});
const context=$('#screen-context');
let contextTrigger=null;
function closeContext(){if(context.matches(':popover-open'))context.hidePopover();}
// The Layers row a right-click came from, when it can be renamed (a frame or a section): the menu then offers Rename.
let contextRow=null;
function openContext(entry,x,y,row=null){
  if(preview.entry || document.querySelector('dialog[open]'))return;
  contextRow=row?.closest('#layers-list')&&row.querySelector('.layer-label')?row:null;
  context.querySelector('[data-action="rename"]').hidden=!contextRow;
  stop();if(entry && !selectedEntries.has(entry))select(entry);
  if(!selectedEntries.size && !textTool?.selectedIds.length && !sectionTool?.selectedIds.length)return;
  contextTrigger=entry?.title??document.activeElement;
  context.showPopover();
  const rect=context.getBoundingClientRect();
  const inset=parseFloat(getComputedStyle(context).getPropertyValue('--canvas-panel-inset'));
  context.style.left=`${Math.max(inset,Math.min(x,innerWidth-rect.width-inset))}px`;
  context.style.top=`${Math.max(inset,Math.min(y,innerHeight-rect.height-inset))}px`;
  // Focus the menu itself so opening it does not highlight an action.
  context.focus({preventScroll:true});
}
context.addEventListener('click',event=>{
  const action=event.target.closest('[data-action]')?.dataset.action;if(!action)return;
  closeContext();
  if(action==='rename'&&contextRow?.isConnected){const row=contextRow;row.focus({preventScroll:true});renameLayer(row.dataset.layerId,row.querySelector('.layer-label'));return;}
  if(action==='duplicate')duplicateSelection();else if(action==='delete')deleteSelection();viewport.focus();
});
menuKeys(context,{onEscape:()=>{closeContext();if(contextTrigger?.isConnected)contextTrigger.focus();else viewport.focus();}});
document.addEventListener('contextmenu',event=>{
  if(event.target.closest('input,textarea,[contenteditable="plaintext-only"],[contenteditable="true"],dialog'))return;
  const textObject=event.target.closest('.text-object');
  if(textObject){event.preventDefault();textTool.selectOnly(textObject.dataset.textId);openContext(null,event.clientX,event.clientY);return;}
  // A section (its header or its body) gets the same menu as a frame.
  const sectionEl=event.target.closest('.section'),sectionRow=event.target.closest('[data-layer-id^="section:"]');
  const sectionId=sectionEl?.dataset.sectionId??sectionRow?.dataset.layerId.slice(8);
  if(sectionId && sectionTool?.find(sectionId)){
    event.preventDefault();stop();
    if(!sectionTool.selectedIds.includes(sectionId)){selectedEntries.clear();arrowTool?.clearSelection();textTool?.clearSelection();sectionTool.select([sectionId]);updateSelection(true);}
    openContext(null,event.clientX,event.clientY,sectionRow);return;
  }
  const screen=event.target.closest('.screen'),row=event.target.closest('[data-layer-id]');
  const entry=entries.find(item=>item.element===screen || item.model.id===row?.dataset.layerId);
  if(!entry && event.target!==groupGrab && event.target!==viewport && event.target!==world)return;
  event.preventDefault();openContext(entry,event.clientX,event.clientY,row);
});
// Opening a dialog hands the canvas back its keys: stop any gesture, hide the touch contact.
// Frames of a missing component can also be let go, from the same dialog.
function renderIssues(){
  renderComponentIssues($('#component-issues .issues-body'),componentIssues,orphans.length?{count:orphans.length,onForget(){
    orphans=[];refreshIssues();save();
    if(componentIssues.length)renderIssues();else $('#component-issues').close();
  }}:null);
}
function openGuide(dialog,render){closeContext();stop();clearContact();delete document.body.dataset.space;render?.();openDialog(dialog);}
$('#shortcuts-open').onclick=()=>openGuide($('#shortcuts'));
$('#settings-open').onclick=()=>openGuide($('#settings'));
$('#tips-open').onclick=()=>openGuide($('#tips'));
$('#changelog-open').onclick=()=>openGuide($('#changelog'),()=>renderChangelog($('#changelog .changelog-body')));
$('#install-open').onclick=()=>openGuide($('#install'),()=>renderInstallGuide($('#install .install-body')));
$('#undo').onclick=()=>runHistory('undo');
$('#redo').onclick=()=>runHistory('redo');
// ---- Pages ------------------------------------------------------------------
// A board saves itself (document-sync.js keeps its file in step), so there is nothing to save or load: boards-panel.js owns the
// Boards section of the panel, and picking a board goes to it, in this tab or a new one.
const fitAfterLoadKey=`${key}:fit-after-load`;
watchToast({onHide(){toastUndo=null;$('#canvas-toast-undo').hidden=true;}});
// The canvas name heads the panel, cut in the middle when it does not fit: the start and the end tell names apart.
const nameBox=$('#canvas-name');
function showCanvasName(){
  const full=canvasInfo.name||canvasId;let shown=full;
  document.title=`desOS - ${full}`;
  if(nameBox.clientWidth>0){const parts=middleParts(full,measurer(nameBox),nameBox.clientWidth);shown=parts.ellipsis?`${parts.head}…${parts.tail}`:full;}
  nameBox.textContent=shown;nameBox.dataset.tooltip=shown===full?'':full;nameBox.setAttribute('aria-label',full);
  if(!nameBox.dataset.tooltip)delete nameBox.dataset.tooltip;
}
showCanvasName();new ResizeObserver(showCanvasName).observe(nameBox);
onBoards(()=>{showCanvasName();boardsUi.sync();});
async function exportCanvas(){
  const status=$('#canvas-status');
  try{
    const file=await callServer('GET',`${canvasUrl(canvasId)}/export`);
    const url=URL.createObjectURL(new Blob([JSON.stringify(file,null,2)+'\n'],{type:'application/json'}));
    const link=Object.assign(document.createElement('a'),{href:url,download:canvasFileName(file.name??canvasId)});
    document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
    status.textContent='Downloaded the canvas file.';
  }catch(error){status.textContent=error.message;}
}
$('#export-canvas').onclick=exportCanvas;
if(!serverConnected)$('#export-canvas').disabled=true;
// Cmd+S (Ctrl+S on Windows) has nothing to save, since boards keep themselves; the browser's own "save page" does not open.
function requestSave(){if(!document.querySelector('dialog[open]'))$('#canvas-status').textContent=serverConnected?'Boards save themselves, so there is nothing to save.':'Changes are kept in this browser only, since there is no dev server.';}
window.addEventListener('keydown',event=>{
  if(!((event.metaKey||event.ctrlKey)&&!event.altKey&&!event.shiftKey&&event.key.toLowerCase()==='s'))return;
  event.preventDefault();
  if(!event.repeat)requestSave();
});
$('#fit').onclick=()=>fitEntries(fitAll());
$('#fit-screen').onclick=()=>fitEntries(fitSelected(),{fullViewport:true});
$('#zoom-reset').onclick=()=>zoomAt(1,innerWidth/2,innerHeight/2,true);
function zoomStep(scale){return scale>.5?.2:scale>.2?.1:.02;}
function stepZoom(direction){
  const scale=cameraMotion?.kind==='zoom'?cameraMotion.to.scale:camera.scale;
  zoomAt(Math.round((scale+direction*zoomStep(scale))*1e10)/1e10,innerWidth/2,innerHeight/2,true);
}
$('#zoom-out').onclick=()=>stepZoom(-1);
$('#zoom-in').onclick=()=>stepZoom(1);
function commitZoom() {
  const text = $('#zoom').value.trim().replace(/%$/, '').trim();
  const percentage = text === '' ? NaN : Number(text);
  if (Number.isFinite(percentage)) zoomAt(percentage/100,innerWidth/2,innerHeight/2);
  $('#zoom').value=`${Math.round(camera.scale*100)}%`;
}
$('#zoom').addEventListener('change',commitZoom);
$('#zoom').addEventListener('keydown',event=>{
  if(event.key==='Enter'){event.preventDefault();commitZoom();$('#zoom').blur();}
  if(event.key==='Escape'){$('#zoom').value=`${Math.round(camera.scale*100)}%`;$('#zoom').blur();}
});
let themeTimer;
const themeKey=`${storageKey}:theme`;
// The menu row names what it will switch to, and its icon is that: a moon for "Dark mode", a sun for "Light mode" (ui.css turns one into the other).
function setThemeLabel(dark){$('#theme-label').textContent=dark?'Light mode':'Dark mode';$('#theme .ui-icon').dataset.mode=dark?'sun':'moon';}
// index.html reads `canvas:theme` in <head> so a saved dark mode paints dark from the first frame.
try{const saved=localStorage.getItem(themeKey);if(saved)localStorage.setItem('canvas:theme',saved);if(saved==='dark'){document.documentElement.setAttribute('data-dark','');setThemeLabel(true);}}catch{}
$('#theme').onclick=()=>{
  // The theme fades through the root tokens; controls must not add their own transitions on top.
  const root=document.documentElement;root.setAttribute('data-theming','');
  clearTimeout(themeTimer);themeTimer=setTimeout(()=>root.removeAttribute('data-theming'),300);
  const dark=document.documentElement.toggleAttribute('data-dark');
  setThemeLabel(dark);
  // Component frames and their dials follow the canvas theme; a frame's own toggle can still flip it after.
  for(const entry of entries)if(entry.dials){entry.dark=dark;entry.theme.setAttribute('aria-pressed',String(dark));applyScreenTheme(entry);}
  try{localStorage.setItem(themeKey,dark?'dark':'light');localStorage.setItem('canvas:theme',dark?'dark':'light');}catch{}
};
// The toolbar docks in one of six places; what opens beside it follows (toolbar-dock.js).
createToolbarDock({onChange:schedule});
const moreMenu=$('#layers-menu'),moreButton=$('#layers-more');
moreMenu.addEventListener('beforetoggle',event=>{
  if(event.newState!=='open')return;
  closeContext();stop();clearContact();
  const anchor=moreButton.getBoundingClientRect();
  const gap=parseFloat(getComputedStyle(moreMenu).getPropertyValue('--canvas-toolbar-menu-offset')),inset=parseFloat(getComputedStyle(moreMenu).getPropertyValue('--canvas-panel-inset')),width=parseFloat(getComputedStyle(moreMenu).getPropertyValue('--canvas-preview-menu'));
  // The gap is measured from the bottom of the Layers title bar, not the button.
  moreMenu.style.top=`${$('#layers .ui-header').getBoundingClientRect().bottom+gap}px`;
  moreMenu.style.left=`${Math.max(inset,Math.min(anchor.left+(anchor.width-width)/2,innerWidth-width-inset))}px`;
});
moreMenu.addEventListener('toggle',event=>{if(event.newState==='open')moreMenu.focus({preventScroll:true});moreButton.setAttribute('aria-expanded',String(event.newState==='open'));});
moreMenu.addEventListener('click',event=>{if(event.target.closest('#export-canvas,#home-menu-open,#shortcuts-open,#settings-open,#tips-open,#changelog-open,#install-open'))moreMenu.hidePopover();});
menuKeys(moreMenu);
// The zoom menu opens upward from the zoom toolbar's first button, in the bottom right corner and closes after a choice.
const zoomMenu=$('#zoom-menu'),zoomMore=$('#zoom-more');
zoomMenu.addEventListener('beforetoggle',event=>{
  if(event.newState!=='open')return;
  closeContext();stop();clearContact();
  const bar=$('#zoom-tools').getBoundingClientRect(),gap=parseFloat(getComputedStyle(zoomMenu).getPropertyValue('--canvas-menu-offset'));
  zoomMenu.style.top='auto';zoomMenu.style.bottom=`${innerHeight-bar.top+gap}px`;zoomMenu.style.right='auto';zoomMenu.style.left=`${bar.left}px`;
});
zoomMenu.addEventListener('toggle',event=>{if(event.newState==='open'){const inset=parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--canvas-panel-inset'))||0;zoomMenu.style.left=`${Math.max(inset,Math.min(parseFloat(zoomMenu.style.left),innerWidth-zoomMenu.offsetWidth-inset))}px`;}if(event.newState==='open')zoomMenu.focus({preventScroll:true});zoomMore.setAttribute('aria-expanded',String(event.newState==='open'));});
zoomMenu.addEventListener('click',event=>{if(event.target.closest('.ui-menu-item'))zoomMenu.hidePopover();});
menuKeys(zoomMenu);
// ---- Version and updates ----------------------------------------------------
// The version row in the More menu. A canvas on the developer's machine asks npm
// for the newest version now, again when the tab is shown, and every half hour,
// so an update that lands while the canvas stays open still shows up.
const updateDialog=$('#update'),updateBody=updateDialog.querySelector('.update-body'),updateButton=$('#update-open');
const canCheckUpdates=isLocalHost(location.hostname);
let latestVersion=null,updateChecking=null,lastCheck=0;
const updateAvailable=()=>latestVersion!==null && compareVersions(latestVersion,version)>0;
$('#version-label').textContent=`v${version}`;
function showUpdateState(){
  const available=updateAvailable();
  moreButton.querySelector('.ui-badge').hidden=!available;
  updateButton.textContent=available?'Update':'Check for update';
  updateButton.dataset.variant=available?'accent':'secondary';
}
function checkForUpdate(){
  updateChecking??=fetchLatestVersion().then(found=>{latestVersion=found;lastCheck=Date.now();}).finally(()=>{updateChecking=null;showUpdateState();});
  return updateChecking;
}
function renderUpdateDialog(failed=false){
  if(failed)return renderUpdateMessage(updateBody,{title:'Could not check for updates',text:'Check your internet connection and try again.',action:{label:'Try again',run:()=>runUpdateCheck()}});
  if(updateAvailable())return renderUpdate(updateBody,{current:version,latest:latestVersion});
  renderUpdateMessage(updateBody,{title:'No updates available',text:`You have the latest version, v${version}.`});
}
async function runUpdateCheck(){
  renderUpdateMessage(updateBody,{title:'Checking for updates…',text:'This takes a moment.'});
  try{await checkForUpdate();renderUpdateDialog();}catch{renderUpdateDialog(true);}
}
updateButton.onclick=()=>{
  moreMenu.hidePopover();
  openGuide(updateDialog);
  if(updateAvailable())renderUpdateDialog();else runUpdateCheck();
};
showUpdateState();
if(canCheckUpdates){
  const quietCheck=()=>{if(Date.now()-lastCheck>10*60*1000)checkForUpdate().catch(()=>{});};
  quietCheck();
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)quietCheck();});
  setInterval(quietCheck,30*60*1000);
}
window.addEventListener('resize',()=>{cameraMotion=null;cachedWorkArea=null;schedule();});
document.addEventListener('visibilitychange',()=>{release();entries.forEach(notify);});
const preview=createFullscreen({
  onEnter(entry){cameraMotion=null;stop();clearContact();delete document.body.dataset.space;select(entry);if(!entry.iframe)mount(entry);entry.dialFloat?.setActive(true);schedule();},
  onExit(entry){entry.dialFloat?.setActive(false);cachedWorkArea=null;schedule();},
});
textTool=createTexts({snapView,viewport,world,camera,edgePan,extent,saved:saved.texts,screenSelectionCount:()=>selectedEntries.size,rank:id=>paintRank(`text:${id}`)??1,checkpoint:()=>history.checkpoint(),commit:commitEdit,clearScreens:()=>select(null),schedule,stopCanvas:()=>{cameraMotion=null;stop();},setTool:value=>arrowTool.setTool(value),companions:()=>[...selectedEntries].map(entry=>entry.model),duplicateCompanions:duplicateScreensInPlace,discardCompanions:discardScreens,snapTargets:()=>{const carried=sectionTool?.carriedKeys()??new Set();return[...entries.filter(entry=>!carried.has(`screen:${entry.model.id}`)).map(entry=>entry.model),...textTool.objects().filter(o=>!carried.has(`text:${o.id}`)),...(sectionTool?.headedStill()??[])];},drawGuides,carry:(dx,dy)=>{arrowTool?.carry(dx,dy);sectionTool?.carry(dx,dy);},placed:keys=>sectionTool?.adopt(keys),centerSnap:(snap,box,tolerance)=>sectionTool?.centerSnap(snap,box,tolerance)});
arrowTool=createArrows({snapView,viewport,world,camera,edgePan,screens:()=>entries.map(entry=>entry.model),movingIds:()=>[...[...selectedEntries].map(entry=>entry.model.id),...(textTool?.selectedIds??[]),...(sectionTool?.selectedIds??[])],drawGuides,moveWithScreens:event=>start('move',event),screenSelectionCount:()=>selectedEntries.size,// Arrows, then decisions, are drawn over every frame, text and section, even one being
  // reordered (--canvas-smart-drag-layer is 1000).
  rank:id=>objectRanks.has(`arrow:${id}`)?ARROW_LAYER+objectRanks.get(`arrow:${id}`):ARROW_LAYER+objectRanks.size+1,objects:()=>[...entries.map(entry=>withHeader(entry.model)),...textTool.objects(),...(sectionTool?.headed()??[])],saved:saved.arrows,savedDecisions:saved.decisions,checkpoint:()=>history.checkpoint(),commit:commitEdit,clearScreens:()=>select(null),schedule,stopCanvas:()=>{cameraMotion=null;stop();}});
measure=createMeasure({viewport,camera,shapes:()=>arrowTool?.measurable()??[],
  objects:()=>[...entries.map(({model:m})=>({key:`screen:${m.id}`,x:m.x,y:m.y,width:m.width,height:m.height})),...textTool.objects().map(t=>({key:`text:${t.id}`,x:t.x,y:t.y,width:t.width,height:t.height})),...(sectionTool?.headed()??[]).map(s=>({key:s.key,x:s.x,y:s.y+s.lift,width:s.width,height:s.height-s.lift}))],
  selection:()=>[...[...selectedEntries].map(entry=>`screen:${entry.model.id}`),...(textTool?.selectedIds??[]).map(id=>`text:${id}`),...(sectionTool?.selectedIds??[]).map(id=>`section:${id}`)]});
enableScrub();
sectionTool=createSections({snapView,viewport,world,camera,edgePan,extent,saved:saved.sections,savedParents:saved.sectionParents,
  keys:()=>[...entries.map(entry=>`screen:${entry.model.id}`),...textTool.ids.map(id=>`text:${id}`)],
  targets:()=>[...entries.map(({model:m})=>({key:`screen:${m.id}`,x:m.x,y:m.y,width:m.width,height:m.height})),...textTool.objects().map(t=>({key:`text:${t.id}`,...t}))],
  objectOf:key=>key.startsWith('text:')?textTool.model(key.slice(5)):entries.find(entry=>`screen:${entry.model.id}`===key)?.model,
  gather:box=>arrowTool.gather(box),checkpoint:()=>history.checkpoint(),commit:commitEdit,schedule,stopCanvas:()=>{cameraMotion=null;stop();},
  clearOthers:()=>{selectedEntries.clear();arrowTool?.clearSelection();textTool?.clearSelection();updateSelection(true);},
  rank:key=>paintRank(key)??1,drawGuides,setTool:value=>arrowTool.setTool(value),moveWithOthers:event=>start('move',event),
  selectedKeys:()=>[...[...selectedEntries].map(entry=>`screen:${entry.model.id}`),...textTool.selectedIds.map(id=>`text:${id}`)],
  restoreDocument:snapshot=>{restoreDocument(snapshot);},headerHeight:()=>HEADER_HEIGHT*headerUnit(),
  // Option/Alt+drag of a section: copies of its frames, texts, arrows and decisions, in place.
  copyObjects(keys,boxes){
    const map=new Map(),ids=new Map();
    const screens=keys.filter(key=>key.startsWith('screen:')).map(key=>entries.find(entry=>`screen:${entry.model.id}`===key)).filter(Boolean);
    if(sourceCount()+screens.length<=200)for(const entry of screens){const copy=duplicate(entry,0,0,true);if(copy){map.set(`screen:${entry.model.id}`,`screen:${copy.model.id}`);ids.set(entry.model.id,copy.model.id);}}
    for(const [from,to] of textTool.copyInPlace(keys.filter(key=>key.startsWith('text:')).map(key=>key.slice(5)))){map.set(`text:${from}`,`text:${to}`);ids.set(from,to);}
    arrowTool.copyInside(boxes,ids);
    return map;
  },
  // Each copy goes right below its original in Layers, so the copies keep their order and
  // what moved on (the originals) stays on top.
  placeCopies(map){
    syncObjectOrder();const copies=new Set(map.values());
    objectOrder=objectOrder.filter(key=>!copies.has(key)).flatMap(key=>map.has(key)?[map.get(key),key]:[key]);
  },
  onChange:()=>{syncObjectOrder();syncLayers(true);}});
syncObjectOrder();
updateSelection();
updateHistory();
// Migrate any fractional geometry from older saved boards on first load.
persist();
// The toolbars are plain markup that this module resizes (Fit all appears or goes,
// the Layers drawer fills with rows). Keep them invisible until that is done, so a
// reload never paints the markup's first guess and then jumps to the real state.
requestAnimationFrame(()=>requestAnimationFrame(()=>{
  // A board without a camera (one kept in the project) opens with everything in view.
  try{if(sessionStorage.getItem(fitAfterLoadKey)){sessionStorage.removeItem(fitAfterLoadKey);fitEntries(fitAll(),{animated:false});}}catch{}
  // A browser with no view of its own yet, or one that has just taken a changed canvas file, shows a canvas whose things are
  // all out of sight (an agent put them in the middle of an empty canvas) with them in view, not an empty frame.
  if(!saved.camera||updatedFromFile)try{
    const seen=fitAll().some(({model:m})=>{const x=camera.x+m.x*camera.scale,y=camera.y+m.y*camera.scale;return x<innerWidth&&y<innerHeight&&x+m.width*camera.scale>0&&y+m.height*camera.scale>0;});
    if(!seen)fitEntries(fitAll(),{animated:false});
  }catch(error){document.title='ERR '+error.message;}
  document.body.setAttribute('data-ready','');
}));

// Scrolling over a number field nudges it by 5; up raises it, down lowers it.
// Trackpads send many small deltas, so they add up to one step per 50 units.
{
  let carry=0;
  document.addEventListener('wheel',event=>{
    const input=event.target instanceof Element?event.target.closest('input[type="number"]'):null;
    if(!input||input.disabled||input.readOnly||event.ctrlKey)return;
    event.preventDefault();
    carry+=event.deltaMode===0?event.deltaY:event.deltaY*50;
    const steps=Math.trunc(carry/50);
    if(!steps)return;
    carry-=steps*50;
    const min=input.min===''?-Infinity:Number(input.min),max=input.max===''?Infinity:Number(input.max);
    const current=Number.isFinite(input.valueAsNumber)?input.valueAsNumber:(Number.isFinite(min)?min:0);
    const next=Math.min(max,Math.max(min,current-steps*5));
    if(next===current)return;
    input.value=String(next);
    input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));
  },{passive:false});
}
