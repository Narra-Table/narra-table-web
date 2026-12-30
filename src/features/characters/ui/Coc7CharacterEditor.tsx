import { Check, Dices, Plus, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import { useMemo, useState, type KeyboardEvent } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/classNames';
import {
  COC7_BASIC_FIELDS,
  COC7_COMMON_SKILLS,
  COC7_RULE_OPTIONS,
  COC7_STAT_META,
  clampCoc7Int,
  computeCoc7Derived,
  deriveCoc7Status,
  exportCoc7ToSt,
  parseCoc7St,
  rollCoc7Stats,
  type Coc7CharacterData,
  type Coc7StatKey,
  type Coc7StatusKey,
  validateCoc7Data,
} from '../lib/coc7Sheet';
import { parseRuleDataJson } from '../model/characterData';

export type Coc7EditorTab = 'visual' | 'st' | 'json';

const TABS: readonly { id: Coc7EditorTab; label: string }[] = [
  { id: 'visual', label: '可视化车卡' },
  { id: 'st', label: '.st 一键导入' },
  { id: 'json', label: '高级 JSON' },
] as const;

function parseNumericInput(raw: string): number {
  if (!raw.trim()) return 0;
  const parsed = Number.parseInt(raw, 10);
  return Number.isNaN(parsed) ? 0 : clampCoc7Int(parsed);
}

export function Coc7CharacterEditor({
  activeTab,
  onTabChange,
  data,
  onChangeData,
  jsonText,
  onChangeJsonText,
  disabled = false,
}: {
  activeTab: Coc7EditorTab;
  onTabChange: (tab: Coc7EditorTab) => void;
  data: Coc7CharacterData;
  onChangeData: (next: Coc7CharacterData) => void;
  jsonText: string;
  onChangeJsonText: (next: string) => void;
  disabled?: boolean;
}) {
  const [stText, setStText] = useState('');
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [newSkillName, setNewSkillName] = useState('');
  const [newSkillValue, setNewSkillValue] = useState('50');
  const [skillError, setSkillError] = useState<string | null>(null);

  const cthulhuMythos = data.skills['克苏鲁神话'] ?? 0;
  const derived = useMemo(
    () => computeCoc7Derived(data.stats, cthulhuMythos),
    [data.stats, cthulhuMythos],
  );

  const statSumWithoutLuck =
    data.stats.str +
    data.stats.con +
    data.stats.siz +
    data.stats.dex +
    data.stats.app +
    data.stats.int +
    data.stats.pow +
    data.stats.edu;
  const statSumWithLuck = statSumWithoutLuck + data.stats.luck;

  const skillEntries = useMemo(
    () => Object.entries(data.skills).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
    [data.skills],
  );

  const stPreview = useMemo(() => {
    if (!stText.trim()) return null;
    return parseCoc7St(stText, data);
  }, [stText, data]);

  const stPreviewDerived = useMemo(() => {
    if (!stPreview) return null;
    return computeCoc7Derived(stPreview.data.stats, stPreview.data.skills['克苏鲁神话'] ?? 0);
  }, [stPreview]);

  const jsonValidation = useMemo(() => {
    if (activeTab !== 'json') return null;
    const parsed = parseRuleDataJson(jsonText);
    if (!parsed.ok) {
      return { valid: false, errors: [parsed.error] };
    }
    const checked = validateCoc7Data(parsed.value);
    return { valid: checked.valid, errors: checked.errors };
  }, [activeTab, jsonText]);

  const selectedRule =
    COC7_RULE_OPTIONS.find((opt) => opt.value === (data.cocRule ?? 2)) ?? COC7_RULE_OPTIONS[2];

  function updateBasic(key: string, value: string) {
    onChangeData({
      ...data,
      basic: {
        ...(data.basic ?? {}),
        [key]: value.slice(0, 500),
      },
    });
  }

  function updateStat(key: Coc7StatKey, value: number) {
    onChangeData({
      ...data,
      stats: {
        ...data.stats,
        [key]: clampCoc7Int(value),
      },
    });
  }

  function updateStatus(key: Coc7StatusKey, value: number) {
    onChangeData({
      ...data,
      status: {
        ...data.status,
        [key]: clampCoc7Int(value),
      },
    });
  }

  function handleRollAllStats() {
    const rolled = rollCoc7Stats();
    const nextStatus = deriveCoc7Status(rolled, data.skills['克苏鲁神话'] ?? 0);
    onChangeData({
      ...data,
      stats: rolled,
      status: nextStatus,
    });
    setImportNotice('已随机生成核心属性并同步衍生状态。');
  }

  function handleRecalculateDerived() {
    onChangeData({
      ...data,
      status: deriveCoc7Status(data.stats, data.skills['克苏鲁神话'] ?? 0),
    });
    setImportNotice('已重新计算 HP / MP / SAN。');
  }

  function handleAddQuickSkill(name: string, base: number) {
    if (Object.prototype.hasOwnProperty.call(data.skills, name)) return;
    if (Object.keys(data.skills).length >= 128) {
      setSkillError('技能数量已达上限（128 项）');
      return;
    }
    setSkillError(null);
    onChangeData({
      ...data,
      skills: {
        ...data.skills,
        [name]: clampCoc7Int(base),
      },
    });
  }

  function handleAddCustomSkill() {
    const cleanName = newSkillName.trim();
    if (!cleanName) {
      setSkillError('请输入技能名称');
      return;
    }
    if (cleanName.length > 64) {
      setSkillError('技能名称长度不能超过 64 字符');
      return;
    }
    if (
      !Object.prototype.hasOwnProperty.call(data.skills, cleanName) &&
      Object.keys(data.skills).length >= 128
    ) {
      setSkillError('技能数量已达上限（128 项）');
      return;
    }
    setSkillError(null);
    onChangeData({
      ...data,
      skills: {
        ...data.skills,
        [cleanName]: parseNumericInput(newSkillValue),
      },
    });
    setNewSkillName('');
    setNewSkillValue('50');
  }

  function handleSkillKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      event.preventDefault();
      handleAddCustomSkill();
    }
  }

  function handleUpdateSkillValue(name: string, value: number) {
    onChangeData({
      ...data,
      skills: {
        ...data.skills,
        [name]: clampCoc7Int(value),
      },
    });
  }

  function handleRemoveSkill(name: string) {
    const nextSkills = { ...data.skills };
    delete nextSkills[name];
    onChangeData({
      ...data,
      skills: nextSkills,
    });
  }

  function handleApplySt() {
    if (!stPreview || stPreview.totalMatched === 0) return;
    onChangeData(stPreview.data);
    setImportNotice(
      `已导入 ${stPreview.matchedStats.length} 项属性、${stPreview.matchedStatus.length} 项状态、${stPreview.matchedSkills.length} 项技能。`,
    );
    onTabChange('visual');
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2 border-b border-border-subtle pb-3">
        <div
          role="tablist"
          aria-label="CoC7 车卡编辑模式"
          className="inline-flex items-center gap-0.5 rounded-control bg-surface-muted/70 p-0.5"
        >
          {TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                disabled={disabled}
                onClick={() => onTabChange(tab.id)}
                className={cn(
                  'cursor-pointer rounded-sm px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50',
                  isActive ? 'bg-surface text-accent' : 'text-text-muted hover:text-text',
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {activeTab === 'visual' ? (
        <div className="flex flex-col divide-y divide-border-subtle">
          {importNotice ? (
            <div className="mb-3 flex items-center justify-between gap-2 rounded-control bg-success/10 px-3 py-2 text-xs text-success">
              <span>{importNotice}</span>
              <button
                type="button"
                onClick={() => setImportNotice(null)}
                className="cursor-pointer text-2xs underline"
              >
                关闭
              </button>
            </div>
          ) : null}

          <section className="flex flex-col gap-3 pb-4">
            <h3 className="text-xs font-semibold text-text">基础信息</h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {COC7_BASIC_FIELDS.map((field) => (
                <div key={field.key}>
                  <FieldLabel htmlFor={`coc7-basic-${field.key}`}>{field.label}</FieldLabel>
                  <Input
                    id={`coc7-basic-${field.key}`}
                    value={data.basic?.[field.key] ?? ''}
                    onChange={(e) => updateBasic(field.key, e.target.value)}
                    placeholder={field.placeholder}
                    disabled={disabled}
                    className="px-3 py-1.5 text-xs"
                  />
                </div>
              ))}
            </div>
          </section>

          <section className="flex flex-col gap-3 py-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-semibold text-text">核心属性</h3>
                <Badge>
                  不含幸运 {statSumWithoutLuck} · 含幸运 {statSumWithLuck}
                </Badge>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={disabled}
                onClick={handleRollAllStats}
              >
                <Dices className="icon-stroke size-3.5 text-accent" aria-hidden="true" />
                随机属性
              </Button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {COC7_STAT_META.map((stat) => (
                <div
                  key={stat.key}
                  className="flex flex-col gap-1 rounded-control border border-border-subtle p-2.5"
                >
                  <label
                    htmlFor={`coc7-stat-${stat.key}`}
                    className="flex items-center justify-between text-xs font-medium text-text"
                  >
                    <span>
                      {stat.label}{' '}
                      <span className="text-2xs text-text-muted">{stat.shortLabel}</span>
                    </span>
                    <span className="text-2xs text-text-muted">{stat.formula}</span>
                  </label>
                  <Input
                    id={`coc7-stat-${stat.key}`}
                    type="number"
                    min={0}
                    max={999}
                    value={data.stats[stat.key]}
                    onChange={(e) => updateStat(stat.key, parseNumericInput(e.target.value))}
                    disabled={disabled}
                    className="px-2.5 py-1 text-sm font-semibold"
                  />
                </div>
              ))}
            </div>
          </section>

          <section className="flex flex-col gap-3 py-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-text">衍生状态</h3>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={disabled}
                onClick={handleRecalculateDerived}
              >
                <RefreshCw className="icon-stroke size-3.5" aria-hidden="true" />
                按属性重算
              </Button>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div className="flex flex-col gap-1.5 rounded-control border border-border-subtle p-2.5">
                <span className="text-xs font-medium text-text">生命值 HP</span>
                <div className="flex items-center gap-1.5">
                  <Input
                    aria-label="HP 当前"
                    type="number"
                    min={0}
                    max={999}
                    value={data.status.hp}
                    onChange={(e) => updateStatus('hp', parseNumericInput(e.target.value))}
                    disabled={disabled}
                    className="px-2 py-1 text-sm"
                  />
                  <span className="text-xs text-text-muted">/</span>
                  <Input
                    aria-label="HP 上限"
                    type="number"
                    min={0}
                    max={999}
                    value={data.status.maxHp}
                    onChange={(e) => updateStatus('maxHp', parseNumericInput(e.target.value))}
                    disabled={disabled}
                    className="px-2 py-1 text-sm"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5 rounded-control border border-border-subtle p-2.5">
                <span className="text-xs font-medium text-text">魔法值 MP</span>
                <div className="flex items-center gap-1.5">
                  <Input
                    aria-label="MP 当前"
                    type="number"
                    min={0}
                    max={999}
                    value={data.status.mp}
                    onChange={(e) => updateStatus('mp', parseNumericInput(e.target.value))}
                    disabled={disabled}
                    className="px-2 py-1 text-sm"
                  />
                  <span className="text-xs text-text-muted">/</span>
                  <Input
                    aria-label="MP 上限"
                    type="number"
                    min={0}
                    max={999}
                    value={data.status.maxMp}
                    onChange={(e) => updateStatus('maxMp', parseNumericInput(e.target.value))}
                    disabled={disabled}
                    className="px-2 py-1 text-sm"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5 rounded-control border border-border-subtle p-2.5">
                <span className="text-xs font-medium text-text">理智值 SAN</span>
                <div className="flex items-center gap-1.5">
                  <Input
                    aria-label="SAN 当前"
                    type="number"
                    min={0}
                    max={999}
                    value={data.status.san}
                    onChange={(e) => updateStatus('san', parseNumericInput(e.target.value))}
                    disabled={disabled}
                    className="px-2 py-1 text-sm"
                  />
                  <span className="text-xs text-text-muted">/</span>
                  <Input
                    aria-label="SAN 上限"
                    type="number"
                    min={0}
                    max={999}
                    value={data.status.maxSan}
                    onChange={(e) => updateStatus('maxSan', parseNumericInput(e.target.value))}
                    disabled={disabled}
                    className="px-2 py-1 text-sm"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 rounded-control border border-border-subtle px-3 py-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-text-muted">伤害加值 DB</span>
                <span className="font-semibold text-accent">{derived.db}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-text-muted">体格 Build</span>
                <span className="font-semibold text-text">{derived.build}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-text-muted">移动力 MOV</span>
                <span className="font-semibold text-text">{derived.mov}</span>
              </div>
            </div>
          </section>

          <section className="flex flex-col gap-2 py-4">
            <FieldLabel htmlFor="coc7-rule-select">检定房规</FieldLabel>
            <Select
              id="coc7-rule-select"
              size="sm"
              aria-label="检定房规"
              value={String(data.cocRule ?? 2)}
              onValueChange={(value) =>
                onChangeData({
                  ...data,
                  cocRule: clampCoc7Int(Number.parseInt(value, 10), 0, 5),
                })
              }
              disabled={disabled}
              options={COC7_RULE_OPTIONS.map((opt) => ({
                value: String(opt.value),
                label: opt.label,
              }))}
            />
            <p className="text-2xs text-text-muted">{selectedRule.description}</p>
          </section>

          <section className="flex flex-col gap-3 pt-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-text">技能列表</h3>
              <Badge>{skillEntries.length} / 128</Badge>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {COC7_COMMON_SKILLS.map((preset) => {
                const exists = Object.prototype.hasOwnProperty.call(data.skills, preset.name);
                return (
                  <button
                    key={preset.name}
                    type="button"
                    disabled={disabled || exists}
                    onClick={() => handleAddQuickSkill(preset.name, preset.base)}
                    className={cn(
                      'inline-flex cursor-pointer items-center gap-1 rounded-control border px-2.5 py-1 text-2xs font-medium transition-colors disabled:cursor-default',
                      exists
                        ? 'border-accent/30 bg-accent/15 text-accent'
                        : 'border-border-subtle bg-surface text-text hover:bg-surface-muted hover:text-accent',
                    )}
                  >
                    {exists ? <Check className="icon-stroke size-3" aria-hidden="true" /> : null}
                    <span>{preset.name}</span>
                    <span className="text-text-muted">{preset.base}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Input
                aria-label="新技能名称"
                value={newSkillName}
                onChange={(e) => setNewSkillName(e.target.value)}
                onKeyDown={handleSkillKeyDown}
                placeholder="技能名称，如考古学、射击"
                disabled={disabled}
                className="min-w-0 flex-1 px-3 py-1.5 text-xs"
              />
              <Input
                aria-label="新技能数值"
                type="number"
                min={0}
                max={999}
                value={newSkillValue}
                onChange={(e) => setNewSkillValue(e.target.value)}
                onKeyDown={handleSkillKeyDown}
                disabled={disabled}
                className="w-20 px-2.5 py-1.5 text-xs"
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={disabled}
                onClick={handleAddCustomSkill}
              >
                <Plus className="icon-stroke size-3.5" aria-hidden="true" />
                添加技能
              </Button>
            </div>

            {skillError ? <p className="text-xs text-danger">{skillError}</p> : null}

            {skillEntries.length === 0 ? (
              <p className="py-3 text-center text-xs text-text-muted">暂无技能</p>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {skillEntries.map(([skillName, skillVal]) => (
                  <div
                    key={skillName}
                    className="flex items-center justify-between gap-2 rounded-control border border-border-subtle px-2.5 py-1.5"
                  >
                    <span className="truncate text-xs font-medium text-text">{skillName}</span>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Input
                        aria-label={`技能 ${skillName}`}
                        type="number"
                        min={0}
                        max={999}
                        value={skillVal}
                        onChange={(e) =>
                          handleUpdateSkillValue(skillName, parseNumericInput(e.target.value))
                        }
                        disabled={disabled}
                        className="w-16 px-2 py-1 text-xs font-semibold"
                      />
                      <button
                        type="button"
                        aria-label={`删除技能 ${skillName}`}
                        disabled={disabled}
                        onClick={() => handleRemoveSkill(skillName)}
                        className="cursor-pointer p-1 text-text-muted hover:text-danger disabled:opacity-50"
                      >
                        <Trash2 className="icon-stroke size-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      ) : activeTab === 'st' ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <FieldLabel htmlFor="coc7-st-input">.st 属性字符串</FieldLabel>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => setStText(exportCoc7ToSt(data))}
            >
              导出当前卡为 .st
            </Button>
          </div>

          <Textarea
            id="coc7-st-input"
            aria-label=".st 导入文本"
            value={stText}
            onChange={(e) => setStText(e.target.value)}
            rows={6}
            disabled={disabled}
            placeholder=".st 力量60体质55体型65敏捷70外貌50智力75意志60教育80幸运50侦查65图书馆70"
            className="font-mono text-xs"
          />

          {stPreview ? (
            <div className="flex flex-col gap-2.5 rounded-control border border-border-subtle p-3.5 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-text">解析预览</span>
                {stPreview.totalMatched > 0 ? (
                  <>
                    <Badge variant="info">核心属性 {stPreview.matchedStats.length} 项</Badge>
                    <Badge>状态 {stPreview.matchedStatus.length} 项</Badge>
                    <Badge variant="success">技能 {stPreview.matchedSkills.length} 项</Badge>
                  </>
                ) : (
                  <span className="text-warning">未识别到有效属性或技能条目</span>
                )}
              </div>

              {stPreview.totalMatched > 0 && stPreviewDerived ? (
                <>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-2xs text-text-muted">
                    <span>
                      HP {stPreview.data.status.hp}/{stPreview.data.status.maxHp}
                    </span>
                    <span>
                      MP {stPreview.data.status.mp}/{stPreview.data.status.maxMp}
                    </span>
                    <span>
                      SAN {stPreview.data.status.san}/{stPreview.data.status.maxSan}
                    </span>
                    <span>DB {stPreviewDerived.db}</span>
                    <span>体格 {stPreviewDerived.build}</span>
                  </div>

                  {stPreview.matchedSkills.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {stPreview.matchedSkills.slice(0, 12).map((skill) => (
                        <span
                          key={skill}
                          className="rounded-sm bg-surface-muted px-2 py-0.5 text-2xs text-text"
                        >
                          {skill} {stPreview.data.skills[skill]}
                        </span>
                      ))}
                      {stPreview.matchedSkills.length > 12 ? (
                        <span className="text-2xs text-text-muted">
                          等共 {stPreview.matchedSkills.length} 项技能
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                </>
              ) : null}

              {stPreview.warnings.length > 0 ? (
                <div className="flex flex-col gap-0.5 text-2xs text-warning">
                  {stPreview.warnings.map((w) => (
                    <span key={w}>{w}</span>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="flex justify-end">
            <Button
              type="button"
              disabled={disabled || !stPreview || stPreview.totalMatched === 0}
              onClick={handleApplySt}
            >
              <Sparkles className="icon-stroke size-3.5" aria-hidden="true" />
              应用到车卡表单并预览
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          <Textarea
            aria-label="高级规则数据 (JSON)"
            value={jsonText}
            onChange={(e) => onChangeJsonText(e.target.value)}
            rows={14}
            disabled={disabled}
            className="font-mono text-xs"
          />
          {jsonValidation ? (
            jsonValidation.valid ? (
              <p className="text-2xs text-success">JSON 校验通过</p>
            ) : (
              <div className="flex flex-col gap-0.5 text-2xs text-danger">
                {jsonValidation.errors.map((err) => (
                  <span key={err}>{err}</span>
                ))}
              </div>
            )
          ) : null}
        </div>
      )}
    </div>
  );
}
