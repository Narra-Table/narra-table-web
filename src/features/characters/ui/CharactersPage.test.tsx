/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Character } from '@/api/model';
import { CharactersPage } from './CharactersPage';

const apiMocks = vi.hoisted(() => ({
  useCharacters: vi.fn(),
  useCapabilities: vi.fn(),
  createCharacter: vi.fn(),
  updateCharacter: vi.fn(),
  deleteCharacter: vi.fn(),
  characters: vi.fn(),
}));

vi.mock('@/api', () => ({
  ...apiMocks,
  getCharactersQueryKey: () => ['/api/v2/characters'],
}));

const customRuleCharacter: Character = {
  characterId: 'char-blades-1',
  ruleId: 'blades.v1',
  schemaVersion: '1',
  revision: '4',
  presentation: {
    name: '鸦羽',
    avatar: 'https://example.com/crow.png',
  },
  data: {
    playbook: 'Lurk',
    stress: [1, 0, 1, 0],
    customClock: { progress: 3, segments: 6 },
  },
};

describe('Rule-agnostic CharactersPage & CharacterEditorDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiMocks.useCapabilities.mockReturnValue({
      data: {
        status: 200,
        data: {
          plugins: [
            { pluginId: 'builtin.chat', implementationVersion: '1.0.0' },
            { pluginId: 'dnd5e', implementationVersion: '0.2.0' },
            { pluginId: 'blades.v1', implementationVersion: '1.1.0' },
          ],
        },
      },
    });
    apiMocks.useCharacters.mockReturnValue({
      data: [customRuleCharacter],
      isLoading: false,
    });
    apiMocks.createCharacter.mockResolvedValue({
      status: 200,
      data: customRuleCharacter,
      headers: new Headers(),
    });
    apiMocks.updateCharacter.mockResolvedValue({
      status: 200,
      data: customRuleCharacter,
      headers: new Headers(),
    });
    apiMocks.deleteCharacter.mockResolvedValue({
      status: 200,
      data: { ok: true },
      headers: new Headers(),
    });
  });

  afterEach(cleanup);

  it('creates a character with selected ruleId, default {} data, and validates optional JSON object', async () => {
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <CharactersPage />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: '新建角色' }));

    const ruleSelect = screen.getByLabelText('所属规则系统') as HTMLSelectElement;
    expect(ruleSelect.value).toBe('dnd5e');

    fireEvent.change(screen.getByLabelText('角色名称'), { target: { value: '艾拉' } });
    fireEvent.change(screen.getByLabelText('头像外链（可选）'), {
      target: { value: 'https://example.com/ella.png' },
    });

    // Expand advanced JSON and test validation against non-object JSON
    fireEvent.click(screen.getByRole('button', { name: '高级规则数据 (JSON)' }));
    const jsonField = screen.getByLabelText('高级规则数据 (JSON)');
    fireEvent.change(jsonField, { target: { value: '[1, 2, 3]' } });
    fireEvent.click(screen.getByRole('button', { name: '创建角色' }));

    expect((await screen.findByRole('alert')).textContent).toContain('必须是 JSON 对象');
    expect(apiMocks.createCharacter).not.toHaveBeenCalled();

    // Fix JSON to valid object and submit
    fireEvent.change(jsonField, { target: { value: '{"level": 3}' } });
    fireEvent.click(screen.getByRole('button', { name: '创建角色' }));

    await waitFor(() => {
      expect(apiMocks.createCharacter).toHaveBeenCalledWith({
        ruleId: 'dnd5e',
        presentation: {
          name: '艾拉',
          avatar: 'https://example.com/ella.png',
        },
        data: { level: 3 },
      });
    });
  });

  it('preserves non-CoC7 initial.data verbatim when editing name/avatar without touching JSON', async () => {
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <CharactersPage />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: '编辑' }));

    // Rule selector must not be editable in edit mode
    expect(screen.queryByLabelText('所属规则系统')).toBeNull();
    expect(screen.getAllByText('blades.v1').length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText('角色名称'), { target: { value: '鸦羽·改' } });
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }));

    await waitFor(() => {
      expect(apiMocks.updateCharacter).toHaveBeenCalledWith('char-blades-1', {
        expectedRevision: '4',
        presentation: {
          name: '鸦羽·改',
          avatar: 'https://example.com/crow.png',
        },
        data: customRuleCharacter.data,
      });
    });
  });

  it('duplicates ruleId, presentation, and data verbatim', async () => {
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <CharactersPage />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: '复制' }));

    await waitFor(() => {
      expect(apiMocks.createCharacter).toHaveBeenCalledWith({
        ruleId: 'blades.v1',
        presentation: customRuleCharacter.presentation,
        data: customRuleCharacter.data,
      });
    });
  });
});
