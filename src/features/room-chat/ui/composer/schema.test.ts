/** @vitest-environment jsdom */
import { Editor } from '@tiptap/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createComposerExtensions } from './schema';

const editors: Editor[] = [];

function createEditor(onSubmit: () => boolean, text = '草稿') {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: createComposerExtensions(onSubmit),
    content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] },
  });
  editors.push(editor);
  return editor;
}

function enter(editor: Editor, shiftKey = false) {
  editor.view.dom.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', shiftKey, bubbles: true, cancelable: true }),
  );
}

afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
  vi.restoreAllMocks();
});

describe('composer keyboard behavior', () => {
  it('submits only the editor receiving Enter and survives another editor closing', () => {
    const firstSubmit = vi.fn(() => true);
    const secondSubmit = vi.fn(() => true);
    const first = createEditor(firstSubmit);
    const second = createEditor(secondSubmit);

    enter(first);
    expect(firstSubmit).toHaveBeenCalledOnce();
    expect(secondSubmit).not.toHaveBeenCalled();

    enter(second);
    expect(secondSubmit).toHaveBeenCalledOnce();
    expect(firstSubmit).toHaveBeenCalledOnce();

    second.destroy();
    enter(first);
    expect(firstSubmit).toHaveBeenCalledTimes(2);
    expect(secondSubmit).toHaveBeenCalledOnce();
  });

  it('keeps Shift+Enter as a line break without submitting', () => {
    const submit = vi.fn(() => true);
    const editor = createEditor(submit);
    editor.commands.setTextSelection('草稿'.length + 1);

    enter(editor, true);

    expect(submit).not.toHaveBeenCalled();
    expect(editor.getJSON().content?.[0]?.content).toContainEqual({ type: 'hardBreak' });
  });

  it('does not submit while an input method is composing', () => {
    const submit = vi.fn(() => true);
    const editor = createEditor(submit);
    vi.spyOn(editor.view, 'composing', 'get').mockReturnValue(true);

    enter(editor);

    expect(submit).not.toHaveBeenCalled();
  });

  it('renders distinct MentionNode styles and data-mention-kind for roleMask vs selfMask', () => {
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: createComposerExtensions(() => false),
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'mention',
                attrs: { targetId: 'mask-role', label: '侦探周', targetKind: 'roleMask' },
              },
              { type: 'text', text: ' ' },
              {
                type: 'mention',
                attrs: { targetId: 'mask-self', label: '苏晚', targetKind: 'selfMask' },
              },
            ],
          },
        ],
      },
    });
    editors.push(editor);

    const roleEl = editor.view.dom.querySelector('[data-mention-id="mask-role"]');
    const selfEl = editor.view.dom.querySelector('[data-mention-id="mask-self"]');

    expect(roleEl?.getAttribute('data-mention-kind')).toBe('roleMask');
    expect(roleEl?.className).toContain('text-accent');
    expect(roleEl?.className).toContain('rounded-sm');
    expect(roleEl?.textContent).toBe('@侦探周');

    expect(selfEl?.getAttribute('data-mention-kind')).toBe('selfMask');
    expect(selfEl?.className).toContain('text-info');
    expect(selfEl?.className).toContain('rounded-sm');
    expect(selfEl?.className).not.toContain('rounded-full');
    expect(selfEl?.textContent).toBe('@苏晚');
  });
});
