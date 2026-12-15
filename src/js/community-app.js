(() => {
  'use strict';
  const $ = (s, root = document) => root.querySelector(s);
  let page = document.body.dataset.page;
  let params = new URLSearchParams(location.search);
  let user, rail, topbar, breadcrumbPage, layout, main, aside, closeRailFn, feed, more, preferences, toastTimer, feedVersion = 0, routeVersion = 0, asideLoaded = false, routeCleanups = [];
  const COMMUNITY_ROUTES = new Set(['community', 'messages', 'community-profile', 'insights', 'personalisation', 'settings', 'single-post', 'create-post']);
  const PAGE_META = {
    community: { title: 'MEDeLIFE Community — Connect, learn, and share', crumb: 'Community' },
    saved: { title: 'Saved posts — MEDeLIFE Community', crumb: 'Saved posts' },
    messages: { title: 'Messages — MEDeLIFE Community', crumb: 'Messages' },
    'community-profile': { title: 'Profile — MEDeLIFE Community', crumb: 'My profile' },
    insights: { title: 'Your insights — MEDeLIFE Community', crumb: 'Your insights' },
    personalisation: { title: 'Personalisation — MEDeLIFE Community', crumb: 'Personalisation' },
    settings: { title: 'Settings & privacy — MEDeLIFE Community', crumb: 'Settings & privacy' },
    'single-post': { title: 'Discussion — MEDeLIFE Community', crumb: 'Discussion' },
    'create-post': { title: 'Create post — MEDeLIFE Community', crumb: 'Create post' }
  };
  const state = {
    sort: ['foryou','recent','trending'].includes(params.get('sort')) ? params.get('sort') : 'foryou',
    filter: params.get('tab') === 'saved' ? 'saved' : (['all','following','questions','articles'].includes(params.get('filter')) ? params.get('filter') : 'all'),
    topic: params.get('topic') || '',
    profile: '',
    cursor: null
  };
  const paths = {
    home:'M3 10 12 3l9 7v10H3Z M9 20v-7h6v7', community:'M4 4h16v12H9l-5 4Z M8 8h8 M8 12h5',
    search:'M21 21l-5-5 M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0', heart:'M20.8 4.6c-2-2.1-5.3-1.5-7.1.3L12 6.6l-1.7-1.7C8.5 3.1 5.2 2.5 3.2 4.6c-2.2 2.4-1.4 5.9.6 7.9L12 21l8.2-8.5c2-2 2.8-5.5.6-7.9Z',
    bookmark:'M6 3h12v18l-6-4-6 4Z', settings:'M4 6h16 M4 12h16 M4 18h16 M8 3v6 M16 9v6 M9 15v6',
    chart:'M4 3v17h17 M8 15v-4 M13 15V7 M18 15v-8', user:'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M4 21v-2a8 8 0 0 1 16 0v2',
    bell:'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9 M10 21h4', plus:'M12 5v14 M5 12h14',
    arrow:'M5 12h14 M14 7l5 5-5 5', close:'M6 6l12 12 M6 18 18 6', check:'M5 12l4 4L19 6',
    verified:'m12 2 3 2 4 1 1 4 2 3-2 3-1 4-4 1-3 2-3-2-4-1-1-4-2-3 2-3 1-4 4-1Z M8 12l3 3 5-6',
    clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M12 7v5l3 2', trend:'m3 17 6-6 4 4 8-10 M15 5h6v6',
    spark:'m12 3 2 6 7 3-7 2-2 7-2-7-7-2 7-3Z', more:'M5 12h.01 M12 12h.01 M19 12h.01',
    share:'M8 12 20 4 M13 4h7v7 M9 5H4v15h15v-5', menu:'M4 6h16 M4 12h16 M4 18h16',
    lock:'M6 10h12v11H6Z M8 10V6a4 4 0 0 1 8 0v4', sun:'M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l2 2 M17 17l2 2 M5 19l2-2 M17 7l2-2 M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
    leaf:'M20 3C9 2 3 8 6 15c5 7 14 0 14-12Z M4 21l12-13', logout:'M9 3H4v18h5 M10 12h11 M17 8l4 4-4 4', image:'M3 3h18v18H3Z M3 17l6-6 4 4 3-3 5 5 M15 7h.01',
    camera:'M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2Z M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z'
  };
  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (value === undefined || value === null) continue;
      if (key === 'class') node.className = value;
      else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else if (key === 'text') node.textContent = value;
      else if (key in node && !key.startsWith('aria')) node[key] = value;
      else node.setAttribute(key, value);
    }
    children.flat().forEach(child => { if (child !== null && child !== undefined) node.append(child instanceof Node ? child : String(child)); });
    return node;
  }
  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox','0 0 24 24'); svg.setAttribute('class','icon'); svg.setAttribute('aria-hidden','true');
    const p = document.createElementNS(svg.namespaceURI,'path'); p.setAttribute('d', paths[name] || paths.community); svg.append(p); return svg;
  }
  function pharmacyBadgeIcon() {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', 'icon icon--pharmacy-plus');
    svg.setAttribute('aria-hidden', 'true');
    const ring = document.createElementNS(svg.namespaceURI, 'circle');
    ring.setAttribute('cx', '12'); ring.setAttribute('cy', '12'); ring.setAttribute('r', '10');
    ring.setAttribute('class', 'pharmacy-badge-ring');
    const plus = document.createElementNS(svg.namespaceURI, 'path');
    plus.setAttribute('d', 'M10.25 6.5h3.5v3.75H17.5v3.5h-3.75V17.5h-3.5v-3.75H6.5v-3.5h3.75z');
    plus.setAttribute('class', 'pharmacy-badge-cross');
    svg.append(ring, plus);
    return svg;
  }
  function button(label, action, cls = 'button', glyph) {
    return el('button', {type:'button', class:cls, onclick:async e => {
      const b = e.currentTarget; if (b.disabled) return;
      b.disabled = true;
      try { await action(e); } catch (error) { toast(error.message); } finally { b.disabled = b.dataset.locked === 'true'; }
    }}, glyph ? icon(glyph) : null, label);
  }
  function iconButton(label, glyph, action) { const b = button('',action,'icon-button',glyph); b.setAttribute('aria-label',label); b.title=label; return b; }
  function plain(value) {
    // Existing records contain escaped rich HTML. Render all content as inert text.
    const t = document.createElement('textarea'); t.innerHTML = String(value ?? '');
    return t.value.replace(/<[^>]*>/g,'');
  }
  function countWords(str) {
    const trimmed = (str || '').trim();
    if (!trimmed) return 0;
    const cjkMatches = trimmed.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu) || [];
    const nonCjk = trimmed.replace(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu, ' ');
    const words = nonCjk.trim().split(/\s+/).filter(Boolean);
    return words.length + Math.ceil(cjkMatches.length / 1.6);
  }
  function media(path) {
    if (!path || typeof path !== 'string') return '';
    if (/^uploads\/[a-zA-Z0-9_./-]+$/.test(path) && !path.includes('..')) return 'api/file.php?path='+encodeURIComponent(path);
    if (/^api\/file\.php\?path=/.test(path)) return path;
    return '';
  }
  const DEFAULT_COVER_ID = 'horizon-teal';
  const SYSTEM_COVERS = [
    { id: 'horizon-teal', label: 'Calm Horizon', url: 'covers/horizon-teal.svg' },
    { id: 'pulse-crimson', label: 'Care & Vitality', url: 'covers/pulse-crimson.svg' },
    { id: 'dawn-amber', label: 'Morning Sanctuary', url: 'covers/dawn-amber.svg' },
    { id: 'twilight-slate', label: 'Evening Calm', url: 'covers/twilight-slate.svg' },
    { id: 'botanical-mint', label: 'Botanical Balance', url: 'covers/botanical-mint.svg' },
  ];
  function coverUrl(value) {
    if (typeof value === 'string' && value.startsWith('preset:')) {
      const match = SYSTEM_COVERS.find(c => c.id === value.slice(7));
      if (match) return match.url;
    }
    const uploaded = media(value);
    if (uploaded) return uploaded;
    return 'covers/' + DEFAULT_COVER_ID + '.svg';
  }
  function applyCoverImage(imgEl, value) {
    const fallback = 'covers/' + DEFAULT_COVER_ID + '.svg';
    imgEl.onerror = () => {
      imgEl.onerror = null;
      if (!imgEl.getAttribute('src').endsWith(fallback)) imgEl.setAttribute('src', fallback);
    };
    imgEl.setAttribute('src', coverUrl(value));
  }
  function avatar(name, path, size='') {
    const a=el('span',{class:('avatar '+size).trim()});
    const url=media(path) || 'avatar-placeholder.svg';
    const img=el('img',{src:url,alt:'',loading:'lazy'});
    img.onerror=()=>{img.onerror=null;if(!img.getAttribute('src').endsWith('avatar-placeholder.svg'))img.setAttribute('src','avatar-placeholder.svg');};
    a.append(img);
    return a;
  }
  function syncOwnAvatars(path) {
    user.community_pic = path || null;
    const targets = [
      ['.rail-footer .mini-user .avatar', 'small'],
      ['.topbar .header-actions a[aria-label="Your profile"] .avatar', 'small'],
      ['.composer > .avatar', ''],
      ['.profile-avatar-edit .avatar', 'large'],
    ];
    targets.forEach(([selector, size]) => {
      const node = document.querySelector(selector);
      if (node) node.replaceWith(avatar(user.name, user.community_pic, size));
    });
  }
  function buildLogoMark() {
    const logo=document.createElementNS('http://www.w3.org/2000/svg','svg');
    logo.setAttribute('viewBox','0 0 40 40');logo.setAttribute('width','30');logo.setAttribute('height','30');logo.setAttribute('class','brand-mark');logo.setAttribute('aria-hidden','true');
    [['path',{d:'M 13 7 A 4 4 0 0 1 17 3 H 22 A 4 4 0 0 1 26 7 V 8.2 C 26 11.3 23.9 13.6 21.1 13.6 A 6.5 6.5 0 1 0 26.4 18.9 Q 26.7 18.5 27.6 18.5 H 33.2 A 3.8 3.8 0 0 1 37 22.3 V 23.2 A 3.8 3.8 0 0 1 33.2 27 H 27 V 33 A 4 4 0 0 1 23 37 H 17 A 4 4 0 0 1 13 33 V 27 H 7 A 4 4 0 0 1 3 23 V 17 A 4 4 0 0 1 7 13 H 13 V 7 Z',fill:'#c43b35'}],
     ['circle',{cx:20,cy:20,r:3.1,fill:'#258354'}],
     ['path',{d:'M 20 20 L 27.5 12.5',fill:'none',stroke:'#258354','stroke-width':3,'stroke-linecap':'round'}],
     ['path',{d:'M 25.5 10.2 C 25.5 6.5 28.5 3.5 32.2 3.5 H 35.5 A 1.5 1.5 0 0 1 37 5 V 8.3 C 37 12 34 15 30.3 15 H 27 A 1.5 1.5 0 0 1 25.5 13.5 Z',fill:'#258354'}]].forEach(([tag,attrs])=>{
      const node=document.createElementNS(logo.namespaceURI,tag);
      Object.entries(attrs).forEach(([key,value])=>node.setAttribute(key,value));logo.append(node);
    });
    return logo;
  }
  function toast(message, actionLabel, actionFn) {
    const t=$('#toast'); t.replaceChildren(String(message ?? ''));
    if (actionLabel && typeof actionFn === 'function') {
      t.append(' ', button(actionLabel, async () => { clearTimeout(toastTimer); t.replaceChildren(); await actionFn(); }, 'button small'));
    }
    clearTimeout(toastTimer); toastTimer=setTimeout(()=>t.replaceChildren(),4500);
  }
  function pendingLikesKey(){return 'medelife_pending_likes_'+(user?.uid||'guest');}
  function readPendingLikes(){
    try{const raw=localStorage.getItem(pendingLikesKey());const parsed=raw?JSON.parse(raw):{};return parsed&&typeof parsed==='object'?parsed:{};}
    catch{return{};}
  }
  function writePendingLikes(map){
    try{
      if(!Object.keys(map).length)localStorage.removeItem(pendingLikesKey());
      else localStorage.setItem(pendingLikesKey(),JSON.stringify(map));
    }catch{}
  }
  function getPendingLikeState(kind,id){
    const map=readPendingLikes();
    const key=kind+':'+String(id);
    return Object.prototype.hasOwnProperty.call(map,key)?Boolean(map[key]):null;
  }
  function applyOptimisticPendingLike(kind,id,item){
    const pending=getPendingLikeState(kind,id);
    if(pending===null)return;
    const serverLiked=Boolean(item.liked_by_user);
    if(serverLiked!==pending){
      item.likes_count=Math.max(0,Number(item.likes_count||0)+(pending?1:-1));
      item.liked_by_user=pending;
    }
  }
  let flushingPendingLikes=false;
  async function syncPendingLike(kind,id,desiredLiked,onServerReject=null){
    const key=kind+':'+String(id);
    const map=readPendingLikes();
    map[key]=Boolean(desiredLiked);
    writePendingLikes(map);
    if(typeof navigator!=='undefined'&&navigator.onLine===false)return;
    try{
      const action=kind==='post'?'like':'like_comment';
      const payload=kind==='post'?{postId:id,desired:desiredLiked?'1':'0'}:{commentId:id,desired:desiredLiked?'1':'0'};
      await api(action,payload,'POST');
      const latest=readPendingLikes();
      if(Object.prototype.hasOwnProperty.call(latest,key)&&Boolean(latest[key])===Boolean(desiredLiked)){
        delete latest[key];
        writePendingLikes(latest);
      }
    }catch(err){
      if(err&&err.status>=400&&err.status<500){
        const latest=readPendingLikes();
        delete latest[key];
        writePendingLikes(latest);
        if(typeof onServerReject==='function')onServerReject(err);
        else toast(err.message||'Unable to update reaction.');
      }
    }
  }
  async function flushPendingLikes(){
    if(flushingPendingLikes||!user||user.role==='guest')return;
    if(typeof navigator!=='undefined'&&navigator.onLine===false)return;
    const entries=Object.entries(readPendingLikes());
    if(!entries.length)return;
    flushingPendingLikes=true;
    try{
      for(const [key,desired] of entries){
        if(typeof navigator!=='undefined'&&navigator.onLine===false)break;
        const [kind,id]=key.split(':');
        if(!kind||!id)continue;
        await syncPendingLike(kind,Number(id)||id,Boolean(desired));
      }
    }finally{
      flushingPendingLikes=false;
    }
  }
  if(typeof window!=='undefined'){
    window.addEventListener('online',()=>flushPendingLikes());
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&navigator.onLine!==false)flushPendingLikes();});
  }
  async function api(action, data={}, method='GET', endpoint='community.php') {
    let url='api/'+endpoint, options={cache:'no-store'};
    if (method==='GET') url+='?'+new URLSearchParams({action,...data});
    else {
      const body=data instanceof FormData?data:new FormData();
      if (!(data instanceof FormData)) Object.entries(data).forEach(([k,v])=>body.append(k,typeof v==='object'?JSON.stringify(v):String(v)));
      body.set('action',action); options={...options,method:'POST',body};
    }
    const response=await fetch(url,options); let result;
    try { result=await response.json(); } catch { throw new Error('The service returned an unexpected response. Please try again.'); }
    if (!response.ok || result.status==='error') {
      if (response.status===401) location.href='login';
      const error=new Error(result.message||'Unable to complete this request.');error.status=response.status;throw error;
    }
    return result;
  }
  function memberOnly() { if (user.role==='guest') { location.href='login?mode=register'; return false; } return true; }
  function modal(title) {
    document.querySelectorAll('dialog.notif-dialog[open]').forEach(d => d.close());
    const dialog=el('dialog',{'aria-label':title});
    const body=el('div',{class:'dialog-body'});
    dialog.append(el('div',{class:'dialog-header'},el('h2',{},title),iconButton('Close dialog','close',()=>dialog.close())),body);
    dialog.addEventListener('click',e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();}});
    dialog.addEventListener('close',()=>dialog.remove()); document.body.append(dialog); dialog.showModal(); return {dialog,body};
  }
  function field(label, tag='input', attrs={}) { const input=el(tag,attrs); return {input,node:el('label',{class:'field'},el('span',{},label),input)}; }
  function heading(title, description, eyebrow='YOUR COMMUNITY') { return el('div',{class:'page-heading'},el('div',{class:'eyebrow'},eyebrow),el('h1',{},title),el('p',{},description)); }
  function empty(title, text, action) { return el('section',{class:'card empty'},el('span',{class:'empty-icon'},icon('leaf')),el('h2',{},title),el('p',{},text),action); }
  function route(name) { return name==='community-profile'?'community-profile?uid='+encodeURIComponent(user.uid):name; }
  function dashboard() { return user.role==='admin'?'admin/admin_dashboard.php':(user.role==='guest'?'patient':user.role)+'-dashboard'; }
  function parseCommunityUrl(href) {
    try {
      const url = new URL(href, location.href);
      if (url.origin !== location.origin) return null;
      const slug = url.pathname.replace(/^.*\//, '').replace(/\.html$/i, '') || 'community';
      if (!COMMUNITY_ROUTES.has(slug)) return null;
      return { url, slug };
    } catch { return null; }
  }
  function syncRouteMeta() {
    const isSaved = page === 'community' && state.filter === 'saved';
    const meta = PAGE_META[isSaved ? 'saved' : page] || PAGE_META.community;
    document.title = meta.title;
    document.body.dataset.page = page;
    if (breadcrumbPage) breadcrumbPage.textContent = meta.crumb;
    if (rail) {
      rail.querySelectorAll('nav a').forEach(a => {
        const href = a.getAttribute('href') || '';
        const isSavedLink = href.includes('tab=saved');
        const parsed = parseCommunityUrl(href);
        const linkPage = parsed ? parsed.slug : href;
        const active = isSavedLink
          ? (page === 'community' && state.filter === 'saved')
          : (page === linkPage && !(linkPage === 'community' && state.filter === 'saved'));
        a.classList.toggle('active', active);
        if (active) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
      });
    }
    if (layout) {
      layout.classList.toggle('wide', page === 'messages');
      if (page === 'messages') aside.remove();
      else {
        if (!aside.isConnected) layout.append(aside);
        if (!asideLoaded) { asideLoaded = true; renderAside(); }
      }
    }
  }
  async function renderCurrentRoute() {
    const myRoute = ++routeVersion;
    closeSearchDropdown();
    while (routeCleanups.length) {
      try { routeCleanups.pop()(); } catch {}
    }
    if (state.feedObserver) { state.feedObserver.disconnect(); state.feedObserver = null; }
    syncRouteMeta();
    main.replaceChildren();
    try {
      if (page === 'community') { initFeed(); if (params.get('action') === 'search') openSearch(); }
      else if (page === 'community-profile') await profilePage();
      else if (page === 'personalisation') await personalisationPage();
      else if (page === 'settings') await settingsPage();
      else if (page === 'insights') await insightsPage();
      else if (page === 'messages') await messagesPage();
      else if (page === 'create-post') await createPostPage();
      else if (page === 'single-post') {
        const r = await api('get_single_post', { postId: params.get('id') || params.get('postId') });
        if (myRoute !== routeVersion) return;
        main.append(heading('One conversation. Shared support.', 'A place to listen, learn and help each other.'), el('a', { href: 'community', class: 'quiet' }, '← Back to the community'));
        const card = postCard(r.post);
        main.append(card);
        await openComments(r.post, card);
      }
      if (myRoute !== routeVersion) return;
      if (user.role !== 'guest' && ['community', 'community-profile', 'single-post'].includes(page)) startReadingPreferences();
    } catch (e) {
      if (myRoute !== routeVersion) return;
      main.replaceChildren(empty('We couldn’t open this page.', e.message, button('Try again', () => renderCurrentRoute(), 'button primary')));
    }
  }
  function navigate(href, push = true) {
    const parsed = parseCommunityUrl(href);
    if (!parsed) { location.href = href; return; }
    document.querySelectorAll('dialog[open]').forEach(d => d.close());
    if (closeRailFn) closeRailFn();
    const nextUrl = parsed.url.pathname + parsed.url.search;
    if (push && nextUrl !== location.pathname + location.search) history.pushState(null, '', nextUrl);
    page = parsed.slug;
    params = new URLSearchParams(parsed.url.search);
    state.filter = (page === 'community' && params.get('tab') === 'saved') ? 'saved' : 'all';
    state.topic = params.get('topic') || '';
    state.profile = '';
    state.cursor = null;
    window.scrollTo({ top: 0, behavior: 'auto' });
    renderCurrentRoute();
  }
  function shell() {
    rail=el('aside',{class:'rail','aria-label':'Community navigation'});
    rail.append(el('a',{class:'brand',href:dashboard(),'aria-label':'MEDeLIFE dashboard'},buildLogoMark(),el('span',{class:'brand-wordmark'},el('span',{class:'brand-med'},'MED'),el('span',{class:'brand-e'},'e'),el('span',{class:'brand-life'},'LIFE'))));
    const nav=el('nav'); rail.append(el('div',{class:'nav-caption'},'YOUR SPACE'),nav);
    [['community','Community','community'],['messages','Messages','community'],['community-profile','My profile','user']].forEach(([r,t,i])=>nav.append(el('a',{href:route(r),class:page===r&&!(r==='community'&&state.filter==='saved')?'active':'','aria-current':page===r&&!(r==='community'&&state.filter==='saved')?'page':null},icon(i),t)));
    rail.append(el('hr'),el('div',{class:'nav-caption'},'MAKE IT YOURS'));
    const nav2=el('nav'); rail.append(nav2);
    [['insights','Your insights','chart'],['community?tab=saved','Saved posts','bookmark'],['personalisation','Personalisation','settings'],['settings','Settings & privacy','lock']].forEach(([r,t,i])=>nav2.append(el('a',{href:r,class:(page===r||(page==='community'&&r.includes('saved')&&state.filter==='saved'))?'active':'','aria-current':(page===r||(page==='community'&&r.includes('saved')&&state.filter==='saved'))?'page':null},icon(i),t)));
    const footer=el('div',{class:'rail-footer'},el('a',{class:'button small',href:dashboard()},icon('arrow'),'Health dashboard'),el('p',{class:'footer-note'},'A space to connect. A community that cares.'),el('a',{class:'mini-user',href:route('community-profile')},avatar(user.name,user.community_pic,'small'),el('span',{},el('span',{class:'author-name'},el('strong',{},user.name),verifiedBadge(user.role,user.is_verified)),el('small',{},user.role==='guest'?'Browsing as a guest':'Your community profile')))); rail.append(footer);
    const menu=iconButton('Toggle navigation','menu',()=>{rail.classList.toggle('open');menu.setAttribute('aria-expanded',rail.classList.contains('open'));}); menu.classList.add('mobile-menu'); menu.setAttribute('aria-expanded','false');
    const searchWrap=buildGlobalSearch();
    const notifications=iconButton('Notifications','bell',openNotifications); notifications.id='notifications-button';
    notifications.setAttribute('aria-expanded','false');
    notifications.setAttribute('aria-controls','notif-dialog');
    breadcrumbPage=el('strong',{},'Community');
    topbar=el('header',{class:'topbar'},menu,el('div',{class:'breadcrumb'},'Your health',el('span',{},' / '),breadcrumbPage),searchWrap,el('div',{class:'header-actions'},notifications,el('a',{href:route('community-profile'),'aria-label':'Your profile'},avatar(user.name,user.community_pic,'small'))));
    main=el('main',{class:'main',id:'main',tabIndex:-1}); aside=el('aside',{class:'aside','aria-label':'Community resources'});
    layout=el('div',{class:'layout'+(['messages'].includes(page)?' wide':'')},main);
    $('#app').replaceChildren(rail,topbar,layout);
    closeRailFn=()=>{rail.classList.remove('open');menu.setAttribute('aria-expanded','false');};
    document.addEventListener('click',e=>{
      const notifDialog=document.querySelector('dialog.notif-dialog[open]');
      if(notifDialog){
        const path=typeof e.composedPath==='function'?e.composedPath():[];
        const insideNotif=path.length?path.includes(notifDialog)||path.includes(notifications):(notifDialog.contains(e.target)||notifications.contains(e.target));
        if(!insideNotif)notifDialog.close();
      }
      if(rail.classList.contains('open')&&!rail.contains(e.target)&&!menu.contains(e.target))closeRailFn();
      if(e.defaultPrevented||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
      const link=e.target.closest('a[href]');
      if(!link||link.target||link.hasAttribute('download'))return;
      const href=link.getAttribute('href');
      if(parseCommunityUrl(href)){e.preventDefault();navigate(href);}
    });
    window.addEventListener('popstate',()=>navigate(location.pathname+location.search,false));
    document.addEventListener('keydown',e=>{
      if(e.key==='Escape'){
        const notifDialog=document.querySelector('dialog.notif-dialog[open]');
        if(notifDialog){notifDialog.close();notifications.focus();return;}
        closeRailFn();menu.focus();
      }
    });
    updateBadge();
  }
  async function renderAside() {
    if (!aside) return;
    const topics=el('div');
    aside.replaceChildren(el('section',{class:'card'},el('h3',{},icon('trend'),'Around the community'),topics),el('section',{class:'card tip'},el('div',{class:'tip-icon'},icon('leaf')),el('h3',{},'Your experience matters.'),el('p',{},'A question you ask today could help someone feel less alone tomorrow.'),button('Start a conversation',()=>{if(memberOnly())navigate('create-post');},'button small','plus')),el('section',{class:'card'},el('h3',{},icon('lock'),'A thoughtful space'),el('p',{},'Be kind. Respect privacy. Share experiences without sharing personal medical records.'),el('p',{},'Community discussions are for support and learning. For personal medical advice, speak with your clinician.')),el('div',{class:'links'},el('a',{href:'community-policy'},'Community policy'),el('a',{href:'settings'},'Your controls'),el('span',{},'© MEDeLIFE')));
    try {
      const data=await api('get_topics');
      if (!data.length) topics.append(el('p',{class:'quiet'},'Topics appear here as the community starts sharing.'));
      data.forEach(t=>topics.append(button('',()=>{navigate('community?topic='+encodeURIComponent(t.tag));},'topic-row')));
      [...topics.querySelectorAll('button')].forEach((b,i)=>b.append(el('span',{class:'topic-symbol'},'#'),el('span',{},el('strong',{},data[i].tag),el('small',{},data[i].count+' recent discussions'))));
      topics.append(el('a',{href:'personalisation',class:'quiet'},'Choose topics for your feed →'));
    } catch { topics.append(el('p',{class:'quiet'},'Topics are temporarily unavailable.')); }
  }
  function initFeed(container=main, profile='') {
    state.profile=profile; state.cursor=null;
    if (!profile) {
      if (state.filter==='saved') container.append(heading('Saved for a little later.','Your private collection of useful conversations.'));
      else {
        const art=el('div',{class:'hero-art'});
        // Decorative vector is authored locally, with no external image requests.
        art.innerHTML='<svg viewBox="0 0 120 120" fill="none" aria-hidden="true"><circle cx="60" cy="60" r="54" stroke="currentColor" stroke-opacity=".16"/><circle cx="60" cy="60" r="40" fill="currentColor" fill-opacity=".06"/><path d="M34 74c-8-25 7-38 26-30 19-8 34 5 26 30L60 92 34 74Z" stroke="currentColor" stroke-width="1.6"/><path d="M27 62h20l8-16 9 30 9-14h20" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M91 27v12M85 33h12" stroke="currentColor" stroke-width="1.5"/></svg>';
        container.append(el('section',{class:'hero'},el('div',{},el('div',{class:'eyebrow'},'BETTER HEALTH, TOGETHER'),el('h1',{},'A little support.',el('br'),'A healthier you.'),el('p',{},'Ask questions, share what helps, and find people who understand. You belong here.')),art));
        container.append(el('section',{class:'card composer'},avatar(user.name,user.community_pic),button('What’s on your mind today?',()=>{if(memberOnly())navigate('create-post');},'composer-prompt'),button('Create post',()=>{if(memberOnly())navigate('create-post');},'button primary','plus')));
      }
    }
    const tabs=el('div',{class:'tabs','aria-label':'Feed order'});
    [['foryou','For you','spark'],['recent','Latest','clock'],['trending','Trending','trend']].forEach(([mode,label,glyph])=>{const b=button(label,()=>{state.sort=mode;if(window.syncUrlState&&!profile)window.syncUrlState({sort:mode==='foryou'?null:mode});[...tabs.children].forEach(x=>{x.classList.toggle('active',x===b);x.setAttribute('aria-pressed',x===b);});return loadFeed(true);},mode===state.sort?'active':'',glyph);b.setAttribute('aria-pressed',mode===state.sort);tabs.append(b);});
    if (!profile && state.filter!=='saved') container.append(tabs);
    const description=el('span',{id:'feed-explanation'},state.filter==='saved'?'Only you can see your saved collection':'Good conversations, chosen for you');
    const select=el('select',{'aria-label':'Filter discussions',onchange:()=>{state.filter=select.value;if(window.syncUrlState&&!profile)window.syncUrlState({filter:select.value==='all'?null:select.value});loadFeed(true);}});
    [['all','All discussions'],['following','People you follow'],['questions','Questions'],['articles','Doctor articles']].forEach(([v,t])=>select.append(el('option',{value:v},t)));
    if(!profile&&state.filter!=='saved')select.value=state.filter;
    const toolbar=el('div',{class:'feed-tools'},description); if(!profile&&state.filter!=='saved')toolbar.append(select); container.append(toolbar);
    if (state.topic) container.append(el('div',{class:'notice'},'Showing #'+state.topic+' ',el('a',{href:'community'},'Clear topic')));
    feed=el('div',{'aria-live':'polite','aria-busy':'false'});
    more=el('div',{class:'feed-sentinel','aria-live':'polite'});
    more.hidden=true;
    container.append(feed,more);
    if(state.feedObserver)state.feedObserver.disconnect();
    state.feedObserver=new IntersectionObserver(entries=>{
      if(entries.some(e=>e.isIntersecting)&&state.cursor&&feed.getAttribute('aria-busy')!=='true'){
        loadFeed(false);
      }
    },{rootMargin:'360px 0px'});
    state.feedObserver.observe(more);
    loadFeed(true);
  }
  async function loadFeed(reset) {
    if(!reset&&(!state.cursor||feed.getAttribute('aria-busy')==='true'))return;
    const version=++feedVersion, target=feed, moreSentinel=more;
    if(reset){state.cursor=null;target.replaceChildren(el('div',{class:'card skeleton','aria-label':'Loading discussions'}));moreSentinel.hidden=true;moreSentinel.replaceChildren();}
    else{moreSentinel.hidden=false;moreSentinel.replaceChildren(el('div',{class:'feed-scroll-loader quiet'},'Loading more conversations…'));}
    target.setAttribute('aria-busy','true');
    try {
      const data=await api('get_feed',{sort:state.sort,filter:state.filter,profileUid:state.profile,topic:state.topic,...(!reset&&state.cursor?{cursor:state.cursor}:{})});
      if(version!==feedVersion)return;
      if(reset)target.replaceChildren();
      data.posts.forEach(p=>target.append(postCard(p)));
      state.cursor=data.next_cursor;
      moreSentinel.replaceChildren();
      moreSentinel.hidden=!state.cursor;
      if(!target.children.length)target.append(empty(state.filter==='saved'?'Keep the useful conversations.':'There’s room for a new conversation.',state.filter==='saved'?'Tap the bookmark on any post to find it here later.':'No discussions match this view yet. Try another topic or start one yourself.',button('Back to the community',()=>navigate('community'),'button','arrow')));
      const explanation=$('#feed-explanation');if(explanation&&!state.profile&&state.filter!=='saved')explanation.textContent=state.sort==='recent'?'Newest conversations first':state.sort==='trending'?'Recent conversations with growing engagement':'Your topics, people you follow, and fresh perspectives';
    } catch(e) { if(version!==feedVersion)return; moreSentinel.replaceChildren(); if(reset)target.replaceChildren(empty('We couldn’t load your feed.',e.message,button('Try again',()=>loadFeed(true),'button primary')));else toast(e.message); }
    finally { if(version===feedVersion)target.setAttribute('aria-busy','false'); }
  }
  function relativeTime(date) {
    const d=new Date(date.includes('T')?date:date.replace(' ','T')+'Z'); const minutes=Math.max(0,Math.floor((Date.now()-d)/60000));
    if(!Number.isFinite(minutes))return '';if(minutes<1)return 'Just now';if(minutes<60)return minutes+'m ago';if(minutes<1440)return Math.floor(minutes/60)+'h ago';if(minutes<10080)return Math.floor(minutes/1440)+'d ago';return d.toLocaleDateString(undefined,{month:'short',day:'numeric'});
  }
  function verifiedBadge(role, verified) {
    if (!Number(verified)) return null;
    if (role === 'doctor') {
      return el('span', { class: 'verified verified--doctor', title: 'Verified doctor', 'aria-label': 'Verified doctor' }, icon('verified'));
    }
    if (role === 'pharmacy') {
      return el('span', { class: 'verified verified--pharmacy', title: 'Verified pharmacy', 'aria-label': 'Verified pharmacy' }, pharmacyBadgeIcon());
    }
    return el('span', { class: 'verified verified--patient', title: 'Identity verified', 'aria-label': 'Identity verified' }, icon('verified'));
  }
  function memberRoleLabel(role, verified, isAnonymous = false, verifiedSuffix = '') {
    if (isAnonymous) return 'Anonymous';
    if (role === 'doctor' && Number(verified)) return 'Verified doctor' + verifiedSuffix;
    if (role === 'pharmacy' && Number(verified)) return 'Verified pharmacy' + verifiedSuffix;
    if (role === 'admin') return 'Community team';
    return 'Community member';
  }
  function openWhySeeingPost(p) {
    const m = modal("Why you're seeing this post");
    m.dialog.classList.add('why-post-dialog');
    const tags = String(p.tags || '').match(/#[\p{L}\p{M}\p{N}_]+/gu) || [];
    let summary = plain(p.feed_reason || '');
    if (!summary) {
      if (state.filter === 'saved') summary = 'Saved to your reading list.';
      else if (state.profile) summary = 'Published on this member’s community profile.';
      else if (state.topic) summary = 'Tagged with #' + state.topic + '.';
      else if (state.sort === 'recent') summary = 'Shown chronologically in your Recent feed.';
      else if (state.sort === 'trending') summary = 'Shown because this conversation is active in Trending.';
      else summary = 'Suggested based on your community activity and topics.';
    }
    const reasons = [];
    if (p.followed_by_user) reasons.push('You follow ' + plain(p.author_name || 'this member') + '.');
    if (tags.length) reasons.push('Topics in this post: ' + tags.join(', ') + '.');
    if (Number(p.doctor_answers_count) > 0) reasons.push('Includes a response from a verified doctor.');
    else if (p.author_role === 'doctor' && Number(p.author_verified)) reasons.push('Written by a verified doctor.');
    reasons.push('Suggested conversations are never paid promotions.');

    const reasonList = el('ul', { class: 'why-post-list' }, reasons.map(r => el('li', {}, r)));
    const navOption = (glyph, title, desc, route) => {
      const btn = el('button', { type: 'button', class: 'why-post-action' },
        el('span', { class: 'why-post-action-icon' }, icon(glyph)),
        el('span', { class: 'why-post-action-copy' }, el('strong', {}, title), el('small', {}, desc))
      );
      btn.addEventListener('click', () => { m.dialog.close(); navigate(route); });
      return btn;
    };
    m.body.append(
      el('p', { class: 'why-post-summary' }, summary),
      reasonList,
      el('div', { class: 'why-post-actions' },
        navOption('settings', 'Content preferences', 'Choose health topics to follow or hide.', 'personalisation'),
        navOption('lock', 'Settings & privacy', 'Manage privacy and reading-activity suggestions.', 'settings')
      )
    );
  }
  function renderFormattedInline(text) {
    const out = [];
    const rx = /\*\*\*([^*\n]+)\*\*\*|\*\*([^*]+)\*\*|\*([^*\n]+)\*/g;
    let last = 0, match;
    while ((match = rx.exec(text)) !== null) {
      if (match.index > last) out.push(text.slice(last, match.index));
      if (match[1] !== undefined) out.push(el('strong', {}, el('em', {}, match[1])));
      else if (match[2] !== undefined) out.push(el('strong', {}, match[2]));
      else if (match[3] !== undefined) out.push(el('em', {}, match[3]));
      last = rx.lastIndex;
    }
    if (last < text.length) out.push(text.slice(last));
    return out.length ? out : [text];
  }
  function renderRichBlocks(raw, images = [], usedIndices = new Set()) {
    const lines = raw.replace(/\r\n?/g, '\n').split('\n');
    const nodes = [];
    let paraLines = [], quoteLines = [], listItems = [], listOrdered = false;
    const flushPara = () => {
      if (!paraLines.length) return;
      const pNode = el('p', { class: 'article-paragraph' });
      paraLines.forEach((ln, idx) => {
        if (idx > 0) pNode.append(document.createElement('br'));
        renderFormattedInline(ln).forEach(part => pNode.append(part));
      });
      nodes.push(pNode);
      paraLines = [];
    };
    const flushQuote = () => {
      if (!quoteLines.length) return;
      const bq = el('blockquote', { class: 'article-quote' });
      quoteLines.forEach((ln, idx) => {
        if (idx > 0) bq.append(document.createElement('br'));
        renderFormattedInline(ln).forEach(part => bq.append(part));
      });
      nodes.push(bq);
      quoteLines = [];
    };
    const flushList = () => {
      if (!listItems.length) return;
      const listTag = listOrdered ? 'ol' : 'ul';
      const listEl = el(listTag, { class: 'article-list' + (listOrdered ? ' is-ordered' : '') });
      listItems.forEach(item => {
        const li = el('li', {});
        renderFormattedInline(item).forEach(part => li.append(part));
        listEl.append(li);
      });
      nodes.push(listEl);
      listItems = [];
      listOrdered = false;
    };
    const flushAll = () => { flushPara(); flushQuote(); flushList(); };

    lines.forEach(line => {
      const trimmed = line.trim();
      const imgMatch = trimmed.match(/^\[\[image:(\d+)(?:\|([^\]]*))?\]\]$/i);
      if (imgMatch) {
        const idx = Number(imgMatch[1]) - 1;
        const caption = (imgMatch[2] || '').trim();
        const path = images[idx];
        const src = path ? media(path) : '';
        if (src) {
          flushAll();
          usedIndices.add(idx);
          const openBtn = button('', () => {
            const m = modal('Community photo');
            m.body.append(el('img', { class: 'full-photo', src, alt: caption || 'Photo attached to this article' }));
          }, 'article-inline-btn');
          openBtn.setAttribute('aria-label', 'Open photo ' + (idx + 1));
          openBtn.append(el('img', { src, alt: caption || ('Article photo ' + (idx + 1)), loading: 'lazy' }));
          const fig = el('figure', { class: 'article-inline-image' }, openBtn);
          if (caption) fig.append(el('figcaption', {}, caption));
          nodes.push(fig);
          return;
        }
      }
      if (!trimmed) { flushAll(); return; }
      const headingMatch = trimmed.match(/^#{1,4}\s+(.+)$/);
      if (headingMatch) {
        flushAll();
        const h3 = el('h3', { class: 'article-subheading' });
        renderFormattedInline(headingMatch[1]).forEach(part => h3.append(part));
        nodes.push(h3);
        return;
      }
      const quoteMatch = trimmed.match(/^>\s?(.*)$/);
      if (quoteMatch) {
        flushPara(); flushList();
        quoteLines.push(quoteMatch[1]);
        return;
      }
      const bulletMatch = trimmed.match(/^(?:[-*•])\s+(.+)$/);
      if (bulletMatch) {
        flushPara(); flushQuote();
        if (listItems.length && listOrdered) flushList();
        listOrdered = false;
        listItems.push(bulletMatch[1]);
        return;
      }
      const orderedMatch = trimmed.match(/^\d+\.\s+(.+)$/);
      if (orderedMatch) {
        flushPara(); flushQuote();
        if (listItems.length && !listOrdered) flushList();
        listOrdered = true;
        listItems.push(orderedMatch[1]);
        return;
      }
      flushQuote(); flushList();
      paraLines.push(line);
    });
    flushAll();
    return nodes;
  }
  function plainArticlePreviewText(raw) {
    return raw
      .replace(/\[\[image:\d+(?:\|[^\]]*)?\]\]/gi, '')
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/^>\s?/gm, '')
      .replace(/^(?:[-*•])\s+/gm, '• ')
      .replace(/\*\*\*([^*\n]+)\*\*\*/g, '$1')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/\*([^*\n]+)\*/g, '$1')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
  function renderPostContent(p, usedImageIndices = new Set(), onToggleExtra = null) {
    const raw = plain(p.content || '');
    if (!raw) return [];
    const allowRichArticle = p.type === 'article' && p.author_role === 'doctor' && Number(p.author_verified);
    const richNodes = allowRichArticle ? renderRichBlocks(raw, p.images || [], usedImageIndices) : null;
    const isRich = Boolean(richNodes && richNodes.length);
    const hasImages = Array.isArray(p.images) && p.images.length > 0;
    const isArticlePreview = page !== 'single-post' && p.type === 'article';
    const isLong = page !== 'single-post' && ((isArticlePreview && hasImages) || raw.length > 220 || raw.split('\n').length > 4 || usedImageIndices.size > 0);

    let contentEl;
    if (isArticlePreview && isLong) {
      const previewText = plainArticlePreviewText(raw);
      const textEl = el('p', { class: 'article-preview-text ' + (hasImages ? 'is-clamp-3' : 'is-clamp-4') }, previewText);
      const previewNodes = [textEl];
      if (hasImages) {
        const firstSrc = media(p.images[0]);
        if (firstSrc) {
          const previewImg = el('img', { class: 'article-preview-img', src: firstSrc, alt: plain(p.title || 'Article preview image'), loading: 'lazy' });
          const previewMedia = el('div', { class: 'article-preview-media' }, previewImg);
          previewImg.addEventListener('load', () => {
            const ratio = (previewImg.naturalHeight && previewImg.naturalWidth)
              ? (previewImg.naturalHeight / previewImg.naturalWidth)
              : 0.625;
            const renderedW = previewMedia.clientWidth || 540;
            const fullH = Math.min(400, Math.round(renderedW * ratio));
            previewMedia.style.maxHeight = Math.max(120, Math.round(fullH * 0.7)) + 'px';
          }, { once: true });
          previewNodes.push(previewMedia);
        }
      }
      const previewBox = el('div', { class: 'article-preview' }, ...previewNodes);
      const fallbackNodes = raw.replace(/\r\n?/g, '\n').split(/\n{2,}/).filter(Boolean).map(chunk => el('p', { class: 'article-paragraph is-pre' }, chunk));
      const fullBox = el('div', { class: 'article-full' }, ...(isRich ? richNodes : fallbackNodes));
      contentEl = el('div', { class: 'post-content post-rich-body is-collapsible is-collapsed' }, previewBox, fullBox);
    } else {
      contentEl = isRich
        ? el('div', { class: 'post-content post-rich-body' + (isLong ? ' is-collapsible is-collapsed' : '') }, ...richNodes)
        : el('p', { class: 'post-content' + (isLong ? ' is-collapsible is-collapsed' : '') }, raw);
    }
    if (!isLong) return [contentEl];
    let expanded = false;
    const toggleBtn = el('button', { type: 'button', class: 'post-see-more', 'aria-expanded': 'false' }, 'See more');
    const toggle = () => {
      expanded = !expanded;
      contentEl.classList.toggle('is-collapsed', !expanded);
      contentEl.classList.toggle('is-expanded', expanded);
      toggleBtn.textContent = expanded ? 'See less' : 'See more';
      toggleBtn.setAttribute('aria-expanded', String(expanded));
      if (typeof onToggleExtra === 'function') onToggleExtra(expanded);
    };
    toggleBtn.addEventListener('click', toggle);
    contentEl.addEventListener('click', (e) => {
      if (e.target && e.target.closest && e.target.closest('button, a, figure')) return;
      if (window.getSelection && window.getSelection().toString()) return;
      toggle();
    });
    return [contentEl, toggleBtn];
  }
  function postCard(p) {
    const card=el('article',{class:'card post',id:'post-'+p.id});
    const name=p.author_id?el('a',{href:'community-profile?uid='+encodeURIComponent(p.author_id)},plain(p.author_name)):el('span',{},plain(p.author_name));
    const author=el('div',{class:'author-name'},name,verifiedBadge(p.author_role,p.author_verified));
    const role=memberRoleLabel(p.author_role,p.author_verified,p.is_anonymous);
    const menu=el('details',{class:'post-menu'},el('summary',{'aria-label':'Post options'},icon('more')));const menuItems=el('div',{class:'menu-list'});menu.append(menuItems);
    const addMenu=(label,fn)=>{const b=button(label,async()=>{menu.open=false;await fn(b);},'');menuItems.append(b);return b;};
    addMenu("Why you're seeing this post",()=>openWhySeeingPost(p));
    if(p.is_owner){addMenu('Edit post',()=>editPost(p,card));addMenu(p.is_pinned?'Unpin from profile':'Pin to profile',async b=>{await api('pin_post',{postId:p.id},'POST');p.is_pinned=!p.is_pinned;b.textContent=p.is_pinned?'Unpin from profile':'Pin to profile';toast(p.is_pinned?'Pinned to your profile.':'Post unpinned.');});addMenu('Delete post',()=>confirmAction('Delete this post?','This removes the post and its comments.',async()=>{await api('delete_post',{postId:p.id},'POST');card.remove();toast('Post deleted.');}));}
    if(!p.is_owner){addMenu('Show less like this',async()=>{if(!memberOnly())return;await api('not_interested',{postId:p.id},'POST');card.remove();toast('Post hidden from your feed.');});addMenu('Report post',()=>reportPost(p));if(p.author_id){addMenu(p.followed_by_user?'Unfollow this member':'Follow this member',async b=>{if(!memberOnly())return;const r=await api('follow',{followedUid:p.author_id},'POST');p.followed_by_user=r.status==='followed';if(b)b.textContent=p.followed_by_user?'Unfollow this member':'Follow this member';toast(p.followed_by_user?'Now following this member.':'Member unfollowed.');});addMenu('Block this member',()=>blockMember(p.author_id));}}
    const postAvatarNode=avatar(p.author_name,p.author_pic);
    const postAvatar=p.author_id?el('a',{href:'community-profile?uid='+encodeURIComponent(p.author_id),class:'avatar-link','aria-label':plain(p.author_name)+' profile'},postAvatarNode):postAvatarNode;
    card.append(el('header',{class:'post-header'},postAvatar,el('div',{class:'author-info'},author,el('div',{class:'post-meta'},el('span',{},role),'·',el('time',{dateTime:p.created_at,title:new Date(p.created_at).toLocaleString()},relativeTime(p.created_at)),p.is_pinned?el('span',{},'· Pinned'):null)),menu));
    if(p.title)card.append(el('h2',{},plain(p.title)));
    const usedImageIndices=new Set();
    let extraGallery=null;
    const isFeedArticle=page!=='single-post'&&p.type==='article';
    renderPostContent(p,usedImageIndices,expanded=>{if(extraGallery)extraGallery.hidden=!expanded;}).forEach(node=>card.append(node));
    if(p.original)card.append(el('div',{class:'shared-post'},el('div',{class:'author-name'},el('strong',{},plain(p.original.author_name)),verifiedBadge(p.original.author_role,p.original.author_verified)),el('p',{},plain(p.original.title||p.original.content)),el('a',{href:'single-post?id='+p.original.id,class:'quiet'},'Open original conversation →')));
    const unembeddedImages=(p.images||[]).filter((_,i)=>!usedImageIndices.has(i));
    if(unembeddedImages.length){const images=el('div',{class:'post-images'});if(isFeedArticle&&card.querySelector('.post-see-more')){images.hidden=true;extraGallery=images;}unembeddedImages.forEach((path,i)=>{const src=media(path);if(!src)return;const b=button('',()=>{const m=modal('Community photo');m.body.append(el('img',{class:'full-photo',src,alt:'Photo attached to this conversation'}));},'');b.setAttribute('aria-label','Open photo '+(i+1));b.append(el('img',{src,alt:'Photo '+(i+1)+' attached to this conversation',loading:'lazy'}));images.append(b);});card.append(images);}
    const tags=String(p.tags||'').match(/#[\p{L}\p{M}\p{N}_]+/gu)||[];
    if(tags.length)card.append(el('div',{class:'tag-list'},tags.map(t=>button(t,()=>navigate('community?topic='+encodeURIComponent(t.slice(1))),'tag'))));
    if(p.top_doctor_answer){
      const da=p.top_doctor_answer;
      const docName=da.author_id?el('a',{href:'community-profile?uid='+encodeURIComponent(da.author_id)},plain(da.author_name)):el('span',{},plain(da.author_name));
      const docAuthor=el('div',{class:'author-name'},docName,verifiedBadge(da.author_role||'doctor',da.author_verified));
      const fullText=plain(da.content||'');
      const truncated=fullText.length>280?fullText.slice(0,280)+'…':fullText;
      const bodyEl=el('p',{class:'doctor-answer-body'},truncated);
      const daAvatarNode=avatar(da.author_name,da.author_pic,'small');
      const daAvatar=da.author_id?el('a',{href:'community-profile?uid='+encodeURIComponent(da.author_id),class:'avatar-link','aria-label':plain(da.author_name)+' profile'},daAvatarNode):daAvatarNode;
      const preview=el('div',{class:'doctor-answer-preview'},el('div',{class:'doctor-answer-header'},daAvatar,el('div',{class:'author-info'},docAuthor,el('div',{class:'post-meta'},el('span',{},'Verified doctor · Answer'),'·',el('time',{dateTime:da.created_at},relativeTime(da.created_at))))),bodyEl);
      if(fullText.length>280){preview.append(button('Read full answer',()=>{bodyEl.textContent=fullText;openComments(p,card,true);},'doctor-answer-more'));}
      else if(Number(p.doctor_answers_count)>1){preview.append(button(`View all ${p.doctor_answers_count} doctor answers`,()=>openComments(p,card,true),'doctor-answer-more'));}
      card.append(preview);
    }
    const actions=el('div',{class:'post-actions'});
    applyOptimisticPendingLike('post',p.id,p);
    const renderPostLikeUi=(btn)=>{
      const liked=Boolean(p.liked_by_user);
      btn.replaceChildren(icon('heart'),String(Math.max(0,Number(p.likes_count||0))));
      btn.classList.toggle('active',liked);
      btn.setAttribute('aria-pressed',String(liked));
    };
    const like=el('button',{type:'button',class:'button'+(p.liked_by_user?' active':''),'aria-label':'Like this post','aria-pressed':String(!!p.liked_by_user),onclick:()=>{
      if(!memberOnly())return;
      const prevLiked=Boolean(p.liked_by_user);
      const prevCount=Math.max(0,Number(p.likes_count||0));
      const nextLiked=!prevLiked;
      p.liked_by_user=nextLiked;
      p.likes_count=Math.max(0,prevCount+(nextLiked?1:-1));
      renderPostLikeUi(like);
      syncPendingLike('post',p.id,nextLiked,err=>{
        p.liked_by_user=prevLiked;
        p.likes_count=prevCount;
        renderPostLikeUi(like);
        toast(err.message||'Unable to update like.');
      });
    }},icon('heart'),String(Math.max(0,Number(p.likes_count||0))));
    const comments=button((p.comments_count||0)+' replies',()=>openComments(p,card),'','community');comments.setAttribute('aria-expanded','false');
    const save=button(p.saved_by_user?'Saved':'Save',async()=>{if(!memberOnly())return;const r=await api('toggle_save',{postId:p.id},'POST');p.saved_by_user=r.status==='saved';save.replaceChildren(icon('bookmark'),p.saved_by_user?'Saved':'Save');save.classList.toggle('active',p.saved_by_user);save.setAttribute('aria-pressed',p.saved_by_user);if(!p.saved_by_user&&state.filter==='saved'){card.remove();toast('Removed from saved posts.','Undo',async()=>{await api('toggle_save',{postId:p.id},'POST');p.saved_by_user=true;await loadFeed(true);});}},p.saved_by_user?'active':'','bookmark');save.setAttribute('aria-pressed',!!p.saved_by_user);
    actions.append(like,comments,button('Share',()=>sharePost(p),'','share'),save);card.append(actions);return card;
  }
  function confirmAction(title,text,action) {const m=modal(title);m.body.append(el('p',{class:'quiet'},text),el('div',{class:'dialog-actions'},button('Cancel',()=>m.dialog.close()),button('Confirm',async()=>{await action();m.dialog.close();},'button primary')));}
  function buildPostForm({ post = null, card = null, onCancel, onDone, cleanupParent = null } = {}) {
    const form=el('form',{class:'post-composer-form'});
    const type=field('Post type','select');type.input.append(el('option',{value:'question'},'Ask the community'));if(user.role==='doctor'&&Number(user.is_verified))type.input.append(el('option',{value:'article'},'Write a doctor’s article'));
    if(post)type.input.value=post.type;
    const title=field('A short title','input',{value:plain(post?.title||''),maxLength:255,placeholder:'What would you like to talk about?'});
    const content=field('Your question or experience','textarea',{required:true,maxLength:48000,value:plain(post?.content||''),'aria-label':'Your question or experience',placeholder:'Give a little context (up to 1,024 words in any language). Leave out names, contact details and private medical records.'});
    const tags=field('Topics','input',{maxLength:255,value:post?.tags||'',placeholder:'#MentalHealth #Nutrition'});
    const photos=field('Add photos (up to 4, 8 MB each)','input',{type:'file',accept:'image/jpeg,image/png,image/webp',multiple:true});
    const photosLabelSpan=photos.node.querySelector('span');
    const existingImages=Array.isArray(post?.images)?[...post.images]:[];
    const selectedPhotos=[];
    const photoPreviewWrap=el('div',{class:'post-photo-previews',hidden:!existingImages.length});
    const currentType=()=>post?post.type:type.input.value;
    const isRichArticleMode=()=>user.role==='doctor'&&Number(user.is_verified)&&currentType()==='article';
    const maxPhotosForType=()=>(currentType()==='article'?8:4);
    const insertAtCursor=(snippet,placeholder='')=>{
      const ta=content.input;
      const start=ta.selectionStart??ta.value.length;
      const end=ta.selectionEnd??ta.value.length;
      const selected=ta.value.slice(start,end);
      const before=ta.value.slice(0,start);
      const after=ta.value.slice(end);
      const insertion=typeof snippet==='function'?snippet(selected||placeholder):snippet;
      ta.value=before+insertion+after;
      const caretPos=start+insertion.length;
      ta.focus();
      ta.setSelectionRange(caretPos,caretPos);
    };
    const prefixLines=(prefix,fallback)=>{
      const ta=content.input;
      const start=ta.selectionStart??ta.value.length;
      const end=ta.selectionEnd??ta.value.length;
      const selected=ta.value.slice(start,end)||fallback;
      const formatted=selected.split('\n').map(l=>l.startsWith(prefix)?l:prefix+l).join('\n');
      const needsLead=start>0&&ta.value[start-1]!=='\n'?'\n':'';
      const needsTrail=end<ta.value.length&&ta.value[end]!=='\n'?'\n':'';
      const replacement=needsLead+formatted+needsTrail;
      ta.value=ta.value.slice(0,start)+replacement+ta.value.slice(end);
      const caretPos=start+replacement.length;
      ta.focus();
      ta.setSelectionRange(caretPos,caretPos);
    };
    const inlinePicker=el('input',{type:'file',accept:'image/jpeg,image/png,image/webp',hidden:true});
    const toolbar=el('div',{class:'editor-toolbar','role':'toolbar','aria-label':'Article formatting tools'},
      el('button',{type:'button',class:'editor-tool-btn',title:'Bold (**text**)',onclick:()=>insertAtCursor(s=>`**${s}**`,'bold text')},el('strong',{},'B')),
      el('button',{type:'button',class:'editor-tool-btn',title:'Italic (*text*)',onclick:()=>insertAtCursor(s=>`*${s}*`,'italic text')},el('em',{},'I')),
      el('button',{type:'button',class:'editor-tool-btn',title:'Section heading (## Heading)',onclick:()=>prefixLines('## ','Section heading')},'H'),
      el('button',{type:'button',class:'editor-tool-btn',title:'Blockquote (> quote)',onclick:()=>prefixLines('> ','Key clinical takeaway or quote')},'❝ Quote'),
      el('button',{type:'button',class:'editor-tool-btn',title:'Bullet list (- item)',onclick:()=>prefixLines('- ','List item')},'• List'),
      el('button',{type:'button',class:'editor-tool-btn editor-tool-img',title:'Upload & insert image inside article',onclick:()=>{
        error.hidden=true;
        if(existingImages.length+selectedPhotos.length>=maxPhotosForType()){
          error.textContent=`Choose up to ${maxPhotosForType()} photos.`;
          error.hidden=false;
          return;
        }
        inlinePicker.click();
      }},icon('camera'),'Insert image')
    );
    const cropPostPhoto=(sourceFile,titleText='Crop post photo')=>{
      if(typeof window.openPhotoCropper!=='function')return Promise.resolve(null);
      return new Promise(resolve=>{
        let settled=false;
        window.openPhotoCropper(sourceFile,{
          title:titleText,
          cropTitle:titleText,
          crop:{
            shape:'rect',
            stageW:280,
            stageH:186,
            cropW:260,
            cropH:162,
            outW:1200,
            outH:750,
            hint:'Drag and zoom to frame how your photo appears in the feed (16:10).'
          },
          onUploadBlob:async blob=>{settled=true;resolve(blob);},
          onCancel:()=>{if(!settled){settled=true;resolve(null);}}
        });
      });
    };
    const insertImageToken=(oneBasedIndex)=>{
      const ta=content.input;
      const pos=ta.selectionStart??ta.value.length;
      const lead=pos>0&&ta.value[pos-1]!=='\n'?'\n\n':(pos>1&&ta.value[pos-2]!=='\n'?'\n':'');
      const trail=pos<ta.value.length&&ta.value[pos]!=='\n'?'\n\n':'\n';
      insertAtCursor(`${lead}[[image:${oneBasedIndex}]]${trail}`);
    };
    const renderPhotoPreviews=()=>{
      photoPreviewWrap.replaceChildren();
      const total=existingImages.length+selectedPhotos.length;
      photoPreviewWrap.hidden=!total;
      if(!total)return;
      const rich=isRichArticleMode();
      photoPreviewWrap.append(el('p',{class:'quiet post-photo-hint'},rich
        ?'Photos display in a 16:10 feed frame. Use "Insert in text" to place a photo anywhere inside your article, or Crop to adjust framing.'
        :'Photos display in a 16:10 feed frame. Click Crop to adjust framing before publishing.'));
      const grid=el('div',{class:'post-photo-grid'});
      existingImages.forEach((path,idx)=>{
        const src=media(path);
        const imageNum=idx+1;
        const acts=[];
        if(rich)acts.push(button('Insert in text',()=>{insertImageToken(imageNum);toast(`Inserted [[image:${imageNum}]] in text.`);},'button small'));
        grid.append(el('div',{class:'post-photo-thumb'},
          rich?el('span',{class:'post-photo-badge'},'#'+imageNum):null,
          src?el('img',{src,alt:'Article photo '+imageNum}):null,
          acts.length?el('div',{class:'post-photo-actions'},...acts):null
        ));
      });
      selectedPhotos.forEach((item,idx)=>{
        const imageNum=existingImages.length+idx+1;
        const acts=[];
        if(rich)acts.push(button('Insert in text',()=>{insertImageToken(imageNum);toast(`Inserted [[image:${imageNum}]] in text.`);},'button small'));
        acts.push(
          button(item.cropped?'Re-crop':'Crop',async()=>{
            const croppedBlob=await cropPostPhoto(item.originalFile,'Crop photo '+imageNum);
            if(!croppedBlob)return;
            URL.revokeObjectURL(item.previewUrl);
            item.blob=croppedBlob;
            item.previewUrl=URL.createObjectURL(croppedBlob);
            item.cropped=true;
            renderPhotoPreviews();
          },'button small'),
          button('Remove',()=>{
            URL.revokeObjectURL(item.previewUrl);
            selectedPhotos.splice(idx,1);
            renderPhotoPreviews();
          },'button small')
        );
        grid.append(el('div',{class:'post-photo-thumb'},
          rich?el('span',{class:'post-photo-badge'},'#'+imageNum):null,
          el('img',{src:item.previewUrl,alt:'Selected photo '+imageNum}),
          el('div',{class:'post-photo-actions'},...acts)
        ));
      });
      photoPreviewWrap.append(grid);
    };
    const addIncomingFiles=(fileList,autoInsert=false)=>{
      error.hidden=true;
      const incoming=[...fileList];
      if(!incoming.length)return;
      const max=maxPhotosForType();
      if(existingImages.length+selectedPhotos.length+incoming.length>max){
        error.textContent=`Choose up to ${max} photos.`;
        error.hidden=false;
        return;
      }
      incoming.forEach(file=>{
        selectedPhotos.push({originalFile:file,blob:file,previewUrl:URL.createObjectURL(file),name:file.name||'post-photo.jpg',cropped:false});
        if(autoInsert&&isRichArticleMode())insertImageToken(existingImages.length+selectedPhotos.length);
      });
      renderPhotoPreviews();
    };
    photos.input.onchange=()=>{addIncomingFiles(photos.input.files,false);photos.input.value='';};
    inlinePicker.onchange=()=>{addIncomingFiles(inlinePicker.files,true);inlinePicker.value='';};
    const cleanupUrls=()=>selectedPhotos.forEach(item=>URL.revokeObjectURL(item.previewUrl));
    if(cleanupParent)cleanupParent.addEventListener('close',cleanupUrls);
    else routeCleanups.push(cleanupUrls);
    const anon=el('input',{type:'checkbox'});const nickname=field('Anonymous nickname (optional)','input',{maxLength:100});nickname.node.hidden=true;
    anon.onchange=()=>nickname.node.hidden=!anon.checked;
    const syncTypeMode=()=>{
      const isArticle=currentType()==='article';
      const rich=isRichArticleMode();
      anon.disabled=isArticle;
      if(anon.disabled){anon.checked=false;nickname.node.hidden=true;}
      toolbar.hidden=!rich;
      if(photosLabelSpan){
        photosLabelSpan.textContent=isArticle?'Add photos (up to 8, 8 MB each)':'Add photos (up to 4, 8 MB each)';
      }
      renderPhotoPreviews();
    };
    type.input.onchange=syncTypeMode;
    const error=el('div',{class:'notice error',role:'alert',hidden:true});
    const canChooseArticle=user.role==='doctor'&&Number(user.is_verified);
    if(!post&&canChooseArticle)form.append(type.node);form.append(title.node,toolbar,content.node);
    if(!post)form.append(tags.node,photos.node,photoPreviewWrap,el('label',{class:'check-row'},anon,'Post anonymously'),nickname.node,el('p',{class:'quiet'},'Anonymous posts hide your name and photo from other members. The platform retains your identity for moderation.'));
    else form.append(photos.node,photoPreviewWrap);
    syncTypeMode();
    const submit=el('button',{class:'button primary',type:'submit'},post?'Save changes':'Publish post');
    form.append(inlinePicker,error,el('div',{class:'dialog-actions'},button('Cancel',()=>onCancel?.()),submit));
    form.onsubmit=async e=>{e.preventDefault();if(submit.disabled)return;submit.disabled=true;error.hidden=true;try{
      const wordCount=countWords(content.input.value);
      if(wordCount>1024)throw new Error(`Content exceeds the 1,024-word limit (currently ${wordCount} words).`);
      const max=maxPhotosForType();
      if(existingImages.length+selectedPhotos.length>max)throw new Error(`Choose up to ${max} photos.`);
      const fd=new FormData();fd.set('content',content.input.value);fd.set('title',title.input.value);
      if(post){fd.set('postId',post.id);selectedPhotos.forEach(item=>{const fname=item.cropped?item.name.replace(/\.[^.]+$/,'')+'.jpg':item.name;fd.append('images[]',item.blob,fname);});}
      else{fd.set('type',type.input.value);fd.set('tags',tags.input.value);fd.set('is_anonymous',anon.checked?'1':'0');fd.set('anonymous_nickname',nickname.input.value);selectedPhotos.forEach(item=>{const fname=item.cropped?item.name.replace(/\.[^.]+$/,'')+'.jpg':item.name;fd.append('images[]',item.blob,fname);});}
      const r=await api(post?'edit_post':'create_post',fd,'POST');
      toast(post?'Post updated.':'Your conversation is live.');
      if(onDone)await onDone(r);
    }catch(e){error.textContent=e.message;error.hidden=false;}finally{submit.disabled=false;}};
    return form;
  }
  async function createPostPage() {
    if(!memberOnly())return;
    main.append(
      el('a',{href:'community',class:'quiet create-post-back'},'← Back to the community'),
      heading('Start a conversation',user.role==='doctor'&&Number(user.is_verified)?'Ask a question, share an experience, or write a formatted clinical article.':'Share a health question or experience with the community.','CREATE POST')
    );
    const form=buildPostForm({
      onCancel:()=>navigate('community'),
      onDone:async r=>{await navigate('single-post?id='+r.post_id);}
    });
    main.append(el('section',{class:'card create-post-card'},form));
  }
  function editPost(post=null,card=null) {
    if(!memberOnly())return;
    if(!post){navigate('create-post');return;}
    const m=modal('Edit your post');
    const form=buildPostForm({
      post,
      card,
      cleanupParent:m.dialog,
      onCancel:()=>m.dialog.close(),
      onDone:async()=>{
        m.dialog.close();
        if(card){const r=await api('get_single_post',{postId:post.id});card.replaceWith(postCard(r.post));}
        else if(page==='community')await loadFeed(true);
      }
    });
    m.body.append(form);
  }
  function sharePost(p) {if(!memberOnly())return;const m=modal('Share a conversation');const caption=field('Add your thoughts (optional)','textarea',{maxLength:2000});m.body.append(caption.node,el('div',{class:'shared-post'},el('div',{class:'author-name'},el('strong',{},plain(p.title||p.author_name)),!p.title?verifiedBadge(p.author_role,p.author_verified):null),el('p',{},plain(p.content).slice(0,300))),el('div',{class:'dialog-actions'},button('Share to your profile',async()=>{await api('share',{originalPostId:p.id,caption:caption.input.value},'POST');m.dialog.close();toast('Shared to your profile.');},'button primary')));}
  function reportPost(p){if(!memberOnly())return;const m=modal('Report this post');const reason=field('Tell the moderation team what is wrong','textarea',{maxLength:1000,required:true});m.body.append(reason.node,el('p',{class:'quiet'},'Reports are private and reviewed by the moderation team.'),el('div',{class:'dialog-actions'},button('Submit report',async()=>{if(!reason.input.value.trim())throw new Error('Please add a reason.');await api('report_post',{postId:p.id,reason:reason.input.value},'POST');m.dialog.close();toast('Report sent to the moderation team.');},'button primary')));}
  function blockMember(uid){if(!memberOnly())return;confirmAction('Block this member?','You will stop seeing each other’s community content. You can unblock them in Settings.',async()=>{await api('block_user',{targetUid:uid},'POST');navigate('community');});}
  async function openComments(p,card,force=false,showAll=false){
    const old=$('.comments',card);
    const wasExpanded=Boolean(old&&old.dataset.showAll==='true');
    if(old&&!force){old.remove();$('.post-actions button:nth-child(2)',card).setAttribute('aria-expanded','false');return;}
    if(old)old.remove();
    const section=el('section',{class:'comments','aria-label':'Replies'},el('p',{class:'quiet'},'Loading replies…'));
    card.append(section);
    $('.post-actions button:nth-child(2)',card).setAttribute('aria-expanded','true');
    try{
      const list=await api('get_comments',{postId:p.id});
      const expandAll=Boolean(showAll||wasExpanded);
      section.dataset.showAll=String(expandAll);
      section.replaceChildren();
      if(!list.length)section.append(el('p',{class:'quiet'},'Be the first to offer a little support.'));

      const renderCommentNode=(c)=>{
        const actions=el('div',{class:'comment-actions'});
        const isAnon=Number(c.is_anonymous)||!c.user_id;
        const docBadge=!isAnon?verifiedBadge(c.author_role,c.author_verified):null;
        const cName=isAnon?plain(c.author_name):el('a',{href:'community-profile?uid='+encodeURIComponent(c.user_id)},plain(c.author_name));
        const cAvatarNode=avatar(c.author_name,c.profile_pic,'small');
        const cAvatar=isAnon?cAvatarNode:el('a',{href:'community-profile?uid='+encodeURIComponent(c.user_id),class:'avatar-link','aria-label':plain(c.author_name)+' profile'},cAvatarNode);
        const b=el('div',{class:'comment-body'},el('div',{class:'author-name'},cName,docBadge),el('p',{class:'comment-text'},plain(c.content)),actions);
        applyOptimisticPendingLike('comment',c.id,c);
        const renderCommentLikeUi=(btn)=>{
          const liked=Boolean(c.liked_by_user);
          btn.textContent=(liked?'Liked':'Like')+' · '+Math.max(0,Number(c.likes_count||0));
          btn.classList.toggle('active',liked);
          btn.setAttribute('aria-pressed',String(liked));
        };
        const like=el('button',{type:'button',class:c.liked_by_user?'active':'','aria-pressed':String(!!c.liked_by_user),onclick:()=>{
          if(!memberOnly())return;
          const prevLiked=Boolean(c.liked_by_user);
          const prevCount=Math.max(0,Number(c.likes_count||0));
          const nextLiked=!prevLiked;
          c.liked_by_user=nextLiked;
          c.likes_count=Math.max(0,prevCount+(nextLiked?1:-1));
          renderCommentLikeUi(like);
          syncPendingLike('comment',c.id,nextLiked,err=>{
            c.liked_by_user=prevLiked;
            c.likes_count=prevCount;
            renderCommentLikeUi(like);
            toast(err.message||'Unable to update reaction.');
          });
        }},(c.liked_by_user?'Liked':'Like')+' · '+Math.max(0,Number(c.likes_count||0)));
        actions.append(like,button('Reply',()=>{if(!memberOnly())return;commentForm(p,section,card,c);},''));
        if(c.type==='answer'&&Number(c.author_verified))actions.append(el('span',{class:'quiet'},'Doctor’s answer · '));
        actions.append(el('span',{class:'quiet'},relativeTime(c.created_at)));
        if(c.is_owner){
          actions.append(
            button('Edit',()=>{const m=modal('Edit reply');const f=field('Reply','textarea',{value:plain(c.content),required:true,maxLength:5000});m.body.append(f.node,button('Save reply',async()=>{await api('edit_comment',{commentId:c.id,content:f.input.value},'POST');m.dialog.close();await openComments(p,card,true,expandAll);},'button primary'));},''),
            button('Delete',()=>confirmAction('Delete your reply?','Replies to this comment will remain in the conversation.',async()=>{await api('delete_comment',{commentId:c.id},'POST');p.comments_count=Math.max(0,Number(p.comments_count)-1);$('.post-actions button:nth-child(2)',card).replaceChildren(icon('community'),p.comments_count+' replies');await openComments(p,card,true,expandAll);}),'')
          );
        }
        return el('div',{class:'comment'+(c.parent_id?' reply':'')},cAvatar,b);
      };

      // Group threaded comments so the top-ranked verified doctor answers / comments show cleanly first.
      const threads=[];
      list.forEach(c=>{
        if(!c.parent_id||!threads.length){
          threads.push([c]);
        }else{
          threads[threads.length-1].push(c);
        }
      });

      const initialLimit=3;
      const shouldCollapse=!expandAll&&threads.length>initialLimit;
      const visibleThreads=shouldCollapse?threads.slice(0,initialLimit):threads;
      visibleThreads.forEach(group=>group.forEach(c=>section.append(renderCommentNode(c))));

      if(shouldCollapse){
        const hiddenCount=list.length-visibleThreads.reduce((n,g)=>n+g.length,0);
        const showAllBtn=button(`View all ${list.length} replies (${hiddenCount} more)`,()=>{
          section.dataset.showAll='true';
          openComments(p,card,true,true);
        },'button small comments-show-all');
        section.append(showAllBtn);
      }

      if(user.role!=='guest')commentForm(p,section,card);else section.append(el('a',{class:'button',href:'login?mode=register'},'Join to reply'));
    }catch(e){section.replaceChildren(el('p',{class:'notice error'},e.message),button('Try again',()=>openComments(p,card,true)));}
  }
  function commentForm(p,section,card,parent=null){
    $('.comment-form',section)?.remove();const form=el('form',{class:'comment-form'});const f=field(parent?'Reply to '+plain(parent.author_name):'Add to the conversation','textarea',{maxLength:5000,required:true,placeholder:'Share something helpful…'});
    const isVerifiedDoc=user.role==='doctor'&&Number(user.is_verified);
    const anon=el('input',{type:'checkbox'});const answer=el('input',{type:'checkbox',checked:isVerifiedDoc&&p.type==='question'});const error=el('p',{class:'quiet',role:'alert'});const submit=el('button',{class:'button primary',type:'submit'},'Post reply');
    form.append(f.node,el('label',{class:'check-row'},anon,'Reply anonymously'));if(isVerifiedDoc)form.append(el('label',{class:'check-row'},answer,'Respond as a verified doctor'));form.append(error,el('div',{class:'dialog-actions'},submit));
    form.onsubmit=async e=>{e.preventDefault();submit.disabled=true;try{await api('comment',{postId:p.id,content:f.input.value,type:answer.checked?'answer':'comment',is_anonymous:anon.checked,...(parent?{parentId:parent.id}:{})},'POST');p.comments_count=Number(p.comments_count)+1;$('.post-actions button:nth-child(2)',card).replaceChildren(icon('community'),p.comments_count+' replies');await openComments(p,card,true,true);}catch(e){error.textContent=e.message;}finally{submit.disabled=false;}};
    section.append(form);if(parent)f.input.focus();
  }
  let searchAbortTimer=0, searchOutsideBound=false;
  function closeSearchDropdown(){
    const dd=$('#global-search-dropdown');
    const inp=$('#global-search-input');
    if(dd)dd.hidden=true;
    if(inp)inp.setAttribute('aria-expanded','false');
  }
  function buildGlobalSearch(){
    const inp=el('input',{
      id:'global-search-input',
      class:'global-search-input',
      type:'search',
      placeholder:'Search MEDeLIFE Community…',
      'aria-label':'Search the community',
      autocomplete:'off',
      'aria-expanded':'false',
      'aria-controls':'global-search-dropdown'
    });
    const clearBtn=el('button',{type:'button',class:'global-search-clear','aria-label':'Clear search',hidden:true},icon('close'));
    const bar=el('div',{class:'global-search'},icon('search'),inp,clearBtn);
    const resultBox=el('div',{class:'search-results global-search-results','aria-live':'polite'},el('p',{class:'quiet'},'Enter at least two characters to search people or discussions.'));
    const dropdown=el('div',{id:'global-search-dropdown',class:'global-search-dropdown',role:'region','aria-label':'Search results',hidden:true},resultBox);
    const wrap=el('div',{class:'global-search-wrap'},bar,dropdown);

    let version=0;
    const renderResults=async(rawQuery, forceOpen=true)=>{
      const q=rawQuery.trim();
      clearBtn.hidden=q.length===0;
      if(forceOpen){
        dropdown.hidden=false;
        inp.setAttribute('aria-expanded','true');
        document.querySelector('dialog.notif-dialog[open]')?.close();
      }
      if(q.length<2){
        resultBox.replaceChildren(el('p',{class:'quiet'},'Enter at least two characters to search people or discussions.'));
        return;
      }
      const current=++version;
      resultBox.replaceChildren(el('p',{class:'quiet'},'Searching…'));
      try{
        const data=await api('search',{q});
        if(current!==version||!dropdown.isConnected)return;
        resultBox.replaceChildren();
        if(data.users.length){
          const peopleNodes=data.users.map(p=>{
            const row=personRow(p);
            row.addEventListener('click',()=>closeSearchDropdown());
            return row;
          });
          resultBox.append(el('h3',{},'People'),...peopleNodes);
        }
        if(data.posts.length){
          const postNodes=data.posts.map(p=>{
            const item=el('a',{class:'result-post',href:'single-post?id='+p.id},el('strong',{},plain(p.title||p.author_name)),el('p',{},plain(p.content).slice(0,180)));
            item.addEventListener('click',()=>closeSearchDropdown());
            return item;
          });
          resultBox.append(el('h3',{},'Conversations'),...postNodes);
        }
        if(!data.users.length&&!data.posts.length){
          resultBox.append(el('p',{class:'quiet'},'No matches yet. Try a different name or phrase.'));
        }
      }catch(e){
        if(current!==version)return;
        resultBox.replaceChildren(el('p',{class:'notice error'},e.message));
      }
    };

    inp.addEventListener('focus',()=>{
      if(inp.value.trim().length>=2){
        renderResults(inp.value, true);
      }else{
        dropdown.hidden=false;
        inp.setAttribute('aria-expanded','true');
        document.querySelector('dialog.notif-dialog[open]')?.close();
      }
    });
    inp.addEventListener('input',()=>{
      clearTimeout(searchAbortTimer);
      clearBtn.hidden=inp.value.trim().length===0;
      dropdown.hidden=false;
      inp.setAttribute('aria-expanded','true');
      const q=inp.value;
      if(q.trim().length<2){
        ++version;
        resultBox.replaceChildren(el('p',{class:'quiet'},'Enter at least two characters to search people or discussions.'));
        return;
      }
      searchAbortTimer=setTimeout(()=>renderResults(q, true), 250);
    });
    inp.addEventListener('keydown',e=>{
      if(e.key==='Escape'){
        closeSearchDropdown();
        inp.blur();
      }
    });
    clearBtn.addEventListener('click',()=>{
      clearTimeout(searchAbortTimer);
      ++version;
      inp.value='';
      clearBtn.hidden=true;
      resultBox.replaceChildren(el('p',{class:'quiet'},'Enter at least two characters to search people or discussions.'));
      inp.focus();
    });
    if(!searchOutsideBound){
      searchOutsideBound=true;
      document.addEventListener('pointerdown',e=>{
        const target=e.target;
        if(target&&!target.closest?.('.global-search-wrap'))closeSearchDropdown();
      });
    }
    return wrap;
  }
  async function openSearch(){
    const inp=$('#global-search-input');
    const dd=$('#global-search-dropdown');
    if(inp){
      inp.focus();
      if(dd)dd.hidden=false;
      inp.setAttribute('aria-expanded','true');
    }
  }
  function personRow(p){return el('div',{class:'person-row'},avatar(p.name,p.profile_pic),el('div',{},el('div',{class:'author-name'},el('a',{href:'community-profile?uid='+encodeURIComponent(p.uid)},plain(p.name)),verifiedBadge(p.role,p.is_verified)),el('small',{},memberRoleLabel(p.role,p.is_verified))));}
  function normalizeNotifications(raw){
    return Array.isArray(raw)?raw:(Array.isArray(raw?.items)?raw.items:[]);
  }
  function notifBadge(type){
    const badge=el('span',{class:'notif-type-badge is-'+(type||'default'),'aria-hidden':'true'});
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('class','notif-type-icon');
    svg.setAttribute('aria-hidden','true');
    const p=document.createElementNS(svg.namespaceURI,'path');
    const glyphPaths={
      like:'M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z',
      comment:'M20 2H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4l4 4 4-4h4a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2z',
      reply:'M20 2H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4l4 4 4-4h4a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2z',
      answer:'M12 2L3 6v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V6l-9-4zm-1.5 13.5L7 12l1.4-1.4 2.1 2.1 5.1-5.1L17 9l-6.5 6.5z',
      share:'M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81a3 3 0 1 0-3-3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9a3 3 0 1 0 0 6c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65a2.92 2.92 0 1 0 2.92-2.92z',
      follow:'M15 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm-9-2V7H4v3H1v2h3v3h2v-3h3v-2H6zm9 4c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z'
    };
    p.setAttribute('d',glyphPaths[type]||'M12 22c1.1 0 2-.9 2-2h-4a2 2 0 0 0 2 2zm6-6v-5c0-3.07-1.64-5.64-4.5-6.32V4a1.5 1.5 0 0 0-3 0v.68C7.63 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z');
    p.setAttribute('fill','currentColor');
    svg.append(p);
    badge.append(svg);
    return badge;
  }
  async function updateBadge(){if(user.role==='guest')return;try{const data=normalizeNotifications(await api('get_notifications'));const b=$('#notifications-button');$('.badge-dot',b)?.remove();if(data.some(n=>!Number(n.is_read)))b.append(el('span',{class:'badge-dot'}));}catch{}}
  async function openNotifications(){
    if(!memberOnly())return;
    const existing=document.querySelector('dialog.notif-dialog[open]');
    if(existing){existing.close();return;}
    document.querySelectorAll('dialog.notif-dialog').forEach(d=>d.remove());
    const dialog=el('dialog',{id:'notif-dialog',class:'notif-dialog','aria-label':'Notifications',tabindex:'-1'});
    const closeBtn=iconButton('Close dialog','close',()=>dialog.close());
    closeBtn.classList.add('notif-close-btn');
    const markAllBtn=el('button',{type:'button',class:'notif-mark-all',disabled:true},'Mark all as read');
    const unreadCountPill=el('span',{class:'notif-pill-count',hidden:true});
    const allTabBtn=el('button',{type:'button',class:'notif-filter-pill active','aria-pressed':'true'},'All');
    const unreadTabBtn=el('button',{type:'button',class:'notif-filter-pill','aria-pressed':'false'},'Unread',unreadCountPill);
    const filterBar=el('div',{class:'notif-filter-bar',role:'group','aria-label':'Filter notifications'},allTabBtn,unreadTabBtn);
    const header=el('div',{class:'notif-header'},
      el('div',{class:'notif-header-top'},
        el('h2',{},'Notifications'),
        el('div',{class:'notif-header-actions'},markAllBtn,closeBtn)
      ),
      filterBar
    );
    const listWrap=el('div',{class:'notif-list','aria-live':'polite'},el('p',{class:'quiet notif-filter-empty'},'Loading…'));
    dialog.append(header,listWrap);
    dialog.addEventListener('close',()=>{
      dialog.remove();
      const nb=$('#notifications-button');
      if(nb)nb.setAttribute('aria-expanded','false');
    });
    document.body.append(dialog);
    dialog.show();
    const trigger=$('#notifications-button');
    if(trigger)trigger.setAttribute('aria-expanded','true');
    dialog.focus({preventScroll:true});

    try{
      const data=normalizeNotifications(await api('get_notifications'));
      if(!dialog.isConnected)return;
      let activeFilter='all';

      markAllBtn.onclick=async()=>{
        if(markAllBtn.disabled)return;
        markAllBtn.disabled=true;
        try{
          await api('mark_notif_read',{all:true},'POST');
          data.forEach(n=>{n.is_read=1;});
          toast('Notifications marked as read.');
          updateBadge();
        }catch(e){
          toast(e.message);
        }finally{
          if(dialog.isConnected)renderList();
        }
      };

      allTabBtn.onclick=()=>{activeFilter='all';renderList();};
      unreadTabBtn.onclick=()=>{activeFilter='unread';renderList();};

      const actionLabel=type=>({
        like:'liked your post',
        comment:'replied to your post',
        answer:'answered your question',
        reply:'replied to your comment',
        share:'shared your post',
        follow:'started following you'
      }[type]||'interacted with your post');

      const buildItem=n=>{
        const unread=!Number(n.is_read);
        const sender=plain(n.sender_name||'Community member');
        const act=actionLabel(n.type);
        const snippet=plain(n.post_title||'').slice(0,90);
        const timeStr=relativeTime(n.created_at);
        const vBadge=verifiedBadge(n.sender_role,n.sender_verified);
        const vWrap=vBadge?el('span',{class:'notif-verified','aria-hidden':'true'},vBadge):null;
        return el('button',{
          type:'button',
          class:'notif-item'+(unread?' unread':''),
          onclick:async()=>{
            if(!Number(n.is_read)){
              try{await api('mark_notif_read',{notifId:n.id},'POST');}catch{}
              n.is_read=1;
              updateBadge();
            }
            dialog.close();
            if(n.post_id)navigate('single-post?id='+n.post_id);
            else if(n.sender_uid)navigate('community-profile?uid='+encodeURIComponent(n.sender_uid));
          }
        },
          el('span',{class:'notif-avatar-wrap'},
            avatar(sender,n.sender_pic,'notif'),
            notifBadge(n.type)
          ),
          el('span',{class:'notif-item-body'},
            el('span',{class:'notif-item-text'},
              el('strong',{},sender),
              vWrap,
              ' ',
              act,
              snippet?': ':'.',
              snippet?el('span',{class:'notif-item-snippet'},'“'+snippet+'”'):null
            ),
            el('span',{class:'notif-item-time'},timeStr||'')
          ),
          el('span',{class:'notif-item-status'},unread?el('span',{class:'notif-unread-dot','aria-label':'Unread'}):null)
        );
      };

      function renderList(){
        const unreadCount=data.filter(n=>!Number(n.is_read)).length;
        markAllBtn.disabled=unreadCount===0;
        unreadCountPill.textContent=String(unreadCount);
        unreadCountPill.hidden=unreadCount===0;
        allTabBtn.classList.toggle('active',activeFilter==='all');
        allTabBtn.setAttribute('aria-pressed',String(activeFilter==='all'));
        unreadTabBtn.classList.toggle('active',activeFilter==='unread');
        unreadTabBtn.setAttribute('aria-pressed',String(activeFilter==='unread'));

        listWrap.replaceChildren();
        if(!data.length){
          listWrap.append(el('div',{class:'notif-empty'},el('span',{class:'notif-empty-icon'},icon('bell')),el('strong',{},'You’re all caught up'),el('p',{class:'quiet'},'Replies, doctor answers, and reactions to your conversations will appear here.')));
          return;
        }
        const visible=activeFilter==='unread'?data.filter(n=>!Number(n.is_read)):data;
        if(!visible.length){
          listWrap.append(el('div',{class:'notif-empty'},el('span',{class:'notif-empty-icon'},icon('bell')),el('strong',{},'All caught up'),el('p',{class:'quiet'},'No unread notifications right now.')));
          return;
        }
        const unreadItems=visible.filter(n=>!Number(n.is_read));
        const readItems=visible.filter(n=>Number(n.is_read));
        if(unreadItems.length){
          listWrap.append(el('div',{class:'notif-group-title'},'New'));
          unreadItems.forEach(n=>listWrap.append(buildItem(n)));
        }
        if(readItems.length){
          listWrap.append(el('div',{class:'notif-group-title'},'Earlier'));
          readItems.forEach(n=>listWrap.append(buildItem(n)));
        }
      }
      renderList();
    }catch(e){
      if(dialog.isConnected)listWrap.replaceChildren(el('p',{class:'notice error notif-filter-empty'},e.message));
    }
  }
  function openCommunityPhotoPicker(p, onUpdated) {
    if (typeof window.openPhotoPicker !== 'function') {
      toast('Photo uploader is unavailable right now.');
      return;
    }
    const healthPic = (p && p.health_profile_pic) || user.profile_pic || '';
    window.openPhotoPicker({
      title: 'Update community profile picture',
      allowHealthPhoto: Boolean(healthPic),
      healthPhotoUrl: media(healthPic),
      onUploadBlob: async (blob) => {
        const fd = new FormData();
        fd.set('mode', 'upload');
        fd.set('profile_pic', blob, 'community-avatar.jpg');
        const res = await api('update_community_avatar', fd, 'POST');
        if (p) p.profile_pic = res.community_pic;
        syncOwnAvatars(res.community_pic);
        if (typeof onUpdated === 'function') onUpdated(res.community_pic);
        toast('Community profile picture saved.');
      },
      onUseHealthPhoto: async () => {
        const res = await api('update_community_avatar', { mode: 'use_health_photo' }, 'POST');
        if (p) p.profile_pic = res.community_pic;
        syncOwnAvatars(res.community_pic);
        if (typeof onUpdated === 'function') onUpdated(res.community_pic);
        toast('Health profile image copied to Community.');
      }
    });
  }
  function openCommunityCoverPicker(p, onUpdated) {
    if (typeof window.openPhotoPicker !== 'function') {
      toast('Cover customizer is unavailable right now.');
      return;
    }
    const currentCover = (p && p.community_cover) || user.community_cover || '';
    const selectedPresetId = currentCover.startsWith('preset:')
      ? currentCover.slice(7)
      : (currentCover ? '' : DEFAULT_COVER_ID);
    const updateCoverUi = (nextCover) => {
      user.community_cover = nextCover || null;
      if (p) p.community_cover = nextCover || null;
      document.querySelectorAll('.profile-cover-img').forEach(img => applyCoverImage(img, nextCover));
      if (typeof onUpdated === 'function') onUpdated(nextCover);
    };
    window.openPhotoPicker({
      title: 'Customize cover image',
      cropTitle: 'Crop cover photo',
      crop: {
        shape: 'rect',
        stageW: 280,
        stageH: 132,
        cropW: 260,
        cropH: 75,
        outW: 1248,
        outH: 360,
        hint: 'Drag to reposition and zoom to frame your cover banner.'
      },
      presets: SYSTEM_COVERS,
      selectedPresetId,
      allowDefaultReset: Boolean(currentCover && currentCover !== 'preset:' + DEFAULT_COVER_ID),
      resetLabel: 'Reset to default cover',
      onSelectPreset: async (presetId) => {
        const res = await api('update_community_cover', { mode: 'preset', preset: presetId }, 'POST');
        updateCoverUi(res.community_cover);
        toast('Community cover updated.');
      },
      onResetDefault: async () => {
        const res = await api('update_community_cover', { mode: 'default' }, 'POST');
        updateCoverUi(res.community_cover);
        toast('Default system cover restored.');
      },
      onUploadBlob: async (blob) => {
        const fd = new FormData();
        fd.set('mode', 'upload');
        fd.set('cover_pic', blob, 'community-cover.jpg');
        const res = await api('update_community_cover', fd, 'POST');
        updateCoverUi(res.community_cover);
        toast('Custom cover photo saved.');
      }
    });
  }
  async function profilePage(){
    if(user.role==='guest'&&!params.get('uid')){main.append(empty('Make this space yours.','Create an account to build your community profile.',el('a',{class:'button primary',href:'login?mode=register'},'Create an account')));return;}
    const uid=params.get('uid')||user.uid;const {profile:p}=await api('get_profile',{targetUid:uid});
    const coverImg=el('img',{class:'profile-cover-img',alt:'Community profile cover'});
    applyCoverImage(coverImg, p.community_cover);
    const cover=el('div',{class:'profile-cover'},coverImg);
    if(p.is_owner){
      cover.append(el('button',{
        type:'button',
        class:'profile-cover-btn',
        'aria-label':'Customize cover image',
        title:'Customize cover image',
        onclick:()=>openCommunityCoverPicker(p)
      },icon('camera'),el('span',{},'Edit cover')));
    }
    const card=el('section',{class:'card'},cover);const actions=el('div',{class:'profile-buttons'});
    if(p.is_owner)actions.append(button('Edit profile',()=>editProfile(p),'button','settings'));else{
      actions.append(button(p.followed_by_user?'Following':'Follow',async e=>{
        if(!memberOnly())return;
        const btn = e.currentTarget || e.target?.closest?.('button');
        const r=await api('follow',{followedUid:uid},'POST');
        const isFollowed = r.status==='followed';
        p.followed_by_user = isFollowed;
        if (btn) btn.textContent = isFollowed ? 'Following' : 'Follow';
        toast(isFollowed ? 'You’re now following this member.' : 'Member unfollowed.');
      },'button primary','plus'),button('Message',async()=>{if(!memberOnly())return;const r=await api('initiate',{target_uid:uid},'POST','messages.php');navigate('messages?chat='+r.conversation_id);},'button','community'),iconButton('Block member','lock',()=>blockMember(uid)));
    }
    if(p.role==='pharmacy'&&Number(p.is_verified)){
      actions.append(el('a',{class:'button',href:'find-pharmacies?uid='+encodeURIComponent(uid)},'Pharmacy info'));
    }
    const profileAvatarNode = p.is_owner
      ? el('div', { class: 'profile-avatar-edit' },
          avatar(p.name, p.profile_pic, 'large'),
          el('button', {
            type: 'button',
            class: 'profile-avatar-btn',
            'aria-label': 'Update community profile picture',
            title: 'Update community profile picture',
            onclick: () => openCommunityPhotoPicker(p)
          }, icon('camera'))
        )
      : avatar(p.name, p.profile_pic, 'large');
    card.append(el('div',{class:'profile-main'},profileAvatarNode,actions));const info=el('div',{class:'profile-info'},el('h1',{},el('span',{class:'author-name'},plain(p.name),verifiedBadge(p.role,p.is_verified))),el('p',{class:'quiet'},memberRoleLabel(p.role,p.is_verified,false,' · Community contributor')));
    if(p.bio)info.append(el('p',{class:'profile-bio'},plain(p.bio)));
    const facts=el('div',{class:'profile-facts'},'Joined '+p.join_month_year);['location','education','profession','languages'].forEach(f=>{if(p[f])facts.append(el('span',{},plain(p[f])));});info.append(facts);
    let links={};try{links=typeof p.social_links==='string'?JSON.parse(p.social_links):p.social_links||{};}catch{}
    const socials=el('div',{class:'profile-facts'});Object.entries(links).forEach(([label,url])=>{if(/^https:\/\//i.test(url))socials.append(el('a',{href:url,target:'_blank',rel:'noopener noreferrer'},plain(label)));});info.append(socials);
    if(Array.isArray(p.badges)&&p.badges.length){
      let badgeUid=0;
      const svgEl=(tag,attrs={})=>{
        const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
        Object.entries(attrs).forEach(([k,v])=>{if(v!==undefined&&v!==null)node.setAttribute(k,String(v));});
        return node;
      };
      const badgePalettes={
        default:{c1:'#94a3b8',c2:'#64748b',rim:'#94a3b8',ink:'#64748b',accent:'#cbd5e1'},
        bronze:{c1:'#e29d5b',c2:'#8d4916',rim:'#f6c794',ink:'#fff8ef',accent:'#5c2c09'},
        silver:{c1:'#e2e8f0',c2:'#64748b',rim:'#ffffff',ink:'#ffffff',accent:'#475569'},
        gold:{c1:'#fde047',c2:'#b45309',rim:'#fef9c3',ink:'#fffdf5',accent:'#92400e'},
        emerald:{c1:'#34d399',c2:'#047857',rim:'#a7f3d0',ink:'#ffffff',accent:'#064e3b'},
        sapphire:{c1:'#60a5fa',c2:'#1d4ed8',rim:'#dbeafe',ink:'#ffffff',accent:'#1e3a8a'},
        amethyst:{c1:'#c084fc',c2:'#6b21a8',rim:'#f3e8ff',ink:'#ffffff',accent:'#4c1d95'},
        crimson:{c1:'#fb7185',c2:'#be123c',rim:'#ffe4e6',ink:'#ffffff',accent:'#881337'},
        platinum:{c1:'#f1f5f9',c2:'#475569',rim:'#ffffff',ink:'#0f172a',accent:'#1e293b'},
        diamond:{c1:'#67e8f9',c2:'#6366f1',rim:'#ecfeff',ink:'#ffffff',accent:'#312e81'}
      };
      const makeDesignedBadgeSvg=(category,tierName,isDefault=false,cls='community-badge-svg')=>{
        const tier=isDefault?'default':String(tierName||'bronze').replace(/[^a-z]/g,'');
        const pal=badgePalettes[tier]||badgePalettes.bronze;
        const uid=`mb${++badgeUid}`;
        const svg=svgEl('svg',{viewBox:'0 0 64 64',class:cls,'aria-hidden':'true'});
        const defs=svgEl('defs');
        const grad=svgEl('linearGradient',{id:`${uid}g`,x1:'12%',y1:'8%',x2:'88%',y2:'92%'});
        grad.append(svgEl('stop',{offset:'0%','stop-color':pal.c1}),svgEl('stop',{offset:'100%','stop-color':pal.c2}));
        const sheen=svgEl('linearGradient',{id:`${uid}s`,x1:'0%',y1:'0%',x2:'0%',y2:'100%'});
        sheen.append(svgEl('stop',{offset:'0%','stop-color':'#ffffff','stop-opacity':'0.42'}),svgEl('stop',{offset:'55%','stop-color':'#ffffff','stop-opacity':'0'}));
        defs.append(grad,sheen);
        svg.append(defs);

        const bodyFill=tier==='default'?'rgba(148,163,184,0.12)':`url(#${uid}g)`;
        let cyShift=0;

        if(tier==='default'){
          svg.append(svgEl('path',{d:'M32 7 L53 17 V34 C53 46.5 43.5 54.5 32 59 C20.5 54.5 11 46.5 11 34 V17 Z',fill:bodyFill,stroke:pal.rim,'stroke-width':'2.2','stroke-dasharray':'4 3','stroke-linejoin':'round'}));
          svg.append(svgEl('path',{d:'M32 12.5 L48 20.5 V33.5 C48 43 40.5 49.5 32 53 C23.5 49.5 16 43 16 33.5 V20.5 Z',fill:'none',stroke:pal.rim,'stroke-width':'1.2',opacity:'0.5'}));
        }else if(tier==='bronze'){
          svg.append(svgEl('path',{d:'M32 6 L53 15 V33 C53 45.5 43.5 54 32 58.5 C20.5 54 11 45.5 11 33 V15 Z',fill:bodyFill,stroke:pal.rim,'stroke-width':'2.4','stroke-linejoin':'round'}));
          svg.append(svgEl('path',{d:'M32 11 L48 18 V32.5 C48 42.2 40.5 49 32 52.8 C23.5 49 16 42.2 16 32.5 V18 Z',fill:`url(#${uid}s)`,stroke:pal.rim,'stroke-width':'1.1',opacity:'0.75'}));
          svg.append(svgEl('circle',{cx:'21',cy:'19',r:'1.5',fill:pal.rim}),svgEl('circle',{cx:'43',cy:'19',r:'1.5',fill:pal.rim}));
        }else if(tier==='silver'){
          svg.append(svgEl('path',{d:'M14 45 C7 38 6 26 11 17 C13 22 14 27 12 31 C15 34 16 39 14 45 Z',fill:pal.rim,opacity:'0.88'}));
          svg.append(svgEl('path',{d:'M50 45 C57 38 58 26 53 17 C51 22 50 27 52 31 C49 34 48 39 50 45 Z',fill:pal.rim,opacity:'0.88'}));
          svg.append(svgEl('circle',{cx:'32',cy:'32',r:'20',fill:bodyFill,stroke:pal.rim,'stroke-width':'2.5'}));
          svg.append(svgEl('circle',{cx:'32',cy:'32',r:'15.5',fill:`url(#${uid}s)`,stroke:pal.rim,'stroke-width':'1.2',opacity:'0.8'}));
        }else if(tier==='gold'){
          cyShift=-3;
          svg.append(svgEl('path',{d:'M21 41 L16 58 L24 53 L29 58 L31 44 Z',fill:pal.accent,stroke:pal.rim,'stroke-width':'1.4','stroke-linejoin':'round'}));
          svg.append(svgEl('path',{d:'M43 41 L48 58 L40 53 L35 58 L33 44 Z',fill:pal.accent,stroke:pal.rim,'stroke-width':'1.4','stroke-linejoin':'round'}));
          svg.append(svgEl('circle',{cx:'32',cy:'29',r:'20',fill:bodyFill,stroke:pal.rim,'stroke-width':'2.6'}));
          svg.append(svgEl('circle',{cx:'32',cy:'29',r:'15.2',fill:`url(#${uid}s)`,stroke:pal.rim,'stroke-width':'1.3',opacity:'0.85'}));
          svg.append(svgEl('path',{d:'M27 7 L32 3 L37 7 L32 10 Z',fill:pal.rim}));
        }else if(tier==='emerald'){
          svg.append(svgEl('polygon',{points:'32,5 55,18 55,46 32,59 9,46 9,18',fill:bodyFill,stroke:pal.rim,'stroke-width':'2.4','stroke-linejoin':'round'}));
          svg.append(svgEl('polygon',{points:'32,5 55,18 32,29 9,18',fill:'#ffffff',opacity:'0.18'}));
          svg.append(svgEl('polygon',{points:'32,11 49,21 49,43 32,53 15,43 15,21',fill:'none',stroke:pal.rim,'stroke-width':'1.2',opacity:'0.8'}));
        }else if(tier==='sapphire'){
          svg.append(svgEl('polygon',{points:'32,4 39,14 51,11 48,23 59,29 49,37 53,49 40,48 32,59 24,48 11,49 15,37 5,29 16,23 13,11 25,14',fill:bodyFill,stroke:pal.rim,'stroke-width':'2.2','stroke-linejoin':'round'}));
          svg.append(svgEl('circle',{cx:'32',cy:'32',r:'15.5',fill:pal.accent,stroke:pal.rim,'stroke-width':'1.8'}));
          svg.append(svgEl('circle',{cx:'32',cy:'32',r:'13.5',fill:`url(#${uid}s)`}));
        }else if(tier==='amethyst'){
          svg.append(svgEl('path',{d:'M15 24 L4 18 L8 28 L5 34 L15 36 Z M49 24 L60 18 L56 28 L59 34 L49 36 Z',fill:pal.rim,opacity:'0.9'}));
          svg.append(svgEl('path',{d:'M32 10 L51 18 V35 C51 46 42 53.5 32 58 C22 53.5 13 46 13 35 V18 Z',fill:bodyFill,stroke:pal.rim,'stroke-width':'2.4','stroke-linejoin':'round'}));
          svg.append(svgEl('polygon',{points:'32,4 36,9 32,14 28,9',fill:pal.rim,stroke:pal.accent,'stroke-width':'1'}));
          svg.append(svgEl('path',{d:'M32 16 L46 22 V34 C46 42.5 39 48.5 32 52 C25 48.5 18 42.5 18 34 V22 Z',fill:`url(#${uid}s)`}));
        }else if(tier==='crimson'){
          svg.append(svgEl('path',{d:'M22 44 L17 59 L25 54 L29 59 L31 46 Z M42 44 L47 59 L39 54 L35 59 L33 46 Z',fill:pal.c2,stroke:pal.rim,'stroke-width':'1.3','stroke-linejoin':'round'}));
          svg.append(svgEl('circle',{cx:'32',cy:'30',r:'21',fill:bodyFill,stroke:pal.rim,'stroke-width':'2.4','stroke-dasharray':'6 2.5'}));
          svg.append(svgEl('circle',{cx:'32',cy:'30',r:'17.5',fill:bodyFill,stroke:pal.rim,'stroke-width':'1.6'}));
          svg.append(svgEl('circle',{cx:'32',cy:'30',r:'15',fill:`url(#${uid}s)`}));
          cyShift=-2;
        }else if(tier==='platinum'){
          cyShift=2;
          svg.append(svgEl('path',{d:'M20 14 L23 5 L32 10 L41 5 L44 14 Z',fill:pal.rim,stroke:pal.accent,'stroke-width':'1.4','stroke-linejoin':'round'}));
          svg.append(svgEl('path',{d:'M32 13 L53 20 V36 C53 47 43.5 55 32 59 C20.5 55 11 47 11 36 V20 Z',fill:bodyFill,stroke:pal.accent,'stroke-width':'2.2','stroke-linejoin':'round'}));
          svg.append(svgEl('path',{d:'M32 16 L49 22 V35.5 C49 44.2 41 50.8 32 54.4 C23 50.8 15 44.2 15 35.5 V22 Z',fill:'none',stroke:pal.accent,'stroke-width':'1.3',opacity:'0.5'}));
        }else{
          cyShift=2;
          svg.append(svgEl('path',{d:'M18 14 L21 5 L27 10 L32 4 L37 10 L43 5 L46 14 Z',fill:pal.rim,stroke:pal.accent,'stroke-width':'1.3','stroke-linejoin':'round'}));
          svg.append(svgEl('polygon',{points:'32,12 53,22 50,45 32,59 14,45 11,22',fill:bodyFill,stroke:pal.rim,'stroke-width':'2.5','stroke-linejoin':'round'}));
          svg.append(svgEl('polygon',{points:'32,12 53,22 32,33 11,22',fill:'#ffffff',opacity:'0.22'}));
          svg.append(svgEl('path',{d:'M10 12 L11.5 8.5 L13 12 L16.5 13.5 L13 15 L11.5 18.5 L10 15 L6.5 13.5 Z',fill:pal.rim}));
          svg.append(svgEl('path',{d:'M54 12 L55.5 8.5 L57 12 L60.5 13.5 L57 15 L55.5 18.5 L54 15 L50.5 13.5 Z',fill:pal.rim}));
        }

        const iconG=svgEl('g',{transform:`translate(0,${cyShift})`});
        if(category==='doctor_article'){
          iconG.append(
            svgEl('path',{d:'M24 21 H35 L41 27 V42 A2 2 0 0 1 39 44 H24 A2 2 0 0 1 22 42 V23 A2 2 0 0 1 24 21 Z',fill:pal.ink}),
            svgEl('path',{d:'M35 21 V27 H41',fill:'none',stroke:pal.accent,'stroke-width':'1.6','stroke-linejoin':'round'}),
            svgEl('path',{d:'M26 30 H37 M26 34.5 H37 M26 39 H33',stroke:pal.accent,'stroke-width':'2.1','stroke-linecap':'round'})
          );
        }else if(category==='doctor_reply'){
          iconG.append(
            svgEl('path',{d:'M29 21 H35 V28 H42 V34 H35 V41 H29 V34 H22 V28 H29 Z',fill:pal.ink}),
            svgEl('path',{d:'M22 31 H27 L29.5 26.5 L33 35.5 L35.5 31 H42',fill:'none',stroke:pal.accent,'stroke-width':'1.9','stroke-linecap':'round','stroke-linejoin':'round'})
          );
        }else if(category==='patient_question'){
          iconG.append(
            svgEl('path',{d:'M32 20 L35.5 28.5 L44 32 L35.5 35.5 L32 44 L28.5 35.5 L20 32 L28.5 28.5 Z',fill:pal.ink}),
            svgEl('circle',{cx:'41.5',cy:'23',r:'2.2',fill:pal.ink,opacity:'0.9'}),
            svgEl('circle',{cx:'22.5',cy:'41',r:'1.6',fill:pal.ink,opacity:'0.75'})
          );
        }else{
          iconG.append(
            svgEl('path',{d:'M32 42.5 L29.8 40.5 C23.8 35.1 20 31.6 20 27.2 C20 23.8 22.7 21.2 26.1 21.2 C28.1 21.2 30.1 22.2 32 24 C33.9 22.2 35.9 21.2 37.9 21.2 C41.3 21.2 44 23.8 44 27.2 C44 31.6 40.2 35.1 34.2 40.5 Z',fill:pal.ink}),
            svgEl('path',{d:'M26 28.5 C27.2 26.5 29.5 26.2 31 27.5',fill:'none',stroke:pal.accent,'stroke-width':'1.7','stroke-linecap':'round'})
          );
        }
        svg.append(iconG);
        return svg;
      };
      const badgeWrap=el('div',{class:'profile-badges','aria-label':'Community achievements'});
      const openBadgeModal=(b)=>{
        const m=modal(plain(b.name)+' · Milestones');
        const count=Number(b.count||0);
        const target=Number(b.next_target||0);
        const metric=plain(b.metric_label||'Contributions');
        const tiers=Array.isArray(b.tiers)?b.tiers:[];
        const nextTierObj=target>0?tiers.find(t=>Number(t.threshold)===target):tiers[tiers.length-1];
        const spotlightTier=nextTierObj?nextTierObj.tier:b.tier;
        const pct=target>0?Math.min(1,Math.max(0,count/target)):1;
        const r=38;
        const circ=+(2*Math.PI*r).toFixed(2);
        const offset=+(circ*(1-pct)).toFixed(2);
        const ring=svgEl('svg',{viewBox:'0 0 88 88',class:'badge-ring-svg','aria-hidden':'true'});
        ring.append(
          svgEl('circle',{cx:'44',cy:'44',r:String(r),fill:'none',stroke:'var(--line)','stroke-width':'4.5'}),
          svgEl('circle',{
            cx:'44',cy:'44',r:String(r),fill:'none',
            stroke:target>0?'var(--primary)':'var(--secondary)',
            'stroke-width':'4.5','stroke-linecap':'round',
            'stroke-dasharray':String(circ),'stroke-dashoffset':String(offset),
            transform:'rotate(-90 44 44)'
          })
        );
        const remaining=Math.max(0,target-count);
        const spotlight=el('div',{class:'badge-spotlight'},
          el('div',{class:'badge-spotlight-ring'},
            ring,
            el('div',{class:'badge-spotlight-crest'},makeDesignedBadgeSvg(b.category,spotlightTier,false,'badge-crest-lg'))
          ),
          el('div',{class:'badge-spotlight-copy'},
            el('span',{class:'badge-spotlight-eyebrow'},target>0?'Next Milestone':'All Milestones Complete'),
            el('strong',{class:'badge-spotlight-title'},target>0?plain(b.next_name):plain(b.name)),
            el('div',{class:'badge-spotlight-stat'},
              el('strong',{},count.toLocaleString()),
              target>0?` of ${target.toLocaleString()} ${metric}`:` ${metric} achieved`
            ),
            el('p',{class:'quiet badge-spotlight-note'},
              target>0?`${remaining.toLocaleString()} more to unlock this crest`:'You have reached the pinnacle tier in this category.'
            )
          )
        );
        const ladder=el('div',{class:'badge-ladder'});
        tiers.forEach(t=>{
          const isNext=target>0&&Number(t.threshold)===target;
          const rowCls='badge-ladder-row'+(t.unlocked?' is-unlocked':(isNext?' is-next':' is-locked'));
          ladder.append(
            el('div',{class:rowCls},
              el('span',{class:'badge-ladder-crest'},makeDesignedBadgeSvg(b.category,t.tier,false,'badge-crest-md')),
              el('div',{class:'badge-ladder-copy'},
                el('strong',{},plain(t.name)),
                el('small',{},`${Number(t.threshold).toLocaleString()}+ ${metric}`)
              ),
              el('span',{class:'badge-ladder-state'},t.unlocked?'Earned':(isNext?`${count.toLocaleString()} / ${Number(t.threshold).toLocaleString()}`:'Locked'))
            )
          );
        });
        m.body.append(spotlight,ladder);
      };
      p.badges.forEach(b=>{
        const tier=String(b.tier||'bronze').replace(/[^a-z]/g,'');
        const labelTxt=b.is_default&&b.next_name
          ?`${plain(b.name)} (${plain(b.label)} · Next: ${plain(b.next_name)})`
          :`${plain(b.name)} — ${plain(b.label)}`;
        const btn=el('button',{
          type:'button',
          class:`community-badge-icon tier-${tier}${b.is_default?' is-default':''}`,
          'aria-label':labelTxt,
          title:`${labelTxt}. Click to view milestones.`,
          onclick:()=>openBadgeModal(b)
        },makeDesignedBadgeSvg(b.category,b.tier,Boolean(b.is_default),'badge-crest-profile'));
        badgeWrap.append(btn);
      });
      info.append(badgeWrap);
    }
    info.append(el('div',{class:'profile-stats'},button('',()=>followList(uid,'followers'),'').appendChild(el('span',{},el('strong',{},p.followers_count),'Followers')).parentNode,button('',()=>followList(uid,'following'),'').appendChild(el('span',{},el('strong',{},p.following_count),'Following')).parentNode));card.append(info);main.append(card);
    if(p.locked){main.append(empty('This profile is locked.','Only existing followers can see this member’s profile details and conversations.'));return;}
    const tabs=el('div',{class:'tabs'});const wall=el('section');main.append(tabs,wall);
    const choices=[['wall','Posts'],['shared','Shared'],['answers','Answers'],...(p.is_owner?[['saved','Saved (private)']]:[])];let chosen=p.is_owner&&params.get('tab')==='saved'?'saved':'wall';
    const show=async tab=>{++feedVersion;chosen=tab;[...tabs.children].forEach(b=>{b.classList.toggle('active',b.dataset.tab===tab);b.setAttribute('aria-pressed',b.dataset.tab===tab);});wall.replaceChildren();
      if(tab==='answers'){const data=await api('get_user_answers',{targetUid:uid});if(chosen!==tab)return;if(!data.length)wall.append(empty('No answers yet.','Helpful answers from this member will appear here.'));data.forEach(a=>wall.append(el('a',{class:'card result-post',href:'single-post?id='+a.post_id},el('strong',{},plain(a.post_title||'Community question')),el('p',{},plain(a.content)))));}
      else{state.filter=tab;state.sort='recent';initFeed(wall,tab==='saved'?'':uid);}
    };
    choices.forEach(([tab,label])=>{const b=button(label,()=>show(tab),tab===chosen?'active':'');b.dataset.tab=tab;tabs.append(b);});await show(chosen);
  }
  async function followList(uid,type){const m=modal(type==='followers'?'Followers':'Following');m.body.append(el('p',{class:'quiet'},'Loading members...'));try{const data=await api('get_follow_list',{targetUid:uid,type});m.body.replaceChildren(...data.map(personRow));if(!data.length)m.body.append(el('p',{class:'quiet'},'No members to show yet.'));}catch(e){m.body.replaceChildren(el('p',{class:'notice error'},e.message));}}
  function editProfile(p){
    const m=modal('Make your profile feel like you');
    m.dialog.classList.add('edit-profile-dialog');
    const headerTitleWrap=m.dialog.querySelector('.dialog-header h2');
    if(headerTitleWrap){
      headerTitleWrap.insertAdjacentElement('afterend',el('p',{class:'edit-profile-subtitle'},'Customize how your profile appears across community discussions and replies.'));
    }
    const form=el('form',{class:'edit-profile-form'});
    const fields={};
    const previewCoverImg=el('img',{class:'edit-profile-cover-img',alt:'Profile cover preview'});
    applyCoverImage(previewCoverImg,p.community_cover);
    const previewAvatarHolder=el('div',{class:'edit-profile-avatar-holder'},avatar(p.name,p.profile_pic,'large'));
    const previewName=el('strong',{class:'edit-profile-preview-name'},plain(p.name)||'Your name');
    const previewRole=el('span',{class:'quiet edit-profile-preview-role'},memberRoleLabel(p.role,p.is_verified,false,' · Community contributor'));
    const previewCard=el('section',{class:'edit-profile-preview','aria-label':'Profile appearance preview'},
      el('div',{class:'edit-profile-cover'},
        previewCoverImg,
        el('button',{type:'button',class:'edit-profile-cover-btn',onclick:()=>openCommunityCoverPicker(p,nextCover=>applyCoverImage(previewCoverImg,nextCover))},icon('camera'),el('span',{},'Customize cover'))
      ),
      el('div',{class:'edit-profile-preview-bar'},
        el('div',{class:'profile-avatar-edit'},
          previewAvatarHolder,
          el('button',{type:'button',class:'profile-avatar-btn','aria-label':'Change profile picture',title:'Change profile picture',onclick:()=>openCommunityPhotoPicker(p,nextPic=>previewAvatarHolder.replaceChildren(avatar(name.input.value||p.name,nextPic,'large')))},icon('camera'))
        ),
        el('div',{class:'edit-profile-preview-meta'},
          el('div',{class:'author-name'},previewName,verifiedBadge(p.role,p.is_verified)),
          previewRole
        )
      )
    );

    const name=field('Display name','input',{value:plain(p.name),maxLength:100,required:true,placeholder:'How members see your name'});
    name.input.addEventListener('input',()=>{
      const next=name.input.value.trim()||'Your name';
      previewName.textContent=next;
    });

    const bioId='edit-profile-bio';
    const bioCount=el('span',{class:'edit-profile-counter','aria-live':'polite'});
    const bioInput=el('textarea',{id:bioId,value:plain(p.bio||''),maxLength:1500,placeholder:'Share your interests, health journey, or what brings you to this community…'});
    fields.bio=bioInput;
    const syncBioCount=()=>{bioCount.textContent=`${bioInput.value.length} / 1500`;};
    syncBioCount();
    bioInput.addEventListener('input',syncBioCount);
    const bioField=el('div',{class:'field edit-profile-bio-field'},
      el('div',{class:'edit-profile-label-row'},el('label',{for:bioId},'A little about you'),bioCount),
      bioInput
    );

    const identitySection=el('div',{class:'edit-profile-section'},
      el('div',{class:'edit-profile-section-head'},el('h3',{},'Identity & bio')),
      name.node,
      bioField
    );

    const detailsGrid=el('div',{class:'edit-profile-grid'});
    for(const [key,label,ph] of [
      ['location','Location','City or country'],
      ['languages','Languages','e.g. English, Malay, Bengali'],
      ['education','Education','School, university, or degree'],
      ['profession','Profession','Role or field of work']
    ]){
      const f=field(label,'input',{value:plain(p[key]||''),maxLength:255,placeholder:ph});
      fields[key]=f.input;
      detailsGrid.append(f.node);
    }
    const detailsSection=el('div',{class:'edit-profile-section'},
      el('div',{class:'edit-profile-section-head'},el('h3',{},'Background & details'),el('span',{class:'quiet'},'Shown on your profile according to your privacy controls.')),
      detailsGrid
    );

    let links={};try{links=typeof p.social_links==='string'?JSON.parse(p.social_links):p.social_links||{};}catch{}
    const website=field('Website or social link (HTTPS)','input',{type:'url',value:links.Website||'',placeholder:'https://example.com',maxLength:500});
    website.node.append(el('small',{},'Optional · Only valid https:// links are displayed on your profile.'));
    const linkSection=el('div',{class:'edit-profile-section'},
      el('div',{class:'edit-profile-section-head'},el('h3',{},'Website & links')),
      website.node
    );

    const error=el('div',{class:'notice error',role:'alert',hidden:true});
    const cancelBtn=button('Cancel',()=>m.dialog.close(),'button');
    const submit=el('button',{class:'button primary',type:'submit'},'Save profile');
    const footer=el('div',{class:'edit-profile-footer'},error,el('div',{class:'dialog-actions'},cancelBtn,submit));

    form.append(previewCard,identitySection,detailsSection,linkSection,footer);
    form.onsubmit=async e=>{
      e.preventDefault();
      if(submit.disabled)return;
      error.hidden=true;
      const webVal=website.input.value.trim();
      if(webVal&&!/^https:\/\/\S+$/i.test(webVal)){
        error.textContent='Please enter a valid link starting with https://.';
        error.hidden=false;
        website.input.focus();
        return;
      }
      submit.disabled=true;
      submit.textContent='Saving…';
      try{
        const fd=new FormData();
        fd.set('name',name.input.value);
        Object.entries(fields).forEach(([k,input])=>fd.set(k,input.value));
        links.Website=webVal;
        fd.set('social_links',JSON.stringify(links));
        await api('update_profile',fd,'POST');
        user.name=name.input.value.trim()||user.name;
        m.dialog.close();
        toast('Community profile updated.');
        await renderCurrentRoute();
      }catch(e){
        error.textContent=e.message;
        error.hidden=false;
      }finally{
        submit.disabled=false;
        submit.textContent='Save profile';
      }
    };
    m.body.append(form);
  }
  async function personalisationPage(){
    if(!memberOnly())return;preferences=(await api('get_preferences')).preferences;
    main.append(heading('A feed that feels like you.','Choose what you want to see. You can change your mind any time.','YOUR PREFERENCES'));
    const card=el('section',{class:'card'},el('h2',{},'What matters to you?'),el('p',{class:'quiet'},'Follow topics to see more. Hide topics to remove them from your feed. Neutral keeps them available for discovery.'));
    const topics=[...new Set(['MentalHealth','Nutrition','Fitness','Diabetes','HeartHealth','Sleep','WomensHealth','Parenting','HealthyAging','Mindfulness','Vaccines','GeneralHealth',...preferences.followed_topics,...preferences.blocked_topics].map(x=>x.toLowerCase()))];
    const grid=el('div',{class:'topic-grid'}),controls=Object.create(null);
    const addTopic=topic=>{if(controls[topic])return;const select=el('select',{'aria-label':'Preference for '+topic});[['neutral','Discover'],['follow','Follow'],['block','Hide']].forEach(([v,t])=>select.append(el('option',{value:v},t)));select.value=preferences.blocked_topics.includes(topic)?'block':preferences.followed_topics.includes(topic)?'follow':'neutral';controls[topic]=select;grid.append(el('label',{class:'topic-choice'},el('span',{},'#'+topic),select));};topics.forEach(addTopic);card.append(grid);
    const custom=field('Add another topic','input',{placeholder:'e.g. asthma',maxLength:40});card.append(custom.node,button('Add topic',()=>{const topic=custom.input.value.toLowerCase().replace(/[^\p{L}\p{N}_]/gu,'');if(!topic)throw new Error('Enter a topic name.');if(new TextEncoder().encode(topic).length>60)throw new Error('Use a shorter topic name.');addTopic(topic);custom.input.value='';}));
    const learn=el('input',{type:'checkbox',checked:preferences.learn_activity});card.append(el('label',{class:'check-row'},learn,'Use my reading activity to improve recommendations'),el('p',{class:'quiet'},'Optional and off by default. When enabled, reading a post for at least five seconds adds a small topic preference. Turning it off clears learned preferences.'));
    card.append(el('div',{class:'dialog-actions'},button('Reset choices',()=>{Object.values(controls).forEach(c=>c.value='neutral');learn.checked=false;toast('Choices reset. Save to apply.');}),button('Save preferences',async()=>{const interests=Object.keys(controls).filter(k=>controls[k].value==='follow'),blocked_interests=Object.keys(controls).filter(k=>controls[k].value==='block');if(interests.length>30||blocked_interests.length>30)throw new Error('Choose up to 30 followed topics and 30 hidden topics.');await api('update_interests',{interests,blocked_interests,learn_activity:learn.checked},'POST');toast('Preferences saved. Your next feed will reflect these choices.');},'button primary','check')));main.append(card,el('a',{class:'button',href:'community'},'See your feed',icon('arrow')));
  }
  async function settingsPage(){
    if(!memberOnly())return;const privacy=(await api('get_privacy')).privacy;main.append(heading('Your space. Your boundaries.','Simple controls for what you share and who can reach you.','SETTINGS & PRIVACY'));
    const appearance=el('section',{class:'card'},el('h2',{},'Appearance'));const theme=el('input',{type:'checkbox',checked:document.body.classList.contains('dark-mode'),'aria-label':'Dark appearance',onchange:()=>{document.body.classList.toggle('dark-mode',theme.checked);localStorage.setItem('darkMode',String(theme.checked));}});appearance.append(el('div',{class:'settings-row'},el('div',{},el('h3',{},'Dark appearance'),el('p',{},'A softer screen for evening browsing.')),theme));main.append(appearance);
    const card=el('section',{class:'card'},el('h2',{},'Privacy'));
    for(const [key,title,description] of [['post_visibility','Your posts','Choose who can see your posts, including saved and shared copies.'],['comment_visibility','Your replies','Choose who can see your replies in conversations.'],['message_permission','Message requests','Choose who can send you a message. “Followers” means people who follow you.'],['bio','About you','Control who can read your bio.'],['location','Location','Control who can see your location.'],['education','Education','Control who can see your education.'],['profession','Profession','Control who can see your profession.'],['languages','Languages','Control who can see your languages.'],['social_links','Social links','Control who can see your website and social links.']]) {
      const select=el('select',{'aria-label':title});[['everyone','Everyone'],['followers','Followers'],['no_one','Only me']].forEach(([v,t])=>select.append(el('option',{value:v},key==='message_permission'&&v==='no_one'?'No one':t)));select.value=({public:'everyone',private:'no_one'}[privacy[key]]||privacy[key]||'everyone');
      select.onchange=async()=>{const previous=({public:'everyone',private:'no_one'}[privacy[key]]||privacy[key]||'everyone');select.disabled=true;try{await api('update_privacy',{key,value:select.value},'POST');privacy[key]=select.value;toast('Privacy setting saved.');}catch(e){select.value=previous;toast(e.message);}finally{select.disabled=false;}};
      card.append(el('div',{class:'settings-row'},el('div',{},el('h3',{},title),el('p',{},description)),select));
    }
    const lock=el('input',{type:'checkbox',checked:!!privacy.lock_profile,'aria-label':'Lock profile'});lock.onchange=async()=>{lock.disabled=true;try{await api('update_privacy',{key:'lock_profile',value:lock.checked},'POST');toast('Profile privacy saved.');}catch(e){lock.checked=!lock.checked;toast(e.message);}finally{lock.disabled=false;}};
    card.append(el('div',{class:'settings-row'},el('div',{},el('h3',{},'Lock profile'),el('p',{},'Only existing followers can see profile details and posts. New follows are disabled while locked.')),lock));main.append(card);
    const blocked=el('section',{class:'card'}),messageBlocks=el('section',{class:'card'});main.append(blocked,messageBlocks);
    async function loadBlocks(section,messaging=false){
      section.replaceChildren(el('h2',{},messaging?'Message blocks and ignored requests':'Blocked members'),el('p',{class:'quiet'},'Loading members...'));
      try{const result=await api('get_blocked_users',{},'GET',messaging?'messages.php':'community.php');const all=messaging?[...result.data.blocked,...result.data.ignored]:result;
        section.replaceChildren(el('h2',{},messaging?'Message blocks and ignored requests':'Blocked members'));
        if(!all.length)section.append(el('p',{class:'quiet'},messaging?'No message blocks or ignored requests.':'You have not blocked anyone.'));
        all.forEach(p=>{const row=el('div',{class:'settings-row'},plain(p.name)+(messaging?' - '+p.block_type:''),button(messaging?'Remove':'Unblock',async()=>{await api('unblock_user',messaging?{block_id:p.block_id,...(p.convo_id?{convo_id:p.convo_id}:{})}:{targetUid:p.uid},'POST',messaging?'messages.php':'community.php');await loadBlocks(section,messaging);toast(messaging?'Message restriction removed.':'Member unblocked.');},'button small'));section.append(row);});
      }catch(e){section.replaceChildren(el('h2',{},messaging?'Message blocks and ignored requests':'Blocked members'),el('p',{class:'notice error'},e.message),button('Retry '+(messaging?'message restrictions':'blocked members'),()=>loadBlocks(section,messaging),'button small'));}
    }
    await Promise.all([loadBlocks(blocked),loadBlocks(messageBlocks,true)]);
    main.append(el('section',{class:'card'},el('h2',{},'Account'),el('p',{class:'quiet'},'Your health dashboard and main account remain active even if you sleep or remove your Community profile.'),el('div',{class:'dialog-actions'},el('a',{href:'profile',class:'button'},'Manage health profile'),button('Sleep Community',()=>openSleepCommunityModal(),'button','clock'),button('Delete Community Profile',()=>openDeleteCommunityModal(),'button danger','logout'))));
  }
  function openSleepCommunityModal(){
    const m=modal('Sleep Community Profile');
    const warn=el('p',{class:'quiet'},'During Community Sleep Mode, your Community profile, posts, replies, and messages are hidden everywhere across Community — as if you do not exist here — until the sleep period ends. Your main Health Dashboard remains unaffected and wakes up Community automatically afterwards.');
    const form=el('form');
    const dur=el('select',{id:'community-sleep-days','aria-label':'Community sleep duration'});
    [[3,'3 days'],[7,'7 days'],[15,'15 days'],[30,'30 days']].forEach(([d,lbl])=>dur.append(el('option',{value:String(d)},lbl)));
    const fieldWrap=el('label',{class:'field'},el('span',{},'Sleep duration'),dur);
    const errBox=el('p',{class:'notice error',hidden:true,role:'alert'});
    const cancelBtn=button('Cancel',()=>m.dialog.close(),'button');
    const submitBtn=el('button',{type:'submit',class:'button primary'},'Sleep Community');
    form.append(fieldWrap,errBox,el('div',{class:'dialog-actions'},cancelBtn,submitBtn));
    form.onsubmit=async e=>{
      e.preventDefault();
      errBox.hidden=true; errBox.textContent='';
      submitBtn.disabled=true;
      try{
        const res=await api('sleep_community',{days:dur.value},'POST');
        m.dialog.close();
        location.href=res.redirect||dashboard();
      }catch(err){
        errBox.textContent=(err&&err.message)||'Could not enable Community Sleep Mode.';
        errBox.hidden=false;
        submitBtn.disabled=false;
      }
    };
    m.body.append(warn,form);
  }
  function openDeleteCommunityModal(){
    const m=modal('Delete Community Profile');
    const warn=el('p',{class:'quiet'},'Deleting your Community profile permanently removes your posts, comments, reactions, saved posts, followers, messages, community preferences, and Community profile picture. Your main MEDeLIFE Health Dashboard and medical records will not be affected.');
    const form=el('form');
    const pwd=field('Account password','input',{type:'password',required:true,autocomplete:'current-password',placeholder:'Enter your password'});
    const confirm=field('Type DELETE to confirm','input',{type:'text',required:true,placeholder:'DELETE'});
    const errBox=el('p',{class:'notice error',hidden:true,role:'alert'});
    const cancelBtn=button('Cancel',()=>m.dialog.close(),'button');
    const delBtn=el('button',{type:'submit',class:'button danger'},'Delete Community Profile');
    form.append(pwd.node,confirm.node,errBox,el('div',{class:'dialog-actions'},cancelBtn,delBtn));
    form.onsubmit=async e=>{
      e.preventDefault();
      errBox.hidden=true;
      errBox.textContent='';
      if(confirm.input.value.trim()!=='DELETE'){
        errBox.textContent='Please type DELETE in all caps to confirm.';
        errBox.hidden=false;
        return;
      }
      delBtn.disabled=true;
      try{
        const res=await api('delete_community_profile',{password:pwd.input.value,confirm_text:confirm.input.value.trim()},'POST');
        m.dialog.close();
        location.href=res.redirect||dashboard();
      }catch(err){
        errBox.textContent=(err&&err.message)||'Could not delete Community profile.';
        errBox.hidden=false;
        delBtn.disabled=false;
      }
    };
    m.body.append(warn,form);
  }
  async function insightsPage(){
    if(!memberOnly())return;
    main.append(heading('The difference you’re making.','A simple view of your contributions to the community.','YOUR INSIGHTS'));
    let selectedDays=14, selectedMetric='engagement', chartMode='line';
    const toolbar=el('div',{class:'insights-toolbar'});
    const periodTitle=el('div',{class:'insights-period-meta'},el('strong',{},'Creator dashboard'),el('span',{class:'quiet',id:'insights-window-label'},'Performance across the last 14 days'));
    const rangeTabs=el('div',{class:'tabs insights-range-tabs','aria-label':'Insights time range'});
    const bodyWrap=el('div',{class:'insights-dashboard-body'});
    toolbar.append(periodTitle,rangeTabs);
    main.append(toolbar,bodyWrap);

    const svgEl=(tag,attrs={},...children)=>{
      const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
      Object.entries(attrs).forEach(([k,v])=>{if(v!==null&&v!==undefined)node.setAttribute(k,String(v));});
      children.flat().forEach(c=>{if(c)node.append(c);});
      return node;
    };

    const metricConfigs=[
      {key:'total_posts',seriesKey:'posts',periodKey:'posts',label:'Conversations started'},
      {key:'total_likes',seriesKey:'reactions',periodKey:'reactions',label:'Reactions received'},
      {key:'total_comments',seriesKey:'replies',periodKey:'replies',label:'Replies you’ve shared'},
      {key:'total_followers',seriesKey:'followers',periodKey:'followers',label:'People following you'},
      {key:'total_views',seriesKey:'views',periodKey:'views',label:'Opted-in reads'},
      {key:'saves_received',seriesKey:'engagement',periodKey:'saves',label:'Post saves'}
    ];

    const chartMetrics=[
      {key:'engagement',label:'Total engagement',unit:'interactions'},
      {key:'views',label:'Opted in reads',unit:'reads'},
      {key:'reactions',label:'Reactions',unit:'reactions'},
      {key:'replies',label:'Replies',unit:'replies'},
      {key:'followers',label:'New followers',unit:'followers'}
    ];

    const buildSparkline=(series,field)=>{
      const vals=series.map(d=>Number(d[field]||0));
      const max=Math.max(1,...vals);
      const w=120, h=28, pad=3;
      const pts=vals.map((v,i)=>{
        const x=vals.length>1?pad+(i/(vals.length-1))*(w-pad*2):w/2;
        const y=h-pad-(v/max)*(h-pad*2);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      }).join(' ');
      const poly=svgEl('polyline',{fill:'none',stroke:'currentColor','stroke-width':'2','stroke-linecap':'round','stroke-linejoin':'round',points:pts,class:'sparkline-path'});
      return svgEl('svg',{viewBox:`0 0 ${w} ${h}`,class:'metric-sparkline','aria-hidden':'true'},poly);
    };

    async function loadInsights(days){
      selectedDays=days;
      $('#insights-window-label').textContent=`Performance across the last ${days} days`;
      [...rangeTabs.children].forEach(b=>{
        const active=Number(b.dataset.days)===days;
        b.classList.toggle('active',active);
        b.setAttribute('aria-pressed',String(active));
      });
      const {data}=await api('get_insights',{days},'GET','insights_api.php');
      const series=Array.isArray(data.daily_series)?data.daily_series:[];
      const curr=data.period_current||{}, prev=data.period_previous||{};
      bodyWrap.replaceChildren();

      // Insights KPI Grid (.metrics)
      const metrics=el('div',{class:'metrics'});
      const kpiCards=[];
      metricConfigs.forEach(cfg=>{
        const totalVal=Number(data[cfg.key]||0);
        const cVal=Number(curr[cfg.periodKey]||0);
        const pVal=Number(prev[cfg.periodKey]||0);
        const diff=cVal-pVal;
        const deltaText=diff>0?`+${diff} in last ${days}d`:diff<0?`${diff} in last ${days}d`:`${cVal} in last ${days}d`;
        const deltaClass=diff>0?'metric-delta up':'metric-delta';
        const card=el('section',{
          class:'card metric'+(selectedMetric===cfg.seriesKey?' active':''),
          tabIndex:0,
          role:'button',
          'aria-label':`${cfg.label}: ${totalVal.toLocaleString()}. Show ${cfg.label} on trend graph.`
        },
          el('div',{class:'metric-top'},el('span',{},cfg.label),el('small',{class:deltaClass},deltaText)),
          el('strong',{},totalVal.toLocaleString()),
          buildSparkline(series,cfg.seriesKey)
        );
        const selectCard=()=>{
          selectedMetric=cfg.seriesKey;
          kpiCards.forEach(c=>c.node.classList.toggle('active',c.seriesKey===selectedMetric));
          renderMainChart();
        };
        card.onclick=selectCard;
        card.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();selectCard();}};
        kpiCards.push({node:card,seriesKey:cfg.seriesKey});
        metrics.append(card);
      });
      bodyWrap.append(metrics,el('p',{class:'quiet insights-footnote'},'Reading counts include only members who enable activity based recommendations. They are not total impressions.'));

      // Trend Chart Card (Line Graph & Bar Chart)
      const chartCard=el('section',{class:'card insights-chart-card','aria-label':'Performance over time'});
      const chartHeader=el('div',{class:'insights-chart-header'});
      const chartTitleWrap=el('div',{},
        el('h2',{},'Performance over time'),
        el('p',{class:'quiet',id:'chart-hover-readout'},'Select a metric or hover over a day to inspect daily activity.')
      );
      const modeTabs=el('div',{class:'tabs chart-mode-tabs','aria-label':'Chart style'});
      [['line','Line graph'],['bar','Bar chart']].forEach(([m,lbl])=>{
        const b=button(lbl,()=>{chartMode=m;[...modeTabs.children].forEach(x=>{x.classList.toggle('active',x===b);x.setAttribute('aria-pressed',String(x===b));});renderMainChart();},chartMode===m?'active':'');
        b.setAttribute('aria-pressed',String(chartMode===m));
        modeTabs.append(b);
      });
      chartHeader.append(chartTitleWrap,modeTabs);

      const metricPillRow=el('div',{class:'tabs chart-metric-tabs','aria-label':'Chart metric'});
      const stage=el('div',{class:'insights-svg-stage'});
      chartCard.append(chartHeader,metricPillRow,stage);
      bodyWrap.append(chartCard);

      function renderMainChart(){
        metricPillRow.replaceChildren();
        chartMetrics.forEach(cm=>{
          const b=button(cm.label,()=>{
            selectedMetric=cm.key;
            kpiCards.forEach(c=>c.node.classList.toggle('active',c.seriesKey===selectedMetric));
            renderMainChart();
          },selectedMetric===cm.key?'active':'');
          b.setAttribute('aria-pressed',String(selectedMetric===cm.key));
          metricPillRow.append(b);
        });
        const activeMeta=chartMetrics.find(m=>m.key===selectedMetric)||chartMetrics[0];
        const vals=series.map(d=>Number(d[activeMeta.key]||0));
        const sumWindow=vals.reduce((a,b)=>a+b,0);
        const maxVal=Math.max(4,...vals);
        const readout=$('#chart-hover-readout',chartCard);
        const defaultReadout=`${sumWindow.toLocaleString()} ${activeMeta.unit} in the last ${days} days`;
        if(readout)readout.textContent=defaultReadout;

        const W=680, H=230, padL=36, padR=20, padT=20, padB=36;
        const plotW=W-padL-padR, plotH=H-padT-padB;
        const svg=svgEl('svg',{viewBox:`0 0 ${W} ${H}`,class:'insights-main-svg',role:'img','aria-label':`${activeMeta.label} ${chartMode} chart`});

        // Grid lines & Y-axis labels
        [0, 0.5, 1].forEach(step=>{
          const y=padT+plotH*(1-step);
          const labelVal=Math.round(maxVal*step);
          svg.append(
            svgEl('line',{x1:padL,y1:y,x2:W-padR,y2:y,class:'chart-grid-line'}),
            svgEl('text',{x:padL-8,y:y+4,'text-anchor':'end',class:'chart-axis-text'},String(labelVal))
          );
        });

        const coords=series.map((d,i)=>{
          const x=series.length>1?padL+(i/(series.length-1))*plotW:padL+plotW/2;
          const v=Number(d[activeMeta.key]||0);
          const y=padT+plotH-(v/maxVal)*plotH;
          return {x,y,v,label:d.label,date:d.date};
        });

        // X-axis date ticks
        const stride=series.length>14?4:series.length>7?2:1;
        coords.forEach((pt,i)=>{
          if(i%stride===0||i===coords.length-1){
            svg.append(svgEl('text',{x:pt.x,y:H-10,'text-anchor':'middle',class:'chart-axis-text'},pt.label));
          }
        });

        if(chartMode==='line' && coords.length){
          const areaPts=[`${coords[0].x.toFixed(1)},${(padT+plotH).toFixed(1)}`,...coords.map(c=>`${c.x.toFixed(1)},${c.y.toFixed(1)}`),`${coords[coords.length-1].x.toFixed(1)},${(padT+plotH).toFixed(1)}`].join(' ');
          const linePts=coords.map(c=>`${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
          const areaPoly=svgEl('polygon',{points:areaPts,class:'chart-area-fill'});
          const linePoly=svgEl('polyline',{points:linePts,fill:'none',class:'chart-line-path'});
          svg.append(areaPoly,linePoly);
          coords.forEach((pt,i)=>{
            const dot=svgEl('circle',{
              cx:pt.x.toFixed(1),
              cy:pt.y.toFixed(1),
              r:'4.5',
              class:'chart-point',
              tabindex:'0',
              role:'button',
              'aria-label':`${pt.label}: ${pt.v} ${activeMeta.unit}`,
              style:`transition-delay:${Math.min(i*25,300)}ms`
            });
            const showTip=()=>{if(readout)readout.textContent=`${pt.label} · ${pt.v.toLocaleString()} ${activeMeta.unit}`;};
            dot.addEventListener('mouseenter',showTip);
            dot.addEventListener('focus',showTip);
            dot.addEventListener('mouseleave',()=>{if(readout)readout.textContent=defaultReadout;});
            svg.append(dot);
          });
        } else if(coords.length){
          const slotW=plotW/Math.max(1,coords.length);
          const barW=Math.max(8,Math.min(28,slotW*0.62));
          coords.forEach((pt,i)=>{
            const barH=Math.max(4,(pt.v/maxVal)*plotH);
            const bx=pt.x-barW/2;
            const by=padT+plotH-barH;
            const rect=svgEl('rect',{
              x:bx.toFixed(1),
              y:by.toFixed(1),
              width:barW.toFixed(1),
              height:barH.toFixed(1),
              rx:'4',
              class:'chart-bar-rect',
              tabindex:'0',
              role:'button',
              'aria-label':`${pt.label}: ${pt.v} ${activeMeta.unit}`,
              style:`transition-delay:${Math.min(i*20,280)}ms`
            });
            const showTip=()=>{if(readout)readout.textContent=`${pt.label} · ${pt.v.toLocaleString()} ${activeMeta.unit}`;};
            rect.addEventListener('mouseenter',showTip);
            rect.addEventListener('focus',showTip);
            rect.addEventListener('mouseleave',()=>{if(readout)readout.textContent=defaultReadout;});
            svg.append(rect);
          });
        }

        stage.replaceChildren(svg);
        requestAnimationFrame(()=>svg.classList.add('is-animated'));
      }
      renderMainChart();

      // Breakdown Grid: Interaction Donut Chart + Audience & Topic Reach
      const breakdownGrid=el('div',{class:'insights-breakdown-grid'});

      // Interaction Distribution Card
      const interactCard=el('section',{class:'card insights-panel'},el('h2',{},'How people interact'),el('p',{class:'quiet'},'Breakdown of community actions across your discussions.'));
      const breakdownItems=Array.isArray(data.interaction_breakdown)?data.interaction_breakdown:[];
      const totalActions=breakdownItems.reduce((s,x)=>s+Number(x.count||0),0);
      const donutColors=['#c43b35','#258354','#17212b','#596575','#94a3b8'];
      const r=48, circ=2*Math.PI*r;
      const donutSvg=svgEl('svg',{viewBox:'0 0 128 128',class:'insights-donut-svg',role:'img','aria-label':'Interaction breakdown ring chart'});
      donutSvg.append(svgEl('circle',{cx:'64',cy:'64',r:String(r),fill:'none',class:'donut-track','stroke-width':'14'}));
      let offsetAcc=0;
      breakdownItems.forEach((item,idx)=>{
        const count=Number(item.count||0);
        if(count<=0||totalActions<=0)return;
        const seg=(count/totalActions)*circ;
        const circle=svgEl('circle',{
          cx:'64',cy:'64',r:String(r),fill:'none',
          stroke:donutColors[idx%donutColors.length],
          'stroke-width':'14',
          'stroke-dasharray':`${seg.toFixed(2)} ${(circ-seg).toFixed(2)}`,
          'stroke-dashoffset':String((-offsetAcc).toFixed(2)),
          class:'donut-segment'
        });
        offsetAcc+=seg;
        donutSvg.append(circle);
      });
      donutSvg.append(
        svgEl('text',{x:'64',y:'60','text-anchor':'middle',class:'donut-center-value'},totalActions.toLocaleString()),
        svgEl('text',{x:'64',y:'76','text-anchor':'middle',class:'donut-center-label'},'Actions')
      );

      const barList=el('div',{class:'insights-bar-list'});
      breakdownItems.forEach((item,idx)=>{
        const count=Number(item.count||0);
        const pct=totalActions>0?Math.round((count/totalActions)*100):0;
        const ratio=totalActions>0?Math.max(0.04,count/totalActions):0;
        const fill=el('div',{class:'insights-bar-fill',style:`--bar-scale:${ratio};background:${donutColors[idx%donutColors.length]}`});
        barList.append(el('div',{class:'insights-bar-row'},
          el('div',{class:'insights-bar-meta'},
            el('span',{class:'insights-bar-label'},el('span',{class:'legend-dot',style:`background:${donutColors[idx%donutColors.length]}`}),item.label),
            el('strong',{},`${count.toLocaleString()} (${pct}%)`)
          ),
          el('div',{class:'insights-bar-track'},fill)
        ));
      });
      interactCard.append(el('div',{class:'insights-donut-layout'},donutSvg,barList));

      // Audience & Topic Reach Card
      const audienceCard=el('section',{class:'card insights-panel'},el('h2',{},'Audience and topic reach'),el('p',{class:'quiet'},'Who engages with your posts and which topics resonate most.'));
      const aud=data.audience||{followers_pct:0,non_followers_pct:100};
      const fPct=Math.max(0,Math.min(100,Number(aud.followers_pct||0)));
      const nfPct=Math.max(0,100-fPct);
      const splitWrap=el('div',{class:'audience-split-block'},
        el('div',{class:'insights-bar-meta'},
          el('span',{},`Followers ${fPct}%`),
          el('span',{},`Non followers ${nfPct}%`)
        ),
        el('div',{class:'audience-split-bar'},
          el('div',{class:'audience-seg followers',style:`--bar-scale:${Math.max(0.05,fPct/100)}`}),
          el('div',{class:'audience-seg non-followers',style:`--bar-scale:${Math.max(0.05,nfPct/100)}`})
        )
      );
      audienceCard.append(splitWrap);

      const topics=Array.isArray(data.top_topics)&&data.top_topics.length?data.top_topics:null;
      const formats=Array.isArray(data.content_formats)?data.content_formats:[];
      audienceCard.append(el('h3',{class:'insights-subhead'},topics?'Top performing topics':'Content format reach'));
      const topicList=el('div',{class:'insights-bar-list'});
      if(topics){
        const maxTopicEng=Math.max(1,...topics.map(t=>Number(t.engagement||1)));
        topics.forEach(t=>{
          const ratio=Math.max(0.08,Number(t.engagement||1)/maxTopicEng);
          topicList.append(el('div',{class:'insights-bar-row'},
            el('div',{class:'insights-bar-meta'},el('span',{},'#'+t.tag),el('strong',{},`${t.posts} ${t.posts===1?'post':'posts'} · ${t.engagement} actions`)),
            el('div',{class:'insights-bar-track'},el('div',{class:'insights-bar-fill secondary',style:`--bar-scale:${ratio}`}))
          ));
        });
      } else {
        const maxFmt=Math.max(1,...formats.map(f=>Number(f.engagement||0)));
        formats.forEach(f=>{
          const ratio=Number(f.posts)>0?Math.max(0.08,Number(f.engagement||1)/maxFmt):0;
          topicList.append(el('div',{class:'insights-bar-row'},
            el('div',{class:'insights-bar-meta'},el('span',{},f.label),el('strong',{},`${f.posts} ${f.posts===1?'post':'posts'}`)),
            el('div',{class:'insights-bar-track'},el('div',{class:'insights-bar-fill secondary',style:`--bar-scale:${ratio}`}))
          ));
        });
      }
      audienceCard.append(topicList);
      breakdownGrid.append(interactCard,audienceCard);
      bodyWrap.append(breakdownGrid);

      // Top Performing Posts
      bodyWrap.append(el('h2',{class:'insights-section-heading'},'Conversations that connected'));
      if(!data.top_posts.length){
        bodyWrap.append(empty('Every conversation starts somewhere.','Ask a thoughtful question or share an experience to start contributing.',button('Start a conversation',()=>{if(memberOnly())navigate('create-post');},'button primary')));
      } else {
        const maxPostScore=Math.max(1,...data.top_posts.map(p=>Number(p.likes_count||0)*2+Number(p.comments_count||0)*3+Number(p.views_count||0)+Number(p.saves_count||0)));
        data.top_posts.forEach(p=>{
          const score=Number(p.likes_count||0)*2+Number(p.comments_count||0)*3+Number(p.views_count||0)+Number(p.saves_count||0);
          const ratio=Math.max(0.06,score/maxPostScore);
          const rowCard=el('a',{class:'card result-post insights-post-row',href:'single-post?id='+p.id},
            el('div',{class:'insights-post-top'},
              el('strong',{},plain(p.title||p.content).slice(0,120)),
              el('span',{class:'type-label'},p.type==='article'?'DOCTOR’S PERSPECTIVE':'COMMUNITY QUESTION')
            ),
            el('p',{},`${p.likes_count} reactions · ${p.comments_count} replies · ${Number(p.saves_count||0)} saves · ${Number(p.views_count||0)} reads`),
            el('div',{class:'insights-bar-track'},el('div',{class:'insights-bar-fill',style:`--bar-scale:${ratio}`}))
          );
          bodyWrap.append(rowCard);
        });
      }

      requestAnimationFrame(()=>bodyWrap.classList.add('charts-ready'));
    }

    [[7,'Last 7 days'],[14,'Last 14 days'],[28,'Last 28 days']].forEach(([d,lbl])=>{
      const b=button(lbl,()=>loadInsights(d),d===selectedDays?'active':'');
      b.dataset.days=String(d);
      b.setAttribute('aria-pressed',String(d===selectedDays));
      rangeTabs.append(b);
    });

    await loadInsights(14);
  }
  async function messagesPage(){
    if(!memberOnly())return;
    main.append(heading('A more personal conversation.','Connect privately. You decide which message requests to accept.','YOUR MESSAGES'));

    let conversations=[];
    let active=null,version=0,timer,reply=null,lastSignature='';
    let listFilter='all',listQuery='';

    const makeTicksSvg=(isRead)=>{
      const ns='http://www.w3.org/2000/svg';
      const svg=document.createElementNS(ns,'svg');
      svg.setAttribute('viewBox','0 0 18 11');
      svg.setAttribute('class','msg-ticks'+(isRead?' is-read':''));
      svg.setAttribute('aria-label',isRead?'Read':'Sent');
      const p1=document.createElementNS(ns,'path');
      p1.setAttribute('d','M1.5 5.8 L4.8 9.2 L11.4 1.8');
      const p2=document.createElementNS(ns,'path');
      p2.setAttribute('d','M6.2 5.8 L9.5 9.2 L16.2 1.8');
      svg.append(p1,p2);
      return svg;
    };
    const parseMsgDate=(ts)=>{
      if(!ts)return null;
      const s=String(ts).trim();
      const d=new Date(s.includes('T')?s:s.replace(' ','T'));
      return Number.isNaN(d.getTime())?null:d;
    };
    const msgDayKey=(d)=>d?`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`:'';
    const formatDayDivider=(d)=>{
      if(!d)return'';
      const now=new Date();
      const todayKey=msgDayKey(now);
      const yest=new Date(now);yest.setDate(yest.getDate()-1);
      const key=msgDayKey(d);
      if(key===todayKey)return'Today';
      if(key===msgDayKey(yest))return'Yesterday';
      return d.toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric'});
    };
    const formatClock=(d)=>d?d.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'}):'';

    const openNewChatModal=()=>{
      const m=modal('Start a conversation');
      const searchInp=el('input',{class:'search-input',type:'search',placeholder:'Search people by name…','aria-label':'Search people to message'});
      const results=el('div',{class:'search-results msg-picker-results','aria-live':'polite'},el('p',{class:'quiet'},'Type at least two characters to find someone to message.'));
      m.body.append(searchInp,results);
      searchInp.focus();
      let st,sv=0;
      searchInp.oninput=()=>{
        clearTimeout(st);
        const cur=++sv;
        const q=searchInp.value.trim();
        if(q.length<2){results.replaceChildren(el('p',{class:'quiet'},'Type at least two characters to find someone to message.'));return;}
        st=setTimeout(async()=>{
          results.replaceChildren(el('p',{class:'quiet'},'Searching…'));
          try{
            const res=await api('search',{q});
            if(cur!==sv)return;
            const people=(res.users||[]).filter(u=>u.uid!==user.uid);
            results.replaceChildren();
            if(!people.length){results.append(el('p',{class:'quiet'},'No matching members found.'));return;}
            people.forEach(p=>{
              const msgBtn=button('Message',async()=>{
                const started=await api('initiate',{target_uid:p.uid},'POST','messages.php');
                m.dialog.close();
                await reloadConversations();
                const found=conversations.find(item=>String(item.id)===String(started.conversation_id));
                if(found)await openChat(found);
              },'button primary small');
              results.append(el('div',{class:'msg-picker-row'},
                avatar(p.name,p.profile_pic,'small'),
                el('div',{class:'msg-picker-meta'},
                  el('div',{class:'author-name'},el('strong',{},plain(p.name)),verifiedBadge(p.role,p.is_verified)),
                  el('small',{class:'quiet'},memberRoleLabel(p.role,p.is_verified))
                ),
                msgBtn
              ));
            });
          }catch(err){
            results.replaceChildren(el('p',{class:'notice error'},err.message));
          }
        },260);
      };
    };

    const inboxTitleCount=el('span',{class:'msg-unread-total',hidden:true});
    const newChatBtn=button('New',openNewChatModal,'button small msg-new-btn','plus');
    newChatBtn.setAttribute('aria-label','New conversation');
    newChatBtn.title='Start a new conversation';

    const listSearch=el('input',{type:'search',class:'msg-search-input',placeholder:'Search inbox…','aria-label':'Filter conversations'});
    const filterTabs=el('div',{class:'msg-filter-tabs',role:'tablist','aria-label':'Conversation filters'});
    const listItems=el('div',{class:'msg-thread-list'});
    const sidebar=el('aside',{class:'conversation-list msg-sidebar','aria-label':'Conversations'},
      el('div',{class:'msg-sidebar-head'},
        el('div',{class:'msg-sidebar-title'},el('strong',{},'Inbox'),inboxTitleCount),
        newChatBtn
      ),
      el('div',{class:'msg-search-wrap'},icon('search'),listSearch),
      filterTabs,
      listItems
    );

    const pane=el('section',{class:'chat-pane','aria-label':'Active conversation'});
    const shellLayout=el('div',{class:'message-layout'},sidebar,pane);
    main.append(shellLayout);

    const renderEmptyPane=()=>{
      shellLayout.classList.remove('has-active-chat');
      pane.replaceChildren(
        el('div',{class:'msg-empty-pane'},
          el('span',{class:'msg-empty-icon','aria-hidden':'true'},icon('community')),
          el('h3',{},'Your private inbox'),
          el('p',{class:'quiet'},'Choose a conversation from the left or start a new encrypted message with a member.'),
          button('Find someone to message',openNewChatModal,'button primary small','plus')
        )
      );
    };

    const renderList=()=>{
      const unreadThreads=conversations.filter(c=>Number(c.unread_count)>0).length;
      const requestThreads=conversations.filter(c=>c.status==='pending').length;
      if(unreadThreads>0){inboxTitleCount.textContent=String(unreadThreads);inboxTitleCount.hidden=false;}
      else inboxTitleCount.hidden=true;

      filterTabs.replaceChildren();
      [
        ['all','All',conversations.length],
        ['unread','Unread',unreadThreads],
        ['requests','Requests',requestThreads]
      ].forEach(([key,label,cnt])=>{
        const tab=el('button',{
          type:'button',
          class:'msg-filter-pill'+(listFilter===key?' is-active':''),
          role:'tab',
          'aria-selected':String(listFilter===key),
          onclick:()=>{listFilter=key;renderList();}
        },label,cnt>0?el('span',{class:'msg-pill-count'},String(cnt)):null);
        filterTabs.append(tab);
      });

      const q=listQuery.trim().toLowerCase();
      const filtered=conversations.filter(c=>{
        if(listFilter==='unread'&&!Number(c.unread_count))return false;
        if(listFilter==='requests'&&c.status!=='pending')return false;
        if(q){
          const hay=`${plain(c.other_name)} ${plain(c.last_message||'')}`.toLowerCase();
          if(!hay.includes(q))return false;
        }
        return true;
      });

      listItems.replaceChildren();
      if(!conversations.length){
        listItems.append(
          el('div',{class:'msg-list-empty'},
            el('p',{class:'quiet'},'No conversations yet.'),
            button('Find a member',openNewChatModal,'button small','search')
          )
        );
        return;
      }
      if(!filtered.length){
        listItems.append(
          el('div',{class:'msg-list-empty'},
            el('p',{class:'quiet'},q?'No conversations match your search.':'Nothing in this filter.')
          )
        );
        return;
      }

      filtered.forEach(c=>{
        const isActive=active&&String(active.id)===String(c.id);
        const hasUnread=Number(c.unread_count)>0;
        const rawPrev=plain(c.last_message||'');
        const preview=rawPrev
          ?(c.last_sender_id===user.uid?'You: '+rawPrev:rawPrev)
          :'New message request';
        const timeStr=c.last_message_at||c.last_updated?relativeTime(c.last_message_at||c.last_updated):'';

        const b=button('',()=>openChat(c),'msg-thread-item'+(isActive?' active':'')+(hasUnread?' is-unread':''));
        b.dataset.id=c.id;
        b.append(
          el('div',{class:'msg-thread-avatar'},
            avatar(c.other_name,c.other_pic),
            hasUnread?el('span',{class:'msg-unread-dot','aria-hidden':'true'}):null
          ),
          el('div',{class:'msg-thread-body'},
            el('div',{class:'msg-thread-top'},
              el('span',{class:'msg-thread-name'},
                el('strong',{},plain(c.other_name)),
                verifiedBadge(c.other_role,c.other_verified)
              ),
              timeStr?el('time',{class:'msg-thread-time'},timeStr):null
            ),
            el('div',{class:'msg-thread-bottom'},
              el('small',{class:'msg-thread-preview'},preview.slice(0,68)),
              hasUnread
                ?el('span',{class:'msg-unread-badge'},c.unread_count+' unread')
                :(c.status==='pending'?el('span',{class:'msg-status-tag'},'Request'):null)
            )
          )
        );
        listItems.append(b);
      });
    };

    listSearch.oninput=()=>{listQuery=listSearch.value;renderList();};

    async function reloadConversations(){
      const data=await api('get_conversations',{},'GET','messages.php');
      conversations=Array.isArray(data.data)?data.data:[];
      renderList();
    }

    const closeOpenMenus=()=>{
      pane.querySelectorAll('.msg-menu-popover').forEach(p=>p.hidden=true);
      pane.querySelectorAll('.msg-more-btn[aria-expanded="true"]').forEach(b=>b.setAttribute('aria-expanded','false'));
    };
    const onDocClick=(e)=>{if(!e.target.closest('.msg-menu-wrap'))closeOpenMenus();};
    const onDocKey=(e)=>{if(e.key==='Escape')closeOpenMenus();};
    document.addEventListener('click',onDocClick);
    document.addEventListener('keydown',onDocKey);

    async function openChat(c){
      clearTimeout(timer);
      active=c;
      reply=null;
      lastSignature='';
      const current=++version;
      shellLayout.classList.add('has-active-chat');
      renderList();

      const backBtn=iconButton('Back to conversations','arrow',()=>{
        clearTimeout(timer);
        active=null;
        version++;
        shellLayout.classList.remove('has-active-chat');
        renderList();
        renderEmptyPane();
        if(params.has('chat'))history.replaceState(null,'','messages');
      });
      backBtn.classList.add('msg-back-btn');

      const profileHref='community-profile?uid='+encodeURIComponent(c.other_uid);
      const roleSub=c.status==='pending'
        ?'Message request · Private'
        :memberRoleLabel(c.other_role||'patient',c.other_verified)+' · Encrypted';

      const clearMenuBtn=button('Clear for me',()=>{
        closeOpenMenus();
        confirmAction('Clear this conversation?','This hides existing messages for you. The other member keeps their copy.',async()=>{
          await api('clear_chat',{convo_id:c.id},'POST','messages.php');
          await refresh();
        });
      },'msg-menu-item');
      clearMenuBtn.setAttribute('role','menuitem');
      const blockMenuBtn=button('Block messages',()=>{
        closeOpenMenus();
        confirmAction('Block messages from this member?','You can remove this block in Settings.',async()=>{
          await api('block_user',{blocked_uid:c.other_uid,type:'block'},'POST','messages.php');
          navigate('messages');
        });
      },'msg-menu-item is-danger');
      blockMenuBtn.setAttribute('role','menuitem');
      const menuPopover=el('div',{class:'msg-menu-popover',role:'menu',hidden:true},
        el('a',{class:'msg-menu-item',role:'menuitem',href:profileHref},'View profile'),
        clearMenuBtn,
        blockMenuBtn
      );
      const moreBtn=iconButton('Conversation options','more',()=>{
        const opening=menuPopover.hidden;
        closeOpenMenus();
        menuPopover.hidden=!opening;
        moreBtn.setAttribute('aria-expanded',String(opening));
      });
      moreBtn.classList.add('msg-more-btn');
      moreBtn.setAttribute('aria-haspopup','menu');
      moreBtn.setAttribute('aria-expanded','false');

      const headerSub=el('small',{class:'msg-header-sub'},roleSub);
      const chatHeader=el('header',{class:'msg-chat-header'},
        el('div',{class:'msg-header-peer'},
          backBtn,
          el('a',{class:'msg-header-avatar',href:profileHref,'aria-label':`View ${plain(c.other_name)}'s profile`},avatar(c.other_name,c.other_pic,'small')),
          el('div',{class:'msg-header-meta'},
            el('div',{class:'msg-header-name-row'},
              el('h2',{},plain(c.other_name)),
              verifiedBadge(c.other_role,c.other_verified)
            ),
            headerSub
          )
        ),
        el('div',{class:'msg-header-actions'},
          el('a',{class:'button small msg-profile-link',href:profileHref},'Profile'),
          el('div',{class:'msg-menu-wrap'},moreBtn,menuPopover)
        )
      );

      const controls=el('div',{class:'msg-controls'});
      const messages=el('div',{class:'chat-messages','aria-live':'polite'});
      const jumpBtn=button('Jump to latest',()=>{
        messages.scrollTo({top:messages.scrollHeight,behavior:'smooth'});
        jumpBtn.hidden=true;
      },'button small msg-jump-btn');
      jumpBtn.hidden=true;

      const replyBarText=el('span',{class:'msg-reply-snippet'});
      const clearReplyBtn=iconButton('Cancel reply','close',()=>{
        reply=null;
        replyBanner.hidden=true;
        replyBarText.textContent='';
      });
      clearReplyBtn.classList.add('msg-reply-clear');
      const replyBanner=el('div',{class:'msg-reply-banner',hidden:true},
        el('div',{class:'msg-reply-bar-copy'},
          el('strong',{},'Replying to'),
          replyBarText
        ),
        clearReplyBtn
      );

      const input=el('textarea',{
        maxLength:5000,
        placeholder:'Write a message…',
        'aria-label':'Your message',
        rows:1
      });
      input.disabled=true;
      const charCount=el('span',{class:'msg-char-count',hidden:true});
      const resizeInput=()=>{
        input.style.height='auto';
        input.style.height=Math.min(140,Math.max(40,input.scrollHeight))+'px';
        const len=input.value.length;
        if(len>=4000){
          charCount.textContent=`${len.toLocaleString()} / 5,000`;
          charCount.hidden=false;
          charCount.classList.toggle('is-limit',len>=4900);
        }else{
          charCount.hidden=true;
        }
      };
      input.addEventListener('input',resizeInput);

      const doSend=async()=>{
        if(!input.value.trim())throw new Error('Write a message first.');
        await api('send_message',{convo_id:c.id,text:input.value,...(reply?{reply_to_id:reply.id}:{})},'POST','messages.php');
        input.value='';
        resizeInput();
        reply=null;
        replyBanner.hidden=true;
        replyBarText.textContent='';
        await refresh();
      };
      const send=button('Send',doSend,'button primary msg-send-btn','arrow');
      send.disabled=true;send.dataset.locked='true';

      input.addEventListener('keydown',(e)=>{
        if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){
          e.preventDefault();
          if(!send.disabled)send.click();
        }
      });

      messages.addEventListener('scroll',()=>{
        const dist=messages.scrollHeight-messages.scrollTop-messages.clientHeight;
        jumpBtn.hidden=dist<140;
      });

      const composerShell=el('div',{class:'msg-composer-shell'},
        replyBanner,
        el('div',{class:'chat-input'},input,send),
        charCount
      );

      pane.replaceChildren(chatHeader,controls,el('div',{class:'msg-stream-wrap'},messages,jumpBtn),composerShell);

      async function refresh(){
        try{
          const r=await api('get_messages',{convo_id:c.id},'GET','messages.php');
          if(current!==version||!pane.isConnected)return;
          const signature=JSON.stringify(r);
          if(signature!==lastSignature){
            lastSignature=signature;
            const nearBottom=messages.scrollHeight-messages.scrollTop-messages.clientHeight<90;
            c.status=r.convo_status;
            headerSub.textContent=r.convo_status==='pending'
              ?'Message request · Private'
              :memberRoleLabel(c.other_role||'patient',c.other_verified)+' · Encrypted';

            controls.replaceChildren();
            const pendingMax=Number(r.pending_max||3);
            const pendingSent=Number(r.pending_sent_count??(Array.isArray(r.data)?r.data.filter(m=>m.sender_id===user.uid).length:0));
            const pendingRemaining=Math.max(0,pendingMax-pendingSent);
            if(r.convo_status==='pending'){
              const senderCopy=pendingSent>=pendingMax
                ?`Maximum ${pendingMax} text requests sent (${pendingSent}/${pendingMax}). Wait for this member to accept to send more.`
                :`You can send up to ${pendingMax} text requests before this member accepts (${pendingSent}/${pendingMax} sent).`;
              const banner=el('div',{class:'msg-request-banner'},
                el('div',{class:'msg-request-copy'},
                  el('strong',{},r.is_recipient?'Message request':'Awaiting acceptance'),
                  el('p',{class:'quiet'},r.is_recipient
                    ?'Accept to reply and continue this private conversation.'
                    :senderCopy)
                ),
                r.is_recipient?el('div',{class:'msg-request-actions'},
                  button('Accept',async()=>{await api('respond_request',{convo_id:c.id,status:'accepted'},'POST','messages.php');await refresh();},'button primary small'),
                  button('Ignore',async()=>{await api('respond_request',{convo_id:c.id,status:'ignored'},'POST','messages.php');await refresh();},'button small')
                ):null
              );
              controls.append(banner);
            }

            const isLocked=r.convo_status==='ignored'||(r.convo_status==='pending'&&(r.is_recipient||pendingSent>=pendingMax));
            input.disabled=isLocked;
            send.dataset.locked=String(isLocked);
            send.disabled=isLocked;
            if(r.convo_status==='ignored')input.placeholder='This conversation is closed.';
            else if(r.convo_status==='pending'&&r.is_recipient)input.placeholder='Accept this request above to reply…';
            else if(r.convo_status==='pending'&&pendingSent>=pendingMax)input.placeholder=`Waiting for acceptance (${pendingMax}/${pendingMax} sent)…`;
            else if(r.convo_status==='pending')input.placeholder=`Write a text request (${pendingRemaining} remaining)…`;
            else input.placeholder='Write a message…';

            const rows=Array.isArray(r.data)?r.data:[];
            const lastItem=rows[rows.length-1];
            if(lastItem){
              c.last_message=Number(lastItem.is_deleted)?'Message deleted':lastItem.message_text;
              c.last_sender_id=lastItem.sender_id;
              c.last_message_at=lastItem.created_at;
            }
            c.unread_count=0;
            renderList();

            messages.replaceChildren();
            if(!rows.length){
              messages.append(
                el('div',{class:'msg-thread-start'},
                  avatar(c.other_name,c.other_pic,'large'),
                  el('div',{class:'author-name'},el('strong',{},plain(c.other_name)),verifiedBadge(c.other_role,c.other_verified)),
                  el('p',{class:'quiet'},'Send a respectful note to start the conversation.')
                )
              );
            }else{
              let lastDay='';
              let prevSender='';
              let prevTimeMs=0;
              rows.forEach((msg,idx)=>{
                const d=parseMsgDate(msg.created_at);
                const day=msgDayKey(d);
                if(day&&day!==lastDay){
                  lastDay=day;
                  prevSender='';
                  messages.append(el('div',{class:'msg-day-divider'},el('span',{},formatDayDivider(d))));
                }

                const mine=msg.sender_id===user.uid;
                const tsMs=d?d.getTime():0;
                const samePrev=prevSender===msg.sender_id&&(tsMs===0||prevTimeMs===0||Math.abs(tsMs-prevTimeMs)<300000);
                const nextMsg=rows[idx+1];
                const nextDate=nextMsg?parseMsgDate(nextMsg.created_at):null;
                const sameNext=nextMsg&&nextMsg.sender_id===msg.sender_id&&(!d||!nextDate||(msgDayKey(d)===msgDayKey(nextDate)&&Math.abs(nextDate.getTime()-tsMs)<300000));
                prevSender=msg.sender_id;
                prevTimeMs=tsMs;

                const bubble=el('div',{
                  class:'bubble'
                    +(mine?' mine':'')
                    +(samePrev?' has-prev':'')
                    +(sameNext?' has-next':'')
                    +(msg.reaction?' has-reaction':'')
                });

                if(msg.reply_to_text&&!Number(msg.reply_is_deleted)){
                  bubble.append(el('div',{class:'msg-quote'},'Replying to: '+plain(msg.reply_to_text).slice(0,100)));
                }

                const timeTxt=formatClock(d)||relativeTime(msg.created_at);
                const metaRow=el('small',{class:'msg-bubble-meta'},
                  Number(msg.is_edited)?'Edited · ':'',
                  timeTxt,
                  mine&&!Number(msg.is_deleted)?makeTicksSvg(Boolean(Number(msg.is_read))):null
                );
                const textWrap=el('div',{class:'msg-text-wrap'},
                  el('span',{class:Number(msg.is_deleted)?'msg-deleted-text':'msg-body-text'},Number(msg.is_deleted)?'Message deleted':plain(msg.message_text)),
                  metaRow
                );
                bubble.append(textWrap);

                if(msg.reaction){
                  bubble.append(el('span',{class:'msg-reaction-pill','aria-label':'Reaction'},msg.reaction));
                }

                if(!Number(msg.is_deleted)){
                  const actBar=el('div',{class:'msg-bubble-actions'});
                  actBar.append(
                    button('Reply',()=>{
                      reply=msg;
                      replyBarText.textContent=plain(msg.message_text).slice(0,90);
                      replyBanner.hidden=false;
                      input.focus();
                    },'msg-action-btn'),
                    button('♡',async()=>{
                      await api('react_message',{msg_id:msg.id,reaction:msg.reaction?'':'❤️'},'POST','messages.php');
                      await refresh();
                    },'msg-action-btn'+(msg.reaction?' is-reacted':''))
                  );
                  if(mine){
                    actBar.append(
                      button('Edit',()=>{
                        const m=modal('Edit message');
                        const f=field('Message','textarea',{value:plain(msg.message_text),maxLength:5000});
                        m.body.append(f.node,button('Save',async()=>{
                          await api('edit_message',{msg_id:msg.id,text:f.input.value},'POST','messages.php');
                          m.dialog.close();
                          await refresh();
                        },'button primary'));
                      },'msg-action-btn'),
                      button('Delete',()=>confirmAction('Delete this message?','The message text will be removed for both members.',async()=>{
                        await api('delete_message',{msg_id:msg.id},'POST','messages.php');
                        await refresh();
                      }),'msg-action-btn is-danger')
                    );
                  }
                  bubble.append(actBar);
                }

                const turn=el('div',{class:'msg-row'+(mine?' is-mine':' is-peer')+(samePrev?' is-cont':'')});
                turn.append(bubble);
                messages.append(turn);
              });
            }
            if(nearBottom){
              messages.scrollTop=messages.scrollHeight;
              jumpBtn.hidden=true;
            }
          }
          if(!document.hidden)await api('mark_read',{convo_id:c.id},'POST','messages.php');
        }catch(e){
          if(current===version){
            lastSignature='';
            input.disabled=true;
            send.disabled=true;
            send.dataset.locked='true';
            controls.replaceChildren(
              el('div',{class:'msg-error-bar'},
                el('p',{class:'notice error'},e.message),
                button('Retry conversation',refresh,'button small')
              )
            );
            toast(e.message);
          }
        }finally{
          if(current===version){
            clearTimeout(timer);
            if(!document.hidden)timer=setTimeout(refresh,6000);
          }
        }
      }
      await refresh();
    }

    renderEmptyPane();
    await reloadConversations();

    const requested=conversations.find(c=>String(c.id)===params.get('chat'));
    if(requested)await openChat(requested);

    const onMsgVis=()=>{if(document.hidden)clearTimeout(timer);else if(active)openChat(active);};
    document.addEventListener('visibilitychange',onMsgVis);
    routeCleanups.push(()=>{
      clearTimeout(timer);
      version++;
      document.removeEventListener('visibilitychange',onMsgVis);
      document.removeEventListener('click',onDocClick);
      document.removeEventListener('keydown',onDocKey);
    });
  }
  function renderCommunityOptIn(){
    const logoWrap=el('a',{class:'brand',href:dashboard(),'aria-label':'MEDeLIFE dashboard'},buildLogoMark(),el('span',{class:'brand-wordmark'},el('span',{class:'brand-med'},'MED'),el('span',{class:'brand-e'},'e'),el('span',{class:'brand-life'},'LIFE')));
    const accept=el('input',{type:'checkbox',id:'accept-community-policy'});
    const errBox=el('p',{class:'notice error',hidden:true,role:'alert'});
    const continueBtn=button('Continue to Community',async()=>{
      errBox.hidden=true;
      errBox.textContent='';
      if(!accept.checked){
        errBox.textContent='Please tick the acknowledgement box to enable the Community feature.';
        errBox.hidden=false;
        return;
      }
      await api('enable_community',{accept_policy:'1'},'POST');
      user.community_enabled=1;
      shell();
      await renderCurrentRoute();
    },'button primary');
    continueBtn.id='enable-community-btn';
    const card=el('section',{class:'card optin-card'},
      logoWrap,
      el('div',{class:'eyebrow'},'OPTIONAL COMMUNITY ACCESS'),
      el('h1',{},'Enable the MEDeLIFE Community?'),
      el('p',{class:'quiet'},'Your core Health Dashboard, medical records, and health profile picture stay separate and protected. Until you choose to join, your account does not appear anywhere in the Community.'),
      el('ul',{class:'optin-list'},
        el('li',{},'Separate profile avatar: your Community picture does not auto-sync with your Health Profile.'),
        el('li',{},'Full privacy controls: choose who can see your posts, comments, profile details, and message requests.'),
        el('li',{},'Leave any time: you can delete your Community profile in Settings without affecting your Health Dashboard.')
      ),
      el('p',{class:'optin-policy-link'},el('a',{href:'community-policy',target:'_blank',rel:'noopener noreferrer'},'Read the MEDeLIFE Community Policy')),
      el('label',{class:'check-row optin-check'},accept,'I have read and accept the MEDeLIFE Community Policy'),
      errBox,
      el('div',{class:'dialog-actions'},
        el('a',{class:'button',href:dashboard()},'Return to dashboard'),
        continueBtn
      )
    );
    $('#app').replaceChildren(el('div',{class:'optin-shell'},card));
  }
  function renderCommunitySleepScreen(){
    const logoWrap=el('a',{class:'brand',href:dashboard(),'aria-label':'MEDeLIFE dashboard'},buildLogoMark(),el('span',{class:'brand-wordmark'},el('span',{class:'brand-med'},'MED'),el('span',{class:'brand-e'},'e'),el('span',{class:'brand-life'},'LIFE')));
    const card=el('section',{class:'card optin-card'},
      logoWrap,
      el('div',{class:'eyebrow'},'COMMUNITY SLEEP MODE'),
      el('h1',{},'Your Community profile is sleeping'),
      el('p',{class:'quiet'},`Your Community profile, posts, comments, and conversations are hidden across Community until ${user.community_sleep_until} UTC. Your Community profile will wake up automatically when that period ends.`),
      el('div',{class:'dialog-actions'},
        el('a',{class:'button primary',href:dashboard()},'Return to Health Dashboard')
      )
    );
    $('#app').replaceChildren(el('div',{class:'optin-shell'},card));
  }
  async function boot(){
    if(localStorage.getItem('darkMode')==='true')document.body.classList.add('dark-mode');
    try{const session=await fetch('api/check_session.php',{cache:'no-store'});if(session.status===401){location.href='login';return;}const data=await session.json();if(!session.ok||!data.user)throw new Error(data.message||'The community is temporarily unavailable.');user=data.user;
      if(user.role!=='guest'&&!Number(user.community_enabled)){renderCommunityOptIn();return;}
      if(user.role!=='guest'&&user.community_sleep_until&&new Date(String(user.community_sleep_until).replace(' ','T')+'Z').getTime()>Date.now()){renderCommunitySleepScreen();return;}
      shell();await renderCurrentRoute();
      flushPendingLikes();
    }catch(e){const target=main||$('#app');target.replaceChildren(empty('We couldn’t open this page.',e.message,button('Try again',()=>location.reload(),'button primary')));}
  }
  async function startReadingPreferences(){
    const currentRoute=routeVersion;
    try{const p=(await api('get_preferences')).preferences;if(!p.learn_activity||currentRoute!==routeVersion)return;const timers=new Map(),logged=new Set();
      const observer=new IntersectionObserver(entries=>entries.forEach(entry=>{const id=entry.target.id.replace('post-','');clearTimeout(timers.get(id));timers.delete(id);if(entry.isIntersecting&&!document.hidden&&!logged.has(id))timers.set(id,setTimeout(async()=>{if(document.hidden)return;logged.add(id);try{await api('log_dwell',{postId:id,duration:5},'POST');}catch{}},5000));}),{threshold:0.6});
      const watch=()=>document.querySelectorAll('article.post:not([data-observed])').forEach(n=>{n.dataset.observed='true';observer.observe(n);});watch();
      const mutation=new MutationObserver(watch);mutation.observe(main,{childList:true,subtree:true});
      const onReadVis=()=>{timers.forEach(clearTimeout);timers.clear();if(!document.hidden){observer.disconnect();document.querySelectorAll('article.post').forEach(n=>observer.observe(n));}};
      document.addEventListener('visibilitychange',onReadVis);
      routeCleanups.push(()=>{timers.forEach(clearTimeout);timers.clear();observer.disconnect();mutation.disconnect();document.removeEventListener('visibilitychange',onReadVis);});
    }catch{}
  }
  boot();
})();
