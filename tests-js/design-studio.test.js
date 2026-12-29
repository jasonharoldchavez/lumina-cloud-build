const test = require("node:test");
const assert = require("node:assert/strict");
const { snap, makeObject, validateProject, makeProject, toSvg } = require("../www/js/design-studio.js");

test("grid snapping is optional and deterministic", () => {
  assert.equal(snap(26, 10, true), 30);
  assert.equal(snap(26, 10, false), 26);
});

test("supported shapes create bounded project objects", () => {
  for (const type of ["rect", "circle", "diamond", "text", "room", "line"]) {
    const object = makeObject(type, 20, 40, "#7de0c3", "#20354c", "id-" + type);
    assert.equal(object.type, type);
    assert.equal(object.x, 20);
    assert.equal(object.y, 40);
  }
  assert.throws(() => makeObject("unknown", 0, 0, "#fff", "#000"));
});

test("project validation rejects malformed geometry and duplicate identifiers", () => {
  const good = makeProject("Floor plan", [makeObject("room", 10, 10, "#7de0c3", "#20354c", "room-1")]);
  assert.equal(validateProject(good), true);
  assert.throws(() => validateProject({ objects: [{ ...good.objects[0], width: Infinity }] }));
  assert.throws(() => validateProject({ objects: [good.objects[0], { ...good.objects[0] }] }));
  assert.throws(() => validateProject({ objects: Array(501).fill(good.objects[0]) }));
});

test("SVG export includes escaped labels and the selected geometry", () => {
  const project = makeProject("Plan", [makeObject("room", 10, 20, "#7de0c3", "#20354c", "room-1")]);
  project.objects[0].label = "<Kitchen & dining>";
  const svg = toSvg(project);
  assert.match(svg, /<svg xmlns=/);
  assert.match(svg, /&lt;Kitchen &amp; dining&gt;/);
  assert.match(svg, /width="300"/);
});
test("project validation rejects out-of-canvas coordinates and invalid colors", () => {
  const base = makeProject("Plan", [makeObject("room", 10, 10, "#7de0c3", "#20354c", "room-1")]);
  assert.throws(() => validateProject({ ...base, objects: [{ ...base.objects[0], x: 900 }] }));
  assert.throws(() => validateProject({ ...base, objects: [{ ...base.objects[0], fill: "url(javascript:alert(1))" }] }));
  assert.throws(() => validateProject({ ...base, name: "x".repeat(81) }));
  assert.throws(() => validateProject({ ...base, notes: "x".repeat(3001) }));
});

test("SVG export handles an empty project", () => {
  const svg = toSvg(makeProject("Empty"));
  assert.match(svg, /<svg xmlns=/);
  assert.doesNotMatch(svg, /<rect x=/);
});
test("SVG export preserves ellipse proportions and connector arrowheads", () => {
  const ellipse = makeObject("circle", 30, 40, "#7de0c3", "#20354c", "ellipse-1");
  const line = makeObject("line", 50, 60, "#7de0c3", "#20354c", "line-1");
  const svg = toSvg(makeProject("Vectors", [ellipse, line]));
  assert.match(svg, /<ellipse cx="90" cy="85" rx="60" ry="45"/);
  assert.match(svg, /marker-end="url\(#design-arrowhead\)"/);
  assert.match(svg, /id="design-arrowhead"/);
});
