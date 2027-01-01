const test = require("node:test");
const assert = require("node:assert/strict");
const {
  MAX_OBJECTS,
  MAX_HISTORY,
  MAX_SAVED_PROJECTS,
  MAX_IMPORT_BYTES,
  snap,
  makeObject,
  validateProject,
  makeProject,
  createHistory,
  appendObject,
  moveDraggedObject,
  cancelDrag,
  toSvg,
  readProjectStore,
  storeProject,
  parseImportedProject
} = require("../www/js/design-studio.js");

function sampleProject() {
  return makeProject("Floor plan", [
    makeObject("room", 10, 10, "#7de0c3", "#20354c", "room-1")
  ]);
}

function fakeStorage(initialValue = null, failRead = false, failWrite = false) {
  let value = initialValue;
  return {
    getItem() {
      if (failRead) throw new Error("storage read denied");
      return value;
    },
    setItem(_key, nextValue) {
      if (failWrite) throw new Error("storage quota exceeded");
      value = String(nextValue);
    },
    raw() {
      return value;
    }
  };
}

test("grid snapping is optional, deterministic, and rejects invalid inputs", () => {
  assert.equal(snap(26, 10, true), 30);
  assert.equal(snap(26, 10, false), 26);
  assert.throws(() => snap(Infinity, 10, true));
  assert.throws(() => snap(2, 0, true));
});

test("all six supported drawing types create valid objects", () => {
  const objects = ["rect", "circle", "diamond", "text", "room", "line"].map((type, index) =>
    makeObject(type, index * 10, 20, "#7de0c3", "#20354c", "id-" + type)
  );
  const project = makeProject("Shapes", objects);
  assert.equal(validateProject(project), true);
  assert.deepEqual(objects.map(object => object.type), ["rect", "circle", "diamond", "text", "room", "line"]);
  assert.throws(() => makeObject("unknown", 0, 0, "#7de0c3", "#20354c"));
  assert.throws(() => makeObject("rect", NaN, 0, "#7de0c3", "#20354c"));
});

test("project validation rejects malformed geometry, duplicate IDs, invalid colors, and bad metadata", () => {
  const good = sampleProject();
  assert.equal(validateProject(good), true);
  assert.throws(() => validateProject({ ...good, objects: [{ ...good.objects[0], width: Infinity }] }));
  assert.throws(() => validateProject({ ...good, objects: [good.objects[0], { ...good.objects[0] }] }));
  assert.throws(() => validateProject({ ...good, objects: [{ ...good.objects[0], x: 950 }] }));
  assert.throws(() => validateProject({ ...good, objects: [{ ...good.objects[0], fill: "url(javascript:alert(1))" }] }));
  assert.throws(() => validateProject({ ...good, name: "x".repeat(81) }));
  assert.throws(() => validateProject({ ...good, notes: "x".repeat(3001) }));
  assert.throws(() => validateProject({ ...good, version: 99 }));
  assert.throws(() => validateProject({ ...good, updatedAt: "not-a-date" }));
});

test("the 500-object limit is enforced by project validation and object insertion", () => {
  const objects = Array.from({ length: MAX_OBJECTS }, (_, index) =>
    makeObject("rect", 0, 0, "#7de0c3", "#20354c", "object-" + index)
  );
  const full = makeProject("Full project", objects);
  assert.equal(full.objects.length, 500);
  assert.throws(() => appendObject(full, makeObject("rect", 10, 10, "#7de0c3", "#20354c", "extra")));
  assert.throws(() => makeProject("Too many", objects.concat(makeObject("rect", 0, 0, "#7de0c3", "#20354c", "extra-2"))));
});

test("SVG export escapes untrusted labels and contains the expected drawing", () => {
  const project = sampleProject();
  project.objects[0].label = "<Kitchen & dining>";
  const svg = toSvg(project);
  assert.match(svg, /<svg xmlns=/);
  assert.match(svg, /&lt;Kitchen &amp; dining&gt;/);
  assert.doesNotMatch(svg, /<Kitchen/);
  assert.match(svg, /width="300"/);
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

test("history supports undo and redo with independent snapshots", () => {
  const first = sampleProject();
  const history = createHistory(first);
  const second = structuredClone(first);
  second.name = "Renamed";
  assert.equal(history.push(second), true);
  assert.equal(history.canUndo(), true);
  assert.equal(history.canRedo(), false);
  assert.equal(history.undo().name, "Floor plan");
  assert.equal(history.canRedo(), true);
  assert.equal(history.redo().name, "Renamed");
  assert.equal(history.undo().name, "Floor plan");
  assert.equal(first.name, "Floor plan");
});

test("a new edit after undo clears the redo branch", () => {
  const history = createHistory({ value: 1 });
  history.push({ value: 2 });
  history.push({ value: 3 });
  assert.equal(history.undo().value, 2);
  history.push({ value: 4 });
  assert.equal(history.canRedo(), false);
  assert.equal(history.redo(), null);
});

test("history deduplicates identical snapshots and retains no more than its limit", () => {
  const history = createHistory({ value: 0 }, 3);
  assert.equal(history.push({ value: 0 }), false);
  history.push({ value: 1 });
  history.push({ value: 2 });
  history.push({ value: 3 });
  assert.equal(history.size(), 3);
  assert.equal(history.position(), 2);
  assert.equal(history.undo().value, 2);
  assert.equal(history.undo().value, 1);
  assert.equal(history.undo(), null);
  assert.equal(MAX_HISTORY, 100);
});

test("add, edit, delete, and project metadata changes are independently undoable", () => {
  const initial = sampleProject();
  const history = createHistory(initial);
  let current = appendObject(initial, makeObject("rect", 400, 300, "#7de0c3", "#20354c", "rect-2"));
  history.push(current);
  current.objects[0].label = "Edited room";
  history.push(current);
  current.objects = current.objects.filter(item => item.id !== "rect-2");
  history.push(current);
  current.name = "Renamed plan";
  history.push(current);
  const afterRenameUndo = history.undo();
  assert.equal(afterRenameUndo.name, "Floor plan");
  assert.equal(afterRenameUndo.objects.some(item => item.id === "rect-2"), false);
  const afterDeleteUndo = history.undo();
  assert.equal(afterDeleteUndo.objects.some(item => item.id === "rect-2"), true);
  assert.equal(afterDeleteUndo.objects[0].label, "Edited room");
  const afterEditUndo = history.undo();
  assert.equal(afterEditUndo.objects[0].label, "Room / area");
  assert.equal(history.undo().objects.length, 1);
});

test("pointer movement ignores other pointer IDs and cancellation restores the original project", () => {
  const original = sampleProject();
  const working = structuredClone(original);
  const drag = {
    pointerId: 7,
    id: "room-1",
    start: { x: 10, y: 10 },
    x: 10,
    y: 10,
    before: structuredClone(original),
    moved: false
  };
  assert.equal(moveDraggedObject(working, drag, 8, { x: 50, y: 50 }, 10, true), false);
  assert.equal(working.objects[0].x, 10);
  assert.equal(moveDraggedObject(working, drag, 7, { x: 37, y: 42 }, 10, true), true);
  assert.equal(working.objects[0].x, 40);
  assert.equal(working.objects[0].y, 40);
  const restored = cancelDrag(working, drag, 7);
  assert.equal(restored.objects[0].x, 10);
  assert.equal(restored.objects[0].y, 10);
  assert.equal(cancelDrag(working, drag, 8), working);
});

test("multiple pointer moves can be committed as one history transaction", () => {
  const project = sampleProject();
  const history = createHistory(project);
  const drag = {
    pointerId: 3,
    id: "room-1",
    start: { x: 10, y: 10 },
    x: 10,
    y: 10,
    before: structuredClone(project),
    moved: false
  };
  moveDraggedObject(project, drag, 3, { x: 25, y: 25 }, 10, true);
  moveDraggedObject(project, drag, 3, { x: 45, y: 45 }, 10, true);
  history.push(project);
  assert.equal(history.size(), 2);
  assert.equal(history.undo().objects[0].x, 10);
});

test("validated JSON import creates a new project identity and preserves drawing content", () => {
  const source = sampleProject();
  const imported = parseImportedProject(JSON.stringify(source));
  assert.notEqual(imported.id, source.id);
  assert.equal(imported.name, source.name);
  assert.deepEqual(imported.objects, source.objects);
  assert.match(toSvg(imported), /<svg xmlns=/);
});

test("JSON import rejects malformed JSON, unsupported versions, and oversized input", () => {
  assert.throws(() => parseImportedProject("{"));
  const source = sampleProject();
  assert.throws(() => parseImportedProject(JSON.stringify({ ...source, version: 2 })));
  assert.throws(() => parseImportedProject("x".repeat(MAX_IMPORT_BYTES + 1)));
});

test("local save and reload preserve a project and update the same ID without duplication", () => {
  const storage = fakeStorage();
  const project = sampleProject();
  storeProject(project, storage);
  assert.equal(readProjectStore(storage).validProjects.length, 1);
  const updated = structuredClone(project);
  updated.name = "Updated floor plan";
  storeProject(updated, storage);
  const loaded = readProjectStore(storage);
  assert.equal(loaded.validProjects.length, 1);
  assert.equal(loaded.validProjects[0].name, "Updated floor plan");
});

test("saving preserves unreadable saved entries instead of silently discarding them", () => {
  const good = sampleProject();
  const damaged = { broken: true, note: "preserve this record" };
  const storage = fakeStorage(JSON.stringify([good, damaged]));
  const next = makeProject("Second plan");
  const result = storeProject(next, storage);
  const stored = JSON.parse(storage.raw());
  assert.equal(result.invalidCount, 1);
  assert.equal(stored.length, 3);
  assert.deepEqual(stored[1], good);
  assert.deepEqual(stored[2], damaged);
});

test("corrupt storage is reported and is never overwritten by a save", () => {
  const storage = fakeStorage("{not valid JSON");
  assert.ok(readProjectStore(storage).error);
  assert.throws(() => storeProject(sampleProject(), storage), /nothing was overwritten/);
  assert.equal(storage.raw(), "{not valid JSON");
});

test("storage read and write failures are surfaced to callers", () => {
  assert.ok(readProjectStore(fakeStorage(null, true, false)).error);
  assert.throws(() => storeProject(sampleProject(), fakeStorage(null, false, true)), /storage quota exceeded/);
});

test("saved project limit blocks a 51st project without deleting earlier projects", () => {
  const projects = Array.from({ length: MAX_SAVED_PROJECTS }, (_, index) =>
    makeProject("Project " + index)
  );
  const storage = fakeStorage(JSON.stringify(projects));
  assert.throws(() => storeProject(makeProject("Project 51"), storage), /50-project saved limit/);
  assert.equal(readProjectStore(storage).validProjects.length, 50);
});