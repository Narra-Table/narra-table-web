import { isPlainJsonObject } from '../model/characterData';

export interface DicemaidCopywritingEntry {
  weight: number;
  text: string;
}

export interface DicemaidCardData {
  description: string;
  copywriting: Record<string, string[]>;
  extraFields: Record<string, unknown>;
}

export interface DicemaidValidationResult {
  valid: boolean;
  errors: string[];
}

const WEIGHT_PREFIX_RE = /^::(\d+)::(.*)$/s;
const AVATAR_TAG_RE = /#([^#\r\n]+)#/g;

export function clampCopywritingWeight(weight: number): number {
  if (!Number.isFinite(weight)) return 1;
  const rounded = Math.floor(weight);
  if (rounded < 1) return 1;
  if (rounded > 999) return 999;
  return rounded;
}

export function parseWeightedLine(raw: string): DicemaidCopywritingEntry {
  const match = WEIGHT_PREFIX_RE.exec(raw);
  if (!match) {
    return { weight: 1, text: raw };
  }
  const parsedWeight = Number.parseInt(match[1] ?? '1', 10);
  return {
    weight: clampCopywritingWeight(parsedWeight),
    text: match[2] ?? '',
  };
}

export function formatWeightedLine(entry: DicemaidCopywritingEntry): string {
  const weight = clampCopywritingWeight(entry.weight);
  if (weight > 1) {
    return `::${weight}::${entry.text}`;
  }
  return entry.text;
}

export function extractAvatarTags(text: string): string[] {
  const tags: string[] = [];
  const seen = new Set<string>();
  for (const match of text.matchAll(AVATAR_TAG_RE)) {
    const tag = (match[1] ?? '').trim();
    if (tag && !seen.has(tag)) {
      seen.add(tag);
      tags.push(tag);
    }
  }
  return tags;
}

export function createDefaultDicemaidData(): DicemaidCardData {
  return {
    description: '',
    copywriting: {},
    extraFields: {},
  };
}

export function normalizeDicemaidData(raw: unknown): DicemaidCardData {
  if (!isPlainJsonObject(raw)) {
    return createDefaultDicemaidData();
  }

  const description = typeof raw.description === 'string' ? raw.description : '';
  const copywriting: Record<string, string[]> = {};
  const extraFields: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(raw)) {
    if (key === 'description' || key === 'copywriting') continue;
    extraFields[key] = value;
  }

  if (isPlainJsonObject(raw.copywriting)) {
    for (const [eventKey, linesValue] of Object.entries(raw.copywriting)) {
      if (Array.isArray(linesValue)) {
        copywriting[eventKey] = linesValue.filter(
          (item): item is string => typeof item === 'string',
        );
      } else if (typeof linesValue === 'string') {
        copywriting[eventKey] = [linesValue];
      }
    }
  }

  return {
    description,
    copywriting,
    extraFields,
  };
}

export function serializeDicemaidData(data: DicemaidCardData): Record<string, unknown> {
  const result: Record<string, unknown> = {
    ...data.extraFields,
  };

  const trimmedDescription = data.description.trim();
  if (trimmedDescription) {
    result.description = trimmedDescription;
  }

  const cleanedCopywriting: Record<string, string[]> = {};
  for (const [eventKey, lines] of Object.entries(data.copywriting)) {
    const cleanKey = eventKey.trim();
    if (!cleanKey) continue;
    const cleanedLines: string[] = [];
    for (const rawLine of lines) {
      const parsed = parseWeightedLine(rawLine);
      if (parsed.text.trim().length === 0) continue;
      cleanedLines.push(formatWeightedLine(parsed));
    }
    if (cleanedLines.length > 0) {
      cleanedCopywriting[cleanKey] = cleanedLines;
    }
  }

  result.copywriting = cleanedCopywriting;
  return result;
}

export function validateDicemaidData(raw: unknown): DicemaidValidationResult {
  const errors: string[] = [];
  if (!isPlainJsonObject(raw)) {
    return { valid: false, errors: ['骰娘文案卡数据必须是 JSON 对象'] };
  }

  if (raw.description !== undefined && typeof raw.description !== 'string') {
    errors.push('description 必须是字符串');
  }

  if (raw.copywriting !== undefined) {
    if (!isPlainJsonObject(raw.copywriting)) {
      errors.push('copywriting 必须是事件键到台词数组的映射对象');
    } else {
      for (const [eventKey, lines] of Object.entries(raw.copywriting)) {
        if (!Array.isArray(lines) || !lines.every((item) => typeof item === 'string')) {
          errors.push(`copywriting["${eventKey}"] 必须是字符串数组`);
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

export function countConfiguredCopywritingKeys(raw: unknown): {
  eventCount: number;
  lineCount: number;
} {
  const normalized = normalizeDicemaidData(raw);
  let eventCount = 0;
  let lineCount = 0;
  for (const lines of Object.values(normalized.copywriting)) {
    const validLines = lines.filter((line) => parseWeightedLine(line).text.trim().length > 0);
    if (validLines.length > 0) {
      eventCount += 1;
      lineCount += validLines.length;
    }
  }
  return { eventCount, lineCount };
}
