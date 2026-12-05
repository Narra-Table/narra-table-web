import type { Room, Space } from '@/api/model';
import type { WindowKind } from '../../model/window';
import { CharactersWindow } from './CharactersWindow';
import { ChatWindow } from './ChatWindow';
import { MembersWindow } from './MembersWindow';
import { PluginWindow } from './PluginWindow';

export function WindowContent({
  kind,
  spaceId,
  space,
  rooms,
  activeRoomId,
  query = '',
  onSelectRoom,
  onJoinRoom,
  onLeaveRoom,
  onRoomsChanged,
  onOpenRuleWindow,
  onCloseWindow,
}: {
  kind: WindowKind;
  spaceId: string;
  space?: Space;
  rooms: Room[];
  activeRoomId?: string;
  query?: string;
  onSelectRoom: (roomId: string) => void;
  onJoinRoom: (roomId: string) => Promise<void>;
  onLeaveRoom: (roomId: string) => Promise<void>;
  onRoomsChanged: () => Promise<void>;
  onOpenRuleWindow: () => void;
  onCloseWindow?: () => void;
}) {
  const activeRoom = rooms.find((r) => r.roomId === activeRoomId);
  const frozen = Boolean(space?.frozen);

  switch (kind) {
    case 'chat':
      return <ChatWindow room={activeRoom} frozen={frozen} query={query} onJoinRoom={onJoinRoom} />;
    case 'characters':
      return (
        <CharactersWindow
          room={activeRoom}
          spacePluginId={space?.pluginId}
          frozen={frozen}
          query={query}
          onOpenRuleWindow={onOpenRuleWindow}
          onJoinRoom={onJoinRoom}
        />
      );
    case 'members':
      return (
        <MembersWindow
          spaceId={spaceId}
          spaceOwnerId={space?.ownerId}
          rooms={rooms}
          activeRoomId={activeRoomId}
          query={query}
          onSelectRoom={onSelectRoom}
          onJoinRoom={onJoinRoom}
          onLeaveRoom={onLeaveRoom}
          onRoomsChanged={onRoomsChanged}
        />
      );
    case 'rule':
      return (
        <PluginWindow
          room={activeRoom}
          frozen={frozen}
          onCloseWindow={onCloseWindow}
          onJoinRoom={onJoinRoom}
        />
      );
  }
}
