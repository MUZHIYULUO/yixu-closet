/*
 * 衣序 · 轻量本机纯色照片抠图（cutout.js）
 * 全部在本地 Canvas 完成，不联网；原图保留在 item.photo，透明 PNG 存入 item.cutout。
 * 自动去底：从图片边界采样背景色，仅对与边界连通的近似背景像素做透明（4 邻域洪泛）。
 * 预览修边：自动去底、撤销、手动擦除/恢复笔刷，应用后供卡片、详情与搭配使用。
 */
(() => {
  'use strict';
  const store = window.wardrobeStore;
  const MAX_EDGE = 800;
  const BG_TOLERANCE = 42;
  const MAX_UNDO = 10;

  let bindings = null;
  let tools = null;
  let dialog = null;
  let cutoutShell = null;
  let canvas = null;
  let ctx = null;
  let viewport = null;
  let zoomValueEl = null;
  let origData = null;
  let undoStack = [];
  let mode = 'erase';
  let brushSize = 32;
  const MIN_VIEW_ZOOM = 1;
  const MAX_VIEW_ZOOM = 8;
  const ZOOM_STEP = 1.25;
  let viewZoom = 1;
  let viewTx = 0;
  let viewTy = 0;
  let baseW = 0;
  let baseH = 0;
  let activePointers = new Map();
  let stroke = null;
  let gesture = null;
  let applyCallback = null;
  let currentScale = 1;
  let openToken = 0;
  let fitBound = false;
  let activeSyncAllowed = false;
  let trimEnabled = false;
  let trimPlan = null;
  let trimPreview = null;
  let trimStatusEl = null;
  let trimBtn = null;
  let restoreBtn = null;

  function loadImage(url) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('图片解码失败'));
      img.src = url;
    });
  }

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  function drawImageToCanvas(img, maxEdge) {
    const w0 = img.naturalWidth || img.width || 1;
    const h0 = img.naturalHeight || img.height || 1;
    const scale = Math.min(1, maxEdge / Math.max(w0, h0));
    const w = Math.max(1, Math.round(w0 * scale));
    const h = Math.max(1, Math.round(h0 * scale));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const cx = c.getContext('2d', { willReadFrequently: true });
    cx.drawImage(img, 0, 0, w, h);
    return { canvas: c, ctx: cx, width: w, height: h };
  }

  // 仅去除与边界连通的背景色区域；内部同色区域保留。
  function autoCutout(originalImageData, width, height) {
    const src = originalImageData.data;
    const out = new ImageData(new Uint8ClampedArray(src), width, height);
    const data = out.data;
    const n = width * height;
    const buckets = new Map();
    function sample(x, y) {
      const i = (y * width + x) * 4;
      const r = src[i], g = src[i + 1], b = src[i + 2], a = src[i + 3];
      if (a < 12) return;
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      let bucket = buckets.get(key);
      if (!bucket) { bucket = { count: 0, r: 0, g: 0, b: 0 }; buckets.set(key, bucket); }
      bucket.count += 1; bucket.r += r; bucket.g += g; bucket.b += b;
    }
    for (let x = 0; x < width; x++) { sample(x, 0); sample(x, height - 1); }
    for (let y = 1; y < height - 1; y++) { sample(0, y); sample(width - 1, y); }
    let best = null;
    for (const bucket of buckets.values()) {
      if (!best || bucket.count > best.count) best = bucket;
    }
    if (!best) return out;
    const bgR = best.r / best.count, bgG = best.g / best.count, bgB = best.b / best.count;
    const tol2 = BG_TOLERANCE * BG_TOLERANCE;
    function isBg(i) {
      const dr = src[i] - bgR, dg = src[i + 1] - bgG, db = src[i + 2] - bgB;
      if (src[i + 3] < 16) return true;
      return dr * dr + dg * dg + db * db <= tol2;
    }
    const visited = new Uint8Array(n);
    const queue = new Int32Array(n);
    let head = 0, tail = 0;
    function push(idx) {
      if (visited[idx]) return;
      const i = idx * 4;
      if (!isBg(i)) return;
      visited[idx] = 1;
      queue[tail++] = idx;
    }
    for (let x = 0; x < width; x++) { push(x); push((height - 1) * width + x); }
    for (let y = 1; y < height - 1; y++) { push(y * width); push(y * width + width - 1); }
    while (head < tail) {
      const idx = queue[head++];
      data[idx * 4 + 3] = 0;
      const x = idx % width, y = (idx - x) / width;
      if (x > 0) push(idx - 1);
      if (x < width - 1) push(idx + 1);
      if (y > 0) push(idx - width);
      if (y < height - 1) push(idx + width);
    }
    return out;
  }

  function ensureTools() {
    if (tools) return tools;
    const note = document.getElementById('photoNote');
    if (!note || !note.parentNode) return null;
    tools = document.createElement('div');
    tools.id = 'cutoutTools';
    tools.className = 'cutout-tools';
    tools.hidden = true;
    tools.innerHTML = '<button type="button" id="cutoutAutoBtn" class="pale-btn"><span>去背景</span></button>'
      + '<button type="button" id="cutoutEditBtn" class="pale-btn" hidden><span>编辑抠图</span></button>'
      + '<button type="button" id="cutoutRemoveBtn" class="pale-btn" hidden><span>还原原图</span></button>';
    note.after(tools);
    tools.querySelector('#cutoutAutoBtn').onclick = () => openEditorDialog();
    tools.querySelector('#cutoutEditBtn').onclick = () => openEditorDialog();
    tools.querySelector('#cutoutRemoveBtn').onclick = () => {
      if (!bindings) return;
      bindings.setCutout('');
      update();
    };
    return tools;
  }

  function update() {
    if (!bindings) return;
    const box = ensureTools();
    if (!box) return;
    const photo = bindings.getPhoto() || '';
    const cutout = bindings.getCutout() || '';
    const usable = Boolean(photo) && !photo.startsWith('sample:');
    box.hidden = !usable;
    if (!usable) return;
    const autoBtn = box.querySelector('#cutoutAutoBtn');
    const editBtn = box.querySelector('#cutoutEditBtn');
    const removeBtn = box.querySelector('#cutoutRemoveBtn');
    autoBtn.hidden = Boolean(cutout);
    autoBtn.querySelector('span').textContent = '去背景';
    editBtn.hidden = !cutout;
    removeBtn.hidden = !cutout;
  }

  function bind(options) {
    bindings = options;
    update();
  }

  function ensureDialog() {
    if (dialog) return dialog;
    dialog = document.createElement('dialog');
    dialog.id = 'cutoutDialog';
    dialog.className = 'cutout-dialog';
    dialog.setAttribute('aria-labelledby', 'cutoutTitle');
    dialog.innerHTML = `
      <div class="dialog-head"><h2 id="cutoutTitle">抠图预览与修边</h2><button type="button" class="icon-btn" data-close aria-label="关闭">×</button></div>
      <div class="cutout-scroll">
        <p class="note cutout-tip">自动去掉与画面边界连通的纯色背景；可双指缩放/平移或点「拖动」查看细节，切换「擦除 / 恢复」涂抹修边，原图会保留。</p>
        <div class="cutout-stage">
          <div id="cutoutTrimPreviewBox" class="cutout-trim-preview" aria-hidden="true">
            <span>效果预览</span>
            <canvas id="cutoutTrimPreview" width="120" height="90"></canvas>
          </div>
          <div id="cutoutViewport" class="cutout-viewport">
            <canvas id="cutoutCanvas" aria-label="抠图预览画布"></canvas>
          </div>
        </div>
        <div class="cutout-view-tools" role="group" aria-label="缩放与视图">
          <button type="button" id="cutoutZoomOut" aria-label="缩小" title="缩小">−</button>
          <span id="cutoutZoomValue" class="cutout-zoom-value" aria-live="polite">1.0×</span>
          <button type="button" id="cutoutZoomIn" aria-label="放大" title="放大">+</button>
          <button type="button" id="cutoutZoomReset" title="适应窗口并复位到 1×" aria-label="适应/复位视图">适应</button>
        </div>
        <div class="cutout-trim-bar" role="group" aria-label="裁掉留白">
          <button type="button" id="cutoutTrimBtn" aria-pressed="false">裁掉留白</button>
          <button type="button" id="cutoutRestoreBtn" disabled>恢复原尺寸</button>
          <span id="cutoutTrimStatus" class="cutout-trim-status" role="status">原尺寸</span>
        </div>
        <div class="cutout-toolbar">
          <div class="cutout-primary-tools">
            <button type="button" id="cutoutAuto" class="pale-btn">重新自动去底</button>
            <button type="button" id="cutoutUndo" class="pale-btn">撤销</button>
          </div>
          <div class="cutout-options-row">
            <div class="cutout-modes" role="group" aria-label="修边模式">
              <button type="button" id="cutoutModeErase" class="active" aria-pressed="true">擦除</button>
              <button type="button" id="cutoutModeRestore" aria-pressed="false">恢复</button>
              <button type="button" id="cutoutModePan" aria-pressed="false">拖动</button>
            </div>
            <label class="cutout-brush"><span>笔刷</span><input type="range" id="cutoutBrush" min="8" max="90" step="2" value="32" aria-label="笔刷大小"><output id="cutoutBrushValue" for="cutoutBrush">32</output></label>
          </div>
        </div>
        <p id="cutoutHint" class="note cutout-hint" role="status"></p>
      </div>
      <label id="cutoutSyncRow" class="cutout-sync" hidden>
        <input type="checkbox" id="cutoutSyncWardrobe">
        <span id="cutoutSyncLabel">点应用即同步到衣橱，取消搭配不会撤销同步</span>
      </label>
      <div class="actions">
        <button type="button" id="cutoutCancel">取消</button>
        <button type="button" id="cutoutApply" class="primary">应用抠图</button>
      </div>`;
    document.body.appendChild(dialog);
    if (window.YixuEditorShell) {
      cutoutShell = window.YixuEditorShell.init(dialog, {
        container: dialog.querySelector('.cutout-scroll'),
        canvasNodes: [dialog.querySelector('.cutout-stage'), dialog.querySelector('.cutout-view-tools'), dialog.querySelector('.cutout-trim-bar')],
        toolsNodes: [dialog.querySelector('.cutout-tip'), dialog.querySelector('.cutout-toolbar'), dialog.querySelector('#cutoutHint')],
        ratio: 60,
        onLayout: () => requestAnimationFrame(fitCanvas),
        onFullscreen: (on, refs) => {
          const tip = dialog.querySelector('.cutout-tip');
          const toolbar = dialog.querySelector('.cutout-toolbar');
          const hint = dialog.querySelector('#cutoutHint');
          if (on) {
            if (toolbar) refs.canvasPane.appendChild(toolbar);
            if (hint) refs.canvasPane.appendChild(hint);
          } else {
            if (tip && toolbar) tip.after(toolbar);
            if (toolbar && hint) toolbar.after(hint);
          }
          requestAnimationFrame(fitCanvas);
        },
      });
    }
    canvas = dialog.querySelector('#cutoutCanvas');
    ctx = canvas.getContext('2d', { willReadFrequently: true });
    viewport = dialog.querySelector('#cutoutViewport');
    zoomValueEl = dialog.querySelector('#cutoutZoomValue');
    trimPreview = dialog.querySelector('#cutoutTrimPreview');
    trimStatusEl = dialog.querySelector('#cutoutTrimStatus');
    trimBtn = dialog.querySelector('#cutoutTrimBtn');
    restoreBtn = dialog.querySelector('#cutoutRestoreBtn');
    dialog.querySelector('[data-close]').onclick = () => dialog.close();
    dialog.querySelector('#cutoutCancel').onclick = () => dialog.close();
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right ||
          event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
    });
    dialog.querySelector('#cutoutAuto').onclick = () => runAuto();
    dialog.querySelector('#cutoutUndo').onclick = () => undo();
    dialog.querySelector('#cutoutModeErase').onclick = () => setMode('erase');
    dialog.querySelector('#cutoutModeRestore').onclick = () => setMode('restore');
    dialog.querySelector('#cutoutModePan').onclick = () => setMode('pan');
    dialog.querySelector('#cutoutZoomOut').onclick = () => zoomViewBy(1 / ZOOM_STEP);
    dialog.querySelector('#cutoutZoomIn').onclick = () => zoomViewBy(ZOOM_STEP);
    dialog.querySelector('#cutoutZoomReset').onclick = () => resetViewState();
    if (trimBtn) trimBtn.onclick = () => applyTrimAction();
    if (restoreBtn) restoreBtn.onclick = () => restoreOriginalSize();
    dialog.querySelector('#cutoutBrush').oninput = event => {
      brushSize = Number(event.target.value) || 32;
      const output = dialog.querySelector('#cutoutBrushValue');
      if (output) output.textContent = String(brushSize);
    };
    dialog.querySelector('#cutoutApply').onclick = () => apply();
    if (viewport) viewport.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerFinish);
    canvas.addEventListener('pointercancel', onPointerFinish);
    canvas.addEventListener('lostpointercapture', onPointerFinish);
    dialog.addEventListener('close', () => {
      openToken += 1;
      activeSyncAllowed = false;
      clearInteraction();
      resetViewState();
      applyCallback = null; undoStack = [];
      trimEnabled = false;
      trimPlan = null;
      if (trimBtn) { trimBtn.setAttribute('aria-pressed', 'false'); trimBtn.disabled = false; }
      if (restoreBtn) restoreBtn.disabled = true;
      if (trimStatusEl) trimStatusEl.textContent = '原尺寸';
      if (trimPreview) {
        const pctx = trimPreview.getContext('2d');
        if (pctx) pctx.clearRect(0, 0, trimPreview.width, trimPreview.height);
      }
      if (dialog.querySelector('#cutoutHint')) dialog.querySelector('#cutoutHint').textContent = '';
    });
    if (!fitBound) {
      fitBound = true;
      window.addEventListener('resize', () => {
        if (dialog && dialog.open) requestAnimationFrame(fitCanvas);
      });
      window.addEventListener('orientationchange', () => {
        if (dialog && dialog.open) setTimeout(() => requestAnimationFrame(fitCanvas), 120);
      });
    }
    return dialog;
  }

  function setHint(text) {
    const el = dialog && dialog.querySelector('#cutoutHint');
    if (el) el.textContent = text || '';
  }

  function setMode(next) {
    mode = next === 'restore' ? 'restore' : next === 'pan' ? 'pan' : 'erase';
    const erase = dialog.querySelector('#cutoutModeErase');
    const restore = dialog.querySelector('#cutoutModeRestore');
    const pan = dialog.querySelector('#cutoutModePan');
    erase.classList.toggle('active', mode === 'erase');
    restore.classList.toggle('active', mode === 'restore');
    if (pan) {
      pan.classList.toggle('active', mode === 'pan');
      pan.setAttribute('aria-pressed', String(mode === 'pan'));
    }
    erase.setAttribute('aria-pressed', String(mode === 'erase'));
    restore.setAttribute('aria-pressed', String(mode === 'restore'));
    if (viewport) viewport.classList.toggle('mode-pan', mode === 'pan');
  }

  function updateUndoButton() {
    const btn = dialog && dialog.querySelector('#cutoutUndo');
    if (btn) btn.disabled = !undoStack.length;
  }

  function pushUndo(snapshot) {
    if (!canvas) return;
    try {
      undoStack.push(snapshot || ctx.getImageData(0, 0, canvas.width, canvas.height));
      if (undoStack.length > MAX_UNDO) undoStack.shift();
      updateUndoButton();
    } catch { /* 忽略快照失败 */ }
  }

  function undo() {
    if (!undoStack.length) return;
    const snap = undoStack.pop();
    if (ctx && canvas) ctx.putImageData(snap, 0, 0);
    setHint(undoStack.length ? '已撤销上一步修边' : '已回到初始抠图');
    updateUndoButton();
    renderTrimPreview();
  }

  function runAuto() {
    if (!origData || !canvas) return;
    pushUndo();
    const cut = autoCutout(origData, canvas.width, canvas.height);
    ctx.putImageData(cut, 0, 0);
    setHint('已自动去底；可用「擦除 / 恢复」继续修边');
    renderTrimPreview();
  }

  function mapPoint(event) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / Math.max(1, rect.width);
    const scaleY = canvas.height / Math.max(1, rect.height);
    return {
      x: clamp((event.clientX - rect.left) * scaleX, 0, canvas.width - 1),
      y: clamp((event.clientY - rect.top) * scaleY, 0, canvas.height - 1),
    };
  }

  function paintCircle(px, py) {
    const radius = Math.max(2, brushSize / 2 * (canvas.width / Math.max(1, canvas.getBoundingClientRect().width || canvas.width)));
    const x0 = Math.max(0, Math.floor(px - radius)), x1 = Math.min(canvas.width - 1, Math.ceil(px + radius));
    const y0 = Math.max(0, Math.floor(py - radius)), y1 = Math.min(canvas.height - 1, Math.ceil(py + radius));
    if (x1 < x0 || y1 < y0) return;
    const image = ctx.getImageData(x0, y0, x1 - x0 + 1, y1 - y0 + 1);
    const data = image.data;
    const r2 = radius * radius;
    const ow = canvas.width;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x - px, dy = y - py;
        if (dx * dx + dy * dy > r2) continue;
        const local = ((y - y0) * (x1 - x0 + 1) + (x - x0)) * 4;
        if (mode === 'erase') {
          data[local + 3] = 0;
        } else {
          const orig = (y * ow + x) * 4;
          data[local] = origData.data[orig];
          data[local + 1] = origData.data[orig + 1];
          data[local + 2] = origData.data[orig + 2];
          data[local + 3] = origData.data[orig + 3];
        }
      }
    }
    ctx.putImageData(image, x0, y0);
  }

  function paintSegment(a, b) {
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const steps = Math.max(1, Math.ceil(dist / 2));
    for (let i = 1; i <= steps; i++) {
      paintCircle(a.x + (b.x - a.x) * i / steps, a.y + (b.y - a.y) * i / steps);
    }
  }

  function applyViewTransform() {
    if (!canvas || !viewport) return;
    const W = viewport.clientWidth || baseW || canvas.clientWidth || 1;
    const H = viewport.clientHeight || baseH || canvas.clientHeight || 1;
    if (viewZoom <= MIN_VIEW_ZOOM + 0.0001) {
      viewZoom = 1; viewTx = 0; viewTy = 0;
    } else {
      const minX = W - W * viewZoom;
      const minY = H - H * viewZoom;
      viewTx = clamp(viewTx, minX, 0);
      viewTy = clamp(viewTy, minY, 0);
    }
    canvas.style.transform = 'translate(' + viewTx.toFixed(2) + 'px, ' + viewTy.toFixed(2) + 'px) scale(' + viewZoom.toFixed(4) + ')';
    viewport.classList.toggle('is-zoomed', viewZoom > 1.0001);
    viewport.classList.toggle('mode-pan', mode === 'pan');
    if (zoomValueEl) zoomValueEl.textContent = viewZoom.toFixed(1) + '×';
    const outBtn = dialog && dialog.querySelector('#cutoutZoomOut');
    const inBtn = dialog && dialog.querySelector('#cutoutZoomIn');
    if (outBtn) outBtn.disabled = viewZoom <= MIN_VIEW_ZOOM + 0.001;
    if (inBtn) inBtn.disabled = viewZoom >= MAX_VIEW_ZOOM - 0.001;
  }

  function resetViewState() {
    viewZoom = 1;
    viewTx = 0;
    viewTy = 0;
    if (canvas) canvas.style.transform = 'translate(0px, 0px) scale(1)';
    if (viewport) {
      viewport.classList.remove('is-zoomed');
      viewport.classList.toggle('mode-pan', mode === 'pan');
    }
    if (zoomValueEl) zoomValueEl.textContent = '1.0×';
    const outBtn = dialog && dialog.querySelector('#cutoutZoomOut');
    const inBtn = dialog && dialog.querySelector('#cutoutZoomIn');
    if (outBtn) outBtn.disabled = true;
    if (inBtn) inBtn.disabled = false;
  }

  function zoomViewTo(nextZoom, clientX, clientY) {
    if (!canvas || !viewport || !canvas.width) return;
    const z0 = viewZoom;
    const nz = clamp(nextZoom, MIN_VIEW_ZOOM, MAX_VIEW_ZOOM);
    if (Math.abs(nz - z0) < 0.0001) return;
    const rect = viewport.getBoundingClientRect();
    const ax = Number.isFinite(clientX) ? clientX : rect.left + rect.width / 2;
    const ay = Number.isFinite(clientY) ? clientY : rect.top + rect.height / 2;
    const mx = ax - rect.left;
    const my = ay - rect.top;
    const bx = (mx - viewTx) / z0;
    const by = (my - viewTy) / z0;
    if (nz <= MIN_VIEW_ZOOM + 0.0001) {
      viewZoom = 1; viewTx = 0; viewTy = 0;
    } else {
      viewZoom = nz;
      viewTx = mx - bx * nz;
      viewTy = my - by * nz;
    }
    applyViewTransform();
  }

  function zoomViewBy(factor) {
    if (!canvas || !viewport) return;
    zoomViewTo(viewZoom * factor);
  }

  function onWheel(event) {
    if (!dialog || !dialog.open || !canvas || !origData) return;
    if (!event.deltaY) return;
    event.preventDefault();
    zoomViewTo(viewZoom * (event.deltaY < 0 ? 1.15 : 1 / 1.15), event.clientX, event.clientY);
  }

  function clearInteraction() {
    activePointers.clear();
    stroke = null;
    gesture = null;
  }

  function pointers() {
    return [...activePointers.entries()].slice(0, 2).map(([id, point]) => ({ id, ...point }));
  }

  function beginStrokePaint() {
    if (!stroke || stroke.started || !canvas || !ctx) return;
    const snapshot = ctx.getImageData(0, 0, canvas.width, canvas.height);
    pushUndo(snapshot);
    stroke.snapshot = snapshot;
    stroke.started = true;
    paintCircle(stroke.start.x, stroke.start.y);
  }

  function cancelStroke(restore) {
    if (!stroke) return;
    if (restore && stroke.started) {
      if (undoStack.length && undoStack[undoStack.length - 1] === stroke.snapshot) undoStack.pop();
      if (stroke.snapshot && ctx) ctx.putImageData(stroke.snapshot, 0, 0);
      updateUndoButton();
      setHint('已取消本次修边');
    }
    stroke = null;
  }

  function startPinch() {
    if (!viewport) return;
    const pts = pointers();
    if (pts.length < 2) return;
    const rect = viewport.getBoundingClientRect();
    const midX = (pts[0].x + pts[1].x) / 2 - rect.left;
    const midY = (pts[0].y + pts[1].y) / 2 - rect.top;
    gesture = {
      type: 'pinch',
      startDist: Math.max(1, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)),
      startZoom: viewZoom,
      anchorBase: { x: (midX - viewTx) / viewZoom, y: (midY - viewTy) / viewZoom },
    };
  }

  function onPointerDown(event) {
    if (!canvas || !origData || !viewport) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (activePointers.size >= 2) return;
    event.preventDefault();
    activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY, pointerType: event.pointerType || '' });
    try { canvas.setPointerCapture(event.pointerId); } catch { /* ignore */ }
    if (activePointers.size === 2) {
      cancelStroke(true);
      startPinch();
      return;
    }
    if (mode === 'pan') {
      gesture = {
        type: 'pan',
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        startTx: viewTx,
        startTy: viewTy,
      };
      return;
    }
    const point = mapPoint(event);
    stroke = { pointerId: event.pointerId, start: point, last: point, started: false, snapshot: null };
  }

  function onPointerMove(event) {
    const tracked = activePointers.get(event.pointerId);
    if (!tracked || !canvas || !viewport) return;
    tracked.x = event.clientX;
    tracked.y = event.clientY;
    if (gesture && gesture.type === 'pinch') {
      if (event.cancelable) event.preventDefault();
      const pts = pointers();
      if (pts.length < 2) return;
      const dist = Math.max(1, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y));
      const rect = viewport.getBoundingClientRect();
      const midX = (pts[0].x + pts[1].x) / 2 - rect.left;
      const midY = (pts[0].y + pts[1].y) / 2 - rect.top;
      const nz = clamp(gesture.startZoom * (dist / gesture.startDist), MIN_VIEW_ZOOM, MAX_VIEW_ZOOM);
      if (nz <= MIN_VIEW_ZOOM + 0.0001) {
        viewZoom = 1; viewTx = 0; viewTy = 0;
      } else {
        viewZoom = nz;
        viewTx = midX - gesture.anchorBase.x * nz;
        viewTy = midY - gesture.anchorBase.y * nz;
      }
      applyViewTransform();
      return;
    }
    if (gesture && gesture.type === 'pan') {
      if (gesture.pointerId !== event.pointerId) return;
      if (event.cancelable) event.preventDefault();
      viewTx = gesture.startTx + (event.clientX - gesture.startX);
      viewTy = gesture.startTy + (event.clientY - gesture.startY);
      applyViewTransform();
      return;
    }
    if (mode === 'pan' || !origData) return;
    if (!stroke || stroke.pointerId !== event.pointerId || activePointers.size !== 1) return;
    if (event.cancelable) event.preventDefault();
    if (!stroke.started) beginStrokePaint();
    const next = mapPoint(event);
    paintSegment(stroke.last, next);
    stroke.last = next;
  }

  function onPointerFinish(event) {
    const tracked = activePointers.has(event.pointerId);
    if (!tracked && !(stroke && stroke.pointerId === event.pointerId)) return;
    activePointers.delete(event.pointerId);
    try { if (canvas && canvas.hasPointerCapture && canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
    if (gesture) {
      if (gesture.type === 'pinch') {
        if (activePointers.size < 2) gesture = null;
        return;
      }
      if (gesture.type === 'pan' && gesture.pointerId === event.pointerId) {
        gesture = null;
        return;
      }
    }
    if (stroke && stroke.pointerId === event.pointerId) {
      if (activePointers.size === 0) {
        if (!stroke.started && event.type !== 'pointercancel') {
          beginStrokePaint();
          paintCircle(stroke.start.x, stroke.start.y);
        }
        stroke = null;
        if (event.type !== 'pointercancel') setHint('已修边，可继续涂抹或撤销');
        renderTrimPreview();
      } else {
        cancelStroke(true);
      }
    }
    if (activePointers.size === 0) gesture = null;
  }

  function fitCanvas() {
    if (!dialog || !canvas || !dialog.open || !canvas.width) return;
    const stage = dialog.querySelector('.cutout-stage');
    if (!stage) return;
    const style = window.getComputedStyle(stage);
    const padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
    const availW = Math.max(120, stage.clientWidth - padX - 2);
    const padY = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
    const availH = Math.max(100, stage.clientHeight ? stage.clientHeight - padY - 2 : window.innerHeight * 0.3);
    const scale = Math.min(availW / canvas.width, availH / canvas.height, 2);
    baseW = Math.max(1, Math.round(canvas.width * scale));
    baseH = Math.max(1, Math.round(canvas.height * scale));
    canvas.style.width = baseW + 'px';
    canvas.style.height = baseH + 'px';
    if (viewport) {
      viewport.style.width = baseW + 'px';
      viewport.style.height = baseH + 'px';
    }
    applyViewTransform();
  }

  function encodeWithinLimit() {
    return encodeCanvasWithinLimit(canvas);
  }

  function encodeCanvasWithinLimit(sourceCanvas) {
    let url = sourceCanvas.toDataURL('image/png');
    const limit = (store.itemDetailSchema && store.itemDetailSchema.maxCutoutChars) || 2400000;
    let edge = Math.max(sourceCanvas.width, sourceCanvas.height);
    while (url.length > limit && edge > 260) {
      edge = Math.round(edge * 0.8);
      const c = document.createElement('canvas');
      const scale = edge / Math.max(sourceCanvas.width, sourceCanvas.height);
      c.width = Math.max(1, Math.round(sourceCanvas.width * scale));
      c.height = Math.max(1, Math.round(sourceCanvas.height * scale));
      const cx = c.getContext('2d');
      cx.drawImage(sourceCanvas, 0, 0, c.width, c.height);
      url = c.toDataURL('image/png');
    }
    return url;
  }

  /* ---------------------------- 手动裁掉留白（约3%边距） ---------------------------- */
  const TRIM_ALPHA_MIN = 24;
  const TRIM_MARGIN_RATIO = 0.03;
  function trimHasNeighbor(data, w, h, x, y) {
    for (let dy = -1; dy <= 1; dy++) {
      const ny = y + dy;
      if (ny < 0 || ny >= h) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx;
        if (nx < 0 || nx >= w) continue;
        if (data[(ny * w + nx) * 4 + 3] >= TRIM_ALPHA_MIN) return true;
      }
    }
    return false;
  }
  function computeTrimPlan() {
    if (!canvas || !canvas.width || !canvas.height) return null;
    let data;
    try {
      data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    } catch (e) { return null; }
    const w = canvas.width, h = canvas.height;
    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (data[(y * w + x) * 4 + 3] < TRIM_ALPHA_MIN) continue;
        if (!trimHasNeighbor(data, w, h, x, y)) continue;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    if (maxX < 0) return null;
    const contentW = maxX - minX + 1;
    const contentH = maxY - minY + 1;
    const margin = Math.max(1, Math.round(Math.max(contentW, contentH) * TRIM_MARGIN_RATIO));
    const sx = Math.max(0, minX - margin);
    const sy = Math.max(0, minY - margin);
    const ex = Math.min(w, maxX + 1 + margin);
    const ey = Math.min(h, maxY + 1 + margin);
    const sw = ex - sx, sh = ey - sy;
    if (!sw || !sh) return null;
    return { sx, sy, sw, sh, margin, contentW, contentH, changed: !(sx === 0 && sy === 0 && sw === w && sh === h) };
  }
  function renderTrimPreview() {
    if (!trimPreview || !canvas || !canvas.width) return;
    const pc = trimPreview;
    const pctx = pc.getContext('2d');
    if (!pctx) return;
    pctx.clearRect(0, 0, pc.width, pc.height);
    const plan = trimEnabled ? computeTrimPlan() : null;
    trimPlan = plan;
    let sx = 0, sy = 0, sw = canvas.width, sh = canvas.height;
    if (trimEnabled && plan && plan.changed) {
      sx = plan.sx; sy = plan.sy; sw = plan.sw; sh = plan.sh;
    }
    const scale = Math.min(pc.width / sw, pc.height / sh);
    const dw = Math.max(1, sw * scale), dh = Math.max(1, sh * scale);
    try { pctx.imageSmoothingQuality = 'high'; } catch (e) { /* ignore */ }
    pctx.drawImage(canvas, sx, sy, sw, sh, (pc.width - dw) / 2, (pc.height - dh) / 2, dw, dh);
    if (trimStatusEl) {
      trimStatusEl.textContent = trimEnabled && plan && plan.changed
        ? '已裁掉留白 ' + plan.sw + '×' + plan.sh
        : '原尺寸 ' + canvas.width + '×' + canvas.height;
    }
    if (trimBtn) trimBtn.setAttribute('aria-pressed', String(Boolean(trimEnabled && plan && plan.changed)));
    if (restoreBtn) restoreBtn.disabled = !trimEnabled;
  }
  function applyTrimAction() {
    if (!canvas || !origData) return;
    const plan = computeTrimPlan();
    if (!plan) {
      trimEnabled = false;
      renderTrimPreview();
      setHint('画面为空或全透明，无法裁掉留白，已保留原尺寸。');
      return;
    }
    if (!plan.changed) {
      trimEnabled = false;
      renderTrimPreview();
      setHint('当前没有可裁掉的留白，已保留原尺寸。');
      return;
    }
    trimEnabled = true;
    renderTrimPreview();
    setHint('已裁掉留白（约3%边距），效果预览已更新；点击「应用抠图」后生效，取消不保存。');
  }
  function restoreOriginalSize() {
    if (!canvas || !origData) return;
    trimEnabled = false;
    renderTrimPreview();
    setHint('已恢复原尺寸（抠图保留），点击「应用抠图」后生效。');
  }
  function makeTrimmedCanvas(plan) {
    const out = document.createElement('canvas');
    out.width = plan.sw;
    out.height = plan.sh;
    const c = out.getContext('2d');
    if (!c) return null;
    c.clearRect(0, 0, out.width, out.height);
    c.drawImage(canvas, plan.sx, plan.sy, plan.sw, plan.sh, 0, 0, out.width, out.height);
    return out;
  }

  function apply() {
    if (!canvas || !origData) return;
    let url;
    try { url = encodeWithinLimit(); } catch { url = ''; }
    const limit = (store.itemDetailSchema && store.itemDetailSchema.maxCutoutChars) || 2400000;
    if (!url || url.length > limit || !/^data:image\/png;base64,/.test(url)) {
      setHint('透明抠图过大，请缩小或简化后重试。');
      return;
    }
    let trimmed = false;
    let trimUrl = '';
    if (trimEnabled) {
      const plan = computeTrimPlan();
      if (plan && plan.changed) {
        const trimmedCanvas = makeTrimmedCanvas(plan);
        if (!trimmedCanvas) {
          setHint('无法生成裁边透明图，请重试。');
          return;
        }
        let candidate = '';
        try { candidate = encodeCanvasWithinLimit(trimmedCanvas); } catch (e) { candidate = ''; }
        if (!candidate || candidate.length > limit || !/^data:image\/png;base64,/.test(candidate)) {
          setHint('裁掉留白后的透明图无效或过大，请重试。');
          return;
        }
        trimmed = true;
        trimUrl = candidate;
      }
    }
    const callback = applyCallback;
    applyCallback = null;
    const syncCheck = dialog.querySelector('#cutoutSyncWardrobe');
    const meta = {
      sync: Boolean(activeSyncAllowed && syncCheck && syncCheck.checked),
      trimmed,
      trimUrl,
    };
    if (dialog && dialog.open) dialog.close();
    if (callback) callback(url, meta);
  }

  async function openEditorDialog(options) {
    const source = options && typeof options.getPhoto === 'function' ? options : bindings;
    if (!source) return;
    const photo = source.getPhoto() || '';
    const existing = source.getCutout() || '';
    if (!photo || photo.startsWith('sample:')) return;
    const dlg = ensureDialog();
    const token = ++openToken;
    applyCallback = (value, meta) => {
      if (typeof source.setCutout === 'function') source.setCutout(value, meta || {});
    };
    activeSyncAllowed = Boolean(options && options.allowSync);
    const trimState = (options && typeof options.getTrimState === 'function' ? options.getTrimState() : null)
      || (source && typeof source.getTrimState === 'function' ? source.getTrimState() : null);
    trimEnabled = Boolean(trimState && (trimState === true || trimState.trimmed === true));
    trimPlan = null;
    const syncRow = dlg.querySelector('#cutoutSyncRow');
    const syncCheck = dlg.querySelector('#cutoutSyncWardrobe');
    const syncLabel = dlg.querySelector('#cutoutSyncLabel');
    if (syncRow) syncRow.hidden = !activeSyncAllowed;
    if (syncCheck) syncCheck.checked = false;
    if (syncLabel) syncLabel.textContent = (options && options.syncLabel) || '点应用即同步到衣橱，取消搭配不会撤销同步';
    undoStack = [];
    origData = null;
    clearInteraction();
    resetViewState();
    setMode('erase');
    setHint('正在生成预览…');
    dialog.querySelector('#cutoutUndo').disabled = true;
    if (cutoutShell) cutoutShell.toolsPane.scrollTop = 0;
    const brushOut = dialog.querySelector('#cutoutBrushValue');
    if (brushOut) brushOut.textContent = String(brushSize);
    if (!dlg.open) dlg.showModal();
    if (cutoutShell) cutoutShell.layout('open');
    requestAnimationFrame(fitCanvas);
    try {
      const img = await loadImage(photo);
      if (token !== openToken || !dialog.open) return;
      const drawn = drawImageToCanvas(img, MAX_EDGE);
      canvas.width = drawn.width;
      canvas.height = drawn.height;
      const orig = drawn.ctx.getImageData(0, 0, drawn.width, drawn.height);
      origData = orig;
      currentScale = 1;
      fitCanvas();
      if (existing) {
        try {
          const cutImg = await loadImage(existing);
          if (token !== openToken || !dialog.open) return;
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(cutImg, 0, 0, canvas.width, canvas.height);
          setHint('已载入当前抠图；可继续擦除或恢复原图');
        } catch {
          const cut = autoCutout(orig, canvas.width, canvas.height);
          ctx.putImageData(cut, 0, 0);
          setHint('已自动去底；可用「擦除 / 恢复」继续修边');
        }
      } else {
        const cut = autoCutout(orig, canvas.width, canvas.height);
        ctx.putImageData(cut, 0, 0);
        setHint('已自动去底；可用「擦除 / 恢复」继续修边');
      }
      renderTrimPreview();
      requestAnimationFrame(fitCanvas);
    } catch {
      if (token === openToken && dialog.open) setHint('无法处理这张照片，请换一张后重试。');
    }
  }

  window.YixuCutout = {
    bind,
    update,
    edit: openEditorDialog,
    autoCutout,
  };
})();
