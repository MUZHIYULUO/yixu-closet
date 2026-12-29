'use strict';

const $ = selector => document.querySelector(selector);
const PAGE_ALL = 'all';
const PAGE_FAVORITES = 'favorites';
const PAGE_OUTFITS = 'outfits';
const PAGE_CALENDAR = 'calendar';
const PAGE_SETTINGS = 'settings';

const colors = {
  白色:'#fff', 米色:'#eee0c7', 灰色:'#999b9e', 黑色:'#303030', 棕色:'#89583b',
  卡其色:'#c6ac86', 红色:'#b54a4a', 粉色:'#e4a6ae', 橙色:'#ed9456', 黄色:'#f2d470',
  绿色:'#87a78e', 蓝色:'#7396ba', 浅蓝色:'#b1c9e8', 紫色:'#b39ad3', 其他:'linear-gradient(135deg,#f4c38e,#e9a1bd,#9eaee7,#8ac4a9)'
};
window.wardrobeSamples = [
  ['奶油白绞花毛衣','上身','毛衣','米色'],
  ['复古直筒牛仔裤','下身','牛仔裤','蓝色'],
  ['咖啡色麂皮西装','外套','西装','棕色'],
  ['香槟色缎面吊带裙','连衣裙','吊带裙','米色'],
  ['浅蓝条纹衬衫','上身','衬衫','浅蓝色'],
  ['黑色百褶半身裙','半身裙','半身裙','黑色'],
  ['烟粉色针织开衫','外套','开衫','粉色'],
  ['焦糖色手提包','包袋','手提包','棕色'],
  ['卡其色双排扣风衣','外套','风衣','卡其色'],
  ['黑色罗纹背心','内搭','背心','黑色'],
  ['纯白休闲板鞋','鞋履','休闲鞋','白色'],
  ['深灰阔腿西裤','下身','西裤','灰色']
].map(([name,category,type,color], i) => ({
  id:'sample-'+i, photo:'sample:'+i, name, category, type, color,
  favorite:[0,3,6].includes(i), createdAt:Date.UTC(2025,0,1)-i
}));

const paths = {
  grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  list:'M4 5h.2M4 12h.2M4 19h.2M9 5h12M9 12h12M9 19h12',
  heart:'M12 21C9 18 2 14 2 8.5a5.5 5.5 0 0 1 10-3.1 5.5 5.5 0 0 1 10 3.1C22 14 15 18 12 21Z',
  hanger:'M9 6a3 3 0 1 1 4.5 2.6Q12 9 12 11L2 17q-1 2 1 2h18q2 0 1-2l-10-6',
  上身:'M9 3Q12 9 15 3L22 6l-2 6-3-1v10H7V11l-3 1-2-6Z',
  下身:'M6 3h12l2 18h-6L12 9l-2 12H4Z M6 6h12',
  外套:'M9 3h6l4 2 3 14-4 1-2-10 1 11H7l1-11-2 10-4-1L5 5Z M9 3l3 9 3-9m-3 9v9',
  内搭:'M6 3h3c0 5 6 5 6 0h3q-1 7 2 8l-1 10H5l-1-10q3-1 2-8Z',
  连衣裙:'M8 2v3m8-3v3M8 5l4 2 4-2 1 3-2 3 5 10H4l5-10-2-3Z M9 11h6',
  半身裙:'M7 3h10v3H7Z M7 6h10l4 15H3Z M10 10l-1 9M14 10l1 9 M7 21h10',
  鞋履:'M3 9l2-4q4 5 8 2l3 5 5 2q2 1 1 5H3Q1 14 3 9Z M3 16h19m-8-7-2 2m4 1-2 2',
  包袋:'M5 8h14l2 13H3Z M8 10V7a4 4 0 0 1 8 0v3',
  配饰:'M6 14l2-8q4-3 8 0l2 8 M6 12q6 2 12 0 M6 14q6 2 12 0C31 20-7 20 6 14Z',
  star:'M12 3l2.7 5.5 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.8 1-6.1L3.2 9.4l6.1-.9Z',
  tag:'M3 3h8l10 10-8 8L3 11Z M7.5 7.5h.01',
  box:'M3 7l9-4 9 4v10l-9 4-9-4Z M3 7l9 4 9-4M12 11v10',
  edit:'M4 20h4L19 9l-4-4L4 16v4ZM14 6l4 4',
  up:'M6 15l6-6 6 6',
  image:'M3 5h18v14H3Z M8.5 10a1.5 1.5 0 1 0 0-.01M21 15l-5-5L5 19',
  gear:'M10 2h4l.6 2.4 2 .9 2.2-1.1 2.8 3-1.3 2.1.8 2 1.4.4v2l-2.1.9-.9 2 1 2-2.7 2.4-2-1.2-2.1.8-.5 1.4H10l-.6-2-2-.9-2.2 1.1-2.8-3 1.3-2.1-.8-2-1.4-.4v-2l2.1-.9.9-2-1-2L6.2 3l2 1.2 1.3-.4Z M15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
  menu:'M3 5h18M3 12h18M3 19h18', x:'M5 5l14 14M19 5 5 19', plus:'M4 12h16M12 4v16',
  search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M16 16l5 5',
  down:'M6 9l6 6 6-6', check:'M4 12l5 5L20 6',
  filter:'M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
  trash:'M3 6h18M9 6V3h6v3m-10 0 1 15h12l1-15M10 10v7m4-7v7',
  upload:'M4 16v5h16v-5M12 16V3m-6 6 6-6 6 6',
  eye:'M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  'eye-off':'M3 3l18 18M10.6 5.7A10.3 10.3 0 0 1 12 5.5c6.5 0 10 6.5 10 6.5a17.6 17.6 0 0 1-3.5 4.2M6.4 7.7C3.7 9.5 2 12 2 12s3.5 6.5 10 6.5c1.3 0 2.6-.3 3.8-.8M9.9 9.9a3 3 0 0 0 4.2 4.2',
  lock:'M6 10V7a6 6 0 0 1 12 0v3M5 10h14v11H5ZM12 14v3',
  unlock:'M6 10V7a6 6 0 0 1 11.4-2.6M5 10h14v11H5ZM12 14v3',
  outfit:'M5 4h11a2 2 0 0 1 2 2v13H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM8 4v15m13-12v10M11 9h4m-4 4h3',
  back:'M15 5l-7 7 7 7',
  front:'M9 5l7 7-7 7',
  layers:'M12 3 2 8l10 5 10-5z M2 12l10 5 10-5M2 16l10 5 10-5',
  top:'M4 4h16M6 13l6-6 6 6m-6-6v14',
  bottom:'M4 20h16M6 11l6 6 6-6m-6 6V3',
  more:'M5 12h.2M12 12h.2M19 12h.2'
};
const BUILTIN_ICON_CHOICES = [
  { key:'上身', label:'上衣' },
  { key:'下身', label:'裤装' },
  { key:'外套', label:'外套' },
  { key:'内搭', label:'内搭' },
  { key:'连衣裙', label:'连衣裙' },
  { key:'半身裙', label:'半身裙' },
  { key:'鞋履', label:'鞋履' },
  { key:'包袋', label:'包袋' },
  { key:'配饰', label:'配饰' },
  { key:'hanger', label:'衣架' },
  { key:'heart', label:'爱心' },
  { key:'star', label:'星标' },
  { key:'tag', label:'标签' },
  { key:'box', label:'收纳' }
];
function icon(name) {
  return `<svg class="icon" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><path d="${paths[name] || paths.tag}"/></svg>`;
}
document.querySelectorAll('[data-icon]').forEach(el => el.insertAdjacentHTML('afterbegin',icon(el.dataset.icon)));

function categoryIconElement(iconDef, extraClass) {
  const wrap = document.createElement('span');
  wrap.className = 'cat-icon' + (extraClass ? ' ' + extraClass : '');
  if (iconDef && iconDef.kind === 'photo' && typeof iconDef.src === 'string' && iconDef.src) {
    const img = new Image();
    img.alt = '';
    img.src = iconDef.src;
    img.decoding = 'async';
    wrap.append(img);
  } else {
    const key = iconDef && iconDef.kind === 'builtin' && Object.prototype.hasOwnProperty.call(paths, iconDef.key)
      ? iconDef.key : 'tag';
    wrap.innerHTML = icon(key);
  }
  return wrap;
}

function picture(photo) {
  if (!photo.startsWith('sample:')) {
    const img = new Image();
    img.alt = '';
    img.src = photo;
    return img;
  }
  const i = Number(photo.slice(7));
  const size = [111,91,99,91,105,100,103,109,91,106,108,94][i];
  const el = document.createElement('span');
  el.className = 'sample';
  el.style.cssText = `--x:${(i%4)*100/3}%;--y:${Math.floor(i/4)*50}%;--size:${size}%`;
  return el;
}
function itemDisplaySrc(item) {
  if (!item) return '';
  if (item.cutoutTrimmed === true && typeof item.cutoutTrim === 'string' && item.cutoutTrim) return item.cutoutTrim;
  const cutout = typeof item.cutout === 'string' ? item.cutout : '';
  if (cutout) return cutout;
  return typeof item.photo === 'string' ? item.photo : '';
}
window.itemDisplaySrc = itemDisplaySrc;

let categoryTree = [];
const state = {items:[], outfits:[], outfitGroups:[], outfitGroupIds:[], page:PAGE_ALL, subIds:[], colors:[], size:'', query:'', filterCounts:[], itemSort:'new', outfitSort:'updated', itemView:'grid3', outfitView:'grid3'};
function normalizeViewKey(value) {
  if (['grid2','grid3','list','large'].includes(value)) return value;
  if (value === 'grid') return 'grid3';
  return '';
}
try {
  const savedSort = localStorage.getItem('yixu-outfit-sort');
  if (['new','old','updated','name','count'].includes(savedSort)) state.outfitSort = savedSort;
  const savedItemView = normalizeViewKey(localStorage.getItem('yixu-item-view'));
  const savedOutfitView = normalizeViewKey(localStorage.getItem('yixu-outfit-view'));
  if (savedItemView) state.itemView = savedItemView;
  if (savedOutfitView) state.outfitView = savedOutfitView;
} catch (e) { /* ignore */ }
const pageHistory = [];
let toastTimer;
function toast(message) {
  clearTimeout(toastTimer);
  $('#toast').textContent = message;
  $('#toast').classList.add('show');
  toastTimer = setTimeout(()=>$('#toast').classList.remove('show'),2800);
}
function nav(open) {
  document.body.classList.toggle('nav-open',open);
  const toggle=$('#openNav');
  if(toggle) toggle.setAttribute('aria-expanded',String(open));
  if(open) {
    const close=$('#closeNav');
    if(close) close.focus();
  }
}
function setSearchOpen(open) {
  const main=$('main');
  const toggle=$('#searchToggle');
  if(!main) return;
  main.classList.toggle('search-open',Boolean(open));
  if(toggle) toggle.setAttribute('aria-expanded',String(Boolean(open)));
}
function topById(id) {
  return categoryTree.find(top => top.id === id) || null;
}
function topByName(name) {
  return categoryTree.find(top => top.name === name) || null;
}
function subById(id) {
  for (const top of categoryTree) {
    for (const sub of top.children) {
      if (sub.id === id) return {top, sub};
    }
  }
  return null;
}
function reconcileState() {
  if (state.page === PAGE_CALENDAR || state.page === PAGE_SETTINGS) {
    state.subIds = [];
    state.colors = [];
    state.size = '';
    state.filterCounts = [];
    state.outfitGroupIds = [];
  } else if (state.page !== PAGE_ALL && state.page !== PAGE_FAVORITES && state.page !== PAGE_OUTFITS) {
    const top = topById(state.page);
    if (!top) {
      state.page = PAGE_ALL;
      state.subIds = [];
    }
  }
  state.subIds = [...new Set(Array.isArray(state.subIds) ? state.subIds : [])].filter(id => subById(id));
  state.colors = [...new Set(Array.isArray(state.colors) ? state.colors : [])].filter(name => Object.prototype.hasOwnProperty.call(colors, name));
  state.filterCounts = [...new Set(Array.isArray(state.filterCounts) ? state.filterCounts : [])].filter(key => ['0','1','2','3','4','5+'].includes(key));
  state.outfitGroupIds = [...new Set(Array.isArray(state.outfitGroupIds) ? state.outfitGroupIds : [])].filter(id => state.outfitGroups.some(group => group.id === id));
}
function reset(page) {
  Object.assign(state,{
    page: page || PAGE_ALL,
    subIds:[], colors:[], size:'', query:'', outfitGroupIds:[], filterCounts:[], itemSort:'new'
  });
  reconcileState();
  $('#query').value='';
  setSearchOpen(false);
}
function switchPage(pageKey, options) {
  const next = pageKey || PAGE_ALL;
  const opts = options || {};
  const current = state.page;
  if (!opts.fromBack && next !== current) {
    pageHistory.push(current);
    if (pageHistory.length > 30) pageHistory.shift();
  }
  nav(false);
  closeViewMenu();
  reset(next);
  render();
  if (!opts.keepScroll) window.scrollTo(0, 0);
}
window.setMainPage = page => switchPage(page);
window.switchMainPage = page => switchPage(page);
window.yixuHandleBack = () => {
  if (window.YixuEditorShell && window.YixuEditorShell.exitTopFullscreen()) {
    return true;
  }
  if (isViewMenuOpen()) {
    closeViewMenu();
    return true;
  }
  while (pageHistory.length) {
    const prev = pageHistory.pop();
    if (prev && prev !== state.page) {
      switchPage(prev, { fromBack: true });
      return true;
    }
  }
  return false;
};
function cloneFilter(source) {
  const f = source || state;
  return {
    subIds: Array.isArray(f.subIds) ? f.subIds.slice() : [],
    colors: Array.isArray(f.colors) ? f.colors.slice() : [],
    size: typeof f.size === 'string' ? f.size : '',
    filterCounts: Array.isArray(f.filterCounts) ? f.filterCounts.slice() : [],
    outfitGroupIds: Array.isArray(f.outfitGroupIds) ? f.outfitGroupIds.slice() : [],
  };
}
function clearFilterFields(f, mode) {
  f.subIds = [];
  f.colors = [];
  f.filterCounts = [];
  f.outfitGroupIds = [];
  if (mode !== 'outfits' && mode !== 'picker') f.size = '';
}
function itemSubId(item) {
  if (!item) return '';
  for (const top of categoryTree) {
    if (top.name !== item.category) continue;
    for (const sub of top.children || []) if (sub.name === item.type) return sub.id;
  }
  return '';
}
function itemFilterMatch(item, f, includeQuery) {
  if (!item) return false;
  if (f.subIds && f.subIds.length) {
    const sid = itemSubId(item);
    if (!sid || !f.subIds.includes(sid)) return false;
  }
  if (f.colors && f.colors.length && !f.colors.includes(item.color)) return false;
  if (f.size && (typeof item.size === 'string' ? item.size.trim() : '') !== f.size) return false;
  if (includeQuery !== false && f.query) {
    const careLabels=(item.care||[]).map(key=>{const found=(window.wardrobeStore.itemDetailSchema?.careOptions||[]).find(option=>option.key===key);return found?found.label:'';});
    const haystack=[item.name,item.category,item.type,item.color,item.note || '',item.careNote || '',...careLabels].join(' ').toLowerCase();
    if (!haystack.includes(f.query.toLowerCase().trim())) return false;
  }
  return true;
}
function outfitLinked(outfit, itemMap) {
  const map = itemMap || new Map(state.items.map(item => [item.id, item]));
  const linked = [];
  for (const piece of (outfit && outfit.items) || []) {
    if (!piece || !piece.itemId) continue;
    const item = map.get(piece.itemId);
    if (item) linked.push({ piece, item });
  }
  return linked;
}
function outfitCountValue(outfit, itemMap) { return outfitLinked(outfit, itemMap).length; }
function outfitMatchesState(outfit, f, includeGroup, itemMap) {
  const filter = f || state;
  const query = (state.query || '').toLowerCase().trim();
  const groupIds = includeGroup !== false && Array.isArray(filter.outfitGroupIds) ? filter.outfitGroupIds : [];
  if (groupIds.length && !(outfit.groupIds || []).some(id => groupIds.includes(id))) return false;
  if (query) {
    const haystack = [outfit.name || '', outfit.note || ''].join(' ').toLowerCase();
    if (!haystack.includes(query)) return false;
  }
  const linked = outfitLinked(outfit, itemMap);
  const hasSubs = Boolean(filter.subIds && filter.subIds.length);
  const hasColors = Boolean(filter.colors && filter.colors.length);
  if (hasSubs || hasColors) {
    if (!linked.some(({ item }) => (!hasSubs || filter.subIds.includes(itemSubId(item))) && (!hasColors || filter.colors.includes(item.color)))) return false;
  }
  if (filter.filterCounts && filter.filterCounts.length) {
    const n = linked.length;
    if (!filter.filterCounts.some(key => key === '5+' ? n >= 5 : n === Number(key))) return false;
  }
  return true;
}
function compareOutfits(a, b, itemMap) {
  const mode = state.outfitSort;
  if (mode === 'name') return (a.name || '').localeCompare(b.name || '', 'zh');
  if (mode === 'old') return (a.createdAt || 0) - (b.createdAt || 0);
  if (mode === 'new') return (b.createdAt || 0) - (a.createdAt || 0);
  if (mode === 'count') return outfitCountValue(b, itemMap) - outfitCountValue(a, itemMap) || (b.updatedAt || 0) - (a.updatedAt || 0) || (b.createdAt || 0) - (a.createdAt || 0);
  return (b.updatedAt || 0) - (a.updatedAt || 0) || (b.createdAt || 0) - (a.createdAt || 0);
}
function filterIsActive(mode, f) {
  const filter = f || state;
  if (mode === 'outfits') return Boolean(filter.outfitGroupIds && filter.outfitGroupIds.length);
  if (filter.subIds.length || filter.colors.length) return true;
  if (mode === 'picker') return false;
  return Boolean(filter.size) || filter.filterCounts.length > 0;
}
function renderFilterTags(container, mode, filter, onChange, onClearAll) {
  if (!container) return;
  const f = filter || state;
  container.replaceChildren();
  const tags = [];
  if (mode === 'outfits') {
    for (const id of (f.outfitGroupIds || [])) {
      const group = (state.outfitGroups || []).find(item => item.id === id);
      if (!group) continue;
      tags.push({ label: group.name, remove: () => { f.outfitGroupIds = (f.outfitGroupIds || []).filter(x => x !== id); } });
    }
  } else if (mode !== 'wardrobe' && mode !== 'favorites') {
    for (const id of (f.subIds || [])) {
      if (id === '__uncategorized__') {
        tags.push({ label: '未分类', remove: () => { f.subIds = f.subIds.filter(x => x !== id); } });
        continue;
      }
      if (typeof id === 'string' && id.startsWith('top:')) {
        const top = topById(id.slice(4));
        if (!top) continue;
        tags.push({ label: top.name, remove: () => { f.subIds = f.subIds.filter(x => x !== id); } });
        continue;
      }
      const found = subById(id);
      if (!found) continue;
      tags.push({ label: found.top.name + ' · ' + found.sub.name, remove: () => { f.subIds = f.subIds.filter(x => x !== id); } });
    }
  }
  for (const name of (f.colors || [])) {
    tags.push({ label: name, swatch: colors[name], remove: () => { f.colors = f.colors.filter(x => x !== name); } });
  }
  if ((mode === 'wardrobe' || mode === 'favorites') && f.size) {
    tags.push({ label: '尺码：' + f.size, remove: () => { f.size = ''; } });
  }
  container.hidden = tags.length === 0;
  if (!tags.length) return;
  for (const tag of tags) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'applied-tag';
    if (tag.swatch) { const s = document.createElement('i'); s.className = 'applied-swatch'; s.style.background = tag.swatch; b.append(s); }
    b.append(tag.label);
    b.insertAdjacentHTML('beforeend', icon('x'));
    b.title = '移除筛选：' + tag.label;
    b.onclick = () => { tag.remove(); onChange && onChange(); };
    container.append(b);
  }
  if (mode !== 'picker') {
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'applied-clear';
    clear.textContent = '清空';
    clear.title = '清空全部筛选条件';
    clear.onclick = () => { clearFilterFields(f, mode); if (onClearAll) onClearAll(); else if (onChange) onChange(); };
    container.append(clear);
  }
}
function button(label, symbol, callback) {
  const b=document.createElement('button');
  if (symbol) b.innerHTML=icon(symbol);
  b.append(label);
  b.onclick=callback;
  return b;
}
const navEntries = [];
const quickEntries = [];
function entryIcon(pageKey, kind) {
  if (kind === 'top') {
    const top = topById(pageKey);
    if (top) return categoryIconElement(top.icon);
  }
  const span = document.createElement('span');
  span.className = 'cat-icon';
  span.innerHTML = icon(kind === 'favorites' ? 'heart' : kind === 'outfits' ? 'outfit' : 'grid');
  return span;
}
function buildNav() {
  const wrap = $('#categories');
  const quick = $('#quick');
  wrap.replaceChildren();
  quick.replaceChildren();
  navEntries.length = 0;
  quickEntries.length = 0;
  function select(pageKey) {
    switchPage(pageKey);
  }
  const addSidebar = (pageKey, label, kind) => {
    const link=document.createElement('button');
    link.type='button';
    link.className='nav-btn';
    link.append(entryIcon(pageKey, kind));
    const title=document.createElement('span');
    title.textContent=label;
    link.append(title);
    link.onclick=()=>select(pageKey);
    wrap.append(link);
    navEntries.push({page:pageKey, link});
  };
  const addQuick = (pageKey, label, iconDef) => {
    const tile=document.createElement('button');
    tile.type='button';
    tile.className='cat-tile';
    tile.append(categoryIconElement(iconDef));
    const text=document.createElement('span');
    text.className='cat-tile-label';
    text.textContent=label;
    tile.append(text);
    tile.onclick=()=>select(pageKey);
    quick.append(tile);
    quickEntries.push({page:pageKey, button:tile});
  };
  addSidebar(PAGE_ALL,'全部衣物','all');
  addSidebar(PAGE_FAVORITES,'我的收藏','favorites');
  addSidebar(PAGE_OUTFITS,'我的搭配','outfits');
  wrap.insertAdjacentHTML('beforeend','<h3>衣物分类</h3>');
  addQuick(PAGE_ALL,'全部',{kind:'builtin',key:'grid'});
  for (const top of categoryTree) {
    addSidebar(top.id, top.name, 'top');
    addQuick(top.id, top.name, top.icon);
  }
}
function onPage(item,pageKey) {
  if (pageKey===PAGE_ALL) return true;
  if (pageKey===PAGE_FAVORITES) return Boolean(item.favorite);
  if (pageKey===PAGE_OUTFITS) return false;
  if (pageKey===PAGE_CALENDAR || pageKey===PAGE_SETTINGS) return false;
  const top=topById(pageKey);
  return Boolean(top) && item.category===top.name;
}
function matches(item) {
  if (!onPage(item,state.page)) return false;
  return itemFilterMatch(item, state, true);
}
function card(item) {
  const el=document.createElement('article');
  el.className='card';
  el.dataset.itemId=item.id;
  const open=document.createElement('div');
  open.className='open';
  open.setAttribute('role','button');
  open.setAttribute('tabindex','0');
  open.innerHTML='<span class="picture"></span><span class="info"><span class="name-line"><strong></strong></span><span class="meta"></span><i class="swatch"></i></span>';
  open.onclick=()=>window.openItemDetail(item);
  open.onkeydown=event=>{
    if (event.target!==open) return;
    if (event.key==='Enter'||event.key===' ') {
      event.preventDefault();
      window.openItemDetail(item);
    }
  };
  open.firstChild.append(picture(itemDisplaySrc(item)));
  open.querySelector('strong').textContent=item.name;
  const meta=open.querySelector('.meta');
  const metaType=document.createElement('span');
  const itemType=(typeof item.type==='string'?item.type.trim():'');
  metaType.className='meta-type'+(itemType?'':' is-fallback');
  metaType.textContent=itemType||'未分类';
  meta.append(metaType);
  const swatch=open.querySelector('.swatch');
  swatch.hidden=!item.color;
  swatch.style.background=colors[item.color];
  swatch.title=item.color;
  const like=button('', 'heart', async event=>{
    if (event) event.stopPropagation();
    if (like.disabled) return;
    like.disabled=true;
    try {
      await window.wardrobeStore.save({...item,favorite:!item.favorite});
      item.favorite=!item.favorite;
      render();
    } catch (error) {
      like.disabled=false;
      toast(error && error.message ? error.message : '更新收藏失败，请重试');
    }
  });
  like.type='button';
  like.className='like';
  like.setAttribute('aria-pressed',item.favorite);
  like.title=(item.favorite?'取消收藏':'收藏')+'「'+item.name+'」';
  like.setAttribute('aria-label',like.title);
  open.querySelector('.name-line').append(like);
  el.append(open);
  return el;
}
function mark(button,selected) {
  button.classList.toggle('active',selected);
  button.setAttribute('aria-pressed',selected);
}
function subnavButton(label, iconDef, active, click) {
  const b=document.createElement('button');
  b.type='button';
  if (iconDef) b.append(categoryIconElement(iconDef));
  b.append(label);
  mark(b, active);
  b.onclick=click;
  return b;
}
function render() {
  reconcileState();
  const outfitsPage=state.page===PAGE_OUTFITS;
  const calendarPage=state.page===PAGE_CALENDAR;
  const settingsPage=state.page===PAGE_SETTINGS;
  const itemPage=!outfitsPage && !calendarPage && !settingsPage;
  const filterMode=outfitsPage?'outfits':(state.page===PAGE_FAVORITES?'favorites':'wardrobe');
  const quickStrip=$('#quick');
  if (quickStrip) {
    quickStrip.hidden=!itemPage;
    quickStrip.setAttribute('aria-hidden', itemPage?'false':'true');
  }
  const mainEl=document.querySelector('main');
  if (mainEl) {
    mainEl.classList.toggle('outfits-page',outfitsPage);
    mainEl.classList.toggle('calendar-page',calendarPage);
    mainEl.classList.toggle('settings-page',settingsPage);
  }
  const itemMap=new Map(state.items.map(item=>[item.id,item]));
  const visibleOutfits=state.outfits.filter(outfit=>outfitMatchesState(outfit, state, true, itemMap)).sort((a,b)=>compareOutfits(a,b,itemMap));
  const items=state.items.filter(matches);
  items.sort((a,b)=>state.itemSort==='name' ? a.name.localeCompare(b.name,'zh') : (state.itemSort==='old'?1:-1)*(a.createdAt-b.createdAt));
  for (const {page,link} of navEntries) mark(link,page===state.page);
  const wearNav=$('#wearNav');
  if (wearNav) mark(wearNav,state.page===PAGE_CALENDAR);
  const settingsNav=$('#settings');
  if (settingsNav) mark(settingsNav,state.page===PAGE_SETTINGS);
  for (const {page,button:quickButton} of quickEntries) mark(quickButton,page===state.page);
  const activeSection=state.page===PAGE_OUTFITS?'outfits':state.page===PAGE_FAVORITES?'favorites':calendarPage?'calendar':settingsPage?'settings':'all';
  document.querySelectorAll('#bottomNav [data-page]').forEach(buttonEntry=>{
    mark(buttonEntry,buttonEntry.dataset.page===activeSection);
  });
  const active=$('#quick .active');
  if(active&&active.offsetWidth&&itemPage) {
    const bar=$('#quick');
    bar.scrollLeft=active.offsetLeft-(bar.clientWidth-active.offsetWidth)/2;
  }
  const pageTop=(!itemPage||state.page===PAGE_ALL||state.page===PAGE_FAVORITES)?null:topById(state.page);
  $('#heading').textContent=state.page===PAGE_ALL?'我的衣橱':state.page===PAGE_FAVORITES?'我的收藏':state.page===PAGE_OUTFITS?'我的搭配':calendarPage?'穿搭日历':settingsPage?'衣橱设置':(pageTop?pageTop.name:'我的衣橱');
  $('#count').textContent=outfitsPage?'共 '+visibleOutfits.length+' 套':itemPage?'共 '+items.length+' 件':'';
  const toolbar=$('.toolbar');
  toolbar.hidden=!(itemPage||outfitsPage);
  if (toolbar) {
    const sortSelect=$('#sort');
    if (sortSelect) {
      const opts=outfitsPage
        ? [['new','最近添加'],['old','最早添加'],['updated','最近修改'],['name','名称排序'],['count','单品数量']]
        : [['new','最新添加'],['old','最早添加'],['name','名称排序']];
      const sig=opts.map(o=>o[1]).join('|');
      if (sortSelect.dataset.opts!==sig) {
        sortSelect.replaceChildren(...opts.map(([value,label])=>{const option=document.createElement('option'); option.value=value; option.textContent=label; return option;}));
        sortSelect.dataset.opts=sig;
      }
      sortSelect.value=outfitsPage?state.outfitSort:state.itemSort;
    }
    syncViewMenu();
  }
  const appliedBox=$('#applied');
  if (outfitsPage) {
    appliedBox.hidden=true;
    appliedBox.replaceChildren();
  } else {
    appliedBox.hidden=!itemPage;
    renderFilterTags(appliedBox, filterMode, state, ()=>render());
  }
  const filterActive=filterIsActive(filterMode, state)||Boolean(state.query && state.query.trim());
  const filterBtn=$('#filter');
  filterBtn.hidden=outfitsPage;
  filterBtn.classList.toggle('active',filterActive);
  const manageBtn=$('#outfitManageGroups');
  if (manageBtn) manageBtn.hidden=!outfitsPage;
  $('#items').hidden=!itemPage;
  $('#outfitsView').hidden=!outfitsPage;
  const calendarEl=$('#calendarPage');
  const settingsEl=$('#settingsPage');
  if (calendarEl) calendarEl.hidden=!calendarPage;
  if (settingsEl) settingsEl.hidden=!settingsPage;
  $('#add').innerHTML=icon('plus')+(outfitsPage?'新建搭配':'添加衣物');
  $('#query').placeholder=outfitsPage?'搜索搭配':'搜索衣物';
  if (outfitsPage) {
    $('#subnav').hidden=true;
    $('#subnav').replaceChildren();
    $('#empty').hidden=true;
    window.renderOutfitsPage(visibleOutfits);
    return;
  }
  if (calendarPage) {
    $('#subnav').hidden=true;
    $('#subnav').replaceChildren();
    $('#empty').hidden=true;
    if (window.YixuWear && typeof window.YixuWear.showPage==='function') window.YixuWear.showPage();
    return;
  }
  if (settingsPage) {
    $('#subnav').hidden=true;
    $('#subnav').replaceChildren();
    $('#empty').hidden=true;
    if (typeof window.openSettings==='function') window.openSettings({ fromRender: true });
    return;
  }
  const subnav=$('#subnav');
  subnav.replaceChildren();
  subnav.hidden=!pageTop||!pageTop.children.length;
  if (pageTop&&pageTop.children.length) {
    subnav.append(subnavButton('全部',null,!state.subIds.length,()=>{state.subIds=[];render()}));
    const topChildIds=pageTop.children.map(child=>child.id);
    const allChildrenSelected=topChildIds.length>0 && topChildIds.every(id=>state.subIds.includes(id));
    subnav.append(subnavButton('全选',null,allChildrenSelected,()=>{
      if (allChildrenSelected) {
        state.subIds=state.subIds.filter(id=>!topChildIds.includes(id));
      } else {
        state.subIds=[...new Set([...state.subIds,...topChildIds])];
      }
      render();
    }));
    for (const child of pageTop.children) {
      subnav.append(subnavButton(child.name,child.icon,state.subIds.includes(child.id),()=>{
        if (state.subIds.includes(child.id)) state.subIds=state.subIds.filter(id=>id!==child.id);
        else state.subIds=[...state.subIds,child.id];
        render();
      }));
    }
  }
  const itemsBox=$('#items');
  const itemView=normalizeViewKey(state.itemView) || 'grid3';
  state.itemView=itemView;
  itemsBox.classList.remove('view-grid2','view-grid3','view-list','view-large','list');
  itemsBox.classList.add('view-' + itemView);
  if (itemView === 'list') itemsBox.classList.add('list');
  itemsBox.replaceChildren(...items.map(card));
  $('#empty').hidden=!!items.length;
  if (!items.length) {
    const filtered=state.subIds.length||state.colors.length||state.size||state.query;
    const favorites=state.page===PAGE_FAVORITES;
    $('#empty h2').textContent=filtered?'没有符合条件的衣物':favorites?'还没有收藏衣物':'这里还没有衣物';
    const action=$('#empty button');
    action.textContent=filtered?'清除筛选':favorites?'浏览全部衣物':'添加衣物';
    action.onclick=()=> {
      if(!filtered&&!favorites) return window.openEditor();
      reset(filtered?state.page:PAGE_ALL);
      render();
    };
  }
}
async function refresh(revealItem) {
  const [items, outfits, outfitGroups]=await Promise.all([
    window.wardrobeStore.list(),
    window.wardrobeStore.listOutfits?window.wardrobeStore.listOutfits():Promise.resolve([]),
    window.wardrobeStore.listOutfitGroups?window.wardrobeStore.listOutfitGroups():Promise.resolve([])
  ]);
  state.items=items;
  state.outfits=outfits;
  state.outfitGroups=Array.isArray(outfitGroups)?outfitGroups:[];
  reconcileState();
  if(revealItem) {
    if(!matches(revealItem)) reset(onPage(revealItem,state.page)?state.page:PAGE_ALL);
    if (!revealItem.id.startsWith('sample-') && state.itemSort==='new' && state.items.every(x=>x.createdAt<=revealItem.createdAt)) window.scrollTo(0,0);
  }
  render();
}
async function reloadCategories(tree) {
  categoryTree=tree || await window.wardrobeStore.categories();
  const [items, outfits, outfitGroups]=await Promise.all([
    window.wardrobeStore.list(),
    window.wardrobeStore.listOutfits?window.wardrobeStore.listOutfits():Promise.resolve([]),
    window.wardrobeStore.listOutfitGroups?window.wardrobeStore.listOutfitGroups():Promise.resolve([])
  ]);
  state.items=items;
  state.outfits=outfits;
  state.outfitGroups=Array.isArray(outfitGroups)?outfitGroups:[];
  reconcileState();
  buildNav();
  render();
}
window.reloadCategories = reloadCategories;
window.setOutfitGroupFilter = id => { state.outfitGroupIds = id ? [id] : []; render(); };
window.toggleOutfitGroupFilter = id => {
  const current=Array.isArray(state.outfitGroupIds)?state.outfitGroupIds:[];
  if (!id) state.outfitGroupIds=[];
  else state.outfitGroupIds=current.includes(id)?current.filter(x=>x!==id):[...current,id];
  render();
};

$('#query').oninput=e=>{state.query=e.target.value;render()};
$('#add').onclick=()=>{
  if (state.page===PAGE_OUTFITS) {
    if (window.openOutfitPicker) window.openOutfitPicker();
    else toast('请刷新页面后重试');
  } else if (state.page!==PAGE_CALENDAR && state.page!==PAGE_SETTINGS) {
    window.openEditor();
  }
};
$('#filter').onclick=()=>window.openFilter();
$('#settings').onclick=()=>switchPage(PAGE_SETTINGS);
$('#sort').onchange=()=>{
  const value=$('#sort').value;
  if (state.page===PAGE_OUTFITS) {
    state.outfitSort=['new','old','updated','name','count'].includes(value)?value:'updated';
    try { localStorage.setItem('yixu-outfit-sort',state.outfitSort); } catch (e) { /* ignore */ }
  } else {
    state.itemSort=['new','old','name'].includes(value)?value:'new';
  }
  render();
};
const VIEW_OPTIONS = [
  { key: 'grid2', label: '双列', path: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z' },
  { key: 'grid3', label: '三列', path: 'M3 4h4v4H3zM10 4h4v4h-4zM17 4h4v4h-4zM3 10h4v4H3zM10 10h4v4h-4zM17 10h4v4h-4zM3 16h4v4H3zM10 16h4v4h-4zM17 16h4v4h-4z' },
  { key: 'list', label: '列表', path: 'M4 6h16M4 12h16M4 18h16' },
  { key: 'large', label: '大图', path: 'M5 4h14v16H5z' },
];
function viewSvg(path, extraClass) {
  return '<svg class="icon' + (extraClass ? ' ' + extraClass : '') + '" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><path d="' + path + '"/></svg>';
}
function ensureViewPicker() {
  let picker = document.getElementById('viewPicker');
  if (picker) return picker;
  document.querySelectorAll('.views').forEach(el => el.remove());
  const tools = document.querySelector('.toolbar .tools');
  if (!tools) return null;
  picker = document.createElement('div');
  picker.id = 'viewPicker';
  picker.className = 'view-picker';
  picker.innerHTML = '<button type="button" id="viewMenuBtn" class="view-trigger" aria-haspopup="menu" aria-expanded="false" aria-controls="viewMenu" aria-label="切换视图"></button>';
  tools.appendChild(picker);
  const btn = picker.querySelector('#viewMenuBtn');
  const menu = document.createElement('div');
  menu.id = 'viewMenu';
  menu.className = 'view-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', '视图选项');
  menu.hidden = true;
  document.body.appendChild(menu);
  for (const option of VIEW_OPTIONS) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'view-menu-item';
    item.setAttribute('role', 'menuitemradio');
    item.dataset.view = option.key;
    item.innerHTML = viewSvg(option.path) + '<span class="vm-label">' + option.label + '</span>' + viewSvg('M5 12l5 5 9-10', 'vm-check');
    item.onclick = () => selectPageView(option.key);
    menu.appendChild(item);
  }
  btn.onclick = event => {
    event.stopPropagation();
    if (isViewMenuOpen()) closeViewMenu();
    else openViewMenu();
  };
  menu.onclick = event => event.stopPropagation();
  document.addEventListener('pointerdown', event => {
    if (!isViewMenuOpen()) return;
    if (!picker.contains(event.target) && !menu.contains(event.target)) closeViewMenu();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && isViewMenuOpen()) {
      event.preventDefault();
      closeViewMenu();
      btn.focus();
    }
  });
  window.addEventListener('resize', () => { if (isViewMenuOpen()) closeViewMenu(); });
  window.addEventListener('scroll', () => { if (isViewMenuOpen()) closeViewMenu(); }, true);
  picker.querySelector('#viewMenuBtn').addEventListener('keydown', event => {
    if (!isViewMenuOpen()) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const items = [...menu.querySelectorAll('[data-view]')];
      const current = items.indexOf(document.activeElement);
      const next = event.key === 'ArrowDown' ? (current + 1 + items.length) % items.length : (current - 1 + items.length) % items.length;
      items[next].focus();
    }
  });
  menu.addEventListener('keydown', event => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const items = [...menu.querySelectorAll('[data-view]')];
    const current = items.indexOf(document.activeElement);
    const next = event.key === 'ArrowDown' ? (current + 1 + items.length) % items.length : (current - 1 + items.length) % items.length;
    items[next].focus();
  });
  return picker;
}
function currentPageView() {
  const outfits = state.page === PAGE_OUTFITS;
  const key = normalizeViewKey(outfits ? state.outfitView : state.itemView) || 'grid3';
  return { outfits, key, option: VIEW_OPTIONS.find(o => o.key === key) || VIEW_OPTIONS[1] };
}
function syncViewMenu() {
  const picker = ensureViewPicker();
  if (!picker) return;
  const btn = picker.querySelector('#viewMenuBtn');
  const menu = document.getElementById('viewMenu');
  if (!menu) return;
  const { key, option } = currentPageView();
  btn.innerHTML = viewSvg(option.path) + viewSvg('M6 9l6 6 6-6', 'view-trigger-chev');
  btn.setAttribute('aria-label', '切换视图，当前' + option.label);
  btn.title = '视图：' + option.label;
  menu.querySelectorAll('[data-view]').forEach(item => {
    const selected = item.dataset.view === key;
    item.setAttribute('aria-checked', String(selected));
    item.classList.toggle('selected', selected);
    const check = item.querySelector('.vm-check');
    if (check) {
      if (selected) check.removeAttribute('hidden');
      else check.setAttribute('hidden', '');
    }
  });
}
function isViewMenuOpen() {
  const menu = document.getElementById('viewMenu');
  return Boolean(menu && !menu.hidden);
}
function openViewMenu() {
  const picker = ensureViewPicker();
  if (!picker) return;
  syncViewMenu();
  const menu = document.getElementById('viewMenu');
  const btn = picker.querySelector('#viewMenuBtn');
  const rect = btn.getBoundingClientRect();
  menu.style.position = 'fixed';
  menu.style.top = Math.round(rect.bottom + 8) + 'px';
  menu.style.right = Math.max(8, Math.round(window.innerWidth - rect.right)) + 'px';
  menu.style.left = 'auto';
  menu.style.zIndex = '100';
  menu.hidden = false;
  btn.setAttribute('aria-expanded', 'true');
  const selected = menu.querySelector('[aria-checked="true"]') || menu.querySelector('[data-view]');
  if (selected) selected.focus();
}
function closeViewMenu() {
  const picker = document.getElementById('viewPicker');
  if (!picker) return;
  const menu = document.getElementById('viewMenu');
  const btn = picker.querySelector('#viewMenuBtn');
  if (!menu || menu.hidden) return;
  menu.hidden = true;
  if (btn) btn.setAttribute('aria-expanded', 'false');
}
function selectPageView(key) {
  const view = normalizeViewKey(key) || 'grid3';
  if (state.page === PAGE_OUTFITS) {
    state.outfitView = view;
    try { localStorage.setItem('yixu-outfit-view', view); } catch (e) { /* ignore */ }
  } else {
    state.itemView = view;
    try { localStorage.setItem('yixu-item-view', view); } catch (e) { /* ignore */ }
  }
  closeViewMenu();
  render();
  const btn = document.getElementById('viewMenuBtn');
  if (btn) btn.focus();
}
function openYixuFilter(options) {
  const opts=options || {};
  const mode=opts.mode || (state.page===PAGE_OUTFITS?'outfits':state.page===PAGE_FAVORITES?'favorites':'wardrobe');
  const draft=cloneFilter(opts.filter || state);
  let dialog=document.getElementById('yixuFilterDialog');
  if (!dialog) {
    dialog=document.createElement('dialog');
    dialog.id='yixuFilterDialog';
    dialog.className='unified-filter-dialog';
    dialog.setAttribute('aria-labelledby','yixuFilterTitle');
    dialog.innerHTML='<div class="dialog-head"><h2 id="yixuFilterTitle">筛选</h2><button type="button" class="icon-btn" data-close aria-label="关闭">×</button></div><div class="unified-filter-body" id="yixuFilterBody"></div><div class="unified-filter-foot"><span id="yixuFilterLiveCount" role="status"></span><span class="uf-foot-spacer"></span><button type="button" id="yixuFilterReset">重置</button><button type="button" id="yixuFilterApply" class="primary">应用</button></div>';
    document.body.appendChild(dialog);
    dialog.addEventListener('click',event=>{
      if (event.target!==dialog) return;
      const r=dialog.getBoundingClientRect();
      if (event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom) dialog.close();
    });
  }
  const title=dialog.querySelector('#yixuFilterTitle');
  const body=dialog.querySelector('#yixuFilterBody');
  const countEl=dialog.querySelector('#yixuFilterLiveCount');
  const resetBtn=dialog.querySelector('#yixuFilterReset');
  const applyBtn=dialog.querySelector('#yixuFilterApply');
  const closeBtn=dialog.querySelector('[data-close]');
  title.textContent=opts.title || (mode==='outfits'?'筛选搭配':'筛选衣物');
  const expanded=new Set();
  for (const top of categoryTree) {
    if ((top.children||[]).some(sub=>draft.subIds.includes(sub.id))) expanded.add(top.id);
  }
  function updateCount() {
    let n=0;
    try { n=typeof opts.countFn==='function'?Number(opts.countFn(cloneFilter(draft)))||0:0; } catch (e) { n=0; }
    countEl.textContent='实时结果：'+n+' '+(opts.unit||'件');
  }
  function syncTopBox(top, box) {
    const childIds=(top.children||[]).map(sub=>sub.id);
    const checked=childIds.filter(id=>draft.subIds.includes(id)).length;
    const badge=box.querySelector('.uf-top-selected');
    if (badge) badge.textContent=checked?'已选 '+checked:'';
    box.querySelectorAll('input[type=checkbox]').forEach(input=>{ input.checked=draft.subIds.includes(input.value); });
  }
  function renderBody() {
    body.replaceChildren();
    if (mode === 'outfits') {
      const groups = Array.isArray(state.outfitGroups) ? state.outfitGroups : [];
      const groupSection = document.createElement('section');
      groupSection.className = 'uf-section';
      const groupTitle = document.createElement('h3');
      groupTitle.textContent = '搭配分组';
      const groupTip = document.createElement('p');
      groupTip.className = 'note uf-tip';
      groupTip.textContent = groups.length ? '可多选分组；只显示属于任一所选分组的搭配。' : '还没有自定义分组，可在搭配页点「管理分组」创建。';
      const groupRow = document.createElement('div');
      groupRow.className = 'uf-groups';
      for (const group of groups) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'uf-group';
        b.dataset.groupId = group.id;
        b.textContent = group.name;
        const sync = () => {
          const on = draft.outfitGroupIds.includes(group.id);
          b.classList.toggle('active', on);
          b.setAttribute('aria-pressed', String(on));
        };
        b.onclick = () => {
          if (draft.outfitGroupIds.includes(group.id)) draft.outfitGroupIds = draft.outfitGroupIds.filter(id => id !== group.id);
          else draft.outfitGroupIds.push(group.id);
          sync();
          updateCount();
        };
        sync();
        groupRow.append(b);
      }
      groupSection.append(groupTitle, groupTip, groupRow);
      body.append(groupSection);
      return;
    }
    const catSection=document.createElement('section');
    catSection.className='uf-section';
    const catTitle=document.createElement('h3');
    catTitle.textContent='衣物种类';
    const catTip=document.createElement('p');
    catTip.className='note uf-tip';
    catTip.textContent='大类下可多选小类，可以跨分类多选。';
    catSection.append(catTitle,catTip);
    const tree=document.createElement('div');
    tree.className='uf-tree';
    for (const top of categoryTree) {
      const box=document.createElement('div');
      box.className='uf-top';
      box.dataset.topId=top.id;
      const head=document.createElement('div');
      head.className='uf-top-head';
      const toggle=document.createElement('button');
      toggle.type='button';
      toggle.className='uf-top-toggle';
      toggle.setAttribute('aria-expanded',String(expanded.has(top.id)));
      const arrow=document.createElement('span');
      arrow.className='uf-arrow';
      arrow.textContent=expanded.has(top.id)?'▾':'▸';
      const iconSpan=categoryIconElement(top.icon);
      const name=document.createElement('span');
      name.className='uf-top-name';
      name.textContent=top.name;
      const badge=document.createElement('span');
      badge.className='uf-top-selected';
      toggle.append(arrow,iconSpan,name,badge);
      const allBtn=document.createElement('button');
      allBtn.type='button'; allBtn.className='uf-mini-btn uf-top-all'; allBtn.textContent='全选';
      const noneBtn=document.createElement('button');
      noneBtn.type='button'; noneBtn.className='uf-mini-btn uf-top-none'; noneBtn.textContent='取消';
      head.append(toggle,allBtn,noneBtn);
      const subs=document.createElement('div');
      subs.className='uf-subs';
      subs.hidden=!expanded.has(top.id);
      for (const sub of (top.children||[])) {
        const label=document.createElement('label');
        label.className='uf-sub';
        const input=document.createElement('input');
        input.type='checkbox';
        input.value=sub.id;
        input.checked=draft.subIds.includes(sub.id);
        input.onchange=()=>{
          if (input.checked) { if (!draft.subIds.includes(sub.id)) draft.subIds.push(sub.id); }
          else draft.subIds=draft.subIds.filter(id=>id!==sub.id);
          syncTopBox(top,box); updateCount();
        };
        const subIcon=categoryIconElement(sub.icon);
        const subName=document.createElement('span');
        subName.textContent=sub.name;
        label.append(input,subIcon,subName);
        subs.append(label);
      }
      toggle.onclick=()=>{
        if (expanded.has(top.id)) expanded.delete(top.id); else expanded.add(top.id);
        subs.hidden=!expanded.has(top.id);
        toggle.setAttribute('aria-expanded',String(expanded.has(top.id)));
        arrow.textContent=expanded.has(top.id)?'▾':'▸';
      };
      allBtn.onclick=()=>{
        for (const child of (top.children||[])) if (!draft.subIds.includes(child.id)) draft.subIds.push(child.id);
        subs.querySelectorAll('input[type=checkbox]').forEach(input=>{ input.checked=true; });
        syncTopBox(top,box); updateCount();
      };
      noneBtn.onclick=()=>{
        const ids=new Set((top.children||[]).map(child=>child.id));
        draft.subIds=draft.subIds.filter(id=>!ids.has(id));
        subs.querySelectorAll('input[type=checkbox]').forEach(input=>{ input.checked=false; });
        syncTopBox(top,box); updateCount();
      };
      box.append(head,subs);
      syncTopBox(top,box);
      tree.append(box);
    }
    catSection.append(tree);
    if (mode === 'picker') {
      const quickSection = document.createElement('section');
      quickSection.className = 'uf-section uf-picker-quick';
      const quickTitle = document.createElement('h3');
      quickTitle.textContent = '衣物种类';
      const quickTip = document.createElement('p');
      quickTip.className = 'note uf-tip';
      quickTip.textContent = '点击大类直接筛选，可多选；也可展开下方按小类细选。';
      const quickRow = document.createElement('div');
      quickRow.className = 'uf-picker-tops';
      for (const top of categoryTree) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'uf-group uf-picker-top';
        b.dataset.topId = top.id;
        b.textContent = top.name;
        const token = 'top:' + top.id;
        const sync = () => {
          const on = draft.subIds.includes(token);
          b.classList.toggle('active', on);
          b.setAttribute('aria-pressed', String(on));
        };
        b.onclick = () => {
          if (draft.subIds.includes(token)) draft.subIds = draft.subIds.filter(id => id !== token);
          else draft.subIds.push(token);
          sync();
          updateCount();
        };
        sync();
        quickRow.append(b);
      }
      const uncat = document.createElement('button');
      uncat.type = 'button';
      uncat.className = 'uf-group uf-picker-uncat';
      uncat.dataset.uncategorized = '1';
      uncat.textContent = '未分类';
      const syncUncat = () => {
        const on = draft.subIds.includes('__uncategorized__');
        uncat.classList.toggle('active', on);
        uncat.setAttribute('aria-pressed', String(on));
      };
      uncat.onclick = () => {
        if (draft.subIds.includes('__uncategorized__')) draft.subIds = draft.subIds.filter(id => id !== '__uncategorized__');
        else draft.subIds.push('__uncategorized__');
        syncUncat();
        updateCount();
      };
      syncUncat();
      quickRow.append(uncat);
      quickSection.append(quickTitle, quickTip, quickRow);
      body.append(quickSection);
      if (topHasChildren()) body.append(renderColorSection());
      const details = document.createElement('details');
      details.className = 'uf-subdetails';
      details.open = (draft.subIds || []).some(id => Boolean(subById(id)));
      const summary = document.createElement('summary');
      summary.textContent = '按小类细选（可选）';
      details.append(summary, tree);
      body.append(details);
      return;
    }
    body.append(catSection);
    if (topHasChildren()) body.append(renderColorSection());
    if (mode==='wardrobe' || mode==='favorites') body.append(renderSizeSection());
    if (mode==='outfits') body.append(renderCountSection());
  }
  function topHasChildren() { return categoryTree.some(top=>(top.children||[]).length); }
  function renderColorSection() {
    const section=document.createElement('section');
    section.className='uf-section';
    const title=document.createElement('h3');
    title.textContent='颜色';
    const tip=document.createElement('p');
    tip.className='note uf-tip';
    tip.textContent='可多选颜色。';
    const grid=document.createElement('div');
    grid.className='uf-colors';
    for (const name of Object.keys(colors)) {
      const b=document.createElement('button');
      b.type='button';
      b.className='uf-color';
      b.dataset.color=name;
      const sw=document.createElement('i');
      sw.style.background=colors[name];
      const text=document.createElement('span');
      text.textContent=name;
      b.append(sw,text);
      const sync=()=>{ const on=draft.colors.includes(name); b.classList.toggle('active',on); b.setAttribute('aria-pressed',String(on)); };
      b.onclick=()=>{
        if (draft.colors.includes(name)) draft.colors=draft.colors.filter(x=>x!==name);
        else draft.colors.push(name);
        sync(); updateCount();
      };
      sync();
      grid.append(b);
    }
    section.append(title,tip,grid);
    return section;
  }
  function renderSizeSection() {
    const section=document.createElement('section');
    section.className='uf-section';
    const title=document.createElement('h3');
    title.textContent='尺码';
    const label=document.createElement('label');
    label.className='uf-size-label';
    const input=document.createElement('input');
    input.id='yixuFilterSize';
    input.maxLength=24;
    input.placeholder='全部尺码（可输入自定义值）';
    input.value=draft.size || '';
    input.autocomplete='off';
    input.spellcheck=false;
    const list=document.createElement('datalist');
    list.id='yixuFilterSizeList';
    const sizes=[...new Set(state.items.map(item=>typeof item.size==='string'?item.size.trim():'').filter(Boolean))].sort((a,b)=>a.localeCompare(b,'zh'));
    for (const size of sizes) { const option=document.createElement('option'); option.value=size; list.append(option); }
    input.addEventListener('input',()=>{ draft.size=input.value; updateCount(); });
    label.append(input,list);
    const quick=document.createElement('div');
    quick.className='size-quick filter-size-quick';
    for (const size of sizes) {
      const b=document.createElement('button');
      b.type='button'; b.className='size-chip'; b.textContent=size;
      b.onclick=()=>{ draft.size=(draft.size===size?'':size); input.value=draft.size; updateCount(); };
      quick.append(b);
    }
    section.append(title,label,quick);
    return section;
  }
  function renderCountSection() {
    const section=document.createElement('section');
    section.className='uf-section';
    const title=document.createElement('h3');
    title.textContent='单品数量';
    const tip=document.createElement('p');
    tip.className='note uf-tip';
    tip.textContent='可多选单品数量；0 件用于纯图片搭配。';
    const row=document.createElement('div');
    row.className='uf-counts';
    for (const [key,label] of [['0','0 件（纯图片）'],['1','1 件'],['2','2 件'],['3','3 件'],['4','4 件'],['5+','5 件及以上']]) {
      const b=document.createElement('button');
      b.type='button'; b.className='uf-count'; b.dataset.count=key; b.textContent=label;
      const sync=()=>{ const on=draft.filterCounts.includes(key); b.classList.toggle('active',on); b.setAttribute('aria-pressed',String(on)); };
      b.onclick=()=>{
        if (draft.filterCounts.includes(key)) draft.filterCounts=draft.filterCounts.filter(x=>x!==key);
        else draft.filterCounts.push(key);
        sync(); updateCount();
      };
      sync(); row.append(b);
    }
    section.append(title,tip,row);
    return section;
  }
  closeBtn.onclick=()=>dialog.close();
  resetBtn.onclick=()=>{ clearFilterFields(draft, mode); renderBody(); updateCount(); };
  applyBtn.onclick=()=>{
    const result=cloneFilter(draft);
    if (typeof opts.onApply==='function') opts.onApply(result);
    dialog.close();
  };
  renderBody();
  body.scrollTop=0;
  updateCount();
  if (!dialog.open) dialog.showModal();
}
window.openYixuFilter = openYixuFilter;
window.renderYixuFilterTags = renderFilterTags;
window.yixuFilterHelpers = { cloneFilter, clearFilterFields, itemFilterMatch, outfitMatchesState, outfitLinked, filterIsActive };
const openNavButton=$('#openNav');
if(openNavButton) openNavButton.onclick=()=>nav(true);
const shadeButton=$('#shade');
const closeNavButton=$('#closeNav');
if(shadeButton) shadeButton.onclick=()=>nav(false);
if(closeNavButton) closeNavButton.onclick=()=>nav(false);
const searchToggle=$('#searchToggle');
if(searchToggle) searchToggle.onclick=()=>{
  const main=$('main');
  const open=!main.classList.contains('search-open');
  setSearchOpen(open);
  if(open) $('#query').focus();
};
document.querySelectorAll('#bottomNav [data-page]').forEach(buttonEntry=>{
  buttonEntry.onclick=()=>switchPage(buttonEntry.dataset.page);
});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape') {
    nav(false);
    const main=$('main');
    if(main && main.classList.contains('search-open')) setSearchOpen(false);
  }
});
ensureViewPicker();
syncViewMenu();
/* a41: 固定实时画布 + 独立可滚动工具区 + 可拖分隔条 + 可选全屏编辑 */
const editorShells = new WeakMap();
const EDITOR_FS_EXPAND = 'M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5';
const EDITOR_FS_COLLAPSE = 'M3 8h5V3M21 8h-5V3M3 16h5v5M21 16h-5v5';
function editorShellSvg(path) {
  return '<svg class="icon" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><path d="' + path + '"/></svg>';
}
window.YixuEditorShell = {
  init(dialog, config) {
    if (!dialog) return null;
    if (editorShells.has(dialog)) return editorShells.get(dialog);
    const cfg = config || {};
    const container = cfg.container || dialog.querySelector('.edit-body, #outfitEditorBody, .cutout-scroll, .crop-wrap');
    if (!container) return null;
    dialog.classList.add('editor-shell');
    container.classList.add('editor-split');
    if (cfg.ratio) container.style.setProperty('--split', cfg.ratio + '%');
    const canvasPane = document.createElement('div');
    canvasPane.className = 'editor-pane editor-canvas-pane';
    const toolsPane = document.createElement('div');
    toolsPane.className = 'editor-pane editor-tools-pane';
    const divider = document.createElement('div');
    divider.className = 'editor-divider';
    divider.tabIndex = 0;
    divider.setAttribute('role', 'separator');
    divider.setAttribute('aria-label', '拖动调整画布与工具区域比例');
    divider.setAttribute('aria-valuemin', '22');
    divider.setAttribute('aria-valuemax', '72');
    const passed = new Set();
    for (const node of cfg.canvasNodes || []) {
      if (!node) continue;
      passed.add(node);
      canvasPane.appendChild(node);
    }
    for (const node of cfg.toolsNodes || []) {
      if (!node) continue;
      passed.add(node);
      toolsPane.appendChild(node);
    }
    for (const child of [...container.children]) {
      if (passed.has(child) || child === canvasPane || child === toolsPane || child === divider) continue;
      toolsPane.appendChild(child);
    }
    const fsBtn = document.createElement('button');
    fsBtn.type = 'button';
    fsBtn.className = 'icon-btn editor-fs-btn';
    fsBtn.dataset.editorFullscreen = '';
    fsBtn.setAttribute('aria-label', '全屏编辑');
    fsBtn.setAttribute('aria-pressed', 'false');
    fsBtn.title = '全屏编辑';
    fsBtn.innerHTML = editorShellSvg(EDITOR_FS_EXPAND);
    const head = dialog.querySelector('.dialog-head');
    const closeBtn = head ? head.querySelector('[data-close]') : null;
    if (head) {
      if (closeBtn) {
        if (head.classList.contains('editor-topbar')) closeBtn.after(fsBtn);
        else head.insertBefore(fsBtn, closeBtn);
      }
      else head.appendChild(fsBtn);
    }
    const fsExit = document.createElement('button');
    fsExit.type = 'button';
    fsExit.className = 'editor-fs-exit';
    fsExit.hidden = true;
    fsExit.innerHTML = editorShellSvg(EDITOR_FS_COLLAPSE) + '<span>退出全屏</span>';
    canvasPane.appendChild(fsExit);
    container.replaceChildren(canvasPane, divider, toolsPane);
    const isRow = () => window.getComputedStyle(container).flexDirection === 'row';
    let ratio = 44;
    const clampRatio = value => Math.max(22, Math.min(72, value));
    const updateDividerAria = () => {
      divider.setAttribute('aria-orientation', isRow() ? 'vertical' : 'horizontal');
    };
    updateDividerAria();
    const applyRatio = value => {
      ratio = clampRatio(Number.isFinite(value) ? value : 44);
      container.style.setProperty('--split', ratio.toFixed(2) + '%');
      divider.setAttribute('aria-valuenow', String(Math.round(ratio)));
      if (cfg.onLayout) requestAnimationFrame(() => cfg.onLayout('split'));
    };
    applyRatio(cfg.ratio || 44);
    let drag = null;
    divider.addEventListener('pointerdown', event => {
      if (dialog.classList.contains('editor-fullscreen')) return;
      const rect = container.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      drag = { id: event.pointerId, rect, row: isRow() };
      divider.classList.add('dragging');
      dialog.classList.add('editor-resizing');
      try { divider.setPointerCapture(event.pointerId); } catch (e) { /* ignore */ }
      event.preventDefault();
    });
    divider.addEventListener('pointermove', event => {
      if (!drag || event.pointerId !== drag.id) return;
      const pct = drag.row
        ? (event.clientX - drag.rect.left) / drag.rect.width * 100
        : (event.clientY - drag.rect.top) / drag.rect.height * 100;
      applyRatio(pct);
      event.preventDefault();
    });
    const endDrag = event => {
      if (!drag) return;
      if (event && event.pointerId !== undefined && event.pointerId !== drag.id) return;
      drag = null;
      divider.classList.remove('dragging');
      dialog.classList.remove('editor-resizing');
      try {
        if (event && divider.hasPointerCapture && divider.hasPointerCapture(event.pointerId)) divider.releasePointerCapture(event.pointerId);
      } catch (e) { /* ignore */ }
      if (cfg.onLayout) cfg.onLayout('split-end');
    };
    divider.addEventListener('pointerup', endDrag);
    divider.addEventListener('pointercancel', endDrag);
    divider.addEventListener('lostpointercapture', () => endDrag(null));
    divider.addEventListener('keydown', event => {
      const back = isRow() ? 'ArrowLeft' : 'ArrowUp';
      const forward = isRow() ? 'ArrowRight' : 'ArrowDown';
      if (event.key === back) { event.preventDefault(); applyRatio(ratio - 4); }
      else if (event.key === forward) { event.preventDefault(); applyRatio(ratio + 4); }
    });
    const setFullscreen = on => {
      const active = Boolean(on);
      if (dialog.classList.contains('editor-fullscreen') === active) return;
      dialog.classList.toggle('editor-fullscreen', active);
      fsBtn.setAttribute('aria-pressed', String(active));
      fsBtn.setAttribute('aria-label', active ? '退出全屏' : '全屏编辑');
      fsBtn.title = active ? '退出全屏' : '全屏编辑';
      fsBtn.innerHTML = editorShellSvg(active ? EDITOR_FS_COLLAPSE : EDITOR_FS_EXPAND);
      fsExit.hidden = !active;
      if (cfg.onFullscreen) cfg.onFullscreen(active, { dialog, split: container, canvasPane, toolsPane, divider });
      const run = () => { if (cfg.onLayout) cfg.onLayout(active ? 'fullscreen' : 'normal'); };
      requestAnimationFrame(run);
      setTimeout(run, 140);
    };
    fsBtn.addEventListener('click', event => {
      event.stopPropagation();
      setFullscreen(!dialog.classList.contains('editor-fullscreen'));
    });
    fsExit.addEventListener('click', event => {
      event.stopPropagation();
      setFullscreen(false);
    });
    dialog.addEventListener('cancel', event => {
      if (dialog.classList.contains('editor-fullscreen')) {
        event.preventDefault();
        event.stopImmediatePropagation();
        setFullscreen(false);
      }
    }, true);
    dialog.addEventListener('keydown', event => {
      if (event.key === 'Escape' && dialog.classList.contains('editor-fullscreen')) {
        event.preventDefault();
        event.stopPropagation();
        setFullscreen(false);
      }
    }, true);
    dialog.addEventListener('close', () => {
      if (drag) endDrag(null);
      if (dialog.classList.contains('editor-fullscreen')) setFullscreen(false);
    });
    window.addEventListener('resize', () => {
      updateDividerAria();
      if (cfg.onLayout) cfg.onLayout('resize');
    });
    if (window.ResizeObserver) {
      const observer = new ResizeObserver(() => {
        updateDividerAria();
        if (cfg.onLayout) cfg.onLayout('resize');
      });
      observer.observe(canvasPane);
      observer.observe(toolsPane);
    }
    const shell = {
      dialog,
      split: container,
      canvasPane,
      toolsPane,
      divider,
      fsBtn,
      fsExit,
      applyRatio,
      layout(reason) {
        updateDividerAria();
        if (cfg.onLayout) cfg.onLayout(reason || 'layout');
      },
      setFullscreen,
      toggleFullscreen() { setFullscreen(!dialog.classList.contains('editor-fullscreen')); },
      isFullscreen() { return dialog.classList.contains('editor-fullscreen'); },
      config: cfg,
    };
    editorShells.set(dialog, shell);
    if (cfg.onLayout) requestAnimationFrame(() => cfg.onLayout('init'));
    return shell;
  },
  get(dialog) { return editorShells.get(dialog) || null; },
  exitFullscreen(dialog) {
    const shell = dialog ? editorShells.get(dialog) : null;
    if (shell && shell.isFullscreen()) {
      shell.setFullscreen(false);
      return true;
    }
    return false;
  },
  exitTopFullscreen() {
    const open = [...document.querySelectorAll('dialog[open].editor-fullscreen')];
    if (!open.length) return false;
    const dialog = open[open.length - 1];
    const shell = editorShells.get(dialog);
    if (shell) {
      shell.setFullscreen(false);
      return true;
    }
    dialog.classList.remove('editor-fullscreen');
    return true;
  },
};
window.addEventListener('yixu:close-drawer',()=>nav(false));
if (document.documentElement.dataset.iosGate === 'on') {
  // iOS Safari 首次引导期间不初始化衣橱数据库：让用户先从主屏幕独立窗口进入，
  // 避免 Safari 标签页与主屏幕应用存储隔离造成“数据不见了”的误会。
  window.yixuAppReady = Promise.resolve(false);
} else {
  window.yixuAppReady = reloadCategories().then(() => true).catch(error => {
    $('#count').textContent='';
    $('#empty').hidden=false;
    $('#empty h2').textContent=window.wardrobeStore?error.message:'请检查 storage.js 是否与网页放在同一文件夹内';
    $('#empty button').textContent='重新加载';
    $('#empty button').onclick=()=>location.reload();
    return false;
  });
}

/* a4：全局禁止网页本身双指/双击缩放；页面滚动与局部手势（搭配画布、抠图、裁剪、上身大图）保留 */
(function setupGlobalGestureGuards(){
  const localSelector = '.outfit-board, #outfitBoard, .outfit-piece, #cutoutViewport, #cutoutCanvas, #cutoutDialog .cutout-stage, #cropView, #cropImage, #wornViewerStage, .worn-viewer-stage, .worn-viewer-frame';
  const isLocalZoomTarget = target => Boolean(target && typeof target.closest === 'function' && target.closest(localSelector));
  let lastTap = 0, lastX = 0, lastY = 0;
  document.addEventListener('touchend', event => {
    // Rapid tool taps and local image gestures must still produce clicks.
    if (isLocalZoomTarget(event.target) || event.target.closest?.('button, a, input, textarea, select, label, [role="button"], [contenteditable]')) {
      lastTap = 0;
      return;
    }
    if (event.touches && event.touches.length) return;
    const changed = event.changedTouches;
    if (!changed || changed.length !== 1) return;
    const t = changed[0];
    const now = Date.now();
    if (now - lastTap <= 350 && Math.hypot(t.clientX - lastX, t.clientY - lastY) <= 36) {
      event.preventDefault();
      lastTap = 0;
    } else {
      lastTap = now; lastX = t.clientX; lastY = t.clientY;
    }
  }, { passive: false });
  document.addEventListener('touchstart', event => {
    if (event.touches && event.touches.length > 1 && !isLocalZoomTarget(event.target)) event.preventDefault();
  }, { passive: false });
  document.addEventListener('touchmove', event => {
    if (event.touches && event.touches.length > 1 && !isLocalZoomTarget(event.target)) event.preventDefault();
  }, { passive: false });
  const preventGesture = event => { if (event.cancelable) event.preventDefault(); };
  document.addEventListener('gesturestart', preventGesture, { passive: false });
  document.addEventListener('gesturechange', preventGesture, { passive: false });
  document.addEventListener('wheel', event => {
    if (event.ctrlKey && !isLocalZoomTarget(event.target)) {
      event.preventDefault();
      lastTap = 0;
    }
  }, { passive: false });
  document.addEventListener('dblclick', event => {
    if (event.cancelable && !isLocalZoomTarget(event.target)) event.preventDefault();
  }, { passive: false });
})();
