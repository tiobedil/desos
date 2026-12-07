// Layer order is bottom-to-top; the drawer displays that order in reverse.
export function layerShortcut(event){
  if(!event.metaKey || event.altKey)return null;
  const left=event.code==='BracketLeft' || ['[','{'].includes(event.key);
  const right=event.code==='BracketRight' || [']','}'].includes(event.key);
  return left?(event.shiftKey?'bottom':'below'):right?(event.shiftKey?'top':'above'):null;
}
export function reorderLayers(items,ids,action){
  const chosen=new Set(ids),result=[...items];
  if(action==='top')return [...items.filter(i=>!chosen.has(i)),...items.filter(i=>chosen.has(i))];
  if(action==='bottom')return [...items.filter(i=>chosen.has(i)),...items.filter(i=>!chosen.has(i))];
  if(action==='above')for(let i=result.length-2;i>=0;i--)if(chosen.has(result[i])&&!chosen.has(result[i+1]))[result[i],result[i+1]]=[result[i+1],result[i]];
  if(action==='below')for(let i=1;i<result.length;i++)if(chosen.has(result[i])&&!chosen.has(result[i-1]))[result[i],result[i-1]]=[result[i-1],result[i]];
  return result;
}
// Cmd+[ and Cmd+] only ever reorder layers at the same level: the screens, texts and sections that sit side by side in
// the same section (or all at the top), as the Layers panel shows them. A layer at another level is never passed, so
// nothing changes order out of sight. `levelOf(key)` names a layer's level; each level is reordered on its own and
// keeps the places it already had in the flat list.
export function reorderLevels(items,ids,action,levelOf){
  const levels=new Map();
  for(const key of items){const level=levelOf(key);if(!levels.has(level))levels.set(level,[]);levels.get(level).push(key);}
  const result=[...items];
  for(const [level,keys] of levels){
    if(!keys.some(key=>ids.includes(key)))continue;
    const next=reorderLayers(keys,ids,action);let at=0;
    for(let i=0;i<result.length;i++)if(levelOf(result[i])===level)result[i]=next[at++];
  }
  return result;
}
export function dropLayers(items,ids,target,before){
  const chosen=new Set(ids);if(chosen.has(target) || !items.includes(target))return [...items];
  const rest=items.filter(i=>!chosen.has(i)),index=rest.indexOf(target)+(before?1:0);
  rest.splice(index,0,...items.filter(i=>chosen.has(i)));return rest;
}
