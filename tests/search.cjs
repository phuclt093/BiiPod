// Run with node --test tests/search.cjs (requires jsdom).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');
const tick = () => new Promise(resolve => setImmediate(resolve));

function setup(t, query = '?q=habine') {
  const dom = new JSDOM(fs.readFileSync('site/index.html', 'utf8'), {
    url: 'https://biipod.pages.dev/' + query, runScripts: 'outside-only'
  });
  const w = dom.window;
  w.scrollTo = () => {};
  t.after(() => w.close());
  const calls = [];
  w.fetch = (url, opts) => new Promise(resolve => {
    const params = new URL(url, w.location.href).searchParams;
    calls.push({params, opts, respond:resolve, reply: items => resolve({
      ok: !!items, json: async () => ({ok:true, items})
    })});
  });
  w.eval(fs.readFileSync('site/skins.js', 'utf8'));
  w.eval(fs.readFileSync('site/app.js', 'utf8'));
  return {calls, $: id => w.document.getElementById(id), w};
}

test('both sources, partial response and mixed results', async t => {
  const {calls, $} = setup(t);
  assert.deepEqual(calls.map(c => c.params.get('provider')), ['youtube','bilibili']);
  calls[1].reply([{id:'bili_v_123',title:'Anime'}]);
  await tick();
  assert.match($('videoGrid').textContent,/Anime/);
  calls[0].reply([{id:'abcdefghij1', title:'Clip'}]);
  await tick();
  assert.match($('videoGrid').textContent,/Clip.*Anime/s);
});

test('error is distinct from empty results', async t => {
  const {calls, $} = setup(t);
  calls[0].reply(null);
  calls[1].reply([]);
  await tick();
  assert.match($('feedHint').textContent,/YouTube: lỗi/);
  assert.match($('feedHint').querySelector('a').href,/search_query=habine/);
  assert.match($('videoGrid').textContent,/Chưa lấy/);
});

test('provider change cancels stale requests, filters and reset', async t => {
  const {calls, $, w} = setup(t);
  const select = $('searchProvider');
  select.value = 'bilibili';
  select.dispatchEvent(new w.Event('change'));
  assert.equal(calls.length,3);
  assert.ok(calls[0].opts.signal.aborted && calls[1].opts.signal.aborted);
  calls[2].reply([]);
  calls[0].reply([{id:'abcdefghij1',title:'Stale'}]);
  calls[1].reply([]);
  await tick();
  assert.match($('videoGrid').textContent,/Không tìm thấy/);
  $('searchInput').value = 'programming';
  select.value = 'all';
  select.dispatchEvent(new w.Event('change'));
  assert.equal(calls.length,5);
  w.document.querySelector('[data-qfilter="type:channel"]').click();
  assert.equal(calls.length,6);
  assert.equal(calls[5].params.get('type'),'channel');
  w.document.querySelector('[data-qfilter="reset"]').click();
  assert.equal(calls.length,8);
});

test('author lookup does not lock subsequent keywords to Bilibili', async t => {
  const {calls, $, w} = setup(t);
  calls[0].reply([]);
  calls[1].reply([{id:'bili_v_123',source:'bilibili',title:'Anime',author:'Creator'}]);
  await tick();
  $('videoGrid').querySelector('.js-author').click();
  assert.equal($('searchProvider').value,'bilibili');
  $('searchInput').value = 'habine';
  $('searchInput').dispatchEvent(new w.Event('input'));
  assert.equal($('searchProvider').value,'all');
});

test('only current player reports restrictions, popup keeps BiiPod open and close cancels metadata', async t => {
  const {calls, $, w} = setup(t);
  w.scrollTo = () => {};
  calls[0].reply([{id:'abcdefghij1',title:'Test video'}]);
  calls[1].reply([]);
  await tick();
  $('videoGrid').querySelector('.vcard').click();
  assert.equal(calls[2].params.get('part'),'main');
  const iframe = $('ytPlayerIframe');
  function report(source) {
    w.dispatchEvent(new w.MessageEvent('message',{origin:'https://www.youtube-nocookie.com',source,
      data: JSON.stringify({event:'onError',info:150})}));
  }
  report(w);
  assert.ok($('ytPlayerIframe'));
  report(iframe.contentWindow);
  assert.match($('playerFrame').textContent,/không cho phép phát nhúng/);
  assert.equal($('playerFrame').querySelector('a').href,'https://www.youtube.com/watch?v=abcdefghij1');
  assert.equal($('playerFrame').querySelector('.retry'),null);
  let opened;
  w.open = url => { opened = url; };
  $('playerFrame').querySelector('.popup-yt').click();
  assert.equal(opened, 'https://www.youtube.com/watch?v=abcdefghij1');
  assert.equal(calls.length,3);
  $('miniClose').click();
  assert.ok(calls[2].opts.signal.aborted);
  assert.equal($('playerFrame').children.length,0);
});

test('Bilibili transport failure offers recovery', async t => {
  const {calls, $, w} = setup(t);
  w.scrollTo = () => {};
  calls[0].reply([]);
  calls[1].reply([{id:'bili_v_123',title:'Test video'}]);
  await tick();
  $('videoGrid').querySelector('.vcard').click();
  calls[2].reply(null);
  await tick();
  assert.match($('playerFrame').textContent,/Thử lại/);
  assert.equal($('openOriginal').href,'https://www.bilibili.tv/vi/video/123');
});

test('Bilibili starts before recommendations, media failure gives retry', async t => {
  const {calls, $, w} = setup(t);
  w.scrollTo = () => {};
  calls[0].reply([]);
  calls[1].reply([{id:'bili_v_456',title:'Test video'}]);
  await tick();
  $('videoGrid').querySelector('.vcard').click();
  calls[2].respond({ok:true, json:async () => ({
    ok:true, video:{id:'bili_v_456'}, related:[],
    streams:{ok:true,source:'bilibili',videos:[{height:720,quality:'720p',url:'/sample.mp4'}]}
  })});
  await tick();
  const video = $('biiDirectVideo');
  assert.ok(video);
  assert.equal(calls[3].params.get('part'),'details');
  assert.equal(calls[4].params.get('cat'),'bilibili');
  video.dispatchEvent(new w.Event('error'));
  assert.match($('playerFrame').textContent,/Thử lại/);
});

test('live feed can retry or switch to Bilibili on failure',async t => {
  const {calls,$,w} = setup(t,'');
  w.document.querySelector('[data-qfilter="type:live"]').click();
  calls.at(-1).reply(null);
  await tick();
  const grid = $('videoGrid');
  assert.match(grid.textContent,/trực tiếp từ YouTube/);
  grid.querySelector('button').click();
  assert.equal(calls.at(-1).params.get('type'),'live');
  calls.at(-1).reply(null);
  await tick();
  grid.querySelector('.primary').click();
  assert.equal(calls.at(-1).params.get('cat'),'bilibili');
  calls.at(-1).reply([{id:'bili_v_123',title:'Anime'}]);
  await tick();
  assert.match(grid.textContent,/Anime/);
});

test('channel identity survives partial metadata and a broken avatar', async t => {
  const {calls, $, w} = setup(t);
  w.scrollTo = () => {};
  calls[0].reply([{id:'abcdefghij1', title:'Review', author:'MUA HÀNG ONLINE',
    channelId:'UC123', views:'11.789 lượt xem'}]);
  calls[1].reply([]);
  await tick();
  $('videoGrid').querySelector('.vcard').click();
  calls[2].respond({ok:true, json:async () => ({ok:true,video:{
    author:'YouTube', channelId:'', views:'', published:'28 thg 12',
    subscribers:'174 N người đăng ký', channelAvatar:'https://example.org/channel.jpg'
  }})});
  await tick();
  assert.equal($('watchName').textContent,'MUA HÀNG ONLINE');
  assert.equal($('watchSubscribers').textContent,'174 N người đăng ký');
  assert.equal($('watchMeta').textContent,'11.789 lượt xem · 28 thg 12');
  $('watchAvatar').querySelector('img').dispatchEvent(new w.Event('error'));
  assert.equal($('watchAvatar').innerHTML,'MH');
  assert.equal($('watchAuthor').disabled,false);
  $('watchAuthor').click();
  assert.ok([...calls.at(-1).params.values()].includes('UC123'));
});

test('web version in the header matches the offline shell', t => {
  const {$} = setup(t);
  const version = $('webVersion').textContent;
  assert.match(version, /^WEB v\d+$/);
  const worker = fs.readFileSync('site/sw.js', 'utf8');
  assert.ok(worker.includes("CACHE_NAME = 'biipod-shell-" + version.slice(4) + "'"));
});

test('Shorts channel tab ignores a late response and opens the selected video', async t => {
  const {calls, $, w} = setup(t,'?c=UCIZu3OHYiHqetVTYDdaLi9g');
  w.scrollTo = () => {};
  w.document.querySelector('[data-chtab="shorts"]').click();
  assert.equal(calls[1].params.get('tab'),'shorts');
  assert.equal(calls[0].opts.signal.aborted,true);
  calls[1].reply([{id:'8cW9u52piFw',title:'Mic',isShort:true}]);
  await tick();
  calls[0].reply([]);
  await tick();
  $('videoGrid').querySelector('.short-card').click();
  assert.equal(calls.length,2);
  assert.equal($('shortsViewer').hidden,false);
  assert.match($('shortsViewer').querySelector('iframe').src,/embed\/8cW9u52piFw\?.*controls=0.*loop=1&playlist=8cW9u52piFw/);
  $('shortsViewer').querySelector('.sv-full').click();
  assert.equal($('shortsViewer').hidden,true);
  assert.equal(calls[2].params.get('id'),'8cW9u52piFw');
  assert.ok($('playerDock').classList.contains('short-player'));
});

test('Shorts filter clears incompatible duration and only searches YouTube', async t => {
  const {calls,w} = setup(t);
  const long = w.document.querySelector('[data-qfilter="duration:long"]');
  long.click();
  w.document.querySelector('[data-qfilter="type:shorts"]').click();
  const p = calls.at(-1).params;
  assert.equal(p.get('type'),'shorts');
  assert.equal(p.get('provider'),'youtube');
  assert.equal(p.has('duration'),false);
  assert.equal(long.disabled,true);
  calls.forEach(c=>c.reply([]));
  await tick();
});

test('playlist overview keeps landscape cards for saved Shorts', async t => {
  const {w,$,calls} = setup(t,'');
  calls[0].reply([]);
  await tick();
  w.localStorage.setItem('biipod_lib_guest', JSON.stringify({
    playlists:[{id:'pl',name:'Clips',items:[{id:'8cW9u52piFw',isShort:true}]}]
  }));
  w.document.querySelector('[data-nav="playlists"]').click();
  assert.match($('videoGrid').textContent,/Clips/);
  assert.equal($('videoGrid').querySelector('.short-card'),null);
});

test('ready YouTube player switches in place and ignores stale end events', async t => {
  const {calls,$,w} = setup(t);
  w.scrollTo = () => {};
  calls[0].reply([{id:'abcdefghij1',title:'First'},{id:'abcdefghij2',title:'Second'}]);
  calls[1].reply([]);
  await tick();
  const cards = $('videoGrid').querySelectorAll('.vcard');
  cards[0].click();
  const frame = $('ytPlayerIframe');
  const send = (id,state) => w.dispatchEvent(new w.MessageEvent('message',{
    source:frame.contentWindow,origin:'https://www.youtube-nocookie.com',
    data:{event:'infoDelivery',info:{videoData:{video_id:id},playerState:state}}
  }));
  const commands = [];
  frame.contentWindow.postMessage = msg => commands.push(JSON.parse(msg));
  send('abcdefghij1',1);
  cards[1].click();
  assert.equal($('ytPlayerIframe'),frame);
  assert.equal(commands.at(-1).func,'loadVideoById');
  assert.equal(commands.at(-1).args[0],'abcdefghij2');
  send('abcdefghij1',0);
  assert.equal(frame.dataset.ready,'no');
  send('abcdefghij2',1);
  assert.equal(frame.dataset.ready,'yes');
  assert.ok(calls[2].opts.signal.aborted);
});

test('Bilibili pointer intent reuses a pending lookup without loading media before click', async t => {
  const {calls,$,w} = setup(t);
  w.scrollTo = () => {};
  Object.defineProperty(w.document,"hidden",{value:false});
  calls[0].reply([]);
  calls[1].reply([{id:'bili_v_123',title:'Test'}]);
  await tick();
  const card = $('videoGrid').querySelector('.vcard');
  card.dispatchEvent(new w.Event('pointerdown'));
  assert.equal(calls.length,3);
  assert.equal($('biiDirectVideo'),null);
  card.click();
  assert.equal(calls.length,3);
  calls[2].respond({ok:true,json:async()=>({ok:true,video:{id:'bili_v_123'},
    streams:{source:'bilibili',ok:true,videos:[{height:720,url:'/sample.mp4'}]}})});
  await tick();
  assert.ok($('biiDirectVideo'));
  assert.equal(calls.filter(c=>c.params.get('part')==='play').length,1);
});

test('data saver skips speculative Bilibili requests',async t=>{
  const {calls,$,w} = setup(t);
  Object.defineProperty(w.document,"hidden",{value:false});
  Object.defineProperty(w.navigator,'connection',{value:{saveData:true}});
  calls[0].reply([]);
  calls[1].reply([{id:'bili_v_123',title:'Test'}]);
  await tick();
  $('videoGrid').querySelector('.vcard').dispatchEvent(new w.Event('pointerdown'));
  assert.equal(calls.length,2);
});

test('separate audio waits for picture and stays paused while video buffers', async t => {
  const {calls,$,w} = setup(t,'?v=bili_v_456');
  const media = w.HTMLMediaElement.prototype;
  let plays = 0, pauses = 0;
  media.play = async () => { plays++; };
  media.pause = () => { pauses++; };
  calls.find(c=>c.params.get('part')==='play').respond({ok:true,json:async()=>({
    ok:true,video:{id:'bili_v_456'},streams:{source:'bilibili',ok:true,audio:'/audio.m4a',
      videos:[{height:720,quality:'720p',url:'/sample.mp4'}]}
  })});
  await tick();
  const video = $('biiDirectVideo');
  Object.defineProperty(video,'paused',{value:false});
  video.dispatchEvent(new w.Event('play'));
  assert.equal(plays,0);
  video.dispatchEvent(new w.Event('playing'));
  assert.equal(plays,1);
  video.dispatchEvent(new w.Event('waiting'));
  assert.equal(pauses,1);
  await new Promise(resolve=>setTimeout(resolve,400));
  assert.equal(plays,1);
  video.dispatchEvent(new w.Event('playing'));
  assert.equal(plays,2);
});

test('Back restores the mounted search grid and scroll, Forward expands the last video',async t=>{
  const {calls,$,w}=setup(t);
  calls[0].reply([{id:'abcdefghij1',title:'First'},{id:'abcdefghij2',title:'Next'}]);
  calls[1].reply([]);
  await tick();
  const cards=$('videoGrid').querySelectorAll('.vcard');
  w.scrollY=735;
  w.scrollTo=({top})=>{w.scrollY=top;};
  const move=direction=>new Promise(resolve=>{
    w.addEventListener('popstate',resolve,{once:true});
    w.history[direction]();
  });
  const initial=w.history.length;
  cards[0].click();
  cards[1].click();
  assert.equal(w.history.length,initial+1);
  await move('back');
  assert.equal(w.location.search,'?q=habine');
  assert.equal(w.scrollY,735);
  assert.ok($('watchStage').classList.contains('mini-mode'));
  assert.equal($('videoGrid').querySelector('.vcard'),cards[0]);
  await move('forward');
  assert.equal(new URL(w.location).searchParams.get('v'),'abcdefghij2');
  assert.equal($('feedSection').style.display,'none');
  assert.equal(calls.length,4);
});

test('opening a direct link does not invent a previous feed',t=>{
  const {w}=setup(t,'?v=abcdefghij1');
  assert.equal(w.history.length,1);
  assert.ok(w.document.getElementById('ytPlayerIframe'));
});

test('Shorts navigation opens its own feed, keeps Shorts on load more and clears it on Home', async t => {
  const {calls,w,$} = setup(t);
  const nav = key => w.document.querySelector('[data-nav="'+key+'"]');
  nav('shorts').click();
  assert.ok(calls[0].opts.signal.aborted);
  assert.equal(calls.at(-1).params.get('type'),'shorts');
  assert.equal(calls.at(-1).params.has('q'),false);
  assert.ok(nav('shorts').classList.contains('active'));
  assert.equal($('feedHeading').textContent,'Shorts');
  calls.at(-1).reply(Array.from({length:6},(_,i)=>({id:'abcdefghij'+i,title:'Clip '+i,isShort:true})));
  await tick();
  assert.equal($('videoGrid').querySelectorAll('.short-card').length,6);
  $('videoGrid').querySelector('.load-more-row button').click();
  assert.equal(calls.at(-1).params.get('type'),'shorts');
  nav('home').click();
  assert.equal(calls.at(-1).params.has('type'),false);
  assert.ok(!nav('shorts').classList.contains('active'));
  assert.ok($('filterBar').classList.contains('open'));
});

function shortsFeed(t, count = 6) {
  const env = setup(t, "");
  env.w.scrollTo = () => {};
  env.w.document.querySelector('[data-nav="shorts"]').click();
  env.calls.at(-1).reply(Array.from({length:count},(_,i)=>({id:'abcdefghij'+i,title:'Clip '+i,author:'Kênh '+i,isShort:true})));
  return env;
}
const wheel = (w, el, deltaY) => el.dispatchEvent(new w.WheelEvent('wheel',{deltaY,bubbles:true,cancelable:true}));
const key = (w, k) => w.dispatchEvent(new w.KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true}));
const shownId = $ => $('shortsViewer').querySelector('iframe').src.match(/embed\/([\w-]{11})/)[1];

test('Shorts viewer: one mouse-wheel gesture moves exactly one Short, keys move both ways', async t => {
  const {calls,w,$} = shortsFeed(t);
  await tick();
  $('videoGrid').querySelectorAll('.short-card')[1].click();
  const viewer = $('shortsViewer');
  assert.equal(viewer.hidden,false);
  assert.equal(shownId($),'abcdefghij1');
  assert.equal(viewer.querySelector('.sv-title').textContent,'Clip 1');
  assert.equal(viewer.querySelector('.sv-author').textContent,'@Kênh 1');
  assert.ok(w.document.documentElement.classList.contains('shorts-open'));
  const ev = new w.WheelEvent('wheel',{deltaY:120,bubbles:true,cancelable:true});
  viewer.querySelector('.sv-touch').dispatchEvent(ev);
  assert.equal(ev.defaultPrevented,true);
  assert.equal(shownId($),'abcdefghij2');
  // Quán tính của cùng một lần lăn không được nhảy thêm video.
  wheel(w, viewer.querySelector('.sv-touch'), 120);
  wheel(w, viewer.querySelector('.sv-touch'), 120);
  assert.equal(shownId($),'abcdefghij2');
  key(w,'ArrowDown');
  assert.equal(shownId($),'abcdefghij3');
  key(w,'ArrowUp');
  assert.equal(shownId($),'abcdefghij2');
  assert.equal(viewer.querySelector('.sv-count').textContent,'3 / 6+');
  assert.equal(w.location.search,'?v=abcdefghij2');
  // Tới Shorts thứ 4/6 thì đã xin trước loạt kế tiếp, không gọi API phát video.
  assert.equal(calls.length,3);
  assert.equal(calls.at(-1).params.get('type'),'shorts');
});

test('Shorts viewer: small touchpad deltas add up, top edge stays put', async t => {
  const {w,$} = shortsFeed(t);
  await tick();
  $('videoGrid').querySelector('.short-card').click();
  const touch = $('shortsViewer').querySelector('.sv-touch');
  wheel(w, touch, 20);
  wheel(w, touch, 20);
  assert.equal(shownId($),'abcdefghij0');
  wheel(w, touch, 20);
  assert.equal(shownId($),'abcdefghij1');
  key(w,'ArrowUp');
  assert.equal(shownId($),'abcdefghij0');
  key(w,'ArrowUp');
  assert.equal(shownId($),'abcdefghij0');
  assert.equal($('shortsViewer').querySelector('.sv-prev').disabled,true);
});

test('Shorts viewer: reaching the end of the Shorts feed loads more Shorts', async t => {
  const {calls,w,$} = shortsFeed(t);
  await tick();
  const before = calls.length;
  $('videoGrid').querySelectorAll('.short-card')[2].click();
  assert.equal(calls.length,before);
  key(w,'ArrowDown');
  const more = calls.at(-1);
  assert.equal(calls.length,before+1);
  assert.equal(more.params.get('type'),'shorts');
  more.reply(Array.from({length:6},(_,i)=>({id:'zzzzzzzzzz'+i,title:'Thêm '+i,isShort:true})));
  await tick(); await tick();
  assert.equal($('shortsViewer').querySelector('.sv-count').textContent,'4 / 12+');
  for (let i = 0; i < 3; i++) $('shortsViewer').querySelector('.sv-next').click();
  assert.equal(shownId($),'zzzzzzzzzz0');
});

test('Shorts viewer: click pauses, M mutes, like is saved, Escape and Back close it', async t => {
  const {w,$} = shortsFeed(t);
  await tick();
  const y = 0;
  $('videoGrid').querySelector('.short-card').click();
  const viewer = $('shortsViewer');
  const commands = [];
  viewer.querySelector('iframe').contentWindow.postMessage = msg => commands.push(JSON.parse(msg).func);
  viewer.querySelector('.sv-touch').click();
  assert.equal(commands.at(-1),'pauseVideo');
  assert.ok(viewer.classList.contains('is-paused'));
  key(w,'k');
  assert.equal(commands.at(-1),'playVideo');
  key(w,'m');
  assert.equal(commands.at(-1),'mute');
  viewer.querySelector('.sv-like').click();
  const lib = JSON.parse(w.localStorage.getItem('biipod_lib_guest'));
  assert.equal(lib.liked[0].id,'abcdefghij0');
  assert.equal(lib.history[0].id,'abcdefghij0');
  assert.ok(viewer.querySelector('.sv-like').classList.contains('on'));
  key(w,'Escape');
  await new Promise(r => setTimeout(r, 30));
  assert.equal(viewer.hidden,true);
  assert.equal(w.history.state.page,'feed');
  assert.equal(w.location.search,'');
  assert.equal(y,0);
});

test('Shorts viewer: one broken Short is skipped, a second in a row waits for the viewer', async t => {
  const {w,$} = shortsFeed(t);
  await tick();
  $('videoGrid').querySelector('.short-card').click();
  const fail = () => {
    const frame = $('shortsViewer').querySelector('iframe');
    w.dispatchEvent(new w.MessageEvent('message',{source:frame.contentWindow,origin:'https://www.youtube-nocookie.com',
      data:JSON.stringify({event:'onError',info:150})}));
  };
  fail();
  assert.equal($('shortsViewer').querySelector('.sv-error').hidden,false);
  assert.equal($('shortsViewer').querySelector('.sv-err-open').href,'https://www.youtube.com/shorts/abcdefghij0');
  await new Promise(r => setTimeout(r, 1300));
  assert.equal(shownId($),'abcdefghij1');
  assert.equal($('shortsViewer').querySelector('.sv-error').hidden,true);
  fail();
  await new Promise(r => setTimeout(r, 1300));
  assert.equal($('shortsViewer').querySelector('iframe'),null);
  assert.equal($('shortsViewer').querySelector('.sv-error').hidden,false);
  $('shortsViewer').querySelector('.sv-err-next').click();
  assert.equal(shownId($),'abcdefghij2');
});

test('Shorts viewer: long touchpad inertia after a swipe does not skip a second Short', async t => {
  const {w,$} = shortsFeed(t);
  await tick();
  $('videoGrid').querySelector('.short-card').click();
  const touch = $('shortsViewer').querySelector('.sv-touch');
  wheel(w, touch, 60);
  assert.equal(shownId($),'abcdefghij1');
  for (let i = 0; i < 6; i++) {
    await new Promise(r => setTimeout(r, 100));
    wheel(w, touch, 30);
  }
  assert.equal(shownId($),'abcdefghij1');
  await new Promise(r => setTimeout(r, 650));
  wheel(w, touch, 120);
  assert.equal(shownId($),'abcdefghij2');
});

test('long channel description expands safely and collapses again', async t => {
  const {calls,$} = setup(t,'?c=UCIZu3OHYiHqetVTYDdaLi9g');
  const description = 'Giới thiệu\n'.repeat(100) + '<img src=x>';
  Object.defineProperty($('chDesc'),'scrollHeight',{value:300});
  calls[0].respond({ok:true,json:async()=>({ok:true,channel:{description},items:[]})});
  await tick();
  assert.equal($('chDesc').textContent,description);
  assert.equal($('chDesc').children.length,0);
  assert.equal($('chMore').hidden,false);
  $('chMore').click();
  assert.ok($('chDesc').classList.contains('expanded'));
  $('chMore').click();
  assert.equal($('chMore').getAttribute('aria-expanded'),'false');
});

test('holiday decorations never replace the selected light or dark palette', t => {
  const {w,$}=setup(t);
  const root=w.document.documentElement;
  assert.deepEqual(Array.from($('skinGrid').children,b=>b.value),['light','dark']);
  Object.defineProperty(w.document,'hidden',{value:false});
  for (const skin of ['dark','light']) {
    $('skinGrid').querySelector('[value='+skin+']').click();
    for (const [date,id] of [['2026-12-28T17:00Z','newyear'],['2027-02-06','tet'],['2027-07-21',''],['2027-12-24','noel']]) {
      w.Date=class extends Date { constructor(...args){super(...(args.length?args:[date]));} };
      w.document.dispatchEvent(new w.Event('visibilitychange'));
      assert.equal(root.dataset.holiday,id);
      assert.equal(root.dataset.skin,skin);
      assert.equal(w.localStorage.getItem('biipod.skin'),skin);
      assert.equal(root.style.getPropertyValue('--ornament')==='none',!id);
    }
    $('holidayToggle').click();
    assert.equal(root.dataset.holiday,'');
    assert.equal(w.localStorage.getItem('biipod.holidays'),'off');
    $('holidayToggle').click();
    assert.equal(root.dataset.holiday,'noel');
  }
});

test('101 keeps timestamp and enables next when related videos arrive', async t => {
  const {w,$,calls}=setup(t,'?v=abcdefghij1');
  const source=$('ytPlayerIframe').contentWindow;
  const send=(event,info)=>w.dispatchEvent(new w.MessageEvent('message',{source,origin:'https://www.youtube-nocookie.com',data:{event,info}}));
  send('infoDelivery',{currentTime:23.9});
  send('onError',101);
  assert.match($('playerFrame').querySelector('a').href,/&t=23s$/);
  const next=$('playerFrame').querySelector('.error-next');
  assert.ok(next.hidden);
  calls.find(c=>c.params.get('part')==='main').respond({ok:true,json:async()=>({ok:true,video:{title:'A'},related:[{id:'abcdefghij2',title:'B'}]})});
  await tick();
  assert.equal(next.hidden,false);
  next.click();
  assert.match($('ytPlayerIframe').src,/abcdefghij2/);
});

test('blank submission resets the feed and cancels pending search', async t => {
  const {w,$,calls}=setup(t);
  for (const value of ['   ','']) {
    $('searchInput').value=value;
    $('searchDrop').classList.add('open');
    $('searchForm').dispatchEvent(new w.Event('submit',{cancelable:true}));
    assert.equal($('searchDrop').classList.contains('open'),false);
    assert.equal($('searchInput').value,'');
    assert.equal(w.location.search,'');
    const req=calls.at(-1);
    assert.equal(req.params.get('cat'),'all');
    assert.equal(req.params.has('q'),false);
    assert.equal(req.params.has('type'),false);
    req.reply([{id:'abcdefghij1',title:'Đề xuất mới'}]);
    await tick();
    calls[0].reply([{id:'abcdefghij2',title:'Kết quả cũ'}]);
    calls[1].reply([]);
    await tick();
    assert.match($('videoGrid').textContent,/Đề xuất mới/);
    assert.doesNotMatch($('videoGrid').textContent,/Kết quả cũ/);
  }
});

test('special days, Tet precedence and ordinary days without decorations', t => {
  const {w,$}=setup(t);
  for (const [date,id] of Object.entries({
    '2027-02-12':'tet','2027-02-13':'','2027-02-14':'love',
    '2029-02-14':'tet','2027-03-08':'flowers','2027-04-30':'vietnam',
    '2027-05-01':'vietnam','2027-06-01':'kids','2027-09-01T16:59Z':'',
    '2027-09-01T17:00Z':'vietnam','2027-09-15':'moon','2028-10-03':'moon',
    '2027-10-20':'flowers','2027-10-31':'spooky','2027-11-20':'teachers'
  })) {
    w.Date=class extends Date { constructor(...args){super(...(args.length?args:[date]));} };
    $('skinGrid').firstElementChild.click();
    assert.equal(w.document.documentElement.dataset.holiday,id,date);
  }
});

test('second source keeps the original search cards and interleaves results', async t => {
  const {calls,$}=setup(t);
  calls[1].reply([{id:'bili_v_123',title:'Anime'},{id:'bili_v_456',title:'Film'}]);
  await tick();
  const grid=$('videoGrid');
  const [first,second]=grid.children;
  calls[0].reply([{id:'abcdefghij1',title:'Clip'},{id:'abcdefghij2',title:'Music'}]);
  await tick();
  assert.equal(grid.children[1],first);
  assert.equal(grid.children[3],second);
  assert.match(grid.textContent,/Clip.*Anime.*Music.*Film/s);
});

test('cache reuses only successful searches and expires after one minute', async t => {
  const {calls,$,w}=setup(t);
  const submit=()=>$('searchForm').dispatchEvent(new w.Event('submit',{cancelable:true}));
  calls[0].reply([{id:'abcdefghij1',title:'Clip'}]);
  calls[1].reply(null);
  await tick();
  submit();
  await tick();
  assert.equal(calls.length,3);
  assert.equal(calls[2].params.get('provider'),'bilibili');
  assert.match($('videoGrid').textContent,/Clip/);
  const now=w.Date.now();
  w.Date.now=()=>now+61000;
  submit();
  assert.equal(calls.length,5);
});

test('returning to a category uses cache but changing recommendations bypasses it', async t => {
  const {calls,$,w}=setup(t,'');
  calls[0].reply([{id:'abcdefghij1',title:'First'}]);
  await tick();
  w.document.querySelector('#catChips [data-cat="all"]').click();
  await tick();
  assert.equal(calls.length,1);
  assert.match($('videoGrid').textContent,/First/);
  $('feedActions').querySelector('button').click();
  assert.equal(calls.length,2);
  assert.equal(calls[1].params.get('exclude'),'abcdefghij1');
});

test('web assets use the same release in HTML and the offline cache', () => {
  const html = fs.readFileSync('site/index.html', 'utf8');
  const sw = fs.readFileSync('site/sw.js', 'utf8');
  const version = html.match(/WEB v(\d+)/)[1];
  assert.ok(sw.includes("biipod-shell-v" + version + "'"));
  for (const name of ['styles.css', 'skins.js', 'app.js']) {
    const asset = name + '?v=' + version;
    assert.ok(html.includes('="' + asset + '"'), asset);
    assert.ok(sw.includes("'/" + asset + "'"), asset);
  }
});

test('subscriptions cancel both aggregate and single channel requests on navigation', async t => {
  const {calls,w,$}=setup(t,'');
  w.localStorage.setItem('biipod_lib_guest',JSON.stringify({subs:[{name:'Demo',channelId:'UC1'}],history:[{id:'abcdefghij1',title:'History'}]}));
  w.document.querySelector('[data-nav=subs]').click();
  const batch=calls.at(-1);
  $('subsStrip').children[1].click();
  const single=calls.at(-1);
  w.document.querySelector('[data-nav=history]').click();
  for(const call of [batch,single]){
    assert.ok(call.opts.signal.aborted);
    call.reply([{id:'abcdefghij2',title:'Stale'}]);
  }
  await tick();
  assert.match($('videoGrid').textContent,/History/);
  assert.doesNotMatch($('videoGrid').textContent,/Stale/);
});

test('subscriptions paginate eight channels at a time and skip duplicate videos', async t => {
  const {calls,w,$}=setup(t,'');
  const subs=Array.from({length:10},(_,i)=>({channelId:'UC'+i,name:'Demo '+i}));
  w.localStorage.setItem('biipod_lib_guest',JSON.stringify({subs}));
  w.document.querySelector('[data-nav=subs]').click();
  assert.equal(calls.at(-1).params.get('ids').split(',').length,8);
  const first={id:'abcdefghij1',title:'First'};
  calls.at(-1).reply([first]);
  await tick();
  $('feedActions').lastChild.click();
  assert.equal(calls.at(-1).params.get('ids'),'UC8,UC9');
  calls.at(-1).reply([first,{id:'abcdefghij2',title:'Second'}]);
  await tick();
  assert.equal($('videoGrid').children.length,2);
  assert.match($('videoGrid').textContent,/First.*Second/s);
});

test('queue rows survive next and loop, clear releases rows, viewer is lazy', t => {
  const {w,$}=setup(t,'');
  assert.equal($('shortsViewer'),null);
  const later=[1,2].map(i=>({id:'abcdefghij'+i,title:'Clip '+i}));
  w.localStorage.setItem('biipod_lib_guest',JSON.stringify({later}));
  w.document.querySelector('[data-nav=watchlater]').click();
  $('feedActions').firstChild.click();
  const row=$('queueList').children[1];
  $('qNext').click();
  $('qLoop').click();
  assert.equal($('queueList').querySelector('.playing'),row);
  assert.equal($('queuePos').textContent,'2 / 2');
  $('qClear').click();
  assert.equal($('queueList').children.length,0);
});

test('stale category appears immediately and refreshes for next visit', async t => {
  const {calls,$,w}=setup(t,'');
  const revisit=()=>w.document.querySelector('#catChips [data-cat=all]').click();
  calls[0].reply([{id:'abcdefghij1',title:'Old'}]);
  await tick();
  const now=w.Date.now();
  w.Date.now=()=>now+61000;
  revisit();
  await tick();
  assert.match($('videoGrid').textContent,/Old/);
  calls[1].reply([{id:'abcdefghij2',title:'New'}]);
  await tick();
  revisit();
  await tick();
  assert.equal(calls.length,2);
  assert.match($('videoGrid').textContent,/New/);
});

test('Vietnamese hints match unaccented typing and can be selected with keys', t => {
  const {w, $} = setup(t);
  const input = $('searchInput');
  input.value = 'son tung';
  input.dispatchEvent(new w.Event('input'));
  input.dispatchEvent(new w.KeyboardEvent('keydown', {key:'ArrowDown'}));
  assert.match($('searchDrop').querySelector('.selected').textContent, /Sơn Tùng/);
  input.dispatchEvent(new w.KeyboardEvent('keydown', {key:'Enter'}));
  assert.equal(input.value, 'Sơn Tùng M-TP');
  assert.ok(!$('searchDrop').classList.contains('open'));
});

test('skip remote hints for pasted links or disabled suggestions', async t => {
  const {w, $, calls} = setup(t);
  const count = calls.length;
  for (const value of ['youtu.be/abcd', 'nhac']) {
    if (value === 'nhac') $('onlineHints').click();
    $('searchInput').value = value;
    $('searchInput').dispatchEvent(new w.Event('input'));
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  assert.equal(calls.length, count);
  assert.match($('searchDrop').textContent, /Nhạc/);
});
