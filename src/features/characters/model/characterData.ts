export function isPlainJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function formatRuleDataJson(data: unknown): string {
  if (isPlainJsonObject(data)) {
    return JSON.stringify(data, null, 2);
  }
  return '{}';
}

export function parseRuleDataJson(
  raw: string,
): { ok: true; value: Record<string, unknown> } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: '高级规则数据不能为空，请填写合法的 JSON 对象（如 {}）' };
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (!isPlainJsonObject(parsed)) {
      return {
        ok: false,
        error: '高级规则数据必须是 JSON 对象（如 {}），不能为数组、字符串或基础类型',
      };
    }
    return { ok: true, value: parsed };
  } catch {
    return { ok: false, error: '高级规则数据 JSON 语法无效，请检查括号与引号格式' };
  }
}
