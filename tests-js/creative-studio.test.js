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

test("Engineering workspace provides measured drafting tools and exports", () => {
  for (const id of ["view-engineering","engCanvas","engUnits","engGrid","engZoom","engSnap","engTools","engUndo","engRedo","engPng","engSvg","engJson"]) {
    assert.match(html, new RegExp('id="' + id + '"'));
  }
  for (const tool of ["line","arrow","rect","circle","hex","dimension","text"]) {
    assert.match(html, new RegExp('data-eng-tool="' + tool + '"'));
  }
  assert.match(html, /living-atlas-engineering-project/);
  assert.match(html, /localStorage\\.setItem/);
  assert.match(html, /not certified CAD/);
});

test("Engineering project import is bounded and validates geometry", () => {
  assert.match(html, /data\\.objects\\.length>2000/);
  assert.match(html, /engValidateProject/);
  assert.match(html, /Math\\.abs\\(o\\[k\\]\\)<=1000000/);
  assert.match(html, /accept="application\\/json,\\.json"/);
});

test("Inline JavaScript parses without external script dependencies", () => {
  const vm = require("node:vm");
  const scripts = [...html.matchAll(/<script>([\\s\\S]*?)<\\/script>/gi)].map(m => m[1]);
  assert.ok(scripts.length > 0);
  for (const source of scripts) assert.doesNotThrow(() => new vm.Script(source));
});
