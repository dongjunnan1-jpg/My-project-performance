/**
 * 故障检测真实性 + 布局 + 一键诊断 回归测试（2026-12-16）
 *
 * 背景：用户反馈「故障检测没什么用：明明一切正常它还是报错」。
 * 根因：
 *   1) fullDiagnosticScan 每次启动 3s 后静默调 checkProxyPort()，对本机代理端口
 *      1080/1081/1082/7890/7891 发 fetch HEAD，失败被 fetch 包装器记成 5 条 fatal
 *      「FETCH失败 http://127.0.0.1:xxxx」→ 角标永远是红的 5。
 *   2) diagLevel 按类型一刀切：performance/memory/scroll/network/dom 全硬升 warning/fatal，
 *      渲染>100ms、内存>70%、图片未加载完等正常现象也置红。
 *   3) hasError 只增不减（粘住），清空之外的任何旧 warning 都让角标常红。
 *   4) 「一键诊断」按钮用 IIFE + setInterval 在 #scrollDiagPanel 解析前就 getElementById
 *      → 拿到 null 直接 return，按钮从未出现。
 *
 * 本测试断言：
 *   A 正常加载后零故障日志、无 127.0.0.1 误报、角标隐藏、按钮无红点
 *   B 打开面板：绿色「运行正常」、标题单行、按钮不溢出、一键诊断按钮在头部
 *   C 一键诊断：结果显示在面板内报告框（不再 alert 弹窗），致命/错误/警告均为 0
 *   D 真实错误：console.error 会记 fatal、角标显示 1、状态条变红、hasError=true
 *   E 同文案 5s 内去重；新文案继续计数
 *   F 级别判定：未标 warning 的 performance/scroll 等只算 info，不置红
 *   G 清空后实时恢复：角标隐藏、hasError=false、状态条回绿
 *   H 本机代理探测 URL 的 fetch 失败不再写入故障日志
 */
const { chromium } = require('playwright');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const APP = 'file://' + encodeURI(path.join(process.cwd(), 'index.html'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
function check(name, ok, info) { results.push({ name, ok, info }); console.log((ok ? '  ok   ' : '  FAIL ') + name + (info && !ok ? '  → ' + JSON.stringify(info) : '')); }

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'diag-'));
  const fixture = {
    name: '故障检测测试', year: 2024, province: '国考', module: '言语理解',
    questions: [{
      id: 'diag-q1', type: '单选题', category: '言语理解',
      content: '故障检测测试题干。' + '这里是用于撑开页面的测试文本。'.repeat(4),
      options: ['A. 选项一', 'B. 选项二', 'C. 选项三', 'D. 选项四'], answer: 'A',
      analysis: '测试解析。'
    }]
  };
  const fixPath = path.join(tmp, 'diag_fixture.json');
  fs.writeFileSync(fixPath, JSON.stringify(fixture), 'utf8');
  const browser = await chromium.launch({ channel: 'chrome' });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await ctx.addInitScript((jsonText) => {
    try {
      localStorage.setItem('qz_files_v3', JSON.stringify({ gk: { file_0: { fileName: 'diag_fixture.json', questions: JSON.parse(jsonText), uploadedAt: Date.now() } } }));
    } catch (e) {}
  }, JSON.stringify(fixture.questions));
  const p = await ctx.newPage();
  const pageErrors = [];
  let dialogs = 0;
  p.on('pageerror', e => pageErrors.push(String(e)));
  p.on('dialog', async d => { dialogs++; await d.dismiss(); });

  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(4200); // 越过旧版 3s 静默自检 / 5 个本机端口探测窗口

  // ---- A 正常加载后无假报错 ----
  const a = await p.evaluate(() => ({
    fatalWarn: scrollDiagState.logs.filter(e => e.level === 'fatal' || e.level === 'warning').map(e => e.message),
    probe: scrollDiagState.logs.filter(e => /127\.0\.0\.1:(1080|1081|1082|7890|7891)/.test(e.message)).length,
    hasError: scrollDiagState.hasError,
    countDisplay: getComputedStyle(document.getElementById('scrollDiagCount')).display,
    btnClass: document.getElementById('scrollDiagBtn').className,
  }));
  check('A1 正常加载后无 fatal/warning 故障日志', a.fatalWarn.length === 0, a.fatalWarn);
  check('A2 无本机代理端口探测误报', a.probe === 0, a);
  check('A3 hasError=false 且按钮无红点', a.hasError === false && !/has-error/.test(a.btnClass), a);
  check('A4 无故障时红色角标隐藏', a.countDisplay === 'none', a);

  // ---- B 打开面板 ----
  await p.evaluate(() => document.getElementById('scrollDiagBtn').click());
  await sleep(350);
  const b = await p.evaluate(() => {
    const panel = document.getElementById('scrollDiagPanel');
    const health = document.getElementById('scrollDiagHealth');
    const title = panel.querySelector('header > strong');
    const tr = title.getBoundingClientRect();
    const pr = panel.getBoundingClientRect();
    const oneKey = panel.querySelector('.diag-btn');
    const btns = [...panel.querySelectorAll('.diag-actions button')].map(x => { const r = x.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; });
    return {
      shown: panel.classList.contains('show'),
      healthText: health.textContent, healthCls: health.className,
      titleH: Math.round(tr.height), titleW: Math.round(tr.width),
      panelW: Math.round(pr.width), panelScrollW: panel.scrollWidth, panelClientW: panel.clientWidth,
      oneKey: !!oneKey, oneKeySvg: !!(oneKey && oneKey.querySelector('svg.ui-ico')),
      btnsInside: btns.every(r => r.l >= pr.left - 1 && r.r <= pr.right + 1),
      statsLines: Math.round(document.getElementById('scrollDiagStats').getBoundingClientRect().height),
      statsWs: getComputedStyle(document.getElementById('scrollDiagStats')).whiteSpace,
    };
  });
  check('B1 面板可打开', b.shown, b);
  check('B2 状态条显示绿色「运行正常」', /运行正常/.test(b.healthText) && /\bok\b/.test(b.healthCls), b);
  check('B3 标题单行不被按钮挤成两行', b.titleH <= 22, b);
  check('B4 操作按钮全部在面板内、无横向溢出', b.btnsInside && b.panelScrollW <= b.panelClientW + 1, b);
  check('B5 一键诊断按钮已真正出现且图标为 SVG', b.oneKey && b.oneKeySvg, b);
  check('B6 统计行单行不换行', b.statsWs === 'nowrap' && b.statsLines <= 20, b);

  // ---- C 一键诊断 ----
  await p.evaluate(() => document.querySelector('.diag-btn').click());
  await sleep(300);
  const c = await p.evaluate(() => {
    const box = document.getElementById('scrollDiagReport');
    const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return {
      display: getComputedStyle(box).display,
      text: box.textContent,
      fatalWarnAfter: scrollDiagState.logs.filter(e => e.level === 'fatal' || e.level === 'warning').length,
      hasError: scrollDiagState.hasError,
    };
  });
  check('C1 一键诊断结果显示在面板报告框内', c.display === 'block' && /诊断时间/.test(c.text), c);
  check('C2 自检结论为 0 致命/0 错误/0 警告（提示不算故障）', /致命 0 \/ 错误 0 \/ 警告 0/.test(c.text), c.text.slice(0, 120));
  check('C3 一键诊断不产生 alert 弹窗、不点亮故障角标', dialogs === 0 && c.fatalWarnAfter === 0 && c.hasError === false, { dialogs, c });

  // ---- D 真实错误 ----
  await p.evaluate(() => { console.error('模拟真实错误A'); });
  await sleep(200);
  const d = await p.evaluate(() => ({
    health: document.getElementById('scrollDiagHealth').textContent,
    hcls: document.getElementById('scrollDiagHealth').className,
    count: document.getElementById('scrollDiagCount').textContent,
    countDisplay: getComputedStyle(document.getElementById('scrollDiagCount')).display,
    btnClass: document.getElementById('scrollDiagBtn').className,
    hasError: scrollDiagState.hasError,
    fatal: scrollDiagState.logs.filter(e => e.level === 'fatal').map(e => e.message),
  }));
  check('D1 console.error 记为 fatal 并计数 1', d.fatal.length === 1 && /模拟真实错误A/.test(d.fatal[0]), d);
  check('D2 角标显示 1 且伴随红点', d.count === '1' && d.countDisplay !== 'none' && /has-error/.test(d.btnClass), d);
  check('D3 状态条变红并提示发现 1 个故障', /发现 1 个故障/.test(d.health) && /\bbad\b/.test(d.hcls), d);

  // ---- E 去重 ----
  await p.evaluate(() => { console.error('模拟真实错误A'); console.error('模拟真实错误B'); });
  await sleep(200);
  const e = await p.evaluate(() => ({
    fatal: scrollDiagState.logs.filter(x => x.level === 'fatal').map(x => x.message),
    count: document.getElementById('scrollDiagCount').textContent,
  }));
  check('E1 同文案 5 秒内去重，新文案继续计数', e.fatal.length === 2 && e.count === '2', e);

  // ---- F 级别判定 ----
  const f = await p.evaluate(() => {
    const before = scrollDiagState.logs.filter(x => x.level === 'fatal' || x.level === 'warning').length;
    addLog('performance', '渲染耗时 180ms', { k: 1 }, false, 'info');
    addLog('scroll', '滚动恢复偏差 0px', '', false);
    addLog('memory', '普通内存信息', '', false);
    const mid = scrollDiagState.logs.filter(x => x.level === 'fatal' || x.level === 'warning').length;
    addLog('image', '图片尺寸异常测试', '', false, 'warning');
    const after = scrollDiagState.logs.filter(x => x.level === 'fatal' || x.level === 'warning').length;
    return { before, mid, after };
  });
  check('F1 未声明 warning 的 performance/scroll/memory 只算 info 不置红', f.mid === f.before, f);
  check('F2 显式 warning 仍会计入故障数', f.after === f.before + 1, f);

  // ---- G 清空后实时恢复 ----
  await p.evaluate(() => { scrollDiagState.logs = []; renderLog(true); });
  await sleep(200);
  const g = await p.evaluate(() => ({
    health: document.getElementById('scrollDiagHealth').textContent,
    hcls: document.getElementById('scrollDiagHealth').className,
    countDisplay: getComputedStyle(document.getElementById('scrollDiagCount')).display,
    btnClass: document.getElementById('scrollDiagBtn').className,
    hasError: scrollDiagState.hasError,
  }));
  check('G1 清空后状态条回绿、卡角标隐藏、hasError=false（不再粘住）',
    /运行正常/.test(g.health) && /\bok\b/.test(g.hcls) && g.countDisplay === 'none' && !/has-error/.test(g.btnClass) && g.hasError === false, g);

  // ---- H 自探测 URL 忽略 ----
  const h = await p.evaluate(async () => {
    const before = scrollDiagState.logs.length;
    for (const port of [1080, 7891]) {
      try { await fetch('http://127.0.0.1:' + port + '/', { method: 'HEAD' }); } catch (e) {}
    }
    await new Promise(r => setTimeout(r, 250));
    return {
      before,
      after: scrollDiagState.logs.length,
      probeLogs: scrollDiagState.logs.filter(x => /127\.0\.0\.1:(1080|7891)/.test(x.message)).length,
      hasError: scrollDiagState.hasError,
    };
  });
  check('H1 本机代理探测 fetch 失败不写故障日志', h.after === h.before && h.probeLogs === 0 && h.hasError === false, h);

  check('I1 全程无 JS 运行时错误', pageErrors.length === 0, pageErrors);

  await p.screenshot({ path: '/tmp/diag-final.png' });
  await browser.close();

  const failed = results.filter(r => !r.ok);
  console.log('\n' + (failed.length === 0 ? 'ALL PASS' : 'FAILED: ' + failed.map(f => f.name).join(' | ')) + '  (' + results.length + ' checks)');
  process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
