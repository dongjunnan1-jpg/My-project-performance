#!/usr/bin/env node
/**
 * 上传/导入结果弹窗 · 与「恢复结果」同皮（2026-12-13 用户要求）
 *
 * 用户原话：「导入备份那个面板改动了，那上传文件这个面板也要跟它一致。」
 * 现象：上传同名文件后弹的是原生 alert（一整段带回车的纯文本），与备份恢复的
 *       .rs-* 结构化卡片观感割裂。
 *
 * 断言：
 *   A. 全部重复（内容一致）→ 结构化弹窗：标题「内容无变化」、KPI 12 / 0、含「未新增文件」提示；
 *   B. 点「知道了」能关闭，遮罩移除；
 *   C. 同名文件带 3 道新题 → 「合并导入完成」、KPI 3 / 12、行里有「已存在（未重复写入，进度保留）12 题」；
 *   D. 全程不弹原生 alert（dialog 事件计数为 0）；
 *   E. 390px 手机宽度：卡片不超出视口、无横向溢出、按钮整宽；
 *   F. 暗夜皮肤：卡片底色跟随主题（不是写死白），文字与底有对比。
 *
 * 运行：NODE_PATH=<playwright> node tests/import-result-dialog.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const sleep = ms => new Promise(r => setTimeout(r, ms));

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('✓ ' + name); }
  else { fail++; console.log('✗ ' + name + (detail ? '  →  ' + detail : '')); }
}

function mkQ(i, tag) {
  return {
    id: 'ird' + tag + i,
    content: '导入提示测试第' + i + '题（' + tag + '）：下列说法正确的是？唯一指纹 imp-' + tag + '-' + i,
    options: ['甲' + i, '乙' + i, '丙' + i, '丁' + i],
    answer: 'A',
    analysis: '解析' + i,
    bigCategory: '政治理论', subCategory: '时事政治', leafCategory: '导入提示测试',
    correctRatio: 55
  };
}

const readDialog = p => p.evaluate(() => {
  const ov = document.querySelector('.rs-overlay.imp-dialog');
  if (!ov) return null;
  const box = ov.querySelector('.rs-box');
  const r = box.getBoundingClientRect();
  return {
    title: (ov.querySelector('.rs-title') || {}).textContent || '',
    sub: (ov.querySelector('.rs-sub') || {}).textContent || '',
    kpis: [...ov.querySelectorAll('.rs-kpi-cell')].map(c => ({
      n: (c.querySelector('.rs-kpi-n') || {}).textContent,
      l: (c.querySelector('.rs-kpi-l') || {}).textContent,
      cls: c.className
    })),
    rows: [...ov.querySelectorAll('.rs-row')].map(x => ({
      k: (x.querySelector('.rs-k') || {}).textContent,
      v: (x.querySelector('.rs-v') || {}).textContent,
      zero: x.classList.contains('is-zero')
    })),
    warns: [...ov.querySelectorAll('.rs-warn')].map(w => w.textContent),
    btn: (ov.querySelector('.rs-foot .btn') || {}).textContent || '',
    rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
    vw: window.innerWidth, vh: window.innerHeight,
    hOverflow: box.scrollWidth > box.clientWidth + 1,
    bg: getComputedStyle(box).backgroundColor,
    fg: getComputedStyle(box).color
  };
});

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'imp-dlg-'));
  const fx = path.join(tmp, '模考导入提示_15题.json');
  const v1 = { questions: Array.from({ length: 12 }, (_, i) => mkQ(i, 'v1')) };
  fs.writeFileSync(fx, JSON.stringify(v1));

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 1400, height: 950 } });
  const errs = [], alerts = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { alerts.push(d.message()); await d.accept(); });

  await p.goto(APP, { waitUntil: 'load', timeout: 120000 });
  await sleep(1600);
  await p.selectOption('#zoneSelect', 'mk');
  check('前置：页面提供 showImportResultDialog', await p.evaluate(() => typeof window.showImportResultDialog === 'function'));

  // 首次导入（新文件，按设计不弹窗）
  await p.setInputFiles('#fileInput', [fx]);
  for (let i = 0; i < 60; i++) { await sleep(400); if (await p.evaluate(() => index.mk && index.mk.length === 1)) break; }
  await sleep(800);
  check('前置：新文件导入成功且无弹窗', (await readDialog(p)) === null, '弹窗意外出现');

  // A. 全部重复
  await p.setInputFiles('#fileInput', [fx]);
  let d1 = null;
  for (let i = 0; i < 60; i++) { await sleep(400); d1 = await readDialog(p); if (d1) break; }
  await sleep(600);   // 等 600ms 延迟弹窗逻辑之外的尾部渲染
  check('A1 弹出结构化卡片', !!d1, '未出现 .rs-overlay.imp-dialog');
  check('A2 标题＝内容无变化', !!d1 && d1.title === '内容无变化', d1 && d1.title);
  check('A3 KPI＝已存在 12 / 内容已刷新 0',
    !!d1 && d1.kpis.length === 2 && d1.kpis[0].n === '12' && d1.kpis[0].l === '已存在' && d1.kpis[1].n === '0',
    d1 && JSON.stringify(d1.kpis));
  check('A4 有「未新增文件」提示', !!d1 && d1.warns.some(t => t.indexOf('未新增文件') >= 0), d1 && JSON.stringify(d1.warns));
  check('A5 行里有重复题 12 题', !!d1 && d1.rows.some(r => r.v === '12 题'), d1 && JSON.stringify(d1.rows));
  check('A6 按钮＝知道了', !!d1 && d1.btn === '知道了', d1 && d1.btn);

  // B. 关闭
  await p.evaluate(() => { const b2 = document.querySelector('.rs-overlay.imp-dialog .rs-foot .btn'); if (b2) b2.click(); });
  await sleep(400);
  check('B1 点知道了可关闭', (await readDialog(p)) === null, '遮罩仍在');

  // C. 同名文件 +3 题 → 合并导入（原有 12 题原样保留，只追加 3 道新 id）
  const v2 = { questions: Array.from({ length: 12 }, (_, i) => mkQ(i, 'v1')).concat([0, 1, 2].map(i => mkQ(i, 'add'))) };
  fs.writeFileSync(fx, JSON.stringify(v2));
  await p.setInputFiles('#fileInput', [fx]);
  let d2 = null;
  for (let i = 0; i < 80; i++) { await sleep(400); d2 = await readDialog(p); if (d2) break; }
  check('C1 合并导入弹窗', !!d2, '未出现弹窗');
  check('C2 标题＝合并导入完成', !!d2 && d2.title === '合并导入完成', d2 && d2.title);
  check('C3 KPI＝新增 3 / 已存在 12',
    !!d2 && d2.kpis[0].n === '3' && d2.kpis[0].l === '新增' && d2.kpis[1].n === '12',
    d2 && JSON.stringify(d2.kpis));
  check('C4 行里注明「未重复写入，进度保留」',
    !!d2 && d2.rows.some(r => (r.k || '').indexOf('未重复写入') >= 0 && r.v === '12 题'),
    d2 && JSON.stringify(d2.rows));
  check('C5 文件题数变为 15', await p.evaluate(() => {
    const fid = index.mk[0].id; return index.mk.length === 1 && db.mk[fid].questions.length === 15;
  }), await p.evaluate(() => index.mk.length + '/' + db.mk[index.mk[0].id].questions.length));

  // D. 全程无原生 alert
  check('D1 全程未弹原生 alert', alerts.length === 0, alerts.join(' | ').slice(0, 120));

  // E. 390px 手机宽度布局
  const p2 = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const alerts2 = [];
  p2.on('dialog', async d => { alerts2.push(d.message()); await d.accept(); });
  await p2.goto(APP, { waitUntil: 'load', timeout: 120000 });
  await sleep(1600);
  await p2.selectOption('#zoneSelect', 'mk');
  await p2.setInputFiles('#fileInput', [fx]);
  for (let i = 0; i < 60; i++) { await sleep(400); if (await p2.evaluate(() => index.mk && index.mk.length === 1)) break; }
  await sleep(600);
  await p2.setInputFiles('#fileInput', [fx]);
  let d3 = null;
  for (let i = 0; i < 60; i++) { await sleep(400); d3 = await readDialog(p2); if (d3) break; }
  check('E1 手机上同样弹出卡片', !!d3, '未出现');
  check('E2 卡片在视口内', !!d3 && d3.rect.x >= 0 && d3.rect.y >= 0 && d3.rect.x + d3.rect.w <= d3.vw + 1 && d3.rect.y + d3.rect.h <= d3.vh + 1,
    d3 && JSON.stringify({ rect: d3.rect, vw: d3.vw, vh: d3.vh }));
  check('E3 无横向溢出', !!d3 && d3.hOverflow === false, d3 && String(d3.hOverflow));
  check('E4 按钮整宽（≥ 卡片 90%）', !!d3 && await p2.evaluate(() => {
    const box = document.querySelector('.rs-overlay.imp-dialog .rs-box');
    const btn = box && box.querySelector('.rs-foot .btn');
    return !!btn && btn.getBoundingClientRect().width >= box.getBoundingClientRect().width * 0.9;
  }));

  // F. 暗夜皮肤：底色随主题，不写死白
  await p2.evaluate(() => applySkin('dark'));
  await sleep(900);
  const dk = await readDialog(p2);
  const lum = c => {
    const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c || '');
    if (!m) return null;
    const f = v => { v = Number(v) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(m[1]) + 0.7152 * f(m[2]) + 0.0722 * f(m[3]);
  };
  const lb = lum(dk && dk.bg), lf = lum(dk && dk.fg);
  check('F1 暗夜下卡片底色不是白', !!dk && lb !== null && lb < 0.5, dk && dk.bg);
  check('F2 暗夜下文字与底反差足够（≥4.5:1）',
    !!dk && lb !== null && lf !== null && ((Math.max(lb, lf) + 0.05) / (Math.min(lb, lf) + 0.05)) >= 4.5,
    dk && (dk.bg + ' / ' + dk.fg));

  check('G 无 JS 异常', errs.length === 0, errs.join(' | '));

  await b.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
