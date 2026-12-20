(() => {
  "use strict";

  const SIZE = 16;
  const CELL_COUNT = SIZE * SIZE;
  const STORAGE_KEY = "pixelReplayStudio_v1";
  const EMPTY = "";

  const ui = {
    grid: document.getElementById("pixelGrid"),
    brush: document.getElementById("brushTool"),
    eraser: document.getElementById("eraserTool"),
    color: document.getElementById("customColor"),
    colorHex: document.getElementById("colorHex"),
    palette: document.getElementById("palette"),
    undo: document.getElementById("undoButton"),
    redo: document.getElementById("redoButton"),
    clear: document.getElementById("clearButton"),
    replay: document.getElementById("replayButton"),
    speed: document.getElementById("replaySpeed"),
    export: document.getElementById("exportButton"),
    replayStatus: document.getElementById("replayStatus"),
    paintedCount: document.getElementById("paintedCount"),
    actionCount: document.getElementById("actionCount"),
    historyPosition: document.getElementById("historyPosition"),
    historyProgress: document.getElementById("historyProgress"),
    saveStatus: document.getElementById("saveStatus"),
    toolReadout: document.getElementById("toolReadout"),
    toast: document.getElementById("toast")
  };

  let board = Array(CELL_COUNT).fill(EMPTY);
  let undoStack = [];
  let redoStack = [];
  // actionLog is the currently applied chronological artwork history, separate from undoStack.
  let actionLog = [];
  let activeStroke = null;
  let selectedColor = ui.color.value;
  let activeTool = "brush";
  let isReplaying = false;
  let replayToken = 0;
  let replayTimer = null;
  let replaySnapshot = null;
  let toastTimer = null;

  function buildGrid() {
    const fragment = document.createDocumentFragment();
    for (let index = 0; index < CELL_COUNT; index++) {
      const cell = document.createElement("button");
      const row = Math.floor(index / SIZE) + 1;
      const column = (index % SIZE) + 1;
      cell.type = "button";
      cell.className = "pixel";
      cell.dataset.index = String(index);
      cell.setAttribute("role", "gridcell");
      cell.setAttribute("aria-label", `Row ${row}, column ${column}, empty`);
      cell.setAttribute("aria-rowindex", String(row));
      cell.setAttribute("aria-colindex", String(column));
      fragment.appendChild(cell);
    }
    ui.grid.replaceChildren(fragment);
  }

  function renderCell(index) {
    const cell = ui.grid.querySelector(`[data-index="${index}"]`);
    if (!cell) return;
    const color = board[index];
    cell.style.backgroundColor = color || "#252d3d";
    const row = Math.floor(index / SIZE) + 1;
    const column = (index % SIZE) + 1;
    cell.setAttribute("aria-label", `Row ${row}, column ${column}, ${color || "empty"}`);
  }

  function renderAll() {
    for (let i = 0; i < CELL_COUNT; i++) renderCell(i);
    updateStats();
  }

  function updateStats() {
    ui.paintedCount.textContent = String(board.filter(Boolean).length);
    ui.actionCount.textContent = String(actionLog.length);
    ui.undo.disabled = isReplaying || undoStack.length === 0;
    ui.redo.disabled = isReplaying || redoStack.length === 0;
    ui.clear.disabled = false;
    ui.replay.disabled = isReplaying || actionLog.length === 0;
    ui.grid.classList.toggle("is-disabled", isReplaying);
    const total = undoStack.length + redoStack.length;
    ui.historyPosition.textContent = `${undoStack.length} / ${total}`;
    ui.historyProgress.style.width = total ? `${(undoStack.length / total) * 100}%` : "0%";
  }

  function saveState() {
    const payload = { board, undoStack, redoStack, actionLog };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      ui.saveStatus.textContent = "All changes saved";
    } catch (error) {
      ui.saveStatus.textContent = "Could not save";
      console.error("PixelReplay: unable to save artwork.", error);
    }
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (!Array.isArray(saved.board) || saved.board.length !== CELL_COUNT) return;
      board = saved.board.map(value => typeof value === "string" ? value : EMPTY);
      undoStack = Array.isArray(saved.undoStack) ? saved.undoStack : [];
      redoStack = Array.isArray(saved.redoStack) ? saved.redoStack : [];
      actionLog = Array.isArray(saved.actionLog) ? saved.actionLog : [];
    } catch (error) {
      console.warn("PixelReplay: saved artwork could not be restored.", error);
    }
  }

  function showToast(message) {
    ui.toast.textContent = message;
    ui.toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => ui.toast.classList.remove("show"), 1800);
  }

  function setTool(tool) {
    activeTool = tool;
    ui.brush.classList.toggle("active", tool === "brush");
    ui.eraser.classList.toggle("active", tool === "eraser");
    ui.brush.setAttribute("aria-pressed", String(tool === "brush"));
    ui.eraser.setAttribute("aria-pressed", String(tool === "eraser"));
    ui.toolReadout.textContent = `TOOL: ${tool.toUpperCase()}`;
  }

  function getCellFromPoint(event) {
    const element = document.elementFromPoint(event.clientX, event.clientY);
    const cell = element && element.closest ? element.closest(".pixel") : null;
    if (!cell || !ui.grid.contains(cell)) return null;
    return Number(cell.dataset.index);
  }

  function startStroke(index) {
    if (isReplaying || !Number.isInteger(index) || index < 0 || index >= CELL_COUNT) return;
    activeStroke = { type: "stroke", changes: [], originals: new Map() };
    paintCell(index);
  }

  function paintCell(index) {
    if (!activeStroke || !Number.isInteger(index) || index < 0 || index >= CELL_COUNT) return;
    const nextColor = activeTool === "eraser" ? EMPTY : selectedColor;
    if (!activeStroke.originals.has(index)) {
      activeStroke.originals.set(index, board[index]);
      activeStroke.changes.push({ index, before: board[index], after: nextColor });
    } else {
      // A cell is recorded only once per stroke, preserving its original before-color.
      const existing = activeStroke.changes.find(change => change.index === index);
      if (existing) existing.after = nextColor;
    }
    if (board[index] !== nextColor) {
      board[index] = nextColor;
      renderCell(index);
      updateStats();
    }
  }

  function finishStroke() {
    if (!activeStroke) return;
    const action = {
      type: "stroke",
      changes: activeStroke.changes.filter(change => change.before !== change.after)
    };
    activeStroke = null;
    if (action.changes.length) recordAction(action);
  }

  function recordAction(action) {
    undoStack.push(action);
    redoStack = []; // A new edit after Undo creates a new branch and discards Redo.
    actionLog.push(action);
    updateStats();
    saveState();
  }

  function applyAction(action, direction) {
    for (const change of action.changes) {
      board[change.index] = direction === "forward" ? change.after : change.before;
      renderCell(change.index);
    }
    updateStats();
  }

  function undo() {
    if (isReplaying || activeStroke || undoStack.length === 0) return;
    const action = undoStack.pop();
    applyAction(action, "backward");
    redoStack.push(action);
    // The top undo action is always the latest currently-applied action.
    // Pop keeps the log correct after restoring its entries from localStorage.
    actionLog.pop();
    updateStats();
    saveState();
  }

  function redo() {
    if (isReplaying || activeStroke || redoStack.length === 0) return;
    const action = redoStack.pop();
    applyAction(action, "forward");
    undoStack.push(action);
    actionLog.push(action);
    updateStats();
    saveState();
  }

  function cancelReplay(restoreBoard) {
    if (!isReplaying) return;
    replayToken++;
    clearTimeout(replayTimer);
    isReplaying = false;
    if (restoreBoard && replaySnapshot) board = replaySnapshot.slice();
    replaySnapshot = null;
    ui.replayStatus.textContent = "Replay stopped.";
    renderAll();
    saveState();
  }

  async function replayArtwork() {
    if (isReplaying || actionLog.length === 0) return;
    finishStroke();
    const token = ++replayToken;
    const log = actionLog.map(action => ({
      type: action.type,
      changes: action.changes.map(change => ({ ...change }))
    }));
    replaySnapshot = board.slice();
    isReplaying = true;
    board = Array(CELL_COUNT).fill(EMPTY);
    renderAll();
    updateStats();
    ui.replayStatus.textContent = "Replaying your artwork…";
    let step = 0;

    const wait = ms => new Promise(resolve => {
      replayTimer = setTimeout(resolve, ms);
    });

    for (const action of log) {
      for (const change of action.changes) {
        if (token !== replayToken || !isReplaying) return;
        board[change.index] = change.after;
        renderCell(change.index);
        step++;
        ui.replayStatus.textContent = `Replaying… ${step} pixel actions`;
        const speed = Number(ui.speed.value) || 1; // Read every step, so speed changes take effect immediately.
        await wait(Math.max(12, 90 / speed));
      }
      if (token !== replayToken || !isReplaying) return;
      await wait(Math.max(20, 160 / (Number(ui.speed.value) || 1)));
    }

    if (token !== replayToken) return;
    board = replaySnapshot.slice();
    replaySnapshot = null;
    isReplaying = false;
    renderAll();
    saveState();
    ui.replayStatus.textContent = `Replay complete · ${log.length} strokes`;
  }

  function clearBoard() {
    if (activeStroke) finishStroke();
    if (isReplaying) cancelReplay(true);
    const changes = [];
    for (let index = 0; index < CELL_COUNT; index++) {
      if (board[index]) changes.push({ index, before: board[index], after: EMPTY });
    }
    if (!changes.length) {
      showToast("The board is already empty.");
      return;
    }
    const action = { type: "clear", changes };
    applyAction(action, "forward");
    recordAction(action);
    showToast("Board cleared. You can undo this action.");
  }

  function exportPNG() {
    const scale = 24;
    const canvas = document.createElement("canvas");
    canvas.width = SIZE * scale;
    canvas.height = SIZE * scale;
    const context = canvas.getContext("2d");
    if (!context) {
      showToast("PNG export is not available in this browser.");
      return;
    }
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    board.forEach((color, index) => {
      if (!color) return;
      context.fillStyle = color;
      context.fillRect((index % SIZE) * scale, Math.floor(index / SIZE) * scale, scale, scale);
    });
    const link = document.createElement("a");
    link.download = "pixelreplay-artwork.png";
    link.href = canvas.toDataURL("image/png");
    link.click();
    showToast("PNG exported.");
  }

  ui.grid.addEventListener("pointerdown", event => {
    if (isReplaying || event.button !== 0) return;
    const index = getCellFromPoint(event);
    if (index === null) return;
    event.preventDefault();
    ui.grid.setPointerCapture?.(event.pointerId);
    startStroke(index);
  });

  ui.grid.addEventListener("pointermove", event => {
    if (!activeStroke || isReplaying || (event.buttons & 1) !== 1) return;
    const index = getCellFromPoint(event);
    if (index !== null) paintCell(index);
  });

  function releasePointer() {
    if (activeStroke) finishStroke();
  }
  window.addEventListener("pointerup", releasePointer);
  window.addEventListener("pointercancel", releasePointer);
  window.addEventListener("blur", releasePointer);

  ui.brush.addEventListener("click", () => setTool("brush"));
  ui.eraser.addEventListener("click", () => setTool("eraser"));
  ui.color.addEventListener("input", () => {
    selectedColor = ui.color.value;
    ui.colorHex.textContent = selectedColor.toUpperCase();
    setTool("brush");
    document.querySelectorAll(".swatch").forEach(button => button.classList.remove("selected"));
  });
  ui.palette.addEventListener("click", event => {
    const swatch = event.target.closest(".swatch");
    if (!swatch) return;
    selectedColor = swatch.dataset.color;
    ui.color.value = selectedColor;
    ui.colorHex.textContent = selectedColor.toUpperCase();
    document.querySelectorAll(".swatch").forEach(button => {
      const selected = button === swatch;
      button.classList.toggle("selected", selected);
      button.setAttribute("aria-pressed", String(selected));
    });
    setTool("brush");
  });

  ui.undo.addEventListener("click", undo);
  ui.redo.addEventListener("click", redo);
  ui.clear.addEventListener("click", clearBoard);
  ui.replay.addEventListener("click", replayArtwork);
  ui.export.addEventListener("click", exportPNG);

  document.addEventListener("keydown", event => {
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && key === "z") {
      event.preventDefault();
      undo();
    } else if ((event.ctrlKey || event.metaKey) && (key === "y" || (event.shiftKey && key === "z"))) {
      event.preventDefault();
      redo();
    }
  });

  buildGrid();
  loadState();
  renderAll();
  setTool("brush");
  saveState();
})();