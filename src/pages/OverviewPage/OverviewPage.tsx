import { AGENT_SYSTEM_PROMPT, AGENT_SCENES, AGENT_SCENE_PROMPTS } from '@/data/agentPrompt';
import { auditRecords, summarize, toCsv, DEFAULT_AUDIT_OPTIONS, type RawRecord, type AuditResult } from '@/utils/auditRules';
import '@/styles/bakery.css';
import avatarImg from '@/assets/desserts/png/avatar.png';
import day1Img from '@/assets/desserts/png/day1.png';
import day2Img from '@/assets/desserts/png/day2.png';
import day3Img from '@/assets/desserts/png/day3.png';
import day4Img from '@/assets/desserts/png/day4.png';
import day5Img from '@/assets/desserts/png/day5.png';
import day6Img from '@/assets/desserts/png/day6.png';
import day7Img from '@/assets/desserts/png/day7.png';

// ===== 纯静态版原生 shim（替换平台 SDK）=====
const NS = 'bakery';
const scopedStorage = {
  getItem: (k: string) => localStorage.getItem(`${NS}:${k}`),
  setItem: (k: string, v: string) => localStorage.setItem(`${NS}:${k}`, v),
  removeItem: (k: string) => localStorage.removeItem(`${NS}:${k}`),
};
const logger = {
  error: (...a: unknown[]) => console.error(...a),
  info: (...a: unknown[]) => console.info(...a),
  warn: (...a: unknown[]) => console.warn(...a),
};
function UniversalLink({ to, className, children, ...rest }: any) {
  return (
    <a href={to ?? '#'} className={className} {...rest}>
      {children}
    </a>
  );
}
import { Image } from '@/components/ui/image';
import { toast } from 'sonner';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';

const BRAND_IMG = 'data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%20128%20128%22%20width%3D%22128%22%20height%3D%22128%22%3E%20%3Cg%3E%20%3Cellipse%20cx%3D%2264%22%20cy%3D%22112%22%20rx%3D%2234%22%20ry%3D%225%22%20fill%3D%22%23e8d3b4%22%20opacity%3D%22.55%22%2F%3E%20%3C%21--%20%E5%8E%A8%E5%B8%88%E5%B8%BD%20--%3E%20%3Cellipse%20cx%3D%2264%22%20cy%3D%2230%22%20rx%3D%2222%22%20ry%3D%2217%22%20fill%3D%22%23fffaf2%22%2F%3E%20%3Cellipse%20cx%3D%2247%22%20cy%3D%2236%22%20rx%3D%2213%22%20ry%3D%2211%22%20fill%3D%22%23fffaf2%22%2F%3E%20%3Cellipse%20cx%3D%2281%22%20cy%3D%2236%22%20rx%3D%2213%22%20ry%3D%2211%22%20fill%3D%22%23fffaf2%22%2F%3E%20%3Crect%20x%3D%2244%22%20y%3D%2242%22%20width%3D%2240%22%20height%3D%2212%22%20rx%3D%224%22%20fill%3D%22%23f7e7d0%22%2F%3E%20%3C%21--%20%E9%9D%A2%E5%8C%85%E4%BD%93%20--%3E%20%3Cpath%20d%3D%22M34%2056%20Q34%2044%2050%2044%20H78%20Q94%2044%2094%2056%20V96%20Q94%20108%2082%20108%20H46%20Q34%20108%2034%2096%20Z%22%20fill%3D%22%23f0b96a%22%2F%3E%20%3Cpath%20d%3D%22M40%2058%20Q40%2050%2051%2050%20H77%20Q88%2050%2088%2058%20V94%20Q88%20102%2079%20102%20H49%20Q40%20102%2040%2094%20Z%22%20fill%3D%22%23fbe3bd%22%2F%3E%20%3C%21--%20%E7%9C%BC%E7%9D%9B%20--%3E%20%3Ccircle%20cx%3D%2254%22%20cy%3D%2270%22%20r%3D%223.2%22%20fill%3D%22%235b3d22%22%2F%3E%20%3Ccircle%20cx%3D%2274%22%20cy%3D%2270%22%20r%3D%223.2%22%20fill%3D%22%235b3d22%22%2F%3E%20%3Ccircle%20cx%3D%2255.2%22%20cy%3D%2268.9%22%20r%3D%221.1%22%20fill%3D%22%23fff%22%2F%3E%20%3Ccircle%20cx%3D%2275.2%22%20cy%3D%2268.9%22%20r%3D%221.1%22%20fill%3D%22%23fff%22%2F%3E%20%3C%21--%20%E8%85%AE%E7%BA%A2%20--%3E%20%3Cellipse%20cx%3D%2246%22%20cy%3D%2280%22%20rx%3D%225%22%20ry%3D%223.4%22%20fill%3D%22%23f7a8a0%22%20opacity%3D%22.75%22%2F%3E%20%3Cellipse%20cx%3D%2282%22%20cy%3D%2280%22%20rx%3D%225%22%20ry%3D%223.4%22%20fill%3D%22%23f7a8a0%22%20opacity%3D%22.75%22%2F%3E%20%3C%21--%20%E5%BE%AE%E7%AC%91%20--%3E%20%3Cpath%20d%3D%22M57%2079%20Q64%2086%2071%2079%22%20stroke%3D%22%235b3d22%22%20stroke-width%3D%222%22%20fill%3D%22none%22%20stroke-linecap%3D%22round%22%2F%3E%20%3C%2Fg%3E%20%3C%2Fsvg%3E';
const DONUT_IMG = 'data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%20128%20128%22%20width%3D%22128%22%20height%3D%22128%22%3E%20%3Cellipse%20cx%3D%2264%22%20cy%3D%22112%22%20rx%3D%2230%22%20ry%3D%224.5%22%20fill%3D%22%23e8d3b4%22%20opacity%3D%22.5%22%2F%3E%20%3Ccircle%20cx%3D%2264%22%20cy%3D%2264%22%20r%3D%2244%22%20fill%3D%22%23e6a34a%22%2F%3E%20%3Ccircle%20cx%3D%2264%22%20cy%3D%2264%22%20r%3D%2238%22%20fill%3D%22%23f8d9a8%22%2F%3E%20%3Cpath%20d%3D%22M64%2026%20a38%2038%200%201%201%20-.1%200%20Z%22%20fill%3D%22%23f792a9%22%2F%3E%20%3Cpath%20d%3D%22M64%2030%20a34%2034%200%201%201%20-.1%200%20Z%22%20fill%3D%22%23fba8bc%22%2F%3E%20%3C%21--%20%E7%B3%96%E9%92%88%20--%3E%20%3Cg%20fill%3D%22none%22%20stroke-linecap%3D%22round%22%20stroke-width%3D%224%22%3E%20%3Cpath%20d%3D%22M46%2044%20l6%205%22%20stroke%3D%22%23fff6e2%22%2F%3E%3Cpath%20d%3D%22M78%2038%20l-4%207%22%20stroke%3D%22%23ffe36e%22%2F%3E%20%3Cpath%20d%3D%22M96%2056%20l-8%202%22%20stroke%3D%22%239fe0d8%22%2F%3E%3Cpath%20d%3D%22M40%2070%20l-7%20-2%22%20stroke%3D%22%23ffe36e%22%2F%3E%20%3Cpath%20d%3D%22M52%2092%20l2%20-8%22%20stroke%3D%22%23fff6e2%22%2F%3E%3Cpath%20d%3D%22M82%2092%20l-4%20-7%22%20stroke%3D%22%239fe0d8%22%2F%3E%20%3Cpath%20d%3D%22M100%2076%20l-8%20-3%22%20stroke%3D%22%23fff6e2%22%2F%3E%20%3C%2Fg%3E%20%3C%21--%20%E4%B8%AD%E9%97%B4%E6%B4%9E%20--%3E%20%3Ccircle%20cx%3D%2264%22%20cy%3D%2264%22%20r%3D%2217%22%20fill%3D%22%23fff8ec%22%2F%3E%20%3Ccircle%20cx%3D%2264%22%20cy%3D%2264%22%20r%3D%2217%22%20fill%3D%22%23f3ddba%22%20opacity%3D%22.55%22%2F%3E%20%3C%21--%20%E7%9C%BC%E7%9D%9B%EF%BC%88%E5%9C%A8%E6%B4%9E%E7%9A%84%E4%B8%8A%E6%96%B9%E7%B3%96%E9%9C%9C%E4%B8%8A%EF%BC%89%20--%3E%20%3Ccircle%20cx%3D%2255%22%20cy%3D%2252%22%20r%3D%222.6%22%20fill%3D%22%237a4b2a%22%2F%3E%20%3Ccircle%20cx%3D%2273%22%20cy%3D%2252%22%20r%3D%222.6%22%20fill%3D%22%237a4b2a%22%2F%3E%20%3Cpath%20d%3D%22M59%2059%20Q64%2063%2069%2059%22%20stroke%3D%22%237a4b2a%22%20stroke-width%3D%221.8%22%20fill%3D%22none%22%20stroke-linecap%3D%22round%22%2F%3E%20%3Cellipse%20cx%3D%2248%22%20cy%3D%2258%22%20rx%3D%224%22%20ry%3D%222.6%22%20fill%3D%22%23ff9fae%22%20opacity%3D%22.7%22%2F%3E%20%3Cellipse%20cx%3D%2280%22%20cy%3D%2258%22%20rx%3D%224%22%20ry%3D%222.6%22%20fill%3D%22%23ff9fae%22%20opacity%3D%22.7%22%2F%3E%20%3C%2Fsvg%3E';
const CAKE_IMG = 'data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%20128%20128%22%20width%3D%22128%22%20height%3D%22128%22%3E%20%3Cellipse%20cx%3D%2264%22%20cy%3D%22114%22%20rx%3D%2230%22%20ry%3D%224.5%22%20fill%3D%22%23e8d3b4%22%20opacity%3D%22.5%22%2F%3E%20%3C%21--%20%E7%BA%B8%E6%9D%AF%20--%3E%20%3Cpath%20d%3D%22M42%2072%20H86%20L80%20110%20H48%20Z%22%20fill%3D%22%23f0c387%22%2F%3E%20%3Cpath%20d%3D%22M46%2072%20H54%20L52%20110%20H48%20Z%22%20fill%3D%22%23e2ac6c%22%20opacity%3D%22.7%22%2F%3E%20%3Cpath%20d%3D%22M70%2072%20H78%20L79%20110%20H73%20Z%22%20fill%3D%22%23e2ac6c%22%20opacity%3D%22.7%22%2F%3E%20%3C%21--%20%E5%A5%B6%E6%B2%B9%20--%3E%20%3Cellipse%20cx%3D%2264%22%20cy%3D%2270%22%20rx%3D%2226%22%20ry%3D%2214%22%20fill%3D%22%23bfe3f7%22%2F%3E%20%3Cpath%20d%3D%22M38%2070%20Q40%2052%2052%2050%20Q56%2040%2064%2042%20Q70%2032%2076%2044%20Q88%2046%2090%2062%20Q92%2070%2086%2074%20H42%20Q36%2074%2038%2070%20Z%22%20fill%3D%22%23d4ecfa%22%2F%3E%20%3Ccircle%20cx%3D%2252%22%20cy%3D%2258%22%20r%3D%229%22%20fill%3D%22%23e3f3fd%22%2F%3E%20%3Ccircle%20cx%3D%2268%22%20cy%3D%2250%22%20r%3D%2211%22%20fill%3D%22%23e3f3fd%22%2F%3E%20%3Ccircle%20cx%3D%2280%22%20cy%3D%2260%22%20r%3D%228%22%20fill%3D%22%23e3f3fd%22%2F%3E%20%3C%21--%20%E8%8D%89%E8%8E%93%20--%3E%20%3Cpath%20d%3D%22M64%2024%20Q74%2026%2074%2036%20Q74%2046%2064%2048%20Q54%2046%2054%2036%20Q54%2026%2064%2024%20Z%22%20fill%3D%22%23f1636e%22%2F%3E%20%3Cpath%20d%3D%22M64%2024%20L58%2018%20M64%2024%20L64%2016%20M64%2024%20L70%2018%22%20stroke%3D%22%235aa15e%22%20stroke-width%3D%223.5%22%20stroke-linecap%3D%22round%22%2F%3E%20%3Cg%20fill%3D%22%23ffe9c9%22%3E%3Ccircle%20cx%3D%2260%22%20cy%3D%2233%22%20r%3D%221.2%22%2F%3E%3Ccircle%20cx%3D%2268%22%20cy%3D%2232%22%20r%3D%221.2%22%2F%3E%3Ccircle%20cx%3D%2264%22%20cy%3D%2238%22%20r%3D%221.2%22%2F%3E%3Ccircle%20cx%3D%2262%22%20cy%3D%2242%22%20r%3D%221.2%22%2F%3E%3Ccircle%20cx%3D%2267%22%20cy%3D%2241%22%20r%3D%221.2%22%2F%3E%3C%2Fg%3E%20%3C%21--%20%E7%AC%91%E8%84%B8%20--%3E%20%3Ccircle%20cx%3D%2257%22%20cy%3D%2268%22%20r%3D%222.4%22%20fill%3D%22%235b3d22%22%2F%3E%20%3Ccircle%20cx%3D%2271%22%20cy%3D%2268%22%20r%3D%222.4%22%20fill%3D%22%235b3d22%22%2F%3E%20%3Cpath%20d%3D%22M60%2074%20Q64%2078%2068%2074%22%20stroke%3D%22%235b3d22%22%20stroke-width%3D%221.8%22%20fill%3D%22none%22%20stroke-linecap%3D%22round%22%2F%3E%20%3Cellipse%20cx%3D%2250%22%20cy%3D%2274%22%20rx%3D%223.6%22%20ry%3D%222.4%22%20fill%3D%22%23f9a7a7%22%20opacity%3D%22.7%22%2F%3E%20%3Cellipse%20cx%3D%2278%22%20cy%3D%2274%22%20rx%3D%223.6%22%20ry%3D%222.4%22%20fill%3D%22%23f9a7a7%22%20opacity%3D%22.7%22%2F%3E%20%3C%2Fsvg%3E';
const CROISSANT_IMG = 'data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%20128%20128%22%20width%3D%22128%22%20height%3D%22128%22%3E%20%3Cellipse%20cx%3D%2264%22%20cy%3D%22108%22%20rx%3D%2234%22%20ry%3D%224.5%22%20fill%3D%22%23e8d3b4%22%20opacity%3D%22.5%22%2F%3E%20%3C%21--%20%E7%89%9B%E8%A7%92%E5%8C%85%E4%B8%BB%E4%BD%93%20--%3E%20%3Cpath%20d%3D%22M22%2084%20Q18%2062%2034%2056%20Q44%2052%2050%2062%20Q54%2050%2064%2050%20Q74%2050%2078%2062%20Q84%2052%2094%2056%20Q110%2062%20106%2084%20Q102%2098%2086%2096%20H42%20Q26%2098%2022%2084%20Z%22%20fill%3D%22%23e8a94f%22%2F%3E%20%3Cpath%20d%3D%22M30%2082%20Q26%2066%2036%2061%20Q44%2058%2048%2066%20Q52%2058%2064%2058%20Q76%2058%2080%2066%20Q84%2058%2092%2061%20Q102%2066%2098%2082%20Q94%2092%2082%2091%20H46%20Q34%2092%2030%2082%20Z%22%20fill%3D%22%23f6c67a%22%2F%3E%20%3C%21--%20%E9%85%A5%E7%9A%AE%E7%BA%B9%20--%3E%20%3Cg%20stroke%3D%22%23d9973d%22%20stroke-width%3D%222.4%22%20fill%3D%22none%22%20stroke-linecap%3D%22round%22%20opacity%3D%22.85%22%3E%20%3Cpath%20d%3D%22M50%2062%20Q53%2074%2051%2089%22%2F%3E%20%3Cpath%20d%3D%22M64%2058%20Q64%2074%2064%2090%22%2F%3E%20%3Cpath%20d%3D%22M78%2062%20Q75%2074%2077%2089%22%2F%3E%20%3C%2Fg%3E%20%3C%21--%20%E7%9C%BC%E7%9D%9B%20--%3E%20%3Ccircle%20cx%3D%2255%22%20cy%3D%2274%22%20r%3D%222.8%22%20fill%3D%22%236b4425%22%2F%3E%20%3Ccircle%20cx%3D%2273%22%20cy%3D%2274%22%20r%3D%222.8%22%20fill%3D%22%236b4425%22%2F%3E%20%3Ccircle%20cx%3D%2256%22%20cy%3D%2273%22%20r%3D%221%22%20fill%3D%22%23fff%22%2F%3E%20%3Ccircle%20cx%3D%2274%22%20cy%3D%2273%22%20r%3D%221%22%20fill%3D%22%23fff%22%2F%3E%20%3Cpath%20d%3D%22M59%2080%20Q64%2084%2069%2080%22%20stroke%3D%22%236b4425%22%20stroke-width%3D%221.9%22%20fill%3D%22none%22%20stroke-linecap%3D%22round%22%2F%3E%20%3Cellipse%20cx%3D%2248%22%20cy%3D%2280%22%20rx%3D%224.2%22%20ry%3D%222.6%22%20fill%3D%22%23f79c8c%22%20opacity%3D%22.7%22%2F%3E%20%3Cellipse%20cx%3D%2280%22%20cy%3D%2280%22%20rx%3D%224.2%22%20ry%3D%222.6%22%20fill%3D%22%23f79c8c%22%20opacity%3D%22.7%22%2F%3E%20%3C%2Fsvg%3E';

// ================== 常量 ==================
const ALL_BASE_CITIES = ['郑州', '武汉', '成都', '西安', '北京', '新乡', '合肥'] as const;
type BaseCity = (typeof ALL_BASE_CITIES)[number];

const PEAK_LEVELS = ['一等奖', '二等奖', '三等奖', '四等奖'] as const;
const ADVANCED_LEVELS = ['进阶一等奖', '进阶二等奖', '进阶三等奖', '进阶四等奖'] as const;

const STORAGE_KEY = 'bakery:activities';
const TASK_SEEN_KEY = 'bakery:task-seen-date';
const TASK_DONE_KEY = 'bakery:task-done';


// ================== 每周例行任务 ==================
const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;

interface DailyTask {
  day: number; // 0=周日 ... 6=周六
  name: string;
  icon: string;
  tasks: string[];
  isRest?: boolean;
}

const WEEKLY_TASKS: DailyTask[] = [
  {
    day: 1,
    name: '周一',
    icon: day1Img,
    tasks: [
      '会议室×2',
      '宠粉选品',
      '每周 TODO',
      '策略更新',
      '例子总结（下班之前）',
      '活动选品文字版和图片',
    ],
  },
  {
    day: 2,
    name: '周二',
    icon: day2Img,
    tasks: ['宠粉海报', '奖池', '链接制作', '奖池拼图'],
  },
  {
    day: 3,
    name: '周三',
    icon: day3Img,
    tasks: ['宠粉初审（记得审没抽奖的！）', '例子切期', '刷活动ID'],
  },
  {
    day: 4,
    name: '周四',
    icon: day4Img,
    tasks: ['宠粉终审', '宠粉公布', '新的宠粉发布'],
  },
  { day: 5, name: '周五', icon: day5Img, tasks: [], isRest: true },
  { day: 6, name: '周六', icon: day6Img, tasks: [], isRest: true },
  {
    day: 0,
    name: '周日',
    icon: day7Img,
    tasks: ['奖品邮寄', '浪花中期审核', '每周话术', '宠粉日总结'],
  },
];

function getTodayTasks(list: DailyTask[]): DailyTask {
  const d = new Date().getDay();
  return list.find((t) => t.day === d) || list[1];
}

const WEEKLY_TASKS_KEY = 'weekly-tasks';

/* 每期任务可增删改，存本机，默认值来自上面写死的那份 */
function loadWeeklyTasks(): DailyTask[] {
  const fallback = () => WEEKLY_TASKS.map((d) => ({ ...d, tasks: [...d.tasks] }));
  try {
    const raw = scopedStorage.getItem(WEEKLY_TASKS_KEY);
    if (!raw) return fallback();
    const parsed = JSON.parse(raw) as Partial<DailyTask>[];
    if (!Array.isArray(parsed) || !parsed.length) return fallback();
    const byDay = new Map<number, Partial<DailyTask>>();
    parsed.forEach((p) => {
      if (p && typeof p.day === 'number') byDay.set(p.day, p);
    });
    return WEEKLY_TASKS.map((base) => {
      const hit = byDay.get(base.day);
      if (!hit) return { ...base, tasks: [...base.tasks] };
      const tasks = Array.isArray(hit.tasks)
        ? hit.tasks.map((t) => String(t).trim()).filter(Boolean)
        : [...base.tasks];
      return {
        day: base.day,
        name: hit.name || base.name,
        icon: base.icon,
        isRest: tasks.length > 0 ? false : !!hit.isRest,
        tasks,
      };
    });
  } catch (e) {
    logger.error('loadWeeklyTasks failed:', String(e));
    return fallback();
  }
}

function saveWeeklyTasks(list: DailyTask[]) {
  try {
    scopedStorage.setItem(
      WEEKLY_TASKS_KEY,
      JSON.stringify(list.map((d) => ({ day: d.day, name: d.name, tasks: d.tasks, isRest: !!d.isRest }))),
    );
  } catch (e) {
    logger.error('saveWeeklyTasks failed:', String(e));
  }
}

function getTodayDateKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

// ================== 类型 ==================
interface ActivityRecord {
  id: string;
  period: number; // 期数，数字
  date: string; // YYYY.MM.DD
  bases: BaseCity[];
  peakPrizes: string[]; // 4 个
  advancedPrizes: Array<{ a: string; b: string }>; // 4 组二选一
  goldenBlindBox: string;
  status: '已发布' | '审核中' | '需修正';
}

// ================== 自定义链接 ==================
const LINK_KEY = 'bakery:custom-links';

interface CustomLink {
  id: string;
  name: string;
  url: string;
  icon: string;
  day: number; // 1=周一 … 5=周五, 6=周六, 0=周日
}

// 侧边栏按 周一→周日 排序
const SIDE_DAYS = [1, 2, 3, 4, 5, 6, 0] as const;
const SIDE_DAY_NAME: Record<number, string> = {
  1: '周一', 2: '周二', 3: '周三', 4: '周四', 5: '周五', 6: '周六', 0: '周日',
};

// ================== 接口配置：云服务器 & 大模型 ==================
const API_KEY = 'bakery:api-config';

interface ApiConfig {
  serverUrl: string;
  modelEndpoint: string;
  modelName: string;
  apiKey: string;
}

const SERVER_BASE = 'http://47.93.143.106';
// 默认走自建服务端代理（Key 存在服务器 env，不进浏览器）
const EMPTY_API_CONFIG: ApiConfig = {
  serverUrl: SERVER_BASE,
  modelEndpoint: `${SERVER_BASE}/api/materials`,
  modelName: 'deepseek-chat',
  apiKey: '',
};

function loadApiConfig(): ApiConfig {
  try {
    const raw = scopedStorage.getItem(API_KEY);
    if (!raw) return { ...EMPTY_API_CONFIG };
    const parsed = JSON.parse(raw) as Partial<ApiConfig>;
    return {
      serverUrl: String(parsed.serverUrl ?? '') || EMPTY_API_CONFIG.serverUrl,
      modelEndpoint: String(parsed.modelEndpoint ?? '') || EMPTY_API_CONFIG.modelEndpoint,
      modelName: String(parsed.modelName ?? '') || EMPTY_API_CONFIG.modelName,
      apiKey: String(parsed.apiKey ?? ''),
    };
  } catch (e) {
    logger.error('loadApiConfig failed:', String(e));
    return { ...EMPTY_API_CONFIG };
  }
}

// 清掉粘贴时混入的全角字符/空格/零宽字符，避免 fetch 请求头报 non ISO-8859-1
const cleanKey = (raw: string) => raw.replace(/[^\x21-\x7e]/g, '');

function maskValue(v: string): string {
  const t = v.trim();
  if (!t) return '';
  if (t.length <= 12) return '••••••';
  const head = t.slice(0, t.startsWith('http') ? 12 : 4);
  const tail = t.slice(-4);
  return `${head}••••••${tail}`;
}

function loadLinks(): CustomLink[] {
  try {
    const raw = scopedStorage.getItem(LINK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Partial<CustomLink>[];
    if (!Array.isArray(parsed)) return [];
    return parsed.map((l) => ({
      id: String(l.id ?? `lk-${Date.now()}-${Math.random()}`),
      name: String(l.name ?? ''),
      url: String(l.url ?? ''),
      icon: String(l.icon ?? ''),
      day: typeof l.day === 'number' ? l.day : 4,
    }));
  } catch (e) {
    logger.error('loadLinks failed:', String(e));
    return [];
  }
}

function normalizeUrl(u: string): string {
  const v = u.trim();
  if (!v) return '';
  if (/^https?:\/\//i.test(v)) return v;
  return `https://${v}`;
}

function prettyUrl(u: string): string {
  try {
    return new URL(u).hostname;
  } catch {
    return u;
  }
}

// ================== 初始数据 ==================
const INITIAL_ACTIVITIES: ActivityRecord[] = [
  {
    id: 'init-91',
    period: 91,
    date: '10.28',
    bases: ['郑州', '武汉', '成都', '西安', '北京', '新乡', '合肥'],
    peakPrizes: ['一等奖品', '二等奖品', '三等奖品', '四等奖品'],
    advancedPrizes: [
      { a: '进阶一等A', b: '进阶一等B' },
      { a: '进阶二等A', b: '进阶二等B' },
      { a: '进阶三等A', b: '进阶三等B' },
      { a: '进阶四等A', b: '进阶四等B' },
    ],
    goldenBlindBox: '金穗盲盒',
    status: '已发布',
  },
  {
    id: 'init-90',
    period: 90,
    date: '10.21',
    bases: ['郑州', '武汉', '成都', '西安'],
    peakPrizes: ['一等奖品', '二等奖品', '三等奖品', '四等奖品'],
    advancedPrizes: [
      { a: '', b: '' },
      { a: '', b: '' },
      { a: '', b: '' },
      { a: '', b: '' },
    ],
    goldenBlindBox: '',
    status: '已发布',
  },
  {
    id: 'init-89',
    period: 89,
    date: '10.14',
    bases: ['郑州', '武汉', '成都'],
    peakPrizes: ['', '', '', ''],
    advancedPrizes: [
      { a: '进阶一等A', b: '进阶一等B' },
      { a: '进阶二等A', b: '进阶二等B' },
      { a: '进阶三等A', b: '进阶三等B' },
      { a: '进阶四等A', b: '进阶四等B' },
    ],
    goldenBlindBox: '蓝牙耳机',
    status: '审核中',
  },
  {
    id: 'init-88',
    period: 88,
    date: '10.07',
    bases: ['郑州', '武汉', '成都', '西安', '北京'],
    peakPrizes: ['一等奖品', '二等奖品', '三等奖品', '四等奖品'],
    advancedPrizes: [
      { a: '进阶一等A', b: '进阶一等B' },
      { a: '进阶二等A', b: '进阶二等B' },
      { a: '进阶三等A', b: '进阶三等B' },
      { a: '进阶四等A', b: '进阶四等B' },
    ],
    goldenBlindBox: '',
    status: '已发布',
  },
  {
    id: 'init-87',
    period: 87,
    date: '09.30',
    bases: ['郑州', '武汉', '西安'],
    peakPrizes: ['一等奖品', '二等奖品', '三等奖品', '四等奖品'],
    advancedPrizes: [
      { a: '', b: '' },
      { a: '', b: '' },
      { a: '', b: '' },
      { a: '', b: '' },
    ],
    goldenBlindBox: '',
    status: '已发布',
  },
  {
    id: 'init-86',
    period: 86,
    date: '09.23',
    bases: ['郑州', '武汉', '成都', '新乡'],
    peakPrizes: ['', '', '', ''],
    advancedPrizes: [
      { a: '进阶一等A', b: '进阶一等B' },
      { a: '进阶二等A', b: '进阶二等B' },
      { a: '进阶三等A', b: '进阶三等B' },
      { a: '进阶四等A', b: '进阶四等B' },
    ],
    goldenBlindBox: '火鸡面',
    status: '需修正',
  },
];

// ================== 工具函数 ==================
function loadActivities(): ActivityRecord[] {
  try {
    const raw = scopedStorage.getItem(STORAGE_KEY);
    if (!raw) return INITIAL_ACTIVITIES;
    const parsed = JSON.parse(raw) as ActivityRecord[];
    if (!Array.isArray(parsed) || parsed.length === 0) return INITIAL_ACTIVITIES;
    return parsed;
  } catch (e) {
    logger.error('loadActivities failed:', String(e));
    return INITIAL_ACTIVITIES;
  }
}

function saveActivities(list: ActivityRecord[]) {
  try {
    scopedStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch (e) {
    logger.error('saveActivities failed:', String(e));
  }
}

function getPrizeSummary(act: ActivityRecord): string {
  const parts: string[] = [];
  const peakHas = act.peakPrizes.some((p) => p.trim());
  const advHas = act.advancedPrizes.some((p) => p.a.trim() || p.b.trim());
  if (peakHas && advHas) parts.push('巅峰 + 进阶');
  else if (peakHas) parts.push('巅峰 1-4');
  else if (advHas) parts.push('进阶 1-8');
  if (act.goldenBlindBox.trim()) parts.push(`金穗盲盒`);
  return parts.join(' + ') || '—';
}

function getRepresentativePrize(act: ActivityRecord): string {
  const firstPeak = act.peakPrizes.find((p) => p.trim());
  const firstAdv = act.advancedPrizes.find((p) => p.a.trim() || p.b.trim());
  const advName = firstAdv ? firstAdv.a.trim() || firstAdv.b.trim() : '';
  const parts: string[] = [];
  if (firstPeak) parts.push(firstPeak);
  if (advName) parts.push(advName);
  if (act.goldenBlindBox.trim() && parts.length < 2) parts.push(`金穗盲盒 · ${act.goldenBlindBox}`);
  return parts.join(' · ') || '—';
}

// ================== 表单默认值 ==================
const DEFAULT_FORM = {
  period: 92,
  date: '2026.11.04',
  bases: ALL_BASE_CITIES as unknown as BaseCity[],
  peakPrizes: ['一等奖', '二等奖', '三等奖', '四等奖'],
  advancedPrizes: [
    { a: '选项A', b: '选项B' },
    { a: '选项A', b: '选项B' },
    { a: '选项A', b: '选项B' },
    { a: '选项A', b: '选项B' },
  ],
  goldenBlindBox: '金穗盲盒',
};

type FormState = typeof DEFAULT_FORM;

export default function OverviewPage() {
  const [modalOpen, setModalOpen] = useState(false);
  const [cityChip, setCityChip] = useState('全部');
  const [poolChip, setPoolChip] = useState('巅峰 1-4');
  const [overviewTab, setOverviewTab] = useState('本季');
  const [startPeriod, setStartPeriod] = useState('');
  const [endPeriod, setEndPeriod] = useState('');
  const [activities, setActivities] = useState<ActivityRecord[]>(INITIAL_ACTIVITIES);
  const [customLinks, setCustomLinks] = useState<CustomLink[]>([]);
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [linkForm, setLinkForm] = useState({ name: '', url: '', icon: '', day: 4 });
  const [linkErr, setLinkErr] = useState('');
  const [view, setView] = useState<'overview' | 'settings' | 'agent' | 'automation' | number>('overview');
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameVal, setRenameVal] = useState('');
  const [apiConfig, setApiConfig] = useState<ApiConfig>(EMPTY_API_CONFIG);
  const [apiSaved, setApiSaved] = useState(false);
  const [apiVisible, setApiVisible] = useState(false);
  const [pwdOpen, setPwdOpen] = useState(false);
  const [pwdInput, setPwdInput] = useState('');
  const [pwdError, setPwdError] = useState('');
  const [agentMsgs, setAgentMsgs] = useState<{ role: 'user' | 'assistant'; content: string }[]>([]);
  const [agentInput, setAgentInput] = useState('');
  const [agentScene, setAgentScene] = useState<string>(AGENT_SCENES[0]);
  const [agentCtx, setAgentCtx] = useState<any>(null);
  const [agentSyncBusy, setAgentSyncBusy] = useState(false);
  const [agentBusy, setAgentBusy] = useState(false);
  const [auditRaw, setAuditRaw] = useState('');
  const [auditResults, setAuditResults] = useState<AuditResult[]>([]);
  const [auditErr, setAuditErr] = useState('');
  const [auditCfg, setAuditCfg] = useState({ start: '', end: '', minAmount: 999, peakAmount: 20000, maxDraws: 1 });
  const [matPeriod, setMatPeriod] = useState('');
  const [matPrizes, setMatPrizes] = useState('');
  const [matOut, setMatOut] = useState('');
  const [matBusy, setMatBusy] = useState(false);

  // 今日任务弹窗 & 周排期抽屉
  const [wheelPeriod, setWheelPeriod] = useState('');
  const [settle, setSettle] = useState<any>(null);
  const [settleTick, setSettleTick] = useState(0);
  const [wfData, setWfData] = useState<any>(null);
  const [wfTick, setWfTick] = useState(0);
  const [periodModal, setPeriodModal] = useState(false);
  const [periodBusy, setPeriodBusy] = useState(false);
  const [suggest, setSuggest] = useState<any>(null);
  const [suggestBusy, setSuggestBusy] = useState(false);
  const [suggestOffset, setSuggestOffset] = useState(0);
  const [demoBusy, setDemoBusy] = useState(false);
  const [demoResult, setDemoResult] = useState<any>(null);
  const [demoJob, setDemoJob] = useState<any>(null);
  const [confirmAsk, setConfirmAsk] = useState<any>(null);
  const [simPeople, setSimPeople] = useState(400);
  const [simPlan, setSimPlan] = useState<any>(null);
  const [simPrev, setSimPrev] = useState<any>(null);
  const [simDone, setSimDone] = useState<any>(null);
  const [simBusy, setSimBusy] = useState(false);
  const [simStage, setSimStage] = useState<'check' | 'preview' | 'done'>('check');
  const demoLogRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = demoLogRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [demoJob && demoJob.logs ? demoJob.logs.length : 0]);
  const [stats, setStats] = useState<any>(null);
  const [statDrill, setStatDrill] = useState<any>(null);
  useEffect(() => {
    if (!statDrill) return;
    const t = setTimeout(() => {
      const el = document.querySelector('.stat-drill');
      if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, 60);
    return () => clearTimeout(t);
  }, [statDrill]);
  const [nodeKey, setNodeKey] = useState<string>('');
  const [nodeData, setNodeData] = useState<any>(null);
  const [drawBusy, setDrawBusy] = useState(false);
  const [drawRes, setDrawRes] = useState<any>(null);
  const [scriptData, setScriptData] = useState<any>(null);
  const [scriptBusy, setScriptBusy] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string>('');
  const [reviewMsg, setReviewMsg] = useState<string>('');
  const [newPeriod, setNewPeriod] = useState({ period: '', start: '', end: '' });
  const [weeklyTasks, setWeeklyTasksState] = useState<DailyTask[]>(() => loadWeeklyTasks());
  const setWeeklyTasks = useCallback((updater: (prev: DailyTask[]) => DailyTask[]) => {
    setWeeklyTasksState((prev) => {
      const next = updater(prev);
      saveWeeklyTasks(next);
      return next;
    });
  }, []);
  const todayTask = useMemo(() => getTodayTasks(weeklyTasks), [weeklyTasks]);

  // 任务完成状态：key = "day:taskName"，存在 Set 里便于 O(1) 查找
  const [doneTasks, setDoneTasks] = useState<Set<string>>(new Set());
  const [doneLoaded, setDoneLoaded] = useState(false);

  // 初始化：加载完成状态
  useEffect(() => {
    try {
      const raw = scopedStorage.getItem(TASK_DONE_KEY);
      if (raw) {
        const arr = JSON.parse(raw) as string[];
        setDoneTasks(new Set(arr));
      }
    } catch (e) {
      logger.error('load task done failed:', String(e));
    }
    setDoneLoaded(true);
  }, []);

  // 持久化完成状态
  useEffect(() => {
    if (!doneLoaded) return;
    try {
      scopedStorage.setItem(TASK_DONE_KEY, JSON.stringify([...doneTasks]));
    } catch (e) {
      logger.error('save task done failed:', String(e));
    }
  }, [doneTasks, doneLoaded]);

  // 自定义链接：初始化读取
  useEffect(() => {
    setCustomLinks(loadLinks());
  }, []);

  // 抽奖工具：读取服务器当前活动期数，生成带期数的统一链接
  useEffect(() => {
    let alive = true;
    fetch('http://47.93.143.106/api/activity', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        const p = j && j.config && j.config.period;
        if (alive && p) setWheelPeriod(String(p));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  // 流水线跳转：已完成跳到对应工具，未完成的人工节点点击即上报
  const renderPick = (grade: string, idx: number) => {
    const list = ((suggest && suggest.items) || []).filter((x: any) => x.grade === grade);
    const p = list[idx];
    if (!p) return <div className="pe-card pe-empty" key={grade + idx}>待补</div>;
    return (
      <div className="pe-card" key={grade + idx}>
        {p.img ? (
          <img
            src={p.img}
            alt={p.name}
            loading="lazy"
            onError={(e) => {
              const img = e.currentTarget;
              img.style.display = 'none';
              const card = img.closest('.pe-card');
              if (card) card.classList.add('noimg');
            }}
          />
        ) : (
          <span className="pe-noimg">无图</span>
        )}
        <button
          className="pe-refresh"
          title={`换一件 ${grade}`}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            swapPick(grade, idx);
          }}
        >
          ↻
        </button>
        <b>{p.name}</b>
        <div className="pe-meta">
          <span className="pe-price">¥{p.price}</span>
          <span className="pe-tag">{p.grade}</span>
          <span className={`pe-diff${Number(p.diff) < 0 ? ' low' : ' high'}`}>{Number(p.diff) > 0 ? '+' : ''}{p.diff}</span>
        </div>
        <small>锚点 {p.anchor} · {p.lastPeriod || '历史'} · 备 {p.stock}</small>
      </div>
    );
  };

  // 读取两版话术（force=true 重新生成）
  const loadScript = (force: boolean) => {
    const p = (wfData && wfData.period) || wheelPeriod || '';
    if (!p) return;
    setScriptBusy(true);
    fetch(`http://47.93.143.106/api/script?period=${p}${force ? '&force=1' : ''}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (j && j.ok) { setScriptData(j); if (force) setWfTick((n) => n + 1); } })
      .catch(() => {})
      .finally(() => setScriptBusy(false));
  };

  const copyScript = (text: string, key?: string) => {
    const done = () => {
      setCopiedKey(key || 'report');
      setTimeout(() => setCopiedKey(''), 1600);
    };
    const fallback = () => {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      } catch (e) {}
      done();
    };
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(done).catch(fallback);
    } else {
      fallback();
    }
  };

  // 人工复核：通过 / 驳回某条待核记录
  const doReview = (rid: string, action: 'pass' | 'reject') => {
    const p = (wfData && wfData.period) || wheelPeriod || '';
    if (!p || !rid) return;
    setReviewMsg('处理中…');
    fetch('http://47.93.143.106/api/review', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ period: p, requestId: rid, action }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j && j.ok) {
          setReviewMsg(`✓ 已${action === 'pass' ? '通过' : '驳回'}，剩余待核 ${j.review} 条`);
          setWfTick((n) => n + 1);
          setSettleTick((n) => n + 1);
          fetch(`http://47.93.143.106/api/period/detail?period=${p}`, { cache: 'no-store' })
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => { if (d && d.ok) setNodeData(d); })
            .catch(() => {});
        } else {
          setReviewMsg(`✕ ${(j && j.error) || '处理失败'}`);
        }
      })
      .catch(() => setReviewMsg('✕ 网络不通，去阿里云版操作'));
  };

  // 打开节点详情抽屉
  const openNode = (ns: any) => {
    const p = (wfData && wfData.period) || wheelPeriod || '';
    if (!p) return;
    setNodeKey(ns.key);
    setDrawRes(null);
    if (ns.key === 'scripted') loadScript(false);
    fetch(`http://47.93.143.106/api/period/detail?period=${p}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (j && j.ok) setNodeData(j); })
      .catch(() => setNodeData(null));
  };

  const closeNode = () => { setNodeKey(''); setDrawRes(null); };

  // 在抽奖节点里模拟抽一次
  const doDemoDraw = (pool: 'peak' | 'normal') => {
    const p = (wfData && wfData.period) || wheelPeriod || '';
    if (!p || drawBusy) return;
    setDrawBusy(true);
    setDrawRes(null);
    fetch('http://47.93.143.106/api/demo/draw', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ period: p, pool }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (j) setDrawRes(j); setWfTick((n) => n + 1); setSettleTick((n) => n + 1); })
      .catch(() => setDrawRes({ ok: false, error: '网络不通，去阿里云版抽' }))
      .finally(() => setDrawBusy(false));
  };

  // 一键跑完演示：异步任务 + 轮询过程 + 最终产物弹窗
  const runDemo = () => {
    const p = String((wfData && wfData.period) || wheelPeriod || '');
    if (!p) return;
    setDemoBusy(true);
    setDemoResult(null);
    setDemoJob({ pct: 1, stage: '提交任务…', logs: [], done: false, elapsed: 0, period: p });
    fetch('/api/demo/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ period: p, n: 60, async: true }),
    })
      .then((r) => r.json())
      .then((j) => {
        if (!j || !j.jobId) throw new Error((j && j.error) || '任务启动失败');
        const id = j.jobId;
        const tick = () => {
          fetch(`/api/demo/job?id=${id}`, { cache: 'no-store' })
            .then((r) => r.json())
            .then((s) => {
              if (!s || !s.ok) throw new Error((s && s.error) || '任务查询失败');
              setDemoJob(s);
              if (s.done) {
                setDemoBusy(false);
                setDemoResult(s.result || { ok: false, error: s.error });
                setWfTick((n) => n + 1);
                setSettleTick((n) => n + 1);
                return;
              }
              window.setTimeout(tick, 700);
            })
            .catch((e) => {
              setDemoBusy(false);
              setDemoJob((x: any) => ({ ...(x || {}), done: true, stage: '查询中断', error: String(e.message || e) }));
            });
        };
        window.setTimeout(tick, 350);
      })
      .catch((e) => {
        setDemoBusy(false);
        setDemoJob((x: any) => ({ ...(x || {}), done: true, stage: '启动失败', error: String(e.message || e) }));
      });
  };

  // 本期重新开始：记录/结算/进度归零，飞书本期行一并清掉
  const restartThisPeriod = () => {
    const p = String((wfData && wfData.period) || wheelPeriod || '');
    if (!p) return;
    setConfirmAsk({
      title: `把第 ${p} 期清空重来？`,
      desc: '这一步会把本期所有痕迹抹掉，只保留奖池配置：',
      items: ['本地 60 条抽奖记录清零', '结算快照与三张表重新生成', '8 个节点进度归零', '飞书表里本期记录一并删除'],
      ok: '确定重来',
      onOk: () => runRestart(p),
    });
  };

  const runRestart = (p: string) => {
    setDemoBusy(true);
    setDemoResult(null);
    fetch('/api/period/restart', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ period: p }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j) setDemoResult({ ok: true, restart: true, records: j.removedRecords, feishuFlush: j.feishu ? { pushed: j.feishu.removed } : null, summary: { pass: 0, review: 0, reject: 0 } });
        setWfTick((n) => n + 1);
        setSettleTick((n) => n + 1);
      })
      .catch(() => setDemoResult({ ok: false, error: '网络不通，去阿里云版操作' }))
      .finally(() => setDemoBusy(false));
  };

  const clearDemoData = () => {
    fetch('/api/demo/clear', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j) setDemoResult(j);
        setWfTick((n) => n + 1);
        setSettleTick((n) => n + 1);
      })
      .catch(() => {});
  };

  // 开始新一期：默认接上一期结束的次日起顺延 7 天
  const openPeriodModal = () => {
    const fmt = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const cur = String((wfData && wfData.period) || wheelPeriod || '');
    const prevEnd = wfData && wfData.end ? new Date(String(wfData.end).slice(0, 10) + 'T00:00:00+08:00') : null;
    // 奖池周期固定为「周四 → 下周三」，从上一期结束后第一个周四起算
    const start = prevEnd ? new Date(prevEnd.getTime() + 86400000) : new Date();
    while (start.getDay() !== 4) start.setDate(start.getDate() + 1);
    const end = new Date(start.getTime() + 6 * 86400000);
    setNewPeriod({
      period: cur ? String(Number(cur) + 1) : '',
      start: fmt(start),
      end: fmt(end),
    });
    setPeriodModal(true);
    setSuggest(null);
    setSuggestOffset(0);
    setSimStage('check');
    setSimPlan(null);
    setSimDone(null);
    loadSimPlan(simPeople);
    loadSuggest(cur ? String(Number(cur) + 1) : '', fmt(start), fmt(end), 0);
  };

  // 按成本表口径试算：参与人数 → 两池名额 → 每件奖品数量
  const loadSimPlan = (people?: number) => {
    const n = Number(people == null ? simPeople : people) || 400;
    fetch('/api/sim/plan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ people: n }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j && j.ok) setSimPlan(j.plan);
      })
      .catch(() => {});
  };

  // 跑 400 条模拟抽奖记录 → 审核 → 拿审核表预览
  const runSim = (p: string) => {
    setSimBusy(true);
    setSimStage('preview');
    setSimPrev({ loading: true, period: p });
    fetch('/api/sim/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ period: p, people: Number(simPeople) || 400, plan: simPlan || undefined }),
    })
      .then((r) => (r.ok ? r.json() : { ok: false, error: '跑数失败' }))
      .then((j) => {
        setSimPrev(j && j.ok ? j : { error: (j && j.error) || '跑数失败', period: p });
      })
      .catch(() => setSimPrev({ error: '网络不通，去阿里云版操作', period: p }))
      .finally(() => setSimBusy(false));
  };

  // 确认审核结果 → 生成成本表与采购表
  const commitSim = () => {
    const p = String((simPrev && simPrev.period) || (wfData && wfData.period) || '');
    if (!p) return;
    setSimBusy(true);
    fetch('/api/sim/commit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ period: p }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j && j.ok) {
          setSimDone(j);
          setSimStage('done');
          setWfTick((n) => n + 1);
          setSettleTick((n) => n + 1);
        }
      })
      .catch(() => {})
      .finally(() => setSimBusy(false));
  };

  const loadSuggest = (period: string, start: string, end: string, offset: number) => {
    if (!period || !start || !end) return;
    setSuggestBusy(true);
    fetch(
      `http://47.93.143.106/api/suggest?period=${period}&start=${start}&end=${end}&offset=${offset}`,
      { cache: 'no-store' },
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j && j.ok) setSuggest(j);
      })
      .catch(() => {})
      .finally(() => setSuggestBusy(false));
  };

  // 整期重选：换一批
  const shuffleSuggest = () => {
    const next = suggestOffset + 1;
    setSuggestOffset(next);
    loadSuggest(newPeriod.period, newPeriod.start, newPeriod.end, next);
  };

  // 单档换货：换掉该档第 idx 件
  const swapPick = (grade: string, idx: number) => {
    const sameTier = ((suggest && suggest.items) || [])
      .filter((x: any) => x.grade === grade)
      .map((x: any) => x.id)
      .join(',');
    fetch(
      `http://47.93.143.106/api/suggest/tier?grade=${encodeURIComponent(grade)}&exclude=${encodeURIComponent(sameTier)}`,
      { cache: 'no-store' },
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!j || !j.ok) return;
        setSuggest((prev: any) => {
          const items = [...((prev && prev.items) || [])];
          let n = -1;
          for (let i = 0; i < items.length; i++) {
            if (items[i].grade !== grade) continue;
            n += 1;
            if (n === idx) {
              items[i] = j.item;
              break;
            }
          }
          return { ...prev, items };
        });
      })
      .catch(() => {});
  };

  const startNewPeriod = () => {
    const p = String(newPeriod.period || '').trim();
    if (!/^\d{1,4}$/.test(p) || !newPeriod.start || !newPeriod.end) return;
    setPeriodBusy(true);
    fetch('http://47.93.143.106/api/period/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        period: p,
        start: newPeriod.start,
        end: newPeriod.end,
        items: suggest && suggest.items ? suggest.items : [],
      }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j && j.ok) {
          setPeriodModal(false);
          setWheelPeriod(p);
          if (j.state) setWfData(j.state);
          setWfTick((n) => n + 1);
          setSettleTick((n) => n + 1);
          // 建期完成后立刻按确认的名额跑 400 条抽奖记录，再弹审核表预览
          runSim(p);
        }
      })
      .catch(() => {})
      .finally(() => setPeriodBusy(false));
  };

  const markWfStep = (key: string, detail?: string) => {
    const p = (wfData && wfData.period) || wheelPeriod;
    if (!p) return;
    fetch('http://47.93.143.106/api/workflow/step', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ period: String(p), step: key, detail: detail || '' }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then(() => setWfTick((n) => n + 1))
      .catch(() => {});
  };

  const wfGo = (node: any) => {
    if (!node) return;
    const p = (wfData && wfData.period) || wheelPeriod || '';
    if (node.manualOnly && !node.done) {
      markWfStep(node.key);
      return;
    }
    if (node.key === 'pooled') window.open('selection/', '_blank');
    else if (node.key === 'scripted') setView('agent');
    else if (node.key === 'published' || node.key === 'running') window.open(`wheel/?p=${p}`, '_blank');
    else if (node.key === 'closed') markWfStep('closed', '三表已导出');
  };

  // 本期结算：活动结束后服务端自动结算，这里只读结果
  useEffect(() => {
    if (!wheelPeriod) return;
    let alive = true;
    fetch(`http://47.93.143.106/api/settle?period=${wheelPeriod}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (alive && j && j.ok) setSettle(j);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [wheelPeriod, settleTick]);

  // 本期流水线：状态来自服务端，节点完成与否自动推导
  useEffect(() => {
    if (!wheelPeriod) return;
    let alive = true;
    fetch(`http://47.93.143.106/api/workflow?period=${wheelPeriod}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (alive && j && j.ok) setWfData(j);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [wheelPeriod, wfTick]);

  // 本期分池统计（巅峰 / 进阶）
  useEffect(() => {
    if (!wheelPeriod) return;
    let alive = true;
    fetch(`http://47.93.143.106/api/stats?period=${wheelPeriod}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (alive && j && j.ok) setStats(j); })
      .catch(() => {});
    return () => { alive = false; };
  }, [wheelPeriod, wfTick, settleTick]);

  // 接口配置：读取 & 持久化
  useEffect(() => {
    setApiConfig(loadApiConfig());
  }, []);

  useEffect(() => {
    try {
      scopedStorage.setItem(API_KEY, JSON.stringify(apiConfig));
    } catch (e) {
      logger.error('saveApiConfig failed:', String(e));
    }
  }, [apiConfig]);

  // 自定义链接：持久化
  useEffect(() => {
    try {
      scopedStorage.setItem(LINK_KEY, JSON.stringify(customLinks));
    } catch (e) {
      logger.error('saveLinks failed:', String(e));
    }
  }, [customLinks]);

  const openLinkModal = useCallback((preDay?: number) => {
    const fallback = typeof view === 'number' ? view : todayTask.day;
    setLinkForm({ name: '', url: '', icon: '', day: preDay ?? fallback });
    setLinkErr('');
    setLinkModalOpen(true);
  }, [view, todayTask.day]);

  const addLink = useCallback(() => {
    const name = linkForm.name.trim();
    const url = normalizeUrl(linkForm.url);
    if (!name) {
      setLinkErr('请填写链接名称');
      return;
    }
    if (!/^https?:\/\/\S+\.\S+/.test(url)) {
      setLinkErr('请填写有效的网址');
      return;
    }
    setCustomLinks((prev) => [
      ...prev,
      { id: `lk-${Date.now()}`, name, url, icon: linkForm.icon.trim(), day: linkForm.day },
    ]);
    setLinkModalOpen(false);
  }, [linkForm]);

  const removeLink = useCallback((id: string) => {
    setCustomLinks((prev) => prev.filter((x) => x.id !== id));
  }, []);

  const renameLink = useCallback((id: string, name: string) => {
    const v = name.trim();
    if (!v) return;
    setCustomLinks((prev) => prev.map((l) => (l.id === id ? { ...l, name: v } : l)));
  }, []);

  const startRename = useCallback((link: CustomLink) => {
    setRenamingId(link.id);
    setRenameVal(link.name);
  }, []);

  const commitRename = useCallback(() => {
    if (renamingId) renameLink(renamingId, renameVal);
    setRenamingId(null);
  }, [renamingId, renameVal, renameLink]);

  // 拖拽排序：beforeId 为空时插到目标天末尾；targetDay 为 null 时保留原归属天
  const moveLink = useCallback((dragId: string, beforeId: string | null, targetDay: number | null) => {
    setCustomLinks((prev) => {
      const i = prev.findIndex((l) => l.id === dragId);
      if (i < 0) return prev;
      const [drag] = prev.splice(i, 1);
      const day = targetDay == null ? drag.day : targetDay;
      const updated = { ...drag, day };
      let at: number;
      if (beforeId) {
        const bi = prev.findIndex((l) => l.id === beforeId);
        at = bi < 0 ? prev.length : bi;
      } else if (targetDay != null) {
        let last = -1;
        prev.forEach((l, idx) => { if (l.day === targetDay) last = idx; });
        at = last < 0 ? 0 : last + 1;
      } else {
        at = prev.length;
      }
      prev.splice(at, 0, updated);
      return [...prev];
    });
  }, []);

  const onCardDragStart = (e: React.DragEvent, id: string) => {
    setDraggedId(id);
    e.dataTransfer.setData('text/plain', id);
    e.dataTransfer.effectAllowed = 'move';
  };

  const onCardDragEnd = () => setDraggedId(null);

  const onRowDragOver = (e: React.DragEvent) => e.preventDefault();

  const onRowDrop = (e: React.DragEvent, day: number) => {
    e.preventDefault();
    const id = e.dataTransfer.getData('text/plain') || draggedId;
    if (id) moveLink(id, null, day);
  };

  const onCardDrop = (e: React.DragEvent, id: string, day: number) => {
    e.preventDefault();
    e.stopPropagation();
    const dragId = e.dataTransfer.getData('text/plain') || draggedId;
    if (dragId && dragId !== id) moveLink(dragId, id, day);
  };

  const taskKey = (day: number, taskName: string) => `${day}:${taskName}`;

  const isTaskDone = (day: number, taskName: string) => doneTasks.has(taskKey(day, taskName));

  const [taskEdit, setTaskEdit] = useState<{ day: number; idx: number } | null>(null);
  const [taskEditVal, setTaskEditVal] = useState('');
  const [newTaskVal, setNewTaskVal] = useState('');

  const patchDayTasks = (day: number, fn: (tasks: string[]) => string[]) => {
    setWeeklyTasks((prev) =>
      prev.map((d) => (d.day === day ? { ...d, isRest: false, tasks: fn(d.tasks) } : d)),
    );
  };

  const startEditTask = (day: number, idx: number, text: string) => {
    setTaskEdit({ day, idx });
    setTaskEditVal(text);
  };

  const cancelEditTask = () => {
    setTaskEdit(null);
    setTaskEditVal('');
  };

  const commitEditTask = () => {
    if (!taskEdit) return;
    const v = taskEditVal.trim();
    const { day, idx } = taskEdit;
    if (!v) {
      patchDayTasks(day, (tasks) => tasks.filter((_, i) => i !== idx));
    } else {
      patchDayTasks(day, (tasks) => tasks.map((t, i) => (i === idx ? v : t)));
    }
    cancelEditTask();
  };

  const removeTask = (day: number, idx: number) => {
    patchDayTasks(day, (tasks) => tasks.filter((_, i) => i !== idx));
  };

  const addTask = (day: number) => {
    const v = newTaskVal.trim();
    if (!v) return;
    patchDayTasks(day, (tasks) => (tasks.includes(v) ? tasks : [...tasks, v]));
    setNewTaskVal('');
  };

  const restoreDayTasks = (day: number) => {
    const base = WEEKLY_TASKS.find((d) => d.day === day);
    if (!base) return;
    setWeeklyTasks((prev) =>
      prev.map((d) => (d.day === day ? { ...d, tasks: [...base.tasks], isRest: !!base.isRest } : d)),
    );
  };

  const toggleTask = useCallback((day: number, taskName: string) => {
    setDoneTasks((prev) => {
      const next = new Set(prev);
      const k = `${day}:${taskName}`;
      if (next.has(k)) {
        next.delete(k);
      } else {
        next.add(k);
      }
      return next;
    });
  }, []);

  const todayDoneCount = useMemo(() => {
    if (todayTask.isRest) return 0;
    return todayTask.tasks.filter((t) => doneTasks.has(taskKey(todayTask.day, t))).length;
  }, [doneTasks, todayTask]);

  // 表单 state
  const [form, setForm] = useState<FormState>(DEFAULT_FORM);
  const [formErrors, setFormErrors] = useState<{ period?: string; date?: string }>({});

  // 初始化：从 localStorage 读取活动 & 检查今日是否已弹过任务
  useEffect(() => {
    const saved = loadActivities();
    setActivities(saved);

  }, []);

  // 持久化
  useEffect(() => {
    if (activities.length > 0) {
      saveActivities(activities);
    }
  }, [activities]);

  // 派生数据
  const sortedActivities = useMemo(
    () => [...activities].sort((a, b) => b.period - a.period),
    [activities],
  );

  const uniqueCities = useMemo(() => {
    const set = new Set<string>();
    activities.forEach((a) => a.bases.forEach((b) => set.add(b)));
    return Array.from(set);
  }, [activities]);

  const peakPoolCount = 4;
  const advancedPoolCount = 8;

  const maxPeriod = useMemo(
    () => Math.max(...activities.map((a) => a.period), 0),
    [activities],
  );

  const openModal = useCallback((on: boolean) => {
    if (on) {
      // 打开时重置表单，期数自动 +1
      const nextPeriod = maxPeriod > 0 ? maxPeriod + 1 : 92;
      setForm({
        ...DEFAULT_FORM,
        period: nextPeriod,
        peakPrizes: ['一等奖', '二等奖', '三等奖', '四等奖'],
        advancedPrizes: [
          { a: '选项A', b: '选项B' },
          { a: '选项A', b: '选项B' },
          { a: '选项A', b: '选项B' },
          { a: '选项A', b: '选项B' },
        ],
      });
      setFormErrors({});
    }
    setModalOpen(on);
  }, [maxPeriod]);

  // 排产提交
  const handleSchedule = useCallback(() => {
    const errors: { period?: string; date?: string } = {};
    if (!form.period || form.period <= 0) errors.period = '请输入活动期数';
    if (!form.date || !form.date.trim()) errors.date = '请选择活动日期';
    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      return;
    }

    const newActivity: ActivityRecord = {
      id: `act-${Date.now()}`,
      period: form.period,
      date: form.date,
      bases: form.bases.slice() as BaseCity[],
      peakPrizes: form.peakPrizes.slice(),
      advancedPrizes: form.advancedPrizes.map((p) => ({ a: p.a, b: p.b })),
      goldenBlindBox: form.goldenBlindBox,
      status: '审核中',
    };

    setActivities((prev) => [newActivity, ...prev]);
    setModalOpen(false);
    toast.success(`第 ${form.period} 期已排入审核队列`);
  }, [form]);

  const cities = ['全部', ...ALL_BASE_CITIES];
  const pools = ['巅峰 1-4', '进阶 1-8'];
  const apiReady = Boolean(
    apiConfig.modelEndpoint.trim() &&
      (cleanKey(apiConfig.apiKey) || !/^https?:\/\/api\.deepseek\.com/i.test(apiConfig.modelEndpoint.trim())),
  );

  const parseRecords = (text: string): RawRecord[] => {
    const t = text.trim();
    if (!t) return [];
    if (t.startsWith('[') || t.startsWith('{')) {
      const parsed = JSON.parse(t);
      return Array.isArray(parsed) ? parsed : [parsed];
    }
    // CSV：首行表头
    const lines = t.split(/\r?\n/).filter((l) => l.trim());
    const head = lines[0].split(',').map((h) => h.replace(/^"|"$/g, '').trim());
    return lines.slice(1).map((line) => {
      const cells = line.match(/("([^"]|"")*"|[^,]*)(,|$)/g) ?? [];
      const vals = cells.map((c) => c.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"').trim());
      const rec: RawRecord = {};
      head.forEach((h, i) => {
        if (!h) return;
        rec[h] = vals[i] ?? '';
      });
      return rec;
    });
  };

  const runAudit = () => {
    try {
      const recs = parseRecords(auditRaw);
      if (!recs.length) {
        setAuditErr('没有解析到记录，请粘贴导出的 JSON 或 CSV');
        setAuditResults([]);
        return;
      }
      const opts = { ...DEFAULT_AUDIT_OPTIONS, ...auditCfg };
      setAuditResults(auditRecords(recs, opts));
      setAuditErr('');
    } catch (e) {
      setAuditErr(`解析失败：${String(e)}`);
      setAuditResults([]);
    }
  };

  const downloadAuditCsv = () => {
    const csv = toCsv(auditResults);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '中奖审核结果.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const verifyPwd = async (input: string) => {
    const base = (apiConfig.serverUrl || apiConfig.modelEndpoint || '')
      .trim()
      .replace(/\/api\/.*$/i, '')
      .replace(/\/+$/, '');
    if (!base) {
      setPwdError('先到「设置」填好云服务器地址再验证');
      return;
    }
    try {
      const res = await fetch(`${base}/api/verify-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: input.trim() }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        setApiVisible(true); setPwdOpen(false); setPwdInput(''); setPwdError('');
      } else {
        setPwdError(data?.error || '密码不正确');
      }
    } catch {
      setPwdError('连不上服务器，检查地址或网络');
    }
  };

  const loadAgentCtx = useCallback((period?: string) => {
    setAgentSyncBusy(true);
    const p = String(period || (wfData && wfData.period) || wheelPeriod || '');
    fetch(`/api/agent/context${p ? `?period=${encodeURIComponent(p)}` : ''}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => { if (j && j.ok) setAgentCtx(j); })
      .catch(() => setAgentCtx(null))
      .finally(() => setAgentSyncBusy(false));
  }, [wfData, wheelPeriod]);

  const syncAgentData = useCallback(() => {
    setAgentSyncBusy(true);
    const p = String((wfData && wfData.period) || wheelPeriod || '');
    fetch('/api/agent/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ period: p }),
    })
      .then((r) => r.json())
      .then((j) => {
        if (j && j.ok) loadAgentCtx(j.period);
      })
      .catch(() => loadAgentCtx(p))
      .finally(() => setAgentSyncBusy(false));
  }, [wfData, wheelPeriod, loadAgentCtx]);

  useEffect(() => {
    if (view === 'agent' && !agentCtx) loadAgentCtx();
  }, [view, agentCtx, loadAgentCtx]);

  const sendAgent = async (text: string) => {
    const q = text.trim();
    if (!q || agentBusy) return;
    if (!apiReady) {
      toast.error('请先到左侧「设置」填写并保存大模型接口地址与 API Key');
      return;
    }
    const nextMsgs = [...agentMsgs, { role: 'user' as const, content: `（当前场景：${agentScene}）\n${q}` }];
    setAgentMsgs(nextMsgs);
    setAgentInput('');
    setAgentBusy(true);
    try {
      const res = await fetch(apiConfig.modelEndpoint.trim(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(cleanKey(apiConfig.apiKey) ? { Authorization: `Bearer ${cleanKey(apiConfig.apiKey)}` } : {}),
        },
        body: JSON.stringify({
          model: apiConfig.modelName.trim() || 'deepseek-chat',
          temperature: 0.3,
          messages: [
            {
              role: 'system',
              content:
                AGENT_SYSTEM_PROMPT +
                (agentCtx && agentCtx.digest
                  ? `\n\n# 本期真实数据（由工作台自动同步，${agentCtx.syncedAt ? String(agentCtx.syncedAt).slice(0, 16).replace('T', ' ') : ''}）\n${agentCtx.digest}\n（以上为系统口径，引用时直接用这些数字，不要自行估算。）`
                  : ''),
            },
            ...nextMsgs,
          ],
        }),
      });
      if (!res.ok) {
        throw new Error(`接口返回 ${res.status}，请检查地址、模型名与 API Key`);
      }
      const data = await res.json();
      const out = (data?.choices?.[0]?.message?.content ?? '').trim();
      setAgentMsgs([...nextMsgs, { role: 'assistant', content: out || '模型没有返回内容' }]);
    } catch (e) {
      setAgentMsgs([
        ...nextMsgs,
        {
          role: 'assistant',
          content:
            `调用失败：${String(e)}。\n\n` +
            (String(e).includes('non ISO-8859-1')
              ? 'API Key 输入框里混进了中文、全角符号或不可见字符。把它清空就行（服务器端已经配好了 key），或只粘贴 sk- 开头的纯英文 key。'
              : '如果是跨域被拦（浏览器报 NetworkError / CORS），说明接口不接受浏览器直连；把「设置」里的接口地址改成 /api/materials 中转地址。'),
        },
      ]);
    } finally {
      setAgentBusy(false);
    }
  };

  return (
    <div className="bakery-app">
      <div className="app">
        <nav className="side">
          <div className="brand">
            <span className="avatar">
              <img className="brand-avatar" src={avatarImg} alt="面包头像" />
            </span>
            <span className="bt">
              <b>工作台</b>
              <span>私域运营</span>
            </span>
          </div>
          <UniversalLink
            className={`side-first${view === 'overview' ? ' on' : ''}`}
            to="#"
            onClick={() => setView('overview')}
          >
            <svg viewBox="0 0 256 256" fill="currentColor">
              <path d="M219.31,108.68l-80-80a16,16,0,0,0-22.62,0l-80,80A15.87,15.87,0,0,0,32,120v96a8,8,0,0,0,8,8h64a8,8,0,0,0,8-8V160h32v56a8,8,0,0,0,8,8h64a8,8,0,0,0,8-8V120A15.87,15.87,0,0,0,219.31,108.68ZM208,208H160V152a8,8,0,0,0-8-8H104a8,8,0,0,0-8,8v56H48V120l80-80,80,80Z" />
            </svg>
            <span className="label">总览</span>
          </UniversalLink>
          {/* 选品库：独立子页 selection/index.html，相对路径在本地与 GitHub Pages 子目录都可用 */}
          <a className="side-ext" href="selection/" target="_blank" rel="noreferrer" title="选品库 · 原料货架">
            <svg viewBox="0 0 256 256" fill="none" stroke="currentColor" strokeWidth="14" strokeLinecap="round" strokeLinejoin="round">
              <rect x="44" y="56" width="168" height="144" rx="18" />
              <path d="M44,120h168M92,56v64M164,120v80" />
            </svg>
            <span className="label">选品库</span>
            <span className="ext-mark">↗</span>
          </a>


          <div className="grp">系统</div>
          <UniversalLink
            className={view === 'agent' ? 'on' : ''}
            to="#"
            onClick={() => setView('agent')}
          >
            <svg viewBox="0 0 256 256" fill="currentColor">
              <path d="M216,40H40A16,16,0,0,0,24,56V200a8,8,0,0,0,12.8,6.4l30.4-30.4H216a16,16,0,0,0,16-16V56A16,16,0,0,0,216,40Zm-48,88a10,10,0,1,1-10-10A10,10,0,0,1,168,128Zm-40,0a10,10,0,1,1-10-10A10,10,0,0,1,128,128Zm-40,0a10,10,0,1,1-10-10A10,10,0,0,1,88,128Z" />
            </svg>
            <span className="label">智能体</span>
          </UniversalLink>
          <UniversalLink
            className={view === 'settings' ? 'on' : ''}
            to="#"
            onClick={() => setView('settings')}
          >
            <svg viewBox="0 0 256 256" fill="currentColor">
              <rect x="24" y="70" width="208" height="8" rx="4" />
              <rect x="24" y="150" width="208" height="8" rx="4" />
              <rect x="72" y="58" width="26" height="40" rx="8" />
              <rect x="150" y="138" width="26" height="40" rx="8" />
            </svg>
            <span className="label">设置</span>
          </UniversalLink>

          <div className="foot">
            <span className="dot"></span>
            飞书多维表已连接
          </div>
        </nav>

        <div className="main">
          <header className="top">
            <span className="crumb">工作台 /</span>
            <h1>{typeof view === 'number' ? SIDE_DAY_NAME[view] : view === 'settings' ? '设置' : view === 'agent' ? '智能体' : '总览'}</h1>
            <span className="sp"></span>
          </header>

          <div className="body">
            {view === 'overview' && (<>
            {/* Hero */}
            <div className="hero">
              <span className="art">
                <img className="hero-mascot" src={avatarImg} alt="面包头像" />
              </span>
              <div>
                <h2>欢迎回来 🥖</h2>
                <p>
                  已运营 <b className="num">{maxPeriod || 0}</b> 期宠粉活动 · 覆盖{' '}
                  {uniqueCities.length} 个基地 · AI 审核提效 <b className="num">300%</b>
                </p>
              </div>
              <div className="deco"></div>
              <span className="sweets">
                <span>
                  <img src={day7Img} alt="面包篮" />
                </span>
                <span>
                  <img src={day5Img} alt="纸杯蛋糕" />
                </span>
                <span>
                  <img src={day3Img} alt="橙片奶油挞" />
                </span>
              </span>
            </div>

            <PrizeSearch />

            {/* 本期流水线（8 步状态机） */}
            <div className="panel wf-panel">
              <header>
                <h2>本期流水线 · 第 {wfData?.period || wheelPeriod || '?'} 期</h2>
                <span className="sp"></span>
                <span className="wf-progress">
                  {wfData ? `${wfData.doneCount} / ${wfData.totalSteps}` : '—'}
                </span>
                <button className="btn demo-run" onClick={runDemo} disabled={demoBusy}>
                  {demoBusy ? '演示进行中…' : '⚡ 一键跑完（60 人）'}
                </button>
                <button className="btn primary" onClick={openPeriodModal}>
                  ＋ 开始新一期
                </button>
                <button className="btn demo-clear" onClick={restartThisPeriod} disabled={demoBusy}>
                  ↻ 本期重新开始
                </button>
              </header>
              <div className="pad">
                {typeof location !== 'undefined' && location.protocol === 'https:' ? (
                  <p className="api-note">
                    GitHub 展示版读不到阿里云的流程状态，流水线请在
                    <a className="inline-link" href="http://47.93.143.106/" target="_blank" rel="noreferrer">
                      阿里云工作台
                    </a>
                    查看。
                  </p>
                ) : !wfData ? (
                  <p className="api-note">正在读取本期流程状态…</p>
                ) : (
                  <>
                    <div className="wf-track">
                      {wfData.steps.map((ns: any, i: number) => (
                        <div
                          key={ns.key}
                          className={`wf-node${ns.done ? ' done' : ''}${wfData.next && wfData.next.key === ns.key ? ' current' : ''}`}
                          onClick={() => openNode(ns)}
                          title={ns.done ? `完成于 ${ns.at ? new Date(ns.at).toLocaleString('zh-CN') : ''}` : ns.hint}
                        >
                          <span className="wf-dot">{ns.done ? '✓' : i + 1}</span>
                          <b>{ns.name}</b>
                          <small>{ns.detail || ns.hint}</small>
                          {ns.manualOnly && !ns.done ? <em className="wf-mark">点击标记完成</em> : null}
                        </div>
                      ))}
                    </div>
                    {wfData.guards && wfData.guards.ok === false ? (
                      <div className="wf-issues">
                        <b>配池未通过守卫（{wfData.guards.issues.length} 项需修）：</b>
                        <ul>
                          {wfData.guards.issues.slice(0, 4).map((t: string) => (
                            <li key={t}>{t}</li>
                          ))}
                        </ul>
                        {wfData.guards.issues.length > 4 ? (
                          <small>另有 {wfData.guards.issues.length - 4} 项，去选品库修完再看</small>
                        ) : null}
                      </div>
                    ) : wfData.guards && wfData.guards.ok ? (
                      <div className="wf-guard-ok">
                        ✓ 配池守卫通过：{wfData.guards.total} 件齐档、有价有货、无价格倒挂
                      </div>
                    ) : null}
                    <div className="wf-foot">
                      <span className="wf-totals">
                        参与 {wfData.totals.records} · 通过 {wfData.totals.pass} · 待核 {wfData.totals.review} · 驳回 {wfData.totals.reject}
                      </span>
                      {wfData.next ? (
                        <button className="btn primary" onClick={() => wfGo(wfData.next)}>
                          下一步：{wfData.next.name} →
                        </button>
                      ) : (
                        <span className="wf-all-done">本期已收尾 ✓</span>
                      )}
                    </div>
                    {demoResult ? (
                      <div className={`demo-note${demoResult.ok ? ' ok' : ' bad'}`}>
                        {demoResult.ok ? (
                          demoResult.restart ? (
                            <>
                              ↻ 第 {wfData?.period || wheelPeriod} 期已重置：清掉 {demoResult.records} 条记录，飞书删除 {demoResult.feishuFlush ? demoResult.feishuFlush.pushed : 0} 行，进度回到配池节点
                            </>
                          ) : (
                            <>
                              ✓ 演示跑完：写入 {demoResult.records} 条，飞书推送 {demoResult.feishuFlush ? demoResult.feishuFlush.pushed : 0} 条，结论 通过 {demoResult.summary.pass} / 待核 {demoResult.summary.review} / 驳回 {demoResult.summary.reject}
                              <button className="btn demo-clear" onClick={clearDemoData}>
                                清理演示数据
                              </button>
                            </>
                          )
                        ) : (
                          <>✕ {demoResult.error || demoResult.removed !== undefined ? `已清理 ${demoResult.removed} 条演示记录` : '执行失败'}</>
                        )}
                      </div>
                    ) : null}
                  </>
                )}
              </div>
            </div>

            {/* 本期分池数据 */}
            {stats ? (
              <div className="panel wf-stats">
                <header>
                  <h2>本期参与数据 · 第 {stats.period} 期</h2>
                  <span className="sp"></span>
                  <span className="wf-progress">{stats.total.records} 人次</span>
                </header>
                <div className="pad">
                  <div className="stat-grid">
                    {[
                      { key: 'peak', label: '巅峰奖池', hint: `门槛 ≥ ${stats.thresholds.peak} 元`, d: stats.peak },
                      { key: 'normal', label: '进阶奖池', hint: `门槛 ≥ ${stats.thresholds.normal} 元`, d: stats.normal },
                    ].map((c: any) => (
                      <div className={`stat-col stat-${c.key}`} key={c.key}>
                        <div className="stat-head">
                          <b>{c.label}</b>
                          <small>{c.hint}</small>
                        </div>
                        <div className="kpi-row">
                          {[
                            { k: 'people', label: '参与人数', v: c.d.people },
                            { k: 'records', label: '参与人次', v: c.d.records },
                            { k: 'amount', label: `¥${Number(c.d.amount).toLocaleString('zh-CN')}`, label2: '累计金额' },
                            { k: 'orders', label: '累计单量', v: c.d.orders },
                          ].map((kk: any) => (
                            <button
                              key={kk.k}
                              className={`kpi${statDrill && statDrill.pool === c.key && statDrill.kind === kk.k && !statDrill.base ? ' kpi-on' : ''}`}
                              onClick={() => setStatDrill({ pool: c.key, kind: kk.k })}
                              title="点击查看明细"
                            >
                              <b>{kk.k === 'amount' ? kk.label : kk.v}</b>
                              <span>{kk.k === 'amount' ? kk.label2 : kk.label}</span>
                            </button>
                          ))}
                        </div>
                        <div className="stat-sub">
                          通过 {c.d.pass} · 待核 {c.d.review} · 驳回 {c.d.reject} · 已发奖 {c.d.prizes} · 人均 ¥{Number(c.d.avg).toLocaleString('zh-CN')}
                        </div>
                        {(c.d.byBase || []).length ? (
                          <BasePie
                            data={c.d.byBase}
                            total={c.d.records}
                            accent={c.key === 'peak'}
                            active={statDrill && statDrill.pool === c.key && statDrill.base ? statDrill.base : ''}
                            onPick={(name: string) => setStatDrill({ pool: c.key, kind: 'pie', base: name })}
                          />
                        ) : null}
                      </div>
                    ))}
                  </div>
                  {statDrill && stats ? (
                    (() => {
                      const d = stats[statDrill.pool] || {};
                      const label = statDrill.pool === 'peak' ? '巅峰奖池' : '进阶奖池';
                      const rows = (d.items || []).filter((r: any) => !statDrill.base || r.base === statDrill.base);
                      const money = rows.reduce((s: number, r: any) => s + (Number(r.amount) || 0), 0);
                      const pk: Record<string, number> = {};
                      for (const r of rows) if (r.verdict === 'pass' && r.prize) pk[r.prize] = (pk[r.prize] || 0) + 1;
                      const title = statDrill.base
                        ? `${label} · ${statDrill.base}`
                        : `${label} · ${statDrill.kind === 'amount' ? '金额明细' : statDrill.kind === 'orders' ? '订单明细' : '参与明细'}`;
                      return (
                        <div className="stat-drill">
                          <div className="drill-head">
                            <b>{title}</b>
                            <small>
                              {rows.length} 人次 · 占{(d.records || 0) > 0 ? Math.round((rows.length / d.records) * 100) : 0}% · ¥{money.toLocaleString('zh-CN')}
                            </small>
                            <span className="sp"></span>
                            <button className="drill-x" onClick={() => setStatDrill(null)}>✕ 收起</button>
                          </div>
                          {Object.keys(pk).length ? (
                            <div className="drill-prizes">
                              {Object.entries(pk).map(([n, c]) => (
                                <span className="drill-chip" key={n}>{n} × {c}</span>
                              ))}
                            </div>
                          ) : null}
                          <div className="drill-list">
                            {rows.map((r: any, i: number) => (
                              <div className="drill-row" key={`${r.phone}-${i}`}>
                                <span className="dr-name">{r.name}</span>
                                <span className="dr-phone">{r.phone}</span>
                                <span className="dr-base">{r.base}</span>
                                <span className="dr-amt">¥{Number(r.amount).toLocaleString('zh-CN')}</span>
                                <span className="dr-prize">{r.prize || '—'}</span>
                                <span className={`dr-v dr-${r.verdict}`}>
                                  {r.verdict === 'pass' ? '通过' : r.verdict === 'review' ? '待核' : '驳回'}
                                </span>
                              </div>
                            ))}
                            {!rows.length ? <div className="drill-empty">该筛选下暂无记录</div> : null}
                          </div>
                        </div>
                      );
                    })()
                  ) : null}
                  <div className="stat-foot">
                    合计 {stats.total.people} 人 / {stats.total.records} 人次 · 累计 ¥{Number(stats.total.amount).toLocaleString('zh-CN')} · 巅峰解锁率 {stats.total.peakUnlockRate}%
                  </div>
                </div>
              </div>
            ) : null}

            {/* 审核表预览 → 确认出表 */}
            {simPrev ? (
              <div className="sim-mask">
                <div className="sim-card">
                  <header>
                    <b>
                      {simStage === 'done'
                        ? `第 ${(simDone && simDone.period) || simPrev.period} 期已出表`
                        : `第 ${simPrev.period || ''} 期 · 审核工具导出预览`}
                    </b>
                    <span className="sp"></span>
                    <button className="sim-x" onClick={() => { setSimPrev(null); setSimDone(null); setSimStage('check'); }}>
                      ×
                    </button>
                  </header>

                  {simPrev.loading ? (
                    <div className="sim-loading">正在生成 {simPeople} 条抽奖记录并按真实规则审核…</div>
                  ) : simPrev.error ? (
                    <div className="sim-loading err">✕ {simPrev.error}</div>
                  ) : simStage === 'done' && simDone ? (
                    <div className="sim-done">
                      <div className="sim-kpis">
                        <div className="sk"><b>{simDone.stats.total}</b><span>写入记录</span></div>
                        <div className="sk"><b>{simDone.stats.pass}</b><span>通过</span></div>
                        <div className="sk"><b>{simDone.stats.review}</b><span>待核</span></div>
                        <div className="sk"><b>{simDone.stats.reject}</b><span>驳回</span></div>
                      </div>
                      <p className="sim-hint">审核已确认，成本表与采购表按确认的名额生成，点开即下载：</p>
                      <div className="sim-arts">
                        {(simDone.artifacts || []).map((a: any) => (
                          <a className="sa" key={a.key} href={a.url} target="_blank" rel="noreferrer" download>
                            <b>{a.name}</b>
                            <small>{a.rows} 行</small>
                            <span>下载 ↓</span>
                          </a>
                        ))}
                      </div>
                      <div className="sim-foot">
                        <span className="sp"></span>
                        <button className="btn primary" onClick={() => { setSimPrev(null); setSimDone(null); setSimStage('check'); }}>
                          关闭
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="sim-kpis">
                        <div className="sk"><b>{simPrev.stats && simPrev.stats.total}</b><span>抽奖记录</span></div>
                        <div className="sk pass"><b>{simPrev.stats && simPrev.stats.pass}</b><span>通过</span></div>
                        <div className="sk review"><b>{simPrev.stats && simPrev.stats.review}</b><span>待核</span></div>
                        <div className="sk reject"><b>{simPrev.stats && simPrev.stats.reject}</b><span>驳回</span></div>
                        <div className="sk"><b>¥{Number((simPrev.stats && simPrev.stats.budget) || 0).toLocaleString('zh-CN')}</b><span>计划预算</span></div>
                        <div className="sk"><b>¥{Number((simPrev.stats && simPrev.stats.realCost) || 0).toLocaleString('zh-CN')}</b><span>通过口径实花</span></div>
                      </div>
                      {simPrev.stats && simPrev.stats.topReasons && simPrev.stats.topReasons.length ? (
                        <div className="sim-reasons">
                          <em>异常覆盖</em>
                          {simPrev.stats.topReasons.map((x: any) => (
                            <span key={x.reason}>
                              {x.reason} <b>{x.n}</b>
                            </span>
                          ))}
                        </div>
                      ) : null}
                      <div className="sim-table-wrap">
                        <table>
                          <thead>
                            <tr>
                              <th>#</th>
                              <th>姓名</th>
                              <th>工号</th>
                              <th>手机号</th>
                              <th>基地</th>
                              <th>金额</th>
                              <th>抽奖时间</th>
                              <th>奖池</th>
                              <th>奖项</th>
                              <th>奖品</th>
                              <th>审核结论</th>
                              <th>说明</th>
                            </tr>
                          </thead>
                          <tbody>
                            {(simPrev.preview || []).map((r: any) => (
                              <tr key={r.requestId} className={`v-${r.verdict}`}>
                                <td>{r.i}</td>
                                <td>{r.name || <i className="miss">空</i>}</td>
                                <td>{r.gonghao || <i className="miss">空</i>}</td>
                                <td>{r.phone}</td>
                                <td>{r.base}</td>
                                <td>{Number(r.amount).toLocaleString('zh-CN')}</td>
                                <td>{r.time || <i className="miss">空</i>}</td>
                                <td>{r.pool}</td>
                                <td>{r.grade}</td>
                                <td>{r.prize}</td>
                                <td>
                                  <span className={`sim-v ${r.verdict}`}>
                                    {r.verdict === 'pass' ? '通过' : r.verdict === 'review' ? '待核' : '驳回'}
                                  </span>
                                </td>
                                <td className="note">{r.note}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <div className="sim-foot">
                        <span className="sim-tip">
                          {simPrev.stats && simPrev.stats.peakCount} 人进巅峰 / {simPrev.stats && simPrev.stats.normalCount} 人进进阶 · 确认后生成成本表与采购表
                        </span>
                        <a
                          className="btn"
                          href={`/api/export/audit?period=${encodeURIComponent(simPrev.period || '')}`}
                          target="_blank"
                          rel="noreferrer"
                          download
                        >
                          导出审核结果.xlsx（5 子表）
                        </a>
                        <button className="btn" onClick={() => { setSimPrev(null); setSimStage('check'); }}>
                          返回改选品
                        </button>
                        <button className="btn primary" onClick={commitSim} disabled={simBusy}>
                          {simBusy ? '生成中…' : '确认 · 生成成本表与采购表'}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            ) : null}

            {/* 面包工作台确认弹窗 */}
            {confirmAsk ? (
              <div className="confirm-mask" onClick={() => setConfirmAsk(null)}>
                <div className="confirm-card" onClick={(e) => e.stopPropagation()}>
                  <div className="confirm-head">
                    <img src={avatarImg} alt="面包" className="confirm-avatar" />
                    <div className="confirm-txt">
                      <b>{confirmAsk.title}</b>
                      <p>{confirmAsk.desc}</p>
                    </div>
                  </div>
                  <ul className="confirm-list">
                    {(confirmAsk.items || []).map((x: string) => (
                      <li key={x}>
                        <span className="cf-dot"></span>
                        {x}
                      </li>
                    ))}
                  </ul>
                  <div className="confirm-acts">
                    <button className="btn" onClick={() => setConfirmAsk(null)}>
                      先不
                    </button>
                    <button
                      className="btn primary"
                      onClick={() => {
                        const fn = confirmAsk.onOk;
                        setConfirmAsk(null);
                        if (fn) fn();
                      }}
                    >
                      {confirmAsk.ok || '确定'}
                    </button>
                  </div>
                </div>
              </div>
            ) : null}

            {/* 一键跑完 · 过程与产物弹窗 */}
            {demoJob ? (
              <div className="demo-mask" onClick={() => { if (demoJob.done) setDemoJob(null); }}>
                <div className="demo-modal" onClick={(e) => e.stopPropagation()}>
                  <header>
                    <h3>
                      {demoJob.done
                        ? demoJob.result && demoJob.result.ok
                          ? `✓ 第 ${demoJob.period || ''} 期已跑完`
                          : '✕ 执行失败'
                        : `⚡ 正在跑第 ${demoJob.period || ''} 期`}
                    </h3>
                    <span className="sp"></span>
                    <span className="demo-elapsed">{((demoJob.elapsed || 0) / 1000).toFixed(1)}s</span>
                    <button className="node-x" onClick={() => setDemoJob(null)}>✕</button>
                  </header>
                  <div className="demo-progress">
                    <div className="demo-bar">
                      <i style={{ width: `${demoJob.pct || 0}%` }} className={demoJob.done ? 'bar-done' : ''}></i>
                    </div>
                    <div className="demo-stage">
                      <span>{demoJob.stage || '准备中'}</span>
                      <b>{demoJob.pct || 0}%</b>
                    </div>
                  </div>
                  <div className="demo-log" ref={demoLogRef}>
                    {(demoJob.logs || []).map((l: any, i: number) => (
                      <div className="demo-log-row" key={i}>
                        <span className="dl-t">+{(l.t / 1000).toFixed(1)}s</span>
                        <span className="dl-x">{l.text}</span>
                      </div>
                    ))}
                    {!demoJob.done ? (
                      <div className="demo-log-row live">
                        <span className="dl-t">···</span>
                        <span className="dl-x">执行中，不要关闭页面</span>
                      </div>
                    ) : null}
                  </div>
                  {demoJob.done && demoJob.result && demoJob.result.ok ? (
                    <div className="demo-final">
                      <div className="demo-kpis">
                        <div className="dk"><b>{demoJob.result.records}</b><span>写入记录</span></div>
                        <div className="dk"><b>{demoJob.result.summary.pass}</b><span>通过</span></div>
                        <div className="dk"><b>{demoJob.result.summary.review}</b><span>待核</span></div>
                        <div className="dk"><b>{demoJob.result.summary.reject}</b><span>驳回</span></div>
                        <div className="dk"><b>{(demoJob.result.feishuFlush && demoJob.result.feishuFlush.pushed) || 0}</b><span>飞书同步</span></div>
                      </div>
                      <div className="da-title">最终产物 · 点开即下载</div>
                      <div className="demo-artifacts">
                        {(demoJob.result.artifacts || []).map((a: any) => (
                          <a className="da-item" key={a.key} href={a.url} target="_blank" rel="noreferrer" download>
                            <b>{a.name}</b>
                            <small>{a.rows} 行</small>
                            <span>下载 ↓</span>
                          </a>
                        ))}
                      </div>
                      <div className="demo-actions">
                        <button className="btn" onClick={() => setDemoJob(null)}>
                          关闭
                        </button>
                        <button className="btn primary" onClick={runDemo} disabled={demoBusy}>
                          再跑一次
                        </button>
                      </div>
                    </div>
                  ) : demoJob.done ? (
                    <div className="demo-final">
                      <div className="demo-err">✕ {demoJob.error || (demoJob.result && demoJob.result.error) || '执行失败'}</div>
                      <div className="demo-actions">
                        <button className="btn" onClick={() => setDemoJob(null)}>
                          关闭
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
            ) : null}

            {/* 节点详情抽屉 */}
            {nodeKey ? (
              <div className="node-mask" onClick={closeNode}>
                <aside className="node-drawer" onClick={(e) => e.stopPropagation()}>
                  <header>
                    <h3>
                      {wfData && wfData.steps ? (wfData.steps.find((x: any) => x.key === nodeKey) || {}).name : ''} · 明细
                    </h3>
                    <button className="node-x" onClick={closeNode}>✕</button>
                  </header>
                  <div className="node-body">
                    {!nodeData ? (
                      <p className="api-note">正在读取明细…</p>
                    ) : (
                      <>
                        {nodeKey === 'created' && nodeData.activity ? (
                          <dl className="kv">
                            <dt>期数</dt><dd>第 {nodeData.activity.period} 期</dd>
                            <dt>起止</dt><dd>{String(nodeData.activity.start || '').slice(0, 10)} → {String(nodeData.activity.end || '').slice(0, 10)}</dd>
                            <dt>进阶门槛</dt><dd>{nodeData.activity.minAmount} 元</dd>
                            <dt>巅峰门槛</dt><dd>{nodeData.activity.peakAmount} 元</dd>
                            <dt>每号次数</dt><dd>{nodeData.activity.maxDraws} 次</dd>
                            <dt>奖池名</dt><dd>{nodeData.activity.peakPoolName} / {nodeData.activity.poolName}</dd>
                          </dl>
                        ) : null}

                        {nodeKey === 'pooled' ? (
                          <>
                            <div className={`node-tip${nodeData.guard && nodeData.guard.ok ? ' ok' : ' bad'}`}>
                              {nodeData.guard && nodeData.guard.ok ? '✓ 配池守卫通过' : '✕ 配池守卫未通过'} · 共 {nodeData.guard ? nodeData.guard.total : 0} 件
                            </div>
                            <div className="prize-list">
                              {(nodeData.prizes || []).map((x: any, i: number) => (
                                <div className="prize-line" key={(x.id || i) + '-p'}>
                                  <span className="pz-pool">{x.pool}</span>
                                  <span className="pz-grade">{x.grade || '—'}</span>
                                  <span className="pz-name">{x.name}</span>
                                  <span className="pz-price">¥{x.price}</span>
                                  <span className="pz-stock">库存 {x.stock == null ? '—' : x.stock}</span>
                                </div>
                              ))}
                            </div>
                          </>
                        ) : null}

                        {nodeKey === 'scripted' ? (
                          <>
                            {scriptBusy && !scriptData ? <p className="api-note">正在生成话术…</p> : null}
                            {scriptData ? (
                              <>
                                <div className="script-head">
                                  <b>当期：{String(scriptData.start || '').slice(5, 10)} → {String(scriptData.end || '').slice(5, 10)}</b>
                                  <button className="btn demo-clear" onClick={() => loadScript(true)} disabled={scriptBusy}>
                                    {scriptBusy ? '生成中…' : '↻ 重新生成'}
                                  </button>
                                </div>

                                <div className="script-block">
                                  <div className="script-title">
                                    汇报版 <button className="script-copy" onClick={() => copyScript(scriptData.report, 'report')}>{copiedKey === 'report' ? '✓ 已复制' : '复制'}</button>
                                  </div>
                                  <pre className="script-pre">{scriptData.report}</pre>
                                </div>

                                <div className="script-block">
                                  <div className="script-title">
                                    社群版 <button className="script-copy" onClick={() => copyScript(scriptData.community, 'community')}>{copiedKey === 'community' ? '✓ 已复制' : '复制'}</button>
                                  </div>
                                  <pre className="script-pre">{scriptData.community}</pre>
                                </div>
                              </>
                            ) : null}
                          </>
                        ) : null}

                        {nodeKey === 'published' || nodeKey === 'running' ? (
                          <>
                            <div className="node-kpis">
                              <span>参与人数 <b>{nodeData.stats.total.people}</b></span>
                              <span>参与人次 <b>{nodeData.stats.total.records}</b></span>
                              <span>累计金额 <b>¥{Number(nodeData.stats.total.amount).toLocaleString('zh-CN')}</b></span>
                            </div>
                            <div className="draw-box">
                              <div className="draw-title">🎯 模拟抽奖（会写入飞书并同步总览）</div>
                              <div className="draw-btns">
                                <button className="btn primary" disabled={drawBusy} onClick={() => doDemoDraw('peak')}>
                                  巅峰池抽一次
                                </button>
                                <button className="btn" disabled={drawBusy} onClick={() => doDemoDraw('normal')}>
                                  进阶池抽一次
                                </button>
                              </div>
                              {drawBusy ? <div className="draw-loading">转盘转动中…</div> : null}
                              {drawRes && drawRes.ok ? (
                                <div className="draw-res">
                                  {drawRes.prize.image ? <img src={drawRes.prize.image} alt={drawRes.prize.name} /> : null}
                                  <div>
                                    <b>{drawRes.prize.name}</b>
                                    <small>{drawRes.prize.grade} · ¥{drawRes.prize.price} · 剩余 {drawRes.remaining == null ? '不限' : drawRes.remaining}</small>
                                    <span>
                                      得主 {drawRes.person.name}（{drawRes.person.base}）· ¥{Number(drawRes.person.amount).toLocaleString('zh-CN')} · {drawRes.person.phone}
                                    </span>
                                    <em className={drawRes.verdict === 'pass' ? 'ok' : ''}>{drawRes.verdict === 'pass' ? '审核通过' : drawRes.verdict === 'review' ? '待核' : '驳回'}</em>
                                  </div>
                                </div>
                              ) : null}
                              {drawRes && !drawRes.ok ? <div className="node-tip bad">✕ {drawRes.error}</div> : null}
                            </div>
                            <p className="node-para">
                              <a className="inline-link" href={`http://47.93.143.106/wheel/?p=${nodeData.period}`} target="_blank" rel="noreferrer">打开正式抽奖页 →</a>
                            </p>
                          </>
                        ) : null}

                        {nodeKey === 'settled' ? (
                          <div className="node-kpis col">
                            <span>参与总人次 <b>{nodeData.settle.total}</b></span>
                            <span>通过 <b>{nodeData.settle.pass}</b></span>
                            <span>待核 <b>{nodeData.settle.review}</b></span>
                            <span>驳回 <b>{nodeData.settle.reject}</b></span>
                            <span>结算时间 <b>{nodeData.settle.settledAt ? new Date(nodeData.settle.settledAt).toLocaleString('zh-CN') : '—'}</b></span>
                          </div>
                        ) : null}

                        {nodeKey === 'reviewed' ? (
                          <>
                            {reviewMsg ? <div className="review-msg">{reviewMsg}</div> : null}
                            <div className="node-sub">待核 {(nodeData.pending || []).length} 条</div>
                            {(nodeData.pending || []).map((x: any, i: number) => (
                              <div className="review-line" key={'pd' + (x.requestId || i)}>
                                <b>{x.name}</b> · {x.phone} · ¥{Number(x.amount).toLocaleString('zh-CN')} · {x.prize}
                                <small>{x.note}</small>
                                <div className="review-acts">
                                  <button className="rv-pass" onClick={() => doReview(x.requestId, 'pass')}>✓ 通过</button>
                                  <button className="rv-reject" onClick={() => doReview(x.requestId, 'reject')}>✕ 驳回</button>
                                </div>
                              </div>
                            ))}
                            {!(nodeData.pending || []).length ? <p className="review-empty">待核已清空 ✓</p> : null}
                            <div className="node-sub">驳回 {(nodeData.rejected || []).length} 条</div>
                            {(nodeData.rejected || []).map((x: any, i: number) => (
                              <div className="review-line" key={'rj' + (x.requestId || i)}>
                                <b>{x.name}</b> · {x.phone} · ¥{Number(x.amount || 0).toLocaleString('zh-CN')} · {x.prize}
                                <small>{x.note}</small>
                                {x.requestId ? (
                                  <div className="review-acts">
                                    <button className="rv-pass" onClick={() => doReview(x.requestId, 'pass')}>改判通过</button>
                                  </div>
                                ) : null}
                              </div>
                            ))}
                            {!(nodeData.pending || []).length && !(nodeData.rejected || []).length ? (
                              <p className="node-para">本期没有待核或驳回记录，审核全部通过。</p>
                            ) : null}
                          </>
                        ) : null}

                        {nodeKey === 'closed' ? (
                          <>
                            <div className="node-kpis col">
                              <span>采购表 <b>{nodeData.tables.purchase}</b> 行</span>
                              <span>领取表 <b>{nodeData.tables.claim}</b> 行</span>
                              <span>成本表 <b>{nodeData.tables.cost}</b> 行</span>
                            </div>
                            <div className="export-btns">
                              {[
                                { type: 'purchase', label: '采购表' },
                                { type: 'claim', label: '领取表' },
                                { type: 'cost', label: '成本表' },
                              ].map((t: any) => (
                                <a
                                  className="btn"
                                  key={t.type}
                                  href={`http://47.93.143.106/api/tables?period=${nodeData.period}&type=${t.type}&format=csv`}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  ↓ 导出{t.label} CSV
                                </a>
                              ))}
                            </div>
                          </>
                        ) : null}

                        {wfData && wfData.steps && nodeKey !== 'reviewed' && !(wfData.steps.find((x: any) => x.key === nodeKey) || {}).done ? (
                          <button className="btn primary node-done" onClick={() => { const st = wfData.steps.find((x: any) => x.key === nodeKey); if (st && st.manualOnly) markWfStep(st.key); else if (st) wfGo(st); closeNode(); }}>
                            标记本节点完成 →
                          </button>
                        ) : null}
                      </>
                    )}
                  </div>
                </aside>
              </div>
            ) : null}

            {/* Toolchain */}
            <div className="toolchain">
              <div className="toolchain-head">
                <h3>真实工具链 · 一键直达</h3>
                <span className="toolchain-sub">每周四审核流程常用工具，点击新标签页打开</span>
              </div>
              <div className="toolchain-grid">
                <UniversalLink
                  className="tool-card"
                  to={wheelPeriod ? `http://47.93.143.106/wheel/?p=${wheelPeriod}` : "http://47.93.143.106/wheel/"}
                  target="_blank"
                  rel="noreferrer"
                >
                  <span className="tool-icon tool-icon-6">🎡</span>
                  <div className="tool-info">
                    <b className="tool-name">抽奖工具</b>
                    <span className="tool-desc">{wheelPeriod ? `第 ${wheelPeriod} 期统一链接 · 群里发同一张转盘，抽奖记录自动回飞书表` : "群里发统一链接收抽奖记录，到点导出中奖名单"}</span>
                  </div>
                  <span className="tool-arrow">→</span>
                </UniversalLink>
                <UniversalLink
                  className="tool-card"
                  to="https://4kwgtksbrrcau.doubaoapps.com/app/app_17fqftxd9et/"
                  target="_blank"
                  rel="noreferrer"
                >
                  <span className="tool-icon tool-icon-2">🧼</span>
                  <div className="tool-info">
                    <b className="tool-name">奖品清洗台</b>
                    <span className="tool-desc">清洗进阶奖池二选一奖品名称，清洗后进审核</span>
                  </div>
                  <span className="tool-arrow">→</span>
                </UniversalLink>
                <UniversalLink
                  className="tool-card"
                  to="https://1echo2026.github.io/raffle-audit/"
                  target="_blank"
                  rel="noreferrer"
                >
                  <span className="tool-icon tool-icon-3">🎯</span>
                  <div className="tool-info">
                    <b className="tool-name">中奖审核工具</b>
                    <span className="tool-desc">导入订单池+问卷，导出中奖名单与高经Top1</span>
                  </div>
                  <span className="tool-arrow">→</span>
                </UniversalLink>
                <UniversalLink
                  className="tool-card"
                  to="https://wcnhlau8lfqp.feishu.cn/wiki/RMlUwO3b2igs2Gkars6c1QF3n8e"
                  target="_blank"
                  rel="noreferrer"
                >
                  <span className="tool-icon tool-icon-5">📋</span>
                  <div className="tool-info">
                    <b className="tool-name">数据核对表</b>
                    <span className="tool-desc">审核后核对中奖数据，检查有无需要调换的</span>
                  </div>
                  <span className="tool-arrow">→</span>
                </UniversalLink>
                <UniversalLink
                  className="tool-card"
                  to="https://1echo2026.github.io/chongfen-caigou-generator/"
                  target="_blank"
                  rel="noreferrer"
                >
                  <span className="tool-icon tool-icon-4">📦</span>
                  <div className="tool-info">
                    <b className="tool-name">采购生成器</b>
                    <span className="tool-desc">按奖品/基地分类生成采购表，记得上传发票</span>
                  </div>
                  <span className="tool-arrow">→</span>
                </UniversalLink>
              </div>
            </div>

            {/* 本期参与数据（来源：审核结果快照） */}
            <div className="panel data-panel">
              <header>
                <h2>本期参与数据</h2>
                <span className="sp"></span>
                <span className="llm-tag">{wheelPeriod ? `第 ${wheelPeriod} 期` : '未配置'}</span>
                <span className={`api-badge${settle ? ' on' : ''}`}>{settle ? '已结算' : '进行中'}</span>
                <button className="btn" onClick={() => setSettleTick((n) => n + 1)}>
                  刷新
                </button>
              </header>
              <div className="pad">
                {typeof location !== 'undefined' && location.protocol === 'https:' ? (
                  <p className="api-note">
                    这是 GitHub 展示版，浏览器不允许它读阿里云的实时数据。本期数据请到
                    <a
                      className="inline-link"
                      href="http://47.93.143.106/"
                      target="_blank"
                      rel="noreferrer"
                    >
                      阿里云工作台
                    </a>
                    查看。
                  </p>
                ) : !settle ? (
                  <p className="api-note">正在读取本期数据…</p>
                ) : !settle.total ? (
                  <p className="api-note">
                    第 {settle.period} 期还没有人参与。活动开始后，这里会按审核结果实时更新参与人数、通过情况与奖品发放。
                  </p>
                ) : (
                  <>
                    <div className="auto-stats">
                      <div className="auto-stat"><b>{settle.total}</b><span>参与人数</span></div>
                      <div className="auto-stat g"><b>{settle.pass}</b><span>审核通过</span></div>
                      <div className="auto-stat o"><b>{settle.review}</b><span>待核</span></div>
                      <div className="auto-stat r"><b>{settle.reject}</b><span>驳回</span></div>
                    </div>

                    <div className="data-rate">
                      <span className="data-rate-label">通过率</span>
                      <div className="data-rate-bar">
                        <i style={{ width: `${Math.round((settle.pass / settle.total) * 100)}%` }}></i>
                      </div>
                      <b>{Math.round((settle.pass / settle.total) * 100)}%</b>
                    </div>

                    <div className="data-cols">
                      <div className="data-col">
                        <div className="auto-out-head">
                          <b>基地参与</b>
                          <span>覆盖 {Object.keys(settle.byBase || {}).length} 个基地</span>
                        </div>
                        <div className="stat-list">
                          {Object.entries(settle.byBase || {}).length === 0 ? (
                            <span className="stat-empty">暂无基地数据</span>
                          ) : (
                            (Object.entries(settle.byBase || {}) as [string, number][])
                              .sort((a, b) => b[1] - a[1])
                              .map(([k, v]) => {
                                const max = Math.max(
                                  ...(Object.values(settle.byBase || {}) as number[]),
                                  1,
                                );
                                return (
                                  <div className="stat-row" key={k}>
                                    <span className="stat-name">{k}</span>
                                    <div className="stat-bar"><i style={{ width: `${Math.round((v / max) * 100)}%` }}></i></div>
                                    <b className="stat-num">{v}</b>
                                  </div>
                                );
                              })
                          )}
                        </div>
                      </div>

                      <div className="data-col">
                        <div className="auto-out-head">
                          <b>奖品发放</b>
                          <span>共 {Object.keys(settle.byPrize || {}).length} 种</span>
                        </div>
                        <div className="stat-list">
                          {Object.entries(settle.byPrize || {}).length === 0 ? (
                            <span className="stat-empty">暂无通过审核的中奖记录</span>
                          ) : (
                            (Object.entries(settle.byPrize || {}) as [string, number][])
                              .sort((a, b) => b[1] - a[1])
                              .slice(0, 8)
                              .map(([k, v]) => {
                                const max = Math.max(
                                  ...(Object.values(settle.byPrize || {}) as number[]),
                                  1,
                                );
                                return (
                                  <div className="stat-row" key={k}>
                                    <span className="stat-name wide">{k}</span>
                                    <div className="stat-bar alt"><i style={{ width: `${Math.round((v / max) * 100)}%` }}></i></div>
                                    <b className="stat-num">{v}</b>
                                  </div>
                                );
                              })
                          )}
                        </div>
                      </div>
                    </div>

                    {(settle.winners || []).length > 0 && (
                      <>
                        <div className="auto-out-head">
                          <b>参与明细</b>
                          <span>最近 {Math.min((settle.winners || []).length, 8)} 条</span>
                        </div>
                        <table className="data-table">
                          <thead>
                            <tr>
                              <th>姓名</th>
                              <th>基地</th>
                              <th>奖池</th>
                              <th>奖品</th>
                              <th>金额</th>
                              <th>结论</th>
                            </tr>
                          </thead>
                          <tbody>
                            {(settle.winners || []).slice(-8).reverse().map((w: any, i: number) => (
                              <tr key={i}>
                                <td>{w.name || '—'}</td>
                                <td>{w.base || '—'}</td>
                                <td>{w.pool || '—'}</td>
                                <td>{w.prize || '—'}</td>
                                <td>{w.amount != null ? `¥${w.amount}` : '—'}</td>
                                <td>
                                  <span className={`verdict ${w.verdict || ''}`}>
                                    {w.verdict === 'pass' ? '通过' : w.verdict === 'review' ? '待核' : w.verdict === 'reject' ? '驳回' : '—'}
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </>
                    )}
                  </>
                )}
              </div>
            </div>
            </>)}

            {view === 'agent' && (
              <div className="agent-view">
                <div className="panel agent-panel">
                  <header>
                    <h2>宠粉运营智能体</h2>
                    <span className="sp"></span>
                    <span className={`api-badge${apiReady ? ' on' : ''}`}>
                      {apiReady ? '接口已就绪' : '未配置接口'}
                    </span>
                    {agentMsgs.length > 0 && (
                      <button className="btn api-eye" onClick={() => setAgentMsgs([])}>
                        清空对话
                      </button>
                    )}
                  </header>
                  <div className="pad">
                    <div className={`agent-sync${agentCtx ? ' on' : ''}`}>
                      <span className="as-dot"></span>
                      <span className="as-text">
                        {agentCtx ? (
                          <>
                            已同步第 <b>{agentCtx.period}</b> 期 · {agentCtx.report.totals.records} 人次 · 通过 {agentCtx.report.funnel.pass} · 金额 ¥
                            {Number(agentCtx.report.totals.amount || 0).toLocaleString('zh-CN')} · 可检索 {agentCtx.searchable} 条
                          </>
                        ) : agentSyncBusy ? (
                          '正在同步本期数据…'
                        ) : (
                          '还没同步本期数据，点右侧重新同步（也能直接聊选品与话术）'
                        )}
                      </span>
                      <span className="sp"></span>
                      <button className="as-btn" onClick={syncAgentData} disabled={agentSyncBusy}>
                        ↻ 重新同步
                      </button>
                      {agentCtx ? (
                        <button
                          className="as-btn primary"
                          onClick={() => {
                            setAgentScene('运营周报 + 迭代策略');
                            setAgentInput(AGENT_SCENE_PROMPTS['周报']);
                          }}
                        >
                          一键生成周报
                        </button>
                      ) : null}
                    </div>
                    <div className="agent-scenes">
                      {AGENT_SCENES.map((sc) => (
                        <button
                          key={sc}
                          className={`agent-chip${agentScene === sc ? ' on' : ''}`}
                          onClick={() => {
                            setAgentScene(sc);
                            const key = Object.keys(AGENT_SCENE_PROMPTS).find((k) => sc.includes(k));
                            if (key) setAgentInput(AGENT_SCENE_PROMPTS[key]);
                          }}
                        >
                          {sc}
                        </button>
                      ))}
                    </div>
                    <div className="agent-log">
                      {agentMsgs.length === 0 ? (
                        <div className="agent-empty">
                          <p>本期数据已经同步过来了，可以直接点场景标签生成内容；新一期方案也可以直接报期数、日期和奖品清单。</p>
                          <p className="agent-empty-hint">
                            例：第 101 期，12.31-1.6，巅峰 4 件预算 40 元内，进阶 8 件二选一预算 20 元内，帮我排一版，并给这期周报。
                          </p>
                        </div>
                      ) : (
                        agentMsgs.map((m, i) => (
                          <div key={i} className={`agent-msg ${m.role}`}>
                            <span className="agent-role">{m.role === 'user' ? '我' : '智能体'}</span>
                            <div className="agent-text">
                              {m.role === 'assistant' ? <AgentText text={m.content} /> : m.content}
                            </div>
                          </div>
                        ))
                      )}
                      {agentBusy && <div className="agent-msg assistant"><span className="agent-role">智能体</span><div className="agent-text agent-typing">正在生成…</div></div>}
                    </div>
                    <div className="agent-input-row">
                      <textarea
                        className="agent-input"
                        placeholder={apiReady ? '描述这一期的需求，回车发送（Shift+回车换行）' : '接口还没配置，先去左侧「设置」填写地址与密钥'}
                        value={agentInput}
                        onChange={(e) => setAgentInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            void sendAgent(agentInput);
                          }
                        }}
                      />
                      <button className="btn primary agent-send" disabled={agentBusy} onClick={() => void sendAgent(agentInput)}>
                        {agentBusy ? '生成中…' : '发送'}
                      </button>
                    </div>
                    <p className="api-note agent-note">
                      当前场景：{agentScene}。本期数据由工作台自动同步（每次跑完一期、每次人工复核后都会刷新）。对话只在本页内存里，刷新即清空；密钥保存在服务器，不进浏览器。
                    </p>
                  </div>
                </div>
              </div>
            )}

            {view === 'settings' && (
              <div className="settings-view">
                <div className="panel api-panel">
                  <header>
                    <h2>接口配置 · 云服务器 &amp; 大模型</h2>
                    <span className="sp"></span>
                    <button
                      className="btn api-eye"
                      onClick={() => {
                        if (apiVisible) {
                          setApiVisible(false);
                          return;
                        }
                        setPwdInput('');
                        setPwdError('');
                        setPwdOpen(true);
                      }}
                    >
                      {apiVisible ? '隐藏明文' : '显示明文'}
                    </button>
                    <span className={`api-badge${apiReady ? ' on' : ''}`}>
                      {apiReady ? '已接通配置' : '未配置'}
                    </span>
                  </header>
                  <div className="pad">
                    <p className="api-top-note">
                      默认脱敏显示，地址与密钥只保存在本机浏览器。需要查看或改动时点右上角「显示明文」。
                    </p>
                    <div className="api-grid">
                      <label className="api-field">
                        <span>云服务器地址</span>
                        <input
                          type="text"
                          readOnly={!apiVisible && apiConfig.serverUrl.trim() !== ''}
                          placeholder="https://your-server.example.com"
                          value={apiVisible ? apiConfig.serverUrl : maskValue(apiConfig.serverUrl)}
                          onChange={(e) => { setApiConfig({ ...apiConfig, serverUrl: e.target.value }); setApiSaved(false); }}
                        />
                      </label>
                      <label className="api-field">
                        <span>大模型接口地址</span>
                        <input
                          type="text"
                          readOnly={!apiVisible && apiConfig.modelEndpoint.trim() !== ''}
                          placeholder="https://ark.cn-beijing.volces.com/api/v3/chat/completions"
                          value={apiVisible ? apiConfig.modelEndpoint : maskValue(apiConfig.modelEndpoint)}
                          onChange={(e) => { setApiConfig({ ...apiConfig, modelEndpoint: e.target.value }); setApiSaved(false); }}
                        />
                      </label>
                      <label className="api-field">
                        <span>模型名称 / 接入点</span>
                        <input
                          type="text"
                          readOnly={!apiVisible && apiConfig.modelName.trim() !== ''}
                          placeholder="ep-xxxxxxxx 或 doubao-pro-32k"
                          value={apiVisible ? apiConfig.modelName : maskValue(apiConfig.modelName)}
                          onChange={(e) => { setApiConfig({ ...apiConfig, modelName: e.target.value }); setApiSaved(false); }}
                        />
                      </label>
                      <label className="api-field">
                        <span>API Key</span>
                        <input
                          type={apiVisible ? 'text' : 'password'}
                          readOnly={!apiVisible && apiConfig.apiKey.trim() !== ''}
                          placeholder="只保存在本机浏览器"
                          value={apiVisible ? apiConfig.apiKey : (apiConfig.apiKey.trim() ? '••••••••' : '')}
                          onChange={(e) => { setApiConfig({ ...apiConfig, apiKey: cleanKey(e.target.value) }); setApiSaved(false); }}
                        />
                      </label>
                    </div>
                    <div className="api-foot">
                      <span className="api-note">
                        地址与密钥只存在你自己的浏览器里，不写进代码、不随站点发布；未接真实服务前不会发起请求。
                      </span>
                      <span className="sp"></span>
                      {apiSaved && <span className="api-saved">已保存</span>}
                      <button className="btn" onClick={() => { setApiConfig({ ...EMPTY_API_CONFIG }); setApiSaved(false); setApiVisible(false); }}>
                        清空
                      </button>
                      <button
                        className="btn primary"
                        onClick={() => {
                          try {
                            scopedStorage.setItem(API_KEY, JSON.stringify(apiConfig));
                          } catch (e) {
                            logger.error('saveApiConfig failed:', String(e));
                          }
                          setApiSaved(true);
                          setApiVisible(false);
                          toast.success('接口配置已保存到本机');
                        }}
                      >
                        保存配置
                      </button>
                    </div>
                  </div>
                </div>

                <div className="panel settings-note">
                  <header>
                    <h2>使用提示</h2>
                  </header>
                  <div className="pad">
                    <p className="api-note">
                      总览页底部的「本期参与数据」读的是服务端审核结果快照，不需要配置项；
                      上面的接口地址与密钥只服务于话术/素材这类文本生成。
                    </p>
                  </div>
                </div>

                {pwdOpen && (
                  <div className="api-auth-mask" onClick={() => { setPwdOpen(false); setPwdInput(''); setPwdError(''); }}>
                    <div className="api-auth-box" onClick={(e) => e.stopPropagation()}>
                      <h3>请输入密码</h3>
                      <p className="api-auth-tip">查看地址与密钥明文需要验证密码。</p>
                      <input
                        className="api-auth-input"
                        type="password"
                        autoFocus
                        placeholder="请输入密码"
                        value={pwdInput}
                        onChange={(e) => { setPwdInput(e.target.value); setPwdError(''); }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            verifyPwd(pwdInput);
                          }
                          if (e.key === 'Escape') { setPwdOpen(false); setPwdInput(''); setPwdError(''); }
                        }}
                      />
                      {pwdError && <p className="api-auth-err">{pwdError}</p>}
                      <div className="api-auth-foot">
                        <button className="btn" onClick={() => { setPwdOpen(false); setPwdInput(''); setPwdError(''); }}>
                          取消
                        </button>
                        <button
                          className="btn primary"
                          onClick={() => { verifyPwd(pwdInput); }}
                        >
                          确定
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* 按天视图：例行任务 + 当天链接流程图 */}
            {typeof view === 'number' &&
              (() => {
                const dayTask = weeklyTasks.find((t) => t.day === view) || weeklyTasks[1];
                const dayLinks = customLinks.filter((l) => l.day === view);
                return (
                  <div className="day-view">
                    <div className="panel">
                      <header>
                        <h2>{dayTask.name} · 今日任务</h2>
                        <span className="sp"></span>
                        <button className="btn" onClick={() => openLinkModal(view)}>
                          ＋ 添加链接
                        </button>
                      </header>
                      <div className="pad">
                        {dayTask.isRest && dayTask.tasks.length === 0 ? (
                          <div className="day-rest">今天是休息日 🥐 想加任务直接在下面加一条</div>
                        ) : null}
                        <ul className="day-tasks">
                          {dayTask.tasks.map((t, i) => {
                            const done = isTaskDone(view, t);
                            const editing = !!taskEdit && taskEdit.day === view && taskEdit.idx === i;
                            return (
                              <li
                                key={`${t}-${i}`}
                                className={`day-task${done ? ' done' : ''}`}
                                onClick={editing ? undefined : () => toggleTask(view, t)}
                              >
                                {editing ? (
                                  <input
                                    className="day-task-input"
                                    value={taskEditVal}
                                    autoFocus
                                    placeholder="改完回车保存，清空回车即删除"
                                    onChange={(e) => setTaskEditVal(e.target.value)}
                                    onBlur={commitEditTask}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') commitEditTask();
                                      if (e.key === 'Escape') cancelEditTask();
                                    }}
                                  />
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      className={`ttp-check ttp-check-btn${done ? ' on' : ''}`}
                                      title="勾选完成"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        toggleTask(view, t);
                                      }}
                                    >
                                      {done && '✓'}
                                    </button>
                                    <span className="ttp-text">{t}</span>
                                    <span className="day-task-acts">
                                      <button
                                        type="button"
                                        className="task-act"
                                        title="修改这条"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          startEditTask(view, i, t);
                                        }}
                                      >
                                        ✎
                                      </button>
                                      <button
                                        type="button"
                                        className="task-act del"
                                        title="删除这条"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          removeTask(view, i);
                                        }}
                                      >
                                        ✕
                                      </button>
                                    </span>
                                  </>
                                )}
                              </li>
                            );
                          })}
                          <li className="day-task add-row">
                            <span className="add-plus">＋</span>
                            <input
                              className="day-task-input add"
                              value={newTaskVal}
                              placeholder="添加一条任务，回车保存"
                              onChange={(e) => setNewTaskVal(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') addTask(view);
                              }}
                            />
                            <button type="button" className="btn small" onClick={() => addTask(view)}>
                              添加
                            </button>
                          </li>
                        </ul>
                        <div className="day-task-tip">
                      <span>任务存在本机浏览器，随改随存</span>
                      <button type="button" className="link-mini" onClick={() => restoreDayTasks(view)}>
                        恢复默认任务
                      </button>
                    </div>
                      </div>
                    </div>

                    <div className="panel">
                      <header>
                        <h2>当天链接流程</h2>
                        <span className="sp"></span>
                        <span className="flow-hint">拖动卡片可调整顺序，也可拖到其他一天</span>
                      </header>
                      <div className="pad">
                        {dayLinks.length === 0 ? (
                          <div className="link-empty">
                            <span className="link-empty-icon">🔗</span>
                            <b>这一天还没有链接</b>
                            <span>点右上角「添加链接」，把这一天要用的工具或网页挂到流程上。</span>
                            <button className="btn primary" onClick={() => openLinkModal(view)}>
                              ＋ 添加第一个链接
                            </button>
                          </div>
                        ) : (
                          <div
                            className="flow-row"
                            onDragOver={onRowDragOver}
                            onDrop={(e) => onRowDrop(e, view)}
                          >
                            {dayLinks.map((link, i) => (
                              <Fragment key={link.id}>
                                {i > 0 && <span className="flow-arrow">→</span>}
                                <div
                                  className={`flow-card${draggedId === link.id ? ' dragging' : ''}`}
                                  draggable
                                  onDragStart={(e) => onCardDragStart(e, link.id)}
                                  onDragEnd={onCardDragEnd}
                                  onDragOver={(e) => e.preventDefault()}
                                  onDrop={(e) => onCardDrop(e, link.id, view)}
                                  onContextMenu={(e) => {
                                    e.preventDefault();
                                    startRename(link);
                                  }}
                                >
                                  <button
                                    className="link-del"
                                    title="删除这条链接"
                                    onClick={() => removeLink(link.id)}
                                  >
                                    ×
                                  </button>
                                  <UniversalLink
                                    className="flow-card-main"
                                    to={link.url}
                                    target="_blank"
                                    rel="noreferrer"
                                  >
                                    <span className="link-icon">{link.icon || '🔗'}</span>
                                    <div className="link-info">
                                      {renamingId === link.id ? (
                                        <input
                                          className="link-rename-input"
                                          value={renameVal}
                                          autoFocus
                                          onChange={(e) => setRenameVal(e.target.value)}
                                          onBlur={commitRename}
                                          onKeyDown={(e) => {
                                            if (e.key === 'Enter') commitRename();
                                            if (e.key === 'Escape') setRenamingId(null);
                                          }}
                                        />
                                      ) : (
                                        <b className="link-name">{link.name}</b>
                                      )}
                                      <span className="link-url">{prettyUrl(link.url)}</span>
                                    </div>
                                    <span className="link-arrow">↗</span>
                                  </UniversalLink>
                                </div>
                              </Fragment>
                            ))}
                            <button className="flow-add" onClick={() => openLinkModal(view)}>
                              <span className="link-add-plus">＋</span>
                              <span>添加链接</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })()}


          </div>
        </div>
      </div>

      {/* Modal */}
      <div className={`scrim${modalOpen ? ' on' : ''}`} onClick={() => openModal(false)}></div>
      <div className={`modal activity-modal${modalOpen ? ' on' : ''}`}>
        <h3>新建一期宠粉活动</h3>
        <p style={{ color: 'var(--muted)' }}>
          填好这期活动的基本信息，帮你排好奖池和话术。
        </p>

        <div className="form-body">
          {/* 活动期数 + 日期 */}
          <div className="form-row">
            <div className="form-field">
              <label className="form-label">
                活动期数 <span className="req">*</span>
              </label>
              <input
                className="field"
                type="number"
                value={form.period}
                onChange={(e) => setForm((p) => ({ ...p, period: Number(e.target.value) || 0 }))}
                placeholder="如 92"
              />
              {formErrors.period && (
                <span className="form-error">{formErrors.period}</span>
              )}
            </div>
            <div className="form-field">
              <label className="form-label">
                活动日期 <span className="req">*</span>
              </label>
              <input
                className="field"
                type="text"
                value={form.date}
                onChange={(e) => setForm((p) => ({ ...p, date: e.target.value }))}
                placeholder="如 2026.11.04"
              />
              {formErrors.date && <span className="form-error">{formErrors.date}</span>}
            </div>
          </div>

          {/* 覆盖基地 */}
          <div className="form-field">
            <label className="form-label">覆盖基地（可多选）</label>
            <div className="base-checks">
              {ALL_BASE_CITIES.map((city) => {
                const checked = form.bases.includes(city);
                return (
                  <label key={city} className={`check-chip${checked ? ' on' : ''}`}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        setForm((p) => ({
                          ...p,
                          bases: e.target.checked
                            ? [...p.bases, city]
                            : p.bases.filter((b) => b !== city),
                        }));
                      }}
                    />
                    {city}
                  </label>
                );
              })}
            </div>
          </div>

          {/* 奖池分组 - 巅峰 */}
          <div className="pool-block">
            <div className="pool-head">
              <span className="pool-dot peak"></span>
              <b>巅峰奖池 · 4 个等级</b>
            </div>
            <div className="peak-grid">
              {PEAK_LEVELS.map((level, i) => (
                <div key={level} className="form-field">
                  <label className="form-label sm">{level}</label>
                  <input
                    className="field"
                    value={form.peakPrizes[i] || ''}
                    onChange={(e) => {
                      setForm((p) => {
                        const next = [...p.peakPrizes];
                        next[i] = e.target.value;
                        return { ...p, peakPrizes: next };
                      });
                    }}
                    placeholder={`请输入${level}奖品`}
                  />
                </div>
              ))}
            </div>
          </div>

          {/* 奖池分组 - 进阶二选一 */}
          <div className="pool-block">
            <div className="pool-head">
              <span className="pool-dot advanced"></span>
              <b>进阶奖池 · 4 等级 × 二选一</b>
              <span className="pool-sub">每等 2 个选项，共 8 个奖品位</span>
            </div>
            <div className="advanced-list">
              {ADVANCED_LEVELS.map((level, i) => (
                <div key={level} className="advanced-row">
                  <span className="adv-level">{level}</span>
                  <div className="adv-options">
                    <input
                      className="field"
                      value={form.advancedPrizes[i]?.a || ''}
                      onChange={(e) => {
                        setForm((p) => {
                          const next = p.advancedPrizes.map((x, idx) =>
                            idx === i ? { ...x, a: e.target.value } : x,
                          );
                          return { ...p, advancedPrizes: next };
                        });
                      }}
                      placeholder="选项 A"
                    />
                    <span className="vs">/</span>
                    <input
                      className="field"
                      value={form.advancedPrizes[i]?.b || ''}
                      onChange={(e) => {
                        setForm((p) => {
                          const next = p.advancedPrizes.map((x, idx) =>
                            idx === i ? { ...x, b: e.target.value } : x,
                          );
                          return { ...p, advancedPrizes: next };
                        });
                      }}
                      placeholder="选项 B"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 金穗盲盒 */}
          <div className="pool-block">
            <div className="pool-head">
              <span className="pool-dot golden"></span>
              <b>金穗盲盒</b>
              <span className="pool-sub">压轴彩蛋奖品</span>
            </div>
            <input
              className="field"
              value={form.goldenBlindBox}
              onChange={(e) => setForm((p) => ({ ...p, goldenBlindBox: e.target.value }))}
              placeholder="请输入盲盒奖品名称"
            />
          </div>
        </div>

        <div className="acts">
          <button className="btn" onClick={() => openModal(false)}>
            取消
          </button>
          <button className="btn primary" onClick={handleSchedule}>
            开始排产
          </button>
        </div>
      </div>

      {/* 添加链接弹窗 */}
      <div className={`scrim${periodModal ? ' on' : ''}`} onClick={() => setPeriodModal(false)}></div>
      <div className={`modal period-modal${periodModal ? ' on' : ''}`}>
        <h3>开始新一期 · 自动配池</h3>
        <p className="link-modal-sub">
          时间按「周四开、下周三收」自动算好，选品按锚点自动配 12 件：巅峰 1-4 各 1 件、进阶 1-4 各 2 件（二选一）。确认后即建期 + 配池。
        </p>
        <div className="pe-time">
          <label>
            <span>期数</span>
            <input
              className="field"
              inputMode="numeric"
              value={newPeriod.period}
              onChange={(e) => setNewPeriod((p) => ({ ...p, period: e.target.value.replace(/[^\d]/g, '') }))}
              placeholder="例如 98"
            />
          </label>
          <label>
            <span>开始（周四）</span>
            <input
              className="field"
              type="date"
              value={newPeriod.start}
              onChange={(e) => setNewPeriod((p) => ({ ...p, start: e.target.value }))}
            />
          </label>
          <label>
            <span>结束（周三）</span>
            <input
              className="field"
              type="date"
              value={newPeriod.end}
              onChange={(e) => setNewPeriod((p) => ({ ...p, end: e.target.value }))}
            />
          </label>
        </div>
        <div className="pe-head">
          <b>本期选品</b>
          <span className="pe-sum">
            {suggestBusy
              ? '正在按锚点配方挑选…'
              : suggest && suggest.items
              ? `${suggest.items.length} 件 · 合计采购 ¥${suggest.items.reduce((a: number, x: any) => a + (Number(x.price) || 0) * (Number(x.stock) || 0), 0).toFixed(2)}`
              : '暂无选品数据'}
          </span>
        </div>
        <div className="pe-grid">
          {[0, 1, 2].map((row) =>
            row === 0 ? (
              <div className="pe-row" key="p">
                {['巅峰1', '巅峰2', '巅峰3', '巅峰4'].map((g) => renderPick(g, 0))}
              </div>
            ) : (
              <div className="pe-row" key={'a' + row}>
                {['进阶1', '进阶2', '进阶3', '进阶4'].map((g) => renderPick(g, row - 1))}
              </div>
            ),
          )}
        </div>
        <div className="sim-plan">
          <div className="sp-head">
            <b>按成本表比例排名额</b>
            <label className="sp-people">
              预测参与人数
              <input
                className="field"
                inputMode="numeric"
                value={simPeople}
                onChange={(e) => setSimPeople(Number(e.target.value.replace(/[^\d]/g, '')) || 0)}
                onBlur={() => loadSimPlan()}
              />
              人
            </label>
            <button className="btn sp-refresh" onClick={() => loadSimPlan()} type="button">
              ↻ 重算
            </button>
          </div>
          {simPlan ? (
            <>
              <div className="sp-kpis">
                <span className="spk peak">
                  巅峰 <b>{simPlan.peakCount}</b> 人 · {simPlan.peakRatio}%
                </span>
                <span className="spk normal">
                  进阶 <b>{simPlan.normalCount}</b> 人 · {simPlan.normalRatio}%
                </span>
                <span className="spk">
                  预算 <b>¥{Number(simPlan.budget).toLocaleString('zh-CN')}</b>
                </span>
                <span className="spk">
                  人均 <b>¥{simPlan.avgCost}</b>
                </span>
              </div>
              <div className="sp-items">
                {simPlan.items.map((it: any) => (
                  <div className={`sp-item ${it.pool}`} key={it.name}>
                    <em>{it.grade}</em>
                    <span>{it.name}</span>
                    <b>{it.count} 件</b>
                    <small>¥{Number(it.cost).toLocaleString('zh-CN')}</small>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className="sp-tip">正在按成本表比例试算名额…</p>
          )}
        </div>
        <div className="modal-actions">
          <button className="btn pe-shuffle" onClick={shuffleSuggest} disabled={suggestBusy}>
            {suggestBusy ? '重选中…' : '↻ 换一批'}
          </button>
          <span className="sp"></span>
          <button className="btn" onClick={() => setPeriodModal(false)}>
            取消
          </button>
          <button
            className="btn primary"
            disabled={periodBusy}
            onClick={startNewPeriod}
          >
            {periodBusy ? '建期并跑数中…' : `确认选品 · 开始第 ${newPeriod.period || '?'} 期`}
          </button>
        </div>
      </div>

      <div
        className={`scrim${linkModalOpen ? ' on' : ''}`}
        onClick={() => setLinkModalOpen(false)}
      ></div>
      <div className={`modal link-modal${linkModalOpen ? ' on' : ''}`}>
        <h3>添加常用链接</h3>
        <p className="link-modal-sub">给网页起个名字、贴上网址，保存后以卡片形式展示，点击即可跳转。</p>
        <div className="form-body">
          <div className="form-field">
            <label className="form-label">
              链接名称 <span className="req">*</span>
            </label>
            <input
              className="field"
              value={linkForm.name}
              onChange={(e) => setLinkForm((p) => ({ ...p, name: e.target.value }))}
              placeholder="如：奖品清洗台"
            />
          </div>
          <div className="form-field">
            <label className="form-label">
              网址 <span className="req">*</span>
            </label>
            <input
              className="field"
              value={linkForm.url}
              onChange={(e) => setLinkForm((p) => ({ ...p, url: e.target.value }))}
              placeholder="https://..."
            />
          </div>
          <div className="form-field">
            <label className="form-label">图标（可选，填 emoji）</label>
            <input
              className="field"
              value={linkForm.icon}
              onChange={(e) => setLinkForm((p) => ({ ...p, icon: e.target.value }))}
              placeholder="如 🧩"
            />
          </div>
          <div className="form-field">
            <label className="form-label">归属星期 <span className="req">*</span></label>
            <select
              className="field"
              value={linkForm.day}
              onChange={(e) => setLinkForm((p) => ({ ...p, day: Number(e.target.value) }))}
            >
              {SIDE_DAYS.map((d) => (
                <option key={d} value={d}>{SIDE_DAY_NAME[d]}</option>
              ))}
            </select>
          </div>
          {linkErr && <span className="form-error">{linkErr}</span>}
        </div>
        <div className="acts">
          <button className="btn" onClick={() => setLinkModalOpen(false)}>
            取消
          </button>
          <button className="btn primary" onClick={addLink}>
            保存卡片
          </button>
        </div>
      </div>
    </div>
  );
}

/* —— 基地分布环形饼图（点击扇区/图例查看该基地明细） —— */
function BasePie({ data, total, accent, active, onPick }: any) {
  const list = (data || []).slice(0, 8);
  const sum = list.reduce((s: number, x: any) => s + (Number(x.count) || 0), 0) || 1;
  const palettes = accent
    ? ['#b0663c', '#c7895c', '#d8a67d', '#e7c19e', '#c9a184', '#a97f5f', '#e0b58a', '#8f5f3f']
    : ['#7c9a6e', '#96b189', '#b0c6a1', '#c9d8bb', '#8fae80', '#a5bd96', '#6b8a5f', '#d6e3ca'];
  const R = 74;
  const r0 = 26;
  const C = 100;
  const seg = (a0: number, a1: number) => {
    const pt = (a: number, r: number) => [C + r * Math.cos(a), C + r * Math.sin(a)];
    const [x0, y0] = pt(a0, R);
    const [x1, y1] = pt(a1, R);
    const [x2, y2] = pt(a1, r0);
    const [x3, y3] = pt(a0, r0);
    return `M${x0.toFixed(2)},${y0.toFixed(2)} A${R},${R} 0 0 1 ${x1.toFixed(2)},${y1.toFixed(2)} L${x2.toFixed(2)},${y2.toFixed(2)} A${r0},${r0} 0 0 0 ${x3.toFixed(2)},${y3.toFixed(2)} Z`;
  };
  let angle = -Math.PI / 2;
  const arcs = list.map((x: any, i: number) => {
    const sweep = Math.PI * 2 * ((Number(x.count) || 0) / sum);
    const a0 = angle + 0.008;
    const a1 = angle + sweep - 0.008;
    angle += sweep;
    return { name: x.name, count: x.count, d: a1 > a0 ? seg(a0, a1) : '', color: palettes[i % palettes.length] };
  });
  return (
    <div className="stat-pie">
      <div className="pie-wrap">
        <svg viewBox="0 0 200 200" className="pie-svg">
          {arcs.map((a: any) => (
            <path
              key={a.name}
              d={a.d}
              fill={a.color}
              className={`pie-seg${active === a.name ? ' seg-on' : ''}`}
              onClick={() => onPick(a.name)}
            />
          ))}
        </svg>
        <div className="pie-center">
          <b>{total}</b>
          <span>人次</span>
        </div>
      </div>
      <div className="pie-legend">
        {arcs.map((a: any) => (
          <button
            key={a.name}
            className={`legend-item${active === a.name ? ' legend-on' : ''}`}
            onClick={() => onPick(a.name)}
          >
            <i style={{ background: a.color }}></i>
            <span className="lg-name">{a.name}</span>
            <b>{a.count}</b>
            <small>{Math.round((a.count / sum) * 100)}%</small>
          </button>
        ))}
      </div>
    </div>
  );
}

/* —— 奖品查询系统（RAG：字段精确 + 字符向量召回）—— */
const SEARCH_TIPS = ['护手霜', '第 100 期', 'DEMO21', '合肥', '13830000020'];
const VERDICT_LABEL: Record<string, string> = { pass: '通过', review: '待核', reject: '驳回' };

function PrizeSearch() {
  const [q, setQ] = useState('');
  const [res, setRes] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<string>('');
  const [err, setErr] = useState('');

  useEffect(() => {
    const text = q.trim();
    if (!text) {
      setRes(null);
      setErr('');
      return;
    }
    const t = window.setTimeout(() => {
      setBusy(true);
      setErr('');
      fetch(`/api/search?q=${encodeURIComponent(text)}&limit=10`, { cache: 'no-store' })
        .then((r) => r.json())
        .then((j) => {
          if (!j || !j.ok) throw new Error((j && j.error) || '检索失败');
          setRes(j);
          setOpen(true);
        })
        .catch(() => setErr('检索库只在阿里云版可用（GitHub 展示版是静态页）'))
        .finally(() => setBusy(false));
    }, 260);
    return () => window.clearTimeout(t);
  }, [q]);

  const rows = (res && res.results) || [];

  return (
    <div className="ps">
      <div className="ps-head">
        <b>奖品查询系统</b>
        <span className="ps-sub">手机号 / 姓名 / 工号 / 奖品 / 期数</span>
        <span className="sp"></span>
        {res ? (
          <span className="ps-meta">
            {res.total} 条命中 · 索引 {res.indexed} · {res.took}ms · {res.dim} 维向量
          </span>
        ) : (
          <span className="ps-meta">{busy ? '检索中…' : '输入关键词即时检索'}</span>
        )}
      </div>
      <div className={`ps-box${open && q ? ' on' : ''}`}>
        <svg className="ps-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="11" cy="11" r="7" />
          <path d="M16.5 16.5L21 21" strokeLinecap="round" />
        </svg>
        <input
          className="ps-input"
          value={q}
          placeholder="试试：护手霜 / 第 100 期 / DEMO21 / 合肥 / 13830000020"
          onChange={(e) => setQ(e.target.value)}
          onFocus={() => q && setOpen(true)}
        />
        {q ? (
          <button className="ps-clear" onClick={() => { setQ(''); setOpen(false); setRes(null); }}>
            ✕
          </button>
        ) : null}
      </div>
      {!q ? (
        <div className="ps-tips">
          {SEARCH_TIPS.map((t) => (
            <button key={t} className="ps-tip" onClick={() => setQ(t)}>
              {t}
            </button>
          ))}
        </div>
      ) : null}
      {err ? <div className="ps-err">{err}</div> : null}
      {open && q && res ? (
        <div className="ps-panel">
          {rows.length === 0 ? (
            <div className="ps-empty">
              没有命中。换个写法试试：奖品只输关键词（如「护手霜」）、期数写「第 100 期」、手机号可只输后 4 位。
            </div>
          ) : (
            <>
              <div className="ps-cols">
                <span>期数</span>
                <span>姓名</span>
                <span>手机号</span>
                <span>工号</span>
                <span>奖品</span>
                <span>基地</span>
                <span>金额</span>
                <span>结论</span>
              </div>
              {rows.map((r: any, i: number) => {
                const key = `${r.period}-${r.name}-${r.phone}-${i}`;
                const isOn = detail === key;
                return (
                  <div key={key} className="ps-item-wrap">
                    <button className={`ps-row${isOn ? ' on' : ''}`} onClick={() => setDetail(isOn ? '' : key)}>
                      <span className="c1">{r.period}</span>
                      <span className="c2">{r.name}</span>
                      <span className="c3">{r.phoneMasked || '—'}</span>
                      <span className="c4">{r.gonghao || '—'}</span>
                      <span className="c5">{r.prize || '—'}</span>
                      <span className="c6">{r.base || '—'}</span>
                      <span className="c7">¥{Number(r.amount || 0).toLocaleString('zh-CN')}</span>
                      <span className={`c8 v-${r.verdict || 'prize'}`}>{VERDICT_LABEL[r.verdict] || '配置'}</span>
                    </button>
                    {isOn ? (
                      <div className="ps-detail">
                        <div className="psd-kv">
                          <span>奖池</span>
                          <b>{r.grade && r.grade.startsWith(r.pool) ? r.grade : `${r.pool}${r.grade ? ` · ${r.grade}` : ''}`}</b>
                          <span>命中字段</span><b>{(r.hits || []).join(' / ') || '向量相似'}</b>
                          <span>相关度</span><b>{r.score} 分（余弦 {r.sim}）</b>
                          <span>备注</span><b>{r.note || '—'}</b>
                        </div>
                        <div className="psd-acts">
                          {r.kind === 'record' ? (
                            <>
                              <button className="btn psd-btn" onClick={() => setQ(String(r.phone || r.name || ''))}>
                                以该手机号继续查
                              </button>
                              <button className="btn psd-btn" onClick={() => setQ(r.name || '')}>
                                查这个人的全部记录
                              </button>
                            </>
                          ) : (
                            <button className="btn psd-btn" onClick={() => setQ(r.prize || '')}>
                              看这件奖品都发给了谁
                            </button>
                          )}
                        </div>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

/* —— 智能体输出渲染：支持标题 / 粗体 / 表格 / 列表 / 代码块 —— */
function inlineMd(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((p, i) =>
    p.startsWith('**') && p.endsWith('**') ? <b key={i}>{p.slice(2, -2)}</b> : <span key={i}>{p}</span>,
  );
}

function AgentText({ text }: { text: string }) {
  const lines = String(text || '').split('\n');
  const out: any[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (/^```/.test(line.trim())) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i].trim())) {
        buf.push(lines[i]);
        i++;
      }
      i++;
      out.push(
        <pre className="agent-pre" key={`c${out.length}`}>
          {buf.join('\n')}
        </pre>,
      );
      continue;
    }
    if (/^\s*\|/.test(line) && i + 1 < lines.length && /^\s*\|[\s:|-]+\|?\s*$/.test(lines[i + 1])) {
      const cells = (s: string) =>
        s.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
      const head = cells(line);
      const body: string[][] = [];
      i += 2;
      while (i < lines.length && /^\s*\|/.test(lines[i])) {
        body.push(cells(lines[i]));
        i++;
      }
      out.push(
        <div className="agent-table-wrap" key={`t${out.length}`}>
          <table className="agent-table">
            <thead>
              <tr>
                {head.map((h, k) => (
                  <th key={k}>{inlineMd(h)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {body.map((r, ri) => (
                <tr key={ri}>
                  {r.map((c, ci) => (
                    <td key={ci}>{inlineMd(c)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    const hm = line.match(/^(#{1,4})\s+(.*)$/);
    if (hm) {
      const lvl = hm[1].length;
      out.push(
        <div className={`agent-h agent-h${lvl}`} key={`h${out.length}`}>
          {inlineMd(hm[2])}
        </div>,
      );
      i++;
      continue;
    }
    const bm = line.match(/^\s*[-*]\s+(.*)$/);
    if (bm) {
      out.push(
        <div className="agent-li" key={`l${out.length}`}>
          <span className="agent-li-dot">•</span>
          <span>{inlineMd(bm[1])}</span>
        </div>,
      );
      i++;
      continue;
    }
    if (!line.trim()) {
      i++;
      continue;
    }
    out.push(
      <p className="agent-p" key={`p${out.length}`}>
        {inlineMd(line)}
      </p>,
    );
    i++;
  }
  return <div className="agent-rich">{out}</div>;
}
