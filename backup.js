(() => {
  'use strict';
  const FORMAT_V3 = 'yixu-3';
  const FORMAT_V2 = 'yixu-2';
  const FORMAT_V1 = 'yixu-1';
  const store = window.wardrobeStore;
  const samples = new Set(window.wardrobeSamples.map(item => item.photo));
  const MAX_BACKUP_FILE_BYTES = 80 * 1024 * 1024;
  const MAX_BACKUP_ITEMS = 5000;
  const MAX_BACKUP_OUTFITS = 2000;
  const MAX_BACKUP_TOPS = 200;
  const MAX_BACKUP_CHILDREN = 500;
  // 1.0.0 备份（yixu-1）只认识内置的两级分类。
  const LEGACY_TYPES = {
    上身: ['T恤', '衬衫', '针织衫', '卫衣', '毛衣', '其他'],
    下身: ['牛仔裤', '休闲裤', '西裤', '短裤', '半身裙', '其他'],
    外套: ['西装', '开衫', '夹克', '风衣', '大衣', '羽绒服', '其他'],
    内搭: ['背心', '吊带', '打底衫', '内衣', '其他'],
    连衣裙: ['吊带裙', '长裙', '短裙', '衬衫裙', '其他'],
    鞋履: ['运动鞋', '休闲鞋', '皮鞋', '靴子', '凉鞋', '其他'],
    包袋: ['手提包', '单肩包', '双肩包', '斜挎包', '其他'],
    配饰: ['帽子', '围巾', '首饰', '腰带', '眼镜', '其他']
  };
  const JPEG_PHOTO = /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/;

  function invalid() {
    const error = new Error('invalid backup');
    error.name = 'BackupInvalid';
    return error;
  }

  // 校验单件衣物；categoryOk(category, type) 判断分类组合是否在该备份允许的范围内。
  // 旧版备份中的 season 字段直接忽略，不再校验，也不写入导入结果或新备份。
  function validateRow(row, categoryOk) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw invalid();
    const {id, name, category, type, color, photo, favorite, createdAt} = row;
    if (typeof id !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(id)
        || typeof name !== 'string' || !name.trim() || name.length > 40
        || typeof category !== 'string' || typeof type !== 'string' || !categoryOk(category, type)
        || typeof color !== 'string' || (color && !Object.prototype.hasOwnProperty.call(colors, color))
        || typeof favorite !== 'boolean' || !Number.isSafeInteger(createdAt)
        || typeof photo !== 'string' || !(samples.has(photo) || JPEG_PHOTO.test(photo))) {
      throw invalid();
    }
    const extras = store.normalizeItemDetails(row);
    return {id, name, category, type, color, photo, favorite, createdAt, ...extras};
  }

  // 旧库中尚未改写的衣物可能仍带 season 字段，导出时只移除这个字段本身，
  // 不改动名称、分类等用户自定义文字。
  function exportRow(row) {
    if (!row || typeof row !== 'object' || Array.isArray(row)
        || !Object.prototype.hasOwnProperty.call(row, 'season')) return row;
    const clean = {...row};
    delete clean.season;
    return clean;
  }

  function parseArchive(archive) {
    if (!archive || typeof archive !== 'object' || Array.isArray(archive)) throw invalid();
    if (archive.format === FORMAT_V1) {
      if (!Array.isArray(archive.items) || archive.items.length > MAX_BACKUP_ITEMS) throw invalid();
      const rows = archive.items.map(row => validateRow(row, (category, type) =>
        Object.prototype.hasOwnProperty.call(LEGACY_TYPES, category) &&
        LEGACY_TYPES[category].includes(type)));
      const migrated = store.migrateHalfSkirtBackup(null, rows);
      return {version: 1, rows: migrated.rows, categories: null, outfits: [], outfitGroups: [], wears: []};
    }
    if (archive.format === FORMAT_V2 || archive.format === FORMAT_V3) {
      if (!Array.isArray(archive.items) || archive.items.length > MAX_BACKUP_ITEMS) throw invalid();
      if (!Array.isArray(archive.categories) || archive.categories.length > MAX_BACKUP_TOPS) throw invalid();
      for (const top of archive.categories) {
        if (!top || typeof top !== 'object' || !Array.isArray(top.children) || top.children.length > MAX_BACKUP_CHILDREN) {
          throw invalid();
        }
      }
      const categories = store.normalizeCategories(archive.categories);
      const allowed = new Set();
      for (const top of categories) {
        for (const child of top.children) allowed.add(top.name + '\u0001' + child.name);
      }
      const rows = archive.items.map(row => validateRow(row, (category, type) =>
        allowed.has(category + '\u0001' + type)));
      let outfits = [];
      if (archive.format === FORMAT_V3) {
        if (!Array.isArray(archive.outfits) || archive.outfits.length > MAX_BACKUP_OUTFITS) throw invalid();
        outfits = archive.outfits.map(outfit => store.normalizeOutfit(outfit));
      }
      let outfitGroups = [];
      if (archive.format === FORMAT_V3 && archive.outfitGroups !== undefined) {
        outfitGroups = store.normalizeOutfitGroups(archive.outfitGroups);
      }
      let wears = [];
      if (archive.format === FORMAT_V3 && archive.wears !== undefined) {
        if (!Array.isArray(archive.wears) || archive.wears.length > 5000) throw invalid();
        wears = archive.wears.map(wear => store.normalizeWear(wear));
      }
      const migrated = store.migrateHalfSkirtBackup(categories, rows);
      return {
        version: archive.format === FORMAT_V3 ? 3 : 2,
        rows: migrated.rows,
        categories: migrated.categories,
        outfits,
        outfitGroups,
        wears,
      };
    }
    throw invalid();
  }

  function localFilename() {
    const now = new Date(), pad = n => String(n).padStart(2, '0');
    return '衣序备份-' + now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' +
      pad(now.getDate()) + 'T' + pad(now.getHours()) + '-' + pad(now.getMinutes()) + '-' +
      pad(now.getSeconds()) + '.json';
  }

  function isIOSDevice() {
    if (window.__yixuIOS && window.__yixuIOS.ios) return true;
    const ua = navigator.userAgent || '';
    return /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }

  function markBackupDone(filename) {
    try {
      localStorage.setItem('yixu-last-backup', JSON.stringify({at: Date.now(), name: filename}));
    } catch {
      // 隐私模式或存储受限时不影响导出。
    }
    if (typeof window.renderBackupMeta === 'function') window.renderBackupMeta();
  }

  function readFileText(file) {
    if (file && typeof file.text === 'function') {
      return file.text().catch(() => new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('read'));
        reader.readAsText(file);
      }));
    }
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('read'));
      reader.readAsText(file);
    });
  }

  window.setupBackup = (showPanel, commit) => {
    const input = $('#backupFile'), status = $('#backupStatus');
    function downloadBackup(blob, filename) {
      try {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        link.rel = 'noopener';
        link.style.display = 'none';
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        markBackupDone(filename);
        status.textContent = isIOSDevice()
          ? '已开始下载备份。若未保存，请在 Safari「下载项」中确认，或用系统分享保存到「文件」。文件含照片，请勿公开分享。'
          : '请在下载目录确认备份文件已保存。文件含照片，请勿公开分享。';
      } catch {
        status.textContent = '无法导出备份，请检查手机剩余空间后重试。';
      }
    }

    $('#exportData').onclick = async () => {
      try {
        if (!Array.isArray(categoryTree)) throw new Error('export');
        const outfits = Array.isArray(state.outfits) ? state.outfits : [];
        const outfitGroups = store.listOutfitGroups ? await store.listOutfitGroups() : [];
        const wears = store.listWears ? await store.listWears() : [];
        const filename = localFilename();
        const native = window.YixuNative;
        const parts = [];
        function write(text) {
          if (!native) return parts.push(text);
          for (let offset = 0; offset < text.length; offset += 32768) {
            if (!native.appendExport(text.slice(offset, offset + 32768))) throw new Error('export');
          }
        }
        if (native && !native.beginExport(filename)) throw new Error('export');
        write('{"format":"' + FORMAT_V3 + '","categories":');
        write(JSON.stringify(categoryTree));
        write(',"items":[');
        state.items.forEach((row, i) => {
          if (i) write(',');
          write(JSON.stringify(exportRow(row)));
        });
        write('],"outfits":[');
        outfits.forEach((row, i) => {
          if (i) write(',');
          write(JSON.stringify(row));
        });
        write('],"outfitGroups":');
        write(JSON.stringify(outfitGroups));
        write(',"wears":');
        write(JSON.stringify(wears));
        write('}');
        if (native) {
          window.onBackupResult = success => {
            if (success) markBackupDone(filename);
            status.textContent = success ? '备份已保存，请妥善保管。' : '备份未保存，请重试。';
          };
          if (!native.finishExport()) throw Error('export');
          status.textContent = '请选择备份保存位置。';
          return;
        }
        const jsonText = parts.join('');
        const blob = new Blob([jsonText], {type: 'application/json'});
        const ios = isIOSDevice();
        let file = null;
        if (ios) {
          try {
            file = new File([blob], filename, {type: 'application/json'});
          } catch {
            file = null;
          }
        }
        let canShare = false;
        if (ios && file && typeof navigator.share === 'function' && typeof navigator.canShare === 'function') {
          try {
            canShare = navigator.canShare({files: [file]}) === true;
          } catch {
            canShare = false;
          }
        }
        if (canShare) {
          status.textContent = '请在分享面板中选择「存储到文件」保存备份，或发送到安全位置。';
          let sharePromise;
          try {
            sharePromise = navigator.share({
              files: [file],
              title: '衣序备份',
              text: '衣序衣橱备份（含照片，请妥善保管，勿公开分享）',
            });
          } catch (error) {
            if (error && (error.name === 'AbortError' || /cancel/i.test(String(error.message || '')))) {
              status.textContent = '已取消导出，备份未保存。需要时请再次导出。';
              return;
            }
            sharePromise = Promise.reject(error);
          }
          Promise.resolve(sharePromise).then(() => {
            markBackupDone(filename);
            status.textContent = '备份已导出。请妥善保管，勿公开分享；建议定期备份。';
          }).catch(error => {
            if (error && (error.name === 'AbortError' || /cancel/i.test(String(error.message || '')))) {
              status.textContent = '已取消导出，备份未保存。需要时请再次导出。';
              return;
            }
            downloadBackup(blob, filename);
          });
          return;
        }
        downloadBackup(blob, filename);
      } catch {
        status.textContent = '无法创建备份，请检查手机剩余空间后重试。';
      }
    };

    $('#importData').onclick = () => input.click();
    input.onchange = async () => {
      const file = input.files[0];
      if (!file) return;
      input.value = '';
      if (file.size > MAX_BACKUP_FILE_BYTES) {
        status.textContent = '无法导入：备份文件过大（超过 80 MB），请确认是否选择了正确的文件。';
        return;
      }
      status.textContent = '正在检查备份…';
      input.disabled = true;
      try {
        const text = await readFileText(file);
        const archive = JSON.parse(text);
        const parsed = parseArchive(archive);
        const existing = new Set(state.items.map(x => x.id));
        const rows = parsed.rows.filter(row => {
          if (existing.has(row.id)) return false;
          existing.add(row.id);
          return true;
        });
        const existingOutfits = new Set((Array.isArray(state.outfits) ? state.outfits : []).map(x => x.id));
        const outfits = parsed.outfits.filter(outfit => {
          if (existingOutfits.has(outfit.id)) return false;
          existingOutfits.add(outfit.id);
          return true;
        });
        const [currentGroups, currentWears] = await Promise.all([
          store.listOutfitGroups ? store.listOutfitGroups() : Promise.resolve([]),
          store.listWears ? store.listWears() : Promise.resolve([]),
        ]);
        const existingGroupIds = new Set(currentGroups.map(group => group.id));
        const existingGroupNames = new Set(currentGroups.map(group => group.name.toLowerCase()));
        const outfitGroups = (parsed.outfitGroups || []).filter(group => {
          if (existingGroupIds.has(group.id) || existingGroupNames.has(group.name.toLowerCase())) return false;
          existingGroupIds.add(group.id);
          existingGroupNames.add(group.name.toLowerCase());
          return true;
        });
        const existingWearIds = new Set(currentWears.map(wear => wear.id));
        const wears = (parsed.wears || []).filter(wear => {
          if (existingWearIds.has(wear.id)) return false;
          existingWearIds.add(wear.id);
          return true;
        });
        const incoming = parsed.version >= 2
          ? parsed.categories
          : (rows.length ? store.legacyCategoriesFromItems(rows) : null);
        const preview = incoming
          ? store.mergeCategoryTrees(categoryTree, incoming)
          : {tree: categoryTree, added: 0};
        const addedCategories = preview.added;
        if (!rows.length && !addedCategories && !outfits.length && !outfitGroups.length && !wears.length) {
          status.textContent = '没有需要补充的衣物、分类或搭配。已有内容会保留。';
          return;
        }
        if (!input.isConnected) return;
        let html = '';
        if (rows.length) {
          html += '<p>将添加 ' + rows.length + ' 件衣物，跳过 ' +
            (parsed.rows.length - rows.length) + ' 件重复记录。本机已有的衣物不会被覆盖或删除。</p>';
        } else {
          html += '<p>没有需要补充的衣物。</p>';
        }
        if (addedCategories) {
          html += '<p>将补充 ' + addedCategories +
            ' 个本机缺少的分类（含图标设置），不会覆盖本机已有分类、图标和顺序。</p>';
        }
        if (outfits.length) {
          html += '<p>将添加 ' + outfits.length + ' 套搭配（含布局与封面），跳过 ' +
            (parsed.outfits.length - outfits.length) + ' 套重复记录。本机已有的搭配不会被覆盖或删除。</p>';
        }
        if (outfitGroups.length) {
          html += '<p>将补充 ' + outfitGroups.length + ' 个搭配分组，不会覆盖本机已有分组与搭配。</p>';
        }
        if (wears.length) {
          html += '<p>将补充 ' + wears.length + ' 条穿搭日历记录；已有或同日同衣物冲突的记录会跳过。</p>';
        }
        let message = '';
        if (rows.length) message += '已导入 ' + rows.length + ' 件衣物';
        if (addedCategories) message += (message ? '，' : '已') + '补充 ' + addedCategories + ' 个分类';
        if (outfits.length) message += (message ? '，' : '已') + '导入 ' + outfits.length + ' 套搭配';
        if (outfitGroups.length) message += (message ? '，' : '已') + '补充 ' + outfitGroups.length + ' 个分组';
        if (wears.length) message += (message ? '，' : '已') + '导入 ' + wears.length + ' 条穿搭记录';
        showPanel('导入衣橱备份？', html, '确认导入', () => commit($('#panel'), async () => {
          const result = await store.restore(rows, incoming, outfits, parsed.wears || [], parsed.outfitGroups || []);
          reset(typeof state !== 'undefined' && state.page ? state.page : PAGE_ALL);
          await window.reloadCategories(result.categories);
        }, message));
      } catch (error) {
        status.textContent = error && error.name === 'WardrobeError' && error.message
          ? '无法导入：' + error.message
          : '无法读取备份。请选择由衣序导出的完整 JSON 文件。';
      } finally {
        input.disabled = false;
      }
    };
  };
})();
