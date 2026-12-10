// Click selection for the Layers drawer. The caller owns the selection state; this helper owns the
// anchor: a plain click selects one row, Shift+click takes the range from the anchor, and
// Cmd/Ctrl+click adds or removes one row. There is no drag to select: a press and drag on a row
// moves it (see layers.js).
export function createRangeSelection({items,selected,onChange,toggleClick=false,shiftRange=true,toggleModifiers=false,root=null,startTarget=null}) {
  let anchor=null;
  function range(first,last){const ids=items(),a=ids.indexOf(first),b=ids.indexOf(last);return a<0||b<0?[]:ids.slice(Math.min(a,b),Math.max(a,b)+1);}
  function select(id,event){
    if(event.shiftKey&&shiftRange&&anchor){
      onChange([...new Set([...selected(),...range(anchor,id)])]);
    }else{
      anchor=id;
      const toggling=toggleClick||(toggleModifiers&&(event.metaKey||event.ctrlKey))||(!shiftRange&&event.shiftKey);
      const next=new Set(toggling?selected():[]);
      if(toggling&&next.has(id))next.delete(id);else next.add(id);
      onChange([...next]);
    }
  }
  // Enter and Space on a focused row arrive as a click with no pointer (detail 0).
  root?.addEventListener('click',event=>{
    const row=event.target.closest('[data-range-id]');if(!row || event.detail!==0 || row.querySelector('[contenteditable]') || (startTarget&&!event.target.closest(startTarget)))return;
    select(row.dataset.rangeId,event);
  });
  return {select,reset(){anchor=null;}};
}
