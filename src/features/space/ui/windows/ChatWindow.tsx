import type { Room } from '@/api/model';
import { RoomChat } from '@/features/room-chat';

export function ChatWindow({
  room,
  frozen = false,
  query = '',
  onJoinRoom,
}: {
  room?: Room;
  frozen?: boolean;
  query?: string;
  onJoinRoom: (roomId: string) => Promise<void>;
}) {
  if (!room) {
    return (
      <div className="grid min-h-0 flex-1 place-items-center bg-app-bg p-6 text-sm text-text-muted">
        暂无可用房间，请在「房间与成员」窗口中创建或选择房间。
      </div>
    );
  }

  return (
    <RoomChat
      roomId={room.roomId}
      joined={room.joined}
      frozen={frozen}
      query={query}
      onJoinRoom={() => onJoinRoom(room.roomId)}
    />
  );
}
