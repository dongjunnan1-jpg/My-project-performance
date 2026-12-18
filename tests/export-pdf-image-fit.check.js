/**
 * 回归：「导出 PDF」资料分析题图尺寸统一（2026-12-17 / 17b / 17c 双版式盒）
 *
 * 17c 用户反馈：「又有些图太大 你能不能合理一些」。
 * 根因：17b 把主图上限放到 180mm 后，横版统计图 700×409 按原 px 显示成 185×108mm（几乎满版宽），
 *      591×819 竖表 129.7×180mm 占掉大半页。改为按宽高比分盒（拟合几何均值）：
 *      · 横版（宽高比 ≥1.5）盒子 140×85mm  → 700×409 = 140×81.8mm（页面宽度的 73%）；
 *      · 方图/竖表（宽高比 <1.5，JS 打 .pdf-fig-tall）盒子 140×155mm → 590×819 = 111.7×155mm；
 *      · 选项图仍 ≤30mm；解析公式/小图 ≤70mm 高。
 *      纸面拟合：主图占版心面积不超过约 1/3 页高，不再出现「一图占满一页」或「表格看不清」。
 *
 * 17b 用户截图反馈：「现在又某些资料图又太小 看不清」。
 * 根因：主图上限 64mm 把竖版统计表（590×819，第 2026 国考地市 115 题）压成 174×242px（46mm 宽），6 列表格看不清。
 * 修复：主图只限极端高度 max-height:180mm（竖版表 490×680px = 129.7×180mm，比例 1.000），选项图仍 30mm。
 *
 * 用户反馈（截图）：同一份 PDF 里有的图很大、有的被压缩。
 * 根因：
 *   ① 原题 <img> 带 width="600px" height="320px" 属性（表现成定宽定高），旧 CSS 只写 height:auto +
 *      max-height:36mm ⇒ max-height 只压高度不缩宽度，600×297 被拉成 600×136，比例失真；
 *   ② .opts 里的选项图（饼图 200×201、柱状图 449×258）没有任何约束，按原 px 铺满 ⇒ 比材料图还大。
 * 修复：.qbody/.opts/.sol 的 img 统一 max-width:100%; width:auto; height:auto（等比缩放），
 *   主图 max-height:64mm、选项图 max-height:30mm；.opts p margin 清零。
 *
 * 断言（真实 2027 四川省考资料分析 15 题，含材料图与图片选项）：
 *   ① 主图与选项图宽高比与 naturalWidth/naturalHeight 一致（误差 ≤2%）；
 *   ② 横版主图 ≤140mm 宽且 ≤85mm 高；竖版统计表打 .pdf-fig-tall 后 ≤155mm 高且 ≥105mm 宽；选项图 ≤30mm；
 *   ③ 200×201 饼图选项不再按 200px 原尺寸铺开；宽选项图袋在 ≤30mm 内；
 *   ④ 解析里的公式小图未被压扁（比例一致）；
 *   ⑤ 排版页无横向溢出；
 *   ⑥ [2026-12-18] 对齐统一：所有大图（横版图 + 竖表）display:block 且在版心内水平居中（左右留白差 ≤1.5px），
 *      小公式图保持内联显示（不破坏行内公式）。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/export-pdf-image-fit.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const SRC = process.env.SRC_FILE
  || '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/总库/行测总库/2027行测真题_年度合集.json';
const SRC_TALL = '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/总库/行测总库/资料分析_6410题.json';
const TMP = path.join(os.tmpdir(), 'export-pdf-image-fit');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};

function buildFixture() {
  if (!fs.existsSync(SRC)) return null;
  const d = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const qs = (d.questions || []).filter(q => q.source && q.source.includes('2027年四川省考')
    && q.bigCategory === '资料分析');
  if (qs.length < 5) return null;
  const out = qs.map((q, i) => {
    const c = JSON.parse(JSON.stringify(q));
    c.source = '2027年四川省考 资料分析 第' + (i + 1) + '题';
    return c;
  });
  if (fs.existsSync(SRC_TALL)) {
    const d2 = JSON.parse(fs.readFileSync(SRC_TALL, 'utf8'));
    const tall = (d2.questions || []).find(q => q.id === 19526216); // 2026 国考地市 115：材料是 590×819 竖版统计表
    if (tall) out.push(JSON.parse(JSON.stringify(tall)));
  }
  fs.mkdirSync(TMP, { recursive: true });
  const file = path.join(TMP, '行测_资料分析图片题.json');
  fs.writeFileSync(file, JSON.stringify({ name: '行测_资料分析图片题', questionCount: out.length, questions: out }));
  return { file, count: out.length };
}

(async () => {
  const fx = buildFixture();
  if (!fx) { console.error('源题库不存在或资料分析题不足：' + SRC); process.exit(2); }
  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 1100, height: 900 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { await d.dismiss(); });

  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1200);
  await p.setInputFiles('#fileInput', [fx.file]);
  for (let i = 0; i < 90; i++) {
    await sleep(400);
    if (await p.evaluate(() => getZoneQuestions('gk', '__all__').length) >= fx.count) break;
  }
  await p.evaluate(() => switchZone('gk'));
  await sleep(800);

  await p.locator('#controls button', { hasText: '导出 PDF' }).first().click();
  await p.waitForSelector('#pdfOptGo', { timeout: 8000 });
  const [popup] = await Promise.all([
    p.waitForEvent('popup', { timeout: 25000 }),
    p.click('#pdfOptGo')
  ]);
  await popup.waitForSelector('.doc', { timeout: 20000 });
  await popup.waitForLoadState('load');
  for (let k = 0; k < 40; k++) {
    await sleep(400);
    if (await popup.evaluate(() => [...document.querySelectorAll('.qbody img')].every(i => i.complete && i.naturalWidth > 0)
      && document.querySelectorAll('.qbody img.pdf-fig').length > 0)) break;
  }

  const r = await popup.evaluate(() => {
    const mm = px => px * 25.4 / 96;
    const gather = sel => [...document.querySelectorAll(sel)]
      .filter(im => im.complete && im.naturalWidth > 0)
      .map(im => {
        const b = im.getBoundingClientRect();
        const host = im.closest('.qbody, .sol');
        const hr = host ? host.getBoundingClientRect() : b;
        return {
          natW: im.naturalWidth, natH: im.naturalHeight,
          tallTag: im.classList.contains('pdf-fig-tall'),
          figTag: im.classList.contains('pdf-fig'),
          display: getComputedStyle(im).display,
          gapDiff: Math.abs((b.left - hr.left) - (hr.right - b.right)),
          w: b.width, h: b.height,
          ratioDiff: Math.abs((b.width / b.height) - (im.naturalWidth / im.naturalHeight)) / (im.naturalWidth / im.naturalHeight)
        };
      });
    const tagged = [...document.querySelectorAll('.qbody img.pdf-fig-tall')].length;
    const main = gather('.qbody img').filter(x => x.natW > 150);
    const opts = gather('.opts img');
    const sol = gather('.sol img');
    const tall = main.filter(x => x.natH > x.natW).map(x => ({
      nat: x.natW + 'x' + x.natH, w: Math.round(x.w), h: Math.round(x.h),
      mmW: mm(x.w), mmH: mm(x.h), ratioDiff: x.ratioDiff
    }));
    const land = main.filter(x => x.natW / x.natH >= 1.5);
    const figs = main; // tall 是 main 的重映射副本，两者都来自 .qbody 主图
    const solInline = sol.filter(x => x.natW < 150);
    return {
      tall, tagged, landCount: land.length,
      figBlockAll: figs.every(x => x.figTag && x.display === 'block'),
      figCenterMaxDiff: figs.length ? Math.max(...figs.map(x => x.gapDiff)) : 0,
      figCount: figs.length,
      solInlineInline: solInline.length === 0 || solInline.every(x => x.display === 'inline'),
      landMaxWmm: land.length ? Math.max(...land.map(x => mm(x.w))) : 0,
      landMaxHmm: land.length ? Math.max(...land.map(x => mm(x.h))) : 0,
      wideTagErr: main.filter(x => (x.natW / x.natH >= 1.5) === x.tallTag).length,
      mainCount: main.length, optCount: opts.length, solCount: sol.length,
      mainMaxHmm: main.length ? Math.max(...main.map(x => mm(x.h))) : 0,
      optMaxHmm: opts.length ? Math.max(...opts.map(x => mm(x.h))) : 0,
      mainMaxRatioDiff: main.length ? Math.max(...main.map(x => x.ratioDiff)) : 0,
      optMaxRatioDiff: opts.length ? Math.max(...opts.map(x => x.ratioDiff)) : 0,
      solMaxRatioDiff: sol.length ? Math.max(...sol.map(x => x.ratioDiff)) : 0,
      pies: opts.filter(x => x.natW === 200).map(x => Math.round(x.w) + 'x' + Math.round(x.h)),
      wideOpts: opts.filter(x => x.natW > 300).map(x => Math.round(x.w) + 'x' + Math.round(x.h)),
      mainSample: main.slice(0, 3).map(x => x.natW + 'x' + x.natH + ' -> ' + Math.round(x.w) + 'x' + Math.round(x.h)),
      overflow: document.documentElement.scrollWidth > innerWidth + 1,
      wide: document.documentElement.scrollWidth, vw: innerWidth
    };
  });

  check('① 找到材料主图与图片选项（真实数据）', r.mainCount >= 2 && r.optCount >= 4, JSON.stringify({ main: r.mainCount, opts: r.optCount, sol: r.solCount }));
  check('① 主图保持原始宽高比（最大偏差 ≤2%）', r.mainMaxRatioDiff <= 0.02, r.mainMaxRatioDiff.toFixed(4) + ' | ' + r.mainSample.join(' ; '));
  check('① 选项图保持原始宽高比（最大偏差 ≤2%）', r.optMaxRatioDiff <= 0.02, r.optMaxRatioDiff.toFixed(4));
  check('② 横版主图装进 140×85mm 盒（不再按原 px 铺到 185mm 满版）',
    r.landCount >= 2 && r.landMaxWmm <= 140.2 && r.landMaxHmm <= 85.2,
    r.landCount + ' 张, max ' + r.landMaxWmm.toFixed(1) + 'x' + r.landMaxHmm.toFixed(1) + 'mm');
  check('②b 竖版统计表（590×819）等比显示为 105–140mm 宽、≤155mm 高（可读且不占满页）',
    r.tall.length === 1 && r.tall[0].ratioDiff <= 0.02 && r.tall[0].mmW >= 105 && r.tall[0].mmW <= 140.2 && r.tall[0].mmH <= 155.2,
    JSON.stringify(r.tall));
  check('②c 方图/竖表已打 .pdf-fig-tall（横版不打），分类与宽高比一致',
    r.tagged === 1 && r.wideTagErr === 0, 'tagged=' + r.tagged + ' mismatch=' + r.wideTagErr);
  check('② 选项图最高 ≤30mm（旧版 200×201 饼图=53mm、宽图 449×258=119mm）', r.optMaxHmm <= 30.2, r.optMaxHmm.toFixed(1) + 'mm');
  check('③ 200×201 饼图选项已等比缩到 30mm 内（非 200px 原尺寸）',
    r.pies.length > 0 && r.pies.every(s => { const h = +s.split('x')[1]; return Math.abs(h - 113.4) <= 3; }), r.pies.join(','));
  check('③ 宽选项图（449×258 等）等比收到 30mm 高以内',
    r.wideOpts.length > 0 && r.wideOpts.every(s => { const [w, h] = s.split('x').map(Number); return h <= 114 && w <= 215; }), r.wideOpts.join(','));
  check('④ 解析公式小图未被压扁（比例一致）', r.solCount > 0 && r.solMaxRatioDiff <= 0.02, r.solMaxRatioDiff.toFixed(4));
  check('⑤ A4 排版页无横向溢出', !r.overflow, r.wide + ' vs ' + r.vw);
  check('⑥ 全程无 JS 报错', errs.length === 0, errs.slice(0, 3).join(' | '));
  check('⑦ 所有大图（横版图+竖表）都是 display:block 且带 .pdf-fig', r.figBlockAll, 'figs=' + r.figCount);
  check('⑦b 所有大图在版心内水平居中（左右留白差 ≤1.5px，消除「有的左有的居中」）', r.figCenterMaxDiff <= 1.5, 'maxDiff=' + r.figCenterMaxDiff.toFixed(2) + 'px');
  check('⑦c 解析内公式小图仍为内联（未被打成块级）', r.solInlineInline, 'inline=' + r.solInlineInline);

  await b.close();
  console.log(fails === 0 ? '\n全部通过' : '\n失败 ' + fails + ' 项');
  process.exit(fails === 0 ? 0 : 1);
})();
