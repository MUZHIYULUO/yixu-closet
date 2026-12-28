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
  let canvas = null;
  let ctx = null;
  let origData = null;
  let undoStack = [];
  let mode = 'erase';
  let brushSize = 32;
  let drawing = false;
  let lastPoint = null;
  let applyCallback = null;
  let currentScale = 1;
  let openToken = 0;
  let fitBound = false;
  let activeSyncAllowed = false;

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
        <p class="note cutout-tip">自动去掉与画面边界连通的纯色背景；可切换「擦除 / 恢复」在图上涂抹修边，原图会保留。</p>
        <div class="cutout-stage"><canvas id="cutoutCanvas" aria-label="抠图预览画布"></canvas></div>
        <div class="cutout-toolbar">
          <div class="cutout-primary-tools">
            <button type="button" id="cutoutAuto" class="pale-btn">重新自动去底</button>
            <button type="button" id="cutoutUndo" class="pale-btn">撤销</button>
          </div>
          <div class="cutout-options-row">
            <div class="cutout-modes" role="group" aria-label="修边模式">
              <button type="button" id="cutoutModeErase" class="active" aria-pressed="true">擦除</button>
              <button type="button" id="cutoutModeRestore" aria-pressed="false">恢复</button>
            </div>
            <label class="cutout-brush"><span>笔刷</span><input type="range" id="cutoutBrush" min="8" max="90" step="2" value="32" aria-label="笔刷大小"><output id="cutoutBrushValue" for="cutoutBrush">32</output></label>
          </div>
        </div>
        <p id="cutoutHint" class="note cutout-hint" role="status"></p>
      </div>
      <label id="cutoutSyncRow" class="cutout-sync" hidden>
        <input type="checkbox" id="cutoutSyncWardrobe">
        <span id="cutoutSyncLabel">同时同步到衣橱中的这件衣物</span>
      </label>
      <div class="actions">
        <button type="button" id="cutoutCancel">取消</button>
        <button type="button" id="cutoutApply" class="primary">应用抠图</button>
      </div>`;
    document.body.appendChild(dialog);
    canvas = dialog.querySelector('#cutoutCanvas');
    ctx = canvas.getContext('2d', { willReadFrequently: true });
    dialog.querySelector('[data-close]').onclick = () => dialog.close();
    dialog.querySelector('#cutoutCancel').onclick = () => dialog.close();
    dialog.querySelector('#cutoutAuto').onclick = () => runAuto();
    dialog.querySelector('#cutoutUndo').onclick = () => undo();
    dialog.querySelector('#cutoutModeErase').onclick = () => setMode('erase');
    dialog.querySelector('#cutoutModeRestore').onclick = () => setMode('restore');
    dialog.querySelector('#cutoutBrush').oninput = event => {
      brushSize = Number(event.target.value) || 32;
      const output = dialog.querySelector('#cutoutBrushValue');
      if (output) output.textContent = String(brushSize);
    };
    dialog.querySelector('#cutoutApply').onclick = () => apply();
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('lostpointercapture', onUp);
    dialog.addEventListener('close', () => {
      openToken += 1;
      activeSyncAllowed = false;
      drawing = false; lastPoint = null; applyCallback = null; undoStack = [];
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
    mode = next === 'restore' ? 'restore' : 'erase';
    const erase = dialog.querySelector('#cutoutModeErase');
    const restore = dialog.querySelector('#cutoutModeRestore');
    erase.classList.toggle('active', mode === 'erase');
    restore.classList.toggle('active', mode === 'restore');
    erase.setAttribute('aria-pressed', String(mode === 'erase'));
    restore.setAttribute('aria-pressed', String(mode === 'restore'));
  }

  function pushUndo() {
    if (!canvas) return;
    try {
      undoStack.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
      if (undoStack.length > MAX_UNDO) undoStack.shift();
      const btn = dialog.querySelector('#cutoutUndo');
      if (btn) btn.disabled = false;
    } catch { /* 忽略快照失败 */ }
  }

  function undo() {
    if (!undoStack.length) return;
    const snap = undoStack.pop();
    if (ctx && canvas) ctx.putImageData(snap, 0, 0);
    setHint(undoStack.length ? '已撤销上一步修边' : '已回到初始抠图');
    const btn = dialog && dialog.querySelector('#cutoutUndo');
    if (btn) btn.disabled = !undoStack.length;
  }

  function runAuto() {
    if (!origData || !canvas) return;
    pushUndo();
    const cut = autoCutout(origData, canvas.width, canvas.height);
    ctx.putImageData(cut, 0, 0);
    setHint('已自动去底；可用「擦除 / 恢复」继续修边');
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

  function onDown(event) {
    if (!canvas || !origData) return;
    if (drawing) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    try { canvas.setPointerCapture(event.pointerId); } catch { /* ignore */ }
    drawing = true;
    pushUndo();
    lastPoint = mapPoint(event);
    paintCircle(lastPoint.x, lastPoint.y);
  }
  function onMove(event) {
    if (!drawing || !lastPoint || !origData) return;
    event.preventDefault();
    const next = mapPoint(event);
    paintSegment(lastPoint, next);
    lastPoint = next;
  }
  function onUp(event) {
    if (!drawing) return;
    drawing = false; lastPoint = null;
    try { if (canvas.hasPointerCapture && canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
    setHint('已修边，可继续涂抹或撤销');
  }

  function fitCanvas() {
    if (!dialog || !canvas || !dialog.open || !canvas.width) return;
    const stage = dialog.querySelector('.cutout-stage');
    if (!stage) return;
    const style = window.getComputedStyle(stage);
    const padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
    const availW = Math.max(120, stage.clientWidth - padX - 2);
    const shortScreen = window.innerHeight <= 560;
    const availH = Math.max(100, Math.min(
      window.innerHeight * (shortScreen ? 0.25 : 0.34),
      shortScreen ? 220 : 340
    ));
    const scale = Math.min(availW / canvas.width, availH / canvas.height, 1.5);
    canvas.style.width = Math.max(1, Math.round(canvas.width * scale)) + 'px';
    canvas.style.height = Math.max(1, Math.round(canvas.height * scale)) + 'px';
  }

  function encodeWithinLimit() {
    let url = canvas.toDataURL('image/png');
    const limit = (store.itemDetailSchema && store.itemDetailSchema.maxCutoutChars) || 2400000;
    let edge = Math.max(canvas.width, canvas.height);
    while (url.length > limit && edge > 260) {
      edge = Math.round(edge * 0.8);
      const c = document.createElement('canvas');
      const scale = edge / Math.max(canvas.width, canvas.height);
      c.width = Math.max(1, Math.round(canvas.width * scale));
      c.height = Math.max(1, Math.round(canvas.height * scale));
      const cx = c.getContext('2d');
      cx.drawImage(canvas, 0, 0, c.width, c.height);
      url = c.toDataURL('image/png');
    }
    return url;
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
    const callback = applyCallback;
    applyCallback = null;
    const syncCheck = dialog.querySelector('#cutoutSyncWardrobe');
    const meta = { sync: Boolean(activeSyncAllowed && syncCheck && syncCheck.checked) };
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
    const syncRow = dlg.querySelector('#cutoutSyncRow');
    const syncCheck = dlg.querySelector('#cutoutSyncWardrobe');
    const syncLabel = dlg.querySelector('#cutoutSyncLabel');
    if (syncRow) syncRow.hidden = !activeSyncAllowed;
    if (syncCheck) syncCheck.checked = false;
    if (syncLabel) syncLabel.textContent = (options && options.syncLabel) || '同时同步到衣橱中的这件衣物';
    undoStack = [];
    origData = null;
    setMode('erase');
    setHint('正在生成预览…');
    dialog.querySelector('#cutoutUndo').disabled = true;
    const scrollBox = dialog.querySelector('.cutout-scroll');
    if (scrollBox) scrollBox.scrollTop = 0;
    const brushOut = dialog.querySelector('#cutoutBrushValue');
    if (brushOut) brushOut.textContent = String(brushSize);
    if (!dlg.open) dlg.showModal();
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
