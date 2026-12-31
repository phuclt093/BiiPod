(() => {
  const root = document.documentElement;
  const dialog = document.getElementById('skins');
  const trigger = document.getElementById('skinButton');
  const grid = document.getElementById('skinGrid');
  const key = 'biipod.skin';
  // Tên, biểu tượng, nền, điểm nhấn sáng, hai màu nút.
  const themes = {
    classic: ['BiiPod', '▶', '#0a0c15', '#ff966e', '#e32962', '#eb5634'],
    tet: ['Tết Nguyên đán', '🏮', '#1b090f', '#ffce69', '#be1832', '#ab4013'],
    newyear: ['Năm mới', '🎆', '#100e24', '#ffd596', '#8241c1', '#ae3864'],
    noel: ['Giáng sinh', '🎄', '#071915', '#91edc6', '#b41d40', '#ae3726'],
    spring: ['Xuân', '🌸', '#1a1020', '#ffadd1', '#b02e70', '#8d409a'],
    summer: ['Hạ', '🌊', '#061624', '#77e5ed', '#007482', '#235cbd'],
    autumn: ['Thu', '🍁', '#1a100d', '#ffbb75', '#a54120', '#973644'],
    winter: ['Đông', '❄️', '#091223', '#a7dfff', '#235fb4', '#5f49b6']
  };
  // Nét trang trí trong hai khoảng trống cạnh ô tìm kiếm.
  const motifs = {
    tet: 'M16 0V9 M10 9H22V12H10Z M10 12C-2 15 -2 33 10 36H22C34 33 34 15 22 12Z M12 12C6 18 6 30 12 36 M20 12C26 18 26 30 20 36 M16 12V36 M10 36H22V39H10Z M16 39V50 M13 42V49 M19 42V49',
    newyear: 'M20 4V16 M20 28V40 M2 22H14 M26 22H38 M7 9L16 18 M24 26L33 35 M7 35L16 26 M24 18L33 9 M12 3L16 12 M28 3L24 12 M1 14L10 18 M39 14L30 18 M1 30L10 26 M39 30L30 26 M12 41L16 32 M28 41L24 32',
    noel: 'M20 5L10 19H15L6 30H12L2 42H38L28 30H34L25 19H30Z M20 42V49 M11 23L25 19 M11 35L30 30',
    winter: 'M20 6V46 M14 11L20 17L26 11 M14 41L20 35L26 41 M3 16L37 36 M4 24L12 21L11 13 M29 39L28 31L36 28 M3 36L37 16 M4 28L12 31L11 39 M29 13L28 21L36 24',
    spring: 'M20 20C4 2 36 2 20 20C38 4 38 36 20 20C36 38 4 38 20 20C2 36 2 4 20 20 M20 32V48 M20 46Q10 46 7 37Q17 37 20 46',
    summer: 'M1 26Q10 18 20 26T39 26 M1 33Q10 25 20 33T39 33 M1 40Q10 32 20 40T39 40 M10 19A10 10 0 0 1 30 19',
    autumn: 'M4 47L30 16 M10 40Q-3 16 36 8Q38 44 10 40Z M16 34L15 23 M21 28L30 27'
  };
  function ornament(id) {
    if (!motifs[id]) return 'none';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="54" fill="none" stroke="${themes[id][3]}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"><path id="mark" d="${motifs[id]}"/><use href="#mark" transform="translate(64 0) scale(.65)" opacity=".7"/><path d="M50 34v8m-4-4h8M106 12v6m-3-3h6"/></svg>`;
    return 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
  }

  // Mùng 1 theo lịch Việt Nam. Ưu tiên ngày lễ trước mùa.
  const tet = {2026:'02-17',2027:'02-06',2028:'01-26',2029:'02-13',2030:'02-03',2031:'01-23'};
  function seasonal(date) {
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
    return ['winter','spring','summer','autumn'][Math.floor(month % 12 / 3)];
  }

  let choice = 'auto';
  try {
    const saved = localStorage.getItem(key);
    if (Object.hasOwn(themes, saved)) choice = saved;
  } catch {}
  function palette(node, [, , bg, glow, from, to]) {
    node.style.setProperty('--night', bg);
    node.style.setProperty('--glow', glow);
    node.style.setProperty('--paint', 'linear-gradient(115deg,' + from + ',' + to + ')');
  }
  function apply() {
    const today = seasonal(new Date());
    const id = choice === 'auto' ? today : choice;
    const [name, symbol] = themes[id];
    root.dataset.skin = id;
    root.style.setProperty('--ornament', ornament(id));
    document.querySelector('meta[name="theme-color"]').content = id === 'classic' ? '#ff3b5c' : themes[id][2];
    palette(root, themes[id]);
    trigger.firstElementChild.textContent = symbol;
    trigger.title = 'Giao diện · ' + name;
    trigger.setAttribute('aria-label', 'Chọn giao diện, hiện tại: ' + name);
    for (const b of grid.children) b.setAttribute('aria-pressed', String(b.value === choice));
    grid.firstElementChild.textContent = 'Tự động · ' + themes[today][0];
    palette(grid.firstElementChild, themes[today]);
  }
  for (const id of ['auto', ...Object.keys(themes)]) {
    const button = document.createElement('button');
    button.value = id;
    if (themes[id]) {
      palette(button, themes[id]);
      button.textContent = themes[id][1] + '  ' + themes[id][0];
    }
    button.onclick = () => {
      choice = id;
      try { localStorage.setItem(key, id); } catch {}
      apply();
    };
    grid.append(button);
  }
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
