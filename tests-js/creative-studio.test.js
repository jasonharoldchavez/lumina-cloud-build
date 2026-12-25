const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const html = fs.readFileSync(path.join(__dirname, "../www/creative-studio.html"), "utf8");
test("Creative Studio exposes all five requested visual workspaces", () => {
  for (const id of ["view-art","view-room","view-blueprint","view-mirror","view-pattern"]) assert.match(html, new RegExp('id="' + id + '"'));
});
test("Creative Studio has live canvas previews and export actions", () => {
  for (const id of ["artCanvas","roomCanvas","blueCanvas","mirrorCanvas","patternCanvas"]) assert.match(html, new RegExp('id="' + id + '"'));
  for (const id of ["artPng","artSvg","roomExport","blueExport","mirrorExport","patternExport"]) assert.match(html, new RegExp('id="' + id + '"'));
});
test("Mirror uses a user-selected local image and blocks network connections", () => {
  assert.match(html, /type="file" accept="image\/\*"/);
  assert.match(html, /connect-src 'none'/);
  assert.match(html, /not uploaded or stored by this studio/);
});
test("Room planner and blueprint identify their non-construction scope", () => {
  assert.match(html, /not a construction drawing/);
  assert.match(html, /verified measurements before using any plan for construction/);
});
test("Creative Studio contains no external script or stylesheet dependency", () => {
  assert.doesNotMatch(html, /<script[^>]+src=/i);
  assert.doesNotMatch(html, /<link[^>]+stylesheet/i);
});