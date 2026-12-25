import { describe, expect, it } from 'vitest';
import {
  computeCoc7Derived,
  createDefaultCoc7Data,
  deriveCoc7Status,
  exportCoc7ToSt,
  isValidCoc7Data,
  normalizeCoc7Data,
  parseCoc7St,
  rollCoc7Stats,
  serializeCoc7Data,
  validateCoc7Data,
} from './coc7Sheet';

describe('coc7Sheet', () => {
  it('parses glued Chinese .st command and derives HP/MP/SAN automatically', () => {
    const res = parseCoc7St(
      '.st 力量60体质55体型65敏捷70外貌50智力75意志60教育80幸运50侦查65图书馆70克苏鲁神话10',
    );

    expect(res.matchedStats).toHaveLength(9);
    expect(res.data.stats).toEqual({
      str: 60,
      con: 55,
      siz: 65,
      dex: 70,
      app: 50,
      int: 75,
      pow: 60,
      edu: 80,
      luck: 50,
    });
    // maxHp = floor((55 + 65) / 10) = 12, maxMp = floor(60 / 5) = 12, maxSan = 99 - 10 = 89, san = pow = 60
    expect(res.data.status).toEqual({
      hp: 12,
      maxHp: 12,
      mp: 12,
      maxMp: 12,
      san: 60,
      maxSan: 89,
    });
    expect(res.data.skills).toEqual({
      侦查: 65,
      图书馆使用: 70,
      克苏鲁神话: 10,
    });
    expect(isValidCoc7Data(res.data)).toBe(true);
  });

  it('parses fullwidth period 。st with English aliases and mixed Chinese skills', () => {
    const res = parseCoc7St('。st str60 dex70 CON50 SIZ60 POW75 侦察65 cm5 电脑40 驾驶35');

    expect(res.data.stats.str).toBe(60);
    expect(res.data.stats.dex).toBe(70);
    expect(res.data.stats.con).toBe(50);
    expect(res.data.stats.siz).toBe(60);
    expect(res.data.stats.pow).toBe(75);
    expect(res.data.status).toEqual({
      hp: 11,
      maxHp: 11,
      mp: 15,
      maxMp: 15,
      san: 75,
      maxSan: 94,
    });
    expect(res.data.skills).toEqual({
      侦查: 65,
      克苏鲁神话: 5,
      计算机使用: 40,
      汽车驾驶: 35,
    });
    expect(isValidCoc7Data(res.data)).toBe(true);
  });

  it('parses prefix-free text with fullwidth spaces, colons, digits, newlines, and composite skill names', () => {
    const raw = [
      '力量：６０\u3000敏捷：７０',
      '灵感: 80, 知识=75; 运气 55',
      '技艺:摄影 35 格斗(斗殴)50 信用 40 开锁 30 领航 25 重型机械 15',
    ].join('\n');

    const res = parseCoc7St(raw);

    expect(res.data.stats.str).toBe(60);
    expect(res.data.stats.dex).toBe(70);
    expect(res.data.stats.int).toBe(80);
    expect(res.data.stats.edu).toBe(75);
    expect(res.data.stats.luck).toBe(55);
    expect(res.data.skills).toEqual({
      '技艺:摄影': 35,
      '格斗(斗殴)': 50,
      信用评级: 40,
      锁匠: 30,
      导航: 25,
      操作重型机械: 15,
    });
    expect(isValidCoc7Data(res.data)).toBe(true);
  });

  it('maps firearm aliases (手枪 / 步枪 / 霰弹枪) in .st import', () => {
    const res = parseCoc7St('.st 手枪60 步枪55 霰弹枪+5');
    expect(res.data.skills).toEqual({
      '射击(手枪)': 60,
      '射击(步枪/霰弹枪)': 60,
    });
    expect(isValidCoc7Data(res.data)).toBe(true);
  });

  it('respects explicit status values, slash shorthand, and ignores derived-only tokens like db+1d4', () => {
    const res = parseCoc7St(
      '.st 体质50 体型60 意志70 hp9/12 mp10 san值55 sanm85 db+1d4 体格1 移动8 侦查60',
    );

    expect(res.data.status).toEqual({
      hp: 9,
      maxHp: 12,
      mp: 10,
      maxMp: 14,
      san: 55,
      maxSan: 85,
    });
    expect(res.data.skills).toEqual({ 侦查: 60 });
    expect(res.ignoredTokens).toEqual(['db+1d4', '体格1', '移动8']);
    expect(res.warnings.length).toBeGreaterThan(0);
    expect(isValidCoc7Data(res.data)).toBe(true);
  });

  it('clamps derived san to maxSan when pow exceeds 99 - cm', () => {
    const res = parseCoc7St('.st 意志85 cm30');
    expect(res.data.status.maxSan).toBe(69);
    expect(res.data.status.san).toBe(69);
  });

  it('preserves unaffected baseData fields on incremental .st import and re-derives when dependencies change', () => {
    const base = normalizeCoc7Data({
      basic: { occupation: '记者', era: '1920s' },
      stats: { str: 50, con: 50, siz: 60, dex: 60, app: 50, int: 70, pow: 60, edu: 70, luck: 50 },
      status: { hp: 7, maxHp: 11, mp: 12, maxMp: 12, san: 52, maxSan: 99 },
      skills: { 侦查: 50 },
      cocRule: 1,
    });

    const skillOnly = parseCoc7St('.st 图书馆70 潜行45', base);
    expect(skillOnly.data.basic).toEqual({ occupation: '记者', era: '1920s' });
    expect(skillOnly.data.cocRule).toBe(1);
    expect(skillOnly.data.status.hp).toBe(7);
    expect(skillOnly.data.skills).toEqual({ 侦查: 50, 图书馆使用: 70, 潜行: 45 });

    const statsUpdated = parseCoc7St('.st 体质70 体型70 意志80', base);
    expect(statsUpdated.data.status.maxHp).toBe(14);
    expect(statsUpdated.data.status.hp).toBe(14);
    expect(statsUpdated.data.status.maxMp).toBe(16);
    expect(statsUpdated.data.status.mp).toBe(16);
    expect(statsUpdated.data.status.san).toBe(80);
  });

  it('round-trips JSON <-> sheet <-> .st export text cleanly', () => {
    const original = serializeCoc7Data({
      basic: { occupation: '私家侦探', era: '1920s' },
      stats: { str: 65, con: 60, siz: 65, dex: 70, app: 55, int: 75, pow: 65, edu: 70, luck: 50 },
      status: { hp: 10, maxHp: 12, mp: 11, maxMp: 13, san: 58, maxSan: 94 },
      skills: { 侦查: 70, 图书馆使用: 60, 克苏鲁神话: 5 },
      cocRule: 2,
    });

    const stText = exportCoc7ToSt(original);
    expect(stText.startsWith('.st ')).toBe(true);

    const reparsed = parseCoc7St(stText);
    expect(reparsed.data.stats).toEqual(original.stats);
    expect(reparsed.data.status).toEqual(original.status);
    expect(reparsed.data.skills).toEqual(original.skills);
    expect(isValidCoc7Data(reparsed.data)).toBe(true);
  });

  it('computes DB and Build matching plugin/src/coc7.ts thresholds', () => {
    const base = createDefaultCoc7Data().stats;
    expect(computeCoc7Derived({ ...base, str: 30, siz: 30 })).toMatchObject({
      db: '-2',
      build: -2,
    });
    expect(computeCoc7Derived({ ...base, str: 40, siz: 40 })).toMatchObject({
      db: '-1',
      build: -1,
    });
    expect(computeCoc7Derived({ ...base, str: 60, siz: 60 })).toMatchObject({ db: '0', build: 0 });
    expect(computeCoc7Derived({ ...base, str: 80, siz: 80 })).toMatchObject({
      db: '+1d4',
      build: 1,
    });
    expect(computeCoc7Derived({ ...base, str: 100, siz: 100 })).toMatchObject({
      db: '+1d6',
      build: 2,
    });
    expect(computeCoc7Derived({ ...base, str: 150, siz: 140 })).toMatchObject({
      db: '+3d6',
      build: 4,
    });
  });

  it('rolls CoC7 attributes within 3d6*5 and (2d6+6)*5 bounds', () => {
    const minStats = rollCoc7Stats(() => 0);
    expect(minStats).toEqual({
      str: 15,
      con: 15,
      siz: 40,
      dex: 15,
      app: 15,
      int: 40,
      pow: 15,
      edu: 40,
      luck: 15,
    });

    const maxStats = rollCoc7Stats(() => 0.9999);
    expect(maxStats).toEqual({
      str: 90,
      con: 90,
      siz: 90,
      dex: 90,
      app: 90,
      int: 90,
      pow: 90,
      edu: 90,
      luck: 90,
    });

    const derived = deriveCoc7Status(maxStats, 0);
    expect(derived).toEqual({
      hp: 18,
      maxHp: 18,
      mp: 18,
      maxMp: 18,
      san: 90,
      maxSan: 99,
    });
  });

  it('validates CoC7 schema strictly matching plugin/src/coc7.ts validate', () => {
    expect(validateCoc7Data({}).valid).toBe(true);
    expect(validateCoc7Data(serializeCoc7Data(createDefaultCoc7Data())).valid).toBe(true);

    expect(validateCoc7Data([]).valid).toBe(false);
    expect(
      validateCoc7Data({
        ...serializeCoc7Data(createDefaultCoc7Data()),
        unknownTopKey: 123,
      }).valid,
    ).toBe(false);

    const invalidRule = { ...serializeCoc7Data(createDefaultCoc7Data()), cocRule: 6 };
    expect(validateCoc7Data(invalidRule).valid).toBe(false);

    const missingStatusKey = serializeCoc7Data(createDefaultCoc7Data());
    const partialStatus = { ...missingStatusKey, status: { hp: 10 } };
    expect(validateCoc7Data(partialStatus).valid).toBe(false);
  });
});
