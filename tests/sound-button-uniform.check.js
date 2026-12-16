/**
 * 回归：侧栏「专注背景音」按钮统一尺寸（2026-12-16 用户报障）
 *
 * 现象（用户 iPhone 截图）：同一组背景音按钮，有的行高、有的行矮（时而正常时而不齐）。
 * 根因：按钮是 height:auto + min-height:36px + white-space:normal，网格行高由内容决定，
 *   iOS Safari 字体/换行差异会把个别行单独撑高；且停止键(span 2)、自定义音效键(32px 高/auto 宽)
 *   各用一套尺寸，本来就不统一。
 * 期望：所有背景音按钮（29 个 data-snd + 停止播放 + 自定义音效）同高 38px、两列等宽；
 *   网格行高锁 38px（grid-auto-rows），长文案/放大字号也不撑高；滚动仍可用；无 JS 报错。
 *
 * 跑法：NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/sound-button-uniform.check.js
 */
const { chromium, webkit, devices } = require('playwright');
const path = require('node:path');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const H = 38;
const STOP_H = 28;  // [SND-STOP-COMPACT 2026-12-16] 停止播放键压扁到 28px
let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function runCase(label, launcher, launchOpts, contextOpts, pageErrors) {
  console.log('\n[' + label + ']');
  const b = await launcher.launch(launchOpts);
  const ctx = await b.newContext(contextOpts);
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1500);
  await p.evaluate(() => { if (typeof openSidebar === 'function') openSidebar(); });
  await sleep(500);

  const r = await p.evaluate(() => {
    // 注入 2 个自定义音效：普通名称 + 超长名称，验证同样尺寸且不被文案撑高
    if (typeof customSounds !== 'undefined') {
      customSounds.push(
        { id: 'fx_1', name: '咖啡馆', data: 'data:audio/mp3;base64,AA==', duration: 120 },
        { id: 'fx_2', name: '很长很长的自定义音效名称测试', data: 'data:audio/mp3;base64,AA==', duration: 60 }
      );
      renderCustomSoundList();
    }
    const g = document.querySelector('#sidebar .sound-grid');
    const grid = g.getBoundingClientRect();
    const btns = [...g.querySelectorAll('button[data-snd]')];
    const rect = e => { const x = e.getBoundingClientRect(); return { w: +x.width.toFixed(1), h: +x.height.toFixed(1) }; };
    const all = btns.map(e => ({ t: e.textContent.trim(), ...rect(e), sw: e.scrollWidth, cw: e.clientWidth, fs: getComputedStyle(e).fontSize }));
    const stop = document.getElementById('sidebarStopAll');
    const custom = [...document.querySelectorAll('#sidebar .custom-sound-btn')].map(e => ({ t: e.textContent.trim(), ...rect(e), sw: e.scrollWidth, cw: e.clientWidth, fs: getComputedStyle(e).fontSize, bg: getComputedStyle(e).backgroundColor }));
    const gridBg = getComputedStyle(btns[0]).backgroundColor;
    const csGrid = getComputedStyle(g);
    const csStop = getComputedStyle(stop);

    // 强制把第一个按钮文案改成超长文本：高度/行高不可变
    const b0 = btns[0];
    const oldTxt = b0.innerHTML;
    b0.textContent = '雨打车顶雨打车顶雨打车顶雨打车顶雨打车顶';
    const forced = rect(b0);
    b0.innerHTML = oldTxt;

    return {
      n: btns.length, all, custom,
      stop: { ...rect(stop), pos: csStop.position, bottom: csStop.bottom },
      gridBg,
      gridW: +grid.width.toFixed(1),
      maxH: csGrid.maxHeight, autoRows: csGrid.gridAutoRows, cols: csGrid.gridTemplateColumns,
      scrollH: g.scrollHeight, clientH: g.clientHeight,
      forced,
    };
  });

  check('① 29 个背景音按钮齐全', r.n === 29, r.n);
  const hs = [...new Set(r.all.map(x => x.h))];
  check('② 所有背景音按钮同高 ' + H + 'px', r.all.every(x => Math.abs(x.h - H) <= 0.6), JSON.stringify(hs));
  const ws = r.all.map(x => x.w);
  check('③ 所有背景音按钮等宽（两列 1fr）', Math.max(...ws) - Math.min(...ws) <= 1 && ws[0] > 80, Math.min(...ws) + '~' + Math.max(...ws));
  check('④ 网格行高 auto（普通键固定 ' + H + 'px 撑住行高，不再锁死整列）', r.autoRows === 'auto', r.autoRows);
  check('⑤ 字号统一 10px（不被系统字体缩放撑大按钮）', r.all.every(x => x.fs === '10px'), [...new Set(r.all.map(x => x.fs))].join(','));
  check('⑥ 真实文案不横向溢出/不换行', r.all.every(x => x.sw <= x.cw + 1), r.all.filter(x => x.sw > x.cw + 1).map(x => x.t).join(','));
  check('⑦ 停止播放键：压扁到 ' + STOP_H + 'px、通栏、吸底', Math.abs(r.stop.h - STOP_H) <= 0.6 && r.stop.w >= r.gridW - 8 && r.stop.pos === 'sticky', JSON.stringify(r.stop));
  check('⑧ 超长文案不撑高按钮', Math.abs(r.forced.h - H) <= 0.6, JSON.stringify(r.forced));
  check('⑨ 列表仍可上下滑动（内容高于 228 视口）', r.scrollH > r.clientH && r.maxH === '228px', r.scrollH + '/' + r.clientH);
  check('⑩ 自定义音效按钮：同高 ' + H + 'px、与网格同宽、同字号同白底', r.custom.length === 2 && r.custom.every(x => Math.abs(x.h - H) <= 0.6) && r.custom.every(x => Math.abs(x.w - ws[0]) <= 1) && r.custom.every(x => x.fs === '10px' && x.bg === 'rgb(255, 255, 255)' && x.bg === r.gridBg), JSON.stringify(r.custom.map(x => [x.w, x.h, x.fs, x.bg])));

  // 点一个音效：高亮类不改变高度
  const after = await p.evaluate(() => {
    const b = document.querySelector('#sidebar button[data-snd="rain"]');
    b.click();
    return new Promise(res => setTimeout(() => {
      const r = b.getBoundingClientRect();
      res({ on: b.classList.contains('snd-on'), h: +r.height.toFixed(1) });
    }, 250));
  });
  check('⑪ 点击播放后高亮且高度仍为 ' + H + 'px', after.on && Math.abs(after.h - H) <= 0.6, JSON.stringify(after));
  // WebKit 下页面原有探测系统代理 127.0.0.1:1082 的网络报错与本次按钮尺寸无关，过滤环境噪音
  const realErrs = errs.filter(e => !/127\.0\.0\.1:1082|ERR_CONNECTION_REFUSED|Load failed|access control checks/i.test(e));
  check('⑫ 全程无 JS 报错', realErrs.length === 0, realErrs.slice(0, 2).join(' | ') || errs.length + ' 条环境网络噪音已忽略');
  if (realErrs.length) pageErrors.push(label + ': ' + realErrs[0]);
  await b.close();
}

(async () => {
  const pageErrors = [];
  await runCase('Chrome 390×844', chromium, { channel: 'chrome' }, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }, pageErrors);
  await runCase('Chrome 320×700', chromium, { channel: 'chrome' }, { viewport: { width: 320, height: 700 }, deviceScaleFactor: 2 }, pageErrors);
  await runCase('WebKit iPhone 14 Pro', webkit, {}, { ...devices['iPhone 14 Pro'] }, pageErrors);
  console.log(fails === 0 ? '\n全部通过' : '\n失败 ' + fails + ' 项');
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
