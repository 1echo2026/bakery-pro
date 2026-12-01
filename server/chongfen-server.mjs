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

const CFG_FILE = process.env.ENV_FILE || '/etc/chongfen/env';
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1';
const DATA_DIR = process.env.DATA_DIR || '/var/lib/chongfen';
const REC_FILE = path.join(DATA_DIR, 'records.jsonl');
const ACT_FILE = path.join(DATA_DIR, 'activity.json');
const FSQ_FILE = path.join(DATA_DIR, 'feishu-queue.jsonl');
const FSS_FILE = path.join(DATA_DIR, 'feishu-sent.json');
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
  if (opts.start && day && day < opts.start) add('reject', `早于活动开始日（${day}）`);
  if (opts.end && day && day > opts.end) add('reject', `晚于活动结束日（${day}）`);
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
    if (k === 'pool' && typeof v === 'string') v = v.replace('奖池', '');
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
  });
  const j = await res.json();
  if (j.code !== 0) throw new Error(`写飞书失败：${j.msg || j.code}`);
  return j.data;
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
let lastFlush = { at: '', pushed: 0, failed: 0, error: '未开始' };

function enqueueFeishu(rec, extra) {
  if (!feishuReady()) return false;
  try {
    fs.appendFileSync(FSQ_FILE, JSON.stringify({ rec, extra: extra || {}, at: new Date().toISOString() }) + '\n');
  } catch (e) { return false; }
  flushFeishu().catch(() => {});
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
    const rest = [];
    const sent = readSent();
    let dead = false;
    for (const line of lines) {
      if (dead) { rest.push(line); continue; }
      let item;
      try { item = JSON.parse(line); } catch (e) { continue; }
      const rid = item.rec && item.rec.requestId;
      if (rid && sent.has(rid)) { pushed++; continue; }
      try {
        await writeRecord(item.rec, item.extra || {});
        if (rid) sent.add(rid);
        pushed++;
      } catch (e) {
        failed++; err = String(e.message || e);
        rest.push(line);
        dead = true; // 首个失败就停，避免整批重复打飞书
      }
    }
    writeSent(sent);
    try { fs.writeFileSync(FSQ_FILE, rest.length ? rest.join('\n') + '\n' : ''); } catch (e) {}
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

  if (req.method === 'GET' && (path === '/api/pool' || path === '/pool')) {
    const act0 = readActivity();
    if (!act0) { send(res, 200, { ok: false, error: '活动未配置' }); return; }
    send(res, 200, { ok: true, pool: poolSnapshot(act0) });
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
      if (!/^1[3-9]\d{9}$/.test(rig.phone)) return reject('手机号格式不对', 'bad_phone');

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
        option: '',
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
        prize: { id: picked.id || '', name: picked.name || '', remaining, image: picked.img || picked.image || '' },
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
