/**
 * 回归：背景音「多音叠加 + 音量真实生效 + 真正无缝循环 + 停止键 28px」（2026-12-16）
 *
 * 用户诉求：
 *   A. 多个背景音可以叠加一起播放（像 Moodist 官网那样：点一个加一层、再点关掉那一层）；
 *   B. 音量调节真实生效（iOS 上 <audio>.volume 只读 → WebAudio Gain）；
 *   C. 循环不能有「播完立刻重播」的停顿卡顿 → 解码成 AudioBuffer 后用 AudioBufferSourceNode.loop
 *      在音频线程样本级循环（不重建 source、不重新 play、无任何静音空档）；
 *   D. 停止播放键高度 28px。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/sound-seamless-volume.check.js
 */
const { chromium, webkit, devices } = require('playwright');
const path = require('node:path');
const http = require('node:http');
const fs = require('node:fs');

const ROOT = path.join(__dirname, '..');
const MIME = { '.html': 'text/html; charset=utf-8', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.css': 'text/css' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
function check(name, ok, info) {
  results.push({ name, ok });
  console.log((ok ? '  ok   ' : '  FAIL ') + name + (info !== undefined && !ok ? '  → ' + JSON.stringify(info) : ''));
}

function startServer() {
  return new Promise(resolve => {
    const srv = http.createServer((req, res) => {
      let u = decodeURIComponent(req.url.split('?')[0]);
      if (u === '/') u = '/index.html';
      const f = path.join(ROOT, u);
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
      const st = fs.statSync(f);
      const range = req.headers.range;
      if (range) {
        const m = /bytes=(\d*)-(\d*)/.exec(range) || [];
        const start = m[1] ? parseInt(m[1], 10) : 0;
        const end = m[2] ? parseInt(m[2], 10) : st.size - 1;
        res.writeHead(206, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1 });
        fs.createReadStream(f, { start, end }).pipe(res);
      } else {
        res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Content-Length': st.size });
        fs.createReadStream(f).pipe(res);
      }
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

async function waitFor(p, fn, timeout = 6000, step = 100) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const v = await p.evaluate(fn);
    if (v) return v;
    await sleep(step);
  }
  return null;
}

async function runCase(label, srv, launcher, launchOpts, ctxOpts) {
  console.log('\n[' + label + ']');
  const port = srv.address().port;
  const APP = 'http://127.0.0.1:' + port + '/index.html';
  const b = await launcher.launch(launchOpts);
  const ctx = await b.newContext(ctxOpts);
  await ctx.addInitScript(() => {
    window.__srcStarts = [];
    window.__srcStops = [];
    try {
      const P = window.AudioBufferSourceNode && window.AudioBufferSourceNode.prototype;
      if (P && P.start && !P.__wrapPlay) {
        const os = P.start, ot = P.stop;
        P.start = function () { window.__srcStarts.push({ t: performance.now(), loop: this.loop }); return os.apply(this, arguments); };
        P.stop = function () { window.__srcStops.push(performance.now()); return ot.apply(this, arguments); };
        P.__wrapPlay = true;
      }
    } catch (e) {}
  });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(String(e)));
  p.on('dialog', async d => { try { await d.dismiss(); } catch (e) {} });
  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1500);
  await p.evaluate(() => openSidebar());
  await sleep(500);

  // 停止键高度 28px
  const stopH = await p.evaluate(() => {
    const r = document.getElementById('sidebarStopAll').getBoundingClientRect();
    return { h: +r.height.toFixed(1), w: +r.width.toFixed(1) };
  });
  check(label + ' D 停止播放键高度 28px', Math.abs(stopH.h - 28) <= 0.6 && stopH.w > 150, stopH);

  // A 播放单轨「雨声」
  await p.evaluate(() => { window.__srcStarts.length = 0; });
  await p.locator('#sidebar button[data-snd="rain"]').click();
  const loaded = await waitFor(p, () => !!(soundTracks.rain && soundTracks.rain.source), 8000);
  await waitFor(p, () => Math.abs(window.__soundDebug('rain').masterGain - 0.6) < 0.03, 3000);
  await sleep(150);
  const one = await p.evaluate(() => ({
    dbg: window.__soundDebug('rain'),
    playing: isSoundPlaying, type: currentSoundType,
    status: (document.getElementById('sidebarStatus') || {}).textContent || '',
    on: Array.from(document.querySelectorAll('#sidebar button[data-snd].snd-on')).map(x => x.dataset.snd),
    starts: window.__srcStarts.length,
  }));
  check(label + ' A1 单轨走解码缓冲无缝循环（WebAudio true / loop=true / 元素回退未用 / masterGain≈0.6）',
    !!loaded && one.playing && one.type === 'rain' && one.dbg.webAudio === true && one.dbg.loop === true &&
    one.dbg.hasEl === false && Math.abs(one.dbg.masterGain - 0.6) < 0.03 && one.dbg.paused === false &&
    one.dbg.duration > 30 && one.dbg.sampleRate > 8000,
    one);
  check(label + ' A2 单轨只创建一个 AudioBufferSourceNode，按钮高亮 1 个', one.starts === 1 && one.on.length === 1 && one.on[0] === 'rain', { starts: one.starts, on: one.on });
  check(label + ' A3 状态栏显示「雨声」', /雨声/.test(one.status) && !/叠加/.test(one.status), one.status);

  // B 拖音量滑杆到 25%（真实 input 事件）
  await p.evaluate(() => {
    const s = document.getElementById('sidebarVolume');
    s.value = '25';
    s.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await sleep(250);
  const bvol = await p.evaluate(() => ({
    master: window.__soundDebug('rain').masterGain,
    label: document.getElementById('sidebarVolumeLabel').textContent,
    saved: JSON.parse(localStorage.getItem('qz_sound_state') || '{}').volume,
  }));
  check(label + ' B1 滑杆 25% → 每轨 masterGain 0.25、label 与存档同步',
    Math.abs(bvol.master - 0.25) < 0.02 && bvol.label === '25%' && Math.abs(bvol.saved - 0.25) < 0.01, bvol);
  await p.evaluate(() => {
    const s = document.getElementById('sidebarVolume');
    s.value = '60';
    s.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await sleep(200);

  // C 无缝循环：用连续正弦缓冲建一条轨，loopEnd=0.35s 连续跨 6+ 次循环采样 RMS → 不允许出现静音空档
  const seam = await p.evaluate(async () => {
    stopAllSounds();
    await new Promise(r => setTimeout(r, 150));
    const ctx = getSoundContext(true);
    const buf = ctx.createBuffer(1, Math.round(ctx.sampleRate * 1.2), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.sin(2 * Math.PI * 440 * i / ctx.sampleRate) * 0.7;
    const track = { type: '__tone', tr: { name: '测试音' }, ctx: ctx, gain: null, source: null, buffer: null, el: null, webAudioOn: false, loading: true, stopped: false, failed: false, startedAt: 0, fadeTimer: null };
    soundTracks.__tone = track;
    soundTrackOrder.push('__tone');
    isSoundPlaying = true; currentSoundType = '__tone';
    window.__srcStarts.length = 0;
    _startBufferSoundTrack(track, buf);
    await new Promise(r => setTimeout(r, 450)); // 等淡入完成
    track.source.loopStart = 0;
    track.source.loopEnd = 0.35;               // 每 0.35s 回卷一次，2.4s 跨 6 次以上
    const an = ctx.createAnalyser(); an.fftSize = 2048; track.gain.connect(an);
    const ad = new Uint8Array(an.fftSize);
    await new Promise(r => setTimeout(r, 150)); // 等 analyser 接入后完成首个渲染量子（否则首帧全 0）
    const samples = []; let minRms = 1, run = 0, maxRun = 0;
    const t0 = performance.now();
    const ct0 = ctx.currentTime - track.startedAt;
    while (performance.now() - t0 < 2400) {
      an.getByteTimeDomainData(ad);
      let s = 0; for (let i = 0; i < ad.length; i++) { const x = (ad[i] - 128) / 128; s += x * x; }
      const rms = Math.sqrt(s / ad.length);
      samples.push(rms); if (rms < minRms) minRms = rms;
      if (rms < 0.05) { run++; if (run > maxRun) maxRun = run; } else run = 0;
      await new Promise(r => setTimeout(r, 20));
    }
    const ct1 = ctx.currentTime - track.startedAt;
    const sameSource = track.source === soundTracks.__tone.source;
    const res = {
      minRms: +minRms.toFixed(4), maxRunMs: maxRun * 20, n: samples.length,
      starts: window.__srcStarts.length, sameSource, loop: track.source.loop, loopEnd: track.source.loopEnd,
      ctAdvance: +(ct1 - ct0).toFixed(2), gain: +track.gain.gain.value.toFixed(2)
    };
    an.disconnect();
    stopAllSounds();
    await new Promise(r => setTimeout(r, 150));
    return res;
  });
  check(label + ' C1 连续音频循环 6+ 次无静音空档（最小 RMS 保持，无静音采样段）',
    seam.n > 60 && seam.minRms > 0.08 && seam.maxRunMs === 0 && seam.loop === true, seam);
  check(label + ' C2 循环期间不重建 source、不重新 start、时间轴连续推进',
    seam.starts === 1 && seam.sameSource === true && seam.ctAdvance > 1.8, seam);

  // E 多音叠加：雨声 + 篝火 + 海浪 同时播放
  await p.evaluate(() => { window.__srcStarts.length = 0; window.__srcStops.length = 0; });
  for (const k of ['rain', 'campfire', 'waves']) {
    await p.locator('#sidebar button[data-snd="' + k + '"]').click();
    const ok = await waitFor(p, `!!(soundTracks['${k}'] && soundTracks['${k}'].source)`, 8000);
    if (!ok) console.log('    warn: ' + k + ' not loaded in time');
  }
  await sleep(700);
  const three = await p.evaluate(() => ({
    dbg: window.__soundDebug(),
    playing: isSoundPlaying, type: currentSoundType,
    status: (document.getElementById('sidebarStatus') || {}).textContent || '',
    on: Array.from(document.querySelectorAll('#sidebar button[data-snd].snd-on')).map(x => x.dataset.snd).sort(),
    order: soundTrackOrder.slice(),
    starts: window.__srcStarts.length,
    gains: window.__soundDebug().tracks.map(t => t.masterGain),
    ct: window.__soundDebug().tracks.map(t => t.ct),
  }));
  check(label + ' E1 三音叠加同时播放（3 条独立轨、均 WebAudio 在播、各有一条 source）',
    three.dbg.count === 3 && three.playing === true && three.type === 'waves' &&
    three.order.join(',') === 'rain,campfire,waves' && three.dbg.tracks.every(t => t.webAudio && !t.paused && t.loop) &&
    three.starts === 3 && three.ct.every(x => x > 0.3),
    { count: three.dbg.count, order: three.order, starts: three.starts, tracks: three.dbg.tracks });
  check(label + ' E2 声明顺序保持（先点的雨声仍在播，不被后点顶掉），每轨音量均 0.6',
    three.dbg.tracks[0].type === 'rain' && three.dbg.tracks[0].ct > 1.0 && three.gains.every(g => Math.abs(g - 0.6) < 0.03),
    { gains: three.gains, first: three.dbg.tracks[0] });
  check(label + ' E3 三个按钮同时高亮、状态栏显示叠加 3 种',
    three.on.join(',') === 'campfire,rain,waves' && /叠加 3 种/.test(three.status) && /雨声/.test(three.status) && /篝火/.test(three.status) && /海浪/.test(three.status),
    { on: three.on, status: three.status });

  // 叠加时改音量：三轨一并生效
  await p.evaluate(() => setSoundVolume(35));
  await sleep(200);
  const vols = await p.evaluate(() => window.__soundDebug().tracks.map(t => t.masterGain));
  check(label + ' E4 叠加状态下音量滑杆同时作用于全部 3 轨（0.35）', vols.length === 3 && vols.every(v => Math.abs(v - 0.35) < 0.02), vols);
  await p.evaluate(() => setSoundVolume(60));
  await sleep(150);

  // F 点掉其中一个（雨声）只关闭该轨，其余两轨不受影响继续播
  const before = await p.evaluate(() => {
    const t = soundTracks.campfire; return { srcMark: !!t.source, startedAt: t.startedAt };
  });
  await p.locator('#sidebar button[data-snd="rain"]').click();
  await sleep(500);
  const two = await p.evaluate(() => ({
    dbg: window.__soundDebug(),
    status: (document.getElementById('sidebarStatus') || {}).textContent || '',
    on: Array.from(document.querySelectorAll('#sidebar button[data-snd].snd-on')).map(x => x.dataset.snd).sort(),
    order: soundTrackOrder.slice(),
    playing: isSoundPlaying, type: currentSoundType,
    campfireStartedAt: soundTracks.campfire ? soundTracks.campfire.startedAt : null,
    campfireSrc: !!(soundTracks.campfire && soundTracks.campfire.source),
  }));
  check(label + ' F1 再点雨声仅移除该轨（剩篝火+海浪 2 轨继续播，高亮 2 个）',
    two.dbg.count === 2 && two.order.join(',') === 'campfire,waves' && two.on.join(',') === 'campfire,waves' &&
    two.playing === true && two.type === 'waves' && two.dbg.tracks.every(t => !t.paused && t.ct > 0.5),
    { count: two.dbg.count, order: two.order, on: two.on, tracks: two.dbg.tracks });
  check(label + ' F2 其余轨不被重建（篝火 source 保持、起始时间不变），状态栏更新为叠加 2 种',
    two.campfireSrc === true && two.campfireStartedAt === before.startedAt && /叠加 2 种/.test(two.status) && !/雨声/.test(two.status),
    { startedAt: two.campfireStartedAt, before: before.startedAt, status: two.status });

  // G 停止播放：全部清空
  await p.locator('#sidebarStopAll').click();
  await sleep(400);
  const st = await p.evaluate(() => ({
    dbg: window.__soundDebug(),
    playing: isSoundPlaying, type: currentSoundType,
    status: (document.getElementById('sidebarStatus') || {}).textContent || '',
    on: document.querySelectorAll('#sidebar button[data-snd].snd-on').length,
    order: soundTrackOrder.slice(),
    stops: window.__srcStops.length,
  }));
  check(label + ' G1 停止播放：全部轨清空、高亮清零、状态复位、source 已停止',
    st.dbg.count === 0 && st.dbg.tracks.length === 0 && st.playing === false && st.type === '' &&
    st.on === 0 && st.order.length === 0 && st.dbg.masterGain === null && st.stops >= 3 && /停止/.test(st.status),
    { dbg: st.dbg, playing: st.playing, type: st.type, on: st.on, stops: st.stops, status: st.status });

  // H 番茄钟与背景音互斥：叠加状态启动番茄钟会停掉全部环境音
  await p.locator('#sidebar button[data-snd="keyboard"]').click();
  await waitFor(p, () => !!(soundTracks.keyboard && soundTracks.keyboard.source), 6000);
  await sleep(300);
  await p.evaluate(() => playSound('pomodoro'));
  await sleep(500);
  const pomo = await p.evaluate(() => ({
    type: currentSoundType, playing: isSoundPlaying, count: window.__soundDebug().count,
    status: (document.getElementById('sidebarStatus') || {}).textContent || '',
    time: document.getElementById('pomodoroTime').textContent,
  }));
  check(label + ' H 启动番茄钟停掉所有叠加环境音，番茄钟独占运行',
    pomo.type === 'pomodoro' && pomo.playing === true && pomo.count === 0 && /番茄钟/.test(pomo.status) && /^\d\d:\d\d$/.test(pomo.time),
    pomo);
  await p.evaluate(() => stopAllSounds());
  await sleep(300);

  // I 文件加载失败（缺失文件）：提示 ⚠️ 且状态复位，不卡死
  await p.evaluate(() => { window.__origRain = SOUND_TRACKS.rain.file; SOUND_TRACKS.rain.file = 'sounds/__missing__.mp3'; });
  await p.locator('#sidebar button[data-snd="rain"]').click();
  const failed = await waitFor(p, () => /无法播放/.test((document.getElementById('sidebarStatus') || {}).textContent || '') && !soundTracks.rain, 6000);
  const failState = await p.evaluate(() => ({
    playing: isSoundPlaying, type: currentSoundType, count: window.__soundDebug().count,
    status: (document.getElementById('sidebarStatus') || {}).textContent || '',
    on: document.querySelectorAll('#sidebar button[data-snd].snd-on').length,
  }));
  await p.evaluate(() => { SOUND_TRACKS.rain.file = window.__origRain; });
  check(label + ' I 缺失音频：提示无法播放，状态复位无残留',
    !!failed && failState.playing === false && failState.type === '' && failState.count === 0 && failState.on === 0 && /雨声/.test(failState.status),
    failState);

  const realErrs = errs.filter(e => !/127\.0\.0\.1:1082|ERR_CONNECTION_REFUSED|Load failed|access control checks/i.test(e));
  check(label + ' J 全程无 JS 运行时报错', realErrs.length === 0, realErrs.slice(0, 2));
  await b.close();
}

(async () => {
  const srv = await startServer();
  try {
    await runCase('Chrome 390', srv, chromium, { channel: 'chrome' }, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
    await runCase('Chrome 320', srv, chromium, { channel: 'chrome' }, { viewport: { width: 320, height: 700 }, deviceScaleFactor: 2 });
    await runCase('WebKit iPhone 14 Pro', srv, webkit, {}, { ...devices['iPhone 14 Pro'] });
  } finally {
    srv.close();
  }
  const failed = results.filter(r => !r.ok);
  console.log('\n' + (failed.length ? 'FAILED: ' + failed.map(x => x.name).join(' | ') : 'ALL PASS') + '  (' + results.length + ' checks)');
  process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
