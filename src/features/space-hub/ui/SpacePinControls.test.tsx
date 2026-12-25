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
  it('toggles a card pin without entering the space', () => {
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

    fireEvent.click(screen.getByRole('button', { name: '更多' }));
    fireEvent.click(screen.getByRole('menuitem', { name: '置顶空间' }));

    expect(onTogglePin).toHaveBeenCalledOnce();
    expect(navigate).not.toHaveBeenCalled();
    expect(screen.queryByText('编辑空间信息')).toBeNull();
    expect(screen.queryByText('归档空间')).toBeNull();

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
    fireEvent.click(screen.getByRole('button', { name: '更多' }));
    expect(screen.getByRole('menuitem', { name: '取消置顶' })).toBeDefined();
  });

  it('toggles the featured pin independently from entering the space', () => {
    const onTogglePin = vi.fn();
    const view = render(<FeaturedSpaceStage space={space} pinned onTogglePin={onTogglePin} />);

    const more = screen.getByRole('button', { name: '更多' });
    expect(more.className).toContain('cursor-pointer');
    fireEvent.click(more);
    const unpin = screen.getByRole('menuitem', { name: '取消置顶' });
    expect(unpin.className).toContain('cursor-pointer');
    fireEvent.click(unpin);
    expect(onTogglePin).toHaveBeenCalledOnce();
    expect(navigate).not.toHaveBeenCalled();

    const enter = screen.getByRole('button', { name: '进入空间' });
    expect(enter.className).toContain('cursor-pointer');
    const details = view.container.querySelector('.translate-y-5');
    expect(details?.className).toContain('mt-auto');
    expect(details?.querySelectorAll('.mt-3')).toHaveLength(2);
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
