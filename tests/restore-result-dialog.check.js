// 备份恢复结果弹窗的布局回归（2026-12-11）
// 背景：恢复完成后原本把 8 项数字拼成一整段 alert（「匹配成功 124 题，跳过 35 题（未找到对应题目）
//   恢复错题集 39 题；……恢复申论笔记 6 条」），手机上一屏文字墙、换行位置由系统决定，
//   用户无法扫读。改为结构化弹窗（KPI + 分组键值行 + 样例块）。
// 本测试锁住：① 恢复分支确实走弹窗、alert 仅作 DOM 不可用时的兜底；
//   ② 数字与分组结构正确（命中/未命中、7 个明细项、零值行标记）；③ 样例最多 3 条且不注入 HTML；
//   ④ 全部命中时不出现样例块、副标题带「全部命中」；⑤ 关闭方式（按钮 / Esc）；
//   ⑥ 390px 视口不横向溢出、按钮在视口内；⑦ 暗夜皮肤下自绘弹窗跟随皮肤且正文对比度 ≥4.5。
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const APP = 'file://' + encodeURI(path.join(process.cwd(), 'index.html'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('✓ ' + name); }
  else { fail++; console.log('✗ ' + name + ' — ' + (detail || '')); }
}

const SAMPLE_INFO = {
  matched: 124, skipped: 35,
  wrongSet: 39, favorites: 14, attempts: 124,
  chat: 0, simplify: 0, simplifyKept: 567,
  notes: 0, essayNotes: 6,
  samples: ['下列关于行政处罚的说法正确的是（　　', '某市政府拟就本行政区域内', '第三条样例', '第四条不应出现'],
  notesSkipped: 0, answerTimeFailed: false
};

// 页面内：把 rgb(...) 转成 WCAG 相对亮度（包成 IIFE 再挂到 window，否则 evaluate 的字符串
//   以 function 开头会被当成非法表达式）
const CONTRAST_FN = `window.__ck = (function(){
  function lum(c){
    const m = String(c).match(/[\\d.]+/g) || [];
    const f = m.slice(0,3).map(function(v){
      v = Number(v)/255;
      return v <= 0.03928 ? v/12.92 : Math.pow((v+0.055)/1.055, 2.4);
    });
    return 0.2126*f[0] + 0.7152*f[1] + 0.0722*f[2];
  }
  function ratio(fg, bg){
    const a = lum(fg), b = lum(bg);
    return (Math.max(a,b)+0.05) / (Math.min(a,b)+0.05);
  }
  return { lum: lum, ratio: ratio };
})();`;

(async () => {
  const src = fs.readFileSync('index.html', 'utf8');
  // ---------- A. 源码级 ----------
  check('A1 showRestoreResultDialog 已定义',
    /function showRestoreResultDialog\(info\)/.test(src));
  check('A2 恢复结果分支调用结构化弹窗',
    /showRestoreResultDialog\(__restoreInfo\)/.test(src));
  check('A3 alert 只在弹窗失败时兜底（不再无条件拼长文本）',
    /if \(!showRestoreResultDialog\(__restoreInfo\)\) \{[\s\S]{0,700}?alert\(resultMsg\)/.test(src));
  check('A4 弹窗样式使用主题变量（无写死浅底）',
    /\.rs-box \{[^}]*background:var\(--surface\)/.test(src) &&
    /\.rs-row[^\n]*border-bottom:1px solid var\(--border\)/.test(src));

  const b = await chromium.launch({ channel: 'chrome' });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  const errs = [], dialogs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { dialogs.push(d.message()); await d.accept(); });
  // iCloud 路径下偶发 'load' 迟迟不触发（异步图片/字体），用 domcontentloaded + 关键函数就绪做闸门
  await p.goto(APP, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await p.waitForFunction(() => typeof window.showRestoreResultDialog === 'function' && typeof window.applySkin === 'function', null, { timeout: 120000 });
  await sleep(800);

  const open = await p.evaluate(info => showRestoreResultDialog(info), SAMPLE_INFO);
  await sleep(250);
  check('B0 调用返回 true 且遮罩存在', open === true && await p.evaluate(() => !!document.querySelector('.rs-overlay')));
  check('B1 未弹原生对话框', dialogs.length === 0, 'dialogs=' + JSON.stringify(dialogs));

  const dom = await p.evaluate(() => {
    const q = s => document.querySelector(s);
    const kpis = Array.from(document.querySelectorAll('.rs-kpi-n')).map(e => e.textContent.trim());
    const rows = Array.from(document.querySelectorAll('.rs-row')).map(r => ({
      k: r.querySelector('.rs-k').textContent.trim(),
      v: r.querySelector('.rs-v').textContent.trim(),
      zero: r.classList.contains('is-zero')
    }));
    const secs = Array.from(document.querySelectorAll('.rs-sec-h')).map(e => e.textContent.trim());
    const samples = Array.from(document.querySelectorAll('.rs-sample')).map(e => e.textContent.trim());
    const box = q('.rs-box'), bodyEl = q('.rs-body'), btn = q('.rs-foot .btn');
    const br = btn.getBoundingClientRect();
    return {
      kpis: kpis, rows: rows, secs: secs, samples: samples,
      title: q('.rs-title').textContent.trim(),
      sub: q('.rs-sub').textContent.trim(),
      note: (q('.rs-note') || {}).textContent || '',
      hOverflow: box.scrollWidth - box.clientWidth,
      btnInView: br.bottom <= window.innerHeight + 1 && br.top >= 0,
      btnText: btn.textContent.trim(),
      bg: getComputedStyle(box).backgroundColor,
      fg: getComputedStyle(q('.rs-title')).color,
      rowFg: getComputedStyle(q('.rs-k')).color
    };
  });

  check('B2 KPI 数值 = 124 / 35', dom.kpis.length === 2 && dom.kpis[0] === '124' && dom.kpis[1] === '35',
    JSON.stringify(dom.kpis));
  check('B3 标题为「恢复完成」', dom.title === '恢复完成', dom.title);
  check('B4 副标题含总数与「全部命中」判断位', /共处理 159 条做题记录/.test(dom.sub) && !/全部命中/.test(dom.sub), dom.sub);
  check('B5 明细 7 行且顺序一致',
    dom.rows.length === 7 &&
    dom.rows.map(r => r.k).join('|') === '恢复错题集|恢复收藏|恢复做题次数|恢复 AI 对话|恢复 AI 简化解析|恢复心得|恢复申论笔记',
    JSON.stringify(dom.rows.map(r => r.k)));
  check('B6 明细值与单位正确（39 题 / 0 条 / 6 条）',
    dom.rows[0].v === '39 题' && dom.rows[3].v === '0 条' && dom.rows[6].v === '6 条',
    JSON.stringify(dom.rows.map(r => r.v)));
  check('B7 零值行带 is-zero（弱化但仍可读）',
    dom.rows.filter(r => r.zero).map(r => r.k).join('|') === '恢复 AI 对话|恢复 AI 简化解析|恢复心得',
    JSON.stringify(dom.rows.filter(r => r.zero).map(r => r.k)));
  check('B8 分组标题两段', dom.secs[0] === '做题记录' && dom.secs[1] === 'AI 与笔记', JSON.stringify(dom.secs));
  check('B9 简化解析「未覆盖」说明存在且含条数',
    /567/.test(dom.note) && /未覆盖/.test(dom.note), dom.note);
  check('B10 样例最多 3 条', dom.samples.length === 3, JSON.stringify(dom.samples));
  check('B11 样例有前缀与省略号', dom.samples.every(s => s.indexOf('· ') === 0 && s.slice(-1) === '…'),
    JSON.stringify(dom.samples));
  check('B12 样例块标题带未匹配总数', dom.secs.indexOf('未找到的题例如下（共 35 条）') !== -1, JSON.stringify(dom.secs));
  check('B13 390px 无横向溢出', dom.hOverflow <= 1, 'scrollW-clientW=' + dom.hOverflow);
  check('B14 底部按钮在视口内', dom.btnInView && dom.btnText === '知道了', dom.btnText);
  check('B15 正文对比度 ≥4.5（浅色皮肤）', await p.evaluate(`${CONTRAST_FN} window.__ck.ratio(${JSON.stringify(dom.rowFg)}, ${JSON.stringify(dom.bg)})`) >= 4.5,
    'ratio=' + (await p.evaluate(`${CONTRAST_FN} window.__ck.ratio(${JSON.stringify(dom.rowFg)}, ${JSON.stringify(dom.bg)})`)).toFixed(2));

  // 提示类分支
  const allZero = await p.evaluate(() => {
    document.querySelector('.rs-overlay').remove();
    showRestoreResultDialog({ matched: 0, skipped: 35, wrongSet: 0, favorites: 0, attempts: 0,
      chat: 0, simplify: 0, simplifyKept: 0, notes: 0, essayNotes: 0,
      samples: ['宁可______，不可______'], notesSkipped: 3, answerTimeFailed: true });
    return Array.from(document.querySelectorAll('.rs-warn')).map(e => e.textContent.trim());
  });
  check('B16 一道没匹配上 → 给出可执行指引', allZero.length >= 1 && /只含做题记录/.test(allZero[0]), JSON.stringify(allZero));
  check('B17 心得跳过 / 时间戳失败都可见',
    allZero.some(t => /3 条心得/.test(t)) && allZero.some(t => /时间戳/.test(t)), JSON.stringify(allZero));

  // 全部命中：无样例块、副标题标记、KPI 不套红
  const miss = await p.evaluate(() => {
    document.querySelector('.rs-overlay').remove();
    showRestoreResultDialog({ matched: 159, skipped: 0, wrongSet: 39, favorites: 14, attempts: 159,
      chat: 3, simplify: 2, simplifyKept: 0, notes: 1, essayNotes: 6, samples: [] });
    return {
      sub: document.querySelector('.rs-sub').textContent.trim(),
      samples: document.querySelectorAll('.rs-sample').length,
      missCell: !!document.querySelector('.rs-kpi-cell.miss'),
      okCell: !!document.querySelector('.rs-kpi-cell.ok'),
      note: !!document.querySelector('.rs-note')
    };
  });
  check('B18 全部命中 → 副标题标注、无样例块', /全部命中/.test(miss.sub) && miss.samples === 0, JSON.stringify(miss));
  check('B19 全部命中 → KPI 不套红色，未覆盖说明不出现', miss.missCell === false && miss.note === false && miss.okCell === true,
    JSON.stringify(miss));

  // 关闭：按钮 / Esc
  await p.click('.rs-foot .btn');
  await sleep(150);
  check('B20 点「知道了」关闭', await p.evaluate(() => !document.querySelector('.rs-overlay')));
  await p.evaluate(() => showRestoreResultDialog({ matched: 1, skipped: 0, wrongSet: 0, favorites: 0, attempts: 1, chat: 0, simplify: 0, simplifyKept: 0, notes: 0, essayNotes: 0, samples: [] }));
  await sleep(150);
  await p.keyboard.press('Escape');
  await sleep(150);
  check('B21 Esc 关闭', await p.evaluate(() => !document.querySelector('.rs-overlay')));

  // XSS 安全：题干含标签必须当成文本
  const safe = await p.evaluate(() => {
    showRestoreResultDialog({ matched: 1, skipped: 1, wrongSet: 0, favorites: 0, attempts: 1, chat: 0,
      simplify: 0, simplifyKept: 0, notes: 0, essayNotes: 0, samples: ['<b>x</b><img src=1 onerror=1>'] });
    const el = document.querySelector('.rs-sample');
    const r = { text: el.textContent, hasB: !!el.querySelector('b'), hasImg: !!el.querySelector('img') };
    document.querySelector('.rs-overlay').remove();
    return r;
  });
  check('B22 题干标签按文本渲染（不注入）', safe.hasB === false && safe.hasImg === false && /<b>x<\/b>/.test(safe.text),
    JSON.stringify(safe));

  // 暗夜皮肤：自绘弹窗跟随皮肤 + 对比度
  const dark = await p.evaluate(`${CONTRAST_FN} (function(){
    applySkin('dark');
    showRestoreResultDialog(${JSON.stringify(SAMPLE_INFO)});
    const box = document.querySelector('.rs-box');
    const bg = getComputedStyle(box).backgroundColor;
    const fg = getComputedStyle(document.querySelector('.rs-title')).color;
    const kFg = getComputedStyle(document.querySelector('.rs-k')).color;
    const overlayBg = getComputedStyle(document.querySelector('.rs-overlay')).backgroundColor;
    return { bg: bg, fg: fg, kFg: kFg, overlayBg: overlayBg,
             rTitle: window.__ck.ratio(fg, bg), rRow: window.__ck.ratio(kFg, bg),
             isDarkSurface: window.__ck.lum(bg) < 0.15 };   // 用亮度判定，避免在模板串里写正则转义
  })()`);
  check('B23 暗夜：弹窗底色跟随皮肤（非白）', dark.isDarkSurface === true, JSON.stringify(dark.bg));
  check('B24 暗夜：标题对比度 ≥4.5', dark.rTitle >= 4.5, dark.rTitle.toFixed(2));
  check('B25 暗夜：行标签对比度 ≥4.5', dark.rRow >= 4.5, dark.rRow.toFixed(2));
  check('B26 暗夜：遮罩为深色', /rgba\(0, 0, 0/.test(dark.overlayBg), dark.overlayBg);
  await p.evaluate(() => { applySkin('light'); const o = document.querySelector('.rs-overlay'); if (o) o.remove(); });

  check('B27 无页面错误', errs.length === 0, JSON.stringify(errs.slice(0, 3)));

  await b.close();
  console.log(`\n${pass} 通过 / ${fail} 失败`);
  process.exit(fail ? 1 : 0);
})();
