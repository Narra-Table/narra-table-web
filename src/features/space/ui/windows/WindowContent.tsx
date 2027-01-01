import type { Room, Space } from '@/api/model';
import type { WindowKind } from '../../model/window';
import { CharactersWindow } from './CharactersWindow';
import { ChatWindow, type ChatJumpRequest } from './ChatWindow';
import { CluesWindow } from './CluesWindow';
import { GridMapWindow } from './GridMapWindow';
import { InitiativeWindow } from './InitiativeWindow';
import { MembersWindow } from './MembersWindow';
import { PluginWindow, type PluginFocusCharacterRequest } from './PluginWindow';

export function WindowContent({
  windowId,
  kind,
  spaceId,
  space,
  currentUserId,
  rooms,
  activeRoomId,
  query = '',
  focusCharacter,
  jumpRequest,
  onSelectRoom,
  onJoinRoom,
  onLeaveRoom,
  onRoomsChanged,
  onOpenRuleWindow,
  onOpenMaskManager,
  onCloseWindow,
}: {
  windowId?: string;
  kind: WindowKind;
  spaceId: string;
  space?: Space;
  currentUserId?: string;
  rooms: Room[];
  activeRoomId?: string;
  query?: string;
  focusCharacter?: PluginFocusCharacterRequest;
  jumpRequest?: ChatJumpRequest;
  onSelectRoom: (roomId: string) => void;
  onJoinRoom: (roomId: string) => Promise<void>;
  onLeaveRoom: (roomId: string) => Promise<void>;
  onRoomsChanged: () => Promise<void>;
  onOpenRuleWindow: (roomCharacterId?: string) => void;
  onOpenMaskManager?: () => void;
  onCloseWindow?: () => void;
}) {
  const activeRoom = rooms.find((r) => r.roomId === activeRoomId);
  const frozen = Boolean(space?.frozen);
  const spaceArchived = Boolean(space?.archived);
  const isObserver = space?.myRole === 'observer';
  const isOwner =
    space?.myRole === 'owner' || Boolean(currentUserId && space?.ownerId === currentUserId);

  switch (kind) {
    case 'chat':
      return (
        <ChatWindow
          windowId={windowId}
          room={activeRoom}
          spaceId={spaceId}
          spaceUnveiledAt={space?.unveiledAt}
          frozen={frozen}
          isObserver={isObserver}
          spaceArchived={spaceArchived}
          query={query}
          jumpRequest={jumpRequest}
          onJoinRoom={onJoinRoom}
          onOpenMaskManager={onOpenMaskManager}
        />
      );
    case 'clues':
      return (
        <CluesWindow spaceId={spaceId} space={space} rooms={rooms} activeRoomId={activeRoomId} />
      );
    case 'initiative':
      return (
        <InitiativeWindow
          room={activeRoom}
          readOnly={spaceArchived || isObserver}
          onJoinRoom={onJoinRoom}
        />
      );
    case 'map':
      return (
        <GridMapWindow
          room={activeRoom}
          readOnly={spaceArchived || isObserver}
          isOwner={isOwner}
          onJoinRoom={onJoinRoom}
        />
      );
    case 'characters':
      return (
        <CharactersWindow
          room={activeRoom}
          spaceId={spaceId}
          spaceOwnerId={space?.ownerId}
          spacePluginId={space?.pluginId}
          spaceBotMaskId={space?.botMaskId}
          spaceAllowCustomBotMask={space?.allowCustomBotMask}
          frozen={frozen}
          readOnly={spaceArchived || isObserver}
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
          firstRoomId={space?.firstRoomId}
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
          frozen={frozen || spaceArchived}
          focusCharacter={focusCharacter}
          onCloseWindow={onCloseWindow}
          onJoinRoom={onJoinRoom}
        />
      );
  }
}
