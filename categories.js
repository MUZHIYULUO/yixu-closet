(() => {
  'use strict';

  const categoriesDialog = $('#categoryDialog');
  const askDialog = $('#askDialog');
  const iconDialog = $('#iconDialog');
  const cropDialog = $('#cropDialog');
  const body = $('#categoryBody');
  const fileInput = $('#categoryPhotoFile');
  const MAX_NAME = 20;
  const CROP_SIZE = 256;

  let iconTarget = null;
  let askState = null;
  let cropState = null;
  let sheetPromise = null;
  let actionQueue = Promise.resolve();

  // 所有会修改分类树的操作排队执行，避免连续点击时用旧分类树覆盖新结果。
  function enqueue(task) {
    const run = actionQueue.then(task, task);
    actionQueue = run.catch(() => {});
    return run;
  }

  function setError(dialog, message = '') {
    const box = dialog.querySelector('.error');
    if (box) box.textContent = message;
  }

  function cloneTree() {
    return JSON.parse(JSON.stringify(categoryTree));
  }

  function nextId(prefix) {
    const used = new Set();
    for (const top of categoryTree) {
      used.add(top.id);
      for (const child of top.children) used.add(child.id);
    }
    let id;
    do {
      const tail = crypto.randomUUID
        ? crypto.randomUUID()
        : Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
      id = (prefix + tail).slice(0, 64);
    } while (used.has(id));
    return id;
  }

  function nameValidator(existingNames) {
    return raw => {
      const name = String(raw || '').trim();
      if (!name) return '名称不能为空。';
      if (name.length > MAX_NAME) return '名称不能超过 ' + MAX_NAME + ' 个字。';
      if (/[\u0000-\u001f\u007f]/.test(name)) return '名称包含不可用字符。';
      if (existingNames.has(name)) return '已存在同名分类，请换一个名称。';
      return '';
    };
  }

  /* ------------------------------- 通用询问框 ------------------------------- */

  function ask(options) {
    return new Promise(resolve => {
      askState = {resolve, input: Boolean(options.input), validate: options.validate || null};
      $('#askTitle').textContent = options.title || '';
      const bodyEl = $('#askBody');
      bodyEl.textContent = options.message || '';
      bodyEl.hidden = !options.message;
      const field = $('#askField');
      const inputEl = $('#askInput');
      field.hidden = !options.input;
      if (options.input) {
        inputEl.value = options.value || '';
        inputEl.placeholder = options.placeholder || '';
        inputEl.maxLength = options.maxlength || MAX_NAME;
      }
      setError(askDialog, '');
      const cancel = $('#askCancel');
      cancel.hidden = Boolean(options.hideCancel);
      cancel.textContent = options.cancelLabel || '取消';
      const ok = $('#askOk');
      ok.textContent = options.confirmLabel || '确定';
      ok.classList.toggle('danger', Boolean(options.danger));
      ok.classList.toggle('primary', !options.danger);
      askDialog.showModal();
      if (options.input) {
        setTimeout(() => {
          inputEl.focus();
          inputEl.select();
        }, 30);
      } else {
        setTimeout(() => ok.focus(), 30);
      }
    });
  }

  function resolveAsk(value) {
    const stateAsk = askState;
    askState = null;
    if (askDialog.open) askDialog.close();
    if (stateAsk) stateAsk.resolve(value);
  }

  $('#askOk').onclick = () => {
    if (!askState) return;
    if (!askState.input) {
      resolveAsk(true);
      return;
    }
    const raw = $('#askInput').value;
    if (askState.validate) {
      const message = askState.validate(raw);
      if (message) {
        setError(askDialog, message);
        return;
      }
    }
    resolveAsk(raw.trim());
  };
  $('#askCancel').onclick = () => resolveAsk(askState && askState.input ? null : false);
  $('#askInput').addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      $('#askOk').click();
    }
  });
  askDialog.addEventListener('close', () => {
    // 上一次关闭的 close 事件可能在新对话框打开后派发，此时忽略。
    if (!askState || askDialog.open) return;
    const stateAsk = askState;
    askState = null;
    stateAsk.resolve(stateAsk.input ? null : false);
  });

  function askInput(title, value, placeholder, confirmLabel, validate) {
    return ask({title, input: true, value, placeholder, confirmLabel, validate});
  }
  function askAlert(title, message, confirmLabel = '知道了') {
    return ask({title, message, hideCancel: true, confirmLabel});
  }
  function askConfirm(title, message, confirmLabel = '确定', danger = false) {
    return ask({title, message, confirmLabel, danger});
  }

  /* ------------------------------- 分类管理列表 ------------------------------ */

  function toolButton(iconName, label, onclick, disabled = false) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'icon-btn cat-tool';
    button.innerHTML = icon(iconName);
    button.title = label;
    button.setAttribute('aria-label', label);
    button.disabled = disabled;
    button.onclick = onclick;
    return button;
  }

  function itemCount(topName, childName) {
    if (childName === undefined) {
      return state.items.filter(item => item.category === topName).length;
    }
    return state.items.filter(item => item.category === topName && item.type === childName).length;
  }

  function renderManager() {
    body.replaceChildren();
    categoryTree.forEach((top, topIndex) => {
      const group = document.createElement('section');
      group.className = 'cat-group';

      const topRow = document.createElement('div');
      topRow.className = 'cat-row top';
      const topIcon = document.createElement('button');
      topIcon.type = 'button';
      topIcon.className = 'cat-icon-btn';
      topIcon.title = '更换图标';
      topIcon.setAttribute('aria-label', '更换大类「' + top.name + '」的图标');
      topIcon.append(categoryIconElement(top.icon));
      topIcon.onclick = () => openIconPicker({level: 'top', topId: top.id});

      const topName = document.createElement('strong');
      topName.className = 'cat-name';
      topName.textContent = top.name;
      const topCount = document.createElement('small');
      topCount.className = 'cat-count';
      topCount.textContent = itemCount(top.name) + ' 件';

      const topTools = document.createElement('div');
      topTools.className = 'cat-tools';
      topTools.append(
        toolButton('edit', '重命名大类「' + top.name + '」', () => enqueue(() => renameTop(top.id)), false),
        toolButton('up', '上移大类「' + top.name + '」', () => enqueue(() => moveTop(top.id, -1)), topIndex === 0),
        toolButton('down', '下移大类「' + top.name + '」', () => enqueue(() => moveTop(top.id, 1)), topIndex === categoryTree.length - 1),
        toolButton('trash', '删除大类「' + top.name + '」', () => enqueue(() => deleteTop(top.id)), false)
      );
      topRow.append(topIcon, topName, topCount, topTools);

      const children = document.createElement('div');
      children.className = 'cat-children';
      top.children.forEach((child, childIndex) => {
        const row = document.createElement('div');
        row.className = 'cat-row sub';
        const childIcon = document.createElement('button');
        childIcon.type = 'button';
        childIcon.className = 'cat-icon-btn small';
        childIcon.title = '更换图标';
        childIcon.setAttribute('aria-label', '更换小类「' + child.name + '」的图标');
        childIcon.append(categoryIconElement(child.icon));
        childIcon.onclick = () => openIconPicker({level: 'sub', topId: top.id, subId: child.id});

        const childName = document.createElement('span');
        childName.className = 'cat-name';
        childName.textContent = child.name;
        const childCount = document.createElement('small');
        childCount.className = 'cat-count';
        childCount.textContent = itemCount(top.name, child.name) + ' 件';

        const childTools = document.createElement('div');
        childTools.className = 'cat-tools';
        childTools.append(
          toolButton('edit', '重命名小类「' + child.name + '」',
            () => enqueue(() => renameChild(top.id, child.id)), false),
          toolButton('up', '上移小类「' + child.name + '」',
            () => enqueue(() => moveChild(top.id, child.id, -1)), childIndex === 0),
          toolButton('down', '下移小类「' + child.name + '」',
            () => enqueue(() => moveChild(top.id, child.id, 1)), childIndex === top.children.length - 1),
          toolButton('trash', '删除小类「' + child.name + '」',
            () => enqueue(() => deleteChild(top.id, child.id)), false)
        );
        row.append(childIcon, childName, childCount, childTools);
        children.append(row);
      });

      const addSub = document.createElement('button');
      addSub.type = 'button';
      addSub.className = 'cat-add-sub';
      addSub.innerHTML = icon('plus') + '<span>添加小类</span>';
      addSub.onclick = () => enqueue(() => addChild(top.id));
      children.append(addSub);

      group.append(topRow, children);
      body.append(group);
    });
  }

  async function persist(next) {
    setError(categoriesDialog, '');
    try {
      const saved = await window.wardrobeStore.saveCategories(next);
      await window.reloadCategories(saved);
      renderManager();
      return true;
    } catch (error) {
      setError(categoriesDialog, error && error.message ? error.message : '保存分类失败，请重试。');
      return false;
    }
  }

  window.openCategoryManager = () => {
    if (!categoryTree.length) {
      toast('请先重新加载页面');
      return;
    }
    setError(categoriesDialog, '');
    renderManager();
    if (!categoriesDialog.open) categoriesDialog.showModal();
  };

  /* ------------------------------- 分类操作逻辑 ------------------------------ */

  async function addTop() {
    const existing = new Set(categoryTree.map(top => top.name));
    const name = await askInput('新增大类', '', '例如 运动', '添加', nameValidator(existing));
    if (name === null) return;
    const next = cloneTree();
    next.push({
      id: nextId('cat-'),
      name,
      icon: {kind: 'builtin', key: 'tag'},
      children: [{id: nextId('sub-'), name: '其他', icon: {kind: 'builtin', key: 'tag'}}],
    });
    await persist(next);
  }

  async function renameTop(topId) {
    const top = categoryTree.find(item => item.id === topId);
    if (!top) return;
    const existing = new Set(categoryTree.filter(item => item.id !== topId).map(item => item.name));
    const name = await askInput('重命名大类', top.name, '大类名称', '保存', nameValidator(existing));
    if (name === null || name === top.name) return;
    const next = cloneTree();
    const target = next.find(item => item.id === topId);
    if (!target) return;
    target.name = name;
    await persist(next);
  }

  async function moveTop(topId, delta) {
    const index = categoryTree.findIndex(top => top.id === topId);
    const targetIndex = index + delta;
    if (index < 0 || targetIndex < 0 || targetIndex >= categoryTree.length) return;
    const next = cloneTree();
    const [moved] = next.splice(index, 1);
    next.splice(targetIndex, 0, moved);
    await persist(next);
  }

  async function deleteTop(topId) {
    const top = categoryTree.find(item => item.id === topId);
    if (!top) return;
    if (categoryTree.length <= 1) {
      await askAlert('不能删除大类', '至少需要保留一个大类。可以先新增大类，再删除这个大类。');
      return;
    }
    const count = itemCount(top.name);
    if (count > 0) {
      await askAlert('不能删除大类',
        '大类「' + top.name + '」下还有 ' + count +
        ' 件衣物。请先把这些衣物改到其他分类后再删除，衣物不会被自动删除或移动。');
      return;
    }
    if (top.children.length > 0) {
      const ok = await askConfirm('删除大类？',
        '将删除大类「' + top.name + '」及其 ' + top.children.length +
        ' 个空小类（这些分类下没有衣物）。已有衣物不会被删除。',
        '确认删除', true);
      if (!ok) return;
    }
    const next = cloneTree().filter(item => item.id !== topId);
    await persist(next);
  }

  async function addChild(topId) {
    const top = categoryTree.find(item => item.id === topId);
    if (!top) return;
    const existing = new Set(top.children.map(child => child.name));
    const name = await askInput('添加小类 · ' + top.name, '', '例如 运动鞋', '添加', nameValidator(existing));
    if (name === null) return;
    const next = cloneTree();
    const target = next.find(item => item.id === topId);
    if (!target) return;
    target.children.push({
      id: nextId('sub-'),
      name,
      icon: {kind: 'builtin', key: 'tag'},
    });
    await persist(next);
  }

  async function renameChild(topId, childId) {
    const top = categoryTree.find(item => item.id === topId);
    const child = top && top.children.find(item => item.id === childId);
    if (!child) return;
    const existing = new Set(top.children.filter(item => item.id !== childId).map(item => item.name));
    const name = await askInput('重命名小类 · ' + top.name, child.name, '小类名称', '保存', nameValidator(existing));
    if (name === null || name === child.name) return;
    const next = cloneTree();
    const targetTop = next.find(item => item.id === topId);
    const targetChild = targetTop && targetTop.children.find(item => item.id === childId);
    if (!targetChild) return;
    targetChild.name = name;
    await persist(next);
  }

  async function moveChild(topId, childId, delta) {
    const top = categoryTree.find(item => item.id === topId);
    if (!top) return;
    const index = top.children.findIndex(child => child.id === childId);
    const targetIndex = index + delta;
    if (index < 0 || targetIndex < 0 || targetIndex >= top.children.length) return;
    const next = cloneTree();
    const targetTop = next.find(item => item.id === topId);
    const [moved] = targetTop.children.splice(index, 1);
    targetTop.children.splice(targetIndex, 0, moved);
    await persist(next);
  }

  async function deleteChild(topId, childId) {
    const top = categoryTree.find(item => item.id === topId);
    const child = top && top.children.find(item => item.id === childId);
    if (!child) return;
    if (top.children.length <= 1) {
      await askAlert('不能删除小类',
        '大类「' + top.name + '」至少需要保留一个小类。如需移除整个分类，请直接在分类列表中删除大类。');
      return;
    }
    const count = itemCount(top.name, child.name);
    if (count > 0) {
      await askAlert('不能删除小类',
        '「' + top.name + ' / ' + child.name + '」下还有 ' + count +
        ' 件衣物。请先把这些衣物改到其他小类后再删除，衣物不会被自动删除或移动。');
      return;
    }
    const ok = await askConfirm('删除小类？',
      '将删除小类「' + top.name + ' / ' + child.name + '」。该小类下没有衣物。',
      '删除', true);
    if (!ok) return;
    const next = cloneTree();
    const targetTop = next.find(item => item.id === topId);
    if (!targetTop) return;
    targetTop.children = targetTop.children.filter(item => item.id !== childId);
    await persist(next);
  }

  /* --------------------------------- 图标选择 -------------------------------- */

  function findIconTargetNode(target) {
    const top = categoryTree.find(item => item.id === target.topId);
    if (!top) return null;
    if (target.level === 'top') return {top, node: top, isTop: true};
    const child = top.children.find(item => item.id === target.subId);
    return child ? {top, node: child, isTop: false} : null;
  }

  function renderBuiltinGrid(currentIcon) {
    const grid = $('#builtinIconGrid');
    grid.replaceChildren();
    for (const choice of BUILTIN_ICON_CHOICES) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'icon-choice';
      button.title = choice.label;
      button.setAttribute('aria-label', choice.label);
      const selected = currentIcon && currentIcon.kind === 'builtin' && currentIcon.key === choice.key;
      button.classList.toggle('active', Boolean(selected));
      button.setAttribute('aria-pressed', String(Boolean(selected)));
      button.innerHTML = icon(choice.key) + '<span>' + choice.label + '</span>';
      button.onclick = () => enqueue(() => applyIcon({kind: 'builtin', key: choice.key}));
      grid.append(button);
    }
  }

  function renderPhotoChoices() {
    const box = $('#itemPhotoChoices');
    box.replaceChildren();
    const withPhoto = state.items.filter(item => item && typeof item.photo === 'string' && item.photo);
    if (!withPhoto.length) {
      const note = document.createElement('p');
      note.className = 'note';
      note.textContent = '衣橱里还没有衣物照片，先添加一件衣物吧。';
      box.append(note);
      return;
    }
    for (const item of withPhoto) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'photo-choice';
      button.title = item.name;
      button.setAttribute('aria-label', '使用「' + item.name + '」的照片');
      const pic = document.createElement('span');
      pic.className = 'pic';
      pic.append(picture(item.photo));
      const label = document.createElement('small');
      label.textContent = item.name;
      button.append(pic, label);
      button.onclick = () => chooseItemPhoto(item);
      box.append(button);
    }
  }

  function openIconPicker(target) {
    const found = findIconTargetNode(target);
    if (!found) return;
    iconTarget = target;
    const kindLabel = target.level === 'top' ? '大类' : '小类';
    $('#iconTitle').textContent = kindLabel + '「' + found.node.name + '」图标';
    setError(iconDialog, '');
    renderBuiltinGrid(found.node.icon);
    renderPhotoChoices();
    if (!iconDialog.open) iconDialog.showModal();
  }

  async function applyIcon(iconDef) {
    if (!iconTarget) return;
    const target = iconTarget;
    const next = cloneTree();
    const top = next.find(item => item.id === target.topId);
    if (!top) return;
    if (target.level === 'top') {
      top.icon = iconDef;
    } else {
      const child = top.children.find(item => item.id === target.subId);
      if (!child) return;
      child.icon = iconDef;
    }
    if (iconDialog.open) iconDialog.close();
    iconTarget = null;
    await persist(next);
  }

  iconDialog.addEventListener('close', () => {
    iconTarget = null;
  });

  $('#uploadCategoryPhoto').onclick = () => {
    setError(iconDialog, '');
    fileInput.click();
  };

  fileInput.onchange = async () => {
    const file = fileInput.files[0];
    fileInput.value = '';
    if (!file || !iconTarget) return;
    if (!file.size || (file.type && !file.type.toLowerCase().startsWith('image/'))) {
      setError(iconDialog, '请选择有效的照片文件。');
      return;
    }
    if (file.size > 30 * 1024 * 1024) {
      setError(iconDialog, '照片文件过大，请选择 30 MB 以内的图片。');
      return;
    }
    let url = '';
    try {
      url = URL.createObjectURL(file);
      const dataUrl = await openCrop(url, '裁剪分类图标');
      if (dataUrl) await enqueue(() => applyIcon({kind: 'photo', src: dataUrl}));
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

  function loadSheet() {
    if (!sheetPromise) {
      sheetPromise = new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('示例图集加载失败'));
        img.src = 'assets/wardrobe.png';
      });
    }
    return sheetPromise;
  }

  function samplePhotoSource(photo) {
    const index = Number(photo.slice(7));
    const column = index % 4;
    const row = Math.floor(index / 4);
    return loadSheet().then(sheet => {
      const cellWidth = sheet.naturalWidth / 4;
      const cellHeight = sheet.naturalHeight / 3;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(cellWidth));
      canvas.height = Math.max(1, Math.round(cellHeight));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('无法创建画布');
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(sheet, column * cellWidth, row * cellHeight, cellWidth, cellHeight,
        0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', 0.9);
    });
  }

  async function chooseItemPhoto(item) {
    if (!iconTarget) return;
    setError(iconDialog, '');
    try {
      const sourceUrl = item.photo.startsWith('sample:')
        ? await samplePhotoSource(item.photo)
        : item.photo;
      const dataUrl = await openCrop(sourceUrl, '裁剪分类图标');
      if (dataUrl) await enqueue(() => applyIcon({kind: 'photo', src: dataUrl}));
    } catch {
      setError(iconDialog, '无法读取这张衣物照片，请换一张。');
    }
  }

  /* ---------------------------------- 图片裁剪 -------------------------------- */

  function layoutCrop() {
    if (!cropState) return;
    const view = $('#cropView');
    const box = view.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const img = cropState.img;
    cropState.boxW = box.width;
    cropState.boxH = box.height;
    cropState.base = Math.max(box.width / img.naturalWidth, box.height / img.naturalHeight);
    clampCrop();
    const scale = cropState.base * cropState.zoom;
    const width = img.naturalWidth * scale;
    const height = img.naturalHeight * scale;
    const el = $('#cropImage');
    el.style.width = width + 'px';
    el.style.height = height + 'px';
    el.style.transform = 'translate(-50%, -50%) translate(' + cropState.panX + 'px, ' + cropState.panY + 'px)';
  }

  function clampCrop() {
    if (!cropState) return;
    if (!cropState.boxW) return;
    const scale = cropState.base * cropState.zoom;
    const width = cropState.img.naturalWidth * scale;
    const height = cropState.img.naturalHeight * scale;
    const maxX = Math.max(0, (width - cropState.boxW) / 2);
    const maxY = Math.max(0, (height - cropState.boxH) / 2);
    cropState.panX = Math.max(-maxX, Math.min(maxX, cropState.panX));
    cropState.panY = Math.max(-maxY, Math.min(maxY, cropState.panY));
  }

  function cropAspectRatio() {
    const aspect = (cropState && cropState.aspect) || ($('#cropView') && $('#cropView').style.aspectRatio) || '1 / 1';
    const parts = String(aspect).split('/').map(Number);
    if (parts.length === 2 && parts[0] > 0 && parts[1] > 0) return parts[0] / parts[1];
    return 1;
  }

  function fitCropView() {
    if (!cropDialog.open) return;
    const view = $('#cropView');
    if (!view) return;
    const pane = cropDialog.querySelector('.editor-canvas-pane');
    if (!pane) return;
    const style = window.getComputedStyle(pane);
    const padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
    const padY = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
    const bar = cropDialog.querySelector('.crop-zoom-bar');
    const barH = bar ? bar.getBoundingClientRect().height : 0;
    const availW = Math.max(80, pane.clientWidth - padX - 4);
    const availH = Math.max(80, pane.clientHeight - padY - barH - 14);
    const ratio = cropAspectRatio();
    let w = Math.min(availW, availH * ratio);
    let h = w / ratio;
    if (h > availH) { h = availH; w = h * ratio; }
    view.style.width = Math.round(w) + 'px';
    view.style.height = Math.round(h) + 'px';
    if (cropState) layoutCrop();
  }

  function resolveCrop(dataUrl) {
    clearCropPointers();
    const stateCrop = cropState;
    cropState = null;
    if (cropDialog.open) cropDialog.close();
    if (stateCrop) stateCrop.resolve(dataUrl);
  }

  function openCrop(sourceUrl, title, options = {}) {
    if (cropState) resolveCrop(null);
    clearCropPointers();
    return new Promise(resolve => {
      const img = new Image();
      cropState = {
        img,
        zoom: 1,
        panX: 0,
        panY: 0,
        base: 1,
        boxW: 0,
        boxH: 0,
        dragging: false,
        aspect: options.aspect || '1 / 1',
        outW: options.outW || CROP_SIZE,
        outH: options.outH || CROP_SIZE,
        resolve,
      };
      img.onload = () => {
        if (!cropState || cropState.img !== img) {
          resolve(null);
          return;
        }
        if (!img.naturalWidth || !img.naturalHeight) {
          resolveCrop(null);
          return;
        }
        $('#cropTitle').textContent = title || '裁剪图标';
        $('#cropImage').src = sourceUrl;
        $('#cropZoom').value = '1';
        $('#cropView').style.aspectRatio = cropState.aspect;
        setError(cropDialog, '');
        if (!cropDialog.open) cropDialog.showModal();
        requestAnimationFrame(() => { fitCropView(); layoutCrop(); });
      };
      img.onerror = () => {
        if (cropState && cropState.img === img) resolveCrop(null);
        else resolve(null);
        toast('无法读取这张照片，请换用 JPG、PNG 或 WebP 等常见格式后重试。');
      };
      img.src = sourceUrl;
    });
  }

  function confirmCrop() {
    if (!cropState || !cropState.img.naturalWidth) return;
    const img = cropState.img;
    const scale = cropState.base * cropState.zoom;
    const cropWidth = cropState.boxW / scale;
    const cropHeight = cropState.boxH / scale;
    const centerX = img.naturalWidth / 2 - cropState.panX / scale;
    const centerY = img.naturalHeight / 2 - cropState.panY / scale;
    let sx = centerX - cropWidth / 2;
    let sy = centerY - cropHeight / 2;
    sx = Math.max(0, Math.min(img.naturalWidth - cropWidth, sx));
    sy = Math.max(0, Math.min(img.naturalHeight - cropHeight, sy));
    const canvas = document.createElement('canvas');
    canvas.width = cropState.outW;
    canvas.height = cropState.outH;
    const context = canvas.getContext('2d');
    if (!context) {
      setError(cropDialog, '无法生成缩略图，请重试。');
      return;
    }
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(img, sx, sy, cropWidth, cropHeight, 0, 0, canvas.width, canvas.height);
    let dataUrl;
    try {
      dataUrl = canvas.toDataURL('image/jpeg', 0.86);
    } catch {
      setError(cropDialog, '无法生成缩略图，请重试。');
      return;
    }
    if (!dataUrl || !dataUrl.startsWith('data:image/jpeg;base64,')) {
      setError(cropDialog, '无法生成缩略图，请重试。');
      return;
    }
    resolveCrop(dataUrl);
  }

  $('#cropZoom').addEventListener('input', event => {
    if (!cropState) return;
    cropState.zoom = Number(event.target.value) || 1;
    layoutCrop();
  });
  $('#cropSave').onclick = confirmCrop;
  $('#cropCancel').onclick = () => resolveCrop(null);
  cropDialog.addEventListener('close', () => {
    if (!cropState || cropDialog.open) return;
    resolveCrop(null);
  });
  cropDialog.addEventListener('cancel', event => {
    if (cropState) {
      event.preventDefault();
      resolveCrop(null);
    }
  });

  const cropView = $('#cropView');
  const cropPointers = new Map();
  let cropPinch = null;
  function clearCropPointers() {
    cropPointers.clear();
    cropPinch = null;
    if (cropState) {
      cropState.dragging = false;
      cropState.dragPointerId = null;
    }
  }
  function beginCropDrag(id, x, y) {
    if (!cropState) return;
    cropState.dragging = true;
    cropState.dragPointerId = id;
    cropState.startX = x;
    cropState.startY = y;
    cropState.startPanX = cropState.panX;
    cropState.startPanY = cropState.panY;
  }
  function startCropPinch() {
    if (!cropState) return;
    const entries = [...cropPointers.entries()].slice(0, 2);
    if (entries.length < 2) return;
    const pts = entries.map(entry => entry[1]);
    const rect = cropView.getBoundingClientRect();
    const midX = (pts[0].x + pts[1].x) / 2 - (rect.left + rect.width / 2);
    const midY = (pts[0].y + pts[1].y) / 2 - (rect.top + rect.height / 2);
    const zoom = cropState.zoom || 1;
    cropState.dragging = false;
    cropPinch = {
      ids: entries.map(entry => entry[0]),
      startDist: Math.max(1, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)),
      startZoom: zoom,
      anchorX: (midX - cropState.panX) / zoom,
      anchorY: (midY - cropState.panY) / zoom,
    };
  }
  cropView.addEventListener('pointerdown', event => {
    if (!cropState) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    cropPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    try {
      cropView.setPointerCapture(event.pointerId);
    } catch {
      // 忽略指针捕获失败。
    }
    if (cropPointers.size === 1) {
      cropPinch = null;
      beginCropDrag(event.pointerId, event.clientX, event.clientY);
    } else if (cropPointers.size >= 2) {
      startCropPinch();
    }
    event.preventDefault();
  });
  cropView.addEventListener('pointermove', event => {
    if (!cropState || !cropPointers.has(event.pointerId)) return;
    cropPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (cropPinch && cropPinch.ids.includes(event.pointerId)) {
      const a = cropPointers.get(cropPinch.ids[0]);
      const b = cropPointers.get(cropPinch.ids[1]);
      if (!a || !b) return;
      const dist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      const rect = cropView.getBoundingClientRect();
      const midX = (a.x + b.x) / 2 - (rect.left + rect.width / 2);
      const midY = (a.y + b.y) / 2 - (rect.top + rect.height / 2);
      const zoomInput = $('#cropZoom');
      const minZoom = zoomInput ? (Number(zoomInput.min) || 1) : 1;
      const maxZoom = zoomInput ? (Number(zoomInput.max) || 3) : 3;
      const nextZoom = Math.max(minZoom, Math.min(maxZoom, cropPinch.startZoom * (dist / cropPinch.startDist)));
      cropState.zoom = Math.round(nextZoom * 100) / 100;
      cropState.panX = midX - cropPinch.anchorX * cropState.zoom;
      cropState.panY = midY - cropPinch.anchorY * cropState.zoom;
      if (zoomInput) zoomInput.value = String(cropState.zoom);
      layoutCrop();
      event.preventDefault();
      return;
    }
    if (cropState.dragging && cropState.dragPointerId === event.pointerId) {
      cropState.panX = cropState.startPanX + (event.clientX - cropState.startX);
      cropState.panY = cropState.startPanY + (event.clientY - cropState.startY);
      layoutCrop();
      event.preventDefault();
    }
  });
  const endDrag = event => {
    if (!cropState) return;
    if (!cropPointers.has(event.pointerId)) return;
    cropPointers.delete(event.pointerId);
    try {
      if (cropView.hasPointerCapture && cropView.hasPointerCapture(event.pointerId)) {
        cropView.releasePointerCapture(event.pointerId);
      }
    } catch {
      // 忽略释放失败。
    }
    if (cropPinch && cropPinch.ids.includes(event.pointerId)) {
      cropPinch = null;
      if (cropPointers.size === 1) {
        const rest = [...cropPointers.entries()][0];
        beginCropDrag(rest[0], rest[1].x, rest[1].y);
      } else {
        cropState.dragging = false;
        cropState.dragPointerId = null;
      }
      return;
    }
    if (cropState.dragPointerId === event.pointerId) {
      cropState.dragging = false;
      cropState.dragPointerId = null;
    }
  };
  cropView.addEventListener('pointerup', endDrag);
  cropView.addEventListener('pointercancel', endDrag);
  cropView.addEventListener('lostpointercapture', endDrag);
  window.addEventListener('resize', () => {
    if (cropState && cropDialog.open) fitCropView();
  });

  /* ------------------------------- 对话框基础行为 ------------------------------ */

  for (const dialog of [categoriesDialog, askDialog, iconDialog, cropDialog]) {
    dialog.querySelectorAll('[data-close]').forEach(button => {
      button.onclick = () => dialog.close();
    });
  }
  const cropWrap = cropDialog.querySelector('.crop-wrap');
  const cropViewEl = $('#cropView');
  const cropNote = cropWrap ? cropWrap.querySelector('.note') : null;
  const cropZoom = $('#cropZoom');
  if (cropWrap && cropViewEl && cropNote && cropZoom && window.YixuEditorShell) {
    const zoomBar = document.createElement('div');
    zoomBar.className = 'crop-zoom-bar';
    const label = document.createElement('span');
    label.className = 'crop-zoom-label';
    label.textContent = '缩放';
    zoomBar.append(label, cropZoom);
    window.YixuEditorShell.init(cropDialog, {
      container: cropWrap,
      canvasNodes: [cropViewEl, zoomBar],
      toolsNodes: [cropNote],
      ratio: 52,
      onLayout: () => requestAnimationFrame(fitCropView),
    });
  }
  $('#addTopCategory').onclick = () => enqueue(addTop);

  // 供搭配功能复用：通用确认/提示框，以及可指定宽高比的裁剪框。
  window.askConfirm = askConfirm;
  window.askAlert = askAlert;
  window.openImageCrop = (sourceUrl, options = {}) =>
    openCrop(sourceUrl, options.title || '裁剪图片', options);
})();
