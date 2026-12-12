import {
  addDays,
  formatChineseDate,
  formatDateParts,
  getWeekday,
  parseDateStr,
} from './date.js';
import { STATUS_IDS } from './defaults.js';
import { formatRecurrenceSummary } from './recurrence.js';
import type {
  Area,
  CaptureBucket,
  ParsedCaptureTask,
  Priority,
  Project,
  RecurrenceRule,
} from './types.js';

const CN_NUM_MAP: Record<string, number> = {
  零: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
  十: 10,
};

const CN_WEEKDAY_MAP: Record<string, number> = {
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  日: 7,
  天: 7,
  末: 6,
};

const CN_LUNAR_MONTH_MAP: Record<string, number> = {
  正: 1,
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
  十: 10,
  冬: 11,
  十一: 11,
  腊: 12,
  十二: 12,
};

const AREA_KEYWORDS: Record<string, string[]> = {
  工作: ['合同', '会议', '汇报', '项目', '服务器', '客户', '甲方', '乙方', '邮件', '报销', '上线', '运维', '需求', '方案', '周报', '盖章', '交付', '同事', '老板', '工单', '代码', '部署'],
  财务: ['工资', '月薪', '房贷', '账单', '发票', '税务', '转账', '理财', '基金', '股票', '记账', '还款', '信用卡', '报税', '财务', '预算', '对账', '社保', '公积金'],
  健康: ['锻炼', '健身', '跑步', '运动', '体检', '医院', '吃药', '牙医', '看病', '睡眠', '复查', '挂号', '游泳', '拉伸', '减肥'],
  学习: ['看书', '读书', '课程', '学习', '英语', '复习', '考试', '笔记', '教程', '论文', '阅读', '背单词', '刷题'],
  家庭: ['爸妈', '父母', '孩子', '女儿', '儿子', '老婆', '老公', '家里', '纪念日', '生日', '过节', '老人', '接送', '家长会'],
  生活: ['快递', '物业', '水电', '滤芯', '维修', '理发', '买菜', '超市', '旅行', '机票', '酒店', '保洁', '打扫', '洗车', '保养', '交电费', '充燃气'],
};

function parseChineseInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (/^\d+$/.test(trimmed)) return parseInt(trimmed, 10);
  if (trimmed === '初一') return 1;
  const clean = trimmed.replace(/^初/, '');
  if (clean in CN_NUM_MAP) return CN_NUM_MAP[clean];
  if (clean.startsWith('十') && clean.length === 2 && clean[1] in CN_NUM_MAP) {
    return 10 + CN_NUM_MAP[clean[1]];
  }
  if (clean.startsWith('廿') && clean.length === 2 && clean[1] in CN_NUM_MAP) {
    return 20 + CN_NUM_MAP[clean[1]];
  }
  if (clean === '二十' || clean === '廿') return 20;
  if (clean === '三十') return 30;
  if (clean.length === 3 && clean[1] === '十' && clean[0] in CN_NUM_MAP && clean[2] in CN_NUM_MAP) {
    return CN_NUM_MAP[clean[0]] * 10 + CN_NUM_MAP[clean[2]];
  }
  if (clean.length === 2 && clean[1] === '十' && clean[0] in CN_NUM_MAP) {
    return CN_NUM_MAP[clean[0]] * 10;
  }
  return null;
}

function matchAreaId(text: string, areas: Area[]): string | null {
  if (!areas.length) return null;
  // Strip calendar terms like "工作日"/"休息日" before matching area names (avoids false "工作" match on "第一个工作日核对月薪")
  const normalized = text.replace(/工作日|休息日/g, '');
  // Built-in Chinese keyword match first (more specific than short 2-char area names)
  for (const [domainName, keywords] of Object.entries(AREA_KEYWORDS)) {
    if (keywords.some((kw) => normalized.includes(kw))) {
      const found = areas.find((a) => a.name.includes(domainName) || domainName.includes(a.name));
      if (found) return found.id;
    }
  }
  // Direct area name mention fallback
  for (const area of areas) {
    if (area.name && normalized.includes(area.name)) return area.id;
  }
  return null;
}

function extractPriority(text: string): Priority {
  if (/紧急|加急|非常急|很急|特别急|火急|十万火急|务必|优先|高优|立刻|马上处理/.test(text)) {
    return 'high';
  }
  if (/重要|尽快|中优/.test(text)) {
    return 'medium';
  }
  if (/不急|有空再|顺便|低优|随便/.test(text)) {
    return 'low';
  }
  return 'none';
}

function extractAssignee(text: string): string | null {
  const patterns = [
    /(?:交办给|交给|安排给|指派给|转交给)\s*([\u4e00-\u9fa5A-Za-z]{2,4})/,
    /(?:找|让|叫|提醒)\s*([\u4e00-\u9fa5]{2,3})(?:去|来|把|帮|确认|处理|跟进|发|改|写|办|看)/,
  ];
  const stopWords = new Set([
    '我',
    '自己',
    '大家',
    '他们',
    '别人',
    '时间',
    '机会',
    '一下',
    '明天',
    '今天',
    '后天',
    '下周',
    '本周',
    '公司',
    '客户',
  ]);
  const nonPersonRe =
    /时间|机会|地方|资料|办法|原因|问题|方案|合同|文件|一下|看看|自己|大家|别人|今天|明天|后天|下周|本周|公司|客户|视频|资料|文档|记录|东西/;
  for (const re of patterns) {
    const m = text.match(re);
    if (m?.[1] && !stopWords.has(m[1]) && !nonPersonRe.test(m[1])) {
      return m[1];
    }
  }
  return null;
}

function detectRecurrence(text: string): RecurrenceRule | null {
  // 1. Lunar yearly: 每年农历八月十五 / 农历正月十五
  const lunarMatch = text.match(
    /(?:每年)?农历\s*(正|冬|腊|十一|十二|[一二三四五六七八九十\d]{1,2})月\s*(初[一二三四五六七八九十]|廿[一二三四五六七八九]|[一二三四五六七八九十\d]{1,3})/,
  );
  if (lunarMatch) {
    const mStr = lunarMatch[1];
    const lm = mStr in CN_LUNAR_MONTH_MAP ? CN_LUNAR_MONTH_MAP[mStr] : parseChineseInt(mStr);
    const ld = parseChineseInt(lunarMatch[2]);
    if (lm && lm >= 1 && lm <= 12 && ld && ld >= 1 && ld <= 30) {
      return {
        mode: 'fixed_lunar',
        freq: 'yearly',
        lunarMonth: lm,
        lunarDay: ld,
        leapStrategy: 'regular_only',
      };
    }
  }

  // 2. Monthly nth workday / restday: 每月第一个工作日 / 每月最后两个工作日 / 每月第3个休息日
  const nthWorkMatch = text.match(
    /每(?:个)?月\s*(?:(最后|倒数)第?([一二两三四五\d])?|(?:第)?([一二两三四五\d]))\s*个?\s*(工作日|休息日)/,
  );
  if (nthWorkMatch) {
    const isLast = Boolean(nthWorkMatch[1]);
    const nRaw = isLast ? (nthWorkMatch[2] ?? '1') : (nthWorkMatch[3] ?? '1');
    const n = Math.max(1, Math.min(5, parseChineseInt(nRaw) ?? 1));
    const kind = nthWorkMatch[4] === '休息日' ? 'nth_restday' : 'nth_workday';
    return {
      mode: 'fixed_solar',
      freq: 'monthly',
      interval: 1,
      monthlyKind: kind,
      monthlyNth: isLast ? -n : n,
    };
  }

  // 3. Monthly nth weekday: 每月第一个周一 / 每月最后一个周五
  const nthWdMatch = text.match(
    /每(?:个)?月\s*(?:(最后)|(?:第)?([一二三四\d]))\s*个?\s*(?:周|星期)([一二三四五六日天])/,
  );
  if (nthWdMatch) {
    const isLast = Boolean(nthWdMatch[1]);
    const nth = isLast ? -1 : Math.max(1, Math.min(4, parseChineseInt(nthWdMatch[2] ?? '1') ?? 1));
    const wd = CN_WEEKDAY_MAP[nthWdMatch[3]] ?? 1;
    return {
      mode: 'fixed_solar',
      freq: 'monthly',
      interval: 1,
      monthlyKind: 'nth_weekday',
      monthlyNth: nth,
      monthlyWeekday: wd,
    };
  }

  // 4. Monthly day of month: 每月15号 / 每个月1日 / 每月底
  if (/每(?:个)?月底|每(?:个)?月最后一天/.test(text)) {
    return {
      mode: 'fixed_solar',
      freq: 'monthly',
      interval: 1,
      monthlyKind: 'day_of_month',
      dayOfMonth: 'last',
    };
  }
  const monthDayMatch = text.match(/每(?:个)?月\s*(\d{1,2}|[一二三]?十?[一二三四五六七八九]?)\s*[号日]/);
  if (monthDayMatch?.[1]) {
    const day = parseChineseInt(monthDayMatch[1]);
    if (day && day >= 1 && day <= 31) {
      const shiftIfRestDay = /遇休|顺延|工作日/.test(text) ? 'next_workday' : 'none';
      return {
        mode: 'fixed_solar',
        freq: 'monthly',
        interval: 1,
        monthlyKind: 'day_of_month',
        dayOfMonth: day,
        shiftIfRestDay,
      };
    }
  }

  // 5. Weekly: 每周一三五 / 每周二、四 / 每逢周六 / 每周末 / 每工作日
  if (/每个?工作日|工作日每天/.test(text)) {
    return {
      mode: 'fixed_solar',
      freq: 'weekly',
      interval: 1,
      byWeekday: [1, 2, 3, 4, 5],
    };
  }
  if (/每(?:个)?周末/.test(text)) {
    return {
      mode: 'fixed_solar',
      freq: 'weekly',
      interval: 1,
      byWeekday: [6, 7],
    };
  }
  const weeklyMatch = text.match(
    /(?:每(?:个|逢)?(?:周|星期)|逢(?:周|星期))\s*([一二三四五六日天、,，和与\s]+)/,
  );
  if (weeklyMatch?.[1]) {
    const days = Array.from(
      new Set(
        Array.from(weeklyMatch[1])
          .map((ch) => CN_WEEKDAY_MAP[ch])
          .filter((d): d is number => Boolean(d)),
      ),
    ).sort((a, b) => a - b);
    if (days.length > 0) {
      return {
        mode: 'fixed_solar',
        freq: 'weekly',
        interval: 1,
        byWeekday: days,
      };
    }
  }
  if (/每周|每星期/.test(text)) {
    return {
      mode: 'fixed_solar',
      freq: 'weekly',
      interval: 1,
      byWeekday: [1],
    };
  }

  // 6. Rolling after-completion interval: 完成后每30天 / 每隔30天换 / 每3个月洗
  const rollingMatch = text.match(
    /(?:完成后每|每隔|每)\s*(\d+|[一二两三四五六七八九十]+)\s*(?:个)?(天|周|月)(?:换|清洗|更换|保养|理发|剪|复查|一次)/,
  );
  if (rollingMatch) {
    const interval = Math.max(1, parseChineseInt(rollingMatch[1]) ?? 1);
    const unit = rollingMatch[2] === '周' ? 'week' : rollingMatch[2] === '月' ? 'month' : 'day';
    return {
      mode: 'after_completion',
      unit,
      interval,
    };
  }

  // 7. Daily / Every N days
  const everyNDays = text.match(/每(?:隔)?\s*(\d+|[一二两三四五六七八九十]+)\s*天/);
  if (everyNDays?.[1]) {
    const interval = Math.max(1, parseChineseInt(everyNDays[1]) ?? 1);
    return {
      mode: 'fixed_solar',
      freq: 'daily',
      interval,
    };
  }
  if (/每天|每日|天天/.test(text)) {
    return {
      mode: 'fixed_solar',
      freq: 'daily',
      interval: 1,
    };
  }

  // 8. Yearly solar
  if (/每年/.test(text)) {
    return {
      mode: 'fixed_solar',
      freq: 'yearly',
      interval: 1,
    };
  }

  return null;
}

function detectExplicitDate(text: string, todayStr: string): string | null {
  if (/今天|今日|今晚|今早|今天下午|今天上午|今天之内|当日|当天|马上|立刻/.test(text)) {
    return todayStr;
  }
  if (/大后天/.test(text)) return addDays(todayStr, 3);
  if (/后天/.test(text)) return addDays(todayStr, 2);
  if (/明天|明日|明早|明晚/.test(text)) return addDays(todayStr, 1);

  const inDaysMatch = text.match(/(\d+|[一二两三四五六七八九十]+)\s*天(?:后|之后|内)/);
  if (inDaysMatch?.[1]) {
    const n = parseChineseInt(inDaysMatch[1]);
    if (n !== null && n >= 0 && n <= 365) {
      return addDays(todayStr, n);
    }
  }

  // This/next weekday: 本周五 / 这周三 / 下周一 / 周五
  const wdMatch = text.match(/(下下|下|本|这)?(?:周|星期)([一二三四五六日天])/);
  if (wdMatch) {
    const prefix = wdMatch[1] ?? '';
    const targetWd = CN_WEEKDAY_MAP[wdMatch[2]] ?? 1;
    const todayWd = getWeekday(todayStr); // 1..7
    if (prefix === '下下') {
      return addDays(todayStr, 14 - todayWd + targetWd);
    }
    if (prefix === '下') {
      return addDays(todayStr, 7 - todayWd + targetWd);
    }
    if (prefix === '本' || prefix === '这') {
      return addDays(todayStr, targetWd - todayWd);
    }
    // Bare "周五": next occurrence on or after today
    const delta = targetWd >= todayWd ? targetWd - todayWd : 7 - todayWd + targetWd;
    return addDays(todayStr, delta);
  }

  // Explicit month-day: 12月20号 / 3月5日
  const mdMatch = text.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*[号日]/);
  if (mdMatch) {
    const m = parseInt(mdMatch[1], 10);
    const d = parseInt(mdMatch[2], 10);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      const p = parseDateStr(todayStr);
      let candidate = formatDateParts(p.year, m, d);
      if (candidate < todayStr) {
        candidate = formatDateParts(p.year + 1, m, d);
      }
      return candidate;
    }
  }

  return null;
}

function cleanCapturedTitle(raw: string): string {
  let s = raw
    .replace(/\s+/g, ' ')
    .replace(/^(?:请|麻烦|帮我|给我)?(?:提醒我|记一下|记录一下|添加一条|加一个|加一条|安排一下|新建一个|待办|任务)?[：:，,\s]*/g, '')
    .replace(/[。！!？?]+$/g, '')
    .trim();

  // Strip verbose leading schedule phrases only if meaningful content remains
  const stripped = s
    .replace(
      /^(?:今天(?:上午|下午|晚上|之内)?|今日|今晚|明天(?:上午|下午|晚上)?|后天|大后天|回头|有空(?:的时候)?|抽空|找时间|以后|每(?:个)?月(?:最后|倒数)?第?[一二两三四五\d]*个?(?:工作日|休息日|(?:周|星期)[一二三四五六日天]|\d{1,2}[号日])|每(?:个|逢)?(?:周|星期)[一二三四五六日天、,，和与\s]+|每天|每日|每年农历[^\s，,]+|下?(?:周|星期)[一二三四五六日天]|\d{1,2}月\d{1,2}[号日])[，,\s]*(?:提醒我|记得|要|去|把|需要)?/g,
      '',
    )
    .trim();

  if (stripped.length >= 2) {
    s = stripped;
  }
  if (s.length > 48) {
    s = `${s.slice(0, 47).trim()}…`;
  }
  return s || raw.trim().slice(0, 40) || '语音速记事项';
}

export function formatBucketLabel(
  bucket: CaptureBucket,
  dueDate: string | null,
  recurrence: RecurrenceRule | null,
  todayStr: string,
): string {
  if (bucket === 'recurring' && recurrence) {
    return `周期 · ${formatRecurrenceSummary(recurrence)}`;
  }
  if (bucket === 'dated' && dueDate) {
    if (dueDate === todayStr) return '今天';
    if (dueDate === addDays(todayStr, 1)) return '明天';
    if (dueDate === addDays(todayStr, 2)) return '后天';
    return formatChineseDate(dueDate);
  }
  return '收件箱（无日期）';
}

/**
 * Pure offline Chinese natural-language capture parser.
 * Classifies spoken/typed input into 3 buckets (inbox / dated / recurring)
 * and extracts best-effort area, assignee, priority, and clean title.
 */
export function parseCaptureTextLocally(
  rawText: string,
  todayStr: string,
  areas: Area[] = [],
  projects: Project[] = [],
): ParsedCaptureTask {
  const transcript = rawText.trim();
  const recurrence = detectRecurrence(transcript);
  const explicitDate = recurrence ? null : detectExplicitDate(transcript, todayStr);

  let bucket: CaptureBucket = 'inbox';
  let startDate: string | null = null;
  let dueDate: string | null = null;

  if (recurrence) {
    bucket = 'recurring';
    startDate = todayStr;
    dueDate = null;
  } else if (explicitDate) {
    bucket = 'dated';
    startDate = explicitDate;
    dueDate = explicitDate;
  }

  const priority = extractPriority(transcript);
  const assignee = extractAssignee(transcript);
  const statusId = assignee ? STATUS_IDS.DELEGATED : STATUS_IDS.TODO;

  // Match project if mentioned explicitly
  let projectId: string | null = null;
  for (const proj of projects) {
    if (!proj.deletedAt && proj.name.length >= 2 && transcript.includes(proj.name)) {
      projectId = proj.id;
      break;
    }
  }
  const matchedProj = projectId ? projects.find((p) => p.id === projectId) : null;
  const areaId = matchedProj?.areaId ?? matchAreaId(transcript, areas);

  const title = cleanCapturedTitle(transcript);
  const notesMd = transcript && transcript !== title ? `> 🎙 原始记录：${transcript}` : '';

  return {
    bucket,
    title,
    startDate,
    dueDate,
    recurrence,
    areaId,
    projectId,
    assignee,
    priority,
    statusId,
    notesMd,
    rawTranscript: transcript,
    source: 'local',
    bucketLabel: formatBucketLabel(bucket, dueDate, recurrence, todayStr),
  };
}

/**
 * Builds a concise deterministic JSON prompt for LLM-based voice/text task extraction.
 */
export function buildAiCaptureSystemPrompt(
  todayStr: string,
  areas: Array<Pick<Area, 'id' | 'name'>>,
  projects: Array<Pick<Project, 'id' | 'name'>>,
): string {
  const wdNames = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日'];
  const wd = wdNames[getWeekday(todayStr)] ?? '';
  const areaList = areas.map((a) => `${a.id}:${a.name}`).join(', ') || '无';
  const projList = projects.slice(0, 20).map((p) => `${p.id}:${p.name}`).join(', ') || '无';

  return [
    `你是「派序 veriday」的个人待办记录助手。今天是 ${todayStr}（${wd}）。`,
    '请把用户的口述或简短输入整理为严格 JSON（不要输出 Markdown 代码块或多余解释），重在快速记录、不强求过度精确。',
    '核心三类分流规则：',
    '1. bucket="inbox"：没有提到明确日期或周期 -> startDate=null, dueDate=null, recurrence=null。',
    '2. bucket="dated"：明确是今天或具体某天（如今天、明天、周五、12月20日）-> 填 YYYY-MM-DD 的 startDate 与 dueDate。',
    '3. bucket="recurring"：周期性任务 -> 填 recurrence 对象（支持公历每天/每周/每月固定日/每月第N个工作日或倒数第N个工作日/完成后每N天/农历每年）。',
    `可用领域(areaId): [${areaList}]`,
    `可用项目(projectId): [${projList}]`,
    '严格返回如下 JSON 结构：',
    '{"transcript":"原话转写","bucket":"inbox|dated|recurring","title":"简洁标题(20字内)","date":"YYYY-MM-DD或null","priority":"none|low|medium|high","assignee":"交办人名或null","areaId":"匹配的areaId或null","projectId":"匹配的projectId或null","notes":"补充上下文或原话摘要","recurrence":null或{"mode":"fixed_solar|after_completion|fixed_lunar","freq":"daily|workdays|weekly|monthly|yearly","interval":1,"byWeekday":[1,3,5],"dayOfMonth":1,"monthlyKind":"day_of_month|nth_workday|nth_restday|nth_weekday","monthlyNth":1,"monthlyWeekday":1,"shiftIfRestDay":"none|next_workday|prev_workday","unit":"day|week|month","lunarMonth":8,"lunarDay":15}}',
  ].join('\n');
}

function sanitizeRecurrence(raw: unknown): RecurrenceRule | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const mode = r.mode;
  if (mode === 'after_completion') {
    const unit = r.unit === 'week' || r.unit === 'month' ? r.unit : 'day';
    const interval = Math.max(1, Math.min(365, Number(r.interval) || 1));
    return { mode: 'after_completion', unit, interval };
  }
  if (mode === 'fixed_lunar') {
    const lm = Number(r.lunarMonth);
    const ld = Number(r.lunarDay);
    if (lm >= 1 && lm <= 12 && ld >= 1 && ld <= 30) {
      return {
        mode: 'fixed_lunar',
        freq: 'yearly',
        lunarMonth: Math.round(lm),
        lunarDay: Math.round(ld),
        leapStrategy: 'regular_only',
      };
    }
    return null;
  }
  if (mode === 'fixed_solar') {
    const freq =
      r.freq === 'daily' ||
      r.freq === 'workdays' ||
      r.freq === 'weekly' ||
      r.freq === 'monthly' ||
      r.freq === 'yearly'
        ? r.freq
        : 'daily';
    const interval = Math.max(1, Math.min(99, Number(r.interval) || 1));
    const rule: RecurrenceRule = { mode: 'fixed_solar', freq, interval };
    if (Array.isArray(r.byWeekday)) {
      const wds = r.byWeekday
        .map((n) => Number(n))
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= 7);
      if (wds.length > 0) rule.byWeekday = Array.from(new Set(wds)).sort((a, b) => a - b);
    }
    if (r.dayOfMonth === 'last') {
      rule.dayOfMonth = 'last';
    } else if (typeof r.dayOfMonth === 'number' && Number.isInteger(r.dayOfMonth) && r.dayOfMonth >= 1 && r.dayOfMonth <= 31) {
      rule.dayOfMonth = r.dayOfMonth;
    } else if (Array.isArray(r.byMonthDay) && r.byMonthDay.length > 0) {
      const d = Number(r.byMonthDay[0]);
      if (Number.isInteger(d) && d >= 1 && d <= 31) rule.dayOfMonth = d;
    }
    if (
      r.monthlyKind === 'day_of_month' ||
      r.monthlyKind === 'nth_workday' ||
      r.monthlyKind === 'nth_restday' ||
      r.monthlyKind === 'nth_weekday'
    ) {
      rule.monthlyKind = r.monthlyKind;
    }
    if (typeof r.monthlyNth === 'number' && Number.isFinite(r.monthlyNth) && r.monthlyNth !== 0) {
      rule.monthlyNth = Math.max(-5, Math.min(5, Math.round(r.monthlyNth)));
    }
    if (
      typeof r.monthlyWeekday === 'number' &&
      Number.isInteger(r.monthlyWeekday) &&
      r.monthlyWeekday >= 1 &&
      r.monthlyWeekday <= 7
    ) {
      rule.monthlyWeekday = r.monthlyWeekday;
    }
    if (
      r.shiftIfRestDay === 'none' ||
      r.shiftIfRestDay === 'next_workday' ||
      r.shiftIfRestDay === 'prev_workday'
    ) {
      rule.shiftIfRestDay = r.shiftIfRestDay;
    }
    return rule;
  }
  return null;
}

/**
 * Safely normalizes an LLM JSON response into a valid ParsedCaptureTask,
 * falling back cleanly to local Chinese NLP parsing if anything is malformed.
 */
export function normalizeAiCaptureResponse(
  rawTextOrObj: unknown,
  fallbackTranscript: string,
  todayStr: string,
  areas: Area[] = [],
  projects: Project[] = [],
): ParsedCaptureTask {
  let obj: Record<string, unknown> | null = null;
  if (rawTextOrObj && typeof rawTextOrObj === 'object') {
    obj = rawTextOrObj as Record<string, unknown>;
  } else if (typeof rawTextOrObj === 'string') {
    const cleaned = rawTextOrObj
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        obj = JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
      } catch {
        obj = null;
      }
    }
  }

  const transcript =
    (typeof obj?.transcript === 'string' && obj.transcript.trim()) || fallbackTranscript.trim();
  const local = parseCaptureTextLocally(transcript, todayStr, areas, projects);
  if (!obj) return local;

  const recurrence = sanitizeRecurrence(obj.recurrence);
  const dateRaw = typeof obj.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.date) ? obj.date : null;

  let bucket: CaptureBucket = 'inbox';
  let startDate: string | null = null;
  let dueDate: string | null = null;
  if (recurrence || obj.bucket === 'recurring') {
    const effRecur = recurrence ?? local.recurrence;
    if (effRecur) {
      bucket = 'recurring';
      startDate = dateRaw ?? todayStr;
      dueDate = null;
    }
  } else if (obj.bucket === 'dated' || dateRaw) {
    bucket = 'dated';
    startDate = dateRaw ?? local.dueDate ?? todayStr;
    dueDate = dateRaw ?? local.dueDate ?? todayStr;
  }

  const validAreaIds = new Set(areas.map((a) => a.id));
  const validProjIds = new Set(projects.map((p) => p.id));

  const projectId =
    typeof obj.projectId === 'string' && validProjIds.has(obj.projectId)
      ? obj.projectId
      : local.projectId;
  const matchedProj = projectId ? projects.find((p) => p.id === projectId) : null;
  const areaId =
    typeof obj.areaId === 'string' && validAreaIds.has(obj.areaId)
      ? obj.areaId
      : (matchedProj?.areaId ?? local.areaId);

  const assignee =
    typeof obj.assignee === 'string' && obj.assignee.trim()
      ? obj.assignee.trim()
      : local.assignee;

  const priority: Priority =
    obj.priority === 'high' ||
    obj.priority === 'medium' ||
    obj.priority === 'low' ||
    obj.priority === 'none'
      ? obj.priority
      : local.priority;

  const title =
    typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim().slice(0, 60) : local.title;

  const aiNotes = typeof obj.notes === 'string' ? obj.notes.trim() : '';
  const notesParts: string[] = [];
  if (aiNotes && aiNotes !== title && aiNotes !== transcript) {
    notesParts.push(aiNotes);
  }
  if (transcript && transcript !== title) {
    notesParts.push(`> 🎙 原始记录：${transcript}`);
  }

  const finalRecurrence = bucket === 'recurring' ? (recurrence ?? local.recurrence) : null;

  return {
    bucket,
    title,
    startDate,
    dueDate,
    recurrence: finalRecurrence,
    areaId,
    projectId,
    assignee,
    priority,
    statusId: assignee ? STATUS_IDS.DELEGATED : STATUS_IDS.TODO,
    notesMd: notesParts.join('\n\n'),
    rawTranscript: transcript,
    source: 'ai',
    bucketLabel: formatBucketLabel(bucket, dueDate, finalRecurrence, todayStr),
  };
}
