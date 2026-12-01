/* 奖池一键配置 · 结构取自《宠粉奖池成本表（91–93期）》 */
(function (root) {
  // 8 个档位 + 金穗盲盒的固定结构（数量、占比与成本表一致）
  const STRUCT = [
    { pool: '巅峰奖池', tier: '巅峰1', award: '一等奖', qty: 1,  ratio: 0.01  },
    { pool: '巅峰奖池', tier: '巅峰2', award: '二等奖', qty: 6,  ratio: 0.04  },
    { pool: '巅峰奖池', tier: '巅峰3', award: '三等奖', qty: 8,  ratio: 0.08  },
    { pool: '巅峰奖池', tier: '巅峰4', award: '四等奖', qty: 15, ratio: 0.20  },
    { pool: '进阶奖池', tier: '进阶1', award: '一等奖', qty: 15, ratio: 0.12  },
    { pool: '进阶奖池', tier: '进阶2', award: '二等奖', qty: 20, ratio: 0.20  },
    { pool: '进阶奖池', tier: '进阶3', award: '三等奖', qty: 30, ratio: 0.28  },
    { pool: '进阶奖池', tier: '进阶4', award: '四等奖', qty: 35, ratio: 0.40  },
  ];
  const BLIND = { pool: '金穗盲盒', tier: '金穗盲盒', award: '无', qty: 5, ratio: null };

  // 两套锚点口径：现行（成本表 91–94 期奖项后缀）与按成本重定的方案 B
  const ANCHORS = {
    cur: { 巅峰1: 150, 巅峰2: 110, 巅峰3: 80, 巅峰4: 70, 进阶1: 80, 进阶2: 60, 进阶3: 30, 进阶4: 20, 金穗盲盒: 70 },
    b:   { 巅峰1: 150, 巅峰2: 110, 巅峰3: 90, 巅峰4: 70, 进阶1: 85, 进阶2: 60, 进阶3: 45, 进阶4: 25, 金穗盲盒: 70 },
  };

  // 金穗盲盒不定单点锚点，按 40–70 元区间配（上界 70 计入预算）
  const BLIND_MIN = 40;

  // 期次越近越不该在下期重复上架：93 期刚发过，尽量避开
  const RECENT = { '93期': 0.20, '92期': 0.04, '91期': 0.01 };

  function candidates(items, anchor, used, opt) {
    const ideal = anchor * opt.target;
    return items
      .filter(it => it.price != null && it.price <= anchor && it.price >= (opt.minPrice || 0) && !used.has(it.id) && !used.has(it.name))
      .filter(it => !opt.excludeRecent || it.period !== '93期')
      .map(it => ({
        it,
        score: Math.abs(it.price - ideal) / anchor + (opt.excludeRecent ? 0 : (RECENT[it.period] || 0)),
      }))
      .sort((a, b) => a.score - b.score)
      .map(x => x.it);
  }

  function pickFor(items, anchor, used, opt, n) {
    let list = candidates(items, anchor, used, opt);
    if (list.length < n) {
      // 排除最近一期后不够两件，再把这期放回来补
      list = list.concat(candidates(items, anchor, used, { ...opt, excludeRecent: false }))
        .filter((v, i, a) => a.findIndex(x => x.id === v.id) === i);
    }
    const picks = [];
    for (const it of list) {
      if (picks.some(p => p.name === it.name)) continue;
      picks.push(it);
      if (picks.length >= n) break;
    }
    picks.forEach(p => { used.add(p.id); used.add(p.name); });
    return picks.map(p => p.id);
  }

  function buildPool(items, setKey, opts) {
    const opt = Object.assign({ target: 0.88, excludeRecent: true, perTier: 2 }, opts || {});
    const anchors = ANCHORS[setKey] || ANCHORS.cur;
    const used = new Set();
    const filled = {};

    // 先配候选最少的档位，避免高价档把低价档的货抢光
    const order = STRUCT.map(s => ({ s, n: candidates(items, anchors[s.tier], used, opt).length }))
      .sort((a, b) => a.n - b.n);
    order.forEach(({ s }) => { filled[s.tier] = pickFor(items, anchors[s.tier], used, opt, opt.perTier); });

    filled['金穗盲盒'] = pickFor(items, anchors['金穗盲盒'], used, Object.assign({}, opt, { minPrice: BLIND_MIN }), opt.perTier);
    return filled;
  }

  function summarize(items, picks, setKey) {
    const anchors = ANCHORS[setKey] || ANCHORS.cur;
    const byId = id => items.find(i => i.id === id);
    const rows = STRUCT.map(s => {
      const ids = (picks[s.tier] || []);
      const main = ids.length ? byId(ids[0]) : null;
      const alt = ids.length > 1 ? byId(ids[1]) : null;
      const anchor = anchors[s.tier];
      const expect = main ? main.price * s.qty : 0;
      const worst = Math.max(main ? main.price : 0, alt ? alt.price : 0) * s.qty;
      return {
        ...s, anchor, main, alt, expect, worst,
        face: anchor * s.qty,
        gap: main ? anchor - main.price : null,
        rate: main ? main.price / anchor : null,
      };
    });
    const blindIds = picks['金穗盲盒'] || [];
    const bMain = blindIds.length ? byId(blindIds[0]) : null;
    const bAlt = blindIds.length > 1 ? byId(blindIds[1]) : null;
    const blind = {
      ...BLIND, anchor: anchors['金穗盲盒'], anchorLabel: `${BLIND_MIN}–${anchors['金穗盲盒']}`, main: bMain, alt: bAlt,
      expect: bMain ? bMain.price * BLIND.qty : 0,
      worst: Math.max(bMain ? bMain.price : 0, bAlt ? bAlt.price : 0) * BLIND.qty,
      face: 0,
      gap: bMain ? anchors['金穗盲盒'] - bMain.price : null,
      rate: bMain ? bMain.price / anchors['金穗盲盒'] : null,
      minPrice: BLIND_MIN,
    };
    const all = rows.concat([blind]);
    const expect = all.reduce((s, r) => s + r.expect, 0);
    const worst = all.reduce((s, r) => s + r.worst, 0);
    const face = rows.reduce((s, r) => s + r.face, 0);
    const units = rows.reduce((s, r) => s + r.qty, 0) + BLIND.qty;
    const highRate = rows.filter(r => r.rate != null && r.rate > 0.97).map(r => r.tier);
    const shortTier = rows.filter(r => !r.main).map(r => r.tier);
    return { rows, blind, all, expect, worst, face, units, rate: face ? expect / face : 0, highRate, shortTier, anchors };
  }

  // 成本表 C:I 列：一排主选 + 一排二选一（二选一不计预算，与成本表口径一致）
  function costRows(res) {
    const out = [];
    res.rows.forEach(r => {
      out.push([r.pool, `${r.award}（${r.anchor}）`, r.main ? r.main.name : '', r.main ? r.main.price.toFixed(2) : '', String(r.qty), (r.ratio * 100).toFixed(0) + '%', r.expect.toFixed(2)]);
      if (r.alt) out.push(['', '', r.alt.name, r.alt.price.toFixed(2), '', '', '0.00']);
    });
    const b = res.blind;
    if (b.main) {
      out.push([b.pool, b.award, b.main.name, b.main.price.toFixed(2), String(b.qty), '', b.expect.toFixed(2)]);
      if (b.alt) out.push(['', '', b.alt.name, b.alt.price.toFixed(2), '', '', '0.00']);
    }
    return out;
  }

  // 单档换一件：取当前档位候选里的下一个（已被其它档占用的跳过）
  function candidatesFor(items, anchor, used, opt) {
    const o = Object.assign({ target: 0.88, excludeRecent: true }, opt || {});
    return candidates(items, anchor, used, o);
  }

  const API = { STRUCT, BLIND, ANCHORS, BLIND_MIN, buildPool, summarize, costRows, candidatesFor, RECENT };
  root.SELECTION_POOL = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
