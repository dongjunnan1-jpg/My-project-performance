/* 2026-12-22 面试分区：①「全部题型」下拉按题数从多到少；② 一键复制（题目+审题指导+示范答题，含图同时长图）；
 *   ③ 朗读按钮确认在位可用（renderMianShiQuestion 自带 🔊，无需新增）。
 * 跑法：NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/ms-zone-type-sort-copy-speak-20261222.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert');
const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const BANK = '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/总库/面试总库';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, cond, info) { if (cond) { pass++; console.log('✅ ' + name); } else { fail++; console.log('❌ ' + name + (info ? ' :: ' + info : '')); } }

function buildFixture() {
  const src = JSON.parse(fs.readFileSync(path.join(BANK, '面试_上海_504题.json'), 'utf8'));
  const base = (src.questions || src)[0];
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAIAAAAt/+nTAAAAJ0lEQVR4nO3BAQ0AAADCoPdPbQ8HFAAAAAAAAAAAAAAAAAAAAAAAPg3CYAAB6o1xvwAAAABJRU5ErkJggg==';
  // 题型分布：综合分析 6、应急应变 3、组织管理 3、人际关系 1（后两者同数，检验中文名升序兜底）
  const plan = [
    ['综合分析', 6, '普通题'], ['应急应变', 3, '普通题'], ['组织管理', 3, '普通题'], ['人际关系', 1, '含图题']
  ];
  const questions = [];
  let n = 0;
  for (const [type, cnt, kind] of plan) {
    for (let i = 0; i < cnt; i++) {
      n++;
      const q = JSON.parse(JSON.stringify(base));
      q.id = 990000 + n;
      q.leafCategory = type;
      q.subCategory = type;
      q.source = '2026年12月22日面试回归题（' + type + '）第' + n + '题';
      q.paperName = '2026年12月22日面试回归题';
      q.region = '上海';
      q.content = '<p>面试题干' + n + '：请谈谈你对基层治理的理解。</p>';
      q.keypoints = [{ name: type }];
      const keep = (q.solutionAccessories || []).filter(x => ['stzd', 'sfdt', 'swdt'].includes(x.label));
      const stzd = keep.find(x => x.label === 'stzd') || { label: 'stzd', content: '' };
      const sfdt = keep.find(x => x.label === 'sfdt') || { label: 'sfdt', content: '' };
      stzd.content = '<p>审题指导正文' + n + '</p>';
      sfdt.content = '<p>示范答题正文' + n + '</p>';
      q.solutionAccessories = [stzd, sfdt];
      if (kind === '含图题') {
        q.solutionAccessories.push({ label: 'swdt', content: '<p><img src="' + PNG + '" width="64" height="32" /></p>' });
      }
      questions.push(q);
    }
  }
  const out = path.join(os.tmpdir(), '面试_回归_13题.json');
  fs.writeFileSync(out, JSON.stringify({ _zone: 'ms', questions }));
  return out;
}

(async () => {
  const fixture = buildFixture();
  const b = await chromium.launch({ channel: 'chrome' });
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(APP, { waitUntil: 'load', timeout: 120000 }); await sleep(1100);
  await p.setInputFiles('#fileInput', [fixture]);
  for (let i = 0; i < 120; i++) { await sleep(300); if (await p.evaluate(() => typeof getZoneQuestions === 'function' && getZoneQuestions('ms', '__all__').length > 0)) break; }
  await p.evaluate(() => switchZone('ms')); await sleep(1200);

  // ---------- A 题型下拉按题数从多到少 ----------
  const readOpts = () => p.evaluate(() => Array.from(document.getElementById('moduleFilter').options).slice(1).map(o => {
    const m = o.textContent.match(/^(.*) \((\d+)题\)$/); return { v: o.value, n: m ? +m[2] : -1, t: o.textContent };
  }));
  const A = await readOpts();
  const nonInc = arr => arr.every((x, i) => i === 0 || arr[i - 1].n >= x.n);
  check('A1 「全部题型」选项题数从多到少（非递增）', A.length === 4 && nonInc(A), JSON.stringify(A));
  check('A2 首项题数最多（综合分析 6），末项最少（人际关系 1）', A[0].v === '综合分析' && A[0].n === 6 && A[A.length - 1].v === '人际关系' && A[A.length - 1].n === 1, JSON.stringify(A));
  check('A3 题数相同的「应急应变 / 组织管理」（各 3 题）按中文名升序兜底', A[1].n === 3 && A[2].n === 3 && A[1].v === ['应急应变', '组织管理'].sort((a, b) => a.localeCompare(b, 'zh-CN'))[0], JSON.stringify(A));
  const stats = await p.evaluate(() => { const c = {}; getZoneQuestions('ms', '__all__').forEach(q => { const k = getSpecialQuestionType(q); c[k] = (c[k] || 0) + 1; }); return c; });
  check('A4 每个选项的题数与该题型实际题数一致', A.every(o => stats[o.v] === o.n), JSON.stringify({ A, stats }));

  // ---------- B 选中题型后筛选与顺序 ----------
  await p.selectOption('#moduleFilter', '应急应变'); await sleep(900);
  const B = await p.evaluate(() => ({
    val: document.getElementById('moduleFilter').value,
    total: getZoneQuestions('ms', '__all__').length,
    cards: Array.from(document.querySelectorAll('#content article.mian-shi-question')).map(a => a.querySelector('.q-content') ? a.querySelector('.q-content').textContent.slice(0, 8) : ''),
    shown: filteredQuestions.length,
    types: filteredQuestions.map(q => getSpecialQuestionType(q))
  }));
  check('B1 选中「应急应变」后只剩该题型 3 题', B.val === '应急应变' && B.shown === 3 && B.types.every(t => t === '应急应变') && B.cards.length === 3, JSON.stringify(B));
  const A2 = await readOpts();
  check('B2 选中后选项仍非递增、首项仍最多', nonInc(A2) && A2[0].v === '综合分析', JSON.stringify(A2));
  await p.selectOption('#moduleFilter', 'all'); await sleep(900);

  // ---------- C 一键复制按钮 ----------
  const C = await p.evaluate(() => Array.from(document.querySelectorAll('#content article.mian-shi-question')).map(a => {
    const t = a.querySelector('.q-title'); const btn = t && t.querySelector('.q-copy-btn'); const spk = t && t.querySelector('.q-speak-btn');
    return { hasBtn: !!btn, title: btn ? btn.getAttribute('title') : '', afterSpk: !!(btn && spk && spk.nextElementSibling === btn), hasSpk: !!spk, spkVisible: !!(spk && spk.getBoundingClientRect().width > 0) };
  }));
  check('C1 每道面试题题头都有 📋 一键复制按钮，紧跟 🔊 之后', C.length === 13 && C.every(x => x.hasBtn && x.afterSpk), JSON.stringify(C.slice(0, 2)));
  check('C2 复制按钮提示文案为「复制题目、审题指导与示范答题」', C.every(x => x.title === '复制题目、审题指导与示范答题'), C[0].title);
  check('C3 每道面试题都有可见的 🔊 朗读按钮（既有功能）', C.every(x => x.hasSpk && x.spkVisible), JSON.stringify(C[0]));

  // 剪贴板 mock：记录 text/plain 与 image/png
  await p.evaluate(() => {
    window.__clip = [];
    const cb = {
      writeText: async t => { window.__clip.push({ kinds: ['text/plain'], text: t }); },
      write: async items => {
        const it = items[0]; const rec = { kinds: Array.from(it.types || []), text: '', pngSize: 0 };
        if (rec.kinds.includes('text/plain')) rec.text = await (await it.getType('text/plain')).text();
        if (rec.kinds.includes('image/png')) rec.pngSize = (await it.getType('image/png')).size;
        window.__clip.push(rec);
      }
    };
    Object.defineProperty(navigator, 'clipboard', { value: cb, configurable: true });
  });
  // 第 1 张为纯文字题（无 swdt），第 13 张为含图题（swdt 带 data:image/png）
  await p.evaluate(() => { window.__clip.length = 0; document.querySelectorAll('#content article.mian-shi-question')[0].querySelector('.q-copy-btn').click(); });
  for (let i = 0; i < 40; i++) { await sleep(200); if (await p.evaluate(() => window.__clip.length > 0)) break; }
  const D1 = await p.evaluate(() => window.__clip[0]);
  check('D1 纯文字面试题复制：只有 text/plain，含【题目】【审题指导（解析）】【示范答题（参考答案）】', !!D1 && D1.kinds.join(',') === 'text/plain' && D1.text.includes('【题目】') && D1.text.includes('面试题干1') && D1.text.includes('【审题指导（解析）】') && D1.text.includes('审题指导正文1') && D1.text.includes('【示范答题（参考答案）】') && D1.text.includes('示范答题正文1'), JSON.stringify(D1 && D1.text.slice(0, 120)));
  check('D2 复制文本是纯文本（无 <p>/<img> 原始标签）', !!D1 && !/<[a-z/][^>]*>/i.test(D1.text), D1 && D1.text.slice(0, 80));
  await p.evaluate(() => { const b = document.querySelectorAll('#content article.mian-shi-question')[12].querySelector('.q-copy-btn'); b.click(); });
  for (let i = 0; i < 80; i++) { await sleep(250); if (await p.evaluate(() => window.__clip.length > 1)) break; }
  const D3 = await p.evaluate(() => window.__clip[1]);
  check('D3 含思维导图图片的面试题复制：剪贴板同时有 image/png 与 text/plain，且 PNG 非空', !!D3 && D3.kinds.includes('image/png') && D3.kinds.includes('text/plain') && D3.pngSize > 0, JSON.stringify(D3 && { kinds: D3.kinds, pngSize: D3.pngSize }));
  check('D4 含图题文本含【思维导图】且图片位置为［图片］', !!D3 && D3.text.includes('【思维导图】') && D3.text.includes('［图片］'), D3 && D3.text.slice(-120));

  // ---------- E 朗读按钮（既有功能）可用 ----------
  await p.evaluate(() => {
    if (!window.speechSynthesis) window.speechSynthesis = { getVoices: () => [], cancel: () => {}, speak: () => {} };
    if (typeof window.SpeechSynthesisUtterance !== 'function') window.SpeechSynthesisUtterance = function (t) { this.text = t; };
    window.__spoke = null;
    window.startSpeaking = function (key, text) { window.__spoke = { key: key, text: text }; };
    document.querySelector('#content article.mian-shi-question .q-speak-btn').click();
  });
  await sleep(300);
  const E = await p.evaluate(() => window.__spoke);
  check('E1 点击面试题 🔊 会把题干交给朗读引擎', !!E && /面试题干1/.test(E.text), JSON.stringify(E && { key: E.key, text: E.text.slice(0, 40) }));

  check('F 全程无 JS 报错', errs.length === 0, errs.slice(0, 2).join(' | '));
  console.log(`\n共 ${pass + fail} 项：通过 ${pass}，失败 ${fail}`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
