// 行内公式图排版回归（2026-12-12）
// 线上现象（用户截图）：题干「甲、乙两企业各出资<img flag="tex">万元」被拆成三行，
//   公式图独占中间一行、宽度只有一个字符，看起来像图片插错了位置。
// 根因：`.q-content img, .q-solution img { display:block }` 这条为「整幅配图」写的规则，
//   把粉笔富文本里夹在文字中间的行内公式图（<img flag="tex">，透明底 LaTeX 渲染图）也 block 化了。
//   题库里共有 52 万张这类公式图、覆盖 10.5 万题（13%），属系统性问题。
// 期望：flag="tex" 的图片内联排版、与前后文字同行、保持原始比例；普通配图仍独占一行（block）。
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const APP = 'file://' + encodeURI(path.join(process.cwd(), 'index.html'));
const SRC = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0, skip = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('✓ ' + name); }
  else { fail++; console.log('✗ ' + name + ' — ' + (detail || '')); }
}
function note(msg) { skip++; console.log('· SKIP ' + msg); }

const TALL = 'EJne-omLhZ0FR1-iNdylh7ggmdEaxPldU5-KOoxgtWk';               // 65x36 分式
const TALL2 = 'gn37QjOfoDoQxVfdBa8BrRRw4FvTNI5d-adNLyOFwF35BYbR4GmtRm1_F1OnA_jD'; // 110x37
const SHORT = '67ZsHcx3x4u0Hp9c7ER9OQ';                                   // 49x18
const tex = t => '<img flag="tex" src="https://fb.fbstatic.cn/api/planet/accessories/formulas?latex=' + t + '" />';

function mkQ(id, content, options) {
  return {
    id: id, content: content,
    accessories: [{ options: options || ['甲', '乙', '丙', '丁'], type: 1 }],
    correctAnswer: { choice: '0', type: 1 }, solution: '<p>解析</p>',
    source: '《行测》题', shortSource: '模拟', type: 1, subCategory: '数量关系', leafCategory: '数量关系'
  };
}

// ---- 源码级断言（不依赖渲染） ----
check('A1 存在 tex 公式图的内联规则', /img\[flag="tex"\][^{]*\{\s*display:\s*inline-block/.test(SRC.replace(/\n/g, ' ')),
  '未找到 display:inline-block 的 tex 规则');
check('A2 内联规则覆盖题干/解析/材料/申论/面试五类容器',
  ['q-content', 'q-solution', 'q-material', 'essay-answer', 'essay-analysis', 'mian-shi-answer']
    .every(cls => new RegExp('\\.' + cls + ' img\\[flag="tex"\\]').test(SRC)));
check('A3 普通图片仍保持 block（整幅配图不该被改成内联）',
  /\.q-content img, \.q-solution img \{ display: block;/.test(SRC));
check('A4 暗夜皮肤对公式图反色（黑字压深底等于消失）',
  /body\.skin-dark[^{]*img\[flag="tex"\][^{]*\{[^}]*filter:\s*invert\(1\)/.test(SRC.replace(/\n/g, ' ')));
check('A5 反色不施加于浅色皮肤（护眼是浅绿底，反色会变白字）',
  !/body\.skin-eye[^{]*img\[flag="tex"\]/.test(SRC));

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tex-inline-'));
  const fx = path.join(tmp, '行测真题_数量关系_公式排版_5题.json');
  const qs = [
    mkQ('te1', '<p>甲、乙两企业各出资' + tex(SHORT) + '万元（n为正整数），共购买若干台单价为10万元的大型机械和1台单价更低的小型机械。问补偿金额为多少万元？（　　）</p>'),
    mkQ('te2', '<p>设甲、乙产量分别为' + tex(TALL) + '和' + tex(TALL2) + '吨，若' + tex(SHORT) + '成立，则两企业合计产量为多少吨？用于检验连续多张公式图是否仍成行。</p>'),
    mkQ('te3', '<p>已知函数' + tex(TALL) + '（x为正整数），则该函数的单调递增区间为（　　）</p>',
      ['<p>当' + tex(SHORT) + '时成立</p>', '<p>区间(0,1)</p>', '<p>区间(1,+∞)</p>', '<p>以上均不正确</p>']),
    mkQ('te4', '<p>下列图形中，对2019年上半年东部地区各省（市）软件业务收入构成表示正确的是</p>' +
      '<p><img width="548px" height="437px" src="https://fb.fbstatic.cn/api/planet/accessories/formulas?latex=' + TALL2 + '" /></p>',
      // 选项「只有一张非公式图」：应仍是居中 block（2026-11-27 那条修复不能被本改动破坏）
      ['<p><img width="200px" height="120px" src="https://fb.fbstatic.cn/api/planet/accessories/formulas?latex=' + TALL2 + '" /></p>',
       '甲', '乙', '丙'])
  ];
  // 材料题：材料区图片有白底/边框/内边距装饰，公式图必须清零，否则内联后成了「小白块」
  const q5 = mkQ('te5', '<p>根据上述材料，该企业年产量约为多少万吨？（　　）</p>');
  q5.material = { content: '<p>某企业上年度产量为' + tex(SHORT) + '万吨，本年度按计划增长。</p>' };
  qs.push(q5);
  fs.writeFileSync(fx, JSON.stringify({ questions: qs }));

  const b = await chromium.launch({ channel: 'chrome' });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  const errs = [], dialogs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { dialogs.push(d.message()); await d.accept(); });
  await p.goto(APP, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await p.waitForFunction(() => typeof window.applySkin === 'function');
  await sleep(1000);
  await p.selectOption('#zoneSelect', 'gk');
  await p.setInputFiles('#fileInput', [fx]);
  await sleep(4000);

  let loaded = true;
  try {
    await p.waitForFunction(() => document.images.length > 0 && Array.from(document.images).every(i => i.complete && i.naturalWidth > 0),
      null, { timeout: 25000 });
  } catch (e) { loaded = false; }
  await sleep(600);

  const st = await p.evaluate(() => {
    const LH = el => parseFloat(getComputedStyle(el).lineHeight) || 27;
    const cards = Array.from(document.querySelectorAll('.question'));
    function probe(i) {
      const q = cards[i];
      if (!q) return null;
      const c = q.querySelector('.q-content');
      const fs = parseFloat(getComputedStyle(c).fontSize);
      const p0 = c.querySelector('p') || c;
      const imgs = Array.from(c.querySelectorAll('img[flag="tex"]'));
      const rows = imgs.map(function (img) {
        const r = img.getBoundingClientRect();
        function side(before) {
          try {
            const rg = document.createRange();
            if (before) { rg.setStart(p0, 0); rg.setEndBefore(img); }
            else { rg.setStartAfter(img); rg.setEnd(p0, p0.childNodes.length); }
            const rs = Array.from(rg.getClientRects()).filter(x => x.width > 1 && x.height > 1);
            if (!rs.length) return null;
            return before ? rs[rs.length - 1] : rs[0];
          } catch (e) { return null; }
        }
        function same(rect) {
          if (!rect || !r.height) return null;
          const ov = Math.min(rect.bottom, r.bottom) - Math.max(rect.top, r.top);
          return ov > Math.min(rect.height, r.height) * 0.5;
        }
        return {
          display: getComputedStyle(img).display,
          valign: getComputedStyle(img).verticalAlign,
          w: +r.width.toFixed(1), h: +r.height.toFixed(1),
          natW: img.naturalWidth, natH: img.naturalHeight,
          capped: fs * 2.6,
          pre: same(side(true)), post: same(side(false)),
          right: Math.round(r.right), boxRight: Math.round(c.getBoundingClientRect().right)
        };
      });
      // 文字行距探针：块级图片会在两行文字之间插入约「行高+图高」的空档（17px 图 → 44px），
      //   内联时行距应恒等于 line-height。只统计纯文字行的 top（图片本身不计）。
      let maxPitch = null, lineTops = 0;
      try {
        const tops = [];
        const walker = document.createTreeWalker(p0, NodeFilter.SHOW_TEXT, null);
        let n;
        while ((n = walker.nextNode())) {
          if (!n.nodeValue.trim()) continue;
          const rg = document.createRange();
          rg.selectNodeContents(n);
          Array.from(rg.getClientRects()).filter(x => x.width > 1 && x.height > 1).forEach(function (rect) {
            if (!tops.some(t => Math.abs(t - rect.top) < 3)) tops.push(rect.top);
          });
        }
        tops.sort((a, b) => a - b);
        lineTops = tops.length;
        const lh = LH(c);
        maxPitch = tops.slice(1).reduce((m, t, i) => Math.max(m, t - tops[i]), 0);
        maxPitch = +maxPitch.toFixed(1);
        if (!lineTops) maxPitch = null;
      } catch (e) { maxPitch = null; }
      return {
        lines: Math.round(c.getBoundingClientRect().height / LH(c)),
        maxPitch: maxPitch, lineTops: lineTops, lh: LH(c),
        fs: fs, imgs: rows,
        blockFigs: Array.from(c.querySelectorAll('img')).filter(x => x.getAttribute('flag') !== 'tex')
          .map(x => getComputedStyle(x).display),
        optTex: Array.from(q.querySelectorAll('.q-options .option img[flag="tex"]')).map(x => getComputedStyle(x).display),
        matTex: Array.from(q.querySelectorAll('.q-material img[flag="tex"]')).map(function (x) {
          const ms = getComputedStyle(x);
          return { display: ms.display, bg: ms.backgroundColor, bw: ms.borderTopWidth, pad: ms.paddingTop };
        })
      };
    }
    return { n: cards.length, q0: probe(0), q1: probe(1), q2: probe(2), q3: probe(3), q4: probe(4) };
  });

  check('B0 五道样本题全部渲染', st.n === 5, '实际 ' + st.n);

  // ---- 单张公式图：内联 + 与前后文字同行 ----
  const q0 = st.q0 || { imgs: [] };
  const i0 = q0.imgs[0] || {};
  check('B1 单张公式图 display:inline-block', i0.display === 'inline-block', JSON.stringify(i0));
  if (!loaded) note('公式图为外链，本次未加载成功，跳过几何判定');
  else {
    check('B2 公式图与前文同一行', i0.pre === true, JSON.stringify(i0));
    check('B3 公式图与后文同一行', i0.post === true, JSON.stringify(i0));
    // 块级图会在两行文字间插一个「行高+图高」的空档；内联时相邻行距恒为 line-height
    check('B4 文字行距未被公式图撑开（最大行距 ≈ 行高）',
      typeof q0.maxPitch === 'number' && q0.maxPitch <= q0.lh + 4,
      '最大行距 ' + q0.maxPitch + 'px / 行高 ' + q0.lh + 'px，文字行数 ' + q0.lineTops);
    check('B5 公式图保持原始像素尺寸（58×18 → 实际勾选同比）',
      Math.abs(i0.h - i0.natH) <= 1.5 && Math.abs(i0.w - i0.natW) <= 1.5, JSON.stringify({ w: i0.w, h: i0.h, nat: [i0.natW, i0.natH] }));
  }

  // ---- 连续三张公式图 ----
  const q1 = st.q1 || { imgs: [] };
  check('B6 连续三张公式图均为内联', q1.imgs.length === 3 && q1.imgs.every(x => x.display === 'inline-block'),
    JSON.stringify(q1.imgs.map(x => x.display)));
  if (loaded) {
    check('B7 高公式（36/37px）不被压扁：高宽与原始一致',
      q1.imgs.filter(x => x.natH >= 30).every(x => Math.abs(x.h - x.natH) <= 1.5),
      JSON.stringify(q1.imgs.map(x => [x.natW, x.natH, x.w, x.h])));
    check('B8 高公式受 2.6em 上限保护（不超过 39px）', q1.imgs.every(x => x.h <= Math.ceil(x.capped) + 1),
      JSON.stringify(q1.imgs.map(x => [x.h, x.capped])));
    check('B9 每张公式图都至少与一侧文字同行',
      q1.imgs.every(x => x.pre === true || x.post === true), JSON.stringify(q1.imgs.map(x => [x.pre, x.post])));
  }

  // ---- 选项里的公式 ----
  check('B10 选项内「文字+公式」同样内联', st.q2 && st.q2.optTex[0] === 'inline-block', JSON.stringify(st.q2 && st.q2.optTex));

  // ---- 材料区的公式图：内联且不带白底/边框/内边距 ----
  const mat = (st.q4 && st.q4.matTex) || [];
  check('B20 材料里的公式图内联且清掉装饰（白底/边框/内边距）',
    mat.length === 1 && mat[0].display === 'inline-block' &&
    (mat[0].bg === 'rgba(0, 0, 0, 0)' || mat[0].bg === 'transparent') &&
    parseFloat(mat[0].bw) === 0 && parseFloat(mat[0].pad) === 0,
    JSON.stringify(mat));

  // ---- 富文本选项的 <p> 不得把字母挤到单独一行 ----
  const optLine = await p.evaluate(() => {
    const q = document.querySelectorAll('.question')[2];
    const opt = q && q.querySelector('.q-options .option');
    if (!opt) return null;
    const par = opt.querySelector('p');
    if (!par) return null;
    const cs = getComputedStyle(par);
    // 字母所在的第一个文本节点
    let letterNode = null;
    for (const n of opt.childNodes) { if (n.nodeType === 3 && n.nodeValue.trim()) { letterNode = n; break; } }
    const rg = document.createRange();
    rg.selectNodeContents(letterNode || opt.firstChild);
    const rl = rg.getBoundingClientRect();
    const rp = par.getBoundingClientRect();
    return {
      pDisplay: cs.display, pMarginTop: cs.marginTop,
      letterTop: Math.round(rl.top), paraTop: Math.round(rp.top),
      sameLine: Math.abs(rl.top - rp.top) < 12,
      text: opt.textContent.trim().slice(0, 24)
    };
  });
  check('B18 选项段落改为行内且外边距归零', optLine && optLine.pDisplay === 'inline' && parseFloat(optLine.pMarginTop) === 0,
    JSON.stringify(optLine));
  check('B19 选项字母与富文本内容在同一行', optLine && optLine.sameLine === true, JSON.stringify(optLine));

  // ---- 选项里「只有一张非公式图」仍应居中 block（旧修复不能回退）----
  const optOnly = await p.evaluate(() => {
    const img = document.querySelectorAll('.question')[3].querySelector('.q-options .option img');
    if (!img) return null;
    const cs = getComputedStyle(img);
    return { display: cs.display, marginLeft: cs.marginLeft, flag: img.getAttribute('flag') };
  });
  check('B10b 选项内「只有一张非公式图」仍为居中 block', optOnly && optOnly.display === 'block' && optOnly.flag === null,
    JSON.stringify(optOnly));

  // ---- 普通配图不得被改成内联 ----
  check('B11 题干中无 flag 的整幅配图仍为 block', st.q3 && st.q3.blockFigs.length === 1 && st.q3.blockFigs[0] === 'block',
    JSON.stringify(st.q3 && st.q3.blockFigs));

  // ---- 横向不溢出 ----
  const allImgs = [].concat((st.q0 || { imgs: [] }).imgs, (st.q1 || { imgs: [] }).imgs);
  check('B12 公式图不越出题干内容右边界', allImgs.every(x => x.right <= x.boxRight + 1),
    JSON.stringify(allImgs.map(x => [x.right, x.boxRight])));

  // ---- 暗夜反色 ----
  const filters = await p.evaluate(() => {
    const img = document.querySelector('.q-content img[flag="tex"]');
    const out = {};
    applySkin('light'); out.light = img ? getComputedStyle(img).filter : null;
    applySkin('dark'); out.dark = img ? getComputedStyle(img).filter : null;
    applySkin('eye'); out.eye = img ? getComputedStyle(img).filter : null;
    applySkin('light');
    return out;
  });
  check('B13 浅色皮肤不对公式图反色', filters.light === 'none', JSON.stringify(filters));
  check('B14 暗夜皮肤公式图反色（黑字转白）', /invert\(1\)/.test(filters.dark || ''), JSON.stringify(filters));
  check('B15 护眼皮肤不反色（浅绿底，反色会变白字）', filters.eye === 'none', JSON.stringify(filters));

  check('B16 全程无 JS 异常', errs.length === 0, errs.join(' | '));
  check('B17 全程无原生弹窗', dialogs.length === 0, dialogs.join(' | '));

  await b.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('\n通过 ' + pass + ' / 失败 ' + fail + (skip ? ' / 跳过 ' + skip : ''));
  process.exit(fail ? 1 : 0);
})();
