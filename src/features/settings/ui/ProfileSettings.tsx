import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { KeyRound, LogOut, Trash2, Upload } from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  getMeQueryKey,
  useChangePassword,
  useLogout,
  useMe,
  useUpdateMe,
  type meResponseSuccess,
} from '@/api';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { uploadMediaFile, useMediaSource } from '@/features/resources';
import { ApiError, unwrapApiResponse } from '@/lib/apiClient';
import { clearAuth } from '@/lib/authSession';

type Notice = {
  kind: 'success' | 'error';
  text: string;
};

export function ProfileSettings() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { data: user } = useMe({
    query: { select: (res) => (res as meResponseSuccess).data },
  });
  const avatarMedia = useMediaSource(user?.avatarMedia);

  const updateMeMutation = useUpdateMe();
  const changePasswordMutation = useChangePassword();

  const { mutate: logout, isPending: loggingOut } = useLogout({
    mutation: {
      onSettled: () => {
        clearAuth();
        qc.clear();
        void navigate({ to: '/login' });
      },
    },
  });

  const [nickname, setNickname] = useState('');
  const [nicknameInitialized, setNicknameInitialized] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [profileNotice, setProfileNotice] = useState<Notice | null>(null);

  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [revokeOtherSessions, setRevokeOtherSessions] = useState(false);
  const [passwordNotice, setPasswordNotice] = useState<Notice | null>(null);
  const [confirmLogoutOpen, setConfirmLogoutOpen] = useState(false);

  useEffect(() => {
    if (user && !nicknameInitialized) {
      setNickname(user.name || '');
      setNicknameInitialized(true);
    }
  }, [nicknameInitialized, user]);

  const displayName = user?.name || user?.username || '调查员';

  async function handleSaveNickname(event: FormEvent) {
    event.preventDefault();
    const trimmed = nickname.trim();
    if (!trimmed) {
      setProfileNotice({ kind: 'error', text: '昵称不能为空' });
      return;
    }
    setProfileNotice(null);
    try {
      unwrapApiResponse(await updateMeMutation.mutateAsync({ data: { name: trimmed } }));
      await qc.invalidateQueries({ queryKey: getMeQueryKey() });
      setNickname(trimmed);
      setProfileNotice({ kind: 'success', text: '昵称已更新。' });
    } catch (err) {
      setProfileNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '更新昵称失败，请稍后重试',
      });
    }
  }

  async function handleAvatarSelected(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setUploadingAvatar(true);
    setProfileNotice(null);
    try {
      const asset = await uploadMediaFile(file);
      unwrapApiResponse(
        await updateMeMutation.mutateAsync({
          data: {
            avatarMedia: { kind: 'asset', assetId: asset.assetId },
          },
        }),
      );
      await qc.invalidateQueries({ queryKey: getMeQueryKey() });
      setProfileNotice({ kind: 'success', text: '头像已更新。' });
    } catch (err) {
      setProfileNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '上传头像失败，请检查文件格式与大小',
      });
    } finally {
      setUploadingAvatar(false);
    }
  }

  async function handleClearAvatar() {
    setProfileNotice(null);
    try {
      unwrapApiResponse(
        await updateMeMutation.mutateAsync({
          data: { clearAvatarMedia: true },
        }),
      );
      await qc.invalidateQueries({ queryKey: getMeQueryKey() });
      setProfileNotice({ kind: 'success', text: '已恢复默认首字头像。' });
    } catch (err) {
      setProfileNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '清除头像失败',
      });
    }
  }

  async function handleChangePassword(event: FormEvent) {
    event.preventDefault();
    setPasswordNotice(null);
    if (!oldPassword) {
      setPasswordNotice({ kind: 'error', text: '请输入当前密码' });
      return;
    }
    if (newPassword.length < 8 || newPassword.length > 72) {
      setPasswordNotice({ kind: 'error', text: '新密码长度需在 8 到 72 个字符之间' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordNotice({ kind: 'error', text: '两次输入的新密码不一致' });
      return;
    }

    try {
      unwrapApiResponse(
        await changePasswordMutation.mutateAsync({
          data: {
            oldPassword,
            newPassword,
            revokeOtherSessions,
          },
        }),
      );
      setOldPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setRevokeOtherSessions(false);
      setPasswordNotice({ kind: 'success', text: '密码已成功修改。' });
    } catch (err) {
      setPasswordNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '修改密码失败，请核对当前密码',
      });
    }
  }

  const profileBusy = updateMeMutation.isPending || uploadingAvatar;

  return (
    <section className="flex flex-col divide-y divide-border-subtle">
      <div className="flex flex-wrap items-center gap-4 pb-6">
        <Avatar className="size-16 rounded-full">
          {avatarMedia.url ? (
            <AvatarImage
              src={avatarMedia.url}
              alt="用户头像"
              draggable={false}
              className="select-none"
            />
          ) : null}
          <AvatarFallback className="rounded-full bg-surface-muted text-lg font-semibold text-accent">
            {displayName.slice(0, 1)}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-semibold text-text">{displayName}</p>
          {user?.username ? (
            <p className="mt-1 truncate text-sm text-text-muted">@{user.username}</p>
          ) : null}
          {user?.userId ? (
            <p className="mt-1 truncate text-xs text-text-muted">ID: {user.userId}</p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            aria-label="选择头像图片"
            onChange={(e) => void handleAvatarSelected(e)}
          />
          <Button
            variant="secondary"
            size="sm"
            disabled={profileBusy}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="icon-stroke size-4" aria-hidden="true" />
            {uploadingAvatar ? '上传中…' : '上传头像'}
          </Button>
          {user?.avatarMedia ? (
            <Button
              variant="ghost"
              size="sm"
              disabled={profileBusy}
              onClick={() => void handleClearAvatar()}
            >
              <Trash2 className="icon-stroke size-4" aria-hidden="true" />
              移除头像
            </Button>
          ) : null}
        </div>
      </div>

      <form onSubmit={(e) => void handleSaveNickname(e)} className="grid gap-4 py-6">
        <h3 className="text-base font-semibold text-text">基本资料</h3>
        <Field className="sm:max-w-md">
          <FieldLabel htmlFor="profile-nickname">昵称</FieldLabel>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              id="profile-nickname"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              maxLength={80}
              placeholder="输入显示昵称"
              disabled={profileBusy}
              className="min-w-0 flex-1"
            />
            <Button type="submit" disabled={profileBusy || !nickname.trim()}>
              {updateMeMutation.isPending ? '保存中…' : '保存昵称'}
            </Button>
          </div>
        </Field>
        <p
          role={profileNotice ? (profileNotice.kind === 'error' ? 'alert' : 'status') : undefined}
          className={
            profileNotice?.kind === 'error'
              ? 'min-h-5 text-xs text-danger'
              : 'min-h-5 text-xs text-success'
          }
        >
          {profileNotice?.text ?? ''}
        </p>
      </form>

      <form onSubmit={(e) => void handleChangePassword(e)} className="grid gap-4 py-6">
        <div className="flex items-center gap-2">
          <KeyRound className="icon-stroke size-4 text-accent" aria-hidden="true" />
          <h3 className="text-base font-semibold text-text">修改密码</h3>
        </div>
        <div className="grid gap-3 sm:max-w-md">
          <Field>
            <FieldLabel htmlFor="profile-old-password">当前密码</FieldLabel>
            <Input
              id="profile-old-password"
              type="password"
              autoComplete="current-password"
              value={oldPassword}
              onChange={(e) => setOldPassword(e.target.value)}
              maxLength={72}
              disabled={changePasswordMutation.isPending}
              required
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="profile-new-password">新密码</FieldLabel>
            <Input
              id="profile-new-password"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              minLength={8}
              maxLength={72}
              placeholder="至少 8 位字符"
              disabled={changePasswordMutation.isPending}
              required
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="profile-confirm-password">确认新密码</FieldLabel>
            <Input
              id="profile-confirm-password"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              minLength={8}
              maxLength={72}
              placeholder="再次输入新密码"
              disabled={changePasswordMutation.isPending}
              required
            />
          </Field>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-text-muted">
            <input
              type="checkbox"
              checked={revokeOtherSessions}
              onChange={(e) => setRevokeOtherSessions(e.target.checked)}
              disabled={changePasswordMutation.isPending}
              className="size-4 accent-accent"
            />
            修改后同时退出其他设备的登录状态
          </label>
        </div>
        <p
          role={passwordNotice ? (passwordNotice.kind === 'error' ? 'alert' : 'status') : undefined}
          className={
            passwordNotice?.kind === 'error'
              ? 'min-h-5 text-xs text-danger'
              : 'min-h-5 text-xs text-success'
          }
        >
          {passwordNotice?.text ?? ''}
        </p>
        <div>
          <Button type="submit" disabled={changePasswordMutation.isPending}>
            {changePasswordMutation.isPending ? '提交中…' : '更新密码'}
          </Button>
        </div>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-4 pt-6">
        <div>
          <h3 className="text-base font-semibold text-text">退出登录</h3>
          <p className="mt-1 text-xs text-text-muted">退出当前账号在本地浏览器的登录状态</p>
        </div>
        <Button
          variant="destructive"
          size="sm"
          onClick={() => setConfirmLogoutOpen(true)}
          disabled={loggingOut}
        >
          <LogOut className="icon-stroke size-4" aria-hidden="true" />
          登出
        </Button>
      </div>

      <ConfirmDialog
        open={confirmLogoutOpen}
        onOpenChange={setConfirmLogoutOpen}
        title="退出登录"
        description="确定退出当前账号吗？"
        consequence="退出后需要重新输入账号和密码登录。"
        confirmLabel={loggingOut ? '登出中…' : '确认登出'}
        variant="destructive"
        pending={loggingOut}
        onConfirm={() => {
          logout();
        }}
      />
    </section>
  );
}
