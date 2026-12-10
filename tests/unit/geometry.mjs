import assert from 'node:assert/strict';
import { bounds, intersects, snapRect, duplicateOffset, placedPagePositions, frameSize } from '../../client/geometry.js';
assert.equal(intersects({x:0,y:0,width:20,height:20},{x:19,y:19,width:50,height:50}),true,'Partial intersection selects');
assert.equal(intersects({x:0,y:0,width:20,height:20},{x:20,y:0,width:50,height:50}),false,'Touching an edge without area does not select');
assert.deepEqual(bounds([{x:10,y:20,width:50,height:30},{x:80,y:90,width:10,height:20}]),{x:10,y:20,width:80,height:90});
assert.equal(intersects({x:10,y:10,width:0,height:20},{x:0,y:0,width:50,height:50}),false,'A line is not positive-area selection');
const rect = (x,y=0,width=100,height=100)=>({x,y,width,height});
assert.equal(snapRect(rect(203,3),[rect(0)],6).y,0,'Top alignment');
assert.equal(snapRect(rect(203,7),[rect(0)],6).y,7,'No attraction outside screen-space tolerance');
assert.equal(snapRect(rect(203,49,100,50),[rect(0)],6).y,50,'Center/end anchors');
const gap = snapRect(rect(357),[rect(0),rect(180)],6);
assert.equal(gap.x,360,'Repeat an existing 80px gap');
assert.ok(gap.guides.some(guide=>guide.kind==='gap'&&guide.gap===80));
assert.ok(gap.guides.some(guide=>guide.reference&&guide.from===100&&guide.to===180&&guide.gap===80),'Draw the source gap as well');
const between=snapRect(rect(182),[rect(0),rect(360)],6).guides.filter(g=>g.kind==='gap');
assert.equal(between.length,2,'Insertion draws both equal gaps, not one line across the moving frame');
assert.ok(between.every(g=>Math.abs(g.to-g.from-80)<.01));
assert.equal(snapRect(rect(182),[rect(0),rect(360)],6).x,180,'Equal gaps when inserting between frames');
const vertical=snapRect(rect(0,357),[rect(0,0),rect(0,180)],6);
assert.equal(vertical.y,360,'Vertical spacing');
assert.equal(snapRect(rect(0,357),[rect(500,0),rect(500,180)],6).y,357,'Do not borrow gaps from unrelated columns');
// A header strip (`lift`) on top of a rectangle: edges still come from the whole rectangle, a gap from the bottom of the header.
{
  const above = { x: 0, y: 0, width: 100, height: 100 };
  const below = { x: 0, y: 500, width: 100, height: 100, lift: 32 };         // header from 500, body from 532
  const column = { x: 0, y: 700, width: 100, height: 100 };
  // The gap between `above` and `below`'s body is 432; a thing placed under `below` is offered that same gap, from the bottom.
  const moving = { x: 0, y: 1000, width: 100, height: 100, lift: 32 };
  const gapSnap = snapRect({ ...moving, y: 1000 }, [above, below], 6);
  assert.equal(gapSnap.y, 600 + 432 - 32, 'the gap under a section is counted from the bottom of its header');
  assert.equal(snapRect({ x: 0, y: 1030, width: 100, height: 100 }, [above, below], 6).y, 600 + 432, 'a frame under a section: the gap above the section counted from its header bottom');
  assert.equal(snapRect({ x: 0, y: 1000, width: 100, height: 100 }, [above, { ...below, lift: 0 }], 6).y, 600 + 400, 'with no header it is the whole rectangle (a frame)');
  assert.equal(snapRect({ x: 0, y: 3, width: 100, height: 100, lift: 32 }, [above], 6).y, 0, 'the top edge of the whole rectangle still aligns');
  void column;
}
console.log('PASS partial intersection, group bounds, alignment anchors, tolerance, horizontal/vertical equal gaps');

const wideRow=Array.from({length:5},(_,i)=>rect(160+i*3920,160,3840,900));
assert.deepEqual(duplicateOffset(wideRow[0],wideRow.slice(0,1),20000),{x:3920,y:0},'Append right while the row has room');
assert.deepEqual(duplicateOffset(wideRow.at(-1),wideRow,20000),{x:-15680,y:980},'Wrap a full row downward without overlap');
assert.deepEqual(duplicateOffset(rect(160,19000,3840,900),[rect(160,19000,3840,900)],20000),{x:3920,y:0},'Appending at the bottom is allowed while there is horizontal room');
const bottomRow=wideRow.map(r=>({...r,y:19000}));
assert.deepEqual(duplicateOffset(bottomRow.at(-1),bottomRow,20000),{x:-15680,y:-19000},'Search earlier free rows when the bottom is full');
assert.equal(duplicateOffset(rect(0,0,20000,20000),[rect(0,0,20000,20000)],20000),null,'A genuinely full workspace cannot duplicate');
const group=bounds([rect(160,160,1800,900),rect(2040,160,1800,900)]);
const groupOffset=duplicateOffset(group,[group,{...group,x:16240}],20000);
assert.ok(groupOffset && group.x+groupOffset.x+group.width<=20000 && group.y+groupOffset.y+group.height<=20000,'Group bounds fit as one translated rectangle');
console.log('PASS duplicate row wrapping, bounds, earlier free rows, full workspace, group placement');

assert.deepEqual(placedPagePositions([rect(0,0,1440,900)],{x:500,y:300},20000),[{x:500,y:300}],'A single page lands with its top left at the point');
assert.deepEqual(placedPagePositions([rect(0,0,200,150),rect(0,0,400,100)],{x:500,y:300},20000),[{x:500,y:300},{x:800,y:300}],'A batch runs right from the point with 100px gaps');
assert.deepEqual(placedPagePositions([rect(0,0,200,150),rect(0,0,400,100)],{x:19900,y:-50},20000),[{x:19300,y:0},{x:19600,y:0}],'A row past the edge moves back inside as a whole');
assert.equal(placedPagePositions([rect(0,0,15000,100),rect(0,0,15000,100)],{x:0,y:0},20000),null,'A row wider than the workspace is refused');
console.log('PASS Add pages placement at a point, batch row, edge clamp, refusal');

const presets = { laptop: { width: 1440, height: 900, device: 'laptop' }, phone: { width: 390, height: 844, device: 'phone' } };
assert.deepEqual(frameSize({ width: 1200, height: 800 }, 'laptop', null, presets), { width: 1440, height: 900 }, 'A preset sets the size, not the page');
assert.deepEqual(frameSize({ width: 1200, height: 800 }, 'custom', null, presets), { width: 1200, height: 800 }, 'A custom frame keeps its own size');
assert.deepEqual(frameSize({ width: 1200, height: 800 }, 'custom', { width: 9999, height: 10 }, presets), { width: 3840, height: 160 }, 'A saved custom size stays between 160 and 3840');
assert.deepEqual(frameSize({}, 'phone', { width: 844, height: 390 }, presets), { width: 844, height: 390 }, 'A rotated phone stays rotated');
// A batch of pages whose own sizes differ from their presets must be laid out with the preset sizes, or the frames overlap.
const pages = [{ width: 1200, height: 800, preset: 'laptop' }, { width: 1200, height: 1000, preset: 'laptop' }].map(page => ({ ...page, ...frameSize(page, page.preset, null, presets) }));
const row = placedPagePositions(pages, { x: 0, y: 0 }, 20000);
assert.equal(row[1].x, row[0].x + 1440 + 100, 'The second frame starts after the real width of the first and the gap');
console.log('PASS frame size from preset, custom clamp, rotation, row laid out by real sizes');

// Alignment only to what is on screen: an object outside the view never pulls an edge, one that barely shows does.
{
  const moving = { x: 103, y: 500, width: 100, height: 100 }, view = { x: 0, y: 0, width: 1000, height: 800 };
  const far = { x: 100, y: 5000, width: 100, height: 100 }, edge = { x: 100, y: 795, width: 100, height: 100 };
  assert.equal(snapRect(moving, [far], 6).x, 100, 'without a view everything counts');
  assert.equal(snapRect(moving, [far], 6, { view }).x, 103, 'an object off screen is not aligned to');
  assert.equal(snapRect(moving, [edge], 6, { view }).x, 100, 'a sliver on screen is enough');
}
console.log('PASS alignment snaps only to objects on screen');

// An equal gap is never taken from objects off screen either.
{
  const view = { x: 0, y: 1000, width: 2000, height: 800 };
  const a = { x: 0, y: 0, width: 100, height: 100 }, b = { x: 0, y: 300, width: 100, height: 100 }; // gap 200, both above the view
  const c = { x: 0, y: 1100, width: 100, height: 100 }; // on screen
  const moving = { x: 0, y: 1395, width: 100, height: 100 }; // 195 below c: a 200 gap would pull it to 1400
  assert.equal(snapRect(moving, [a, b, c], 6).y, 1400, 'without a view the gap above counts');
  assert.equal(snapRect(moving, [a, b, c], 6, { view }).y, 1395, 'a gap between objects off screen does not pull');
}
console.log('PASS equal gaps only from objects on screen');
