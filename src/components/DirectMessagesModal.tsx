import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  MessageSquare,
  Reply,
  RotateCcw,
  Search,
  Send,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useApp, type ChatRecipientTarget } from '../contexts/AppContext';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { getFriendlyFirebaseErrorMessage } from '../lib/firebase';
import {
  getConversationId,
  isUserPresenceOnline,
  markConversationRead,
  recallDirectMessage,
  sendDirectMessage,
  subscribeConversationDoc,
  subscribeConversationMessages,
  subscribeUserPresence,
} from '../lib/firebaseService';
import type { DirectConversation, DirectMessage, UserPresence } from '../shared/moods';
import { UserAvatar } from './AuthMedia';

function formatMessageTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function formatDayLabel(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);

    const sameDay = (a: Date, b: Date) =>
      a.getFullYear() === b.getFullYear() &&
      a.getMonth() === b.getMonth() &&
      a.getDate() === b.getDate();

    if (sameDay(d, today)) return 'Hôm nay';
    if (sameDay(d, yesterday)) return 'Hôm qua';
    return d.toLocaleDateString('vi-VN');
  } catch {
    return '';
  }
}

function formatCompactListTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const today = new Date();
    if (
      d.getFullYear() === today.getFullYear() &&
      d.getMonth() === today.getMonth() &&
      d.getDate() === today.getDate()
    ) {
      return d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
    }
    return d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });
  } catch {
    return '';
  }
}

function getPeerFromConversation(
  conv: DirectConversation,
  myUid: string
): ChatRecipientTarget & { unread: number } {
  const amA = conv.participantA === myUid;
  return {
    id: amA ? conv.participantB : conv.participantA,
    displayName: amA ? conv.participantBName : conv.participantAName,
    avatarId: amA ? conv.participantBAvatarId : conv.participantAAvatarId,
    unread: amA ? conv.unreadA : conv.unreadB,
  };
}

function formatOfflinePresenceLabel(presence: UserPresence | null, nowMs: number): string {
  if (!presence || !presence.lastSeenAt) return 'Ngoại tuyến';
  const lastSeenMs = Date.parse(presence.lastSeenAt);
  if (!Number.isFinite(lastSeenMs)) return 'Ngoại tuyến';
  const diffMs = Math.max(0, nowMs - lastSeenMs);
  const diffMinutes = Math.floor(diffMs / 60_000);
  if (diffMinutes < 1) return 'Ngoại tuyến · vừa xong';
  if (diffMinutes < 60) return `Ngoại tuyến · ${diffMinutes} phút trước`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `Ngoại tuyến · ${diffHours} giờ trước`;
  return 'Ngoại tuyến';
}

export function DirectMessagesModal() {
  const {
    user,
    messagesOpen,
    activeChatTarget,
    conversations,
    unreadMessageCount,
    selectChatTarget,
    closeMessages,
    navigate,
    showToast,
  } = useApp();

  const [searchTerm, setSearchTerm] = useState('');

  const [activeConvDoc, setActiveConvDoc] = useState<DirectConversation | null>(null);
  const [convDocReady, setConvDocReady] = useState(false);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [recallingId, setRecallingId] = useState<string | null>(null);
  const [replyingTo, setReplyingTo] = useState<DirectMessage | null>(null);
  const [peerPresence, setPeerPresence] = useState<UserPresence | null>(null);
  const [presenceNowMs, setPresenceNowMs] = useState(() => Date.now());

  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useBodyScrollLock(messagesOpen);

  useEffect(() => {
    if (!messagesOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (replyingTo) {
          setReplyingTo(null);
        } else {
          closeMessages();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [closeMessages, messagesOpen, replyingTo]);

  // Auto-select most recent conversation on desktop if opened without an explicit target
  useEffect(() => {
    if (!messagesOpen || activeChatTarget || !user?.id || conversations.length === 0) return;
    if (typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches) {
      const peer = getPeerFromConversation(conversations[0], user.id);
      selectChatTarget({
        id: peer.id,
        displayName: peer.displayName,
        avatarId: peer.avatarId,
      });
    }
  }, [activeChatTarget, conversations, messagesOpen, selectChatTarget, user?.id]);

  const activeConversationId = useMemo(() => {
    if (!user?.id || !activeChatTarget?.id || user.id === activeChatTarget.id) return null;
    return getConversationId(user.id, activeChatTarget.id);
  }, [activeChatTarget?.id, user?.id]);

  // Subscribe to parent conversation document first (safe when thread doesn't exist yet)
  useEffect(() => {
    setReplyingTo(null);
    setDraft('');
    setMessages([]);
    setActiveConvDoc(null);
    setConvDocReady(false);

    if (!messagesOpen || !activeConversationId) {
      setLoadingMessages(false);
      return;
    }

    setLoadingMessages(true);
    const unsub = subscribeConversationDoc(
      activeConversationId,
      (conv) => {
        setActiveConvDoc(conv);
        setConvDocReady(true);
        if (!conv) {
          setMessages([]);
          setLoadingMessages(false);
        }
      },
      (err) => {
        setConvDocReady(true);
        setLoadingMessages(false);
        showToast(getFriendlyFirebaseErrorMessage(err, 'Không thể mở cuộc trò chuyện.'), 'error');
      }
    );

    return () => {
      unsub();
    };
  }, [activeConversationId, messagesOpen, showToast]);

  // Attach /messages subcollection listener ONLY once parent conversation exists
  const activeConvExists = Boolean(activeConvDoc);
  useEffect(() => {
    if (!messagesOpen || !activeConversationId || !convDocReady || !activeConvExists) {
      return;
    }

    setLoadingMessages(true);
    const unsub = subscribeConversationMessages(
      activeConversationId,
      (items) => {
        setMessages(items);
        setLoadingMessages(false);
      },
      (err) => {
        setLoadingMessages(false);
        showToast(getFriendlyFirebaseErrorMessage(err, 'Không thể tải tin nhắn.'), 'error');
      }
    );

    return () => {
      unsub();
    };
  }, [activeConvExists, activeConversationId, convDocReady, messagesOpen, showToast]);

  // Clear reply banner if the target message gets recalled
  useEffect(() => {
    if (!replyingTo) return;
    const latest = messages.find((m) => m.id === replyingTo.id);
    if (latest?.isRecalled) {
      setReplyingTo(null);
    }
  }, [messages, replyingTo]);

  // Automatically mark conversation read while open
  useEffect(() => {
    if (!messagesOpen || !activeConversationId || !activeConvDoc || !user?.id) return;
    const myUnread =
      activeConvDoc.participantA === user.id ? activeConvDoc.unreadA : activeConvDoc.unreadB;
    if (myUnread > 0) {
      void markConversationRead(activeConversationId, user.id).catch(() => {});
    }
  }, [activeConvDoc, activeConversationId, messagesOpen, user?.id]);

  // Auto-scroll to newest message
  useEffect(() => {
    if (!messagesOpen || messages.length === 0) return;
    const timer = window.setTimeout(() => {
      threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }, 50);
    return () => window.clearTimeout(timer);
  }, [messages.length, messagesOpen, activeConversationId]);

  const resolvedPeer = useMemo(() => {
    if (!activeChatTarget) return null;
    if (activeConvDoc && user?.id) {
      const p = getPeerFromConversation(activeConvDoc, user.id);
      return {
        id: p.id,
        displayName: p.displayName || activeChatTarget.displayName,
        avatarId: p.avatarId ?? activeChatTarget.avatarId,
      };
    }
    return activeChatTarget;
  }, [activeChatTarget, activeConvDoc, user?.id]);

  // Real-time subscription to active peer online/offline presence
  const resolvedPeerId = resolvedPeer?.id || null;
  useEffect(() => {
    setPeerPresence(null);
    if (!messagesOpen || !resolvedPeerId) return;

    setPresenceNowMs(Date.now());
    const tickTimer = window.setInterval(() => {
      setPresenceNowMs(Date.now());
    }, 15_000);

    const unsub = subscribeUserPresence(
      resolvedPeerId,
      (presence) => {
        setPeerPresence(presence);
        setPresenceNowMs(Date.now());
      },
      () => {
        // Ignore transient presence listener errors
      }
    );

    return () => {
      window.clearInterval(tickTimer);
      unsub();
    };
  }, [messagesOpen, resolvedPeerId]);

  const peerIsOnline = isUserPresenceOnline(peerPresence, presenceNowMs);
  const peerStatusLabel = peerIsOnline
    ? 'Đang hoạt động'
    : formatOfflinePresenceLabel(peerPresence, presenceNowMs);

  const filteredConversations = useMemo(() => {
    if (!user?.id) return [];
    const q = searchTerm.trim().toLowerCase();
    return conversations.filter((conv) => {
      if (!q) return true;
      const peer = getPeerFromConversation(conv, user.id);
      return (
        peer.displayName.toLowerCase().includes(q) ||
        conv.lastMessageText.toLowerCase().includes(q)
      );
    });
  }, [conversations, searchTerm, user?.id]);

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!user || !resolvedPeer) return;
    const text = draft.trim();
    if (!text || sending) return;

    const replySnapshot = replyingTo
      ? { id: replyingTo.id, text: replyingTo.text }
      : null;

    setSending(true);
    setDraft('');
    setReplyingTo(null);
    try {
      await sendDirectMessage({
        sender: user,
        recipient: resolvedPeer,
        text,
        replyTo: replySnapshot,
      });
      inputRef.current?.focus();
    } catch (err) {
      setDraft(text);
      showToast(getFriendlyFirebaseErrorMessage(err, 'Không thể gửi tin nhắn.'), 'error');
    } finally {
      setSending(false);
    }
  };

  const handleRecall = async (msg: DirectMessage, isLatest: boolean) => {
    if (!user || !activeConversationId || recallingId) return;
    setRecallingId(msg.id);
    try {
      await recallDirectMessage({
        conversationId: activeConversationId,
        messageId: msg.id,
        myUid: user.id,
        isLatestMessage: isLatest,
      });
    } catch (err) {
      showToast(getFriendlyFirebaseErrorMessage(err, 'Không thể thu hồi tin nhắn.'), 'error');
    } finally {
      setRecallingId(null);
    }
  };

  const openPeerProfile = (peerId: string) => {
    closeMessages();
    navigate('profile', { profileUserId: peerId });
  };

  if (!user) return null;

  return (
    <AnimatePresence>
      {messagesOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
          onClick={closeMessages}
        >
          <motion.div
            initial={{ opacity: 0, y: 14, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.985 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Tin nhắn trực tiếp"
            className="w-full max-w-4xl h-[92dvh] sm:h-[min(640px,84dvh)] rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#19201E] border border-[#DCE4DF] dark:border-[#2B3632] shadow-2xl shadow-black/20 overflow-hidden flex flex-col md:flex-row"
          >
            {/* Left Sidebar: Conversations & Member Directory */}
            <aside
              className={`${
                resolvedPeer ? 'hidden md:flex' : 'flex'
              } w-full md:w-[300px] lg:w-[320px] shrink-0 h-full border-b md:border-b-0 md:border-r border-[#DCE4DF] dark:border-[#2B3632] flex-col bg-[#FAFBF9] dark:bg-[#141A18]`}
            >
              <div className="px-4 py-3.5 border-b border-[#DCE4DF] dark:border-[#2B3632] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <MessageSquare className="w-4 h-4 text-[#4C7E6D] dark:text-[#62B89A] shrink-0" />
                  <h2 className="font-serif-display text-lg font-semibold text-[#18221E] dark:text-[#EEF3F0] truncate">
                    Tin nhắn
                  </h2>
                  {unreadMessageCount > 0 && (
                    <span className="font-mono-nums text-[11px] font-semibold text-[#4C7E6D] dark:text-[#62B89A]">
                      ({unreadMessageCount})
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={closeMessages}
                  className="md:hidden w-9 h-9 flex items-center justify-center rounded-xl text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]"
                  aria-label="Đóng hộp tin nhắn"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-3 border-b border-[#DCE4DF] dark:border-[#2B3632]">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#6E7D76] dark:text-[#9EB0A8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Tìm cuộc trò chuyện..."
                    className="w-full pl-8 pr-3 py-2 min-h-[38px] rounded-xl bg-white dark:bg-[#111615] border border-[#DCE4DF] dark:border-[#2B3632] text-xs text-[#18221E] dark:text-[#EEF3F0] placeholder:text-[#6E7D76] focus:outline-none focus:border-[#4C7E6D]"
                  />
                </div>
              </div>

              <div className="flex-1 overflow-y-auto overscroll-contain">
                {filteredConversations.length > 0 ? (
                  <div className="p-2 space-y-0.5">
                    <p className="px-2.5 py-1 text-[11px] font-medium uppercase tracking-wide text-[#6E7D76] dark:text-[#9EB0A8]">
                      Cuộc trò chuyện
                    </p>
                    {filteredConversations.map((conv) => {
                      const peer = getPeerFromConversation(conv, user.id);
                      const isActive = resolvedPeer?.id === peer.id;
                      const isUnread = peer.unread > 0;
                      const sentByMe = conv.lastMessageSenderId === user.id;
                      return (
                        <button
                          key={conv.id}
                          type="button"
                          onClick={() =>
                            selectChatTarget({
                              id: peer.id,
                              displayName: peer.displayName,
                              avatarId: peer.avatarId,
                            })
                          }
                          className={`w-full px-2.5 py-2.5 rounded-xl flex items-center gap-3 text-left transition-colors ${
                            isActive
                              ? 'bg-[#EAF2EE] dark:bg-[#1E2E28]'
                              : 'hover:bg-[#EBF0ED]/70 dark:hover:bg-[#222B28]/70'
                          }`}
                        >
                          <div className="relative shrink-0">
                            <UserAvatar
                              avatarId={peer.avatarId}
                              name={peer.displayName}
                              sizeClass="w-10 h-10"
                              thumb
                            />
                            {isUnread && (
                              <span
                                className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#4C7E6D] dark:bg-[#62B89A] ring-2 ring-[#FAFBF9] dark:ring-[#141A18]"
                                aria-hidden="true"
                              />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`text-xs truncate ${
                                  isUnread
                                    ? 'font-semibold text-[#18221E] dark:text-white'
                                    : 'font-medium text-[#18221E] dark:text-[#EEF3F0]'
                                }`}
                              >
                                {peer.displayName}
                              </span>
                              <span className="text-[10px] font-mono-nums text-[#6E7D76] dark:text-[#9EB0A8] shrink-0">
                                {formatCompactListTime(conv.lastMessageAt)}
                              </span>
                            </div>
                            <div className="mt-0.5 flex items-center justify-between gap-2">
                              <p
                                className={`text-[11px] truncate ${
                                  isUnread
                                    ? 'font-medium text-[#18221E] dark:text-[#EEF3F0]'
                                    : 'text-[#52605A] dark:text-[#9EB0A8]'
                                }`}
                              >
                                {sentByMe ? 'Bạn: ' : ''}
                                {conv.lastMessageText || 'Chưa có tin nhắn'}
                              </p>
                              {isUnread && (
                                <span className="px-1.5 py-0.5 min-w-[18px] text-center rounded-full bg-[#4C7E6D] dark:bg-[#62B89A] text-white dark:text-[#111615] text-[10px] font-mono-nums font-semibold shrink-0">
                                  {peer.unread > 99 ? '99+' : peer.unread}
                                </span>
                              )}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="px-4 py-8 text-center">
                    <p className="text-xs font-medium text-[#52605A] dark:text-[#9EB0A8]">
                      {searchTerm.trim()
                        ? 'Không tìm thấy cuộc trò chuyện phù hợp.'
                        : 'Chưa có cuộc trò chuyện nào.'}
                    </p>
                    {!searchTerm.trim() && (
                      <p className="mt-1.5 text-[11px] text-[#6E7D76] dark:text-[#9EB0A8] leading-relaxed">
                        Chỉ những tài khoản đã nhắn tin mới hiển thị tại đây. Bạn có thể mở trang cá nhân của một người rồi nhấn Nhắn tin để bắt đầu.
                      </p>
                    )}
                  </div>
                )}
              </div>
            </aside>

            {/* Right Pane: Active 1-on-1 Real-Time Thread */}
            <section
              className={`${
                resolvedPeer ? 'flex' : 'hidden md:flex'
              } flex-1 min-w-0 h-full flex-col bg-white dark:bg-[#19201E]`}
            >
              {resolvedPeer ? (
                <>
                  {/* Thread Header */}
                  <div className="px-4 py-3 border-b border-[#DCE4DF] dark:border-[#2B3632] flex items-center justify-between gap-3 shrink-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => selectChatTarget(null)}
                        className="md:hidden w-9 h-9 flex items-center justify-center rounded-xl text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] shrink-0"
                        aria-label="Quay lại danh sách tin nhắn"
                      >
                        <ArrowLeft className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openPeerProfile(resolvedPeer.id)}
                        className="flex items-center gap-2.5 min-w-0 text-left group"
                      >
                        <span className="relative inline-flex shrink-0">
                          <UserAvatar
                            avatarId={resolvedPeer.avatarId}
                            name={resolvedPeer.displayName}
                            sizeClass="w-9 h-9"
                            thumb
                          />
                          <span
                            className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-white dark:ring-[#19201E] transition-colors ${
                              peerIsOnline
                                ? 'bg-[#3D9970] dark:bg-[#62B89A]'
                                : 'bg-[#A6B2AC] dark:bg-[#5E6D66]'
                            }`}
                            aria-hidden="true"
                          />
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#18221E] dark:text-[#EEF3F0] truncate group-hover:underline">
                            {resolvedPeer.displayName}
                          </p>
                          <p
                            className={`text-[11px] flex items-center gap-1.5 transition-colors ${
                              peerIsOnline
                                ? 'text-[#3D9970] dark:text-[#62B89A]'
                                : 'text-[#6E7D76] dark:text-[#9EB0A8]'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full shrink-0 transition-colors ${
                                peerIsOnline
                                  ? 'bg-[#3D9970] dark:bg-[#62B89A]'
                                  : 'bg-[#A6B2AC] dark:bg-[#5E6D66]'
                              }`}
                            />
                            <span>{peerStatusLabel}</span>
                          </p>
                        </div>
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openPeerProfile(resolvedPeer.id)}
                        className="px-3 py-1.5 min-h-[36px] rounded-xl border border-[#DCE4DF] dark:border-[#2B3632] text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                      >
                        <UserIcon className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />
                        <span className="hidden sm:inline">Trang cá nhân</span>
                      </button>
                      <button
                        type="button"
                        onClick={closeMessages}
                        className="w-9 h-9 flex items-center justify-center rounded-xl text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] transition-colors"
                        aria-label="Đóng hộp tin nhắn"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Messages Feed */}
                  <div className="flex-1 overflow-y-auto overscroll-contain px-4 sm:px-5 py-4 space-y-2.5 bg-[#FAFBF9]/60 dark:bg-[#141A18]/50">
                    {loadingMessages ? (
                      <div className="h-full flex items-center justify-center">
                        <p className="text-xs text-[#6E7D76] dark:text-[#9EB0A8]">
                          Đang tải cuộc trò chuyện...
                        </p>
                      </div>
                    ) : messages.length === 0 ? (
                      <div className="h-full flex flex-col items-center justify-center text-center px-6">
                        <UserAvatar
                          avatarId={resolvedPeer.avatarId}
                          name={resolvedPeer.displayName}
                          sizeClass="w-16 h-16"
                          thumb={false}
                        />
                        <p className="mt-4 font-serif-display text-xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                          {resolvedPeer.displayName}
                        </p>
                        <p className="mt-1.5 text-xs text-[#52605A] dark:text-[#9EB0A8] max-w-xs leading-relaxed">
                          Gửi một lời chào nhẹ nhàng để bắt đầu cuộc trò chuyện riêng tư giữa hai bạn.
                        </p>
                      </div>
                    ) : (
                      messages.map((msg, idx) => {
                        const isMine = msg.senderId === user.id;
                        const isLatest = idx === messages.length - 1;
                        const dayLabel = formatDayLabel(msg.createdAt);
                        const prevDayLabel =
                          idx > 0 ? formatDayLabel(messages[idx - 1].createdAt) : '';
                        const showDayDivider = idx === 0 || dayLabel !== prevDayLabel;

                        return (
                          <React.Fragment key={msg.id}>
                            {showDayDivider && dayLabel && (
                              <div className="py-2 flex items-center justify-center">
                                <span className="px-2.5 py-0.5 rounded-full bg-[#EBF0ED] dark:bg-[#222B28] text-[10px] font-medium text-[#52605A] dark:text-[#9EB0A8]">
                                  {dayLabel}
                                </span>
                              </div>
                            )}
                            <div
                              className={`group flex items-end gap-1.5 ${
                                isMine ? 'justify-end' : 'justify-start'
                              }`}
                            >
                              {isMine && !msg.isRecalled && (
                                <div className="flex items-center gap-0.5 opacity-80 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 transition-opacity shrink-0">
                                  <button
                                    type="button"
                                    disabled={recallingId === msg.id}
                                    onClick={() => handleRecall(msg, isLatest)}
                                    title="Thu hồi tin nhắn"
                                    aria-label="Thu hồi tin nhắn"
                                    className="p-1.5 rounded-lg text-[#6E7D76] hover:text-[#B55654] hover:bg-[#FDF5F4] dark:hover:bg-[#332020] transition-colors"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setReplyingTo(msg);
                                      inputRef.current?.focus();
                                    }}
                                    title="Trả lời"
                                    aria-label="Trả lời tin nhắn"
                                    className="p-1.5 rounded-lg text-[#6E7D76] hover:text-[#4C7E6D] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] transition-colors"
                                  >
                                    <Reply className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              )}

                              <div
                                className={`max-w-[78%] sm:max-w-[70%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                                  msg.isRecalled
                                    ? 'border border-dashed border-[#DCE4DF] dark:border-[#2B3632] text-[#6E7D76] dark:text-[#9EB0A8] italic bg-transparent'
                                    : isMine
                                      ? 'site-btn-primary rounded-br-md shadow-xs'
                                      : 'bg-white dark:bg-[#222B28] border border-[#DCE4DF] dark:border-[#2B3632] text-[#18221E] dark:text-[#EEF3F0] rounded-bl-md shadow-2xs'
                                }`}
                              >
                                {msg.replyToPreview && !msg.isRecalled && (
                                  <div
                                    className={`mb-1.5 pl-2 border-l-2 text-[11px] line-clamp-2 ${
                                      isMine
                                        ? 'border-white/50 text-white/85'
                                        : 'border-[#4C7E6D] dark:border-[#62B89A] text-[#52605A] dark:text-[#9EB0A8]'
                                    }`}
                                  >
                                    {msg.replyToPreview}
                                  </div>
                                )}
                                <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                                <p
                                  className={`mt-1 text-[10px] font-mono-nums ${
                                    msg.isRecalled
                                      ? 'text-[#6E7D76] dark:text-[#9EB0A8]'
                                      : isMine
                                        ? 'text-white/75 text-right'
                                        : 'text-[#6E7D76] dark:text-[#9EB0A8]'
                                  }`}
                                >
                                  {formatMessageTime(msg.createdAt)}
                                </p>
                              </div>

                              {!isMine && !msg.isRecalled && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReplyingTo(msg);
                                    inputRef.current?.focus();
                                  }}
                                  title="Trả lời"
                                  aria-label="Trả lời tin nhắn"
                                  className="p-1.5 rounded-lg text-[#6E7D76] opacity-80 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 hover:text-[#4C7E6D] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] transition-all shrink-0"
                                >
                                  <Reply className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </React.Fragment>
                        );
                      })
                    )}
                    <div ref={threadEndRef} />
                  </div>

                  {/* Composer */}
                  <form
                    onSubmit={handleSend}
                    className="border-t border-[#DCE4DF] dark:border-[#2B3632] p-3 sm:p-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] bg-white dark:bg-[#19201E] space-y-2 shrink-0"
                  >
                    {replyingTo && (
                      <div className="px-3 py-1.5 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border border-[#DCE4DF] dark:border-[#2B3632] flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <span className="font-medium text-[#4C7E6D] dark:text-[#62B89A]">
                            Đang trả lời:{' '}
                          </span>
                          <span className="text-[#52605A] dark:text-[#9EB0A8] truncate">
                            {replyingTo.text}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setReplyingTo(null)}
                          className="p-1 rounded-lg text-[#6E7D76] hover:text-[#18221E] dark:hover:text-white shrink-0"
                          aria-label="Hủy trả lời"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}

                    <div className="flex items-end gap-2">
                      <textarea
                        ref={inputRef}
                        rows={1}
                        maxLength={2000}
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            void handleSend();
                          }
                        }}
                        placeholder={`Nhắn tin cho ${resolvedPeer.displayName}...`}
                        className="flex-1 min-w-0 max-h-28 px-3.5 py-2.5 min-h-[44px] rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border border-[#DCE4DF] dark:border-[#2B3632] text-sm text-[#18221E] dark:text-[#EEF3F0] placeholder:text-[#6E7D76] focus:outline-none focus:border-[#4C7E6D] resize-none"
                      />
                      <button
                        type="submit"
                        disabled={sending || !draft.trim()}
                        className="px-4 py-2.5 min-h-[44px] min-w-[44px] rounded-xl site-btn-primary text-xs font-medium inline-flex items-center justify-center gap-1.5 disabled:opacity-50 whitespace-nowrap shrink-0 active:scale-[0.98] transition-transform"
                        aria-label="Gửi tin nhắn"
                      >
                        <Send className="w-4 h-4" />
                        <span className="hidden sm:inline">
                          {sending ? 'Đang gửi' : 'Gửi'}
                        </span>
                      </button>
                    </div>
                    {draft.length > 1700 && (
                      <p className="text-[11px] font-mono-nums text-right text-[#6E7D76] dark:text-[#9EB0A8]">
                        {draft.length}/2000
                      </p>
                    )}
                  </form>
                </>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                  <div className="w-12 h-12 rounded-2xl bg-[#EAF2EE] dark:bg-[#1D2C27] text-[#4C7E6D] dark:text-[#62B89A] flex items-center justify-center mb-4">
                    <MessageSquare className="w-6 h-6" />
                  </div>
                  <h3 className="font-serif-display text-xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                    Trò chuyện riêng tư
                  </h3>
                  <p className="mt-2 text-xs text-[#52605A] dark:text-[#9EB0A8] max-w-xs leading-relaxed">
                    Chọn một cuộc trò chuyện bên trái, hoặc mở trang cá nhân của một người rồi nhấn Nhắn tin để bắt đầu trò chuyện.
                  </p>
                  <button
                    type="button"
                    onClick={closeMessages}
                    className="mt-6 px-4 py-2 min-h-[40px] rounded-xl border border-[#DCE4DF] dark:border-[#2B3632] text-xs font-medium text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]"
                  >
                    Đóng
                  </button>
                </div>
              )}
            </section>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
