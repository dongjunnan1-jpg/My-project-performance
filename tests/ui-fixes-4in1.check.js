/**
 * 回归：4 项 UI 修复
 * 1) 导入进度条与百分比即时同步（去掉 width transition，setImportProgress(89) 后 bar 宽应立即=89%）
 * 2) 对话记录头：标题紧贴左侧 ✕，一键导出靠右
 * 3) 侧边栏自定义背景音：垃圾桶按钮独立成行、与上方有 6px 间距
 * 4) 成语小助手动作行：主题/导入/清除数据 一行排下，按钮不撑满
 */
const { chromium } = require('playwright');
const path = require('path');

const HTML = 'file://' + path.resolve(__dirname, '..', 'index.html');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(HTML, { timeout: 60_000 });
  await page.waitForFunction(() => typeof setImportProgress === 'function' && typeof openChatHistory === 'function', { timeout: 30_000 });

  const r = await page.evaluate(async () => {
    const out = {};
    // --- 1) 进度条同步 ---
    showImportProgress('测试', 0);
    setImportProgress(89, '正在恢复 AI 对话与简化解析…');
    await new Promise(r2 => requestAnimationFrame(() => setTimeout(r2, 0)));
    const bar = document.querySelector('#importProgressMask .ip-bar');
    const pct = document.querySelector('#importProgressMask .ip-pct');
    out.barWidth = bar.style.width;
    out.pctText = pct.textContent;
    out.barMatches = bar.style.width === '89%' && pct.textContent === '89%';
    hideImportProgress();

    // --- 2) 对话记录头 ---
    try {
      const orig = window.loadAllChats;
      window.loadAllChats = async () => ({ k1: [{ role: 'user', content: '题目甲' }], k2: [{ role: 'user', content: '题目乙' }] });
      // openChatHistory 会渲染面板
      await openChatHistory();
      window.loadAllChats = orig;
      const header = document.querySelector('.chat-history-header');
      const kids = header ? [...header.children] : [];
      out.chatHeaderFound = !!header;
      if (kids.length >= 3) {
        const closeBtn = kids[0], title = kids[1], exportBtn = kids[kids.length - 1];
        const hr = header.getBoundingClientRect();
        out.titleAfterClose = title.getBoundingClientRect().left >= closeBtn.getBoundingClientRect().right - 2
          && title.getBoundingClientRect().left - closeBtn.getBoundingClientRect().right < 30;
        out.exportAtRight = hr.right - exportBtn.getBoundingClientRect().right < 20;
        out.exportNotCenter = exportBtn.getBoundingClientRect().left > hr.left + hr.width * 0.6;
      }
      const p = document.querySelector('.chat-history-panel'); if (p) p.remove();
    } catch (e) { out.chatErr = e.message; }

    // --- 3) 侧边栏垃圾桶独立行 ---
    const trash = document.getElementById('clearCustomSoundsBtn');
    out.trashFound = !!trash;
    if (trash) {
      out.trashOwnRow = trash.parentElement !== trash.previousElementSibling && trash.parentElement.tagName === 'DIV'
        && (trash.parentElement.style.marginTop || '') !== '';
      const label = document.querySelector('label[for="customSoundInput"]');
      out.labelFullWidth = label && getComputedStyle(label).display === 'flex';
    }

    // --- 4) 成语动作行单行排布 ---
    try {
      const data = [];
      for (let i = 0; i < 20; i++) data.push({ 成语: '高词' + i, 释义: '释义' + i, 大类: '超高频 51次以上', 小类: '考90次', 主题: i < 12 ? '看法一致与否' : '心态相关' });
      for (let i = 0; i < 10; i++) data.push({ 成语: '低词' + i, 释义: '释义' + i, 大类: '长尾 仅考2次', 小类: '考2次', 主题: '其他主题' });
      await new Promise((resolve, reject) => {
        const req = indexedDB.open('qzdb', 2);
        req.onupgradeneeded = () => { req.result.createObjectStore('kv'); };
        req.onsuccess = () => {
          const tx = req.result.transaction('kv', 'readwrite');
          const p = tx.objectStore('kv').put(data, 'chengyu_data');
          p.onsuccess = () => resolve(); p.onerror = () => reject(p.error);
        };
        req.onerror = () => reject(req.error);
      });
      window.openToolFullscreen('chengyu');
      await new Promise(r2 => setTimeout(r2, 1200));
      if (typeof chengyuSetTheme === 'function') chengyuSetTheme('看法一致与否');
      await new Promise(r2 => setTimeout(r2, 400));
      const actions = document.querySelector('#chengyuApp .cy-actions');
      out.actionsFound = !!actions;
      if (actions) {
        const items = [...actions.querySelectorAll('button')];
        const tops = new Set(items.map(b => Math.round(b.getBoundingClientRect().top / 10)));
        out.actionBtnCount = items.length;   // 主题+导入+清除 = 3
        out.oneRow = tops.size === 1;
        // 按钮不撑满：导入按钮宽度应远小于容器
        const imp = items.find(b => b.textContent.includes('导入'));
        const clr = items.find(b => b.textContent.includes('清除'));
        out.impCompact = imp && imp.getBoundingClientRect().width < actions.getBoundingClientRect().width * 0.35;
        out.clrCompact = clr && clr.getBoundingClientRect().width < actions.getBoundingClientRect().width * 0.35;
        const ar = actions.getBoundingClientRect();
        out.rowFilled = items.every(b => b.getBoundingClientRect().right <= ar.right + 1);
      }
    } catch (e) { out.cyErr = e.message; }
    return out;
  });

  console.log(JSON.stringify(r, null, 1));
  const check = (n, ok, d) => { console.log((ok ? '✓' : '✗') + ' ' + n + (ok ? '' : ' → ' + (d || ''))); if (!ok) process.exitCode = 1; };
  check('1 进度条与百分比同步', r.barMatches, r.barWidth + ' vs ' + r.pctText);
  check('2a 对话头渲染', r.chatHeaderFound, r.chatErr || '');
  check('2b 标题紧贴✕', r.titleAfterClose);
  check('2c 导出按钮靠右', r.exportAtRight && r.exportNotCenter);
  check('3a 垃圾桶按钮存在', r.trashFound);
  check('3b 垃圾桶独立行+间距', r.trashOwnRow);
  check('3c 上传按钮占满整行', r.labelFullWidth);
  check('4a 成语动作行渲染', r.actionsFound, r.cyErr || '');
  check('4b 三个按钮同一行', r.oneRow, '按钮数=' + r.actionBtnCount);
  check('4c 导入不撑满', r.impCompact);
  check('4d 清除数据不撑满', r.clrCompact);
  check('4e 无按钮溢出容器', r.rowFilled);
  const jsErrs = errors.filter(e => !/ResizeObserver/.test(e));
  check('无页面 JS 报错', jsErrs.length === 0, jsErrs.slice(0, 2).join('; '));
  await browser.close();
  process.exit(process.exitCode || 0);
})().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
