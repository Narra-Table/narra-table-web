/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { forwardRef, useImperativeHandle } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Character } from '@/api/model';
import type {
  NarratableDoormakerHostHandle,
  NarratableDoormakerHostProps,
} from '@/components/doormaker';
import { CharacterEditorDialog } from './CharacterEditorDialog';

const apiMocks = vi.hoisted(() => ({
  useCapabilities: vi.fn(),
  createCharacter: vi.fn(),
  updateCharacter: vi.fn(),
  characters: vi.fn(),
  pluginWindowAsset: vi.fn(),
}));

const hostMock = vi.hoisted(() => ({
  latestProps: null as NarratableDoormakerHostProps | null,
  push: vi.fn(),
}));

vi.mock('@/features/resources', () => ({
  uploadMediaFile: vi.fn(),
  useMediaSource: () => ({ url: undefined, loading: false, failed: false }),
}));

vi.mock('@/api', () => ({
  ...apiMocks,
  getCharactersQueryKey: () => ['/api/v2/characters'],
}));

vi.mock('@/components/doormaker', () => ({
  NarratableDoormakerHost: forwardRef<NarratableDoormakerHostHandle, NarratableDoormakerHostProps>(
    function MockNarratableDoormakerHost(props, ref) {
      hostMock.latestProps = props;
      useImperativeHandle(
        ref,
        () => ({
          push: hostMock.push,
        }),
        [],
      );
      return <div data-testid="mock-doormaker-host">plugin-editor</div>;
    },
  ),
}));

const sampleCharacter: Character = {
  characterId: 'char-rule-1',
  kind: 'character',
  ruleId: 'rule.alpha',
  schemaVersion: '1',
  revision: '5',
  presentation: {
    name: '测试角色',
    avatar: '',
  },
  data: {
    level: 4,
    notes: 'initial-notes',
  },
};

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('CharacterEditorDialog dynamic doormaker plugin editor', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiMocks.pluginWindowAsset.mockReset();
    apiMocks.createCharacter.mockReset();
    apiMocks.updateCharacter.mockReset();
    hostMock.latestProps = null;
    apiMocks.useCapabilities.mockReturnValue({
      data: {
        status: 200,
        data: {
          plugins: [
            { pluginId: 'builtin.chat', implementationVersion: '1.0.0' },
            {
              pluginId: 'rule.alpha',
              implementationVersion: '1.0.0',
              contentDigest: 'sha256:alpha',
              windows: [
                {
                  windowId: 'char-edit',
                  slot: 'characterEditor',
                  mode: 'doormaker',
                  entry: 'window/character-editor.js',
                },
              ],
            },
            {
              pluginId: 'rule.beta',
              implementationVersion: '2.0.0',
              contentDigest: 'sha256:beta',
              windows: [
                {
                  windowId: 'beta-edit',
                  slot: 'characterEditor',
                  mode: 'doormaker',
                  entry: 'nested/dir/beta-editor.js',
                },
              ],
            },
          ],
        },
      },
    });
    apiMocks.createCharacter.mockResolvedValue({
      status: 200,
      data: sampleCharacter,
      headers: new Headers(),
    });
    apiMocks.updateCharacter.mockResolvedValue({
      status: 200,
      data: sampleCharacter,
      headers: new Headers(),
    });
  });

  afterEach(cleanup);

  it('blocks submit while loading script, falls back to initial.data when no RPC change received, and syncs setDisabled on save', async () => {
    const scriptDeferred = createDeferred<{ status: 200; data: string; headers: Headers }>();
    const updateDeferred = createDeferred<{ status: 200; data: Character; headers: Headers }>();
    apiMocks.pluginWindowAsset.mockReturnValueOnce(scriptDeferred.promise);
    apiMocks.updateCharacter.mockReturnValueOnce(updateDeferred.promise);

    const onClose = vi.fn();
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <CharacterEditorDialog initial={sampleCharacter} onClose={onClose} />
      </QueryClientProvider>,
    );

    // Submitting while loading should be blocked with clear notice
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }));
    expect((await screen.findByRole('alert')).textContent).toContain(
      '正在加载规则角色卡编辑器，请稍候',
    );
    expect(apiMocks.updateCharacter).not.toHaveBeenCalled();

    // Resolve script fetch
    scriptDeferred.resolve({
      status: 200,
      data: '/* alpha worker */',
      headers: new Headers(),
    });
    expect(await screen.findByTestId('mock-doormaker-host')).toBeDefined();
    expect(hostMock.latestProps?.initialProps).toEqual({
      initialData: sampleCharacter.data,
      disabled: false,
    });

    // Save without any characterEditor.change should fall back to initial.data
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }));

    await waitFor(() => {
      expect(hostMock.push).toHaveBeenCalledWith('setDisabled', { disabled: true });
      expect(apiMocks.updateCharacter).toHaveBeenCalledWith('char-rule-1', {
        expectedRevision: '5',
        presentation: { name: '测试角色', avatar: '' },
        data: sampleCharacter.data,
      });
    });

    updateDeferred.resolve({
      status: 200,
      data: sampleCharacter,
      headers: new Headers(),
    });

    await waitFor(() => {
      expect(onClose).toHaveBeenCalledOnce();
    });
  });

  it('offers retry and fallback to advanced JSON editor when script load fails', async () => {
    apiMocks.pluginWindowAsset
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce({
        status: 200,
        data: '/* recovered worker */',
        headers: new Headers(),
      });

    const onClose = vi.fn();
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <CharacterEditorDialog onClose={onClose} />
      </QueryClientProvider>,
    );

    expect(await screen.findByText('network down')).toBeDefined();

    // Retry first to verify recovery works
    fireEvent.click(screen.getByRole('button', { name: '重试加载' }));
    expect(await screen.findByTestId('mock-doormaker-host')).toBeDefined();
    expect(hostMock.latestProps?.scriptCode).toBe('/* recovered worker */');
  });

  it('switches to advanced JSON editor from load error and submits edited JSON', async () => {
    apiMocks.pluginWindowAsset.mockRejectedValueOnce(new Error('asset 500'));

    const onClose = vi.fn();
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <CharacterEditorDialog onClose={onClose} />
      </QueryClientProvider>,
    );

    expect(await screen.findByText('asset 500')).toBeDefined();

    // Switch to advanced JSON fallback
    fireEvent.click(screen.getByRole('button', { name: '切换为高级 JSON 编辑' }));
    const jsonArea = screen.getByLabelText('高级规则数据');
    fireEvent.change(jsonArea, { target: { value: '{"hp": 15}' } });
    fireEvent.change(screen.getByLabelText('角色名称'), { target: { value: '回退角色' } });
    fireEvent.click(screen.getByRole('button', { name: '创建角色卡' }));

    await waitFor(() => {
      expect(apiMocks.createCharacter).toHaveBeenCalledWith({
        kind: 'character',
        ruleId: 'rule.alpha',
        presentation: { name: '回退角色', avatar: '' },
        data: { hp: 15 },
      });
    });
  });

  it('retries script load cleanly and cancels stale requests when switching rule plugins', async () => {
    const alphaDeferred = createDeferred<{ status: 200; data: string; headers: Headers }>();
    const betaDeferred = createDeferred<{ status: 200; data: string; headers: Headers }>();
    apiMocks.pluginWindowAsset
      .mockReturnValueOnce(alphaDeferred.promise)
      .mockReturnValueOnce(betaDeferred.promise);

    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <CharacterEditorDialog onClose={vi.fn()} />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(apiMocks.pluginWindowAsset).toHaveBeenCalledWith(
        'rule.alpha',
        'char-edit',
        'character-editor.js',
        { digest: 'sha256:alpha' },
      );
    });

    // Switch rule plugin before alpha finishes loading
    fireEvent.click(screen.getByRole('combobox', { name: '所属规则系统' }));
    fireEvent.click(screen.getByRole('option', { name: /rule\.beta/ }));

    await waitFor(() => {
      expect(apiMocks.pluginWindowAsset).toHaveBeenCalledWith(
        'rule.beta',
        'beta-edit',
        'beta-editor.js',
        { digest: 'sha256:beta' },
      );
    });

    // Late alpha resolution must be ignored
    alphaDeferred.resolve({
      status: 200,
      data: '/* stale alpha script */',
      headers: new Headers(),
    });
    await Promise.resolve();
    expect(screen.queryByTestId('mock-doormaker-host')).toBeNull();

    // Beta resolves and mounts with beta script
    betaDeferred.resolve({
      status: 200,
      data: '/* fresh beta script */',
      headers: new Headers(),
    });
    expect(await screen.findByTestId('mock-doormaker-host')).toBeDefined();
    expect(hostMock.latestProps?.scriptCode).toBe('/* fresh beta script */');
  });
});
