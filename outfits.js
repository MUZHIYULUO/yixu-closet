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
    if (isImagePiece(piece)) return piece.image || '';
    if (piece && typeof piece.cutout === 'string' && piece.cutout) return piece.cutout;
    if (!item) return '';
    return store.itemImage ? store.itemImage(item) : (item.cutout || item.photo || '');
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
    const makeChip = (id, text) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'outfit-group-chip' + ((state.outfitGroup || '') === id ? ' active' : '');
      chip.dataset.groupId = id;
      chip.textContent = text;
      chip.setAttribute('aria-pressed', String((state.outfitGroup || '') === id));
      chip.onclick = () => {
        if (window.setOutfitGroupFilter) window.setOutfitGroupFilter(id);
      };
      return chip;
    };
    scroll.append(makeChip('', '全部'));
    for (const group of groups) scroll.append(makeChip(group.id, group.name));
    bar.append(scroll);
    const manage = document.createElement('button');
    manage.type = 'button';
    manage.id = 'outfitManageGroups';
    manage.className = 'pale-btn outfit-manage-groups';
    manage.textContent = '管理分组';
    manage.onclick = () => openOutfitGroupManager();
    bar.append(manage);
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
    const groupBar = renderOutfitGroupBar();
    box.append(groupBar);
    revealActiveGroupChip(groupBar);
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => revealActiveGroupChip(groupBar));
    const list = [...outfits].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0) || (b.createdAt || 0) - (a.createdAt || 0));
    if (!list.length) {
      const empty = document.createElement('div');
      empty.className = 'outfits-empty';
      empty.innerHTML = icon('hanger');
      const title = document.createElement('h2');
      title.textContent = (state.query || state.outfitGroup) ? '没有符合条件的搭配' : '还没有搭配';
      const tip = document.createElement('p');
      tip.className = 'note';
      tip.textContent = (state.query || state.outfitGroup) ? '换个关键词/分组试试，或新建一套搭配。' : '从衣橱里选几件衣物，自动排版成一套搭配，还能用相册真人穿搭照当封面。';
      const action = document.createElement('button');
      action.type = 'button';
      action.className = 'primary';
      action.textContent = (state.query || state.outfitGroup) ? '清除筛选' : '新建搭配';
      action.onclick = () => {
        if (state.query || state.outfitGroup) {
          state.query = '';
          state.outfitGroup = '';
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
    grid.className = 'outfit-grid';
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
      meta.textContent = outfitPieceSummary(outfit).text;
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
    pic.append(picture(store.itemImage ? store.itemImage(item) : item.photo));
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
    detailItemId = null;
  });

  /* ---------------------------------- 衣物选择 -------------------------------- */

  function pickerCategories() {
    return typeof categoryTree !== 'undefined' && Array.isArray(categoryTree) ? categoryTree : [];
  }

  function ensurePickerFilters() {
    if (!pickerDialog) return null;
    let wrap = pickerDialog.querySelector('#outfitPickerFilters');
    if (wrap) return wrap;
    const tip = pickerDialog.querySelector('.picker-tip');
    wrap = document.createElement('div');
    wrap.id = 'outfitPickerFilters';
    wrap.className = 'picker-filters';
    wrap.innerHTML = `
      <label class="picker-filter"><span>大类</span><select id="outfitPickCategory" aria-label="按大类筛选衣物"></select></label>
      <label class="picker-filter"><span>小类</span><select id="outfitPickType" aria-label="按小类筛选衣物"></select></label>
      <div class="picker-search-row">
        <label class="picker-filter-search"><span class="sr-only">搜索衣物</span><input id="outfitPickSearch" type="search" placeholder="搜索衣物名称、分类、颜色…" aria-label="搜索衣物" autocomplete="off" spellcheck="false"></label>
        <button type="button" id="outfitPickClear" class="picker-filter-clear" hidden>清除筛选</button>
      </div>`;
    const info = document.createElement('p');
    info.id = 'outfitPickFilterInfo';
    info.className = 'note picker-filter-info';
    info.setAttribute('role', 'status');
    if (tip && tip.parentNode) tip.after(wrap, info);
    else {
      const head = pickerDialog.querySelector('.dialog-head');
      if (head && head.parentNode) head.after(wrap, info);
      else pickerDialog.prepend(wrap, info);
    }
    wrap.querySelector('#outfitPickCategory').onchange = event => {
      if (!pickerState) return;
      pickerState.category = event.target.value || '';
      pickerState.sub = '';
      pickerState.subTop = '';
      renderPicker();
    };
    wrap.querySelector('#outfitPickType').onchange = event => {
      if (!pickerState) return;
      const raw = event.target.value || '';
      if (!raw) {
        pickerState.sub = '';
        pickerState.subTop = '';
      } else {
        const cut = raw.indexOf('\u0001');
        pickerState.subTop = cut >= 0 ? raw.slice(0, cut) : '';
        pickerState.sub = cut >= 0 ? raw.slice(cut + 1) : raw;
      }
      renderPicker();
    };
    const search = wrap.querySelector('#outfitPickSearch');
    search.oninput = event => {
      if (!pickerState) return;
      pickerState.query = event.target.value || '';
      renderPicker();
    };
    wrap.querySelector('#outfitPickClear').onclick = () => {
      if (!pickerState) return;
      pickerState.category = '';
      pickerState.sub = '';
      pickerState.subTop = '';
      pickerState.query = '';
      renderPicker();
    };
    return wrap;
  }

  function clearPickerFilters() {
    if (!pickerState) return;
    pickerState.category = '';
    pickerState.sub = '';
    pickerState.subTop = '';
    pickerState.query = '';
    renderPicker();
  }

  function fillPickerFilters(items, shown) {
    const wrap = ensurePickerFilters();
    if (!wrap || !pickerState) return;
    const cats = pickerCategories();
    const categorySelect = wrap.querySelector('#outfitPickCategory');
    const typeSelect = wrap.querySelector('#outfitPickType');
    const search = wrap.querySelector('#outfitPickSearch');
    const clearButton = wrap.querySelector('#outfitPickClear');
    const info = pickerDialog.querySelector('#outfitPickFilterInfo');
    const topNames = cats.map(top => top && top.name).filter(Boolean);
    if (pickerState.category && !topNames.includes(pickerState.category)) {
      pickerState.category = '';
      pickerState.sub = '';
      pickerState.subTop = '';
    }
    categorySelect.replaceChildren(new Option('全部大类', ''));
    for (const top of cats) if (top && top.name) categorySelect.add(new Option(top.name, top.name));
    categorySelect.value = pickerState.category || '';
    typeSelect.replaceChildren(new Option('全部小类', ''));
    const currentTop = cats.find(top => top && top.name === pickerState.category);
    const addChildOptions = (parent, top) => {
      for (const child of (top.children || [])) {
        if (!child || !child.name) continue;
        parent.append(new Option(child.name, top.name + '\u0001' + child.name));
      }
    };
    if (currentTop) {
      addChildOptions(typeSelect, currentTop);
    } else {
      for (const top of cats) {
        if (!top || !(top.children || []).length) continue;
        const group = document.createElement('optgroup');
        group.label = top.name;
        addChildOptions(group, top);
        typeSelect.append(group);
      }
    }
    const wantedSub = pickerState.sub
      ? (pickerState.subTop || pickerState.category || '') + '\u0001' + pickerState.sub
      : '';
    if (wantedSub && ![...typeSelect.options].some(option => option.value === wantedSub)) {
      pickerState.sub = '';
      pickerState.subTop = '';
    }
    typeSelect.value = pickerState.sub ? wantedSub : '';
    if (search.value !== (pickerState.query || '')) search.value = pickerState.query || '';
    const filterActive = Boolean(pickerState.category || pickerState.sub || (pickerState.query || '').trim());
    clearButton.hidden = !filterActive;
    if (info) {
      info.textContent = filterActive
        ? '当前显示 ' + shown + ' 件 / 共 ' + items.length + ' 件'
        : (items.length ? '共 ' + items.length + ' 件衣物' : '');
    }
  }

  function pickerMatch(item) {
    if (!pickerState) return false;
    if (pickerState.category && item.category !== pickerState.category) return false;
    if (pickerState.sub) {
      const parent = pickerState.subTop || pickerState.category;
      if (item.type !== pickerState.sub) return false;
      if (parent && item.category !== parent) return false;
    }
    const query = (pickerState.query || '').trim().toLowerCase();
    if (query) {
      const haystack = [item.name, item.category, item.type, item.color, item.note || '', item.careNote || '']
        .filter(Boolean).join(' ').toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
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
    const filtered = items.filter(pickerMatch);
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
      note.textContent = '没有符合条件的衣物，可清除筛选查看全部。';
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
        pic.append(picture(store.itemImage ? store.itemImage(item) : item.photo));
        const check = document.createElement('span');
        check.className = 'pick-check';
        check.innerHTML = icon('check');
        const name = document.createElement('span');
        name.className = 'pick-name';
        name.textContent = item.name;
        const meta = document.createElement('small');
        meta.className = 'pick-meta';
        meta.textContent = item.category + ' · ' + item.type;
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
      selected,
      category: '',
      sub: '',
      subTop: '',
      query: '',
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
    const anchor = $('#outfitBoardWrap');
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
    anchor.before(wrap);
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
    if (isImagePiece(piece)) {
      if (piece.image && piece.photo && piece.image.startsWith('data:image/png;base64,') && piece.image !== piece.photo) {
        initialCutout = piece.image;
      }
    } else {
      initialCutout = piece.cutout || (item && item.cutout) || '';
    }
    window.YixuCutout.edit({
      getPhoto: () => originalPhoto,
      getCutout: () => initialCutout,
      setCutout: async (value, meta) => {
        if (!editorState) return;
        const draft = editorState.draft;
        let idx = draft.items.indexOf(piece);
        if (idx < 0) idx = index;
        const live = draft.items[idx];
        if (!live) return;
        if (isImagePiece(live)) {
          live.image = value || live.photo || live.image;
          renderEditorBoard();
          renderEditorCover();
          if (editorState) selectPiece(idx);
          toast('抠图已应用到当前搭配');
          return;
        }
        const previous = live.cutout;
        live.cutout = value || '';
        if (meta && meta.sync) {
          try {
            await store.save({ ...item, cutout: value || '' });
            await refresh();
            const again = editorState && editorState.draft.items[idx];
            if (again && !isImagePiece(again)) delete again.cutout;
            renderEditorBoard();
            renderEditorCover();
            if (editorState) selectPiece(idx);
            toast('抠图已应用到当前搭配，并同步到衣橱');
          } catch (error) {
            live.cutout = value || previous || '';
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
        toast('抠图已应用到当前搭配（衣橱原件未改）');
      },
      allowSync: linked,
      syncLabel: '同时同步到衣橱中的这件衣物（默认仅当前搭配生效）',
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

  function renderPieceTools() {
    const tools = $('#outfitPieceTools');
    tools.replaceChildren();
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
    range.oninput = () => {
      if (!editorState) return;
      lastTap = null;
      const currentIndex = editorState.selectedIndex;
      if (currentIndex === null || currentIndex < 0) return;
      const current = editorState.draft.items[currentIndex];
      if (!current || !pieceAvailable(current)) return;
      const value = clamp(Number(range.value), 0, 100);
      if (!Number.isFinite(value)) return;
      current.opacity = value;
      output.textContent = Math.round(value) + '%';
      applyPieceStyle(currentIndex);
      renderEditorCover();
      renderLayerList();
    };
    opacityLabel.append(opacityTitle, range, output);
    const ends = document.createElement('small');
    ends.className = 'opacity-ends';
    ends.textContent = '0% 完全透明（看不见） · 100% 完全可见（不透明）';
    opacityBox.append(opacityLabel, ends);
    tools.append(opacityBox);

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
          } else {
            delete live.cutout;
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

  function openOutfitEditor(draft, isNew) {
    const now = Date.now();
    const copy = draft
      ? JSON.parse(JSON.stringify(draft))
      : { id: newOutfitId(), name: nextOutfitName(), items: [], cover: { kind: 'layout' }, createdAt: now, updatedAt: now };
    if (!copy.id) copy.id = newOutfitId();
    if (!copy.cover) copy.cover = { kind: 'layout' };
    if (!Array.isArray(copy.items)) copy.items = [];
    if (!Array.isArray(copy.groupIds)) copy.groupIds = [];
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
    $('#outfitDelete').hidden = Boolean(isNew);
    $('#outfitSave').disabled = false;
    const topSave = $('#outfitSaveTop');
    if (topSave) topSave.disabled = false;
    editorDialog.classList.remove('cover-open');
    setDialogError(editorDialog, '');
    ensureImageLayerTools();
    renderEditorBoard();
    renderEditorCover();
    renderEditorGroupSelector();
    if (!editorDialog.open) editorDialog.showModal();
  }
  window.openOutfitEditor = openOutfitEditor;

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
        items,
        cover: draft.cover,
        groupIds: Array.isArray(draft.groupIds) ? draft.groupIds.slice() : [],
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
        pic.append(picture(store.itemImage ? store.itemImage(item) : item.photo));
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
  }

  function openOutfitView(id) {
    const outfit = outfitById(id);
    if (!outfit) {
      toast('这套搭配已不存在');
      if (detailDialog.open && detailItemId) renderItemDetail();
      return;
    }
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
