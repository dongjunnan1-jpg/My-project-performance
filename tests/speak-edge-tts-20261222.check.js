/* 2026-12-22 朗读（🔊）接入微软 Edge TTS（公开服务 tts.wangwangit.com 经 CloudBase 代理 /edgetts）：
 *   A 面板默认 Edge 晓晓 + 21 个 Edge 音色；切换云希写入偏好并更新提示；
 *   B 点 🔊 发 POST {input,voice} 到 /edgetts，不走 speechSynthesis，播放期间 .speaking，播完复位；
 *   C 长文本按 ≤480 字分块请求（拼接等于原文），逐块播放；
 *   D 代理 502 → 自动回落系统 speechSynthesis，不静默失败；
 *   E 选系统声音时不请求 /edgetts，走 speechSynthesis；
 *   F Edge 试听按钮请求 /edgetts 用当前音色；
 *   G 刷新后仍记住 Edge 音色；H 全程无 JS 报错。
 * 跑法：NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/speak-edge-tts-20261222.check.js
 */
const { chromium } = require('playwright');
const path = require('node:path');
const fs = require('node:fs');
const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const WAV = fs.readFileSync(path.join(__dirname, 'fixtures', 'speak-silent-1s.wav'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, cond, info) { if (cond) { pass++; console.log('✅ ' + name); } else { fail++; console.log('❌ ' + name + (info ? ' :: ' + info : '')); } }
async function waitFor(fn, timeout = 8000, step = 80) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) { if (await fn()) return true; await sleep(step); }
  return false;
}
const VOICES = [
  { name: 'Tingting', lang: 'zh-CN', voiceURI: 'com.apple.voice.compact.zh-CN.Tingting', localService: true, default: true }
];

async function openPage(browser, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  const ttsReqs = [];
  let failMode = false;
  await ctx.route('**/edgetts', async route => {
    const req = route.request();
    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    };
    if (req.method() === 'OPTIONS') { await route.fulfill({ status: 204, headers: cors, body: '' }); return; }
    const raw = req.postData() || '';
    let body = null; try { body = JSON.parse(raw); } catch (e) {}
    ttsReqs.push(body || { raw });
    if (failMode) { await route.fulfill({ status: 502, headers: cors, contentType: 'application/json', body: '{"error":"mock down"}' }); return; }
    await route.fulfill({ status: 200, headers: cors, contentType: 'audio/wav', body: WAV });
  });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(({ engine, edgeVoice, sysPref }) => {
    if (engine) localStorage.setItem('sl_speak_engine_v1', engine); else localStorage.removeItem('sl_speak_engine_v1');
    if (edgeVoice) localStorage.setItem('sl_speak_edge_voice_v1', edgeVoice); else localStorage.removeItem('sl_speak_edge_voice_v1');
    if (sysPref) localStorage.setItem('sl_speak_voice_pref_v1', JSON.stringify(sysPref)); else localStorage.removeItem('sl_speak_voice_pref_v1');
    window.__spoken = [];
    var mock = {
      speaking: false, pending: false, paused: false,
      getVoices: function () { return (window.__MOCK_VOICES__ || []).map(function (v) { return Object.assign({}, v); }); },
      speak: function (u) { window.__spoken.push({ text: String(u.text || ''), voice: u.voice && u.voice.voiceURI }); },
      cancel: function () {}, pause: function () {}, resume: function () {},
      addEventListener: function () {}, removeEventListener: function () {}
    };
    window.__MOCK_VOICES__ = [{ name: 'Tingting', lang: 'zh-CN', voiceURI: 'com.apple.voice.compact.zh-CN.Tingting', localService: true }];
    window.SpeechSynthesisUtterance = function (text) { this.text = String(text || ''); this.voice = null; this.lang = ''; this.rate = 1; this.pitch = 1; this.volume = 1; };
    Object.defineProperty(window, 'speechSynthesis', { value: mock, configurable: true, writable: true });
  }, opts);
  await p.goto(APP, { waitUntil: 'load', timeout: 120000 });
  await sleep(900);
  await p.evaluate(() => {
    const d = document.createElement('div'); d.className = 'question'; d.id = 'q-mock1';
    d.innerHTML = '<div class="q-title">第 1 题 <button type="button" class="q-speak-btn" data-key="mock1" onclick="speakQuestion(this.dataset.key, this);event.stopPropagation();">🔊</button></div><div class="q-content">测试题干：请谈谈基层治理。</div>';
    document.body.appendChild(d);
  });
  return { ctx, p, errs, ttsReqs, setFail: v => { failMode = v; } };
}

(async () => {
  const b = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });
  const { ctx, p, errs, ttsReqs, setFail } = await openPage(b, {});

  // ---------- A 面板 ----------
  await p.evaluate(() => toggleAIPanel()); await sleep(400);
  const A = await p.evaluate(() => {
    const sel = document.getElementById('speakVoiceSelect');
    const opts = Array.from(sel.options).map(o => ({ v: o.value, t: o.textContent }));
    return { opts, value: sel.value, hint: document.getElementById('speakVoiceHint').textContent };
  });
  const edgeOpts = A.opts.filter(o => o.v.startsWith('edge:'));
  check('A1 默认选 Edge 晓晓（edge:zh-CN-XiaoxiaoNeural）', A.value === 'edge:zh-CN-XiaoxiaoNeural', A.value);
  check('A2 下拉含 21 个 Edge 音色，晓晓/云希/云扬/晓伊在列', edgeOpts.length === 21 && /晓晓/.test(edgeOpts[0].t) && edgeOpts.some(o => /云希/.test(o.t)) && edgeOpts.some(o => /云扬/.test(o.t)) && edgeOpts.some(o => /晓伊/.test(o.t)), JSON.stringify(edgeOpts.slice(0, 4)));
  check('A3 提示显示当前生效 Edge 晓晓并说明代理/需联网/iPhone', /当前生效：Edge TTS · 晓晓/.test(A.hint) && /云函数代理/.test(A.hint) && /需联网/.test(A.hint), A.hint);

  await p.selectOption('#speakVoiceSelect', 'edge:zh-CN-YunxiNeural'); await sleep(250);
  const A4 = await p.evaluate(() => ({ engine: localStorage.getItem('sl_speak_engine_v1'), voice: localStorage.getItem('sl_speak_edge_voice_v1'), hint: document.getElementById('speakVoiceHint').textContent }));
  check('A4 切云希写入 engine=edge / voice=zh-CN-YunxiNeural 且提示更新', A4.engine === 'edge' && A4.voice === 'zh-CN-YunxiNeural' && /当前生效：Edge TTS · 云希/.test(A4.hint), JSON.stringify(A4));
  await p.evaluate(() => document.getElementById('aiPanel').classList.remove('show'));

  // ---------- B 点击 🔊 ----------
  await p.evaluate(() => document.querySelector('#q-mock1 .q-speak-btn').click());
  const gotReq = await waitFor(() => ttsReqs.length >= 1, 3000);
  await sleep(80);
  const B = await p.evaluate(() => ({
    speaking: document.querySelector('#q-mock1 .q-speak-btn').classList.contains('speaking'),
    spoken: window.__spoken.length,
    audioSrc: (window._edgeSpeak.audio && window._edgeSpeak.audio.src || '').slice(0, 5),
    muted: window._edgeSpeak.audio && window._edgeSpeak.audio.paused
  }));
  check('B1 点 🔊 向 /edgetts POST {input,voice=云希}', gotReq && ttsReqs[0].input.includes('基层治理') && ttsReqs[0].voice === 'zh-CN-YunxiNeural', JSON.stringify(ttsReqs[0]));
  check('B2 播放期间按钮 .speaking 且未调用 speechSynthesis', B.speaking === true && B.spoken === 0, JSON.stringify(B));
  const ended = await waitFor(() => p.evaluate(() => !document.querySelector('#q-mock1 .q-speak-btn').classList.contains('speaking') && window._edgeSpeak.audio && window._edgeSpeak.audio.paused), 6000);
  const B3 = await p.evaluate(() => ({ speaking: document.querySelector('#q-mock1 .q-speak-btn').classList.contains('speaking'), src: window._edgeSpeak.audio && window._edgeSpeak.audio.src.slice(0, 5), dur: window._edgeSpeak.audio && window._edgeSpeak.audio.duration }));
  check('B3 播完（音频 src 为 blob）自动复位 .speaking', ended && B3.speaking === false && B3.src === 'blob:' && B3.dur > 0.5, JSON.stringify(B3));

  // ---------- C 长文本分块 ----------
  const longText = '请根据给定资料概括当前基层治理中的主要问题并分析原因。'.repeat(22); // 616 字 → 2 块
  await p.evaluate((text) => {
    const q = document.createElement('div'); q.className = 'question'; q.id = 'q-long';
    q.innerHTML = '<div class="q-title">第 2 题 <button type="button" class="q-speak-btn" data-key="long" onclick="speakQuestion(this.dataset.key, this);event.stopPropagation();">🔊</button></div><div class="q-content"></div>';
    q.querySelector('.q-content').textContent = text;
    document.body.appendChild(q);
  }, longText);
  const beforeLong = ttsReqs.length;
  await p.evaluate(() => document.querySelector('#q-long .q-speak-btn').click());
  const gotChunks = await waitFor(() => ttsReqs.length >= beforeLong + 2, 4000);
  const chunkReqs = ttsReqs.slice(beforeLong);
  const joined = chunkReqs.map(r => r.input).join('');
  check('C1 616 字长文本拆成 2 块请求，每块 ≤480 字且拼接等于原文', gotChunks && chunkReqs.length === 2 && chunkReqs.every(r => r.input.length > 0 && r.input.length <= 480) && joined === longText, JSON.stringify({ n: chunkReqs.length, lens: chunkReqs.map(r => r.input && r.input.length), joinedLen: joined.length }));
  await p.evaluate(() => stopSpeaking()); await sleep(150);

  // ---------- D 失败回落 ----------
  setFail(true); ttsReqs.length = 0;
  await p.evaluate(() => { window.__spoken.length = 0; document.querySelector('#q-mock1 .q-speak-btn').click(); });
  const fallbackOk = await waitFor(() => p.evaluate(() => window.__spoken.length >= 1), 5000);
  const D = await p.evaluate(() => ({ spoken: window.__spoken[window.__spoken.length - 1], speaking: document.querySelector('#q-mock1 .q-speak-btn').classList.contains('speaking') }));
  check('D1 代理 502 时自动回落系统 speechSynthesis 朗读同一题干', fallbackOk && ttsReqs.length >= 1 && D.spoken && /基层治理/.test(D.spoken.text), JSON.stringify({ n: ttsReqs.length, spoken: D.spoken, speaking: D.speaking }));
  await p.evaluate(() => stopSpeaking()); await sleep(150);
  setFail(false);

  // ---------- E 系统声音不请求 Edge ----------
  await p.evaluate(() => toggleAIPanel()); await sleep(250);
  await p.selectOption('#speakVoiceSelect', 'auto'); await sleep(200);
  await p.evaluate(() => document.getElementById('aiPanel').classList.remove('show'));
  ttsReqs.length = 0;
  await p.evaluate(() => { window.__spoken.length = 0; document.querySelector('#q-mock1 .q-speak-btn').click(); });
  await sleep(400);
  const E = await p.evaluate(() => ({ engine: localStorage.getItem('sl_speak_engine_v1'), spoken: window.__spoken[window.__spoken.length - 1] }));
  check('E1 选「自动（系统推荐）」走系统朗读且不请求 /edgetts', E.engine === 'system' && ttsReqs.length === 0 && E.spoken && /基层治理/.test(E.spoken.text), JSON.stringify({ E, ttsN: ttsReqs.length }));
  await p.evaluate(() => stopSpeaking()); await sleep(150);

  // ---------- F Edge 试听 ----------
  await p.evaluate(() => toggleAIPanel()); await sleep(250);
  await p.selectOption('#speakVoiceSelect', 'edge:zh-CN-XiaoyiNeural'); await sleep(200);
  ttsReqs.length = 0;
  await p.evaluate(() => document.getElementById('speakVoicePreview').click());
  const gotPrev = await waitFor(() => ttsReqs.length >= 1, 3000);
  check('F1 Edge 试听按钮请求 /edgetts 且用所选晓伊音色读示例句', gotPrev && ttsReqs[0].voice === 'zh-CN-XiaoyiNeural' && /试听/.test(ttsReqs[0].input), JSON.stringify(ttsReqs[0]));
  await sleep(400);
  await p.evaluate(() => { stopEdgeSpeakPlayback(); });
  await ctx.close();

  // ---------- G 刷新后仍记住 Edge 音色 ----------
  const r2 = await openPage(b, { engine: 'edge', edgeVoice: 'zh-CN-YunyangNeural' });
  await r2.p.evaluate(() => toggleAIPanel()); await sleep(350);
  const G = await r2.p.evaluate(() => ({ value: document.getElementById('speakVoiceSelect').value, hint: document.getElementById('speakVoiceHint').textContent }));
  check('G1 刷新后仍选中 Edge 云扬并显示当前生效', G.value === 'edge:zh-CN-YunyangNeural' && /当前生效：Edge TTS · 云扬/.test(G.hint), JSON.stringify(G));
  await r2.ctx.close();

  check('H 全程无页面 JS 报错', errs.length === 0, JSON.stringify(errs.slice(0, 4)));
  console.log('\n==== 结果：' + pass + ' 通过 / ' + fail + ' 失败 ====');
  await b.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
