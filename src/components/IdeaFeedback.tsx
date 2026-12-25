import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  Clock,
  Eye,
  Lightbulb,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { getFriendlyFirebaseErrorMessage } from '../lib/firebase';
import {
  deleteMyPendingSiteIdea,
  fetchMySiteIdeas,
  submitSiteIdea,
} from '../lib/firebaseService';
import {
  SITE_IDEA_CATEGORIES,
  SITE_IDEA_STATUS_META,
  type SiteIdea,
  type SiteIdeaCategory,
  type SiteIdeaStatus,
} from '../shared/moods';

const CATEGORY_ORDER: SiteIdeaCategory[] = ['feature', 'ui', 'bug', 'other'];

export function IdeaStatusIcon({
  status,
  className = 'w-3.5 h-3.5',
}: {
  status: SiteIdeaStatus;
  className?: string;
}) {
  if (status === 'done') return <CheckCircle2 className={className} />;
  if (status === 'accepted') return <Sparkles className={className} />;
  if (status === 'reviewing') return <Eye className={className} />;
  return <Clock className={className} />;
}

function formatIdeaDate(iso: string): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  return new Date(ts).toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function IdeaComposerAndHistory({
  compact = false,
}: {
  compact?: boolean;
}) {
  const { user, openAuthModal, showToast, confirmAction } = useApp();

  const [category, setCategory] = useState<SiteIdeaCategory>('feature');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [myIdeas, setMyIdeas] = useState<SiteIdea[]>([]);
  const [loadingIdeas, setLoadingIdeas] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(!compact);

  const loadMyIdeas = useCallback(async () => {
    if (!user?.id) {
      setMyIdeas([]);
      return;
    }
    setLoadingIdeas(true);
    try {
      const items = await fetchMySiteIdeas(user.id);
      setMyIdeas(items);
    } catch {
      // Non-blocking on initial render
    } finally {
      setLoadingIdeas(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void loadMyIdeas();
  }, [loadMyIdeas]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      openAuthModal('Đăng nhập bằng Google để gửi ý tưởng đóng góp trực tiếp cho quản trị viên.');
      return;
    }
    const cleanTitle = title.trim();
    const cleanContent = content.trim();
    if (cleanTitle.length < 3) {
      showToast('Tiêu đề ý tưởng cần tối thiểu 3 ký tự.', 'error');
      return;
    }
    if (cleanContent.length < 5) {
      showToast('Nội dung chi tiết cần tối thiểu 5 ký tự.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const created = await submitSiteIdea(user, {
        category,
        title: cleanTitle,
        content: cleanContent,
        isAnonymous,
      });
      setMyIdeas((prev) => [created, ...prev]);
      setTitle('');
      setContent('');
      setIsAnonymous(false);
      setHistoryOpen(true);
      showToast('Đã gửi ý tưởng tới quản trị viên. Cảm ơn bạn đã góp ý.', 'success');
    } catch (err) {
      showToast(
        getFriendlyFirebaseErrorMessage(err, 'Không thể gửi ý tưởng lúc này.'),
        'error'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleWithdrawIdea = (idea: SiteIdea) => {
    confirmAction({
      title: 'Thu hồi ý tưởng này?',
      description: `Ý tưởng "${idea.title}" chưa được quản trị viên xử lý và sẽ bị xóa khỏi hòm thư góp ý.`,
      confirmLabel: 'Thu hồi ý tưởng',
      dangerous: true,
      onConfirm: async () => {
        await deleteMyPendingSiteIdea(idea.id);
        setMyIdeas((prev) => prev.filter((item) => item.id !== idea.id));
        showToast('Đã thu hồi ý tưởng.', 'info');
      },
    });
  };

  return (
    <div className={compact ? 'space-y-6' : 'grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start'}>
      {/* Form Column */}
      <form
        onSubmit={handleSubmit}
        className={`${compact ? '' : 'lg:col-span-7'} space-y-4`}
      >
        <div>
          <label className="block text-xs font-medium text-[#52605A] dark:text-[#9EB0A8] mb-2">
            Chủ đề góp ý
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {CATEGORY_ORDER.map((cat) => {
              const active = category === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`px-3 py-2 min-h-[40px] rounded-xl border text-xs font-medium transition-colors text-center ${
                    active
                      ? 'border-[#4C7E6D] dark:border-[#62B89A] bg-[#EAF2EE] dark:bg-[#1E2E28] text-[#18221E] dark:text-[#EEF3F0]'
                      : 'site-hairline bg-[#F6F8F7]/80 dark:bg-[#111615] text-[#52605A] dark:text-[#9EB0A8] hover:text-[#18221E] dark:hover:text-[#EEF3F0]'
                  }`}
                >
                  {SITE_IDEA_CATEGORIES[cat].label}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <label
              htmlFor={compact ? 'modal-idea-title' : 'home-idea-title'}
              className="text-xs font-medium text-[#52605A] dark:text-[#9EB0A8]"
            >
              Tiêu đề ngắn gọn
            </label>
            <span className="text-[11px] font-mono-nums text-[#6E7D76] dark:text-[#9EB0A8]">
              {title.trim().length}/140
            </span>
          </div>
          <input
            id={compact ? 'modal-idea-title' : 'home-idea-title'}
            type="text"
            maxLength={140}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Ví dụ: Thêm chế độ đọc ban đêm dịu mắt hơn..."
            className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-sm text-[#18221E] dark:text-[#EEF3F0] placeholder:text-[#6E7D76]/80 focus:outline-none focus:ring-2 focus:ring-[#4C7E6D]/30"
          />
        </div>

        <div>
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <label
              htmlFor={compact ? 'modal-idea-content' : 'home-idea-content'}
              className="text-xs font-medium text-[#52605A] dark:text-[#9EB0A8]"
            >
              Mô tả ý tưởng của bạn
            </label>
            <span className="text-[11px] font-mono-nums text-[#6E7D76] dark:text-[#9EB0A8]">
              {content.trim().length}/3000
            </span>
          </div>
          <textarea
            id={compact ? 'modal-idea-content' : 'home-idea-content'}
            rows={compact ? 4 : 5}
            maxLength={3000}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder={SITE_IDEA_CATEGORIES[category].placeholder}
            className="w-full px-3.5 py-3 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-sm text-[#18221E] dark:text-[#EEF3F0] placeholder:text-[#6E7D76]/80 leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#4C7E6D]/30 resize-y"
          />
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <label className="inline-flex items-center gap-2.5 text-xs text-[#52605A] dark:text-[#9EB0A8] cursor-pointer select-none min-h-[40px]">
            <input
              type="checkbox"
              checked={isAnonymous}
              onChange={(e) => setIsAnonymous(e.target.checked)}
              className="w-4 h-4 accent-[#4C7E6D] rounded"
            />
            <span>Ẩn tên của tôi với quản trị viên (gửi ẩn danh)</span>
          </label>

          <button
            type="submit"
            disabled={submitting}
            className="px-5 py-2.5 min-h-[44px] rounded-xl site-btn-primary text-sm font-medium inline-flex items-center justify-center gap-2 disabled:opacity-60 whitespace-nowrap"
          >
            <Send className="w-4 h-4" />
            <span>
              {submitting
                ? 'Đang gửi...'
                : user
                  ? 'Gửi ý tưởng cho Admin'
                  : 'Đăng nhập để gửi ý tưởng'}
            </span>
          </button>
        </div>
      </form>

      {/* Submitted History Column */}
      <div className={`${compact ? 'pt-4 border-t site-hairline' : 'lg:col-span-5 lg:border-l lg:site-hairline lg:pl-8'}`}>
        <div className="flex items-center justify-between gap-2 mb-3">
          <h3 className="font-serif-display text-lg font-semibold text-[#18221E] dark:text-[#EEF3F0]">
            Ý tưởng bạn đã gửi
            {user && myIdeas.length > 0 && (
              <span className="ml-2 text-xs font-sans font-normal font-mono-nums text-[#6E7D76] dark:text-[#9EB0A8]">
                ({myIdeas.length})
              </span>
            )}
          </h3>
          {compact && user && myIdeas.length > 0 && (
            <button
              type="button"
              onClick={() => setHistoryOpen((v) => !v)}
              className="text-xs font-medium text-[#4C7E6D] dark:text-[#62B89A] hover:underline"
            >
              {historyOpen ? 'Thu gọn' : 'Xem danh sách'}
            </button>
          )}
        </div>

        {!user ? (
          <div className="rounded-xl border site-hairline bg-[#F6F8F7]/80 dark:bg-[#111615]/70 p-4 space-y-2.5">
            <p className="text-xs leading-relaxed text-[#52605A] dark:text-[#9EB0A8]">
              Ý tưởng của bạn được gửi riêng tư trực tiếp đến Quản trị viên. Đăng nhập để theo dõi trạng thái đọc và nhận phản hồi.
            </p>
            <button
              type="button"
              onClick={() =>
                openAuthModal('Đăng nhập bằng Google để gửi và theo dõi ý tưởng của bạn.')
              }
              className="px-4 py-2 min-h-[40px] rounded-xl border site-hairline bg-white dark:bg-[#19201E] text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] transition-colors"
            >
              Đăng nhập bằng Google
            </button>
          </div>
        ) : loadingIdeas && myIdeas.length === 0 ? (
          <div className="space-y-2.5">
            <div className="h-16 rounded-xl bg-[#EBF0ED]/80 dark:bg-[#222B28] animate-pulse" />
            <div className="h-16 rounded-xl bg-[#EBF0ED]/80 dark:bg-[#222B28] animate-pulse" />
          </div>
        ) : myIdeas.length === 0 ? (
          <p className="text-xs leading-relaxed text-[#52605A] dark:text-[#9EB0A8] py-2">
            Bạn chưa gửi ý tưởng nào. Mọi gợi ý về tính năng, giao diện hoặc trải nghiệm đều giúp trang web hoàn thiện hơn.
          </p>
        ) : historyOpen ? (
          <ul className="divide-y site-hairline max-h-[340px] overflow-y-auto overscroll-contain pr-1">
            {myIdeas.map((idea) => {
              const statusMeta = SITE_IDEA_STATUS_META[idea.status];
              return (
                <li key={idea.id} className="py-3.5 first:pt-1 last:pb-1 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#18221E] dark:text-[#EEF3F0] leading-snug">
                        {idea.title}
                      </p>
                      <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#6E7D76] dark:text-[#9EB0A8]">
                        <span>{SITE_IDEA_CATEGORIES[idea.category].label}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-nums">{formatIdeaDate(idea.createdAt)}</span>
                        <span aria-hidden="true">·</span>
                        <span className={`inline-flex items-center gap-1 font-medium ${statusMeta.toneClass}`}>
                          <IdeaStatusIcon status={idea.status} className="w-3 h-3" />
                          <span>{statusMeta.label}</span>
                        </span>
                      </p>
                    </div>
                    {idea.status === 'new' && (
                      <button
                        type="button"
                        onClick={() => handleWithdrawIdea(idea)}
                        className="p-2 min-w-[36px] min-h-[36px] rounded-lg text-[#6E7D76] dark:text-[#9EB0A8] hover:text-[#B55654] dark:hover:text-[#E58E87] hover:bg-[#FDF5F4] dark:hover:bg-[#332020] transition-colors shrink-0"
                        title="Thu hồi ý tưởng"
                        aria-label="Thu hồi ý tưởng"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-[#52605A] dark:text-[#9EB0A8] line-clamp-2 leading-relaxed">
                    {idea.content}
                  </p>
                  {idea.adminNote && (
                    <div className="mt-2 rounded-lg border border-[#C5DDD3] dark:border-[#2E4A3F] bg-[#EAF2EE]/70 dark:bg-[#192621] px-3 py-2 text-xs text-[#18221E] dark:text-[#EEF3F0]">
                      <span className="font-semibold text-[#4C7E6D] dark:text-[#62B89A]">
                        Phản hồi từ Admin:{' '}
                      </span>
                      <span>{idea.adminNote}</span>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
    </div>
  );
}

export function IdeaSubmissionSection({
  hasCustomBg = false,
}: {
  hasCustomBg?: boolean;
}) {
  return (
    <section
      id="idea-feedback-section"
      className={
        hasCustomBg
          ? 'site-paper-sheet rounded-2xl border p-6 sm:p-8 space-y-6'
          : 'pt-10 border-t site-hairline space-y-6'
      }
    >
      <div className="max-w-2xl space-y-1.5">
        <p className="text-xs font-medium text-[#4C7E6D] dark:text-[#62B89A] inline-flex items-center gap-1.5">
          <Lightbulb className="w-3.5 h-3.5" />
          <span>Hòm thư đóng góp ý tưởng</span>
        </p>
        <h2 className="font-serif-display text-2xl sm:text-3xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
          Bạn muốn trang web có thêm điều gì?
        </h2>
        <p className="text-sm text-[#52605A] dark:text-[#9EB0A8] leading-relaxed">
          Viết nhanh ý tưởng, góp ý giao diện hoặc mong muốn tính năng mới. Quản trị viên sẽ đọc trực tiếp và phản hồi lại bạn.
        </p>
      </div>

      <IdeaComposerAndHistory />
    </section>
  );
}

export function IdeaFeedbackModal() {
  const { ideaModalOpen, closeIdeaModal } = useApp();

  useBodyScrollLock(ideaModalOpen);

  useEffect(() => {
    if (!ideaModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeIdeaModal();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeIdeaModal, ideaModalOpen]);

  return (
    <AnimatePresence>
      {ideaModalOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          onClick={closeIdeaModal}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-xs p-0 sm:p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.985, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.985, y: 12 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="idea-modal-heading"
            className="w-full max-w-2xl max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#19201E] border border-[#DCE4DF] dark:border-[#2B3632] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:p-6 shadow-xl space-y-5"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <p className="text-xs font-medium text-[#4C7E6D] dark:text-[#62B89A] inline-flex items-center gap-1.5">
                  <Lightbulb className="w-3.5 h-3.5" />
                  <span>Đóng góp ý tưởng</span>
                </p>
                <h2
                  id="idea-modal-heading"
                  className="font-serif-display text-2xl font-semibold text-[#18221E] dark:text-[#EEF3F0]"
                >
                  Gửi ý tưởng cho Quản trị viên
                </h2>
                <p className="text-xs text-[#52605A] dark:text-[#9EB0A8]">
                  Mỗi góp ý đều được gửi thẳng đến bảng đọc của Admin để xem xét và cải thiện trang web.
                </p>
              </div>
              <button
                type="button"
                onClick={closeIdeaModal}
                className="w-10 h-10 flex items-center justify-center rounded-xl text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] transition-colors shrink-0"
                aria-label="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <IdeaComposerAndHistory compact />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
