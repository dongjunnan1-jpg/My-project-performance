/**
 * 回归：四个功能按钮（显示解析 / AI 简化解析 / AI 答疑 / 心得）的长按不选中文字 —— 2026-11-27
 *
 * 用户反馈：手指按得久一点（>0.5s），按钮上的文字就被拉进选区，iOS 还弹出
 *   Copy / Look Up / Translate / Find 菜单，按钮也点不动。要求按钮文字不可选。
 *
 * 修法：给 .q-btn-row 容器与四个按钮（.q-solution-toggle/.q-ai-btn/.q-chat-btn/.q-note-btn）
 *   加 user-select:none（含 -webkit-）+ -webkit-touch-callout:none。
 *
 * 断言：
 *   A. 四个按钮的 computed user-select 都是 none（-webkit-user-select 同样是 none）；
 *   B. 按钮行容器 .q-btn-row 也是 none；
 *   C. 从按钮文字上按住拖过一段，选区里不含「显示解析 / AI 简化解析 / AI 答疑 / 心得」；
 *   D. 对照：题干正文仍可选（不误伤复制题目）；
 *   E. 按钮点击仍有效（禁选不能把点击吃掉）；
 *   F. 无 JS 报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/btn-text-unselectable.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const SRC = process.env.SRC_FILE
  || '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/2800题_官方分类版/2800题_合并.json';
const TMP = path.join(os.tmpdir(), 'btn-unselectable-test');

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

function buildFixture() {
  if (!fs.existsSync(SRC)) return null;
  const src = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const rows = src.questions.slice(0, 3).map((q, i) => {
    const c = JSON.parse(JSON.stringify(q));
    c.source = '2024年国家公务员录用考试《行测》（副省）第' + (i + 1) + '题';
    return c;
  });
  fs.mkdirSync(TMP, { recursive: true });
  const file = path.join(TMP, '按钮禁选测试' + rows.length + '题.json');
  fs.writeFileSync(file, JSON.stringify({ name: '按钮禁选测试', questionCount: rows.length, questions: rows }));
  return { file, n: rows.length };
}

(async () => {
  const fx = buildFixture();
  if (!fx) { console.error('源题库不存在：' + SRC); process.exit(2); }

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { await d.dismiss(); });

  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1200);
  await p.setInputFiles('#fileInput', [fx.file]);
  for (let i = 0; i < 60; i++) {
    await sleep(400);
    if (await p.evaluate(() => getZoneQuestions('gk', '__all__').length) >= fx.n) break;
  }
  await p.evaluate(() => switchZone('gk'));
  await sleep(1500);

  // 四个按钮都要出现：答题（才能让解析按钮行和 AI 按钮都渲染）
  await p.evaluate(() => {
    const q = filteredQuestions[0];
    const first = document.querySelector('#content .question.visible .q-options .option');
    if (first) first.click();
  });
  await sleep(900);

  // —— A：computed 样式 ——
  const styles = await p.evaluate(() => {
    const pick = sel => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const cs = getComputedStyle(el);
      return {
        useSelect: cs.userSelect || cs.webkitUserSelect,
        webkit: cs.webkitUserSelect,
        callout: cs.webkitTouchCallout
      };
    };
    return {
      row: pick('.q-btn-row'),
      sol: pick('.q-solution-toggle'),
      ai: pick('.q-ai-btn'),
      chat: pick('.q-chat-btn'),
      note: pick('.q-note-btn'),
      para: pick('#content .question.visible .q-content') || pick('#content .question.visible')
    };
  });
  console.log('  computed:', JSON.stringify(styles));

  const isNone = o => !!o && (o.useSelect === 'none');
  check('A1 「显示解析」不可选', isNone(styles.sol), styles.sol && styles.sol.useSelect);
  check('A2 「AI 简化解析」不可选', isNone(styles.ai), styles.ai && styles.ai.useSelect);
  check('A3 「AI 答疑」不可选', isNone(styles.chat), styles.chat && styles.chat.useSelect);
  check('A4 「心得」不可选', isNone(styles.note), styles.note && styles.note.useSelect);
  check('B1 按钮行容器不可选', isNone(styles.row), styles.row && styles.row.useSelect);
  check('B2 四个按钮的 -webkit-user-select 也是 none',
    !!styles.sol && styles.sol.webkit === 'none' && !!styles.ai && styles.ai.webkit === 'none'
    && !!styles.chat && styles.chat.webkit === 'none' && !!styles.note && styles.note.webkit === 'none',
    [styles.sol && styles.sol.webkit, styles.ai && styles.ai.webkit, styles.chat && styles.chat.webkit, styles.note && styles.note.webkit].join('/'));

  // —— C：真在按钮上按住拖一段，看选区 ——
  const drag = async (sel) => {
    const box = await p.evaluate(s => {
      const el = document.querySelector(s);
      if (!el) return null;
      el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect();
      return { x1: Math.round(r.left + 4), y: Math.round(r.top + r.height / 2), x2: Math.round(r.right - 4) };
    }, sel);
    if (!box) return null;
    await sleep(200);
    await p.mouse.move(box.x1, box.y);
    await p.mouse.down();
    await p.mouse.move(box.x2, box.y, { steps: 12 });
    await sleep(120);
    await p.mouse.up();
    await sleep(200);
    return p.evaluate(() => {
      const s = window.getSelection();
      return s ? s.toString() : '';
    });
  };

  const selSol = await drag('.q-solution-toggle');
  check('C1 拖选「显示解析 / 隐藏解析」按钮，选区为空',
    selSol !== null && !/显示解析|隐藏解析/.test(selSol),
    JSON.stringify(selSol));
  check('C1b 拖选后整段选区确实为空', selSol !== null && selSol.trim() === '', JSON.stringify(selSol));

  const selAi = await drag('.q-ai-btn');
  check('C2 拖选「AI 简化解析」按钮，选区不含该文案',
    selAi !== null && !/AI\s*简化解析/.test(selAi), JSON.stringify(selAi));

  const selChat = await drag('.q-chat-btn');
  check('C3 拖选「AI 答疑」按钮，选区不含该文案',
    selChat !== null && !/AI\s*答疑/.test(selChat), JSON.stringify(selChat));

  const selNote = await drag('.q-note-btn');
  check('C4 拖选「心得」按钮，选区不含该文案',
    selNote !== null && !/心得/.test(selNote), JSON.stringify(selNote));

  // —— D：题干正文仍可选 ——
  const paraSel = await p.evaluate(() => {
    const el = document.querySelector('#content .question.visible .q-content') || document.querySelector('#content .question.visible');
    if (!el) return null;
    const r = document.createRange();
    r.selectNodeContents(el);
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(r);
    const txt = s.toString();
    s.removeAllRanges();
    const cs = getComputedStyle(el);
    return { len: txt.length, useSelect: cs.userSelect };
  });
  check('D1 题干正文仍可选中（不误伤复制）', !!paraSel && paraSel.len > 10 && paraSel.useSelect !== 'none',
    paraSel && (paraSel.len + ' 字 / user-select=' + paraSel.useSelect));

  // —— E：按钮点击仍有效 ——
  await p.evaluate(() => {
    const el = document.querySelector('#content .question.visible .q-note-btn');
    if (el) el.scrollIntoView({ block: 'center' });
  });
  await sleep(200);
  const notePos = await p.evaluate(() => {
    const el = document.querySelector('#content .question.visible .q-note-btn');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  });
  // 注意：C4 的拖选本身会在心得按钮上派发一次 click，所以这里比较「点前 / 点后」的展开状态，
  // 不假定点击前一定是收起（第一次写死 true 就栽在这）。
  const noteBefore = await p.evaluate(() => !!document.querySelector('.q-note-box.show'));
  await p.mouse.click(notePos.x, notePos.y);
  await sleep(600);
  const noteAfter = await p.evaluate(() => !!document.querySelector('.q-note-box.show'));
  check('E1 禁选后「心得」点击仍有效（展开状态翻转）', noteBefore !== noteAfter,
    noteBefore + ' → ' + noteAfter);

  check('F1 无 JS 报错', errs.length === 0, errs.join(' | '));

  console.log('\n' + (fails === 0 ? '✅ 全部通过' : '❌ 失败 ' + fails + ' 项'));
  await b.close();
  process.exit(fails === 0 ? 0 : 1);
})();
