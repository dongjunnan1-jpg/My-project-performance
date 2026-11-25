/**
 * 回归：点开「📝 心得」自动填入剪贴板内容 + 再点一次退出 —— 2026-11-26
 *
 * 用户诉求：
 *   ① 点「心得」时，自动把已复制的文字放进心得（不自动保存，避免误存）；
 *   ② 再次点击「心得」= 退出；
 *   ③ 浏览器拒绝读剪贴板时有兜底按钮。
 *
 * 断言：
 *   A. 打开心得框：剪贴板文字自动填入 textarea、提示行可见、autofill 标记 = 1；
 *   B. 再点一次：框收起、自动填入的草稿被清空、提示行隐藏；
 *   C. 剪贴板内容与已有心得完全相同：不填，提示「已跳过」；
 *   D. 输入框已有手写草稿：不覆盖；
 *   E. 「📋 粘贴」按钮：追加填入，不覆盖已有内容；
 *   F. 剪贴板读取抛错：打开不崩、不填；点粘贴给出「手动粘贴」提示，且本次会话不再自动读；
 *   G. 保存后 autofill 标记与提示行被清理；
 *   H. 全程无 JS 报错、无 alert。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/note-clipboard-autofill.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const SRC = process.env.SRC_FILE
  || '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/2800题_官方分类版/2800题_合并.json';
const TMP = path.join(os.tmpdir(), 'note-clipboard-test');

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

function buildFixture() {
  if (!fs.existsSync(SRC)) return null;
  const src = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const out = src.questions.slice(0, 12).map((q, i) => {
    const c = JSON.parse(JSON.stringify(q));
    c.source = '2024年国家公务员录用考试《行测》（副省）第' + (i + 1) + '題'.replace('題', '题');
    return c;
  });
  fs.mkdirSync(TMP, { recursive: true });
  const file = path.join(TMP, '行测_心得剪贴板测试12题.json');
  fs.writeFileSync(file, JSON.stringify({ name: '行测_心得剪贴板测试12题', questionCount: out.length, questions: out }));
  return file;
}

// 用桩替换 navigator.clipboard.readText（真机权限行为不参与逻辑验证）
const stubClip = (p, mode, text) => p.evaluate(([mode, text]) => {
  window.__clipCalls = 0;
  const fake = {
    readText: function () {
      window.__clipCalls++;
      if (mode === 'throw') return Promise.reject(new Error('NotAllowedError'));
      return Promise.resolve(text);
    },
    writeText: function () { return Promise.resolve(); }
  };
  try { Object.defineProperty(navigator, 'clipboard', { value: fake, configurable: true }); }
  catch (e) { navigator.clipboard.readText = fake.readText; }
}, [mode, text]);

const state = (p, key) => p.evaluate(k => {
  const box = document.getElementById('note-' + k);
  const input = document.getElementById('note-input-' + k);
  const hint = document.getElementById('note-hint-' + k);
  const btn = document.getElementById('note-paste-' + k);
  return {
    hasBox: !!box,
    open: !!box && box.classList.contains('show'),
    value: input ? input.value : null,
    autofill: input ? (input.dataset.autofill || '') : null,
    hint: hint ? hint.textContent : null,
    hintShown: !!hint && hint.classList.contains('show'),
    hasPasteBtn: !!btn,
    noteCount: (typeof getQuestionNoteCount === 'function') ? getQuestionNoteCount(k) : null,
    autoBlocked: !!window._qzClipAutoBlocked,
    clipCalls: window.__clipCalls || 0
  };
}, key);

// 点第 n 个心得按钮（坐标点击，走真实 onclick）
async function clickNoteBtn(p, n) {
  const pos = await p.evaluate(idx => {
    const btns = [...document.querySelectorAll('.q-note-btn')];
    const b = btns[idx];
    if (!b) return null;
    b.scrollIntoView({ block: 'center' });
    const r = b.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  }, n);
  if (!pos) return false;
  await sleep(120);
  await p.mouse.click(pos.x, pos.y);
  await sleep(350);
  return true;
}

(async () => {
  const fixture = buildFixture();
  if (!fixture) { console.error('源题库不存在：' + SRC); process.exit(2); }

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  const errs = [], dialogs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { dialogs.push(d.message()); await d.dismiss(); });

  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1200);
  await p.setInputFiles('#fileInput', [fixture]);
  for (let i = 0; i < 60; i++) {
    await sleep(400);
    if (await p.evaluate(() => getZoneQuestions('gk', '__all__').length) >= 12) break;
  }
  await p.evaluate(() => switchZone('gk'));
  await sleep(1000);

  const info = await p.evaluate(() => {
    const btns = [...document.querySelectorAll('.q-note-btn')];
    return { btnCount: btns.length, keys: btns.map(x => x.id.replace('note-btn-', '')) };
  });
  console.log('  心得按钮数:', info.btnCount);
  check('① 题目卡片渲染出心得按钮', info.btnCount >= 2, info.btnCount);
  const key0 = info.keys[0], key1 = info.keys[1];

  // —— A. 打开自动填入 ——
  await stubClip(p, 'ok', '  剪贴板里的第一段心得  ');
  check('A0 心得框初始收起', (await state(p, key0)).open === false);
  await clickNoteBtn(p, 0);
  let s = await state(p, key0);
  check('A1 点击后心得框展开', s.open === true);
  check('A2 剪贴板文字已填入输入框（首尾空白已裁）', s.value === '剪贴板里的第一段心得', JSON.stringify(s.value));
  check('A3 标记为自动填入', s.autofill === '1', s.autofill);
  check('A4 提示行可见且文案正确', s.hintShown && /已填入剪贴板内容/.test(s.hint || ''), s.hint);
  check('A5 只读了一次剪贴板', s.clipCalls === 1, s.clipCalls);
  check('A6 未自动保存（条数仍为 0）', s.noteCount === 0, s.noteCount);
  check('A7 有「📋 粘贴」兜底按钮', s.hasPasteBtn === true);

  // —— B. 再点一次退出，草稿丢弃 ——
  await clickNoteBtn(p, 0);
  s = await state(p, key0);
  check('B1 再点一次框收起', s.open === false);
  check('B2 自动填入的草稿被清空', (s.value || '') === '', JSON.stringify(s.value));
  check('B3 提示行隐藏', s.hintShown === false);

  // —— D. 手写草稿不被覆盖 ——
  await stubClip(p, 'ok', '新的剪贴板内容');
  await p.evaluate(k => {
    const i = document.getElementById('note-input-' + k);
    i.value = '我手写的草稿';
    i.dataset.autofill = '0';
  }, key0);
  await clickNoteBtn(p, 0);
  s = await state(p, key0);
  check('D1 已有手写草稿时不覆盖', s.value === '我手写的草稿', JSON.stringify(s.value));
  check('D2 手写草稿不写自动标记', s.autofill === '0', s.autofill);
  await clickNoteBtn(p, 0); // 收起；手写草稿应保留
  s = await state(p, key0);
  check('D3 收起时手写草稿保留', s.value === '我手写的草稿', JSON.stringify(s.value));

  // —— G. 保存后清理提示与标记 ——
  await clickNoteBtn(p, 0);
  await stubClip(p, 'ok', '最终提交的心得');
  await p.evaluate(k => {
    const i = document.getElementById('note-input-' + k);
    i.value = '最终提交的心得';
    i.dataset.autofill = '1';
  }, key0);
  await p.evaluate(k => submitQuestionNote(k), key0);
  await sleep(600);
  s = await state(p, key0);
  check('G1 保存后条数 +1', s.noteCount === 1, s.noteCount);
  check('G2 保存后输入框清空', (s.value || '') === '', JSON.stringify(s.value));
  check('G3 保存后自动标记清 0', s.autofill === '0', s.autofill);
  check('G4 保存后提示行隐藏', s.hintShown === false, s.hint);

  // —— C. 剪贴板与已有心得相同 → 跳过 ——
  await stubClip(p, 'ok', '最终提交的心得');
  await clickNoteBtn(p, 0); // 此时框仍是展开态（保存不清框），先确保关闭
  if ((await state(p, key0)).open) await clickNoteBtn(p, 0);
  await clickNoteBtn(p, 0);
  s = await state(p, key0);
  check('C1 内容与已有心得相同则不填入', (s.value || '') === '', JSON.stringify(s.value));
  check('C2 提示「已跳过」', s.hintShown && /已跳过/.test(s.hint || ''), s.hint);
  await clickNoteBtn(p, 0);

  // —— E. 粘贴按钮追加 ——
  await stubClip(p, 'ok', '粘贴追加的一段');
  await clickNoteBtn(p, 1);
  await p.evaluate(k => {
    const i = document.getElementById('note-input-' + k);
    i.value = '原有草稿';
    i.dataset.autofill = '0';
  }, key1);
  await p.evaluate(k => pasteIntoQuestionNote(k), key1);
  await sleep(300);
  s = await state(p, key1);
  check('E1 粘贴为追加而非覆盖', s.value === '原有草稿\n粘贴追加的一段', JSON.stringify(s.value));
  check('E2 粘贴后提示可见', s.hintShown && /已粘贴/.test(s.hint || ''), s.hint);
  check('E3 粘贴后清除自动标记', s.autofill === '0', s.autofill);
  await clickNoteBtn(p, 1);

  // —— F. 读取抛错：不崩、给手动粘贴提示、本会话不再自动读 ——
  // 先把该框清空，否则「已有草稿不覆盖」会提前 return，剪贴板根本不会被读
  await p.evaluate(k => {
    const i = document.getElementById('note-input-' + k);
    i.value = '';
    i.dataset.autofill = '0';
    window._qzClipAutoBlocked = false;
  }, key1);
  await stubClip(p, 'throw', '');
  await clickNoteBtn(p, 1);
  s = await state(p, key1);
  check('F1 读取失败时框仍能打开', s.open === true);
  check('F2 读取失败时不写入内容', (s.value || '') === '', JSON.stringify(s.value));
  check('F3 记录本会话自动读取被拒', s.autoBlocked === true);
  await clickNoteBtn(p, 1); // 收起
  const before = (await state(p, key1)).clipCalls;
  await clickNoteBtn(p, 1); // 再开：应跳过自动读
  s = await state(p, key1);
  check('F4 被拒后不再自动读剪贴板', s.clipCalls === before, before + ' → ' + s.clipCalls);
  await p.evaluate(k => pasteIntoQuestionNote(k), key1);
  await sleep(300);
  s = await state(p, key1);
  check('F5 点粘贴给出长按手动粘贴提示', s.hintShown && /手动粘贴/.test(s.hint || ''), s.hint);
  check('F6 粘贴失败不写入内容', (s.value || '') === '', JSON.stringify(s.value));

  // —— H. 无报错 ——
  check('H1 无 JS 报错', errs.length === 0, errs.join(' | '));
  check('H2 无 alert 弹窗', dialogs.length === 0, dialogs.join(' | '));

  console.log('\n' + (fails === 0 ? '✅ 全部通过' : '❌ 失败 ' + fails + ' 项'));
  await b.close();
  process.exit(fails === 0 ? 0 : 1);
})();
