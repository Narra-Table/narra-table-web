import { Extension, mergeAttributes, Node } from '@tiptap/core';
import Bold from '@tiptap/extension-bold';
import Document from '@tiptap/extension-document';
import HardBreak from '@tiptap/extension-hard-break';
import Italic from '@tiptap/extension-italic';
import Paragraph from '@tiptap/extension-paragraph';
import Strike from '@tiptap/extension-strike';
import Text from '@tiptap/extension-text';
import Underline from '@tiptap/extension-underline';
import { RubyMark, TextBackground, TextColor } from './marks';

export const MentionNode = Node.create({
  name: 'mention',
  group: 'inline',
  inline: true,
  selectable: true,
  atom: true,

  addAttributes() {
    return {
      targetId: {
        default: null,
        parseHTML: (element: HTMLElement) => element.getAttribute('data-mention-id'),
        renderHTML: (attrs: { targetId?: string | null }) =>
          attrs.targetId ? { 'data-mention-id': attrs.targetId } : {},
      },
      label: {
        default: null,
        parseHTML: (element: HTMLElement) => element.getAttribute('data-mention-label'),
        renderHTML: (attrs: { label?: string | null }) =>
          attrs.label ? { 'data-mention-label': attrs.label } : {},
      },
      targetKind: {
        default: null,
        parseHTML: (element: HTMLElement) => element.getAttribute('data-mention-kind'),
        renderHTML: (attrs: { targetKind?: string | null }) =>
          attrs.targetKind ? { 'data-mention-kind': attrs.targetKind } : {},
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-mention-id]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const label = String(node.attrs.label || node.attrs.targetId || '提及');
    const kind = typeof node.attrs.targetKind === 'string' ? node.attrs.targetKind : '';
    const isOocPerson = kind === 'selfMask' || kind === 'account';
    return [
      'span',
      mergeAttributes(HTMLAttributes, {
        class: isOocPerson
          ? 'mx-0.5 inline-flex items-center rounded-full border border-info/35 bg-info/12 px-2 py-0.5 text-sm font-medium text-info'
          : 'mx-0.5 inline-flex items-center rounded-control border border-accent/30 bg-accent/12 px-1.5 py-0.5 text-sm font-medium text-accent',
      }),
      `@${label}`,
    ];
  },
});

const SubmitOnEnter = Extension.create<{ onSubmit: () => boolean }>({
  name: 'submitOnEnter',
  addOptions() {
    return { onSubmit: () => false };
  },
  addKeyboardShortcuts() {
    return {
      Enter: () => {
        if (this.editor.view.composing) return false;
        return this.options.onSubmit();
      },
    };
  },
});

const StrikeShortcut = Strike.extend({
  addKeyboardShortcuts() {
    return {
      'Mod-Shift-x': () => this.editor.commands.toggleStrike(),
      'Mod-Shift-X': () => this.editor.commands.toggleStrike(),
    };
  },
});

export function createComposerExtensions(onSubmit: () => boolean = () => false) {
  return [
    Document.extend({ content: 'paragraph' }),
    Paragraph,
    Text,
    MentionNode,
    HardBreak,
    Bold,
    Italic,
    Underline,
    StrikeShortcut,
    // TextBackground 先注册，文字颜色的 mark 会落在它内层，显式颜色才能覆盖底色给的默认可读色。
    TextBackground,
    TextColor,
    RubyMark,
    SubmitOnEnter.configure({ onSubmit }),
  ];
}
