import { createFileRoute } from '@tanstack/react-router';
import { lazy, Suspense } from 'react';

const SpacePage = lazy(() =>
  import('@/features/space').then((module) => ({
    default: module.SpacePage,
  })),
);

export interface SpaceRoomSearch {
  messageId?: string;
  jump?: number;
}

export const Route = createFileRoute('/_room/spaces/$spaceId/rooms/$roomId')({
  validateSearch: (search: Record<string, unknown>): SpaceRoomSearch => {
    const rawMessageId = typeof search.messageId === 'string' ? search.messageId.trim() : '';
    const rawJump =
      typeof search.jump === 'number'
        ? search.jump
        : typeof search.jump === 'string' && search.jump.trim()
          ? Number(search.jump)
          : undefined;
    return {
      ...(rawMessageId ? { messageId: rawMessageId } : {}),
      ...(rawJump !== undefined && Number.isFinite(rawJump) ? { jump: rawJump } : {}),
    };
  },
  component: SpaceRoomRoutePage,
});

function SpaceRoomRoutePage() {
  const { spaceId, roomId } = Route.useParams();
  const { messageId, jump } = Route.useSearch();
  return (
    <Suspense fallback={null}>
      <SpacePage
        key={spaceId}
        spaceId={spaceId}
        initialRoomId={roomId}
        initialMessageId={messageId}
        jumpNonce={jump}
      />
    </Suspense>
  );
}
