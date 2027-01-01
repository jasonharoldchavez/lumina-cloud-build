(function () {
  "use strict";

  const STORAGE_KEY = "living-atlas-design-projects-v1";
  const MAX_OBJECTS = 500;
  const MAX_HISTORY = 100;
  const MAX_SAVED_PROJECTS = 50;
  const MAX_IMPORT_BYTES = 1024 * 1024;
  const MAX_IMPORT_CHARACTERS = 1024 * 1024;
  const TYPES = new Set(["rect", "circle", "diamond", "text", "room", "line"]);
  const $ = (selector, root = document) => root.querySelector(selector);

  function isRecord(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function generateId(prefix) {
    let suffix = "";
    try {
      if (typeof globalThis !== "undefined" && globalThis.crypto && globalThis.crypto.getRandomValues) {
        const bytes = new Uint8Array(16);
        globalThis.crypto.getRandomValues(bytes);
        suffix = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
      }
    } catch (_) {
      suffix = "";
    }
    if (!suffix) suffix = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2) + "-" + Math.random().toString(36).slice(2);
    return prefix + "-" + suffix;
  }

  function snap(value, grid, enabled) {
    if (!Number.isFinite(value)) throw new TypeError("Coordinate must be finite.");
    if (!enabled) return value;
    if (!Number.isFinite(grid) || grid <= 0) throw new RangeError("Grid size must be positive.");
    return Math.round(value / grid) * grid;
  }

  function makeObject(type, x, y, fill, stroke, id) {
    if (!TYPES.has(type)) throw new Error("Unsupported drawing object type.");
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new TypeError("Object coordinates must be finite.");
    const dimensions = type === "room" ? { width: 300, height: 200 } :
      type === "line" ? { width: 180, height: 0 } :
      type === "text" ? { width: 180, height: 48 } :
      { width: 120, height: 90 };
    const labels = { rect: "Rectangle", circle: "Circle", diamond: "Decision", text: "Label", room: "Room / area", line: "Connector" };
    return {
      id: id || generateId("object"),
      type,
      x,
      y,
      ...dimensions,
      label: labels[type],
      fill: type === "line" ? "none" : fill,
      stroke
    };
  }

  function validateProject(project) {
    if (!isRecord(project) || project.version !== 1 || !Array.isArray(project.objects) || project.objects.length > MAX_OBJECTS) {
      throw new Error("Project data is invalid or exceeds the 500-object limit.");
    }
    if (typeof project.id !== "string" || !project.id || project.id.length > 120) throw new Error("Project identifier is invalid.");
    if (typeof project.name !== "string" || !project.name.trim() || project.name.length > 80) throw new Error("Project name is invalid.");
    if (typeof project.notes !== "string" || project.notes.length > 3000) throw new Error("Project notes are invalid.");
    if (typeof project.updatedAt !== "string" || !Number.isFinite(Date.parse(project.updatedAt))) throw new Error("Project timestamp is invalid.");

    const ids = new Set();
    for (const item of project.objects) {
      if (!isRecord(item) || !TYPES.has(item.type) || typeof item.id !== "string" ||
          !item.id || item.id.length > 120 || ids.has(item.id)) {
        throw new Error("Project contains an invalid or duplicate object.");
      }
      ids.add(item.id);
      for (const key of ["x", "y", "width", "height"]) {
        if (!Number.isFinite(item[key])) throw new Error("Project contains invalid geometry.");
      }
      if (item.x < 0 || item.y < 0 || item.width < 0 || item.height < 0 ||
          item.x + item.width > 1000 || item.y + item.height > 700) {
        throw new Error("Project geometry is outside the canvas.");
      }
      if (item.type !== "line" && (item.width < 10 || item.height < 10)) {
        throw new Error("Shape dimensions must be at least 10 canvas units.");
      }
      if (typeof item.label !== "string" || item.label.length > 100) throw new Error("Project contains an invalid label.");
      const validFill = item.fill === "none" && item.type === "line" ||
        typeof item.fill === "string" && /^#[0-9a-f]{6}$/i.test(item.fill);
      if (!validFill || typeof item.stroke !== "string" || !/^#[0-9a-f]{6}$/i.test(item.stroke)) {
        throw new Error("Project contains an invalid color.");
      }
    }
    return true;
  }

  function makeProject(name, objects = [], notes = "") {
    const project = {
      version: 1,
      id: generateId("project"),
      name: String(name || "Untitled design").slice(0, 80),
      updatedAt: new Date().toISOString(),
      notes: String(notes || "").slice(0, 3000),
      objects
    };
    validateProject(project);
    return project;
  }

  function documentState(project) {
    return JSON.stringify({
      version: project.version,
      id: project.id,
      name: project.name,
      notes: project.notes,
      objects: project.objects
    });
  }

  function createHistory(initialState, limit = MAX_HISTORY) {
    if (!Number.isInteger(limit) || limit < 2) throw new RangeError("History limit must be at least two snapshots.");
    let entries = [clone(initialState)];
    let index = 0;
    return {
      push(nextState) {
        const next = clone(nextState);
        if (JSON.stringify(entries[index]) === JSON.stringify(next)) return false;
        entries = entries.slice(0, index + 1);
        entries.push(next);
        if (entries.length > limit) entries.shift();
        index = entries.length - 1;
        return true;
      },
      undo() {
        if (index <= 0) return null;
        index -= 1;
        return clone(entries[index]);
      },
      redo() {
        if (index >= entries.length - 1) return null;
        index += 1;
        return clone(entries[index]);
      },
      reset(state) {
        entries = [clone(state)];
        index = 0;
      },
      canUndo() {
        return index > 0;
      },
      canRedo() {
        return index < entries.length - 1;
      },
      size() {
        return entries.length;
      },
      position() {
        return index;
      }
    };
  }

  function appendObject(project, object) {
    validateProject(project);
    if (project.objects.length >= MAX_OBJECTS) throw new Error("This project already contains the maximum of 500 objects.");
    const next = clone(project);
    next.objects.push(clone(object));
    validateProject(next);
    return next;
  }

  function moveDraggedObject(project, drag, pointerId, at, gridSize, snapEnabled) {
    if (!drag || pointerId !== drag.pointerId || !at ||
        !Number.isFinite(at.x) || !Number.isFinite(at.y)) return false;
    const object = project.objects.find(item => item.id === drag.id);
    if (!object) return false;
    const x = Math.max(0, Math.min(1000 - object.width,
      snap(drag.x + at.x - drag.start.x, gridSize, snapEnabled)));
    const y = Math.max(0, Math.min(700 - object.height,
      snap(drag.y + at.y - drag.start.y, gridSize, snapEnabled)));
    if (x === object.x && y === object.y) return false;
    object.x = x;
    object.y = y;
    drag.moved = object.x !== drag.x || object.y !== drag.y;
    return true;
  }

  function cancelDrag(project, drag, pointerId) {
    if (!drag || pointerId !== drag.pointerId) return project;
    return clone(drag.before);
  }

  function toSvg(project) {
    validateProject(project);
    const esc = value => String(value).replace(/[&<>"']/g, ch => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;"
    })[ch]);
    const parts = project.objects.map(o => {
      const label = o.label ? '<text x="' + (o.x + 10) + '" y="' + (o.y + 30) + '">' + esc(o.label) + "</text>" : "";
      if (o.type === "circle") {
        return '<g><ellipse cx="' + (o.x + o.width / 2) + '" cy="' + (o.y + o.height / 2) +
          '" rx="' + (o.width / 2) + '" ry="' + (o.height / 2) + '" fill="' + esc(o.fill) +
          '" stroke="' + esc(o.stroke) + '" stroke-width="3"/>' + label + "</g>";
      }
      if (o.type === "diamond") {
        return '<g><polygon points="' + (o.x + o.width / 2) + "," + o.y + " " + (o.x + o.width) + "," +
          (o.y + o.height / 2) + " " + (o.x + o.width / 2) + "," + (o.y + o.height) + " " +
          o.x + "," + (o.y + o.height / 2) + '" fill="' + esc(o.fill) + '" stroke="' +
          esc(o.stroke) + '" stroke-width="3"/>' + label + "</g>";
      }
      if (o.type === "line") {
        return '<line x1="' + o.x + '" y1="' + o.y + '" x2="' + (o.x + o.width) +
          '" y2="' + (o.y + o.height) + '" stroke="' + esc(o.stroke) +
          '" stroke-width="4" marker-end="url(#design-arrowhead)"/>' + label;
      }
      if (o.type === "text") {
        return '<text x="' + o.x + '" y="' + (o.y + 30) + '" fill="' + esc(o.stroke) +
          '" font-size="24" font-weight="700">' + esc(o.label) + "</text>";
      }
      return '<g><rect x="' + o.x + '" y="' + o.y + '" width="' + o.width +
        '" height="' + o.height + '" fill="' + esc(o.fill) + '" stroke="' +
        esc(o.stroke) + '" stroke-width="3"/>' + label + "</g>";
    }).join("");
    return '<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="700" viewBox="0 0 1000 700">' +
      '<defs><marker id="design-arrowhead" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto">' +
      '<path d="M0,0 L0,6 L6,3 z" fill="#a7b8ff"/></marker></defs>' +
      '<rect width="1000" height="700" fill="#0b1422"/>' + parts + "</svg>";
  }

  function readProjectStore(storage) {
    try {
      if (!storage || typeof storage.getItem !== "function") throw new Error("Local storage is unavailable.");
      const raw = storage.getItem(STORAGE_KEY);
      if (raw === null) return { entries: [], validProjects: [], invalidCount: 0, error: null };
      const entries = JSON.parse(raw);
      if (!Array.isArray(entries)) throw new Error("Saved project storage is not a project list.");
      const validProjects = [];
      let invalidCount = 0;
      entries.forEach(entry => {
        try {
          validateProject(entry);
          validProjects.push(entry);
        } catch (_) {
          invalidCount += 1;
        }
      });
      return { entries, validProjects, invalidCount, error: null };
    } catch (error) {
      return { entries: null, validProjects: [], invalidCount: 0, error };
    }
  }

  function storeProject(project, storage) {
    validateProject(project);
    const store = readProjectStore(storage);
    if (store.error) {
      throw new Error("Saved data could not be read safely; nothing was overwritten. " + store.error.message);
    }
    const alreadySaved = store.validProjects.some(item => item.id === project.id);
    if (!alreadySaved && store.validProjects.length >= MAX_SAVED_PROJECTS) {
      throw new Error("The 50-project saved limit has been reached. Existing projects were kept unchanged.");
    }
    const retained = store.entries.filter(entry => {
      try {
        validateProject(entry);
        return entry.id !== project.id;
      } catch (_) {
        return true;
      }
    });
    retained.unshift(clone(project));
    storage.setItem(STORAGE_KEY, JSON.stringify(retained));
    return { savedCount: store.validProjects.length + (alreadySaved ? 0 : 1), invalidCount: store.invalidCount };
  }

  function parseImportedProject(jsonText) {
    if (typeof jsonText !== "string" || jsonText.length > MAX_IMPORT_CHARACTERS) {
      throw new Error("Import file is too large or is not text.");
    }
    let imported;
    try {
      imported = JSON.parse(jsonText);
    } catch (_) {
      throw new Error("Import file is not valid JSON.");
    }
    validateProject(imported);
    const project = {
      version: 1,
      id: generateId("project"),
      name: imported.name,
      updatedAt: new Date().toISOString(),
      notes: imported.notes,
      objects: imported.objects.map(item => ({
        id: item.id,
        type: item.type,
        x: item.x,
        y: item.y,
        width: item.width,
        height: item.height,
        label: item.label,
        fill: item.fill,
        stroke: item.stroke
      }))
    };
    validateProject(project);
    return project;
  }

  if (typeof document === "undefined") {
    if (typeof module !== "undefined" && module.exports) {
      module.exports = {
        STORAGE_KEY, MAX_OBJECTS, MAX_HISTORY, MAX_SAVED_PROJECTS, MAX_IMPORT_BYTES,
        snap, makeObject, validateProject, makeProject, documentState, createHistory,
        appendObject, moveDraggedObject, cancelDrag, toSvg, readProjectStore,
        storeProject, parseImportedProject
      };
    }
    return;
  }

  const canvas = $("#design-canvas");
  const layer = $("#drawing-layer");
  if (!canvas || !layer) return;

  let project = makeProject("Untitled design");
  let selectedId = null;
  let activeTool = "select";
  let drag = null;
  let metadataBefore = null;
  let history = createHistory(project);
  let savedBaseline = documentState(project);
  let activeSavedProjectId = "";

  const selected = () => project.objects.find(item => item.id === selectedId) || null;
  const status = message => { $("#studio-status").textContent = message; };
  const grid = () => Number($("#grid-size").value);
  const snapEnabled = () => $("#snap-grid").checked;
  const isDirty = () => savedBaseline === null || documentState(project) !== savedBaseline;

  function syncHistoryButtons() {
    $("#undo-project").disabled = !history.canUndo();
    $("#redo-project").disabled = !history.canRedo();
  }

  function setTool(tool) {
    if (tool !== "select" && !TYPES.has(tool)) return;
    activeTool = tool;
    document.querySelectorAll("[data-tool]").forEach(button => {
      const active = button.dataset.tool === tool;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", active ? "true" : "false");
    });
  }

  function render() {
    layer.replaceChildren();
    project.objects.forEach(object => {
      const group = document.createElementNS("http://www.w3.org/2000/svg", "g");
      group.setAttribute("class", "drawing-object" + (object.id === selectedId ? " selected" : ""));
      group.dataset.objectId = object.id;
      let shape;
      if (object.type === "circle") {
        shape = document.createElementNS("http://www.w3.org/2000/svg", "ellipse");
        shape.setAttribute("cx", object.x + object.width / 2);
        shape.setAttribute("cy", object.y + object.height / 2);
        shape.setAttribute("rx", object.width / 2);
        shape.setAttribute("ry", object.height / 2);
      } else if (object.type === "diamond") {
        shape = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
        shape.setAttribute("points", [
          object.x + object.width / 2 + "," + object.y,
          object.x + object.width + "," + (object.y + object.height / 2),
          object.x + object.width / 2 + "," + (object.y + object.height),
          object.x + "," + (object.y + object.height / 2)
        ].join(" "));
      } else if (object.type === "line") {
        shape = document.createElementNS("http://www.w3.org/2000/svg", "line");
        shape.setAttribute("x1", object.x);
        shape.setAttribute("y1", object.y);
        shape.setAttribute("x2", object.x + object.width);
        shape.setAttribute("y2", object.y + object.height);
        shape.setAttribute("class", "line-shape");
      } else if (object.type === "text") {
        shape = document.createElementNS("http://www.w3.org/2000/svg", "text");
        shape.setAttribute("x", object.x);
        shape.setAttribute("y", object.y + 30);
        shape.setAttribute("fill", object.stroke);
        shape.setAttribute("font-size", "24");
        shape.setAttribute("font-weight", "700");
        shape.textContent = object.label;
      } else {
        shape = document.createElementNS("http://www.w3.org/2000/svg", "rect");
        shape.setAttribute("x", object.x);
        shape.setAttribute("y", object.y);
        shape.setAttribute("width", object.width);
        shape.setAttribute("height", object.height);
      }
      if (object.type !== "line" && object.type !== "text") {
        shape.setAttribute("fill", object.fill);
        shape.setAttribute("stroke", object.stroke);
        shape.setAttribute("stroke-width", "3");
      }
      shape.setAttribute("class", (shape.getAttribute("class") || "") + " shape");
      group.appendChild(shape);
      if (object.type !== "line" && object.type !== "text" && object.label) {
        const label = document.createElementNS("http://www.w3.org/2000/svg", "text");
        label.setAttribute("x", object.x + 10);
        label.setAttribute("y", object.y + Math.min(30, object.height / 2 + 7));
        label.textContent = object.label;
        group.appendChild(label);
      }
      layer.appendChild(group);
    });

    $("#canvas-title").textContent = project.name;
    $("#project-name").value = project.name;
    $("#project-notes").value = project.notes;
    $("#selection-status").textContent = selected() ? selected().type + " · " + selected().id : "No object selected";
    $("#empty-selection").hidden = !!selected();
    $("#object-editor").hidden = !selected();
    if (selected()) {
      const object = selected();
      $("#object-label").value = object.label;
      $("#object-width").value = object.width;
      $("#object-height").value = object.height;
      $("#object-width").min = object.type === "line" ? "0" : "10";
      $("#object-height").min = object.type === "line" ? "0" : "10";
      $("#object-fill").value = /^#[0-9a-f]{6}$/i.test(object.fill) ? object.fill : "#7de0c3";
      $("#object-stroke").value = object.stroke;
    }
    syncHistoryButtons();
  }

  function pushHistory() {
    const changed = history.push(project);
    syncHistoryButtons();
    return changed;
  }

  function commitMetadata() {
    if (!metadataBefore) return;
    metadataBefore = null;
    pushHistory();
  }

  function beginMetadata() {
    if (!metadataBefore) metadataBefore = clone(project);
  }

  function restoreHistory(state, verb) {
    if (!state) return;
    project = state;
    if (!project.objects.some(item => item.id === selectedId)) selectedId = null;
    metadataBefore = null;
    render();
    status(verb + " last change. " + (isDirty() ? "Unsaved changes remain." : "Project matches its last saved version."));
  }

  function updateSavedList(showWarnings = true) {
    const select = $("#saved-projects");
    let store;
    try {
      store = readProjectStore(window.localStorage);
    } catch (error) {
      status("Saved projects are unavailable: " + error.message);
      return;
    }
    if (store.error) {
      status("Saved projects could not be read. Their stored data was left untouched.");
      return;
    }
    select.replaceChildren(new Option("Choose a saved project", ""));
    store.validProjects.forEach(item => {
      select.add(new Option(item.name + " · " + new Date(item.updatedAt).toLocaleString(), item.id));
    });
    select.value = activeSavedProjectId;
    if (showWarnings && store.invalidCount) {
      status(store.invalidCount + " unreadable saved item(s) were kept in storage and not overwritten.");
    }
  }

  function addObject(type, at) {
    if (project.objects.length >= MAX_OBJECTS) {
      status("The project already has 500 objects. Delete one before adding another.");
      return;
    }
    try {
      const object = makeObject(type, 0, 0, $("#fill-color").value, $("#stroke-color").value);
      object.x = Math.max(0, Math.min(1000 - object.width, snap(at.x, grid(), snapEnabled())));
      object.y = Math.max(0, Math.min(700 - object.height, snap(at.y, grid(), snapEnabled())));
      project = appendObject(project, object);
      selectedId = object.id;
      setTool("select");
      render();
      pushHistory();
      status(type + " added. Unsaved changes.");
    } catch (error) {
      status("Object was not added: " + error.message);
    }
  }

  function point(event) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) throw new Error("Canvas has no measurable size.");
    return {
      x: (event.clientX - rect.left) * 1000 / rect.width,
      y: (event.clientY - rect.top) * 700 / rect.height
    };
  }

  function updateDrag(event) {
    if (!drag || event.pointerId !== drag.pointerId) return false;
    const at = point(event);
    const changed = moveDraggedObject(project, drag, event.pointerId, at, grid(), snapEnabled());
    if (changed) render();
    return changed;
  }

  function cancelActiveDrag(pointerId) {
    if (!drag || pointerId !== drag.pointerId) return;
    const canceled = drag;
    project = cancelDrag(project, canceled, pointerId);
    selectedId = canceled.id;
    drag = null;
    render();
    status("Move cancelled. The object was restored to its starting position.");
  }

  function finishActiveDrag(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    updateDrag(event);
    const completed = drag;
    drag = null;
    try {
      if (typeof canvas.hasPointerCapture === "function" && canvas.hasPointerCapture(event.pointerId)) {
        canvas.releasePointerCapture(event.pointerId);
      }
    } catch (_) {
      // Pointer capture may already have been released by the browser.
    }
    if (completed.moved) {
      try {
        validateProject(project);
        pushHistory();
        render();
        status("Object moved. One undo step was recorded.");
      } catch (error) {
        project = clone(completed.before);
        selectedId = completed.id;
        render();
        status("Move was rolled back: " + error.message);
      }
    } else {
      render();
    }
  }

  document.querySelectorAll("[data-tool]").forEach(button => {
    button.addEventListener("click", () => setTool(button.dataset.tool));
  });

  canvas.addEventListener("pointerdown", event => {
    if (drag) return;
    const group = event.target.closest ? event.target.closest("[data-object-id]") : null;
    let at;
    try {
      at = point(event);
    } catch (error) {
      status(error.message);
      return;
    }
    if (group) {
      selectedId = group.dataset.objectId;
      const object = selected();
      if (object && activeTool === "select") {
        const pending = {
          pointerId: event.pointerId,
          id: object.id,
          start: at,
          x: object.x,
          y: object.y,
          before: clone(project),
          moved: false
        };
        try {
          canvas.setPointerCapture(event.pointerId);
          drag = pending;
        } catch (_) {
          status("This browser could not capture the touch or pointer; the object was selected but not moved.");
        }
      }
      render();
      return;
    }
    if (activeTool !== "select") addObject(activeTool, at);
    else {
      selectedId = null;
      render();
    }
  });

  canvas.addEventListener("pointermove", event => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    try {
      updateDrag(event);
    } catch (error) {
      cancelActiveDrag(event.pointerId);
      status("Move cancelled: " + error.message);
    }
  });
  canvas.addEventListener("pointerup", finishActiveDrag);
  canvas.addEventListener("pointercancel", event => cancelActiveDrag(event.pointerId));
  canvas.addEventListener("lostpointercapture", event => cancelActiveDrag(event.pointerId));
  window.addEventListener("blur", () => {
    if (drag) cancelActiveDrag(drag.pointerId);
  });

  $("#apply-object").addEventListener("click", () => {
    commitMetadata();
    const object = selected();
    if (!object) return;
    const width = Number($("#object-width").value);
    const height = Number($("#object-height").value);
    const minimum = object.type === "line" ? 0 : 10;
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < minimum || height < minimum ||
        width > 1000 || height > 700 || object.x + width > 1000 || object.y + height > 700) {
      status("Enter valid dimensions that keep the object inside the canvas.");
      return;
    }
    const before = clone(project);
    object.label = $("#object-label").value.slice(0, 100);
    object.width = width;
    object.height = height;
    object.fill = object.type === "line" ? "none" : $("#object-fill").value;
    object.stroke = $("#object-stroke").value;
    try {
      validateProject(project);
      pushHistory();
      render();
      status("Object updated. Unsaved changes.");
    } catch (error) {
      project = before;
      render();
      status("Changes were rejected: " + error.message);
    }
  });

  $("#delete-object").addEventListener("click", () => {
    commitMetadata();
    if (!selectedId) return;
    project.objects = project.objects.filter(item => item.id !== selectedId);
    selectedId = null;
    validateProject(project);
    pushHistory();
    render();
    status("Object deleted. Unsaved changes.");
  });

  $("#project-name").addEventListener("input", event => {
    beginMetadata();
    project.name = event.target.value.slice(0, 80) || "Untitled design";
    $("#canvas-title").textContent = project.name;
  });
  $("#project-name").addEventListener("change", commitMetadata);
  $("#project-name").addEventListener("blur", commitMetadata);

  $("#project-notes").addEventListener("input", event => {
    beginMetadata();
    project.notes = event.target.value.slice(0, 3000);
  });
  $("#project-notes").addEventListener("change", commitMetadata);
  $("#project-notes").addEventListener("blur", commitMetadata);

  $("#grid-size").addEventListener("change", () => {
    const size = grid();
    if (![10, 20, 40].includes(size)) {
      $("#grid-size").value = "20";
      status("Grid size was reset to a supported value.");
      return;
    }
    $("#grid-pattern").setAttribute("width", size);
    $("#grid-pattern").setAttribute("height", size);
    $("#grid-pattern path").setAttribute("d", "M " + size + " 0 L 0 0 0 " + size);
  });

  $("#save-project").addEventListener("click", () => {
    commitMetadata();
    const candidate = clone(project);
    candidate.updatedAt = new Date().toISOString();
    try {
      const result = storeProject(candidate, window.localStorage);
      project = candidate;
      savedBaseline = documentState(project);
      activeSavedProjectId = project.id;
      updateSavedList(false);
      status("Project saved on this device. " +
        (result.invalidCount ? result.invalidCount + " unreadable saved item(s) were preserved." : "No unreadable saved items were found."));
    } catch (error) {
      status("Save failed. Existing saved data was not intentionally replaced: " + error.message);
    }
  });

  $("#saved-projects").addEventListener("change", event => {
    commitMetadata();
    const requestedId = event.target.value;
    if (isDirty() && !window.confirm("Discard the unsaved changes in the current project and open another project?")) {
      event.target.value = activeSavedProjectId;
      return;
    }
    let store;
    try {
      store = readProjectStore(window.localStorage);
    } catch (error) {
      status("Saved projects are unavailable: " + error.message);
      event.target.value = activeSavedProjectId;
      return;
    }
    if (store.error) {
      status("Saved projects could not be read. Stored data was left untouched.");
      event.target.value = activeSavedProjectId;
      return;
    }
    const found = store.validProjects.find(item => item.id === requestedId);
    if (!found) {
      event.target.value = activeSavedProjectId;
      return;
    }
    project = clone(found);
    selectedId = null;
    activeSavedProjectId = project.id;
    savedBaseline = documentState(project);
    metadataBefore = null;
    history.reset(project);
    render();
    status("Saved project opened.");
  });

  function download(filename, content, mimeType) {
    if (typeof Blob === "undefined" || typeof URL === "undefined" || !URL.createObjectURL) {
      throw new Error("This browser does not support local file downloads.");
    }
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.style.display = "none";
    document.body.appendChild(link);
    try {
      link.click();
    } finally {
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    }
  }

  function safeFilename(name, extension) {
    const base = (name || "living-atlas-design").replace(/[^a-z0-9_-]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 60);
    return (base || "living-atlas-design") + extension;
  }

  $("#export-svg").addEventListener("click", () => {
    commitMetadata();
    try {
      download(safeFilename(project.name, ".svg"), toSvg(project), "image/svg+xml");
      status("SVG download was initiated. Check the device's Downloads or file location.");
    } catch (error) {
      status("SVG export could not start: " + error.message);
    }
  });

  $("#export-json").addEventListener("click", () => {
    commitMetadata();
    try {
      validateProject(project);
      download(safeFilename(project.name, ".json"), JSON.stringify(project, null, 2), "application/json");
      status("JSON download was initiated. Check the device's Downloads or file location.");
    } catch (error) {
      status("JSON export could not start: " + error.message);
    }
  });

  $("#import-project").addEventListener("click", () => {
    commitMetadata();
    $("#import-file").click();
  });

  $("#import-file").addEventListener("change", event => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    const resetInput = () => { event.target.value = ""; };
    if (file.size > MAX_IMPORT_BYTES) {
      status("Import rejected: file exceeds the 1 MiB safety limit.");
      resetInput();
      return;
    }
    if (isDirty() && !window.confirm("Discard the unsaved changes in the current project and import another project?")) {
      resetInput();
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => {
      status("Import failed: the selected file could not be read.");
      resetInput();
    };
    reader.onload = () => {
      try {
        const imported = parseImportedProject(String(reader.result || ""));
        project = imported;
        selectedId = null;
        activeSavedProjectId = "";
        savedBaseline = null;
        metadataBefore = null;
        history.reset(project);
        render();
        status("Project imported as a new unsaved copy. Save it to keep it in local storage.");
      } catch (error) {
        status("Import rejected: " + error.message + " The current project was not changed.");
      }
      resetInput();
    };
    reader.readAsText(file);
  });

  function startNewProject() {
    commitMetadata();
    if (isDirty() && !window.confirm("Discard the unsaved changes and start a blank project? Save first to keep them.")) return;
    project = makeProject("Untitled design");
    selectedId = null;
    activeSavedProjectId = "";
    savedBaseline = documentState(project);
    metadataBefore = null;
    history.reset(project);
    render();
    status("New blank project started.");
  }

  $("#new-project").addEventListener("click", startNewProject);
  $("#undo-project").addEventListener("click", () => {
    commitMetadata();
    restoreHistory(history.undo(), "Undid");
  });
  $("#redo-project").addEventListener("click", () => {
    commitMetadata();
    restoreHistory(history.redo(), "Redid");
  });

  document.addEventListener("keydown", event => {
    const target = event.target;
    const editing = target && (target.isContentEditable ||
      ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
    if (editing || !(event.ctrlKey || event.metaKey)) return;
    const key = event.key.toLowerCase();
    if (key === "z" && event.shiftKey || key === "y") {
      event.preventDefault();
      commitMetadata();
      restoreHistory(history.redo(), "Redid");
    } else if (key === "z") {
      event.preventDefault();
      commitMetadata();
      restoreHistory(history.undo(), "Undid");
    } else if (key === "s") {
      event.preventDefault();
      $("#save-project").click();
    }
  });

  window.addEventListener("beforeunload", event => {
    commitMetadata();
    if (!isDirty()) return;
    event.preventDefault();
    event.returnValue = "";
  });

  setTool("select");
  render();
  updateSavedList();
})();