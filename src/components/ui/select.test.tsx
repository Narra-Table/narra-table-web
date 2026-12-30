/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Dialog } from './dialog';
import { Select, type SelectOption } from './select';

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

const SAMPLE_OPTIONS: SelectOption[] = [
  { value: 'coc7', label: '克苏鲁的呼唤 7 版', description: '经典调查与理智检定' },
  { value: 'dnd5e', label: '龙与地下城 5 版', disabled: true },
  { value: 'freeform', label: '自由叙事' },
];

function ControlledSelect({
  initialValue = '',
  options = SAMPLE_OPTIONS,
  onChangeSpy,
}: {
  initialValue?: string;
  options?: readonly SelectOption[];
  onChangeSpy?: (value: string) => void;
}) {
  const [value, setValue] = useState(initialValue);
  return (
    <Select
      aria-label="规则系统"
      value={value}
      onValueChange={(next) => {
        setValue(next);
        onChangeSpy?.(next);
      }}
      options={options}
      placeholder="选择规则系统"
      emptyText="暂无规则"
    />
  );
}

describe('Select', () => {
  it('opens on click, selects an option, and closes the portal listbox', () => {
    const onChange = vi.fn();
    render(<ControlledSelect onChangeSpy={onChange} />);

    const trigger = screen.getByRole('combobox', { name: '规则系统' });
    expect(trigger.textContent).toContain('选择规则系统');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('listbox', { name: '规则系统' })).toBeDefined();
    expect(screen.getByText('经典调查与理智检定')).toBeDefined();

    fireEvent.click(screen.getByRole('option', { name: /自由叙事/ }));
    expect(onChange).toHaveBeenCalledWith('freeform');
    expect(trigger.textContent).toContain('自由叙事');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('supports keyboard navigation, skips disabled items, and confirms with Enter', () => {
    const onChange = vi.fn();
    render(<ControlledSelect initialValue="coc7" onChangeSpy={onChange} />);

    const trigger = screen.getByRole('combobox', { name: '规则系统' });
    trigger.focus();

    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    expect(screen.getByRole('listbox', { name: '规则系统' })).toBeDefined();

    // Index 0 is active; index 1 is disabled so ArrowDown skips directly to index 2.
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    fireEvent.keyDown(trigger, { key: 'Enter' });

    expect(onChange).toHaveBeenCalledWith('freeform');
    expect(trigger.textContent).toContain('自由叙事');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(trigger);

    // Reopen with Space, jump to Home (first enabled), confirm with Space.
    fireEvent.keyDown(trigger, { key: ' ' });
    fireEvent.keyDown(trigger, { key: 'Home' });
    fireEvent.keyDown(trigger, { key: ' ' });
    expect(onChange).toHaveBeenLastCalledWith('coc7');
  });

  it('closes only the dropdown on Escape without closing a parent Dialog, and restores focus to trigger', () => {
    const onDialogClose = vi.fn();
    render(
      <Dialog title="新建空间" onClose={onDialogClose}>
        <ControlledSelect initialValue="coc7" />
      </Dialog>,
    );

    const trigger = screen.getByRole('combobox', { name: '规则系统' });
    fireEvent.click(trigger);
    expect(screen.getByRole('listbox', { name: '规则系统' })).toBeDefined();

    // First Escape closes only the Select overlay.
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onDialogClose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(trigger);

    // Second Escape closes the parent Dialog.
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onDialogClose).toHaveBeenCalledOnce();
  });

  it('prevents selecting disabled options and closes on outside pointerdown', () => {
    const onChange = vi.fn();
    render(<ControlledSelect initialValue="coc7" onChangeSpy={onChange} />);

    const trigger = screen.getByRole('combobox', { name: '规则系统' });
    fireEvent.click(trigger);

    const disabledOption = screen.getByRole('option', {
      name: /龙与地下城 5 版/,
    }) as HTMLButtonElement;
    expect(disabledOption.disabled).toBe(true);
    fireEvent.click(disabledOption);
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('listbox')).toBeDefined();

    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('renders empty state text when no options are provided', () => {
    render(<ControlledSelect options={[]} />);

    const trigger = screen.getByRole('combobox', { name: '规则系统' });
    fireEvent.click(trigger);

    expect(screen.getByText('暂无规则')).toBeDefined();
    expect(screen.queryAllByRole('option')).toHaveLength(0);
  });
});
