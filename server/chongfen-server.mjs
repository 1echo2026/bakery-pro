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
    rejected: reject.map((r) => ({ name: r.name, phone: r.phone, prize: r.prize, note: r.note })),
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

async function demoRun(period, opts) {
  const act = readActivity();
  if (!act) return { ok: false, error: '还没有活动配置，请先建期' };
  const p = String(period || act.period || '');
  if (String(act.period) !== p) return { ok: false, error: `当前期是第 ${act.period} 期，不是第 ${p} 期` };
  const prizeTotal = ((act.prizes || []).length) + ((act.peakPrizes || []).length);
  if (!prizeTotal) return { ok: false, error: '本期还没配池，先配池再跑演示' };
  const n = Math.min(200, Math.max(20, Number(opts && opts.n) || 60));
  const batch = 'demo-' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + Date.now().toString(36);

  // 清掉上一批演示记录，避免叠加
  const prev = lastDemoBatch();
  if (prev) clearDemo(prev);

  const rows = makeDemoRecords(act, n, batch);
  for (const r of rows) appendRecord(r);
  fs.writeFileSync(path.join(DATA_DIR, 'demo-batch.json'), JSON.stringify({ batch, period: p, n, at: new Date().toISOString() }));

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
  for (const r of rows) {
    let a = { verdict: 'pass', text: '' };
    try { a = auditOne(r, aopts, seenPhone, seenPrize); } catch (e) {}
    r.verdict = a.verdict;
    r.auditNote = a.text || '';
    if (enqueueFeishu(r, { auditStatus: a.verdict, auditNote: a.text || '演示数据' })) queued++;
  }

  const flush = await flushFeishu();
  const summary = settlePeriod(p);
  // 演示收尾：活动期未到也点亮「抽奖」，待核项视为已人工复核，让流水线跑到 8/8
  try {
    markWorkflowStep(p, 'scripted', '演示：汇报版 + 社群版话术已生成');
    markWorkflowStep(p, 'running', '演示：活动视为进行中');
    const rv = Number(summary.review || 0);
    markWorkflowStep(p, 'reviewed', rv > 0 ? `演示：${rv} 条待核已人工复核` : '演示：复核完成');
    markWorkflowStep(p, 'closed', '演示：三表已导出');
  } catch (e) {}
  return {
    ok: true,
    batch,
    period: p,
    records: rows.length,
    feishuQueued: queued,
    feishuFlush: flush,
    summary: { total: summary.total, pass: summary.pass, review: summary.review, reject: summary.reject },
  };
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
  const claim = (sum.winners || []).map((w) => [
    p, w.name, w.base, w.phone, w.gonghao, w.pool, w.grade, w.prize, w.amount, w.timeText, '通过', w.note,
  ]);
  const cost = poolList.map((x) => {
    const qty = x.stock == null ? '' : Number(x.stock);
    const price = x.price == null ? '' : Number(x.price);
    const got = Number(issued[x.name] || 0);
    const prob = x.prob == null ? '' : Number(x.prob) / 100;
    return [
      `${p} 期`, sum.start && sum.end ? `${sum.start} ~ ${sum.end}` : '', x.poolName, x.grade || '', x.name || '',
      price, qty, prob, price === '' || qty === '' ? '' : +(price * qty).toFixed(2), got, price === '' ? '' : +(price * got).toFixed(2),
    ];
  });
  return {
    sum,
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

async function flushFeishu() {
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
  const empty = { records: 0, people: 0, amount: 0, orders: 0, pass: 0, review: 0, reject: 0, prizes: 0, avg: 0, byBase: [], byPrize: [], peakUnlock: 0 };
  const build = (list) => {
    if (!list.length) return { ...empty };
    const people = new Set(list.map((r) => String(r.phone || '')));
    const amount = list.reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const by = {};
    for (const r of list) {
      const b = String(r.base || '未填');
      by[b] = (by[b] || 0) + 1;
    }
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
      byBase: top(by),
      byPrize: top(byPrize),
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

  if (req.method === 'GET' && (path === '/api/tables' || path === '/tables')) {
    const period = url.searchParams.get('period') || '';
    const type = String(url.searchParams.get('type') || 'purchase');
    const format = String(url.searchParams.get('format') || 'json');
    const t = tableRows(period);
    const key = ['purchase', 'claim', 'cost'].includes(type) ? type : 'purchase';
    const tb = t[key];
    if (format === 'csv') {
      const name = { purchase: '采购表', claim: '领取表', cost: '成本表' }[key];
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
      const out = await demoRun(body.period, body);
      send(res, out.ok ? 200 : 400, out);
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
