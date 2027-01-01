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
  const chMore = $('chMore');
  function expandChannel(expanded) {
    chDesc.classList.toggle('expanded', expanded);
    chMore.setAttribute('aria-expanded', String(expanded));
    chMore.textContent = expanded ? 'Thu gọn' : 'Xem thêm';
  }
  function measureDescription() {
    chMore.hidden = !chDesc.classList.contains('expanded') && chDesc.scrollHeight <= chDesc.clientHeight + 1;
  }
  chMore.onclick = () => {
    expandChannel(!chDesc.classList.contains('expanded'));
    measureDescription();
  };
  if (window.ResizeObserver) new ResizeObserver(measureDescription).observe(chDesc);
  function describeChannel(text) {
    chDesc.textContent = text;
    expandChannel(false);
    measureDescription();
  }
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
  // Bộ nhớ riêng của tab. Không lưu kết quả có cookie hoặc truy vấn lỗi.
  const feedCache = new Map();
  async function fetchFeed(url, signal, headers, key, refresh = false) {
    const cacheKey = key && !headers['X-Bili-Cookie'] ? JSON.stringify([libKey(), key]) : null;
    const hit = cacheKey && feedCache.get(cacheKey);
    if (hit && !refresh && hit.expires > Date.now()) return hit.data;
    // Dùng bản cũ trong lúc làm mới cho lần mở tiếp theo, không đảo danh sách đang xem.
    if (hit && !refresh && hit.expires + 120000 > Date.now()) {
      if (!hit.pending) {
        hit.pending = fetchFeed(url, signal, headers, key, true)
          .catch(() => {}).finally(() => { hit.pending = null; });
      }
      return hit.data;
    }
    const response = await fetch(url, {signal, headers});
    if (!response.ok) throw new Error(String(response.status));
    const data = await response.json();
    if (cacheKey && !signal.aborted && data?.ok && Array.isArray(data.items) && data.items.length) {
      feedCache.delete(cacheKey);
      if (feedCache.size >= 20) feedCache.delete(feedCache.keys().next().value);
      feedCache.set(cacheKey, {data, expires:Date.now() + 60000});
    }
    return data;
  }

  if (navigator.connection?.saveData || navigator.deviceMemory <= 2 || navigator.hardwareConcurrency <= 2) {
    document.documentElement.classList.add('lite');
  }

  let feedRequest;
  let feedView;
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
        hiddenFeed: (lib.hiddenFeed || []).slice(0, 500),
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

  const onlineHints = $('onlineHints');
  try { onlineHints.checked = localStorage.getItem('bii.onlineHints') !== 'off'; } catch {}
  onlineHints.onchange = () => {
    closeHints();
    try { localStorage.setItem('bii.onlineHints', onlineHints.checked ? 'on' : 'off'); } catch {}
  };
  const fold = text => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd');
  const topics = ['Nhạc trẻ', 'Nhạc vàng', 'Nhạc remix', 'Phim hoạt hình', 'Sơn Tùng M-TP', 'Bóng đá', 'Tin tức', 'Nhạc không lời'];
  let hintTimer, hintRequest, selectedHint = -1;
  function closeHints() {
    clearTimeout(hintTimer);
    hintRequest?.abort();
    searchDrop.classList.remove('open');
    selectedHint = -1;
  }
  function showSearchDropdown() {
    closeHints();
    const input = searchInput.value.trim();
    const q = fold(input);
    const history = loadLib().searches;
    const local = [...history, ...topics].filter(t => fold(t).includes(q));
    function draw(extra) {
      const terms = [...new Set([...local.slice(0, 3), ...extra, ...local])].slice(0, 8);
      searchDrop.replaceChildren();
      selectedHint = -1;
      for (const term of terms) {
        const row = document.createElement('div');
        row.className = 'sdrop-row';
        const recent = history.includes(term);
        const pick = document.createElement('button');
        pick.type = 'button';
        pick.className = 'hint-pick';
        pick.textContent = (recent ? '↺  ' : '↗  ') + term;
        pick.onclick = () => {
          closeHints();
          restoreSearchSource();
          searchInput.value = term;
          runSearch(term);
        };
        row.append(pick);
        if (recent) {
          const del = document.createElement('button');
          del.className = 'sdrop-del';
          del.setAttribute('aria-label', 'Xóa ' + term);
          del.textContent = '×';
          del.onclick = () => {
            const lib = loadLib();
            lib.searches = lib.searches.filter(t => t !== term);
            saveLib(lib);
            showSearchDropdown();
          };
          row.append(del);
        }
        searchDrop.append(row);
      }
      searchDrop.classList.toggle('open', !!terms.length);
    }
    draw([]);
    if (!onlineHints.checked || q.length < 2 || q.length > 96 || /https?:|www\.|@|youtu\.be|youtube\.com|bilibili\./i.test(q) ||
        searchProvider.value === 'bilibili') return;
    const controller = hintRequest = new AbortController();
    hintTimer = setTimeout(async () => {
      try {
        const res = await fetch('/api/suggest?q=' + encodeURIComponent(input), {signal:controller.signal});
        const terms = await res.json();
        if (!controller.signal.aborted && document.activeElement === searchInput && selectedHint < 0 &&
            input === searchInput.value.trim() && Array.isArray(terms) && terms.length) draw(terms);
      } catch { /* Local suggestions stay available offline. */ }
    }, 220);
  }
  searchInput.addEventListener('keydown', e => {
    if (e.isComposing || !searchDrop.classList.contains('open')) return;
    const rows = searchDrop.children;
    if (e.key === 'Enter' && selectedHint >= 0) {
      e.preventDefault();
      rows[selectedHint].firstChild.click();
    } else if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      selectedHint = selectedHint < 0 ? (step > 0 ? 0 : rows.length - 1) : (selectedHint + step + rows.length) % rows.length;
      Array.from(rows).forEach((row, i) => row.classList.toggle('selected', i === selectedHint));
      rows[selectedHint].scrollIntoView?.({block:'nearest'});
    }
  });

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

  function showGridLoading() {
    videoGrid.innerHTML = '<div class="loading-card" aria-hidden="true"></div>'.repeat(8);
  }

  function renderGrid(items, emptyText, opts) {
    const append = Boolean(opts && opts.append);
    // Khi nguồn thứ hai trả về, thứ tự tương đối của nguồn đầu vẫn giữ nguyên.
    const cards = opts?.searchCards;
    const batch = document.createDocumentFragment();
    function place(card, item, index) {
      if (!cards) return batch.appendChild(card);
      cards.add(item);
      videoGrid.insertBefore(card, videoGrid.children[index] || null);
    }
    if (!append && !cards?.size) {
      videoGrid.innerHTML = '';
    } else if (append) {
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
      if (cards?.has(v)) continue;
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
        place(card, v, i);
        continue;
      }

      const card = document.createElement('article');
      card.className = v.isShort ? 'vcard short-card' : 'vcard';
      card.style.setProperty('--delay', Math.min(i, 5) * 16 + 'ms');
      const isBili = v.source === 'bilibili' || isBiliId(v.id);
      const thumbSrc = v.thumb || (isBili ? 'icon.svg' : `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`);
      card.innerHTML = `
        <div class="thumb-wrap">
          <img fetchpriority="${i < 2 && !append ? 'high' : 'auto'}" loading="${i < 4 && !append ? 'eager' : 'lazy'}" decoding="async" referrerpolicy="no-referrer" src="${escapeHtml(thumbSrc)}" alt="" />
          ${v.isShort ? '<span class="dur-badge">▶ Shorts</span>' : ''}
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
      const image = card.querySelector('.thumb-wrap img');
      image.addEventListener('error', () => {
        image.src = 'icon.svg';
        image.classList.add('missing-thumb');
      }, {once:true});
      if (opts?.discover) {
        const menu = document.createElement('details');
        menu.className = 'feed-menu';
        menu.innerHTML = '<summary aria-label="Tùy chọn đề xuất">•••</summary>';
        menu.onclick = e => e.stopPropagation();
        for (const [label, token] of [['Không quan tâm', 'v:' + v.id], ['Ẩn kênh này', v.channelId && 'c:' + v.channelId]]) {
          if (!token) continue;
          const button = document.createElement('button');
          button.textContent = label;
          button.onclick = () => {
            const lib = loadLib();
            lib.hiddenFeed = [token, ...(lib.hiddenFeed || [])].slice(0, 500);
            saveLib(lib);
            for (const el of videoGrid.querySelectorAll('.vcard')) {
              if (el.dataset.video === token || el.dataset.channel === token) el.remove();
            }
            $('restoreFeedItems').hidden = false;
            showToast('Đã ẩn khỏi đề xuất');
          };
          menu.append(button);
        }
        card.dataset.video = 'v:' + v.id;
        card.dataset.channel = 'c:' + v.channelId;
        card.append(menu);
      }
      const authEl = card.querySelector('.js-author');
      if (authEl && (v.channelId || v.author)) {
        authEl.addEventListener('click', (ev) => {
          ev.stopPropagation();
          if (isBili) {
            selectAuthorSource();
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
      if (!v.isPlaylist) prepareOnIntent(card, v.id);
      card._bpVideo = v;
      card.addEventListener('click', () => {
        if (v.isPlaylist) {
          importYoutubePlaylist(v.id, v.title);
          return;
        }
        if (v.isShort && !isBili && !(opts && opts.playQueueName)) {
          openShortsViewer(v);
          return;
        }
        if (opts && opts.playQueueName) {
          startQueue(opts.playQueueName, items, i);
        } else {
          openVideo(v, { keepQueue: false });
        }
      });
      place(card, v, i);
    }
    videoGrid.append(batch);
  }

  function renderPlaylistsOverview() {
    cancelFeed();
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

    for (const [i, pl] of lib.playlists.entries()) {
      const thumb = pl.items[0] ? (pl.items[0].thumb || `https://i.ytimg.com/vi/${pl.items[0].id}/hqdefault.jpg`) : 'icon.svg';
      const card = document.createElement('article');
      card.className = 'vcard';
      card.style.setProperty('--delay', Math.min(i, 5) * 16 + 'ms');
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
    cancelFeed();
    feedView = { playlist:plId };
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

    feedView = { channelId, nameHint, tab };
    currentChannel = { id: channelId || '', name: nameHint || 'Đang tải kênh…', handle: '', subscribers: '', avatar: '', tab };
    if (channelBanner) channelBanner.classList.add('open');
    if (chName) chName.textContent = currentChannel.name;
    if (chMeta) chMeta.textContent = 'Đang tải thông tin kênh…';
    describeChannel('');
    if (chAvatar) chAvatar.src = 'icon.svg';
    syncChannelBannerSubBtn();

    document.querySelectorAll('#chTabs .chip').forEach((c) => {
      c.classList.toggle('active', c.getAttribute('data-chtab') === tab);
    });

    feedHeading.textContent = `📺 Kênh: ${currentChannel.name}`;
    feedHint.textContent = 'Chỉ hiển thị nội dung chính thức từ kênh này';
    videoGrid.innerHTML = '<div class="state-box" style="grid-column:1/-1;">Đang tải video của kênh…</div>';

    const request = feedRequest = new AbortController();
    try {
      const qs = new URLSearchParams({ tab });
      if (channelId) qs.set('id', channelId);
      else if (nameHint) qs.set('q', nameHint);

      const r = await fetch(`/api/channel?${qs.toString()}`, {signal:request.signal});
      const d = await r.json();
      if (request.signal.aborted) return;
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
      describeChannel(ch.description || '');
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
        shorts: 'Kênh này chưa có Shorts công khai.',
        live: 'Kênh này chưa có buổi phát trực tiếp nào.',
        playlists: 'Kênh này chưa có danh sách phát công khai nào.'
      };
      renderGrid(d.items || [], emptyLabels[tab] || emptyLabels.all);
    } catch (_) {
      if (!request.signal.aborted) renderGrid([], 'Lỗi kết nối khi tải trang kênh.');
    }
  }

  async function renderSubscriptionsView(selectedChannelId = '') {
    cancelFeed();
    const profile = libKey();
    const request = feedRequest = new AbortController();
    const { signal } = request;
    const stale = () => signal.aborted || profile !== libKey();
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
          ? `<img loading="lazy" decoding="async" src="${escapeHtml(ch.avatar)}" alt="" />`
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
          const r = await fetch(`/api/channel?${qs.toString()}`, {signal});
          const d = await r.json();
          if (stale()) return;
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
          if (!stale()) renderGrid([], 'Không tải được video của kênh.');
        }
        return;
      }
    }

    videoGrid.textContent = 'Đang tổng hợp video mới nhất từ các kênh bạn đăng ký…';
    const more = document.createElement('button');
    more.className = 'btn sm ghost';
    feedActions.appendChild(more);
    const seen = new Set();
    let offset = 0;
    async function loadBatch() {
      if (stale() || more.disabled) return;
      more.disabled = true;
      more.textContent = 'Đang tải…';
      const batch = lib.subs.slice(offset, offset + 8);
      try {
        const resolved = new Map();
        for (let i = 0; i < batch.length; i += 4) {
          const missing = batch.slice(i, i + 4).filter(ch => !ch.channelId && ch.name);
          if (!missing.length) continue;
          await Promise.all(missing.map(async ch => {
            try {
              const r = await fetch(`/api/channel?q=${encodeURIComponent(ch.name)}&tab=all`, {signal});
              const d = await r.json();
              if (d.ok && d.channel?.id) resolved.set(ch.name, d.channel);
            } catch { /* Vẫn tải các kênh đã biết mã. */ }
          }));
          if (stale()) return;
        }
        if (resolved.size) {
          const latest = loadLib();
          for (const ch of latest.subs) {
            const match = resolved.get(ch.name);
            if (match && !ch.channelId) {
              ch.channelId = match.id;
              if (match.avatar) ch.avatar = match.avatar;
            }
          }
          saveLib(latest);
        }
        const ids = batch.map(ch => ch.channelId || resolved.get(ch.name)?.id).filter(Boolean);
        let items = [];
        if (ids.length) {
          const r = await fetch(`/api/channel?ids=${encodeURIComponent(ids.join(','))}`, {signal});
          const d = await r.json();
          if (stale()) return;
          if (!r.ok || !d.ok || !Array.isArray(d.items)) throw new Error('channel');
          items = d.items;
        }
        const append = seen.size > 0;
        const fresh = items.filter(v => {
          if (!v.id || seen.has(v.id)) return false;
          seen.add(v.id);
          return true;
        });
        renderGrid(fresh, 'Chưa tìm thấy video từ các kênh đã tải.', {append});
        offset += batch.length;
        if (offset >= lib.subs.length) more.remove();
        else more.textContent = `Tải thêm kênh (${offset}/${lib.subs.length})`;
      } catch {
        if (stale()) return;
        if (!seen.size) renderGrid([], 'Không tải được danh sách kênh.');
        more.textContent = 'Thử tải lại nhóm kênh';
      } finally {
        more.disabled = false;
      }
    }
    more.onclick = loadBatch;
    await loadBatch();
  }

  /* ==================== TRÌNH PHÁT · MINIPLAYER PiP · QUEUE · AUTOPLAY ==================== */
  function startQueue(name, items, startIndex) {
    queue.name = name;
    queue.items = items.slice();
    queue.index = Math.max(0, Math.min(startIndex || 0, items.length - 1));
    openVideo(queue.items[queue.index], { keepQueue: true });
    renderQueueBox();
  }

  let renderedQueue, playingIndex;
  function markPlaying() {
    const previous = queueList.children[playingIndex];
    previous?.classList.remove('playing');
    previous?.removeAttribute('aria-current');
    playingIndex = queue.index;
    const current = queueList.children[playingIndex];
    if (!current) return;
    current.classList.add('playing');
    const next = queueList.children[playingIndex + 1];
    if (next && !queue.shuffle && !document.documentElement.classList.contains('lite')) {
      const thumb = next.querySelector('img');
      if (thumb) thumb.loading = 'eager';
    }
    current.setAttribute('aria-current', 'true');
    if (queueList.contains(document.activeElement) && document.activeElement !== current) return;
    const bounds = queueList.getBoundingClientRect();
    const row = current.getBoundingClientRect();
    if (row.top < bounds.top) queueList.scrollTop += row.top - bounds.top;
    else if (row.bottom > bounds.bottom) queueList.scrollTop += row.bottom - bounds.bottom;
  }

  function renderQueueBox() {
    if (!queue.items.length || queue.index < 0) {
      renderedQueue = null;
      queueList.replaceChildren();
      queuePanel.style.display = 'none';
      return;
    }
    queuePanel.style.display = 'block';
    queueTitle.textContent = `📑 ${queue.name || 'Hàng đợi'}`;
    queuePos.textContent = `${queue.index + 1} / ${queue.items.length}`;
    $('qShuffle').classList.toggle('on', queue.shuffle);
    $('qLoop').classList.toggle('on', queue.loop);

    if (renderedQueue === queue.items) {
      if (playingIndex !== queue.index) markPlaying();
      return;
    }
    renderedQueue = queue.items;
    playingIndex = queue.index;
    queueList.replaceChildren();
    queue.items.forEach((v, idx) => {
      const el = document.createElement('button');
      el.type = 'button';
      prepareOnIntent(el, v.id);
      el.className = 'rel-item' + (idx === queue.index ? ' playing' : '');
      el.innerHTML = `
        <div class="rel-thumb">
          <img loading="lazy" referrerpolicy="no-referrer" src="${escapeHtml(v.thumb || (isBiliId(v.id) ? 'icon.svg' : `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`))}" alt="" />
          ${v.duration ? `<span class="dur-badge">${escapeHtml(v.duration)}</span>` : ''}
        </div>
        <div>
          <div class="rel-title">${idx + 1}. ${escapeHtml(v.title)}</div>
          <div class="rel-meta"><span class="rel-author">${escapeHtml(v.author || '')}</span></div>
        </div>
      `;
      el.addEventListener('click', () => {
        queue.index = idx;
        openVideo(v, { keepQueue: true });
        renderQueueBox();
      });
      queueList.appendChild(el);
    });
    markPlaying();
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
    syncErrorNext();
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
          <div class="rel-meta"><span class="rel-author">${escapeHtml(v.author || '')}</span>${v.views ? ' · ' + escapeHtml(v.views) : ''}</div>
        </div>
      `;
      prepareOnIntent(el, v.id);
      el.addEventListener('click', () => openVideo(v, { keepQueue: false }));
      relatedList.appendChild(el);
    }
  }

  function renderWatchChannel() {
    const v = currentVideo;
    const bili = isBiliId(v.id);
    const name = v.author || (bili ? 'Bilibili' : 'YouTube');
    const unknown = !v.channelId && (!v.author || name === (bili ? 'Bilibili' : 'YouTube'));
    watchAuthor.disabled = unknown;
    btnSubscribe.disabled = unknown;
    watchAuthor.title = unknown ? '' : (bili ? 'Tìm thêm trên Bilibili' : 'Xem trang kênh') + ' · ' + name;
    $('watchName').textContent = name;
    $('watchSubscribers').textContent = v.subscribers || '';
    watchMeta.textContent = [v.views, v.published].filter(Boolean).join(' · ');
    const avatar = $('watchAvatar');
    avatar.textContent = name.trim().split(/\s+/).slice(0, 2)
      .map(word => Array.from(word)[0]).join('').toUpperCase();
    if (v.channelAvatar) {
      const img = document.createElement('img');
      img.alt = '';
      img.onerror = () => img.remove();
      img.src = v.channelAvatar;
      avatar.appendChild(img);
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

  // Keep one watch entry per visit from the grid, including autoplay and retries.
  function recordWatchPage(video, fromFeed) {
    const url = new URL(location.href);
    const state = { page:'watch', id:video.id, isShort:Boolean(video.isShort),
      fromFeed:fromFeed || Boolean(history.state?.fromFeed) };
    if (fromFeed) {
      url.searchParams.delete('v');
      history.replaceState({ page:'feed', y:window.scrollY, view:feedView, filters:searchFilters }, '', url);
    }
    url.searchParams.set('v', video.id);
    if (fromFeed) history.pushState(state, '', url);
    else history.replaceState(state, '', url);
  }

  // Only rebuild after a document reload. Normally the exact grid is still mounted.
  async function restoreFeed(state) {
    const view = state.view || {};
    if (state.filters) searchFilters = state.filters;
    if (view.q) {
      searchProvider.value = view.prov;
      await runSearch(view.q, true);
    } else if (view.tab) await openChannel(view.channelId, view.nameHint, view.tab);
    else if (view.playlist) openPlaylistDetailView(view.playlist);
    else if (view.nav) showLibrary(view.nav);
    else await loadTrending(view.cat || 'all', {shorts:view.shorts});
  }

  window.addEventListener('popstate', async ({state}) => {
    if (shortsViewer?.isOpen() && state?.page !== 'shorts') {
      shortsViewer.close();
      const after = afterShortsClose;
      afterShortsClose = null;
      if (after) { after(); return; }
    } else if (state?.page === 'shorts' && !shortsViewer?.isOpen()) {
      openVideo({id:state.id, isShort:true}, {fromHistory:true});
      return;
    }
    if (state?.page === 'feed') {
      if (currentVideo && !isMiniPip) enterMiniPip(true);
      if (!feedView) await restoreFeed(state);
      if (history.state?.page === 'feed') window.scrollTo({top:state.y, behavior:'instant'});
    } else if (state?.page === 'watch') {
      if (currentVideo?.id === state.id) exitMiniPip(true);
      else openVideo({id:state.id, isShort:state.isShort}, {fromHistory:true});
    }
  });

  const musicMode = $('musicMode');
  musicMode.onclick = () => {
    const active = watchStage.classList.toggle('music-mode');
    musicMode.setAttribute('aria-pressed', String(active));
    musicMode.textContent = active ? 'Xem đầy đủ' : 'Nghe nhạc';
  };
  const timerSelect = $('sleepTimer');
  let sleepTimeout;
  timerSelect.onchange = () => {
    clearTimeout(sleepTimeout);
    const minutes = Number(timerSelect.value);
    if (minutes) sleepTimeout = setTimeout(() => {
      closeWatchStage();
      showToast('Đã dừng phát theo hẹn giờ.');
    }, minutes * 60000);
    showToast(minutes ? 'Dừng phát sau ' + minutes + ' phút' : 'Đã hủy hẹn giờ');
  };

  // Keep the video element mounted while moving the floating player.
  let drag;
  miniTitle.onpointerdown = e => {
    if (e.button !== 0 || !isMiniPip) return;
    const box = playerDock.getBoundingClientRect();
    drag = {x:e.clientX - box.left, y:e.clientY - box.top, w:box.width, h:box.height};
    miniTitle.setPointerCapture(e.pointerId);
  };
  miniTitle.onpointermove = e => {
    if (!drag) return;
    const x = Math.max(0, Math.min(innerWidth - drag.w, e.clientX - drag.x));
    const y = Math.max(0, Math.min(innerHeight - drag.h, e.clientY - drag.y));
    playerDock.style.setProperty('--mini-x', x + 'px');
    playerDock.style.setProperty('--mini-y', y + 'px');
  };
  miniTitle.onlostpointercapture = () => { drag = null; };
  function resetDock() {
    playerDock.style.removeProperty('width');
    playerDock.style.removeProperty('height');
    playerDock.style.removeProperty('--mini-x');
    playerDock.style.removeProperty('--mini-y');
  }
  window.addEventListener('resize', resetDock);
  miniTitle.ondblclick = resetDock;
  miniTitle.title = 'Kéo để di chuyển · Nhấp đúp để đặt lại';

  function enterMiniPip(fromHistory = false) {
    if (!currentVideo) return;
    // Nếu đang dùng <video> gốc (Server riêng) thì hỗ trợ luôn Native Browser PiP
    const nativeVid = playerFrame.querySelector('video');
    if (!fromHistory && nativeVid && document.pictureInPictureEnabled && !document.pictureInPictureElement) {
      nativeVid.requestPictureInPicture().catch(() => {});
    }
    isMiniPip = true;
    playerDock.classList.add('miniplayer');
    watchStage.classList.add('open', 'mini-mode');
    feedSection.style.display = 'block';
    miniTitle.textContent = currentVideo.title || 'BiiPod PiP';
    if (!fromHistory && history.state?.fromFeed) history.back();
  }

  function exitMiniPip(fromHistory = false) {
    if (isMiniPip && currentVideo && !fromHistory) recordWatchPage(currentVideo, true);
    isMiniPip = false;
    playerDock.classList.remove('miniplayer');
    playerDock.style.removeProperty('width');
    playerDock.style.removeProperty('height');
    watchStage.classList.remove('mini-mode');
    if (currentVideo) {
      watchStage.classList.add('open');
      feedSection.style.display = 'none';
      window.scrollTo({ top: 0, behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    }
  }

  function cleanupDirectSync() {
    clearTimeout(switchTimer);
    switchingTo = '';
    if (directSyncCleanup) {
      try { directSyncCleanup(); } catch (_) {}
      directSyncCleanup = null;
    }
    playerFrame.querySelectorAll('video, audio').forEach(media => {
      media.removeAttribute('src');
      if (media.networkState !== 0) media.load();
    });
  }

  // One anonymous lookup at a time. Never preload media bytes or account data.
  let prepared, intentTimer;
  const hasBiliStreamId = id => /^bili_(v_\d+|p_\d+_\d+)$/.test(id);
  const mainUrl = id => '/api/video?part=' + (hasBiliStreamId(id) ? 'play' : 'main') + '&id=' + encodeURIComponent(id);
  function prepareOnIntent(card, id) {
    if (!isBiliId(id)) return;
    function prepare() {
      clearTimeout(intentTimer);
      const net = navigator.connection;
      if (!card.isConnected || document.hidden || net?.saveData || /2g/.test(net?.effectiveType) ||
          localStorage.getItem(LS_SERVER) || getBiliFetchHeaders()['X-Bili-Cookie'] ||
          prepared?.id === id) return;
      prepared?.controller.abort();
      const controller = new AbortController();
      const entry = prepared = {id, controller};
      entry.timer = setTimeout(() => {
        if (prepared === entry) prepared = null;
        controller.abort();
      }, 12000);
      entry.result = fetch(mainUrl(id), {signal:controller.signal, priority:'low'})
        .then(r => r.ok ? r.json() : null).catch(() => null);
    }
    card.addEventListener('pointerenter', e => {
      clearTimeout(intentTimer);
      if (e.pointerType === 'mouse') intentTimer = setTimeout(prepare, 240);
    });
    card.addEventListener('pointerleave', () => clearTimeout(intentTimer));
    card.addEventListener('pointerdown', prepare);
  }

  function takePrepared(id) {
    clearTimeout(intentTimer);
    const entry = prepared;
    prepared = null;
    if (!entry) return;
    clearTimeout(entry.timer);
    if (entry.id === id && !getBiliFetchHeaders()['X-Bili-Cookie'] && !localStorage.getItem(LS_SERVER)) return entry;
    entry.controller.abort();
  }

  let videoRequest;
  let embedRestricted = false;

  function syncErrorNext() {
    const next = playerFrame.querySelector('.error-next');
    if (!next) return;
    next.hidden = queue.items.length
      ? queue.items.length < 2 || (!queue.loop && !queue.shuffle && queue.index >= queue.items.length - 1)
      : !currentRelated.length;
    next.onclick = playNextVideo;
  }

  function playbackError(message, restricted = false, blocked = false) {
    if (!currentVideo) return;
    cleanupDirectSync();
    embedRestricted = restricted;
    const original = $('openOriginal');
    const url = new URL(original.href);
    const seconds = Math.floor(Number($('ytPlayerIframe')?.dataset.seconds));
    if (blocked && seconds > 0) url.searchParams.set('t', seconds + 's');
    playerFrame.innerHTML = `<div class="playback-error" role="alert">
      <strong>${escapeHtml(message)}</strong>
      ${blocked ? '<small>Xem trong cửa sổ YouTube riêng để giữ trang BiiPod ở đây.</small>' : ''}
      <div><a class="btn primary" target="_blank" rel="noopener noreferrer" href="${escapeHtml(url.href)}">${original.textContent}</a>
      ${blocked ? '<button type="button" class="btn ghost popup-yt">Cửa sổ nhỏ ↗</button>' : ''}
      ${restricted ? '<button type="button" class="btn ghost error-next" hidden>Video tiếp theo →</button>' : '<button type="button" class="btn ghost retry">Thử lại</button>'}</div></div>`;
    const popup = playerFrame.querySelector('.popup-yt');
    if (popup) popup.onclick = () => {
      window.open(url.href, '_blank', 'popup,width=880,height=620,noopener,noreferrer');
    };
    const retry = playerFrame.querySelector('.retry');
    if (retry) retry.onclick = () => openVideo(currentVideo, { keepQueue:true, preservePip:true });
    syncErrorNext();
    updatePlayerModeUi(blocked ? 'Chỉ xem trên YouTube' : 'Không phát được video', false);
    btnSwitchSource.hidden = restricted;
    if (restricted) btnSwitchSource.style.display = 'none';
  }

  playerFrame.addEventListener('error', event => {
    if (!playerFrame.contains(event.target) || !event.target.matches('audio,video')) return;
    playbackError('Không tải được hình hoặc tiếng. Hãy thử lại để lấy liên kết mới.');
  }, true);

  function closeWatchStage() {
    clearTimeout(sleepTimeout);
    timerSelect.value = '0';
    resetDock();
    videoRequest?.abort();
    cleanupDirectSync();
    isMiniPip = false;
    currentVideo = null;
    currentStreams = null;
    playerDock.classList.remove('miniplayer');
    playerDock.style.removeProperty('width');
    playerDock.style.removeProperty('height');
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
    $('openOriginal').hidden = Boolean(playerFrame.querySelector('.playback-error'));
    if (selQuality) selQuality.style.display = showQualities ? 'inline-block' : 'none';
    if (btnSwitchSource) {
      const isBili = Boolean(currentVideo && isBiliId(currentVideo.id));
      btnSwitchSource.style.display = isBili ? 'none' : 'inline-flex';
      btnSwitchSource.textContent = currentPlayerMode !== 'embed'
        ? '▶ Đổi sang Trình nhúng'
        : 'Đổi nguồn phát';
    }
  }

  const embedOrigin = 'https://www.youtube-nocookie.com';
  let switchingTo = '', switchTimer;
  function mountEmbedPlayer(id, title, fresh = false) {
    const frame = $('ytPlayerIframe');
    clearTimeout(switchTimer);
    switchingTo = '';
    if (!fresh && frame?.dataset.ready === 'yes' && frame.dataset.video !== id) {
      frame.dataset.ready = 'no';
      frame.title = title || 'YouTube';
      delete frame.dataset.seconds;
      switchingTo = id;
      frame.contentWindow.postMessage(JSON.stringify({
        event:'command', func:'loadVideoById', args:[id]
      }), embedOrigin);
      // Some embedded browsers ignore JS commands. Fall back to a clean player.
      switchTimer = setTimeout(() => {
        if (switchingTo === id && currentVideo?.id === id && frame === $('ytPlayerIframe'))
          mountEmbedPlayer(id, title, true);
      }, 2200);
      updatePlayerModeUi('Nguồn phát: <strong>YouTube</strong>', false);
      return;
    }
    cleanupDirectSync();
    currentPlayerMode = 'embed';
    const originParam = encodeURIComponent(window.location.origin);
    playerFrame.innerHTML = `<iframe id="ytPlayerIframe"
      src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0&modestbranding=1&iv_load_policy=3&enablejsapi=1&origin=${originParam}"
      title="${escapeHtml(title)}"
      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
      referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>`;
    const ifr = $('ytPlayerIframe');
    if (ifr) {
      ifr.dataset.video = id;
      ifr.addEventListener('load', () => {
        const send = data => ifr.contentWindow?.postMessage(JSON.stringify(data), 'https://www.youtube-nocookie.com');
        send({event:'listening', id:1});
        send({event:'command', func:'addEventListener', args:['onError']});
      });
    }
    updatePlayerModeUi('Nguồn phát: <strong style="color:#fff;">YouTube</strong>', false);
  }

  function rememberPlayback(video, resume) {
    const key = libKey() + ':playback';
    const id = currentVideo?.id;
    function read() {
      try { return JSON.parse(localStorage.getItem(key)) || {}; } catch { return {}; }
    }
    const state = read();
    if (state.rate) video.playbackRate = state.rate;
    if (typeof state.volume === 'number') video.volume = state.volume;
    let last = 0;
    function save() {
      const data = read();
      data.volume = video.volume;
      data.rate = video.playbackRate;
      const positions = (data.positions || []).filter(p => p.id !== id);
      if (id && video.currentTime > 5 && video.duration - video.currentTime > 10)
        positions.unshift({id, time:video.currentTime});
      data.positions = positions.slice(0, 100);
      try { localStorage.setItem(key, JSON.stringify(data)); } catch {}
    }
    for (const type of ['volumechange','ratechange','pause','ended']) video.addEventListener(type, save);
    video.addEventListener('timeupdate', () => {
      if (Math.abs(video.currentTime - last) >= 5) { last = video.currentTime; save(); }
    });
    return resume || state.positions?.find(p => p.id === id)?.time || 0;
  }

  function mountDirectHtml5Player(streams, preferredHeight, resumeAtSec) {
    cleanupDirectSync();
    if (!streams || !streams.ok) return false;

    const videos = streams.videos || [];
    const muxed = [...(streams.muxed || [])];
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
      resumeAtSec = rememberPlayback(vEl, resumeAtSec);
      aEl.volume = vEl.volume;
      aEl.playbackRate = vEl.playbackRate;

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

      let waiting = true;
      vEl.addEventListener('pause', () => { aEl.pause(); });
      vEl.addEventListener('waiting', () => { waiting = true; aEl.pause(); });
      vEl.addEventListener('playing', () => { waiting = false; syncAudio(); aEl.play().catch(() => {}); });
      vEl.addEventListener('seeking', () => { waiting = true; aEl.pause(); syncAudio(); });
      vEl.addEventListener('seeked', syncAudio);
      vEl.addEventListener('ratechange', syncAudio);
      vEl.addEventListener('volumechange', syncAudio);
      vEl.addEventListener('ended', () => {
        aEl.pause();
        if (queue.items.length > 0 || (chkAutoplay && chkAutoplay.checked)) playNextVideo();
      });

      const driftIv = setInterval(() => {
        if (waiting || vEl.paused || vEl.seeking) return;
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

    if (!muxed.length && streams.source === 'bilibili' && videos.length && !audioUrl) {
      muxed.push(videos.find(v => v.height === preferredHeight) || videos[0]);
    }
    if (muxed.length) {
      currentPlayerMode = 'direct';
      playerFrame.innerHTML = `<video id="biiDirectVideo" controls autoplay playsinline src="${muxed[0].url}"></video>`;
      const vEl = $('biiDirectVideo');
      if (vEl) {
        resumeAtSec = rememberPlayback(vEl, resumeAtSec);
        if (resumeAtSec && resumeAtSec > 1) {
          vEl.addEventListener('loadedmetadata', () => { try { vEl.currentTime = resumeAtSec; } catch (_) {} }, { once: true });
        }
        vEl.addEventListener('ended', () => {
          if (queue.items.length > 0 || (chkAutoplay && chkAutoplay.checked)) playNextVideo();
        });
      }
      const note = streams.source === 'bilibili' && !audioUrl ? ' · Có thể thiếu âm thanh' : '';
      updatePlayerModeUi(`Nguồn phát: <strong style="color:#6ee7b7;">MP4 (${escapeHtml(muxed[0].quality)})${note}</strong>`, false);
      return true;
    }
    return false;
  }

  window.addEventListener('message', ev => {
    const iframe = $('ytPlayerIframe');
    if (!iframe || ev.source !== iframe.contentWindow ||
        !['https://www.youtube-nocookie.com', 'https://www.youtube.com'].includes(ev.origin)) return;
    let data;
    try { data = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data; } catch { return; }
    const delivered = data?.event === 'infoDelivery' || data?.event === 'initialDelivery';
    const reportedId = delivered && data.info?.videoData?.video_id;
    if (switchingTo) {
      if (reportedId !== switchingTo) return;
      clearTimeout(switchTimer);
      iframe.dataset.video = switchingTo;
      switchingTo = '';
    }
    if (reportedId && reportedId !== iframe.dataset.video) return;
    if (delivered && Number.isFinite(data.info?.currentTime)) iframe.dataset.seconds = data.info.currentTime;
    if (delivered && data.info?.playerState === 1) iframe.dataset.ready = 'yes';
    if (data?.event === 'infoDelivery' && data.info?.playerState === 0 &&
        (queue.items.length || chkAutoplay?.checked)) playNextVideo();
    if (data?.event !== 'onError') return;
    const code = Number(data.info);
    const reasons = {
      2: 'Mã video không hợp lệ.',
      5: 'Trình duyệt không phát được video này.',
      100: 'Video đã bị gỡ hoặc đặt ở chế độ riêng tư.',
      101: 'Chủ kênh không cho phép phát nhúng.',
      153: 'YouTube không xác minh được trang nhúng.'
    };
    playbackError(reasons[code === 150 ? 101 : code] || 'YouTube không phát được video này.', [100,101,150].includes(code), [101,150].includes(code));
  });

  function applyVideoDetails(video) {
    const isBili = isBiliId(currentVideo.id);
    const dv = Object.assign({}, video);
    if (!dv.title) delete dv.title;
    if (!dv.author || (currentVideo.author && dv.author === (isBili ? 'Bilibili' : 'YouTube'))) delete dv.author;
    for (const key of ['channelId', 'channelAvatar', 'subscribers', 'views', 'published']) {
      if (!dv[key]) delete dv[key];
    }
    if (!dv.thumb) delete dv.thumb;
    currentVideo = Object.assign(currentVideo, dv);
    watchTitle.textContent = currentVideo.title;
    miniTitle.textContent = currentVideo.title;
    renderWatchChannel();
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
  }

  async function openVideo(videoObj, opts) {
    cancelFeed();
    const id = typeof videoObj === 'string' ? videoObj : videoObj.id;
    if (!id) return;

    const keepMini = Boolean(isMiniPip && opts?.preservePip);
    if (!keepMini && !opts?.fromHistory) {
      recordWatchPage(typeof videoObj === 'string' ? {id} : videoObj, Boolean(feedView) && (!currentVideo || isMiniPip));
    }
    const warm = takePrepared(id);
    videoRequest?.abort();
    const request = videoRequest = new AbortController();
    currentRelated = [];
    embedRestricted = false;
    btnSwitchSource.hidden = false;
    btnSwitchSource.disabled = false;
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

    playerDock.classList.toggle('short-player', Boolean(currentVideo.isShort));
    $('openOriginal').hidden = false;
    $('openOriginal').href = getVideoShareUrl({id});
    $('openOriginal').textContent = isBili ? 'Mở Bilibili ↗' : 'Mở YouTube ↗';
    if (!keepMini) {
      isMiniPip = false;
      playerDock.classList.remove('miniplayer');
    playerDock.style.removeProperty('width');
    playerDock.style.removeProperty('height');
      feedSection.style.display = 'none';
      watchStage.classList.add('open');
      watchStage.classList.remove('mini-mode');
      window.scrollTo({ top: 0, behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    } else {
      watchStage.classList.add('open', 'mini-mode');
    }

    const customSrv = (localStorage.getItem(LS_SERVER) || '').trim().replace(/\/+$/, '');
    if (customSrv) {
      currentPlayerMode = 'server';
      playerFrame.innerHTML = `<video controls autoplay playsinline src="${escapeHtml(customSrv)}/api/stream/${encodeURIComponent(id)}"></video>`;
      const vEl = playerFrame.querySelector('video');
      if (vEl) {
        vEl.addEventListener('ended', () => {
          if (queue.items.length > 0 || (chkAutoplay && chkAutoplay.checked)) playNextVideo();
        });
      }
      updatePlayerModeUi('Nguồn phát: <strong style="color:#67e8f9;">Server riêng</strong>', false);
    } else if (isBili) {
      currentPlayerMode = 'direct';
      playerFrame.innerHTML = '<div class="playback-loading" role="status">Đang mở Bilibili…</div>';
      updatePlayerModeUi('Nguồn phát: <strong style="color:#38bdf8;">📺 Đang tải luồng Bilibili…</strong>', false);
    } else {
      mountEmbedPlayer(id, currentVideo.title);
    }

    watchTitle.textContent = currentVideo.title || 'Đang tải…';
    miniTitle.textContent = currentVideo.title || 'Đang phát…';
    renderWatchChannel();
    watchDescBox.style.display = 'none';
    document.title = `${currentVideo.title || 'Xem video'} — BiiPod`;

    const lib = loadLib();
    lib.history = [currentVideo, ...lib.history.filter((x) => x.id !== currentVideo.id)].slice(0, 100);
    saveLib(lib);
    syncWatchButtons();

    relatedList.innerHTML = '<div class="state-box" style="padding:18px;">Đang tải video liên quan…</div>';
    const metadata = new AbortController();
    request.signal.addEventListener('abort', () => metadata.abort(), { once:true });
    const deadline = setTimeout(() => metadata.abort(), 18000);
    try {
      if (warm) metadata.signal.addEventListener('abort', () => warm.controller.abort(), {once:true});
      let data = warm ? await warm.result : null;
      if (metadata.signal.aborted) throw metadata.signal.reason;
      if (!data?.streams?.ok) {
        const response = await fetch(mainUrl(id), {
          signal: metadata.signal, headers: isBili ? getBiliFetchHeaders() : {}
        });
        data = await response.json();
        if (!response.ok) data.ok = false;
      }
      clearTimeout(deadline);
      if (request.signal.aborted || !currentVideo || currentVideo.id !== id) return;
      if (data?.ok && (!isBili || data.video)) {
        if (data.streams) currentStreams = data.streams;
        if (data.video) {
          applyVideoDetails(data.video);
          if (!customSrv && isBili && !mountDirectHtml5Player(currentStreams, 720, 0)) {
            playbackError(currentStreams?.error || 'Bilibili không trả về luồng khả dụng.');
            const login = document.createElement('button');
            login.className = 'btn ghost';
            login.textContent = 'Đăng nhập Bilibili';
            login.onclick = () => openAccountModalTab('bilibili');
            playerFrame.querySelector('.playback-error div').appendChild(login);
          }
        }
        if (hasBiliStreamId(id) && (customSrv || currentStreams?.ok)) {
          // Start playback before looking up the description or episode list.
          const details = fetch('/api/video?part=details&id=' + encodeURIComponent(id), {
            signal: request.signal, headers: getBiliFetchHeaders(), priority:'low'
          }).then(r => r.ok ? r.json() : null).catch(() => null);
          const update = result => {
            if (request.signal.aborted || !result?.ok) return;
            if (result.video) applyVideoDetails(result.video);
            if (result.related?.length) data.related = result.related;
          };
          if (id.startsWith('bili_p_')) {
            update(await details);
            if (request.signal.aborted) return;
          } else details.then(update);
        }
        renderRelated(data.related || []);
        if (isBili && !data.related?.length && (customSrv || currentStreams?.ok)) {
          const more = await fetch(`/api/trending?cat=bilibili&exclude=${encodeURIComponent(id)}`, {
            signal: request.signal, headers: getBiliFetchHeaders()
          }).then(r => r.json()).catch(() => null);
          if (!request.signal.aborted && more?.ok) renderRelated(more.items);
        }
      } else {
        if (isBili && !customSrv) playbackError(data?.error || 'Không lấy được video Bilibili.');
        relatedList.textContent = 'Không tải được video liên quan.';
      }
    } catch {
      if (request.signal.aborted || request !== videoRequest || !currentVideo) return;
      if (isBili && !customSrv) playbackError('Không kết nối được Bilibili.');
      relatedList.textContent = 'Không tải được video liên quan.';
    } finally {
      clearTimeout(deadline);
    }
  }

  function countActiveFilters() {
    return Object.values(searchFilters).filter(Boolean).length;
  }

  function syncFilterUi() {
    const shorts = searchFilters.type === 'shorts';
    document.querySelector('[data-qfilter="type:shorts"]').style.display = isSearchMode ? '' : 'none';
    if (shorts) searchFilters.duration = '';
    document.querySelectorAll('[data-fgroup="duration"], [data-qfilter^="duration:"]').forEach(btn => {
      btn.disabled = shorts;
    });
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

  $('restoreFeedItems').onclick = () => {
    const lib = loadLib();
    lib.hiddenFeed = [];
    saveLib(lib);
    $('skins').close();
    if (feedView?.cat) loadTrending(currentCat);
    showToast('Đã khôi phục đề xuất');
  };
  $('skins').addEventListener('toggle', () => {
    $('restoreFeedItems').hidden = !loadLib().hiddenFeed?.length;
  });

  async function loadTrending(cat, opts = {}) {
    cancelFeed();
    const append = Boolean(opts && opts.append);
    const excludeCurrent = Boolean((opts && opts.forceFresh) || append);
    currentCat = cat || 'all';
    const shorts = Boolean(opts.shorts);
    feedView = { cat:currentCat, shorts };
    const filters = shorts ? { type:'shorts' } : searchFilters;
    isSearchMode = false;

    if (!append) {
      hideChannelAndSubsUi();
      if (watchStage.classList.contains('open') && !isMiniPip) enterMiniPip();
      currentNav = shorts ? 'shorts' : 'home';
      document.querySelectorAll('.side-btn[data-nav]').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.nav === currentNav);
      });
      catChips.style.display = shorts ? 'none' : 'flex';
      feedActions.innerHTML = '';
      if (filterBar) filterBar.classList.toggle('open', !shorts && currentCat !== 'bilibili');
      if (filterPanel && (shorts || currentCat === 'bilibili')) filterPanel.classList.remove('open');
      syncFilterUi();

      const btnRefresh = document.createElement('button');
      btnRefresh.type = 'button';
      btnRefresh.className = 'btn sm ghost';
      btnRefresh.textContent = '🔄 Đổi đề xuất';
      btnRefresh.title = 'Tải loạt video đề xuất hoàn toàn mới';
      btnRefresh.addEventListener('click', () => loadTrending(currentCat, { shorts, forceFresh: true }));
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
      feedHeading.textContent = shorts ? 'Shorts' : labels[currentCat] || 'Khám phá';
      feedHint.textContent = shorts ? 'Video ngắn từ YouTube' : activeCnt > 0
        ? `Đang áp dụng ${activeCnt} bộ lọc · Phím tắt: / tìm kiếm · I thu nhỏ PiP`
        : 'Đang làm mới đề xuất phù hợp với gu xem của bạn…';
      showGridLoading();
    }

    const request = new AbortController();
    feedRequest = request;
    try {
      const lib = loadLib();
      const nonce = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const qs = new URLSearchParams({ cat: currentCat, nonce });
      if (filters.upload) qs.set('upload', filters.upload);
      if (filters.type) qs.set('type', filters.type);
      if (filters.duration) qs.set('duration', filters.duration);
      if (filters.sort) qs.set('sort', filters.sort);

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

      // Không dùng nonce ngẫu nhiên làm khóa. Tải thêm luôn lấy dữ liệu mới.
      const key = append ? null : ['feed', currentCat, filters, histAndLiked.map(v => v?.id),
        (lib.subs || []).map(s => s?.channelId),
        recentSearches, (lib.history || []).slice(0, 12).map(v => v?.id)];
      const d = await fetchFeed(`/api/trending?${qs}`, request.signal,
        currentCat === 'bilibili' ? getBiliFetchHeaders() : {}, key, opts.forceFresh);
      if (request.signal.aborted) return;
      const items = (d && d.items) || [];

      if (!append) {
        shownTrendingIds = items.map((x) => x.id);
        const activeCnt = countActiveFilters();
        if (currentCat === 'bilibili') {
          feedHint.textContent = '📺 Nguồn Bilibili.tv tiếng Việt (vi_VN) · Phát trực tiếp không quảng cáo · Đồng bộ cùng BiiPod TV & Desktop';
        } else if (!shorts && activeCnt === 0) {
          feedHint.textContent = (d && d.personalized)
            ? '✨ Đề xuất cá nhân hóa theo video đã xem & kênh bạn đăng ký · Bấm “Đổi đề xuất” để làm mới bất cứ lúc nào'
            : 'Video mới cập nhật trong tuần · Bấm “🔄 Đổi đề xuất” để xem thêm nội dung khác';
        }
      } else {
        shownTrendingIds = [...shownTrendingIds, ...items.map((x) => x.id)].slice(-80);
      }

      const hidden = new Set(loadLib().hiddenFeed || []);
      const visible = items.filter(v => !hidden.has('v:' + v.id) && !hidden.has('c:' + v.channelId));
      renderGrid(visible, 'Không có video phù hợp. Thử đổi bộ lọc hoặc khôi phục đề xuất đã ẩn.', { append, discover:true });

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
          loadTrending(currentCat, { shorts, append: true });
        });
        moreRow.appendChild(btnMore);
        videoGrid.appendChild(moreRow);
      }
    } catch (_) {
      if (request.signal.aborted) return;
      if (!append) {
        const bili = currentCat === 'bilibili';
        const source = bili ? 'Bilibili' : 'YouTube';
        const subject = shorts ? 'Shorts' : !bili && filters.type === 'live' ? 'danh sách trực tiếp' : 'đề xuất';
        feedHint.textContent = navigator.onLine === false
          ? 'Bạn đang ngoại tuyến. Hãy kiểm tra kết nối mạng.'
          : 'Bạn có thể thử lại hoặc chuyển nguồn.';
        renderGrid([], `Chưa tải được ${subject} từ ${source}.`);
        const box = videoGrid.querySelector('.state-box');
        const retry = document.createElement('button');
        retry.className = 'btn sm ghost';
        retry.textContent = 'Thử lại';
        retry.onclick = () => loadTrending(currentCat, { shorts, forceFresh: true });
        const change = document.createElement('button');
        change.className = 'btn sm primary';
        change.textContent = bili ? 'Xem YouTube' : 'Xem Bilibili';
        change.onclick = () => catChips.querySelector(bili ? '[data-cat="all"]' : '[data-cat="bilibili"]').click();
        box.append(document.createElement('br'), retry, ' ', change);
      } else {
        const retry = videoGrid.querySelector('.load-more-row button');
        if (retry) {
          retry.disabled = false;
          retry.textContent = 'Thử tải lại';
        }
        showToast('Không tải thêm được đề xuất lúc này.');
      }
    }
  }

  let previousSource = null;
  function selectAuthorSource() {
    if (!searchProvider) return;
    previousSource ??= searchProvider.value;
    searchProvider.value = 'bilibili';
  }

  function restoreSearchSource() {
    if (previousSource === null) return;
    searchProvider.value = previousSource;
    previousSource = null;
  }

  async function runSearch(query, keepFilters = false) {
    const q = (query || '').trim();
    if (!q) return goHomeSmooth();
    cancelFeed();
    closeHints();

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
    const directId = /^[a-zA-Z]{11}$/.test(q) ? '' : extractVideoId(q);
    if (directId) {
      openVideo(directId, { keepQueue: false });
      return;
    }

    const prov = searchProvider?.value || 'all';
    searchInput.value = q;
    if (!keepFilters && !preserveNextSearchFilter && q !== lastSearchQuery) {
      searchFilters = { upload: '', type: '', duration: '', sort: '' };
    }
    preserveNextSearchFilter = false;
    document.querySelectorAll('.side-btn[data-nav]').forEach(btn => btn.classList.remove('active'));
    feedView = { q, prov };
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

    const names = { youtube: 'YouTube', bilibili: 'Bilibili' };
    const filtered = prov !== 'bilibili' && countActiveFilters() > 0;
    const sources = prov === 'all' ? (filtered ? ['youtube'] : Object.keys(names)) : [prov];
    feedHeading.textContent = `Kết quả tìm kiếm “${q}”`;
    showGridLoading();
    const request = new AbortController();
    feedRequest = request;
    const results = new Map();
    const searchCards = new Set();
    let painted = 0;
    const failed = new Set();

    function updateResults() {
      const status = sources.map(source => {
        const count = results.get(source)?.length;
        const state = failed.has(source) ? 'lỗi kết nối' : count === undefined ? 'đang tìm…' : count;
        return `${names[source]}: ${state}`;
      });
      if (filtered) status.push('Bộ lọc chỉ áp dụng cho YouTube');
      feedHint.textContent = status.join(' · ');
      if (failed.has('youtube')) {
        const link = document.createElement('a');
        link.href = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(q);
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = 'Tìm trực tiếp trên YouTube ↗';
        feedHint.append(' · ', link);
      }
      const lists = sources.map(source => results.get(source) || []);
      const items = [];
      for (let i = 0; i < Math.max(...lists.map(list => list.length)); i++) {
        for (const list of lists) if (list[i]) items.push(list[i]);
      }
      if (painted && painted === items.length) return;
      if (items.length || results.size + failed.size === sources.length) {
        painted = items.length;
        renderGrid(items, failed.size
          ? 'Chưa lấy được đủ kết quả. Vui lòng thử lại.'
          : `Không tìm thấy kết quả cho “${escapeHtml(q)}”.`, {searchCards});
      }
    }

    updateResults();
    await Promise.all(sources.map(async source => {
      const qs = new URLSearchParams({ q, provider: source });
      if (source === 'youtube') {
        for (const [key, value] of Object.entries(searchFilters)) if (value) qs.set(key, value);
      }
      const controller = new AbortController();
      const stop = () => controller.abort();
      request.signal.addEventListener('abort', stop, { once: true });
      const timer = setTimeout(stop, 15000);
      try {
        const url = `/api/search?${qs}`;
        const data = await fetchFeed(url, controller.signal,
          source === 'bilibili' ? getBiliFetchHeaders() : {}, url);
        if (!data.ok || !Array.isArray(data.items)) throw new Error('Invalid search response');
        results.set(source, data.items);
      } catch {
        failed.add(source);
      } finally {
        clearTimeout(timer);
        request.signal.removeEventListener('abort', stop);
      }
      if (!request.signal.aborted) updateResults();
    }));
  }

  function showLibrary(nav) {
    cancelFeed();
    feedView = { nav };
    currentNav = nav;
    activePlaylistViewId = null;
    hideSearchFilters();
    hideChannelAndSubsUi();
    if (watchStage.classList.contains('open') && !isMiniPip) enterMiniPip();
    document.querySelectorAll('.side-btn[data-nav]').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-nav') === nav);
    });
    refreshSidebarCounts();

    if (nav === 'shorts') {
      searchInput.value = '';
      lastSearchQuery = '';
      searchFilters = { upload:'', type:'', duration:'', sort:'' };
      document.querySelectorAll('#catChips .chip').forEach(c => c.classList.toggle('active', c.dataset.cat === 'all'));
      loadTrending('all', { shorts:true });
      return;
    }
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
          const c = loadLib(); c.history = []; localStorage.removeItem(libKey() + ':playback'); saveLib(c); showLibrary('history'); showToast('Đã xóa lịch sử xem.');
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
    previousSource = null;
    preserveNextSearchFilter = false;
    closeHints();
    filterPanel?.classList.remove('open');
    if (searchProvider) searchProvider.value = 'all';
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
      closeHints();
      previousSource = null;
      if (searchProvider.value === 'all') searchFilters = { upload: '', type: '', duration: '', sort: '' };
      const q = (searchInput.value || '').trim();
      if (q) runSearch(q, false);
    });
  }

  searchForm.addEventListener('submit', (e) => { e.preventDefault(); runSearch(searchInput.value); });
  searchInput.addEventListener('focus', showSearchDropdown);
  searchInput.closest('.search-wrap').addEventListener('focusout', e => {
    if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) closeHints();
  });
  searchInput.addEventListener('input', restoreSearchSource);
  searchInput.addEventListener('input', showSearchDropdown);
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.search-wrap')) closeHints();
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

  btnBackFeed.addEventListener('click', () => enterMiniPip());
  btnMiniPip.addEventListener('click', () => (isMiniPip ? exitMiniPip() : enterMiniPip()));
  $('miniExpand').addEventListener('click', () => exitMiniPip());
  $('miniClose').addEventListener('click', closeWatchStage);
  $('miniPrev').addEventListener('click', playPrevVideo);
  $('miniNext').addEventListener('click', playNextVideo);
  btnTheater.addEventListener('click', () => watchStage.classList.toggle('theater'));

  if (btnSwitchSource) {
    btnSwitchSource.addEventListener('click', async () => {
      if (!currentVideo || embedRestricted || isBiliId(currentVideo.id)) return;
      if (currentPlayerMode !== 'embed') {
        mountEmbedPlayer(currentVideo.id, currentVideo.title);
        return;
      }
      const request = videoRequest;
      const controller = new AbortController();
      const stop = () => controller.abort();
      request.signal.addEventListener('abort', stop, { once:true });
      const timer = setTimeout(stop, 12000);
      btnSwitchSource.disabled = true;
      btnSwitchSource.textContent = 'Đang kiểm tra…';
      try {
        const r = await fetch(`/api/video?part=streams&id=${encodeURIComponent(currentVideo.id)}`, {signal:controller.signal});
        const { streams } = await r.json();
        if (request.signal.aborted || embedRestricted) return;
        if (streams?.playableInEmbed === false) {
          playbackError('Chủ kênh không cho phép phát nhúng.', true, true);
          return;
        }
        if (!streams?.ok || !mountDirectHtml5Player(streams, 720, 0)) {
          showToast('Không có nguồn thay thế. Bạn có thể mở trên YouTube.');
          return;
        }
        currentStreams = streams;
      } catch {
        if (!request.signal.aborted) showToast('Không tải được nguồn thay thế.');
      } finally {
        clearTimeout(timer);
        request.signal.removeEventListener('abort', stop);
        if (!request.signal.aborted) {
          btnSwitchSource.disabled = false;
          if (currentPlayerMode === 'embed') btnSwitchSource.textContent = 'Đổi nguồn phát';
        }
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
      selectAuthorSource();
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

  // ===== Trình xem Shorts dọc (web v21) =====
  // Một Shorts mỗi màn hình: lăn chuột, vuốt hoặc phím ↑/↓ để chuyển, bấm vào video để dừng/phát.
  // Lớp phủ trong suốt nằm trên iframe để bánh xe chuột không bị YouTube nuốt mất.
  let afterShortsClose = null;
  let shortsViewer;
  function createShortsViewer() {
    const root = document.createElement('div');
    root.id = 'shortsViewer';
    root.className = 'shorts-viewer';
    root.hidden = true;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'Trình xem Shorts');
    root.innerHTML = `
      <div class="sv-top">
        <button type="button" class="sv-icon-btn sv-close" aria-label="Quay lại danh sách" title="Quay lại (Esc)">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15.5 4.5 8 12l7.5 7.5" /></svg>
        </button>
        <span class="sv-brand"><svg width="15" height="17" viewBox="0 0 16 18" aria-hidden="true"><rect x="2" width="12" height="18" rx="4" fill="#ff365b"/><path d="M6 5.5v7l5-3.5z" fill="white"/></svg> Shorts</span>
        <span class="sv-count" aria-live="polite"></span>
      </div>
      <div class="sv-stage">
        <div class="sv-column">
          <div class="sv-card">
            <img class="sv-poster" alt="" referrerpolicy="no-referrer" />
            <div class="sv-frame"></div>
            <div class="sv-touch" aria-hidden="true"></div>
            <div class="sv-state" aria-hidden="true"></div>
            <div class="sv-error" role="alert" hidden>
              <strong>Shorts này không phát được trong BiiPod</strong>
              <span>Chủ kênh có thể đã tắt phát nhúng.</span>
              <div><a class="btn primary sv-err-open" target="_blank" rel="noopener noreferrer">Mở YouTube ↗</a>
              <button type="button" class="btn ghost sv-err-next">Shorts tiếp theo</button></div>
            </div>
            <div class="sv-topctl">
              <button type="button" class="sv-icon-btn sv-play" aria-label="Tạm dừng" title="Phát / Dừng (K)">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path class="i-pause" d="M8 5v14M16 5v14" /><path class="i-play" d="M8 5.5v13l10-6.5z" /></svg>
              </button>
              <button type="button" class="sv-icon-btn sv-mute" aria-label="Tắt tiếng" title="Bật / tắt tiếng (M)">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" /><path class="i-wave" d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" /><path class="i-x" d="m16 9.5 5 5m0-5-5 5" /></svg>
              </button>
            </div>
            <div class="sv-info">
              <button type="button" class="sv-channel">
                <img class="sv-avatar" alt="" referrerpolicy="no-referrer" />
                <span class="sv-author"></span>
              </button>
              <div class="sv-title"></div>
              <div class="sv-meta"></div>
            </div>
            <div class="sv-progress" aria-hidden="true"><i></i></div>
          </div>
          <div class="sv-actions">
            <button type="button" class="sv-act sv-like" aria-pressed="false"><span class="sv-act-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10v10H4V10zm0 0 4.5-7c1.6 0 2.5 1.2 2.1 2.8L13 9h5.6a2 2 0 0 1 2 2.4l-1.4 7A2 2 0 0 1 17.2 20H7" /></svg></span><span class="sv-act-lb">Thích</span></button>
            <button type="button" class="sv-act sv-later" aria-pressed="false"><span class="sv-act-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg></span><span class="sv-act-lb">Xem sau</span></button>
            <button type="button" class="sv-act sv-share"><span class="sv-act-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 5l7 6.5-7 6.5v-4c-5 0-8.5 1.5-11 5 1-5.5 4-10 11-10.5z" /></svg></span><span class="sv-act-lb">Chia sẻ</span></button>
            <button type="button" class="sv-act sv-full"><span class="sv-act-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5.5" width="17" height="13" rx="2.5" /><path d="M10 9.5v5l4.5-2.5z" /></svg></span><span class="sv-act-lb">Xem thường</span></button>
            <a class="sv-act sv-open" target="_blank" rel="noopener noreferrer"><span class="sv-act-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg></span><span class="sv-act-lb">YouTube</span></a>
          </div>
        </div>
        <div class="sv-nav">
          <button type="button" class="sv-icon-btn sv-prev" aria-label="Shorts trước" title="Shorts trước (↑)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 15 7-7 7 7" /></svg></button>
          <button type="button" class="sv-icon-btn sv-next" aria-label="Shorts tiếp theo" title="Shorts tiếp theo (↓)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 9 7 7 7-7" /></svg></button>
        </div>
      </div>
      <div class="sv-hint" aria-hidden="true">Lăn chuột, vuốt hoặc bấm ↑ ↓ để chuyển Shorts</div>`;
    document.body.appendChild(root);

    const q = (sel) => root.querySelector(sel);
    const card = q('.sv-card');
    const frame = q('.sv-frame');
    const poster = q('.sv-poster');
    const stateEl = q('.sv-state');
    const bar = q('.sv-progress i');
    const btnPrev = q('.sv-prev');
    const btnNext = q('.sv-next');
    const btnPlay = q('.sv-play');
    const btnMute = q('.sv-mute');
    const btnLikeS = q('.sv-like');
    const btnLaterS = q('.sv-later');
    const countEl = q('.sv-count');
    const hint = q('.sv-hint');

    let list = [];
    let index = -1;
    let open = false;
    let paused = false;
    let muted = false;
    let navLockUntil = 0;
    let wheelSum = 0;
    let wheelTimer = null;
    let loadingMore = false;
    let canLoadMore = null;
    let iframe = null;
    let stateTimer = null;
    let errorStreak = 0;
    let skipTimer = null;
    const errorBox = q('.sv-error');

    const current = () => list[index];

    function send(func, args = []) {
      iframe?.contentWindow?.postMessage(JSON.stringify({ event:'command', func, args }), embedOrigin);
    }

    function flashState(kind) {
      clearTimeout(stateTimer);
      stateEl.dataset.kind = kind;
      stateEl.classList.add('show');
      stateTimer = setTimeout(() => stateEl.classList.remove('show'), 650);
    }

    function syncControls() {
      root.classList.toggle('is-paused', paused);
      root.classList.toggle('is-muted', muted);
      btnPlay.setAttribute('aria-label', paused ? 'Phát' : 'Tạm dừng');
      btnMute.setAttribute('aria-label', muted ? 'Bật tiếng' : 'Tắt tiếng');
    }

    function syncLibButtons() {
      const v = current();
      if (!v) return;
      const lib = loadLib();
      const liked = lib.liked.some((x) => x.id === v.id);
      const later = lib.later.some((x) => x.id === v.id);
      btnLikeS.classList.toggle('on', liked);
      btnLikeS.setAttribute('aria-pressed', String(liked));
      btnLaterS.classList.toggle('on', later);
      btnLaterS.setAttribute('aria-pressed', String(later));
    }

    function mountFrame(v) {
      const origin = encodeURIComponent(window.location.origin);
      const id = encodeURIComponent(v.id);
      frame.innerHTML = `<iframe
        src="${embedOrigin}/embed/${id}?autoplay=1&controls=0&loop=1&playlist=${id}&rel=0&modestbranding=1&iv_load_policy=3&playsinline=1&disablekb=1&fs=0&enablejsapi=1${muted ? '&mute=1' : ''}&origin=${origin}"
        title="${escapeHtml(v.title || 'YouTube Shorts')}"
        allow="autoplay; encrypted-media; picture-in-picture; clipboard-write"
        referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
      iframe = frame.querySelector('iframe');
      card.classList.remove('ready');
      iframe.addEventListener('load', () => {
        iframe.contentWindow?.postMessage(JSON.stringify({ event:'listening', id:'shorts' }), embedOrigin);
        send('addEventListener', ['onStateChange']);
        send('addEventListener', ['onError']);
      });
    }

    function render(direction) {
      const v = current();
      if (!v) return;
      paused = false;
      clearTimeout(skipTimer);
      errorBox.hidden = true;
      bar.style.transform = 'scaleX(0)';
      poster.src = v.thumb || `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`;
      q('.sv-author').textContent = v.author ? (v.author.startsWith('@') ? v.author : '@' + v.author) : 'YouTube';
      const avatar = q('.sv-avatar');
      avatar.hidden = !v.channelAvatar;
      if (v.channelAvatar) avatar.src = v.channelAvatar;
      q('.sv-title').textContent = v.title || '';
      q('.sv-meta').textContent = [v.views, v.published].filter(Boolean).join(' · ');
      q('.sv-open').href = `https://www.youtube.com/shorts/${encodeURIComponent(v.id)}`;
      countEl.textContent = `${index + 1} / ${list.length}${canLoadMore ? '+' : ''}`;
      btnPrev.disabled = index <= 0;
      btnNext.disabled = index >= list.length - 1 && !canLoadMore;
      card.classList.remove('enter-up', 'enter-down');
      if (direction) {
        void card.offsetWidth; // khởi động lại hiệu ứng trượt
        card.classList.add(direction > 0 ? 'enter-up' : 'enter-down');
      }
      syncControls();
      syncLibButtons();
      mountFrame(v);
      document.title = `${v.title || 'Shorts'} — BiiPod`;
      try {
        const url = new URL(location.href);
        url.searchParams.set('v', v.id);
        history.replaceState({ page:'shorts', id:v.id }, '', url);
      } catch (_) {}
      const lib = loadLib();
      lib.history = [Object.assign({}, v, { isShort:true }), ...lib.history.filter((x) => x.id !== v.id)].slice(0, 100);
      saveLib(lib);
      // Tải sẵn ảnh bìa hai Shorts kế tiếp để chuyển mượt.
      for (const next of list.slice(index + 1, index + 3)) {
        const img = new Image();
        img.referrerPolicy = 'no-referrer';
        img.src = next.thumb || `https://i.ytimg.com/vi/${next.id}/hqdefault.jpg`;
      }
      if (index >= list.length - 3) loadMore();
    }

    async function loadMore() {
      if (loadingMore || !canLoadMore) return;
      loadingMore = true;
      try {
        const added = await canLoadMore();
        if (added && added.length) {
          const seen = new Set(list.map((x) => x.id));
          list.push(...added.filter((x) => !seen.has(x.id)));
        } else {
          canLoadMore = null;
        }
      } catch (_) {
        canLoadMore = null;
      } finally {
        loadingMore = false;
        if (open && current()) {
          countEl.textContent = `${index + 1} / ${list.length}${canLoadMore ? '+' : ''}`;
          btnNext.disabled = index >= list.length - 1 && !canLoadMore;
        }
      }
    }

    function go(step) {
      if (!open) return false;
      const target = index + step;
      if (target < 0) { flashState('top'); return false; }
      if (target >= list.length) {
        if (canLoadMore) {
          loadMore().then(() => { if (open && index + step < list.length) go(step); });
          flashState('loading');
        } else {
          flashState('end');
          showToast('Đã xem hết Shorts trong danh sách này.');
        }
        return false;
      }
      index = target;
      navLockUntil = Date.now() + 480;
      render(step);
      return true;
    }

    function togglePlay() {
      paused = !paused;
      send(paused ? 'pauseVideo' : 'playVideo');
      flashState(paused ? 'pause' : 'play');
      syncControls();
    }

    function toggleMute() {
      muted = !muted;
      send(muted ? 'mute' : 'unMute');
      syncControls();
    }

    function toggleLib(key, onMsg, offMsg) {
      const v = current();
      if (!v) return;
      const lib = loadLib();
      const exists = lib[key].some((x) => x.id === v.id);
      lib[key] = exists ? lib[key].filter((x) => x.id !== v.id) : [Object.assign({}, v, { isShort:true }), ...lib[key]];
      saveLib(lib);
      syncLibButtons();
      showToast(exists ? offMsg : onMsg);
    }

    function openAt(items, startId, more) {
      list = items.slice();
      index = Math.max(0, list.findIndex((x) => x.id === startId));
      canLoadMore = more || null;
      open = true;
      paused = false;
      root.hidden = false;
      document.documentElement.classList.add('shorts-open');
      (window.requestAnimationFrame ? requestAnimationFrame : (fn) => setTimeout(fn, 16))(() => root.classList.add('visible'));
      hint.classList.add('show');
      setTimeout(() => hint.classList.remove('show'), 3200);
      render(0);
      q('.sv-touch').focus({ preventScroll:true });
    }

    function close() {
      if (!open) return;
      open = false;
      clearTimeout(skipTimer);
      errorStreak = 0;
      frame.innerHTML = '';
      iframe = null;
      root.classList.remove('visible');
      root.hidden = true;
      document.documentElement.classList.remove('shorts-open');
      document.title = 'BiiPod — Xem video trực tuyến không quảng cáo · Đa nền tảng';
    }

    // Bánh xe chuột: gộp các nhịp nhỏ của touchpad thành một lần chuyển, khóa ngắn sau mỗi lần.
    root.addEventListener('wheel', (e) => {
      if (!open) return;
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 400 : 1;
      if (Date.now() < navLockUntil) {
        // Quán tính touchpad (nhịp nhỏ dồn dập) kéo dài khóa; nấc chuột thật thì không.
        if (Math.abs(e.deltaY * unit) < 50) navLockUntil = Math.max(navLockUntil, Date.now() + 160);
        wheelSum = 0;
        return;
      }
      wheelSum += e.deltaY * unit;
      clearTimeout(wheelTimer);
      wheelTimer = setTimeout(() => { wheelSum = 0; }, 180);
      if (Math.abs(wheelSum) >= 50) {
        const step = wheelSum > 0 ? 1 : -1;
        wheelSum = 0;
        go(step);
      }
    }, { passive:false });

    // Vuốt trên màn hình cảm ứng.
    let touchY = null, touchX = null, touchT = 0;
    root.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) return;
      touchY = e.touches[0].clientY;
      touchX = e.touches[0].clientX;
      touchT = Date.now();
    }, { passive:true });
    root.addEventListener('touchmove', (e) => { if (open && touchY !== null) e.preventDefault(); }, { passive:false });
    root.addEventListener('touchend', (e) => {
      if (touchY === null) return;
      const t = e.changedTouches[0];
      const dy = t.clientY - touchY;
      const dx = t.clientX - touchX;
      const quick = Date.now() - touchT < 600;
      touchY = null;
      if (Math.abs(dy) > 60 && Math.abs(dy) > Math.abs(dx) * 1.3 && (quick || Math.abs(dy) > 140)) {
        go(dy < 0 ? 1 : -1);
      }
    });

    // Bấm vào video để dừng / phát như YouTube Shorts.
    q('.sv-touch').addEventListener('click', togglePlay);
    q('.sv-touch').tabIndex = -1;
    btnPlay.addEventListener('click', togglePlay);
    btnMute.addEventListener('click', toggleMute);
    btnPrev.addEventListener('click', () => go(-1));
    q('.sv-err-next').addEventListener('click', () => go(1));
    btnNext.addEventListener('click', () => go(1));
    q('.sv-close').addEventListener('click', () => closeShortsViewer());
    btnLikeS.addEventListener('click', () => toggleLib('liked', '❤️ Đã thêm vào Video đã thích', 'Đã bỏ thích'));
    btnLaterS.addEventListener('click', () => toggleLib('later', '📌 Đã lưu vào Xem sau', 'Đã xóa khỏi Xem sau'));
    q('.sv-share').addEventListener('click', async () => {
      const v = current();
      if (!v) return;
      const url = getVideoShareUrl({ id:v.id });
      try {
        if (navigator.share && matchMedia('(pointer:coarse)').matches) await navigator.share({ title:v.title, url });
        else { await navigator.clipboard.writeText(url); showToast('🔗 Đã sao chép liên kết Shorts'); }
      } catch (_) {}
    });
    q('.sv-full').addEventListener('click', () => {
      const v = current();
      if (!v) return;
      close();
      try {
        history.replaceState({ page:'watch', id:v.id, isShort:true, fromFeed:true }, '', location.href);
      } catch (_) {}
      openVideo(Object.assign({}, v, { isShort:true }), { keepQueue:false, fromHistory:true });
    });
    q('.sv-channel').addEventListener('click', () => {
      const v = current();
      if (!v || (!v.channelId && !v.author)) return;
      closeShortsViewer(() => openChannel(v.channelId || '', v.author || '', 'shorts'));
    });

    // Sự kiện từ iframe YouTube: tiến trình, trạng thái, lỗi.
    window.addEventListener('message', (ev) => {
      if (!open || !iframe || ev.source !== iframe.contentWindow ||
          !['https://www.youtube-nocookie.com', 'https://www.youtube.com'].includes(ev.origin)) return;
      let data;
      try { data = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data; } catch { return; }
      const info = data?.info;
      if ((data?.event === 'infoDelivery' || data?.event === 'initialDelivery') && info && typeof info === 'object') {
        if (info.playerState === 1) {
          errorStreak = 0;
          card.classList.add('ready');
          if (paused) { paused = false; syncControls(); }
        }
        if (info.playerState === 2 && !paused) { paused = true; syncControls(); }
        if (typeof info.muted === 'boolean' && info.muted !== muted) { muted = info.muted; syncControls(); }
        const dur = Number(info.duration || iframe.dataset.duration || 0);
        if (info.duration) iframe.dataset.duration = info.duration;
        if (dur > 0 && typeof info.currentTime === 'number') {
          bar.style.transform = 'scaleX(' + Math.min(1, info.currentTime / dur) + ')';
        }
      } else if (data?.event === 'onError') {
        // Bỏ qua tự động một lần; lỗi liên tiếp thì dừng lại cho người xem chọn (tránh lướt mất cả danh sách).
        errorStreak += 1;
        frame.innerHTML = '';
        iframe = null;
        card.classList.remove('ready');
        errorBox.querySelector('.sv-err-open').href = q('.sv-open').href;
        errorBox.hidden = false;
        if (errorStreak === 1 && index < list.length - 1) {
          showToast('Shorts này không phát được, đang chuyển sang video kế tiếp…');
          const at = index;
          skipTimer = setTimeout(() => { if (open && index === at) go(1); }, 1200);
        }
      }
    });

    return {
      openAt, close, go, togglePlay, toggleMute,
      isOpen: () => open
    };
  }

  function shortsFromGrid() {
    return [...videoGrid.querySelectorAll('.short-card')]
      .map((card) => card._bpVideo)
      .filter((v) => v && !v.isPlaylist && !(v.source === 'bilibili' || isBiliId(v.id)));
  }

  function openShortsViewer(startVideo) {
    const items = shortsFromGrid();
    if (!items.some((x) => x.id === startVideo.id)) items.unshift(startVideo);
    if (watchStage.classList.contains('open')) closeWatchStage();
    // Đang ở mục Shorts: tự tải thêm như cuộn vô tận.
    const more = feedView?.shorts && !isSearchMode
      ? async () => {
          const before = new Set(shortsFromGrid().map((x) => x.id));
          await loadTrending(currentCat, { shorts:true, append:true });
          return shortsFromGrid().filter((x) => !before.has(x.id));
        }
      : null;
    try {
      const url = new URL(location.href);
      url.searchParams.delete('v');
      history.replaceState({ page:'feed', y:window.scrollY, view:feedView, filters:searchFilters }, '', url);
      url.searchParams.set('v', startVideo.id);
      history.pushState({ page:'shorts', id:startVideo.id }, '', url);
    } catch (_) {}
    shortsViewer ??= createShortsViewer();
    shortsViewer.openAt(items, startVideo.id, more);
  }

  // Phím tắt riêng khi đang xem Shorts (bắt ở window để chạy trước bộ phím của trình phát thường).
  window.addEventListener('keydown', (e) => {
    if ($('skins').open) return;
    if (!shortsViewer?.isOpen()) return;
    const tag = (document.activeElement && document.activeElement.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    const handled = () => { e.preventDefault(); e.stopPropagation(); };
    if (e.key === 'ArrowDown' || e.key === 'PageDown') { handled(); shortsViewer.go(1); }
    else if (e.key === 'ArrowUp' || e.key === 'PageUp') { handled(); shortsViewer.go(-1); }
    else if (e.key === ' ' || e.key === 'k' || e.key === 'K') { handled(); shortsViewer.togglePlay(); }
    else if (e.key === 'm' || e.key === 'M') { handled(); shortsViewer.toggleMute(); }
    else if (e.key === 'Escape') { handled(); closeShortsViewer(); }
    else if (['ArrowLeft', 'ArrowRight', '/', 'i', 'I', 't', 'T', 'f', 'F', 'j', 'J', 'l', 'L'].includes(e.key)) handled();
  }, true);

  // Đóng qua history.back() để nút Back của trình duyệt và nút ← trong Shorts cùng một đường.
  function closeShortsViewer(after) {
    if (!shortsViewer?.isOpen()) return;
    if (history.state?.page === 'shorts') {
      afterShortsClose = after || null;
      history.back();
    } else {
      shortsViewer.close();
      if (after) after();
    }
  }

  // Phím tắt chuẩn YouTube (capture=true để chặn Firefox <video> biến phím Lên/Xuống thành tua video!)
  document.addEventListener('keydown', (e) => {
    if ($('skins').open) return;
    const tag = (document.activeElement && document.activeElement.tagName || '').toLowerCase();
    const typing = tag === 'input' || tag === 'textarea' || tag === 'select';
    if (e.key === 'Escape') {
      stopBiliQrPoll();
      accountModal.classList.remove('open');
      playlistModal.classList.remove('open');
      importPlModal.classList.remove('open');
      closeHints();
      if (filterPanel) filterPanel.classList.remove('open');
      return;
    }
    if (typing) return;
    if (queueList.contains(document.activeElement)) {
      if (e.key === 'Enter' || e.key === ' ') return;
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const row = document.activeElement;
        (e.key === 'ArrowUp' ? row.previousElementSibling : row.nextElementSibling)?.focus();
        return;
      }
    }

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
  if (history.state?.page === 'feed' && !initV) {
    restoreFeed(history.state);
  } else if (initList && !initV) {
    importYoutubePlaylist(initList, '');
  } else if (initV) {
    openVideo(initV, { keepQueue: false, fromHistory:true });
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
