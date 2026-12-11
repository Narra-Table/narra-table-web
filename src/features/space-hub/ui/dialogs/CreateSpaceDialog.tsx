import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useRef, useState, type FormEvent } from 'react';
import { createSpace, getSpacesQueryKey, useCapabilities } from '@/api';
import { Button } from '@/components/ui/button';
import { FieldLabel } from '@/components/ui/field';
import { ApiError, unwrapApiResponse } from '@/lib/apiClient';
import { DialogShell, SpaceNameField } from './shared';

const RULE_LABELS: Record<string, string> = {
  coc7: '克苏鲁的呼唤 第7版 (CoC 7th)',
  'mvp.test': 'MVP 基础检定测试规则',
};

export function CreateSpaceDialog({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [selectedPlugin, setSelectedPlugin] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);

  const { data: capsRes } = useCapabilities();
  const rulePlugins = (capsRes?.status === 200 ? (capsRes.data.plugins ?? []) : []).filter(
    (p) => p.pluginId !== 'builtin.chat',
  );
  const effectivePlugin =
    selectedPlugin ||
    rulePlugins.find((p) => p.pluginId === 'coc7')?.pluginId ||
    rulePlugins[0]?.pluginId ||
    '';

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError('请填写空间名称');
      return;
    }
    inFlight.current = true;
    setPending(true);
    setError('');
    try {
      const created = unwrapApiResponse(
        await createSpace({
          name: trimmed,
          ...(effectivePlugin ? { pluginId: effectivePlugin } : {}),
        }),
      );
      if (!created.spaceId) {
        throw new Error('空间创建后没有返回编号');
      }
      await queryClient.invalidateQueries({ queryKey: getSpacesQueryKey() });
      onClose();
      await navigate({ to: '/spaces/$spaceId', params: { spaceId: created.spaceId } });
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : '创建空间失败，请稍后重试');
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return (
    <DialogShell label="创建空间" pending={pending} onClose={onClose}>
      <h2 className="text-xl font-semibold text-text">创建跑团空间</h2>
      <p className="mt-1 text-sm text-text-muted">创建后将自动初始化主房间并绑定所选规则版本。</p>
      <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-4">
        <SpaceNameField name={name} onName={setName} disabled={pending} autoFocus />

        {rulePlugins.length > 0 ? (
          <div>
            <FieldLabel htmlFor="space-rule-select">主规则系统</FieldLabel>
            <select
              id="space-rule-select"
              value={effectivePlugin}
              onChange={(e) => setSelectedPlugin(e.target.value)}
              disabled={pending}
              className="w-full rounded-control border border-border bg-surface-muted px-4 py-2 text-base text-text focus:border-accent focus:outline-none"
            >
              {rulePlugins.map((plugin) => (
                <option key={plugin.pluginId} value={plugin.pluginId}>
                  {RULE_LABELS[plugin.pluginId] ?? plugin.pluginId} (v{plugin.implementationVersion}
                  )
                </option>
              ))}
            </select>
          </div>
        ) : null}

        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={pending}>
            取消
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? '创建中...' : '创建并进入'}
          </Button>
        </div>
      </form>
    </DialogShell>
  );
}
