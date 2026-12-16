/* BiiPod Web Player & Local Library (SPA + PWA + LinkPod Integration) */

(function () {
  const LS_HISTORY = 'biipod_history_v1';
  const LS_LATER = 'biipod_later_v1';
  const LS_LIKED = 'biipod_liked_v1';
  const LS_SERVER = 'biipod_custom_server';

  const searchForm = document.getElementById('searchForm');
  const searchInput = document.getElementById('searchInput');
  const catChips = document.getElementById('catChips');
  const feedSection = document.getElementById('feedSection');
  const feedHeading = document.getElementById('feedHeading');
  const feedHint = document.getElementById('feedHint');
  const videoGrid = document.getElementById('videoGrid');
  const watchStage = document.getElementById('watchStage');
  const playerFrame = document.getElementById('playerFrame');
  const watchTitle = document.getElementById('watchTitle');
  const watchAuthor = document.getElementById('watchAuthor');
  const watchMeta = document.getElementById('watchMeta');
  const relatedList = document.getElementById('relatedList');
  const btnLike = document.getElementById('btnLike');
  const btnWatchLater = document.getElementById('btnWatchLater');
  const btnSendLinkPod = document.getElementById('btnSendLinkPod');
  const btnTheater = document.getElementById('btnTheater');
  const btnCopyUrl = document.getElementById('btnCopyUrl');
  const btnBackFeed = document.getElementById('btnBackFeed');
  const toastEl = document.getElementById('toast');
  const serverModal = document.getElementById('serverModal');
  const serverUrlInput = document.getElementById('serverUrlInput');
  const btnServerCfg = document.getElementById('btnServerCfg');
  const btnCloseModal = document.getElementById('btnCloseModal');
  const btnSaveServer = document.getElementById('btnSaveServer');
  const btnInstallPwa = document.getElementById('btnInstallPwa');

  let currentVideo = null;
  let currentCat = 'all';
  let currentNav = 'home';
  let toastTimer = null;
  let deferredPrompt = null;

  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600);
  }

  function loadList(key) {
    try {
      const raw = JSON.parse(localStorage.getItem(key) || '[]');
      return Array.isArray(raw) ? raw : [];
    } catch (_) { return []; }
  }

  function saveList(key, items) {
    try { localStorage.setItem(key, JSON.stringify(items.slice(0, 80))); } catch (_) {}
  }

  function upsertItem(key, item) {
    const list = loadList(key).filter((x) => x.id !== item.id);
    list.unshift(item);
    saveList(key, list);
  }

  function toggleItem(key, item) {
    const list = loadList(key);
    const exists = list.some((x) => x.id === item.id);
    const next = exists ? list.filter((x) => x.id !== item.id) : [item, ...list];
    saveList(key, next);
    return !exists;
  }

  function hasItem(key, id) {
    return loadList(key).some((x) => x.id === id);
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

  function renderGrid(items, emptyText) {
    videoGrid.innerHTML = '';
    if (!items || !items.length) {
      videoGrid.innerHTML = `<div class="state-box" style="grid-column:1/-1;">${emptyText || 'Không tìm thấy video nào.'}</div>`;
      return;
    }
    for (const v of items) {
      const card = document.createElement('article');
      card.className = 'vcard';
      card.innerHTML = `
        <div class="thumb-wrap">
          <img loading="lazy" src="${v.thumb || `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`}" alt="" />
          ${v.duration ? `<span class="dur-badge">${escapeHtml(v.duration)}</span>` : ''}
        </div>
        <div class="vbody">
          <div class="vtitle">${escapeHtml(v.title)}</div>
          <div class="vmeta">
            <span>${escapeHtml(v.author || 'YouTube')}</span>
            ${v.views ? `<span>· ${escapeHtml(v.views)}</span>` : ''}
            ${v.published ? `<span>· ${escapeHtml(v.published)}</span>` : ''}
          </div>
        </div>
      `;
      card.addEventListener('click', () => openVideo(v));
      videoGrid.appendChild(card);
    }
  }

  function renderRelated(items) {
    relatedList.innerHTML = '';
    if (!items || !items.length) {
      relatedList.innerHTML = '<div class="state-box" style="padding:18px;">Chưa có video liên quan.</div>';
      return;
    }
    for (const v of items) {
      const el = document.createElement('div');
      el.className = 'rel-item';
      el.innerHTML = `
        <div class="rel-thumb">
          <img loading="lazy" src="${v.thumb || `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`}" alt="" />
          ${v.duration ? `<span class="dur-badge">${escapeHtml(v.duration)}</span>` : ''}
        </div>
        <div>
          <div class="rel-title">${escapeHtml(v.title)}</div>
          <div class="rel-meta">${escapeHtml(v.author || '')}${v.views ? ' · ' + escapeHtml(v.views) : ''}</div>
        </div>
      `;
      el.addEventListener('click', () => openVideo(v));
      relatedList.appendChild(el);
    }
  }

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function syncWatchButtons() {
    if (!currentVideo) return;
    btnLike.classList.toggle('on', hasItem(LS_LIKED, currentVideo.id));
    btnWatchLater.classList.toggle('on', hasItem(LS_LATER, currentVideo.id));
  }

  async function openVideo(videoObj) {
    const id = typeof videoObj === 'string' ? videoObj : videoObj.id;
    if (!id) return;

    currentVideo = typeof videoObj === 'string'
      ? { id, title: `Video ${id}`, author: 'YouTube', thumb: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` }
      : Object.assign({}, videoObj);

    feedSection.style.display = 'none';
    watchStage.classList.add('open');
    window.scrollTo({ top: 0, behavior: 'smooth' });

    const customSrv = (localStorage.getItem(LS_SERVER) || '').trim().replace(/\/+$/, '');
    if (customSrv) {
      playerFrame.innerHTML = `<video controls autoplay playsinline src="${customSrv}/api/stream/${encodeURIComponent(id)}"></video>`;
    } else {
      playerFrame.innerHTML = `<iframe
        src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0&modestbranding=1&iv_load_policy=3"
        title="${escapeHtml(currentVideo.title)}"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
        allowfullscreen></iframe>`;
    }

    watchTitle.textContent = currentVideo.title || 'Đang tải…';
    watchAuthor.textContent = currentVideo.author || 'YouTube';
    watchMeta.textContent = [currentVideo.views, currentVideo.published].filter(Boolean).join(' · ');
    document.title = `${currentVideo.title || 'Xem video'} — BiiPod`;
    syncWatchButtons();
    upsertItem(LS_HISTORY, currentVideo);

    try {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.set('v', id);
      window.history.replaceState({}, '', nextUrl.toString());
    } catch (_) {}

    relatedList.innerHTML = '<div class="state-box" style="padding:18px;">Đang tải video liên quan…</div>';
    try {
      const r = await fetch(`/api/video?id=${encodeURIComponent(id)}`);
      const data = await r.json();
      if (data && data.ok) {
        if (data.video) {
          currentVideo = Object.assign(currentVideo, data.video);
          watchTitle.textContent = currentVideo.title;
          watchAuthor.textContent = currentVideo.author;
          watchMeta.textContent = [currentVideo.views, currentVideo.published].filter(Boolean).join(' · ');
          document.title = `${currentVideo.title} — BiiPod`;
          upsertItem(LS_HISTORY, currentVideo);
        }
        renderRelated(data.related || []);
      } else {
        relatedList.innerHTML = '<div class="state-box" style="padding:18px;">Không tải được video liên quan.</div>';
      }
    } catch (_) {
      relatedList.innerHTML = '<div class="state-box" style="padding:18px;">Không kết nối được API gợi ý.</div>';
    }
  }

  function closeWatchStage() {
    watchStage.classList.remove('open');
    playerFrame.innerHTML = '';
    feedSection.style.display = 'block';
    document.title = 'BiiPod — Xem video trực tuyến không quảng cáo · Đa nền tảng';
    try {
      const u = new URL(window.location.href);
      u.searchParams.delete('v');
      window.history.replaceState({}, '', u.toString());
    } catch (_) {}
  }

  async function loadTrending(cat) {
    currentCat = cat || 'all';
    closeWatchStage();
    catChips.style.display = 'flex';
    const labels = {
      all: 'Video thịnh hành hôm nay',
      music: 'Âm nhạc nổi bật',
      tech: 'Công nghệ & Lập trình',
      gaming: 'Gaming & Esports',
      movies: 'Phim & Giải trí',
      news: 'Tin tức mới nhất',
      edu: 'Kiến thức & Học tập'
    };
    feedHeading.textContent = labels[currentCat] || 'Khám phá';
    feedHint.textContent = 'Trực tiếp không cần đăng nhập · Lưu thư viện cục bộ';
    videoGrid.innerHTML = '<div class="state-box" style="grid-column:1/-1;">Đang tải danh sách video…</div>';

    try {
      const r = await fetch(`/api/trending?cat=${encodeURIComponent(currentCat)}`);
      const d = await r.json();
      renderGrid((d && d.items) || [], 'Không tải được danh sách. Thử tìm kiếm từ khóa bất kỳ ở thanh trên.');
    } catch (_) {
      renderGrid([], 'Không kết nối được máy chủ BiiPod Edge.');
    }
  }

  async function runSearch(query) {
    const q = (query || '').trim();
    if (!q) return;
    const directId = extractVideoId(q);
    if (directId) {
      openVideo(directId);
      return;
    }
    closeWatchStage();
    catChips.style.display = 'none';
    feedHeading.textContent = `Kết quả tìm kiếm: “${q}”`;
    feedHint.textContent = 'Bấm vào video để phát ngay';
    videoGrid.innerHTML = '<div class="state-box" style="grid-column:1/-1;">Đang tìm kiếm…</div>';
    try {
      const r = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
      const d = await r.json();
      if (d && d.directVideoId) {
        openVideo(d.directVideoId);
        return;
      }
      renderGrid((d && d.items) || [], `Không tìm thấy video nào cho “${escapeHtml(q)}”.`);
    } catch (_) {
      renderGrid([], 'Lỗi tìm kiếm — vui lòng thử lại sau giây lát.');
    }
  }

  function showLibrary(nav) {
    currentNav = nav;
    closeWatchStage();
    document.querySelectorAll('.side-btn[data-nav]').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-nav') === nav);
    });
    if (nav === 'home') {
      loadTrending(currentCat);
      return;
    }
    catChips.style.display = 'none';
    if (nav === 'history') {
      feedHeading.textContent = 'Video đã xem gần đây';
      feedHint.textContent = 'Lưu riêng tư trên trình duyệt của bạn';
      renderGrid(loadList(LS_HISTORY), 'Bạn chưa xem video nào.');
    } else if (nav === 'watchlater') {
      feedHeading.textContent = 'Danh sách Xem sau';
      feedHint.textContent = 'Bấm 📌 Xem sau trên trình phát để lưu';
      renderGrid(loadList(LS_LATER), 'Danh sách Xem sau đang trống.');
    } else if (nav === 'liked') {
      feedHeading.textContent = 'Video đã thích';
      feedHint.textContent = 'Bấm ❤️ Thích trên trình phát để lưu';
      renderGrid(loadList(LS_LIKED), 'Bạn chưa thích video nào.');
    }
  }

  // Event bindings
  searchForm.addEventListener('submit', (e) => {
    e.preventDefault();
    runSearch(searchInput.value);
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

  btnBackFeed.addEventListener('click', closeWatchStage);
  btnTheater.addEventListener('click', () => watchStage.classList.toggle('theater'));

  btnLike.addEventListener('click', () => {
    if (!currentVideo) return;
    const on = toggleItem(LS_LIKED, currentVideo);
    syncWatchButtons();
    showToast(on ? '❤️ Đã thêm vào Video đã thích' : 'Đã bỏ thích');
  });

  btnWatchLater.addEventListener('click', () => {
    if (!currentVideo) return;
    const on = toggleItem(LS_LATER, currentVideo);
    syncWatchButtons();
    showToast(on ? '📌 Đã lưu vào Xem sau' : 'Đã xóa khỏi Xem sau');
  });

  btnCopyUrl.addEventListener('click', async () => {
    if (!currentVideo) return;
    const ytUrl = `https://www.youtube.com/watch?v=${currentVideo.id}`;
    try {
      await navigator.clipboard.writeText(ytUrl);
      showToast('📋 Đã sao chép đường dẫn video');
    } catch (_) {
      showToast(ytUrl);
    }
  });

  btnSendLinkPod.addEventListener('click', async () => {
    if (!currentVideo) return;
    const ytUrl = `https://www.youtube.com/watch?v=${currentVideo.id}`;
    // Thử gửi thẳng sang LinkPod Desktop cục bộ trước, không có thì mở LinkPod Web Studio
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 900);
      const r = await fetch('http://127.0.0.1:17890/api/download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: ytUrl, quality: 'best_mp4' }),
        signal: ctrl.signal
      });
      clearTimeout(t);
      if (r.ok) {
        showToast('✓ Đã gửi sang LinkPod trên máy để tải ngay!');
        return;
      }
    } catch (_) {}
    window.open(`https://linkpod.pages.dev/?url=${encodeURIComponent(ytUrl)}#web-downloader`, '_blank', 'noopener');
  });

  // Server modal
  btnServerCfg.addEventListener('click', () => {
    serverUrlInput.value = localStorage.getItem(LS_SERVER) || '';
    serverModal.classList.add('open');
  });
  btnCloseModal.addEventListener('click', () => serverModal.classList.remove('open'));
  serverModal.addEventListener('click', (e) => { if (e.target === serverModal) serverModal.classList.remove('open'); });
  btnSaveServer.addEventListener('click', () => {
    localStorage.setItem(LS_SERVER, serverUrlInput.value.trim().replace(/\/+$/, ''));
    serverModal.classList.remove('open');
    showToast('✓ Đã lưu cấu hình nguồn phát.');
  });

  // PWA install prompt & Service Worker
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

  // Khởi tạo theo URL query (?v=... hoặc ?q=...)
  const params = new URLSearchParams(window.location.search);
  const initV = extractVideoId(params.get('v') || '');
  const initQ = params.get('q') || '';
  if (initV) {
    openVideo(initV);
  } else if (initQ) {
    searchInput.value = initQ;
    runSearch(initQ);
  } else {
    loadTrending('all');
  }
})();
