import test from 'node:test';
import assert from 'node:assert/strict';
import {onRequestGet as search} from '../functions/api/search.js';
import {onRequestGet as trending} from '../functions/api/trending.js';

const ctx = path => ({request:new Request('https://biipod.pages.dev/api/' + path)});

test('upstream failures must not look like empty searches or recommendations', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response('', {status:403}));
  for (const provider of ['youtube','bilibili']) {
    const response = await search(ctx('search?q=programming&provider=' + provider));
    assert.equal(response.status,502);
  }
  for (const cat of ['all','all&type=channel','bilibili']) {
    const response = await trending(ctx('trending?cat=' + cat));
    assert.equal(response.status,502);
    assert.match((await response.json()).error,/đề xuất/);
  }
});

test('empty results and direct URLs remain valid', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({code:0,data:[]}));
  for (const provider of ['youtube','bilibili']) {
    const response = await search(ctx('search?q=habine&provider=' + provider));
    assert.equal(response.status,200);
    assert.deepEqual((await response.json()).items,[]);
  }
  const response = await search(ctx('search?q=https://youtu.be/abcdefghijk'));
  assert.equal((await response.json()).directVideoId,'abcdefghijk');
});

test('partial upstream failure preserves valid responses', async t => {
  let n = 0;
  t.mock.method(globalThis, 'fetch', async () => ++n === 1
    ? Response.json({data:[{title:'Anime',aid:123,cover:'https://example.org/a.jpg'}]})
    : new Response('', {status:403}));
  const response = await trending(ctx('trending?cat=bilibili'));
  assert.equal((await response.json()).items[0].id,'bili_v_123');
});

import {onRequestGet as video} from '../functions/api/video.js';
test('main YouTube response skips stream extraction', async t => {
  const urls = [];
  t.mock.method(globalThis,'fetch',async url => {
    urls.push(url);
    return Response.json({});
  });
  const response = await video(ctx('video?part=main&id=abcdefghij1'));
  assert.equal(response.status,200);
  assert.equal(urls.length,1);
  assert.match(urls[0],/v1\/next/);
});
test('main Bilibili response skips recommendation requests', async t => {
  const urls = [];
  t.mock.method(globalThis,'fetch',async url => {
    urls.push(url);
    return Response.json({data:{}});
  });
  await video(ctx('video?part=main&id=bili_v_123'));
  assert.equal(urls.length,2);
  assert.match(urls[0],/playurl/);
  assert.match(urls[1],/ugc\/detail/);
});

test('public search preserves live filter and reads primary results', async t => {
  const primaryContents = [{videoRenderer:{videoId:'abcdefghij2',title:{simpleText:'Clip'}}},{videoRenderer:{videoId:'abcdefghij1',title:{simpleText:'Live'},badges:['LIVE']}}];
  const data = {contents:{twoColumnSearchResultsRenderer:{primaryContents}}};
  const urls = [];
  t.mock.method(globalThis,'fetch', async url => {
    urls.push(new URL(url));
    return new Response('<script>var ytInitialData = '+JSON.stringify(data)+';</script>');
  });
  const response = await trending(ctx('trending?cat=all&type=live'));
  assert.equal((await response.json()).items[0].isLive,true);
  assert.equal(urls.length,2);
  assert.ok(urls.every(u => u.searchParams.get('sp') && u.searchParams.get('search_query')));
});

test('unexpected page falls back to API', async t => {
  t.mock.method(globalThis,'fetch',async url => url.includes('/results?')
    ? new Response('unavailable') : Response.json({videoRenderer:{videoId:'abcdefghij1',title:{simpleText:'Clip'}}}));
  const response = await search(ctx('search?q=habine'));
  assert.equal((await response.json()).items[0].title,'Clip');
});

import {onRequestGet as channel} from '../functions/api/channel.js';
const shortCard = {shortsLockupViewModel:{
  onTap:{innertubeCommand:{reelWatchEndpoint:{videoId:'8cW9u52piFw'}}},
  overlayMetadata:{primaryText:{content:'Mic'},secondaryText:{content:'25 lượt xem'}}
}};
const mixed = [shortCard, shortCard, {videoRenderer:{videoId:'abcdefghij1',title:{simpleText:'Regular'}}}];
const youtubePage = contents => new Response('<script>var ytInitialData = '+JSON.stringify({contents})+';</script>');

test('Shorts feed and search exclude regular videos and duplicates', async t => {
  const urls = [];
  t.mock.method(globalThis,'fetch',async url=>{
    urls.push(new URL(url));
    return youtubePage({twoColumnSearchResultsRenderer:{primaryContents:mixed}});
  });
  for (const response of [await search(ctx('search?q=anhktay&type=shorts')),await trending(ctx('trending?type=shorts'))]) {
    const {items} = await response.json();
    assert.deepEqual(items.map(x=>x.id),['8cW9u52piFw']);
    assert.ok(items[0].isShort);
  }
  assert.ok(urls.every(u=>u.searchParams.get('sp')==='EgIQCQ=='));
});

test('channel Shorts do not include recommendations after a redirect to Home', async t => {
  let title = 'Home';
  t.mock.method(globalThis,'fetch',async ()=> youtubePage({twoColumnBrowseResultsRenderer:{
    tabs:[{tabRenderer:{selected:true,title,content:mixed}}]
  }}));
  const id = 'UCIZu3OHYiHqetVTYDdaLi9g';
  const request = ctx('channel?id='+id+'&tab=shorts');
  assert.deepEqual((await (await channel(request)).json()).items,[]);
  title = 'Shorts';
  assert.equal((await (await channel(request)).json()).items[0].channelId,id);
});

import {onRequestGet as videoApi} from '../functions/api/video.js';

test('known Bilibili IDs can start without metadata or recommendation requests', async t => {
  const paths = [];
  t.mock.method(globalThis,'fetch',async url=>{
    paths.push(new URL(url).pathname);
    return Response.json({data:{title:'Clip',playurl:{video:[{
      video_resource:{url:'https://cdn.bilivideo.com/sample.mp4',quality:64}
    }]}}});
  });
  for (const id of ['bili_v_123','bili_p_123_456']) {
    const data = await (await videoApi(ctx('video?part=play&id='+id))).json();
    assert.equal(data.streams.ok,true);
    assert.equal(paths.length,1);
    assert.match(paths.pop(),/playurl$/);
  }
  const detail = await (await videoApi(ctx('video?part=details&id=bili_v_123'))).json();
  assert.equal(detail.video.title,'Clip');
  assert.equal(paths.length,1);
  assert.match(paths.pop(),/ugc\/detail$/);
});

test('YouTube Mix (RD…) playlists are read from the watch panel, normal playlists still use browse', async t => {
  const {onRequestGet: playlist} = await import('../functions/api/playlist.js');
  const bodies = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const body = JSON.parse(opts.body);
    bodies.push({url:String(url), body});
    if (String(url).includes('/next')) return Response.json({contents:{twoColumnWatchNextResults:{playlist:{playlist:{
      title:'Danh sách kết hợp – Donald Gold',
      contents:[
        {playlistPanelVideoRenderer:{videoId:'abcdefghij1',title:{simpleText:'ADAMN'},lengthText:{simpleText:'3:20'},
          shortBylineText:{runs:[{text:'Donald Gold',navigationEndpoint:{browseEndpoint:{browseId:'UC1'}}}]}}},
        {playlistPanelVideoRenderer:{videoId:'abcdefghij2',title:{runs:[{text:'BCDBL'}]},shortBylineText:{runs:[{text:'Donald Gold'}]}}},
        {playlistPanelVideoRenderer:{videoId:'abcdefghij1',title:{simpleText:'trùng'}}}
      ]}}}}});
    return Response.json({contents:{}});
  });
  const mix = await (await playlist(ctx('playlist?list=RDEM689N_7Bav8mhmG2QBsDwGg'))).json();
  assert.equal(mix.ok,true);
  assert.equal(mix.isMix,true);
  assert.equal(mix.title,'Danh sách kết hợp – Donald Gold');
  assert.deepEqual(mix.items.map(x => [x.id, x.title, x.author, x.duration, x.channelId]),
    [['abcdefghij1','ADAMN','Donald Gold','3:20','UC1'],['abcdefghij2','BCDBL','Donald Gold','','']]);
  assert.equal(bodies[0].body.playlistId,'RDEM689N_7Bav8mhmG2QBsDwGg');
  assert.equal(bodies[0].body.videoId,undefined);
  await playlist(ctx('playlist?list=RDdQw4w9WgXcQ'));
  assert.equal(bodies.at(-1).body.videoId,'dQw4w9WgXcQ');
  await playlist(ctx('playlist?list=PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI'));
  assert.match(bodies.at(-1).url,/\/browse/);
  assert.equal(bodies.at(-1).body.browseId,'VLPLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI');
});

test('mobile search keeps Vietnamese query and filters when desktop search fails', async t => {
  const urls = [];
  t.mock.method(globalThis, 'fetch', async url => {
    urls.push(new URL(url));
    if (urls.length === 1) return new Response('', {status:403});
    return youtubePage({sectionListRenderer:{contents:mixed}});
  });
  const response = await search(ctx('search?q=m%E1%BA%AFt+to%C3%A1n&type=shorts'));
  assert.equal((await response.json()).items[0].id,'8cW9u52piFw');
  assert.deepEqual(urls.map(u => u.hostname), ['www.youtube.com','m.youtube.com']);
  assert.equal(urls[1].searchParams.get('search_query'), 'mắt toán');
  assert.ok(urls[1].searchParams.get('sp'));
  assert.equal(urls[0].search, urls[1].search);
});

test('channel and main video keep long multiline descriptions', async t => {
  const description = 'Giới thiệu kênh\n'.repeat(210) + 'Hết';
  t.mock.method(globalThis,'fetch',async () => Response.json({
    metadata:{channelMetadataRenderer:{description}},
    videoSecondaryInfoRenderer:{attributedDescription:{content:description}}
  }));
  const ch = await channel(ctx('channel?id=UCIZu3OHYiHqetVTYDdaLi9g'));
  const clip = await videoApi(ctx('video?id=abcdefghij1&part=main'));
  assert.equal((await ch.json()).channel.description,description);
  assert.equal((await clip.json()).video.description,description);
});

test('home can respond with 12 unique videos while a second source is pending', {timeout:2500}, async t => {
  let calls=0;
  const primaryContents=Array.from({length:12},(_,i)=>({videoRenderer:{
    videoId:'abcdefghij'+i.toString(16), title:{simpleText:'Clip '+i}
  }}));
  const data={contents:{twoColumnSearchResultsRenderer:{primaryContents}}};
  t.mock.method(globalThis,'fetch',async () => {
    if (++calls===2) return new Promise(()=>{});
    return new Response('<script>var ytInitialData = '+JSON.stringify(data)+';</script>');
  });
  const response=await trending(ctx('trending?cat=all'));
  assert.equal((await response.json()).items.length,12);
  assert.equal(calls,2);
});
