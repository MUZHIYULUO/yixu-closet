(() => {
  'use strict';

  const store = window.wardrobeStore;
  const detailDialog = $('#itemDetail');
  const pickerDialog = $('#outfitPicker');
  const editorDialog = $('#outfitEditor');
  const viewDialog = $('#outfitView');
  const editorBoard = $('#outfitBoard');
  const coverFileInput = $('#outfitCoverFile');

  let detailItemId = null;
  let pickerState = null;
  let editorState = null;
  let viewOutfitId = null;
  let savingOutfit = false;
  let activePointers = new Map();
  let gesture = null;
  let lastTap = null;

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function normalizeAngle(degrees) {
    let value = ((degrees % 360) + 360) % 360;
    if (value > 180) value -= 360;
    return value;
  }

  function pieceOpacity(piece) {
    if (!piece || piece.opacity === undefined || piece.opacity === null) return 100;
    const value = Number(piece.opacity);
    return Number.isFinite(value) ? clamp(value, 0, 100) : 100;
  }

  function pieceLocked(piece) {
    return Boolean(piece && piece.locked === true);
  }

  function isImagePiece(piece) {
    return Boolean(piece && !piece.itemId && typeof piece.imageId === 'string' && typeof piece.image === 'string');
  }

  function pieceKey(piece) {
    if (isImagePiece(piece)) return piece.imageId;
    return piece && piece.itemId ? piece.itemId : '';
  }

  function pieceAvailable(piece, lookup) {
    if (!piece) return false;
    if (isImagePiece(piece)) return true;
    const find = typeof lookup === 'function' ? lookup : itemById;
    return Boolean(piece.itemId && find(piece.itemId));
  }

  function pieceName(piece, item) {
    if (item) return item.name;
    if (isImagePiece(piece)) return piece.name || '搭配图片';
    return '衣物';
  }

  function pieceImage(piece, item) {
    if (isImagePiece(piece)) {
      if (piece.cutoutTrimmed === true && typeof piece.cutoutTrim === 'string' && piece.cutoutTrim) return piece.cutoutTrim;
      return piece.image || '';
    }
    if (piece && piece.cutoutTrimmed === true && typeof piece.cutoutTrim === 'string' && piece.cutoutTrim) return piece.cutoutTrim;
    if (piece && typeof piece.cutout === 'string' && piece.cutout) return piece.cutout;
    if (!item) return '';
    if (item.cutoutTrimmed === true && typeof item.cutoutTrim === 'string' && item.cutoutTrim) return item.cutoutTrim;
    if (typeof item.cutout === 'string' && item.cutout) return item.cutout;
    return store.itemImage ? store.itemImage(item) : (item.photo || '');
  }

  function piecePhoto(piece, item) {
    if (isImagePiece(piece)) return piece.photo || piece.image || '';
    return item ? (item.photo || '') : '';
  }

  function canCutoutPiece(piece, item) {
    const photo = piecePhoto(piece, item);
    return Boolean(typeof photo === 'string' && photo.startsWith('data:image/') && !photo.startsWith('sample:'));
  }

  function newImageId() {
    const used = new Set((editorState ? editorState.draft.items : []).map(pieceKey));
    let id;
    do {
      const tail = crypto.randomUUID
        ? crypto.randomUUID()
        : Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
      id = ('img-' + tail).slice(0, 64);
    } while (used.has(id));
    return id;
  }

  function isPieceHidden(piece) {
    return Boolean(editorState && editorState.hiddenIds && editorState.hiddenIds.has(pieceKey(piece)));
  }

  function layerBadge(text, extra) {
    const badge = document.createElement('span');
    badge.className = 'layer-badge' + (extra ? ' ' + extra : '');
    badge.textContent = text;
    return badge;
  }

  function setDialogError(dialog, message = '') {
    const box = dialog.querySelector('.error');
    if (box) box.textContent = message;
  }

  function itemById(id) {
    return state.items.find(item => item.id === id) || null;
  }

  function outfitById(id) {
    return state.outfits.find(outfit => outfit.id === id) || null;
  }

  /* ----------------------------- 上身效果相册（独立于主图/封面） ----------------------------- */

  let wornViewer = null;
  let wornViewerPhotos = [];
  let wornViewerIndex = 0;
  let wornViewerLabel = '上身效果';
  let wornViewerZoom = 1;
  let wornViewerPanX = 0;
  let wornViewerPanY = 0;
  const wornViewerPointers = new Map();
  let wornViewerPinch = null;
  let wornViewerSwipe = null;
  let wornViewerPan = null;
  const wornManaging = new Set();
  let wornAlbumSeq = 0;

  function wornPhotosOf(record) {
    return record && Array.isArray(record.wornPhotos)
      ? record.wornPhotos.filter(src => typeof src === 'string' && src)
      : [];
  }

  function currentWornOwner(kind, ownerId) {
    if (kind === 'item') return itemById(ownerId);
    if (kind === 'outfit') return outfitById(ownerId);
    return null;
  }

  function currentWornSection(kind, ownerId) {
    const root = kind === 'item' ? $('#itemDetailBody') : $('#outfitViewBody');
    if (!root) return null;
    const sections = root.querySelectorAll('.worn-album');
    for (const section of sections) {
      if (section.dataset.wornAlbum === kind && section.dataset.ownerId === ownerId) return section;
    }
    return null;
  }

  function setWornError(section, message) {
    if (!section) return;
    const box = section.querySelector('.worn-error');
    if (!box) return;
    box.textContent = message || '';
    box.hidden = !message;
  }

  function closeWornAddMenu(section) {
    if (!section) return;
    const menu = section.querySelector('.worn-add-menu');
    const btn = section.querySelector('.worn-add-btn');
    const active = document.activeElement;
    const hadFocus = Boolean(menu && active && menu.contains(active));
    if (menu) menu.hidden = true;
    if (btn) btn.setAttribute('aria-expanded', 'false');
    section.classList.remove('worn-menu-open');
    if (hadFocus && btn) {
      try { btn.focus(); } catch { /* 忽略聚焦失败 */ }
    }
  }

  function closeWornInfo(section) {
    if (!section) return;
    const panel = section.querySelector('.worn-info-panel');
    const btn = section.querySelector('.worn-info-btn');
    if (panel) panel.hidden = true;
    if (btn) btn.setAttribute('aria-expanded', 'false');
    section.classList.remove('worn-info-open');
  }

  function closeWornPopovers(exceptSection) {
    document.querySelectorAll('.worn-album').forEach(section => {
      if (section === exceptSection) return;
      closeWornAddMenu(section);
      closeWornInfo(section);
    });
  }

  document.addEventListener('pointerdown', event => {
    const target = event.target;
    document.querySelectorAll('.worn-album').forEach(section => {
      const addBtn = section.querySelector('.worn-add-btn');
      const addMenu = section.querySelector('.worn-add-menu');
      if (section.classList.contains('worn-menu-open')) {
        const inBtn = Boolean(addBtn && target && addBtn.contains(target));
        const inMenu = Boolean(addMenu && target && addMenu.contains(target));
        if (!inBtn && !inMenu) closeWornAddMenu(section);
      }
      const infoBtn = section.querySelector('.worn-info-btn');
      const infoPanel = section.querySelector('.worn-info-panel');
      if (section.classList.contains('worn-info-open')) {
        const inBtn = Boolean(infoBtn && target && infoBtn.contains(target));
        const inPanel = Boolean(infoPanel && target && infoPanel.contains(target));
        if (!inBtn && !inPanel) closeWornInfo(section);
      }
    });
  }, true);

  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const open = [...document.querySelectorAll('.worn-album.worn-menu-open, .worn-album.worn-info-open')];
    if (!open.length) return;
    open.forEach(section => {
      closeWornAddMenu(section);
      closeWornInfo(section);
    });
    event.preventDefault();
    event.stopPropagation();
  }, true);

  function confirmWornAction(title, message, confirmLabel, danger) {
    if (typeof window.askConfirm === 'function') {
      return window.askConfirm(title, message, confirmLabel, danger);
    }
    return Promise.resolve(typeof window.confirm === 'function' ? window.confirm(message) : true);
  }

  async function saveWornPhotosFor(kind, ownerId, nextPhotos) {
    const clean = Array.isArray(nextPhotos)
      ? nextPhotos.filter(src => typeof src === 'string' && src)
      : [];
    if (kind === 'item') {
      const current = itemById(ownerId);
      if (!current) throw new Error('这件衣物已不存在。');
      const next = { ...current };
      if (clean.length) next.wornPhotos = clean;
      else delete next.wornPhotos;
      await store.save(next);
    } else {
      const current = outfitById(ownerId);
      if (!current) throw new Error('这套搭配已不存在。');
      const next = { ...current, updatedAt: Date.now() };
      if (clean.length) next.wornPhotos = clean;
      else delete next.wornPhotos;
      await store.saveOutfit(next);
    }
    await refresh();
  }

  function rerenderWornOwner(kind, ownerId) {
    if (kind === 'item') {
      if (detailDialog.open && detailItemId === ownerId) {
        const scroller = $('#itemDetailBody');
        const top = scroller ? scroller.scrollTop : 0;
        renderItemDetail();
        if (scroller) scroller.scrollTop = top;
      }
      return;
    }
    const outfit = outfitById(ownerId);
    if (outfit && viewDialog.open && viewOutfitId === ownerId) {
      const scroller = $('#outfitViewBody');
      const top = scroller ? scroller.scrollTop : 0;
      renderOutfitView(outfit);
      if (scroller) scroller.scrollTop = top;
    }
  }

  async function addWornFiles(section, kind, ownerId, files) {
    const list = Array.from(files || []);
    if (!list.length) return;
    setWornError(section, '');
    const owner = currentWornOwner(kind, ownerId);
    if (!owner) {
      setWornError(section, kind === 'item' ? '这件衣物已不存在。' : '这套搭配已不存在。');
      return;
    }
    const existing = wornPhotosOf(owner);
    const max = (store.itemDetailSchema && store.itemDetailSchema.maxWornPhotos) || 6;
    const remaining = max - existing.length;
    if (remaining <= 0) {
      setWornError(section, '最多保存 ' + max + ' 张上身效果照片，请先删除部分照片。');
      return;
    }
    if (list.length > remaining) {
      setWornError(section, '最多保存 ' + max + ' 张上身效果照片，本次最多还能添加 ' + remaining + ' 张。');
      return;
    }
    const added = [];
    const failed = [];
    for (const file of list) {
      try {
        added.push(await store.photo(file));
      } catch (error) {
        failed.push(error && error.message ? error.message : '无法读取照片');
      }
    }
    if (!added.length) {
      setWornError(section, '添加失败：' + (failed[0] || '无法读取照片，请重试。'));
      return;
    }
    try {
      await saveWornPhotosFor(kind, ownerId, existing.concat(added));
    } catch (error) {
      setWornError(section, '保存失败：' + (error && error.message ? error.message : '请稍后重试'));
      return;
    }
    rerenderWornOwner(kind, ownerId);
    if (failed.length) {
      const nextSection = currentWornSection(kind, ownerId);
      setWornError(nextSection, '已添加 ' + added.length + ' 张，另有 ' + failed.length + ' 张无法读取：' + failed[0]);
      toast('已添加 ' + added.length + ' 张，' + failed.length + ' 张无法读取');
    } else {
      toast('已添加上身效果照片');
    }
  }

  async function replaceWornFile(section, kind, ownerId, index, file) {
    if (!file || index < 0) return;
    setWornError(section, '');
    let dataUrl = '';
    try {
      dataUrl = await store.photo(file);
    } catch (error) {
      setWornError(section, '替换失败：' + (error && error.message ? error.message : '无法读取照片'));
      return;
    }
    let owner = currentWornOwner(kind, ownerId);
    if (!owner) {
      setWornError(section, kind === 'item' ? '这件衣物已不存在。' : '这套搭配已不存在。');
      return;
    }
    if (index >= wornPhotosOf(owner).length) {
      rerenderWornOwner(kind, ownerId);
      return;
    }
    const ok = await confirmWornAction(
      '替换上身效果照片？',
      '将替换第 ' + (index + 1) + ' 张照片，原照片会被移除。',
      '替换',
      false
    );
    if (!ok) return;
    owner = currentWornOwner(kind, ownerId);
    const existing = wornPhotosOf(owner);
    if (!owner || index >= existing.length) {
      setWornError(section, '照片列表已变化，请重试。');
      return;
    }
    const next = existing.slice();
    next[index] = dataUrl;
    try {
      await saveWornPhotosFor(kind, ownerId, next);
    } catch (error) {
      setWornError(section, '保存失败：' + (error && error.message ? error.message : '请稍后重试'));
      return;
    }
    rerenderWornOwner(kind, ownerId);
    toast('已替换上身效果照片');
  }

  async function deleteWornPhoto(section, kind, ownerId, index) {
    if (index < 0) return;
    setWornError(section, '');
    const owner = currentWornOwner(kind, ownerId);
    if (!owner) {
      setWornError(section, kind === 'item' ? '这件衣物已不存在。' : '这套搭配已不存在。');
      return;
    }
    if (index >= wornPhotosOf(owner).length) {
      rerenderWornOwner(kind, ownerId);
      return;
    }
    const ok = await confirmWornAction(
      '删除上身效果照片？',
      '将删除第 ' + (index + 1) + ' 张照片，此操作无法撤销。',
      '删除',
      true
    );
    if (!ok) return;
    const latest = currentWornOwner(kind, ownerId);
    const currentPhotos = wornPhotosOf(latest);
    if (!latest || index >= currentPhotos.length) {
      setWornError(section, '照片列表已变化，请重试。');
      return;
    }
    const next = currentPhotos.slice();
    next.splice(index, 1);
    try {
      await saveWornPhotosFor(kind, ownerId, next);
    } catch (error) {
      setWornError(section, '删除失败：' + (error && error.message ? error.message : '请稍后重试'));
      return;
    }
    rerenderWornOwner(kind, ownerId);
    toast('已删除上身效果照片');
  }

  function stepWornViewer(delta) {
    if (!wornViewer || !wornViewer.open) return;
    const next = wornViewerIndex + delta;
    if (next < 0 || next >= wornViewerPhotos.length) return;
    wornViewerIndex = next;
    updateWornViewer();
  }

  function updateWornViewerTransform() {
    if (!wornViewer) return;
    const img = wornViewer.querySelector('#wornViewerImg');
    if (img) {
      img.style.transform = 'translate(' + wornViewerPanX.toFixed(2) + 'px, ' + wornViewerPanY.toFixed(2) + 'px) scale(' + wornViewerZoom.toFixed(3) + ')';
    }
  }

  function clampWornViewerPan() {
    if (!wornViewer) return;
    const img = wornViewer.querySelector('#wornViewerImg');
    const frame = wornViewer.querySelector('#wornViewerFrame');
    if (!img || !frame) return;
    const fr = frame.getBoundingClientRect();
    if (!fr.width || !fr.height) return;
    const iw = img.naturalWidth || 1;
    const ih = img.naturalHeight || 1;
    const fit = Math.min(fr.width / iw, fr.height / ih);
    const baseW = iw * fit;
    const baseH = ih * fit;
    const maxX = Math.max(0, (baseW * wornViewerZoom - fr.width) / 2);
    const maxY = Math.max(0, (baseH * wornViewerZoom - fr.height) / 2);
    wornViewerPanX = Math.max(-maxX, Math.min(maxX, wornViewerPanX));
    wornViewerPanY = Math.max(-maxY, Math.min(maxY, wornViewerPanY));
  }

  function resetWornViewerTransform() {
    wornViewerZoom = 1;
    wornViewerPanX = 0;
    wornViewerPanY = 0;
    wornViewerPointers.clear();
    wornViewerPinch = null;
    wornViewerSwipe = null;
    wornViewerPan = null;
    updateWornViewerTransform();
  }

  function updateWornViewer() {
    if (!wornViewer) return;
    const total = wornViewerPhotos.length;
    if (!total) {
      if (wornViewer.open) wornViewer.close();
      return;
    }
    wornViewerIndex = Math.max(0, Math.min(total - 1, wornViewerIndex));
    const img = wornViewer.querySelector('#wornViewerImg');
    if (img) {
      img.src = wornViewerPhotos[wornViewerIndex];
      img.alt = wornViewerLabel + '第 ' + (wornViewerIndex + 1) + ' 张';
    }
    resetWornViewerTransform();
    const count = wornViewer.querySelector('#wornViewerCount');
    if (count) count.textContent = (wornViewerIndex + 1) + ' / ' + total;
    const prev = wornViewer.querySelector('#wornViewerPrev');
    const next = wornViewer.querySelector('#wornViewerNext');
    if (prev) prev.disabled = wornViewerIndex <= 0;
    if (next) next.disabled = wornViewerIndex >= total - 1;
    const dots = wornViewer.querySelector('#wornViewerDots');
    if (dots) {
      dots.replaceChildren();
      for (let i = 0; i < total; i++) {
        const dot = document.createElement('button');
        dot.type = 'button';
        dot.className = 'worn-viewer-dot';
        dot.setAttribute('aria-label', '查看第 ' + (i + 1) + ' 张上身效果照片');
        if (i === wornViewerIndex) dot.setAttribute('aria-current', 'true');
        dot.onclick = () => {
          wornViewerIndex = i;
          updateWornViewer();
        };
        dots.append(dot);
      }
    }
  }

  function ensureWornViewer() {
    if (wornViewer) return wornViewer;
    wornViewer = document.createElement('dialog');
    wornViewer.id = 'wornViewer';
    wornViewer.className = 'worn-viewer-dialog';
    wornViewer.setAttribute('aria-label', '上身效果大图');
    wornViewer.innerHTML = `
      <div class="worn-viewer-head">
        <div class="worn-viewer-title"><strong id="wornViewerTitle">上身效果</strong><span id="wornViewerCount" class="worn-viewer-count"></span></div>
        <button type="button" id="wornViewerClose" class="icon-btn" aria-label="关闭">×</button>
      </div>
      <div class="worn-viewer-stage" id="wornViewerStage">
        <button type="button" id="wornViewerPrev" class="worn-viewer-nav prev" aria-label="上一张">‹</button>
        <div class="worn-viewer-frame" id="wornViewerFrame"><img id="wornViewerImg" alt="上身效果大图"></div>
        <button type="button" id="wornViewerNext" class="worn-viewer-nav next" aria-label="下一张">›</button>
      </div>
      <div id="wornViewerDots" class="worn-viewer-dots" role="group" aria-label="切换上身效果照片"></div>`;
    document.body.appendChild(wornViewer);
    wornViewer.querySelector('#wornViewerClose').onclick = () => wornViewer.close();
    wornViewer.querySelector('#wornViewerPrev').onclick = () => stepWornViewer(-1);
    wornViewer.querySelector('#wornViewerNext').onclick = () => stepWornViewer(1);
    wornViewer.addEventListener('keydown', event => {
      if (event.key === 'ArrowLeft') stepWornViewer(-1);
      else if (event.key === 'ArrowRight') stepWornViewer(1);
    });
    wornViewer.addEventListener('click', event => {
      if (event.target !== wornViewer) return;
      const box = wornViewer.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) {
        wornViewer.close();
      }
    });
    const stage = wornViewer.querySelector('#wornViewerStage');
    const frame = wornViewer.querySelector('#wornViewerFrame');
    const beginSinglePointer = (id, x, y) => {
      if (wornViewerZoom > 1.001) {
        wornViewerPan = { id, startX: x, startY: y, startPanX: wornViewerPanX, startPanY: wornViewerPanY };
        wornViewerSwipe = null;
      } else {
        wornViewerSwipe = { id, x, y };
        wornViewerPan = null;
      }
    };
    const startPinch = () => {
      const entries = [...wornViewerPointers.entries()].slice(0, 2);
      if (entries.length < 2) return;
      const pts = entries.map(entry => entry[1]);
      const fr = frame.getBoundingClientRect();
      const midX = (pts[0].x + pts[1].x) / 2 - (fr.left + fr.width / 2);
      const midY = (pts[0].y + pts[1].y) / 2 - (fr.top + fr.height / 2);
      wornViewerPinch = {
        ids: entries.map(entry => entry[0]),
        startDist: Math.max(1, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)),
        startZoom: wornViewerZoom,
        anchorX: (midX - wornViewerPanX) / wornViewerZoom,
        anchorY: (midY - wornViewerPanY) / wornViewerZoom,
      };
      wornViewerSwipe = null;
      wornViewerPan = null;
    };
    stage.addEventListener('pointerdown', event => {
      if (event.target && event.target.closest && event.target.closest('button')) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      wornViewerPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      try { stage.setPointerCapture(event.pointerId); } catch { /* 忽略指针捕获失败 */ }
      if (wornViewerPointers.size === 1) {
        wornViewerPinch = null;
        beginSinglePointer(event.pointerId, event.clientX, event.clientY);
      } else if (wornViewerPointers.size >= 2) {
        startPinch();
      }
      if (event.cancelable) event.preventDefault();
    });
    stage.addEventListener('pointermove', event => {
      if (!wornViewerPointers.has(event.pointerId)) return;
      wornViewerPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (wornViewerPinch && wornViewerPinch.ids.includes(event.pointerId)) {
        const a = wornViewerPointers.get(wornViewerPinch.ids[0]);
        const b = wornViewerPointers.get(wornViewerPinch.ids[1]);
        if (!a || !b) return;
        const dist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
        const fr = frame.getBoundingClientRect();
        const midX = (a.x + b.x) / 2 - (fr.left + fr.width / 2);
        const midY = (a.y + b.y) / 2 - (fr.top + fr.height / 2);
        const z = Math.max(1, Math.min(4, wornViewerPinch.startZoom * (dist / wornViewerPinch.startDist)));
        wornViewerZoom = z;
        wornViewerPanX = midX - wornViewerPinch.anchorX * z;
        wornViewerPanY = midY - wornViewerPinch.anchorY * z;
        clampWornViewerPan();
        updateWornViewerTransform();
        if (event.cancelable) event.preventDefault();
        return;
      }
      if (wornViewerPan && wornViewerPan.id === event.pointerId) {
        wornViewerPanX = wornViewerPan.startPanX + (event.clientX - wornViewerPan.startX);
        wornViewerPanY = wornViewerPan.startPanY + (event.clientY - wornViewerPan.startY);
        clampWornViewerPan();
        updateWornViewerTransform();
        if (event.cancelable) event.preventDefault();
      }
    });
    const endPointer = event => {
      if (!wornViewerPointers.has(event.pointerId)) return;
      wornViewerPointers.delete(event.pointerId);
      try {
        if (stage.hasPointerCapture && stage.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId);
      } catch { /* 忽略释放失败 */ }
      if (wornViewerPinch) {
        if (wornViewerPinch.ids.includes(event.pointerId)) {
          wornViewerPinch = null;
          if (wornViewerPointers.size === 1) {
            const rest = [...wornViewerPointers.entries()][0];
            beginSinglePointer(rest[0], rest[1].x, rest[1].y);
          }
        }
        if (wornViewerPointers.size === 0) {
          wornViewerPinch = null;
          wornViewerPan = null;
          wornViewerSwipe = null;
        }
        return;
      }
      if (wornViewerPan && wornViewerPan.id === event.pointerId) {
        wornViewerPan = null;
        if (wornViewerPointers.size === 1) {
          const rest = [...wornViewerPointers.entries()][0];
          beginSinglePointer(rest[0], rest[1].x, rest[1].y);
        }
        return;
      }
      if (wornViewerSwipe && wornViewerSwipe.id === event.pointerId) {
        const dx = event.clientX - wornViewerSwipe.x;
        const dy = event.clientY - wornViewerSwipe.y;
        wornViewerSwipe = null;
        if (wornViewerZoom <= 1.001 && Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy)) {
          stepWornViewer(dx < 0 ? 1 : -1);
        }
      }
      if (wornViewerPointers.size === 0) {
        wornViewerPinch = null;
        wornViewerPan = null;
        wornViewerSwipe = null;
      }
    };
    stage.addEventListener('pointerup', endPointer);
    stage.addEventListener('pointercancel', endPointer);
    stage.addEventListener('lostpointercapture', endPointer);
    wornViewer.addEventListener('close', () => {
      const img = wornViewer.querySelector('#wornViewerImg');
      if (img) img.removeAttribute('src');
      wornViewerPhotos = [];
      wornViewerIndex = 0;
      resetWornViewerTransform();
    });
    return wornViewer;
  }

  function openWornViewer(photos, index, label) {
    const list = Array.isArray(photos) ? photos.filter(src => typeof src === 'string' && src) : [];
    if (!list.length) return;
    ensureWornViewer();
    wornViewerPhotos = list.slice();
    wornViewerLabel = label || '上身效果';
    wornViewerIndex = Math.max(0, Math.min(list.length - 1, Number(index) || 0));
    const title = wornViewer.querySelector('#wornViewerTitle');
    if (title) title.textContent = wornViewerLabel;
    updateWornViewer();
    if (!wornViewer.open) wornViewer.showModal();
    const close = wornViewer.querySelector('#wornViewerClose');
    if (close) {
      try { close.focus(); } catch { /* 忽略聚焦失败 */ }
    }
  }

  function buildWornAlbumSection(kind, ownerId, value) {
    const photos = Array.isArray(value) ? value.filter(src => typeof src === 'string' && src) : [];
    const manageKey = kind + ':' + ownerId;
    if (!photos.length) wornManaging.delete(manageKey);
    const managing = wornManaging.has(manageKey);
    const uid = 'worn-album-' + (++wornAlbumSeq);
    const section = document.createElement('section');
    section.className = 'worn-album' + (managing ? ' managing' : '');
    section.dataset.wornAlbum = kind;
    section.dataset.ownerId = ownerId;
    const head = document.createElement('div');
    head.className = 'worn-head';
    const titleWrap = document.createElement('div');
    titleWrap.className = 'worn-title-wrap';
    const title = document.createElement('h3');
    title.textContent = '上身效果';
    const count = document.createElement('span');
    count.className = 'worn-count';
    count.textContent = photos.length + ' 张';
    titleWrap.append(title, count);
    const headActions = document.createElement('div');
    headActions.className = 'worn-head-actions';
    const infoBtn = document.createElement('button');
    infoBtn.type = 'button';
    infoBtn.className = 'worn-icon-btn worn-info-btn';
    infoBtn.dataset.wornAction = 'info';
    infoBtn.textContent = 'ⓘ';
    infoBtn.title = '相册说明';
    infoBtn.setAttribute('aria-label', '相册说明');
    infoBtn.setAttribute('aria-haspopup', 'true');
    infoBtn.setAttribute('aria-expanded', 'false');
    infoBtn.setAttribute('aria-controls', uid + '-info');
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'worn-chip-btn worn-add-btn';
    addBtn.dataset.wornAction = 'add';
    addBtn.textContent = '＋ 添加';
    addBtn.setAttribute('aria-haspopup', 'menu');
    addBtn.setAttribute('aria-expanded', 'false');
    addBtn.setAttribute('aria-controls', uid + '-menu');
    const manageBtn = document.createElement('button');
    manageBtn.type = 'button';
    manageBtn.className = 'worn-chip-btn worn-manage-btn';
    manageBtn.dataset.wornAction = 'manage';
    manageBtn.textContent = managing ? '完成' : '管理';
    manageBtn.setAttribute('aria-pressed', String(managing));
    manageBtn.setAttribute('aria-label', managing ? '完成管理上身效果照片' : '管理上身效果照片');
    manageBtn.hidden = photos.length === 0;
    headActions.append(infoBtn, addBtn, manageBtn);
    head.append(titleWrap, headActions);

    const infoPanel = document.createElement('p');
    infoPanel.className = 'note worn-note worn-info-panel';
    infoPanel.id = uid + '-info';
    infoPanel.hidden = true;
    infoPanel.textContent = kind === 'item'
      ? '不改变衣物主图。上身照保存在本机，随备份导出，不出现在分享长图中。'
      : '不改变搭配封面或布局。上身照保存在本机，随备份导出，不出现在分享长图中。';

    const addMenu = document.createElement('div');
    addMenu.className = 'worn-add-menu';
    addMenu.id = uid + '-menu';
    addMenu.setAttribute('role', 'menu');
    addMenu.setAttribute('aria-label', '添加上身效果照片');
    addMenu.hidden = true;
    const galleryBtn = document.createElement('button');
    galleryBtn.type = 'button';
    galleryBtn.className = 'worn-menu-item';
    galleryBtn.dataset.wornAction = 'add-gallery';
    galleryBtn.setAttribute('role', 'menuitem');
    galleryBtn.textContent = '从相册添加';
    const cameraBtn = document.createElement('button');
    cameraBtn.type = 'button';
    cameraBtn.className = 'worn-menu-item';
    cameraBtn.dataset.wornAction = 'add-camera';
    cameraBtn.setAttribute('role', 'menuitem');
    cameraBtn.textContent = '拍照';
    addMenu.append(galleryBtn, cameraBtn);

    const grid = document.createElement('div');
    grid.className = 'worn-grid';
    let empty = null;
    if (!photos.length) {
      empty = document.createElement('p');
      empty.className = 'note worn-empty';
      empty.textContent = '还没有照片，点「＋ 添加」添加。';
    }

    const error = document.createElement('p');
    error.className = 'error worn-error';
    error.setAttribute('role', 'alert');
    error.hidden = true;

    const galleryInput = document.createElement('input');
    galleryInput.type = 'file';
    galleryInput.accept = 'image/*';
    galleryInput.multiple = true;
    galleryInput.hidden = true;
    galleryInput.dataset.wornInput = 'gallery';
    galleryInput.setAttribute('aria-hidden', 'true');
    const cameraInput = document.createElement('input');
    cameraInput.type = 'file';
    cameraInput.accept = 'image/*';
    cameraInput.setAttribute('capture', 'environment');
    cameraInput.hidden = true;
    cameraInput.dataset.wornInput = 'camera';
    cameraInput.setAttribute('aria-hidden', 'true');
    const replaceInput = document.createElement('input');
    replaceInput.type = 'file';
    replaceInput.accept = 'image/*';
    replaceInput.hidden = true;
    replaceInput.dataset.wornInput = 'replace';
    replaceInput.setAttribute('aria-hidden', 'true');

    let replaceIndex = -1;
    infoBtn.onclick = () => {
      const willOpen = infoPanel.hidden;
      closeWornAddMenu(section);
      if (!willOpen) {
        closeWornInfo(section);
        return;
      }
      closeWornPopovers(section);
      infoPanel.hidden = false;
      infoBtn.setAttribute('aria-expanded', 'true');
      section.classList.add('worn-info-open');
    };
    addBtn.onclick = () => {
      const willOpen = addMenu.hidden;
      closeWornInfo(section);
      if (!willOpen) {
        closeWornAddMenu(section);
        return;
      }
      closeWornPopovers(section);
      addMenu.hidden = false;
      addBtn.setAttribute('aria-expanded', 'true');
      section.classList.add('worn-menu-open');
      try { galleryBtn.focus(); } catch { /* 忽略聚焦失败 */ }
    };
    manageBtn.onclick = () => {
      const next = !section.classList.contains('managing');
      section.classList.toggle('managing', next);
      if (next) wornManaging.add(manageKey);
      else wornManaging.delete(manageKey);
      manageBtn.textContent = next ? '完成' : '管理';
      manageBtn.setAttribute('aria-pressed', String(next));
      manageBtn.setAttribute('aria-label', next ? '完成管理上身效果照片' : '管理上身效果照片');
      if (!next) {
        closeWornAddMenu(section);
        closeWornInfo(section);
      }
    };
    galleryBtn.onclick = () => {
      closeWornAddMenu(section);
      setWornError(section, '');
      galleryInput.value = '';
      galleryInput.click();
    };
    cameraBtn.onclick = () => {
      closeWornAddMenu(section);
      setWornError(section, '');
      cameraInput.value = '';
      cameraInput.click();
    };
    galleryInput.onchange = async () => {
      const files = Array.from(galleryInput.files || []);
      galleryInput.value = '';
      await addWornFiles(section, kind, ownerId, files);
    };
    cameraInput.onchange = async () => {
      const files = Array.from(cameraInput.files || []);
      cameraInput.value = '';
      await addWornFiles(section, kind, ownerId, files);
    };
    replaceInput.onchange = async () => {
      const file = replaceInput.files && replaceInput.files[0];
      replaceInput.value = '';
      const index = replaceIndex;
      replaceIndex = -1;
      if (!file || index < 0) return;
      await replaceWornFile(section, kind, ownerId, index, file);
    };

    if (photos.length) {
      photos.forEach((src, index) => {
        const tile = document.createElement('div');
        tile.className = 'worn-photo';
        tile.dataset.wornIndex = String(index);
        const open = document.createElement('button');
        open.type = 'button';
        open.className = 'worn-photo-open';
        open.dataset.wornOpen = String(index);
        open.title = '点击放大查看';
        open.setAttribute('aria-label', '查看第 ' + (index + 1) + ' 张上身效果照片');
        const img = new Image();
        img.src = src;
        img.alt = '上身效果照片 ' + (index + 1);
        img.decoding = 'async';
        open.append(img);
        open.onclick = () => openWornViewer(
          wornPhotosOf(currentWornOwner(kind, ownerId)),
          index,
          kind === 'item' ? '衣物上身效果' : '搭配上身效果'
        );
        const bar = document.createElement('div');
        bar.className = 'worn-photo-actions';
        const replaceBtn = document.createElement('button');
        replaceBtn.type = 'button';
        replaceBtn.className = 'worn-photo-btn';
        replaceBtn.dataset.wornReplace = String(index);
        replaceBtn.textContent = '替换';
        replaceBtn.setAttribute('aria-label', '替换第 ' + (index + 1) + ' 张上身效果照片');
        replaceBtn.onclick = () => {
          setWornError(section, '');
          replaceIndex = index;
          replaceInput.value = '';
          replaceInput.click();
        };
        const deleteBtn = document.createElement('button');
        deleteBtn.type = 'button';
        deleteBtn.className = 'worn-photo-btn danger';
        deleteBtn.dataset.wornDelete = String(index);
        deleteBtn.textContent = '删除';
        deleteBtn.setAttribute('aria-label', '删除第 ' + (index + 1) + ' 张上身效果照片');
        deleteBtn.onclick = () => deleteWornPhoto(section, kind, ownerId, index);
        bar.append(replaceBtn, deleteBtn);
        tile.append(open, bar);
        grid.append(tile);
      });
    }

    if (empty) section.append(head, addMenu, infoPanel, empty, error, galleryInput, cameraInput, replaceInput);
    else section.append(head, addMenu, infoPanel, grid, error, galleryInput, cameraInput, replaceInput);
    return section;
  }

  function newOutfitId() {
    const used = new Set(state.outfits.map(outfit => outfit.id));
    let id;
    do {
      const tail = crypto.randomUUID
        ? crypto.randomUUID()
        : Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
      id = ('outfit-' + tail).slice(0, 64);
    } while (used.has(id));
    return id;
  }

  function nextOutfitName() {
    const names = new Set(state.outfits.map(outfit => outfit.name));
    let index = state.outfits.length + 1;
    let name = '搭配 ' + index;
    while (names.has(name)) {
      index += 1;
      name = '搭配 ' + index;
    }
    return name;
  }

  /* --------------------------------- 自动排版 -------------------------------- */

  function autoLayout(ids) {
    const count = ids.length;
    if (!count) return [];
    const presets = {
      1: { positions: [[50, 50]], scale: 1.25, rotations: [0] },
      2: { positions: [[32, 50], [68, 50]], scale: 0.94, rotations: [-4, 4] },
      3: { positions: [[50, 28], [28, 72], [72, 72]], scale: 0.86, rotations: [0, -5, 5] },
      4: { positions: [[29, 29], [71, 29], [29, 71], [71, 71]], scale: 0.72, rotations: [-4, 4, -3, 3] },
    };
    if (presets[count]) {
      const preset = presets[count];
      return ids.map((itemId, index) => ({
        itemId,
        x: preset.positions[index][0],
        y: preset.positions[index][1],
        scale: preset.scale,
        rotation: preset.rotations[index] || 0,
        opacity: 100,
        locked: false,
      }));
    }
    const columns = count <= 6 ? 2 : 3;
    const rows = Math.ceil(count / columns);
    const scale = columns === 2 ? (rows <= 3 ? 0.7 : 0.6) : 0.52;
    const rotations = [-4, 3, 0, -3, 4, 0];
    return ids.map((itemId, index) => {
      const column = index % columns;
      const row = Math.floor(index / columns);
      const inRow = Math.min(columns, count - row * columns);
      const offset = (columns - inRow) / 2;
      return {
        itemId,
        x: ((column + 0.5 + offset) / columns) * 100,
        y: ((row + 0.5) / rows) * 100,
        scale,
        rotation: rotations[index % rotations.length],
        opacity: 100,
        locked: false,
      };
    });
  }

  function applySelectionToDraft(draft, ids) {
    const imagePieces = draft.items.filter(piece => isImagePiece(piece)).map(piece => ({ ...piece }));
    const existing = new Map(draft.items.filter(piece => !isImagePiece(piece)).map(piece => [piece.itemId, piece]));
    const generated = autoLayout(ids);
    draft.items = ids.map((id, index) => existing.has(id)
      ? { ...existing.get(id) }
      : { ...generated[index] }).concat(imagePieces);
  }

  /* --------------------------------- 展示组件 -------------------------------- */

  function pieceStyle(piece) {
    return {
      left: piece.x + '%',
      top: piece.y + '%',
      width: (42 * piece.scale) + '%',
      transform: 'translate(-50%, -50%) rotate(' + piece.rotation + 'deg)',
      opacity: String(pieceOpacity(piece) / 100),
    };
  }

  function createPieceElement(piece, item) {
    const el = document.createElement('div');
    el.className = 'outfit-piece';
    if (isImagePiece(piece)) {
      el.dataset.imageId = piece.imageId;
      el.classList.add('outfit-piece-image');
    } else if (piece.itemId) {
      el.dataset.itemId = piece.itemId;
    }
    Object.assign(el.style, pieceStyle(piece));
    const src = pieceImage(piece, item);
    if (src) el.append(picture(src));
    else {
      const missing = document.createElement('span');
      missing.className = 'outfit-piece-missing';
      missing.textContent = '图片不可用';
      el.append(missing);
    }
    return el;
  }

  function buildBoardElement(outfit, className, interactive, itemLookup) {
    const lookup = typeof itemLookup === 'function' ? itemLookup : itemById;
    if (!Array.isArray(outfit.items)) return null;
    const board = document.createElement('div');
    board.className = 'outfit-board' + (className ? ' ' + className : '');
    let count = 0;
    outfit.items.forEach((piece, index) => {
      if (!pieceAvailable(piece, lookup)) return;
      const item = isImagePiece(piece) ? null : lookup(piece.itemId);
      const el = createPieceElement(piece, item);
      if (interactive) el.dataset.index = String(index);
      board.append(el);
      count += 1;
    });
    return count ? board : null;
  }

  function outfitThumbnail(outfit, itemLookup) {
    const box = document.createElement('div');
    box.className = 'outfit-thumb';
    if (outfit.cover && outfit.cover.kind === 'photo' && outfit.cover.src) {
      const img = new Image();
      img.alt = '';
      img.src = outfit.cover.src;
      box.append(img);
      return box;
    }
    const board = buildBoardElement(outfit, 'outfit-board-mini', false, itemLookup);
    if (board) {
      box.append(board);
    } else {
      const empty = document.createElement('span');
      empty.className = 'outfit-thumb-empty';
      empty.textContent = '暂无衣物';
      box.append(empty);
    }
    return box;
  }
  window.yixuOutfitThumbnail = outfitThumbnail;

  function outfitPieceSummary(outfit) {
    const pieces = Array.isArray(outfit.items) ? outfit.items : [];
    const imageCount = pieces.filter(isImagePiece).length;
    const linked = pieces.filter(piece => !isImagePiece(piece));
    const visibleLinked = linked.filter(piece => itemById(piece.itemId)).length;
    const missing = linked.length - visibleLinked;
    const parts = [];
    if (visibleLinked || !imageCount) parts.push(visibleLinked + ' 件衣物');
    if (imageCount) parts.push(imageCount + ' 张图片');
    return {
      text: parts.join(' · ') + (missing > 0 ? ' · 缺 ' + missing + ' 件' : ''),
      visible: visibleLinked + imageCount,
      visibleLinked,
      imageCount,
      missing,
    };
  }

  /* --------------------------------- 搭配列表页 ------------------------------- */

  let groupDialog = null;

  function renderOutfitGroupBar() {
    const bar = document.createElement('div');
    bar.id = 'outfitGroupBar';
    bar.className = 'outfit-group-bar';
    const scroll = document.createElement('div');
    scroll.id = 'outfitGroupScroll';
    scroll.className = 'outfit-group-scroll';
    scroll.setAttribute('role', 'group');
    scroll.setAttribute('aria-label', '搭配分组筛选');
    const groups = Array.isArray(state.outfitGroups) ? state.outfitGroups : [];
    const selectedGroups = Array.isArray(state.outfitGroupIds) ? state.outfitGroupIds : [];
    const makeChip = (id, text) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      const active = id ? selectedGroups.includes(id) : selectedGroups.length === 0;
      chip.className = 'outfit-group-chip' + (active ? ' active' : '');
      chip.dataset.groupId = id;
      chip.textContent = text;
      chip.setAttribute('aria-pressed', String(active));
      chip.onclick = () => {
        if (window.toggleOutfitGroupFilter) window.toggleOutfitGroupFilter(id);
        else if (window.setOutfitGroupFilter) window.setOutfitGroupFilter(id);
      };
      return chip;
    };
    scroll.append(makeChip('', '全部'));
    for (const group of groups) scroll.append(makeChip(group.id, group.name));
    bar.append(scroll);
    return bar;
  }

  function revealActiveGroupChip(bar) {
    const scroller = bar && bar.querySelector('#outfitGroupScroll');
    const active = scroller && scroller.querySelector('.outfit-group-chip.active');
    if (!scroller || !active || !scroller.clientWidth) return;
    const sr = scroller.getBoundingClientRect();
    const ar = active.getBoundingClientRect();
    if (ar.left >= sr.left - 1 && ar.right <= sr.right + 1) return;
    const max = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
    const target = scroller.scrollLeft + (ar.left - sr.left) - (scroller.clientWidth - ar.width) / 2;
    scroller.scrollLeft = Math.max(0, Math.min(max, target));
  }

  function ensureGroupDialog() {
    if (groupDialog) return groupDialog;
    groupDialog = document.createElement('dialog');
    groupDialog.id = 'outfitGroupDialog';
    groupDialog.className = 'outfit-group-dialog';
    groupDialog.setAttribute('aria-labelledby', 'outfitGroupDialogTitle');
    groupDialog.innerHTML = `
      <div class="dialog-head"><h2 id="outfitGroupDialogTitle">搭配分组管理</h2><button type="button" class="icon-btn" data-close aria-label="关闭">×</button></div>
      <div class="outfit-group-body">
        <p class="note outfit-group-tip">分组可多选归属；删除分组不会删除搭配，只会移除归属。</p>
        <div class="outfit-group-add-row">
          <input id="outfitGroupNewName" maxlength="20" placeholder="新分组名称" autocomplete="off" aria-label="新分组名称">
          <button type="button" id="outfitGroupAdd" class="primary">添加分组</button>
        </div>
        <div id="outfitGroupList" class="outfit-group-list"></div>
      </div>
      <p class="error" role="alert"></p>
      <div class="actions"><button type="button" data-close>完成</button></div>`;
    document.body.appendChild(groupDialog);
    groupDialog.querySelectorAll('[data-close]').forEach(btn => { btn.onclick = () => groupDialog.close(); });
    groupDialog.querySelector('#outfitGroupAdd').onclick = async () => {
      const input = groupDialog.querySelector('#outfitGroupNewName');
      const name = input.value.trim();
      const error = groupDialog.querySelector('.error');
      error.textContent = '';
      if (!name) { error.textContent = '请输入分组名称。'; input.focus(); return; }
      let used = new Set((state.outfitGroups || []).map(group => group.id));
      let id;
      do {
        const tail = crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
        id = ('group-' + tail).slice(0, 64);
      } while (used.has(id));
      await persistGroups([...(state.outfitGroups || []), { id, name }], '分组已添加');
      if (!error.textContent) input.value = '';
    };
    return groupDialog;
  }

  async function persistGroups(nextGroups, message) {
    const dialog = ensureGroupDialog();
    const error = dialog.querySelector('.error');
    if (error) error.textContent = '';
    try {
      await store.saveOutfitGroups(nextGroups);
      await refresh();
      renderGroupDialog();
      if (editorDialog.open && editorState) renderEditorGroupSelector();
      if (message) toast(message);
    } catch (e) {
      if (error) error.textContent = e && e.message ? e.message : '保存分组失败，请重试。';
    }
  }

  function renderGroupDialog() {
    const dialog = ensureGroupDialog();
    const list = dialog.querySelector('#outfitGroupList');
    list.replaceChildren();
    const groups = Array.isArray(state.outfitGroups) ? state.outfitGroups : [];
    if (!groups.length) {
      const note = document.createElement('p');
      note.className = 'note';
      note.textContent = '还没有自定义分组，先在上方输入名称创建。';
      list.append(note);
      return;
    }
    for (const group of groups) {
      const row = document.createElement('div');
      row.className = 'outfit-group-row';
      row.dataset.groupId = group.id;
      const input = document.createElement('input');
      input.className = 'outfit-group-name-input';
      input.maxLength = 20;
      input.value = group.name;
      input.setAttribute('aria-label', '分组名称');
      const save = document.createElement('button');
      save.type = 'button';
      save.className = 'pale-btn outfit-group-rename';
      save.textContent = '改名';
      input.addEventListener('keydown', event => {
        if (event.key === 'Enter') { event.preventDefault(); save.click(); }
      });
      save.onclick = () => {
        const name = input.value.trim();
        if (!name) {
          dialog.querySelector('.error').textContent = '分组名称不能为空。';
          return;
        }
        const next = groups.map(item => item.id === group.id ? { ...item, name } : item);
        persistGroups(next, '分组已改名');
      };
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'pale-btn danger outfit-group-delete';
      del.textContent = '删除';
      del.onclick = async () => {
        try {
          await store.removeOutfitGroup(group.id);
          await refresh();
          if (editorState) {
            editorState.draft.groupIds = (editorState.draft.groupIds || []).filter(id => id !== group.id);
            renderEditorGroupSelector();
          }
          renderGroupDialog();
          toast('分组已删除，搭配已保留');
        } catch (e) {
          dialog.querySelector('.error').textContent = e && e.message ? e.message : '删除分组失败，请重试。';
        }
      };
      row.append(input, save, del);
      list.append(row);
    }
  }

  function openOutfitGroupManager() {
    const dialog = ensureGroupDialog();
    setDialogError(dialog, '');
    renderGroupDialog();
    if (!dialog.open) dialog.showModal();
  }
  window.openOutfitGroupManager = openOutfitGroupManager;

  function ensureEditorGroupSelector() {
    let box = document.getElementById('outfitGroupSelector');
    if (box) return box;
    const nameInput = $('#outfitName');
    const anchor = nameInput ? (nameInput.closest('.outfit-name-label') || nameInput.parentNode) : null;
    if (!anchor || !anchor.parentNode) return null;
    box = document.createElement('div');
    box.id = 'outfitGroupSelector';
    box.className = 'outfit-group-selector';
    box.innerHTML = '<span class="outfit-group-title">所属分组（可多选）</span><div id="outfitGroupChips" class="outfit-group-chips"></div>';
    anchor.after(box);
    return box;
  }

  function renderEditorGroupSelector() {
    if (!editorState) return;
    const box = ensureEditorGroupSelector();
    if (!box) return;
    const chips = box.querySelector('#outfitGroupChips');
    chips.replaceChildren();
    const groups = Array.isArray(state.outfitGroups) ? state.outfitGroups : [];
    if (!groups.length) {
      const note = document.createElement('span');
      note.className = 'note';
      note.textContent = '暂无分组，可在搭配页点「管理分组」创建。';
      chips.append(note);
      return;
    }
    if (!Array.isArray(editorState.draft.groupIds)) editorState.draft.groupIds = [];
    for (const group of groups) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'outfit-group-chip' + (editorState.draft.groupIds.includes(group.id) ? ' active' : '');
      chip.dataset.groupId = group.id;
      chip.textContent = group.name;
      chip.setAttribute('aria-pressed', String(editorState.draft.groupIds.includes(group.id)));
      chip.onclick = () => {
        if (!editorState) return;
        const ids = editorState.draft.groupIds || [];
        const index = ids.indexOf(group.id);
        if (index >= 0) ids.splice(index, 1);
        else ids.push(group.id);
        renderEditorGroupSelector();
      };
      chips.append(chip);
    }
  }

  window.renderOutfitsPage = outfits => {
    const box = $('#outfitsView');
    box.replaceChildren();
    const manageBtn = document.getElementById('outfitManageGroups');
    if (manageBtn) manageBtn.onclick = () => openOutfitGroupManager();
    const groupBar = renderOutfitGroupBar();
    box.append(groupBar);
    revealActiveGroupChip(groupBar);
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => revealActiveGroupChip(groupBar));
    const list = [...outfits];
    const hasActiveFilter = Boolean(state.query || (state.outfitGroupIds && state.outfitGroupIds.length) || (state.subIds && state.subIds.length) || (state.colors && state.colors.length) || (state.filterCounts && state.filterCounts.length));
    if (!list.length) {
      const empty = document.createElement('div');
      empty.className = 'outfits-empty';
      empty.innerHTML = icon('hanger');
      const title = document.createElement('h2');
      title.textContent = hasActiveFilter ? '没有符合条件的搭配' : '还没有搭配';
      const tip = document.createElement('p');
      tip.className = 'note';
      tip.textContent = hasActiveFilter ? '换个关键词或筛选条件试试，或新建一套搭配。' : '从衣橱里选几件衣物，自动排版成一套搭配，还能用相册真人穿搭照当封面。';
      const action = document.createElement('button');
      action.type = 'button';
      action.className = 'primary';
      action.textContent = hasActiveFilter ? '清除筛选' : '新建搭配';
      action.onclick = () => {
        if (hasActiveFilter) {
          state.query = '';
          state.outfitGroupIds = [];
          state.subIds = [];
          state.colors = [];
          state.filterCounts = [];
          $('#query').value = '';
          render();
        } else {
          window.openOutfitPicker();
        }
      };
      empty.append(title, tip, action);
      box.append(empty);
      return;
    }
    const grid = document.createElement('div');
    grid.className = 'outfit-grid outfit-view-' + (state.outfitView || 'grid3');
    for (const outfit of list) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'outfit-card';
      card.dataset.outfitId = outfit.id;
      card.append(outfitThumbnail(outfit));
      const info = document.createElement('span');
      info.className = 'outfit-card-info';
      const name = document.createElement('strong');
      name.textContent = outfit.name;
      const meta = document.createElement('span');
      meta.className = 'outfit-card-meta';
      meta.textContent = (typeof outfit.note === 'string' ? outfit.note.trim() : '') || '无备注';
      info.append(name, meta);
      card.append(info);
      card.onclick = () => openOutfitView(outfit.id);
      grid.append(card);
    }
    box.append(grid);
  };

  /* ---------------------------------- 衣物详情 -------------------------------- */

  function appendItemDetails(body, item) {
    const schema = window.wardrobeStore.itemDetailSchema;
    if (!schema) return;
    const size = typeof item.size === 'string' ? item.size.trim() : '';
    const measurements = item.measurements && typeof item.measurements === 'object' && !Array.isArray(item.measurements)
      ? item.measurements : {};
    const filled = schema.measurementFields.filter(field => {
      const value = measurements[field.key];
      return (typeof value === 'string' || typeof value === 'number') && String(value).trim();
    });
    const fit = schema.fitOptions.find(option => option.key === item.fit) || null;
    const note = typeof item.note === 'string' ? item.note : '';
    const careKeys = Array.isArray(item.care) ? item.care : [];
    const careLabels = careKeys
      .map(key => (schema.careOptions || []).find(option => option.key === key))
      .filter(Boolean);
    const careNote = typeof item.careNote === 'string' ? item.careNote : '';
    if (!size && !filled.length && !fit && !note.trim() && !careLabels.length && !careNote.trim()) return;
    const extra = document.createElement('section');
    extra.className = 'detail-extra';
    if (size) {
      const row = document.createElement('p');
      row.className = 'detail-size';
      const label = document.createElement('span');
      label.className = 'detail-extra-label';
      label.textContent = '尺码';
      const value = document.createElement('span');
      value.className = 'detail-size-value';
      value.textContent = size;
      row.append(label, value);
      extra.append(row);
    }
    if (filled.length || fit) {
      const section = document.createElement('div');
      section.className = 'detail-measures';
      const heading = document.createElement('h4');
      heading.textContent = '详细尺寸';
      section.append(heading);
      if (filled.length) {
        const grid = document.createElement('dl');
        grid.className = 'detail-measure-grid';
        for (const field of filled) {
          const pair = document.createElement('div');
          pair.className = 'detail-measure-item';
          const dt = document.createElement('dt');
          dt.textContent = field.label;
          const dd = document.createElement('dd');
          dd.textContent = String(measurements[field.key]).trim() + ' cm';
          pair.append(dt, dd);
          grid.append(pair);
        }
        section.append(grid);
      }
      if (fit) {
        const row = document.createElement('p');
        row.className = 'detail-fit';
        const label = document.createElement('span');
        label.className = 'detail-extra-label';
        label.textContent = '穿着感受';
        const value = document.createElement('span');
        value.className = 'detail-fit-value';
        value.textContent = fit.label;
        row.append(label, value);
        section.append(row);
      }
      extra.append(section);
    }
    if (note.trim()) {
      const section = document.createElement('div');
      section.className = 'detail-note';
      const heading = document.createElement('h4');
      heading.textContent = '备注';
      section.append(heading);
      const text = document.createElement('p');
      text.className = 'detail-note-text';
      text.textContent = note;
      section.append(text);
      extra.append(section);
    }
    if (careLabels.length || careNote.trim()) {
      const section = document.createElement('div');
      section.className = 'detail-care';
      const heading = document.createElement('h4');
      heading.textContent = '洗护方式';
      section.append(heading);
      if (careLabels.length) {
        const chips = document.createElement('div');
        chips.className = 'detail-care-chips';
        for (const option of careLabels) {
          const chip = document.createElement('span');
          chip.className = 'care-chip active detail-care-chip';
          chip.textContent = option.label;
          chips.append(chip);
        }
        section.append(chips);
      }
      if (careNote.trim()) {
        const p = document.createElement('p');
        p.className = 'detail-note-text';
        p.textContent = careNote;
        section.append(p);
      }
      extra.append(section);
    }
    body.append(extra);
  }

  function renderItemDetail() {
    const item = detailItemId ? itemById(detailItemId) : null;
    const body = $('#itemDetailBody');
    body.replaceChildren();
    if (!item) {
      const note = document.createElement('p');
      note.className = 'note';
      note.textContent = '这件衣物已不存在。';
      body.append(note);
      $('#detailEdit').hidden = true;
      return;
    }
    $('#detailEdit').hidden = false;
    const main = document.createElement('div');
    main.className = 'detail-main';
    const pic = document.createElement('div');
    pic.className = 'detail-picture';
    pic.append(picture(window.itemDisplaySrc ? window.itemDisplaySrc(item) : (store.itemImage ? store.itemImage(item) : item.photo)));
    const info = document.createElement('div');
    info.className = 'detail-info';
    const name = document.createElement('h3');
    name.textContent = item.name;
    const facts = document.createElement('p');
    facts.className = 'detail-facts';
    if (item.color) {
      const colorWrap = document.createElement('span');
      colorWrap.className = 'detail-color';
      const dot = document.createElement('i');
      dot.className = 'detail-dot';
      dot.style.background = colors[item.color] || 'var(--line)';
      dot.setAttribute('aria-hidden', 'true');
      const sr = document.createElement('span');
      sr.className = 'detail-color-label';
      sr.textContent = '颜色：';
      const colorText = document.createElement('span');
      colorText.textContent = item.color;
      colorWrap.append(dot, sr, colorText);
      facts.append(colorWrap);
      const sep = document.createElement('i');
      sep.className = 'detail-sep';
      sep.setAttribute('aria-hidden', 'true');
      facts.append(sep);
    }
    const category = document.createElement('span');
    category.textContent = item.category + ' · ' + item.type;
    facts.append(category);
    const sep2 = document.createElement('i');
    sep2.className = 'detail-sep';
    sep2.setAttribute('aria-hidden', 'true');
    facts.append(sep2);
    const favorite = document.createElement('span');
    favorite.className = item.favorite ? 'detail-fav is-fav' : 'detail-fav';
    favorite.textContent = item.favorite ? '已收藏' : '未收藏';
    facts.append(favorite);
    info.append(name, facts);
    main.append(pic, info);
    body.append(main);
    appendItemDetails(body, item);
    body.append(buildWornAlbumSection('item', item.id, item.wornPhotos));

    const section = document.createElement('section');
    section.className = 'detail-outfits';
    const used = [...state.outfits]
      .filter(outfit => Array.isArray(outfit.items) && outfit.items.some(piece => !isImagePiece(piece) && piece.itemId === item.id))
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    const head = document.createElement('div');
    head.className = 'detail-related-head';
    const heading = document.createElement('h3');
    heading.textContent = '相关搭配';
    const count = document.createElement('span');
    count.className = 'detail-related-count';
    count.textContent = used.length + ' 套';
    head.append(heading, count);
    section.append(head);
    if (!used.length) {
      const note = document.createElement('p');
      note.className = 'note';
      note.textContent = '还没有搭配使用这件衣物。';
      section.append(note);
    } else {
      const grid = document.createElement('div');
      grid.className = 'outfit-mini-grid';
      for (const outfit of used) {
        const mini = document.createElement('button');
        mini.type = 'button';
        mini.className = 'outfit-mini';
        mini.dataset.outfitId = outfit.id;
        mini.title = '查看搭配「' + outfit.name + '」';
        mini.append(outfitThumbnail(outfit));
        const metaRow = document.createElement('span');
        metaRow.className = 'outfit-mini-meta';
        const label = document.createElement('strong');
        label.textContent = outfit.name;
        const arrow = document.createElement('span');
        arrow.className = 'outfit-mini-arrow';
        arrow.innerHTML = icon('front');
        arrow.setAttribute('aria-hidden', 'true');
        metaRow.append(label, arrow);
        mini.append(metaRow);
        mini.onclick = () => openOutfitView(outfit.id);
        grid.append(mini);
      }
      section.append(grid);
    }
    const create = document.createElement('button');
    create.type = 'button';
    create.className = 'pale-btn';
    create.innerHTML = icon('plus') + '<span>用它新建搭配</span>';
    create.onclick = () => {
      if (detailDialog.open) detailDialog.close();
      window.openOutfitPicker({selected: [item.id]});
    };
    section.append(create);
    body.append(section);
  }

  window.openItemDetail = value => {
    const item = typeof value === 'string' ? itemById(value) : (value ? itemById(value.id) || value : null);
    if (!item) {
      toast('这件衣物已不存在');
      return;
    }
    if (detailItemId) wornManaging.delete('item:' + detailItemId);
    detailItemId = item.id;
    renderItemDetail();
    if (!detailDialog.open) detailDialog.showModal();
  };

  $('#detailEdit').onclick = () => {
    const item = detailItemId ? itemById(detailItemId) : null;
    if (!item) return;
    if (detailDialog.open) detailDialog.close();
    window.openEditor(item);
  };
  detailDialog.addEventListener('close', () => {
    if (detailDialog.open) return;
    if (detailItemId) wornManaging.delete('item:' + detailItemId);
    detailItemId = null;
  });

  /* ---------------------------------- 衣物选择 -------------------------------- */

  function ensurePickerFilters() {
    if (!pickerDialog) return null;
    let wrap = pickerDialog.querySelector('#outfitPickerFilters');
    if (wrap) return wrap;
    const tip = pickerDialog.querySelector('.picker-tip');
    wrap = document.createElement('div');
    wrap.id = 'outfitPickerFilters';
    wrap.className = 'picker-filters';
    wrap.innerHTML = `
      <div id="outfitPickTops" class="picker-tops" role="group" aria-label="衣物大类"></div>
      <div class="picker-search-row">
        <div class="picker-filter-search"><span class="sr-only">搜索衣物</span><input id="outfitPickSearch" type="search" placeholder="搜索名称、分类、颜色" aria-label="搜索衣物" autocomplete="off" spellcheck="false"><button type="button" id="outfitPickSearchClear" class="picker-search-clear" hidden aria-label="清空搜索" title="清空搜索">×</button></div>
        <button type="button" id="outfitPickFilterBtn" class="picker-filter-clear" aria-pressed="false" title="筛选衣物">筛选</button>
      </div>
      <div id="outfitPickTags" class="applied picker-tags" hidden></div>
      <p id="outfitPickFilterInfo" class="note picker-filter-info" role="status"></p>
      <div id="outfitPickSubnav" class="picker-subnav" role="group" aria-label="衣物小类" hidden></div>`;
    if (tip && tip.parentNode) tip.after(wrap);
    else {
      const head = pickerDialog.querySelector('.dialog-head');
      if (head && head.parentNode) head.after(wrap);
      else pickerDialog.prepend(wrap);
    }
    const search = wrap.querySelector('#outfitPickSearch');
    search.oninput = event => {
      if (!pickerState) return;
      pickerState.query = event.target.value || '';
      renderPicker();
    };
    wrap.querySelector('#outfitPickSearchClear').onclick = event => {
      event.preventDefault();
      event.stopPropagation();
      if (!pickerState) return;
      pickerState.query = '';
      renderPicker();
    };
    wrap.querySelector('#outfitPickFilterBtn').onclick = () => {
      if (!pickerState || typeof window.openYixuFilter !== 'function') return;
      window.openYixuFilter({
        mode: 'wardrobe',
        filter: pickerState,
        title: '筛选选衣',
        unit: '件',
        countFn: draft => state.items.filter(item => pickerMatch(item, draft)).length,
        onApply: draft => {
          if (!pickerState) return;
          pickerState.subIds = Array.isArray(draft.subIds) ? draft.subIds.slice() : [];
          pickerState.colors = Array.isArray(draft.colors) ? draft.colors.slice() : [];
          pickerState.size = typeof draft.size === 'string' ? draft.size : '';
          pickerState.filterCounts = [];
          pickerState.outfitGroupIds = [];
          if (pickerState.page !== 'all') {
            const top = topById(pickerState.page);
            if (top && pickerState.subIds.some(id => {
              const found = subById(id);
              return !found || found.top.id !== top.id;
            })) pickerState.page = 'all';
          }
          renderPicker();
        },
      });
    };
    return wrap;
  }

  function pickerTopMatch(item, page) {
    if (!page || page === 'all') return true;
    const top = topById(page);
    return Boolean(top) && item.category === top.name;
  }

  function switchPickerTop(pageKey) {
    if (!pickerState) return;
    pickerState.page = pageKey && topById(pageKey) ? pageKey : 'all';
    pickerState.subIds = [];
    pickerState.colors = [];
    pickerState.size = '';
    pickerState.filterCounts = [];
    pickerState.outfitGroupIds = [];
    pickerState.query = '';
    renderPicker();
    const body = $('#outfitPickerBody');
    if (body) body.scrollTop = 0;
  }

  function clearPickerFilters() {
    if (!pickerState) return;
    pickerState.page = 'all';
    pickerState.subIds = [];
    pickerState.colors = [];
    pickerState.size = '';
    pickerState.filterCounts = [];
    pickerState.outfitGroupIds = [];
    pickerState.query = '';
    renderPicker();
  }

  function fillPickerTops() {
    const wrap = pickerDialog.querySelector('#outfitPickerFilters');
    const bar = wrap && wrap.querySelector('#outfitPickTops');
    if (!bar || !pickerState) return;
    bar.replaceChildren();
    const addTile = (pageKey, label, iconDef) => {
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'cat-tile';
      tile.dataset.topId = pageKey;
      tile.append(categoryIconElement(iconDef));
      const text = document.createElement('span');
      text.className = 'cat-tile-label';
      text.textContent = label;
      tile.append(text);
      mark(tile, pickerState.page === pageKey);
      tile.onclick = () => switchPickerTop(pageKey);
      bar.append(tile);
    };
    addTile('all', '全部', { kind: 'builtin', key: 'grid' });
    for (const top of categoryTree) addTile(top.id, top.name, top.icon);
    const active = bar.querySelector('.active');
    if (active && active.offsetWidth) bar.scrollLeft = active.offsetLeft - (bar.clientWidth - active.offsetWidth) / 2;
  }

  function fillPickerSubnav() {
    const wrap = pickerDialog.querySelector('#outfitPickerFilters');
    const bar = wrap && wrap.querySelector('#outfitPickSubnav');
    if (!bar || !pickerState) return;
    bar.replaceChildren();
    const pageTop = pickerState.page !== 'all' ? topById(pickerState.page) : null;
    const show = Boolean(pageTop && (pageTop.children || []).length);
    bar.hidden = !show;
    if (!show) return;
    const allBtn = subnavButton('全部', null, !pickerState.subIds.length, () => {
      pickerState.subIds = [];
      renderPicker();
    });
    allBtn.dataset.subId = 'all';
    const childIds = pageTop.children.map(child => child.id);
    const allChildrenSelected = childIds.length > 0 && childIds.every(id => pickerState.subIds.includes(id));
    const allSelectBtn = subnavButton('全选', null, allChildrenSelected, () => {
      if (allChildrenSelected) pickerState.subIds = pickerState.subIds.filter(id => !childIds.includes(id));
      else pickerState.subIds = [...new Set([...pickerState.subIds, ...childIds])];
      renderPicker();
    });
    allSelectBtn.dataset.subId = 'all-select';
    bar.append(allBtn, allSelectBtn);
    for (const child of pageTop.children) {
      const btn = subnavButton(child.name, child.icon, pickerState.subIds.includes(child.id), () => {
        if (pickerState.subIds.includes(child.id)) pickerState.subIds = pickerState.subIds.filter(id => id !== child.id);
        else pickerState.subIds = [...pickerState.subIds, child.id];
        renderPicker();
      });
      btn.dataset.subId = child.id;
      bar.append(btn);
    }
    const active = bar.querySelector('.active');
    if (active && active.offsetWidth) bar.scrollLeft = active.offsetLeft - (bar.clientWidth - active.offsetWidth) / 2;
  }

  function fillPickerFilters(items, shown) {
    const wrap = ensurePickerFilters();
    if (!wrap || !pickerState) return;
    const search = wrap.querySelector('#outfitPickSearch');
    const searchClear = wrap.querySelector('#outfitPickSearchClear');
    const searchWrap = wrap.querySelector('.picker-filter-search');
    const filterBtn = wrap.querySelector('#outfitPickFilterBtn');
    const info = wrap.querySelector('#outfitPickFilterInfo');
    const query = pickerState.query || '';
    if (search.value !== query) search.value = query;
    if (searchWrap) searchWrap.classList.toggle('has-value', Boolean(query.trim()));
    if (searchClear) searchClear.hidden = !query.trim();
    fillPickerTops();
    fillPickerSubnav();
    const tagsBox = wrap.querySelector('#outfitPickTags');
    if (tagsBox) window.renderYixuFilterTags(tagsBox, 'wardrobe', pickerState, () => renderPicker());
    const filterActive = filterIsActive('wardrobe', pickerState) || Boolean(query.trim());
    if (filterBtn) {
      filterBtn.classList.toggle('active', filterActive);
      filterBtn.setAttribute('aria-pressed', String(filterActive));
      filterBtn.textContent = '筛选';
      filterBtn.title = filterActive ? '已选筛选条件' : '筛选衣物';
    }
    let hiddenSelected = 0;
    for (const id of pickerState.selected) {
      const item = items.find(x => x.id === id);
      if (item && !pickerMatch(item)) hiddenSelected += 1;
    }
    if (info) {
      const viewActive = pickerState.page !== 'all' || filterIsActive('wardrobe', pickerState) || Boolean(query.trim());
      info.textContent = viewActive
        ? '当前显示 ' + shown + ' 件 / 共 ' + items.length + ' 件' + (hiddenSelected ? ' · 另有 ' + hiddenSelected + ' 件已选被隐藏' : '')
        : (items.length ? '共 ' + items.length + ' 件衣物' : '');
    }
  }

  function pickerMatch(item, filter) {
    if (!pickerState || !item) return false;
    if (!pickerTopMatch(item, pickerState.page)) return false;
    const f = filter || pickerState;
    const query = Object.prototype.hasOwnProperty.call(f, 'query') ? f.query : pickerState.query;
    return itemFilterMatch(item, {
      subIds: Array.isArray(f.subIds) ? f.subIds : [],
      colors: Array.isArray(f.colors) ? f.colors : [],
      size: typeof f.size === 'string' ? f.size : '',
      query: query || '',
    }, true);
  }

  function pickerIds() {
    return state.items
      .filter(item => pickerState && pickerState.selected.has(item.id))
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(item => item.id);
  }

  function renderPicker() {
    const body = $('#outfitPickerBody');
    body.replaceChildren();
    setDialogError(pickerDialog, '');
    const items = [...state.items].sort((a, b) => b.createdAt - a.createdAt);
    const filtered = items.filter(item => pickerMatch(item));
    fillPickerFilters(items, filtered.length);
    if (!items.length) {
      const note = document.createElement('p');
      note.className = 'note';
      note.textContent = '衣橱里还没有衣物，请先添加衣物再创建搭配。';
      body.append(note);
    } else if (!filtered.length) {
      const empty = document.createElement('div');
      empty.className = 'picker-empty';
      const note = document.createElement('p');
      note.className = 'note';
      let hiddenSelected = 0;
      for (const id of pickerState.selected) {
        const item = items.find(x => x.id === id);
        if (item && !pickerMatch(item)) hiddenSelected += 1;
      }
      note.textContent = hiddenSelected
        ? '没有符合条件的衣物，另有 ' + hiddenSelected + ' 件已选被筛选隐藏，可清除筛选查看全部。'
        : '没有符合条件的衣物，可清除筛选查看全部。';
      const clear = document.createElement('button');
      clear.type = 'button';
      clear.id = 'outfitPickEmptyClear';
      clear.className = 'pale-btn picker-empty-clear';
      clear.textContent = '清除筛选';
      clear.onclick = () => clearPickerFilters();
      empty.append(note, clear);
      body.append(empty);
    } else {
      const grid = document.createElement('div');
      grid.className = 'pick-grid';
      for (const item of filtered) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'pick-item';
        button.dataset.itemId = item.id;
        const active = pickerState.selected.has(item.id);
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', String(active));
        const pic = document.createElement('span');
        pic.className = 'pick-pic';
        pic.append(picture(window.itemDisplaySrc ? window.itemDisplaySrc(item) : (store.itemImage ? store.itemImage(item) : item.photo)));
        const check = document.createElement('span');
        check.className = 'pick-check';
        check.innerHTML = icon('check');
        const name = document.createElement('span');
        name.className = 'pick-name';
        name.textContent = item.name;
        const meta = document.createElement('small');
        meta.className = 'pick-meta';
        meta.textContent = [item.category, item.type].filter(Boolean).join(' · ') || '未分类';
        button.append(pic, check, name, meta);
        button.onclick = () => {
          if (pickerState.selected.has(item.id)) pickerState.selected.delete(item.id);
          else pickerState.selected.add(item.id);
          const nowActive = pickerState.selected.has(item.id);
          button.classList.toggle('active', nowActive);
          button.setAttribute('aria-pressed', String(nowActive));
          updatePickerFooter();
        };
        grid.append(button);
      }
      body.append(grid);
    }
    updatePickerFooter();
  }

  function updatePickerFooter() {
    const count = pickerState ? pickerState.selected.size : 0;
    $('#outfitPickCount').textContent = '已选 ' + count + ' 件';
    $('#outfitPickNext').disabled = count === 0;
  }

  let pickerSkipButton = null;
  function ensurePickerSkipButton() {
    if (pickerSkipButton) return pickerSkipButton;
    const next = $('#outfitPickNext');
    if (!next || !next.parentNode) return null;
    pickerSkipButton = document.createElement('button');
    pickerSkipButton.type = 'button';
    pickerSkipButton.id = 'outfitPickSkip';
    pickerSkipButton.className = 'picker-skip';
    pickerSkipButton.textContent = '仅图片开始';
    pickerSkipButton.title = '不选衣物，直接创建搭配后从相册添加图片图层';
    next.parentNode.insertBefore(pickerSkipButton, next);
    pickerSkipButton.onclick = () => {
      if (!pickerState || pickerState.onConfirm) return;
      const statePicker = pickerState;
      const ids = pickerIds();
      statePicker.finished = true;
      pickerState = null;
      if (pickerDialog.open) pickerDialog.close();
      openNewOutfit(ids);
    };
    return pickerSkipButton;
  }

  function openNewOutfit(ids) {
    const now = Date.now();
    openOutfitEditor({
      id: newOutfitId(),
      name: nextOutfitName(),
      items: autoLayout(ids),
      cover: { kind: 'layout' },
      createdAt: now,
      updatedAt: now,
    }, true);
  }

  window.openOutfitPicker = options => {
    const opts = options || {};
    const selected = new Set(Array.isArray(opts.selected) ? opts.selected : []);
    for (const id of [...selected]) if (!itemById(id)) selected.delete(id);
    pickerState = {
      page: 'all',
      subIds: [],
      colors: [],
      size: '',
      filterCounts: [],
      outfitGroupIds: [],
      query: '',
      selected,
      onConfirm: typeof opts.onConfirm === 'function' ? opts.onConfirm : null,
      onCancel: typeof opts.onCancel === 'function' ? opts.onCancel : null,
      finished: false,
    };
    $('#outfitPickerTitle').textContent = opts.title || '选择衣物';
    $('#outfitPickNext').textContent = opts.nextLabel || '下一步：排版';
    const skip = ensurePickerSkipButton();
    if (skip) skip.hidden = Boolean(opts.onConfirm);
    renderPicker();
    if (!pickerDialog.open) pickerDialog.showModal();
  };

  $('#outfitPickNext').onclick = () => {
    if (!pickerState || !pickerState.selected.size) return;
    const statePicker = pickerState;
    const ids = pickerIds();
    statePicker.finished = true;
    pickerState = null;
    if (pickerDialog.open) pickerDialog.close();
    if (statePicker.onConfirm) {
      statePicker.onConfirm(ids);
    } else {
      openNewOutfit(ids);
    }
  };
  pickerDialog.addEventListener('close', () => {
    if (!pickerState || pickerDialog.open) return;
    const statePicker = pickerState;
    pickerState = null;
    if (!statePicker.finished && statePicker.onCancel) statePicker.onCancel();
  });

  /* ---------------------------------- 搭配编辑 -------------------------------- */

  function applyPieceStyle(index) {
    if (!editorState) return;
    const piece = editorState.draft.items[index];
    if (!piece) return;
    const el = editorBoard.querySelector('.outfit-piece[data-index="' + index + '"]');
    if (el) Object.assign(el.style, pieceStyle(piece));
  }

  function selectPiece(index) {
    if (!editorState) return;
    editorState.selectedIndex = index;
    for (const el of editorBoard.querySelectorAll('.outfit-piece')) {
      el.classList.toggle('selected', Number(el.dataset.index) === index);
    }
    renderPieceTools();
    renderLayerList();
  }

  function renderEditorBoard() {
    activePointers = new Map();
    gesture = null;
    lastTap = null;
    if (editorState) editorState.pendingTap = null;
    editorBoard.replaceChildren();
    if (!editorState) return;
    const draft = editorState.draft;
    draft.items.forEach((piece, index) => {
      if (!pieceAvailable(piece)) return;
      const item = isImagePiece(piece) ? null : itemById(piece.itemId);
      const el = createPieceElement(piece, item);
      el.dataset.index = String(index);
      if (editorState.selectedIndex === index) el.classList.add('selected');
      if (pieceLocked(piece)) el.classList.add('locked');
      if (isPieceHidden(piece)) el.classList.add('is-hidden');
      editorBoard.append(el);
    });
    const missing = draft.items.filter(piece => piece.itemId && !itemById(piece.itemId)).length;
    const note = $('#outfitMissingNote');
    note.hidden = !missing;
    note.textContent = missing
      ? '有 ' + missing + ' 件衣物已不存在，不会显示在布局中；保存修改时会自动移除这些引用，不影响其他数据。'
      : '';
    renderPieceTools();
    renderLayerList();
  }

  function toolAction(action, label) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.action = action;
    button.textContent = label;
    button.onclick = () => {
      if (!editorState) return;
      lastTap = null;
      const draft = editorState.draft;
      const index = editorState.selectedIndex;
      if (index === null || index < 0 || index >= draft.items.length) return;
      const piece = draft.items[index];
      if (!pieceAvailable(piece)) return;
      if (action === 'scale-up') {
        if (pieceLocked(piece)) return;
        piece.scale = clamp(piece.scale * 1.15, 0.2, 4);
        applyPieceStyle(index);
        renderEditorCover();
      } else if (action === 'scale-down') {
        if (pieceLocked(piece)) return;
        piece.scale = clamp(piece.scale / 1.15, 0.2, 4);
        applyPieceStyle(index);
        renderEditorCover();
      } else if (action === 'rotate-left') {
        if (pieceLocked(piece)) return;
        piece.rotation = normalizeAngle(piece.rotation - 15);
        applyPieceStyle(index);
        renderEditorCover();
      } else if (action === 'rotate-right') {
        if (pieceLocked(piece)) return;
        piece.rotation = normalizeAngle(piece.rotation + 15);
        applyPieceStyle(index);
        renderEditorCover();
      } else if (action === 'up' || action === 'down' || action === 'front' || action === 'back') {
        movePieceLayer(index, action);
      } else if (action === 'lock') {
        togglePieceLock(index);
      } else if (action === 'hide') {
        togglePieceHidden(index);
      } else if (action === 'remove') {
        editorState.hiddenIds.delete(pieceKey(piece));
        draft.items.splice(index, 1);
        editorState.selectedIndex = null;
        renderEditorBoard();
        renderEditorCover();
      }
    };
    return button;
  }

  function movePieceLayer(index, action) {
    if (!editorState) return;
    const draft = editorState.draft;
    const valid = [];
    draft.items.forEach((piece, i) => {
      if (pieceAvailable(piece)) valid.push(i);
    });
    const pos = valid.indexOf(index);
    if (pos < 0) return;
    const moving = draft.items[index];
    if (action === 'up') {
      if (pos >= valid.length - 1) return;
      const other = valid[pos + 1];
      draft.items[index] = draft.items[other];
      draft.items[other] = moving;
      editorState.selectedIndex = other;
    } else if (action === 'down') {
      if (pos <= 0) return;
      const other = valid[pos - 1];
      draft.items[index] = draft.items[other];
      draft.items[other] = moving;
      editorState.selectedIndex = other;
    } else if (action === 'front') {
      if (pos >= valid.length - 1) return;
      draft.items.splice(index, 1);
      draft.items.push(moving);
      editorState.selectedIndex = draft.items.indexOf(moving);
    } else if (action === 'back') {
      if (pos <= 0) return;
      draft.items.splice(index, 1);
      draft.items.unshift(moving);
      editorState.selectedIndex = draft.items.indexOf(moving);
    } else {
      return;
    }
    renderEditorBoard();
    renderEditorCover();
  }

  function togglePieceLock(index) {
    if (!editorState) return;
    const piece = editorState.draft.items[index];
    if (!piece || !pieceAvailable(piece)) return;
    piece.locked = !pieceLocked(piece);
    lastTap = null;
    const el = editorBoard.querySelector('.outfit-piece[data-index="' + index + '"]');
    if (el) el.classList.toggle('locked', piece.locked);
    renderPieceTools();
    renderLayerList();
  }

  function togglePieceHidden(index) {
    if (!editorState) return;
    const piece = editorState.draft.items[index];
    if (!piece || !pieceAvailable(piece)) return;
    if (!editorState.hiddenIds) editorState.hiddenIds = new Set();
    const key = pieceKey(piece);
    if (editorState.hiddenIds.has(key)) editorState.hiddenIds.delete(key);
    else editorState.hiddenIds.add(key);
    lastTap = null;
    const el = editorBoard.querySelector('.outfit-piece[data-index="' + index + '"]');
    if (el) el.classList.toggle('is-hidden', isPieceHidden(piece));
    renderPieceTools();
    renderLayerList();
  }

  function renderLayerList() {
    const toggle = $('#outfitLayerToggle');
    const list = $('#outfitLayerList');
    if (!toggle || !list) return;
    const toggleSummary = $('#outfitLayerSummary');
    if (!editorState) {
      if (toggleSummary) toggleSummary.textContent = '图层列表';
      list.replaceChildren();
      list.hidden = true;
      toggle.disabled = true;
      toggle.setAttribute('aria-expanded', 'false');
      return;
    }
    const draft = editorState.draft;
    const valid = [];
    draft.items.forEach((piece, index) => {
      if (pieceAvailable(piece)) valid.push(index);
    });
    const hiddenCount = valid.filter(index => isPieceHidden(draft.items[index])).length;
    const open = Boolean(editorState.layerPanelOpen);
    toggle.disabled = valid.length === 0;
    toggle.setAttribute('aria-expanded', String(open));
    if (toggleSummary) {
      const compact = typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 880px)').matches;
      toggleSummary.textContent = compact
        ? '图层 · ' + valid.length + (hiddenCount ? ' · 隐藏 ' + hiddenCount : '')
        : '图层列表（' + valid.length + ' 件' +
          (hiddenCount ? '，' + hiddenCount + ' 件隐藏' : '') + '）';
    }
    const arrow = toggle.querySelector('.layer-arrow');
    if (arrow) arrow.textContent = open ? '收起' : '展开';
    toggle.onclick = () => {
      if (!editorState || !valid.length) return;
      editorState.layerPanelOpen = !editorState.layerPanelOpen;
      lastTap = null;
      renderLayerList();
    };
    list.hidden = !open;
    list.replaceChildren();
    if (!open || !valid.length) return;
    const topIndex = valid[valid.length - 1];
    const bottomIndex = valid[0];
    for (const index of [...valid].reverse()) {
      const piece = draft.items[index];
      const item = isImagePiece(piece) ? null : itemById(piece.itemId);
      const key = pieceKey(piece);
      const titleName = pieceName(piece, item);
      const row = document.createElement('div');
      row.className = 'layer-row';
      row.dataset.index = String(index);
      if (isImagePiece(piece)) row.dataset.imageId = piece.imageId;
      else row.dataset.itemId = piece.itemId;
      if (index === editorState.selectedIndex) row.classList.add('selected');
      if (pieceLocked(piece)) row.classList.add('locked');
      if (isPieceHidden(piece)) row.classList.add('hidden-piece');
      const select = document.createElement('button');
      select.type = 'button';
      select.className = 'layer-select';
      select.title = '选中「' + titleName + '」';
      const thumb = document.createElement('span');
      thumb.className = 'layer-thumb';
      const thumbSrc = pieceImage(piece, item);
      if (thumbSrc) thumb.append(picture(thumbSrc));
      const info = document.createElement('span');
      info.className = 'layer-info';
      const name = document.createElement('strong');
      name.className = 'layer-name';
      name.textContent = titleName;
      const badges = document.createElement('span');
      badges.className = 'layer-badges';
      if (isImagePiece(piece)) badges.append(layerBadge('图片图层'));
      if (valid.length > 1) {
        if (index === topIndex) badges.append(layerBadge('顶层'));
        if (index === bottomIndex) badges.append(layerBadge('底层'));
      }
      const opacity = pieceOpacity(piece);
      if (opacity <= 0) badges.append(layerBadge('全透明', 'warn'));
      else if (opacity < 100) badges.append(layerBadge('透明度 ' + Math.round(opacity) + '%'));
      if (pieceLocked(piece)) badges.append(layerBadge('已锁定'));
      if (isPieceHidden(piece)) badges.append(layerBadge('已隐藏', 'warn'));
      info.append(name, badges);
      select.append(thumb, info);
      select.onclick = () => {
        lastTap = null;
        selectPiece(index);
      };
      const hidden = isPieceHidden(piece);
      const eye = document.createElement('button');
      eye.type = 'button';
      eye.className = 'layer-action layer-eye';
      eye.dataset.action = 'layer-hide';
      eye.title = hidden ? '恢复显示' : '临时隐藏';
      eye.setAttribute('aria-label', eye.title + '「' + titleName + '」');
      eye.setAttribute('aria-pressed', String(hidden));
      eye.innerHTML = icon(hidden ? 'eye-off' : 'eye');
      eye.onclick = () => togglePieceHidden(index);
      const locked = pieceLocked(piece);
      const lock = document.createElement('button');
      lock.type = 'button';
      lock.className = 'layer-action layer-lock';
      lock.dataset.action = 'layer-lock';
      lock.title = locked ? '解锁' : '锁定';
      lock.setAttribute('aria-label', lock.title + '「' + titleName + '」');
      lock.setAttribute('aria-pressed', String(locked));
      lock.innerHTML = icon(locked ? 'lock' : 'unlock');
      lock.onclick = () => togglePieceLock(index);
      row.append(select, eye, lock);
      list.append(row);
    }
  }

  let imageLayerTools = null;
  let imageLayerInput = null;
  let wardrobeDialog = null;
  let wardrobePendingIndex = null;
  let wardrobeCategories = [];

  function ensureImageLayerTools() {
    if (imageLayerTools) return;
    const body = $('#outfitEditorBody');
    const toolsPane = body ? body.querySelector('.editor-tools-pane') : null;
    const anchor = toolsPane || $('#outfitBoardWrap');
    if (!body || !anchor) return;
    const wrap = document.createElement('div');
    wrap.id = 'outfitImageTools';
    wrap.className = 'outfit-extra-tools outfit-image-tools';
    const add = document.createElement('button');
    add.type = 'button';
    add.id = 'outfitAddImage';
    add.innerHTML = icon('plus') + '<span>从相册加图片为图层</span>';
    add.onclick = () => {
      if (!editorState || !imageLayerInput) return;
      setDialogError(editorDialog, '');
      imageLayerInput.value = '';
      imageLayerInput.click();
    };
    const tip = document.createElement('span');
    tip.className = 'note outfit-image-tip';
    tip.textContent = '图片默认仅存入当前搭配；需要衣橱管理时可选中图片点「存入衣橱」。';
    wrap.append(add, tip);
    if (toolsPane) anchor.appendChild(wrap);
    else anchor.before(wrap);
    const mobileBar = $('.outfit-mobile-tools');
    if (mobileBar && !$('#outfitAddImageMobile')) {
      const mobileAdd = document.createElement('button');
      mobileAdd.type = 'button';
      mobileAdd.id = 'outfitAddImageMobile';
      mobileAdd.innerHTML = icon('upload') + '加图片';
      mobileAdd.title = '从相册加图片为图层';
      mobileAdd.onclick = add.onclick;
      const coverBtn = $('#outfitCoverMobile');
      mobileBar.insertBefore(mobileAdd, coverBtn || null);
    }
    imageLayerInput = document.createElement('input');
    imageLayerInput.type = 'file';
    imageLayerInput.id = 'outfitLayerImageFile';
    imageLayerInput.accept = 'image/*';
    imageLayerInput.hidden = true;
    editorDialog.appendChild(imageLayerInput);
    imageLayerInput.onchange = async () => {
      const file = imageLayerInput.files && imageLayerInput.files[0];
      imageLayerInput.value = '';
      if (!file || !editorState) return;
      if (!file.size || (file.type && !file.type.toLowerCase().startsWith('image/'))) {
        setDialogError(editorDialog, '请选择有效的照片文件。');
        return;
      }
      if (file.size > 30 * 1024 * 1024) {
        setDialogError(editorDialog, '照片文件过大，请选择 30 MB 以内的图片。');
        return;
      }
      const stateRef = editorState;
      setDialogError(editorDialog, '');
      let dataUrl = '';
      try {
        dataUrl = await store.photo(file);
      } catch (error) {
        if (editorState === stateRef) setDialogError(editorDialog, error && error.message ? error.message : '无法处理这张图片，请换一张');
        return;
      }
      if (!editorState || editorState !== stateRef || !dataUrl) return;
      const draft = editorState.draft;
      const count = draft.items.filter(isImagePiece).length + 1;
      const col = (count - 1) % 3;
      const row = Math.floor((count - 1) / 3) % 3;
      const piece = {
        imageId: newImageId(),
        image: dataUrl,
        photo: dataUrl,
        name: '搭配图片 ' + count,
        x: 50 + (col - 1) * 14,
        y: 50 + (row - 1) * 14,
        scale: 0.9,
        rotation: 0,
        opacity: 100,
        locked: false,
      };
      draft.items.push(piece);
      editorState.selectedIndex = draft.items.length - 1;
      renderEditorBoard();
      renderEditorCover();
      toast('已添加图片图层（默认仅保存在当前搭配）');
    };
    imageLayerTools = wrap;
  }

  function openPieceCutout(index) {
    if (!editorState) return;
    const piece = editorState.draft.items[index];
    if (!pieceAvailable(piece)) return;
    const item = isImagePiece(piece) ? null : itemById(piece.itemId);
    if (!canCutoutPiece(piece, item)) {
      setDialogError(editorDialog, '这张照片不支持抠图（示例或缺失图片不可用）。');
      return;
    }
    if (!window.YixuCutout || typeof window.YixuCutout.edit !== 'function') {
      setDialogError(editorDialog, '抠图工具暂不可用，请刷新后重试。');
      return;
    }
    const linked = !isImagePiece(piece);
    const originalPhoto = piecePhoto(piece, item);
    let initialCutout = '';
    let initialTrimmed = false;
    if (isImagePiece(piece)) {
      if (piece.image && piece.photo && piece.image.startsWith('data:image/png;base64,') && piece.image !== piece.photo) {
        initialCutout = piece.image;
        initialTrimmed = Boolean(piece.cutoutTrimmed === true && piece.cutoutTrim);
      }
    } else {
      initialCutout = piece.cutout || (item && item.cutout) || '';
      if (piece.cutoutTrimmed === true && piece.cutoutTrim) initialTrimmed = true;
      else if (!piece.cutout && item && item.cutout && item.cutoutTrimmed === true && item.cutoutTrim) initialTrimmed = true;
    }
    window.YixuCutout.edit({
      getPhoto: () => originalPhoto,
      getCutout: () => initialCutout,
      getTrimState: () => ({ trimmed: initialTrimmed }),
      setCutout: async (value, meta) => {
        if (!editorState) return;
        const draft = editorState.draft;
        let idx = draft.items.indexOf(piece);
        if (idx < 0) idx = index;
        const live = draft.items[idx];
        if (!live) return;
        const trimOn = Boolean(value && meta && meta.trimmed && meta.trimUrl);
        const trimUrl = trimOn ? meta.trimUrl : '';
        if (isImagePiece(live)) {
          live.image = value || live.photo || live.image;
          if (trimOn) {
            live.cutoutTrim = trimUrl;
            live.cutoutTrimmed = true;
          } else {
            delete live.cutoutTrim;
            delete live.cutoutTrimmed;
          }
          renderEditorBoard();
          renderEditorCover();
          if (editorState) selectPiece(idx);
          toast(trimOn ? '抠图已应用并裁掉留白（当前搭配）' : '抠图已应用到当前搭配');
          return;
        }
        const previous = live.cutout;
        const previousTrim = live.cutoutTrim;
        const previousTrimmed = live.cutoutTrimmed;
        live.cutout = value || '';
        if (trimOn) {
          live.cutoutTrim = trimUrl;
          live.cutoutTrimmed = true;
        } else {
          delete live.cutoutTrim;
          delete live.cutoutTrimmed;
        }
        if (meta && meta.sync) {
          try {
            const nextItem = { ...item, cutout: value || '' };
            if (trimOn) {
              nextItem.cutoutTrim = trimUrl;
              nextItem.cutoutTrimmed = true;
            } else {
              delete nextItem.cutoutTrim;
              delete nextItem.cutoutTrimmed;
            }
            await store.save(nextItem);
            await refresh();
            const again = editorState && editorState.draft.items[idx];
            if (again && !isImagePiece(again)) {
              delete again.cutout;
              delete again.cutoutTrim;
              delete again.cutoutTrimmed;
            }
            renderEditorBoard();
            renderEditorCover();
            if (editorState) selectPiece(idx);
            toast(trimOn ? '抠图已应用并裁掉留白，并同步到衣橱' : '抠图已应用到当前搭配，并同步到衣橱');
          } catch (error) {
            live.cutout = value || previous || '';
            if (previousTrimmed) {
              live.cutoutTrim = previousTrim;
              live.cutoutTrimmed = true;
            } else {
              delete live.cutoutTrim;
              delete live.cutoutTrimmed;
            }
            renderEditorBoard();
            renderEditorCover();
            if (editorState) selectPiece(idx);
            setDialogError(editorDialog, '已应用到当前搭配，但同步到衣橱失败：' + (error && error.message ? error.message : '请稍后重试'));
            toast('已应用到当前搭配；同步衣橱失败');
          }
          return;
        }
        renderEditorBoard();
        renderEditorCover();
        if (editorState) selectPiece(idx);
        toast(trimOn ? '抠图已应用并裁掉留白（当前搭配，衣橱原件未改）' : '抠图已应用到当前搭配（衣橱原件未改）');
      },
      allowSync: linked,
      syncLabel: '点应用即同步到衣橱，取消搭配不会撤销同步',
    });
  }

  function newItemId() {
    const used = new Set(state.items.map(item => item.id));
    let id = '';
    do {
      const tail = crypto.randomUUID
        ? crypto.randomUUID()
        : Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
      id = ('item-' + tail).slice(0, 64);
    } while (used.has(id));
    return id;
  }

  function encodeJpegFromDataUrl(dataUrl) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        try {
          const maxEdge = 1440;
          const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
          const c = document.createElement('canvas');
          c.width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
          c.height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
          const cx = c.getContext('2d');
          cx.fillStyle = '#ffffff';
          cx.fillRect(0, 0, c.width, c.height);
          cx.drawImage(img, 0, 0, c.width, c.height);
          resolve(c.toDataURL('image/jpeg', 0.85));
        } catch (error) { reject(error); }
      };
      img.onerror = () => reject(new Error('图片解码失败'));
      img.src = dataUrl;
    });
  }

  function colorOptions() {
    if (typeof colors !== 'undefined' && colors && typeof colors === 'object') return Object.keys(colors);
    return ['米色', '白色', '黑色', '灰色', '棕色', '蓝色', '粉色', '其他'];
  }

  function fillWardrobeTypes() {
    if (!wardrobeDialog) return;
    const catSel = wardrobeDialog.querySelector('#outfitWardrobeCategory');
    const typeSel = wardrobeDialog.querySelector('#outfitWardrobeType');
    const top = wardrobeCategories.find(item => item.name === catSel.value) || wardrobeCategories[0];
    const children = top && Array.isArray(top.children) ? top.children : [];
    typeSel.replaceChildren();
    for (const child of children) typeSel.add(new Option(child.name, child.name));
    if (!typeSel.options.length) typeSel.add(new Option('其他', '其他'));
  }

  function ensureWardrobeDialog() {
    if (wardrobeDialog) return wardrobeDialog;
    wardrobeDialog = document.createElement('dialog');
    wardrobeDialog.id = 'outfitWardrobeDialog';
    wardrobeDialog.className = 'outfit-wardrobe-dialog';
    wardrobeDialog.setAttribute('aria-labelledby', 'outfitWardrobeTitle');
    wardrobeDialog.innerHTML = `
      <div class="dialog-head"><h2 id="outfitWardrobeTitle">存入衣橱</h2><button type="button" class="icon-btn" data-close aria-label="关闭">×</button></div>
      <div class="fields outfit-wardrobe-fields">
        <p class="note">将把这张图片存为衣橱中的正式衣物，并转为当前搭配的正式关联；原图会保留。</p>
        <label>衣物名称<input id="outfitWardrobeName" maxlength="40" placeholder="例如 搭配手绘图案上衣" autocomplete="off"></label>
        <div class="pair">
          <label>大类<select id="outfitWardrobeCategory"></select></label>
          <label>小类<select id="outfitWardrobeType"></select></label>
        </div>
        <label>颜色<select id="outfitWardrobeColor"></select></label>
      </div>
      <p class="error" role="alert"></p>
      <div class="actions">
        <button type="button" data-close>取消</button>
        <button type="button" id="outfitWardrobeSave" class="primary">存入衣橱并关联</button>
      </div>`;
    document.body.appendChild(wardrobeDialog);
    wardrobeDialog.querySelectorAll('[data-close]').forEach(btn => { btn.onclick = () => wardrobeDialog.close(); });
    const catSel = wardrobeDialog.querySelector('#outfitWardrobeCategory');
    catSel.onchange = () => fillWardrobeTypes();
    const colorSel = wardrobeDialog.querySelector('#outfitWardrobeColor');
    for (const name of colorOptions()) colorSel.add(new Option(name, name));
    wardrobeDialog.querySelector('#outfitWardrobeSave').onclick = () => saveImageToWardrobe();
    wardrobeDialog.addEventListener('close', () => { wardrobePendingIndex = null; });
    return wardrobeDialog;
  }

  async function openSaveToWardrobe(index) {
    if (!editorState) return;
    const piece = editorState.draft.items[index];
    if (!isImagePiece(piece)) return;
    const dlg = ensureWardrobeDialog();
    wardrobePendingIndex = index;
    setDialogError(dlg, '');
    let tree = [];
    try { tree = await store.categories(); } catch { tree = []; }
    wardrobeCategories = Array.isArray(tree) ? tree : [];
    const catSel = dlg.querySelector('#outfitWardrobeCategory');
    catSel.replaceChildren();
    for (const top of wardrobeCategories) catSel.add(new Option(top.name, top.name));
    if (!catSel.options.length) catSel.add(new Option('上身', '上身'));
    const colorSel = dlg.querySelector('#outfitWardrobeColor');
    if (colorOptions().includes('米色')) colorSel.value = '米色';
    else if (colorSel.options.length) colorSel.selectedIndex = 0;
    dlg.querySelector('#outfitWardrobeName').value = piece.name || '搭配图片';
    fillWardrobeTypes();
    if (!dlg.open) dlg.showModal();
  }

  async function saveImageToWardrobe() {
    if (!editorState || wardrobePendingIndex === null) return;
    const dlg = ensureWardrobeDialog();
    const error = dlg.querySelector('.error');
    setDialogError(dlg, '');
    const piece = editorState.draft.items[wardrobePendingIndex];
    if (!piece || !isImagePiece(piece)) {
      setDialogError(dlg, '该图片图层已不存在。');
      return;
    }
    const name = dlg.querySelector('#outfitWardrobeName').value.trim();
    if (!name) { setDialogError(dlg, '请填写衣物名称。'); return; }
    if (name.length > 40) { setDialogError(dlg, '衣物名称不能超过 40 个字。'); return; }
    const category = dlg.querySelector('#outfitWardrobeCategory').value;
    const type = dlg.querySelector('#outfitWardrobeType').value;
    const color = dlg.querySelector('#outfitWardrobeColor').value || '米色';
    const top = wardrobeCategories.find(entry => entry.name === category);
    if (!top || !Array.isArray(top.children) || !top.children.some(child => child.name === type)) {
      setDialogError(dlg, '请选择有效的分类和小类。');
      return;
    }
    const saveBtn = dlg.querySelector('#outfitWardrobeSave');
    if (saveBtn.disabled) return;
    saveBtn.disabled = true;
    try {
      let photo = piece.photo || piece.image;
      if (!/^data:image\/jpeg;base64,\/9j\//.test(photo)) photo = await encodeJpegFromDataUrl(piece.image || photo);
      let cutout = '';
      if (piece.image && piece.photo && piece.image !== piece.photo && /^data:image\/png;base64,/.test(piece.image)) cutout = piece.image;
      const item = {
        id: newItemId(), name, category, type, color, photo,
        favorite: false, createdAt: Date.now(),
      };
      if (cutout) item.cutout = cutout;
      if (cutout && piece.cutoutTrimmed === true && typeof piece.cutoutTrim === 'string' && piece.cutoutTrim) {
        item.cutoutTrim = piece.cutoutTrim;
        item.cutoutTrimmed = true;
      }
      const itemId = item.id;
      await store.save(item);
      await refresh();
      if (!editorState) return;
      const idx = wardrobePendingIndex;
      const live = editorState.draft.items[idx];
      if (live && isImagePiece(live)) {
        if (editorState.hiddenIds.has(live.imageId)) {
          editorState.hiddenIds.delete(live.imageId);
          editorState.hiddenIds.add(itemId);
        }
        editorState.draft.items[idx] = {
          itemId,
          x: live.x, y: live.y, scale: live.scale, rotation: live.rotation,
          opacity: pieceOpacity(live), locked: pieceLocked(live),
        };
        editorState.selectedIndex = idx;
      }
      if (dlg.open) dlg.close();
      renderEditorBoard();
      renderEditorCover();
      toast('已存入衣橱并转为正式衣物关联');
    } catch (err) {
      setDialogError(dlg, err && err.message ? err.message : '存入衣橱失败，请重试。');
    } finally {
      saveBtn.disabled = false;
    }
  }

  function removeOutfitOpacityPopover() {
    const old = document.getElementById('outfitOpacityPopover');
    if (old) old.remove();
  }
  function closeOutfitOpacityPopover(options) {
    const pop = document.getElementById('outfitOpacityPopover');
    const btn = document.getElementById('outfitOpacityToggle');
    if (!pop || pop.hidden) {
      if (btn) btn.setAttribute('aria-expanded', 'false');
      return;
    }
    const active = document.activeElement;
    const hadFocus = Boolean(active && pop.contains(active));
    pop.hidden = true;
    if (btn) {
      btn.setAttribute('aria-expanded', 'false');
      if (options && options.focusButton && hadFocus) {
        try { btn.focus({ preventScroll: true }); } catch { try { btn.focus(); } catch { /* 忽略聚焦失败 */ } }
      }
    }
  }
  function positionOutfitOpacityPopover() {
    const pop = document.getElementById('outfitOpacityPopover');
    const btn = document.getElementById('outfitOpacityToggle');
    const tools = document.getElementById('outfitPieceTools');
    const pane = editorDialog && editorDialog.querySelector('.editor-canvas-pane');
    if (!pop || pop.hidden || !btn || !tools || !pane || !editorDialog.classList.contains('editor-fullscreen')) return;
    const pr = pane.getBoundingClientRect();
    const tr = tools.getBoundingClientRect();
    const width = Math.max(180, Math.min(300, pr.width - 16));
    pop.style.width = Math.round(width) + 'px';
    pop.style.left = Math.round(Math.max(8, Math.min(pr.width - width - 8, (pr.width - width) / 2))) + 'px';
    pop.style.bottom = Math.round(Math.max(8, pr.bottom - tr.top + 6)) + 'px';
  }
  document.addEventListener('pointerdown', event => {
    const pop = document.getElementById('outfitOpacityPopover');
    if (!pop || pop.hidden) return;
    const btn = document.getElementById('outfitOpacityToggle');
    const target = event.target;
    if ((btn && target && btn.contains(target)) || (target && pop.contains(target))) return;
    closeOutfitOpacityPopover();
  }, true);
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const pop = document.getElementById('outfitOpacityPopover');
    if (!pop || pop.hidden) return;
    closeOutfitOpacityPopover({ focusButton: true });
    event.preventDefault();
    event.stopPropagation();
  }, true);
  window.addEventListener('resize', () => { positionOutfitOpacityPopover(); });

  function renderPieceTools() {
    const tools = $('#outfitPieceTools');
    tools.replaceChildren();
    removeOutfitOpacityPopover();
    if (!editorState) return;
    const index = editorState.selectedIndex;
    const piece = index !== null && index >= 0 ? editorState.draft.items[index] : null;
    if (!piece || !pieceAvailable(piece)) {
      const note = document.createElement('span');
      note.className = 'note';
      note.textContent = editorState.draft.items.some(p => pieceAvailable(p))
        ? '点选画布中的衣物或图片后，可拖动或做微调'
        : '还没有内容，请点「重新选择衣物」或「从相册加图片为图层」';
      tools.append(note);
      return;
    }
    const item = isImagePiece(piece) ? null : itemById(piece.itemId);
    const locked = pieceLocked(piece);
    const hidden = isPieceHidden(piece);
    const opacity = pieceOpacity(piece);
    const valid = [];
    editorState.draft.items.forEach((entry, i) => {
      if (pieceAvailable(entry)) valid.push(i);
    });
    const pos = valid.indexOf(index);
    const isTop = pos === valid.length - 1;
    const isBottom = pos === 0;
    const opacityBox = document.createElement('div');
    opacityBox.className = 'outfit-opacity-box';
    const opacityLabel = document.createElement('label');
    opacityLabel.className = 'outfit-opacity';
    const opacityTitle = document.createElement('span');
    opacityTitle.textContent = '不透明度';
    const range = document.createElement('input');
    range.type = 'range';
    range.id = 'outfitOpacity';
    range.min = '0';
    range.max = '100';
    range.step = '1';
    range.value = String(Math.round(opacity));
    range.setAttribute('aria-label', '单件透明度百分比');
    const output = document.createElement('output');
    output.id = 'outfitOpacityValue';
    output.textContent = Math.round(opacity) + '%';
    const initialPct = Math.round(opacity);
    const fsBtn = document.createElement('button');
    fsBtn.type = 'button';
    fsBtn.id = 'outfitOpacityToggle';
    fsBtn.className = 'outfit-opacity-fs-btn';
    fsBtn.dataset.action = 'opacity';
    fsBtn.setAttribute('aria-haspopup', 'dialog');
    fsBtn.setAttribute('aria-expanded', 'false');
    fsBtn.setAttribute('aria-controls', 'outfitOpacityPopover');
    fsBtn.textContent = '透明度 ' + initialPct + '%';
    fsBtn.setAttribute('aria-label', '调整透明度，当前 ' + initialPct + '%');
    const popover = document.createElement('div');
    popover.id = 'outfitOpacityPopover';
    popover.className = 'outfit-opacity-popover';
    popover.hidden = true;
    popover.setAttribute('role', 'dialog');
    popover.setAttribute('aria-label', '调整单件透明度');
    const popHead = document.createElement('div');
    popHead.className = 'outfit-opacity-pop-head';
    const popLabel = document.createElement('label');
    popLabel.setAttribute('for', 'outfitOpacityFs');
    popLabel.textContent = '透明度';
    const fsOutput = document.createElement('output');
    fsOutput.id = 'outfitOpacityFsValue';
    fsOutput.setAttribute('for', 'outfitOpacityFs');
    fsOutput.textContent = initialPct + '%';
    popHead.append(popLabel, fsOutput);
    const fsRow = document.createElement('div');
    fsRow.className = 'outfit-opacity-pop-range';
    const fsRange = document.createElement('input');
    fsRange.type = 'range';
    fsRange.id = 'outfitOpacityFs';
    fsRange.min = '0';
    fsRange.max = '100';
    fsRange.step = '1';
    fsRange.value = String(initialPct);
    fsRange.setAttribute('aria-label', '单件透明度百分比');
    fsRow.append(fsRange);
    const popEnds = document.createElement('small');
    popEnds.className = 'outfit-opacity-pop-ends';
    popEnds.textContent = '0% 完全透明 · 100% 完全可见';
    popover.append(popHead, fsRow, popEnds);
    const applyOpacityValue = raw => {
      if (!editorState) return;
      lastTap = null;
      const currentIndex = editorState.selectedIndex;
      if (currentIndex === null || currentIndex < 0) return;
      const current = editorState.draft.items[currentIndex];
      if (!current || !pieceAvailable(current)) return;
      const value = clamp(Number(raw), 0, 100);
      if (!Number.isFinite(value)) return;
      current.opacity = value;
      const pct = Math.round(value);
      output.textContent = pct + '%';
      fsOutput.textContent = pct + '%';
      fsBtn.textContent = '透明度 ' + pct + '%';
      fsBtn.setAttribute('aria-label', '调整透明度，当前 ' + pct + '%');
      if (range.value !== String(pct)) range.value = String(pct);
      if (fsRange.value !== String(pct)) fsRange.value = String(pct);
      applyPieceStyle(currentIndex);
      renderEditorCover();
      renderLayerList();
    };
    range.oninput = () => applyOpacityValue(range.value);
    fsRange.oninput = () => applyOpacityValue(fsRange.value);
    opacityLabel.append(opacityTitle, range, output);
    const ends = document.createElement('small');
    ends.className = 'opacity-ends';
    ends.textContent = '0% 完全透明（看不见） · 100% 完全可见（不透明）';
    opacityBox.append(opacityLabel, ends);
    tools.append(opacityBox);
    fsBtn.onclick = () => {
      if (!editorDialog || !editorDialog.classList.contains('editor-fullscreen')) return;
      const livePop = document.getElementById('outfitOpacityPopover');
      const liveBtn = document.getElementById('outfitOpacityToggle');
      if (!livePop || !liveBtn) return;
      if (!livePop.hidden) {
        closeOutfitOpacityPopover();
        return;
      }
      const pct = Math.round(pieceOpacity(editorState.draft.items[editorState.selectedIndex]));
      fsRange.value = String(pct);
      fsOutput.textContent = pct + '%';
      fsBtn.textContent = '透明度 ' + pct + '%';
      livePop.hidden = false;
      liveBtn.setAttribute('aria-expanded', 'true');
      positionOutfitOpacityPopover();
      try { fsRange.focus({ preventScroll: true }); } catch { try { fsRange.focus(); } catch { /* 忽略聚焦失败 */ } }
    };
    tools.append(fsBtn);
    const popHost = editorDialog.querySelector('.editor-canvas-pane') || editorDialog;
    popHost.appendChild(popover);

    if (canCutoutPiece(piece, item)) {
      const hasOverride = isImagePiece(piece)
        ? Boolean(piece.image && piece.photo && piece.image !== piece.photo)
        : Boolean(piece.cutout);
      const hasAnyCutout = hasOverride || Boolean(item && item.cutout);
      const cutoutBtn = document.createElement('button');
      cutoutBtn.type = 'button';
      cutoutBtn.id = 'outfitCutoutBtn';
      cutoutBtn.dataset.action = 'cutout';
      cutoutBtn.textContent = hasAnyCutout ? '编辑抠图' : '抠图';
      cutoutBtn.title = '打开抠图工具：预览、修边、撤销，保留原图';
      cutoutBtn.onclick = () => { lastTap = null; openPieceCutout(index); };
      tools.append(cutoutBtn);
      if (hasOverride) {
        const resetBtn = document.createElement('button');
        resetBtn.type = 'button';
        resetBtn.id = 'outfitCutoutReset';
        resetBtn.dataset.action = 'cutout-reset';
        resetBtn.textContent = '还原原图';
        resetBtn.title = '还原搭配中的原图（不改衣橱原件）';
        resetBtn.onclick = () => {
          if (!editorState) return;
          const live = editorState.draft.items[index];
          if (!live) return;
          if (isImagePiece(live)) {
            if (live.photo) live.image = live.photo;
            delete live.cutoutTrim;
            delete live.cutoutTrimmed;
          } else {
            delete live.cutout;
            delete live.cutoutTrim;
            delete live.cutoutTrimmed;
          }
          renderEditorBoard();
          renderEditorCover();
          if (editorState) selectPiece(index);
          toast('已还原为原图（衣橱原件未改）');
        };
        tools.append(resetBtn);
      }
    }
    if (isImagePiece(piece)) {
      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.id = 'outfitSaveToWardrobe';
      saveBtn.dataset.action = 'save-to-wardrobe';
      saveBtn.textContent = '存入衣橱';
      saveBtn.title = '取名分类并转为衣橱正式衣物';
      saveBtn.onclick = () => { lastTap = null; openSaveToWardrobe(index); };
      tools.append(saveBtn);
    }
    const addTool = (action, label, disabled, title) => {
      const button = toolAction(action, label);
      if (disabled) button.disabled = true;
      if (title) button.title = title;
      tools.append(button);
      return button;
    };
    const lockTip = locked ? '已锁定，解锁后可缩放或旋转' : '';
    addTool('scale-up', '放大', locked, lockTip);
    addTool('scale-down', '缩小', locked, lockTip);
    addTool('rotate-left', '左转', locked, lockTip);
    addTool('rotate-right', '右转', locked, lockTip);
    addTool('up', '上移', pos >= valid.length - 1, '上移一层');
    addTool('down', '下移', pos <= 0, '下移一层');
    addTool('front', '置顶', isTop, '移到最顶层');
    addTool('back', '置底', isBottom, '移到最底层');
    addTool('lock', locked ? '解锁' : '锁定', false, locked ? '解锁后可拖动、缩放和旋转' : '锁定位置，防误拖动、缩放、旋转与自动排版');
    addTool('hide', hidden ? '显示' : '隐藏', false, hidden ? '恢复在画布中显示' : '临时隐藏，仅编辑时辅助查看');
    addTool('remove', '移除', false, isImagePiece(piece) ? '从搭配中移除该图片图层' : '从搭配中移除该衣物');
    if (isImagePiece(piece)) {
      const localNote = document.createElement('span');
      localNote.className = 'note outfit-local-image-note';
      localNote.textContent = '图片图层默认仅保存在当前搭配，可点「存入衣橱」转为正式衣物。';
      tools.append(localNote);
    }
  }

  function renderEditorCover() {
    if (!editorState) return;
    const draft = editorState.draft;
    const box = $('#outfitCoverPreview');
    box.replaceChildren();
    const isPhoto = draft.cover && draft.cover.kind === 'photo' && draft.cover.src;
    if (isPhoto) {
      const img = new Image();
      img.alt = '';
      img.src = draft.cover.src;
      box.append(img);
    } else {
      const board = buildBoardElement(draft, 'outfit-board-mini', false);
      if (board) box.append(board);
      else {
        const empty = document.createElement('span');
        empty.className = 'outfit-thumb-empty';
        empty.textContent = '暂无衣物';
        box.append(empty);
      }
    }
    $('#outfitCoverNote').textContent = isPhoto
      ? '封面：相册真人穿搭照（与布局分开保存）'
      : '封面：搭配布局（默认）';
    $('#outfitCoverReset').hidden = !isPhoto;
    const uploadLabel = $('#outfitCoverUpload span');
    if (uploadLabel) uploadLabel.textContent = isPhoto ? '更换相册封面' : '从相册选封面';
  }

  let outfitShell = null;
  let outfitBoardFitRaf = 0;
  function fitEditorBoard() {
    if (!editorDialog || !editorDialog.open || !editorBoard) return;
    const wrap = $('#outfitBoardWrap');
    if (!wrap) return;
    const rect = wrap.getBoundingClientRect();
    const availW = Math.max(60, rect.width - 4);
    const availH = Math.max(60, rect.height - 4);
    let h = Math.min(availH, availW * 4 / 3);
    let w = h * 3 / 4;
    if (w > availW) { w = availW; h = w * 4 / 3; }
    w = Math.floor(w); h = Math.floor(h);
    if (w < 40 || h < 40) return;
    editorBoard.style.width = w + 'px';
    editorBoard.style.height = h + 'px';
  }
  function scheduleFitEditorBoard() {
    if (outfitBoardFitRaf) cancelAnimationFrame(outfitBoardFitRaf);
    outfitBoardFitRaf = requestAnimationFrame(() => {
      outfitBoardFitRaf = 0;
      fitEditorBoard();
    });
  }
  function ensureOutfitShell() {
    if (outfitShell) return outfitShell;
    if (!window.YixuEditorShell || !editorDialog) return null;
    const body = $('#outfitEditorBody');
    const boardWrap = $('#outfitBoardWrap');
    const pieceTools = $('#outfitPieceTools');
    const missing = $('#outfitMissingNote');
    const hint = editorDialog.querySelector('.outfit-hint');
    const nameLabel = editorDialog.querySelector('.outfit-name-label');
    const noteField = editorDialog.querySelector('.outfit-note-field');
    const coverRow = editorDialog.querySelector('.outfit-cover-row');
    const layerPanel = $('#outfitLayerPanel');
    const reselect = $('#outfitReselect');
    const extraTools = reselect ? reselect.parentElement : editorDialog.querySelector('.outfit-extra-tools');
    if (!body || !boardWrap) return null;
    outfitShell = window.YixuEditorShell.init(editorDialog, {
      container: body,
      canvasNodes: [missing, boardWrap, pieceTools],
      toolsNodes: [nameLabel, noteField, coverRow, hint, layerPanel, extraTools].filter(Boolean),
      ratio: 56,
      onLayout: () => {
        scheduleFitEditorBoard();
        positionOutfitOpacityPopover();
      },
      onFullscreen: (on, refs) => {
        closeOutfitOpacityPopover();
        if (extraTools) {
          if (on) refs.canvasPane.appendChild(extraTools);
          else refs.toolsPane.appendChild(extraTools);
        }
        scheduleFitEditorBoard();
        requestAnimationFrame(() => positionOutfitOpacityPopover());
      },
    });
    return outfitShell;
  }

  function openOutfitEditor(draft, isNew) {
    const now = Date.now();
    const copy = draft
      ? JSON.parse(JSON.stringify(draft))
      : { id: newOutfitId(), name: nextOutfitName(), items: [], cover: { kind: 'layout' }, createdAt: now, updatedAt: now };
    if (!copy.id) copy.id = newOutfitId();
    if (!copy.cover) copy.cover = { kind: 'layout' };
    if (!Array.isArray(copy.items)) copy.items = [];
    if (!Array.isArray(copy.groupIds)) copy.groupIds = [];
    if (typeof copy.note !== 'string') copy.note = '';
    copy.items.forEach(piece => {
      if (!piece || typeof piece !== 'object') return;
      if (piece.opacity === undefined || piece.opacity === null) piece.opacity = 100;
      if (typeof piece.locked !== 'boolean') piece.locked = false;
    });
    editorState = {
      draft: copy,
      isNew: Boolean(isNew),
      selectedIndex: null,
      hiddenIds: new Set(),
      layerPanelOpen: false,
      pendingTap: null,
    };
    lastTap = null;
    $('#outfitEditorTitle').textContent = isNew ? '新建搭配' : '编辑搭配';
    const topTitle = $('#outfitEditorTopTitle');
    if (topTitle) topTitle.textContent = isNew ? '新建搭配' : '编辑搭配';
    $('#outfitName').value = copy.name || '';
    ensureOutfitNoteField();
    const noteField = $('#outfitNote');
    if (noteField) noteField.value = copy.note || '';
    const noteCount = $('#outfitNoteCount');
    if (noteCount) noteCount.textContent = String((copy.note || '').length);
    $('#outfitDelete').hidden = Boolean(isNew);
    $('#outfitSave').disabled = false;
    const topSave = $('#outfitSaveTop');
    if (topSave) topSave.disabled = false;
    editorDialog.classList.remove('cover-open');
    setDialogError(editorDialog, '');
    ensureOutfitShell();
    ensureImageLayerTools();
    renderEditorBoard();
    renderEditorCover();
    renderEditorGroupSelector();
    if (!editorDialog.open) editorDialog.showModal();
    if (outfitShell) {
      outfitShell.toolsPane.scrollTop = 0;
      outfitShell.layout('open');
    }
    scheduleFitEditorBoard();
    setTimeout(scheduleFitEditorBoard, 120);
  }
  window.openOutfitEditor = openOutfitEditor;

  let outfitNoteField = null;
  function ensureOutfitNoteField() {
    if (outfitNoteField && document.body.contains(outfitNoteField)) return outfitNoteField;
    const nameInput = $('#outfitName');
    if (!nameInput) return null;
    const label = document.createElement('label');
    label.className = 'outfit-note-field';
    label.innerHTML = '<span>搭配备注 <span class="optional">选填</span></span><textarea id="outfitNote" rows="3" maxlength="1000" placeholder="记录这套搭配的场合、灵感或提醒…" autocomplete="off" spellcheck="false"></textarea><span class="note-count"><span id="outfitNoteCount">0</span>/1000</span>';
    const anchor = nameInput.closest('label') || nameInput;
    anchor.after(label);
    const textarea = label.querySelector('#outfitNote');
    textarea.addEventListener('input', () => {
      const count = label.querySelector('#outfitNoteCount');
      if (count) count.textContent = String(textarea.value.length);
      setDialogError(editorDialog, '');
    });
    outfitNoteField = label;
    return label;
  }

  function editorItemIds() {
    if (!editorState) return [];
    return editorState.draft.items.map(piece => piece.itemId).filter(id => itemById(id));
  }

  $('#outfitName').addEventListener('input', () => {
    setDialogError(editorDialog, '');
  });

  $('#outfitReselect').onclick = () => {
    if (!editorState) return;
    const draft = editorState.draft;
    const isNew = editorState.isNew;
    if (editorDialog.open) editorDialog.close();
    window.openOutfitPicker({
      selected: editorItemIds(),
      title: '重新选择衣物',
      nextLabel: '确定选择',
      onConfirm: ids => {
        applySelectionToDraft(draft, ids);
        openOutfitEditor(draft, isNew);
      },
      onCancel: () => openOutfitEditor(draft, isNew),
    });
  };

  $('#outfitRelayout').onclick = () => {
    if (!editorState) return;
    lastTap = null;
    const ids = editorItemIds();
    const generated = autoLayout(ids);
    const existing = new Map();
    for (const piece of editorState.draft.items) {
      if (piece && itemById(piece.itemId)) existing.set(piece.itemId, piece);
    }
    const linked = generated.map(entry => {
      const old = existing.get(entry.itemId);
      if (!old) return { ...entry };
      if (pieceLocked(old)) return { ...old };
      return { ...entry, opacity: pieceOpacity(old), locked: false };
    });
    const imagePieces = editorState.draft.items.filter(piece => isImagePiece(piece)).map(piece => ({ ...piece }));
    editorState.draft.items = linked.concat(imagePieces);
    editorState.selectedIndex = null;
    renderEditorBoard();
    renderEditorCover();
  };

  const reselectMobile = $('#outfitReselectMobile');
  if (reselectMobile) reselectMobile.onclick = () => $('#outfitReselect').click();
  const relayoutMobile = $('#outfitRelayoutMobile');
  if (relayoutMobile) relayoutMobile.onclick = () => $('#outfitRelayout').click();
  const coverMobile = $('#outfitCoverMobile');
  if (coverMobile) {
    coverMobile.onclick = () => {
      if (!editorState) return;
      editorDialog.classList.toggle('cover-open');
      const row = $('#outfitCoverRow');
      if (row && editorDialog.classList.contains('cover-open')) {
        setTimeout(() => {
          try {
            row.scrollIntoView({ block: 'nearest' });
          } catch {
            // 忽略滚动失败。
          }
        }, 40);
      }
    };
  }
  $('#outfitCoverUpload').onclick = () => {
    if (!editorState) return;
    setDialogError(editorDialog, '');
    coverFileInput.value = '';
    coverFileInput.click();
  };
  $('#outfitCoverReset').onclick = () => {
    if (!editorState) return;
    editorState.draft.cover = { kind: 'layout' };
    renderEditorCover();
  };

  coverFileInput.onchange = async () => {
    const file = coverFileInput.files[0];
    coverFileInput.value = '';
    if (!file || !editorState) return;
    if (!file.size || (file.type && !file.type.toLowerCase().startsWith('image/'))) {
      setDialogError(editorDialog, '请选择有效的照片文件。');
      return;
    }
    if (file.size > 30 * 1024 * 1024) {
      setDialogError(editorDialog, '照片文件过大，请选择 30 MB 以内的图片。');
      return;
    }
    let url = '';
    try {
      url = URL.createObjectURL(file);
      const dataUrl = await window.openImageCrop(url, {
        title: '裁剪搭配封面',
        aspect: '3 / 4',
        outW: 360,
        outH: 480,
      });
      if (dataUrl && editorState) {
        editorState.draft.cover = { kind: 'photo', src: dataUrl };
        renderEditorCover();
      }
    } catch {
      setDialogError(editorDialog, '无法读取这张照片，请换用 JPG、PNG 或 WebP 等常见格式后重试。');
    } finally {
      if (url) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // 忽略释放失败。
        }
      }
    }
  };

  /* ------------------------------- 画布拖拽/缩放/旋转 ------------------------------ */

  function visibleCandidateIndicesAt(clientX, clientY) {
    if (!editorState) return [];
    const draft = editorState.draft;
    const elements = typeof document.elementsFromPoint === 'function'
      ? document.elementsFromPoint(clientX, clientY)
      : [];
    const seen = new Set();
    const indices = [];
    for (const el of elements) {
      if (!el) continue;
      const pieceEl = el.classList && el.classList.contains('outfit-piece')
        ? el
        : (el.closest ? el.closest('.outfit-piece') : null);
      if (!pieceEl || !editorBoard.contains(pieceEl) || pieceEl.dataset.index === undefined) continue;
      const index = Number(pieceEl.dataset.index);
      if (!Number.isInteger(index) || seen.has(index)) continue;
      const piece = draft.items[index];
      if (!piece || !pieceAvailable(piece)) continue;
      if (isPieceHidden(piece) || pieceOpacity(piece) <= 0) continue;
      seen.add(index);
      indices.push(index);
    }
    indices.sort((a, b) => b - a);
    return indices;
  }

  editorBoard.addEventListener('pointerdown', event => {
    if (!editorState) return;
    if (activePointers.has(event.pointerId)) return;
    const draft = editorState.draft;
    try {
      editorBoard.setPointerCapture(event.pointerId);
    } catch {
      // 忽略指针捕获失败。
    }
    if (activePointers.size === 0) {
      const candidates = visibleCandidateIndicesAt(event.clientX, event.clientY);
      const nearLastTap = Boolean(lastTap &&
        Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) <= 14);
      const selected = editorState.selectedIndex;
      let activeIndex = null;
      if (candidates.length) {
        activeIndex = candidates.includes(selected) ? selected : candidates[0];
        selectPiece(activeIndex);
      } else {
        lastTap = null;
      }
      activePointers.set(event.pointerId, {x: event.clientX, y: event.clientY});
      gesture = null;
      editorState.pendingTap = candidates.length ? {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        candidates,
        nearLastTap,
        moved: false,
        multi: false,
      } : null;
      if (activeIndex !== null && !pieceLocked(draft.items[activeIndex])) {
        const piece = draft.items[activeIndex];
        gesture = {
          type: 'drag',
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          origX: piece.x,
          origY: piece.y,
          index: activeIndex,
          rect: editorBoard.getBoundingClientRect(),
        };
      }
    } else {
      lastTap = null;
      editorState.pendingTap = null;
      activePointers.set(event.pointerId, {x: event.clientX, y: event.clientY});
      if (activePointers.size === 2) {
        const index = editorState.selectedIndex;
        const piece = index !== null && index >= 0 ? draft.items[index] : null;
        const points = [...activePointers.values()];
        if (piece && pieceAvailable(piece) && !pieceLocked(piece) &&
            !isPieceHidden(piece) && pieceOpacity(piece) > 0) {
          const dx = points[1].x - points[0].x;
          const dy = points[1].y - points[0].y;
          gesture = {
            type: 'pinch',
            pointerIds: [...activePointers.keys()],
            startDist: Math.max(1, Math.hypot(dx, dy)),
            startAngle: Math.atan2(dy, dx),
            origScale: piece.scale,
            origRotation: piece.rotation,
            index,
          };
        } else {
          gesture = null;
        }
      }
    }
    event.preventDefault();
  });

  editorBoard.addEventListener('pointermove', event => {
    if (!editorState || !activePointers.has(event.pointerId)) return;
    activePointers.set(event.pointerId, {x: event.clientX, y: event.clientY});
    const draft = editorState.draft;
    const pending = editorState.pendingTap;
    if (pending && pending.pointerId === event.pointerId && !pending.multi &&
        Math.hypot(event.clientX - pending.startX, event.clientY - pending.startY) > 4) {
      pending.moved = true;
      lastTap = null;
    }
    if (gesture && gesture.type === 'drag' && gesture.pointerId === event.pointerId) {
      const piece = draft.items[gesture.index];
      if (!piece || pieceLocked(piece)) return;
      piece.x = clamp(gesture.origX + ((event.clientX - gesture.startX) / gesture.rect.width) * 100, 0, 100);
      piece.y = clamp(gesture.origY + ((event.clientY - gesture.startY) / gesture.rect.height) * 100, 0, 100);
      applyPieceStyle(gesture.index);
      event.preventDefault();
    } else if (gesture && gesture.type === 'pinch') {
      const first = activePointers.get(gesture.pointerIds[0]);
      const second = activePointers.get(gesture.pointerIds[1]);
      const piece = draft.items[gesture.index];
      if (!first || !second || !piece || pieceLocked(piece)) return;
      const dx = second.x - first.x;
      const dy = second.y - first.y;
      const distance = Math.max(1, Math.hypot(dx, dy));
      const angle = Math.atan2(dy, dx);
      piece.scale = clamp(gesture.origScale * (distance / gesture.startDist), 0.2, 4);
      piece.rotation = normalizeAngle(gesture.origRotation + ((angle - gesture.startAngle) * 180) / Math.PI);
      applyPieceStyle(gesture.index);
      event.preventDefault();
    }
  });

  function endPointer(event) {
    if (!activePointers.has(event.pointerId)) return;
    const pending = editorState ? editorState.pendingTap : null;
    const hadGesture = Boolean(gesture);
    activePointers.delete(event.pointerId);
    if (gesture && gesture.type === 'drag' && gesture.pointerId === event.pointerId) {
      gesture = null;
    } else if (gesture && gesture.type === 'pinch' && activePointers.size < 2) {
      gesture = null;
    }
    try {
      if (editorBoard.hasPointerCapture && editorBoard.hasPointerCapture(event.pointerId)) {
        editorBoard.releasePointerCapture(event.pointerId);
      }
    } catch {
      // 忽略释放失败。
    }
    if (editorState && pending && pending.pointerId === event.pointerId) {
      if (event.type === 'pointerup' && !pending.multi && activePointers.size === 0) {
        editorState.pendingTap = null;
        const distance = Math.hypot(event.clientX - pending.startX, event.clientY - pending.startY);
        if (!pending.moved && distance <= 4 && pending.candidates.length) {
          const selected = editorState.selectedIndex;
          const candidates = pending.candidates;
          let nextIndex = selected;
          if (pending.nearLastTap && candidates.includes(selected)) {
            const pos = candidates.indexOf(selected);
            nextIndex = candidates[(pos + 1) % candidates.length];
          } else if (!candidates.includes(selected)) {
            nextIndex = candidates[0];
          }
          if (nextIndex !== selected) selectPiece(nextIndex);
          lastTap = { x: event.clientX, y: event.clientY };
        } else {
          lastTap = null;
        }
      } else if (event.type === 'pointercancel' || pending.multi) {
        editorState.pendingTap = null;
        lastTap = null;
      }
    }
    if (hadGesture && !gesture) renderEditorCover();
  }
  editorBoard.addEventListener('pointerup', endPointer);
  editorBoard.addEventListener('pointercancel', endPointer);

  /* ---------------------------------- 保存/删除 ------------------------------- */

  async function saveOutfitFromEditor() {
    if (savingOutfit || !editorState) return;
    const draft = editorState.draft;
    const name = $('#outfitName').value.trim();
    if (!name) {
      setDialogError(editorDialog, '请输入搭配名称。');
      $('#outfitName').focus();
      return;
    }
    if (name.length > 30) {
      setDialogError(editorDialog, '搭配名称不能超过 30 个字。');
      return;
    }
    const note = ($('#outfitNote') && $('#outfitNote').value ? $('#outfitNote').value : '').trim();
    if (note.length > 1000) {
      setDialogError(editorDialog, '搭配备注不能超过 1000 个字。');
      return;
    }
    const items = draft.items
      .filter(piece => pieceAvailable(piece))
      .map(piece => {
        if (isImagePiece(piece)) {
          const out = {
            imageId: piece.imageId,
            image: piece.image,
            x: piece.x,
            y: piece.y,
            scale: piece.scale,
            rotation: piece.rotation,
            opacity: pieceOpacity(piece),
            locked: pieceLocked(piece),
          };
          if (typeof piece.photo === 'string' && piece.photo) out.photo = piece.photo;
          if (typeof piece.name === 'string' && piece.name.trim()) out.name = piece.name.trim();
          if (piece.cutoutTrimmed === true && typeof piece.cutoutTrim === 'string' && piece.cutoutTrim) {
            out.cutoutTrim = piece.cutoutTrim;
            out.cutoutTrimmed = true;
          }
          return out;
        }
        const out = {
          itemId: piece.itemId,
          x: piece.x,
          y: piece.y,
          scale: piece.scale,
          rotation: piece.rotation,
          opacity: pieceOpacity(piece),
          locked: pieceLocked(piece),
        };
        if (typeof piece.cutout === 'string' && piece.cutout) out.cutout = piece.cutout;
        if (piece.cutoutTrimmed === true && typeof piece.cutoutTrim === 'string' && piece.cutoutTrim) {
          out.cutoutTrim = piece.cutoutTrim;
          out.cutoutTrimmed = true;
        }
        return out;
      });
    if (!items.length && draft.cover.kind !== 'photo') {
      setDialogError(editorDialog, '请至少保留一件衣物/图片图层，或从相册选一张搭配封面。');
      return;
    }
    setDialogError(editorDialog, '');
    savingOutfit = true;
    $('#outfitSave').disabled = true;
    const topSave = $('#outfitSaveTop');
    if (topSave) topSave.disabled = true;
    try {
      const saved = await store.saveOutfit({
        id: draft.id,
        name,
        note,
        items,
        cover: draft.cover,
        groupIds: Array.isArray(draft.groupIds) ? draft.groupIds.slice() : [],
        wornPhotos: Array.isArray(draft.wornPhotos) ? draft.wornPhotos.slice() : [],
        createdAt: draft.createdAt,
        updatedAt: Date.now(),
      });
      if (editorDialog.open) editorDialog.close();
      editorState = null;
      await refresh();
      reset(PAGE_OUTFITS);
      render();
      toast('搭配已保存');
      openOutfitView(saved.id);
    } catch (error) {
      setDialogError(editorDialog, error && error.message ? error.message : '保存搭配失败，请重试。');
    } finally {
      savingOutfit = false;
      $('#outfitSave').disabled = false;
      const topSaveButton = $('#outfitSaveTop');
      if (topSaveButton) topSaveButton.disabled = false;
    }
  }
  $('#outfitSave').onclick = () => saveOutfitFromEditor();
  const outfitSaveTop = $('#outfitSaveTop');
  if (outfitSaveTop) outfitSaveTop.onclick = () => saveOutfitFromEditor();
  editorDialog.addEventListener('close', () => {
    activePointers = new Map();
    gesture = null;
    lastTap = null;
    if (editorState) editorState.pendingTap = null;
    removeOutfitOpacityPopover();
  });

  async function deleteOutfitFlow(outfit, fromEditor) {
    const ok = await window.askConfirm('删除搭配？',
      '将删除搭配「' + outfit.name + '」。搭配里的衣物不会被删除，仍可在衣橱中查看和使用。',
      '删除', true);
    if (!ok) return;
    try {
      await store.removeOutfit(outfit.id);
    } catch (error) {
      const dialog = fromEditor ? editorDialog : viewDialog;
      setDialogError(dialog, error && error.message ? error.message : '删除搭配失败，请重试。');
      return;
    }
    if (fromEditor) {
      if (editorDialog.open) editorDialog.close();
      editorState = null;
    } else if (viewDialog.open) {
      viewDialog.close();
    }
    await refresh();
    toast('搭配已删除');
    if (detailDialog.open && detailItemId) renderItemDetail();
    render();
  }

  $('#outfitDelete').onclick = () => {
    if (!editorState) return;
    deleteOutfitFlow(editorState.draft, true);
  };
  editorDialog.querySelectorAll('[data-close]').forEach(button => {
    button.onclick = () => editorDialog.close();
  });

  /* ---------------------------------- 搭配详情导出（本机 Canvas） -------------------------------- */

  const EXPORT_MAX_BYTES = 24 * 1024 * 1024;
  const EXPORT_CHUNK_SIZE = 32768;
  const EXPORT_MAX_HEIGHT = 14000;
  const EXPORT_FIELDS = [
    ['name', '搭配名称', true],
    ['hero', '整体大图', true],
    ['thumbs', '逐件缩略图', true],
    ['itemName', '衣物名称', true],
    ['category', '分类', true],
    ['color', '颜色', true],
    ['size', '尺码', false],
    ['measures', '详细尺寸', false],
    ['itemNote', '衣物备注', false],
    ['outfitNote', '搭配备注', true],
    ['watermark', '水印', false],
  ];
  let exportDialog = null;
  let exportState = null;
  let exportOutfitId = null;

  function bytesFromBase64(base64) {
    const s = String(base64 || '');
    const padding = s.endsWith('==') ? 2 : (s.endsWith('=') ? 1 : 0);
    return Math.max(0, Math.floor(s.length * 3 / 4) - padding);
  }
  function loadExportImage(src) {
    return new Promise(resolve => {
      if (!src || typeof src !== 'string' || src.startsWith('sample:')) return resolve(null);
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }
  let sampleAtlasPromise = null;
  function loadSampleAtlas() {
    if (sampleAtlasPromise) return sampleAtlasPromise;
    sampleAtlasPromise = new Promise(resolve => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      try { img.src = new URL('assets/wardrobe.png', document.baseURI).href; }
      catch (e) { img.src = 'assets/wardrobe.png'; }
    });
    return sampleAtlasPromise;
  }
  function drawSampleCell(ctx, atlas, src, dx, dy, dw, dh) {
    if (!atlas) return;
    const idx = Math.max(0, Math.min(11, Number(String(src).slice(7)) || 0));
    const col = idx % 4;
    const row = Math.floor(idx / 4);
    const sw = atlas.naturalWidth / 4;
    const sh = atlas.naturalHeight / 3;
    ctx.drawImage(atlas, col * sw, row * sh, sw, sh, dx, dy, dw, dh);
  }
  function exportThemePalette(bgKey) {
    const rootStyle = getComputedStyle(document.documentElement);
    const themeBg = (rootStyle.getPropertyValue('--bg') || '').trim() || '#faf7f0';
    const themeInk = (rootStyle.getPropertyValue('--ink') || '').trim() || '#27332d';
    const themeMuted = (rootStyle.getPropertyValue('--muted') || '').trim() || '#66736c';
    const themeSurface = (rootStyle.getPropertyValue('--surface') || '').trim() || '#ffffff';
    const themeAccent = (rootStyle.getPropertyValue('--accent') || '').trim() || '#205947';
    const bg = bgKey === 'white' ? '#ffffff' : bgKey === 'theme' ? themeBg : '#f8f2e6';
    const whiteLike = bgKey === 'white' || bgKey === 'theme';
    return {
      bg,
      ink: whiteLike ? themeInk : '#2b332f',
      muted: whiteLike ? themeMuted : '#6d766f',
      accent: whiteLike ? themeAccent : '#205947',
      card: bgKey === 'white' ? '#f8f5f0' : (bgKey === 'theme' ? themeSurface : '#fffdf8'),
      thumbBg: bgKey === 'white' ? '#f0ece5' : (bgKey === 'theme' ? themeBg : '#f2eadc'),
      line: 'rgba(80,90,82,.18)',
    };
  }
  function roundRectPath(c, x, y, w, h, r) {
    const rr = Math.max(0, Math.min(r, w / 2, h / 2));
    c.beginPath();
    c.moveTo(x + rr, y);
    c.arcTo(x + w, y, x + w, y + h, rr);
    c.arcTo(x + w, y + h, x, y + h, rr);
    c.arcTo(x, y + h, x, y, rr);
    c.arcTo(x, y, x + w, y, rr);
    c.closePath();
  }
  function wrapExportText(ctx, text, maxWidth) {
    const value = String(text || '');
    if (!value) return [];
    const out = [];
    for (const para of value.split(/\r?\n/)) {
      if (!para) { out.push(''); continue; }
      let line = '';
      for (const ch of para) {
        const test = line + ch;
        if (line && ctx.measureText(test).width > maxWidth) {
          out.push(line);
          line = ch;
        } else line = test;
      }
      if (line || !out.length) out.push(line);
    }
    return out;
  }
  function exportMeasureText(item) {
    if (!item) return '';
    const schema = store.itemDetailSchema || {};
    const fields = schema.measurementFields || [];
    const m = item.measurements && typeof item.measurements === 'object' ? item.measurements : {};
    const parts = [];
    for (const field of fields) {
      const value = m[field.key];
      if (value !== undefined && value !== null && String(value).trim()) parts.push(field.label + ' ' + String(value).trim() + ' cm');
    }
    const fit = (schema.fitOptions || []).find(option => option.key === item.fit);
    if (fit) parts.push('穿着感受 ' + fit.label);
    return parts.join(' · ');
  }
  function exportEntries(outfit) {
    const list = [];
    for (const piece of (outfit && outfit.items) || []) {
      if (isImagePiece(piece)) {
        list.push({
          kind: 'image', piece, item: null,
          src: pieceImage(piece, null),
          name: (typeof piece.name === 'string' && piece.name.trim()) ? piece.name.trim() : '搭配图片',
          categoryText: '图片图层 · 仅保存在本搭配',
          missing: false,
        });
        continue;
      }
      const item = itemById(piece.itemId);
      if (!item) {
        list.push({
          kind: 'item', piece, item: null, src: '', name: '衣物已删除（缺图）',
          categoryText: '原衣物已不存在', missing: true,
        });
        continue;
      }
      list.push({
        kind: 'item', piece, item,
        src: pieceImage(piece, item),
        name: item.name,
        categoryText: item.category + ' · ' + item.type,
        missing: false,
      });
    }
    return list;
  }
  async function renderOutfitExportImage(outfit, options, bgKey) {
    if (!outfit) throw new Error('搭配不存在。');
    const palette = exportThemePalette(bgKey);
    const entries = exportEntries(outfit);
    const coverSrc = outfit.cover && outfit.cover.kind === 'photo' ? (outfit.cover.src || '') : '';
    const uniqueSrcs = [...new Set([...entries.map(e => e.src), coverSrc].filter(s => s && typeof s === 'string' && !s.startsWith('sample:')))];
    const loaded = await Promise.all(uniqueSrcs.map(src => loadExportImage(src)));
    const hasSamples = [...entries.map(e => e.src), coverSrc].some(s => typeof s === 'string' && s.startsWith('sample:'));
    const sampleAtlas = hasSamples ? await loadSampleAtlas() : null;
    const images = new Map();
    uniqueSrcs.forEach((src, i) => images.set(src, loaded[i]));
    const measureCanvas = document.createElement('canvas');
    const mctx = measureCanvas.getContext('2d');
    function buildPlan(W) {
      const ops = [];
      const pad = Math.round(W * 0.06);
      const innerW = W - pad * 2;
      let y = Math.round(W * 0.05);
      const addText = (text, opt) => {
        const o = opt || {};
        const font = o.font || '400 26px "Noto Sans SC","Microsoft YaHei",sans-serif';
        const lh = o.lineHeight || 38;
        mctx.font = font;
        const lines = wrapExportText(mctx, text, o.maxWidth || innerW);
        if (!lines.length) return 0;
        ops.push(ctx => {
          ctx.font = font;
          ctx.fillStyle = o.color || palette.ink;
          ctx.textBaseline = 'top';
          ctx.textAlign = o.align || 'left';
          lines.forEach((line, idx) => ctx.fillText(line, o.x, o.y + idx * lh));
        });
        return lines.length * lh;
      };
      if (options.name) {
        y += addText(outfit.name || '未命名搭配', { font: '700 46px "Noto Sans SC","Microsoft YaHei",sans-serif', lineHeight: 62, x: pad, y, maxWidth: innerW, color: palette.ink });
        y += 20;
      }
      if (options.hero) {
        if (coverSrc) {
          const img = images.get(coverSrc);
          const boxH = img ? Math.min(960, Math.max(260, Math.round(innerW * img.naturalHeight / Math.max(1, img.naturalWidth)))) : 280;
          const boxY = y;
          ops.push(ctx => {
            roundRectPath(ctx, pad, boxY, innerW, boxH, 26); ctx.fillStyle = palette.card; ctx.fill();
            ctx.strokeStyle = palette.line; ctx.lineWidth = 2; ctx.stroke();
            if (img) {
              const ratio = Math.min(innerW / img.naturalWidth, boxH / img.naturalHeight);
              const dw = Math.max(1, Math.round(img.naturalWidth * ratio));
              const dh = Math.max(1, Math.round(img.naturalHeight * ratio));
              const dx = pad + (innerW - dw) / 2;
              const dy = boxY + (boxH - dh) / 2;
              ctx.save(); roundRectPath(ctx, pad + 10, boxY + 10, innerW - 20, boxH - 20, 20); ctx.clip(); ctx.drawImage(img, dx, dy, dw, dh); ctx.restore();
            } else {
              ctx.fillStyle = palette.muted; ctx.font = '500 28px "Noto Sans SC","Microsoft YaHei",sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
              ctx.fillText('封面图片不可用或已缺失', pad + innerW / 2, boxY + boxH / 2);
            }
          });
          y += boxH + 28;
        } else if (entries.length) {
          const boxH = Math.round(innerW * 4 / 3);
          const boxY = y;
          ops.push(ctx => {
            roundRectPath(ctx, pad, boxY, innerW, boxH, 26); ctx.fillStyle = palette.card; ctx.fill();
            ctx.strokeStyle = palette.line; ctx.lineWidth = 2; ctx.stroke();
            ctx.save(); roundRectPath(ctx, pad + 2, boxY + 2, innerW - 4, boxH - 4, 24); ctx.clip();
            for (const entry of entries) {
              const img = images.get(entry.src);
              const isSample = typeof entry.src === 'string' && entry.src.startsWith('sample:');
              const piece = entry.piece || {};
              if (img || (isSample && sampleAtlas)) {
                const aspect = isSample ? 4 / 3 : img.naturalHeight / Math.max(1, img.naturalWidth);
                const w = innerW * 0.42 * Math.max(0.2, Math.min(4, Number(piece.scale) || 1));
                const h = w * aspect;
                const cx = pad + (Math.max(0, Math.min(100, Number(piece.x) || 50)) / 100) * innerW;
                const cy = boxY + (Math.max(0, Math.min(100, Number(piece.y) || 50)) / 100) * boxH;
                ctx.save();
                ctx.translate(cx, cy);
                ctx.rotate((Number(piece.rotation) || 0) * Math.PI / 180);
                ctx.globalAlpha = Math.max(0, Math.min(1, (piece.opacity === undefined ? 100 : Number(piece.opacity)) / 100));
                if (isSample) drawSampleCell(ctx, sampleAtlas, entry.src, -w / 2, -h / 2, w, h);
                else ctx.drawImage(img, -w / 2, -h / 2, w, h);
                ctx.restore();
              } else {
                const cx = pad + (Math.max(0, Math.min(100, Number(piece.x) || 50)) / 100) * innerW;
                const cy = boxY + (Math.max(0, Math.min(100, Number(piece.y) || 50)) / 100) * boxH;
                const bw = Math.max(90, innerW * 0.26);
                const bh = bw * 1.15;
                roundRectPath(ctx, cx - bw / 2, cy - bh / 2, bw, bh, 18); ctx.fillStyle = palette.thumbBg; ctx.fill();
                ctx.strokeStyle = palette.line; ctx.lineWidth = 2; ctx.stroke();
                ctx.fillStyle = palette.muted; ctx.font = '500 20px "Noto Sans SC","Microsoft YaHei",sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                ctx.fillText(entry.missing ? '缺图' : '图片缺失', cx, cy);
              }
            }
            ctx.restore();
          });
          y += boxH + 28;
        } else {
          ops.push(ctx => {
            roundRectPath(ctx, pad, y, innerW, 220, 24); ctx.fillStyle = palette.card; ctx.fill();
            ctx.fillStyle = palette.muted; ctx.font = '500 26px "Noto Sans SC","Microsoft YaHei",sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText('暂无搭配图片', pad + innerW / 2, y + 110);
          });
          y += 220 + 28;
        }
      }
      const showDetails = entries.length && (options.thumbs || options.itemName || options.category || options.color || options.size || options.measures || options.itemNote);
      if (showDetails) {
        y += addText('搭配明细（' + entries.length + ' 项）', { font: '700 30px "Noto Sans SC","Microsoft YaHei",sans-serif', lineHeight: 42, x: pad, y, color: palette.ink });
        y += 12;
        const textOffset = options.thumbs ? 196 : 0;
        for (const entry of entries) {
          const item = entry.item;
          const blocks = [];
          if (options.itemName) blocks.push({ text: entry.name, font: '700 29px "Noto Sans SC","Microsoft YaHei",sans-serif', lh: 40, color: palette.ink });
          if (options.category) blocks.push({ text: entry.categoryText, font: '400 23px "Noto Sans SC","Microsoft YaHei",sans-serif', lh: 33, color: palette.muted });
          if (options.color && item && item.color) blocks.push({ text: '颜色：' + item.color, font: '400 23px "Noto Sans SC","Microsoft YaHei",sans-serif', lh: 33, color: palette.ink });
          if (options.size && item && typeof item.size === 'string' && item.size.trim()) blocks.push({ text: '尺码：' + item.size.trim(), font: '400 23px "Noto Sans SC","Microsoft YaHei",sans-serif', lh: 33, color: palette.ink });
          if (options.measures && item) { const m = exportMeasureText(item); if (m) blocks.push({ text: '详细尺寸：' + m, font: '400 23px "Noto Sans SC","Microsoft YaHei",sans-serif', lh: 34, color: palette.ink }); }
          if (options.itemNote && item && typeof item.note === 'string' && item.note.trim()) blocks.push({ text: '衣物备注：' + item.note.trim(), font: '400 23px "Noto Sans SC","Microsoft YaHei",sans-serif', lh: 34, color: palette.ink });
          if (entry.missing) blocks.push({ text: '原衣物已删除，仅保留搭配记录与位置。', font: '400 22px "Noto Sans SC","Microsoft YaHei",sans-serif', lh: 32, color: palette.muted });
          const textW = Math.max(120, innerW - textOffset - 36);
          let textH = 0;
          for (const block of blocks) {
            mctx.font = block.font;
            block.lines = wrapExportText(mctx, block.text, textW);
            block.height = block.lines.length * block.lh;
            textH += block.height + 6;
          }
          if (textH > 0) textH -= 6;
          const contentH = Math.max(options.thumbs ? 200 : 0, textH);
          const rowH = contentH + 36;
          const rowY = y;
          ops.push(ctx => {
            roundRectPath(ctx, pad, rowY, innerW, rowH, 20); ctx.fillStyle = palette.card; ctx.fill();
            ctx.strokeStyle = palette.line; ctx.lineWidth = 1.5; ctx.stroke();
            if (options.thumbs) {
              const tx = pad + 18, ty = rowY + 18, tw = 160, th = 200;
              roundRectPath(ctx, tx, ty, tw, th, 16); ctx.fillStyle = palette.thumbBg; ctx.fill();
              const img = images.get(entry.src);
              const isSample = typeof entry.src === 'string' && entry.src.startsWith('sample:');
              if (img) {
                const ratio = Math.min((tw - 12) / img.naturalWidth, (th - 12) / img.naturalHeight);
                const dw = Math.max(1, Math.round(img.naturalWidth * ratio));
                const dh = Math.max(1, Math.round(img.naturalHeight * ratio));
                ctx.save(); roundRectPath(ctx, tx + 6, ty + 6, tw - 12, th - 12, 12); ctx.clip();
                ctx.drawImage(img, tx + (tw - dw) / 2, ty + (th - dh) / 2, dw, dh);
                ctx.restore();
              } else if (isSample && sampleAtlas) {
                let dw = tw - 12;
                let dh = dw * 4 / 3;
                if (dh > th - 12) { dh = th - 12; dw = dh * 3 / 4; }
                ctx.save(); roundRectPath(ctx, tx + 6, ty + 6, tw - 12, th - 12, 12); ctx.clip();
                drawSampleCell(ctx, sampleAtlas, entry.src, tx + (tw - dw) / 2, ty + (th - dh) / 2, dw, dh);
                ctx.restore();
              } else {
                ctx.fillStyle = palette.muted; ctx.font = '500 20px "Noto Sans SC","Microsoft YaHei",sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                ctx.fillText(entry.missing ? '缺图' : (entry.kind === 'image' ? '图片不可用' : '示例/缺图'), tx + tw / 2, ty + th / 2);
              }
            }
            let ty2 = rowY + 18;
            for (const block of blocks) {
              ctx.font = block.font; ctx.fillStyle = block.color; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
              block.lines.forEach((line, idx) => ctx.fillText(line, pad + 18 + textOffset, ty2 + idx * block.lh));
              ty2 += block.height + 6;
            }
          });
          y += rowH + 14;
        }
        y += 14;
      }
      if (options.outfitNote && outfit.note && outfit.note.trim()) {
        y += addText('搭配备注', { font: '700 30px "Noto Sans SC","Microsoft YaHei",sans-serif', lineHeight: 42, x: pad, y, color: palette.ink });
        y += 8;
        y += addText(outfit.note.trim(), { font: '400 25px "Noto Sans SC","Microsoft YaHei",sans-serif', lineHeight: 38, x: pad, y, maxWidth: innerW, color: palette.ink });
        y += 22;
      }
      if (options.watermark) {
        const wy = y + 14;
        ops.push(ctx => {
          ctx.strokeStyle = palette.line; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.moveTo(pad, wy); ctx.lineTo(W - pad, wy); ctx.stroke();
          ctx.fillStyle = palette.muted; ctx.font = '500 22px "Noto Sans SC","Microsoft YaHei",sans-serif'; ctx.textAlign = 'right'; ctx.textBaseline = 'top';
          ctx.fillText('衣序 · 我的衣橱', W - pad, wy + 14);
        });
        y = wy + 62;
      }
      const height = Math.max(320, Math.ceil(y + Math.round(W * 0.05)));
      const authorSize = Math.max(12, Math.round(W * 0.022));
      const authorBottom = Math.max(8, Math.round(W * 0.017));
      ops.push(ctx => {
        ctx.save();
        ctx.fillStyle = palette.muted;
        ctx.globalAlpha = 0.75;
        ctx.font = '500 ' + authorSize + 'px "Noto Sans SC","Microsoft YaHei",sans-serif';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'bottom';
        ctx.fillText('软件作者：暮至雨落', W - pad, height - authorBottom);
        ctx.restore();
      });
      return { width: W, height, ops };
    }
    const designW = 1080;
    const plan = buildPlan(designW);
    const minScale = 480 / designW;
    const maxScale = Math.min(1, EXPORT_MAX_HEIGHT / plan.height, Math.sqrt(30000000 / Math.max(1, designW * plan.height)));
    if (maxScale < minScale) throw new Error('图片尺寸过大，请减少展示项或衣物数量后重试。');
    let renderScale = maxScale;
    let quality = 0.9;
    let result = null;
    let lastErr = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const outW = Math.max(1, Math.round(designW * renderScale));
        const outH = Math.max(1, Math.round(plan.height * renderScale));
        const canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = palette.bg;
        ctx.fillRect(0, 0, outW, outH);
        ctx.save();
        ctx.scale(renderScale, renderScale);
        for (const op of plan.ops) op(ctx);
        ctx.restore();
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        if (!/^data:image\/jpeg;base64,/.test(dataUrl)) throw new Error('图片编码失败');
        const base64 = dataUrl.split(',')[1] || '';
        const bytes = bytesFromBase64(base64);
        if (bytes > EXPORT_MAX_BYTES) {
          lastErr = new Error('导出图片超过 24 MiB 限制，请减少展示项或衣物数量后重试。');
          renderScale = Math.max(minScale, renderScale * 0.78);
          quality = Math.max(0.65, quality - 0.08);
          continue;
        }
        result = { dataUrl, base64, width: outW, height: outH, bytes };
        break;
      } catch (e) {
        lastErr = e;
        renderScale = Math.max(minScale, renderScale * 0.78);
        quality = Math.max(0.65, quality - 0.08);
      }
    }
    if (!result) throw lastErr || new Error('图片尺寸过大，请减少展示项或衣物数量后重试。');
    return result;
  }
  function exportFilename(outfit, includeName) {
    if (includeName === false) return '衣序搭配.jpg';
    const safe = String((outfit && outfit.name) || '').replace(/[\\/:*?"<>|\r\n]+/g, '_').trim().slice(0, 24);
    return safe ? '衣序搭配-' + safe + '.jpg' : '衣序搭配.jpg';
  }
  function hasNativeImageExport() {
    const n = window.YixuNative;
    return Boolean(n && typeof n.beginImageExport === 'function' && typeof n.appendImageExport === 'function' && typeof n.finishImageExport === 'function');
  }
  function nativeImageExport(base64, shareBoolean, filename) {
    return new Promise((resolve, reject) => {
      const native = window.YixuNative;
      if (!hasNativeImageExport()) return reject(new Error('系统导出接口不可用。'));
      if (!/\.jpg$/i.test(filename || '')) return reject(new Error('导出文件名必须为 .jpg。'));
      if (!base64 || /^data:/.test(base64)) return reject(new Error('图片数据格式不正确。'));
      if (bytesFromBase64(base64) > EXPORT_MAX_BYTES) return reject(new Error('图片超过 24 MiB 限制，请减少展示项后重试。'));
      let started = false;
      try { started = Boolean(native.beginImageExport(filename, Boolean(shareBoolean))); } catch (e) { started = false; }
      if (!started) return reject(new Error('无法开始导出图片，请重试。'));
      for (let offset = 0; offset < base64.length; offset += EXPORT_CHUNK_SIZE) {
        let ok = false;
        try { ok = Boolean(native.appendImageExport(base64.slice(offset, offset + EXPORT_CHUNK_SIZE))); } catch (e) { ok = false; }
        if (!ok) {
          try { if (typeof native.cancelImageExport === 'function') native.cancelImageExport(); } catch (e) { /* ignore */ }
          return reject(new Error('写入图片数据失败，请重试。'));
        }
      }
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        window.onImageExportResult = null;
        reject(new Error('等待系统保存结果超时，请重试。'));
      }, 120000);
      window.onImageExportResult = (success, share) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        window.onImageExportResult = null;
        resolve({ success: Boolean(success), share: Boolean(share) });
      };
      let finished = false;
      try { finished = Boolean(native.finishImageExport()); } catch (e) { finished = false; }
      if (!finished && !settled) {
        settled = true;
        clearTimeout(timer);
        window.onImageExportResult = null;
        reject(new Error('保存图片失败，请重试。'));
      }
    });
  }
  function fallbackExportDownload(base64, filename) {
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const blob = new Blob([bytes], { type: 'image/jpeg' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return blob;
  }
  function ensureExportDialog() {
    if (exportDialog) return exportDialog;
    exportDialog = document.createElement('dialog');
    exportDialog.id = 'outfitExportDialog';
    exportDialog.className = 'outfit-export-dialog';
    exportDialog.setAttribute('aria-labelledby', 'outfitExportTitle');
    exportDialog.innerHTML = `
      <div class="dialog-head"><h2 id="outfitExportTitle">导出搭配详情</h2><button type="button" class="icon-btn" data-close aria-label="关闭">×</button></div>
      <div class="outfit-export-body">
        <p class="note export-tip">图片在本机生成。分享前请核对预览。</p>
        <section class="export-options">
          <div><h3>展示项</h3><div id="outfitExportFields" class="export-checks"></div></div>
          <div><h3>背景</h3><div id="outfitExportBgs" class="export-bgs" role="group" aria-label="导出背景">
            <button type="button" data-bg="cream">奶油白</button>
            <button type="button" data-bg="white">纯白</button>
            <button type="button" data-bg="theme">当前主题</button>
          </div></div>
        </section>
        <div id="outfitExportPreviewWrap" class="export-preview-wrap">
          <img id="outfitExportPreview" alt="导出预览">
          <div id="outfitExportLoading" class="export-loading" hidden>正在生成预览…</div>
        </div>
        <p id="outfitExportStatus" class="note export-status" role="status"></p>
        <p class="note export-hint">长图会按内容自适应；可长按预览图保存或分享。</p>
      </div>
      <div class="actions">
        <button type="button" id="outfitExportClose">关闭</button>
        <button type="button" id="outfitExportSave">保存图片</button>
        <button type="button" id="outfitExportShare" class="primary">分享图片</button>
      </div>`;
    document.body.appendChild(exportDialog);
    exportDialog.querySelector('[data-close]').onclick = () => exportDialog.close();
    exportDialog.querySelector('#outfitExportClose').onclick = () => exportDialog.close();
    exportDialog.querySelector('#outfitExportSave').onclick = () => deliverExport(false);
    exportDialog.querySelector('#outfitExportShare').onclick = () => deliverExport(true);
    exportDialog.addEventListener('close', () => {
      if (exportState) exportState.version += 1;
      exportState = null;
      exportOutfitId = null;
      window.onImageExportResult = null;
    });
    return exportDialog;
  }
  function updateExportButtons() {
    if (!exportDialog) return;
    const save = exportDialog.querySelector('#outfitExportSave');
    const share = exportDialog.querySelector('#outfitExportShare');
    const ready = Boolean(exportState && !exportState.busy && exportState.renderedVersion === exportState.version && exportState.base64);
    if (save) save.disabled = !ready;
    if (share) share.disabled = !ready;
  }
  function setExportStatus(text, isError) {
    const el = exportDialog && exportDialog.querySelector('#outfitExportStatus');
    if (!el) return;
    el.textContent = text || '';
    el.classList.toggle('error', Boolean(isError));
  }
  function renderExportOptionsUI() {
    const fieldsBox = exportDialog.querySelector('#outfitExportFields');
    fieldsBox.replaceChildren();
    for (const [key, label, def] of EXPORT_FIELDS) {
      const lab = document.createElement('label');
      lab.className = 'export-check';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.dataset.field = key;
      input.checked = exportState.options[key];
      input.onchange = () => {
        if (!exportState) return;
        exportState.options[key] = input.checked;
        invalidateExportPreview();
      };
      const span = document.createElement('span');
      span.textContent = label;
      lab.append(input, span);
      fieldsBox.append(lab);
    }
    const bgBox = exportDialog.querySelector('#outfitExportBgs');
    bgBox.querySelectorAll('[data-bg]').forEach(btn => {
      btn.onclick = () => {
        if (!exportState) return;
        exportState.bg = btn.dataset.bg;
        syncExportBgUI();
        invalidateExportPreview();
      };
    });
    syncExportBgUI();
  }
  function syncExportBgUI() {
    if (!exportDialog || !exportState) return;
    exportDialog.querySelectorAll('#outfitExportBgs [data-bg]').forEach(btn => {
      const active = btn.dataset.bg === exportState.bg;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }
  function invalidateExportPreview() {
    if (!exportState) return;
    exportState.version += 1;
    exportState.renderedVersion = 0;
    exportState.base64 = '';
    exportState.token += 1;
    const img = exportDialog.querySelector('#outfitExportPreview');
    if (img) img.removeAttribute('src');
    const loading = exportDialog.querySelector('#outfitExportLoading');
    if (loading) { loading.hidden = false; loading.textContent = '正在生成预览…'; }
    setExportStatus('');
    updateExportButtons();
    const token = exportState.token;
    const myVersion = exportState.version;
    setTimeout(async () => {
      if (!exportState || exportState.token !== token || exportState.version !== myVersion) return;
      try {
        const outfit = outfitById(exportOutfitId);
        if (!outfit) throw new Error('搭配不存在。');
        const rendered = await renderOutfitExportImage(outfit, { ...exportState.options }, exportState.bg);
        if (!exportState || exportState.token !== token || exportState.version !== myVersion) return;
        exportState.base64 = rendered.base64;
        exportState.width = rendered.width;
        exportState.height = rendered.height;
        exportState.filename = exportFilename(outfit, exportState.options.name);
        exportState.renderedVersion = myVersion;
        const img = exportDialog.querySelector('#outfitExportPreview');
        if (img) img.src = rendered.dataUrl;
        const loading = exportDialog.querySelector('#outfitExportLoading');
        if (loading) loading.hidden = true;
        setExportStatus('预览已更新。');
        updateExportButtons();
      } catch (e) {
        if (!exportState || exportState.token !== token || exportState.version !== myVersion) return;
        const loading = exportDialog.querySelector('#outfitExportLoading');
        if (loading) loading.hidden = true;
        setExportStatus(e && e.message ? e.message : '生成预览失败，请重试。', true);
        updateExportButtons();
      }
    }, 30);
  }
  function openOutfitExport(outfitId) {
    const outfit = outfitById(outfitId || viewOutfitId);
    if (!outfit) { toast('这套搭配已不存在'); return; }
    ensureExportDialog();
    exportOutfitId = outfit.id;
    const options = {};
    for (const [key, , def] of EXPORT_FIELDS) options[key] = def;
    exportState = { options, bg: 'cream', version: 0, renderedVersion: 0, base64: '', token: 0, filename: exportFilename(outfit), width: 0, height: 0, busy: false };
    const title = exportDialog.querySelector('#outfitExportTitle');
    if (title) title.textContent = '导出搭配详情 · ' + outfit.name;
    renderExportOptionsUI();
    const img = exportDialog.querySelector('#outfitExportPreview');
    if (img) img.removeAttribute('src');
    if (!exportDialog.open) exportDialog.showModal();
    invalidateExportPreview();
  }
  window.openOutfitExport = openOutfitExport;

  async function deliverExport(shareBoolean) {
    if (!exportState || exportState.busy) return;
    if (exportState.renderedVersion !== exportState.version || !exportState.base64) {
      setExportStatus('预览正在更新，请稍候再保存或分享。', true);
      return;
    }
    const stateRef = exportState;
    const base64 = stateRef.base64;
    const outfit = outfitById(exportOutfitId);
    const filename = exportFilename(outfit, stateRef.options.name);
    stateRef.busy = true;
    updateExportButtons();
    setExportStatus(shareBoolean ? '正在准备分享…' : '正在保存图片…');
    try {
      if (bytesFromBase64(base64) > EXPORT_MAX_BYTES) throw new Error('图片超过 24 MiB 限制，请减少展示项后重试。');
      if (hasNativeImageExport()) {
        const result = await nativeImageExport(base64, shareBoolean, filename);
        if (result.success) setExportStatus(shareBoolean ? '已打开系统分享面板（分享是否完成以系统为准）' : '图片已保存');
        else setExportStatus(shareBoolean ? '已取消分享或未完成。' : '图片未保存，请重试。', true);
      } else if (shareBoolean) {
        const bin = atob(base64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const blob = new Blob([bytes], { type: 'image/jpeg' });
        const file = new File([blob], filename, { type: 'image/jpeg' });
        let canShare = false;
        try { canShare = typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] }); } catch (e) { canShare = false; }
        if (canShare) {
          try {
            await navigator.share({ files: [file], title: stateRef.options.name && outfit ? outfit.name : '衣序搭配' });
            setExportStatus('已打开系统分享面板（分享是否完成以系统为准）');
          } catch (e) {
            if (e && e.name === 'AbortError') setExportStatus('已取消分享。');
            else {
              fallbackExportDownload(base64, filename);
              setExportStatus('当前浏览器无法直接分享文件，已保存图片；可长按预览图保存或分享。');
            }
          }
        } else {
          fallbackExportDownload(base64, filename);
          setExportStatus('当前浏览器不支持直接分享文件，已保存图片；可长按预览图保存或分享。');
        }
      } else {
        fallbackExportDownload(base64, filename);
        setExportStatus('已保存图片；如未开始下载，可长按预览图保存。');
      }
    } catch (e) {
      setExportStatus(e && e.message ? e.message : '操作失败，请重试。', true);
    } finally {
      if (stateRef === exportState) {
        stateRef.busy = false;
        updateExportButtons();
      }
    }
  }
  window.YixuOutfitExport = {
    render: renderOutfitExportImage,
    nativeExport: nativeImageExport,
    bytesFromBase64,
    MAX_EXPORT_BYTES: EXPORT_MAX_BYTES,
    CHUNK_SIZE: EXPORT_CHUNK_SIZE,
    FIELDS: EXPORT_FIELDS.map(f => ({ key: f[0], label: f[1], default: f[2] })),
  };

  function ensureOutfitExportButton() {
    let btn = $('#outfitViewExport');
    if (btn) return btn;
    btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'outfitViewExport';
    btn.textContent = '导出图片';
    btn.onclick = () => { if (viewOutfitId) openOutfitExport(viewOutfitId); };
    const actions = viewDialog.querySelector('.actions');
    const edit = $('#outfitViewEdit');
    if (actions) {
      if (edit && edit.parentNode === actions) actions.insertBefore(btn, edit);
      else actions.append(btn);
    }
    return btn;
  }

  /* ---------------------------------- 搭配查看 -------------------------------- */

  function renderOutfitView(outfit) {
    const body = $('#outfitViewBody');
    body.replaceChildren();
    setDialogError(viewDialog, '');
    $('#outfitViewTitle').textContent = outfit.name;
    const hasPhotoCover = outfit.cover && outfit.cover.kind === 'photo' && outfit.cover.src;
    if (hasPhotoCover) {
      const cover = document.createElement('div');
      cover.className = 'outfit-view-cover';
      const img = new Image();
      img.alt = '';
      img.src = outfit.cover.src;
      cover.append(img);
      body.append(cover);
    }
    const pieces = Array.isArray(outfit.items) ? outfit.items : [];
    const availableLinked = pieces.filter(piece => !isImagePiece(piece) && itemById(piece.itemId));
    const imagePieces = pieces.filter(isImagePiece);
    const missing = pieces.filter(piece => !isImagePiece(piece) && !itemById(piece.itemId)).length;
    const availableCount = availableLinked.length + imagePieces.length;
    if (availableCount) {
      const title = document.createElement('h3');
      title.textContent = '搭配布局';
      const board = buildBoardElement(outfit, 'outfit-board-full', false);
      body.append(title, board);
    } else {
      const note = document.createElement('p');
      note.className = 'note';
      note.textContent = hasPhotoCover ? '这套搭配没有布局内容，仅使用相册封面。' : '这套搭配里的衣物和图片都已不存在。';
      body.append(note);
    }
    if (missing > 0) {
      const warn = document.createElement('p');
      warn.className = 'note warn';
      warn.textContent = '有 ' + missing + ' 件衣物已不存在，已在上方布局中忽略；其余衣物与搭配记录不受影响。';
      body.append(warn);
    }
    body.append(buildWornAlbumSection('outfit', outfit.id, outfit.wornPhotos));
    if (availableLinked.length) {
      const title = document.createElement('h3');
      title.textContent = '搭配单品（' + availableLinked.length + ' 件）';
      const grid = document.createElement('div');
      grid.className = 'outfit-item-list';
      for (const piece of pieces) {
        if (isImagePiece(piece)) continue;
        const item = itemById(piece.itemId);
        if (!item) continue;
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'outfit-item-chip';
        chip.dataset.itemId = item.id;
        const pic = document.createElement('span');
        pic.className = 'pick-pic';
        pic.append(picture(window.itemDisplaySrc ? window.itemDisplaySrc(item) : (store.itemImage ? store.itemImage(item) : item.photo)));
        const name = document.createElement('span');
        name.className = 'pick-name';
        name.textContent = item.name;
        const meta = document.createElement('small');
        meta.className = 'pick-meta';
        meta.textContent = item.category + ' · ' + item.type;
        chip.append(pic, name, meta);
        chip.onclick = () => {
          if (viewDialog.open) viewDialog.close();
          window.openItemDetail(item.id);
        };
        grid.append(chip);
      }
      body.append(title, grid);
    }
    if (imagePieces.length) {
      const title = document.createElement('h3');
      title.textContent = '搭配图片（' + imagePieces.length + ' 张，仅属本搭配）';
      const grid = document.createElement('div');
      grid.className = 'outfit-item-list';
      for (const piece of imagePieces) {
        const chip = document.createElement('div');
        chip.className = 'outfit-item-chip outfit-image-chip';
        const pic = document.createElement('span');
        pic.className = 'pick-pic';
        pic.append(picture(pieceImage(piece, null)));
        const name = document.createElement('span');
        name.className = 'pick-name';
        name.textContent = piece.name || '搭配图片';
        const meta = document.createElement('small');
        meta.className = 'pick-meta';
        meta.textContent = '图片图层 · 仅保存在本搭配';
        chip.append(pic, name, meta);
        grid.append(chip);
      }
      body.append(title, grid);
    }
    ensureOutfitExportButton();
    const noteBox = document.createElement('div');
    noteBox.className = 'outfit-view-note';
    const noteTitle = document.createElement('h3');
    noteTitle.textContent = '搭配备注';
    const noteInput = document.createElement('textarea');
    noteInput.id = 'outfitViewNote';
    noteInput.maxLength = 1000;
    noteInput.rows = 3;
    noteInput.placeholder = '记录这套搭配的场合、灵感或提醒…';
    noteInput.value = outfit.note || '';
    const noteRow = document.createElement('div');
    noteRow.className = 'outfit-note-actions';
    const noteCount = document.createElement('span');
    noteCount.className = 'note';
    noteCount.id = 'outfitViewNoteCount';
    noteCount.textContent = noteInput.value.length + '/1000';
    const noteSave = document.createElement('button');
    noteSave.type = 'button';
    noteSave.id = 'outfitViewNoteSave';
    noteSave.className = 'pale-btn';
    noteSave.textContent = '保存备注';
    noteInput.oninput = () => { noteCount.textContent = noteInput.value.length + '/1000'; };
    noteSave.onclick = async () => {
      if (noteSave.disabled) return;
      noteSave.disabled = true;
      try {
        const current = outfitById(viewOutfitId);
        if (!current) throw new Error('这套搭配已不存在');
        const saved = await store.saveOutfit({ ...current, note: noteInput.value.trim(), updatedAt: Date.now() });
        await refresh();
        const updated = outfitById(saved.id);
        if (updated && viewDialog.open) {
          const scroller = $('#outfitViewBody');
          const scrollTop = scroller ? scroller.scrollTop : 0;
          renderOutfitView(updated);
          if (scroller) scroller.scrollTop = scrollTop;
        }
        toast('搭配备注已保存');
      } catch (e) {
        toast(e && e.message ? e.message : '保存备注失败');
      } finally {
        noteSave.disabled = false;
      }
    };
    noteRow.append(noteCount, noteSave);
    noteBox.append(noteTitle, noteInput, noteRow);
    body.append(noteBox);
  }

  function openOutfitView(id) {
    const outfit = outfitById(id);
    if (!outfit) {
      toast('这套搭配已不存在');
      if (detailDialog.open && detailItemId) renderItemDetail();
      return;
    }
    if (viewOutfitId) wornManaging.delete('outfit:' + viewOutfitId);
    viewOutfitId = outfit.id;
    renderOutfitView(outfit);
    if (!viewDialog.open) viewDialog.showModal();
  }
  window.openOutfitView = openOutfitView;

  viewDialog.querySelectorAll('[data-close]').forEach(button => {
    button.onclick = () => viewDialog.close();
  });
  viewDialog.addEventListener('close', () => {
    if (viewDialog.open) return;
    if (viewOutfitId) wornManaging.delete('outfit:' + viewOutfitId);
    viewOutfitId = null;
    if (detailDialog.open && detailItemId) renderItemDetail();
  });

  $('#outfitViewEdit').onclick = () => {
    const outfit = viewOutfitId ? outfitById(viewOutfitId) : null;
    if (!outfit) return;
    if (viewDialog.open) viewDialog.close();
    if (detailDialog.open) detailDialog.close();
    openOutfitEditor(JSON.parse(JSON.stringify(outfit)), false);
  };
  $('#outfitViewDelete').onclick = () => {
    const outfit = viewOutfitId ? outfitById(viewOutfitId) : null;
    if (!outfit) return;
    deleteOutfitFlow(outfit, false);
  };

  /* -------------------------------- 对话框通用关闭 ------------------------------- */

  for (const dialog of [detailDialog, pickerDialog, editorDialog, viewDialog]) {
    dialog.querySelectorAll('[data-close]').forEach(button => {
      if (!button.onclick) button.onclick = () => dialog.close();
    });
  }
})();
