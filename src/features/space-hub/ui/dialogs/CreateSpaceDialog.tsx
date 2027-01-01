import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useRef, useState, type FormEvent } from 'react';
import { createSpace, getSpacesQueryKey, useCapabilities } from '@/api';
import { Button } from '@/components/ui/button';
import { FieldLabel } from '@/components/ui/field';
import { Select } from '@/components/ui/select';
import { ApiError, unwrapApiResponse } from '@/lib/apiClient';
import { DialogShell, SpaceNameField } from './shared';

const FORM_ID = 'create-space-form';

function formatPluginOptionLabel(plugin: {
  pluginId: string;
  implementationVersion?: string;
  name?: string;
  title?: string;
}): string {
  const displayName = plugin.title?.trim() || plugin.name?.trim() || plugin.pluginId;
  return plugin.implementationVersion
    ? `${displayName} (v${plugin.implementationVersion})`
    : displayName;
}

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
  const effectivePlugin = selectedPlugin || rulePlugins[0]?.pluginId || '';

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
    <DialogShell
      label="创建空间"
      title="创建跑团空间"
      pending={pending}
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={pending}>
            取消
          </Button>
          <Button type="submit" form={FORM_ID} disabled={pending}>
            {pending ? '创建中…' : '创建并进入'}
          </Button>
        </div>
      }
    >
      <form id={FORM_ID} onSubmit={handleSubmit} className="flex flex-col gap-4">
        <SpaceNameField name={name} onName={setName} disabled={pending} autoFocus />

        {rulePlugins.length > 0 ? (
          <div>
            <FieldLabel htmlFor="space-rule-select">主规则系统</FieldLabel>
            <Select
              id="space-rule-select"
              aria-label="主规则系统"
              value={effectivePlugin}
              onValueChange={setSelectedPlugin}
              disabled={pending}
              options={rulePlugins.map((plugin) => ({
                value: plugin.pluginId,
                label: formatPluginOptionLabel(plugin),
              }))}
            />
          </div>
        ) : null}

        <p role={error ? 'alert' : undefined} className="min-h-5 text-xs text-danger">
          {error}
        </p>
      </form>
    </DialogShell>
  );
}
