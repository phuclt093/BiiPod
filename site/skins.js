(() => {
  const root = document.documentElement;
  const dialog = document.getElementById('skins');
  const trigger = document.getElementById('skinButton');
  const grid = document.getElementById('skinGrid');
  const key = 'biipod.skin';
  const toggle = document.getElementById('holidayToggle');
  const holidaysKey = 'biipod.holidays';
  const names = {
    tet:'Tết Nguyên đán', newyear:'Năm mới', noel:'Giáng sinh', love:'Valentine',
    flowers:'Ngày Phụ nữ', vietnam:'Ngày lễ Việt Nam', kids:'Ngày Thiếu nhi',
    moon:'Trung thu', spooky:'Halloween', teachers:'Ngày Nhà giáo Việt Nam'
  };
  // Nét trang trí trong hai khoảng trống cạnh ô tìm kiếm.
  const motifs = {
    tet: 'M16 0V9 M10 9H22V12H10Z M10 12C-2 15 -2 33 10 36H22C34 33 34 15 22 12Z M12 12C6 18 6 30 12 36 M20 12C26 18 26 30 20 36 M16 12V36 M10 36H22V39H10Z M16 39V50 M13 42V49 M19 42V49',
    newyear: 'M20 4V16 M20 28V40 M2 22H14 M26 22H38 M7 9L16 18 M24 26L33 35 M7 35L16 26 M24 18L33 9 M12 3L16 12 M28 3L24 12 M1 14L10 18 M39 14L30 18 M1 30L10 26 M39 30L30 26 M12 41L16 32 M28 41L24 32',
    noel: 'M20 5L10 19H15L6 30H12L2 42H38L28 30H34L25 19H30Z M20 42V49 M11 23L25 19 M11 35L30 30',
    flowers: 'M20 20C4 2 36 2 20 20C38 4 38 36 20 20C36 38 4 38 20 20C2 36 2 4 20 20 M20 32V48 M20 46Q10 46 7 37Q17 37 20 46',
  };
  motifs.kids = motifs.newyear;
  motifs.love = 'M20 42L5 26C-6 12 12 1 20 15C28 1 46 12 35 26Z';
  motifs.vietnam = 'M20 5L25 19H39L28 28L32 42L20 34L8 42L12 28L1 19H15Z';
  motifs.moon = 'M27 7A19 19 0 1 0 38 34A19 19 0 0 1 27 7Z M31 14V24M26 19H36';
  motifs.spooky = 'M20 14C-5 4 -5 48 20 42C45 48 45 4 20 14L24 5 M8 25L12 20L16 25Z M24 25L28 20L32 25Z M11 32L16 36L20 32L24 36L29 32';
  motifs.teachers = 'M20 15Q12 9 2 12V39Q12 36 20 42Q28 36 38 39V12Q28 9 20 15V42';
  function ornament(id) {
    if (!motifs[id]) return 'none';
    const warm = ['tet','vietnam','love','flowers'].includes(id);
    const ink = choice === 'dark' ? (warm ? '#ff8495' : '#ffd273') : (warm ? '#d22447' : '#b76709');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="54" fill="none" stroke="${ink}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"><path id="mark" d="${motifs[id]}"/><use href="#mark" transform="translate(64 0) scale(.65)" opacity=".7"/><path d="M50 34v8m-4-4h8M106 12v6m-3-3h6"/></svg>`;
    return 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
  }

  // Mùng 1 theo lịch Việt Nam. Tết được ưu tiên nếu trùng dịp khác.
  const tet = {2026:'02-17',2027:'02-06',2028:'01-26',2029:'02-13',2030:'02-03',2031:'01-23'};
  // https://amlichchuan.com/le/trung-thu
  const moon = {2026:925,2027:915,2028:1003,2029:922,2030:912,2031:1001};
  const holidays = {
    214:'love', 308:'flowers', 430:'vietnam', 501:'vietnam', 601:'kids',
    902:'vietnam', 1020:'flowers', 1031:'spooky', 1120:'teachers'
  };
  function holiday(date) {
    const local = new Date(date.getTime() + 7 * 3600000);
    const year = local.getUTCFullYear();
    const month = local.getUTCMonth() + 1;
    const day = local.getUTCDate();
    if (month === 12 && day >= 18 && day <= 26) return 'noel';
    if ((month === 12 && day >= 29) || (month === 1 && day <= 3)) return 'newyear';
    if (tet[year]) {
      const offset = (Date.UTC(year, month-1, day) - Date.parse(year + '-' + tet[year])) / 86400000;
      if (offset >= -7 && offset <= 6) return 'tet';
    }
    const md = month * 100 + day;
    if (md === moon[year]) return 'moon';
    if (holidays[md]) return holidays[md];
    return '';
  }

  let choice = window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  try {
    const saved = localStorage.getItem(key);
    if (saved === 'light' || saved === 'dark') choice = saved;
    if (saved === 'classic') choice = 'dark';
    toggle.checked = localStorage.getItem(holidaysKey) !== 'off';
  } catch {}

  function apply() {
    const dark = choice === 'dark';
    root.dataset.skin = choice;
    document.querySelector('meta[name="theme-color"]').content = dark ? '#101113' : '#ffffff';
    trigger.firstElementChild.textContent = dark ? '☾' : '☀';
    trigger.title = 'Giao diện · ' + (dark ? 'Đen' : 'Trắng');
    trigger.setAttribute('aria-label', trigger.title);
    for (const b of grid.children) b.setAttribute('aria-pressed', String(b.value === choice));

    const today = holiday(new Date());
    const decoration = toggle.checked ? today : '';
    root.dataset.holiday = decoration;
    root.style.setProperty('--ornament', ornament(decoration));
    document.getElementById('skinNote').textContent = !toggle.checked
      ? 'Đã tắt họa tiết. Màu nền vẫn giữ theo lựa chọn của bạn.'
      : today ? 'Hôm nay · ' + names[today] + ' · Chỉ trang trí thanh trên cùng.'
      : 'Họa tiết tự xuất hiện vào ngày lễ theo giờ Việt Nam.';
  }

  for (const button of grid.children) {
    button.onclick = () => {
      choice = button.value;
      try { localStorage.setItem(key, choice); } catch {}
      apply();
    };
  }
  toggle.onchange = () => {
    try { localStorage.setItem(holidaysKey, toggle.checked ? 'on' : 'off'); } catch {}
    apply();
  };
  trigger.onclick = () => dialog.showModal();
  dialog.onclick = e => { if (e.target === dialog) dialog.close(); };
  apply();
  function schedule() {
    const day = 86400000;
    setTimeout(() => { apply(); schedule(); }, day - (Date.now() + 7 * 3600000) % day);
  }
  schedule();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) apply(); });
})();
