/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SpaceListItem } from '../model/types';
import { FeaturedSpaceStage } from './FeaturedSpaceStage';
import { SpaceCard } from './SpaceCard';

const navigate = vi.hoisted(() => vi.fn());

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }));

const space: SpaceListItem = {
  allowCustomBotMask: false,
  archived: false,
  description: '一场发生在雨夜庄园的调查。',
  firstRoomId: 'room-1',
  frozen: false,
  name: '迷雾庄园',
  ownerId: 'user-1',
  pluginId: 'coc7',
  pluginVersion: '0.1.0',
  spaceId: 'space-1',
};

beforeEach(() => vi.resetAllMocks());
afterEach(cleanup);

describe('space hub pin controls', () => {
  it('toggles a card pin directly without entering the space', () => {
    const onTogglePin = vi.fn();
    const view = render(
      <SpaceCard
        space={space}
        layoutHash={0}
        cardLayout="portrait"
        fallbackLandscape={false}
        pinned={false}
        onTogglePin={onTogglePin}
      />,
    );

    const pinButton = screen.getByRole('button', { name: '置顶空间' });
    expect(pinButton.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(pinButton);

    expect(onTogglePin).toHaveBeenCalledOnce();
    expect(navigate).not.toHaveBeenCalled();

    view.rerender(
      <SpaceCard
        space={space}
        layoutHash={0}
        cardLayout="portrait"
        fallbackLandscape={false}
        pinned
        onTogglePin={onTogglePin}
      />,
    );
    const unpinButton = screen.getByRole('button', { name: '取消置顶' });
    expect(unpinButton.getAttribute('aria-pressed')).toBe('true');
  });

  it('toggles the featured pin independently and supports keyboard activation on FeaturedSpaceStage', () => {
    const onTogglePin = vi.fn();
    const view = render(<FeaturedSpaceStage space={space} pinned onTogglePin={onTogglePin} />);

    const unpin = screen.getByRole('button', { name: '取消置顶' });
    expect(unpin.className).toContain('cursor-pointer');
    fireEvent.click(unpin);
    expect(onTogglePin).toHaveBeenCalledOnce();
    expect(navigate).not.toHaveBeenCalled();

    expect(view.container.querySelector('.translate-y-5')).toBeNull();

    const stage = screen.getByRole('link', { name: '迷雾庄园' });
    expect(stage.getAttribute('tabindex')).toBe('0');
    fireEvent.keyDown(stage, { key: 'Enter' });
    expect(navigate).toHaveBeenCalledWith({
      to: '/spaces/$spaceId',
      params: { spaceId: 'space-1' },
    });

    navigate.mockClear();
    const enter = screen.getByRole('button', { name: '进入空间' });
    expect(enter.className).toContain('cursor-pointer');
    fireEvent.click(enter);
    expect(navigate).toHaveBeenCalledWith({
      to: '/spaces/$spaceId',
      params: { spaceId: 'space-1' },
    });
  });

  it('displays space description and archived badge on SpaceCard and FeaturedSpaceStage', () => {
    const archivedSpace: SpaceListItem = {
      ...space,
      archived: true,
      description: '已结团的经典调查档案',
    };
    const { rerender } = render(
      <SpaceCard
        space={archivedSpace}
        layoutHash={0}
        cardLayout="portrait"
        fallbackLandscape={false}
        pinned={false}
        onTogglePin={vi.fn()}
      />,
    );

    expect(screen.getByText('已归档')).toBeDefined();
    expect(screen.getByText('已结团的经典调查档案')).toBeDefined();

    rerender(<FeaturedSpaceStage space={archivedSpace} pinned={false} onTogglePin={vi.fn()} />);
    expect(screen.getByText('已归档')).toBeDefined();
    expect(screen.getByText('已结团的经典调查档案')).toBeDefined();
  });

  it('enters space when clicking SpaceCard or FeaturedSpaceStage title directly', () => {
    const { rerender } = render(
      <SpaceCard
        space={space}
        layoutHash={0}
        cardLayout="portrait"
        fallbackLandscape={false}
        pinned={false}
        onTogglePin={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('heading', { name: '迷雾庄园' }));
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenLastCalledWith({
      to: '/spaces/$spaceId',
      params: { spaceId: 'space-1' },
    });

    navigate.mockClear();
    rerender(<FeaturedSpaceStage space={space} pinned={false} onTogglePin={vi.fn()} />);
    fireEvent.click(screen.getByRole('heading', { name: '迷雾庄园' }));
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenLastCalledWith({
      to: '/spaces/$spaceId',
      params: { spaceId: 'space-1' },
    });
  });
});
