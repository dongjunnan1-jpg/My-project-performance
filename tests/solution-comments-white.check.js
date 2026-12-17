/**
 * 回归：解析面板 + 考生讨论评论区统一白底中性边（2026-12-17d）
 *
 * 用户截图反馈：
 *   ① 答案解析面板背景现在是偏蓝的（#f1f5f9）、左侧还有一条 4px 蓝边（#3b82f6）；
 *      要求改成和「AI 简化解析」面板（.q-ai-result）一致的白底 + 1px #e2e8f0 边。
 *   ② 底下的「考生讨论」评论卡也要求白底，边框也一样改成中性浅色；
 *      粉笔并进 solution 的评论卡是三套内联配色（暖黄 #fff7e6/#ffd591、浅灰 #f6f8fa/#d0d7de、
 *      近白 #fbfcfd/#e8eaed），必须全部统一为白底 #fff + 1px #e2e8f0。
 *
 * 断言：
 *   S1 默认皮肤 .q-solution 背景 rgb(255,255,255)
 *   S2 .q-solution 四边均为 1px rgb(226,232,240)（无蓝色左粗边）
 *   S3 三套内联配色的评论卡背景均为 rgb(255,255,255)
 *   S4 三套评论卡边框颜色均为 rgb(226,232,240)、宽度 1px
 *   S5 解析面板与 .q-ai-result 白底/边框一致（同一套中性卡面）
 *   S6 评论正文/点赞元信息颜色未被改动（只改背景与边框）
 *   S7 暗夜皮肤下 .q-solution 仍为深底 #1e293b + 边 #334155（不被白底规则误伤）
 *   S8 暗夜皮肤下评论卡保留原有内联配色（body:not(.skin-dark) 限定生效）
 *   S9 全程无 pageerror
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/solution-comments-white.check.js
 */
const { chromium } = require('playwright');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)) : ''));
  if (!ok) fails++;
};

const CMT_HTML = [
  '<p>本题考查人文常识。</p>',
  '<p>故正确答案为D。</p>',
  '<div style="margin-top:14px;padding-top:12px;border-top:1px dashed #d8dbe0">',
  '<div style="font-weight:600;color:#2f6fd0;font-size:14px;margin-bottom:4px">考生讨论（展示 20 条 / 共 100 条）</div>',
  '<div style="font-size:11.5px;color:#9aa0a6;margin-bottom:9px">以下为点赞较高的真实考生评论，仅供参考，不代表官方解析。</div>',
  '<div style="background:#fff7e6;border:1px solid #ffd591;border-radius:8px;padding:9px 12px;margin-bottom:7px"><div style="font-size:11.5px;color:#ad4e00;margin-bottom:3px"><b>★910</b> · 一条翻身咸鱼-</div><div style="font-size:13px;color:#1f2328;line-height:1.65">老婆饼里没老婆，葡萄牙人不讲葡萄牙语</div></div>',
  '<div style="background:#f6f8fa;border:1px solid #d0d7de;border-radius:8px;padding:9px 12px;margin-bottom:7px"><div style="font-size:11.5px;color:#57606a;margin-bottom:3px"><b>★15</b> · LC凉茶君</div><div style="font-size:13px;color:#1f2328;line-height:1.65">顺便一提，说法语人数最多的城市是金沙萨</div></div>',
  '<div style="background:#fbfcfd;border:1px solid #e8eaed;border-radius:8px;padding:9px 12px;margin-bottom:7px"><div style="font-size:11.5px;color:#8a9099;margin-bottom:3px"><b>★3</b> · 用户A</div><div style="font-size:13px;color:#1f2328;line-height:1.65">排除法也能做</div></div>',
  '</div>'
].join('');

const FIXTURE = path.join(os.tmpdir(), 'qz_solution_comments_fixture.json');
fs.writeFileSync(FIXTURE, JSON.stringify({
  name: '解析与评论白底回归_单题',
  _zone: 'gk',
  questionCount: 1,
  questions: [{
    id: 'sol-white-1',
    content: '<p>下列国家中，讲葡萄牙语人数最多的是（ ）。</p>',
    accessories: [{ options: ['葡萄牙', '安哥拉', '莫桑比克', '巴西'] }],
    correctAnswer: { choice: '3', type: 201 },
    solution: CMT_HTML,
    source: '回归测试题',
    bigCategory: '常识判断', subCategory: '人文常识', leafCategory: '人文常识'
  }]
}), 'utf8');

(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));

  await page.goto(APP, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#fileInput', { state: 'attached', timeout: 20000 });
  await page.setInputFiles('#fileInput', FIXTURE);
  await page.waitForTimeout(3200);

  const light = await page.evaluate(() => {
    const sol = document.querySelector('.q-solution');
    const cards = Array.from(sol.querySelectorAll('div[style*="padding:9px 12px"]'));
    const cs = getComputedStyle(sol);
    const ai = document.querySelector('.q-ai-result');
    const csAi = ai ? getComputedStyle(ai) : null;
    return {
      solBg: cs.backgroundColor,
      solBorder: [cs.borderTopWidth, cs.borderTopColor, cs.borderRightColor, cs.borderBottomColor, cs.borderLeftWidth, cs.borderLeftColor],
      cards: cards.map(el => {
        const c = getComputedStyle(el);
        const meta = getComputedStyle(el.firstElementChild);
        const body = getComputedStyle(el.lastElementChild);
        return { bg: c.backgroundColor, bw: c.borderTopWidth, bc: c.borderTopColor, metaColor: meta.color, bodyColor: body.color };
      }),
      ai: csAi ? { bg: csAi.backgroundColor, border: csAi.borderTopColor, bw: csAi.borderTopWidth } : null
    };
  });

  check('S1 解析面板背景为纯白 rgb(255,255,255)', light.solBg === 'rgb(255, 255, 255)', light.solBg);
  check('S2 解析面板四边 1px rgb(226,232,240)，无蓝色左粗边',
    light.solBorder[0] === '1px' && light.solBorder[4] === '1px' &&
    light.solBorder[1] === 'rgb(226, 232, 240)' && light.solBorder[2] === 'rgb(226, 232, 240)' &&
    light.solBorder[3] === 'rgb(226, 232, 240)' && light.solBorder[5] === 'rgb(226, 232, 240)',
    light.solBorder.join(' / '));
  check('S3 三套内联配色评论卡均为白底', light.cards.length === 3 && light.cards.every(c => c.bg === 'rgb(255, 255, 255)'),
    light.cards.map(c => c.bg));
  check('S4 三套评论卡边框均为 1px rgb(226,232,240)', light.cards.every(c => c.bw === '1px' && c.bc === 'rgb(226, 232, 240)'),
    light.cards.map(c => c.bw + ' ' + c.bc));
  check('S5 解析面板与 .q-ai-result 同款白底/1px 中性边', !!light.ai && light.ai.bg === light.solBg && light.ai.border === light.solBorder[2] && light.ai.bw === '1px', light.ai);
  check('S6 评论正文与元信息文字颜色未被改动',
    light.cards[0].metaColor === 'rgb(173, 78, 0)' && light.cards[1].metaColor === 'rgb(87, 96, 106)' &&
    light.cards[2].metaColor === 'rgb(138, 144, 153)' && light.cards.every(c => c.bodyColor === 'rgb(31, 35, 40)'),
    light.cards.map(c => c.metaColor + '/' + c.bodyColor));

  // 暗夜皮肤
  await page.evaluate(() => { if (typeof applySkin === 'function') applySkin('dark'); else document.body.classList.add('skin-dark'); });
  await page.waitForTimeout(500);
  const dark = await page.evaluate(() => {
    const sol = document.querySelector('.q-solution');
    const cards = Array.from(sol.querySelectorAll('div[style*="padding:9px 12px"]'));
    const cs = getComputedStyle(sol);
    return {
      bg: cs.backgroundColor, bc: cs.borderTopColor,
      cardBgs: cards.map(el => getComputedStyle(el).backgroundColor)
    };
  });
  check('S7 暗夜皮肤解析面板仍为深底 #1e293b + 边 #334155', dark.bg === 'rgb(30, 41, 59)' && dark.bc === 'rgb(51, 65, 85)', dark.bg + ' / ' + dark.bc);
  check('S8 暗夜皮肤评论卡保留原有内联配色（未被白底规则强制刷白）',
    dark.cardBgs[0] === 'rgb(255, 247, 230)' && dark.cardBgs[1] === 'rgb(246, 248, 250)' && dark.cardBgs[2] === 'rgb(251, 252, 253)',
    dark.cardBgs);
  check('S9 全程无 pageerror', errors.length === 0, errors.join(' | '));

  await browser.close();
  console.log(fails === 0 ? '\n全部通过' : `\n失败 ${fails} 项`);
  process.exit(fails === 0 ? 0 : 1);
})();
