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

let categoryTree = [];
const state = {items:[], outfits:[], outfitGroups:[], outfitGroup:'', page:PAGE_ALL, typeId:'', color:'', size:'', query:''};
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
  if (state.page === PAGE_OUTFITS || state.page === PAGE_CALENDAR || state.page === PAGE_SETTINGS) {
    state.typeId = '';
    state.color = '';
    state.size = '';
  } else if (state.page !== PAGE_ALL && state.page !== PAGE_FAVORITES) {
    const top = topById(state.page);
    if (top) {
      if (state.typeId) {
        const found = subById(state.typeId);
        if (!found || found.top.id !== top.id) state.typeId = '';
      }
    } else {
      state.page = PAGE_ALL;
      state.typeId = '';
    }
  } else if (state.typeId && !subById(state.typeId)) {
    state.typeId = '';
  }
  if (state.color && !Object.prototype.hasOwnProperty.call(colors, state.color)) state.color = '';
  if (state.outfitGroup && !state.outfitGroups.some(group => group.id === state.outfitGroup)) state.outfitGroup = '';
}
function reset(page) {
  Object.assign(state,{
    page: page || PAGE_ALL,
    typeId:'', color:'', size:'', query:'', outfitGroup:''
  });
  reconcileState();
  $('#query').value='';
  $('#sort').selectedIndex=0;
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
  reset(next);
  render();
  if (!opts.keepScroll) window.scrollTo(0, 0);
}
window.setMainPage = page => switchPage(page);
window.switchMainPage = page => switchPage(page);
window.yixuHandleBack = () => {
  while (pageHistory.length) {
    const prev = pageHistory.pop();
    if (prev && prev !== state.page) {
      switchPage(prev, { fromBack: true });
      return true;
    }
  }
  return false;
};
function applyFilter(pageKey, typeId, color, size) {
  Object.assign(state,{
    page: pageKey || PAGE_ALL,
    typeId: typeId || '',
    color: color || '',
    size: (size || '').trim()
  });
  reconcileState();
  render();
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
    const number=document.createElement('small');
    link.append(number);
    link.onclick=()=>select(pageKey);
    wrap.append(link);
    navEntries.push({page:pageKey, link, number});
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
  if (state.typeId) {
    const found=subById(state.typeId);
    if (!found || item.type!==found.sub.name || item.category!==found.top.name) return false;
  }
  if (state.color && item.color!==state.color) return false;
  if (state.size && (typeof item.size === 'string' ? item.size.trim() : '') !== state.size) return false;
  if (state.query) {
    const careLabels=(item.care||[]).map(key=>{const found=(window.wardrobeStore.itemDetailSchema?.careOptions||[]).find(option=>option.key===key);return found?found.label:'';});
    const haystack=[item.name,item.category,item.type,item.color,item.note || '',item.careNote || '',...careLabels].join(' ').toLowerCase();
    if (!haystack.includes(state.query.toLowerCase().trim())) return false;
  }
  return true;
}
function card(item) {
  const el=document.createElement('article');
  el.className='card';
  const open=button('',null,()=>window.openItemDetail(item));
  open.className='open';
  open.innerHTML='<span class="picture"></span><span class="info"><strong></strong><span class="meta"></span><i class="swatch"></i></span>';
  open.firstChild.append(picture(window.wardrobeStore.itemImage ? window.wardrobeStore.itemImage(item) : item.photo));
  open.querySelector('strong').textContent=item.name;
  open.querySelector('.meta').textContent=item.category+' · '+item.type;
  const swatch=open.querySelector('.swatch');
  swatch.hidden=!item.color;
  swatch.style.background=colors[item.color];
  swatch.title=item.color;
  const like=button('', 'heart', async()=>{
    like.disabled=true;
    try {
      await window.wardrobeStore.save({...item,favorite:!item.favorite});
      item.favorite=!item.favorite;
      render();
    } catch (error) {
      like.disabled=false;
      toast(error.message);
    }
  });
  like.className='like';
  like.setAttribute('aria-pressed',item.favorite);
  like.title=(item.favorite?'取消收藏':'收藏')+'「'+item.name+'」';
  like.setAttribute('aria-label',like.title);
  el.append(open,like);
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
  const outfitsQuery=state.query.toLowerCase().trim();
  const visibleOutfits=state.outfits.filter(outfit=>(!outfitsQuery||outfit.name.toLowerCase().includes(outfitsQuery)) && (!state.outfitGroup||(outfit.groupIds||[]).includes(state.outfitGroup)));
  const items=state.items.filter(matches);
  const sort=$('#sort').selectedIndex;
  items.sort((a,b)=>sort===2 ? a.name.localeCompare(b.name,'zh') : (sort===0?-1:1)*(a.createdAt-b.createdAt));
  for (const {page,link,number} of navEntries) {
    number.textContent=page===PAGE_OUTFITS?state.outfits.length:state.items.filter(item=>onPage(item,page)).length;
    mark(link,page===state.page);
  }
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
  toolbar.hidden=!itemPage;
  $('#applied').hidden=!itemPage;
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
  $('#filter').classList.toggle('active',Boolean(state.typeId||state.color||state.size));
  $('#applied').replaceChildren();
  if (state.typeId) {
    const found=subById(state.typeId);
    if (found) {
      const b=button(found.sub.name,null,()=>{state.typeId='';render()});
      b.title=found.top.name+' · '+found.sub.name;
      b.insertAdjacentHTML('beforeend',icon('x'));
      $('#applied').append(b);
    }
  }
  if (state.color) {
    const b=button(state.color,null,()=>{state.color='';render()});
    b.insertAdjacentHTML('beforeend',icon('x'));
    $('#applied').append(b);
  }
  if (state.size) {
    const b=button('尺码：'+state.size,null,()=>{state.size='';render()});
    b.dataset.filter='size';
    b.title='尺码筛选：'+state.size;
    b.insertAdjacentHTML('beforeend',icon('x'));
    $('#applied').append(b);
  }
  const subnav=$('#subnav');
  subnav.replaceChildren();
  subnav.hidden=!pageTop||!pageTop.children.length;
  if (pageTop&&pageTop.children.length) {
    subnav.append(subnavButton('全部',null,!state.typeId,()=>{state.typeId='';render()}));
    for (const child of pageTop.children) {
      subnav.append(subnavButton(child.name,child.icon,state.typeId===child.id,()=>{
        state.typeId=state.typeId===child.id?'':child.id;
        render();
      }));
    }
  }
  $('#items').replaceChildren(...items.map(card));
  $('#empty').hidden=!!items.length;
  if (!items.length) {
    const filtered=state.typeId||state.color||state.size||state.query;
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
    if (!revealItem.id.startsWith('sample-') && $('#sort').selectedIndex===0 && state.items.every(x=>x.createdAt<=revealItem.createdAt)) window.scrollTo(0,0);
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
window.setOutfitGroupFilter = id => { state.outfitGroup = id || ''; render(); };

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
$('#sort').onchange=render;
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
for(const id of ['grid','list']) {
  $('#'+id).onclick=()=>{
    $('#items').classList.toggle('list',id==='list');
    mark($('#grid'),id==='grid');
    mark($('#list'),id==='list');
  };
}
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
