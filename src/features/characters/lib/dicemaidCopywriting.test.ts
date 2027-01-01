import { describe, expect, it } from 'vitest';
import {
  countConfiguredCopywritingKeys,
  createDefaultDicemaidData,
  extractAvatarTags,
  formatWeightedLine,
  normalizeDicemaidData,
  parseWeightedLine,
  serializeDicemaidData,
  validateDicemaidData,
} from './dicemaidCopywriting';

describe('dicemaidCopywriting', () => {
  it('parses and formats weighted lines cleanly (round-trip)', () => {
    expect(parseWeightedLine('普通台词')).toEqual({ weight: 1, text: '普通台词' });
    expect(parseWeightedLine('::3::#高兴# 大成功啦！')).toEqual({
      weight: 3,
      text: '#高兴# 大成功啦！',
    });
    expect(parseWeightedLine('::1::权重为一')).toEqual({ weight: 1, text: '权重为一' });
    expect(parseWeightedLine('::0::零权重兜底')).toEqual({ weight: 1, text: '零权重兜底' });

    expect(formatWeightedLine({ weight: 1, text: '普通台词' })).toBe('普通台词');
    expect(formatWeightedLine({ weight: 5, text: '#嘲笑# 又失败了呢' })).toBe(
      '::5::#嘲笑# 又失败了呢',
    );
    expect(formatWeightedLine(parseWeightedLine('::4::测试 ::2:: 内嵌冒号'))).toBe(
      '::4::测试 ::2:: 内嵌冒号',
    );
  });

  it('extracts unique #标签# avatar tags without empty tags', () => {
    expect(extractAvatarTags('#高兴# 做得很好！#得意# #高兴#')).toEqual(['高兴', '得意']);
    expect(extractAvatarTags('普通文案 ## 没有标签')).toEqual([]);
  });

  it('normalizes and serializes while preserving custom event keys and extra top-level fields', () => {
    const raw = {
      description: '  傲娇但靠谱的猫娘骰娘  ',
      customMeta: { author: 'syy', version: 2 },
      copywriting: {
        'check.critical': ['::3::#高兴# 运气爆棚！', '   ', '::1::居然大成功了'],
        'custom.event': ['自定义事件文案'],
        'empty.event': ['', '::2::   '],
      },
    };

    const normalized = normalizeDicemaidData(raw);
    expect(normalized.description).toBe('  傲娇但靠谱的猫娘骰娘  ');
    expect(normalized.extraFields).toEqual({ customMeta: { author: 'syy', version: 2 } });
    expect(Object.keys(normalized.copywriting)).toEqual([
      'check.critical',
      'custom.event',
      'empty.event',
    ]);

    const serialized = serializeDicemaidData(normalized);
    expect(serialized).toEqual({
      customMeta: { author: 'syy', version: 2 },
      description: '傲娇但靠谱的猫娘骰娘',
      copywriting: {
        'check.critical': ['::3::#高兴# 运气爆棚！', '居然大成功了'],
        'custom.event': ['自定义事件文案'],
      },
    });
  });

  it('validates dicemaid JSON payloads and counts configured events/lines', () => {
    expect(validateDicemaidData(createDefaultDicemaidData())).toEqual({ valid: true, errors: [] });
    expect(validateDicemaidData({ description: 123 })).toEqual({
      valid: false,
      errors: ['description 必须是字符串'],
    });
    expect(validateDicemaidData({ copywriting: { roll: 'not-array' } })).toEqual({
      valid: false,
      errors: ['copywriting["roll"] 必须是字符串数组'],
    });

    expect(
      countConfiguredCopywritingKeys({
        copywriting: {
          roll: ['a', '::2::b', ''],
          fumble: ['c'],
          empty: ['   '],
        },
      }),
    ).toEqual({ eventCount: 2, lineCount: 3 });
  });
});
