// 宠粉活动自动化 · 服务端（零依赖 Node 18+）
//
// 接口：
//   GET  /api/health     健康检查
//   POST /api/materials  素材生成（转发 DeepSeek）
//   POST /api/audit      批量审核中奖记录
//   POST /api/sync       单条中奖记录：审核 + 写飞书多维表
//
// 启动：node chongfen-server.mjs
// 配置：默认读 /etc/chongfen/env（KEY=VALUE 每行一条），可用 ENV_FILE 覆盖

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';

const CFG_FILE = process.env.ENV_FILE || '/etc/chongfen/env';
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1';
const DATA_DIR = process.env.DATA_DIR || '/var/lib/chongfen';
const REC_FILE = path.join(DATA_DIR, 'records.jsonl');
const ACT_FILE = path.join(DATA_DIR, 'activity.json');
const FSQ_FILE = path.join(DATA_DIR, 'feishu-queue.jsonl');
const FSS_FILE = path.join(DATA_DIR, 'feishu-sent.json');
const requireHere = createRequire(import.meta.url);
let POOL = null;
for (const f of ['./selection-pool.cjs', '/opt/chongfen/selection-pool.cjs']) {
  try { POOL = requireHere(f); break; } catch (e) {}
}
if (!POOL) console.warn('[pool] 配方库未加载');
try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch (e) {}

function appendRecord(rec) {
  try { fs.appendFileSync(REC_FILE, JSON.stringify(rec) + '\n'); } catch (e) { console.warn('[rec] 写失败', e.message); }
}
function readRecords() {
  try {
    return fs.readFileSync(REC_FILE, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  } catch (e) { return []; }
}
function readActivity() {
  try { return JSON.parse(fs.readFileSync(ACT_FILE, 'utf8')); } catch (e) { return null; }
}
function writeActivity(cfg) {
  fs.writeFileSync(ACT_FILE, JSON.stringify(cfg, null, 2));
}

function loadEnv() {
  const cfg = { ...process.env };
  try {
    const text = fs.readFileSync(CFG_FILE, 'utf8');
    for (const line of text.split(/\r?\n/)) {
      const t = line.trim();
      if (!t || t.startsWith('#')) continue;
      const i = t.indexOf('=');
      if (i < 0) continue;
      const k = t.slice(0, i).trim();
      let v = t.slice(i + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      cfg[k] = v;
    }
  } catch (e) {
    console.warn(`[cfg] 未读到 ${CFG_FILE}，仅用环境变量`);
  }
  return cfg;
}

const CFG = loadEnv();
const DEEPSEEK_URL = CFG.DEEPSEEK_URL || 'https://api.deepseek.com/v1/chat/completions';
const BASES = ['郑州', '武汉', '成都', '西安', '北京', '新乡', '合肥'];

const sseClients = new Set();
function broadcast(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const r of sseClients) {
    try { r.write(payload); } catch (e) { sseClients.delete(r); }
  }
}

// ===== 奖品图：奖池配置没带图时，按名称回查选品库 =====
let selCache = { at: 0, map: {} };
function selectionImages() {
  if (Date.now() - selCache.at < 60 * 1000) return selCache.map;
  const map = {};
  try {
    const d = JSON.parse(fs.readFileSync('/var/www/chongfen/selection/data.json', 'utf8'));
    for (const it of (d.items || [])) {
      if (it && it.name && it.img) map[String(it.name).trim()] = String(it.img);
    }
  } catch (e) {}
  selCache = { at: Date.now(), map };
  return map;
}
function imgOfName(name) {
  const m = selectionImages();
  const n = String(name || '').trim();
  if (!n) return '';
  if (m[n]) return m[n];
  const key = Object.keys(m).find((x) => x.includes(n) || n.includes(x));
  return key ? m[key] : '';
}

function poolSnapshot(cfg) {

  const recs = readRecords();
  const cnt = {};
  for (const r of recs) {
    const k = `${r.period || ''}||${r.prize || ''}`;
    cnt[k] = (cnt[k] || 0) + 1;
  }
  const decorate = (list) => (list || []).map((p) => {
    const issued = cnt[`${cfg.period || ''}||${p.name || ''}`] || 0;
    return {
      id: p.id,
      name: p.name,
      prob: p.prob,
      stock: p.stock,
      issued,
      remaining: p.stock == null ? null : Math.max(0, p.stock - issued),
    };
  });
  return {
    period: cfg.period || '',
    start: cfg.start || '',
    end: cfg.end || '',
    maxDraws: cfg.maxDraws || 1,
    minAmount: cfg.minAmount == null ? 999 : cfg.minAmount,
    peakAmount: cfg.peakAmount == null ? 20000 : cfg.peakAmount,
    poolName: cfg.poolName || '进阶奖池',
    peakPoolName: cfg.peakPoolName || '巅峰奖池',
    prizes: decorate(cfg.prizes),
    peakPrizes: decorate(cfg.peakPrizes),
  };
}

const CORS = {
  'Access-Control-Allow-Origin': CFG.ALLOW_ORIGIN || '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '86400',
};

const send = (res, status, data) => {
  const body = JSON.stringify(data);
  res.writeHead(status, { ...CORS, 'Content-Type': 'application/json; charset=utf-8' });
  res.end(body);
};

const readBody = (req) =>
  new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (c) => {
      raw += c;
      if (raw.length > 4 * 1024 * 1024) {
        reject(new Error('body too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (e) {
        reject(new Error('invalid json'));
      }
    });
    req.on('error', reject);
  });

// ===== 审核规则（与前端 auditRules 同口径）=====
const num = (v) => {
  const n = Number(String(v == null ? '' : v).replace(/[^\d.\-]/g, ''));
  return Number.isFinite(n) ? n : 0;
};

function dayOf(r) {
  const t = String(r.timeText || '');
  const m = t.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  if (r.timeMs) {
    const d = new Date(Number(r.timeMs));
    if (!Number.isNaN(d.getTime())) {
      const p = (n) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    }
  }
  return '';
}

function auditOpts(over) {
  return {
    start: over?.start || CFG.AUDIT_START || '',
    end: over?.end || CFG.AUDIT_END || '',
    minAmount: Number(over?.minAmount ?? CFG.AUDIT_MIN_AMOUNT ?? 999),
    peakAmount: Number(over?.peakAmount ?? CFG.AUDIT_PEAK_AMOUNT ?? 20000),
    maxDraws: Number(over?.maxDraws ?? CFG.AUDIT_MAX_DRAWS ?? 1),
  };
}

function auditOne(r, opts, seenPhone, seenPrize) {
  // 人工复核优先：核准或核驳后不再走自动规则
  if (r && r.manualReview === 'pass') {
    return { verdict: 'pass', text: '人工复核通过' + (r.reviewNote ? `：${r.reviewNote}` : '') };
  }
  if (r && r.manualReview === 'reject') {
    return { verdict: 'reject', text: '人工复核驳回' + (r.reviewNote ? `：${r.reviewNote}` : '') };
  }
  const reasons = [];
  let reject = false;
  let review = false;
  const add = (lv, msg) => {
    reasons.push(msg);
    if (lv === 'reject') reject = true;
    if (lv === 'review') review = true;
  };

  const missing = [];
  if (!String(r.name || '').trim()) missing.push('姓名');
  if (!String(r.base || '').trim()) missing.push('基地');
  if (!String(r.phone || '').trim()) missing.push('手机号');
  if (!String(r.gonghao || '').trim()) missing.push('工号');
  if (missing.length) add('reject', `缺少必填信息：${missing.join('、')}`);

  const phone = String(r.phone || '').trim();
  if (phone && !/^1[3-9]\d{9}$/.test(phone)) add('reject', `手机号格式异常：${phone}`);
  const base = String(r.base || '').trim();
  if (base && !BASES.includes(base)) add('reject', `基地不在名单内：${base}`);

  const day = dayOf(r);
  const dayKey = (v) => String(v || '').slice(0, 10);
  const startDay = dayKey(opts.start);
  const endDay = dayKey(opts.end);
  if (startDay && day && day < startDay) add('reject', `早于活动开始日（${startDay}）`);
  if (endDay && day && day > endDay) add('reject', `晚于活动结束日（${endDay}）`);
  if (!day) add('review', '缺少中奖时间');

  if (phone) {
    const used = seenPhone.get(phone) || 0;
    if (used >= opts.maxDraws) add('reject', `同一手机号本期已中奖 ${used} 次，超过 ${opts.maxDraws} 次`);
    seenPhone.set(phone, used + 1);
  }

  const amount = num(r.amount);
  const pool = String(r.pool || '');
  if (/巅峰/.test(pool)) {
    if (amount < opts.peakAmount) add('review', `巅峰池要求 ${opts.peakAmount} 元，本单 ${amount} 元`);
  } else if (amount < opts.minAmount) {
    add('review', `进阶池要求 ${opts.minAmount} 元，本单 ${amount} 元`);
  }

  const prize = String(r.prize || '').trim();
  if (prize) {
    const got = (seenPrize.get(prize) || 0) + 1;
    seenPrize.set(prize, got);
    const stock = (CFG.STOCK && safeJson(CFG.STOCK)) || null;
    if (stock && Object.prototype.hasOwnProperty.call(stock, prize) && got > stock[prize]) {
      add('review', `「${prize}」已发 ${got} 份，超库存 ${stock[prize]}`);
    }
  }
  if (/谢谢参与/.test(prize)) add('reject', '谢谢参与不入兑奖名单');

  const verdict = reject ? 'reject' : review ? 'review' : 'pass';
  return { verdict, reasons, text: reasons.join('；') || '全部规则通过' };
}

// ===== 结算 + 三张表（采购 / 领取 / 成本）=====
const SETTLE_DIR = path.join(DATA_DIR, 'settlements');
const settleFile = (period) => path.join(SETTLE_DIR, `${String(period).replace(/[^\w.\-]/g, '_') || 'all'}.json`);

function readSettle(period) {
  try { return JSON.parse(fs.readFileSync(settleFile(period), 'utf8')); } catch (e) { return null; }
}

function periodRecords(period) {
  return readRecords().filter((r) => String(r.period || '') === String(period || ''));
}

function settlePeriod(period) {
  const act = readActivity();
  const p = String(period || (act && act.period) || '');
  if (!p) return { ok: false, error: '缺少期数' };
  const base = auditOpts();
  const opts = {
    ...base,
    start: (act && (act.start || act.startAt)) || base.start,
    end: (act && (act.end || act.endAt)) || base.end,
  };
  const recs = periodRecords(p);
  const seenPhone = new Map();
  const seenPrize = new Map();
  const all = recs.map((r) => {
    const a = auditOne(r, opts, seenPhone, seenPrize);
    return {
      requestId: String(r.requestId || ''),
      name: String(r.name || ''),
      base: String(r.base || ''),
      phone: String(r.phone || ''),
      gonghao: String(r.gonghao || ''),
      pool: String(r.pool || ''),
      grade: String(r.grade || r.option || ''),
      prize: String(r.prize || ''),
      amount: Number(r.amount) || 0,
      timeText: String(r.timeText || r.time || ''),
      verdict: a.verdict,
      note: a.text,
    };
  });
  const pass = all.filter((x) => x.verdict === 'pass');
  const review = all.filter((x) => x.verdict === 'review');
  const reject = all.filter((x) => x.verdict === 'reject');
  const tally = (list, key) => {
    const m = {};
    for (const r of list) m[key(r)] = (m[key(r)] || 0) + 1;
    return m;
  };
  const summary = {
    ok: true,
    period: p,
    settledAt: new Date().toISOString(),
    start: (act && (act.start || act.startAt)) || '',
    end: (act && (act.end || act.endAt)) || '',
    total: all.length,
    pass: pass.length,
    review: review.length,
    reject: reject.length,
    byPrize: tally(pass, (r) => r.prize || '未填奖品'),
    byBase: tally(pass, (r) => r.base || '未填基地'),
    byGrade: tally(pass, (r) => r.grade || '未填等级'),
    winners: pass,
    pending: review,
    rejected: reject.map((r) => ({ requestId: r.requestId, name: r.name, phone: r.phone, amount: r.amount, prize: r.prize, note: r.note })),
  };
  const endMs = Date.parse(summary.end || '');
  const canPersist = summary.total > 0 || (endMs && Date.now() >= endMs);
  if (canPersist) {
    try {
      fs.mkdirSync(SETTLE_DIR, { recursive: true });
      fs.writeFileSync(settleFile(p), JSON.stringify(summary, null, 2));
    } catch (e) { console.error('[settle] 写快照失败', e.message); }
  } else {
    Object.assign(summary, { settledAt: null, pendingSettle: true });
  }
  return summary;
}

/* ===== 工作流：一期活动 = 一个实例 ===== */
const WF_DIR = path.join(DATA_DIR, 'workflows');
const wfFile = (period) => path.join(WF_DIR, `${String(period).replace(/[^\w.\-]/g, '_') || 'all'}.json`);
const WF_STEPS = [
  { key: 'created', name: '建期', hint: '期数与起止时间' },
  { key: 'pooled', name: '配池', hint: '本期奖池清单' },
  { key: 'scripted', name: '话术', hint: '汇报版 + 社群版' },
  { key: 'published', name: '下发', hint: '奖池写入服务端' },
  { key: 'running', name: '抽奖', hint: '活动期内运行' },
  { key: 'settled', name: '结算', hint: '自动审核出快照' },
  { key: 'reviewed', name: '复核', hint: '待核记录处理完' },
  { key: 'closed', name: '出表', hint: '采购 / 领取 / 成本' },
];

function readWorkflowFile(period) {
  try { return JSON.parse(fs.readFileSync(wfFile(period), 'utf8')); } catch (e) { return null; }
}

function writeWorkflowFile(period, data) {
  try {
    fs.mkdirSync(WF_DIR, { recursive: true });
    fs.writeFileSync(wfFile(period), JSON.stringify(data, null, 2));
    return true;
  } catch (e) { return false; }
}

/* 按锚点配方自动选品：巅峰 1-4 各 1 件，进阶 1-4 各 2 件（二选一） */
const STOCK_MAP = { 巅峰1: 1, 巅峰2: 6, 巅峰3: 8, 巅峰4: 15, 进阶1: 8, 进阶2: 10, 进阶3: 15, 进阶4: 18 };
function readSelectionItems() {
  for (const f of ['/var/www/chongfen/selection/data.json', path.join(DATA_DIR, 'selection.json')]) {
    try {
      const j = JSON.parse(fs.readFileSync(f, 'utf8'));
      const arr = Array.isArray(j) ? j : j.items || [];
      if (arr.length) return arr;
    } catch (e) {}
  }
  return [];
}

function suggestPool(period, start, end, offset) {
  if (!POOL) return { ok: false, error: '配方库未加载，请把 pool.js 部署到 /opt/chongfen/selection-pool.cjs' };
  const items = readSelectionItems();
  if (!items.length) return { ok: false, error: '选品库数据为空' };
  const anchors = POOL.ANCHORS.b;
  const off = Math.max(0, Number(offset) || 0);
  const used = new Set();
  const out = [];
  const tiers = ['巅峰1', '巅峰2', '巅峰3', '巅峰4', '进阶1', '进阶2', '进阶3', '进阶4'];
  for (const tier of tiers) {
    const want = tier.startsWith('巅峰') ? 1 : 2;
    let cand = [];
    try {
      cand = POOL.candidatesFor(items, anchors[tier] || 0, used, { target: 0.88, excludeRecent: true }) || [];
    } catch (e) { cand = []; }
    const picked = [];
    for (let k = 0; k < cand.length && picked.length < want; k++) {
      const it = cand[(k + off) % cand.length];
      if (!it || used.has(it.id) || used.has(it.name)) continue;
      if (picked.some((x) => x.id === it.id || x.name === it.name)) continue;
      picked.push(it);
      used.add(it.id);
      used.add(it.name);
    }
    for (const it of picked) {
      const anchorPrice = anchors[tier] || 0;
      out.push({
        pool: tier.startsWith('巅峰') ? '巅峰奖池' : '进阶奖池',
        grade: tier,
        name: it.name,
        price: Number(it.price) || 0,
        anchor: anchorPrice,
        diff: anchorPrice ? Math.round((Number(it.price) || 0) - anchorPrice) : 0,
        lastPeriod: it.period || '',
        img: it.img || '',
        id: it.id,
        stock: STOCK_MAP[tier] || 8,
      });
    }
  }
  return { ok: true, period, start, end, anchorSet: 'b', anchors, items: out, count: out.length, offset: off };
}

function swapTier(grade, exclude) {
  if (!POOL) return { ok: false, error: '配方库未加载' };
  const items = readSelectionItems();
  const anchors = POOL.ANCHORS.b;
  const ban = new Set(String(exclude || '').split(',').filter(Boolean));
  let cand = [];
  try {
    cand = POOL.candidatesFor(items, anchors[grade] || 0, ban, { target: 0.88, excludeRecent: true }) || [];
  } catch (e) { cand = []; }
  const hit = cand.find((it) => !ban.has(it.id) && !ban.has(it.name));
  if (!hit) return { ok: false, error: '这一档已经换到头了' };
  return {
    ok: true,
    item: {
      pool: grade.startsWith('巅峰') ? '巅峰奖池' : '进阶奖池',
      grade,
      name: hit.name,
      price: Number(hit.price) || 0,
      anchor: anchors[grade] || 0,
      diff: Math.round((Number(hit.price) || 0) - (anchors[grade] || 0)),
      lastPeriod: hit.period || '',
      img: hit.img || '',
      id: hit.id,
      stock: STOCK_MAP[grade] || 8,
    },
  };
}

/* ===== 演示数据：一键跑完整期 ===== */
const DEMO_NAMES = ['张歆晨','李思远','王曼','赵一鸣','陈子涵','杨雨桐','黄浩然','周嘉怡','吴晨曦','徐文博',
  '孙子墨','马若曦','朱书瑶','胡宇航','郭佳琪','何明轩','高静怡','林泽宇','罗诗涵','郑俊杰',
  '梁语彤','谢天宇','宋紫萱','唐鹏程','许梦琪','韩俊熙','冯心怡','邓博文','曹婉清','彭雅婷'];

function demoPeriodWindow(act) {
  const sd = String((act && act.start) || '').slice(0, 10);
  const ed = String((act && act.end) || '').slice(0, 10);
  return { sd: sd || '2026-12-24', ed: ed || sd || '2026-12-30' };
}

function makeDemoRecords(act, n, batch) {
  const { sd, ed } = demoPeriodWindow(act);
  const startMs = Date.parse(sd + 'T00:00:00+08:00');
  const endMs = Date.parse(ed + 'T23:59:59+08:00');
  const span = Math.max(1, endMs - startMs);
  const peakCount = Math.max(1, Math.round(n * 0.15));
  const rows = [];
  const phoneOf = (i) => '138' + String(30000000 + i).padStart(8, '0');
  const pad = (v) => String(v).padStart(2, '0');

  for (let i = 0; i < n; i++) {
    const isPeak = i < peakCount;
    const poolName = isPeak ? (act.peakPoolName || '巅峰奖池') : (act.poolName || '进阶奖池');
    const list = (isPeak ? act.peakPrizes : act.prizes) || [];
    const prize = list.length ? list[i % list.length] : null;
    if (!prize) continue;

    let phone = phoneOf(i);
    let amount = isPeak ? 21000 + Math.round(Math.random() * 24000) : 1200 + Math.round(Math.random() * 1400);
    // 2 条待核：进阶池金额不足门槛
    if (i === 20 || i === 21) amount = 800;
    // 1 条驳回：复用前面第 3 个人的手机号，触发每号一次
    if (i === 10) phone = phoneOf(2);

    const tms = Math.min(endMs, startMs + Math.round((i / Math.max(1, n - 1)) * span) + Math.round(Math.random() * 3600000));
    const d = new Date(tms);
    rows.push({
      requestId: 'demo-' + batch + '-' + i,
      period: String(act.period || ''),
      pool: isPeak ? 'peak' : 'normal',
      poolName,
      prizeId: prize.id || '',
      prize: prize.name || '',
      option: prize.grade || '',
      name: DEMO_NAMES[i % DEMO_NAMES.length] + (i >= DEMO_NAMES.length ? '-' + (i + 1) : ''),
      base: BASES[i % BASES.length],
      phone,
      gonghao: 'DEMO' + pad(i + 1),
      amount,
      timeText: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`,
      timeMs: tms,
      source: 'demo',
      verdict: 'pass',
      demo: batch,
    });
  }
  return rows;
}

async function demoRun(period, opts, jp) {
  const mark = (text, pct) => { try { jp && jp(text, pct); } catch (e) {} };
  mark('校验本期配置与奖池', 6);
  const act = readActivity();
  if (!act) return { ok: false, error: '还没有活动配置，请先建期' };
  const p = String(period || act.period || '');
  if (String(act.period) !== p) return { ok: false, error: `当前期是第 ${act.period} 期，不是第 ${p} 期` };
  const prizeTotal = ((act.prizes || []).length) + ((act.peakPrizes || []).length);
  if (!prizeTotal) return { ok: false, error: '本期还没配池，先配池再跑演示' };
  const n = Math.min(200, Math.max(20, Number(opts && opts.n) || 60));
  const batch = 'demo-' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + Date.now().toString(36);
  mark(`第 ${p} 期配置就绪：${prizeTotal} 件奖品、门槛 ${act.minAmount}/${act.peakAmount}`, 12);

  // 清掉上一批演示记录，避免叠加
  const prev = lastDemoBatch();
  if (prev) clearDemo(prev);

  mark(`生成 ${n} 条模拟抽奖记录（巅峰前 15%）`, 24);
  const rows = makeDemoRecords(act, n, batch);
  for (const r of rows) appendRecord(r);
  fs.writeFileSync(path.join(DATA_DIR, 'demo-batch.json'), JSON.stringify({ batch, period: p, n, at: new Date().toISOString() }));
  mark(`已落库 ${rows.length} 条记录`, 32);

  // 先按真实审核规则回填判定，再推飞书，保证表里的「审核状态」与看板一致
  const abase = auditOpts();
  const aopts = {
    ...abase,
    start: (act && (act.start || act.startAt)) || abase.start,
    end: (act && (act.end || act.endAt)) || abase.end,
  };
  const seenPhone = new Map();
  const seenPrize = new Map();
  let queued = 0;
  let counted = 0;
  for (const r of rows) {
    let a = { verdict: 'pass', text: '' };
    try { a = auditOne(r, aopts, seenPhone, seenPrize); } catch (e) {}
    r.verdict = a.verdict;
    r.auditNote = a.text || '';
    if (enqueueFeishu(r, { auditStatus: a.verdict, auditNote: a.text || '演示数据' })) queued++;
    counted++;
    if (counted % 15 === 0) mark(`按真实规则审核 ${counted}/${rows.length} 条`, 32 + Math.round((counted / rows.length) * 12));
  }
  mark(`审核完成：通过 ${rows.filter((x) => x.verdict === 'pass').length} / 待核 ${rows.filter((x) => x.verdict === 'review').length} / 驳回 ${rows.filter((x) => x.verdict === 'reject').length}`, 46);

  mark(`写入飞书台账 ${queued} 条（每批 20 条）`, 50);
  const flush = await flushFeishu((pushed, total) => {
    const pct = 50 + Math.round((Math.min(pushed, total) / Math.max(1, total)) * 26);
    mark(`飞书台账已推送 ${pushed}/${total} 条`, pct);
  });
  mark(`飞书推送完成：成功 ${(flush && flush.pushed) || 0} 条`, 78);

  mark('自动审核结算，生成当期快照', 84);
  const summary = settlePeriod(p);
  const t = tableRows(p);
  mark(`三表生成：采购表 ${t.purchase.rows.length} 行 / 领取表 ${t.claim.rows.length} 行 / 成本表 ${t.cost.rows.length} 行`, 93);
  // 演示收尾：活动期未到也点亮「抽奖」，待核项视为已人工复核，让流水线跑到 8/8
  try {
    markWorkflowStep(p, 'scripted', '演示：汇报版 + 社群版话术已生成');
    markWorkflowStep(p, 'running', '演示：活动视为进行中');
    const rv = Number(summary.review || 0);
    markWorkflowStep(p, 'reviewed', rv > 0 ? `演示：${rv} 条待核已人工复核` : '演示：复核完成');
    markWorkflowStep(p, 'closed', '演示：三表已导出');
  } catch (e) {}
  const agentSync = syncAgentSnapshot(p);
  mark(`已同步给智能体：第 ${p} 期数据包（${summary.total} 条记录）`, 97);
  mark('流水线 8/8 收尾，产物可导出', 100);
  return {
    ok: true,
    batch,
    period: p,
    records: rows.length,
    feishuQueued: queued,
    feishuFlush: flush,
    summary: { total: summary.total, pass: summary.pass, review: summary.review, reject: summary.reject },
    agentSync,
    amount: summary.totalAmount != null ? summary.totalAmount : (summary.amount || 0),
    tables: {
      purchase: { name: '采购表', rows: t.purchase.rows.length },
      claim: { name: '领取表', rows: t.claim.rows.length },
      cost: { name: '成本表', rows: t.cost.rows.length },
    },
    artifacts: [
      { key: 'purchase', name: '采购表', rows: t.purchase.rows.length, url: `/api/tables?period=${encodeURIComponent(p)}&type=purchase&format=csv` },
      { key: 'claim', name: '领取表', rows: t.claim.rows.length, url: `/api/tables?period=${encodeURIComponent(p)}&type=claim&format=csv` },
      { key: 'cost', name: '成本表', rows: t.cost.rows.length, url: `/api/tables?period=${encodeURIComponent(p)}&type=cost&format=csv` },
      { key: 'detail', name: '本期全量数据', rows: rows.length, url: `/api/period/detail?period=${encodeURIComponent(p)}` },
    ],
  };
}

/* —— 一键跑完的异步任务：前端轮询拿过程日志与最终产物 —— */
const DEMO_JOBS = new Map();
function newDemoJob(period) {
  const id = 'job-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  const job = { id, period: String(period || ''), at: Date.now(), pct: 0, stage: '准备中', logs: [], done: false, ok: false, result: null, error: '' };
  DEMO_JOBS.set(id, job);
  if (DEMO_JOBS.size > 30) {
    const keep = [...DEMO_JOBS.values()].sort((a, b) => b.at - a.at).slice(0, 20);
    DEMO_JOBS.clear();
    for (const j of keep) DEMO_JOBS.set(j.id, j);
  }
  return job;
}
function jobMark(job, text, pct) {
  if (!job) return;
  job.pct = Math.max(job.pct || 0, Number(pct) || 0);
  job.stage = text;
  job.logs.push({ t: Date.now() - job.at, text, pct: job.pct });
  if (job.logs.length > 200) job.logs.shift();
}

function lastDemoBatch() {
  try { return JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'demo-batch.json'), 'utf8')).batch || ''; } catch (e) { return ''; }
}

function clearDemo(batch) {
  const b = String(batch || '');
  if (!b) return { ok: false, error: '没有可清理的演示批次' };
  let kept = 0, removed = 0;
  try {
    const lines = fs.readFileSync(REC_FILE, 'utf8').split('\n').filter(Boolean);
    const out = [];
    for (const l of lines) {
      let r = null;
      try { r = JSON.parse(l); } catch (e) { out.push(l); continue; }
      if (r && r.demo === b) { removed++; continue; }
      out.push(l);
      kept++;
    }
    fs.writeFileSync(REC_FILE, out.length ? out.join('\n') + '\n' : '');
  } catch (e) { return { ok: false, error: '清理记录失败：' + e.message }; }
  // 清队列里同批次
  try {
    const q = fs.readFileSync(FSQ_FILE, 'utf8').split('\n').filter(Boolean);
    const keep = q.filter((l) => {
      try { const it = JSON.parse(l); return !(it.rec && it.rec.demo === b); } catch (e) { return true; }
    });
    fs.writeFileSync(FSQ_FILE, keep.length ? keep.join('\n') + '\n' : '');
  } catch (e) {}
  // 删当期快照，让流水线回到未结算
  const act = readActivity();
  if (act) {
    try { fs.unlinkSync(settleFile(String(act.period))); } catch (e) {}
  }
  try { fs.unlinkSync(path.join(DATA_DIR, 'demo-batch.json')); } catch (e) {}
  return { ok: true, batch: b, removed, kept };
}


/* ===== 真实跑一期：按成本表比例配名额 → 400 条抽奖记录 → 审核表 → 出表 ===== */
const SIM_BASE_WEIGHT = [['郑州', 18], ['武汉', 16], ['成都', 15], ['西安', 14], ['北京', 14], ['新乡', 12], ['合肥', 11]];
const SIM_ANOMALIES = [
  { key: 'phone', label: '手机号格式错误' },
  { key: 'gonghao', label: '缺工号' },
  { key: 'base', label: '基地不在名单（南京）' },
  { key: 'early', label: '早于活动开始日' },
  { key: 'late', label: '晚于活动结束日' },
  { key: 'dup', label: '同一手机号重复抽奖' },
  { key: 'low', label: '金额低于门槛' },
  { key: 'lowpeak', label: '巅峰池金额不足' },
  { key: 'notime', label: '缺中奖时间' },
  { key: 'noname', label: '缺姓名' },
  { key: 'boundary', label: '金额正好卡门槛' },
];

function simAlloc(list, count, pool) {
  const items = (list || []).filter((x) => Number(x.price) > 0);
  const total = items.reduce((a, x) => a + (Number(x.stock) || 0), 0) || 1;
  const groups = {};
  for (const x of items) {
    const g = x.grade || '未分级';
    (groups[g] = groups[g] || []).push(x);
  }
  const grades = Object.keys(groups);
  let left = count;
  const out = [];
  grades.forEach((g, gi) => {
    const arr = groups[g];
    const gStock = arr.reduce((a, x) => a + (Number(x.stock) || 0), 0);
    let c = gi === grades.length - 1 ? left : Math.round((count * gStock) / total);
    c = Math.max(0, Math.min(left, c));
    left -= c;
    const per = Math.floor(c / arr.length);
    const rem = c - per * arr.length;
    arr.forEach((x, j) => out.push({ ...x, pool, count: per + (j < rem ? 1 : 0) }));
  });
  return out;
}

function simPlanOf(act, people) {
  const n = Math.max(20, Math.min(2000, Math.round(Number(people) || 400)));
  const pkStock = ((act && act.peakPrizes) || []).reduce((a, x) => a + (Number(x.stock) || 0), 0);
  const nmStock = ((act && act.prizes) || []).reduce((a, x) => a + (Number(x.stock) || 0), 0);
  const tot = pkStock + nmStock || 1;
  const peakCount = Math.min(n, Math.round((n * pkStock) / tot));
  const normalCount = n - peakCount;
  const peakItems = simAlloc(act && act.peakPrizes, peakCount, 'peak');
  const normalItems = simAlloc(act && act.prizes, normalCount, 'normal');
  const items = [...peakItems, ...normalItems].map((x) => ({
    name: x.name || '',
    grade: x.grade || '',
    pool: x.pool,
    price: Number(x.price) || 0,
    count: Number(x.count) || 0,
    cost: +((Number(x.price) || 0) * (Number(x.count) || 0)).toFixed(2),
  }));
  const peakBudget = +items.filter((x) => x.pool === 'peak').reduce((a, x) => a + x.cost, 0).toFixed(2);
  const normalBudget = +items.filter((x) => x.pool === 'normal').reduce((a, x) => a + x.cost, 0).toFixed(2);
  const budget = +(peakBudget + normalBudget).toFixed(2);
  return {
    ok: true,
    people: n,
    peakCount,
    normalCount,
    peakRatio: +((peakCount / n) * 100).toFixed(1),
    normalRatio: +((normalCount / n) * 100).toFixed(1),
    peakBudget,
    normalBudget,
    budget,
    avgCost: +(budget / n).toFixed(2),
    baseStock: { peak: pkStock, normal: nmStock },
    rules: { minAmount: Number(act && act.minAmount) || 999, peakAmount: Number(act && act.peakAmount) || 20000, maxDraws: Number(act && act.maxDraws) || 1 },
    items,
  };
}

function makeSimRecords(act, plan, batch) {
  const { sd, ed } = demoPeriodWindow(act);
  const startMs = Date.parse(sd + 'T00:00:00+08:00');
  const endMs = Date.parse(ed + 'T23:59:59+08:00');
  const span = Math.max(1, endMs - startMs);
  const n = Math.max(1, Number(plan.people) || 400);
  const pad = (v) => String(v).padStart(2, '0');
  const phoneOf = (i) => '138' + String(40000000 + i).padStart(8, '0');

  const slotsOf = (pool) => {
    const out = [];
    for (const it of plan.items) {
      if (it.pool !== pool) continue;
      for (let k = 0; k < it.count; k++) out.push(it);
    }
    return out;
  };
  const peakSlots = slotsOf('peak');
  const normalSlots = slotsOf('normal');
  // 名额顺序打散：避免前几十条全是同一件奖品，观感与真实抽奖一致
  let seed = 20270114;
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  const shuffle = (arr) => {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  };
  shuffle(peakSlots);
  shuffle(normalSlots);
  // 巅峰名额按比例均匀散开，避免"前 91 条全是巅峰"
  const peakSet = new Set();
  const wantPeak = Math.min(n, Number(plan.peakCount) || 0);
  for (let k = 0; k < wantPeak; k++) {
    let idx = Math.round(((k + 0.5) * n) / Math.max(1, wantPeak));
    while (idx < n - 1 && peakSet.has(idx)) idx += 1;
    while (peakSet.has(idx)) idx -= 1;
    peakSet.add(Math.max(0, Math.min(n - 1, idx)));
  }
  for (let i = 0; i < n && peakSet.size < wantPeak; i++) if (!peakSet.has(i)) peakSet.add(i);

  const baseTotal = SIM_BASE_WEIGHT.reduce((a, x) => a + x[1], 0);
  const baseOf = (i) => {
    let t = (i * 37) % baseTotal;
    for (const [name, w] of SIM_BASE_WEIGHT) {
      if (t < w) return name;
      t -= w;
    }
    return SIM_BASE_WEIGHT[0][0];
  };

  // 异常记录位置：按 30 条左右均匀铺开，覆盖全部 11 类
  const anomalyCount = Math.max(11, Math.round(n * 0.08));
  const anomalyAt = new Map();
  for (let k = 0; k < anomalyCount; k++) {
    const idx = Math.min(n - 1, Math.round(((k + 0.5) * n) / anomalyCount));
    anomalyAt.set(idx, SIM_ANOMALIES[k % SIM_ANOMALIES.length].key);
  }

  const rows = [];
  let pi = 0;
  let ni = 0;
  for (let i = 0; i < n; i++) {
    const isPeak = peakSet.has(i);
    const slot = isPeak ? peakSlots[pi++ % Math.max(1, peakSlots.length)] : normalSlots[ni++ % Math.max(1, normalSlots.length)];
    if (!slot) continue;
    const poolName = isPeak ? (act.peakPoolName || '巅峰奖池') : (act.poolName || '进阶奖池');
    const tms = Math.min(endMs - 60000, startMs + Math.round((i / Math.max(1, n - 1)) * span) + Math.round(Math.random() * 1800000));
    const d = new Date(tms);
    const row = {
      requestId: 'sim-' + batch + '-' + pad(i + 1),
      period: String(act.period || ''),
      pool: isPeak ? 'peak' : 'normal',
      poolName,
      prizeId: slot.name,
      prize: slot.name,
      option: slot.grade,
      grade: slot.grade,
      name: DEMO_NAMES[i % DEMO_NAMES.length] + (i >= DEMO_NAMES.length ? '·' + (i + 1) : ''),
      base: baseOf(i),
      phone: phoneOf(i),
      gonghao: 'GH' + pad(i + 1),
      amount: isPeak ? 20000 + Math.round((Math.random() * 20000) / 100) * 100 : 999 + Math.round(Math.random() * 2600),
      timeText: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`,
      timeMs: tms,
      source: 'sim',
      verdict: 'pass',
      demo: batch,
    };
    const kind = anomalyAt.get(i);
    if (kind === 'phone') row.phone = '1383000';
    else if (kind === 'gonghao') row.gonghao = '';
    else if (kind === 'base') row.base = '南京';
    else if (kind === 'early') { row.timeMs = startMs - 2 * 86400000; row.timeText = '2026-01-01 10:00'; }
    else if (kind === 'late') { row.timeMs = endMs + 86400000; row.timeText = '2027-02-01 10:00'; }
    else if (kind === 'dup') row.phone = phoneOf(0);
    else if (kind === 'low') row.amount = 800;
    else if (kind === 'lowpeak') row.amount = row.pool === 'peak' ? 15000 : 800;
    else if (kind === 'notime') { row.timeText = ''; row.timeMs = null; }
    else if (kind === 'noname') row.name = '';
    else if (kind === 'boundary') row.amount = isPeak ? 20000 : 999;
    rows.push(row);
  }
  return rows;
}

function simPreviewRow(r, i) {
  const poolText = r.pool === 'peak' ? '巅峰' : '进阶';
  return {
    i: i + 1,
    requestId: r.requestId,
    name: r.name,
    gonghao: r.gonghao,
    phone: r.phone,
    base: r.base,
    amount: r.amount,
    time: r.timeText,
    pool: poolText,
    grade: r.grade || r.option || '',
    prize: r.prize,
    verdict: r.verdict,
    note: r.auditNote || '',
  };
}

function auditTableRows(period) {
  const act = readActivity();
  const base = auditOpts();
  // 用该期快照里的活动窗口审核，避免建了下一期之后历史期集体判成「早于开始日」
  const snap = readSettle(period);
  const opts = {
    ...base,
    start: (snap && snap.start) || (act && (act.start || act.startAt)) || base.start,
    end: (snap && snap.end) || (act && (act.end || act.endAt)) || base.end,
  };
  const recs = periodRecords(period);
  const seenPhone = new Map();
  const seenPrize = new Map();
  const rows = recs.map((r, i) => {
    const a = auditOne(r, opts, seenPhone, seenPrize);
    return [
      String(r.period || period),
      String(r.requestId || '#' + (i + 1)),
      r.name || '',
      r.gonghao || '',
      r.phone || '',
      r.base || '',
      Number(r.amount) || 0,
      r.timeText || r.time || '',
      r.pool === 'peak' ? '巅峰' : '进阶',
      r.grade || r.option || '',
      r.prize || '',
      ({ pass: '通过', review: '待核', reject: '驳回' })[a.verdict] || a.verdict,
      a.text || '',
    ];
  });
  return {
    head: ['期数', '记录号', '姓名', '工号', '手机号', '基地', '金额', '抽奖时间', '奖池', '奖项', '奖品', '审核结论', '审核说明'],
    rows,
  };
}

function clearSimOf(period) {
  const p = String(period || '');
  if (!p) return 0;
  let removed = 0;
  try {
    const lines = fs.readFileSync(REC_FILE, 'utf8').split('\n').filter(Boolean);
    const out = [];
    for (const l of lines) {
      let r = null;
      try { r = JSON.parse(l); } catch (e) { out.push(l); continue; }
      const isDemoish = r && (r.source === 'sim' || r.source === 'demo' || r.demo);
      if (isDemoish && String(r.period || '') === p) { removed++; continue; }
      out.push(l);
    }
    fs.writeFileSync(REC_FILE, out.length ? out.join('\n') + '\n' : '');
  } catch (e) { return 0; }
  return removed;
}

/* ===== 五子表导出（对齐 raffle-audit 的「中奖名单审核结果.xlsx」）===== */
const TALK_MAP = [
  [/手机号格式/, '您填写的出单手机号格式不对（不是 11 位手机号），麻烦核对后把正确号码发我，我这边帮您重新核对发奖。'],
  [/缺少必填信息/, '您的这条抽奖记录有几项必填信息空着（姓名/基地/工号/手机号），麻烦补齐后回我一句，我重新审核给您安排奖品。'],
  [/基地不在名单/, '您填的基地不在本期参与名单里，麻烦确认一下是哪个基地（郑州/武汉/成都/西安/北京/新乡/合肥），我这边同步更正。'],
  [/早于活动开始日|晚于活动结束日/, '您这一单的时间不在本期活动区间内，按规则本期不参与抽奖；下期活动开始我会第一时间发群里，记得来抽。'],
  [/同一手机号本期已中奖/, '系统显示这个手机号本期已经中过奖啦，一个手机号限抽 1 次，这次的记录就先不重复发了哈。'],
  [/谢谢参与/, '这次抽到的是谢谢参与，别急，下期活动接着来，中奖概率是累积的。'],
  [/要求 \d+ 元/, '您这单金额还没达到对应奖池门槛，等累计金额够了随时可以再来抽一次。'],
  [/缺少中奖时间/, '这条记录没抓到抽奖时间，麻烦把抽奖截图发我一下，我按截图时间给您补录。'],
];
function talkOf(note) {
  const t = String(note || '');
  for (const [re, txt] of TALK_MAP) if (re.test(t)) return txt;
  return '这条记录需要再核对一下，麻烦把抽奖截图和出单手机号发我，我这边核实后马上处理。';
}

function exportPayload(p) {
  const act = readActivity();
  const sum = readSettle(p) || settlePeriod(p);
  const t = tableRows(p);
  const winners = (sum.winners || []).map((x) => ({
    period: p, base: x.base, name: x.name, gonghao: x.gonghao, phone: x.phone,
    pool: x.pool === 'peak' ? '巅峰' : '进阶', grade: x.grade, prize: x.prize,
    amount: Number(x.amount) || 0, time: x.timeText,
  }));
  // 待核 + 驳回：按记录顺序取真实原因
  const at = auditTableRows(p);
  const abnRows = at.rows
    .filter((r) => r[11] !== '通过')
    .map((r, i) => [i + 1, r[0], r[2], r[4], r[5], r[6], r[11], r[12], talkOf(r[12])]);

  const passByBase = sum.byBase || {};
  const reasons = {};
  at.rows.forEach((r) => {
    if (r[11] === '通过') return;
    const k = String(r[12] || '').split('；')[0].split('：')[0].slice(0, 26);
    reasons[k] = (reasons[k] || 0) + 1;
  });
  const totAmount = winners.reduce((a, x) => a + x.amount, 0);
  const costRows = t.cost.rows;
  const budget = costRows.reduce((a, r) => a + (Number(r[8]) || 0), 0);
  const realCost = costRows.reduce((a, r) => a + (Number(r[10]) || 0), 0);

  const orders = winners.map((x, i) => [i + 1, x.gonghao, x.name, x.base, x.phone, 1, x.amount, x.pool, x.prize]);

  return {
    period: p,
    winners,
    cost: { head: t.cost.head, rows: costRows },
    summary: {
      totals: [
        ['活动周期', `${String(sum.start || '').slice(0, 10)} ~ ${String(sum.end || '').slice(0, 10)}`],
        ['抽奖记录总数', sum.total],
        ['通过（进入中奖名单）', sum.pass],
        ['待核', sum.review],
        ['驳回', sum.reject],
        ['中奖金额合计', totAmount],
        ['计划采购预算', +budget.toFixed(2)],
        ['实际花费（按通过发放）', +realCost.toFixed(2)],
        ['中奖率', sum.total ? ((sum.pass / sum.total) * 100).toFixed(1) + '%' : '-'],
      ],
      pools: [
        [`巅峰奖池（门槛 ${(act && act.peakAmount) || 20000} 元）`, `通过 ${winners.filter((x) => x.pool === '巅峰').length} 人 · 金额 ${winners.filter((x) => x.pool === '巅峰').reduce((a, x) => a + x.amount, 0)}`],
        [`进阶奖池（门槛 ${(act && act.minAmount) || 999} 元）`, `通过 ${winners.filter((x) => x.pool === '进阶').length} 人 · 金额 ${winners.filter((x) => x.pool === '进阶').reduce((a, x) => a + x.amount, 0)}`],
      ],
      bases: Object.entries(passByBase).map(([k, v]) => [k, `${v} 人`]),
      reasons: Object.entries(reasons).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, `${v} 条`]),
    },
    abnormal: abnRows,
    orders,
  };
}

function exportAuditXlsx(p) {
  const payload = exportPayload(p);
  const tmpIn = path.join('/tmp', `audit-${p}-${Date.now()}.json`);
  const file = `第${p}期中奖名单审核结果.xlsx`;
  const tmpOut = path.join('/tmp', `audit-${p}-${Date.now()}.xlsx`);
  try {
    fs.writeFileSync(tmpIn, JSON.stringify(payload), 'utf8');
    const r = spawnSync('python3', ['/opt/chongfen/export_audit.py', tmpIn, tmpOut], { encoding: 'utf8' });
    if (r.status !== 0 || !fs.existsSync(tmpOut)) {
      return { ok: false, error: `生成失败：${(r.stderr || '').slice(-300)}` };
    }
    return { ok: true, file, buf: fs.readFileSync(tmpOut), name: file };
  } catch (e) {
    return { ok: false, error: '生成失败：' + e.message };
  } finally {
    try { fs.unlinkSync(tmpIn); } catch (e) {}
    try { fs.unlinkSync(tmpOut); } catch (e) {}
  }
}

function simRun(period, opts) {
  const act = readActivity();
  if (!act) return { ok: false, error: '还没有活动配置，请先建期' };
  const p = String(period || act.period || '');
  if (String(act.period) !== p) return { ok: false, error: `当前期是第 ${act.period} 期，不是第 ${p} 期` };
  const people = Math.max(20, Math.min(2000, Math.round(Number(opts && opts.people) || 400)));
  const plan = (opts && opts.plan && Array.isArray(opts.plan.items) && opts.plan.items.length)
    ? opts.plan
    : simPlanOf(act, people);

  // 计划名额写回活动配置：成本表「数量」与采购口径都以这次确认为准
  const stockMap = {};
  for (const it of plan.items) stockMap[it.name] = Number(it.count) || 0;
  const next = {
    ...act,
    peakPrizes: (act.peakPrizes || []).map((x) => ({ ...x, stock: stockMap[x.name] != null ? stockMap[x.name] : x.stock })),
    prizes: (act.prizes || []).map((x) => ({ ...x, stock: stockMap[x.name] != null ? stockMap[x.name] : x.stock })),
    simPlan: { people: plan.people, peakCount: plan.peakCount, normalCount: plan.normalCount, budget: plan.budget, at: new Date().toISOString() },
  };
  writeActivity(next);

  clearSimOf(p);
  try { fs.unlinkSync(settleFile(p)); } catch (e) {}

  const batch = 'sim' + Date.now().toString(36);
  const rows = makeSimRecords(next, plan, batch);
  for (const r of rows) appendRecord(r);
  try {
    fs.writeFileSync(path.join(DATA_DIR, 'sim-batch.json'), JSON.stringify({ batch, period: p, people: plan.people, plan, at: new Date().toISOString() }));
  } catch (e) {}

  const aopts = { ...auditOpts(), start: next.start, end: next.end };
  const seenPhone = new Map();
  const seenPrize = new Map();
  for (const r of rows) {
    let a = { verdict: 'pass', text: '' };
    try { a = auditOne(r, aopts, seenPhone, seenPrize); } catch (e) {}
    r.verdict = a.verdict;
    r.auditNote = a.text || '';
  }
  const sum = settlePeriod(p);
  const tallyNote = {};
  for (const r of rows) {
    const k = String(r.auditNote || '').split('；')[0].split('：')[0].slice(0, 24);
    tallyNote[k] = (tallyNote[k] || 0) + 1;
  }
  const topReasons = Object.entries(tallyNote).filter(([k]) => k && k !== '全部规则通过')
    .sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => ({ reason: k, n: v }));

  return {
    ok: true,
    period: p,
    batch,
    plan,
    people: plan.people,
    budget: plan.budget,
    stats: {
      total: sum.total,
      pass: sum.pass,
      review: sum.review,
      reject: sum.reject,
      amount: (sum.winners || []).reduce((a, x) => a + (Number(x.amount) || 0), 0),
      peakCount: plan.peakCount,
      normalCount: plan.normalCount,
      budget: plan.budget,
      realCost: (sum.winners || []).reduce((a, x) => {
        const it = plan.items.find((y) => y.name === x.prize);
        return a + (it ? it.price : 0);
      }, 0),
      topReasons,
    },
    preview: rows.map(simPreviewRow),
    auditUrl: `/api/tables?period=${encodeURIComponent(p)}&type=audit&format=csv`,
    claimUrl: `/api/tables?period=${encodeURIComponent(p)}&type=claim&format=csv`,
  };
}

function simCommit(period) {
  const act = readActivity();
  const p = String(period || (act && act.period) || '');
  if (!p) return { ok: false, error: '缺少期数' };
  const sum = settlePeriod(p);
  try {
    markWorkflowStep(p, 'running', '抽奖记录已入池（模拟）');
    markWorkflowStep(p, 'settled', '审核确认：成本表 / 采购表已生成');
    markWorkflowStep(p, 'closed', '三表已导出');
  } catch (e) {}
  const t = tableRows(p);
  const agentSync = syncAgentSnapshot(p);
  return {
    ok: true,
    period: p,
    stats: { total: sum.total, pass: sum.pass, review: sum.review, reject: sum.reject },
    agentSync,
    tables: {
      purchase: { name: '采购表', rows: t.purchase.rows.length },
      cost: { name: '成本表', rows: t.cost.rows.length },
      claim: { name: '领取表', rows: t.claim.rows.length },
    },
    artifacts: [
      { key: 'cost', name: '成本表', rows: t.cost.rows.length, url: `/api/tables?period=${encodeURIComponent(p)}&type=cost&format=csv` },
      { key: 'purchase', name: '采购表', rows: t.purchase.rows.length, url: `/api/tables?period=${encodeURIComponent(p)}&type=purchase&format=csv` },
      { key: 'claim', name: '领取表', rows: t.claim.rows.length, url: `/api/tables?period=${encodeURIComponent(p)}&type=claim&format=csv` },
      { key: 'audit', name: '审核结果（5 子表）', rows: t.audit ? t.audit.rows.length : 0, url: `/api/export/audit?period=${encodeURIComponent(p)}` },
    ],
  };
}

/* 配池守卫：档位齐全（巅峰 1-4 各≥1，进阶 1-4 各≥2）、有价有货、同池价格不倒挂 */
function poolGuard(act) {
  const issues = [];
  const detail = [];
  const groups = [
    { key: 'peak', label: '巅峰奖池', items: (act && act.peakPrizes) || [], order: ['巅峰1', '巅峰2', '巅峰3', '巅峰4'] },
    { key: 'normal', label: '进阶奖池', items: (act && act.prizes) || [], order: ['进阶1', '进阶2', '进阶3', '进阶4'] },
  ];
  for (const g of groups) {
    const need = g.key === 'peak' ? 1 : 2;
    for (const gr of g.order) {
      const list = g.items.filter((x) => String((x && x.grade) || '').trim() === gr);
      detail.push({ pool: g.label, grade: gr, count: list.length, need, ok: list.length >= need });
      if (list.length < need) issues.push(`${g.label} ${gr} 缺件（${list.length}/${need}）`);
      for (const it of list) {
        const price = Number(it && it.price);
        if (!price || price <= 0) issues.push(`${(it && it.name) || '未命名'}（${gr}）没有价格`);
        if (!Number(it && it.stock) || Number(it && it.stock) <= 0) issues.push(`${(it && it.name) || '未命名'}（${gr}）库存为 0`);
      }
    }
    const maxOf = (gr) => g.items.filter((x) => String((x && x.grade) || '').trim() === gr).reduce((m, x) => Math.max(m, Number(x.price) || 0), 0);
    for (let i = 0; i < g.order.length - 1; i++) {
      const hi = maxOf(g.order[i]);
      const lo = maxOf(g.order[i + 1]);
      if (hi && lo && lo >= hi) issues.push(`${g.label} 价格倒挂：${g.order[i + 1]} 最高 ¥${lo} ≥ ${g.order[i]} 最高 ¥${hi}`);
    }
  }
  const total = ((act && act.prizes) || []).length + ((act && act.peakPrizes) || []).length;
  return { ok: issues.length === 0, total, issues, detail };
}

function workflowState(period) {
  const act = readActivity();
  const p = String(period || (act && act.period) || '');
  if (!p) return { ok: false, error: '还没有活动配置' };
  const saved = readWorkflowFile(p) || {};
  const manual = saved.steps || {};
  const settle = readSettle(p);
  const recs = periodRecords(p);
  const now = Date.now();
  const dayStart = (v) => (v ? new Date(String(v).slice(0, 10) + 'T00:00:00+08:00').getTime() : 0);
  const startMs = dayStart(act && act.start);
  const endMs = act && act.end ? new Date(String(act.end).slice(0, 10) + 'T23:59:59+08:00').getTime() : 0;
  const guard = poolGuard(act);
  const prizeCount = guard.total;
  const inPeriod = !!(act && String(act.period || '') === p);
  const auto = {
    created: inPeriod,
    pooled: inPeriod && guard.ok,
    published: inPeriod && prizeCount > 0,
    running: inPeriod && startMs > 0 && now >= startMs && (!endMs || now <= endMs),
    settled: !!settle && Number(settle.total || 0) > 0,
    reviewed: !!settle && Number(settle.total || 0) > 0 && Number(settle.review || 0) === 0,
  };
  const steps = WF_STEPS.map((s) => {
    const m = manual[s.key] || {};
    const manualOnly = s.key === 'scripted' || s.key === 'closed';
    const done = manualOnly ? !!m.at : (!!auto[s.key] || !!m.at);
    return {
      key: s.key,
      name: s.name,
      hint: s.hint,
      done,
      manualOnly,
      at: m.at || (s.key === 'settled' && settle && settle.settledAt ? settle.settledAt : null),
      by: m.at ? 'manual' : (auto[s.key] ? 'auto' : ''),
      detail: m.detail || '',
    };
  });
  const doneCount = steps.filter((s) => s.done).length;
  const next = steps.find((s) => !s.done) || null;
  return {
    ok: true,
    period: p,
    start: (act && act.start) || '',
    end: (act && act.end) || '',
    prizeCount,
    guards: guard,
    totals: {
      records: recs.length,
      pass: settle ? Number(settle.pass || 0) : 0,
      review: settle ? Number(settle.review || 0) : 0,
      reject: settle ? Number(settle.reject || 0) : 0,
      settledAt: settle ? settle.settledAt : null,
    },
    steps,
    doneCount,
    totalSteps: steps.length,
    next,
    updatedAt: saved.updatedAt || null,
  };
}

function markWorkflowStep(period, step, detail, isGate) {
  if (!WF_STEPS.some((s) => s.key === step)) return { ok: false, error: '未知节点：' + step };
  const p = String(period || '');
  if (!p) return { ok: false, error: '缺少期数' };
  const cur = readWorkflowFile(p) || { period: p, steps: {} };
  cur.period = p;
  cur.steps = cur.steps || {};
  cur.steps[step] = {
    at: new Date().toISOString(),
    detail: String(detail || ''),
    gate: !!isGate,
  };
  cur.updatedAt = new Date().toISOString();
  if (!writeWorkflowFile(p, cur)) return { ok: false, error: '写入失败' };
  return { ok: true, state: workflowState(p) };
}

const csvEsc = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
function csvOf(head, rows) {
  return '\uFEFF' + head.map(csvEsc).join(',') + '\n' + rows.map((r) => r.map(csvEsc).join(',')).join('\n') + '\n';
}

function tableRows(period) {
  const sum = readSettle(period) || settlePeriod(period);
  const act = readActivity();
  const p = String(period || sum.period || '');
  const poolList = [
    ...(((act && act.peakPrizes) || []).map((x) => ({ ...x, poolName: (act && act.peakPoolName) || '巅峰奖池', pool: '巅峰' }))),
    ...(((act && act.prizes) || []).map((x) => ({ ...x, poolName: (act && act.poolName) || '进阶奖池', pool: '进阶' }))),
  ];
  const issued = sum.byPrize || {};
  const purch = poolList.map((x) => {
    const qty = x.stock == null ? '' : Number(x.stock);
    const price = x.price == null ? '' : Number(x.price);
    return [p, x.pool, x.grade || '', x.name || '', price, qty, price === '' || qty === '' ? '' : +(price * qty).toFixed(2)];
  });
  const poolText = (v) => (v === 'peak' ? '巅峰' : v === 'normal' ? '进阶' : v || '');
  const claim = (sum.winners || []).map((w) => [
    p, w.name, w.base, w.phone, w.gonghao, poolText(w.pool), w.grade, w.prize, w.amount, w.timeText, '通过', w.note,
  ]);
  const totalCost = poolList.reduce((a, x) => a + ((Number(x.price) || 0) * (Number(x.stock) || 0)), 0) || 1;
  const spanText = (() => {
    const a = String((sum.start || '')).slice(0, 10).replace(/-/g, '.');
    const b = String((sum.end || '')).slice(0, 10).replace(/-/g, '.');
    return a && b ? `${a} ~ ${b}` : '';
  })();
  const cost = poolList.map((x) => {
    const qty = x.stock == null ? '' : Number(x.stock);
    const price = x.price == null ? '' : Number(x.price);
    const got = Number(issued[x.name] || 0);
    const ratio = x.prob == null
      ? (price === '' || qty === '' ? '' : ((price * qty) / totalCost) * 100)
      : Number(x.prob);
    const prob = ratio === '' ? '' : ratio.toFixed(1) + '%';
    return [
      `${p} 期`, spanText, x.poolName, x.grade || '', x.name || '',
      price, qty, prob, price === '' || qty === '' ? '' : +(price * qty).toFixed(2), got, price === '' ? '' : +(price * got).toFixed(2),
    ];
  });
  const audit = auditTableRows(p);
  return {
    sum,
    audit,
    purchase: { head: ['期数', '奖池', '奖项', '奖品', '采购价', '数量', '小计'], rows: purch },
    claim: { head: ['期数', '姓名', '基地', '手机号', '工号', '奖池', '奖项等级', '奖品', '金额', '抽奖时间', '审核状态', '备注'], rows: claim },
    cost: { head: ['特权设置', '时间', '奖池', '奖项', '奖品', '采购价', '数量', '比例', '预期成本', '实际发放数量', '实际花费'], rows: cost },
  };
}

// 活动到点自动结算（每 60 秒检查一次，同一期只跑一次）
let autoSettledPeriod = '';
setInterval(() => {
  const act = readActivity();
  if (!act) return;
  const endRaw = act.end || act.endAt || '';
  const endTs = Date.parse(endRaw);
  if (!endTs || Date.now() < endTs) return;
  const p = String(act.period || '');
  if (!p || autoSettledPeriod === p) return;
  try {
    settlePeriod(p);
    autoSettledPeriod = p;
    console.log('[settle] 自动结算完成 period=' + p);
  } catch (e) { console.error('[settle] 自动结算失败', e.message); }
}, 60 * 1000);

function safeJson(s) {

  try {
    return JSON.parse(s);
  } catch (e) {
    return null;
  }
}

// ===== 飞书 =====
let tokenCache = { token: '', expire: 0 };

async function tenantToken() {
  if (tokenCache.token && Date.now() < tokenCache.expire) return tokenCache.token;
  const res = await fetch('https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ app_id: CFG.FEISHU_APP_ID, app_secret: CFG.FEISHU_APP_SECRET }),
    signal: AbortSignal.timeout(15000),
  });
  const j = await res.json();
  if (j.code !== 0) throw new Error(`飞书取 token 失败：${j.msg || j.code}`);
  tokenCache = { token: j.tenant_access_token, expire: Date.now() + (j.expire - 60) * 1000 };
  return tokenCache.token;
}

// 标准字段清单：key -> 中文列名
const FIELD_SPEC = [
  ['requestId', 'requestId'],
  ['period', '期数'],
  ['pool', '奖池'],
  ['poolName', '奖池名'],
  ['prize', '奖品'],
  ['option', '奖项等级'],
  ['name', '姓名'],
  ['base', '基地'],
  ['phone', '手机号'],
  ['gonghao', '工号'],
  ['amount', '金额'],
  ['timeText', '抽奖时间'],
  ['timeMs', '抽奖日期'],
  ['verdict', '审核状态'],
];
const VERDICT_TEXT = { pass: '通过', review: '待核', reject: '驳回' };

function mapFields(record, extra) {
  const override = CFG.FEISHU_FIELD_MAP ? safeJson(CFG.FEISHU_FIELD_MAP) || {} : {};
  const fields = {};
  for (const [k, defName] of FIELD_SPEC) {
    const name = override[k] || defName;
    let v = record[k];
    if (k === 'pool' && typeof v === 'string') {
      v = v.replace('奖池', '');
      if (v === 'peak') v = '巅峰';
      else if (v === 'normal') v = '进阶';
    }
    if (k === 'verdict' && typeof v === 'string') v = VERDICT_TEXT[v] || v;
    if (v === undefined || v === null || v === '') continue;
    if (k === 'amount' || k === 'timeMs') {
      const n = Number(v);
      if (Number.isFinite(n)) { fields[name] = n; continue; }
    }
    fields[name] = typeof v === 'number' ? v : String(v);
  }
  const ex = extra || {};
  for (const k of Object.keys(ex)) {
    const v = ex[k];
    if (v === undefined || v === null || v === '') continue;
    const name = override[k] || (k === 'auditStatus' ? '审核状态' : k === 'auditNote' ? '审核备注' : k);
    const val = k === 'auditStatus' ? (VERDICT_TEXT[v] || v) : v;
    if (name === '审核状态' && fields['审核状态'] === val) continue;
    fields[name] = typeof val === 'number' ? val : String(val);
  }
  return fields;
}

async function writeRecord(record, extra) {
  const token = await tenantToken();
  const url = `https://open.feishu.cn/open-apis/bitable/v1/apps/${CFG.FEISHU_APP_TOKEN}/tables/${CFG.FEISHU_TABLE_ID}/records`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ fields: mapFields(record, extra || {}) }),
    signal: AbortSignal.timeout(15000),
  });
  const j = await res.json();
  if (j.code !== 0) throw new Error(`写飞书失败：${j.msg || j.code}`);
  return j.data;
}

async function writeRecordBatch(records) {
  const token = await tenantToken();
  const url = `https://open.feishu.cn/open-apis/bitable/v1/apps/${CFG.FEISHU_APP_TOKEN}/tables/${CFG.FEISHU_TABLE_ID}/records/batch_create`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ records: records.map((r) => ({ fields: mapFields(r, {}) })) }),
    signal: AbortSignal.timeout(30000),
  });
  const j = await res.json();
  if (j.code !== 0) throw new Error(`批量写飞书失败：${j.msg || j.code}`);
  return (j.data && j.data.records) || [];
}

// ===== 飞书推送队列（异步，不阻塞抽奖）=====
function feishuReady() {
  return Boolean(CFG.FEISHU_APP_ID && CFG.FEISHU_APP_SECRET && CFG.FEISHU_APP_TOKEN && CFG.FEISHU_TABLE_ID);
}
function readSent() {
  try { return new Set(JSON.parse(fs.readFileSync(FSS_FILE, 'utf8'))); } catch (e) { return new Set(); }
}
function writeSent(set) {
  try { fs.writeFileSync(FSS_FILE, JSON.stringify([...set].slice(-8000))); } catch (e) {}
}
let flushBusy = false;
let flushTimer = null;
let lastFlush = { at: '', pushed: 0, failed: 0, error: '未开始' };

function enqueueFeishu(rec, extra) {
  if (!feishuReady()) return false;
  try {
    fs.appendFileSync(FSQ_FILE, JSON.stringify({ rec, extra: extra || {}, at: new Date().toISOString() }) + '\n');
  } catch (e) { return false; }
  if (!flushTimer) flushTimer = setTimeout(() => { flushTimer = null; flushFeishu().catch(() => {}); }, 400);
  return true;
}

async function flushFeishu(onProgress) {
  if (flushBusy) return lastFlush;
  if (!feishuReady()) { lastFlush = { at: new Date().toISOString(), pushed: 0, failed: 0, error: '飞书未配置' }; return lastFlush; }
  flushBusy = true;
  let pushed = 0, failed = 0, err = '';
  try {
    let lines = [];
    try { lines = fs.readFileSync(FSQ_FILE, 'utf8').split('\n').filter(Boolean); } catch (e) { lines = []; }
    const sent = readSent();
    const done = new Set();
    let dead = false;
    const pending = [];
    for (const line of lines) {
      let item;
      try { item = JSON.parse(line); } catch (e) { continue; }
      const rid = item.rec && item.rec.requestId;
      if (rid && sent.has(rid)) { pushed++; done.add(rid); continue; }
      pending.push(item);
    }
    const CHUNK = 20;
    for (let i = 0; i < pending.length; i += CHUNK) {
      if (dead) break;
      const chunk = pending.slice(i, i + CHUNK);
      try {
        // 小批逐条写（飞书单条约 3.6s，批接口受限时回退）
        const written = await writeRecordBatch(chunk.map((it) => it.rec));
        for (const it of chunk) {
          const rid = it.rec && it.rec.requestId;
          if (rid) { sent.add(rid); done.add(rid); }
          pushed++;
        }
        writeSent(sent);
        lastFlush = { at: new Date().toISOString(), pushed, failed, error: '' };
        try { onProgress && onProgress(pushed, pending.length); } catch (e3) {}
      } catch (e) {
        // 批量失败则退回单条，定位出问题那条
        for (const it of chunk) {
          try {
            await writeRecord(it.rec, it.extra || {});
            const rid = it.rec && it.rec.requestId;
            if (rid) { sent.add(rid); done.add(rid); }
            pushed++;
          } catch (e2) {
            failed++; err = String(e2.message || e2);
            const rid = it.rec && it.rec.requestId;
            if (rid) { sent.add(rid); done.add(rid); } // 语义/格式错误的行不再重试
          }
        }
        writeSent(sent);
        lastFlush = { at: new Date().toISOString(), pushed, failed, error: err };
      }
    }
    writeSent(sent);
    /* 只删除已成功的行；flush 期间新 append 的行会被保留 */
    try {
      const current = fs.readFileSync(FSQ_FILE, 'utf8').split('\n').filter(Boolean);
      const keep = current.filter((l) => {
        try {
          const it = JSON.parse(l);
          const rid = it.rec && it.rec.requestId;
          return !(rid && done.has(rid));
        } catch (e) { return false; }
      });
      fs.writeFileSync(FSQ_FILE, keep.length ? keep.join('\n') + '\n' : '');
    } catch (e) {}
    lastFlush = { at: new Date().toISOString(), pushed, failed, error: err };
  } catch (e) {
    lastFlush = { at: new Date().toISOString(), pushed, failed, error: String(e.message || e) };
  } finally {
    flushBusy = false;
  }
  return lastFlush;
}

function queueSize() {
  try { return fs.readFileSync(FSQ_FILE, 'utf8').split('\n').filter(Boolean).length; } catch (e) { return 0; }
}

async function listFields() {
  const token = await tenantToken();
  const url = `https://open.feishu.cn/open-apis/bitable/v1/apps/${CFG.FEISHU_APP_TOKEN}/tables/${CFG.FEISHU_TABLE_ID}/fields?page_size=100`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  const j = await res.json();
  if (j.code !== 0) throw new Error(`读字段失败：${j.msg || j.code}`);
  return (j.data && j.data.items) || [];
}

async function createField(name, type) {
  const token = await tenantToken();
  const url = `https://open.feishu.cn/open-apis/bitable/v1/apps/${CFG.FEISHU_APP_TOKEN}/tables/${CFG.FEISHU_TABLE_ID}/fields`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ field_name: name, type }),
  });
  const j = await res.json();
  if (j.code !== 0) throw new Error(`建字段「${name}」失败：${j.msg || j.code}`);
  return j.data && j.data.field;
}

async function feishuDeletePeriod(p) {
  if (!feishuReady()) return { skipped: true, removed: 0 };
  const token = await tenantToken();
  const ids = new Set();
  let pageToken = '';
  let lastToken = '';
  for (let i = 0; i < 30; i++) {
    let url = `https://open.feishu.cn/open-apis/bitable/v1/apps/${CFG.FEISHU_APP_TOKEN}/tables/${CFG.FEISHU_TABLE_ID}/records?page_size=500`;
    if (pageToken) url += '&page_token=' + encodeURIComponent(pageToken);
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20000) });
    const j = await res.json();
    if (j.code !== 0) throw new Error('读飞书记录失败：' + (j.msg || j.code));
    const items = (j.data && j.data.items) || [];
    for (const it of items) {
      const f = it.fields || {};
      if (String(f['期数'] || '') === String(p)) ids.add(it.record_id);
    }
    if (!j.data || !j.data.has_more) break;
    const next = j.data.page_token || '';
    if (!next || next === lastToken) break;
    lastToken = next;
    pageToken = next;
  }
  const idList = [...ids];
  let removed = 0;
  for (let i = 0; i < idList.length; i += 200) {
    const batch = idList.slice(i, i + 200);
    const res = await fetch(`https://open.feishu.cn/open-apis/bitable/v1/apps/${CFG.FEISHU_APP_TOKEN}/tables/${CFG.FEISHU_TABLE_ID}/records/batch_delete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ records: batch }),
      signal: AbortSignal.timeout(20000),
    });
    const j = await res.json();
    if (j.code !== 0) throw new Error('删飞书记录失败：' + (j.msg || j.code));
    removed += batch.length;
  }
  return { removed };
}

function restartPeriod(period, opts) {
  const act = readActivity();
  const p = String(period || (act && act.period) || '');
  if (!p) return { ok: false, error: '缺少期数' };
  if (act && String(act.period || '') !== p) return { ok: false, error: `当前期是第 ${act.period} 期，不是第 ${p} 期` };
  let removed = 0, kept = 0;
  try {
    const lines = fs.readFileSync(REC_FILE, 'utf8').split('\n').filter(Boolean);
    const out = [];
    for (const l of lines) {
      let r = null;
      try { r = JSON.parse(l); } catch (e) { out.push(l); continue; }
      if (r && String(r.period || '') === p) { removed++; continue; }
      out.push(l); kept++;
    }
    fs.writeFileSync(REC_FILE, out.length ? out.join('\n') + '\n' : '');
  } catch (e) {}
  // 清掉本期队列残留
  try {
    const q = fs.readFileSync(FSQ_FILE, 'utf8').split('\n').filter(Boolean);
    const keep = q.filter((l) => {
      try { const it = JSON.parse(l); return String((it.rec && it.rec.period) || '') !== p; } catch (e) { return false; }
    });
    fs.writeFileSync(FSQ_FILE, keep.length ? keep.join('\n') + '\n' : '');
  } catch (e) {}
  try { fs.rmSync(path.join(DATA_DIR, 'settlements', p + '.json'), { force: true }); } catch (e) {}
  try { fs.rmSync(path.join(DATA_DIR, 'demo-batch.json'), { force: true }); } catch (e) {}
  // 进度归零：全部节点重新判定
  try { fs.rmSync(path.join(DATA_DIR, 'workflows', p + '.json'), { force: true }); } catch (e) {}
  lastFlush = { at: new Date().toISOString(), pushed: 0, failed: 0, error: '本期已重置' };
  return { ok: true, period: p, removedRecords: removed, keptRecords: kept, feishu: opts && opts.clearFeishu === false ? { skipped: true } : null };
}


// —— 本期分池统计（总览可视化用）——
function poolKeyOf(v) {
  const t = String(v || '');
  if (t.includes('峰') || t === 'peak') return 'peak';
  return 'normal';
}

function periodStats(period) {
  const act = readActivity();
  const p = String(period || (act && act.period) || '');
  const recs = periodRecords(p);
  const abase = auditOpts();
  const aopts = {
    ...abase,
    start: (act && (act.start || act.startAt)) || abase.start,
    end: (act && (act.end || act.endAt)) || abase.end,
  };
  const seenPhone = new Map();
  const seenPrize = new Map();
  const rows = recs.map((r) => {
    let a = { verdict: 'pass', text: '' };
    try { a = auditOne(r, aopts, seenPhone, seenPrize); } catch (e) {}
    return { ...r, verdict: a.verdict, note: a.text };
  });
  const empty = { records: 0, people: 0, amount: 0, orders: 0, pass: 0, review: 0, reject: 0, prizes: 0, avg: 0, byBase: [], byBaseSimple: [], byPrize: [], items: [], peakUnlock: 0 };
  const build = (list) => {
    if (!list.length) return { ...empty };
    const people = new Set(list.map((r) => String(r.phone || '')));
    const amount = list.reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const by = {};
    const byBaseObj = {};
    for (const r of list) {
      const b = String(r.base || '未填');
      by[b] = (by[b] || 0) + 1;
      const o = byBaseObj[b] || (byBaseObj[b] = { name: b, count: 0, people: new Set(), amount: 0, pass: 0, review: 0, reject: 0, prizes: 0 });
      o.count++;
      o.people.add(String(r.phone || ''));
      o.amount += Number(r.amount) || 0;
      if (r.verdict === 'pass') { o.pass++; if (r.prize) o.prizes++; }
      else if (r.verdict === 'review') o.review++;
      else o.reject++;
    }
    const byBaseFull = Object.values(byBaseObj)
      .sort((a, b) => b.count - a.count)
      .map((o) => ({
        name: o.name,
        count: o.count,
        people: o.people.size,
        amount: +o.amount.toFixed(2),
        pass: o.pass,
        review: o.review,
        reject: o.reject,
        prizes: o.prizes,
      }));
    const mask = (p) => String(p || '').replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2');
    const items = list.map((r) => ({
      name: r.name || '',
      phone: mask(r.phone),
      base: r.base || '',
      amount: Number(r.amount) || 0,
      orders: Number(r.orders) || 1,
      prize: r.prize || '',
      grade: r.grade || '',
      verdict: r.verdict,
      note: r.note || '',
      at: r.drawTime || r.createdAt || '',
    }));
    const byPrize = {};
    for (const r of list) {
      if (r.verdict !== 'pass') continue;
      const n = String(r.prize || '未定');
      byPrize[n] = (byPrize[n] || 0) + 1;
    }
    const top = (o, k) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([name, count]) => ({ name, count }));
    return {
      records: list.length,
      people: people.size,
      amount: +amount.toFixed(2),
      orders: list.length,
      pass: list.filter((r) => r.verdict === 'pass').length,
      review: list.filter((r) => r.verdict === 'review').length,
      reject: list.filter((r) => r.verdict === 'reject').length,
      prizes: list.filter((r) => r.verdict === 'pass' && r.prize).length,
      avg: people.size ? +(amount / people.size).toFixed(2) : 0,
      byBase: byBaseFull.length ? byBaseFull : top(by),
      byBaseSimple: top(by),
      byPrize: top(byPrize),
      items,
    };
  };
  const peak = rows.filter((r) => poolKeyOf(r.pool) === 'peak');
  const normal = rows.filter((r) => poolKeyOf(r.pool) === 'normal');
  const total = build(rows);
  const unlockRate = total.people ? +((peak.length ? new Set(peak.map((r) => r.phone)).size : 0) / total.people * 100).toFixed(1) : 0;
  return {
    ok: true,
    period: p,
    start: (act && act.start) || '',
    end: (act && act.end) || '',
    thresholds: {
      peak: Number(act && act.peakAmount != null ? act.peakAmount : 20000),
      normal: Number(act && act.minAmount != null ? act.minAmount : 999),
    },
    peak: build(peak),
    normal: build(normal),
    total: { ...total, peakUnlockRate: unlockRate },
    updatedAt: new Date().toISOString(),
  };
}

// —— 单期全量数据（给 agent 查询）——
function periodDetail(period) {
  const act = readActivity();
  const p = String(period || (act && act.period) || '');
  const settle = readSettle(p) || {};
  const stats = periodStats(p);
  const guard = poolGuard(act);
  const prizes = [
    ...(((act && act.peakPrizes) || []).map((x) => ({ ...x, pool: '巅峰' }))),
    ...(((act && act.prizes) || []).map((x) => ({ ...x, pool: '进阶' }))),
  ];
  const t = tableRows(p);
  return {
    ok: true,
    period: p,
    activity: act ? {
      period: act.period, start: act.start, end: act.end,
      minAmount: act.minAmount, peakAmount: act.peakAmount, maxDraws: act.maxDraws,
      poolName: act.poolName, peakPoolName: act.peakPoolName,
    } : null,
    workflow: workflowState(p),
    guard,
    prizes,
    stats,
    settle: { total: settle.total || 0, pass: settle.pass || 0, review: settle.review || 0, reject: settle.reject || 0, settledAt: settle.settledAt || null },
    pending: (settle.pending || []).slice(0, 40),
    rejected: (settle.rejected || []).slice(0, 40),
    tables: { purchase: t.purchase.rows.length, claim: t.claim.rows.length, cost: t.cost.rows.length },
  };
}

// ===== 奖品查询（RAG 轻量向量库：字段精确匹配 + 字符 bigram 哈希向量余弦）=====
const RAG_DIM = 256;
const maskPhone = (p) => String(p || '').replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2');
const normText = (s) => String(s || '')
  .toLowerCase()
  .replace(/[\uff01-\uff5e]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
  .replace(/\s+/g, '');

function hashEmbed(text) {
  const v = new Float32Array(RAG_DIM);
  const t = normText(text);
  for (let i = 0; i < t.length; i++) {
    const g = t.slice(i, i + 2) || t[i];
    let h = 2166136261;
    for (let j = 0; j < g.length; j++) {
      h ^= g.charCodeAt(j);
      h = Math.imul(h, 16777619);
    }
    const idx = (h >>> 0) % RAG_DIM;
    v[idx] += 1;
  }
  let n = 0;
  for (let i = 0; i < RAG_DIM; i++) n += v[i] * v[i];
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < RAG_DIM; i++) v[i] /= n;
  return v;
}
function bigrams(text) {
  const t = normText(text).replace(/[^0-9a-z\u4e00-\u9fa5]/g, '');
  const set = new Set();
  for (let i = 0; i < t.length - 1; i++) set.add(t.slice(i, i + 2));
  if (!set.size && t) set.add(t);
  return set;
}
const cosSim = (a, b) => {
  let s = 0;
  for (let i = 0; i < RAG_DIM; i++) s += a[i] * b[i];
  return s;
};

let RAG_CACHE = { key: '', items: [] };
function ragItems() {
  const act = readActivity();
  const recs = readRecords();
  const key = `${REC_FILE}:${recs.length}:${(act && act.period) || ''}:${JSON.stringify((act && act.peakPrizes) || []).length}:${JSON.stringify((act && act.prizes) || []).length}`;
  if (RAG_CACHE.key === key) return RAG_CACHE.items;
  const items = [];
  for (const r of recs) {
    const poolText = r.pool === 'peak' ? '巅峰' : r.pool === 'normal' ? '进阶' : String(r.pool || '');
    const doc = [
      '第' + String(r.period || '') + '期', String(r.name || ''), String(r.gonghao || ''),
      String(r.prize || ''), String(r.grade || ''), poolText, String(r.base || ''),
      String(r.phone || ''), maskPhone(r.phone), String(r.amount || ''),
    ].join(' ');
    items.push({
      type: 'record',
      doc,
      vec: hashEmbed(doc),
      raw: {
        period: String(r.period || ''), name: String(r.name || ''), phone: String(r.phone || ''),
        gonghao: String(r.gonghao || ''), base: String(r.base || ''), prize: String(r.prize || ''),
        grade: String(r.grade || ''), pool: poolText,
        poolKey: r.pool || '', amount: Number(r.amount) || 0,
        verdict: String(r.verdict || ''), note: String(r.auditNote || r.note || ''),
        at: String(r.drawTime || r.createdAt || ''),
      },
    });
  }
  // 奖品目录也进库：即使当期还没人中，也能搜到奖品配置
  const catalog = [
    ...(((act && act.peakPrizes) || []).map((x) => ({ ...x, poolText: '巅峰' }))),
    ...(((act && act.prizes) || []).map((x) => ({ ...x, poolText: '进阶' }))),
  ];
  for (const x of catalog) {
    const doc = ['第' + String((act && act.period) || '') + '期', x.name, x.grade, x.poolText, String(x.price || ''), '奖品配置'].join(' ');
    items.push({
      type: 'prize',
      doc,
      vec: hashEmbed(doc),
      raw: {
        period: String((act && act.period) || ''), name: '奖品配置', phone: '', gonghao: '',
        base: '', prize: String(x.name || ''), grade: String(x.grade || ''), pool: x.poolText,
        poolKey: x.poolText === '巅峰' ? 'peak' : 'normal', amount: Number(x.price) || 0,
        verdict: '', note: `库存 ${x.stock == null ? '-' : x.stock} 件 · 概率 ${x.prob == null ? '-' : x.prob}%`,
        at: '',
      },
    });
  }
  RAG_CACHE = { key, items };
  return items;
}

function ragSearch(q, opts) {
  const t0 = Date.now();
  const query = String(q || '').trim();
  const limit = Math.min(30, Math.max(1, Number(opts && opts.limit) || 8));
  const periodFilter = String((opts && opts.period) || '').replace(/[^\d]/g, '');
  const items = ragItems();
  const nq = normText(query);
  const qDigits = nq.replace(/[^\d]/g, '');
  // 纯数字查询（手机号 / 工号 / 期数）不做向量兜底，避免同号段互相召回
  const digitMode = qDigits.length >= 5 && qDigits.length >= nq.length - 1;
  const qv = nq && !digitMode ? hashEmbed(query) : null;
  const periodQ = (nq.match(/^第?(\d{1,3})期?$/) || [])[1] || (periodFilter ? periodFilter : '');
  const results = [];
  for (const it of items) {
    const r = it.raw;
    if (periodFilter && r.period !== periodFilter) continue;
    const hits = [];
    let score = 0;
    let sim = 0;
    if (nq) {
      if (qDigits.length >= 4 && (r.phone.includes(qDigits) || normText(maskPhone(r.phone)).includes(qDigits))) {
        hits.push('手机号'); score = Math.max(score, 96 + (r.phone === qDigits ? 4 : 0));
      }
      if (qDigits.length >= 2 && r.gonghao && normText(r.gonghao) === nq) { hits.push('工号'); score = Math.max(score, 96); }
      else if (qDigits.length >= 3 && r.gonghao && normText(r.gonghao).includes(qDigits)) { hits.push('工号'); score = Math.max(score, 82); }
      if (nq.length >= 1 && r.name && normText(r.name) === nq) { hits.push('姓名'); score = Math.max(score, 94); }
      else if (nq.length >= 2 && r.name && normText(r.name).includes(nq)) { hits.push('姓名'); score = Math.max(score, 78); }
      if (r.prize && normText(r.prize).includes(nq)) { hits.push('奖品'); score = Math.max(score, nq.length >= 3 ? 88 : 70); }
      if (r.grade && normText(r.grade).includes(nq)) { hits.push('奖项'); score = Math.max(score, 74); }
      if (r.base && normText(r.base) === nq) { hits.push('基地'); score = Math.max(score, 72); }
      if (r.note && normText(r.note).includes(nq)) { hits.push('备注'); score = Math.max(score, 52); }
      if (periodQ && r.period === periodQ) { hits.push('期数'); score = Math.max(score, 68); }
      if (qv) {
        sim = cosSim(qv, it.vec);
        // 字符 bigram 覆盖率：比长文本余弦更能抓住「吹风机 vs 负离子吹风机」这类近似
        const qb = bigrams(nq);
        const db = bigrams(normText(r.prize || '') + ' ' + normText(r.name || '') + ' ' + normText(r.note || ''));
        let hitN = 0;
        for (const g of qb) if (db.has(g)) hitN++;
        const cover = qb.size ? hitN / qb.size : 0;
        if (cover >= 0.5) {
          hits.push('近似');
          score = Math.max(score, Math.round(44 + cover * 40));
        }
      }
    } else {
      score = 1;
    }
    if (!score) continue;
    results.push({
      ...r,
      phoneMasked: maskPhone(r.phone),
      kind: it.type,
      score,
      sim: +(sim.toFixed(3)),
      hits,
    });
  }
  results.sort((a, b) => (b.score - a.score) || (b.sim - a.sim) || ((a.kind === 'record' ? 0 : 1) - (b.kind === 'record' ? 0 : 1)) || (Number(b.period) - Number(a.period)));
  const best = results[0];
  // 命中字段的精确结果优先：弱向量相关项只在离最佳很近时保留
  const kept = best && best.hits && best.hits.length
    ? results.filter((x) => (x.hits && x.hits.length) || x.score >= best.score * 0.85)
    : results;
  const picked = query ? kept.slice(0, limit) : kept.filter((x) => x.kind === 'record' && x.prize).slice(0, limit);
  return {
    ok: true,
    q: query,
    took: Date.now() - t0,
    indexed: items.length,
    dim: RAG_DIM,
    total: kept.length,
    results: picked,
  };
}

// ===== 某期运营数据包（给智能体 / 周报用）=====
function periodReport(period) {
  const act = readActivity();
  const p = String(period || (act && act.period) || '');
  const stats = periodStats(p);
  const recs = periodRecords(p);
  const prizes = [
    ...(((act && act.peakPrizes) || []).map((x) => ({ ...x, pool: '巅峰' }))),
    ...(((act && act.prizes) || []).map((x) => ({ ...x, pool: '进阶' }))),
  ];
  const pass = recs.filter((r) => r.verdict === 'pass');
  const byPrize = {};
  for (const r of pass) if (r.prize) byPrize[r.prize] = (byPrize[r.prize] || 0) + 1;
  const sellThrough = prizes.map((x) => {
    const got = Number(byPrize[x.name] || 0);
    const stock = x.stock == null ? null : Number(x.stock);
    const rate = stock ? +((got / stock) * 100).toFixed(1) : null;
    return { name: x.name, pool: x.pool, grade: x.grade || '', price: Number(x.price) || 0, stock, got, rate, value: +((Number(x.price) || 0) * got).toFixed(2) };
  }).sort((a, b) => b.got - a.got);
  const reasons = {};
  for (const r of recs) {
    if (r.verdict === 'reject') {
      const t = String(r.auditNote || r.note || '规则不通过').replace(/^[^，,]*[，,]/, '').slice(0, 28);
      reasons[t] = (reasons[t] || 0) + 1;
    }
  }
  const poolRate = (poolName) => {
    const list = sellThrough.filter((x) => x.pool === poolName);
    const stock = list.reduce((a, b) => a + (b.stock == null ? 0 : b.stock), 0);
    const got = list.reduce((a, b) => a + b.got, 0);
    return { got, stock, rate: stock ? +((got / stock) * 100).toFixed(1) : null, kinds: list.filter((x) => x.got > 0).length, total: list.length };
  };
  const prevP = String(Number(p) - 1);
  const prev = readSettle(prevP);
  const prevStats = prev ? periodStats(prevP) : null;
  // 上一期快照里若没有有效记录（例如被重置过），不给环比，避免 0 基线误导
  const prevS = prevStats && Number(prevStats.total.records) > 0 ? prevStats : null;
  const delta = (cur, old) => (old == null || !Number(old) ? null : +(((cur - old) / old) * 100).toFixed(1));
  const cmp = prevS ? {
    period: prevP,
    people: { cur: stats.total.people, prev: prevS.total.people, pct: delta(stats.total.people, prevS.total.people) },
    records: { cur: stats.total.records, prev: prevS.total.records, pct: delta(stats.total.records, prevS.total.records) },
    amount: { cur: stats.total.amount, prev: prevS.total.amount, pct: delta(stats.total.amount, prevS.total.amount) },
    avg: { cur: stats.total.avg, prev: prevS.total.avg, pct: delta(stats.total.avg, prevS.total.avg) },
  } : null;
  const funnel = {
    total: stats.total.records,
    pass: stats.total.pass,
    review: stats.total.review,
    reject: stats.total.reject,
    passRate: stats.total.records ? +((stats.total.pass / stats.total.records) * 100).toFixed(1) : 0,
    reviewRate: stats.total.records ? +((stats.total.review / stats.total.records) * 100).toFixed(1) : 0,
    rejectRate: stats.total.records ? +((stats.total.reject / stats.total.records) * 100).toFixed(1) : 0,
  };
  return {
    ok: true,
    period: p,
    start: (act && act.start) || '',
    end: (act && act.end) || '',
    thresholds: stats.thresholds,
    totals: stats.total,
    peak: { records: stats.peak.records, people: stats.peak.people, amount: stats.peak.amount, avg: stats.peak.avg, issue: poolRate('巅峰') },
    normal: { records: stats.normal.records, people: stats.normal.people, amount: stats.normal.amount, avg: stats.normal.avg, issue: poolRate('进阶') },
    funnel,
    byBase: stats.total.byBase,
    sellThrough,
    reasons: Object.entries(reasons).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, count]) => ({ name, count })),
    cmp,
    prizes: prizes.map((x) => ({ name: x.name, pool: x.pool, grade: x.grade || '', price: x.price, stock: x.stock, prob: x.prob })),
  };
}

// 简报文本：直接喂给大模型
function reportDigest(rep) {
  if (!rep || !rep.ok) return '';
  const money = (n) => Number(n || 0).toLocaleString('zh-CN');
  const lines = [];
  const day = (d) => String(d || '').slice(0, 10);
  lines.push(`【第 ${rep.period} 期运营数据】${day(rep.start)} ~ ${day(rep.end)}`);
  lines.push(`参与 ${rep.totals.people} 人 / ${rep.totals.records} 人次，累计金额 ¥${money(rep.totals.amount)}，人均 ¥${money(rep.totals.avg)}，巅峰解锁率 ${rep.totals.peakUnlockRate}%`);
  const rateText = (x) => (x && x.rate != null ? `发放 ${x.got}/${x.stock} 件（${x.rate}%），${x.kinds}/${x.total} 个奖项已开出` : '未设库存');
  lines.push(`巅峰池：${rep.peak.people} 人 / ${rep.peak.records} 人次 / ¥${money(rep.peak.amount)} / 人均 ¥${money(rep.peak.avg)} / ${rateText(rep.peak.issue)}`);
  lines.push(`进阶池：${rep.normal.people} 人 / ${rep.normal.records} 人次 / ¥${money(rep.normal.amount)} / 人均 ¥${money(rep.normal.avg)} / ${rateText(rep.normal.issue)}`);
  lines.push(`审核漏斗：通过 ${rep.funnel.pass}（${rep.funnel.passRate}%）、待核 ${rep.funnel.review}（${rep.funnel.reviewRate}%）、驳回 ${rep.funnel.reject}（${rep.funnel.rejectRate}%）`);
  if (rep.reasons.length) lines.push(`驳回主因：${rep.reasons.map((r) => `${r.name}×${r.count}`).join('；')}`);
  if (rep.byBase && rep.byBase.length) {
    lines.push(`基地分布：${rep.byBase.map((b) => `${b.name} ${b.count} 人次 / ¥${money(b.amount)}`).join('；')}`);
  }
  if (rep.sellThrough && rep.sellThrough.length) {
    lines.push(`奖品动销：${rep.sellThrough.slice(0, 10).map((x) => `${x.grade && x.grade.startsWith(x.pool) ? x.grade : x.pool + x.grade} ${x.name} 发${x.got}${x.stock != null ? '/' + x.stock : ''}${x.rate != null ? `(${x.rate}%)` : ''}`).join('；')}`);
  }
  if (rep.cmp) {
    const c = rep.cmp;
    const f = (x) => `${x.cur}${x.prev != null ? `（上期 ${x.prev}，${x.pct > 0 ? '+' : ''}${x.pct}%）` : ''}`;
    lines.push(`环比第 ${c.period} 期：人数 ${f(c.people)}；人次 ${f(c.records)}；金额 ${f(c.amount)}；人均 ${f(c.avg)}`);
  } else {
    lines.push('环比：暂无上一期快照，不做同比结论');
  }
  return lines.join('\n');
}

const AGENT_DIR = path.join(DATA_DIR, 'agent-sync');
function syncAgentSnapshot(period) {
  try {
    const out = agentContext(period);
    fs.mkdirSync(AGENT_DIR, { recursive: true });
    fs.writeFileSync(path.join(AGENT_DIR, `${String(out.period).replace(/[^\w.\-]/g, '_')}.json`), JSON.stringify(out, null, 2));
    return { ok: true, period: out.period, at: out.syncedAt, digest: out.digest };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
}

function agentContext(period) {
  const act = readActivity();
  const p = String(period || (act && act.period) || '');
  const rep = periodReport(p);
  const recs = periodRecords(p);
  const samples = recs.filter((r) => r.verdict === 'pass').slice(0, 5).map((r) => ({
    name: r.name, phone: maskPhone(r.phone), base: r.base, prize: r.prize, grade: r.grade, amount: r.amount,
  }));
  return {
    ok: true,
    period: p,
    syncedAt: new Date().toISOString(),
    report: rep,
    digest: reportDigest(rep),
    samples,
    searchable: recs.length,
  };
}

// —— 模拟抽奖（演示：忽略活动起止时间，按概率发奖）——
async function demoDraw(period, body) {
  const act = readActivity();
  if (!act) return { ok: false, error: '还没有活动配置' };
  const p = String(period || act.period || '');
  if (String(act.period) !== p) return { ok: false, error: `当前期是第 ${act.period} 期` };
  const pool = body && body.pool === 'peak' ? 'peak' : 'normal';
  const list = pool === 'peak' ? (act.peakPrizes || []) : (act.prizes || []);
  if (!list.length) return { ok: false, error: '这一池还没配奖品' };
  const recs = periodRecords(p);
  const issued = (name) => recs.filter((r) => String(r.prize || '') === String(name)).length;
  const avail = list.filter((x) => x.stock == null || Number(x.stock) - issued(x.name) > 0);
  if (!avail.length) return { ok: false, error: '这一池奖品发完了，先补库存' };
  const totalProb = avail.reduce((s, x) => s + Math.max(0, Number(x.prob) || 0), 0);
  let rnd = Math.random() * (totalProb > 0 ? totalProb : avail.length);
  let picked = avail[avail.length - 1];
  if (totalProb > 0) {
    for (const x of avail) {
      rnd -= Math.max(0, Number(x.prob) || 0);
      if (rnd <= 0) { picked = x; break; }
    }
  } else {
    picked = avail[Math.floor(Math.random() * avail.length)];
  }
  const NAMES = ['林清和', '周雨桐', '许一诺', '陈嘉禾', '孟思远', '赵语晨', '沈则言', '高子墨', '何亦然', '苏木白'];
  const BASES = ['郑州', '武汉', '成都', '西安', '北京', '新乡', '合肥'];
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const pad = (n) => String(n).padStart(2, '0');
  const dayStart = new Date(String(act.start || '').slice(0, 10) + 'T00:00:00+08:00').getTime() || Date.now();
  const dayEnd = new Date(String(act.end || '').slice(0, 10) + 'T23:59:59+08:00').getTime() || Date.now();
  const span = Math.max(0, dayEnd - dayStart);
  const tms = Math.min(dayEnd, dayStart + Math.round(Math.random() * span));
  const d = new Date(tms);
  const amount = pool === 'peak'
    ? Math.round(Number(act.peakAmount || 20000) * (1 + Math.random() * 0.9) / 100) * 100
    : Math.round(Number(act.minAmount || 999) * (3 + Math.random() * 12) / 10);
  const phone = '1' + pick(['38', '39', '58', '86', '77', '99']) + String(Math.floor(Math.random() * 90000000) + 10000000);
  const record = {
    requestId: 'live-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
    period: p,
    pool: pool === 'peak' ? 'peak' : 'normal',
    poolName: pool === 'peak' ? (act.peakPoolName || '巅峰奖池') : (act.poolName || '进阶奖池'),
    prizeId: picked.id || '',
    prize: picked.name || '',
    option: picked.grade || '',
    name: pick(NAMES),
    base: pick(BASES),
    phone,
    gonghao: 'DEMO' + String(Math.floor(Math.random() * 9000) + 1000),
    amount,
    timeText: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`,
    timeMs: tms,
    source: 'demo-live',
    demo: lastDemoBatch() || 'demo-live',
    verdict: 'pass',
  };
  appendRecord(record);
  const abase = auditOpts();
  let verdict = 'pass';
  try { verdict = auditOne(record, { ...abase, start: act.start, end: act.end }, new Map(), new Map()).verdict; } catch (e) {}
  record.verdict = verdict;
  enqueueFeishu(record, { auditStatus: verdict, auditNote: '模拟抽奖' });
  try { await flushFeishu(); } catch (e) {}
  settlePeriod(p);
  return {
    ok: true,
    period: p,
    pool,
    poolName: record.poolName,
    prize: { name: picked.name, grade: picked.grade || '', price: picked.price, image: imgOfName(picked.name) },
    person: { name: record.name, base: record.base, phone, gonghao: record.gonghao, amount },
    remaining: picked.stock == null ? null : Math.max(0, Number(picked.stock) - (issued(picked.name) + 1)),
    verdict,
  };
}


// —— 话术：按当期奖池生成两版文案（汇报版 / 社群版）——
const SCRIPT_DIR = () => `${DATA_DIR}/scripts`;

function readScriptFile(p) {
  try { return JSON.parse(fs.readFileSync(`${DATA_DIR}/scripts/${String(p)}.json`, 'utf8')); } catch (e) { return null; }
}

function writeScriptFile(p, obj) {
  try {
    fs.mkdirSync(`${DATA_DIR}/scripts`, { recursive: true });
    fs.writeFileSync(`${DATA_DIR}/scripts/${String(p)}.json`, JSON.stringify(obj, null, 2));
    return true;
  } catch (e) { return false; }
}

const EMOJI_MAP = [
  [/电饭煲|饭煲/, '🍚'], [/空气炸锅|炸锅/, '🍟'], [/电饼铛|饼铛/, '🥞'], [/吹风机/, '💨'],
  [/电暖气|取暖/, '🔥'], [/热水壶|水壶/, '☕'], [/豆浆机|破壁/, '🥛'], [/加湿器/, '💧'],
  [/充电宝|充电/, '🔋'], [/耳机/, '🎧'], [/音箱|音响/, '🔊'], [/台灯/, '💡'],
  [/泡脚|艾草|药包/, '🦶'], [/护手霜|护手/, '🧴'], [/唇膏|口红/, '💄'], [/面膜/, '🧖'],
  [/燕麦|麦片/, '🥣'], [/零食|辣卤|小吃/, '🍿'], [/坚果/, '🥜'], [/咖啡/, '☕'],
  [/茶|茶叶/, '🍵'], [/牛奶|奶/, '🥛'], [/保温杯|杯子|水杯/, '🥤'], [/餐具|碟|碗|盘/, '🍽️'],
  [/锅|炒锅|汤锅/, '🍳'], [/收纳|置物/, '🧺'], [/毛巾|浴巾/, '🧻'], [/香薰|蜡烛/, '🕯️'],
  [/摆件|招财|发财树/, '🧿'], [/猫粮|狗粮|宠物用品/, '🐾'], [/毯|被/, '🛏️'], [/袜|围巾|手套/, '🧦'],
  [/洗发|沐浴/, '🧼'], [/米|大米/, '🌾'], [/油/, '🫗'], [/礼盒|礼包/, '🎁'],
];
function emojiOf(name) {
  for (const [re, e] of EMOJI_MAP) if (re.test(String(name || ''))) return e;
  return '🎁';
}

const SELL_POINT = [
  [/电饭煲|饭煲/, '一锅好饭，全家安心'], [/空气炸锅|炸锅/, '无油更香，十分钟出锅'],
  [/电饼铛|饼铛/, '一铛多用，早餐不慌'], [/吹风机/, '三分钟速干不伤发'],
  [/电暖气|取暖/, '静音速热，过冬不抖'], [/热水壶|水壶/, '一壶热水，暖到心里'],
  [/豆浆机|破壁/, '早起一杯，元气满满'], [/加湿器/, '一整夜不干嘴'],
  [/充电宝|充电/, '出门续航不断电'], [/耳机/, '通勤路上有自己的世界'],
  [/泡脚|艾草|药包/, '泡走一天的累'], [/护手霜|护手/, '秋冬不裂手'],
  [/燕麦|麦片/, '早餐三分钟搞定'], [/零食|辣卤|小吃/, '追剧搭子，越嚼越香'],
  [/坚果/, '每天一小把'], [/咖啡/, '一杯续命'],
  [/茶|茶叶/, '回甘顺口，办公室常备'], [/保温杯|杯子|水杯/, '保温一整天'],
  [/餐具|碟|碗|盘/, '上桌就有仪式感'], [/锅|炒锅|汤锅/, '少油不粘，洗起来快'],
  [/收纳|置物/, '桌面瞬间清爽'], [/摆件|招财|发财树/, '摆在工位讨个好彩头'], [/猫粮|狗粮|宠物用品/, '毛孩子吃得香'],
  [/摆件|招财/, '摆在工位讨个好彩头'], [/毯|被/, '午休盖着不冷'],
  [/袜|围巾|手套/, '暖手暖脚暖心'], [/米|大米/, '新米香，煮饭不用配菜'],
];
function sellOf(name) {
  for (const [re, t] of SELL_POINT) if (re.test(String(name || ''))) return t;
  return '限量好物，抽中即得';
}

const CN_NUM = ['一', '二', '三', '四', '五', '六', '七', '八'];
const pad2 = (n) => String(n).padStart(2, '0');
function mdOf(v) {
  const d = new Date(String(v || '').slice(0, 10) + 'T00:00:00+08:00');
  if (isNaN(d.getTime())) return '';
  return `${d.getMonth() + 1}.${d.getDate()}`;
}

function buildScript(act) {
  const p = String(act.period || '');
  const d1 = mdOf(act.start);
  const d2 = mdOf(act.end);
  const peak = (act.peakPrizes || []).slice().sort((a, b) => String(a.grade || '').localeCompare(String(b.grade || '')));
  const norm = (act.prizes || []).slice();
  const gradeNum = (g) => {
    const m = String(g || '').match(/([1-8])/);
    return m ? Number(m[1]) : 0;
  };
  const byGrade = {};
  for (const x of norm) {
    const g = gradeNum(x.grade) || 1;
    (byGrade[g] = byGrade[g] || []).push(x);
  }
  const dkey = (n) => ['1️⃣','2️⃣','3️⃣','4️⃣','5️⃣','6️⃣','7️⃣','8️⃣'][n - 1] || '▪️';

  // 汇报版：数字 emoji + 括号价格
  const repLines = [];
  repLines.push(`【${d1}-${d2}】宠粉日 · 第 ${p} 期`);
  repLines.push('');
  repLines.push(`👉【${act.peakPoolName || '巅峰奖池'}】（单号累计满 ${act.peakAmount || 20000} 元）`);
  peak.forEach((x, i) => {
    repLines.push(`${dkey(i + 1)} ${x.grade || `巅峰${i + 1}`}｜${x.name}（¥${x.price}）`);
  });
  repLines.push('');
  repLines.push(`👉【${act.poolName || '进阶奖池'}】（单号满 ${act.minAmount || 999} 元）`);
  Object.keys(byGrade).sort((a, b) => a - b).forEach((g) => {
    const list = byGrade[g];
    const label = `进阶${CN_NUM[Number(g) - 1] || g}等奖`;
    repLines.push(`${dkey(Number(g))} ${label}｜${list.map((x) => `${x.name}（¥${x.price}）`).join(' / ')}${list.length > 1 ? ' 二选一' : ''}`);
  });
  if (act.goldenBlindBox) {
    repLines.push('');
    repLines.push(`🎁 金穗盲盒｜${act.goldenBlindBox}`);
  }
  repLines.push('');
  repLines.push(`参与方式：单号出单金额达标即可在抽奖页抽一次，一个出单手机号限 ${act.maxDraws || 1} 次。`);

  // 社群版：🔥 分等 + 品类 emoji + 卖点
  const comLines = [];
  comLines.push(`🔥【${d1}-${d2} 宠粉日 · 第 ${p} 期】🔥`);
  comLines.push('');
  comLines.push(`🔥【${act.peakPoolName || '巅峰奖池'}】🔥`);
  peak.forEach((x, i) => {
    comLines.push(`${emojiOf(x.name)} 巅峰${CN_NUM[i] || i + 1}等奖：${x.name} —— ${sellOf(x.name)}`);
  });
  comLines.push('');
  comLines.push(`🔥【${act.poolName || '进阶奖池'}】🔥（每等奖二选一）`);
  Object.keys(byGrade).sort((a, b) => a - b).forEach((g) => {
    const list = byGrade[g];
    comLines.push(`▪️ ${CN_NUM[Number(g) - 1] || g}等奖`);
    list.forEach((x) => comLines.push(`${emojiOf(x.name)} ${x.name} —— ${sellOf(x.name)}`));
  });
  if (act.goldenBlindBox) {
    comLines.push('');
    comLines.push(`🎁 金穗盲盒：${act.goldenBlindBox} —— 拆开才知道是什么，惊喜拉满`);
  }
  comLines.push('');
  comLines.push(`👇 达标就能抽，一个手机号限 ${act.maxDraws || 1} 次，抽完记得截图发群`);

  return {
    ok: true,
    period: p,
    start: act.start || '',
    end: act.end || '',
    report: repLines.join('\n'),
    community: comLines.join('\n'),
    at: new Date().toISOString(),
  };
}

function getScript(period, force) {
  const act = readActivity();
  const p = String(period || (act && act.period) || '');
  if (force) {
    const sc = buildScript(act || {});
    writeScriptFile(p, sc);
    try { markWorkflowStep(p, 'scripted', '两版话术已生成'); } catch (e) {}
    return sc;
  }
  const saved = readScriptFile(p);
  if (saved && saved.report) return { ...saved, cached: true };
  const sc = buildScript(act || {});
  writeScriptFile(p, sc);
  return sc;
}

// —— 人工复核某条记录（通过 / 驳回）——
function reviewRecord(period, requestId, action, note) {
  const act = readActivity();
  const p = String(period || (act && act.period) || '');
  const rid = String(requestId || '');
  if (!p || !rid) return { ok: false, error: '缺少期数或 requestId' };
  if (!['pass', 'reject'].includes(action)) return { ok: false, error: '动作只能是 pass 或 reject' };
  let hit = false;
  try {
    const lines = fs.readFileSync(REC_FILE, 'utf8').split('\n').filter(Boolean);
    const out = lines.map((l) => {
      let r = null;
      try { r = JSON.parse(l); } catch (e) { return l; }
      if (String(r.period || '') === p && String(r.requestId || '') === rid) {
        hit = true;
        r.manualReview = action;
        r.reviewNote = String(note || '').slice(0, 60);
        r.reviewedAt = new Date().toISOString();
        return JSON.stringify(r);
      }
      return l;
    });
    fs.writeFileSync(REC_FILE, out.join('\n') + '\n');
  } catch (e) {
    return { ok: false, error: '写记录失败：' + String(e.message || e) };
  }
  if (!hit) return { ok: false, error: '没找到这条记录' };
  const summary = settlePeriod(p);
  try { syncAgentSnapshot(p); } catch (e) {}
  try {
    const rv = Number(summary.review || 0);
    if (rv > 0) {
      // 还有待核：撤掉复核节点的完成标记，避免假绿
      const cur = readWorkflowFile(p);
      if (cur && cur.steps && cur.steps.reviewed) {
        delete cur.steps.reviewed;
        cur.updatedAt = new Date().toISOString();
        writeWorkflowFile(p, cur);
      }
    } else if (summary.total > 0) {
      markWorkflowStep(p, 'reviewed', '待核全部处理完');
    }
  } catch (e) {}
  return { ok: true, period: p, requestId: rid, action, review: summary.review, pass: summary.pass, reject: summary.reject, total: summary.total };
}

// ===== 路由 =====
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const path = url.pathname.replace(/\/$/, '') || '/';

  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS);
    res.end();
    return;
  }

  if (req.method === 'GET' && (path === '/api/feishu/status' || path === '/feishu/status')) {
    send(res, 200, {
      ok: true,
      configured: feishuReady(),
      table: CFG.FEISHU_TABLE_ID || '',
      appTokenSet: Boolean(CFG.FEISHU_APP_TOKEN),
      fieldMapSet: Boolean(CFG.FEISHU_FIELD_MAP),
      queue: queueSize(),
      lastFlush,
    });
    return;
  }

  if (path === '/api/health' || path === '/health') {
    send(res, 200, {
      ok: true,
      time: new Date().toISOString(),
      deepseek: Boolean(CFG.DEEPSEEK_API_KEY),
      feishu: Boolean(CFG.FEISHU_APP_ID && CFG.FEISHU_APP_SECRET && CFG.FEISHU_APP_TOKEN),
      model: CFG.DEFAULT_MODEL || 'deepseek-chat',
    });
    return;
  }

  if (req.method === 'GET' && (path === '/api/stream' || path === '/stream')) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': CFG.ALLOW_ORIGIN || '*',
    });
    res.write('retry: 3000\n\n');
    sseClients.add(res);
    const act0 = readActivity();
    if (act0) res.write(`event: pool\ndata: ${JSON.stringify(poolSnapshot(act0))}\n\n`);
    const timer = setInterval(() => { try { res.write(': ping\n\n'); } catch (e) {} }, 25000);
    req.on('close', () => { clearInterval(timer); sseClients.delete(res); });
    return;
  }

  if (req.method === 'GET' && (path === '/api/settle' || path === '/settle')) {
    const period = url.searchParams.get('period') || '';
    const saved = period ? readSettle(period) : null;
    const data = saved || (period ? settlePeriod(period) : null);
    send(res, 200, data ? { ok: true, ...data, cached: Boolean(saved) } : { ok: false, error: '活动未配置' });
    return;
  }

  if (req.method === 'GET' && (path === '/api/script' || path === '/script')) {
    const p = url.searchParams.get('period') || '';
    send(res, 200, getScript(p, url.searchParams.get('force') === '1'));
    return;
  }

  if (req.method === 'GET' && (path === '/api/script' || path === '/script')) {
    const act = readActivity();
    const out = buildScript(act);
    send(res, 200, out || { ok: false, error: '还没有活动配置' });
    return;
  }

  if (req.method === 'GET' && (path === '/api/stats' || path === '/stats')) {
    send(res, 200, periodStats(url.searchParams.get('period') || ''));
    return;
  }

  if (req.method === 'GET' && (path === '/api/period/detail' || path === '/period/detail')) {
    const out = periodDetail(url.searchParams.get('period') || '');
    send(res, 200, out);
    return;
  }

  if (req.method === 'GET' && (path === '/api/periods' || path === '/periods')) {
    let files = [];
    let readErr = '';
    try { files = fs.readdirSync(`${DATA_DIR}/settlements`).filter((f) => /\.json$/.test(f)); } catch (e) { readErr = String(e.message || e); }
    const list = files.map((f) => {
      const p = f.replace(/\.json$/, '');
      const s = readSettle(p) || {};
      return { period: p, total: s.total || 0, pass: s.pass || 0, review: s.review || 0, reject: s.reject || 0, start: s.start || '', end: s.end || '', settledAt: s.settledAt || '' };
    });
    const cur = readActivity();
    send(res, 200, { ok: true, current: cur ? String(cur.period) : '', settlements: list });
    return;
  }

  if (req.method === 'GET' && (path === '/api/workflow' || path === '/workflow')) {
    const period = url.searchParams.get('period') || (readActivity() && readActivity().period) || '';
    send(res, 200, workflowState(period));
    return;
  }

  if (req.method === 'GET' && (path === '/api/search' || path === '/search')) {
    const out = ragSearch(url.searchParams.get('q') || '', {
      limit: url.searchParams.get('limit'),
      period: url.searchParams.get('period'),
    });
    send(res, 200, out);
    return;
  }

  if (req.method === 'GET' && (path === '/api/report' || path === '/report')) {
    const rep = periodReport(url.searchParams.get('period') || '');
    send(res, 200, { ...rep, digest: reportDigest(rep) });
    return;
  }

  if (req.method === 'GET' && (path === '/api/agent/context' || path === '/agent/context')) {
    send(res, 200, agentContext(url.searchParams.get('period') || ''));
    return;
  }

  if (req.method === 'GET' && (path === '/api/demo/job' || path === '/demo/job')) {
    const id = String(url.searchParams.get('id') || '');
    const job = DEMO_JOBS.get(id);
    if (!job) {
      send(res, 404, { ok: false, error: '任务不存在或已过期' });
      return;
    }
    send(res, 200, {
      ok: true,
      id: job.id,
      period: job.period,
      pct: job.pct,
      stage: job.stage,
      logs: job.logs,
      done: job.done,
      result: job.result,
      error: job.error,
      elapsed: Date.now() - job.at,
    });
    return;
  }

  if (req.method === 'GET' && (path === '/api/export/audit' || path === '/export/audit')) {
    const period = url.searchParams.get('period') || '';
    const act = readActivity();
    const p = String(period || (act && act.period) || '');
    if (!p) { send(res, 400, { ok: false, error: '缺少期数' }); return; }
    const r = exportAuditXlsx(p);
    if (!r.ok) { send(res, 500, { ok: false, error: r.error }); return; }
    res.writeHead(200, {
      ...CORS,
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(r.name)}`,
      'Content-Length': r.buf.length,
    });
    res.end(r.buf);
    return;
  }

  if (req.method === 'GET' && (path === '/api/tables' || path === '/tables')) {
    const period = url.searchParams.get('period') || '';
    const type = String(url.searchParams.get('type') || 'purchase');
    const format = String(url.searchParams.get('format') || 'json');
    const t = tableRows(period);
    const key = ['purchase', 'claim', 'cost', 'audit'].includes(type) ? type : 'purchase';
    const tb = t[key];
    if (format === 'csv') {
      const name = { purchase: '采购表', claim: '领取表', cost: '成本表', audit: '审核表' }[key];
      const periodTag = String(period || t.sum.period || 'all').replace(/[^\w.\-]/g, '_') || 'all';
      const csv = csvOf(tb.head, tb.rows);
      res.writeHead(200, {
        ...CORS,
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${encodeURIComponent(name + '-' + periodTag)}.csv"`,
      });
      res.end(csv);
      return;
    }
    send(res, 200, { ok: true, type: key, period: period || t.sum.period, head: tb.head, rows: tb.rows, summary: t.sum });
    return;
  }

  if (req.method === 'GET' && (path === '/api/pool' || path === '/pool')) {
    const act0 = readActivity();
    if (!act0) { send(res, 200, { ok: false, error: '活动未配置' }); return; }
    send(res, 200, { ok: true, pool: poolSnapshot(act0) });
    return;
  }

  if (req.method === 'GET' && (path === '/api/suggest/tier' || path === '/suggest/tier')) {
    const grade = String(url.searchParams.get('grade') || '');
    if (!grade) { send(res, 400, { ok: false, error: '缺少 grade' }); return; }
    const out = swapTier(grade, url.searchParams.get('exclude') || '');
    send(res, out.ok ? 200 : 400, out);
    return;
  }

  if (req.method === 'GET' && (path === '/api/suggest' || path === '/suggest')) {
    const p = String(url.searchParams.get('period') || '');
    const sd = url.searchParams.get('start') || '';
    const ed = url.searchParams.get('end') || '';
    const out = suggestPool(p, sd, ed, url.searchParams.get('offset'));
    send(res, out.ok ? 200 : 400, out);
    return;
  }

  if (req.method === 'GET' && (path === '/api/activity' || path === '/activity')) {
    const cfg = readActivity();
    send(res, 200, { ok: true, config: cfg, pool: cfg ? poolSnapshot(cfg) : null });
    return;
  }

  if (req.method === 'GET' && (path === '/api/records' || path === '/records')) {
    const period = url.searchParams.get('period') || '';
    let list = readRecords();
    if (period) list = list.filter((r) => (r.period || '') === period);
    if ((url.searchParams.get('format') || '') === 'csv') {
      const cols = ['period', 'pool', 'prize', 'option', 'name', 'base', 'phone', 'gonghao', 'amount', 'timeText'];
      const head = cols.join(',');
      const esc = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
      const body = list.map((r) => cols.map((c) => esc(r[c])).join(',')).join('\n');
      const csv = '\uFEFF' + head + '\n' + body;
      res.writeHead(200, {
        ...CORS,
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="records-${String(period || 'all').replace(/[^\w.\-]/g, '_') || 'all'}.csv"`,
      });
      res.end(csv);
      return;
    }
    send(res, 200, { ok: true, total: list.length, records: list });
    return;
  }

  if (req.method !== 'POST') {
    send(res, 405, { ok: false, error: 'method not allowed' });
    return;
  }

  let body;
  try {
    body = await readBody(req);
  } catch (e) {
    send(res, 400, { ok: false, error: String(e.message || e) });
    return;
  }

  try {
    if (path === '/api/demo/run' || path === '/demo/run') {
      if (body && body.async) {
        const job = newDemoJob(body.period);
        jobMark(job, '任务已创建，准备开跑', 2);
        demoRun(body.period, body, (text, pct) => jobMark(job, text, pct))
          .then((out) => {
            job.done = true;
            job.ok = !!out.ok;
            job.pct = out.ok ? 100 : job.pct;
            job.result = out;
            job.stage = out.ok ? '跑完，产物已生成' : (out.error || '执行失败');
            if (!out.ok) job.error = out.error || '执行失败';
            if (out.ok) jobMark(job, `完成：写入 ${out.records} 条，飞书 ${(out.feishuFlush && out.feishuFlush.pushed) || 0} 条`, 100);
          })
          .catch((e) => {
            job.done = true;
            job.ok = false;
            job.error = String((e && e.message) || e);
            job.stage = '执行失败';
            jobMark(job, '✕ 失败：' + job.error, job.pct);
          });
        send(res, 200, { ok: true, jobId: job.id, period: String(body.period || '') });
        return;
      }
      const out = await demoRun(body.period, body);
      send(res, out.ok ? 200 : 400, out);
      return;
    }

    if (path === '/api/agent/sync' || path === '/agent/sync') {
      const out = syncAgentSnapshot(body.period);
      send(res, out.ok ? 200 : 500, out);
      return;
    }

    if (path === '/api/demo/draw' || path === '/demo/draw') {
      const out = await demoDraw(body.period, body);
      send(res, out.ok ? 200 : 400, out);
      return;
    }

    if (path === '/api/demo/clear' || path === '/demo/clear') {
      const out = clearDemo(body.batch || lastDemoBatch());
      send(res, out.ok ? 200 : 400, out);
      return;
    }

    if (path === '/api/period/restart' || path === '/period/restart') {
      const out = restartPeriod(body.period, body);
      if (out.ok) {
        try { out.feishu = await feishuDeletePeriod(out.period); } catch (e) { out.feishuError = String(e.message || e); }
      }
      send(res, out.ok ? 200 : 400, out);
      return;
    }

    if (path === '/api/review' || path === '/review') {
      const out = reviewRecord(body.period, body.requestId, body.action, body.note);
      send(res, out.ok ? 200 : 400, out);
      return;
    }

    if (path === '/api/workflow/step' || path === '/workflow/step') {
      const out = markWorkflowStep(body.period, body.step, body.detail, false);
      send(res, out.ok ? 200 : 400, out);
      return;
    }

    if (path === '/api/workflow/gate' || path === '/workflow/gate') {
      const out = markWorkflowStep(body.period, body.step || 'reviewed', body.note, true);
      send(res, out.ok ? 200 : 400, out);
      return;
    }

    if (path === '/api/settle' || path === '/settle') {
      const key = String(req.headers['x-admin-key'] || '');
      if (!CFG.UNLOCK_PASSWORD || key !== CFG.UNLOCK_PASSWORD) {
        send(res, 401, { ok: false, error: '管理密钥不正确' });
        return;
      }
      const p = String((body && (body.period || body.config?.period)) || '');
      const sum = settlePeriod(p);
      send(res, sum.ok ? 200 : 400, sum);
      return;
    }

    if (path === '/api/sim/plan' || path === '/sim/plan') {
      const act = readActivity();
      if (!act) { send(res, 200, { ok: false, error: '还没有活动配置，请先建期' }); return; }
      const plan = simPlanOf(act, body.people || 400);
      send(res, 200, { ok: true, period: String(act.period || ''), plan });
      return;
    }

    if (path === '/api/sim/run' || path === '/sim/run') {
      const r = simRun(body.period, body);
      send(res, r.ok ? 200 : 400, r);
      return;
    }

    if (path === '/api/sim/commit' || path === '/sim/commit') {
      const r = simCommit(body.period);
      send(res, r.ok ? 200 : 400, r);
      return;
    }

    if (path === '/api/period/start' || path === '/workflow/start') {
      const p = String(body.period || '').trim();
      if (!/^\d{1,4}$/.test(p) || Number(p) <= 0) {
        send(res, 400, { ok: false, error: '期数必须是 1-4 位数字' });
        return;
      }
      const sd = String(body.start || '').slice(0, 10);
      const ed = String(body.end || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(sd) || !/^\d{4}-\d{2}-\d{2}$/.test(ed)) {
        send(res, 400, { ok: false, error: '起止日期格式应为 YYYY-MM-DD' });
        return;
      }
      if (sd > ed) {
        send(res, 400, { ok: false, error: '结束日期不能早于开始日期' });
        return;
      }
      const old = readActivity();
      if (old && Number(old.period) >= Number(p)) {
        send(res, 400, { ok: false, error: `第 ${p} 期不新于当前第 ${old.period} 期，请往后建` });
        return;
      }
      if (old) {
        try {
          fs.writeFileSync(path.join(DATA_DIR, `activity.${old.period}.bak.json`), JSON.stringify(old, null, 2));
        } catch (e) {}
      }
      const fresh = {
        period: p,
        start: `${sd}T00:00:00+08:00`,
        end: `${ed}T23:59:00+08:00`,
        minAmount: Number(body.minAmount) || (old && old.minAmount) || 999,
        peakAmount: Number(body.peakAmount) || (old && old.peakAmount) || 20000,
        maxDraws: Number(body.maxDraws) || (old && old.maxDraws) || 1,
        poolName: (old && old.poolName) || '进阶奖池',
        peakPoolName: (old && old.peakPoolName) || '巅峰奖池',
        prizes: [],
        peakPrizes: [],
      };
      if (Array.isArray(body.items) && body.items.length) {
        for (const it of body.items) {
          const row = {
            name: String(it.name || '').slice(0, 80),
            grade: String(it.grade || ''),
            stock: Number(it.stock) || STOCK_MAP[String(it.grade || '')] || 8,
            price: Number(it.price) || 0,
            img: it.img || '',
          };
          if (!row.name || !row.price) continue;
          if (String(row.grade).startsWith('巅峰')) fresh.peakPrizes.push(row);
          else fresh.prizes.push(row);
        }
      }
      let wrote = false;
      try {
        writeActivity(fresh);
        wrote = true;
      } catch (e) {
        wrote = false;
      }
      if (!wrote) {
        send(res, 500, { ok: false, error: '写入活动配置失败' });
        return;
      }
      const wf = readWorkflowFile(p) || { period: p, steps: {} };
      wf.updatedAt = new Date().toISOString();
      writeWorkflowFile(p, wf);
      send(res, 200, { ok: true, period: p, activity: fresh, state: workflowState(p) });
      return;
    }

    if (path === '/api/activity' || path === '/activity') {
      const key = String(req.headers['x-admin-key'] || '');
      if (!CFG.UNLOCK_PASSWORD || key !== CFG.UNLOCK_PASSWORD) {
        send(res, 401, { ok: false, error: '管理密钥不正确' });
        return;
      }
      const conf = (body && body.config) || null;
      if (!conf || typeof conf !== 'object') {
        send(res, 400, { ok: false, error: '缺少 config' });
        return;
      }
      writeActivity(conf);
      send(res, 200, { ok: true, saved: true, config: conf });
      return;
    }

    if (path === '/api/draw' || path === '/draw') {
      const act = readActivity();
      if (!act) { send(res, 503, { ok: false, error: '活动未配置，请先下发奖池' }); return; }

      const reject = (error, code) => send(res, 200, { ok: false, code, error });

      const rig = {
        requestId: String(body.requestId || ''),
        phone: String(body.phone || '').trim(),
        name: String(body.name || '').trim(),
        base: String(body.base || '').trim(),
        gonghao: String(body.gonghao || '').trim(),
        amount: num(body.amount),
        pool: body.pool === 'peak' ? 'peak' : 'normal',
      };
      const poolTag = rig.pool === 'peak' ? '巅峰' : '进阶';
      const poolNameText = rig.pool === 'peak' ? (act.peakPoolName || '巅峰奖池') : (act.poolName || '进阶奖池');
      const now = Date.now();

      if (!rig.requestId) return reject('缺少 requestId', 'bad_request');

      /* 同一次点击的重发（超时重试）：按 requestId 幂等，不再抽、不再写 */
      const prev = readRecords().find((r) => String(r.requestId || '') === rig.requestId);
      if (prev) {
        return send(res, 200, {
          ok: true,
          duplicate: true,
          period: prev.period || act.period,
          pool: prev.pool || poolTag,
          prize: { id: prev.prizeId || '', name: prev.prize || '', grade: prev.grade || '', image: imgOfName(prev.prize), remaining: null },
          drawn: 1,
          maxDraws: Number(act.maxDraws || 1),
        });
      }

      if (!/^1[3-9]\d{9}$/.test(rig.phone)) return reject('手机号格式不对', 'bad_phone');

      /* 每个手机号本期只能抽 maxDraws 次（服务端兜底，前端本机计数不可靠） */
      {
        const maxD = Number(act.maxDraws || 1);
        const samePhone = readRecords().filter(
          (r) => String(r.period || '') === String(act.period || '') && String(r.phone || '') === rig.phone,
        ).length;
        if (maxD > 0 && samePhone >= maxD) {
          return reject(`该手机号本期已抽过 ${maxD} 次，不能再抽`, 'repeat');
        }
      }

      const recs = readRecords();

      const dup = recs.find((r) => r.requestId && r.requestId === rig.requestId);
      if (dup) {
        return send(res, 200, {
          ok: true,
          idempotent: true,
          prize: { id: dup.prizeId || '', name: dup.prize || '', remaining: null },
          period: dup.period,
          pool: dup.pool,
        });
      }

      if (act.start && now < new Date(act.start).getTime()) return reject('活动还没开始', 'not_started');
      if (act.end && now > new Date(act.end).getTime()) return reject('抽奖已截止', 'closed');

      const samePeriod = recs.filter((r) => (r.period || '') === (act.period || ''));
      const used = samePeriod.filter((r) => r.phone === rig.phone).length;
      const maxDraws = Number(act.maxDraws || 1);
      if (used >= maxDraws) return reject(`该手机号本期已抽 ${used} 次，上限 ${maxDraws} 次`, 'quota');

      const threshold = rig.pool === 'peak'
        ? Number(act.peakAmount == null ? 20000 : act.peakAmount)
        : Number(act.minAmount == null ? 999 : act.minAmount);
      if (rig.amount < threshold) {
        return reject(`本单 ${rig.amount} 元，未达${poolTag}池 ${threshold} 元门槛后可抽`, 'amount');
      }

      const list = (rig.pool === 'peak' ? act.peakPrizes : act.prizes) || [];
      const issuedCount = (name) => samePeriod.filter((r) => (r.prize || '') === name).length;
      const avail = list.filter((p) => p.stock == null || p.stock - issuedCount(p.name) > 0);
      if (!avail.length) return reject('本期奖品已发完', 'empty');

      const totalProb = avail.reduce((sum, p) => sum + Math.max(0, Number(p.prob) || 0), 0);
      if (totalProb <= 0) return reject('奖池概率配置有误', 'prob');

      let rnd = Math.random() * totalProb;
      let picked = avail[avail.length - 1];
      for (const p of avail) {
        rnd -= Math.max(0, Number(p.prob) || 0);
        if (rnd <= 0) { picked = p; break; }
      }

      const remaining = picked.stock == null ? null : Math.max(0, picked.stock - (issuedCount(picked.name) + 1));
      const stamp = new Date(now);
      const pad = (n) => String(n).padStart(2, '0');
      const timeText = `${stamp.getFullYear()}-${pad(stamp.getMonth() + 1)}-${pad(stamp.getDate())} ${pad(stamp.getHours())}:${pad(stamp.getMinutes())}`;

      const record = {
        requestId: rig.requestId,
        period: act.period || '',
        pool: poolTag,
        poolName: poolNameText,
        prizeId: picked.id || '',
        prize: picked.name || '',
        option: picked.grade || '' ,
        name: rig.name,
        base: rig.base,
        phone: rig.phone,
        gonghao: rig.gonghao,
        amount: rig.amount,
        timeText,
        timeMs: now,
        source: 'server',
        verdict: 'pass',
      };
      appendRecord(record);
      const queued = enqueueFeishu(record, { auditStatus: 'pass', auditNote: '抽奖即时通过' });

      broadcast('pool', poolSnapshot(act));

      send(res, 200, {
        ok: true,
        feishuQueued: queued,
        prize: { id: picked.id || '', name: picked.name || '', grade: picked.grade || '', remaining, image: picked.img || picked.image || imgOfName(picked.name) },
        period: act.period,
        pool: poolTag,
        drawn: used + 1,
        maxDraws,
      });
      return;
    }

    if (path === '/api/verify-password' || path === '/verify-password') {
      const expect = CFG.UNLOCK_PASSWORD || '';
      if (!expect) {
        send(res, 500, { ok: false, error: '服务端未配置 UNLOCK_PASSWORD' });
        return;
      }
      const pass = String((body && body.password) || '').trim();
      if (pass === expect) send(res, 200, { ok: true });
      else send(res, 200, { ok: false, error: '密码不正确' });
      return;
    }

    if (path === '/api/materials' || path === '/materials') {
      const bearer = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
      const key = CFG.DEEPSEEK_API_KEY || bearer;
      if (!key) {
        send(res, 500, { ok: false, error: '没有可用的 DeepSeek Key：服务端未配置，请求头也没带' });
        return;
      }
      const upstream = await fetch(DEEPSEEK_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          model: body.model || CFG.DEFAULT_MODEL || 'deepseek-chat',
          messages: body.messages || [],
          temperature: typeof body.temperature === 'number' ? body.temperature : 0.3,
          stream: false,
        }),
      });
      const text = await upstream.text();
      res.writeHead(upstream.status, { ...CORS, 'Content-Type': 'application/json; charset=utf-8' });
      res.end(text);
      return;
    }

    if (path === '/api/audit' || path === '/audit') {
      const list = Array.isArray(body.records) ? body.records : [];
      const opts = auditOpts(body.options);
      const seenPhone = new Map();
      const seenPrize = new Map();
      const results = list.map((r) => ({ ...auditOne(r, opts, seenPhone, seenPrize), record: r }));
      send(res, 200, { ok: true, total: results.length, results });
      return;
    }

    if (path === '/api/sync' || path === '/sync') {
      const rec = body.record || body;
      appendRecord({ ...rec, receivedAt: new Date().toISOString() });
      const opts = auditOpts();
      const result = auditOne(rec, opts, new Map(), new Map());
      const queued = enqueueFeishu(rec, { auditStatus: result.verdict, auditNote: result.text });
      const err = queued ? '' : '飞书表未配置，记录只审核未入库';
      send(res, 200, {
        ok: true,
        stored: true,
        verdict: result.verdict,
        reasons: result.reasons,
        feishu: queued,
        feishuQueued: queued,
        warning: err,
      });
      return;
    }

    if (path === '/api/feishu/fields' || path === '/feishu/fields') {
      if (!feishuReady()) return send(res, 200, { ok: false, error: '飞书未配置' });
      try {
        const items = await listFields();
        return send(res, 200, { ok: true, fields: items.map((f) => ({ id: f.field_id, name: f.field_name, type: f.type })) });
      } catch (e) {
        return send(res, 200, { ok: false, error: String(e.message || e) });
      }
    }

    if (path === '/api/feishu/flush' || path === '/feishu/flush') {
      if (!feishuReady()) return send(res, 200, { ok: false, error: '飞书未配置' });
      const r = await flushFeishu();
      return send(res, 200, { ok: true, result: r, queue: queueSize() });
    }

    if (path === '/api/feishu/init' || path === '/feishu/init') {
      if (!feishuReady()) return send(res, 200, { ok: false, error: '飞书未配置：缺 app_id/app_secret/app_token/table_id' });
      try {
        const existing = await listFields();
        const have = new Set(existing.map((f) => f.field_name));
        const created = [];
        const failed = [];
        for (const [k, name] of FIELD_SPEC) {
          const col = (CFG.FEISHU_FIELD_MAP ? (safeJson(CFG.FEISHU_FIELD_MAP) || {})[k] : '') || name;
          if (have.has(col)) continue;
          try {
            await createField(col, k === 'amount' ? 2 : 1);
            created.push(col);
            have.add(col);
          } catch (e) {
            failed.push({ field: col, error: String(e.message || e) });
          }
        }
        const optional = ['审核备注'];
        for (const col of optional) {
          if (have.has(col)) continue;
          try { await createField(col, 1); created.push(col); } catch (e) { /* 备注列非必需，失败忽略 */ }
        }
        return send(res, 200, {
          ok: failed.length === 0,
          total: existing.length,
          created,
          failed,
          columns: [...new Set([...existing.map((f) => f.field_name), ...created])],
        });
      } catch (e) {
        return send(res, 200, { ok: false, error: String(e.message || e) });
      }
    }

    if (path === '/api/feishu/test' || path === '/feishu/test') {
      if (!feishuReady()) return send(res, 200, { ok: false, error: '飞书未配置：缺 app_id/app_secret/app_token/table_id' });
      const probe = {
        requestId: 'selftest-' + Date.now(),
        period: '自检',
        pool: '进阶',
        poolName: '自检奖池',
        prize: '自检测试奖品',
        option: '',
        name: '面包',
        base: '郑州',
        phone: '13800000000',
        gonghao: '',
        amount: 1000,
        timeText: new Date().toISOString().slice(0, 16).replace('T', ' '),
        timeMs: Date.now(),
        source: 'selftest',
        verdict: 'pass',
      };
      try {
        await writeRecord(probe, { auditStatus: 'pass', auditNote: '自检写入，可删除' });
        return send(res, 200, { ok: true, wrote: true, requestId: probe.requestId });
      } catch (e) {
        return send(res, 200, { ok: false, error: String(e.message || e) });
      }
    }

    send(res, 404, { ok: false, error: `unknown path ${path}` });
  } catch (e) {
    console.error('[err]', e);
    send(res, 500, { ok: false, error: String(e.message || e) });
  }
});

setInterval(() => { flushFeishu().catch(() => {}); }, 60 * 1000);

server.listen(PORT, HOST, () => {
  console.log(`[chongfen] listening on http://${HOST}:${PORT}`);
  console.log(`[chongfen] config=${CFG_FILE} deepseek=${Boolean(CFG.DEEPSEEK_API_KEY)} feishu=${feishuReady() ? 'ready' : 'not-configured'}`);
});
