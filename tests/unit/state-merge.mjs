import assert from "node:assert/strict";
import { mergeStates } from "../../client/state-merge.js";

const base = { version: 1, order: ["a", "b"], texts: [{ id: "t1", x: 0, html: "Hi" }], screens: { a: { x: 0, y: 0 }, b: { x: 100, y: 0 } }, arrows: [] };
const clone = value => JSON.parse(JSON.stringify(value));

// One side changed: the other side's work is kept as it is.
const mine = clone(base); mine.screens.a.x = 50;
assert.deepEqual(mergeStates(base, mine, clone(base)), mine, "only this tab changed");
assert.deepEqual(mergeStates(base, clone(base), mine), mine, "only the file changed");

// Different things changed on each side: both stay.
const theirs = clone(base); theirs.screens.b.y = 70; theirs.texts[0].html = "Hello";
const merged = mergeStates(base, mine, theirs);
assert.deepEqual(merged.screens, { a: { x: 50, y: 0 }, b: { x: 100, y: 70 } }, "different frames, each side's move kept");
assert.equal(merged.texts[0].html, "Hello", "the file's text edit kept");

// The same value changed on both sides: this tab wins.
const clash = clone(base); clash.screens.a.x = 999;
assert.equal(mergeStates(base, mine, clash).screens.a.x, 50, "the person at the keyboard wins a clash");

// Things added on both sides all stay, once.
const addedHere = clone(base); addedHere.order.push("c"); addedHere.texts.push({ id: "t2", x: 1, html: "Mine" }); addedHere.screens.c = { x: 5, y: 5 };
const addedThere = clone(base); addedThere.order.push("d"); addedThere.texts.push({ id: "t3", x: 2, html: "Theirs" }); addedThere.screens.d = { x: 6, y: 6 };
const both = mergeStates(base, addedHere, addedThere);
assert.deepEqual(both.order, ["a", "b", "c", "d"]);
assert.deepEqual(both.texts.map(text => text.id), ["t1", "t2", "t3"]);
assert.deepEqual(Object.keys(both.screens).sort(), ["a", "b", "c", "d"]);

// A deletion on one side holds, unless the other side changed that very thing.
const removedThere = clone(base); removedThere.texts = []; removedThere.order = ["a"]; delete removedThere.screens.b;
const editedHere = clone(base); editedHere.screens.a.x = 7;
const afterDelete = mergeStates(base, editedHere, removedThere);
assert.deepEqual(afterDelete.order, ["a"], "the frame the file removed is gone from the order");
assert.deepEqual(afterDelete.texts, [], "the text the file removed is gone");
assert.equal(afterDelete.screens.b, undefined);
assert.equal(afterDelete.screens.a.x, 7, "and this tab's own edit stays");
const editedText = clone(base); editedText.texts[0].html = "Changed here";
assert.equal(mergeStates(base, editedText, removedThere).texts[0].html, "Changed here", "a text changed here is kept even if the file removed it");

// Never the inputs themselves changed.
assert.deepEqual(base, { version: 1, order: ["a", "b"], texts: [{ id: "t1", x: 0, html: "Hi" }], screens: { a: { x: 0, y: 0 }, b: { x: 100, y: 0 } }, arrows: [] });
// No base to compare with: this tab's state, unless it is the file's own.
assert.deepEqual(mergeStates(undefined, { a: 1 }, { a: 1 }), { a: 1 });
console.log("state merge: one-sided, both-sided, clashes, additions and deletions");
