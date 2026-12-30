import { BookmarkPlus, FolderPlus, Image as ImageIcon, Loader2 } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import {
  createClueFolder as createClueFolderApi,
  createSavedClue as createSavedClueApi,
  getListClueFoldersQueryKey,
  useListClueFolders,
} from '@/api';
import type { ClueFolder } from '@/api/model';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Select, type SelectOption } from '@/components/ui/select';
import { useMediaSource } from '@/features/resources';
import { ApiError, unwrapApiResponse } from '@/lib/apiClient';
import { queryClient } from '@/lib/queryClient';
import { blockPlainText, extractFirstImageMedia, messageParagraphText } from '../../model/text';
import type { RoomMessage } from '../../model/types';

export interface SaveClueFromMessageDialogProps {
  spaceId: string;
  message: RoomMessage;
  mentionLabels?: ReadonlyMap<string, string>;
  onSaved: (title: string) => void;
  onClose: () => void;
}

function buildDefaultClueTitle(
  message: RoomMessage,
  mentionLabels?: ReadonlyMap<string, string>,
): string {
  const paragraph = messageParagraphText(message.blocks, mentionLabels).replace(/\s+/g, ' ').trim();
  if (paragraph) {
    return paragraph.slice(0, 24);
  }
  const sender = (message.senderSnapshot.name || '消息').trim();
  return `${sender}的线索`.slice(0, 160);
}

export function SaveClueFromMessageDialog({
  spaceId,
  message,
  mentionLabels,
  onSaved,
  onClose,
}: SaveClueFromMessageDialogProps) {
  const firstImage = useMemo(() => extractFirstImageMedia(message.blocks), [message.blocks]);
  const imagePreview = useMediaSource(firstImage);

  const [title, setTitle] = useState(() => buildDefaultClueTitle(message, mentionLabels));
  const [description, setDescription] = useState(() =>
    blockPlainText(message.blocks, mentionLabels).slice(0, 8000),
  );
  const [note, setNote] = useState('');
  const [folderId, setFolderId] = useState('');
  const [includeImage, setIncludeImage] = useState(() => Boolean(firstImage));

  const [localFolders, setLocalFolders] = useState<ClueFolder[]>([]);
  const [newFolderName, setNewFolderName] = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const foldersQuery = useListClueFolders(
    spaceId,
    { query: { enabled: Boolean(spaceId), staleTime: 10_000 } },
    queryClient,
  );

  const folders = useMemo(() => {
    const fetched = foldersQuery.data?.status === 200 ? (foldersQuery.data.data ?? []) : [];
    const seen = new Set(fetched.map((f) => f.folderId));
    const extras = localFolders.filter((f) => !seen.has(f.folderId));
    return [...fetched, ...extras];
  }, [foldersQuery.data, localFolders]);

  const folderOptions = useMemo<SelectOption[]>(
    () => [
      { value: '', label: '自动归入默认线索夹' },
      ...folders.map((folder) => ({
        value: folder.folderId,
        label: `${folder.name}（${folder.clues?.length ?? 0}）`,
      })),
    ],
    [folders],
  );

  async function handleCreateFolder() {
    const trimmed = newFolderName.trim();
    if (!trimmed || creatingFolder || submitting) return;
    setError(null);
    setCreatingFolder(true);
    try {
      const created = unwrapApiResponse(await createClueFolderApi(spaceId, { name: trimmed }));
      setLocalFolders((prev) => [...prev, created]);
      setFolderId(created.folderId);
      setNewFolderName('');
      void queryClient.invalidateQueries({ queryKey: getListClueFoldersQueryKey(spaceId) });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '新建线索夹失败，请稍后重试');
    } finally {
      setCreatingFolder(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('请填写线索标题');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const trimmedDescription = description.trim();
      const trimmedNote = note.trim();
      unwrapApiResponse(
        await createSavedClueApi(spaceId, {
          ...(folderId ? { folderId } : {}),
          title: trimmedTitle,
          ...(trimmedDescription ? { description: trimmedDescription } : {}),
          ...(trimmedNote ? { note: trimmedNote } : {}),
          ...(includeImage && firstImage ? { imageMedia: firstImage } : {}),
          sourceMessageId: message.messageId,
        }),
      );
      void queryClient.invalidateQueries({ queryKey: getListClueFoldersQueryKey(spaceId) });
      onSaved(trimmedTitle);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '收藏线索失败，请稍后重试');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      title="收藏为线索"
      label="收藏为线索"
      onClose={onClose}
      closeDisabled={submitting}
      className="max-w-lg"
      footer={
        <div className="flex items-center justify-end gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={submitting}
            onClick={onClose}
          >
            取消
          </Button>
          <Button
            type="submit"
            form="save-clue-form"
            variant="primary"
            size="sm"
            disabled={submitting || !title.trim()}
          >
            {submitting ? (
              <>
                <Loader2 className="icon-stroke size-3.5 animate-spin" />
                正在收藏…
              </>
            ) : (
              <>
                <BookmarkPlus className="icon-stroke size-3.5" />
                收藏线索
              </>
            )}
          </Button>
        </div>
      }
    >
      <form
        id="save-clue-form"
        onSubmit={(event) => void handleSubmit(event)}
        className="flex flex-col gap-4"
      >
        <div className="flex flex-col gap-1.5">
          <label htmlFor="save-clue-title" className="text-xs font-medium text-text-muted">
            线索标题
          </label>
          <input
            id="save-clue-title"
            type="text"
            required
            maxLength={160}
            disabled={submitting}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="为这条线索起一个易识别的标题"
            className="rounded-control border border-border bg-app-bg px-3 py-2 text-sm text-text outline-none focus:border-accent disabled:opacity-50"
          />
        </div>

        <div className="flex flex-col gap-2">
          <label
            id="save-clue-folder-label"
            htmlFor="save-clue-folder"
            className="text-xs font-medium text-text-muted"
          >
            归属线索夹
          </label>
          <Select
            id="save-clue-folder"
            aria-labelledby="save-clue-folder-label"
            disabled={submitting || creatingFolder}
            value={folderId}
            onValueChange={setFolderId}
            options={folderOptions}
            className="bg-app-bg"
          />

          <div className="flex items-center gap-2">
            <input
              type="text"
              aria-label="新建线索夹名称"
              maxLength={80}
              disabled={submitting || creatingFolder}
              value={newFolderName}
              onChange={(event) => setNewFolderName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void handleCreateFolder();
                }
              }}
              placeholder="输入新线索夹名快速新建…"
              className="min-w-0 flex-1 rounded-control border border-border-subtle bg-surface-muted/45 px-3 py-1.5 text-xs text-text outline-none placeholder:text-text-muted focus:border-accent disabled:opacity-50"
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={!newFolderName.trim() || creatingFolder || submitting}
              onClick={() => void handleCreateFolder()}
            >
              {creatingFolder ? (
                <Loader2 className="icon-stroke size-3.5 animate-spin" />
              ) : (
                <FolderPlus className="icon-stroke size-3.5" />
              )}
              新建夹
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="save-clue-description" className="text-xs font-medium text-text-muted">
            线索内容
          </label>
          <textarea
            id="save-clue-description"
            rows={4}
            maxLength={8000}
            disabled={submitting}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="线索原文描述…"
            className="scroll-thin resize-y rounded-card border border-border bg-app-bg px-3 py-2 text-sm/relaxed text-text outline-none focus:border-accent disabled:opacity-50"
          />
        </div>

        {firstImage ? (
          <div className="flex items-center justify-between gap-3 rounded-card border border-border-subtle bg-surface-muted/40 p-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              {imagePreview.url ? (
                <img
                  src={imagePreview.url}
                  alt=""
                  draggable={false}
                  onDragStart={(event) => event.preventDefault()}
                  className="size-11 shrink-0 select-none rounded-thumb border border-border-subtle object-cover"
                />
              ) : (
                <div className="flex size-11 shrink-0 items-center justify-center rounded-thumb bg-surface-muted text-text-muted">
                  <ImageIcon className="icon-stroke size-4" />
                </div>
              )}
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-text">已提取消息附图</p>
                <p className="text-2xs text-text-muted">将随本条线索一并保存至个人线索板</p>
              </div>
            </div>
            <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-xs text-text">
              <input
                type="checkbox"
                checked={includeImage}
                disabled={submitting}
                onChange={(event) => setIncludeImage(event.target.checked)}
              />
              <span>附带图片</span>
            </label>
          </div>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <label htmlFor="save-clue-note" className="text-xs font-medium text-text-muted">
            个人推理笔记
          </label>
          <textarea
            id="save-clue-note"
            rows={3}
            maxLength={4000}
            disabled={submitting}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="记录你的推理假设、疑点或关联人物…"
            className="scroll-thin resize-y rounded-card border border-border bg-app-bg px-3 py-2 text-sm/relaxed text-text outline-none focus:border-accent disabled:opacity-50"
          />
        </div>

        <p role={error ? 'alert' : undefined} className="min-h-5 text-xs text-danger">
          {error ?? ''}
        </p>
      </form>
    </Dialog>
  );
}
