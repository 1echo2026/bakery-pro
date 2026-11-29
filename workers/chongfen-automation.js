// 宠粉活动自动化中转（Cloudflare Worker）
//
// 一条 Worker 干三件事：
//   POST /sync      抽奖页每次中奖都把记录发过来 → 跑审核规则 → 写入飞书多维表（带审核结论）
//   POST /audit     只审核不写表，拿回结论（工作台「自动化」页可直接调）
//   POST /materials 用 DeepSeek 生成当期素材（社群话术 / 转盘配置 / 采购提醒）
//
// 环境变量（Settings → Variables and Secrets）：
//   DEEPSEEK_API_KEY     DeepSeek 密钥（素材生成用）
//   FEISHU_APP_ID        飞书自建应用 App ID（写表用）
//   FEISHU_APP_SECRET    飞书自建应用 App Secret
//   FEISHU_APP_TOKEN     多维表 app_token（表格 URL 里 /base/ 后面那段）
//   FEISHU_TABLE_ID      表 table_id（URL 里 table= 后面那段）
//   FEISHU_FIELD_MAP     可选，JSON 映射，把内部字段名对上飞书列名，
//                        例如 {"prize":"奖品","timeText":"中奖时间","verdict":"审核结论"}
//   ALLOW_ORIGIN         可选，默认 *
//
// 前端怎么接：
//   抽奖后台把「同步地址」填成 https://你的worker域名/sync，同步密钥随意设一个值（会原样带过来）
//   工作台「设置」里大模型接口地址填 https://你的worker域名/materials

const DEEPSEEK_URL = 'https://api.deepseek.com/v1/chat/completions';
const FEISHU_HOST = 'https://open.feishu.cn';

// ===== 审核规则（与前端 src/utils/auditRules.ts 同口径）=====
const BASES = ['郑州', '武汉', '成都', '西安', '北京', '新乡', '合肥'];

function num(v) {
  const s = String(v == null ? '' : v).replace(/[^\d.\-]/g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

function dayOf(r) {
  const t = String(r.timeText || '');
  const m = t.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  if (r.timeMs) {
    const d = new Date(Number(r.timeMs));
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  }
  return '';
}

// 单条审核：服务端没有历史记录，所以「同号重复」依赖飞书表里已有数据，见 auditWithTable
function auditOne(r, opts, seenPhone, seenPrize) {
  const reasons = [];
  let reject = false;
  let review = false;
  const add = (lv, msg) => {
    reasons.push(msg);
    if (lv === 'reject') reject = true;
    if (lv === 'review') review = true;
  };

  if (!String(r.name || '').trim()) add('reject', '缺少姓名');
  if (!String(r.base || '').trim()) add('reject', '缺少基地');
  if (!String(r.phone || '').trim()) add('reject', '缺少手机号');
  if (!String(r.gonghao || '').trim()) add('reject', '缺少工号');

  const phone = String(r.phone || '').trim();
  if (phone && !/^1[3-9]\d{9}$/.test(phone)) add('reject', `手机号格式异常：${phone}`);
  const base = String(r.base || '').trim();
  if (base && !BASES.includes(base)) add('reject', `基地不在名单内：${base}`);

  const day = dayOf(r);
  if (opts.start && day && day < opts.start) add('reject', `早于活动开始日（${day}）`);
  if (opts.end && day && day > opts.end) add('reject', `晚于活动结束日（${day}）`);
  if (!day) add('review', '缺少中奖时间');

  const used = seenPhone.get(phone) || 0;
  if (phone && used >= opts.maxDraws) add('reject', `同一手机号本期已中奖 ${used} 次，超过 ${opts.maxDraws} 次`);

  const amount = num(r.amount);
  const pool = String(r.pool || '');
  if (/巅峰/.test(pool)) {
    if (amount < opts.peakAmount) add('review', `巅峰池要求 ${opts.peakAmount} 元，本单 ${amount} 元`);
  } else if (amount < opts.minAmount) {
    add('review', `进阶池要求 ${opts.minAmount} 元，本单 ${amount} 元`);
  }

  const prize = String(r.prize || '').trim();
  if (prize && opts.stock && Object.prototype.hasOwnProperty.call(opts.stock, prize)) {
    const got = (seenPrize.get(prize) || 0) + 1;
    if (got > opts.stock[prize]) add('review', `「${prize}」已发 ${got} 份，超库存 ${opts.stock[prize]}`);
  }
  if (/谢谢参与/.test(prize)) add('reject', '谢谢参与不入兑奖名单');

  const verdict = reject ? 'reject' : review ? 'review' : 'pass';
  const text = reasons.join('；') || '全部规则通过';
  return { verdict, reasons, text };
}

const DEFAULT_OPTS = { start: '', end: '', minAmount: 999, peakAmount: 20000, maxDraws: 1 };

function optsFromEnv(env) {
  const o = { ...DEFAULT_OPTS };
  if (env.AUDIT_START) o.start = env.AUDIT_START;
  if (env.AUDIT_END) o.end = env.AUDIT_END;
  if (env.AUDIT_MIN_AMOUNT) o.minAmount = Number(env.AUDIT_MIN_AMOUNT);
  if (env.AUDIT_PEAK_AMOUNT) o.peakAmount = Number(env.AUDIT_PEAK_AMOUNT);
  if (env.AUDIT_MAX_DRAWS) o.maxDraws = Number(env.AUDIT_MAX_DRAWS);
  return o;
}

// ===== 飞书：取 token / 写记录 =====
let tokenCache = { token: '', expire: 0 };

async function tenantToken(env) {
  if (tokenCache.token && Date.now() < tokenCache.expire) return tokenCache.token;
  const res = await fetch(`${FEISHU_HOST}/open-apis/auth/v3/tenant_access_token/internal`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ app_id: env.FEISHU_APP_ID, app_secret: env.FEISHU_APP_SECRET }),
  });
  const j = await res.json();
  if (j.code !== 0) throw new Error(`飞书取 token 失败：${j.msg || j.code}`);
  tokenCache = { token: j.tenant_access_token, expire: Date.now() + (j.expire - 60) * 1000 };
  return tokenCache.token;
}

function mapFields(record, env, extra) {
  const map = env.FEISHU_FIELD_MAP ? JSON.parse(env.FEISHU_FIELD_MAP) : {};
  const fields = {};
  Object.keys(record).forEach((k) => {
    const name = map[k] || k;
    const v = record[k];
    if (v === undefined || v === null || v === '') return;
    fields[name] = typeof v === 'number' ? v : String(v);
  });
  Object.keys(extra).forEach((k) => {
    const name = map[k] || k;
    fields[name] = extra[k];
  });
  return fields;
}

async function writeRecord(fields, env) {
  const token = await tenantToken(env);
  const url = `${FEISHU_HOST}/open-apis/bitable/v1/apps/${env.FEISHU_APP_TOKEN}/tables/${env.FEISHU_TABLE_ID}/records`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ fields }),
  });
  const j = await res.json();
  if (j.code !== 0) throw new Error(`写飞书失败：${j.msg || j.code}`);
  return j.data;
}

// ===== 入口 =====
export default {
  async fetch(request, env) {
    const cors = {
      'Access-Control-Allow-Origin': env.ALLOW_ORIGIN || '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    };
    const json = (data, status = 200) =>
      new Response(JSON.stringify(data), {
        status,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'POST') return json({ ok: false, error: 'method not allowed' }, 405);

    const path = new URL(request.url).pathname.replace(/\/$/, '') || '/';
    let body;
    try {
      body = await request.json();
    } catch (e) {
      return json({ ok: false, error: 'invalid json' }, 400);
    }

    // 1) 抽奖页同步：审核 + 写表
    if (path === '/sync' || path === '/') {
      const rec = body.record || body;
      const opts = optsFromEnv(env);
      const res = auditOne(rec, opts, new Map(), new Map());
      let wrote = false;
      let err = '';
      if (env.FEISHU_APP_TOKEN && env.FEISHU_TABLE_ID && env.FEISHU_APP_ID) {
        try {
          await writeRecord(
            mapFields(rec, env, { auditStatus: res.verdict, auditNote: res.text }),
            env,
          );
          wrote = true;
        } catch (e) {
          err = String(e.message || e);
        }
      } else {
        err = '飞书表未配置，记录只做了审核没有入库';
      }
      return json({ ok: wrote || !err, verdict: res.verdict, reasons: res.reasons, wrote, error: err });
    }

    // 2) 批量审核（不写表），供工作台「自动化」页调用
    if (path === '/audit') {
      const list = Array.isArray(body.records) ? body.records : [];
      const opts = { ...optsFromEnv(env), ...(body.options || {}) };
      const seenPhone = new Map();
      const seenPrize = new Map();
      const results = list.map((r) => {
        const res = auditOne(r, opts, seenPhone, seenPrize);
        seenPhone.set(String(r.phone || ''), (seenPhone.get(String(r.phone || '')) || 0) + 1);
        const pz = String(r.prize || '').trim();
        if (pz) seenPrize.set(pz, (seenPrize.get(pz) || 0) + 1);
        return { ...res, record: r };
      });
      return json({ ok: true, total: results.length, results });
    }

    // 3) 素材生成
    if (path === '/materials') {
      if (!env.DEEPSEEK_API_KEY) return json({ ok: false, error: '缺少 DEEPSEEK_API_KEY' }, 500);
      const up = await fetch(DEEPSEEK_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${env.DEEPSEEK_API_KEY}`,
        },
        body: JSON.stringify({
          model: body.model || 'deepseek-chat',
          temperature: 0.4,
          messages: body.messages || [],
        }),
      });
      const data = await up.text();
      return new Response(data, { status: up.status, headers: { ...cors, 'Content-Type': 'application/json' } });
    }

    return json({ ok: false, error: `unknown path ${path}` }, 404);
  },
};
