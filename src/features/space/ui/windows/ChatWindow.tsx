import type { Room } from '@/api/model';
import { RoomChat } from '@/features/room-chat';

export interface ChatJumpRequest {
  roomId: string;
  messageId: string;
  requestId: number;
}

export function ChatWindow({
  windowId,
  room,
  spaceId,
  spaceUnveiledAt,
  frozen = false,
  isObserver = false,
  spaceArchived = false,
  query = '',
  jumpRequest,
  onJoinRoom,
  onOpenMaskManager,
}: {
  windowId?: string;
  room?: Room;
  spaceId?: string;
  spaceUnveiledAt?: string;
  frozen?: boolean;
  isObserver?: boolean;
  spaceArchived?: boolean;
  query?: string;
  jumpRequest?: ChatJumpRequest;
  onJoinRoom: (roomId: string) => Promise<void>;
  onOpenMaskManager?: () => void;
}) {
  if (!room) {
    return (
      <div className="grid min-h-0 flex-1 place-items-center bg-surface p-6 text-sm text-text-muted">
        暂无可用房间，请在「房间与成员」窗口中创建或选择房间。
      </div>
    );
  }

  return (
    <RoomChat
      windowId={windowId}
      roomId={room.roomId}
      spaceId={spaceId ?? room.spaceId}
      spaceUnveiledAt={spaceUnveiledAt}
      roomName={room.name}
      joined={room.joined}
      unreadCount={room.unreadCount}
      frozen={frozen}
      isObserver={isObserver}
      spaceArchived={spaceArchived}
      query={query}
      jumpRequest={jumpRequest}
      onJoinRoom={() => onJoinRoom(room.roomId)}
      onOpenMaskManager={onOpenMaskManager}
    />
  );
}
