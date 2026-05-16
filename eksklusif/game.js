(function () {
  "use strict";

  const COLS = 20;
  const ROWS = 80;
  const BUFFER = 4;
  const TOTAL_ROWS = ROWS + BUFFER;
  const CELL = 10;
  const LEVEL_INTERVAL_MS = 2 * 60 * 1000;
  const PREVIEW_COUNT = 3;
  const LOCK_DELAY_MS = 500;
  const DAS_MS = 170;
  const ARR_MS = 50;
  const BOMB_RADIUS = 2;
  const ICE_RADIUS = 2;
  const BOMB_BONUS_PER_BLOCK = 35;
  const SPECIAL_SPAWN_CHANCE = 0.05;
  const HIGH_SCORE_KEY = "tetris-eksklusif-highscore";

  const ROTATION_KICKS = {
    I: [
      [0, 0], [-1, 0], [1, 0], [-2, 0], [2, 0], [-3, 0], [3, 0],
      [0, -1], [0, 1], [0, -2], [0, 2], [-1, -1], [1, -1], [-1, 1], [1, 1],
    ],
    default: [[0, 0], [-1, 0], [1, 0], [-2, 0], [2, 0]],
  };

  const PIECES = {
    I: {
      color: "#22d3ee",
      shapes: [[[1, 1, 1, 1, 1, 1]], [[1], [1], [1], [1], [1], [1]]],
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
    BOMB: { color: "#f97316", special: "bomb", shapes: [[[1]]] },
    ICE: { color: "#38bdf8", special: "ice", shapes: [[[1]]] },
  };

  const NORMAL_KEYS = Object.keys(PIECES).filter((k) => !PIECES[k].special);
  const LINE_SCORES = [0, 100, 300, 500, 800];

  const boardCanvas = document.getElementById("board");
  const nextCanvas = document.getElementById("next");
  const holdCanvas = document.getElementById("hold");
  const boardScroll = document.getElementById("boardScroll");
  const boardCtx = boardCanvas.getContext("2d");
  const nextCtx = nextCanvas.getContext("2d");
  const holdCtx = holdCanvas.getContext("2d");

  const ui = {
    score: document.getElementById("score"),
    level: document.getElementById("level"),
    lines: document.getElementById("lines"),
    highScore: document.getElementById("highScore"),
    levelTimer: document.getElementById("levelTimer"),
    bonus: document.getElementById("bonus"),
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
  let bonusScore = 0;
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
  let fxBursts = [];

  ui.highScore.textContent = formatNumber(highScore);

  function createGrid() {
    return Array.from({ length: TOTAL_ROWS }, () => Array(COLS).fill(null));
  }

  function isSpecial(type) {
    return Boolean(PIECES[type]?.special);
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

  function inBounds(x, y) {
    return x >= 0 && x < COLS && y >= 0 && y < TOTAL_ROWS;
  }

  function shuffleBag() {
    const next = [...NORMAL_KEYS];
    for (let i = next.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [next[i], next[j]] = [next[j], next[i]];
    }
    bag.push(...next);
  }

  function pullPiece() {
    const roll = Math.random();
    if (roll < SPECIAL_SPAWN_CHANCE) return "BOMB";
    if (roll < SPECIAL_SPAWN_CHANCE * 2) return "ICE";
    if (bag.length === 0) shuffleBag();
    return bag.shift();
  }

  function refillQueue() {
    while (queue.length < PREVIEW_COUNT + 1) queue.push(pullPiece());
  }

  function dropInterval() {
    return Math.max(60, 950 - (level - 1) * 70);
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
    if (collides(active)) endGame();
    scrollToActive();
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

  function forEachCellInRadius(cx, cy, radius, fn) {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (inBounds(x, y)) fn(x, y);
      }
    }
  }

  function triggerBomb(cx, cy) {
    let destroyed = 0;
    forEachCellInRadius(cx, cy, BOMB_RADIUS, (x, y) => {
      if (grid[y][x]) {
        grid[y][x] = null;
        destroyed++;
        fxBursts.push({ x, y, t: 320, kind: "bomb" });
      }
    });
    const bonus = destroyed * BOMB_BONUS_PER_BLOCK * level;
    bonusScore += bonus;
    score += bonus;
    if (score > highScore) {
      highScore = score;
      localStorage.setItem(HIGH_SCORE_KEY, String(highScore));
    }
    updateHud();
    ui.status.textContent =
      destroyed > 0
        ? `💣 Bom! +${formatNumber(bonus)} (${destroyed} blok hancur)`
        : "💣 Bom meledak!";
  }

  function triggerIce(cx, cy) {
    let frozen = 0;
    forEachCellInRadius(cx, cy, ICE_RADIUS, (x, y) => {
      const cell = grid[y][x];
      if (cell && !cell.frozen) {
        cell.frozen = true;
        frozen++;
        fxBursts.push({ x, y, t: 400, kind: "ice" });
      }
    });
    ui.status.textContent =
      frozen > 0
        ? `❄ Bom es! ${frozen} blok membeku — hapus 1 baris penuh untuk mencairkan`
        : "❄ Bom es — tidak ada blok di sekitar";
  }

  function meltAllIce() {
    let melted = 0;
    for (let y = BUFFER; y < TOTAL_ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        if (grid[y][x]?.frozen) {
          grid[y][x].frozen = false;
          melted++;
        }
      }
    }
    return melted;
  }

  function lockPiece() {
    if (!active) return;
    const type = active.type;

    if (type === "BOMB") {
      const cx = active.x;
      const cy = active.y;
      active = null;
      lockTimer = 0;
      triggerBomb(cx, cy);
      beginLineClearIfNeeded();
      return;
    }

    if (type === "ICE") {
      const cx = active.x;
      const cy = active.y;
      active = null;
      lockTimer = 0;
      triggerIce(cx, cy);
      beginLineClearIfNeeded();
      return;
    }

    const shape = getShape(active);
    const color = PIECES[type].color;
    for (let r = 0; r < shape.length; r++) {
      for (let c = 0; c < shape[r].length; c++) {
        if (!shape[r][c]) continue;
        const x = active.x + c;
        const y = active.y + r;
        if (inBounds(x, y)) grid[y][x] = { color, frozen: false };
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
    while (kept.length < TOTAL_ROWS) kept.unshift(Array(COLS).fill(null));
    grid = kept.slice(0, TOTAL_ROWS);

    lines += count;
    const gained = LINE_SCORES[count] * level;
    score += gained;
    const melted = meltAllIce();
    if (score > highScore) {
      highScore = score;
      localStorage.setItem(HIGH_SCORE_KEY, String(highScore));
    }
    updateHud();
    clearingRows = [];
    let msg =
      count === 4
        ? "TETRIS! +" + formatNumber(gained)
        : count + " baris! +" + formatNumber(gained);
    if (melted > 0) msg += " · Es mencair (" + melted + ")";
    ui.status.textContent = msg;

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
    while (!collides(active, 0, y - active.y + 1)) y++;
    return y;
  }

  function tryMove(dx, dy) {
    if (!active || gameState !== "playing") return false;
    if (!collides(active, dx, dy)) {
      active.x += dx;
      active.y += dy;
      resetLockIfOnGround();
      scrollToActive();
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
    if (!active || gameState !== "playing" || isSpecial(active.type)) return;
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
    if (!active || !canHold || gameState !== "playing" || isSpecial(active.type)) return;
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
    ui.bonus.textContent = formatNumber(bonusScore);
  }

  function scrollToActive() {
    if (!boardScroll) return;
    const targetY = active ? Math.max(0, (active.y - BUFFER) * CELL - boardScroll.clientHeight * 0.35) : boardScroll.scrollHeight;
    boardScroll.scrollTop = Math.min(targetY, boardScroll.scrollHeight - boardScroll.clientHeight);
  }

  function drawCell(ctx, x, y, color, size, alpha = 1, frozen = false) {
    const pad = 1;
    const px = x * size + pad;
    const py = y * size + pad;
    const s = size - pad * 2;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.fillRect(px, py, s, s);
    ctx.fillStyle = "rgba(255,255,255,0.18)";
    ctx.fillRect(px, py, s, s * 0.35);
    if (frozen) {
      ctx.fillStyle = "rgba(186, 230, 253, 0.55)";
      ctx.fillRect(px, py, s, s);
      ctx.strokeStyle = "rgba(224, 242, 254, 0.9)";
      ctx.lineWidth = 1;
      ctx.strokeRect(px + 0.5, py + 0.5, s - 1, s - 1);
    }
    ctx.globalAlpha = 1;
  }

  function drawSpecialMarker(ctx, x, y, type, size) {
    const cx = x * size + size / 2;
    const cy = y * size + size / 2;
    ctx.font = `bold ${Math.floor(size * 0.65)}px Outfit, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = type === "BOMB" ? "#fff7ed" : "#f0f9ff";
    ctx.fillText(type === "BOMB" ? "💣" : "❄", cx, cy);
  }

  function drawBoard() {
    boardCtx.fillStyle = "#080a10";
    boardCtx.fillRect(0, 0, boardCanvas.width, boardCanvas.height);

    for (let y = BUFFER; y < TOTAL_ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const cell = grid[y][x];
        if (!cell) continue;
        const flash = clearingRows.includes(y) && clearAnimTimer % 200 > 100;
        drawCell(boardCtx, x, y - BUFFER, flash ? "#fff" : cell.color, CELL, 1, cell.frozen);
      }
    }

    for (const fx of fxBursts) {
      const alpha = fx.t / 400;
      const col = fx.kind === "bomb" ? `rgba(251, 146, 60, ${alpha})` : `rgba(125, 211, 252, ${alpha})`;
      boardCtx.fillStyle = col;
      boardCtx.fillRect(fx.x * CELL, (fx.y - BUFFER) * CELL, CELL, CELL);
    }

    if (active && (gameState === "playing" || gameState === "clearing")) {
      const shape = getShape(active);
      const color = PIECES[active.type].color;
      const gy = ghostY();
      if (!isSpecial(active.type)) {
        for (let r = 0; r < shape.length; r++) {
          for (let c = 0; c < shape[r].length; c++) {
            if (!shape[r][c]) continue;
            drawCell(boardCtx, active.x + c, gy + r - BUFFER, color, CELL, 0.2);
          }
        }
      }
      for (let r = 0; r < shape.length; r++) {
        for (let c = 0; c < shape[r].length; c++) {
          if (!shape[r][c]) continue;
          const px = active.x + c;
          const py = active.y + r - BUFFER;
          if (isSpecial(active.type)) {
            drawCell(boardCtx, px, py, color, CELL);
            drawSpecialMarker(boardCtx, px, py, active.type, CELL);
          } else {
            drawCell(boardCtx, px, py, color, CELL);
          }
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
      const def = PIECES[type];
      const shape = def.shapes[0];
      const w = shape[0].length;
      const h = shape.length;
      const box = Math.max(w, h, 4);
      const size = Math.min(cellSize, Math.floor((canvas.width - 12) / box));
      const ox = (box - w) / 2;
      const oy = (box - h) / 2;
      for (let r = 0; r < shape.length; r++) {
        for (let c = 0; c < shape[r].length; c++) {
          if (shape[r][c]) {
            drawCell(ctx, ox + c, slotY + oy + r, def.color, size);
            if (isSpecial(type)) drawSpecialMarker(ctx, ox + c, slotY + oy + r, type, size);
          }
        }
      }
      slotY += box + 1;
    });
  }

  function drawNext() {
    drawPreviewQueue(nextCtx, nextCanvas, queue.slice(0, PREVIEW_COUNT), 20);
  }

  function drawHold() {
    holdCtx.fillStyle = "#1e2433";
    holdCtx.fillRect(0, 0, holdCanvas.width, holdCanvas.height);
    if (!holdType) return;
    drawPreviewQueue(holdCtx, holdCanvas, [holdType], 20);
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
    bonusScore = 0;
    lines = 0;
    level = 1;
    levelTimerRemaining = LEVEL_INTERVAL_MS;
    dropAccumulator = 0;
    lockTimer = 0;
    clearingRows = [];
    fxBursts = [];
    dasDir = 0;
    gameState = "playing";
    lastTime = performance.now();
    refillQueue();
    spawnPiece();
    updateHud();
    hideOverlay();
    ui.status.textContent = "💣 Bom & ❄ bom es muncul acak · Skor baris + bonus hancur";
    drawHold();
    drawNext();
    if (boardScroll) boardScroll.scrollTop = boardScroll.scrollHeight;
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
      "Skor: " + formatNumber(score) + " · Bonus bom: " + formatNumber(bonusScore),
      "Main Lagi",
      startGame
    );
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
    fxBursts = fxBursts.filter((f) => {
      f.t -= dt;
      return f.t > 0;
    });

    if (gameState === "playing") {
      tickLevelTimer(dt);
      handleInput(dt);
      dropAccumulator += dt;
      const interval = dropInterval();
      while (dropAccumulator >= interval) {
        if (!tryMove(0, 1) && lockTimer === 0) lockTimer = LOCK_DELAY_MS;
        dropAccumulator -= interval;
      }
      if (active && collides(active, 0, 1)) {
        lockTimer -= dt;
        if (lockTimer <= 0) lockPiece();
      } else {
        lockTimer = 0;
      }
      scrollToActive();
    } else if (gameState === "clearing") {
      clearAnimTimer -= dt;
      if (clearAnimTimer <= 0) applyLineClear();
    }

    drawBoard();
    if (gameState !== "idle") drawNext();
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
