# PixelReplay — 16×16 Pixel Art Studio

A responsive pixel-art editor built with **Vanilla HTML, CSS and JavaScript** for SCRIPT WARS 2026 Mission 2.

## Features

- 16×16 DOM grid built dynamically with JavaScript and CSS Grid.
- Event delegation: pointer events are attached to the parent grid, not 256 separate cells.
- Click-and-drag painting with palette, custom color picker and eraser.
- One complete drag gesture is stored as one undoable action.
- Undo / Redo buttons and `Ctrl+Z` / `Ctrl+Y` keyboard shortcuts.
- Branching history: a new edit after Undo clears the redo branch.
- Animated time-lapse replay at 1×, 2× and 4×.
- Replay uses a separate chronological `actionLog`, not the undo stack.
- localStorage persistence for board state and history.
- Clear Board is itself undoable.
- Export artwork to PNG (uses a temporary canvas only for export; the editor itself is a DOM grid).

## Run locally

1. Download or clone the repository.
2. Open `index.html` in a browser, or use VS Code Live Server.
3. Paint on the 16×16 grid.

## Data structures

### Board

`board` is a 256-element array. Each entry contains a color string or an empty string.

### Undo / Redo

Each completed pointer gesture creates one action:

```js
{
  type: "stroke",
  changes: [
    { index: 17, before: "", after: "#8b7cff" },
    { index: 18, before: "#ff6f91", after: "#8b7cff" }
  ]
}
```

A stroke stores only the cells that actually changed. During a stroke, `activeStroke.originals` is a `Map` keyed by cell index. The first visit records the original color; revisiting the same cell updates only its final `after` color and never overwrites the original `before` color.

`recordAction(action)` pushes the action onto `undoStack`, clears `redoStack`, and appends the action to the applied `actionLog`. Undo moves an action from undo to redo and removes it from the applied log. Redo restores it and appends it back to the log. A new edit after Undo clears the redo branch.

### Replay

Replay reads from `actionLog`, a separate chronological list of currently applied edits. It does not read from `undoStack`, because undoStack is a control structure for reversing edits.

The replay copies the log, temporarily clears the visible board, and paints each recorded cell change in order. The speed is read on every step, so changing the speed while replay is running affects subsequent delays. When playback finishes, the saved board snapshot is restored, ensuring replay does not modify the actual artwork or history.

Clear Board during replay first cancels the replay and restores the pre-replay board snapshot. It then records clearing the board as a normal undoable action. This keeps the history consistent.

## README questions

### Question 1 — Dragging across five cells

A five-cell drag is saved as **one action object** on `undoStack`, containing a `changes` array with one `{ index, before, after }` entry per changed cell. This means one Undo reverses the whole drag.

In `paintCell(index)`, the `activeStroke.originals` Map checks whether a cell has already been visited. The first visit stores its original color in `before`. If the pointer crosses the same cell again, only `after` is updated. The original color is preserved, so Undo can restore the correct starting color.

Relevant code:

```js
if (!activeStroke.originals.has(index)) {
  activeStroke.originals.set(index, board[index]);
  activeStroke.changes.push({ index, before: board[index], after: nextColor });
} else {
  const existing = activeStroke.changes.find(change => change.index === index);
  if (existing) existing.after = nextColor;
}
```

### Question 2 — Replay source, speed changes and Clear Board

Replay reads from `actionLog`, not `undoStack`. `actionLog` contains the currently applied edits in chronological order.

The replay loop reads `ui.speed.value` for every pixel step. Changing 1×, 2× or 4× during playback therefore changes the delay for subsequent steps without restarting the replay.

If Clear Board is clicked during replay, `clearBoard()` calls `cancelReplay(true)`. This invalidates the replay token, clears its pending timeout, restores the saved pre-replay board, and then records the clear operation as a normal undoable action. The user cannot paint or undo while replay is active, but Clear Board remains available to cancel playback safely.

## Validation checklist

- [ ] Test click and drag painting.
- [ ] Test pointer release outside the grid.
- [ ] Test Undo and Redo, including Ctrl+Z and Ctrl+Y.
- [ ] Undo, make a new edit, and confirm Redo is cleared.
- [ ] Test replay at 1×, 2× and 4×.
- [ ] Change replay speed during playback.
- [ ] Click Clear Board during playback.
- [ ] Refresh and confirm artwork and history persist.
- [ ] Check browser DevTools Console for errors.

## Screenshots

Add screenshots of the editor and a completed pixel-art example here before final submission. Suggested files:

- `docs/pixelreplay-editor.png`
![alt text](<Screenshot 2026-12-20 222905-1.png>)
- `docs/pixelreplay-artwork.png`

## Technology

HTML5 · CSS Grid · Vanilla JavaScript · Pointer Events · localStorage · request scheduling with `setTimeout`
