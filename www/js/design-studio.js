(function () {
  "use strict";
  const STORAGE_KEY = "living-atlas-design-projects-v1";
  const $ = (selector, root = document) => root.querySelector(selector);
  const TYPES = new Set(["rect", "circle", "diamond", "text", "room", "line"]);

  function snap(value, grid, enabled) {
    return enabled ? Math.round(value / grid) * grid : value;
  }

  function makeObject(type, x, y, fill, stroke, id) {
    if (!TYPES.has(type)) throw new Error("Unsupported drawing object type.");
    const dimensions = type === "room" ? { width: 300, height: 200 } :
      type === "line" ? { width: 180, height: 0 } :
      type === "text" ? { width: 180, height: 48 } :
      { width: 120, height: 90 };
    const labels = { rect: "Rectangle", circle: "Circle", diamond: "Decision", text: "Label", room: "Room / area", line: "Connector" };
    return { id: id || "obj-" + Math.random().toString(36).slice(2, 10), type, x, y, ...dimensions, label: labels[type], fill: type === "line" ? "none" : fill, stroke, };
  }

  function validateProject(project) {
    if (!project || typeof project !== "object" || !Array.isArray(project.objects) || project.objects.length > 500) throw new Error("Project data is invalid.");
    if (typeof project.name !== "string" || project.name.length > 80) throw new Error("Project name is invalid.");
    if (typeof project.notes !== "string" || project.notes.length > 3000) throw new Error("Project notes are invalid.");
    const ids = new Set();
    for (const item of project.objects) {
      if (!item || !TYPES.has(item.type) || typeof item.id !== "string" || !item.id || ids.has(item.id)) throw new Error("Project contains an invalid or duplicate object.");
      ids.add(item.id);
      for (const key of ["x", "y", "width", "height"]) if (!Number.isFinite(item[key])) throw new Error("Project contains invalid geometry.");
      if (item.x < 0 || item.y < 0 || item.width < 0 || item.height < 0 || item.x + item.width > 1000 || item.y + item.height > 700) throw new Error("Project geometry is outside the canvas.");
      if (typeof item.label !== "string" || item.label.length > 100) throw new Error("Project contains an invalid label.");
      if (typeof item.fill !== "string" || (item.fill !== "none" && !/^#[0-9a-f]{6}$/i.test(item.fill)) || typeof item.stroke !== "string" || !/^#[0-9a-f]{6}$/i.test(item.stroke)) throw new Error("Project contains an invalid color.");
    }
    return true;
  }

  function makeProject(name, objects = [], notes = "") {
    const project = { version: 1, id: "project-" + Date.now(), name: String(name || "Untitled design").slice(0, 80), updatedAt: new Date().toISOString(), notes: String(notes || "").slice(0, 3000), objects };
    validateProject(project);
    return project;
  }

  function toSvg(project) {
    validateProject(project);
    const esc = value => String(value).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[ch]);
    const parts = project.objects.map(o => {
      const label = o.label ? '<text x="' + (o.x + 10) + '" y="' + (o.y + 30) + '">' + esc(o.label) + '</text>' : "";
      if (o.type === "circle") return '<g><ellipse cx="' + (o.x + o.width / 2) + '" cy="' + (o.y + o.height / 2) + '" rx="' + (o.width / 2) + '" ry="' + (o.height / 2) + '" fill="' + esc(o.fill) + '" stroke="' + esc(o.stroke) + '" stroke-width="3"/>' + label + '</g>';
      if (o.type === "diamond") return '<g><polygon points="' + (o.x + o.width / 2) + ',' + o.y + ' ' + (o.x + o.width) + ',' + (o.y + o.height / 2) + ' ' + (o.x + o.width / 2) + ',' + (o.y + o.height) + ' ' + o.x + ',' + (o.y + o.height / 2) + '" fill="' + esc(o.fill) + '" stroke="' + esc(o.stroke) + '" stroke-width="3"/>' + label + '</g>';
      if (o.type === "line") return '<line x1="' + o.x + '" y1="' + o.y + '" x2="' + (o.x + o.width) + '" y2="' + (o.y + o.height) + '" stroke="' + esc(o.stroke) + '" stroke-width="4" marker-end="url(#design-arrowhead)"/>' + label;
      if (o.type === "text") return '<text x="' + o.x + '" y="' + (o.y + 30) + '" fill="' + esc(o.stroke) + '" font-size="24" font-weight="700">' + esc(o.label) + '</text>';
      return '<g><rect x="' + o.x + '" y="' + o.y + '" width="' + o.width + '" height="' + o.height + '" fill="' + esc(o.fill) + '" stroke="' + esc(o.stroke) + '" stroke-width="3"/>' + label + '</g>';
    }).join("");
    return '<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="700" viewBox="0 0 1000 700"><defs><marker id="design-arrowhead" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L0,6 L6,3 z" fill="#a7b8ff"/></marker></defs><rect width="1000" height="700" fill="#0b1422"/>' + parts + '</svg>';
  }

  function readProjects() {
    try { const data = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]"); return Array.isArray(data) ? data.filter(p => { try { return validateProject(p); } catch (_) { return false; } }) : []; }
    catch (_) { return []; }
  }

  if (typeof document === "undefined") {
    if (typeof module !== "undefined" && module.exports) module.exports = { snap, makeObject, validateProject, makeProject, toSvg };
    return;
  }

  const canvas = $("#design-canvas"), layer = $("#drawing-layer");
  let project = makeProject("Untitled design");
  let selectedId = null, activeTool = "select", drag = null;
  const point = event => {
    const rect = canvas.getBoundingClientRect();
    return { x: (event.clientX - rect.left) * 1000 / rect.width, y: (event.clientY - rect.top) * 700 / rect.height };
  };
  const selected = () => project.objects.find(o => o.id === selectedId) || null;
  const status = message => { $("#studio-status").textContent = message; };
  const grid = () => Number($("#grid-size").value);
  const snapEnabled = () => $("#snap-grid").checked;

  function setTool(tool) {
    activeTool = tool;
    document.querySelectorAll("[data-tool]").forEach(button => button.classList.toggle("active", button.dataset.tool === tool));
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
        shape.setAttribute("cx", object.x + object.width / 2); shape.setAttribute("cy", object.y + object.height / 2);
        shape.setAttribute("rx", object.width / 2); shape.setAttribute("ry", object.height / 2);
      } else if (object.type === "diamond") {
        shape = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
        shape.setAttribute("points", [object.x + object.width / 2 + "," + object.y, object.x + object.width + "," + (object.y + object.height / 2), object.x + object.width / 2 + "," + (object.y + object.height), object.x + "," + (object.y + object.height / 2)].join(" "));
      } else if (object.type === "line") {
        shape = document.createElementNS("http://www.w3.org/2000/svg", "line");
        shape.setAttribute("x1", object.x); shape.setAttribute("y1", object.y); shape.setAttribute("x2", object.x + object.width); shape.setAttribute("y2", object.y + object.height);
        shape.setAttribute("class", "line-shape");
      } else if (object.type === "text") {
        shape = document.createElementNS("http://www.w3.org/2000/svg", "text");
        shape.setAttribute("x", object.x); shape.setAttribute("y", object.y + 30); shape.setAttribute("fill", object.stroke); shape.setAttribute("font-size", "24"); shape.setAttribute("font-weight", "700"); shape.textContent = object.label;
      } else {
        shape = document.createElementNS("http://www.w3.org/2000/svg", "rect");
        shape.setAttribute("x", object.x); shape.setAttribute("y", object.y); shape.setAttribute("width", object.width); shape.setAttribute("height", object.height);
      }
      if (object.type !== "line" && object.type !== "text") {
        shape.setAttribute("fill", object.fill); shape.setAttribute("stroke", object.stroke); shape.setAttribute("stroke-width", "3");
      }
      shape.setAttribute("class", (shape.getAttribute("class") || "") + " shape");
      group.appendChild(shape);
      if (object.type !== "line" && object.type !== "text" && object.label) {
        const text = document.createElementNS("http://www.w3.org/2000/svg", "text");
        text.setAttribute("x", object.x + 10); text.setAttribute("y", object.y + Math.min(30, object.height / 2 + 7)); text.textContent = object.label;
        group.appendChild(text);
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
      const o = selected();
      $("#object-label").value = o.label; $("#object-width").value = o.width; $("#object-height").value = o.height;
      $("#object-fill").value = /^#[0-9a-f]{6}$/i.test(o.fill) ? o.fill : "#7de0c3";
      $("#object-stroke").value = /^#[0-9a-f]{6}$/i.test(o.stroke) ? o.stroke : "#20354c";
    }
  }

  function addObject(type, at) {
    const object = makeObject(type, 0, 0, $("#fill-color").value, $("#stroke-color").value);
    object.x = Math.max(0, Math.min(1000 - object.width, snap(at.x, grid(), snapEnabled())));
    object.y = Math.max(0, Math.min(700 - object.height, snap(at.y, grid(), snapEnabled())));
    project.objects.push(object); selectedId = object.id; setTool("select"); render(); status(type + " added.");
  }

  function updateSavedList() {
    const select = $("#saved-projects");
    select.replaceChildren(new Option("Choose a saved project", ""));
    readProjects().forEach(p => select.add(new Option(p.name + " · " + new Date(p.updatedAt).toLocaleString(), p.id)));
  }

  document.querySelectorAll("[data-tool]").forEach(button => button.addEventListener("click", () => setTool(button.dataset.tool)));
  canvas.addEventListener("pointerdown", event => {
    const objectGroup = event.target.closest("[data-object-id]");
    const at = point(event);
    if (objectGroup) {
      selectedId = objectGroup.dataset.objectId;
      const o = selected();
      if (o && activeTool === "select") { drag = { id: o.id, start: at, x: o.x, y: o.y }; canvas.setPointerCapture(event.pointerId); }
      render();
      return;
    }
    if (activeTool !== "select") addObject(activeTool, at);
    else { selectedId = null; render(); }
  });
  canvas.addEventListener("pointermove", event => {
    if (!drag) return;
    const at = point(event), o = selected();
    if (!o || o.id !== drag.id) return;
    o.x = Math.max(0, Math.min(1000 - o.width, snap(drag.x + at.x - drag.start.x, grid(), snapEnabled())));
    o.y = Math.max(0, Math.min(700 - o.height, snap(drag.y + at.y - drag.start.y, grid(), snapEnabled())));
    render();
  });
  canvas.addEventListener("pointerup", () => { drag = null; });
  canvas.addEventListener("pointercancel", () => { drag = null; });

  $("#apply-object").addEventListener("click", () => {
    const o = selected(); if (!o) return;
    const width = Number($("#object-width").value), height = Number($("#object-height").value);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 10 || height < 0 || width > 1000 || height > 700 || o.x + width > 1000 || o.y + height > 700) { status("Enter valid dimensions that keep the object inside the canvas."); return; }
    o.label = $("#object-label").value.slice(0, 100); o.width = width; o.height = height;
    o.fill = $("#object-fill").value; o.stroke = $("#object-stroke").value; render(); status("Object updated.");
  });
  $("#delete-object").addEventListener("click", () => {
    if (!selectedId) return;
    project.objects = project.objects.filter(o => o.id !== selectedId); selectedId = null; render(); status("Object deleted.");
  });
  $("#project-name").addEventListener("input", event => { project.name = event.target.value.slice(0, 80) || "Untitled design"; $("#canvas-title").textContent = project.name; });
  $("#project-notes").addEventListener("input", event => { project.notes = event.target.value.slice(0, 3000); });
  $("#grid-size").addEventListener("change", () => { $("#canvas-grid").setAttribute("fill", "url(#grid-pattern)"); $("#grid-pattern").setAttribute("width", grid()); $("#grid-pattern").setAttribute("height", grid()); $("#grid-pattern path").setAttribute("d", "M " + grid() + " 0 L 0 0 0 " + grid()); });

  $("#save-project").addEventListener("click", () => {
    try {
      project.updatedAt = new Date().toISOString(); validateProject(project);
      const all = readProjects().filter(p => p.id !== project.id); all.unshift(JSON.parse(JSON.stringify(project)));
      localStorage.setItem(STORAGE_KEY, JSON.stringify(all.slice(0, 50)));
      updateSavedList(); status("Project saved locally on this device.");
    } catch (error) { status("Could not save project: " + error.message); }
  });
  $("#saved-projects").addEventListener("change", event => {
    const found = readProjects().find(p => p.id === event.target.value);
    if (!found) return;
    project = JSON.parse(JSON.stringify(found)); selectedId = null; render(); status("Project opened.");
  });
  function download(filename, content, type) {
    const blob = new Blob([content], { type }); const url = URL.createObjectURL(blob);
    const link = document.createElement("a"); link.href = url; link.download = filename; document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  $("#export-svg").addEventListener("click", () => { try { download((project.name || "living-atlas-design").replace(/[^a-z0-9_-]+/gi, "-") + ".svg", toSvg(project), "image/svg+xml"); status("SVG export prepared."); } catch (error) { status("SVG export failed: " + error.message); } });
  $("#export-json").addEventListener("click", () => { try { download((project.name || "living-atlas-design").replace(/[^a-z0-9_-]+/gi, "-") + ".json", JSON.stringify(project, null, 2), "application/json"); status("Project JSON export prepared."); } catch (error) { status("JSON export failed: " + error.message); } });
  $("#new-project").addEventListener("click", () => {
    if (project.objects.length && !window.confirm("Start a blank project? Save the current project first if you want to keep it.")) return;
    project = makeProject("Untitled design"); selectedId = null; render(); status("New blank project.");
  });

  render(); updateSavedList();
  if (typeof module !== "undefined" && module.exports) module.exports = { snap, makeObject, validateProject, makeProject, toSvg };
})();