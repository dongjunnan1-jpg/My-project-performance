/**
 * 回归：专注背景音「真实录音环境音（Moodist）」+ 多音叠加 + 解码缓冲无缝循环 —— 2026-12-16 更新
 *
 * 用户诉求：
 *   ① 背景音从模拟音换成真实录音环境音（29 种，音源来自 Moodist）；
 *   ② 2026-12-16：支持多个背景音同时叠加播放（点一个加一层、再点关掉这一层），
 *      循环不能有「播完停顿再重播」的卡顿（解码 AudioBuffer + AudioBufferSourceNode.loop）；
 *
 * 断言：
 *   ① 侧栏背景音按钮恰为 29 种，SOUND_TRACKS 表一致；旧模拟音按钮全部移除；
 *   ② 29 个 ./sounds/* 文件都存在、体积/格式正确；
 *   ③ 点「雨声」→ 用 WebAudio AudioBufferSourceNode 循环播放（loop=true、masterGain≈0.6、无元素回退），
 *      进度在走、状态「雨声」、按钮高亮 1 个；
 *   ④ 音量滑杆实时改 masterGain 并持久化（qz_sound_state.volume）；
 *   ⑤ 再点同一按钮 = 关掉该音；点别的音 = 叠加（雨声/篝火/海浪 同时 3 轨在播，再点雨声只关雨声）；
 *   ⑥ 29 种逐一点一遍都能出声（WebAudio 解码循环、进度>0）；
 *   ⑦ 「停止播放」停掉全部并清高亮；
 *   ⑧ 音频缺失时 ⚠️ 提示并复位，不卡死；
 *   ⑨ 番茄钟与背景音互斥，仍可启动/停止；
 *   ⑩ 全程无 JS 运行时报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/ambient-real-audio.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

const ROOT = path.join(__dirname, '..');
const SOUNDS_DIR = path.join(ROOT, 'sounds');
const MIME = { '.html': 'text/html; charset=utf-8', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

const EXPECT = [
  ['rain', '雨声'], ['forest', '森林'], ['campfire', '篝火'], ['waves', '海浪'],
  ['cafe', '咖啡馆'], ['keyboard', '键盘声'], ['white', '白噪音'], ['wind', '风声'],
  ['light-rain', '小雨'], ['heavy-rain', '大雨'], ['rain-on-car-roof', '雨打车顶'],
  ['rain-on-umbrella', '雨打伞'], ['rain-on-tent', '雨打帐篷'], ['rain-on-leaves', '雨打树叶'],
  ['river', '溪流'], ['waterfall', '瀑布'], ['droplets', '雨滴'], ['temple', '寺庙'],
  ['typewriter', '打字机'], ['singing-bowl', '颂钵'], ['train', '火车'],
  ['inside-a-train', '火车车厢内'], ['airplane', '飞机舱内'], ['rowing-boat', '划船'],
  ['binaural-delta', 'Delta'], ['binaural-theta', 'Theta'], ['binaural-alpha', 'Alpha'],
  ['binaural-beta', 'Beta'], ['binaural-gamma', 'Gamma'],
];
const IS_WAV = k => k === 'white' || k.startsWith('binaural-');
const FILE_OF = k => IS_WAV(k) ? (k === 'white' ? 'white.wav' : k + '.wav') : k + '.mp3';
const LEGACY = ['tick', 'brown', 'wave', 'blood', 'bowl', 'lofi', 'piano', 'bamboo', 'birds', 'chime', 'deepnight'];

function startServer() {
  return new Promise(resolve => {
    const srv = http.createServer((req, res) => {
      let u = decodeURIComponent(req.url.split('?')[0]);
      if (u === '/') u = '/index.html';
      const f = path.join(ROOT, u);
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
      const st = fs.statSync(f);
      res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Content-Length': st.size });
      fs.createReadStream(f).pipe(res);
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

async function waitFor(p, fn, timeout = 8000, step = 100) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const v = await p.evaluate(fn);
    if (v) return v;
    await sleep(step);
  }
  return null;
}

(async () => {
  // ① 静态检查：文件都在
  console.log('静态资源');
  for (const [key] of EXPECT) {
    const fn = FILE_OF(key);
    const f = path.join(SOUNDS_DIR, fn);
    const exists = fs.existsSync(f);
    const size = exists ? fs.statSync(f).size : 0;
    let isMp3 = false, isWav = false;
    if (exists) {
      const fd = fs.openSync(f, 'r');
      const buf = Buffer.alloc(12);
      fs.readSync(fd, buf, 0, 12, 0);
      fs.closeSync(fd);
      isMp3 = (buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) || (buf[0] === 0xFF && (buf[1] & 0xE0) === 0xE0);
      isWav = buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE';
    }
    const fmtOk = IS_WAV(key) ? isWav : isMp3;
    check('① sounds/' + fn + ' 存在且格式正确（' + (IS_WAV(key) ? 'WAV 无损' : 'MP3') + '）', exists && size > 50000 && fmtOk, exists ? (size + ' B, ok=' + fmtOk) : '缺失');
  }

  const srv = await startServer();
  const APP = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const b = await chromium.launch({ channel: 'chrome' });
  const ctx = await b.newContext({ viewport: { width: 1200, height: 900 } });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1500);
  await p.evaluate(() => { if (typeof openSidebar === 'function') openSidebar(); });
  await sleep(300);

  // ① 按钮清单
  const btns = await p.$$eval('#sidebar button[data-snd]', els => els.map(e => ({ k: e.dataset.snd, t: e.textContent.trim() })));
  const gotKeys = btns.map(x => x.k).sort();
  const wantKeys = EXPECT.map(x => x[0]).sort();
  check('① 背景音按钮恰为 ' + EXPECT.length + ' 种真实环境音', JSON.stringify(gotKeys) === JSON.stringify(wantKeys), gotKeys.join(','));
  check('① 按钮文案含对应中文名', EXPECT.every(([k, n]) => { const b2 = btns.find(x => x.k === k); return b2 && b2.t.includes(n); }), btns.map(x => x.t).join(' / '));
  const legacyHits = await p.evaluate((ls) => ls.filter(k => document.querySelector('#sidebar button[data-snd="' + k + '"]')), LEGACY);
  check('① 旧代码模拟音按钮已全部移除', legacyHits.length === 0, legacyHits.join(','));
  const tracks = await p.evaluate(() => Object.keys(window.SOUND_TRACKS || {}).sort());
  check('① SOUND_TRACKS 表与按钮一致', JSON.stringify(tracks) === JSON.stringify(wantKeys), tracks.join(','));

  // ③ 点雨声
  await p.locator('#sidebar button[data-snd="rain"]').click();
  const loaded1 = await waitFor(p, () => !!(soundTracks.rain && soundTracks.rain.source), 8000);
  await waitFor(p, () => Math.abs(window.__soundDebug('rain').masterGain - 0.6) < 0.03, 3000);
  await sleep(150);
  const st1 = await p.evaluate(() => ({
    dbg: window.__soundDebug('rain'),
    playing: isSoundPlaying, type: currentSoundType,
    status: (document.getElementById('sidebarStatus') || {}).textContent || '',
    onCount: document.querySelectorAll('#sidebar button[data-snd].snd-on').length,
    rainOn: document.querySelector('#sidebar button[data-snd="rain"]').classList.contains('snd-on'),
  }));
  check('③ 点击后用解码缓冲循环播放（WebAudio true / loop=true / 无元素回退 / 正在播）',
    !!loaded1 && st1.dbg.webAudio === true && st1.dbg.loop === true && st1.dbg.paused === false && st1.dbg.hasEl === false, JSON.stringify(st1.dbg));
  check('③ 播放进度在走（ct > 0.15s）', st1.dbg.ct > 0.15, String(st1.dbg.ct));
  check('③ 状态栏显示「雨声」、按钮高亮且只有一个高亮', st1.status === '雨声' && st1.onCount === 1 && st1.rainOn, st1.status + ' / ' + st1.onCount);
  check('③ 内部状态 isSoundPlaying/currentSoundType 正确', st1.playing === true && st1.type === 'rain', st1.type);
  check('③ 默认音量 = 0.6（WebAudio 每轨 masterGain）', Math.abs(st1.dbg.masterGain - 0.6) < 0.03, JSON.stringify({ master: st1.dbg.masterGain }));

  // ④ 音量滑杆
  await p.evaluate(() => setSoundVolume(30));
  await sleep(200);
  const vol = await p.evaluate(() => ({
    master: window.__soundDebug('rain').masterGain,
    label: document.getElementById('sidebarVolumeLabel').textContent,
    saved: JSON.parse(localStorage.getItem('qz_sound_state') || '{}').volume,
  }));
  check('④ 音量滑杆实时改 masterGain（0.30，iOS 也生效）', Math.abs(vol.master - 0.3) < 0.02 && vol.label === '30%', JSON.stringify(vol));
  check('④ 音量持久化到 qz_sound_state', Math.abs(vol.saved - 0.3) < 0.01, String(vol.saved));
  await p.evaluate(() => setSoundVolume(60));
  await sleep(150);

  // ⑤ 再点同一按钮 = 关掉该音
  await p.locator('#sidebar button[data-snd="rain"]').click();
  await sleep(450);
  const st2 = await p.evaluate(() => ({
    playing: isSoundPlaying, type: currentSoundType, count: window.__soundDebug().count,
    status: (document.getElementById('sidebarStatus') || {}).textContent || '',
    onCount: document.querySelectorAll('#sidebar button[data-snd].snd-on').length,
  }));
  check('⑤ 再点同按钮＝关闭该音（轨清空、高亮清零、状态已停止）', st2.playing === false && st2.type === '' && st2.count === 0 && st2.onCount === 0 && /停止/.test(st2.status), JSON.stringify(st2));

  // ⑤ 叠加：篝火 → 海浪（多音同时播放）
  await p.locator('#sidebar button[data-snd="campfire"]').click();
  await waitFor(p, () => !!(soundTracks.campfire && soundTracks.campfire.source), 8000);
  await p.locator('#sidebar button[data-snd="waves"]').click();
  await waitFor(p, () => !!(soundTracks.waves && soundTracks.waves.source), 8000);
  await sleep(500);
  const st3 = await p.evaluate(() => ({
    dbg: window.__soundDebug(),
    type: currentSoundType,
    status: (document.getElementById('sidebarStatus') || {}).textContent || '',
    on: Array.from(document.querySelectorAll('#sidebar button[data-snd].snd-on')).map(x => x.dataset.snd).sort(),
    order: soundTrackOrder.slice(),
    ct: window.__soundDebug().tracks.map(t => t.ct),
  }));
  check('⑤ 叠加播放：篝火 + 海浪 同时 2 轨在播（各为 WebAudio 解码循环）',
    st3.type === 'waves' && st3.dbg.count === 2 && st3.order.join(',') === 'campfire,waves' &&
    st3.dbg.tracks.every(t => t.webAudio && t.loop && !t.paused && t.ct > 0.25) && st3.ct.every(x => x > 0.25),
    JSON.stringify({ order: st3.order, ct: st3.ct, tracks: st3.dbg.tracks }));
  check('⑤ 叠加后状态栏显示叠加 2 种、两个按钮同时高亮', /叠加 2 种/.test(st3.status) && /篝火/.test(st3.status) && /海浪/.test(st3.status) && st3.on.join(',') === 'campfire,waves', st3.status + ' / ' + st3.on.join(','));
  // 再点篝火只关掉篝火，海浪继续
  await p.locator('#sidebar button[data-snd="campfire"]').click();
  await sleep(450);
  const st3b = await p.evaluate(() => ({
    dbg: window.__soundDebug(), status: (document.getElementById('sidebarStatus') || {}).textContent || '',
    on: Array.from(document.querySelectorAll('#sidebar button[data-snd].snd-on')).map(x => x.dataset.snd),
  }));
  check('⑤ 再点篝火只关闭该轨，海浪继续播', st3b.dbg.count === 1 && st3b.dbg.tracks[0].type === 'waves' && st3b.dbg.tracks[0].paused === false && st3b.on.length === 1 && st3b.on[0] === 'waves' && /海浪/.test(st3b.status), JSON.stringify(st3b));
  await p.evaluate(() => stopAllSounds());
  await sleep(250);

  // ⑥ 29 种逐一点一遍都能出声（每次先清空避免叠加）
  const playResults = {};
  for (const [key, name] of EXPECT) {
    await p.evaluate(() => stopAllSounds());
    await sleep(120);
    await p.locator('#sidebar button[data-snd="' + key + '"]').click();
    const ok = await waitFor(p, `!!(soundTracks['${key}'] && soundTracks['${key}'].source && Math.abs(window.__soundDebug('${key}').masterGain - 0.6) < 0.04)`, 12000);
    await sleep(300);
    const r = await p.evaluate((k) => {
      const d = window.__soundDebug(k);
      return {
        type: currentSoundType, playing: isSoundPlaying,
        dbg: d,
        status: (document.getElementById('sidebarStatus') || {}).textContent || '',
        on: Array.from(document.querySelectorAll('#sidebar button[data-snd].snd-on')).map(x => x.dataset.snd),
      };
    }, key);
    playResults[key] = { ok: !!ok, type: r.type, ct: r.dbg.ct, webAudio: r.dbg.webAudio, loop: r.dbg.loop, hasEl: r.dbg.hasEl, paused: r.dbg.paused, status: r.status, on: r.on, dur: r.dbg.duration, playing: r.playing };
  }
  const allOk = EXPECT.every(([k, n]) => playResults[k].ok && playResults[k].playing && playResults[k].type === k && playResults[k].ct > 0.15 && playResults[k].webAudio === true && playResults[k].loop === true && playResults[k].hasEl === false && playResults[k].paused === false && playResults[k].status === n && playResults[k].on.length === 1 && playResults[k].on[0] === k);
  check('⑥ ' + EXPECT.length + ' 种环境音逐一点击都能出声（解码循环 / 状态名 / 高亮一致）', allOk, JSON.stringify(Object.fromEntries(EXPECT.map(([k]) => [k, playResults[k].ct + 's/' + playResults[k].status + (playResults[k].ok ? '' : '/LOADFAIL')]))));

  // ⑦ 停止播放按钮
  await p.locator('#sidebarStopAll').click();
  await sleep(400);
  const st4 = await p.evaluate(() => ({
    playing: isSoundPlaying, type: currentSoundType, count: window.__soundDebug().count,
    status: (document.getElementById('sidebarStatus') || {}).textContent || '',
    onCount: document.querySelectorAll('#sidebar button.snd-on').length,
  }));
  check('⑦ 停止播放：状态复位、无高亮、无残留轨', st4.playing === false && st4.type === '' && st4.count === 0 && st4.onCount === 0 && /停止/.test(st4.status), JSON.stringify(st4));

  // ⑧ 音频缺失时的处理
  await p.evaluate(() => { window.__origRain = SOUND_TRACKS.rain.file; SOUND_TRACKS.rain.file = 'sounds/__missing__.mp3'; });
  await p.locator('#sidebar button[data-snd="rain"]').click();
  const failed = await waitFor(p, () => /无法播放/.test((document.getElementById('sidebarStatus') || {}).textContent || '') && !soundTracks.rain, 8000);
  const st5 = await p.evaluate(() => ({
    playing: isSoundPlaying, type: currentSoundType, count: window.__soundDebug().count,
    status: (document.getElementById('sidebarStatus') || {}).textContent || '',
    onCount: document.querySelectorAll('#sidebar button.snd-on').length,
  }));
  await p.evaluate(() => { SOUND_TRACKS.rain.file = window.__origRain; });
  check('⑧ 文件加载失败：提示 ⚠️ 且状态复位，不卡死在播放中', !!failed && st5.playing === false && st5.type === '' && st5.count === 0 && st5.onCount === 0 && /无法播放/.test(st5.status), st5.status);

  // ⑨ 番茄钟仍可用（唯一保留的 Web Audio 计时器），与叠加背景音互斥
  await p.locator('#sidebar button[data-snd="wind"]').click();
  await waitFor(p, () => !!(soundTracks.wind && soundTracks.wind.source), 8000);
  await sleep(300);
  await p.evaluate(() => playSound('pomodoro'));
  await sleep(700);
  const pomo = await p.evaluate(() => ({
    type: currentSoundType, playing: isSoundPlaying, count: window.__soundDebug().count,
    status: (document.getElementById('sidebarStatus') || {}).textContent || '',
    time: document.getElementById('pomodoroTime').textContent,
  }));
  check('⑨ 启动番茄钟会停掉环境音并显示计时', pomo.type === 'pomodoro' && pomo.playing === true && pomo.count === 0 && pomo.status === '番茄钟' && /^\d\d:\d\d$/.test(pomo.time), JSON.stringify(pomo));
  await p.evaluate(() => stopAllSounds());
  await sleep(300);
  const pomo2 = await p.evaluate(() => ({
    type: currentSoundType, playing: isSoundPlaying,
    time: document.getElementById('pomodoroTime').textContent,
    cardCls: document.getElementById('pomodoroCard').className,
  }));
  check('⑨ 停止番茄钟后状态复位、计时归零', pomo2.type === '' && pomo2.playing === false && pomo2.time.startsWith('25:00'), JSON.stringify(pomo2));

  // ⑩ 错误
  check('⑩ 全程无 JS 运行时报错', errs.length === 0, errs.slice(0, 3).join(' ;; '));

  await b.close();
  srv.close();
  console.log(fails === 0 ? '\n🎉 全部通过' : '\n💥 ' + fails + ' 项未通过');
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
