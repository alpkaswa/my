import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  LogOut,
  Sun,
  Moon,
  Download,
  Upload,
  Trash2,
  FileText,
  User as UserIcon,
  ShieldCheck,
  Bell,
  ExternalLink,
  Mic,
  Smartphone,
  Lightbulb,
} from 'lucide-react';
import { BookOpen } from 'lucide-react';
import { deleteUser, reauthenticateWithPopup } from 'firebase/auth';
import { useApp } from '../contexts/AppContext';
import { buildDiaryMarkdown, downloadTextFile } from '../lib/diaryExport';
import { auth, googleProvider } from '../lib/firebase';
import { deleteMediaAssetFromFirestore } from '../lib/firebaseMedia';
import {
  deleteMyAccountAndData,
  exportMyAccountData,
  restoreMyDiaryEntries,
  updateMyAvatar,
  updateMyProfile,
} from '../lib/firebaseService';
import type { DiaryEntry } from '../shared/moods';
import { UserAvatar } from '../components/AuthMedia';
import { PWAInstallButton } from '../components/PWAInstallButton';

export function AccountPage({
  onOpenLegal,
}: {
  onOpenLegal?: (mode: 'privacy' | 'terms') => void;
}) {
  const {
    user,
    navigate,
    updateUserState,
    openAvatarModal,
    openIdeaModal,
    setReadingPanelOpen,
    toggleTheme,
    updateNotificationPrefs,
    bumpCommunityVersion,
    logout,
    showToast,
    confirmAction,
  } = useApp();

  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [bio, setBio] = useState(user?.bio || '');
  const [savingProfile, setSavingProfile] = useState(false);

  const [restoring, setRestoring] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');

  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (user?.id) {
      setDisplayName(user.displayName);
      setBio(user.bio || '');
    }
  }, [user?.id, user?.displayName, user?.bio]);

  if (!user) return null;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) {
      showToast('Vui lòng nhập tên hiển thị.', 'error');
      return;
    }
    setSavingProfile(true);
    try {
      const updated = await updateMyProfile(user.id, {
        displayName: displayName.trim(),
        bio: bio.trim(),
      });
      updateUserState(updated);
      showToast('Đã cập nhật hồ sơ cá nhân.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể cập nhật hồ sơ.', 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleResetAvatar = async () => {
    const oldAvatarId = user.avatarId;
    try {
      const updated = await updateMyAvatar(user.id, null);
      updateUserState(updated);
      if (oldAvatarId) {
        void deleteMediaAssetFromFirestore(oldAvatarId).catch(() => {});
      }
      showToast('Đã khôi phục ảnh đại diện mặc định.', 'info');
    } catch {
      showToast('Không thể đặt lại ảnh đại diện.', 'error');
    }
  };

  const handleDownloadExport = async (format: 'txt' | 'md' | 'json') => {
    try {
      const data = await exportMyAccountData(user);
      if (format === 'txt') {
        const lines: string[] = [
          `GÓC RIÊNG – NHẬT KÝ CÁ NHÂN (${data.user.displayName})`,
          `Xuất lúc: ${new Date(data.exportedAt).toLocaleString('vi-VN')}`,
          '====================================================',
          '',
        ];
        for (const entry of data.diaryEntries) {
          lines.push(`[${entry.entryDate}] ${entry.title || '(Không tiêu đề)'}`);
          lines.push(
            `Chế độ: ${entry.visibility} · Cảm xúc: ${entry.moods.join(', ') || 'Không có'}`
          );
          if (entry.tags.length > 0) {
            lines.push(`Thẻ: ${entry.tags.map((t) => `#${t}`).join(' ')}`);
          }
          lines.push('');
          lines.push(entry.content);
          lines.push('');
          lines.push('----------------------------------------------------');
          lines.push('');
        }
        downloadTextFile(
          'goc-rieng-nhat-ky.txt',
          lines.join('\n'),
          'text/plain;charset=utf-8'
        );
      } else if (format === 'md') {
        const md = buildDiaryMarkdown(data.user.displayName, data.diaryEntries, data.exportedAt);
        downloadTextFile('goc-rieng-nhat-ky.md', md, 'text/markdown;charset=utf-8');
      } else {
        downloadTextFile(
          'goc-rieng-sao-luu.json',
          JSON.stringify(data, null, 2),
          'application/json;charset=utf-8'
        );
      }

      showToast(
        format === 'txt'
          ? 'Đã xuất nhật ký thành tệp văn bản (.TXT).'
          : format === 'md'
            ? 'Đã xuất nhật ký thành tệp Markdown (.MD).'
            : 'Đã tải xuống bản sao lưu JSON.',
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Lỗi khi xuất tệp.', 'error');
    }
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setRestoring(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as {
        diaryEntries?: Partial<DiaryEntry>[];
        entries?: Partial<DiaryEntry>[];
      };
      const items = Array.isArray(parsed.diaryEntries)
        ? parsed.diaryEntries
        : Array.isArray(parsed.entries)
          ? parsed.entries
          : [];
      if (items.length === 0) {
        throw new Error('Tệp sao lưu không chứa bài nhật ký nào.');
      }
      const res = await restoreMyDiaryEntries(user, items);
      if (res.importedCount > 0) {
        bumpCommunityVersion();
      }
      showToast(
        `Đã khôi phục ${res.importedCount} bài nhật ký${
          res.skippedCount > 0 ? ` (bỏ qua ${res.skippedCount} bài trùng/trống)` : ''
        }.`,
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Tệp sao lưu không hợp lệ.',
        'error'
      );
    } finally {
      setRestoring(false);
      if (restoreInputRef.current) restoreInputRef.current.value = '';
    }
  };

  const handleDeleteAccount = (e: React.FormEvent) => {
    e.preventDefault();
    if (deleteConfirmText.trim().toUpperCase() !== 'XOA') {
      showToast('Vui lòng nhập chữ XOA để xác nhận xóa tài khoản.', 'error');
      return;
    }
    confirmAction({
      title: 'Xóa vĩnh viễn tài khoản và toàn bộ dữ liệu?',
      description:
        'Tất cả bài nhật ký, hình ảnh, bản ghi âm và bình luận của bạn sẽ bị xóa hoàn toàn khỏi hệ thống.',
      confirmLabel: 'Xóa tài khoản vĩnh viễn',
      dangerous: true,
      onConfirm: async () => {
        setDeletingAccount(true);
        try {
          const fbUser = auth.currentUser;
          if (!fbUser) {
            throw new Error('Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.');
          }
          await reauthenticateWithPopup(fbUser, googleProvider);
          await deleteMyAccountAndData(user);
          await deleteUser(fbUser);
          showToast('Tài khoản và toàn bộ dữ liệu đã được xóa.', 'info');
          await logout();
        } catch (err) {
          showToast(
            err instanceof Error ? err.message : 'Không thể xóa tài khoản lúc này.',
            'error'
          );
        } finally {
          setDeletingAccount(false);
        }
      },
    });
  };

  return (
    <div className="max-w-4xl mx-auto space-y-8">
      <div className="pb-6 border-b site-hairline flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif-display text-3xl sm:text-4xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
            Tài khoản &amp; không gian cá nhân
          </h1>
          <p className="mt-2 text-sm sm:text-base text-[#52605A] dark:text-[#9EB0A8]">
            Quản lý hồ sơ, giao diện và sao lưu nhật ký của bạn.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('profile', { profileUserId: user.id })}
            className="px-3.5 py-2.5 min-h-[42px] rounded-xl border site-hairline hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <UserIcon className="w-4 h-4 text-[#4C7E6D] dark:text-[#62B89A]" />
            <span>Trang cá nhân</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('voice')}
            className="px-3.5 py-2.5 min-h-[42px] rounded-xl border site-hairline hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <Mic className="w-4 h-4 text-[#4C7E6D] dark:text-[#62B89A]" />
            <span>Nhật ký giọng nói</span>
          </button>

          <button
            type="button"
            onClick={() => setReadingPanelOpen(true)}
            className="px-3.5 py-2.5 min-h-[42px] rounded-xl border site-hairline hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <span className="font-serif-display font-semibold">Aa</span>
            <span>Cỡ chữ &amp; đọc</span>
          </button>

          <button
            type="button"
            onClick={openIdeaModal}
            className="px-3.5 py-2.5 min-h-[42px] rounded-xl border site-hairline hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <Lightbulb className="w-4 h-4 text-[#4C7E6D] dark:text-[#62B89A]" />
            <span>Đóng góp ý tưởng</span>
          </button>

          {user.role === 'admin' && (
            <button
              type="button"
              onClick={() => navigate('admin')}
              className="px-3.5 py-2.5 min-h-[42px] rounded-xl site-btn-primary text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Quản trị viên</span>
            </button>
          )}

          <button
            type="button"
            onClick={logout}
            className="px-3.5 py-2.5 min-h-[42px] rounded-xl border border-[#ECCAC7] dark:border-[#543130] hover:bg-[#FDF5F4] dark:hover:bg-[#332020] text-xs font-medium text-[#B55654] dark:text-[#E58E87] inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>Đăng xuất</span>
          </button>
        </div>
      </div>

      {/* Profile & Avatar */}
      <section className="site-paper-sheet rounded-2xl border p-4 sm:p-7 lg:p-8 grid grid-cols-1 md:grid-cols-12 gap-6 sm:gap-8 items-center">
        <div className="md:col-span-4 flex flex-col items-center text-center">
          <div className="relative">
            <UserAvatar
              avatarId={user.avatarId}
              name={user.displayName}
              sizeClass="w-28 h-28"
              thumb={false}
              useProtected
            />
            <button
              type="button"
              onClick={openAvatarModal}
              aria-label="Chỉnh sửa ảnh đại diện"
              title="Đổi hoặc cắt ảnh đại diện"
              className="absolute -bottom-1 -right-1 w-9 h-9 rounded-full bg-white dark:bg-[#222B28] border site-hairline shadow-sm flex items-center justify-center text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#EBF0ED] dark:hover:bg-[#2B3632] transition-colors"
            >
              <Camera className="w-4 h-4" />
            </button>
          </div>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={openAvatarModal}
              className="px-4 py-2 min-h-[40px] rounded-xl bg-[#EBF0ED] dark:bg-[#222B28] hover:bg-[#DDE6E1] dark:hover:bg-[#2B3632] text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] inline-flex items-center gap-1.5 transition-colors"
            >
              <Camera className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />
              <span>Đổi &amp; cắt ảnh đại diện</span>
            </button>
            {user.avatarId && (
              <button
                type="button"
                onClick={handleResetAvatar}
                className="px-3 py-2 min-h-[40px] rounded-xl text-xs text-[#52605A] dark:text-[#9EB0A8] hover:underline"
              >
                Dùng mặc định
              </button>
            )}
          </div>
        </div>

        <form onSubmit={handleSaveProfile} className="md:col-span-8 space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#52605A] dark:text-[#9EB0A8] mb-1">
              Email tài khoản Google (luôn được giữ bí mật)
            </label>
            <input
              type="email"
              disabled
              value={user.email}
              className="w-full px-4 py-2.5 min-h-[44px] rounded-xl bg-[#F6F8F7] dark:bg-[#111615]/70 border site-hairline text-sm text-[#52605A] dark:text-[#9EB0A8]"
            />
          </div>

          <div>
            <label
              htmlFor="account-display-name"
              className="block text-xs font-medium text-[#52605A] dark:text-[#9EB0A8] mb-1"
            >
              Tên hiển thị
            </label>
            <input
              id="account-display-name"
              type="text"
              required
              maxLength={60}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-4 py-2.5 min-h-[44px] rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-sm text-[#18221E] dark:text-[#EEF3F0] focus:outline-none focus:border-[#4C7E6D]"
            />
          </div>

          <div>
            <label
              htmlFor="account-bio"
              className="block text-xs font-medium text-[#52605A] dark:text-[#9EB0A8] mb-1"
            >
              Giới thiệu ngắn (hiển thị trên trang cá nhân)
            </label>
            <textarea
              id="account-bio"
              rows={2}
              maxLength={300}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Vài dòng về bạn..."
              className="w-full px-4 py-2.5 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-sm text-[#18221E] dark:text-[#EEF3F0] focus:outline-none focus:border-[#4C7E6D]"
            />
          </div>

          <button
            type="submit"
            disabled={savingProfile}
            className="w-full sm:w-auto px-5 py-2.5 min-h-[44px] rounded-xl site-btn-primary text-sm font-medium transition-colors disabled:opacity-60"
          >
            {savingProfile ? 'Đang lưu...' : 'Lưu hồ sơ'}
          </button>
        </form>
      </section>

      {/* Theme & Security */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 lg:gap-8">
        {/* Appearance Light / Dark */}
        <section className="site-paper-sheet rounded-2xl border p-4 sm:p-6 lg:p-7 flex flex-col justify-between">
          <div>
            <h2 className="font-serif-display text-xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
              Giao diện sáng / tối
            </h2>
            <p className="mt-1.5 text-sm text-[#52605A] dark:text-[#9EB0A8]">
              Chọn giao diện sáng hoặc tối.
            </p>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => user.theme === 'dark' && toggleTheme()}
              className={`p-4 rounded-2xl border text-left transition-[border-color,background-color,opacity,box-shadow] duration-200 active:scale-[0.97] ${
                user.theme === 'light'
                  ? 'border-[#4C7E6D] bg-[#EAF2EE]/75 ring-1 ring-[#4C7E6D]/25'
                  : 'border-[#2B3632] bg-[#111615] opacity-80 hover:opacity-100 hover:border-[#62B89A]/50'
              }`}
            >
              <Sun className="w-5 h-5 text-[#D9822B] mb-2" />
              <p className="text-sm font-medium text-[#18221E] dark:text-[#EEF3F0]">Giao diện sáng</p>
              <p className="text-[11px] text-[#52605A] dark:text-[#9EB0A8]">Nền sáng dễ đọc</p>
            </button>

            <button
              type="button"
              onClick={() => user.theme === 'light' && toggleTheme()}
              className={`p-4 rounded-2xl border text-left transition-[border-color,background-color,opacity,box-shadow] duration-200 active:scale-[0.97] ${
                user.theme === 'dark'
                  ? 'border-[#62B89A] bg-[#1D2C27] ring-1 ring-[#62B89A]/25'
                  : 'border-[#DCE4DF] bg-[#F6F8F7] opacity-80 hover:opacity-100 hover:border-[#4C7E6D]/50'
              }`}
            >
              <Moon className="w-5 h-5 text-[#62B89A] mb-2" />
              <p className="text-sm font-medium text-[#18221E] dark:text-[#EEF3F0]">Giao diện tối</p>
              <p className="text-[11px] text-[#52605A] dark:text-[#9EB0A8]">Nền tối dịu mắt</p>
            </button>
          </div>
        </section>

        {/* Google Account Security */}
        <section className="site-paper-sheet rounded-2xl border p-4 sm:p-6 lg:p-7 flex flex-col justify-between space-y-4">
          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#4C7E6D] dark:text-[#62B89A]" />
              <h2 className="font-serif-display text-xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                Bảo mật đăng nhập Google
              </h2>
            </div>
            <p className="text-sm leading-relaxed text-[#52605A] dark:text-[#9EB0A8]">
              Tài khoản của bạn được xác thực trực tiếp qua Google (
              <strong className="text-[#18221E] dark:text-[#EEF3F0]">{user.email}</strong>) và đồng
              bộ dữ liệu tức thời trên cùng một hệ thống chung.
            </p>
            <p className="text-xs text-[#6E7D76] dark:text-[#9EB0A8]">
              Vai trò hiện tại:{' '}
              <span className="font-medium text-[#18221E] dark:text-[#EEF3F0]">
                {user.role === 'admin' ? 'Quản trị viên hệ thống' : 'Thành viên'}
              </span>
            </p>
          </div>

          <div>
            <a
              href="https://myaccount.google.com/security"
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-2.5 min-h-[42px] rounded-xl bg-[#EBF0ED] dark:bg-[#222B28] hover:bg-[#DDE6E1] dark:hover:bg-[#2B3632] text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] inline-flex items-center gap-2 transition-colors"
            >
              <span>Quản lý bảo mật tài khoản Google</span>
              <ExternalLink className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />
            </a>
          </div>
        </section>
      </div>

      {/* Personal Notification Preferences */}
      <section className="site-paper-sheet rounded-2xl border p-4 sm:p-7 lg:p-8 space-y-4">
        <div className="flex items-center gap-2">
          <Bell className="w-5 h-5 text-[#4C7E6D] dark:text-[#62B89A]" />
          <h2 className="font-serif-display text-xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
            Cài đặt thông báo cá nhân
          </h2>
        </div>
        <p className="text-sm text-[#52605A] dark:text-[#9EB0A8]">
          Chọn các loại thông báo muốn hiển thị trên web. Ứng dụng không gửi email hay thông báo
          đẩy khi chưa bật.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          {[
            {
              key: 'inAppEnabled' as const,
              label: 'Nhận thông báo trong website',
              desc: 'Hiển thị thông báo trực tiếp tại biểu tượng chuông.',
            },
            {
              key: 'postLikes' as const,
              label: 'Lượt thích bài viết',
              desc: 'Thông báo khi có người thích bài viết của bạn.',
            },
            {
              key: 'commentLikes' as const,
              label: 'Lượt thích bình luận',
              desc: 'Thông báo khi có người thích bình luận bạn viết.',
            },
            {
              key: 'postBookmarks' as const,
              label: 'Lượt lưu bài viết',
              desc: 'Thông báo khi có người lưu bài viết của bạn.',
            },
            {
              key: 'comments' as const,
              label: 'Lượt bình luận bài viết',
              desc: 'Thông báo khi có người bình luận hoặc phản hồi.',
            },
            {
              key: 'soundEnabled' as const,
              label: 'Âm thanh thông báo',
              desc: 'Phát âm báo khi có thông báo mới.',
            },
          ].map((item) => {
            const checked = user.notificationPrefs[item.key] ?? true;
            const disabled =
              item.key !== 'inAppEnabled' && !user.notificationPrefs.inAppEnabled;
            return (
              <label
                key={item.key}
                className={`flex items-center justify-between gap-3 p-4 rounded-2xl border site-hairline bg-[#F6F8F7] dark:bg-[#111615] hover:bg-[#EBF0ED]/65 dark:hover:bg-[#1E2623] transition-colors cursor-pointer ${
                  disabled ? 'opacity-50' : ''
                }`}
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                    {item.label}
                  </p>
                  <p className="text-[11px] text-[#52605A] dark:text-[#9EB0A8] mt-0.5">
                    {item.desc}
                  </p>
                </div>
                <input
                  type="checkbox"
                  disabled={disabled}
                  checked={checked}
                  onChange={() => {
                    updateNotificationPrefs({
                      ...user.notificationPrefs,
                      [item.key]: !checked,
                    });
                    showToast('Đã lưu cài đặt thông báo.', 'info');
                  }}
                  className="w-4 h-4 accent-[#4C7E6D] shrink-0"
                />
              </label>
            );
          })}
        </div>
      </section>

      {/* Data Export & Backup */}
      <section className="site-paper-sheet rounded-2xl border p-4 sm:p-7 lg:p-8 space-y-4">
        <h2 className="font-serif-display text-xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
          Quản lý &amp; sao lưu dữ liệu cá nhân
        </h2>
        <p className="text-sm text-[#52605A] dark:text-[#9EB0A8]">
          Bạn có thể xuất nhật ký để đọc ngoại tuyến hoặc sao lưu toàn bộ bài viết bất kỳ lúc nào.
        </p>

        <div className="flex flex-wrap gap-3 pt-2">
          <button
            type="button"
            onClick={() => handleDownloadExport('txt')}
            className="px-4 py-2.5 min-h-[44px] rounded-xl border site-hairline hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] text-sm font-medium text-[#18221E] dark:text-[#EEF3F0] inline-flex items-center gap-2 transition-colors"
          >
            <FileText className="w-4 h-4 text-[#4C7E6D] dark:text-[#62B89A]" />
            <span>Xuất nhật ký (.TXT)</span>
          </button>

          <button
            type="button"
            onClick={() => handleDownloadExport('md')}
            className="px-4 py-2.5 min-h-[44px] rounded-xl border site-hairline hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] text-sm font-medium text-[#18221E] dark:text-[#EEF3F0] inline-flex items-center gap-2 transition-colors"
          >
            <BookOpen className="w-4 h-4 text-[#4C7E6D] dark:text-[#62B89A]" />
            <span>Xuất Markdown (.MD)</span>
          </button>

          <button
            type="button"
            onClick={() => handleDownloadExport('json')}
            className="px-4 py-2.5 min-h-[44px] rounded-xl border site-hairline hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] text-sm font-medium text-[#18221E] dark:text-[#EEF3F0] inline-flex items-center gap-2 transition-colors"
          >
            <Download className="w-4 h-4 text-[#4C7E6D] dark:text-[#62B89A]" />
            <span>Sao lưu dữ liệu (.JSON)</span>
          </button>

          <input
            ref={restoreInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleRestoreFile}
            className="hidden"
          />
          <button
            type="button"
            disabled={restoring}
            onClick={() => restoreInputRef.current?.click()}
            className="px-4 py-2.5 min-h-[44px] rounded-xl border site-hairline hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] text-sm font-medium text-[#18221E] dark:text-[#EEF3F0] inline-flex items-center gap-2 transition-colors"
          >
            <Upload className="w-4 h-4 text-[#4C7E6D] dark:text-[#62B89A]" />
            <span>{restoring ? 'Đang khôi phục...' : 'Khôi phục từ bản sao lưu'}</span>
          </button>
        </div>
      </section>

      {/* Installable PWA App */}
      <section className="site-paper-sheet rounded-2xl border p-4 sm:p-7 lg:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <Smartphone className="w-5 h-5 text-[#4C7E6D] dark:text-[#62B89A]" />
            <h2 className="font-serif-display text-xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
              Cài đặt như ứng dụng (PWA)
            </h2>
          </div>
          <p className="text-sm text-[#52605A] dark:text-[#9EB0A8] max-w-xl">
            Ghim Góc Riêng ra màn hình chính điện thoại hoặc máy tính để mở nhanh không cần thanh trình duyệt và đọc lại các trang đã lưu đệm khi mạng yếu.
          </p>
        </div>
        <div className="shrink-0">
          <PWAInstallButton variant="card" />
        </div>
      </section>

      {/* Danger Zone: Delete Account */}
      <section className="site-paper-sheet rounded-2xl border border-[#ECCAC7] dark:border-[#543130] p-4 sm:p-7 lg:p-8 space-y-4">
        <h2 className="font-serif-display text-xl font-semibold text-[#B55654] dark:text-[#E58E87]">
          Xóa tài khoản &amp; toàn bộ dữ liệu
        </h2>
        <p className="text-sm text-[#52605A] dark:text-[#9EB0A8]">
          Hành động này sẽ yêu cầu xác thực lại bằng Google và xóa vĩnh viễn tài khoản, tất cả nhật
          ký, hình ảnh và bản ghi âm của bạn. Không thể hoàn tác.
        </p>

        <form onSubmit={handleDeleteAccount} className="flex flex-col sm:flex-row gap-3 pt-1">
          <input
            type="text"
            value={deleteConfirmText}
            onChange={(e) => setDeleteConfirmText(e.target.value)}
            placeholder='Nhập "XOA" để xác nhận...'
            className="flex-1 px-4 py-2.5 min-h-[44px] rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border border-[#ECCAC7] dark:border-[#543130] text-sm text-[#18221E] dark:text-[#EEF3F0] focus:outline-none focus:border-[#B55654]"
          />
          <button
            type="submit"
            disabled={deletingAccount}
            className="px-5 py-2.5 min-h-[44px] rounded-xl bg-[#B55654] hover:bg-[#A54B49] text-white text-sm font-medium inline-flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-60 transition-colors"
          >
            <Trash2 className="w-4 h-4" />
            <span>{deletingAccount ? 'Đang xóa...' : 'Xóa tài khoản'}</span>
          </button>
        </form>
      </section>

      {onOpenLegal && (
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 pt-2 pb-4 text-xs text-[#52605A] dark:text-[#9EB0A8]">
          <button
            type="button"
            onClick={() => onOpenLegal('privacy')}
            className="hover:text-[#18221E] dark:hover:text-[#EEF3F0] hover:underline"
          >
            Chính sách bảo mật
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => onOpenLegal('terms')}
            className="hover:text-[#18221E] dark:hover:text-[#EEF3F0] hover:underline"
          >
            Điều khoản sử dụng
          </button>
        </div>
      )}
    </div>
  );
}
