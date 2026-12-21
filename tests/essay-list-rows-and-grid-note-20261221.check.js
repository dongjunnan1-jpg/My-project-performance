/**
 * 回归 2026-12-21：申论列表视图「按年/试卷卡片 + 紧凑题目行」（用户参考图一）
 *                 + 我的笔记「方格稿纸」样式（用户参考图二，仅外观，逻辑不变）
 *
 * 断言：
 *   A 列表结构：每套试卷一张卡（默认展开），头行=省份+年份+卷名，副行=省份 · 年份 · N题；
 *     每道题一行 .essay-row：彩色题型徽标 + 省份/话题灰标签 + 单行题干摘要（题号中文数字开头、
 *     无 HTML 残留、无「材料材料」重复）+ 右侧「作答」；桌面行高 ≤56px、摘要单行省略；
 *     行内完整题卡默认折叠（不可见）。
 *   B 展开/收起：点第一行展开出原完整题卡（.essay-paper + .essay-split + 笔记框），
 *     再点收起；同一时间只展开被点的那一行。
 *   C 你的作答=方格稿纸：计算样式含两条线性渐变、格子 24px = 字号 = 行高、标签「✏️ 你的作答」、
 *     data-limit 取自题干字数要求、格子列/行/总格数落在 data-grid-*；placeholder「在此书写你的答案…」；
 *     输入 → 计数「N 字」、essayNotesCache 落值；收起再展开值还在；清除按钮仍在。
 *   D 手机 390：无横向溢出；行内摘要换到第二行（两行截断）；格子 20px = 字号 = 行高。
 *   E 全程无 JS 报错。
 *
 * 跑法：NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/essay-list-rows-and-grid-note-20261221.check.js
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
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  const p = await ctx.newPage();
  p.on('pageerror', e => errs.push(e.message));
  await p.goto(APP, { waitUntil: 'load', timeout: 120000 }); await sleep(1200);
  await p.setInputFiles('#fileInput', [FX]);
  for (let i = 0; i < 100; i++) { await sleep(350); if (await p.evaluate(() => typeof getZoneQuestions === 'function' && getZoneQuestions('sl', '__all__').length > 0)) break; }
  await p.evaluate(() => switchZone('sl')); await sleep(1200);
  await p.evaluate(() => essaySetView('list')); await sleep(1800);

  /* ============ A 列表结构 ============ */
  const a = await p.evaluate(() => {
    const gs = Array.from(document.querySelectorAll('#content details.essay-paper-group'));
    const rows = Array.from(document.querySelectorAll('#content .essay-row'));
    /* 折叠的 <details> 子节点在 Chrome 里仍能拿到布局盒（rect 非 0），要用 checkVisibility 判断真实可见性 */
    const vis = el => (typeof el.checkVisibility === 'function' ? el.checkVisibility({ checkVisibilityCSS: true }) : !!el.offsetParent) && el.getClientRects().length > 0;
    const first = rows[0];
    const stem0 = first ? first.querySelector('.essay-row-stem') : null;
    const cs0 = stem0 ? getComputedStyle(stem0) : null;
    return {
      groups: gs.length,
      openGroups: gs.filter(g => g.open).length,
      rows: rows.length,
      headLine1: gs[0] ? gs[0].querySelector('.epg-line1').innerText.replace(/\s+/g, ' ').trim() : '',
      headLine2: gs[0] ? gs[0].querySelector('.epg-line2').innerText.trim() : '',
      headShape: !!gs[0] && !!gs[0].querySelector('.epg-prov') && !!gs[0].querySelector('.epg-year') && !!gs[0].querySelector('.epg-name'),
      allHead2: gs.every(g => /\d{4}年 · \d+题$/.test((g.querySelector('.epg-line2') || { innerText: '' }).innerText.trim())),
      rowsAllOk: rows.every(r => {
        const badge = r.querySelector('.essay-type-badge');
        const tags = r.querySelectorAll('.essay-row-tag');
        const stem = r.querySelector('.essay-row-stem');
        const go = r.querySelector('.essay-row-go');
        return badge && badge.textContent.trim() && getComputedStyle(badge).backgroundColor !== 'rgba(0, 0, 0, 0)' &&
          tags.length >= 1 && stem && stem.textContent.trim() && !/[<>]/.test(stem.textContent) &&
          go && go.textContent.trim() === '作答';
      }),
      stemsBad: rows.map(r => r.querySelector('.essay-row-stem').textContent).filter(t => /材料\s*材料/.test(t)),
      firstStem: stem0 ? stem0.textContent : '',
      firstStemPrefix: stem0 ? /^[一二三四五六七八九十]+、/.test(stem0.textContent) : false,
      noWrap: cs0 ? (cs0.whiteSpace === 'nowrap' && cs0.textOverflow === 'ellipsis' && cs0.overflow === 'hidden') : false,
      rowH: first ? Math.round(first.getBoundingClientRect().height) : 0,
      detailsVisible: Array.from(document.querySelectorAll('#content .essay-row-detail')).filter(vis).length,
      detailCount: document.querySelectorAll('#content .essay-row-detail').length,
      badges: Array.from(new Set(rows.map(r => r.querySelector('.essay-type-badge').textContent.trim())))
    };
  });
  check('A1 试卷卡全部默认展开（20 套/页），题行数 > 试卷数', a.groups > 0 && a.openGroups === a.groups && a.rows > a.groups, JSON.stringify({ groups: a.groups, open: a.openGroups, rows: a.rows }));
  check('A2 卡片头行 = 省份 + 年份 + 卷名；副行 = 省份 · 年份 · N题', a.headShape && /^北京 2025 /.test(a.headLine1) && a.allHead2, JSON.stringify({ l1: a.headLine1, l2: a.headLine2 }));
  check('A3 每行都有彩色题型徽标 + 标签 + 纯文本摘要 + 「作答」', a.rowsAllOk && a.summaryOk !== false, JSON.stringify({ badges: a.badges }));
  check('A4 摘要题号用中文数字开头、无 HTML、无「材料材料」重复', a.firstStemPrefix && a.stemsBad.length === 0 && a.firstStem.length > 8, JSON.stringify({ head: a.firstStem.slice(0, 34), bad: a.stemsBad.length }));
  check('A5 桌面摘要单行省略、行高 ≤56px', a.noWrap && a.rowH > 30 && a.rowH <= 56, JSON.stringify({ rowH: a.rowH, noWrap: a.noWrap }));
  check('A6 行内完整题卡默认折叠（不可见）', a.detailsVisible === 0 && a.detailCount === a.rows, JSON.stringify({ vis: a.detailsVisible, total: a.detailCount }));

  /* ============ B 展开 / 收起 ============ */
  const firstSummary = p.locator('#content .essay-row > summary').first();
  await firstSummary.scrollIntoViewIfNeeded();
  await firstSummary.click(); await sleep(500);
  const b1 = await p.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('#content .essay-row'));
    const r0 = rows[0];
    const detail = r0.querySelector('.essay-row-detail');
    const dr = detail.getBoundingClientRect();
    const paper = detail.querySelector('.essay-paper');
    const pr = paper ? paper.getBoundingClientRect() : { width: 0, height: 0 };
    return {
      openCount: rows.filter(r => r.open).length,
      detailH: Math.round(dr.height), paperH: Math.round(pr.height),
      hasSplit: !!detail.querySelector('.essay-split'),
      hasNote: !!detail.querySelector('.essay-note-input'),
      hasAnswer: !!detail.querySelector('.essay-answer'),
      noteKey: detail.querySelector('.essay-note-input') ? detail.querySelector('.essay-note-input').dataset.key : ''
    };
  });
  check('B1 点第一行展开出完整题卡（材料/题目+参考答案+笔记），仅该行展开', b1.openCount === 1 && b1.detailH > 200 && b1.paperH > 200 && b1.hasSplit && b1.hasNote && b1.hasAnswer && !!b1.noteKey, JSON.stringify(b1));
  await p.screenshot({ path: path.join(__dirname, '..', 'docs', '20261221-申论列表-紧凑题目行.png') });

  /* ============ C 我的笔记：方格稿纸外观 + 保存逻辑不变 ============ */
  const c = await p.evaluate(() => {
    const ta = document.querySelector('.essay-row[open] .essay-note-input');
    if (!ta) return null;
    const cs = getComputedStyle(ta);
    return {
      bgImage: cs.backgroundImage, bgSize: cs.backgroundSize, bgAttach: cs.backgroundAttachment,
      lineHeight: cs.lineHeight, fontSize: cs.fontSize, label: ta.closest('.essay-note-box').querySelector('.essay-note-label').textContent.trim(),
      limit: ta.dataset.limit, cols: +ta.dataset.gridCols, rows: +ta.dataset.gridRows, cells: +ta.dataset.gridCells,
      placeholder: ta.getAttribute('placeholder'),
      clearBtn: !!document.querySelector('.essay-row[open] .essay-note-clear-btn2')
    };
  });
  check('C1 你的作答=方格稿纸：两条渐变、格子24px=字号=行高、按题干字数给格、标签「✏️ 你的作答」', !!c && (c.bgImage.match(/linear-gradient/g) || []).length === 2 && c.bgSize === '24px 24px' && c.lineHeight === '24px' && c.fontSize === '24px' && c.bgAttach === 'local' && c.label.replace(/[^\u4e00-\u9fa5]/g, '') === '你的作答' && c.limit === '300' && c.cols > 0 && c.rows === Math.ceil(300 / c.cols) && c.cells === c.cols * c.rows, JSON.stringify(c));
  check('C2 placeholder 为「在此书写你的答案…」，清除按钮仍在', !!c && c.placeholder === '在此书写你的答案…' && c.clearBtn, c && c.placeholder);
  const note = p.locator('.essay-row[open] .essay-note-input').first();
  await note.scrollIntoViewIfNeeded();
  await note.fill('测试作答内容'); await sleep(500);
  const c3 = await p.evaluate(() => {
    const ta = document.querySelector('.essay-row[open] .essay-note-input');
    const box = ta.closest('.essay-note-box');
    const cnt = box.querySelector('.essay-note-count').textContent.trim();
    return { val: ta.value, cnt, key: ta.dataset.key, saved: (typeof essayNotesCache === 'object' && essayNotesCache) ? essayNotesCache[ta.dataset.key] : null };
  });
  check('C3 输入即时计数与保存：6 字 + essayNotesCache 有值', c3.val === '测试作答内容' && c3.cnt === '6 字' && c3.saved === '测试作答内容', JSON.stringify({ cnt: c3.cnt, saved: c3.saved }));
  await p.screenshot({ path: path.join(__dirname, '..', 'docs', '20261221-我的笔记-方格稿纸.png') });
  // 收起再展开：值保持
  await firstSummary.click(); await sleep(300);
  await firstSummary.click(); await sleep(600);
  const c4 = await p.evaluate(() => {
    const ta = document.querySelector('.essay-row[open] .essay-note-input');
    return { closedOthers: document.querySelectorAll('.essay-row[open]').length, val: ta ? ta.value : '', cnt: ta && ta.closest('.essay-note-box').querySelector('.essay-note-count').textContent.trim() };
  });
  check('C4 再点收起→再展开：笔记值与字数保持', c4.closedOthers === 1 && c4.val === '测试作答内容' && c4.cnt === '6 字', JSON.stringify(c4));

  /* ============ D 手机 390 ============ */
  await p.evaluate(() => { const r = document.querySelector('.essay-row'); if (r) r.open = false; window.scrollTo(0, 0); });
  await p.setViewportSize({ width: 390, height: 844 }); await sleep(800);
  const d = await p.evaluate(() => {
    const r0 = document.querySelector('.essay-row');
    const sum = r0.querySelector('summary');
    const stem = r0.querySelector('.essay-row-stem');
    const cs = getComputedStyle(stem);
    const firstG = document.querySelector('.essay-paper-group');
    const fr = firstG.getBoundingClientRect();
    return {
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      sumH: Math.round(sum.getBoundingClientRect().height),
      stemWrap: cs.whiteSpace === 'normal', clamp: cs.webkitLineClamp || cs.getPropertyValue('-webkit-line-clamp'),
      stemH: Math.round(stem.getBoundingClientRect().height), stemLh: parseFloat(cs.lineHeight),
      goTop: Math.round(r0.querySelector('.essay-row-go').getBoundingClientRect().top - sum.getBoundingClientRect().top),
      groupW: Math.round(fr.width), innerW: window.innerWidth
    };
  });
  check('D1 390px 无横向溢出，卡片在视口内', d.overflow <= 1 && d.groupW <= d.innerW, JSON.stringify({ overflow: d.overflow, w: d.groupW }));
  check('D2 手机行内摘要换到下一行并最多两行（不挤成一团）', d.stemWrap && String(d.clamp) === '2' && d.stemH <= d.stemLh * 2 + 2 && d.stemH > d.stemLh && d.goTop < 40, JSON.stringify({ stemH: d.stemH, lh: d.stemLh, clamp: d.clamp, goTop: d.goTop }));
  // 手机上格子 = 28px
  await p.evaluate(() => { const g = document.querySelector('.essay-row'); if (g) g.open = true; });
  await sleep(500);
  const d3 = await p.evaluate(() => {
    const ta = document.querySelector('.essay-row[open] .essay-note-input');
    if (!ta) return null;
    const cs = getComputedStyle(ta);
    return { bgSize: cs.backgroundSize, lh: cs.lineHeight, fs: cs.fontSize };
  });
  check('D3 手机笔记格子 20px、行高 20px、字号 20px（一字一格）', !!d3 && d3.bgSize === '20px 20px' && d3.lh === '20px' && d3.fs === '20px', JSON.stringify(d3));
  await p.screenshot({ path: path.join(__dirname, '..', 'docs', '20261221-申论列表-手机390.png') });

  /* 暗夜皮肤下稿纸网格与列表行仍有配色（不落回白底 / 深字） */
  const d4 = await p.evaluate(() => {
    document.body.classList.add('skin-dark');
    const ta = document.querySelector('.essay-row[open] .essay-note-input');
    const cs = getComputedStyle(ta);
    const head = getComputedStyle(document.querySelector('.epg-line1') || document.body);
    const out = { grads: (cs.backgroundImage.match(/linear-gradient/g) || []).length, bgSize: cs.backgroundSize, color: head.color };
    document.body.classList.remove('skin-dark');
    return out;
  });
  check('D4 暗夜皮肤：稿纸网格保留 + 卡片标题为浅色', d4.grads === 2 && d4.bgSize === '20px 20px' && /rgb\(241, 245, 249\)/.test(d4.color), JSON.stringify(d4));

  /* ============ F 综应（zy）沿用同一套列表行与格子笔记 ============ */
  {
    const ZY = path.join(KU, '综应题目', '综应_A_带材料_854题.json');
    if (!fs.existsSync(ZY)) { check('F0 综应夹具存在', false, ZY); }
    else {
      const ctx2 = await b.newContext({ viewport: { width: 1280, height: 900 } });
      const p2 = await ctx2.newPage();
      p2.on('pageerror', e => errs.push('[zy] ' + e.message));
      await p2.goto(APP, { waitUntil: 'load', timeout: 120000 }); await sleep(1200);
      await p2.setInputFiles('#fileInput', [ZY]);
      for (let i = 0; i < 100; i++) { await sleep(350); if (await p2.evaluate(() => typeof getZoneQuestions === 'function' && getZoneQuestions('zy', '__all__').length > 0)) break; }
      await p2.evaluate(() => switchZone('zy')); await sleep(1200);
      await p2.evaluate(() => essaySetView('list')); await sleep(1800);
      const f = await p2.evaluate(() => {
        const gs = Array.from(document.querySelectorAll('#content details.essay-paper-group'));
        const rows = Array.from(document.querySelectorAll('#content .essay-row'));
        const dupTag = rows.some(r => { const t = r.querySelectorAll('.essay-row-tag'); return t.length === 2 && t[0].textContent === t[1].textContent; });
        return {
          groups: gs.length, open: gs.filter(g => g.open).length, rows: rows.length,
          okRows: rows.every(r => r.querySelector('.essay-type-badge') && r.querySelector('.essay-type-badge').textContent.trim() && r.querySelector('.essay-row-stem') && r.querySelector('.essay-row-stem').textContent.trim() && r.querySelector('.essay-row-go') && r.querySelector('.essay-row-go').textContent.trim() === '作答'),
          dupTag, head2: gs[0] ? gs[0].querySelector('.epg-line2').innerText.trim() : '',
          badges: Array.from(new Set(rows.map(r => r.querySelector('.essay-type-badge').textContent.trim())))
        };
      });
      check('F1 综应列表视图：试卷卡默认展开、每道题一行（题型徽标+标签+摘要+作答）', f.groups > 0 && f.open === f.groups && f.rows >= f.groups && f.okRows, JSON.stringify(f));
      check('F2 综应重复标签去重（「线上模考」不再并排出现两次）', !f.dupTag, JSON.stringify({ head2: f.head2 }));
      await p2.locator('#content .essay-row > summary').first().click(); await sleep(700);
      const f3 = await p2.evaluate(() => {
        const r0 = document.querySelector('#content .essay-row[open]');
        if (!r0) return null;
        const ta = r0.querySelector('.essay-note-input');
        const cs = ta ? getComputedStyle(ta) : null;
        const sr = r0.querySelector('.essay-row-detail').getBoundingClientRect();
        return { paper: !!r0.querySelector('.essay-paper .essay-split'), detailH: Math.round(sr.height), note: !!ta, bgSize: cs && cs.backgroundSize, lh: cs && cs.lineHeight, grads: cs ? (cs.backgroundImage.match(/linear-gradient/g) || []).length : 0, ph: ta && ta.getAttribute('placeholder') };
      });
      check('F3 综应题行展开：完整分栏题卡 + 方格笔记（24px 格）', !!f3 && f3.paper && f3.detailH > 200 && f3.note && f3.bgSize === '24px 24px' && f3.lh === '24px' && f3.grads === 2 && f3.ph === '在此书写你的答案…', JSON.stringify(f3));
      await p2.evaluate(() => { const n = document.querySelector('.essay-row[open] .essay-note-box'); if (n) n.scrollIntoView({ block: 'center' }); }); await sleep(400);
      await p2.screenshot({ path: path.join(__dirname, '..', 'docs', '20261221-综应列表-紧凑题目行.png') });
      await ctx2.close();
    }
  }

  check('E 全程无 JS 报错', errs.length === 0, errs.join(' | '));
  await b.close();
  console.log(fails ? '\n共 ' + fails + ' 项失败' : '\n全部通过');
  process.exit(fails ? 1 : 0);
})();
