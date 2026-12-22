/**
 * 回归 2026-12-21：申论/综应「你的作答」方格稿纸升级为「一字一格 + 按题目字数要求给格」
 *
 * 用户口径：
 *   · 「我的笔记」改名「你的作答」（对齐参考图二上的「你的作答」）；
 *   · 一个字占一个格：格子边长 = 字号 = 行高（楷体汉字每字 1em = 一格）；
 *   · 格数按题目字数要求：不超过 200 字 → 200 格、不超过 300 字 → 300 格、1000～1200 字 → 1200 格。
 *
 * 断言：
 *   A parseEssayNoteLimit 解析各种字数要求（不超过 / 以内 / 区间取上限 / 不少于 / 左右 / 全角数字 / 无要求→0）
 *   B 桌面展开第一行（限 300 字）：标签「✏️ 你的作答」；font-size = line-height = 格子 24px；
 *     列数=floors((可用宽-内边距-边框)/24)；行数=ceil(300/列)；宽高均为 24px 整数倍；总格数∈[300, 300+列-1]；
 *     同一字体下 10 个汉字宽 = 10 × 24px（一字一格）。
 *   C 换一题限 200 字与一题 1000～1200 字：data-limit 分别为 200 / 1200，行数按各自上限换算。
 *   D 超格自动加行：写 400 字（>300 格）→ 高度按 24px 整行增长且内容不溢出；清除确认后回到基准高度。
 *   E 手机 390：格子 20px = 字号 = 行高，300 字第 12 列 × 25 行 = 300 格恰好，无横向溢出。
 *   F 全程无 JS 报错。
 *
 * 跑法：NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/essay-note-grid-onechar-20261221.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const KU = '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/总库';
const FX = path.join(KU, '申论总库', '申论_2025_64卷.json');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};

(async () => {
  if (!fs.existsSync(FX)) { console.error('缺题库文件：' + FX); process.exit(2); }
  const b = await chromium.launch({ channel: 'chrome' });
  const errs = [];
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  p.on('pageerror', e => errs.push(e.message));
  await p.goto(APP, { waitUntil: 'load', timeout: 120000 }); await sleep(1200);
  await p.setInputFiles('#fileInput', [FX]);
  for (let i = 0; i < 100; i++) { await sleep(350); if (await p.evaluate(() => typeof getZoneQuestions === 'function' && getZoneQuestions('sl', '__all__').length > 0)) break; }
  await p.evaluate(() => switchZone('sl')); await sleep(1200);
  await p.evaluate(() => essaySetView('list')); await sleep(1800);

  /* ============ A 字数要求解析 ============ */
  const a = await p.evaluate(() => {
    const cases = [
      ['请概括……不超过300字。', 300],
      ['要求：不超过 200 字。', 200],
      ['字数不超过250字', 250],
      ['要求：不超过３００字', 300],
      ['字数在600字左右', 600],
      ['总字数1000～1200字', 1200],
      ['800-1000字', 1000],
      ['不少于800字', 800],
      ['300字以内', 300],
      ['200字以下', 200],
      ['字数800字', 800],
      ['没有提字数要求', 0]
    ];
    const bad = [];
    cases.forEach(([t, want]) => { const got = parseEssayNoteLimit({ content: t }); if (got !== want) bad.push([t, got, want]); });
    return { bad, total: cases.length };
  });
  check('A 字数要求解析 12 种写法全部命中', a.bad.length === 0, JSON.stringify(a.bad));

  /* ============ B 桌面：第一题（限 300 字）一字一格 + 300 格 ============ */
  await p.evaluate(() => { const r = document.querySelector('#content .essay-row'); r.open = true; }); await sleep(800);
  const info = () => p.evaluate(() => {
    const ta = document.querySelector('.essay-row[open] .essay-note-input');
    if (!ta) return null;
    const cs = getComputedStyle(ta), r = ta.getBoundingClientRect();
    const box = ta.closest('.essay-note-box'), bcs = getComputedStyle(box);
    const avail = box.clientWidth - parseFloat(bcs.paddingLeft) - parseFloat(bcs.paddingRight);
    const padL = parseFloat(cs.paddingLeft), padR = parseFloat(cs.paddingRight), padT = parseFloat(cs.paddingTop), padB = parseFloat(cs.paddingBottom);
    const bd = parseFloat(cs.borderLeftWidth), bdT = parseFloat(cs.borderTopWidth);
    const fam = cs.fontFamily;
    const s = document.createElement('span'); s.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;font-size:' + cs.fontSize + ';font-family:' + fam + ';font-feature-settings:' + cs.fontFeatureSettings + ';font-kerning:' + cs.fontKerning;
    const body = ta.closest('details').closest('.essay-row-detail') || ta.parentElement; body.appendChild(s);
    s.textContent = '中'.repeat(10); const w10 = s.getBoundingClientRect().width;
    const mix = '“2025”年，A卷。'; s.textContent = mix; const wMix = s.getBoundingClientRect().width; s.remove();
    return {
      label: box.querySelector('.essay-note-label').textContent.trim(),
      limit: +ta.dataset.limit, cols: +ta.dataset.gridCols, rows: +ta.dataset.gridRows, cells: +ta.dataset.gridCells,
      cell: parseFloat(cs.getPropertyValue('--nk')), fs: parseFloat(cs.fontSize), lh: parseFloat(cs.lineHeight), bgSize: cs.backgroundSize,
      w: r.width, h: r.height, avail, padL, padR, padT, padB, bd, bdT, w10, wMix, mixLen: mix.length,
      scrollH: ta.scrollHeight, clientH: ta.clientHeight
    };
  });
  const B = await info();
  const bCols = B.cols, bRows = B.rows;
  check('B1 标签改为「你的作答」，data-limit=300', B.label.replace(/[^\u4e00-\u9fa5]/g, '') === '你的作答' && B.label.indexOf('我的笔记') < 0 && B.limit === 300, JSON.stringify({ label: B.label, limit: B.limit }));
  check('B2 一字一格几何条件：格子 24px = 字号 24px = 行高 24px，背景 24×24，10 汉字宽 = 240px',
    B.cell === 24 && B.fs === 24 && B.lh === 24 && B.bgSize === '24px 24px' && Math.abs(B.w10 - 240) < 0.5, JSON.stringify({ cell: B.cell, fs: B.fs, lh: B.lh, bg: B.bgSize, w10: B.w10 }));
  check('B2b 数字/字母/引号/标点也一字一格：混合串「“2025”年，A卷。」宽 = 字数 × 24px',
    Math.abs(B.wMix - B.mixLen * 24) < 0.6, JSON.stringify({ mix: B.mixLen, wMix: B.wMix, want: B.mixLen * 24 }));
  check('B3 列数按可用宽取整、行数按 300 字上限换算、宽高为格子整数倍',
    B.cols === Math.floor((B.avail - B.padL - B.padR - 2 * B.bd) / 24) &&
    B.rows === Math.ceil(300 / B.cols) &&
    Math.abs(B.w - (B.cols * 24 + B.padL + B.padR + 2 * B.bd)) < 0.6 &&
    Math.abs(B.h - (B.rows * 24 + B.padT + B.padB + 2 * B.bdT)) < 0.6, JSON.stringify({ cols: B.cols, rows: B.rows, w: B.w, h: B.h }));
  check('B4 总格数 ≥ 300 且不超过「300 + 列数 - 1」（最后一行补满到整行）',
    B.cells === B.cols * B.rows && B.cells >= 300 && B.cells <= 300 + B.cols - 1, JSON.stringify({ cols: B.cols, rows: B.rows, cells: B.cells }));

  /* ============ C 另外两题：200 字 / 1000～1200 字 ============ */
  const c = await p.evaluate(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const out = {};
    const wanted = new Set([200, 1200]);
    const rows = Array.from(document.querySelectorAll('.essay-row'));
    for (const row of rows) {
      if (!wanted.size) break;
      if (row.open) continue; // 保留 B 已展开的第一题
      row.open = true; await wait(90);
      const ta = row.querySelector('.essay-note-input');
      const lim = ta ? +ta.dataset.limit : -1;
      if (wanted.has(lim)) {
        const cs = getComputedStyle(ta);
        out[lim] = { limit: lim, cols: +ta.dataset.gridCols, rows: +ta.dataset.gridRows, cells: +ta.dataset.gridCells, h: ta.getBoundingClientRect().height, cell: parseFloat(cs.getPropertyValue('--nk')), rowOpen: row.open };
        wanted.delete(lim);
      }
      row.open = false;
    }
    return out;
  });
  check('C1 限 200 字的题：data-limit=200，行数=ceil(200/列)，总格数 ∈ [200, 200+列-1]',
    !!c[200] && c[200].limit === 200 && c[200].rows === Math.ceil(200 / c[200].cols) && c[200].cells >= 200 && c[200].cells <= 200 + c[200].cols - 1, JSON.stringify(c[200]));
  check('C2 限 1000～1200 字的题：按上限 1200 给格，行数=ceil(1200/列)',
    !!c[1200] && c[1200].limit === 1200 && c[1200].rows === Math.ceil(1200 / c[1200].cols) && c[1200].cells >= 1200 && c[1200].cells <= 1200 + c[1200].cols - 1, JSON.stringify(c[1200]));

  /* ============ D 超格自动加行 + 清除复位 ============ */
  const note = p.locator('.essay-row[open] .essay-note-input').first();
  await note.scrollIntoViewIfNeeded();
  await note.fill('字'.repeat(400)); await sleep(600);
  const d1 = await p.evaluate(() => {
    const ta = document.querySelector('.essay-row[open] .essay-note-input');
    const r = ta.getBoundingClientRect(), cs = getComputedStyle(ta);
    return { rows: +ta.dataset.gridRows, h: r.height, sh: ta.scrollHeight, ch: ta.clientHeight, cell: parseFloat(cs.getPropertyValue('--nk')), base: ta.__noteBaseH };
  });
  check('D1 写 400 字超出 300 格：自动向下加行（高度整行增长）且不裁字',
    d1.rows === bRows && d1.h > d1.base + 48 && d1.sh <= d1.ch + 1 && Math.round((d1.h - d1.base) % d1.cell) === 0, JSON.stringify(d1));
  await p.locator('.essay-row[open] .essay-note-clear-btn2').click(); await sleep(250);
  const hasConfirm = await p.locator('#confirmOverlay.show #confirmYes').count();
  if (hasConfirm) await p.locator('#confirmOverlay.show #confirmYes').click();
  await sleep(500);
  const d2 = await p.evaluate(() => {
    const ta = document.querySelector('.essay-row[open] .essay-note-input');
    return { val: ta.value, h: ta.getBoundingClientRect().height, base: ta.__noteBaseH, cnt: ta.closest('.essay-note-box').querySelector('.essay-note-count').textContent.trim() };
  });
  check('D2 清除后内容为空、格子高度回到基准行数、计数 0 字',
    d2.val === '' && Math.abs(d2.h - d2.base) < 0.6 && Math.abs(d2.h - B.h) < 0.6 && d2.cnt === '0 字', JSON.stringify(d2));

  /* ============ E 手机 390 ============ */
  await p.setViewportSize({ width: 390, height: 844 }); await sleep(900);
  const e = await p.evaluate(() => {
    const ta = document.querySelector('.essay-row[open] .essay-note-input');
    const r = ta.getBoundingClientRect(), cs = getComputedStyle(ta), box = ta.closest('.essay-note-box').getBoundingClientRect();
    return {
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      cell: parseFloat(cs.getPropertyValue('--nk')), fs: parseFloat(cs.fontSize), lh: parseFloat(cs.lineHeight), bgSize: cs.backgroundSize,
      cols: +ta.dataset.gridCols, rows: +ta.dataset.gridRows, cells: +ta.dataset.gridCells, w: r.width, h: r.height, boxW: box.width
    };
  });
  check('E1 手机格子 20px = 字号 = 行高，网格 20×20', e.cell === 20 && e.fs === 20 && e.lh === 20 && e.bgSize === '20px 20px', JSON.stringify({ cell: e.cell, fs: e.fs, lh: e.lh, bg: e.bgSize }));
  check('E2 手机限 300 字：12 列 × 25 行 = 300 格恰好，框在笔记盒内且页面无横向溢出',
    e.cols === 12 && e.rows === 25 && e.cells === 300 && e.w <= e.boxW && e.overflow <= 1, JSON.stringify(e));
  await p.evaluate(() => { const n = document.querySelector('.essay-row[open] .essay-note-box'); if (n) n.scrollIntoView({ block: 'center' }); }); await sleep(400);
  await p.screenshot({ path: path.join(__dirname, '..', 'docs', '20261221-你的作答-方格稿纸-一字一格.png') });

  check('F 全程无 JS 报错', errs.length === 0, errs.join(' | '));
  await b.close();
  console.log(fails ? '\n共 ' + fails + ' 项失败' : '\n全部通过');
  process.exit(fails ? 1 : 0);
})();
