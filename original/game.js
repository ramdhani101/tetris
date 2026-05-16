(function () {
  "use strict";

  const COLS = 10;
  const ROWS = 20;
  const BUFFER = 2;
  const TOTAL_ROWS = ROWS + BUFFER;
  const CELL = 30;
  const LEVEL_INTERVAL_MS = 2 * 60 * 1000;
  const PREVIEW_COUNT = 3;
  const LOCK_DELAY_MS = 500;
  const DAS_MS = 170;
  const ARR_MS = 50;

  const ROTATION_KICKS = {
    I: [
      [0, 0],
      [-1, 0],
      [1, 0],
      [-2, 0],
      [2, 0],
      [-3, 0],
      [3, 0],
      [0, -1],
      [0, 1],
      [0, -2],
      [0, 2],
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ],
    default: [
      [0, 0],
      [-1, 0],
      [1, 0],
      [-2, 0],
      [2, 0],
    ],
  };

  const PIECES = {
    I: {
      color: "#22d3ee",
      shapes: [
        [[1, 1, 1, 1, 1, 1]],
        [[1], [1], [1], [1], [1], [1]],
      ],
    },
    O: { color: "#fbbf24", shapes: [[[1, 1], [1, 1]]] },
    T: {
      color: "#a78bfa",
      shapes: [
        [[0, 1, 0], [1, 1, 1], [0, 0, 0]],
        [[0, 1, 0], [0, 1, 1], [0, 1, 0]],
        [[0, 0, 0], [1, 1, 1], [0, 1, 0]],
        [[0, 1, 0], [1, 1, 0], [0, 1, 0]],
      ],
    },
    S: {
      color: "#4ade80",
      shapes: [
        [[0, 1, 1], [1, 1, 0], [0, 0, 0]],
        [[0, 1, 0], [0, 1, 1], [0, 0, 1]],
      ],
    },
    Z: {
      color: "#f87171",
      shapes: [
        [[1, 1, 0], [0, 1, 1], [0, 0, 0]],
        [[0, 0, 1], [0, 1, 1], [0, 1, 0]],
      ],
    },
    J: {
      color: "#60a5fa",
      shapes: [
        [[1, 0, 0], [1, 1, 1], [0, 0, 0]],
        [[0, 1, 1], [0, 1, 0], [0, 1, 0]],
        [[0, 0, 0], [1, 1, 1], [0, 0, 1]],
        [[0, 1, 0], [0, 1, 0], [1, 1, 0]],
      ],
    },
    L: {
      color: "#fb923c",
      shapes: [
        [[0, 0, 1], [1, 1, 1], [0, 0, 0]],
        [[1, 0, 0], [1, 0, 0], [1, 1, 0]],
        [[1, 0, 0], [1, 1, 1], [0, 0, 0]],
        [[1, 1, 0], [0, 1, 0], [0, 1, 0]],
      ],
    },
  };

  const PIECE_KEYS = Object.keys(PIECES);
  const LINE_SCORES = [0, 100, 300, 500, 800];

  (function validatePieceCellCounts() {
    for (const [name, piece] of Object.entries(PIECES)) {
      for (let i = 0; i < piece.shapes.length; i++) {
        const count = piece.shapes[i].flat().filter(Boolean).length;
        const expected = name === "I" ? 6 : 4;
        if (count !== expected) {
          throw new Error(`Bentuk ${name} rotasi ${i} punya ${count} kotak, harus ${expected}`);
        }
      }
    }
  })();
  const HIGH_SCORE_KEY = "tetris-original-highscore";

  const boardCanvas = document.getElementById("board");
  const nextCanvas = document.getElementById("next");
  const holdCanvas = document.getElementById("hold");
  const boardCtx = boardCanvas.getContext("2d");
  const nextCtx = nextCanvas.getContext("2d");
  const holdCtx = holdCanvas.getContext("2d");

  const ui = {
    score: document.getElementById("score"),
    level: document.getElementById("level"),
    lines: document.getElementById("lines"),
    highScore: document.getElementById("highScore"),
    levelTimer: document.getElementById("levelTimer"),
    status: document.getElementById("status"),
    overlay: document.getElementById("overlay"),
    overlayTitle: document.getElementById("overlayTitle"),
    overlayText: document.getElementById("overlayText"),
    overlayBtn: document.getElementById("overlayBtn"),
    btnStart: document.getElementById("btnStart"),
    btnPause: document.getElementById("btnPause"),
  };

  let grid = createGrid();
  let bag = [];
  let queue = [];
  let active = null;
  let holdType = null;
  let canHold = true;
  let score = 0;
  let lines = 0;
  let level = 1;
  let highScore = Number(localStorage.getItem(HIGH_SCORE_KEY)) || 0;
  let gameState = "idle";
  let lastTime = 0;
  let dropAccumulator = 0;
  let levelTimerRemaining = LEVEL_INTERVAL_MS;
  let lockTimer = 0;
  let clearingRows = [];
  let clearAnimTimer = 0;
  let dasDir = 0;
  let dasTimer = 0;
  let arrTimer = 0;

  ui.highScore.textContent = formatNumber(highScore);

  function createGrid() {
    return Array.from({ length: TOTAL_ROWS }, () => Array(COLS).fill(null));
  }

  function formatNumber(n) {
    return n.toLocaleString("id-ID");
  }

  function formatTimer(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  function shuffleBag() {
    const next = [...PIECE_KEYS];
    for (let i = next.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [next[i], next[j]] = [next[j], next[i]];
    }
    bag.push(...next);
  }

  function pullPiece() {
    if (bag.length === 0) shuffleBag();
    return bag.shift();
  }

  function refillQueue() {
    while (queue.length < PREVIEW_COUNT + 1) {
      queue.push(pullPiece());
    }
  }

  function dropInterval() {
    const base = Math.max(80, 1000 - (level - 1) * 85);
    return base;
  }

  function spawnPiece() {
    refillQueue();
    const type = queue.shift();
    refillQueue();
    const def = PIECES[type];
    active = {
      type,
      rotation: 0,
      x: Math.floor(COLS / 2) - Math.ceil(def.shapes[0][0].length / 2),
      y: 0,
    };
    canHold = true;
    lockTimer = 0;
    if (collides(active)) {
      endGame();
    }
  }

  function getShape(piece) {
    const def = PIECES[piece.type];
    return def.shapes[piece.rotation % def.shapes.length];
  }

  function collides(piece, offsetX = 0, offsetY = 0, rotation = piece.rotation) {
    const def = PIECES[piece.type];
    const shape = def.shapes[rotation % def.shapes.length];
    for (let r = 0; r < shape.length; r++) {
      for (let c = 0; c < shape[r].length; c++) {
        if (!shape[r][c]) continue;
        const x = piece.x + c + offsetX;
        const y = piece.y + r + offsetY;
        if (x < 0 || x >= COLS || y >= TOTAL_ROWS) return true;
        if (y >= 0 && grid[y][x]) return true;
      }
    }
    return false;
  }

  function lockPiece() {
    if (!active) return;
    const shape = getShape(active);
    const color = PIECES[active.type].color;
    for (let r = 0; r < shape.length; r++) {
      for (let c = 0; c < shape[r].length; c++) {
        if (!shape[r][c]) continue;
        const x = active.x + c;
        const y = active.y + r;
        if (y >= 0 && y < TOTAL_ROWS && x >= 0 && x < COLS) {
          grid[y][x] = color;
        }
      }
    }
    active = null;
    lockTimer = 0;
    beginLineClearIfNeeded();
  }

  function isRowFull(y) {
    if (!grid[y]) return false;
    for (let x = 0; x < COLS; x++) {
      if (!grid[y][x]) return false;
    }
    return true;
  }

  function findFullRows() {
    const full = [];
    for (let y = BUFFER; y < TOTAL_ROWS; y++) {
      if (isRowFull(y)) full.push(y);
    }
    return full;
  }

  function beginLineClearIfNeeded() {
    const full = findFullRows();
    if (full.length === 0) {
      if (gameState !== "clearing") spawnPiece();
      return;
    }
    clearingRows = full;
    clearAnimTimer = 280;
    gameState = "clearing";
  }

  function applyLineClear() {
    const count = clearingRows.length;
    if (count === 0) {
      gameState = "playing";
      spawnPiece();
      return;
    }

    const removeSet = new Set(clearingRows);
    const kept = [];
    for (let y = 0; y < grid.length; y++) {
      if (!removeSet.has(y)) kept.push(grid[y]);
    }
    for (let i = 0; i < count; i++) {
      kept.unshift(Array(COLS).fill(null));
    }
    while (kept.length < TOTAL_ROWS) {
      kept.unshift(Array(COLS).fill(null));
    }
    grid = kept.slice(0, TOTAL_ROWS);

    lines += count;
    const gained = LINE_SCORES[count] * level;
    score += gained;
    if (score > highScore) {
      highScore = score;
      localStorage.setItem(HIGH_SCORE_KEY, String(highScore));
    }
    updateHud();
    clearingRows = [];
    ui.status.textContent =
      count === 4
        ? "TETRIS! +" + formatNumber(gained)
        : count + " baris! +" + formatNumber(gained);

    const moreFull = findFullRows();
    if (moreFull.length > 0) {
      clearingRows = moreFull;
      clearAnimTimer = 280;
      gameState = "clearing";
      return;
    }

    gameState = "playing";
    spawnPiece();
  }

  function ghostY() {
    if (!active) return 0;
    let y = active.y;
    while (!collides(active, 0, y - active.y + 1)) {
      y++;
    }
    return y;
  }

  function tryMove(dx, dy) {
    if (!active || gameState !== "playing") return false;
    if (!collides(active, dx, dy)) {
      active.x += dx;
      active.y += dy;
      resetLockIfOnGround();
      return true;
    }
    return false;
  }

  function resetLockIfOnGround() {
    if (!active) return;
    if (collides(active, 0, 1)) {
      if (lockTimer === 0) lockTimer = LOCK_DELAY_MS;
    } else {
      lockTimer = 0;
    }
  }

  function tryRotate() {
    if (!active || gameState !== "playing") return;
    const def = PIECES[active.type];
    const nextRot = (active.rotation + 1) % def.shapes.length;
    const kicks = ROTATION_KICKS[active.type] || ROTATION_KICKS.default;
    for (const [kx, ky] of kicks) {
      if (!collides(active, kx, ky, nextRot)) {
        active.rotation = nextRot;
        active.x += kx;
        active.y += ky;
        resetLockIfOnGround();
        return;
      }
    }
  }

  function hardDrop() {
    if (!active || gameState !== "playing") return;
    active.y = ghostY();
    lockPiece();
  }

  function holdPiece() {
    if (!active || !canHold || gameState !== "playing") return;
    const current = active.type;
    canHold = false;
    if (holdType === null) {
      holdType = current;
      spawnPiece();
    } else {
      const swap = holdType;
      holdType = current;
      active = {
        type: swap,
        rotation: 0,
        x: Math.floor(COLS / 2) - Math.ceil(PIECES[swap].shapes[0][0].length / 2),
        y: 0,
      };
      if (collides(active)) endGame();
    }
    drawHold();
  }

  function tickLevelTimer(dt) {
    levelTimerRemaining -= dt;
    if (levelTimerRemaining <= 0) {
      level++;
      levelTimerRemaining = LEVEL_INTERVAL_MS;
      ui.status.textContent = "Level " + level + "! Kecepatan naik.";
    }
    ui.levelTimer.textContent = formatTimer(levelTimerRemaining);
  }

  function updateHud() {
    ui.score.textContent = formatNumber(score);
    ui.level.textContent = String(level);
    ui.lines.textContent = String(lines);
    ui.highScore.textContent = formatNumber(highScore);
  }

  function drawCell(ctx, x, y, color, size, alpha = 1) {
    const pad = 1;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.fillRect(x * size + pad, y * size + pad, size - pad * 2, size - pad * 2);
    ctx.fillStyle = "rgba(255,255,255,0.18)";
    ctx.fillRect(x * size + pad, y * size + pad, size - pad * 2, (size - pad * 2) * 0.35);
    ctx.globalAlpha = 1;
  }

  function drawBoard() {
    boardCtx.fillStyle = "#080a10";
    boardCtx.fillRect(0, 0, boardCanvas.width, boardCanvas.height);

    for (let y = BUFFER; y < TOTAL_ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        if (grid[y][x]) {
          const flash = clearingRows.includes(y) && clearAnimTimer % 200 > 100;
          drawCell(boardCtx, x, y - BUFFER, flash ? "#fff" : grid[y][x], CELL);
        }
      }
    }

    if (active && gameState === "playing") {
      const shape = getShape(active);
      const color = PIECES[active.type].color;
      const gy = ghostY();
      for (let r = 0; r < shape.length; r++) {
        for (let c = 0; c < shape[r].length; c++) {
          if (!shape[r][c]) continue;
          drawCell(boardCtx, active.x + c, gy + r - BUFFER, color, CELL, 0.22);
        }
      }
      for (let r = 0; r < shape.length; r++) {
        for (let c = 0; c < shape[r].length; c++) {
          if (!shape[r][c]) continue;
          drawCell(boardCtx, active.x + c, active.y + r - BUFFER, color, CELL);
        }
      }
    }
  }

  function drawPreviewQueue(ctx, canvas, pieces, cellSize) {
    ctx.fillStyle = "#1e2433";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    let slotY = 0;
    pieces.forEach((type) => {
      if (!type) return;
      const shape = PIECES[type].shapes[0];
      const color = PIECES[type].color;
      const w = shape[0].length;
      const h = shape.length;
      const box = Math.max(w, h, 4);
      const size = Math.min(cellSize, Math.floor((canvas.width - 12) / box));
      const ox = (box - w) / 2;
      const oy = (box - h) / 2;
      for (let r = 0; r < shape.length; r++) {
        for (let c = 0; c < shape[r].length; c++) {
          if (shape[r][c]) {
            drawCell(ctx, ox + c, slotY + oy + r, color, size);
          }
        }
      }
      slotY += box + 1;
    });
  }

  function drawNext() {
    drawPreviewQueue(nextCtx, nextCanvas, queue.slice(0, PREVIEW_COUNT), 24);
  }

  function drawHold() {
    holdCtx.fillStyle = "#1e2433";
    holdCtx.fillRect(0, 0, holdCanvas.width, holdCanvas.height);
    if (!holdType) return;
    drawPreviewQueue(holdCtx, holdCanvas, [holdType], 24);
  }

  function showOverlay(title, text, btnLabel, onClick) {
    ui.overlayTitle.textContent = title;
    ui.overlayText.textContent = text;
    ui.overlayBtn.textContent = btnLabel;
    ui.overlay.classList.remove("hidden");
    ui.overlayBtn.onclick = onClick;
  }

  function hideOverlay() {
    ui.overlay.classList.add("hidden");
  }

  function startGame() {
    grid = createGrid();
    bag = [];
    queue = [];
    holdType = null;
    canHold = true;
    score = 0;
    lines = 0;
    level = 1;
    levelTimerRemaining = LEVEL_INTERVAL_MS;
    dropAccumulator = 0;
    lockTimer = 0;
    clearingRows = [];
    dasDir = 0;
    gameState = "playing";
    lastTime = performance.now();
    refillQueue();
    spawnPiece();
    updateHud();
    hideOverlay();
    ui.status.textContent = "Skor hanya saat baris penuh terhapus (blok sudah menyatu).";
    drawHold();
    drawNext();
  }

  function pauseGame() {
    if (gameState !== "playing") return;
    gameState = "paused";
    showOverlay("Jeda", "Tekan P atau klik Lanjutkan", "Lanjutkan", resumeGame);
  }

  function resumeGame() {
    if (gameState !== "paused") return;
    gameState = "playing";
    lastTime = performance.now();
    hideOverlay();
    ui.status.textContent = "Lanjut bermain!";
  }

  function endGame() {
    gameState = "over";
    if (score >= highScore) {
      highScore = score;
      localStorage.setItem(HIGH_SCORE_KEY, String(highScore));
      updateHud();
    }
    showOverlay(
      "Game Over",
      "Skor: " + formatNumber(score) + " · Baris: " + lines + " · Level: " + level,
      "Main Lagi",
      startGame
    );
    ui.status.textContent = "Permainan berakhir. Tekan Mulai untuk ulang.";
  }

  function togglePause() {
    if (gameState === "playing") pauseGame();
    else if (gameState === "paused") resumeGame();
  }

  function handleInput(dt) {
    if (gameState !== "playing" || !active) return;

    if (dasDir !== 0) {
      dasTimer += dt;
      if (dasTimer >= DAS_MS) {
        arrTimer += dt;
        while (arrTimer >= ARR_MS) {
          tryMove(dasDir, 0);
          arrTimer -= ARR_MS;
        }
      }
    }

  }

  function gameLoop(now) {
    const dt = Math.min(now - lastTime, 50);
    lastTime = now;

    if (gameState === "playing") {
      tickLevelTimer(dt);
      handleInput(dt);

      dropAccumulator += dt;
      const interval = dropInterval();
      while (dropAccumulator >= interval) {
        if (!tryMove(0, 1)) {
          if (lockTimer === 0) lockTimer = LOCK_DELAY_MS;
        }
        dropAccumulator -= interval;
      }

      if (active && collides(active, 0, 1)) {
        lockTimer -= dt;
        if (lockTimer <= 0) lockPiece();
      } else {
        lockTimer = 0;
      }
    } else if (gameState === "clearing") {
      clearAnimTimer -= dt;
      if (clearAnimTimer <= 0) applyLineClear();
    }

    drawBoard();
    if (gameState !== "idle") {
      drawNext();
    }
    requestAnimationFrame(gameLoop);
  }

  const keyMap = {
    ArrowLeft: () => {
      dasDir = -1;
      if (dasTimer === 0) tryMove(-1, 0);
    },
    ArrowRight: () => {
      dasDir = 1;
      if (dasTimer === 0) tryMove(1, 0);
    },
    ArrowDown: (e) => {
      if (e.repeat) return;
      tryMove(0, 1);
    },
    ArrowUp: () => tryRotate(),
    " ": (e) => {
      e.preventDefault();
      hardDrop();
    },
    c: () => holdPiece(),
    C: () => holdPiece(),
    p: () => togglePause(),
    P: () => togglePause(),
  };

  document.addEventListener("keydown", (e) => {
    if (gameState === "idle" || gameState === "over") return;
    const fn = keyMap[e.key];
    if (fn) {
      if (e.key === " " || e.key.startsWith("Arrow")) e.preventDefault();
      fn(e);
    }
  });

  document.addEventListener("keyup", (e) => {
    if (e.key === "ArrowLeft" && dasDir === -1) {
      dasDir = 0;
      dasTimer = 0;
      arrTimer = 0;
    }
    if (e.key === "ArrowRight" && dasDir === 1) {
      dasDir = 0;
      dasTimer = 0;
      arrTimer = 0;
    }
  });

  ui.btnStart.addEventListener("click", startGame);
  ui.btnPause.addEventListener("click", togglePause);

  drawBoard();
  drawNext();
  drawHold();
  requestAnimationFrame(gameLoop);
})();
