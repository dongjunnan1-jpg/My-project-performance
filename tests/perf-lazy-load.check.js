/**
 * 启动依赖按需化 + 字体非阻塞 + WebViewFix 时序 回归测试（2026-12-17）
 *
 * 背景：用户指出启动要等 mdict、axios、霞鹜文楷三个外链（实测正常 1.6 s+，CDN 慢 3 秒时 7.3 s）。
 *      核实后确认启动流程功能上不依赖三者，但三个同步标签阻塞首屏；本次改造：
 *        ① 字体外链改 media="print" onload="this.media='all'" 非阻塞（失败回退 serif）；
 *        ② axios 改为 ensureAxios() 按需加载，WebViewFix 补丁函数化在加载完成后执行；
 *        ③ mdic 标签移除（见 mdx-lazy-import.check.js）。
 *
 * 断言：
 *   A 延迟 CDN（2400ms）时首屏 DCL/撤罩不被拖慢；加载前 link.media=print；加载后切回 all
 *   B 启动期 0 次 axios / mdict 请求，window.axios / Mdict 未定义
 *   C 断网（CDN abort）时首屏正常、无 JS 报错；ensureAxios 失败给出网络错误提示且可重试成功
 *   D WebViewFix 时序：App WebView UA 下启动期无 axios，但 ensureAxios 完成后自动打上 fetch adapter 补丁；普通 Chrome 不打
 *   E 调用点按需触发：axiosWithRetry 自身触发 ensureAxios 并真正请求到 axios 脚本
 *   F 全程无 JS 报错
 */
const { chromium } = require('playwright');
const path = require('node:path');
const APP = 'file://' + encodeURI(path.join(process.cwd(), 'index.html'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
function check(name, ok, info) { results.push({ name, ok }); console.log((ok ? '  ok   ' : '  FAIL ') + name + (info !== undefined && !ok ? '  → ' + JSON.stringify(info) : '')); }

const STUB_AXIOS = `window.__stubAxiosCalls = 0;
window.axios = function(config){ window.__stubAxiosCalls++; return Promise.reject(new Error('stub-axios-called')); };
window.axios.defaults = { adapter: 'xhr' };`;

async function waitBoot(p, timeout) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (await p.evaluate(() => !document.documentElement.classList.contains('qz-booting'))) return Date.now() - t0;
    await sleep(40);
  }
  return -1;
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });

  // ---------- A/B: CDN 每个请求延迟 2400ms，首屏不应被拖慢 ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
    const p = await ctx.newPage();
    const errs = [], reqs = [];
    p.on('pageerror', e => errs.push(String(e && e.message || e)));
    p.on('request', r => { if (!r.url().startsWith('file:')) reqs.push(r.url()); });
    await p.route('**/cdn.jsdelivr.net/**', async route => { await sleep(2400); await route.continue().catch(() => {}); });
    const t0 = Date.now();
    await p.goto(APP, { waitUntil: 'domcontentloaded', timeout: 60000 });
    const dcl = Date.now() - t0;
    const boot = await waitBoot(p, 3000);
    const early = await p.evaluate(() => {
      const link = document.querySelector('link[href*="lxgw-wenkai"]');
      return {
        media: link ? link.media : null,
        onload: link ? link.getAttribute('onload') : null,
        axios: typeof window.axios,
        Mdict: typeof window.Mdict,
        ensureAxios: typeof window.ensureAxios,
      };
    });
    const earlyCdn = reqs.slice();
    check('A1 CDN 延迟 2.4s 时 DCL 不被阻塞（<1500ms）', dcl < 1500, { dcl });
    check('A2 启动遮罩在 2s 内撤除（正常起屏）', boot >= 0 && boot < 2000, { boot });
    check('A3 字体外链非阻塞：加载前 media=print 且带 onload 切 all', early.media === 'print' && /media\s*=\s*['"]all['"]/.test(early.onload || ''), early);
    check('B1 启动期未请求 axios / mdict 脚本', !earlyCdn.some(u => /axios(\.min)?\.js|mdict/i.test(u)), earlyCdn);
    check('B2 启动后 window.axios / Mdict 均未定义（只有 ensureAxios 函数）', early.axios === 'undefined' && early.Mdict === 'undefined' && early.ensureAxios === 'function', early);
    // 等延迟字体样式表加载完成 → onload 切回 all
    let mediaAfter = early.media;
    for (let i = 0; i < 80; i++) {
      mediaAfter = await p.evaluate(() => { const l = document.querySelector('link[href*="lxgw-wenkai"]'); return l ? l.media : null; });
      if (mediaAfter === 'all') break;
      await sleep(100);
    }
    check('A4 字体样式表延迟加载完成后 media 自动切回 all（后台生效）', mediaAfter === 'all', { mediaAfter });
    check('F1 A/B 段无 JS 报错', errs.length === 0, errs.slice(0, 3));
    await ctx.close();
  }

  // ---------- C: 断网启动 + ensureAxios 失败提示 + 重试成功 ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', e => errs.push(String(e && e.message || e)));
    await p.route('**/cdn.jsdelivr.net/**', route => route.abort());
    await p.goto(APP, { waitUntil: 'domcontentloaded', timeout: 60000 });
    const boot = await waitBoot(p, 3000);
    await sleep(300);
    const st = await p.evaluate(async () => {
      const before = { axios: typeof window.axios, booted: !document.documentElement.classList.contains('qz-booting') };
      let err1 = '';
      try { await window.ensureAxios(); } catch (e) { err1 = String(e && e.message || e); }
      const afterFail = { promise: window.__axiosLoadPromise, scripts: document.querySelectorAll('script[data-lazy-axios]').length };
      return { before, err1, afterFail };
    });
    check('C1 断网时首屏仍正常撤罩', boot >= 0 && st.before.booted, { boot, before: st.before });
    check('C2 ensureAxios 断网失败给出明确网络错误（含"axios 加载失败"）', /axios 加载失败/.test(st.err1), st.err1);
    check('C3 失败后清空加载 promise 并移除失败脚本标签（允许重试）', st.afterFail.promise === null && st.afterFail.scripts === 0, st.afterFail);
    // 恢复网络（本地桩）→ 重试成功
    await p.unroute('**/cdn.jsdelivr.net/**');
    await p.route('**/cdn.jsdelivr.net/**', route => route.fulfill({ status: 200, contentType: 'application/javascript', body: STUB_AXIOS }));
    const ok = await p.evaluate(async () => {
      try { const ax = await window.ensureAxios(); return { type: typeof ax, calls: window.__stubAxiosCalls }; }
      catch (e) { return { err: String(e && e.message || e) }; }
    });
    check('C4 恢复网络后再次 ensureAxios 成功加载 axios', ok.type === 'function', ok);
    check('F2 C 段无 JS 报错', errs.length === 0, errs.slice(0, 3));
    await ctx.close();
  }

  // ---------- D: WebViewFix 时序修复（App WebView UA） ----------
  {
    const webviewUA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Version/17.0 Safari/605.1.15';
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: webviewUA, hasTouch: true, isMobile: true });
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', e => errs.push(String(e && e.message || e)));
    await p.route('**/cdn.jsdelivr.net/**', route => route.fulfill({ status: 200, contentType: 'application/javascript', body: STUB_AXIOS }));
    await p.goto(APP, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitBoot(p, 3000);
    const before = await p.evaluate(() => ({
      axios: typeof window.axios,
      patchFn: typeof window.__applyAxiosWebViewPatch,
      patched: !!(window.axios && window.axios.__webviewFetchAdapterPatched),
    }));
    const after = await p.evaluate(async () => {
      await window.ensureAxios();
      return {
        patched: !!(window.axios && window.axios.__webviewFetchAdapterPatched),
        adapterType: typeof (window.axios && window.axios.defaults && window.axios.defaults.adapter),
        xhrPatched: !!window.XMLHttpRequest.__webviewPatched,
      };
    });
    check('D1 App WebView：启动期 axios 尚未加载且补丁函数已注册', before.axios === 'undefined' && before.patchFn === 'function' && before.patched === false, before);
    check('D2 axios 加载完成后 WebViewFix 补丁才执行：fetch adapter 已设为函数并打标记', after.patched === true && after.adapterType === 'function', after);
    check('D3 XHR 修复仍在解析期同步生效（不受 axios 延后影响）', after.xhrPatched === true, after);
    check('F3 D 段无 JS 报错', errs.length === 0, errs.slice(0, 3));
    await ctx.close();
  }

  // ---------- D4: 普通 Chrome 不注册/不执行 WebViewFix axios 补丁 ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const p = await ctx.newPage();
    await p.route('**/cdn.jsdelivr.net/**', route => route.fulfill({ status: 200, contentType: 'application/javascript', body: STUB_AXIOS }));
    await p.goto(APP, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitBoot(p, 3000);
    const r = await p.evaluate(async () => {
      const fnType = typeof window.__applyAxiosWebViewPatch;
      await window.ensureAxios();
      return { fnType, patched: !!(window.axios && window.axios.__webviewFetchAdapterPatched), adapter: window.axios.defaults.adapter };
    });
    check('D4 普通 Chrome 不注册 WebView 补丁，axios 默认 adapter 不被改写', r.fnType === 'undefined' && r.patched === false && r.adapter === 'xhr', r);
    await ctx.close();
  }

  // ---------- E: 调用点按需触发（axiosWithRetry 自己会先 ensureAxios） ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const p = await ctx.newPage();
    const errs = [], reqs = [];
    p.on('pageerror', e => errs.push(String(e && e.message || e)));
    p.on('request', r => { if (/axios/.test(r.url())) reqs.push(r.url()); });
    await p.route('**/cdn.jsdelivr.net/**', route => route.fulfill({ status: 200, contentType: 'application/javascript', body: STUB_AXIOS }));
    await p.goto(APP, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitBoot(p, 3000);
    const before = reqs.length;
    const r = await p.evaluate(async () => {
      let msg = '';
      try { await window.axiosWithRetry({ url: 'http://example.invalid/x', method: 'get' }, 0); } catch (e) { msg = String(e && e.message || e); }
      return { msg, calls: window.__stubAxiosCalls, axiosType: typeof window.axios };
    });
    check('E1 启动后无 axios 请求；调用 axiosWithRetry 时才加载脚本并真正调用 axios', before === 0 && r.axiosType === 'function' && r.calls === 1 && r.msg === 'stub-axios-called', { before, r });
    check('E2 请求确实指向 axios CDN 脚本', reqs.some(u => /axios\.min\.js/.test(u)), reqs);
    check('F4 E 段无 JS 报错', errs.length === 0, errs.slice(0, 3));
    await ctx.close();
  }

  await browser.close();
  const failed = results.filter(r => !r.ok);
  console.log('\n' + (failed.length ? 'FAILED: ' + failed.map(x => x.name).join(' | ') : 'ALL PASS') + '  (' + results.length + ' checks)');
  process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
