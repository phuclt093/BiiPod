/* BiiPod Web Player v1.3 — Đăng nhập đa hồ sơ, Playlist & Hàng đợi, Kênh đăng ký, Zero-Reload Miniplayer PiP, Autoplay YT IFrame API */

(function () {
  const LS_ACCOUNTS = 'biipod_accounts_v2';
  const LS_ACTIVE_ACCT = 'biipod_active_acct_v2';
  const LS_SERVER = 'biipod_custom_server';
  const LS_AUTOPLAY = 'biipod_autoplay_v1';
  const LS_BILI_AUTH = 'biipod_bili_auth_v1';

  const $ = (id) => document.getElementById(id);

  const searchForm = $('searchForm');
  const searchProvider = $('searchProvider');
  const searchInput = $('searchInput');
  const searchDrop = $('searchDrop');
  const catChips = $('catChips');
  const feedSection = $('feedSection');
  const feedHeading = $('feedHeading');
  const feedHint = $('feedHint');
  const feedActions = $('feedActions');
  const videoGrid = $('videoGrid');

  const watchStage = $('watchStage');
  const playerDock = $('playerDock');
  const playerFrame = $('playerFrame');
  const miniTitle = $('miniTitle');
  const watchTitle = $('watchTitle');
  const watchAuthor = $('watchAuthor');
  const watchMeta = $('watchMeta');
  const watchDescBox = $('watchDescBox');
  const watchDescText = $('watchDescText');
  const btnDescToggle = $('btnDescToggle');
  const relatedList = $('relatedList');
  const queuePanel = $('queuePanel');
  const queueTitle = $('queueTitle');
  const queuePos = $('queuePos');
  const queueList = $('queueList');

  const btnSubscribe = $('btnSubscribe');
  const btnLike = $('btnLike');
  const btnWatchLater = $('btnWatchLater');
  const btnSavePlaylist = $('btnSavePlaylist');
  const btnMiniPip = $('btnMiniPip');
  const btnTheater = $('btnTheater');
  const btnSendLinkPod = $('btnSendLinkPod');
  const btnCopyUrl = $('btnCopyUrl');
  const btnBackFeed = $('btnBackFeed');
  const chkAutoplay = $('chkAutoplay');

  const btnAccount = $('btnAccount');
  const acctAvatar = $('acctAvatar');
  const acctLabel = $('acctLabel');
  const accountModal = $('accountModal');
  const savedAccountsList = $('savedAccountsList');
  const inpAcctName = $('inpAcctName');
  const inpAcctId = $('inpAcctId');
  const serverUrlInput = $('serverUrlInput');

  const playlistModal = $('playlistModal');
  const plModalVideoTitle = $('plModalVideoTitle');
  const plCheckList = $('plCheckList');
  const inpQuickPlaylist = $('inpQuickPlaylist');

  const importPlModal = $('importPlModal');
  const inpNewPlName = $('inpNewPlName');
  const inpYtPlUrl = $('inpYtPlUrl');

  const toastEl = $('toast');
  const btnInstallPwa = $('btnInstallPwa');
  const filterBar = $('filterBar');
  const filterPanel = $('filterPanel');
  const btnToggleFilterPanel = $('btnToggleFilterPanel');
  const playerModeStatus = $('playerModeStatus');
  const selQuality = $('selQuality');
  const btnSwitchSource = $('btnSwitchSource');
  const channelBanner = $('channelBanner');
  const chAvatar = $('chAvatar');
  const chName = $('chName');
  const chMeta = $('chMeta');
  const chDesc = $('chDesc');
  const btnChSubscribe = $('btnChSubscribe');
  const subsStrip = $('subsStrip');

  let currentVideo = null;
  let currentChannel = null; // { id, name, handle, subscribers, avatar, tab }
  let currentStreams = null;
  let currentPlayerMode = 'embed'; // 'embed' | 'direct' | 'server'
  let directSyncCleanup = null;
  let currentRelated = [];
  let currentCat = 'all';
  let currentNav = 'home';
  let lastSearchQuery = '';
  let feedRequest;
  function cancelFeed() {
    feedRequest?.abort();
    feedRequest = null;
  }
  let isSearchMode = false;
  let shownTrendingIds = [];
  let searchFilters = { upload: '', type: '', duration: '', sort: '' };
  let preserveNextSearchFilter = false;
  let activePlaylistViewId = null;
  let isMiniPip = false;
  let toastTimer = null;
  let biliQrPollTimer = null;
  let biliQrTicket = '';
  let deferredPrompt = null;

  // Queue state (dùng khi phát Playlist)
  let queue = { name: '', items: [], index: -1, shuffle: false, loop: false };

  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600);
  }

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* ==================== ĐĂNG NHẬP BILIBILI.TV (QR + COOKIE SESSDATA) ==================== */
  function getBiliAuth() {
    try {
      const raw = JSON.parse(localStorage.getItem(LS_BILI_AUTH) || 'null');
      return (raw && raw.cookie) ? raw : null;
    } catch (_) { return null; }
  }

  function saveBiliAuth(cookie, user) {
    localStorage.setItem(LS_BILI_AUTH, JSON.stringify({ cookie, user: user || null, savedAt: Date.now() }));
  }

  function clearBiliAuth() {
    localStorage.removeItem(LS_BILI_AUTH);
  }

  function getBiliFetchHeaders() {
    const auth = getBiliAuth();
    return auth && auth.cookie ? { 'X-Bili-Cookie': auth.cookie } : {};
  }

  function stopBiliQrPoll() {
    if (biliQrPollTimer) {
      clearTimeout(biliQrPollTimer);
      biliQrPollTimer = null;
    }
  }

  function renderBiliAuthPanel() {
    const auth = getBiliAuth();
    const loggedBox = $('biliLoggedInBox');
    const loginBox = $('biliLoginBox');
    if (!loggedBox || !loginBox) return;

    if (auth && auth.cookie) {
      stopBiliQrPoll();
      loggedBox.style.display = 'block';
      loginBox.style.display = 'none';
      const u = auth.user || {};
      const av = $('biliUserAvatar');
      if (av) av.src = u.avatar || 'icon.svg';
      const nm = $('biliUserName');
      if (nm) nm.textContent = u.nickname || 'Thành viên Bilibili';
      const bd = $('biliUserBadge');
      if (bd) bd.textContent = u.vipLabel || (u.isVip ? '⭐ Bilibili VIP / Premium' : '✓ Thành viên Bilibili');
      const uid = $('biliUserUid');
      if (uid) uid.textContent = u.mid ? `UID: ${u.mid}` : '';
    } else {
      loggedBox.style.display = 'none';
      loginBox.style.display = 'block';
    }
  }

  async function startBiliQrLogin() {
    stopBiliQrPoll();
    const qrImg = $('biliQrImg');
    const qrStatus = $('biliQrStatus');
    if (qrStatus) qrStatus.textContent = 'Đang tạo mã QR từ Bilibili.tv…';
    if (qrImg) qrImg.removeAttribute('src');

    try {
      const r = await fetch('/api/bili-auth?action=qr');
      const d = await r.json();
      if (!d || !d.ok || !d.qrUrl || !d.ticket) {
        if (qrStatus) qrStatus.textContent = (d && d.error) || 'Không tạo được mã QR. Bạn có thể dùng Cách 2 (Cookie SESSDATA).';
        return;
      }
      biliQrTicket = d.ticket;
      if (qrImg) {
        qrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&margin=6&data=${encodeURIComponent(d.qrUrl)}`;
      }
      if (qrStatus) qrStatus.textContent = 'Mở ứng dụng Bilibili trên điện thoại → Quét mã QR này để đăng nhập.';

      const pollOnce = async () => {
        if (!accountModal.classList.contains('open') || $('atab-bilibili').style.display === 'none') {
          stopBiliQrPoll();
          return;
        }
        try {
          const pr = await fetch(`/api/bili-auth?action=poll&ticket=${encodeURIComponent(biliQrTicket)}`);
          const pd = await pr.json();
          if (pd && pd.status === 'confirmed' && pd.cookie) {
            stopBiliQrPoll();
            saveBiliAuth(pd.cookie, pd.user);
            renderBiliAuthPanel();
            showToast(`✓ Đã đăng nhập Bilibili: ${(pd.user && pd.user.nickname) || 'Thành viên'}!`);
            if (currentVideo && isBiliId(currentVideo.id)) openVideo(currentVideo, { keepQueue: true });
            else if (currentCat === 'bilibili') loadTrending('bilibili');
            return;
          }
          if (pd && pd.status === 'scanned') {
            if (qrStatus) qrStatus.textContent = '📱 Đã quét mã! Hãy bấm Xác nhận trên điện thoại…';
          } else if (pd && pd.status === 'expired') {
            stopBiliQrPoll();
            if (qrStatus) qrStatus.textContent = '⏱ Mã QR đã hết hạn. Bấm “Tạo mã QR mới” để thử lại.';
            return;
          } else if (pd && pd.status === 'error') {
            stopBiliQrPoll();
            if (qrStatus) qrStatus.textContent = pd.error || 'Lỗi xác nhận QR. Thử tạo mã mới hoặc dùng Cookie.';
            return;
          }
        } catch (_) {}
        biliQrPollTimer = setTimeout(pollOnce, 2500);
      };
      biliQrPollTimer = setTimeout(pollOnce, 2500);
    } catch (_) {
      if (qrStatus) qrStatus.textContent = 'Lỗi kết nối khi tạo mã QR Bilibili.';
    }
  }

  function openAccountModalTab(targetTab) {
    renderSavedAccounts();
    renderBiliAuthPanel();
    serverUrlInput.value = localStorage.getItem(LS_SERVER) || '';
    accountModal.classList.add('open');
    const tab = targetTab || 'profile';
    document.querySelectorAll('[data-atab]').forEach((b) => {
      b.className = 'btn sm ' + (b.getAttribute('data-atab') === tab ? 'primary' : 'ghost');
    });
    ['profile', 'bilibili', 'sync', 'server'].forEach((k) => {
      const el = $(`atab-${k}`);
      if (el) el.style.display = (k === tab) ? 'block' : 'none';
    });
    if (tab === 'bilibili' && !getBiliAuth()) {
      startBiliQrLogin();
    } else {
      stopBiliQrPoll();
    }
  }

  /* ==================== TÀI KHOẢN & THƯ VIỆN ĐA HỒ SƠ ==================== */
  function getAccounts() {
    try {
      const a = JSON.parse(localStorage.getItem(LS_ACCOUNTS) || '[]');
      return Array.isArray(a) ? a : [];
    } catch (_) { return []; }
  }

  function saveAccounts(list) {
    try { localStorage.setItem(LS_ACCOUNTS, JSON.stringify(list.slice(0, 12))); } catch (_) {}
  }

  function getActiveAccount() {
    const id = localStorage.getItem(LS_ACTIVE_ACCT) || '';
    if (!id) return null;
    return getAccounts().find((a) => a.id === id) || null;
  }

  function libKey() {
    const acct = getActiveAccount();
    return acct ? `biipod_lib_${acct.id}` : 'biipod_lib_guest';
  }

  function defaultLib() {
    return { history: [], later: [], liked: [], playlists: [], subs: [], searches: [] };
  }

  function loadLib() {
    try {
      const raw = JSON.parse(localStorage.getItem(libKey()) || 'null');
      if (raw && typeof raw === 'object') {
        return Object.assign(defaultLib(), raw);
      }
    } catch (_) {}
    // Di trú dữ liệu cũ từ v1.2 nếu là lần đầu nâng cấp lên v1.3
    const migrated = defaultLib();
    try {
      const oldH = JSON.parse(localStorage.getItem('biipod_history_v1') || '[]');
      const oldL = JSON.parse(localStorage.getItem('biipod_later_v1') || '[]');
      const oldK = JSON.parse(localStorage.getItem('biipod_liked_v1') || '[]');
      if (Array.isArray(oldH) && oldH.length) migrated.history = oldH;
      if (Array.isArray(oldL) && oldL.length) migrated.later = oldL;
      if (Array.isArray(oldK) && oldK.length) migrated.liked = oldK;
    } catch (_) {}
    return migrated;
  }

  function saveLib(lib) {
    try {
      localStorage.setItem(libKey(), JSON.stringify({
        history: (lib.history || []).slice(0, 100),
        later: (lib.later || []).slice(0, 100),
        liked: (lib.liked || []).slice(0, 100),
        playlists: (lib.playlists || []).slice(0, 40),
        subs: (lib.subs || []).slice(0, 100),
        searches: (lib.searches || []).slice(0, 15)
      }));
    } catch (_) {}
    refreshSidebarCounts();
  }

  function syncAccountBadge() {
    const acct = getActiveAccount();
    if (acct) {
      acctAvatar.className = 'avatar';
      acctAvatar.textContent = (acct.name || acct.email || 'U').trim().charAt(0).toUpperCase();
      acctLabel.textContent = acct.name || acct.email;
    } else {
      acctAvatar.className = 'avatar guest';
      acctAvatar.textContent = '👤';
      acctLabel.textContent = 'Đăng nhập';
    }
    refreshSidebarCounts();
  }

  function refreshSidebarCounts() {
    const lib = loadLib();
    $('cntSubs').textContent = String(lib.subs.length);
    $('cntPlaylists').textContent = String(lib.playlists.length);
    $('cntLater').textContent = String(lib.later.length);

    const sp = $('sidePlaylists');
    if (!sp) return;
    sp.innerHTML = '';
    for (const pl of lib.playlists.slice(0, 8)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'side-btn' + (currentNav === 'playlist-detail' && activePlaylistViewId === pl.id ? ' active' : '');
      b.innerHTML = `<span class="lbl">🎵 ${escapeHtml(pl.name)}</span><span class="cnt">${pl.items.length}</span>`;
      b.addEventListener('click', () => openPlaylistDetailView(pl.id));
      sp.appendChild(b);
    }
  }

  /* ==================== URL / ID PARSERS ==================== */
  function isBiliId(raw) {
    return /^bili_(v|p)_[0-9_]+$/.test(String(raw || '').trim());
  }

  function extractBiliId(raw) {
    const s = String(raw || '').trim();
    if (isBiliId(s)) return s;
    try {
      const u = new URL(s);
      if (!/bilibili\.tv$/i.test(u.hostname)) return '';
      const m = u.pathname.match(/\/(video|play)\/(\d+)(?:\/(\d+))?/);
      if (m) return m[1] === 'video' ? `bili_v_${m[2]}` : (m[3] ? `bili_p_${m[2]}_${m[3]}` : `bili_p_${m[2]}`);
    } catch (_) {}
    return '';
  }

  function getVideoShareUrl(v) {
    if (!v || !v.id) return '';
    if (v.webUrl) return v.webUrl;
    if (isBiliId(v.id)) {
      if (v.id.startsWith('bili_v_')) return `https://www.bilibili.tv/vi/video/${v.id.slice(7)}`;
      return `https://www.bilibili.tv/vi/play/${v.id.slice(7).replace('_', '/')}`;
    }
    return `https://www.youtube.com/watch?v=${v.id}`;
  }

  function extractVideoId(raw) {
    const s = String(raw || '').trim();
    if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
    try {
      const u = new URL(s);
      const v = u.searchParams.get('v');
      if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;
      const m = u.pathname.match(/\/(shorts|embed|live|v)\/([A-Za-z0-9_-]{11})/);
      if (m) return m[2];
      if (u.hostname.includes('youtu.be')) {
        const seg = u.pathname.replace(/^\/+/, '').split('/')[0];
        if (/^[A-Za-z0-9_-]{11}$/.test(seg)) return seg;
      }
    } catch (_) {}
    return '';
  }

  function extractPlaylistId(raw) {
    const s = String(raw || '').trim();
    if (/^(PL|RD|UU|LL|OLAK5uy_)[A-Za-z0-9_-]{8,}$/.test(s)) return s;
    try {
      const u = new URL(s);
      const list = u.searchParams.get('list');
      if (list && /^[A-Za-z0-9_-]{10,}$/.test(list)) return list;
    } catch (_) {}
    return '';
  }

  /* ==================== LỊCH SỬ TÌM KIẾM DROPDOWN ==================== */
  function recordSearch(q) {
    const clean = (q || '').trim();
    if (!clean || clean.startsWith('http')) return;
    const lib = loadLib();
    lib.searches = [clean, ...lib.searches.filter((x) => x.toLowerCase() !== clean.toLowerCase())].slice(0, 12);
    saveLib(lib);
  }

  function showSearchDropdown() {
    const lib = loadLib();
    const q = (searchInput.value || '').trim().toLowerCase();
    const list = lib.searches.filter((x) => !q || x.toLowerCase().includes(q));
    if (!list.length) {
      searchDrop.classList.remove('open');
      return;
    }
    searchDrop.innerHTML = '';
    for (const term of list.slice(0, 8)) {
      const row = document.createElement('div');
      row.className = 'sdrop-row';
      row.innerHTML = `<span>🕒 ${escapeHtml(term)}</span>`;
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'sdrop-del';
      del.textContent = '✕';
      del.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const cur = loadLib();
        cur.searches = cur.searches.filter((s) => s !== term);
        saveLib(cur);
        showSearchDropdown();
      });
      row.appendChild(del);
      row.addEventListener('click', () => {
        searchInput.value = term;
        searchDrop.classList.remove('open');
        runSearch(term);
      });
      searchDrop.appendChild(row);
    }
    searchDrop.classList.add('open');
  }

  /* ==================== RENDER GRID / PLAYLISTS / CHANNELS / SUBSCRIPTIONS ==================== */
  function isChannelSubscribed(channelId, name) {
    const lib = loadLib();
    return lib.subs.some((s) =>
      (channelId && s.channelId && s.channelId === channelId) ||
      (name && s.name && s.name.toLowerCase() === name.toLowerCase())
    );
  }

  function toggleSubscribeChannel(info) {
    const name = (info && info.name || '').trim();
    const channelId = (info && info.channelId || '').trim();
    if (!name && !channelId) return false;
    const lib = loadLib();
    const exists = lib.subs.some((s) =>
      (channelId && s.channelId && s.channelId === channelId) ||
      (name && s.name && s.name.toLowerCase() === name.toLowerCase())
    );
    if (exists) {
      lib.subs = lib.subs.filter((s) => !(
        (channelId && s.channelId && s.channelId === channelId) ||
        (name && s.name && s.name.toLowerCase() === name.toLowerCase())
      ));
    } else {
      lib.subs = [{
        name: name || 'Kênh YouTube',
        channelId,
        avatar: (info && info.avatar) || '',
        subscribers: (info && info.subscribers) || ''
      }, ...lib.subs];
    }
    saveLib(lib);
    syncWatchButtons();
    syncChannelBannerSubBtn();
    showToast(exists ? `Đã hủy đăng ký ${name || 'kênh'}` : `🔔 Đã đăng ký kênh ${name || ''}`);
    return !exists;
  }

  function syncChannelBannerSubBtn() {
    if (!btnChSubscribe || !currentChannel) return;
    const subbed = isChannelSubscribed(currentChannel.id, currentChannel.name);
    btnChSubscribe.className = 'btn ' + (subbed ? 'ghost on' : 'primary');
    btnChSubscribe.textContent = subbed ? '✓ Đã đăng ký' : '🔔 Đăng ký';
  }

  function hideChannelAndSubsUi() {
    if (channelBanner) channelBanner.classList.remove('open');
    if (subsStrip) subsStrip.classList.remove('open');
  }

  function renderGrid(items, emptyText, opts) {
    const append = Boolean(opts && opts.append);
    if (!append) {
      videoGrid.innerHTML = '';
    } else {
      const oldMore = videoGrid.querySelector('.load-more-row');
      if (oldMore) oldMore.remove();
    }
    if (!items || !items.length) {
      if (!append) {
        videoGrid.innerHTML = `<div class="state-box" style="grid-column:1/-1;">${emptyText || 'Không tìm thấy video nào.'}</div>`;
      }
      return;
    }
    for (let i = 0; i < items.length; i++) {
      const v = items[i];
      if (v.isChannel) {
        const card = document.createElement('article');
        card.className = 'channel-card';
        const subbed = isChannelSubscribed(v.channelId || v.id, v.title);
        const metaParts = [v.handle, v.subscribers].filter(Boolean).join(' · ');
        card.innerHTML = `
          <img class="channel-card-avatar" loading="lazy" src="${v.thumb || 'icon.svg'}" alt="" />
          <div class="channel-card-name">${escapeHtml(v.title)}</div>
          <div class="channel-card-meta">${escapeHtml(metaParts || 'Kênh YouTube')}</div>
          <div class="channel-card-desc">${escapeHtml(v.description || '')}</div>
          <div class="channel-card-acts">
            <button type="button" class="btn sm ${subbed ? 'ghost on' : 'primary'} js-sub-ch">${subbed ? '✓ Đã đăng ký' : '🔔 Đăng ký'}</button>
            <button type="button" class="btn sm ghost js-open-ch">Xem kênh</button>
          </div>
        `;
        const subBtn = card.querySelector('.js-sub-ch');
        subBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const nowSub = toggleSubscribeChannel({
            name: v.title,
            channelId: v.channelId || v.id,
            avatar: v.thumb || '',
            subscribers: v.subscribers || ''
          });
          subBtn.className = 'btn sm ' + (nowSub ? 'ghost on' : 'primary') + ' js-sub-ch';
          subBtn.textContent = nowSub ? '✓ Đã đăng ký' : '🔔 Đăng ký';
        });
        card.addEventListener('click', () => openChannel(v.channelId || v.id, v.title, 'all'));
        videoGrid.appendChild(card);
        continue;
      }

      const card = document.createElement('article');
      card.className = 'vcard';
      const isBili = v.source === 'bilibili' || isBiliId(v.id);
      const thumbSrc = v.thumb || (isBili ? 'icon.svg' : `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`);
      card.innerHTML = `
        <div class="thumb-wrap">
          <img loading="lazy" referrerpolicy="no-referrer" src="${thumbSrc}" alt="" />
          ${isBili ? '<span class="bili-badge">Bilibili</span>' : ''}
          ${v.isPlaylist
            ? `<div class="pl-overlay"><span>${escapeHtml(v.videoCount || '📑')}</span><small style="font-size:11px;font-weight:600;">Playlist</small></div>`
            : (v.duration ? `<span class="dur-badge${v.isLive ? ' live-badge' : ''}">${escapeHtml(v.duration)}</span>` : '')}
        </div>
        <div class="vbody">
          <div class="vtitle">${escapeHtml(v.title)}</div>
          <div class="vmeta">
            <span class="js-author" style="cursor:pointer;" title="${isBili ? 'Tìm thêm trên Bilibili' : 'Xem trang kênh'}">${escapeHtml(v.author || (isBili ? 'Bilibili' : 'YouTube'))}</span>
            ${v.views ? `<span>· ${escapeHtml(v.views)}</span>` : ''}
            ${v.published ? `<span>· ${escapeHtml(v.published)}</span>` : ''}
          </div>
        </div>
      `;
      const authEl = card.querySelector('.js-author');
      if (authEl && (v.channelId || v.author)) {
        authEl.addEventListener('click', (ev) => {
          ev.stopPropagation();
          if (isBili) {
            if (searchProvider) searchProvider.value = 'bilibili';
            searchInput.value = v.author || '';
            runSearch(v.author || '');
          } else {
            openChannel(v.channelId || '', v.author || '', 'all');
          }
        });
      }
      if (opts && opts.playlistId) {
        const foot = document.createElement('div');
        foot.className = 'vfoot';
        const btnRm = document.createElement('button');
        btnRm.type = 'button';
        btnRm.className = 'btn sm ghost';
        btnRm.textContent = '🗑 Gỡ khỏi playlist';
        btnRm.addEventListener('click', (ev) => {
          ev.stopPropagation();
          removeVideoFromPlaylist(opts.playlistId, v.id);
        });
        foot.appendChild(btnRm);
        card.querySelector('.vbody').appendChild(foot);
      }
      card.addEventListener('click', () => {
        if (v.isPlaylist) {
          importYoutubePlaylist(v.id, v.title);
          return;
        }
        if (opts && opts.playQueueName) {
          startQueue(opts.playQueueName, items, i);
        } else {
          openVideo(v, { keepQueue: false });
        }
      });
      videoGrid.appendChild(card);
    }
  }

  function renderPlaylistsOverview() {
    const lib = loadLib();
    catChips.style.display = 'none';
    feedHeading.textContent = '📑 Danh sách phát của bạn';
    feedHint.textContent = `${lib.playlists.length} danh sách phát · Hỗ trợ nhập trực tiếp Playlist từ YouTube`;
    feedActions.innerHTML = '';

    const btnNew = document.createElement('button');
    btnNew.type = 'button';
    btnNew.className = 'btn sm primary';
    btnNew.textContent = '+ Tạo / Nhập Playlist';
    btnNew.addEventListener('click', openImportPlModal);
    feedActions.appendChild(btnNew);

    videoGrid.innerHTML = '';
    if (!lib.playlists.length) {
      videoGrid.innerHTML = '<div class="state-box" style="grid-column:1/-1;">Chưa có danh sách phát nào. Bấm <strong>+ Tạo / Nhập Playlist</strong> ở góc trên hoặc bấm <strong>➕ Lưu Playlist</strong> khi đang xem video.</div>';
      return;
    }

    for (const pl of lib.playlists) {
      const thumb = pl.items[0] ? (pl.items[0].thumb || `https://i.ytimg.com/vi/${pl.items[0].id}/hqdefault.jpg`) : 'icon.svg';
      const card = document.createElement('article');
      card.className = 'vcard';
      card.innerHTML = `
        <div class="thumb-wrap">
          <img loading="lazy" src="${thumb}" alt="" />
          <div class="pl-overlay"><span>${pl.items.length}</span><small style="font-size:11px;font-weight:600;">video</small></div>
        </div>
        <div class="vbody">
          <div class="vtitle">${escapeHtml(pl.name)}</div>
          <div class="vfoot">
            <button type="button" class="btn sm primary js-play">▶ Phát tất cả</button>
            <button type="button" class="btn sm ghost js-open">Mở</button>
            <button type="button" class="btn sm ghost js-del">🗑</button>
          </div>
        </div>
      `;
      card.querySelector('.js-play').addEventListener('click', (e) => {
        e.stopPropagation();
        if (!pl.items.length) { showToast('Playlist đang trống.'); return; }
        startQueue(pl.name, pl.items, 0);
      });
      card.querySelector('.js-open').addEventListener('click', (e) => {
        e.stopPropagation();
        openPlaylistDetailView(pl.id);
      });
      card.querySelector('.js-del').addEventListener('click', (e) => {
        e.stopPropagation();
        if (!confirm(`Xóa danh sách phát "${pl.name}"?`)) return;
        const cur = loadLib();
        cur.playlists = cur.playlists.filter((x) => x.id !== pl.id);
        saveLib(cur);
        renderPlaylistsOverview();
        showToast('Đã xóa danh sách phát.');
      });
      card.addEventListener('click', () => openPlaylistDetailView(pl.id));
      videoGrid.appendChild(card);
    }
  }

  function openPlaylistDetailView(plId) {
    currentNav = 'playlist-detail';
    activePlaylistViewId = plId;
    if (watchStage.classList.contains('open') && !isMiniPip) enterMiniPip();
    document.querySelectorAll('.side-btn[data-nav]').forEach((b) => b.classList.remove('active'));
    refreshSidebarCounts();

    const pl = loadLib().playlists.find((x) => x.id === plId);
    if (!pl) { showLibrary('playlists'); return; }

    catChips.style.display = 'none';
    feedHeading.textContent = `📑 ${pl.name}`;
    feedHint.textContent = `${pl.items.length} video trong danh sách phát`;
    feedActions.innerHTML = '';

    const bPlay = document.createElement('button');
    bPlay.className = 'btn sm primary';
    bPlay.textContent = '▶ Phát tất cả';
    bPlay.addEventListener('click', () => {
      if (!pl.items.length) return showToast('Playlist chưa có video nào.');
      startQueue(pl.name, pl.items, 0);
    });

    const bShuf = document.createElement('button');
    bShuf.className = 'btn sm ghost';
    bShuf.textContent = '🔀 Phát ngẫu nhiên';
    bShuf.addEventListener('click', () => {
      if (!pl.items.length) return showToast('Playlist chưa có video nào.');
      queue.shuffle = true;
      startQueue(pl.name, pl.items, Math.floor(Math.random() * pl.items.length));
    });

    const bBack = document.createElement('button');
    bBack.className = 'btn sm ghost';
    bBack.textContent = '← Tất cả Playlist';
    bBack.addEventListener('click', () => showLibrary('playlists'));

    feedActions.append(bPlay, bShuf, bBack);
    renderGrid(pl.items, 'Playlist này chưa có video nào.', { playlistId: pl.id, playQueueName: pl.name });
  }

  function removeVideoFromPlaylist(plId, vid) {
    const lib = loadLib();
    const pl = lib.playlists.find((x) => x.id === plId);
    if (!pl) return;
    pl.items = pl.items.filter((v) => v.id !== vid);
    saveLib(lib);
    openPlaylistDetailView(plId);
    showToast('Đã gỡ video khỏi playlist.');
  }

  async function openChannel(channelId, nameHint, tab = 'all') {
    cancelFeed();
    hideSearchFilters();
    if (subsStrip) subsStrip.classList.remove('open');
    if (watchStage.classList.contains('open') && !isMiniPip) enterMiniPip();
    catChips.style.display = 'none';
    feedActions.innerHTML = '';
    document.querySelectorAll('.side-btn[data-nav]').forEach((b) => b.classList.remove('active'));

    currentChannel = { id: channelId || '', name: nameHint || 'Đang tải kênh…', handle: '', subscribers: '', avatar: '', tab };
    if (channelBanner) channelBanner.classList.add('open');
    if (chName) chName.textContent = currentChannel.name;
    if (chMeta) chMeta.textContent = 'Đang tải thông tin kênh…';
    if (chDesc) chDesc.textContent = '';
    if (chAvatar) chAvatar.src = 'icon.svg';
    syncChannelBannerSubBtn();

    document.querySelectorAll('#chTabs .chip').forEach((c) => {
      c.classList.toggle('active', c.getAttribute('data-chtab') === tab);
    });

    feedHeading.textContent = `📺 Kênh: ${currentChannel.name}`;
    feedHint.textContent = 'Chỉ hiển thị nội dung chính thức từ kênh này';
    videoGrid.innerHTML = '<div class="state-box" style="grid-column:1/-1;">Đang tải video của kênh…</div>';

    try {
      const qs = new URLSearchParams({ tab });
      if (channelId) qs.set('id', channelId);
      else if (nameHint) qs.set('q', nameHint);

      const r = await fetch(`/api/channel?${qs.toString()}`);
      const d = await r.json();
      if (!d || !d.ok) {
        renderGrid([], escapeHtml((d && d.error) || 'Không tải được kênh này.'));
        return;
      }
      const ch = d.channel || {};
      currentChannel = {
        id: ch.id || channelId || '',
        name: ch.name || nameHint || 'Kênh YouTube',
        handle: ch.handle || '',
        subscribers: ch.subscribers || '',
        avatar: ch.avatar || '',
        tab
      };
      if (chName) chName.textContent = currentChannel.name;
      if (chAvatar) chAvatar.src = currentChannel.avatar || 'icon.svg';
      if (chMeta) chMeta.textContent = [ch.handle, ch.subscribers, ch.videoCount].filter(Boolean).join(' · ');
      if (chDesc) chDesc.textContent = ch.description || '';
      feedHeading.textContent = `📺 ${currentChannel.name}`;
      syncChannelBannerSubBtn();

      // Cập nhật channelId/avatar cho kênh đã đăng ký nếu trước đây chưa có
      if (currentChannel.id) {
        const lib = loadLib();
        let changed = false;
        for (const s of lib.subs) {
          if ((s.channelId && s.channelId === currentChannel.id) || (s.name && s.name.toLowerCase() === currentChannel.name.toLowerCase())) {
            if (!s.channelId) { s.channelId = currentChannel.id; changed = true; }
            if (!s.avatar && currentChannel.avatar) { s.avatar = currentChannel.avatar; changed = true; }
            if (!s.subscribers && currentChannel.subscribers) { s.subscribers = currentChannel.subscribers; changed = true; }
          }
        }
        if (changed) saveLib(lib);
        try {
          const u = new URL(window.location.href);
          u.searchParams.set('c', currentChannel.id);
          u.searchParams.delete('v');
          window.history.replaceState({}, '', u.toString());
        } catch (_) {}
      }

      const emptyLabels = {
        all: 'Kênh này chưa có video công khai nào.',
        videos: 'Kênh này chưa có video dài nào (thử chuyển sang tab Phát trực tiếp hoặc Mới nhất).',
        live: 'Kênh này chưa có buổi phát trực tiếp nào.',
        playlists: 'Kênh này chưa có danh sách phát công khai nào.'
      };
      renderGrid(d.items || [], emptyLabels[tab] || emptyLabels.all);
    } catch (_) {
      renderGrid([], 'Lỗi kết nối khi tải trang kênh.');
    }
  }

  async function renderSubscriptionsView(selectedChannelId = '') {
    const lib = loadLib();
    catChips.style.display = 'none';
    if (channelBanner) channelBanner.classList.remove('open');
    feedHeading.textContent = '🔔 Kênh bạn đã đăng ký';
    feedHint.textContent = lib.subs.length
      ? `${lib.subs.length} kênh · Tự động tổng hợp video & livestream mới nhất giống YouTube`
      : 'Đăng ký kênh yêu thích để xem video mới nhất tập trung tại đây';
    feedActions.innerHTML = '';

    const btnFindCh = document.createElement('button');
    btnFindCh.type = 'button';
    btnFindCh.className = 'btn sm ghost';
    btnFindCh.textContent = '🔍 Tìm thêm kênh';
    btnFindCh.addEventListener('click', () => {
      searchFilters = { upload: '', type: 'channel', duration: '', sort: '' };
      preserveNextSearchFilter = true;
      searchInput.focus();
      showToast('Gõ tên kênh vào ô tìm kiếm — BiiPod đã bật sẵn bộ lọc Kênh!');
    });
    feedActions.appendChild(btnFindCh);

    if (!lib.subs.length) {
      if (subsStrip) subsStrip.classList.remove('open');
      videoGrid.innerHTML = '<div class="state-box" style="grid-column:1/-1;">Bạn chưa đăng ký kênh nào. Hãy tìm kiếm với bộ lọc <strong>📺 Kênh</strong> hoặc bấm nút <strong>🔔 Đăng ký</strong> khi xem video nhé!</div>';
      return;
    }

    // Dựng thanh avatar các kênh đã đăng ký
    if (subsStrip) {
      subsStrip.innerHTML = '';
      subsStrip.classList.add('open');

      const allPill = document.createElement('button');
      allPill.type = 'button';
      allPill.className = 'sub-pill' + (!selectedChannelId ? ' active' : '');
      allPill.innerHTML = `<span class="sub-pill-av">🌐</span><span>Tất cả (${lib.subs.length})</span>`;
      allPill.addEventListener('click', () => renderSubscriptionsView(''));
      subsStrip.appendChild(allPill);

      for (const ch of lib.subs) {
        const key = ch.channelId || ch.name;
        const pill = document.createElement('div');
        pill.className = 'sub-pill' + (selectedChannelId === key ? ' active' : '');
        const avHtml = ch.avatar
          ? `<img src="${escapeHtml(ch.avatar)}" alt="" />`
          : `<span class="sub-pill-av">${escapeHtml((ch.name || 'K').charAt(0).toUpperCase())}</span>`;
        pill.innerHTML = `${avHtml}<span>${escapeHtml(ch.name)}</span><button type="button" class="sub-unsub" title="Hủy đăng ký">✕</button>`;
        pill.addEventListener('click', () => {
          if (selectedChannelId === key) {
            openChannel(ch.channelId || '', ch.name, 'all');
          } else {
            renderSubscriptionsView(key);
          }
        });
        pill.querySelector('.sub-unsub').addEventListener('click', (ev) => {
          ev.stopPropagation();
          toggleSubscribeChannel(ch);
          renderSubscriptionsView('');
        });
        subsStrip.appendChild(pill);
      }
    }

    // Nếu đang chọn 1 kênh cụ thể trong thanh subsStrip → tải video của đúng kênh đó + nút "Mở trang kênh"
    if (selectedChannelId) {
      const target = lib.subs.find((s) => (s.channelId || s.name) === selectedChannelId);
      if (target) {
        const btnOpenPage = document.createElement('button');
        btnOpenPage.type = 'button';
        btnOpenPage.className = 'btn sm primary';
        btnOpenPage.textContent = `📺 Mở trang kênh ${target.name}`;
        btnOpenPage.addEventListener('click', () => openChannel(target.channelId || '', target.name, 'all'));
        feedActions.prepend(btnOpenPage);

        videoGrid.innerHTML = `<div class="state-box" style="grid-column:1/-1;">Đang tải video mới nhất của ${escapeHtml(target.name)}…</div>`;
        try {
          const qs = new URLSearchParams({ tab: 'all' });
          if (target.channelId) qs.set('id', target.channelId);
          else qs.set('q', target.name);
          const r = await fetch(`/api/channel?${qs.toString()}`);
          const d = await r.json();
          if (d && d.ok && d.channel && d.channel.id && (!target.channelId || !target.avatar)) {
            const cur = loadLib();
            const found = cur.subs.find((s) => s.name === target.name);
            if (found) {
              found.channelId = d.channel.id;
              if (d.channel.avatar) found.avatar = d.channel.avatar;
              saveLib(cur);
            }
          }
          renderGrid((d && d.items) || [], `Chưa có video mới từ ${escapeHtml(target.name)}.`);
        } catch (_) {
          renderGrid([], 'Không tải được video của kênh.');
        }
        return;
      }
    }

    // Chế độ "Tất cả kênh": tự động giải mã channelId còn thiếu rồi gọi 1 request /api/channel?ids=...
    videoGrid.innerHTML = '<div class="state-box" style="grid-column:1/-1;">Đang tổng hợp video mới nhất từ các kênh bạn đăng ký…</div>';
    try {
      const curLib = loadLib();
      let updated = false;
      const missing = curLib.subs.filter((s) => !s.channelId && s.name).slice(0, 4);
      if (missing.length) {
        await Promise.all(missing.map(async (s) => {
          try {
            const rr = await fetch(`/api/channel?q=${encodeURIComponent(s.name)}&tab=all`);
            const dd = await rr.json();
            if (dd && dd.ok && dd.channel && dd.channel.id) {
              s.channelId = dd.channel.id;
              if (dd.channel.avatar) s.avatar = dd.channel.avatar;
              updated = true;
            }
          } catch (_) {}
        }));
        if (updated) saveLib(curLib);
      }

      const ids = curLib.subs.map((s) => s.channelId).filter(Boolean).slice(0, 8);
      if (!ids.length) {
        renderGrid([], 'Chưa lấy được mã kênh để tổng hợp — hãy bấm vào tên kênh ở thanh trên để mở.');
        return;
      }
      const r = await fetch(`/api/channel?ids=${encodeURIComponent(ids.join(','))}`);
      const d = await r.json();
      renderGrid((d && d.items) || [], 'Các kênh bạn đăng ký chưa có video mới nào.');
    } catch (_) {
      renderGrid([], 'Lỗi kết nối khi tổng hợp feed Kênh đăng ký.');
    }
  }

  /* ==================== TRÌNH PHÁT · MINIPLAYER PiP · QUEUE · AUTOPLAY ==================== */
  function startQueue(name, items, startIndex) {
    queue.name = name;
    queue.items = items.slice();
    queue.index = Math.max(0, Math.min(startIndex || 0, items.length - 1));
    openVideo(queue.items[queue.index], { keepQueue: true });
    renderQueueBox();
  }

  function renderQueueBox() {
    if (!queue.items.length || queue.index < 0) {
      queuePanel.style.display = 'none';
      return;
    }
    queuePanel.style.display = 'block';
    queueTitle.textContent = `📑 ${queue.name || 'Hàng đợi'}`;
    queuePos.textContent = `${queue.index + 1} / ${queue.items.length}`;
    $('qShuffle').classList.toggle('on', queue.shuffle);
    $('qLoop').classList.toggle('on', queue.loop);

    queueList.innerHTML = '';
    queue.items.forEach((v, idx) => {
      const el = document.createElement('div');
      el.className = 'rel-item' + (idx === queue.index ? ' playing' : '');
      el.innerHTML = `
        <div class="rel-thumb">
          <img loading="lazy" referrerpolicy="no-referrer" src="${v.thumb || (isBiliId(v.id) ? 'icon.svg' : `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`)}" alt="" />
          ${v.duration ? `<span class="dur-badge">${escapeHtml(v.duration)}</span>` : ''}
        </div>
        <div>
          <div class="rel-title">${idx + 1}. ${escapeHtml(v.title)}</div>
          <div class="rel-meta">${escapeHtml(v.author || '')}</div>
        </div>
      `;
      el.addEventListener('click', () => {
        queue.index = idx;
        openVideo(v, { keepQueue: true });
        renderQueueBox();
      });
      queueList.appendChild(el);
    });
  }

  function playNextVideo() {
    if (queue.items.length > 0) {
      let nextIdx;
      if (queue.shuffle && queue.items.length > 1) {
        do { nextIdx = Math.floor(Math.random() * queue.items.length); } while (nextIdx === queue.index);
      } else {
        nextIdx = queue.index + 1;
        if (nextIdx >= queue.items.length) {
          if (queue.loop) nextIdx = 0;
          else { showToast('Đã phát hết danh sách phát.'); return; }
        }
      }
      queue.index = nextIdx;
      openVideo(queue.items[nextIdx], { keepQueue: true, preservePip: true });
      renderQueueBox();
      return;
    }
    if (currentRelated.length > 0) {
      openVideo(currentRelated[0], { keepQueue: false, preservePip: true });
    }
  }

  function playPrevVideo() {
    if (queue.items.length > 0) {
      let prevIdx = queue.index - 1;
      if (prevIdx < 0) prevIdx = queue.loop ? queue.items.length - 1 : 0;
      queue.index = prevIdx;
      openVideo(queue.items[prevIdx], { keepQueue: true, preservePip: true });
      renderQueueBox();
      return;
    }
    const hist = loadLib().history;
    if (hist.length > 1) openVideo(hist[1], { keepQueue: false, preservePip: true });
  }

  function renderRelated(items) {
    currentRelated = items || [];
    relatedList.innerHTML = '';
    if (!currentRelated.length) {
      relatedList.innerHTML = '<div class="state-box" style="padding:18px;">Chưa có video liên quan.</div>';
      return;
    }
    for (const v of currentRelated) {
      const el = document.createElement('div');
      el.className = 'rel-item';
      el.innerHTML = `
        <div class="rel-thumb">
          <img loading="lazy" referrerpolicy="no-referrer" src="${v.thumb || (isBiliId(v.id) ? 'icon.svg' : `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`)}" alt="" />
          ${v.duration ? `<span class="dur-badge">${escapeHtml(v.duration)}</span>` : ''}
        </div>
        <div>
          <div class="rel-title">${escapeHtml(v.title)}</div>
          <div class="rel-meta">${escapeHtml(v.author || '')}${v.views ? ' · ' + escapeHtml(v.views) : ''}</div>
        </div>
      `;
      el.addEventListener('click', () => openVideo(v, { keepQueue: false }));
      relatedList.appendChild(el);
    }
  }

  function syncWatchButtons() {
    if (!currentVideo) return;
    const lib = loadLib();
    btnLike.classList.toggle('on', lib.liked.some((x) => x.id === currentVideo.id));
    btnWatchLater.classList.toggle('on', lib.later.some((x) => x.id === currentVideo.id));
    const isSub = isChannelSubscribed(currentVideo.channelId, currentVideo.author);
    btnSubscribe.className = 'btn sm ' + (isSub ? 'ghost on' : 'primary');
    btnSubscribe.textContent = isSub ? '✓ Đã đăng ký' : '🔔 Đăng ký';
  }

  function enterMiniPip() {
    if (!currentVideo) return;
    // Nếu đang dùng <video> gốc (Server riêng) thì hỗ trợ luôn Native Browser PiP
    const nativeVid = playerFrame.querySelector('video');
    if (nativeVid && document.pictureInPictureEnabled && !document.pictureInPictureElement) {
      nativeVid.requestPictureInPicture().catch(() => {});
    }
    isMiniPip = true;
    playerDock.classList.add('miniplayer');
    watchStage.classList.add('open', 'mini-mode');
    feedSection.style.display = 'block';
    miniTitle.textContent = currentVideo.title || 'BiiPod PiP';
  }

  function exitMiniPip() {
    isMiniPip = false;
    playerDock.classList.remove('miniplayer');
    watchStage.classList.remove('mini-mode');
    if (currentVideo) {
      watchStage.classList.add('open');
      feedSection.style.display = 'none';
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function cleanupDirectSync() {
    if (directSyncCleanup) {
      try { directSyncCleanup(); } catch (_) {}
      directSyncCleanup = null;
    }
  }

  function closeWatchStage() {
    cleanupDirectSync();
    isMiniPip = false;
    currentVideo = null;
    currentStreams = null;
    playerDock.classList.remove('miniplayer');
    watchStage.classList.remove('open', 'mini-mode');
    playerFrame.innerHTML = '';
    feedSection.style.display = 'block';
    document.title = 'BiiPod — Xem video trực tuyến không quảng cáo · Đa nền tảng';
    try {
      const u = new URL(window.location.href);
      u.searchParams.delete('v');
      window.history.replaceState({}, '', u.toString());
    } catch (_) {}
  }

  function updatePlayerModeUi(labelHtml, showQualities) {
    if (playerModeStatus) playerModeStatus.innerHTML = labelHtml;
    if (selQuality) selQuality.style.display = showQualities ? 'inline-block' : 'none';
    if (btnSwitchSource) {
      const isBili = Boolean(currentVideo && isBiliId(currentVideo.id));
      btnSwitchSource.style.display = isBili ? 'none' : 'inline-flex';
      btnSwitchSource.textContent = currentPlayerMode === 'direct'
        ? '▶ Đổi sang Trình nhúng'
        : '⚡ Luồng trực tiếp (Vượt chặn / 0 QC)';
    }
  }

  function mountEmbedPlayer(id, title) {
    cleanupDirectSync();
    currentPlayerMode = 'embed';
    const originParam = encodeURIComponent(window.location.origin);
    playerFrame.innerHTML = `<iframe id="ytPlayerIframe"
      src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0&modestbranding=1&iv_load_policy=3&enablejsapi=1&origin=${originParam}"
      title="${escapeHtml(title)}"
      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
      allowfullscreen></iframe>`;
    const ifr = $('ytPlayerIframe');
    if (ifr) {
      ifr.addEventListener('load', () => {
        try { ifr.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 1 }), '*'); } catch (_) {}
      });
    }
    updatePlayerModeUi('Nguồn phát: <strong style="color:#fff;">YouTube Sạch</strong>', false);
  }

  function mountDirectHtml5Player(streams, preferredHeight, resumeAtSec) {
    cleanupDirectSync();
    if (!streams || !streams.ok) return false;

    const videos = streams.videos || [];
    const muxed = streams.muxed || [];
    const audioUrl = streams.audio || '';

    // Ưu tiên adaptive H.264 + audio (có đủ 1080p/720p/480p), fallback muxed MP4
    if (videos.length && audioUrl) {
      let picked = videos.find((x) => x.height === preferredHeight)
        || videos.find((x) => x.height === 720)
        || videos[0];

      if (selQuality) {
        selQuality.innerHTML = '';
        for (const vf of videos) {
          const opt = document.createElement('option');
          opt.value = String(vf.height);
          opt.textContent = vf.quality || `${vf.height}p`;
          if (vf.height === picked.height) opt.selected = true;
          selQuality.appendChild(opt);
        }
      }

      currentPlayerMode = 'direct';
      playerFrame.innerHTML = `
        <video id="biiDirectVideo" controls autoplay playsinline src="${picked.url}"></video>
        <audio id="biiDirectAudio" preload="auto" src="${audioUrl}"></audio>
      `;
      const vEl = $('biiDirectVideo');
      const aEl = $('biiDirectAudio');
      if (!vEl || !aEl) return false;

      if (resumeAtSec && resumeAtSec > 1) {
        vEl.addEventListener('loadedmetadata', () => {
          try { vEl.currentTime = resumeAtSec; aEl.currentTime = resumeAtSec; } catch (_) {}
        }, { once: true });
      }

      const syncAudio = () => {
        if (!vEl || !aEl) return;
        aEl.muted = vEl.muted;
        aEl.volume = vEl.volume;
        aEl.playbackRate = vEl.playbackRate;
        if (Math.abs((aEl.currentTime || 0) - (vEl.currentTime || 0)) > 0.2) {
          try { aEl.currentTime = vEl.currentTime; } catch (_) {}
        }
      };

      vEl.addEventListener('play', () => { syncAudio(); aEl.play().catch(() => {}); });
      vEl.addEventListener('pause', () => { aEl.pause(); });
      vEl.addEventListener('waiting', () => { aEl.pause(); });
      vEl.addEventListener('playing', () => { syncAudio(); aEl.play().catch(() => {}); });
      vEl.addEventListener('seeking', syncAudio);
      vEl.addEventListener('seeked', () => { syncAudio(); if (!vEl.paused) aEl.play().catch(() => {}); });
      vEl.addEventListener('ratechange', syncAudio);
      vEl.addEventListener('volumechange', syncAudio);
      vEl.addEventListener('ended', () => {
        aEl.pause();
        if (queue.items.length > 0 || (chkAutoplay && chkAutoplay.checked)) playNextVideo();
      });

      const driftIv = setInterval(() => {
        if (vEl.paused || vEl.seeking) return;
        if (Math.abs((aEl.currentTime || 0) - (vEl.currentTime || 0)) > 0.22) {
          try { aEl.currentTime = vEl.currentTime; } catch (_) {}
        }
        if (aEl.paused && !vEl.paused) aEl.play().catch(() => {});
      }, 350);

      directSyncCleanup = () => {
        clearInterval(driftIv);
        try { vEl.pause(); aEl.pause(); } catch (_) {}
      };

      const isBiliStream = streams.source === 'bilibili' || (currentVideo && isBiliId(currentVideo.id));
      const modeBadge = isBiliStream
        ? `<strong style="color:#38bdf8;">📺 Bilibili Trực tiếp (${escapeHtml(picked.quality)}) · Không quảng cáo</strong>`
        : `<strong style="color:#6ee7b7;">⚡ Trực tiếp HTML5 (${escapeHtml(picked.quality)}) · Không quảng cáo</strong>`;
      updatePlayerModeUi(`Nguồn phát: ${modeBadge}`, true);
      return true;
    }

    if (muxed.length) {
      currentPlayerMode = 'direct';
      playerFrame.innerHTML = `<video id="biiDirectVideo" controls autoplay playsinline src="${muxed[0].url}"></video>`;
      const vEl = $('biiDirectVideo');
      if (vEl) {
        if (resumeAtSec && resumeAtSec > 1) {
          vEl.addEventListener('loadedmetadata', () => { try { vEl.currentTime = resumeAtSec; } catch (_) {} }, { once: true });
        }
        vEl.addEventListener('ended', () => {
          if (queue.items.length > 0 || (chkAutoplay && chkAutoplay.checked)) playNextVideo();
        });
      }
      updatePlayerModeUi(`Nguồn phát: <strong style="color:#6ee7b7;">⚡ Trực tiếp MP4 (${escapeHtml(muxed[0].quality)}) · Không quảng cáo</strong>`, false);
      return true;
    }
    return false;
  }

  // Lắng nghe YouTube IFrame API: tự chuyển bài khi kết thúc (state=0) & tự vượt lỗi chặn embed (error=101/150)!
  window.addEventListener('message', (ev) => {
    if (!ev.origin || (!ev.origin.includes('youtube-nocookie.com') && !ev.origin.includes('youtube.com'))) return;
    try {
      const data = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data;
      if (data && data.event === 'infoDelivery' && data.info && data.info.playerState === 0) {
        if (queue.items.length > 0 || (chkAutoplay && chkAutoplay.checked)) {
          playNextVideo();
        }
      }
      if (data && data.event === 'onError' && (data.info === 101 || data.info === 150)) {
        if (currentStreams && currentStreams.ok && currentPlayerMode === 'embed') {
          if (mountDirectHtml5Player(currentStreams, 720, 0)) {
            showToast('⚡ Chủ kênh tắt nhúng — BiiPod đã tự chuyển sang luồng phát trực tiếp!');
          }
        }
      }
    } catch (_) {}
  });

  async function openVideo(videoObj, opts) {
    cancelFeed();
    const id = typeof videoObj === 'string' ? videoObj : videoObj.id;
    if (!id) return;

    cleanupDirectSync();
    currentStreams = null;

    if (!opts || !opts.keepQueue) {
      queue = { name: '', items: [], index: -1, shuffle: false, loop: false };
      renderQueueBox();
    }

    const isBili = isBiliId(id);
    currentVideo = typeof videoObj === 'string'
      ? { id, title: isBili ? `Video Bilibili (${id})` : `Video ${id}`, author: isBili ? 'Bilibili' : 'YouTube', source: isBili ? 'bilibili' : 'youtube', thumb: isBili ? 'icon.svg' : `https://i.ytimg.com/vi/${id}/hqdefault.jpg` }
      : Object.assign({}, videoObj);

    const keepMini = Boolean(isMiniPip && opts && opts.preservePip);
    if (!keepMini) {
      isMiniPip = false;
      playerDock.classList.remove('miniplayer');
      feedSection.style.display = 'none';
      watchStage.classList.add('open');
      watchStage.classList.remove('mini-mode');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      watchStage.classList.add('open', 'mini-mode');
    }

    const customSrv = (localStorage.getItem(LS_SERVER) || '').trim().replace(/\/+$/, '');
    if (customSrv) {
      currentPlayerMode = 'server';
      playerFrame.innerHTML = `<video controls autoplay playsinline src="${customSrv}/api/stream/${encodeURIComponent(id)}"></video>`;
      const vEl = playerFrame.querySelector('video');
      if (vEl) {
        vEl.addEventListener('ended', () => {
          if (queue.items.length > 0 || (chkAutoplay && chkAutoplay.checked)) playNextVideo();
        });
      }
      updatePlayerModeUi('Nguồn phát: <strong style="color:#67e8f9;">Server riêng</strong>', false);
    } else if (isBili) {
      currentPlayerMode = 'direct';
      playerFrame.innerHTML = '<div style="display:flex;align-items:center;justify-content:center;height:100%;color:#93c5fd;font-weight:700;padding:20px;text-align:center;">📺 Đang trích xuất luồng phát trực tiếp từ Bilibili.tv…</div>';
      updatePlayerModeUi('Nguồn phát: <strong style="color:#38bdf8;">📺 Đang tải luồng Bilibili…</strong>', false);
    } else {
      mountEmbedPlayer(id, currentVideo.title);
    }

    watchTitle.textContent = currentVideo.title || 'Đang tải…';
    miniTitle.textContent = currentVideo.title || 'Đang phát…';
    watchAuthor.textContent = currentVideo.author || 'YouTube';
    watchMeta.textContent = [currentVideo.views, currentVideo.published].filter(Boolean).join(' · ');
    watchDescBox.style.display = 'none';
    document.title = `${currentVideo.title || 'Xem video'} — BiiPod`;

    const lib = loadLib();
    lib.history = [currentVideo, ...lib.history.filter((x) => x.id !== currentVideo.id)].slice(0, 100);
    saveLib(lib);
    syncWatchButtons();

    try {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.set('v', id);
      window.history.replaceState({}, '', nextUrl.toString());
    } catch (_) {}

    relatedList.innerHTML = '<div class="state-box" style="padding:18px;">Đang tải video liên quan…</div>';
    try {
      const r = await fetch(`/api/video?id=${encodeURIComponent(id)}`, {
        headers: isBili ? getBiliFetchHeaders() : {}
      });
      const data = await r.json();
      if (!currentVideo || currentVideo.id !== id) return;
      if (data && data.ok) {
        currentStreams = data.streams || null;
        if (data.video) {
          const dv = Object.assign({}, data.video);
          if (!dv.title) delete dv.title;
          if (!dv.author) delete dv.author;
          if (!dv.thumb) delete dv.thumb;
          currentVideo = Object.assign(currentVideo, dv);
          watchTitle.textContent = currentVideo.title;
          miniTitle.textContent = currentVideo.title;
          watchAuthor.textContent = currentVideo.author;
          watchMeta.textContent = [currentVideo.subscribers, currentVideo.views, currentVideo.published].filter(Boolean).join(' · ');
          document.title = `${currentVideo.title} — BiiPod`;
          if (currentVideo.description) {
            watchDescText.textContent = currentVideo.description;
            watchDescBox.classList.add('clamped');
            btnDescToggle.textContent = 'Xem thêm';
            watchDescBox.style.display = 'block';
          }
          const curLib = loadLib();
          curLib.history = [currentVideo, ...curLib.history.filter((x) => x.id !== currentVideo.id)].slice(0, 100);
          saveLib(curLib);
          syncWatchButtons();

          // Tự động phát HTML5 trực tiếp cho Bilibili hoặc video YouTube tắt nhúng
          if (!customSrv && (isBili || data.video.playableInEmbed === false)) {
            if (currentStreams && currentStreams.ok) {
              if (mountDirectHtml5Player(currentStreams, 720, 0) && !isBili) {
                showToast('⚡ Video tắt nhúng — BiiPod đã tự chuyển sang luồng trực tiếp HTML5!');
              }
            } else if (isBili) {
              const errMsg = (currentStreams && currentStreams.error) || 'Video Bilibili này không có luồng miễn phí khả dụng.';
              const webUrl = getVideoShareUrl(currentVideo);
              playerFrame.innerHTML = `<div style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;height:100%;padding:24px;text-align:center;color:#e2e8f0;">
                <div style="font-size:15px;font-weight:700;color:#fda4af;">⚠ ${escapeHtml(errMsg)}</div>
                <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;">
                  <button type="button" class="btn sm primary" id="btnInlineBiliLogin">📺 Đăng nhập Bilibili</button>
                  <a class="btn sm ghost" href="${escapeHtml(webUrl)}" target="_blank" rel="noopener">Mở trên Bilibili.tv ↗</a>
                </div>
              </div>`;
              const ilBtn = $('btnInlineBiliLogin');
              if (ilBtn) ilBtn.addEventListener('click', () => openAccountModalTab('bilibili'));
              updatePlayerModeUi('Nguồn phát: <strong style="color:#fda4af;">Bilibili (Yêu cầu đăng nhập / VIP)</strong>', false);
            }
          }
        }
        renderRelated(data.related || []);
      } else {
        if (isBili) {
          playerFrame.innerHTML = `<div style="display:flex;align-items:center;justify-content:center;height:100%;padding:24px;text-align:center;color:#fda4af;font-weight:700;">⚠ ${escapeHtml((data && data.error) || 'Không lấy được luồng phát Bilibili.')}</div>`;
        }
        relatedList.innerHTML = '<div class="state-box" style="padding:18px;">Không tải được video liên quan.</div>';
      }
    } catch (_) {
      relatedList.innerHTML = '<div class="state-box" style="padding:18px;">Không kết nối được API gợi ý.</div>';
    }
  }

  /* ==================== FEED / SEARCH + BỘ LỌC YOUTUBE ==================== */
  function countActiveFilters() {
    return Object.values(searchFilters).filter(Boolean).length;
  }

  function syncFilterUi() {
    const cnt = countActiveFilters();
    if (btnToggleFilterPanel) {
      btnToggleFilterPanel.textContent = cnt > 0 ? `🎚 Bộ lọc (${cnt})` : '🎚 Bộ lọc';
      btnToggleFilterPanel.classList.toggle('on', cnt > 0);
    }
    document.querySelectorAll('.fopt[data-fgroup]').forEach((btn) => {
      const g = btn.getAttribute('data-fgroup');
      const v = btn.getAttribute('data-fval') || '';
      btn.classList.toggle('active', (searchFilters[g] || '') === v);
    });
    document.querySelectorAll('#filterQuick .chip').forEach((ch) => {
      const spec = ch.getAttribute('data-qfilter');
      if (spec === 'reset') {
        ch.classList.toggle('active', cnt === 0);
      } else {
        const [g, v] = spec.split(':');
        ch.classList.toggle('active', searchFilters[g] === v);
      }
    });
  }

  function hideSearchFilters() {
    if (filterBar) filterBar.classList.remove('open');
    if (filterPanel) filterPanel.classList.remove('open');
  }

  function applyActiveFilters() {
    const typed = (searchInput && searchInput.value || '').trim();
    if (isSearchMode && lastSearchQuery) {
      runSearch(lastSearchQuery, true);
    } else if (typed) {
      runSearch(typed, true);
    } else {
      loadTrending(currentCat);
    }
  }

  function pickRandomItems(arr, maxCount) {
    if (!arr || !arr.length) return [];
    const pool = arr.slice();
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.slice(0, maxCount);
  }

  async function loadTrending(cat, opts = {}) {
    cancelFeed();
    const append = Boolean(opts && opts.append);
    const excludeCurrent = Boolean((opts && opts.forceFresh) || append);
    currentCat = cat || 'all';
    isSearchMode = false;

    if (!append) {
      hideChannelAndSubsUi();
      if (watchStage.classList.contains('open') && !isMiniPip) enterMiniPip();
      catChips.style.display = 'flex';
      feedActions.innerHTML = '';
      if (filterBar) filterBar.classList.toggle('open', currentCat !== 'bilibili');
      if (filterPanel && currentCat === 'bilibili') filterPanel.classList.remove('open');
      if (searchProvider && currentCat === 'bilibili') searchProvider.value = 'bilibili';
      else if (searchProvider && currentCat === 'all') searchProvider.value = 'youtube';
      syncFilterUi();

      const btnRefresh = document.createElement('button');
      btnRefresh.type = 'button';
      btnRefresh.className = 'btn sm ghost';
      btnRefresh.textContent = '🔄 Đổi đề xuất';
      btnRefresh.title = 'Tải loạt video đề xuất hoàn toàn mới';
      btnRefresh.addEventListener('click', () => loadTrending(currentCat, { forceFresh: true }));
      feedActions.appendChild(btnRefresh);

      if (currentCat === 'bilibili') {
        const bAuth = getBiliAuth();
        const btnBiliAcct = document.createElement('button');
        btnBiliAcct.type = 'button';
        btnBiliAcct.className = 'btn sm ' + (bAuth ? 'ghost on' : 'primary');
        btnBiliAcct.textContent = bAuth
          ? `📺 ${(bAuth.user && bAuth.user.nickname) || 'Bilibili'} ✓`
          : '📺 Đăng nhập Bilibili (1080P)';
        btnBiliAcct.addEventListener('click', () => openAccountModalTab('bilibili'));
        feedActions.prepend(btnBiliAcct);
      }

      const labels = {
        all: 'Khám phá & Đề xuất cho bạn',
        bilibili: '📺 Bilibili · Anime & Phim giải trí',
        music: 'Âm nhạc nổi bật',
        tech: 'Công nghệ & Lập trình',
        gaming: 'Gaming & Esports',
        movies: 'Phim & Giải trí',
        news: 'Tin tức mới nhất',
        edu: 'Kiến thức & Học tập'
      };
      const activeCnt = countActiveFilters();
      feedHeading.textContent = labels[currentCat] || 'Khám phá';
      feedHint.textContent = activeCnt > 0
        ? `Đang áp dụng ${activeCnt} bộ lọc · Phím tắt: / tìm kiếm · I thu nhỏ PiP`
        : 'Đang làm mới đề xuất phù hợp với gu xem của bạn…';
      videoGrid.innerHTML = '<div class="state-box" style="grid-column:1/-1;">Đang chọn lọc video đề xuất mới…</div>';
    }

    const request = new AbortController();
    feedRequest = request;
    try {
      const lib = loadLib();
      const nonce = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const qs = new URLSearchParams({ cat: currentCat, nonce });
      if (searchFilters.upload) qs.set('upload', searchFilters.upload);
      if (searchFilters.type) qs.set('type', searchFilters.type);
      if (searchFilters.duration) qs.set('duration', searchFilters.duration);
      if (searchFilters.sort) qs.set('sort', searchFilters.sort);

      // Gửi tín hiệu cá nhân hóa riêng tư từ hồ sơ trình duyệt (không lưu lên server)
      const histAndLiked = [...(lib.liked || []).slice(0, 12), ...(lib.history || []).slice(0, 18)];
      const seedIds = pickRandomItems([...new Set(histAndLiked.map((x) => x && x.id).filter(Boolean))], 3);
      if (seedIds.length) qs.set('seeds', seedIds.join(','));

      const subChIds = pickRandomItems([...new Set((lib.subs || []).map((s) => s && s.channelId).filter(Boolean))], 2);
      if (subChIds.length) qs.set('ch', subChIds.join(','));

      const recentSearches = (lib.searches || []).filter((s) => s && !/^https?:\/\//i.test(s)).slice(0, 8);
      if (recentSearches.length) {
        const pickedTopic = pickRandomItems(recentSearches, 1)[0];
        if (pickedTopic) qs.set('topic', pickedTopic);
      }

      const excludeIds = [];
      if (excludeCurrent) excludeIds.push(...shownTrendingIds.slice(-36));
      excludeIds.push(...(lib.history || []).slice(0, 12).map((x) => x && x.id).filter(Boolean));
      const uniqueExclude = [...new Set(excludeIds)].slice(0, 42);
      if (uniqueExclude.length) qs.set('exclude', uniqueExclude.join(','));

      const r = await fetch(`/api/trending?${qs.toString()}`, {
        signal: request.signal,
        headers: currentCat === 'bilibili' ? getBiliFetchHeaders() : {}
      });
      if (!r.ok) throw new Error(String(r.status));
      const d = await r.json();
      if (request.signal.aborted) return;
      const items = (d && d.items) || [];

      if (!append) {
        shownTrendingIds = items.map((x) => x.id);
        const activeCnt = countActiveFilters();
        if (currentCat === 'bilibili') {
          feedHint.textContent = '📺 Nguồn Bilibili.tv tiếng Việt (vi_VN) · Phát trực tiếp không quảng cáo · Đồng bộ cùng BiiPod TV & Desktop';
        } else if (activeCnt === 0) {
          feedHint.textContent = (d && d.personalized)
            ? '✨ Đề xuất cá nhân hóa theo video đã xem & kênh bạn đăng ký · Bấm “Đổi đề xuất” để làm mới bất cứ lúc nào'
            : 'Video mới cập nhật trong tuần · Bấm “🔄 Đổi đề xuất” để xem thêm nội dung khác';
        }
      } else {
        shownTrendingIds = [...shownTrendingIds, ...items.map((x) => x.id)].slice(-80);
      }

      renderGrid(items, 'Không tìm thấy kết quả phù hợp với bộ lọc hiện tại.', { append });

      if (items.length >= 6) {
        const moreRow = document.createElement('div');
        moreRow.className = 'load-more-row';
        moreRow.style.cssText = 'grid-column:1/-1;display:flex;justify-content:center;padding:12px 0 4px;';
        const btnMore = document.createElement('button');
        btnMore.type = 'button';
        btnMore.className = 'btn ghost';
        btnMore.textContent = '⬇ Tải thêm đề xuất mới';
        btnMore.addEventListener('click', () => {
          btnMore.disabled = true;
          btnMore.textContent = 'Đang tải thêm đề xuất…';
          loadTrending(currentCat, { append: true });
        });
        moreRow.appendChild(btnMore);
        videoGrid.appendChild(moreRow);
      }
    } catch (_) {
      if (request.signal.aborted) return;
      if (!append) renderGrid([], 'Không kết nối được máy chủ BiiPod Edge.');
      else showToast('Không tải thêm được đề xuất lúc này.');
    }
  }

  async function runSearch(query, keepFilters = false) {
    const q = (query || '').trim();
    if (!q) return;
    cancelFeed();
    searchDrop.classList.remove('open');

    const directBili = extractBiliId(q);
    if (directBili) {
      openVideo(directBili, { keepQueue: false });
      return;
    }
    const plId = extractPlaylistId(q);
    if (plId && !extractVideoId(q)) {
      await importYoutubePlaylist(plId, '');
      return;
    }
    const directId = extractVideoId(q);
    if (directId) {
      openVideo(directId, { keepQueue: false });
      return;
    }

    const prov = (searchProvider && searchProvider.value === 'bilibili') ? 'bilibili' : 'youtube';

    if (!keepFilters && !preserveNextSearchFilter && q !== lastSearchQuery) {
      searchFilters = { upload: '', type: '', duration: '', sort: '' };
    }
    preserveNextSearchFilter = false;
    lastSearchQuery = q;
    isSearchMode = true;
    recordSearch(q);
    hideChannelAndSubsUi();
    if (watchStage.classList.contains('open') && !isMiniPip) enterMiniPip();
    catChips.style.display = 'none';
    feedActions.innerHTML = '';
    if (filterBar) filterBar.classList.toggle('open', prov !== 'bilibili');
    if (filterPanel && prov === 'bilibili') filterPanel.classList.remove('open');
    syncFilterUi();

    const activeCnt = countActiveFilters();
    feedHeading.textContent = prov === 'bilibili'
      ? `📺 Kết quả Bilibili: “${q}”`
      : `Kết quả tìm kiếm: “${q}”`;
    feedHint.textContent = prov === 'bilibili'
      ? 'Đang tìm trên nguồn Bilibili.tv (Anime & Video tiếng Việt) · Chuyển về YouTube ngay ở ô tìm kiếm'
      : (activeCnt > 0 ? `Đang áp dụng ${activeCnt} bộ lọc YouTube` : 'Dùng thanh bộ lọc bên dưới giống YouTube (Mới nhất, Hôm nay, Trực tiếp, Kênh…)');
    videoGrid.innerHTML = '<div class="state-box" style="grid-column:1/-1;">Đang tìm kiếm…</div>';
    const request = new AbortController();
    feedRequest = request;
    try {
      const qs = new URLSearchParams({ q, provider: prov });
      if (prov === 'youtube') {
        if (searchFilters.upload) qs.set('upload', searchFilters.upload);
        if (searchFilters.type) qs.set('type', searchFilters.type);
        if (searchFilters.duration) qs.set('duration', searchFilters.duration);
        if (searchFilters.sort) qs.set('sort', searchFilters.sort);
      }

      const r = await fetch(`/api/search?${qs.toString()}`, {
        signal: request.signal,
        headers: prov === 'bilibili' ? getBiliFetchHeaders() : {}
      });
      if (!r.ok) throw new Error(String(r.status));
      const d = await r.json();
      if (request.signal.aborted) return;
      if (d && d.directVideoId) {
        openVideo(d.directVideoId, { keepQueue: false });
        return;
      }
      renderGrid((d && d.items) || [], `Không tìm thấy kết quả nào cho “${escapeHtml(q)}” với bộ lọc hiện tại.`);
    } catch (_) {
      if (request.signal.aborted) return;
      renderGrid([], 'Lỗi tìm kiếm — vui lòng thử lại sau giây lát.');
    }
  }

  function showLibrary(nav) {
    cancelFeed();
    currentNav = nav;
    activePlaylistViewId = null;
    hideSearchFilters();
    hideChannelAndSubsUi();
    if (watchStage.classList.contains('open') && !isMiniPip) enterMiniPip();
    document.querySelectorAll('.side-btn[data-nav]').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-nav') === nav);
    });
    refreshSidebarCounts();

    if (nav === 'home') { loadTrending(currentCat, { forceFresh: true }); return; }
    if (nav === 'playlists') { renderPlaylistsOverview(); return; }
    if (nav === 'subs') { renderSubscriptionsView(); return; }

    catChips.style.display = 'none';
    feedActions.innerHTML = '';
    const lib = loadLib();
    if (nav === 'history') {
      feedHeading.textContent = '🕒 Video đã xem gần đây';
      feedHint.textContent = `${lib.history.length} video · Lưu riêng theo tài khoản đang đăng nhập`;
      if (lib.history.length) {
        const clr = document.createElement('button');
        clr.className = 'btn sm ghost';
        clr.textContent = '🗑 Xóa lịch sử';
        clr.addEventListener('click', () => {
          const c = loadLib(); c.history = []; saveLib(c); showLibrary('history'); showToast('Đã xóa lịch sử xem.');
        });
        feedActions.appendChild(clr);
      }
      renderGrid(lib.history, 'Bạn chưa xem video nào.');
    } else if (nav === 'watchlater') {
      feedHeading.textContent = '📌 Danh sách Xem sau';
      feedHint.textContent = `${lib.later.length} video`;
      if (lib.later.length) {
        const playAll = document.createElement('button');
        playAll.className = 'btn sm primary';
        playAll.textContent = '▶ Phát tất cả';
        playAll.addEventListener('click', () => startQueue('Xem sau', lib.later, 0));
        feedActions.appendChild(playAll);
      }
      renderGrid(lib.later, 'Danh sách Xem sau đang trống.', { playQueueName: 'Xem sau' });
    } else if (nav === 'liked') {
      feedHeading.textContent = '❤️ Video đã thích';
      feedHint.textContent = `${lib.liked.length} video`;
      if (lib.liked.length) {
        const playAll = document.createElement('button');
        playAll.className = 'btn sm primary';
        playAll.textContent = '▶ Phát tất cả';
        playAll.addEventListener('click', () => startQueue('Video đã thích', lib.liked, 0));
        feedActions.appendChild(playAll);
      }
      renderGrid(lib.liked, 'Bạn chưa thích video nào.', { playQueueName: 'Video đã thích' });
    }
  }

  /* ==================== PLAYLIST MODALS & YOUTUBE IMPORT ==================== */
  function openSaveToPlaylistModal() {
    if (!currentVideo) return;
    plModalVideoTitle.textContent = currentVideo.title;
    renderPlCheckList();
    playlistModal.classList.add('open');
  }

  function renderPlCheckList() {
    const lib = loadLib();
    plCheckList.innerHTML = '';
    if (!lib.playlists.length) {
      plCheckList.innerHTML = '<div style="font-size:12.5px;color:#98a2bc;padding:6px 0;">Chưa có playlist nào — hãy gõ tên và bấm <strong>+ Tạo</strong> bên dưới.</div>';
      return;
    }
    for (const pl of lib.playlists) {
      const checked = currentVideo && pl.items.some((x) => x.id === currentVideo.id);
      const row = document.createElement('div');
      row.className = 'pl-check-row';
      row.innerHTML = `<label><input type="checkbox" ${checked ? 'checked' : ''} /><span>${escapeHtml(pl.name)}</span></label><span class="hint">${pl.items.length}</span>`;
      row.querySelector('input').addEventListener('change', (ev) => {
        const cur = loadLib();
        const target = cur.playlists.find((p) => p.id === pl.id);
        if (!target || !currentVideo) return;
        if (ev.target.checked) {
          if (!target.items.some((x) => x.id === currentVideo.id)) target.items.push(currentVideo);
          showToast(`✓ Đã lưu vào "${target.name}"`);
        } else {
          target.items = target.items.filter((x) => x.id !== currentVideo.id);
          showToast(`Đã gỡ khỏi "${target.name}"`);
        }
        saveLib(cur);
        renderPlCheckList();
      });
      plCheckList.appendChild(row);
    }
  }

  function openImportPlModal() {
    inpNewPlName.value = '';
    inpYtPlUrl.value = '';
    importPlModal.classList.add('open');
  }

  async function importYoutubePlaylist(ytListInput, customName) {
    showToast('Đang nhập Playlist từ YouTube…');
    try {
      const r = await fetch(`/api/playlist?list=${encodeURIComponent(ytListInput)}`);
      const d = await r.json();
      if (!d || !d.ok || !d.items || !d.items.length) {
        showToast((d && d.error) || 'Không lấy được video trong Playlist này.');
        return;
      }
      const lib = loadLib();
      const pl = {
        id: 'pl_' + Date.now().toString(36),
        name: (customName || d.title || 'Playlist YouTube').trim(),
        items: d.items
      };
      lib.playlists.unshift(pl);
      saveLib(lib);
      importPlModal.classList.remove('open');
      showToast(`✓ Đã nhập "${pl.name}" (${pl.items.length} video)!`);
      openPlaylistDetailView(pl.id);
    } catch (_) {
      showToast('Lỗi kết nối khi nhập Playlist YouTube.');
    }
  }

  /* ==================== ACCOUNT MODAL ==================== */
  function renderSavedAccounts() {
    const list = getAccounts();
    const active = getActiveAccount();
    savedAccountsList.innerHTML = '';
    if (!list.length) {
      savedAccountsList.innerHTML = '<div style="font-size:12.5px;color:#98a2bc;padding:4px 0;">Chưa có tài khoản nào được lưu. Tạo hồ sơ ngay bên dưới!</div>';
      return;
    }
    for (const a of list) {
      const isCur = active && active.id === a.id;
      const row = document.createElement('div');
      row.className = 'acct-row' + (isCur ? ' active' : '');
      row.innerHTML = `
        <div style="display:flex;align-items:center;gap:10px;min-width:0;">
          <span class="avatar">${escapeHtml((a.name || a.email || 'U').charAt(0).toUpperCase())}</span>
          <div style="min-width:0;">
            <div style="font-weight:700;font-size:13.5px;">${escapeHtml(a.name || a.email)}</div>
            <div style="font-size:11.5px;color:#98a2bc;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(a.email || '')}</div>
          </div>
        </div>
        <div style="display:flex;gap:5px;">
          ${isCur ? '<span style="font-size:11px;color:#6ee7b7;font-weight:700;padding:4px 6px;">Đang dùng</span>' : '<button type="button" class="btn sm primary js-use">Chọn</button>'}
          <button type="button" class="btn sm ghost js-rm" title="Xóa hồ sơ">🗑</button>
        </div>
      `;
      const useBtn = row.querySelector('.js-use');
      if (useBtn) {
        useBtn.addEventListener('click', () => {
          localStorage.setItem(LS_ACTIVE_ACCT, a.id);
          syncAccountBadge();
          syncWatchButtons();
          renderSavedAccounts();
          showToast(`✓ Đã chuyển sang tài khoản ${a.name || a.email}`);
        });
      }
      row.querySelector('.js-rm').addEventListener('click', () => {
        const next = getAccounts().filter((x) => x.id !== a.id);
        saveAccounts(next);
        if (isCur) localStorage.removeItem(LS_ACTIVE_ACCT);
        syncAccountBadge();
        renderSavedAccounts();
      });
      savedAccountsList.appendChild(row);
    }
  }

  /* ==================== EVENT BINDINGS ==================== */
  function goHomeSmooth(e) {
    if (e && (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button === 1)) return;
    if (e) e.preventDefault();
    searchInput.value = '';
    lastSearchQuery = '';
    searchFilters = { upload: '', type: '', duration: '', sort: '' };
    currentCat = 'all';
    document.querySelectorAll('#catChips .chip').forEach((c) => {
      c.classList.toggle('active', c.getAttribute('data-cat') === 'all');
    });
    showLibrary('home');
    try {
      const u = new URL(window.location.href);
      u.searchParams.delete('c');
      u.searchParams.delete('q');
      if (!currentVideo) u.searchParams.delete('v');
      window.history.replaceState({}, '', u.toString());
    } catch (_) {}
  }

  const brandHome = $('brandHome');
  if (brandHome) brandHome.addEventListener('click', goHomeSmooth);
  const ecoHome = document.querySelector('.eco-bar a.on');
  if (ecoHome) ecoHome.addEventListener('click', goHomeSmooth);

  if (searchProvider) {
    searchProvider.addEventListener('change', () => {
      const q = (searchInput.value || '').trim();
      if (q) runSearch(q, false);
      else if (searchProvider.value === 'bilibili') {
        document.querySelectorAll('#catChips .chip').forEach((c) => c.classList.toggle('active', c.getAttribute('data-cat') === 'bilibili'));
        loadTrending('bilibili');
      } else if (currentCat === 'bilibili') {
        document.querySelectorAll('#catChips .chip').forEach((c) => c.classList.toggle('active', c.getAttribute('data-cat') === 'all'));
        loadTrending('all');
      }
    });
  }

  searchForm.addEventListener('submit', (e) => { e.preventDefault(); runSearch(searchInput.value); });
  searchInput.addEventListener('focus', showSearchDropdown);
  searchInput.addEventListener('input', showSearchDropdown);
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.search-wrap')) searchDrop.classList.remove('open');
  });

  document.querySelectorAll('#catChips .chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('#catChips .chip').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      loadTrending(chip.getAttribute('data-cat') || 'all');
    });
  });

  document.querySelectorAll('.side-btn[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => showLibrary(btn.getAttribute('data-nav')));
  });

  btnBackFeed.addEventListener('click', enterMiniPip);
  btnMiniPip.addEventListener('click', () => (isMiniPip ? exitMiniPip() : enterMiniPip()));
  $('miniExpand').addEventListener('click', exitMiniPip);
  $('miniClose').addEventListener('click', closeWatchStage);
  $('miniPrev').addEventListener('click', playPrevVideo);
  $('miniNext').addEventListener('click', playNextVideo);
  btnTheater.addEventListener('click', () => watchStage.classList.toggle('theater'));

  if (btnSwitchSource) {
    btnSwitchSource.addEventListener('click', () => {
      if (!currentVideo) return;
      if (currentPlayerMode === 'direct') {
        mountEmbedPlayer(currentVideo.id, currentVideo.title);
        showToast('▶ Đã chuyển sang Trình nhúng YouTube Sạch');
      } else if (currentStreams && currentStreams.ok) {
        if (mountDirectHtml5Player(currentStreams, 720, 0)) {
          showToast('⚡ Đã chuyển sang Luồng trực tiếp HTML5 (Không quảng cáo)');
        } else {
          showToast('Video này chưa có luồng trực tiếp phù hợp.');
        }
      } else {
        showToast('Đang tải luồng trực tiếp, vui lòng thử lại sau giây lát…');
      }
    });
  }

  if (selQuality) {
    selQuality.addEventListener('change', () => {
      if (!currentStreams || !currentStreams.ok) return;
      const vEl = $('biiDirectVideo');
      const resumeAt = vEl ? (vEl.currentTime || 0) : 0;
      const targetH = Number(selQuality.value) || 720;
      if (mountDirectHtml5Player(currentStreams, targetH, resumeAt)) {
        showToast(`✓ Đã chuyển chất lượng sang ${targetH}p`);
      }
    });
  }

  if (btnToggleFilterPanel) {
    btnToggleFilterPanel.addEventListener('click', () => {
      if (filterPanel) filterPanel.classList.toggle('open');
    });
  }

  document.querySelectorAll('#filterQuick .chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      const spec = chip.getAttribute('data-qfilter') || '';
      if (spec === 'reset') {
        searchFilters = { upload: '', type: '', duration: '', sort: '' };
      } else {
        const [g, v] = spec.split(':');
        if (g) searchFilters[g] = (searchFilters[g] === v) ? '' : v;
      }
      syncFilterUi();
      applyActiveFilters();
    });
  });

  document.querySelectorAll('.fopt[data-fgroup]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const g = btn.getAttribute('data-fgroup');
      const v = btn.getAttribute('data-fval') || '';
      if (!g) return;
      searchFilters[g] = v;
      syncFilterUi();
      applyActiveFilters();
    });
  });

  const btnResetFilters = $('btnResetFilters');
  if (btnResetFilters) {
    btnResetFilters.addEventListener('click', () => {
      searchFilters = { upload: '', type: '', duration: '', sort: '' };
      syncFilterUi();
      applyActiveFilters();
    });
  }

  const btnCloseFilterPanel = $('btnCloseFilterPanel');
  if (btnCloseFilterPanel) {
    btnCloseFilterPanel.addEventListener('click', () => {
      if (filterPanel) filterPanel.classList.remove('open');
    });
  }

  $('qPrev').addEventListener('click', playPrevVideo);
  $('qNext').addEventListener('click', playNextVideo);
  $('qShuffle').addEventListener('click', () => { queue.shuffle = !queue.shuffle; renderQueueBox(); });
  $('qLoop').addEventListener('click', () => { queue.loop = !queue.loop; renderQueueBox(); });
  $('qClear').addEventListener('click', () => { queue = { name: '', items: [], index: -1, shuffle: false, loop: false }; renderQueueBox(); });

  chkAutoplay.checked = localStorage.getItem(LS_AUTOPLAY) !== '0';
  chkAutoplay.addEventListener('change', () => localStorage.setItem(LS_AUTOPLAY, chkAutoplay.checked ? '1' : '0'));

  watchAuthor.addEventListener('click', () => {
    if (!currentVideo) return;
    if (isBiliId(currentVideo.id)) {
      if (searchProvider) searchProvider.value = 'bilibili';
      const q = currentVideo.author || 'anime';
      searchInput.value = q;
      runSearch(q, false);
      return;
    }
    if (currentVideo.channelId || currentVideo.author) {
      openChannel(currentVideo.channelId || '', currentVideo.author || '', 'all');
    }
  });

  if (btnChSubscribe) {
    btnChSubscribe.addEventListener('click', () => {
      if (!currentChannel) return;
      toggleSubscribeChannel({
        name: currentChannel.name,
        channelId: currentChannel.id,
        avatar: currentChannel.avatar,
        subscribers: currentChannel.subscribers
      });
    });
  }

  document.querySelectorAll('#chTabs .chip').forEach((tabBtn) => {
    tabBtn.addEventListener('click', () => {
      if (!currentChannel) return;
      const nextTab = tabBtn.getAttribute('data-chtab') || 'all';
      openChannel(currentChannel.id, currentChannel.name, nextTab);
    });
  });

  btnDescToggle.addEventListener('click', () => {
    const clamped = watchDescBox.classList.toggle('clamped');
    btnDescToggle.textContent = clamped ? 'Xem thêm' : 'Thu gọn';
  });

  btnSubscribe.addEventListener('click', () => {
    if (!currentVideo || !currentVideo.author) return;
    toggleSubscribeChannel({
      name: currentVideo.author,
      channelId: currentVideo.channelId || '',
      avatar: currentVideo.channelAvatar || '',
      subscribers: currentVideo.subscribers || ''
    });
  });

  btnLike.addEventListener('click', () => {
    if (!currentVideo) return;
    const lib = loadLib();
    const exists = lib.liked.some((x) => x.id === currentVideo.id);
    lib.liked = exists ? lib.liked.filter((x) => x.id !== currentVideo.id) : [currentVideo, ...lib.liked];
    saveLib(lib);
    syncWatchButtons();
    showToast(exists ? 'Đã bỏ thích' : '❤️ Đã thêm vào Video đã thích');
  });

  btnWatchLater.addEventListener('click', () => {
    if (!currentVideo) return;
    const lib = loadLib();
    const exists = lib.later.some((x) => x.id === currentVideo.id);
    lib.later = exists ? lib.later.filter((x) => x.id !== currentVideo.id) : [currentVideo, ...lib.later];
    saveLib(lib);
    syncWatchButtons();
    showToast(exists ? 'Đã xóa khỏi Xem sau' : '📌 Đã lưu vào Xem sau');
  });

  btnSavePlaylist.addEventListener('click', openSaveToPlaylistModal);
  $('btnClosePlModal').addEventListener('click', () => playlistModal.classList.remove('open'));
  playlistModal.addEventListener('click', (e) => { if (e.target === playlistModal) playlistModal.classList.remove('open'); });
  $('btnQuickCreatePl').addEventListener('click', () => {
    const name = (inpQuickPlaylist.value || '').trim();
    if (!name) return;
    const lib = loadLib();
    const pl = { id: 'pl_' + Date.now().toString(36), name, items: currentVideo ? [currentVideo] : [] };
    lib.playlists.unshift(pl);
    saveLib(lib);
    inpQuickPlaylist.value = '';
    renderPlCheckList();
    showToast(`✓ Đã tạo playlist "${name}"`);
  });

  $('btnCloseImportPl').addEventListener('click', () => importPlModal.classList.remove('open'));
  importPlModal.addEventListener('click', (e) => { if (e.target === importPlModal) importPlModal.classList.remove('open'); });
  $('btnConfirmImportPl').addEventListener('click', async () => {
    const name = (inpNewPlName.value || '').trim();
    const ytUrl = (inpYtPlUrl.value || '').trim();
    if (ytUrl) {
      await importYoutubePlaylist(ytUrl, name);
      return;
    }
    if (!name) { showToast('Hãy nhập tên playlist hoặc dán link Playlist YouTube.'); return; }
    const lib = loadLib();
    const pl = { id: 'pl_' + Date.now().toString(36), name, items: [] };
    lib.playlists.unshift(pl);
    saveLib(lib);
    importPlModal.classList.remove('open');
    renderPlaylistsOverview();
    showToast(`✓ Đã tạo playlist "${name}"`);
  });

  btnCopyUrl.addEventListener('click', async () => {
    if (!currentVideo) return;
    const shareUrl = getVideoShareUrl(currentVideo);
    try { await navigator.clipboard.writeText(shareUrl); showToast('📋 Đã sao chép đường dẫn video'); }
    catch (_) { showToast(shareUrl); }
  });

  btnSendLinkPod.addEventListener('click', async () => {
    if (!currentVideo) return;
    const shareUrl = getVideoShareUrl(currentVideo);
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 900);
      const r = await fetch('http://127.0.0.1:17890/api/download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: shareUrl, quality: 'best_mp4' }),
        signal: ctrl.signal
      });
      clearTimeout(t);
      if (r.ok) { showToast('✓ Đã gửi sang LinkPod trên máy để tải ngay!'); return; }
    } catch (_) {}
    window.open(`https://linkpod.pages.dev/?url=${encodeURIComponent(shareUrl)}#web-downloader`, '_blank', 'noopener');
  });

  // Account & Settings Modal
  btnAccount.addEventListener('click', () => openAccountModalTab('profile'));
  $('btnCloseAcctModal').addEventListener('click', () => { stopBiliQrPoll(); accountModal.classList.remove('open'); });
  accountModal.addEventListener('click', (e) => { if (e.target === accountModal) { stopBiliQrPoll(); accountModal.classList.remove('open'); } });
  document.querySelectorAll('[data-atab]').forEach((tabBtn) => {
    tabBtn.addEventListener('click', () => {
      openAccountModalTab(tabBtn.getAttribute('data-atab'));
    });
  });

  const btnBiliGenQr = $('btnBiliGenQr');
  if (btnBiliGenQr) btnBiliGenQr.addEventListener('click', startBiliQrLogin);

  const btnBiliSaveCookie = $('btnBiliSaveCookie');
  if (btnBiliSaveCookie) {
    btnBiliSaveCookie.addEventListener('click', async () => {
      const inp = $('inpBiliCookie');
      const raw = (inp && inp.value || '').trim();
      if (!raw) { showToast('Vui lòng dán SESSDATA hoặc Cookie từ bilibili.tv.'); return; }
      btnBiliSaveCookie.disabled = true;
      btnBiliSaveCookie.textContent = 'Đang kiểm tra…';
      try {
        const r = await fetch('/api/bili-auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ cookie: raw })
        });
        const d = await r.json();
        if (d && d.ok && d.cookie) {
          saveBiliAuth(d.cookie, d.user);
          if (inp) inp.value = '';
          renderBiliAuthPanel();
          showToast(`✓ Đã đăng nhập Bilibili: ${(d.user && d.user.nickname) || 'Thành viên'}!`);
          if (currentVideo && isBiliId(currentVideo.id)) openVideo(currentVideo, { keepQueue: true });
          else if (currentCat === 'bilibili') loadTrending('bilibili');
        } else {
          showToast((d && d.error) || 'Cookie Bilibili không hợp lệ.');
        }
      } catch (_) {
        showToast('Lỗi kết nối khi xác thực Bilibili.');
      } finally {
        btnBiliSaveCookie.disabled = false;
        btnBiliSaveCookie.textContent = '✓ Kết nối';
      }
    });
  }

  const btnBiliRecheck = $('btnBiliRecheck');
  if (btnBiliRecheck) {
    btnBiliRecheck.addEventListener('click', async () => {
      try {
        const r = await fetch('/api/bili-auth?action=me', { headers: getBiliFetchHeaders() });
        const d = await r.json();
        if (d && d.loggedIn && d.user) {
          const auth = getBiliAuth();
          if (auth) saveBiliAuth(auth.cookie, d.user);
          renderBiliAuthPanel();
          showToast(`✓ Phiên Bilibili đang hoạt động (${d.user.nickname})`);
        } else {
          clearBiliAuth();
          renderBiliAuthPanel();
          showToast('Phiên Bilibili đã hết hạn — vui lòng đăng nhập lại.');
        }
      } catch (_) {
        showToast('Không kiểm tra được phiên Bilibili lúc này.');
      }
    });
  }

  const btnBiliLogout = $('btnBiliLogout');
  if (btnBiliLogout) {
    btnBiliLogout.addEventListener('click', () => {
      clearBiliAuth();
      renderBiliAuthPanel();
      showToast('Đã đăng xuất tài khoản Bilibili.');
      if (currentCat === 'bilibili') loadTrending('bilibili');
    });
  }

  $('btnLoginAcct').addEventListener('click', () => {
    const name = (inpAcctName.value || '').trim();
    const email = (inpAcctId.value || '').trim();
    if (!name && !email) { showToast('Vui lòng nhập tên hiển thị hoặc Email / SĐT.'); return; }
    const list = getAccounts();
    const id = 'u_' + btoa(unescape(encodeURIComponent((email || name).toLowerCase()))).replace(/[^a-z0-9]/gi, '').slice(0, 14);
    const existing = list.find((a) => a.id === id);
    if (existing) {
      if (name) existing.name = name;
      if (email) existing.email = email;
    } else {
      list.unshift({ id, name: name || email.split('@')[0], email });
    }
    saveAccounts(list);
    localStorage.setItem(LS_ACTIVE_ACCT, id);
    inpAcctName.value = '';
    inpAcctId.value = '';
    syncAccountBadge();
    syncWatchButtons();
    renderSavedAccounts();
    showToast(`✓ Đã đăng nhập hồ sơ ${name || email}`);
  });

  $('btnLogoutAcct').addEventListener('click', () => {
    localStorage.removeItem(LS_ACTIVE_ACCT);
    syncAccountBadge();
    syncWatchButtons();
    renderSavedAccounts();
    showToast('Đã chuyển sang chế độ Khách.');
  });

  $('btnExportLib').addEventListener('click', () => {
    const acct = getActiveAccount();
    const payload = { version: 1, exportedAt: new Date().toISOString(), account: acct, library: loadLib() };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `biipod-backup-${(acct && acct.name ? acct.name : 'guest').replace(/\s+/g, '_')}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast('📤 Đã tải xuống file sao lưu thư viện BiiPod.');
  });

  $('inpImportLib').addEventListener('change', async (ev) => {
    const file = ev.target.files && ev.target.files[0];
    if (!file) return;
    try {
      const obj = JSON.parse(await file.text());
      const incoming = obj && (obj.library || obj);
      if (!incoming || typeof incoming !== 'object') throw new Error('Sai định dạng');
      saveLib(Object.assign(defaultLib(), incoming));
      syncWatchButtons();
      showToast('📥 Đã nhập thư viện (Playlist, Kênh đăng ký, Lịch sử) thành công!');
      if (currentNav !== 'home') showLibrary(currentNav);
    } catch (_) {
      showToast('File sao lưu không hợp lệ.');
    }
    ev.target.value = '';
  });

  $('btnSaveServer').addEventListener('click', () => {
    localStorage.setItem(LS_SERVER, serverUrlInput.value.trim().replace(/\/+$/, ''));
    showToast('✓ Đã lưu cấu hình Server phát.');
  });

  // Phím tắt chuẩn YouTube (capture=true để chặn Firefox <video> biến phím Lên/Xuống thành tua video!)
  document.addEventListener('keydown', (e) => {
    const tag = (document.activeElement && document.activeElement.tagName || '').toLowerCase();
    const typing = tag === 'input' || tag === 'textarea' || tag === 'select';
    if (e.key === 'Escape') {
      stopBiliQrPoll();
      accountModal.classList.remove('open');
      playlistModal.classList.remove('open');
      importPlModal.classList.remove('open');
      searchDrop.classList.remove('open');
      if (filterPanel) filterPanel.classList.remove('open');
      return;
    }
    if (typing) return;

    // Điều khiển chuẩn YouTube cho trình phát HTML5 trực tiếp (vượt lỗi Firefox thanh tua ăn phím Lên/Xuống)
    const vEl = playerFrame ? playerFrame.querySelector('video') : null;
    if (vEl && currentVideo) {
      const videoFocused = document.activeElement === vEl
        || document.fullscreenElement === vEl
        || (playerDock && playerDock.contains(document.activeElement));
      const inFullWatch = watchStage.classList.contains('open') && !isMiniPip;

      if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && videoFocused) {
        e.preventDefault();
        e.stopPropagation();
        const delta = e.key === 'ArrowUp' ? 0.05 : -0.05;
        if (vEl.muted && delta > 0) vEl.muted = false;
        vEl.volume = Math.max(0, Math.min(1, Math.round((vEl.volume + delta) * 100) / 100));
        showToast(vEl.volume === 0 ? '🔇 Đã tắt tiếng' : `🔊 Âm lượng: ${Math.round(vEl.volume * 100)}%`);
        return;
      }
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && (videoFocused || inFullWatch)) {
        e.preventDefault();
        e.stopPropagation();
        const delta = e.key === 'ArrowRight' ? 5 : -5;
        const dur = Number.isFinite(vEl.duration) ? vEl.duration : Infinity;
        vEl.currentTime = Math.max(0, Math.min(dur, (vEl.currentTime || 0) + delta));
        showToast(delta > 0 ? '⏩ Tua tới +5 giây' : '⏪ Tua lùi -5 giây');
        return;
      }
      if ((e.key === 'j' || e.key === 'J' || e.key === 'l' || e.key === 'L') && (videoFocused || inFullWatch)) {
        e.preventDefault();
        const delta = (e.key === 'l' || e.key === 'L') ? 10 : -10;
        const dur = Number.isFinite(vEl.duration) ? vEl.duration : Infinity;
        vEl.currentTime = Math.max(0, Math.min(dur, (vEl.currentTime || 0) + delta));
        showToast(delta > 0 ? '⏩ Tua tới +10 giây' : '⏪ Tua lùi -10 giây');
        return;
      }
      if ((e.key === 'k' || e.key === 'K' || (e.key === ' ' && videoFocused)) && (videoFocused || inFullWatch)) {
        e.preventDefault();
        e.stopPropagation();
        if (vEl.paused) vEl.play().catch(() => {});
        else vEl.pause();
        return;
      }
      if ((e.key === 'm' || e.key === 'M') && (videoFocused || inFullWatch)) {
        e.preventDefault();
        vEl.muted = !vEl.muted;
        showToast(vEl.muted ? '🔇 Đã tắt tiếng' : `🔊 Đã bật tiếng (${Math.round(vEl.volume * 100)}%)`);
        return;
      }
      if ((e.key === 'f' || e.key === 'F') && (videoFocused || inFullWatch)) {
        e.preventDefault();
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
        else vEl.requestFullscreen().catch(() => {});
        return;
      }
    }

    if (e.key === '/') { e.preventDefault(); searchInput.focus(); searchInput.select(); }
    else if ((e.key === 'i' || e.key === 'I') && currentVideo) { isMiniPip ? exitMiniPip() : enterMiniPip(); }
    else if ((e.key === 't' || e.key === 'T') && currentVideo && !isMiniPip) { watchStage.classList.toggle('theater'); }
    else if (e.shiftKey && (e.key === 'N' || e.key === 'n') && currentVideo) { playNextVideo(); }
    else if (e.shiftKey && (e.key === 'P' || e.key === 'p') && currentVideo) { playPrevVideo(); }
  }, true);

  // PWA
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    if (btnInstallPwa) btnInstallPwa.style.display = 'flex';
  });
  if (btnInstallPwa) {
    btnInstallPwa.addEventListener('click', async () => {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      await deferredPrompt.userChoice;
      deferredPrompt = null;
      btnInstallPwa.style.display = 'none';
    });
  }

  // Khởi tạo
  syncAccountBadge();
  const params = new URLSearchParams(window.location.search);
  const rawInitV = params.get('v') || '';
  const initV = extractBiliId(rawInitV) || extractVideoId(rawInitV);
  const initList = extractPlaylistId(params.get('list') || '');
  const initCh = (params.get('c') || '').trim();
  const initQ = params.get('q') || '';
  if (initList && !initV) {
    importYoutubePlaylist(initList, '');
  } else if (initV) {
    openVideo(initV, { keepQueue: false });
  } else if (initCh) {
    openChannel(initCh, '', 'all');
  } else if (initQ) {
    searchInput.value = initQ;
    runSearch(initQ);
  } else {
    loadTrending('all');
  }
})();

// Mật độ hiển thị chỉ áp dụng cho lưới video.
(() => {
  const button = document.getElementById('compactFeed');
  const grid = document.getElementById('videoGrid');
  if (!button || !grid) return;
  function apply(compact) {
    grid.classList.toggle('compact-feed', compact);
    button.setAttribute('aria-pressed', String(compact));
    button.textContent = compact ? '▣ Phóng to' : '▦ Gọn hơn';
  }
  try { apply(localStorage.getItem('biipod.compact') === '1'); } catch {}
  button.onclick = () => {
    const compact = !grid.classList.contains('compact-feed');
    apply(compact);
    try { localStorage.setItem('biipod.compact', compact ? '1' : '0'); } catch {}
  };
})();
