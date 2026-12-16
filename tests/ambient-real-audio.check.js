/**
 * 回归：专注背景音改为「真实录音环境音」（Moodist）—— 2026-12-15
 *
 * 用户诉求：
 *   原来背景音是 Web Audio 振荡器/噪声模拟的；改成真实录音的环境音，
 *   音源优先用开源项目 Moodist（https://github.com/remvze/moodist），
 *   适合刷题/专注：雨声、森林、篝火、海浪、咖啡馆、键盘声、白噪音、风声。
 *
 * 断言：
 *   ① 侧栏背景音按钮恰为这 29 种，旧代码模拟音（机械时钟/棕色噪音/血流/颂钵/lofi/钢琴/竹林/鸟鸣/风铃/深夜/森林早晨）全部移除；
 *   ② 29 个 ./sounds/* 文件都存在、体积合理、格式正确（MP3 或无损 WAV）；
 *   ③ 点「雨声」→ 真的在播 <audio>：src 指向 sounds/rain.mp3、loop=true、currentTime 在走、状态「雨声」（▶ 已换 SVG）、按钮高亮；
 *   ④ 音量滑杆实时改 audio.volume 并持久化（qz_sound_state.volume）；
 *   ⑤ 再点同一按钮 = 停止；点别的 = 切换（同一时刻只有一个音频在播）；
 *   ⑥ 29 种逐一点一遍都能出声（currentTime > 0）；
 *   ⑦ 「停止播放」按钮停掉一切并清掉高亮；
 *   ⑧ 音频文件加载失败时：不死循环、不崩，状态栏给 ⚠️ 提示并复位状态；
 *   ⑨ 番茄钟（唯一保留的 Web Audio 提示音）仍能启动/停止；
 *   ⑩ 全程无 JS 运行时报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/ambient-real-audio.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const APP = 'file://' + encodeURI(path.join(ROOT, 'index.html'));
const SOUNDS_DIR = path.join(ROOT, 'sounds');

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

const EXPECT = [
  ['rain', '雨声'], ['forest', '森林'], ['campfire', '篝火'], ['waves', '海浪'],
  ['cafe', '咖啡馆'], ['keyboard', '键盘声'], ['white', '白噪音'], ['wind', '风声'],
  // [PICKER 2026-12-15] 用户在勾选清单中选中的 21 种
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

(async () => {
  // ① 静态检查：文件都在、是 MP3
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

  const b = await chromium.launch({ channel: 'chrome' });
  const ctx = await b.newContext({ viewport: { width: 1200, height: 900 } });
  // 记录所有创建过的 Audio，便于验证「同一时刻只有一个在播」
  await ctx.addInitScript(() => {
    window.__audios = [];
    const A = window.Audio;
    window.Audio = function (...a) { const el = new A(...a); window.__audios.push(el); return el; };
    window.Audio.prototype = A.prototype;
  });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1800);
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
  await sleep(1300);
  const st1 = await p.evaluate(() => ({
    playing: isSoundPlaying, type: currentSoundType,
    isAudioEl: !!(soundAudio && soundAudio instanceof HTMLAudioElement),
    srcTail: soundAudio ? soundAudio.src.split('/').slice(-2).join('/') : null,
    paused: soundAudio ? soundAudio.paused : null,
    ct: soundAudio ? soundAudio.currentTime : 0,
    loop: soundAudio ? soundAudio.loop : null,
    vol: soundAudio ? soundAudio.volume : null,
    dbg: window.__soundDebug(),
    status: (document.getElementById('sidebarStatus') || {}).textContent || '',
    onCount: document.querySelectorAll('#sidebar button[data-snd].snd-on').length,
    rainOn: document.querySelector('#sidebar button[data-snd="rain"]').classList.contains('snd-on'),
  }));
  check('③ 点击后真的用 <audio> 播放 sounds/rain.mp3', st1.isAudioEl && st1.srcTail === 'sounds/rain.mp3' && st1.paused === false && st1.loop === true, JSON.stringify(st1));
  check('③ 播放进度在走（currentTime > 0.3s）', st1.ct > 0.3, st1.ct.toFixed(2));
  check('③ 状态栏显示「雨声」（图标为 SVG）、按钮高亮且只有一个高亮', st1.status === '雨声' && st1.onCount === 1 && st1.rainOn, st1.status + ' / ' + st1.onCount);
  check('③ 内部状态 isSoundPlaying/currentSoundType 正确', st1.playing === true && st1.type === 'rain', st1.type);
  check('③ 默认音量 = 0.6（WebAudio masterGain，元素固定满音量）', st1.dbg.webAudio === true && Math.abs(st1.dbg.masterGain - 0.6) < 0.03 && st1.vol === 1, JSON.stringify({ webAudio: st1.dbg.webAudio, master: st1.dbg.masterGain, elVol: st1.vol }));

  // ④ 音量滑杆
  await p.evaluate(() => setSoundVolume(30));
  await sleep(200);
  const vol = await p.evaluate(() => ({
    master: window.__soundDebug().masterGain,
    elVol: soundAudio ? +soundAudio.volume.toFixed(2) : null,
    webAudio: window.__soundDebug().webAudio,
    label: document.getElementById('sidebarVolumeLabel').textContent,
    saved: JSON.parse(localStorage.getItem('qz_sound_state') || '{}').volume,
  }));
  check('④ 音量滑杆实时改 masterGain（0.30，iOS 也生效；元素音量保持 1）', vol.webAudio === true && Math.abs(vol.master - 0.3) < 0.02 && vol.label === '30%' && vol.elVol === 1, JSON.stringify(vol));
  check('④ 音量持久化到 qz_sound_state', Math.abs(vol.saved - 0.3) < 0.01, String(vol.saved));

  // ⑤ 再点同一按钮 = 停止
  await p.locator('#sidebar button[data-snd="rain"]').click();
  await sleep(500);
  const st2 = await p.evaluate(() => ({
    playing: isSoundPlaying, type: currentSoundType, hasAudio: !!soundAudio,
    status: (document.getElementById('sidebarStatus') || {}).textContent || '',
    onCount: document.querySelectorAll('#sidebar button.snd-on').length,
    live: (window.__audios || []).filter(a => !a.paused).length,
  }));
  check('⑤ 再点同按钮＝停止（无 audio、无高亮、状态已停止）', st2.playing === false && st2.type === '' && !st2.hasAudio && st2.onCount === 0 && st2.live === 0, JSON.stringify(st2));

  // ⑤ 切换：篝火 → 海浪，只留一个在播
  await p.locator('#sidebar button[data-snd="campfire"]').click();
  await sleep(900);
  await p.locator('#sidebar button[data-snd="waves"]').click();
  await sleep(1200);
  const st3 = await p.evaluate(() => ({
    type: currentSoundType,
    srcTail: soundAudio ? soundAudio.src.split('/').pop() : null,
    ct: soundAudio ? +soundAudio.currentTime.toFixed(2) : null,
    status: (document.getElementById('sidebarStatus') || {}).textContent || '',
    live: (window.__audios || []).filter(a => !a.paused).length,
    on: Array.from(document.querySelectorAll('#sidebar button.snd-on')).map(b => b.dataset.snd),
  }));
  check('⑤ 切换电台：切到海浪，只有 1 个音频在播', st3.type === 'waves' && st3.srcTail === 'waves.mp3' && st3.ct > 0.2 && st3.live === 1, JSON.stringify(st3));
  check('⑤ 切换后状态栏与高亮跟着换', st3.status === '海浪' && st3.on.length === 1 && st3.on[0] === 'waves', st3.status + ' / ' + st3.on.join(','));

  // ⑥ 8 种逐一点一遍都能出声（含已测的 rain/campfire/waves，仍全量跑一遍）
  const playResults = {};
  for (const [key, name] of EXPECT) {
    await p.locator('#sidebar button[data-snd="' + key + '"]').click();
    await sleep(1000);
    const r = await p.evaluate(() => ({
      type: currentSoundType,
      file: soundAudio ? soundAudio.src.split('/').pop() : null,
      ct: soundAudio ? +soundAudio.currentTime.toFixed(2) : 0,
      paused: soundAudio ? soundAudio.paused : null,
      status: (document.getElementById('sidebarStatus') || {}).textContent || '',
      live: (window.__audios || []).filter(a => !a.paused).length,
    }));
    playResults[key] = r;
  }
  const allOk = EXPECT.every(([k, n]) => playResults[k].type === k && playResults[k].file === FILE_OF(k) && playResults[k].ct > 0.2 && playResults[k].paused === false && playResults[k].status === n && playResults[k].live === 1);
  check('⑥ ' + EXPECT.length + ' 种环境音逐一点击都能出声且只有一个在播', allOk, JSON.stringify(Object.fromEntries(EXPECT.map(([k]) => [k, playResults[k].ct + 's/' + playResults[k].file]))));

  // ⑦ 停止播放按钮
  await p.locator('#sidebarStopAll').click();
  await sleep(400);
  const st4 = await p.evaluate(() => ({
    playing: isSoundPlaying, type: currentSoundType, hasAudio: !!soundAudio,
    status: (document.getElementById('sidebarStatus') || {}).textContent || '',
    onCount: document.querySelectorAll('#sidebar button.snd-on').length,
    live: (window.__audios || []).filter(a => !a.paused).length,
  }));
  check('⑦ 停止播放：状态复位、无高亮、无残留声音', st4.playing === false && st4.type === '' && !st4.hasAudio && st4.onCount === 0 && st4.live === 0, JSON.stringify(st4));

  // ⑧ 音频缺失时的处理
  await p.evaluate(() => { window.__origRain = SOUND_TRACKS.rain.file; SOUND_TRACKS.rain.file = 'sounds/__missing__.mp3'; });
  await p.locator('#sidebar button[data-snd="rain"]').click();
  await sleep(1500);
  const st5 = await p.evaluate(() => ({
    playing: isSoundPlaying, type: currentSoundType, hasAudio: !!soundAudio,
    status: (document.getElementById('sidebarStatus') || {}).textContent || '',
    onCount: document.querySelectorAll('#sidebar button.snd-on').length,
    orig: window.__origRain,
  }));
  await p.evaluate(() => { SOUND_TRACKS.rain.file = window.__origRain; });
  check('⑧ 文件加载失败：提示 ⚠️ 且状态复位，不卡死在播放中', st5.playing === false && st5.type === '' && !st5.hasAudio && st5.onCount === 0 && /无法播放/.test(st5.status), st5.status);

  // ⑨ 番茄钟仍可用（唯一保留的 Web Audio 计时器）
  await p.locator('#sidebar button[data-snd="wind"]').click();
  await sleep(400);
  await p.evaluate(() => playSound('pomodoro'));
  await sleep(900);
  const pomo = await p.evaluate(() => ({
    type: currentSoundType, playing: isSoundPlaying,
    hasAudio: !!soundAudio, status: (document.getElementById('sidebarStatus') || {}).textContent || '',
    time: document.getElementById('pomodoroTime').textContent,
  }));
  check('⑨ 启动番茄钟会停掉环境音并显示计时', pomo.type === 'pomodoro' && pomo.playing === true && !pomo.hasAudio && pomo.status === '番茄钟' && /^\d\d:\d\d$/.test(pomo.time), JSON.stringify(pomo));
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
  console.log(fails === 0 ? '\n🎉 全部通过' : '\n💥 ' + fails + ' 项未通过');
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
