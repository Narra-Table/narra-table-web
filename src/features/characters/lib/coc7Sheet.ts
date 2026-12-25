import { isPlainJsonObject } from '../model/characterData';

export interface Coc7Stats {
  str: number;
  con: number;
  siz: number;
  dex: number;
  app: number;
  int: number;
  pow: number;
  edu: number;
  luck: number;
}

export interface Coc7Status {
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  san: number;
  maxSan: number;
}

export interface Coc7CharacterData {
  basic?: Record<string, string>;
  stats: Coc7Stats;
  status: Coc7Status;
  skills: Record<string, number>;
  cocRule?: number;
}

export type Coc7StatKey = keyof Coc7Stats;
export type Coc7StatusKey = keyof Coc7Status;

export interface Coc7DerivedStats {
  db: string;
  build: number;
  mov: number;
  maxHp: number;
  maxMp: number;
  maxSan: number;
}

export interface Coc7ValidationResult {
  valid: boolean;
  errors: string[];
  statCount: number;
  skillCount: number;
}

export interface Coc7StParseResult {
  data: Coc7CharacterData;
  matchedStats: Coc7StatKey[];
  matchedStatus: Coc7StatusKey[];
  matchedSkills: string[];
  totalMatched: number;
  ignoredTokens: string[];
  warnings: string[];
}

export const COC7_STAT_KEYS: readonly Coc7StatKey[] = [
  'str',
  'con',
  'siz',
  'dex',
  'app',
  'int',
  'pow',
  'edu',
  'luck',
] as const;

export const COC7_STATUS_KEYS: readonly Coc7StatusKey[] = [
  'hp',
  'maxHp',
  'mp',
  'maxMp',
  'san',
  'maxSan',
] as const;

export const COC7_STAT_META: readonly {
  key: Coc7StatKey;
  label: string;
  shortLabel: string;
  formula: '3d6*5' | '(2d6+6)*5';
}[] = [
  { key: 'str', label: '力量', shortLabel: 'STR', formula: '3d6*5' },
  { key: 'con', label: '体质', shortLabel: 'CON', formula: '3d6*5' },
  { key: 'siz', label: '体型', shortLabel: 'SIZ', formula: '(2d6+6)*5' },
  { key: 'dex', label: '敏捷', shortLabel: 'DEX', formula: '3d6*5' },
  { key: 'app', label: '外貌', shortLabel: 'APP', formula: '3d6*5' },
  { key: 'int', label: '智力', shortLabel: 'INT', formula: '(2d6+6)*5' },
  { key: 'pow', label: '意志', shortLabel: 'POW', formula: '3d6*5' },
  { key: 'edu', label: '教育', shortLabel: 'EDU', formula: '(2d6+6)*5' },
  { key: 'luck', label: '幸运', shortLabel: 'LUCK', formula: '3d6*5' },
] as const;

export const COC7_BASIC_FIELDS: readonly {
  key: string;
  label: string;
  placeholder: string;
}[] = [
  { key: 'occupation', label: '职业', placeholder: '例如：私家侦探、记者、教授' },
  { key: 'era', label: '年代', placeholder: '例如：1920s、现代' },
  { key: 'age', label: '年龄', placeholder: '例如：28' },
  { key: 'homeland', label: '出身 / 居住地', placeholder: '例如：阿卡姆、波士顿' },
  { key: 'gender', label: '性别', placeholder: '可选' },
] as const;

export const COC7_RULE_OPTIONS: readonly {
  value: number;
  label: string;
  description: string;
}[] = [
  {
    value: 0,
    label: '0 · 规则书标准',
    description: '1 大成功；目标<50 时 96-100 大失败，目标≥50 时 100 大失败',
  },
  {
    value: 1,
    label: '1 · 温和房规',
    description: '目标<50 出 1 大成功，目标≥50 出 1-5 大成功',
  },
  {
    value: 2,
    label: '2 · 常用房规（默认）',
    description: '1-5 且成功为大成功；96-100 且失败为大失败',
  },
  {
    value: 3,
    label: '3 · 极端房规',
    description: '1-5 必大成功，96-100 必大失败',
  },
  {
    value: 4,
    label: '4 · 困难房规',
    description: '更严格的大成功/大失败比例判定',
  },
  {
    value: 5,
    label: '5 · 极限房规',
    description: '1-2 且满足比例大成功；96+/99+ 大失败',
  },
] as const;

export const COC7_COMMON_SKILLS: readonly { name: string; base: number }[] = [
  { name: '侦查', base: 25 },
  { name: '图书馆使用', base: 20 },
  { name: '聆听', base: 20 },
  { name: '心理学', base: 10 },
  { name: '话术', base: 5 },
  { name: '说服', base: 10 },
  { name: '魅惑', base: 15 },
  { name: '恐吓', base: 15 },
  { name: '急救', base: 30 },
  { name: '医学', base: 1 },
  { name: '精神分析', base: 1 },
  { name: '潜行', base: 20 },
  { name: '闪避', base: 25 },
  { name: '格斗(斗殴)', base: 25 },
  { name: '射击(手枪)', base: 20 },
  { name: '信用评级', base: 0 },
  { name: '克苏鲁神话', base: 0 },
  { name: '汽车驾驶', base: 20 },
  { name: '计算机使用', base: 5 },
  { name: '锁匠', base: 1 },
  { name: '历史', base: 5 },
  { name: '神秘学', base: 5 },
  { name: '法律', base: 5 },
  { name: '追踪', base: 10 },
  { name: '导航', base: 10 },
  { name: '妙手', base: 10 },
] as const;

export const COC7_ABILITY_ALIASES: Readonly<Record<string, string>> = {
  str: 'str',
  力量: 'str',
  con: 'con',
  体质: 'con',
  siz: 'siz',
  体型: 'siz',
  dex: 'dex',
  敏捷: 'dex',
  app: 'app',
  外貌: 'app',
  int: 'int',
  智力: 'int',
  灵感: 'int',
  pow: 'pow',
  意志: 'pow',
  edu: 'edu',
  教育: 'edu',
  知识: 'edu',
  luck: 'luck',
  luc: 'luck',
  幸运: 'luck',
  运气: 'luck',
  hp: 'hp',
  体力: 'hp',
  生命: 'hp',
  生命值: 'hp',
  maxhp: 'maxHp',
  hpmax: 'maxHp',
  hpm: 'maxHp',
  最大生命值: 'maxHp',
  生命上限: 'maxHp',
  生命值上限: 'maxHp',
  hp上限: 'maxHp',
  mp: 'mp',
  魔法: 'mp',
  魔法值: 'mp',
  maxmp: 'maxMp',
  mpmax: 'maxMp',
  mpm: 'maxMp',
  魔法值上限: 'maxMp',
  魔法上限: 'maxMp',
  mp上限: 'maxMp',
  san: 'san',
  理智: 'san',
  理智值: 'san',
  san值: 'san',
  maxsan: 'maxSan',
  sanmax: 'maxSan',
  sanm: 'maxSan',
  理智上限: 'maxSan',
  理智值上限: 'maxSan',
  san上限: 'maxSan',
  cm: '克苏鲁神话',
  克苏鲁: '克苏鲁神话',
  信用: '信用评级',
  信誉: '信用评级',
  计算机: '计算机使用',
  电脑: '计算机使用',
  图书馆: '图书馆使用',
  驾驶: '汽车驾驶',
  汽车: '汽车驾驶',
  开锁: '锁匠',
  撬锁: '锁匠',
  领航: '导航',
  重型机械: '操作重型机械',
  侦察: '侦查',
  手枪: '射击(手枪)',
  步枪: '射击(步枪/霰弹枪)',
  霰弹枪: '射击(步枪/霰弹枪)',
};

const STAT_KEY_SET = new Set<string>(COC7_STAT_KEYS);
const STATUS_KEY_SET = new Set<string>(COC7_STATUS_KEYS);
const ALLOWED_TOP_KEYS = new Set(['basic', 'stats', 'status', 'skills', 'cocRule']);

const STAT_EXPORT_LABELS: Record<Coc7StatKey, string> = {
  str: '力量',
  con: '体质',
  siz: '体型',
  dex: '敏捷',
  app: '外貌',
  int: '智力',
  pow: '意志',
  edu: '教育',
  luck: '幸运',
};

function isBoundedInt(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

export function clampCoc7Int(value: number, min = 0, max = 999): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.trunc(value)));
}

export function resolveCoc7Alias(rawName: string): string {
  const trimmed = rawName.trim();
  if (!trimmed) return '';
  return COC7_ABILITY_ALIASES[trimmed.toLowerCase()] ?? COC7_ABILITY_ALIASES[trimmed] ?? trimmed;
}

export function computeCoc7Derived(stats: Coc7Stats, cthulhuMythos = 0): Coc7DerivedStats {
  const sum = stats.str + stats.siz;
  let db: string;
  let build: number;
  if (sum < 65) {
    db = '-2';
    build = -2;
  } else if (sum < 85) {
    db = '-1';
    build = -1;
  } else if (sum < 125) {
    db = '0';
    build = 0;
  } else if (sum < 165) {
    db = '+1d4';
    build = 1;
  } else if (sum < 205) {
    db = '+1d6';
    build = 2;
  } else {
    const extra = Math.floor((sum - 205) / 80) + 2;
    db = `+${extra}d6`;
    build = extra + 1;
  }

  let mov = 8;
  if (stats.dex < stats.siz && stats.str < stats.siz) {
    mov = 7;
  } else if (stats.dex > stats.siz && stats.str > stats.siz) {
    mov = 9;
  }

  const maxHp = clampCoc7Int(Math.floor((stats.con + stats.siz) / 10));
  const maxMp = clampCoc7Int(Math.floor(stats.pow / 5));
  const maxSan = clampCoc7Int(99 - clampCoc7Int(cthulhuMythos));

  return { db, build, mov, maxHp, maxMp, maxSan };
}

export function deriveCoc7Status(stats: Coc7Stats, cthulhuMythos = 0): Coc7Status {
  const derived = computeCoc7Derived(stats, cthulhuMythos);
  return {
    hp: derived.maxHp,
    maxHp: derived.maxHp,
    mp: derived.maxMp,
    maxMp: derived.maxMp,
    san: Math.min(clampCoc7Int(stats.pow), derived.maxSan),
    maxSan: derived.maxSan,
  };
}

export function createDefaultCoc7Data(): Coc7CharacterData {
  const stats: Coc7Stats = {
    str: 50,
    con: 50,
    siz: 60,
    dex: 50,
    app: 50,
    int: 60,
    pow: 50,
    edu: 60,
    luck: 50,
  };
  return {
    basic: {},
    stats,
    status: deriveCoc7Status(stats, 0),
    skills: {},
    cocRule: 2,
  };
}

function rollDie(sides: number, rng: () => number): number {
  const raw = rng();
  const normalized = Number.isFinite(raw) ? raw - Math.floor(raw) : 0;
  return Math.floor(normalized * sides) + 1;
}

export function rollCoc7Stats(rng: () => number = Math.random): Coc7Stats {
  const roll3d6x5 = () => (rollDie(6, rng) + rollDie(6, rng) + rollDie(6, rng)) * 5;
  const roll2d6Plus6x5 = () => (rollDie(6, rng) + rollDie(6, rng) + 6) * 5;
  return {
    str: roll3d6x5(),
    con: roll3d6x5(),
    siz: roll2d6Plus6x5(),
    dex: roll3d6x5(),
    app: roll3d6x5(),
    int: roll2d6Plus6x5(),
    pow: roll3d6x5(),
    edu: roll2d6Plus6x5(),
    luck: roll3d6x5(),
  };
}

export function validateCoc7Data(raw: unknown): Coc7ValidationResult {
  const errors: string[] = [];
  if (!isPlainJsonObject(raw)) {
    return { valid: false, errors: ['规则数据必须是 JSON 对象'], statCount: 0, skillCount: 0 };
  }

  const keys = Object.keys(raw);
  if (keys.length === 0) {
    return { valid: true, errors: [], statCount: 0, skillCount: 0 };
  }

  for (const key of keys) {
    if (!ALLOWED_TOP_KEYS.has(key)) {
      errors.push(`包含未受支持的顶层字段「${key}」`);
    }
  }

  let statCount = 0;
  if (!isPlainJsonObject(raw.stats)) {
    errors.push('缺少 stats 对象');
  } else {
    const statKeys = Object.keys(raw.stats);
    if (statKeys.length !== COC7_STAT_KEYS.length) {
      errors.push(`stats 必须精确包含 ${COC7_STAT_KEYS.length} 项核心属性`);
    }
    for (const k of COC7_STAT_KEYS) {
      if (!isBoundedInt(raw.stats[k], 0, 999)) {
        errors.push(`核心属性 stats.${k} 须为 0–999 的整数`);
      } else {
        statCount++;
      }
    }
  }

  if (!isPlainJsonObject(raw.status)) {
    errors.push('缺少 status 对象');
  } else {
    const statusKeys = Object.keys(raw.status);
    if (statusKeys.length !== COC7_STATUS_KEYS.length) {
      errors.push(`status 必须精确包含 ${COC7_STATUS_KEYS.length} 项状态字段`);
    }
    for (const k of COC7_STATUS_KEYS) {
      if (!isBoundedInt(raw.status[k], 0, 999)) {
        errors.push(`衍生状态 status.${k} 须为 0–999 的整数`);
      }
    }
  }

  let skillCount = 0;
  if (!isPlainJsonObject(raw.skills)) {
    errors.push('缺少 skills 对象');
  } else {
    const skillKeys = Object.keys(raw.skills);
    skillCount = skillKeys.length;
    if (skillKeys.length > 128) {
      errors.push('技能数量不能超过 128 项');
    }
    for (const k of skillKeys) {
      if (k.length === 0 || k.length > 64 || !isBoundedInt(raw.skills[k], 0, 999)) {
        errors.push(`技能「${k || '(空名称)'}」名称长度须为 1–64 且数值为 0–999 的整数`);
      }
    }
  }

  if (raw.basic !== undefined) {
    if (!isPlainJsonObject(raw.basic)) {
      errors.push('basic 必须是字符串键值对象');
    } else {
      const basicKeys = Object.keys(raw.basic);
      if (basicKeys.length > 24) {
        errors.push('basic 字段不能超过 24 项');
      }
      for (const k of basicKeys) {
        const val = raw.basic[k];
        if (k.length === 0 || k.length > 64 || typeof val !== 'string' || val.length > 500) {
          errors.push(`基础信息「${k || '(空键)'}」键值不符合长度或类型限制`);
        }
      }
    }
  }

  if (raw.cocRule !== undefined && !isBoundedInt(raw.cocRule, 0, 5)) {
    errors.push('房规 cocRule 须为 0–5 的整数');
  }

  return {
    valid: errors.length === 0,
    errors,
    statCount,
    skillCount,
  };
}

export function isValidCoc7Data(raw: unknown): boolean {
  return validateCoc7Data(raw).valid;
}

export function normalizeCoc7Data(raw: unknown): Coc7CharacterData {
  if (!isPlainJsonObject(raw) || Object.keys(raw).length === 0) {
    return createDefaultCoc7Data();
  }

  const rawStats = isPlainJsonObject(raw.stats) ? raw.stats : {};
  const rawStatus = isPlainJsonObject(raw.status) ? raw.status : {};
  const rawSkills = isPlainJsonObject(raw.skills) ? raw.skills : {};

  const stats = {} as Coc7Stats;
  for (const k of COC7_STAT_KEYS) {
    const val = rawStats[k];
    stats[k] = typeof val === 'number' && Number.isFinite(val) ? clampCoc7Int(val) : 0;
  }

  const skills: Record<string, number> = {};
  for (const k of Object.keys(rawSkills)) {
    if (Object.keys(skills).length >= 128) break;
    const trimmedKey = k.trim();
    const val = rawSkills[k];
    if (
      trimmedKey.length > 0 &&
      trimmedKey.length <= 64 &&
      typeof val === 'number' &&
      Number.isFinite(val)
    ) {
      skills[trimmedKey] = clampCoc7Int(val);
    }
  }

  const derived = deriveCoc7Status(stats, skills['克苏鲁神话'] ?? 0);
  const hasRawStatus = isPlainJsonObject(raw.status) && Object.keys(raw.status).length > 0;
  const status = {} as Coc7Status;
  for (const k of COC7_STATUS_KEYS) {
    const val = rawStatus[k];
    if (typeof val === 'number' && Number.isFinite(val)) {
      status[k] = clampCoc7Int(val);
    } else {
      status[k] = hasRawStatus ? 0 : derived[k];
    }
  }

  const basic: Record<string, string> = {};
  if (isPlainJsonObject(raw.basic)) {
    for (const k of Object.keys(raw.basic)) {
      if (Object.keys(basic).length >= 24) break;
      const trimmedKey = k.trim();
      const val = raw.basic[k];
      if (trimmedKey.length > 0 && trimmedKey.length <= 64 && typeof val === 'string') {
        basic[trimmedKey] = val.slice(0, 500);
      }
    }
  }

  const cocRule = isBoundedInt(raw.cocRule, 0, 5) ? raw.cocRule : 2;

  return {
    basic,
    stats,
    status,
    skills,
    cocRule,
  };
}

export function serializeCoc7Data(data: Coc7CharacterData): Coc7CharacterData {
  const stats = {} as Coc7Stats;
  for (const k of COC7_STAT_KEYS) {
    stats[k] = clampCoc7Int(data.stats[k]);
  }

  const status = {} as Coc7Status;
  for (const k of COC7_STATUS_KEYS) {
    status[k] = clampCoc7Int(data.status[k]);
  }

  const skills: Record<string, number> = {};
  for (const [rawKey, rawVal] of Object.entries(data.skills)) {
    if (Object.keys(skills).length >= 128) break;
    const key = rawKey.trim();
    if (key.length > 0 && key.length <= 64) {
      skills[key] = clampCoc7Int(rawVal);
    }
  }

  const out: Coc7CharacterData = {
    stats,
    status,
    skills,
    cocRule: clampCoc7Int(data.cocRule ?? 2, 0, 5),
  };

  if (data.basic) {
    const basic: Record<string, string> = {};
    for (const [rawKey, rawVal] of Object.entries(data.basic)) {
      if (Object.keys(basic).length >= 24) break;
      const key = rawKey.trim();
      const val = typeof rawVal === 'string' ? rawVal.trim().slice(0, 500) : '';
      if (key.length > 0 && key.length <= 64 && val.length > 0) {
        basic[key] = val;
      }
    }
    if (Object.keys(basic).length > 0) {
      out.basic = basic;
    }
  }

  return out;
}

function normalizeFullwidthStText(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code === 0x3000) {
      // Fullwidth space
      out += ' ';
    } else if (code >= 0xff10 && code <= 0xff19) {
      // Fullwidth digits 0-9
      out += String.fromCharCode(code - 0xfee0);
    } else if ((code >= 0xff21 && code <= 0xff3a) || (code >= 0xff41 && code <= 0xff5a)) {
      // Fullwidth ASCII letters A-Z, a-z
      out += String.fromCharCode(code - 0xfee0);
    } else if (raw[i] === '＋') {
      out += '+';
    } else if (raw[i] === '－') {
      out += '-';
    } else if (raw[i] === '＝') {
      out += '=';
    } else if (raw[i] === '／') {
      out += '/';
    } else {
      out += raw[i];
    }
  }
  return out;
}

const DERIVED_ONLY_KEYS = new Set([
  'db',
  '伤害加值',
  '伤害奖励',
  '体格',
  'build',
  'mov',
  '移动',
  '移动力',
]);

export function parseCoc7St(rawText: string, baseData?: Coc7CharacterData): Coc7StParseResult {
  const normalized = normalizeFullwidthStText(rawText).trim();
  // Strip optional leading .st / 。st / st<space> prefix
  const body = normalized.replace(/^(?:[.。]\s*st(?:\s+|(?![a-zA-Z0-9]))|st\s+)/i, '').trim();

  const stats: Coc7Stats = baseData
    ? { ...baseData.stats }
    : { str: 0, con: 0, siz: 0, dex: 0, app: 0, int: 0, pow: 0, edu: 0, luck: 0 };
  const skills: Record<string, number> = baseData ? { ...baseData.skills } : {};
  const explicitStatus: Partial<Coc7Status> = {};

  const matchedStatsSet = new Set<Coc7StatKey>();
  const matchedStatusSet = new Set<Coc7StatusKey>();
  const matchedSkillsSet = new Set<string>();
  const ignoredTokens: string[] = [];
  const warnings: string[] = [];

  if (body) {
    const tokenRe =
      /(?:^|[\s,，;；、]*)(?:((?:db|伤害加值|伤害奖励)\s*[:：=]?\s*(?:[+-]?\d+d\d+|[+-]?\d+))|((?:[^\s\d,，;；、=:：+-/]|[:：](?!\s*[+-]?\d))+)\s*(?:[:：=]\s*)?([+-]?)(\d+)(?:\s*\/\s*(\d+))?)/gi;

    let match: RegExpExecArray | null;
    while ((match = tokenRe.exec(body)) !== null) {
      const derivedExpr = match[1];
      if (derivedExpr) {
        ignoredTokens.push(derivedExpr.trim());
        continue;
      }

      const rawKey = (match[2] ?? '').trim();
      const sign = match[3] ?? '';
      const numStr = match[4] ?? '';
      const maxNumStr = match[5];
      if (!rawKey || !numStr) continue;

      const num = parseInt(numStr, 10);
      if (!Number.isFinite(num)) continue;

      const lowerKey = rawKey.toLowerCase();
      if (DERIVED_ONLY_KEYS.has(lowerKey) || DERIVED_ONLY_KEYS.has(rawKey)) {
        ignoredTokens.push(`${rawKey}${sign}${numStr}`);
        continue;
      }

      const canonical = resolveCoc7Alias(rawKey);
      if (!canonical) continue;

      const applyDelta = (current: number): number => {
        if (sign === '+') return clampCoc7Int(current + num);
        if (sign === '-') return clampCoc7Int(current - num);
        return clampCoc7Int(num);
      };

      if (STAT_KEY_SET.has(canonical)) {
        const key = canonical as Coc7StatKey;
        stats[key] = applyDelta(stats[key]);
        matchedStatsSet.add(key);
      } else if (STATUS_KEY_SET.has(canonical)) {
        const key = canonical as Coc7StatusKey;
        const baseVal = explicitStatus[key] ?? baseData?.status[key] ?? 0;
        explicitStatus[key] = applyDelta(baseVal);
        matchedStatusSet.add(key);

        if (maxNumStr !== undefined) {
          const maxNum = clampCoc7Int(parseInt(maxNumStr, 10));
          if (key === 'hp') {
            explicitStatus.maxHp = maxNum;
            matchedStatusSet.add('maxHp');
          } else if (key === 'mp') {
            explicitStatus.maxMp = maxNum;
            matchedStatusSet.add('maxMp');
          } else if (key === 'san') {
            explicitStatus.maxSan = maxNum;
            matchedStatusSet.add('maxSan');
          }
        }
      } else {
        if (canonical.length > 64) {
          warnings.push(`技能名「${canonical.slice(0, 16)}…」超过 64 字符，已跳过`);
          continue;
        }
        if (
          !Object.prototype.hasOwnProperty.call(skills, canonical) &&
          Object.keys(skills).length >= 128
        ) {
          warnings.push(`技能数量已达上限 128 项，已跳过「${canonical}」`);
          continue;
        }
        const current = skills[canonical] ?? 0;
        skills[canonical] = applyDelta(current);
        matchedSkillsSet.add(canonical);
      }
    }
  }

  const cthulhuMythos = skills['克苏鲁神话'] ?? 0;
  const derived = computeCoc7Derived(stats, cthulhuMythos);

  const hpStatsChanged = !baseData || matchedStatsSet.has('con') || matchedStatsSet.has('siz');
  const mpStatsChanged = !baseData || matchedStatsSet.has('pow');
  const sanMaxDepsChanged = !baseData || matchedSkillsSet.has('克苏鲁神话');
  const sanDepsChanged = !baseData || matchedStatsSet.has('pow');

  const maxHp = explicitStatus.maxHp ?? (hpStatsChanged ? derived.maxHp : baseData.status.maxHp);
  const hp =
    explicitStatus.hp ??
    (hpStatsChanged || explicitStatus.maxHp !== undefined ? maxHp : baseData.status.hp);
  const maxMp = explicitStatus.maxMp ?? (mpStatsChanged ? derived.maxMp : baseData.status.maxMp);
  const mp =
    explicitStatus.mp ??
    (mpStatsChanged || explicitStatus.maxMp !== undefined ? maxMp : baseData.status.mp);
  const maxSan =
    explicitStatus.maxSan ?? (sanMaxDepsChanged ? derived.maxSan : baseData.status.maxSan);
  const san =
    explicitStatus.san ??
    (sanDepsChanged
      ? Math.min(clampCoc7Int(stats.pow), maxSan)
      : Math.min(baseData.status.san, maxSan));

  const status: Coc7Status = { hp, maxHp, mp, maxMp, san, maxSan };

  if (ignoredTokens.length > 0) {
    warnings.push(`已忽略自动推导项：${ignoredTokens.join('、')}`);
  }

  const data = serializeCoc7Data({
    basic: baseData?.basic,
    stats,
    status,
    skills,
    cocRule: baseData?.cocRule ?? 2,
  });

  const matchedStats = Array.from(matchedStatsSet);
  const matchedStatus = Array.from(matchedStatusSet);
  const matchedSkills = Array.from(matchedSkillsSet);

  return {
    data,
    matchedStats,
    matchedStatus,
    matchedSkills,
    totalMatched: matchedStats.length + matchedStatus.length + matchedSkills.length,
    ignoredTokens,
    warnings,
  };
}

export function exportCoc7ToSt(data: Coc7CharacterData): string {
  const clean = serializeCoc7Data(data);
  const parts: string[] = [];

  for (const key of COC7_STAT_KEYS) {
    parts.push(`${STAT_EXPORT_LABELS[key]}${clean.stats[key]}`);
  }

  parts.push(`HP${clean.status.hp}`);
  parts.push(`HP上限${clean.status.maxHp}`);
  parts.push(`MP${clean.status.mp}`);
  parts.push(`MP上限${clean.status.maxMp}`);
  parts.push(`SAN${clean.status.san}`);
  parts.push(`SAN上限${clean.status.maxSan}`);

  for (const [skillName, value] of Object.entries(clean.skills)) {
    parts.push(`${skillName}${value}`);
  }

  return `.st ${parts.join(' ')}`;
}
