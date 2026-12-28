/*
 * 衣序 · 本地衣橱存储（storage.js）
 *
 * 普通脚本，无构建、无依赖，离线双击 index.html 即可使用。
 * 暴露 window.wardrobeStore：
 *   list()                    -> Promise<Item[]>      读取全部衣物
 *   save(item)                -> Promise<void>        新增或覆盖（可用于示例项）
 *   remove(id)                -> Promise<void>        按编号删除
 *   removeMany(ids)           -> Promise<void>        批量删除
 *   restore(items, categories, outfits) -> Promise<ImportStats>
 *                                                    备份导入：补充缺失衣物/分类/搭配，不覆盖已有
 *   categories()              -> Promise<Category[]>  读取两级分类树（首次自动初始化）
 *   saveCategories(tree)      -> Promise<Category[]>  保存分类树（新增/改名/排序/图标/删除校验，改名同步衣物）
 *   normalizeCategories(tree) -> Category[]           校验并规范化分类树（同步，出错抛中文 Error）
 *   mergeCategoryTrees(a, b)  -> {tree, added}        合并两棵分类树（按名称去重，不覆盖已有，同步）
 *   migrateHalfSkirtBackup(categories, rows) -> {categories, rows}
 *                                                    旧备份导入前迁移精确关系「下身 → 半身裙」
 *   listOutfits()             -> Promise<Outfit[]>    读取全部搭配
 *   saveOutfit(outfit)        -> Promise<Outfit>      新增或覆盖搭配（布局/封面校验）
 *   removeOutfit(id)          -> Promise<void>        删除搭配（不会删除衣物）
 *   normalizeOutfit(outfit)   -> Outfit               校验并规范化搭配（同步）
 *   photo(file)               -> Promise<string>      把照片压缩成 data URL
 *
 * Item = { id, name, category, type, color, photo, favorite, createdAt,
 *          size?, measurements?, fit?, note?, cutout?, care?, careNote? }
 *   衣物仍以「大类名称 + 小类名称」关联分类；改名由 saveCategories 在同一事务内同步衣物。
 *   旧版本数据库或备份里的 season 字段在读取、导入时兼容忽略，新保存与导出不再写入。
 *   1.4.0 新增可选字段（为空时省略，不改变旧衣物形状）：
 *   size（尺码文本，最长 24 字）、note（多行备注纯文本，最长 500 字）、
 *   measurements（详细尺寸对象，单位 cm，键仅限 ITEM_MEASUREMENT_FIELDS）、
 *   fit（穿着感受：small/regular/loose/large）。
 *
 * Category = {
 *   id: string, name: string,
 *   icon: { kind: 'builtin', key: string } | { kind: 'photo', src: 'data:image/...' },
 *   children: [{ id, name, icon }]
 * }
 *   两级都保存独立图标缩略图（kind: 'photo' 的 data URL 独立存储在分类记录中）。
 *
 * Outfit = {
 *   id, name, createdAt, updatedAt,
 *   items: [{ itemId, x, y, scale, rotation, opacity, locked }],
 *                                                  // 数组顺序即图层顺序（由底到顶），按稳定衣物 ID 关联；
 *                                                  // 布局为归一化坐标（x/y 0..100），opacity 为透明度 0..100（默认 100），locked 默认 false
 *   cover: { kind: 'layout' } | { kind: 'photo', src: 'data:image/...' }
 * }
 *   搭配不校验 itemId 是否仍存在：衣物被删除后搭配仍保留，界面按缺失处理。
 *
 * 存储说明：
 * - 使用 IndexedDB（库名 yixu-closet，版本 3；仓库 items、meta 与 outfits；穿搭日历/分组保存在 meta）。
 * - 仅在首次建库时把 window.wardrobeSamples 写入；之后即使用户清空衣橱，
 *   示例也不会恢复。旧版 v1 数据库升级时保留全部衣物，并补齐内置分类树。
 * - 首次以 1.3.1 读取旧分类库/备份时，只做一次性迁移：
 *   把精确关系「下身 → 半身裙」迁到新大类「半身裙 → 半身裙」，不按衣物名称猜测；
 *   迁移标记写入 meta，之后用户改名或删除新大类都不会再次复原。
 * - 不校验已有 Item 的 photo 格式（示例项用 'sample:0' 这类引用）。
 * - 所有失败都以可读的中文 Error 抛出。
 */
(() => {
  'use strict';

  const DB_NAME = 'yixu-closet';
  const DB_VERSION = 3;
  const STORE_ITEMS = 'items';
  const STORE_META = 'meta';
  const STORE_OUTFITS = 'outfits';
  const META_CATEGORIES = 'categories';
  const META_MIGRATION_HALF_SKIRT = 'migration-1.3.1-half-skirt';
  const META_OUTFIT_GROUPS = 'outfit-groups';
  const META_WEARS = 'wears';

  const PHOTO_MAX_EDGE = 1440;
  const PHOTO_QUALITY = 0.85;
  const PHOTO_MAX_BYTES = 30 * 1024 * 1024;

  const MAX_CATEGORY_NAME = 20;
  const MAX_ICON_DATA_CHARS = 600000;
  const MAX_OUTFIT_NAME = 30;
  const MAX_OUTFIT_NOTE = 1000;
  const MAX_OUTFIT_ITEMS = 30;
  const MAX_OUTFIT_IMAGE_CHARS = 3000000;
  const MAX_OUTFIT_IMAGE_NAME = 40;
  const MAX_COVER_DATA_CHARS = 1500000;
  const BUILTIN_ICON_KEYS = [
    '上身', '下身', '外套', '内搭', '连衣裙', '半身裙', '鞋履', '包袋', '配饰',
    'hanger', 'heart', 'star', 'tag', 'box',
  ];
  const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
  const ICON_DATA_PATTERN = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

  /* ---------------------------- 尺码 / 尺寸 / 备注 ---------------------------- */
  const MAX_ITEM_SIZE = 24;
  const MAX_ITEM_NOTE = 500;
  const MAX_CARENOTE = 500;
  const MAX_CUTOUT_DATA_CHARS = 2400000;
  const MAX_WEAR_NOTE = 300;
  const MAX_GROUP_NAME = 20;
  const MAX_WEAR_ITEMS = 60;
  const CUTOUT_DATA_PATTERN = /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/;
  const WEAR_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
  const ITEM_CARE_OPTIONS = [
    { key: 'handWash', label: '手洗' },
    { key: 'machineWash', label: '机洗' },
    { key: 'dryClean', label: '干洗' },
    { key: 'noBleach', label: '不可漂白' },
    { key: 'noTumble', label: '不可烘干' },
    { key: 'lowIron', label: '低温熨烫' },
    { key: 'hangDry', label: '悬挂晾干' },
    { key: 'flatDry', label: '平铺晾干' },
    { key: 'noSoak', label: '不可浸泡' },
  ];
  const ITEM_MEASUREMENT_FIELDS = [
    { key: 'topLength', label: '衣长' },
    { key: 'shoulder', label: '肩宽' },
    { key: 'bust', label: '胸围' },
    { key: 'sleeve', label: '袖长' },
    { key: 'waist', label: '腰围' },
    { key: 'hip', label: '臀围' },
    { key: 'pantsLength', label: '裤长' },
    { key: 'skirtLength', label: '裙长' },
    { key: 'shoeLength', label: '鞋长' },
  ];
  const ITEM_FIT_OPTIONS = [
    { key: 'small', label: '偏小' },
    { key: 'regular', label: '合身' },
    { key: 'loose', label: '宽松' },
    { key: 'large', label: '偏大' },
  ];
  const ITEM_SIZE_GROUPS = {
    top: { label: '上衣', fields: ['topLength', 'shoulder', 'bust', 'sleeve'], sizes: ['S', 'M', 'L', 'XL', '均码'] },
    pants: { label: '裤装', fields: ['waist', 'hip', 'pantsLength'], sizes: ['26', '27', '28', '29', '30', '31', '32', '33', '34', '均码'] },
    skirt: { label: '裙装', fields: ['skirtLength', 'waist', 'hip'], sizes: ['S', 'M', 'L', 'XL', '均码'] },
    dress: { label: '连衣裙', fields: ['skirtLength', 'bust', 'waist', 'hip'], sizes: ['S', 'M', 'L', 'XL', '均码'] },
    shoes: { label: '鞋履', fields: ['shoeLength'], sizes: ['35', '36', '37', '38', '39', '40', '41', '42', '43', '44', '均码'] },
    generic: { label: '通用', fields: ITEM_MEASUREMENT_FIELDS.map(field => field.key), sizes: ['S', 'M', 'L', 'XL', '均码'] },
  };
  const ITEM_MEASUREMENT_PATTERN = /^\d{1,3}(?:\.\d{1,2})?$/;

  // 按当前大类/小类名称推断尺码与尺寸组；改名或自定义分类时名称优先，
  // 名称无法判断时再回退到内置分类 ID，保证改名后常用尺码仍可用，未知分类走通用选项。
  function detectItemSizeGroup(category, type, categoryId) {
    const text = [category, type].filter(part => typeof part === 'string' && part).join(' ');
    if (/鞋|靴/.test(text)) return 'shoes';
    if (/连衣|吊带裙|长裙|短裙|衬衫裙|晚礼裙|礼服|婚纱/.test(text)) return 'dress';
    if (/裙/.test(text)) return 'skirt';
    if (/裤|牛仔/.test(text)) return 'pants';
    if (/上装|上衣|外套|内搭|卫衣|毛衣|衬衫|T恤|t恤|针织|开衫|夹克|风衣|大衣|羽绒|西装|背心|吊带|打底|内衣|衫|衣/.test(text)) return 'top';
    const builtin = {
      'cat-1': 'top', 'cat-2': 'pants', 'cat-3': 'top', 'cat-4': 'top',
      'cat-5': 'dress', 'cat-skirt': 'skirt', 'cat-6': 'shoes',
      'cat-7': 'generic', 'cat-8': 'generic',
    };
    return builtin[categoryId] || 'generic';
  }

  // 校验并规范化新增的可选衣物字段。空值不写入结果，旧衣物因此保持原有形状。
  function normalizeItemDetails(value) {
    if (!isPlainObject(value)) return {};
    const result = {};
    if (value.size !== undefined && value.size !== null) {
      if (typeof value.size !== 'string') throw userError('尺码必须是文本。');
      const size = value.size.trim();
      if (size) {
        if (size.length > MAX_ITEM_SIZE) throw userError('尺码不能超过 ' + MAX_ITEM_SIZE + ' 个字。');
        if (/[\u0000-\u001f\u007f]/.test(size)) throw userError('尺码包含不可用字符。');
        result.size = size;
      }
    }
    if (value.note !== undefined && value.note !== null) {
      if (typeof value.note !== 'string') throw userError('备注必须是文本。');
      const note = value.note.replace(/\r\n?/g, '\n');
      if (note.length > MAX_ITEM_NOTE) throw userError('备注不能超过 ' + MAX_ITEM_NOTE + ' 个字。');
      if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(note)) throw userError('备注包含不可用字符。');
      if (note.trim()) result.note = note;
    }
    if (value.measurements !== undefined && value.measurements !== null) {
      if (!isPlainObject(value.measurements)) throw userError('详细尺寸格式不正确。');
      const clean = {};
      for (const field of ITEM_MEASUREMENT_FIELDS) {
        if (!Object.prototype.hasOwnProperty.call(value.measurements, field.key)) continue;
        const raw = value.measurements[field.key];
        if (raw === undefined || raw === null) continue;
        if (typeof raw !== 'string' && typeof raw !== 'number') throw userError('详细尺寸格式不正确。');
        const text = String(raw).trim();
        if (!text) continue;
        if (!ITEM_MEASUREMENT_PATTERN.test(text)) {
          throw userError('详细尺寸「' + field.label + '」请填写数字（单位 cm，最多两位小数）。');
        }
        clean[field.key] = text;
      }
      if (Object.keys(clean).length) result.measurements = clean;
    }
    if (value.fit !== undefined && value.fit !== null && value.fit !== '') {
      if (typeof value.fit !== 'string' || !ITEM_FIT_OPTIONS.some(option => option.key === value.fit)) {
        throw userError('穿着感受无效，请重新选择。');
      }
      result.fit = value.fit;
    }
    if (value.cutout !== undefined && value.cutout !== null) {
      if (typeof value.cutout !== 'string') throw userError('抠图数据格式不正确。');
      const cutout = value.cutout.trim();
      if (cutout) {
        if (cutout.length > MAX_CUTOUT_DATA_CHARS || !CUTOUT_DATA_PATTERN.test(cutout)) {
          throw userError('透明抠图数据无效或过大，请重新生成。');
        }
        result.cutout = cutout;
      }
    }
    if (result.cutout) {
      const trimFields = normalizeCutoutTrimFields(value, '衣物');
      Object.assign(result, trimFields);
    } else if (value.cutoutTrimmed === true) {
      throw userError('衣物缺少原始透明抠图，无法保存裁边数据。');
    }
    if (value.care !== undefined && value.care !== null) {
      if (!Array.isArray(value.care)) throw userError('洗护方式格式不正确。');
      const seen = new Set();
      const care = [];
      for (const rawKey of value.care) {
        if (typeof rawKey !== 'string' || !ITEM_CARE_OPTIONS.some(option => option.key === rawKey)) {
          throw userError('洗护方式选项无效，请重新选择。');
        }
        if (!seen.has(rawKey)) {
          seen.add(rawKey);
          care.push(rawKey);
        }
      }
      if (care.length) result.care = care;
    }
    if (value.careNote !== undefined && value.careNote !== null) {
      if (typeof value.careNote !== 'string') throw userError('洗护备注必须是文本。');
      const careNote = value.careNote.replace(/\r\n?/g, '\n');
      if (careNote.length > MAX_CARENOTE) throw userError('洗护备注不能超过 ' + MAX_CARENOTE + ' 个字。');
      if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(careNote)) throw userError('洗护备注包含不可用字符。');
      if (careNote.trim()) result.careNote = careNote;
    }
    return result;
  }

  function withNormalizedItemDetails(value) {
    if (!isPlainObject(value)) return value;
    const clean = { ...value };
    delete clean.size;
    delete clean.note;
    delete clean.measurements;
    delete clean.fit;
    delete clean.cutout;
    delete clean.cutoutTrim;
    delete clean.cutoutTrimmed;
    delete clean.care;
    delete clean.careNote;
    Object.assign(clean, normalizeItemDetails(value));
    return clean;
  }

  function normalizeCutoutTrimFields(source, label) {
    if (!source || typeof source !== 'object') return {};
    if (source.cutoutTrimmed === undefined || source.cutoutTrimmed === null) return {};
    if (typeof source.cutoutTrimmed !== 'boolean') throw userError(label + '裁边标记格式不正确。');
    if (!source.cutoutTrimmed) return {};
    if (typeof source.cutoutTrim !== 'string') throw userError(label + '裁边数据格式不正确。');
    const trim = source.cutoutTrim.trim();
    if (!trim || trim.length > MAX_CUTOUT_DATA_CHARS || !CUTOUT_DATA_PATTERN.test(trim)) {
      throw userError(label + '裁边透明图无效或过大，请重新裁边。');
    }
    return { cutoutTrim: trim, cutoutTrimmed: true };
  }

  // 1.0.0 内置分类与种类：保留用于旧备份（yixu-1）分类名与图标映射。
  const LEGACY_TYPES = {
    上身: ['T恤', '衬衫', '针织衫', '卫衣', '毛衣', '其他'],
    下身: ['牛仔裤', '休闲裤', '西裤', '短裤', '半身裙', '其他'],
    外套: ['西装', '开衫', '夹克', '风衣', '大衣', '羽绒服', '其他'],
    内搭: ['背心', '吊带', '打底衫', '内衣', '其他'],
    连衣裙: ['吊带裙', '长裙', '短裙', '衬衫裙', '其他'],
    鞋履: ['运动鞋', '休闲鞋', '皮鞋', '靴子', '凉鞋', '其他'],
    包袋: ['手提包', '单肩包', '双肩包', '斜挎包', '其他'],
    配饰: ['帽子', '围巾', '首饰', '腰带', '眼镜', '其他'],
  };

  // 内置两级分类（含 1.3.1 新增的独立大类「半身裙」，位于「连衣裙」之后）。
  const DEFAULT_CATEGORY_DEFS = [
    {
      id: 'cat-1', name: '上身',
      children: [['sub-1-1', 'T恤'], ['sub-1-2', '衬衫'], ['sub-1-3', '针织衫'], ['sub-1-4', '卫衣'], ['sub-1-5', '毛衣'], ['sub-1-6', '其他']],
    },
    {
      id: 'cat-2', name: '下身',
      children: [['sub-2-1', '牛仔裤'], ['sub-2-2', '休闲裤'], ['sub-2-3', '西裤'], ['sub-2-4', '短裤'], ['sub-2-6', '其他']],
    },
    {
      id: 'cat-3', name: '外套',
      children: [['sub-3-1', '西装'], ['sub-3-2', '开衫'], ['sub-3-3', '夹克'], ['sub-3-4', '风衣'], ['sub-3-5', '大衣'], ['sub-3-6', '羽绒服'], ['sub-3-7', '其他']],
    },
    {
      id: 'cat-4', name: '内搭',
      children: [['sub-4-1', '背心'], ['sub-4-2', '吊带'], ['sub-4-3', '打底衫'], ['sub-4-4', '内衣'], ['sub-4-5', '其他']],
    },
    {
      id: 'cat-5', name: '连衣裙',
      children: [['sub-5-1', '吊带裙'], ['sub-5-2', '长裙'], ['sub-5-3', '短裙'], ['sub-5-4', '衬衫裙'], ['sub-5-5', '其他']],
    },
    {
      id: 'cat-skirt', name: '半身裙',
      children: [['sub-skirt-1', '半身裙']],
    },
    {
      id: 'cat-6', name: '鞋履',
      children: [['sub-6-1', '运动鞋'], ['sub-6-2', '休闲鞋'], ['sub-6-3', '皮鞋'], ['sub-6-4', '靴子'], ['sub-6-5', '凉鞋'], ['sub-6-6', '其他']],
    },
    {
      id: 'cat-7', name: '包袋',
      children: [['sub-7-1', '手提包'], ['sub-7-2', '单肩包'], ['sub-7-3', '双肩包'], ['sub-7-4', '斜挎包'], ['sub-7-5', '其他']],
    },
    {
      id: 'cat-8', name: '配饰',
      children: [['sub-8-1', '帽子'], ['sub-8-2', '围巾'], ['sub-8-3', '首饰'], ['sub-8-4', '腰带'], ['sub-8-5', '眼镜'], ['sub-8-6', '其他']],
    },
  ];

  // 自己抛出的中文错误用固定 name 标记，避免被再次包装成笼统提示。
  function userError(message) {
    const error = new Error(message);
    error.name = 'WardrobeError';
    return error;
  }

  function toReadableError(error) {
    if (error && error.name === 'WardrobeError') return error;
    const name = error && error.name;
    if (name === 'QuotaExceededError') {
      return userError('浏览器存储空间不足，保存失败。请释放设备空间或移除不需要的衣物后重试。');
    }
    if (name === 'SecurityError' || name === 'InvalidStateError' || name === 'NotAllowedError') {
      return userError('浏览器禁止了本地存储，请关闭无痕模式、允许本页面保存数据，或用普通窗口重新打开本页面。');
    }
    if (name === 'DataCloneError' || name === 'DataError') {
      return userError('衣物数据不完整或格式不正确，保存失败，请刷新页面后重试。');
    }
    if (name === 'VersionError') {
      return userError('本地衣橱版本不兼容，请关闭其他衣橱页面后刷新重试。');
    }
    if (name === 'NotFoundError') {
      return userError('本地衣橱数据异常，请刷新页面重试。请保留浏览器数据，以免丢失已有衣物。');
    }
    if (name === 'UnknownError') {
      return userError('浏览器无法读写本地衣橱，可能是存储空间不足或限制了本地存储，请清理空间后重试。');
    }
    return userError('无法访问本地衣橱，请允许浏览器保存网站数据，或用普通窗口重新打开本页面。');
  }

  function getIndexedDB() {
    try {
      if (typeof indexedDB !== 'undefined' && indexedDB && typeof indexedDB.open === 'function') {
        return indexedDB;
      }
    } catch {
      // 部分隐私模式下访问 indexedDB 本身就会抛错，按不支持处理。
    }
    return null;
  }

  /* ------------------------------- 分类树工具 ------------------------------- */

  function isPlainObject(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  }

  // 移除已下线的季节字段。只处理名为 season 的属性，不触碰任何用户自定义文字。
  function withoutSeason(item) {
    if (!isPlainObject(item) || !Object.prototype.hasOwnProperty.call(item, 'season')) return item;
    const clean = { ...item };
    delete clean.season;
    return clean;
  }

  function defaultCategories() {
    return DEFAULT_CATEGORY_DEFS.map(def => ({
      id: def.id,
      name: def.name,
      icon: { kind: 'builtin', key: def.name },
      children: def.children.map(([id, name]) => ({
        id,
        name,
        icon: { kind: 'builtin', key: 'tag' },
      })),
    }));
  }

  function normalizeCategoryName(value, label) {
    if (typeof value !== 'string') throw userError(label + '名称必须是文本。');
    const name = value.trim();
    if (!name) throw userError(label + '名称不能为空。');
    if (name.length > MAX_CATEGORY_NAME) {
      throw userError(label + '名称不能超过 ' + MAX_CATEGORY_NAME + ' 个字。');
    }
    if (/[\u0000-\u001f\u007f]/.test(name)) throw userError(label + '名称包含不可用字符。');
    return name;
  }

  function normalizeCategoryIcon(icon) {
    if (icon === undefined || icon === null) return { kind: 'builtin', key: 'tag' };
    if (!isPlainObject(icon)) throw userError('分类图标格式不正确。');
    if (icon.kind === 'builtin') {
      if (typeof icon.key !== 'string' || !BUILTIN_ICON_KEYS.includes(icon.key)) {
        throw userError('内置分类图标无效，请重新选择。');
      }
      return { kind: 'builtin', key: icon.key };
    }
    if (icon.kind === 'photo') {
      const src = icon.src;
      if (typeof src !== 'string' || src.length > MAX_ICON_DATA_CHARS || !ICON_DATA_PATTERN.test(src)) {
        throw userError('分类缩略图数据无效，请重新选择或裁剪图片。');
      }
      return { kind: 'photo', src };
    }
    throw userError('分类图标类型不支持。');
  }

  function normalizeCategories(tree) {
    if (!Array.isArray(tree)) throw userError('分类数据格式不正确。');
    if (!tree.length) throw userError('至少需要保留一个大类。');
    const usedIds = new Set();
    const topNames = new Set();
    const normalized = [];
    for (const rawTop of tree) {
      if (!isPlainObject(rawTop)) throw userError('分类数据格式不正确。');
      if (typeof rawTop.id !== 'string' || !ID_PATTERN.test(rawTop.id)) {
        throw userError('大类编号无效，请刷新页面后重试。');
      }
      if (usedIds.has(rawTop.id)) throw userError('分类编号重复，请刷新页面后重试。');
      usedIds.add(rawTop.id);
      const name = normalizeCategoryName(rawTop.name, '大类');
      if (topNames.has(name)) throw userError('大类名称「' + name + '」重复，请换一个名称。');
      topNames.add(name);
      if (!Array.isArray(rawTop.children) || !rawTop.children.length) {
        throw userError('大类「' + name + '」至少需要保留一个小类。');
      }
      const childNames = new Set();
      const children = [];
      for (const rawChild of rawTop.children) {
        if (!isPlainObject(rawChild)) throw userError('分类数据格式不正确。');
        if (typeof rawChild.id !== 'string' || !ID_PATTERN.test(rawChild.id)) {
          throw userError('小类编号无效，请刷新页面后重试。');
        }
        if (usedIds.has(rawChild.id)) throw userError('分类编号重复，请刷新页面后重试。');
        usedIds.add(rawChild.id);
        const childName = normalizeCategoryName(rawChild.name, '小类');
        if (childNames.has(childName)) {
          throw userError('大类「' + name + '」下已有同名小类「' + childName + '」。');
        }
        childNames.add(childName);
        children.push({
          id: rawChild.id,
          name: childName,
          icon: normalizeCategoryIcon(rawChild.icon),
        });
      }
      normalized.push({
        id: rawTop.id,
        name,
        icon: normalizeCategoryIcon(rawTop.icon),
        children,
      });
    }
    return normalized;
  }

  function cloneCategories(tree) {
    return tree.map(top => ({
      id: top.id,
      name: top.name,
      icon: top.icon.kind === 'photo'
        ? { kind: 'photo', src: top.icon.src }
        : { kind: 'builtin', key: top.icon.key },
      children: top.children.map(child => ({
        id: child.id,
        name: child.name,
        icon: child.icon.kind === 'photo'
          ? { kind: 'photo', src: child.icon.src }
          : { kind: 'builtin', key: child.icon.key },
      })),
    }));
  }

  function nextAvailableId(prefix, usedIds) {
    let index = 1;
    while (usedIds.has(prefix + index)) index += 1;
    const id = prefix + index;
    usedIds.add(id);
    return id;
  }

  function uniqueId(base, usedIds) {
    let id = base;
    let index = 2;
    while (usedIds.has(id)) {
      id = base + '-' + index;
      index += 1;
    }
    usedIds.add(id);
    return id;
  }

  function collectCategoryIds(tree) {
    const used = new Set();
    for (const top of tree) {
      used.add(top.id);
      for (const child of top.children) used.add(child.id);
    }
    return used;
  }

  function copyCategoryIcon(icon) {
    return icon.kind === 'photo'
      ? { kind: 'photo', src: icon.src }
      : { kind: 'builtin', key: icon.key };
  }

  // 仅按精确分类关系「下身 → 半身裙」迁移，不依据衣物名称猜测。
  function migrateHalfSkirtItem(item) {
    if (!isPlainObject(item) || item.category !== '下身' || item.type !== '半身裙') return item;
    return { ...item, category: '半身裙' };
  }

  function migrateHalfSkirtTree(tree, hasItemsToMigrate) {
    const next = cloneCategories(tree);
    let changed = false;
    const usedIds = collectCategoryIds(next);
    const oldTop = next.find(top => top.name === '下身') || null;
    const oldChildIndex = oldTop ? oldTop.children.findIndex(child => child.name === '半身裙') : -1;
    const oldChild = oldTop && oldChildIndex >= 0 ? oldTop.children[oldChildIndex] : null;
    let destTop = next.find(top => top.name === '半身裙') || null;
    const oldRelation = Boolean(oldTop && oldChild);

    function removeOldChild() {
      if (!oldTop || !oldChild || oldTop.children.length <= 1) return;
      oldTop.children.splice(oldChildIndex, 1);
      changed = true;
    }

    function makeChildFromOldOrNew() {
      if (oldChild) {
        return { id: oldChild.id, name: '半身裙', icon: copyCategoryIcon(oldChild.icon) };
      }
      return { id: uniqueId('sub-skirt-1', usedIds), name: '半身裙', icon: { kind: 'builtin', key: 'tag' } };
    }

    if (!destTop) {
      const newTop = {
        id: uniqueId('cat-skirt', usedIds),
        name: '半身裙',
        icon: { kind: 'builtin', key: '半身裙' },
        children: [makeChildFromOldOrNew()],
      };
      const dressIndex = next.findIndex(top => top.name === '连衣裙');
      if (dressIndex >= 0) next.splice(dressIndex + 1, 0, newTop);
      else next.push(newTop);
      destTop = newTop;
      changed = true;
      if (oldRelation && oldTop.children.length > 1) {
        oldTop.children.splice(oldChildIndex, 1);
      } else if (oldRelation) {
        // 自定义树里「下身」只剩「半身裙」一个子类时，保留大类合法性，避免出现空大类。
        oldTop.children = [{ id: uniqueId('sub-fallback-1', usedIds), name: '其他', icon: { kind: 'builtin', key: 'tag' } }];
      }
    } else {
      if (oldRelation || hasItemsToMigrate) {
        if (!destTop.children.some(child => child.name === '半身裙')) {
          destTop.children.push(makeChildFromOldOrNew());
          changed = true;
        }
        if (oldRelation) {
          if (oldTop.children.length > 1) {
            oldTop.children.splice(oldChildIndex, 1);
            changed = true;
          } else {
            oldTop.children = [{ id: uniqueId('sub-fallback-1', usedIds), name: '其他', icon: { kind: 'builtin', key: 'tag' } }];
            changed = true;
          }
        }
      }
    }
    return { categories: next, changed };
  }

  // 备份导入前调用：兼容旧备份里的「下身 → 半身裙」，改归「半身裙 → 半身裙」。
  function migrateHalfSkirtBackup(categories, rows) {
    const inputRows = Array.isArray(rows) ? rows : [];
    let migratedRows = inputRows;
    let anyRowChanged = false;
    for (let index = 0; index < inputRows.length; index += 1) {
      const row = migrateHalfSkirtItem(inputRows[index]);
      if (row !== inputRows[index]) {
        if (!anyRowChanged) {
          migratedRows = inputRows.slice();
          anyRowChanged = true;
        }
        migratedRows[index] = row;
      }
    }
    let migratedCategories = categories;
    if (Array.isArray(categories)) {
      const normalized = normalizeCategories(categories);
      migratedCategories = migrateHalfSkirtTree(normalized, anyRowChanged).categories;
    }
    return { categories: migratedCategories, rows: migratedRows };
  }

  // 按名称合并：保留 current 中已有分类及其图标/顺序，只追加 incoming 中缺少的大类和小类。
  function mergeTrees(current, incoming) {
    const base = cloneCategories(current);
    const usedIds = new Set();
    for (const top of base) {
      usedIds.add(top.id);
      for (const child of top.children) usedIds.add(child.id);
    }
    const topByName = new Map(base.map(top => [top.name, top]));
    let added = 0;
    for (const sourceTop of incoming) {
      let targetTop = topByName.get(sourceTop.name);
      if (!targetTop) {
        targetTop = {
          id: nextAvailableId('cat-new-', usedIds),
          name: sourceTop.name,
          icon: normalizeCategoryIcon(sourceTop.icon),
          children: [],
        };
        base.push(targetTop);
        topByName.set(targetTop.name, targetTop);
        added += 1;
      }
      const childNames = new Set(targetTop.children.map(child => child.name));
      for (const sourceChild of sourceTop.children) {
        if (childNames.has(sourceChild.name)) continue;
        targetTop.children.push({
          id: nextAvailableId('sub-new-', usedIds),
          name: sourceChild.name,
          icon: normalizeCategoryIcon(sourceChild.icon),
        });
        childNames.add(sourceChild.name);
        added += 1;
      }
    }
    return { tree: base, added };
  }

  function mergeCategoryTrees(current, incoming) {
    const base = normalizeCategories(current);
    const source = normalizeCategories(incoming);
    return mergeTrees(base, source);
  }

  // 1.0.0 旧备份导入时，把分类名映射回当前分类树（缺少的分类由调用方决定是否创建）。
  function legacyCategoryTreeForNames(pairs) {
    const legacyIcons = new Set([...Object.keys(LEGACY_TYPES), '半身裙']);
    const byName = new Map();
    for (const [category, type] of pairs) {
      if (!byName.has(category)) byName.set(category, new Set());
      if (type) byName.get(category).add(type);
    }
    const result = [];
    let index = 0;
    for (const [name, childSet] of byName) {
      index += 1;
      const children = [...childSet];
      if (!children.length) continue;
      result.push({
        id: 'legacy-top-' + index,
        name,
        icon: { kind: 'builtin', key: legacyIcons.has(name) ? name : 'tag' },
        children: children.map((childName, childIndex) => ({
          id: 'legacy-sub-' + index + '-' + (childIndex + 1),
          name: childName,
          icon: { kind: 'builtin', key: 'tag' },
        })),
      });
    }
    return result;
  }

  function legacyCategoriesFromItems(items) {
    const pairs = [];
    for (const item of items) {
      if (!item || typeof item.category !== 'string' || !item.category) continue;
      pairs.push([item.category, typeof item.type === 'string' ? item.type : '']);
    }
    return legacyCategoryTreeForNames(pairs);
  }

  /* --------------------------------- 数据库 --------------------------------- */

  function seedSamples(transaction) {
    const samples = Array.isArray(window.wardrobeSamples) ? window.wardrobeSamples : [];
    if (!samples.length) return;
    const store = transaction.objectStore(STORE_ITEMS);
    const seen = new Set();
    for (const sample of samples) {
      if (!sample || typeof sample !== 'object') continue;
      if (typeof sample.id !== 'string' || !sample.id || seen.has(sample.id)) continue;
      seen.add(sample.id);
      try {
        // 原样写入，不校验 photo（示例图是 'sample:0' 这类引用）。
        store.add(sample);
      } catch {
        // 单条示例无法克隆等异常时跳过，避免整库创建失败。
      }
    }
  }

  function openDatabase() {
    return new Promise((resolve, reject) => {
      const factory = getIndexedDB();
      if (!factory) {
        reject(userError('当前浏览器不支持本地存储，无法保存衣物。请更换 Chrome、Edge、Firefox 或 Safari 等现代浏览器后重试。'));
        return;
      }
      let request;
      try {
        request = factory.open(DB_NAME, DB_VERSION);
      } catch (error) {
        reject(error);
        return;
      }
      request.onupgradeneeded = event => {
        const db = request.result;
        const transaction = request.transaction;
        if (!db.objectStoreNames.contains(STORE_ITEMS)) {
          db.createObjectStore(STORE_ITEMS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_META)) {
          const meta = db.createObjectStore(STORE_META, { keyPath: 'key' });
          meta.put({ key: META_CATEGORIES, value: defaultCategories() });
        }
        if (!db.objectStoreNames.contains(STORE_OUTFITS)) {
          db.createObjectStore(STORE_OUTFITS, { keyPath: 'id' });
        }
        // 只在首次建库（oldVersion 为 0）时写示例；v1→v2 升级不补示例，只保留已有衣物。
        if (!event || !event.oldVersion) seedSamples(transaction);
      };
      request.onsuccess = () => {
        const db = request.result;
        // 其他页面要升级或删除数据库时主动让出连接，避免阻塞。
        db.onversionchange = () => db.close();
        resolve(db);
      };
      request.onerror = () => reject(request.error || userError('无法打开本地衣橱。'));
    });
  }

  let migrationPromise = null;

  function runCategoryMigration() {
    return openDatabase().then(db => new Promise((resolve, reject) => {
      let finished = false;
      const finish = error => {
        if (finished) return;
        finished = true;
        try { db.close(); } catch { /* 忽略关闭异常 */ }
        if (error) reject(error);
        else resolve();
      };
      let transaction;
      try {
        transaction = db.transaction([STORE_META, STORE_ITEMS], 'readwrite');
      } catch (error) {
        finish(error);
        return;
      }
      transaction.oncomplete = () => finish();
      transaction.onabort = () => finish(transaction.error || userError('本地衣橱升级未完成，请重试。'));
      transaction.onerror = () => {};
      const metaStore = transaction.objectStore(STORE_META);
      const itemsStore = transaction.objectStore(STORE_ITEMS);
      const fail = error => {
        try { transaction.abort(); } catch { /* 事务可能已结束 */ }
      };
      const markerRequest = metaStore.get(META_MIGRATION_HALF_SKIRT);
      markerRequest.onerror = () => fail(markerRequest.error);
      markerRequest.onsuccess = () => {
        const marker = markerRequest.result;
        if (marker && marker.value) return;
        const categoriesRequest = metaStore.get(META_CATEGORIES);
        const itemsRequest = itemsStore.getAll();
        let pending = 2;
        let rawCategories;
        let rawItems;
        categoriesRequest.onerror = () => fail(categoriesRequest.error);
        itemsRequest.onerror = () => fail(itemsRequest.error);
        const finishReads = () => {
          pending -= 1;
          if (pending > 0) return;
          try {
            let tree;
            let treeValid = true;
            try {
              tree = normalizeCategories(rawCategories && rawCategories.value);
            } catch {
              tree = defaultCategories();
              treeValid = false;
            }
            const items = Array.isArray(rawItems) ? rawItems : [];
            const migratedItems = items.map(migrateHalfSkirtItem);
            const itemsChanged = migratedItems.some((item, index) => item !== items[index]);
            const migratedTree = migrateHalfSkirtTree(tree, itemsChanged);
            if (!treeValid || migratedTree.changed) {
              metaStore.put({ key: META_CATEGORIES, value: migratedTree.categories });
            }
            if (itemsChanged) {
              for (let index = 0; index < migratedItems.length; index += 1) {
                if (migratedItems[index] !== items[index]) itemsStore.put(migratedItems[index]);
              }
            }
            metaStore.put({ key: META_MIGRATION_HALF_SKIRT, value: 1 });
          } catch (error) {
            fail(error);
          }
        };
        categoriesRequest.onsuccess = () => {
          rawCategories = categoriesRequest.result;
          finishReads();
        };
        itemsRequest.onsuccess = () => {
          rawItems = itemsRequest.result;
          finishReads();
        };
      };
    }));
  }

  function ensureMigrated() {
    if (!migrationPromise) {
      migrationPromise = runCategoryMigration().catch(error => {
        migrationPromise = null;
        throw error;
      });
    }
    return migrationPromise;
  }

  /*
   * 事务执行器：body(tx, done, fail) 内用回调式 IDB 请求；
   * 所有写入请求提交后（transaction.oncomplete）才 resolve done() 传入的结果。
   * 任何校验错误调用 fail() 会中止事务并回滚。
   */
  async function transact(storeNames, mode, body) {
    let db;
    try {
      await ensureMigrated();
      db = await openDatabase();
      return await new Promise((resolve, reject) => {
        let transaction;
        try {
          transaction = db.transaction(storeNames, mode);
        } catch (error) {
          reject(error);
          return;
        }
        let settled = false;
        let result;
        const fail = error => {
          if (settled) return;
          settled = true;
          try {
            transaction.abort();
          } catch {
            // 事务可能已结束。
          }
          reject(error);
        };
        transaction.oncomplete = () => {
          if (settled) return;
          settled = true;
          resolve(result);
        };
        transaction.onabort = () => {
          if (settled) return;
          settled = true;
          reject(transaction.error || userError('本地衣橱操作未能完成，请重试。'));
        };
        const done = value => {
          result = value;
        };
        try {
          body(transaction, done, fail);
        } catch (error) {
          fail(error);
        }
      });
    } catch (error) {
      throw toReadableError(error);
    } finally {
      if (db) {
        try {
          db.close();
        } catch {
          // 忽略关闭异常。
        }
      }
    }
  }

  /* ---------------------------------- 衣物 ---------------------------------- */

  async function list() {
    return transact([STORE_ITEMS], 'readonly', (tx, done, fail) => {
      const request = tx.objectStore(STORE_ITEMS).getAll();
      request.onsuccess = () => done(
        Array.isArray(request.result) ? request.result.map(withoutSeason) : []
      );
      request.onerror = () => fail(request.error || userError('读取衣物失败，请重试。'));
    });
  }

  async function save(item) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw userError('保存失败：衣物数据格式不正确。');
    }
    if (typeof item.id !== 'string' || !item.id.trim()) {
      throw userError('保存失败：衣物缺少有效的编号。');
    }
    const clean = withNormalizedItemDetails(withoutSeason(item));
    await transact([STORE_ITEMS], 'readwrite', (tx, done) => {
      tx.objectStore(STORE_ITEMS).put(clean);
      done(undefined);
    });
  }

  async function remove(id) {
    if (typeof id !== 'string' || !id.trim()) {
      throw userError('删除失败：衣物编号无效。');
    }
    await transact([STORE_ITEMS], 'readwrite', (tx, done) => {
      tx.objectStore(STORE_ITEMS).delete(id);
      done(undefined);
    });
  }

  async function removeMany(ids) {
    if (!Array.isArray(ids)) throw userError('删除失败：衣物编号列表无效。');
    const validIds = [...new Set(ids.filter(id => typeof id === 'string' && id.trim()))];
    if (!validIds.length) return;
    await transact([STORE_ITEMS], 'readwrite', (tx, done) => {
      const store = tx.objectStore(STORE_ITEMS);
      for (const id of validIds) store.delete(id);
      done(undefined);
    });
  }

  /* --------------------------------- 分类树 --------------------------------- */

  async function categories() {
    return transact([STORE_META], 'readwrite', (tx, done, fail) => {
      const store = tx.objectStore(STORE_META);
      const request = store.get(META_CATEGORIES);
      request.onerror = () => fail(request.error || userError('读取分类失败，请重试。'));
      request.onsuccess = () => {
        let tree;
        try {
          tree = normalizeCategories(request.result && request.result.value);
          done(tree);
        } catch {
          // 记录缺失或损坏时重新初始化内置分类（不影响已有衣物）。
          tree = defaultCategories();
          store.put({ key: META_CATEGORIES, value: tree });
          done(tree);
        }
      };
    });
  }

  async function saveCategories(tree) {
    const next = normalizeCategories(tree);
    return transact([STORE_META, STORE_ITEMS], 'readwrite', (tx, done, fail) => {
      const metaStore = tx.objectStore(STORE_META);
      const itemsStore = tx.objectStore(STORE_ITEMS);
      const metaRequest = metaStore.get(META_CATEGORIES);
      metaRequest.onerror = () => fail(metaRequest.error || userError('读取分类失败，请重试。'));
      metaRequest.onsuccess = () => {
        let oldTree;
        try {
          oldTree = normalizeCategories(metaRequest.result && metaRequest.result.value);
        } catch {
          oldTree = defaultCategories();
        }
        const itemsRequest = itemsStore.getAll();
        itemsRequest.onerror = () => fail(itemsRequest.error || userError('读取衣物失败，请重试。'));
        itemsRequest.onsuccess = () => {
          const items = Array.isArray(itemsRequest.result) ? itemsRequest.result : [];
          try {
            const nextTopById = new Map(next.map(top => [top.id, top]));
            const nextSubById = new Map();
            for (const top of next) {
              for (const child of top.children) {
                nextSubById.set(child.id, { parentId: top.id, name: child.name });
              }
            }
            const oldTopIds = new Set();
            const oldSubById = new Map();
            for (const oldTop of oldTree) {
              oldTopIds.add(oldTop.id);
              for (const oldChild of oldTop.children) {
                oldSubById.set(oldChild.id, {
                  parentId: oldTop.id,
                  name: oldChild.name,
                  parentName: oldTop.name,
                });
              }
            }
            // 不允许跨级或把小类移到其他大类（避免衣物关联出现歧义）。
            for (const id of oldTopIds) {
              if (!nextTopById.has(id) && nextSubById.has(id)) {
                throw userError('暂不支持把大类改为小类，请新增分类后移动衣物。');
              }
            }
            for (const id of oldSubById.keys()) {
              if (!nextSubById.has(id) && nextTopById.has(id)) {
                throw userError('暂不支持把小类改为大类，请新增分类后移动衣物。');
              }
            }
            for (const oldTop of oldTree) {
              const stillTop = nextTopById.get(oldTop.id);
              for (const oldChild of oldTop.children) {
                const nextSub = nextSubById.get(oldChild.id);
                if (nextSub && nextSub.parentId !== oldTop.id) {
                  throw userError('暂不支持把小类「' + oldChild.name + '」移动到其他大类，请新建小类后移动衣物。');
                }
                if (nextSub) continue;
                // 整个大类被删除时，由下面的大类检查统一防误删，这里不重复报错。
                if (!stillTop) continue;
                const count = items.filter(item =>
                  item.category === oldTop.name && item.type === oldChild.name).length;
                if (count > 0) {
                  throw userError('「' + oldTop.name + ' / ' + oldChild.name + '」下还有 ' + count +
                    ' 件衣物，请先把衣物移到其他小类后再删除。');
                }
              }
              if (!stillTop) {
                const count = items.filter(item => item.category === oldTop.name).length;
                if (count > 0) {
                  throw userError('大类「' + oldTop.name + '」下还有 ' + count +
                    ' 件衣物，请先把衣物移到其他分类后再删除。');
                }
              }
            }

            // 改名映射：在同一事务中同步衣物的大类/小类名称，衣物编号保持不变。
            const topRename = new Map();
            const subRename = new Map();
            for (const oldTop of oldTree) {
              const nextTop = nextTopById.get(oldTop.id);
              if (!nextTop) continue;
              if (nextTop.name !== oldTop.name) topRename.set(oldTop.name, nextTop.name);
              const nextChildrenById = new Map(nextTop.children.map(child => [child.id, child]));
              for (const oldChild of oldTop.children) {
                const nextChild = nextChildrenById.get(oldChild.id);
                if (nextChild && nextChild.name !== oldChild.name) {
                  subRename.set(oldTop.name + '\u0001' + oldChild.name, nextChild.name);
                }
              }
            }
            if (topRename.size || subRename.size) {
              for (const item of items) {
                const oldCategory = item.category;
                const oldType = item.type;
                const newCategory = topRename.has(oldCategory) ? topRename.get(oldCategory) : oldCategory;
                const newType = subRename.has(oldCategory + '\u0001' + oldType)
                  ? subRename.get(oldCategory + '\u0001' + oldType)
                  : oldType;
                if (newCategory !== oldCategory || newType !== oldType) {
                  itemsStore.put({ ...item, category: newCategory, type: newType });
                }
              }
            }
            metaStore.put({ key: META_CATEGORIES, value: next });
            done(next);
          } catch (error) {
            fail(error);
          }
        };
      };
    });
  }

  /* ------------------------------- 备份导入合并 ------------------------------ */

  /* ---------------------------------- 搭配 ---------------------------------- */

  function normalizeOutfitLayout(rawItem) {
    const x = Number(rawItem.x);
    const y = Number(rawItem.y);
    const scale = Number(rawItem.scale);
    const rotation = Number(rawItem.rotation);
    if (![x, y, scale, rotation].every(Number.isFinite)) {
      throw userError('搭配布局数据格式不正确。');
    }
    let normalizedRotation = ((rotation % 360) + 360) % 360;
    if (normalizedRotation > 180) normalizedRotation -= 360;
    let opacity = 100;
    if (rawItem.opacity !== undefined && rawItem.opacity !== null) {
      opacity = Number(rawItem.opacity);
      if (!Number.isFinite(opacity)) throw userError('搭配单品透明度格式不正确。');
      opacity = Math.max(0, Math.min(100, opacity));
    }
    let locked = false;
    if (rawItem.locked !== undefined && rawItem.locked !== null) {
      if (typeof rawItem.locked !== 'boolean') throw userError('搭配单品锁定状态格式不正确。');
      locked = rawItem.locked;
    }
    return {
      x: Math.max(0, Math.min(100, x)),
      y: Math.max(0, Math.min(100, y)),
      scale: Math.max(0.2, Math.min(4, scale)),
      rotation: normalizedRotation,
      opacity,
      locked,
    };
  }

  function normalizeOutfit(raw) {
    if (!isPlainObject(raw)) throw userError('搭配数据格式不正确。');
    if (typeof raw.id !== 'string' || !ID_PATTERN.test(raw.id)) {
      throw userError('搭配编号无效，请刷新页面后重试。');
    }
    if (typeof raw.name !== 'string') throw userError('搭配名称必须是文本。');
    const name = raw.name.trim();
    if (!name) throw userError('搭配名称不能为空。');
    if (name.length > MAX_OUTFIT_NAME) {
      throw userError('搭配名称不能超过 ' + MAX_OUTFIT_NAME + ' 个字。');
    }
    if (/[\u0000-\u001f\u007f]/.test(name)) throw userError('搭配名称包含不可用字符。');
    if (!Array.isArray(raw.items)) throw userError('搭配单品数据格式不正确。');
    const seen = new Set();
    const items = [];
    for (const rawItem of raw.items) {
      if (!isPlainObject(rawItem)) throw userError('搭配单品数据格式不正确。');
      const hasItemId = rawItem.itemId !== undefined && rawItem.itemId !== null;
      if (hasItemId) {
        if (typeof rawItem.itemId !== 'string' || !rawItem.itemId.trim()) {
          throw userError('搭配单品缺少有效的衣物编号。');
        }
        if (seen.has('item:' + rawItem.itemId)) continue;
        seen.add('item:' + rawItem.itemId);
        const piece = {
          itemId: rawItem.itemId,
          ...normalizeOutfitLayout(rawItem),
        };
        if (rawItem.cutout !== undefined && rawItem.cutout !== null) {
          if (typeof rawItem.cutout !== 'string') throw userError('搭配抠图数据格式不正确。');
          const cutout = rawItem.cutout.trim();
          if (cutout) {
            if (cutout.length > MAX_CUTOUT_DATA_CHARS || !CUTOUT_DATA_PATTERN.test(cutout)) {
              throw userError('搭配透明抠图数据无效或过大，请重新生成。');
            }
            piece.cutout = cutout;
          }
        }
        const trimFields = normalizeCutoutTrimFields(rawItem, '搭配抠图');
        if (trimFields.cutoutTrimmed) {
          if (!piece.cutout) throw userError('搭配抠图缺少原始透明抠图，无法保存裁边数据。');
          Object.assign(piece, trimFields);
        }
        items.push(piece);
      } else {
        if (typeof rawItem.imageId !== 'string' || !ID_PATTERN.test(rawItem.imageId)) {
          throw userError('搭配图片图层缺少有效编号。');
        }
        if (seen.has('image:' + rawItem.imageId)) continue;
        seen.add('image:' + rawItem.imageId);
        if (typeof rawItem.image !== 'string') throw userError('搭配图片图层数据格式不正确。');
        const image = rawItem.image.trim();
        if (!image || image.length > MAX_OUTFIT_IMAGE_CHARS || !ICON_DATA_PATTERN.test(image)) {
          throw userError('搭配图片图层数据无效或过大，请重新选择。');
        }
        const piece = {
          imageId: rawItem.imageId,
          image,
          ...normalizeOutfitLayout(rawItem),
        };
        if (rawItem.photo !== undefined && rawItem.photo !== null && rawItem.photo !== '') {
          if (typeof rawItem.photo !== 'string') throw userError('搭配图片原图数据格式不正确。');
          const photo = rawItem.photo.trim();
          if (photo) {
            if (photo.length > MAX_OUTFIT_IMAGE_CHARS || !ICON_DATA_PATTERN.test(photo)) {
              throw userError('搭配图片原图数据无效或过大，请重新选择。');
            }
            piece.photo = photo;
          }
        }
        if (rawItem.name !== undefined && rawItem.name !== null && rawItem.name !== '') {
          if (typeof rawItem.name !== 'string') throw userError('搭配图片名称格式不正确。');
          const pieceName = rawItem.name.trim();
          if (pieceName) {
            if (pieceName.length > MAX_OUTFIT_IMAGE_NAME || /[\u0000-\u001f\u007f]/.test(pieceName)) {
              throw userError('搭配图片名称不能超过 ' + MAX_OUTFIT_IMAGE_NAME + ' 个字。');
            }
            piece.name = pieceName;
          }
        }
        const imageTrimFields = normalizeCutoutTrimFields(rawItem, '搭配图片');
        if (imageTrimFields.cutoutTrimmed) Object.assign(piece, imageTrimFields);
        items.push(piece);
      }
      if (items.length > MAX_OUTFIT_ITEMS) {
        throw userError('一套搭配最多放入 ' + MAX_OUTFIT_ITEMS + ' 件衣物。');
      }
    }
    let cover = { kind: 'layout' };
    if (raw.cover !== undefined && raw.cover !== null) {
      if (!isPlainObject(raw.cover)) throw userError('搭配封面数据格式不正确。');
      if (raw.cover.kind === 'photo') {
        const src = raw.cover.src;
        if (typeof src !== 'string' || src.length > MAX_COVER_DATA_CHARS || !ICON_DATA_PATTERN.test(src)) {
          throw userError('搭配封面图片数据无效，请重新选择。');
        }
        cover = { kind: 'photo', src };
      } else if (raw.cover.kind !== 'layout') {
        throw userError('搭配封面类型不支持。');
      }
    }
    const now = Date.now();
    const createdAt = Number.isSafeInteger(raw.createdAt) ? raw.createdAt : now;
    const updatedAt = Number.isSafeInteger(raw.updatedAt) ? raw.updatedAt : createdAt;
    const result = { id: raw.id, name, items, cover, createdAt, updatedAt };
    if (raw.note !== undefined && raw.note !== null) {
      if (typeof raw.note !== 'string') throw userError('搭配备注必须是文本。');
      if (raw.note.length > MAX_OUTFIT_NOTE) throw userError('搭配备注不能超过 ' + MAX_OUTFIT_NOTE + ' 个字。');
      if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(raw.note)) throw userError('搭配备注包含不可用字符。');
      const outfitNote = raw.note.trim();
      if (outfitNote) result.note = outfitNote;
    }
    if (raw.groupIds !== undefined && raw.groupIds !== null) {
      if (!Array.isArray(raw.groupIds)) throw userError('搭配分组数据格式不正确。');
      const groups = [];
      const seenGroups = new Set();
      for (const gid of raw.groupIds) {
        if (typeof gid !== 'string' || !ID_PATTERN.test(gid)) throw userError('搭配分组编号无效。');
        if (!seenGroups.has(gid)) {
          seenGroups.add(gid);
          groups.push(gid);
        }
      }
      if (groups.length > 30) throw userError('一套搭配最多属于 30 个分组。');
      if (groups.length) result.groupIds = groups;
    }
    return result;
  }

  async function listOutfits() {
    return transact([STORE_OUTFITS], 'readonly', (tx, done, fail) => {
      const request = tx.objectStore(STORE_OUTFITS).getAll();
      request.onsuccess = () => {
        try {
          const rows = Array.isArray(request.result) ? request.result : [];
          done(rows.map(raw => {
            try {
              return normalizeOutfit(raw);
            } catch {
              // 损坏的旧记录保持原样，避免整页搭配无法读取。
              return raw;
            }
          }));
        } catch (error) {
          fail(error);
        }
      };
      request.onerror = () => fail(request.error || userError('读取搭配失败，请重试。'));
    });
  }

  async function saveOutfit(outfit) {
    const normalized = normalizeOutfit(outfit);
    await transact([STORE_OUTFITS], 'readwrite', (tx, done) => {
      tx.objectStore(STORE_OUTFITS).put(normalized);
      done(undefined);
    });
    return normalized;
  }

  async function removeOutfit(id) {
    if (typeof id !== 'string' || !id.trim()) {
      throw userError('删除搭配失败：搭配编号无效。');
    }
    await transact([STORE_OUTFITS], 'readwrite', (tx, done) => {
      tx.objectStore(STORE_OUTFITS).delete(id);
      done(undefined);
    });
  }

  /* ------------------------------ 搭配分组 / 穿搭日历 ------------------------------ */

  function normalizeOutfitGroup(raw) {
    if (!isPlainObject(raw)) throw userError('搭配分组数据格式不正确。');
    if (typeof raw.id !== 'string' || !ID_PATTERN.test(raw.id)) throw userError('搭配分组编号无效。');
    if (typeof raw.name !== 'string') throw userError('搭配分组名称必须是文本。');
    const name = raw.name.trim();
    if (!name) throw userError('搭配分组名称不能为空。');
    if (name.length > MAX_GROUP_NAME) throw userError('搭配分组名称不能超过 ' + MAX_GROUP_NAME + ' 个字。');
    if (/[\u0000-\u001f\u007f]/.test(name)) throw userError('搭配分组名称包含不可用字符。');
    return { id: raw.id, name };
  }

  function normalizeOutfitGroups(value) {
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value)) throw userError('搭配分组数据格式不正确。');
    if (value.length > 50) throw userError('搭配分组最多 50 个。');
    const seenIds = new Set();
    const seenNames = new Set();
    const groups = [];
    for (const raw of value) {
      const group = normalizeOutfitGroup(raw);
      if (seenIds.has(group.id)) continue;
      const key = group.name.toLowerCase();
      if (seenNames.has(key)) throw userError('搭配分组名称不能重复。');
      seenIds.add(group.id);
      seenNames.add(key);
      groups.push(group);
    }
    return groups;
  }

  async function listOutfitGroups() {
    return transact([STORE_META], 'readonly', (tx, done, fail) => {
      const request = tx.objectStore(STORE_META).get(META_OUTFIT_GROUPS);
      request.onsuccess = () => {
        try {
          done(normalizeOutfitGroups(request.result && request.result.value));
        } catch {
          done([]);
        }
      };
      request.onerror = () => fail(request.error || userError('读取搭配分组失败，请重试。'));
    });
  }

  async function saveOutfitGroups(groups) {
    const normalized = normalizeOutfitGroups(groups);
    await transact([STORE_META], 'readwrite', (tx, done) => {
      tx.objectStore(STORE_META).put({ key: META_OUTFIT_GROUPS, value: normalized });
      done(undefined);
    });
    return normalized;
  }

  async function removeOutfitGroup(groupId) {
    if (typeof groupId !== 'string' || !ID_PATTERN.test(groupId)) {
      throw userError('删除搭配分组失败：分组编号无效。');
    }
    return transact([STORE_META, STORE_OUTFITS], 'readwrite', (tx, done, fail) => {
      const metaStore = tx.objectStore(STORE_META);
      const outfitsStore = tx.objectStore(STORE_OUTFITS);
      const groupsRequest = metaStore.get(META_OUTFIT_GROUPS);
      const outfitsRequest = outfitsStore.getAll();
      let pending = 2;
      let rawGroups;
      let rawOutfits;
      const finish = () => {
        pending -= 1;
        if (pending > 0) return;
        try {
          const current = normalizeOutfitGroups(rawGroups && rawGroups.value);
          const groups = current.filter(group => group.id !== groupId);
          metaStore.put({ key: META_OUTFIT_GROUPS, value: groups });
          const outfits = Array.isArray(rawOutfits) ? rawOutfits : [];
          for (const outfit of outfits) {
            if (!Array.isArray(outfit.groupIds) || !outfit.groupIds.includes(groupId)) continue;
            const next = { ...outfit, groupIds: outfit.groupIds.filter(id => id !== groupId) };
            if (!next.groupIds.length) delete next.groupIds;
            outfitsStore.put(next);
          }
          done({ groups });
        } catch (error) {
          fail(error);
        }
      };
      groupsRequest.onerror = () => fail(groupsRequest.error);
      outfitsRequest.onerror = () => fail(outfitsRequest.error);
      groupsRequest.onsuccess = () => { rawGroups = groupsRequest.result; finish(); };
      outfitsRequest.onsuccess = () => { rawOutfits = outfitsRequest.result; finish(); };
    });
  }

  function isValidLocalDate(value) {
    if (typeof value !== 'string') return false;
    const match = WEAR_DATE_PATTERN.exec(value);
    if (!match) return false;
    const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
    if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) return false;
    const date = new Date(year, month - 1, day);
    return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
  }

  function normalizeWear(raw) {
    if (!isPlainObject(raw)) throw userError('穿搭记录数据格式不正确。');
    if (typeof raw.id !== 'string' || !ID_PATTERN.test(raw.id)) throw userError('穿搭记录编号无效。');
    if (!isValidLocalDate(raw.date)) throw userError('穿搭日期无效，请使用本地日期。');
    const kind = raw.kind === 'outfit' ? 'outfit' : raw.kind === 'item' ? 'item' : null;
    if (!kind) throw userError('穿搭记录类型无效。');
    if (!Array.isArray(raw.items)) throw userError('穿搭记录至少需要一件衣物。');
    if (raw.items.length > MAX_WEAR_ITEMS) throw userError('单次穿搭记录最多 ' + MAX_WEAR_ITEMS + ' 件衣物。');
    if (kind === 'item' && raw.items.length !== 1) throw userError('单件记录只能包含一件衣物。');
    const seen = new Set();
    const items = [];
    for (const entry of raw.items) {
      if (!isPlainObject(entry)) throw userError('穿搭记录衣物数据格式不正确。');
      if (typeof entry.itemId !== 'string' || !entry.itemId.trim() || entry.itemId.length > 80) {
        throw userError('穿搭记录缺少有效的衣物编号。');
      }
      const name = typeof entry.name === 'string' ? entry.name.trim() : '';
      if (!name || name.length > 40 || /[\u0000-\u001f\u007f]/.test(name)) {
        throw userError('穿搭记录衣物名称无效。');
      }
      if (seen.has(entry.itemId)) continue;
      seen.add(entry.itemId);
      items.push({ itemId: entry.itemId, name });
    }
    const result = { id: raw.id, date: raw.date, kind, items };
    if (kind === 'outfit') {
      if (typeof raw.outfitId === 'string' && raw.outfitId.trim()) {
        if (raw.outfitId.length > 80 || /[\u0000-\u001f\u007f]/.test(raw.outfitId)) throw userError('搭配编号无效。');
        result.outfitId = raw.outfitId.trim();
      }
      if (typeof raw.outfitName === 'string' && raw.outfitName.trim()) {
        const outfitName = raw.outfitName.trim();
        if (outfitName.length > 30 || /[\u0000-\u001f\u007f]/.test(outfitName)) throw userError('搭配名称无效。');
        result.outfitName = outfitName;
      }
    }
    if (!items.length && !(kind === 'outfit' && raw.items.length === 0 && (result.outfitId || result.outfitName))) {
      throw userError('穿搭记录至少需要一件衣物。');
    }
    if (raw.note !== undefined && raw.note !== null) {
      if (typeof raw.note !== 'string') throw userError('穿搭备注必须是文本。');
      const note = raw.note.replace(/\r\n?/g, '\n');
      if (note.length > MAX_WEAR_NOTE) throw userError('穿搭备注不能超过 ' + MAX_WEAR_NOTE + ' 个字。');
      if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(note)) throw userError('穿搭备注包含不可用字符。');
      if (note.trim()) result.note = note;
    }
    const now = Date.now();
    result.createdAt = Number.isSafeInteger(raw.createdAt) ? raw.createdAt : now;
    result.updatedAt = Number.isSafeInteger(raw.updatedAt) ? raw.updatedAt : result.createdAt;
    return result;
  }

  async function listWears() {
    return transact([STORE_META], 'readonly', (tx, done, fail) => {
      const request = tx.objectStore(STORE_META).get(META_WEARS);
      request.onsuccess = () => {
        try {
          const rows = request.result && Array.isArray(request.result.value) ? request.result.value : [];
          done(rows.map(raw => {
            try { return normalizeWear(raw); } catch { return raw; }
          }));
        } catch (error) { fail(error); }
      };
      request.onerror = () => fail(request.error || userError('读取穿搭日历失败，请重试。'));
    });
  }

  async function saveWear(wear) {
    const normalized = normalizeWear(wear);
    const ids = new Set(normalized.items.map(entry => entry.itemId));
    await transact([STORE_META], 'readwrite', (tx, done, fail) => {
      const metaStore = tx.objectStore(STORE_META);
      const request = metaStore.get(META_WEARS);
      request.onerror = () => fail(request.error || userError('读取穿搭日历失败，请重试。'));
      request.onsuccess = () => {
        try {
          const rows = request.result && Array.isArray(request.result.value) ? request.result.value : [];
          for (const row of rows) {
            if (!row || row.id === normalized.id || row.date !== normalized.date) continue;
            const existing = Array.isArray(row.items) ? row.items : [];
            const clash = existing.find(entry => entry && ids.has(entry.itemId));
            if (clash) {
              const name = (normalized.items.find(entry => entry.itemId === clash.itemId) || {}).name || clash.name || '该衣物';
              throw userError('「' + name + '」在 ' + normalized.date + ' 已记录过，同件衣物每天只能记录一次。');
            }
          }
          const next = rows.filter(row => row && row.id !== normalized.id).concat([normalized]);
          metaStore.put({ key: META_WEARS, value: next });
          done(undefined);
        } catch (error) { fail(error); }
      };
    });
    return normalized;
  }

  async function removeWear(id) {
    if (typeof id !== 'string' || !id.trim()) throw userError('删除穿搭记录失败：记录编号无效。');
    await transact([STORE_META], 'readwrite', (tx, done, fail) => {
      const metaStore = tx.objectStore(STORE_META);
      const request = metaStore.get(META_WEARS);
      request.onerror = () => fail(request.error || userError('读取穿搭日历失败，请重试。'));
      request.onsuccess = () => {
        const rows = request.result && Array.isArray(request.result.value) ? request.result.value : [];
        metaStore.put({ key: META_WEARS, value: rows.filter(row => row && row.id !== id) });
        done(undefined);
      };
    });
  }

  /* ------------------------------- 备份导入合并 ------------------------------ */

  function validateRestoreItems(items) {
    if (!Array.isArray(items)) throw userError('备份数据格式不正确，无法导入。');
    const seen = new Set();
    const rows = [];
    for (const item of items) {
      if (!isPlainObject(item) || typeof item.id !== 'string' || !item.id.trim()) {
        throw userError('备份中的衣物记录缺少有效编号，无法导入。');
      }
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      rows.push(withNormalizedItemDetails(withoutSeason(item)));
    }
    return rows;
  }

  async function restore(items, incomingCategories, incomingOutfits, incomingWears, incomingOutfitGroups) {
    const rows = validateRestoreItems(items);
    const incoming = incomingCategories === undefined || incomingCategories === null
      ? null
      : normalizeCategories(incomingCategories);
    let outfitRows = null;
    if (incomingOutfits !== undefined && incomingOutfits !== null) {
      if (!Array.isArray(incomingOutfits)) throw userError('备份中的搭配数据格式不正确，无法导入。');
      const seenOutfits = new Set();
      outfitRows = [];
      for (const rawOutfit of incomingOutfits) {
        const outfit = normalizeOutfit(rawOutfit);
        if (seenOutfits.has(outfit.id)) continue;
        seenOutfits.add(outfit.id);
        outfitRows.push(outfit);
      }
    }
    let wearRows = null;
    if (incomingWears !== undefined && incomingWears !== null) {
      if (!Array.isArray(incomingWears)) throw userError('备份中的穿搭日历数据格式不正确，无法导入。');
      const seenWears = new Set();
      wearRows = [];
      for (const rawWear of incomingWears) {
        const wear = normalizeWear(rawWear);
        if (seenWears.has(wear.id)) continue;
        seenWears.add(wear.id);
        wearRows.push(wear);
      }
    }
    let groupRows = null;
    if (incomingOutfitGroups !== undefined && incomingOutfitGroups !== null) {
      groupRows = normalizeOutfitGroups(incomingOutfitGroups);
    }
    return transact([STORE_META, STORE_ITEMS, STORE_OUTFITS], 'readwrite', (tx, done, fail) => {
      const metaStore = tx.objectStore(STORE_META);
      const itemsStore = tx.objectStore(STORE_ITEMS);
      const outfitsStore = tx.objectStore(STORE_OUTFITS);
      const metaRequest = metaStore.get(META_CATEGORIES);
      metaRequest.onerror = () => fail(metaRequest.error || userError('读取分类失败，请重试。'));
      metaRequest.onsuccess = () => {
        let currentTree;
        try {
          currentTree = normalizeCategories(metaRequest.result && metaRequest.result.value);
        } catch {
          currentTree = defaultCategories();
        }
        const itemsRequest = itemsStore.getAll();
        itemsRequest.onerror = () => fail(itemsRequest.error || userError('读取衣物失败，请重试。'));
        const outfitsRequest = outfitsStore.getAll();
        outfitsRequest.onerror = () => fail(outfitsRequest.error || userError('读取搭配失败，请重试。'));
        const wearsRequest = metaStore.get(META_WEARS);
        wearsRequest.onerror = () => fail(wearsRequest.error || userError('读取穿搭日历失败，请重试。'));
        const groupsRequest = metaStore.get(META_OUTFIT_GROUPS);
        groupsRequest.onerror = () => fail(groupsRequest.error || userError('读取搭配分组失败，请重试。'));
        let pending = 4;
        let itemsResult;
        let outfitsResult;
        let wearsResult;
        let rawGroups;
        const finishLoad = () => {
          pending -= 1;
          if (pending > 0) return;
          try {
            const existingItems = Array.isArray(itemsResult) ? itemsResult : [];
            const existingIds = new Set(existingItems.map(item => item.id));
            const existingOutfits = Array.isArray(outfitsResult) ? outfitsResult : [];
            const existingOutfitIds = new Set(existingOutfits.map(outfit => outfit.id));
            let mergedTree = currentTree;
            let addedCategories = 0;
            if (incoming) {
              const merged = mergeTrees(currentTree, incoming);
              mergedTree = merged.tree;
              addedCategories = merged.added;
              if (addedCategories > 0) {
                metaStore.put({ key: META_CATEGORIES, value: mergedTree });
              }
            }
            let currentGroups = [];
            try {
              currentGroups = normalizeOutfitGroups(rawGroups && rawGroups.value);
            } catch {
              currentGroups = [];
            }
            let groups = currentGroups;
            let addedOutfitGroups = 0;
            let skippedOutfitGroups = 0;
            const groupMap = new Map();
            if (groupRows) {
              groups = currentGroups.slice();
              for (const group of groupRows) {
                const existingById = groups.find(item => item.id === group.id);
                if (existingById) {
                  groupMap.set(group.id, existingById.id);
                  skippedOutfitGroups += 1;
                  continue;
                }
                const existingByName = groups.find(item => item.name.toLowerCase() === group.name.toLowerCase());
                if (existingByName) {
                  groupMap.set(group.id, existingByName.id);
                  skippedOutfitGroups += 1;
                  continue;
                }
                groups.push(group);
                groupMap.set(group.id, group.id);
                addedOutfitGroups += 1;
              }
              if (addedOutfitGroups > 0) metaStore.put({ key: META_OUTFIT_GROUPS, value: groups });
            }
            let addedItems = 0;
            let skippedItems = 0;
            for (const item of rows) {
              if (existingIds.has(item.id)) {
                skippedItems += 1;
                continue;
              }
              existingIds.add(item.id);
              itemsStore.add(item);
              addedItems += 1;
            }
            let addedOutfits = 0;
            let skippedOutfits = 0;
            if (outfitRows) {
              for (const outfit of outfitRows) {
                const nextOutfit = { ...outfit };
                if (Array.isArray(outfit.groupIds)) {
                  const mapped = [];
                  for (const gid of outfit.groupIds) {
                    const target = groupMap.has(gid) ? groupMap.get(gid) : gid;
                    if (groups.some(group => group.id === target) && !mapped.includes(target)) mapped.push(target);
                  }
                  if (mapped.length) nextOutfit.groupIds = mapped;
                  else delete nextOutfit.groupIds;
                }
                if (existingOutfitIds.has(nextOutfit.id)) {
                  skippedOutfits += 1;
                  continue;
                }
                existingOutfitIds.add(nextOutfit.id);
                outfitsStore.add(nextOutfit);
                addedOutfits += 1;
              }
            }
            let addedWears = 0;
            let skippedWears = 0;
            if (wearRows) {
              const existingWears = wearsResult && Array.isArray(wearsResult.value) ? wearsResult.value : [];
              const mergedWears = existingWears.slice();
              const existingWearIds = new Set(existingWears.map(row => row && row.id).filter(Boolean));
              const usedByDate = new Map();
              for (const row of existingWears) {
                if (!row || typeof row.date !== 'string' || !Array.isArray(row.items)) continue;
                if (!usedByDate.has(row.date)) usedByDate.set(row.date, new Set());
                for (const item of row.items) if (item && item.itemId) usedByDate.get(row.date).add(item.itemId);
              }
              for (const wear of wearRows) {
                if (existingWearIds.has(wear.id)) {
                  skippedWears += 1;
                  continue;
                }
                if (!usedByDate.has(wear.date)) usedByDate.set(wear.date, new Set());
                const used = usedByDate.get(wear.date);
                const ids = wear.items.map(entry => entry.itemId);
                if (ids.some(id => used.has(id))) {
                  skippedWears += 1;
                  continue;
                }
                for (const id of ids) used.add(id);
                existingWearIds.add(wear.id);
                mergedWears.push(wear);
                addedWears += 1;
              }
              if (addedWears > 0) metaStore.put({ key: META_WEARS, value: mergedWears });
            }
            done({
              addedItems,
              skippedItems,
              addedCategories,
              addedOutfits,
              skippedOutfits,
              addedWears,
              skippedWears,
              addedOutfitGroups,
              skippedOutfitGroups,
              categories: mergedTree,
            });
          } catch (error) {
            fail(error);
          }
        };
        itemsRequest.onsuccess = () => {
          itemsResult = itemsRequest.result;
          finishLoad();
        };
        outfitsRequest.onsuccess = () => {
          outfitsResult = outfitsRequest.result;
          finishLoad();
        };
        wearsRequest.onsuccess = () => {
          wearsResult = wearsRequest.result;
          finishLoad();
        };
        groupsRequest.onsuccess = () => {
          rawGroups = groupsRequest.result;
          finishLoad();
        };
      };
    });
  }

  /* --------------------------------- 照片处理 -------------------------------- */

  function loadImage(url) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      let settled = false;
      const done = (callback, value) => {
        if (settled) return;
        settled = true;
        image.onload = null;
        image.onerror = null;
        callback(value);
      };
      image.onload = () => done(resolve, image);
      image.onerror = () => done(reject, new Error('图片解码失败'));
      try {
        image.src = url;
        if (typeof image.decode === 'function') {
          image.decode().then(
            () => done(resolve, image),
            error => done(reject, error)
          );
        }
      } catch (error) {
        done(reject, error);
      }
    });
  }

  async function photo(file) {
    if (!file || typeof file.size !== 'number' || file.size <= 0) {
      throw userError('请选择有效的照片文件。');
    }
    if (file.size > PHOTO_MAX_BYTES) {
      throw userError('照片文件过大，请选择 30 MB 以内的图片。');
    }
    const mime = typeof file.type === 'string' ? file.type.toLowerCase() : '';
    if (mime && !mime.startsWith('image/')) {
      throw userError('请选择图片文件，支持 JPG、PNG、WebP、GIF 等常见照片格式。');
    }

    let objectUrl = '';
    try {
      objectUrl = URL.createObjectURL(file);
      const image = await loadImage(objectUrl);
      const width = image.naturalWidth || image.width;
      const height = image.naturalHeight || image.height;
      if (!width || !height) throw new Error('图片尺寸无效');

      const scale = Math.min(1, PHOTO_MAX_EDGE / Math.max(width, height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('无法创建画布');
      // 统一转成白底 JPEG：透明 PNG 不会变黑，同时压缩体积。
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', PHOTO_QUALITY);
      if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
        throw new Error('导出图片失败');
      }
      return dataUrl;
    } catch {
      throw userError('无法读取这张照片，请换用 JPG、PNG 或 WebP 等常见格式后重试。');
    } finally {
      if (objectUrl) {
        try {
          URL.revokeObjectURL(objectUrl);
        } catch {
          // 忽略释放失败。
        }
      }
    }
  }

  window.wardrobeStore = {
    list,
    save,
    remove,
    removeMany,
    restore,
    categories,
    saveCategories,
    normalizeCategories,
    mergeCategoryTrees,
    legacyCategoriesFromItems,
    migrateHalfSkirtBackup,
    listOutfits,
    saveOutfit,
    removeOutfit,
    normalizeOutfit,
    listOutfitGroups,
    saveOutfitGroups,
    removeOutfitGroup,
    normalizeOutfitGroups,
    listWears,
    saveWear,
    removeWear,
    normalizeWear,
    itemImage(item) {
      if (!item || typeof item !== 'object') return '';
      return typeof item.cutout === 'string' && item.cutout ? item.cutout : (typeof item.photo === 'string' ? item.photo : '');
    },
    photo,
    itemDetailSchema: {
      maxSize: MAX_ITEM_SIZE,
      maxNote: MAX_ITEM_NOTE,
      maxCareNote: MAX_CARENOTE,
      maxCutoutChars: MAX_CUTOUT_DATA_CHARS,
      maxWearNote: MAX_WEAR_NOTE,
      maxGroupName: MAX_GROUP_NAME,
      measurementFields: ITEM_MEASUREMENT_FIELDS,
      fitOptions: ITEM_FIT_OPTIONS,
      careOptions: ITEM_CARE_OPTIONS,
      sizeGroups: ITEM_SIZE_GROUPS,
    },
    detectItemSizeGroup,
    normalizeItemDetails,
  };
})();
