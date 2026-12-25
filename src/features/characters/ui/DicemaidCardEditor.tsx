import { ChevronDown, ChevronRight, Plus, Search, Sparkles, Trash2, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { CopywritingKeySpec } from '@/api/model';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/classNames';
import {
  clampCopywritingWeight,
  extractAvatarTags,
  formatWeightedLine,
  parseWeightedLine,
  validateDicemaidData,
  type DicemaidCardData,
} from '../lib/dicemaidCopywriting';
import { parseRuleDataJson } from '../model/characterData';

export type DicemaidEditorTab = 'visual' | 'json';

const TABS: readonly { id: DicemaidEditorTab; label: string }[] = [
  { id: 'visual', label: '可视化文案编辑' },
  { id: 'json', label: '高级 JSON' },
] as const;

function CopywritingKeySection({
  eventKey,
  label,
  description,
  defaultLines,
  lines,
  expanded,
  isCustom = false,
  disabled = false,
  onToggle,
  onChangeLines,
  onRemoveKey,
}: {
  eventKey: string;
  label: string;
  description?: string;
  defaultLines?: readonly string[];
  lines: readonly string[];
  expanded: boolean;
  isCustom?: boolean;
  disabled?: boolean;
  onToggle: () => void;
  onChangeLines: (nextLines: string[]) => void;
  onRemoveKey?: () => void;
}) {
  const nonEmptyCount = lines.filter(
    (line) => parseWeightedLine(line).text.trim().length > 0,
  ).length;

  function updateLineAt(index: number, nextWeight: number, nextText: string) {
    const next = [...lines];
    next[index] = formatWeightedLine({ weight: nextWeight, text: nextText });
    onChangeLines(next);
  }

  function removeLineAt(index: number) {
    const next = lines.filter((_, idx) => idx !== index);
    onChangeLines(next);
  }

  function appendEmptyLine() {
    onChangeLines([...lines, '']);
  }

  function fillExampleLines() {
    if (!defaultLines || defaultLines.length === 0) return;
    if (nonEmptyCount === 0) {
      onChangeLines([...defaultLines]);
      return;
    }
    const existingSet = new Set(lines.map((line) => line.trim()));
    const toAppend = defaultLines.filter((line) => !existingSet.has(line.trim()));
    onChangeLines([...lines, ...(toAppend.length > 0 ? toAppend : defaultLines)]);
  }

  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={onToggle}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left transition-colors hover:text-accent"
        >
          {expanded ? (
            <ChevronDown
              className="icon-stroke size-4 shrink-0 text-text-muted"
              aria-hidden="true"
            />
          ) : (
            <ChevronRight
              className="icon-stroke size-4 shrink-0 text-text-muted"
              aria-hidden="true"
            />
          )}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-sm font-medium text-text">{label}</span>
              <code className="rounded-xs bg-surface-muted px-1.5 py-0.5 font-mono text-2xs text-text-muted">
                {eventKey}
              </code>
              {isCustom ? <Badge variant="neutral">自定义键</Badge> : null}
            </div>
            {description ? (
              <p className="mt-0.5 truncate text-xs text-text-muted">{description}</p>
            ) : null}
          </div>
        </button>

        <div className="flex shrink-0 items-center gap-1.5">
          <Badge variant={nonEmptyCount > 0 ? 'info' : 'neutral'}>
            {nonEmptyCount > 0 ? `${nonEmptyCount} 条` : '未配置'}
          </Badge>
          {isCustom && onRemoveKey ? (
            <button
              type="button"
              aria-label={`移除自定义事件 ${eventKey}`}
              disabled={disabled}
              onClick={onRemoveKey}
              className="grid size-7 cursor-pointer place-items-center rounded-control text-text-muted transition-colors hover:bg-danger/10 hover:text-danger disabled:opacity-50"
            >
              <Trash2 className="icon-stroke size-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      {expanded ? (
        <div className="flex flex-col gap-2.5 border-t border-border-subtle bg-surface-muted/25 px-3.5 py-3">
          {lines.length > 0 ? (
            <ul className="flex flex-col gap-2">
              {lines.map((rawLine, index) => {
                const parsed = parseWeightedLine(rawLine);
                const tags = extractAvatarTags(parsed.text);
                return (
                  <li key={`${eventKey}-${index}`} className="flex flex-col gap-1">
                    <div className="flex items-center gap-2">
                      <label className="inline-flex shrink-0 items-center gap-1 rounded-control border border-border-subtle bg-surface px-2 py-1 text-2xs text-text-muted">
                        <span>权重</span>
                        <input
                          type="number"
                          min={1}
                          max={999}
                          aria-label={`${label} 第 ${index + 1} 条权重`}
                          value={parsed.weight}
                          disabled={disabled}
                          onChange={(e) => {
                            const nextWeight = clampCopywritingWeight(
                              Number.parseInt(e.target.value || '1', 10),
                            );
                            updateLineAt(index, nextWeight, parsed.text);
                          }}
                          className="w-10 bg-transparent text-center font-mono text-xs text-text outline-none"
                        />
                      </label>
                      <Input
                        aria-label={`${label} 第 ${index + 1} 条台词`}
                        value={parsed.text}
                        disabled={disabled}
                        placeholder="输入台词内容，例如：#高兴# 运气不错呢！"
                        onChange={(e) => updateLineAt(index, parsed.weight, e.target.value)}
                        className="min-w-0 flex-1 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        aria-label={`删除 ${label} 第 ${index + 1} 条台词`}
                        disabled={disabled}
                        onClick={() => removeLineAt(index)}
                        className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-control text-text-muted transition-colors hover:bg-danger/10 hover:text-danger disabled:opacity-50"
                      >
                        <Trash2 className="icon-stroke size-3.5" aria-hidden="true" />
                      </button>
                    </div>
                    {tags.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1 pl-1">
                        <span className="text-2xs text-text-muted">差分标签：</span>
                        {tags.map((tag) => (
                          <Badge key={tag} variant="neutral">
                            #{tag}#
                          </Badge>
                        ))}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-xs text-text-muted">
              暂无自定义台词；未配置时将仅显示规则默认判定结果。
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={disabled}
              onClick={appendEmptyLine}
            >
              <Plus className="icon-stroke size-3.5" aria-hidden="true" />
              添加一条台词
            </Button>
            {defaultLines && defaultLines.length > 0 ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={disabled}
                onClick={fillExampleLines}
              >
                <Sparkles className="icon-stroke size-3.5" aria-hidden="true" />
                填入示例文案
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function DicemaidCardEditor({
  activeTab,
  onTabChange,
  data,
  onChangeData,
  jsonText,
  onChangeJsonText,
  copywritingKeys,
  disabled = false,
}: {
  activeTab: DicemaidEditorTab;
  onTabChange: (tab: DicemaidEditorTab) => void;
  data: DicemaidCardData;
  onChangeData: (next: DicemaidCardData) => void;
  jsonText: string;
  onChangeJsonText: (next: string) => void;
  copywritingKeys: readonly CopywritingKeySpec[];
  disabled?: boolean;
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [customKeyDraft, setCustomKeyDraft] = useState('');
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    let hasAnyConfigured = false;
    for (const [key, lines] of Object.entries(data.copywriting)) {
      if (lines.length > 0) {
        initial[key] = true;
        hasAnyConfigured = true;
      }
    }
    if (!hasAnyConfigured && copywritingKeys[0]) {
      initial[copywritingKeys[0].key] = true;
    }
    return initial;
  });

  const declaredKeySet = useMemo(
    () => new Set(copywritingKeys.map((spec) => spec.key)),
    [copywritingKeys],
  );

  const customEventKeys = useMemo(
    () => Object.keys(data.copywriting).filter((key) => !declaredKeySet.has(key)),
    [data.copywriting, declaredKeySet],
  );

  const hasAnyLines = useMemo(
    () =>
      Object.values(data.copywriting).some((lines) =>
        lines.some((line) => parseWeightedLine(line).text.trim().length > 0),
      ),
    [data.copywriting],
  );

  const hasAnyDefaults = useMemo(
    () => copywritingKeys.some((spec) => (spec.defaultLines?.length ?? 0) > 0),
    [copywritingKeys],
  );

  const needle = searchQuery.trim().toLocaleLowerCase();

  const filteredSpecs = useMemo(() => {
    if (!needle) return copywritingKeys;
    return copywritingKeys.filter(
      (spec) =>
        spec.label.toLocaleLowerCase().includes(needle) ||
        spec.key.toLocaleLowerCase().includes(needle) ||
        (spec.description ?? '').toLocaleLowerCase().includes(needle),
    );
  }, [copywritingKeys, needle]);

  const jsonValidation = useMemo(() => {
    if (activeTab !== 'json') return null;
    const parsed = parseRuleDataJson(jsonText);
    if (!parsed.ok) {
      return { valid: false, errors: [parsed.error] };
    }
    return validateDicemaidData(parsed.value);
  }, [activeTab, jsonText]);

  function toggleExpanded(key: string) {
    setExpandedKeys((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  }

  function updateEventLines(eventKey: string, nextLines: string[]) {
    onChangeData({
      ...data,
      copywriting: {
        ...data.copywriting,
        [eventKey]: nextLines,
      },
    });
  }

  function removeCustomKey(eventKey: string) {
    const nextCopywriting = { ...data.copywriting };
    delete nextCopywriting[eventKey];
    onChangeData({
      ...data,
      copywriting: nextCopywriting,
    });
  }

  function handleFillAllDefaults() {
    const nextCopywriting: Record<string, string[]> = { ...data.copywriting };
    const nextExpanded: Record<string, boolean> = { ...expandedKeys };
    for (const spec of copywritingKeys) {
      if (spec.defaultLines && spec.defaultLines.length > 0) {
        nextCopywriting[spec.key] = [...spec.defaultLines];
        nextExpanded[spec.key] = true;
      }
    }
    setExpandedKeys(nextExpanded);
    onChangeData({
      ...data,
      copywriting: nextCopywriting,
    });
  }

  function handleAddCustomKey() {
    const cleanKey = customKeyDraft.trim();
    if (!cleanKey) return;
    if (data.copywriting[cleanKey] === undefined) {
      onChangeData({
        ...data,
        copywriting: {
          ...data.copywriting,
          [cleanKey]: [''],
        },
      });
    }
    setExpandedKeys((prev) => ({ ...prev, [cleanKey]: true }));
    setCustomKeyDraft('');
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Mode switcher & quick fill */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-3">
        <div
          role="tablist"
          aria-label="骰娘文案编辑模式"
          className="inline-flex items-center gap-0.5 rounded-control bg-surface-muted/70 p-0.5"
        >
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                disabled={disabled}
                onClick={() => onTabChange(tab.id)}
                className={cn(
                  'cursor-pointer rounded-sm px-3 py-1.5 text-xs font-medium transition-colors',
                  active ? 'bg-surface text-accent' : 'text-text-muted hover:text-text',
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {activeTab === 'visual' && hasAnyDefaults && !hasAnyLines ? (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={disabled}
            onClick={handleFillAllDefaults}
          >
            <Sparkles className="icon-stroke size-3.5" aria-hidden="true" />
            一键填入全部默认示例
          </Button>
        ) : null}
      </div>

      {activeTab === 'visual' ? (
        <div className="flex flex-col gap-4">
          {/* Syntax tip */}
          <p className="rounded-card border border-border-subtle bg-surface-muted/40 px-3.5 py-2.5 text-xs text-text-muted">
            多条台词将按权重随机追加在判定结果后；在台词中写入{' '}
            <code className="rounded-xs bg-surface px-1 py-0.5 font-mono text-2xs text-text">
              #标签#
            </code>
            （如{' '}
            <code className="rounded-xs bg-surface px-1 py-0.5 font-mono text-2xs text-text">
              #高兴#
            </code>
            、
            <code className="rounded-xs bg-surface px-1 py-0.5 font-mono text-2xs text-text">
              #嘲笑#
            </code>
            ）可自动切换骰娘面具对应的差分头像（同名多张随机，发送时自动隐藏标签）。
          </p>

          {/* Description */}
          <div>
            <FieldLabel htmlFor="dicemaid-description">人设 / 台词风格备注（可选）</FieldLabel>
            <Input
              id="dicemaid-description"
              value={data.description}
              onChange={(e) =>
                onChangeData({
                  ...data,
                  description: e.target.value,
                })
              }
              maxLength={300}
              placeholder="例如：温柔毒舌的图书馆管理员骰娘，偏爱古典书面语"
              disabled={disabled}
              className="text-sm"
            />
          </div>

          {/* Search & rule-declared copywriting keys */}
          {copywritingKeys.length > 0 ? (
            <div className="flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-text">
                  规则文案事件池（{copywritingKeys.length} 项）
                </span>
                <div className="relative flex w-full items-center sm:w-60">
                  <Search
                    className="icon-stroke pointer-events-none absolute left-2.5 size-3.5 text-text-muted"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    aria-label="筛选文案事件"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="搜索事件名或键值…"
                    className="w-full rounded-control border border-border-subtle bg-surface-muted/50 py-1 pr-7 pl-8 text-xs text-text placeholder:text-text-muted outline-none transition-colors focus:border-accent"
                  />
                  {searchQuery ? (
                    <button
                      type="button"
                      aria-label="清空筛选"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2 cursor-pointer rounded-sm p-0.5 text-text-muted hover:text-text"
                    >
                      <X className="icon-stroke size-3" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              </div>

              {filteredSpecs.length > 0 ? (
                <div className="divide-y divide-border-subtle overflow-hidden rounded-card border border-border-subtle bg-surface">
                  {filteredSpecs.map((spec) => (
                    <CopywritingKeySection
                      key={spec.key}
                      eventKey={spec.key}
                      label={spec.label}
                      description={spec.description}
                      defaultLines={spec.defaultLines ?? undefined}
                      lines={data.copywriting[spec.key] ?? []}
                      expanded={Boolean(expandedKeys[spec.key])}
                      disabled={disabled}
                      onToggle={() => toggleExpanded(spec.key)}
                      onChangeLines={(nextLines) => updateEventLines(spec.key, nextLines)}
                    />
                  ))}
                </div>
              ) : (
                <p className="rounded-control bg-surface-muted/40 px-3.5 py-3 text-xs text-text-muted">
                  没有匹配「{searchQuery}」的事件项。
                </p>
              )}
            </div>
          ) : (
            <p className="rounded-control bg-surface-muted/40 px-3.5 py-3 text-xs text-text-muted">
              当前规则插件未声明预设文案事件键，可在下方添加自定义事件键，或切换至「高级
              JSON」编辑。
            </p>
          )}

          {/* Custom / extra keys */}
          <div className="flex flex-col gap-2.5 border-t border-border-subtle pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-text">
                自定义 / 扩展事件键（{customEventKeys.length}）
              </span>
            </div>

            {customEventKeys.length > 0 ? (
              <div className="divide-y divide-border-subtle overflow-hidden rounded-card border border-border-subtle bg-surface">
                {customEventKeys.map((eventKey) => (
                  <CopywritingKeySection
                    key={eventKey}
                    eventKey={eventKey}
                    label={eventKey}
                    lines={data.copywriting[eventKey] ?? []}
                    expanded={Boolean(expandedKeys[eventKey])}
                    isCustom
                    disabled={disabled}
                    onToggle={() => toggleExpanded(eventKey)}
                    onChangeLines={(nextLines) => updateEventLines(eventKey, nextLines)}
                    onRemoveKey={() => removeCustomKey(eventKey)}
                  />
                ))}
              </div>
            ) : null}

            <div className="flex items-center gap-2">
              <Input
                aria-label="新增自定义事件键"
                value={customKeyDraft}
                onChange={(e) => setCustomKeyDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCustomKey();
                  }
                }}
                placeholder="输入自定义事件键（如：custom.greeting）"
                disabled={disabled}
                className="min-w-0 flex-1 py-1.5 text-xs"
              />
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={disabled || !customKeyDraft.trim()}
                onClick={handleAddCustomKey}
              >
                <Plus className="icon-stroke size-3.5" aria-hidden="true" />
                添加事件键
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <Textarea
            aria-label="骰娘文案 JSON 数据"
            value={jsonText}
            onChange={(e) => onChangeJsonText(e.target.value)}
            rows={14}
            disabled={disabled}
            className="font-mono text-xs"
          />
          {jsonValidation ? (
            jsonValidation.valid ? (
              <p className="text-xs text-success">JSON 结构有效，包含合法的 copywriting 映射。</p>
            ) : (
              <p role="alert" className="text-xs text-danger">
                {jsonValidation.errors[0]}
              </p>
            )
          ) : null}
        </div>
      )}
    </div>
  );
}
