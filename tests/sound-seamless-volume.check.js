/**
 * 回归：背景音「音量真实生效 + 无缝循环 + 停止键压扁」（2026-12-16 用户报障）
 *
 * 用户诉求：
 *   ① 音量调节按钮没有用（根因：iOS 上 <audio>.volume 只读；改为 WebAudio masterGain 控制）；
 *   ② 缩小「停止播放」按钮高度（38px → 28px）；
 *   ③ 当前播放背景音有明显的「播完 → 重新循环」短暂停顿（改为 A/B 双 <audio> 槽位，
 *      在结束前 0.35s 提前启动下一遍并交叉淡变，两遍音频重叠无空档）。
 *
 * 断言（Chrome 390 + WebKit iPhone 14 Pro 各跑一遍）：
 *   A 默认 / 播放后：WebAudio 接管成功，元素满音量 1，masterGain ≈ 0.6（不靠 element.volume）
 *   B 拖音量滑杆（真实 input 事件）→ masterGain 跟着变、label/存档同步；元素 volume 仍为 1
 *   C 循环边界：结束前提前启动下一槽，存在「两个槽都在播且都有增益」的重叠瞬间；
 *     切换后旧槽停止、新槽继续播；播放全程不存在「状态还是播放中但两槽都暂停」的空档
 *   D 切歌 / 停止：旧槽全部暂停无残留，masterGain 释放
 *   E 停止播放键高度 = 28px（Chrome 390 / 320 / WebKit）
 *   F 无 JS 报错
 */
const { chromium, webkit, devices } = require('playwright');
const path = require('node:path');
const APP = 'file://' + encodeURI(path.join(process.cwd(), 'index.html'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
function check(name, ok, info) { results.push({ name, ok }); console.log((ok ? '  ok   ' : '  FAIL ') + name + (info !== undefined && !ok ? '  → ' + JSON.stringify(info) : '')); }

async function runCase(label, launcher, launchOpts, ctxOpts) {
  console.log('\n[' + label + ']');
  const b = await launcher.launch(launchOpts);
  const ctx = await b.newContext(ctxOpts);
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(String(e)));
  p.on('dialog', async d => { try { await d.dismiss(); } catch (e) {} });
  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1600);
  await p.evaluate(() => openSidebar());
  await sleep(500);

  // 停止键高度
  const stopH = await p.evaluate(() => {
    const el = document.getElementById('sidebarStopAll');
    const r = el.getBoundingClientRect();
    return { h: +r.height.toFixed(1), w: +r.width.toFixed(1), fs: getComputedStyle(el).fontSize };
  });
  check(label + ' E 停止播放键高度 28px', Math.abs(stopH.h - 28) <= 0.6, stopH);

  // 播放「键盘声」（12s，小文件，便于测循环边界）
  await p.locator('#sidebar button[data-snd="keyboard"]').click();
  await sleep(900);
  const a = await p.evaluate(() => ({
    playing: isSoundPlaying, type: currentSoundType,
    dbg: window.__soundDebug(),
    elIsAudio: soundAudio instanceof HTMLAudioElement,
    srcTail: soundAudio ? soundAudio.src.split('/').pop() : null,
    label: document.getElementById('sidebarVolumeLabel').textContent,
    stopText: document.getElementById('sidebarStatus').textContent,
  }));
  check(label + ' A1 WebAudio 接管（masterGain≈0.6，元素满音量 1，loop=true，正在播）',
    a.playing && a.type === 'keyboard' && a.elIsAudio && a.srcTail === 'keyboard.mp3' &&
    a.dbg.webAudio === true && Math.abs(Number(a.dbg.masterGain) - 0.6) < 0.03 &&
    a.dbg.slots.length === 2 && a.dbg.slots[0].vol === 1 && a.dbg.slots[0].loop === true && a.dbg.slots[0].paused === false,
    { dbg: a.dbg, elIsAudio: a.elIsAudio, srcTail: a.srcTail });

  // B 拖动音量滑杆（真实 input 事件）
  await p.evaluate(() => {
    const s = document.getElementById('sidebarVolume');
    s.value = '25';
    s.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await sleep(250);
  const bvol = await p.evaluate(() => ({
    master: window.__soundDebug().masterGain,
    elVol: soundAudio.volume,
    label: document.getElementById('sidebarVolumeLabel').textContent,
    saved: JSON.parse(localStorage.getItem('qz_sound_state') || '{}').volume,
  }));
  check(label + ' B 滑杆 25% → masterGain 0.25，label/存档同步，元素音量仍 1',
    Math.abs(bvol.master - 0.25) < 0.02 && bvol.elVol === 1 && bvol.label === '25%' && Math.abs(bvol.saved - 0.25) < 0.01, bvol);
  await p.evaluate(() => {
    const s = document.getElementById('sidebarVolume');
    s.value = '60';
    s.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await sleep(200);

  // C 循环边界：把当前槽拨到结束前 0.5s，采样 900ms 观察交叉淡变
  const timeline = await p.evaluate(async () => {
    const samples = [];
    const dbg = () => window.__soundDebug();
    const cur = soundAudio;
    cur.currentTime = Math.max(0, cur.duration - 0.5);
    const t0 = performance.now();
    while (performance.now() - t0 < 900) {
      const d = dbg();
      samples.push({
        t: Math.round(performance.now() - t0),
        active: d.active,
        playing: isSoundPlaying,
        s0: d.slots[0] ? { paused: d.slots[0].paused, ct: +d.slots[0].ct.toFixed(2), dur: +d.slots[0].dur.toFixed(2), g: d.slots[0].gain, lvl: d.slots[0].level } : null,
        s1: d.slots[1] ? { paused: d.slots[1].paused, ct: +d.slots[1].ct.toFixed(2), dur: +d.slots[1].dur.toFixed(2), g: d.slots[1].gain, lvl: d.slots[1].level } : null,
      });
      await new Promise(r => setTimeout(r, 35));
    }
    return samples;
  });
  const overlap = timeline.filter(x => x.s0 && x.s1 && !x.s0.paused && !x.s1.paused && Number(x.s1.g) > 0.02 && Number(x.s1.ct) > 0.02 && !x.s0.paused && x.s0.ct <= x.s0.dur);
  const silentGap = timeline.filter(x => x.playing && x.s0 && x.s1 && x.s0.paused && x.s1.paused);
  check(label + ' C1 循环边界前提前启动下一槽并交叉淡变（出现两槽同时在播且各有增益的重叠）',
    overlap.length >= 1, { overlap: overlap.slice(0, 2), n: overlap.length, timeline: timeline.slice(0, 5) });
  check(label + ' C2 播放中不存在「仍在播放但两槽都停」的空档', silentGap.length === 0, silentGap.slice(0, 2));
  const last = timeline[timeline.length - 1];
  check(label + ' C3 切换后旧槽已停、新槽成为 active 并继续播',
    last && last.playing && last.active === 1 && last.s0.paused === true && last.s1.paused === false && last.s1.ct > 0.2,
    last);

  // D 切歌 + 停止后无残留
  await p.locator('#sidebar button[data-snd="rain"]').click();
  await sleep(700);
  const sw = await p.evaluate(() => ({
    type: currentSoundType,
    dbg: window.__soundDebug(),
    elPaused: soundAudio ? soundAudio.paused : null,
  }));
  check(label + ' D1 切歌成功（雨声在播，仅 1 槽出声，另一槽静音待命）',
    sw.type === 'rain' && sw.elPaused === false && sw.dbg.slots.filter(s => s && !s.paused).length === 1 && sw.dbg.slots.every(s => s && !s.paused || Number(s.level) === 0),
    sw);
  await p.locator('#sidebarStopAll').click();
  await sleep(350);
  const st = await p.evaluate(() => ({
    playing: isSoundPlaying, type: currentSoundType,
    dbg: window.__soundDebug(),
    hasAudio: !!soundAudio,
  }));
  check(label + ' D2 停止播放：所有槽清空、masterGain 释放、状态复位',
    st.playing === false && st.type === '' && st.hasAudio === false && st.dbg.slots.length === 0 && st.dbg.masterGain === null,
    st);

  const realErrs = errs.filter(e => !/127\.0\.0\.1:1082|ERR_CONNECTION_REFUSED|Load failed|access control checks/i.test(e));
  check(label + ' F 全程无 JS 报错', realErrs.length === 0, realErrs.slice(0, 2));
  await b.close();
}

(async () => {
  await runCase('Chrome 390', chromium, { channel: 'chrome' }, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  await runCase('Chrome 320', chromium, { channel: 'chrome' }, { viewport: { width: 320, height: 700 }, deviceScaleFactor: 2 });
  await runCase('WebKit iPhone 14 Pro', webkit, {}, { ...devices['iPhone 14 Pro'] });

  const failed = results.filter(r => !r.ok);
  console.log('\n' + (failed.length ? 'FAILED: ' + failed.map(x => x.name).join(' | ') : 'ALL PASS') + '  (' + results.length + ' checks)');
  process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
