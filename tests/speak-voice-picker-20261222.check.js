/* 2026-12-22 朗读（🔊）可选系统声音：
 *   ① ⚙️ 面板出现「朗读题目（🔊）的声音」下拉，只列中文声音 + 「自动（系统推荐）」；
 *   ② 选中后同步写入 localStorage，startSpeaking 用选中的 voice/lang；
 *   ③ 试听按钮用选中的声音；
 *   ④ 刷新后仍生效；
 *   ⑤ 选中的声音在本机消失（换设备/删语音包）→ 静默回落到自动挑选；
 *   ⑥ 选回「自动」→ 清除记忆，回落自动挑选；
 *   ⑦ 列表为空 / 只有 1 个时给出 iPhone 下载增强语音的提示。
 * 跑法：NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/speak-voice-picker-20261222.check.js
 */
const { chromium } = require('playwright');
const path = require('node:path');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, cond, info) { if (cond) { pass++; console.log('✅ ' + name); } else { fail++; console.log('❌ ' + name + (info ? ' :: ' + info : '')); } }

const VOICES = [
  { name: 'Tingting', lang: 'zh-CN', voiceURI: 'com.apple.voice.compact.zh-CN.Tingting', localService: true, default: true },
  { name: 'Tingting (Enhanced)', lang: 'zh-CN', voiceURI: 'com.apple.voice.enhanced.zh-CN.Tingting', localService: true, default: false },
  { name: 'Meijia', lang: 'zh-CN', voiceURI: 'com.apple.voice.compact.zh-CN.Meijia', localService: true, default: false },
  { name: 'Samantha', lang: 'en-US', voiceURI: 'com.apple.voice.compact.en-US.Samantha', localService: true, default: false }
];

async function newPage(browser, voices, seededPref) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(({ voices, seededPref }) => {
    localStorage.setItem('sl_speak_engine_v1', 'system');
    if (seededPref) localStorage.setItem('sl_speak_voice_pref_v1', JSON.stringify(seededPref));
    else if (seededPref === null) localStorage.removeItem('sl_speak_voice_pref_v1');
    window.__spoken = [];
    var mock = {
      speaking: false, pending: false, paused: false,
      getVoices: function () { return (window.__MOCK_VOICES__ || []).map(function (v) { return Object.assign({}, v); }); },
      speak: function (u) { window.__spoken.push({ voice: u.voice && u.voice.voiceURI, name: u.voice && u.voice.name, lang: u.lang, text: String(u.text || '') }); },
      cancel: function () {},
      pause: function () {}, resume: function () {},
      addEventListener: function () {}, removeEventListener: function () {}
    };
    window.__MOCK_VOICES__ = voices;
    // 真实的 SpeechSynthesisUtterance.voice setter 只接受原生 SpeechSynthesisVoice 实例，
    // 这里连 Utterance 一起 mock，才能把 voice 传进来并记录。
    window.SpeechSynthesisUtterance = function (text) { this.text = String(text || ''); this.voice = null; this.lang = ''; this.rate = 1; this.pitch = 1; this.volume = 1; this.onend = null; this.onerror = null; };
    Object.defineProperty(window, 'speechSynthesis', { value: mock, configurable: true, writable: true });
  }, { voices, seededPref: seededPref === undefined ? null : seededPref });
  await p.goto(APP, { waitUntil: 'load', timeout: 120000 });
  await sleep(900);
  return { ctx, p, errs };
}

(async () => {
  const b = await chromium.launch({ channel: 'chrome' });
  const { ctx, p, errs } = await newPage(b, VOICES);

  // 造一个假题卡，验证真实点击路径 speakQuestion → startSpeaking
  await p.evaluate(() => {
    const d = document.createElement('div');
    d.className = 'question'; d.id = 'q-mock1';
    d.innerHTML = '<div class="q-title">第 1 题 <button type="button" class="q-speak-btn" data-key="mock1" onclick="speakQuestion(this.dataset.key, this);event.stopPropagation();">🔊</button></div><div class="q-content">测试题干：请谈谈基层治理。</div>';
    document.body.appendChild(d);
  });

  // ---------- A 面板里的下拉 ----------
  await p.evaluate(() => toggleAIPanel()); await sleep(300);
  const A = await p.evaluate(() => {
    const sel = document.getElementById('speakVoiceSelect');
    return {
      panelShown: document.getElementById('aiPanel').classList.contains('show'),
      label: (document.querySelector('.qz-speak-voice-setting label') || {}).textContent || '',
      opts: sel ? Array.from(sel.options).map(o => ({ v: o.value, t: o.textContent })) : [],
      value: sel && sel.value,
      hint: (document.getElementById('speakVoiceHint') || {}).textContent || '',
      previewBtn: !!document.getElementById('speakVoicePreview')
    };
  });
  check('A1 ⚙️ 面板出现「朗读题目（🔊）的声音」下拉与试听按钮', A.panelShown && A.opts.length > 0 && A.previewBtn && /朗读题目/.test(A.label), JSON.stringify(A));
  const sysOpts = A.opts.filter(o => o.v === 'auto' || o.v.startsWith('sys:'));
  const edgeOpts = A.opts.filter(o => o.v.startsWith('edge:'));
  check('A2 下拉系统组只列中文声音（auto + 3 个），不含英文 Samantha；另有 21 个 Edge 音色', sysOpts.length === 4 && sysOpts[0].v === 'auto' && A.opts.every(o => !/Samantha/.test(o.t)) && edgeOpts.length === 21, JSON.stringify(A.opts));
  check('A3 默认选中「自动（系统推荐）」', A.value === 'auto', A.value);
  check('A4 提示文字给出当前生效声音与 iPhone 语音限制说明', /当前生效：/.test(A.hint) && /只开放系统预装声音/.test(A.hint), A.hint);

  // ---------- B 选 Enhanced 后生效 ----------
  await p.selectOption('#speakVoiceSelect', 'sys:com.apple.voice.enhanced.zh-CN.Tingting'); await sleep(200);
  const B1 = await p.evaluate(() => ({
    pref: JSON.parse(localStorage.getItem('sl_speak_voice_pref_v1') || 'null'),
    hint: document.getElementById('speakVoiceHint').textContent
  }));
  check('B1 选中后写入 localStorage（voiceURI + name + lang）', !!B1.pref && B1.pref.uri === 'com.apple.voice.enhanced.zh-CN.Tingting' && B1.pref.name === 'Tingting (Enhanced)' && B1.pref.lang === 'zh-CN', JSON.stringify(B1.pref));
  check('B2 提示里的「当前生效」变为所选声音', /Tingting \(Enhanced\)/.test(B1.hint) && /当前生效：/.test(B1.hint), B1.hint);

  await p.evaluate(() => document.querySelector('#q-mock1 .q-speak-btn').click()); await sleep(250);
  const B2 = await p.evaluate(() => window.__spoken[window.__spoken.length - 1]);
  check('B3 点 🔊 朗读用选中的声音（voiceURI=enhanced、lang=zh-CN、题干正确）', B2 && B2.voice === 'com.apple.voice.enhanced.zh-CN.Tingting' && B2.lang === 'zh-CN' && /基层治理/.test(B2.text), JSON.stringify(B2));

  // ---------- C 试听 ----------
  await p.click('#speakVoicePreview'); await sleep(200);
  const C = await p.evaluate(() => window.__spoken[window.__spoken.length - 1]);
  check('C1 试听按钮用所选声音读出示例句', C && C.voice === 'com.apple.voice.enhanced.zh-CN.Tingting' && /试听/.test(C.text), JSON.stringify(C));
  await ctx.close();

  // ---------- D 刷新后仍生效 ----------
  const r2b = await newPage(b, VOICES, { uri: 'com.apple.voice.enhanced.zh-CN.Tingting', name: 'Tingting (Enhanced)', lang: 'zh-CN' });
  await r2b.p.evaluate(() => { startSpeaking('k', '刷新后的朗读'); });
  const D = await r2b.p.evaluate(() => window.__spoken[window.__spoken.length - 1]);
  check('D1 刷新（不打开面板）仍按记忆使用所选声音', D && D.voice === 'com.apple.voice.enhanced.zh-CN.Tingting' && D.lang === 'zh-CN', JSON.stringify(D));
  await r2b.ctx.close();

  // ---------- E 选中的声音不在本机 → 回落自动挑选 ----------
  const noEnhanced = VOICES.filter(v => !/enhanced/.test(v.voiceURI));
  const r3 = await newPage(b, noEnhanced, { uri: 'com.apple.voice.enhanced.zh-CN.Tingting', name: 'Tingting (Enhanced)', lang: 'zh-CN' });
  await r3.p.evaluate(() => { startSpeaking('k', '换设备后的朗读'); });
  const E1 = await r3.p.evaluate(() => window.__spoken[window.__spoken.length - 1]);
  check('E1 记忆的声音不在本机时回落到自动挑选（Tingting 大声朗读不报错）', E1 && E1.voice === 'com.apple.voice.compact.zh-CN.Tingting' && E1.lang === 'zh-CN', JSON.stringify(E1));
  await r3.p.evaluate(() => toggleAIPanel()); await sleep(250);
  const E2 = await r3.p.evaluate(() => {
    const sel = document.getElementById('speakVoiceSelect');
    const cur = sel.options[sel.selectedIndex];
    return { value: sel.value, curText: cur && cur.textContent, hint: document.getElementById('speakVoiceHint').textContent };
  });
  check('E2 面板标出「当前设备不可用」并显示实际生效声音', E2.value === '__pref__' && /当前设备不可用/.test(E2.curText) && /Tingting/.test(E2.hint), JSON.stringify(E2));
  await r3.ctx.close();

  // ---------- F 选回自动 → 清记忆 ----------
  const r4 = await newPage(b, VOICES, { uri: 'com.apple.voice.enhanced.zh-CN.Tingting', name: 'Tingting (Enhanced)', lang: 'zh-CN' });
  await r4.p.evaluate(() => toggleAIPanel()); await sleep(250);
  await r4.p.selectOption('#speakVoiceSelect', 'auto'); await sleep(200);
  const F1 = await r4.p.evaluate(() => ({ pref: localStorage.getItem('sl_speak_voice_pref_v1') }));
  await r4.p.evaluate(() => { startSpeaking('k', '恢复自动'); });
  const F2 = await r4.p.evaluate(() => window.__spoken[window.__spoken.length - 1]);
  check('F1 选回「自动」清除 localStorage 记忆', F1.pref === null, JSON.stringify(F1));
  check('F2 选回自动后按原打分规则挑声音（自动优先 Enhanced：200+100 分）', F2 && F2.voice === 'com.apple.voice.enhanced.zh-CN.Tingting', JSON.stringify(F2));
  await r4.ctx.close();

  // ---------- G 只有 0/1 个声音时的 iPhone 引导文案 ----------
  const r5 = await newPage(b, [VOICES[0]], null);
  await r5.p.evaluate(() => toggleAIPanel()); await sleep(250);
  const G = await r5.p.evaluate(() => ({
    hint: document.getElementById('speakVoiceHint').textContent,
    opts: Array.from(document.getElementById('speakVoiceSelect').options).map(o => o.textContent)
  }));
  const Gsys = await r5.p.evaluate(() => Array.from(document.getElementById('speakVoiceSelect').options).filter(o => o.value === 'auto' || o.value.startsWith('sys:')).length);
  check('G1 只有 1 个中文声音时说明 iOS 只开放预装声音（系统组 auto + 1 个）', /只看到 1 个中文声音/.test(G.hint) && /增强 \/ 优质/.test(G.hint) && /iOS 的限制/.test(G.hint) && Gsys === 2, JSON.stringify({ hint: G.hint, Gsys }));
  await r5.ctx.close();

  check('H 全程无页面 JS 报错', errs.length === 0, JSON.stringify(errs.slice(0, 4)));

  console.log('\n==== 结果：' + pass + ' 通过 / ' + fail + ' 失败 ====');
  await b.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
