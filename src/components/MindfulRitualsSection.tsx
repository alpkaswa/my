import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Pause,
  PenLine,
  Play,
  RotateCcw,
  Shuffle,
  Volume2,
  VolumeX,
  Wind,
  HeartHandshake,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { formatVietnameseDateFull, getTodayIsoDate } from '../lib/api';
import { getFriendlyFirebaseErrorMessage } from '../lib/firebase';
import { saveDiaryEntry } from '../lib/firebaseService';
import type { DiaryEntry } from '../shared/moods';

type BreathPatternId = '444' | '478' | '55';

interface BreathPhase {
  label: string;
  hint: string;
  seconds: number;
  targetScale: number;
}

const BREATH_PATTERNS: Record<
  BreathPatternId,
  { label: string; subtitle: string; phases: BreathPhase[] }
> = {
  '444': {
    label: 'Cân bằng 4-4-4',
    subtitle: 'Giúp ổn định tâm trí nhanh trong 1 phút',
    phases: [
      { label: 'Hít vào', hint: 'Nhẹ nhàng qua mũi', seconds: 4, targetScale: 1.24 },
      { label: 'Giữ nhẹ', hint: 'Thả lỏng vai và hàm', seconds: 4, targetScale: 1.24 },
      { label: 'Thở ra', hint: 'Chậm rãi và êm ái', seconds: 4, targetScale: 0.92 },
    ],
  },
  '478': {
    label: 'Thư giãn 4-7-8',
    subtitle: 'Phù hợp vào buổi tối hoặc khi thấy căng thẳng',
    phases: [
      { label: 'Hít vào', hint: 'Đầy lồng ngực thật êm', seconds: 4, targetScale: 1.24 },
      { label: 'Giữ hơi', hint: 'Lắng nghe cơ thể tĩnh lại', seconds: 7, targetScale: 1.24 },
      { label: 'Thở ra', hint: 'Thổi nhẹ mọi bận tâm', seconds: 8, targetScale: 0.92 },
    ],
  },
  '55': {
    label: 'Êm dịu 5-5',
    subtitle: 'Nhịp thở đều đặn, tự nhiên và dễ theo dõi',
    phases: [
      { label: 'Hít vào', hint: 'Chậm rãi đếm đến năm', seconds: 5, targetScale: 1.22 },
      { label: 'Thở ra', hint: 'Thả trôi suy nghĩ', seconds: 5, targetScale: 0.92 },
    ],
  },
};

interface GuestGratitudeItem {
  id: string;
  text: string;
  date: string;
}

const GUEST_GRATITUDE_KEY = 'gocrieng_guest_gratitude_v1';

function readGuestGratitudes(): GuestGratitudeItem[] {
  try {
    const raw = localStorage.getItem(GUEST_GRATITUDE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as GuestGratitudeItem[];
    return Array.isArray(parsed)
      ? parsed.filter((x) => x && typeof x.text === 'string' && typeof x.date === 'string')
      : [];
  } catch {
    return [];
  }
}

function playSoftBreathChime(freq: number): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.035, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.48);
    window.setTimeout(() => void ctx.close().catch(() => {}), 600);
  } catch {
    // Ignore autoplay / audio context restrictions
  }
}

export const MindfulRitualsSection = memo(function MindfulRitualsSection({
  hasCustomBg,
  recentEntries,
}: {
  hasCustomBg: boolean;
  recentEntries: DiaryEntry[];
}) {
  const { user, navigate, bumpCommunityVersion, showToast } = useApp();

  // Breathing State
  const [patternId, setPatternId] = useState<BreathPatternId>('444');
  const [running, setRunning] = useState(false);
  const [phaseIdx, setPhaseIdx] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(BREATH_PATTERNS['444'].phases[0].seconds);
  const [completedCycles, setCompletedCycles] = useState(0);
  const [chimeEnabled, setChimeEnabled] = useState(false);

  const pattern = BREATH_PATTERNS[patternId];
  const currentPhase = pattern.phases[phaseIdx] || pattern.phases[0];

  useEffect(() => {
    setRunning(false);
    setPhaseIdx(0);
    setSecondsLeft(BREATH_PATTERNS[patternId].phases[0].seconds);
    setCompletedCycles(0);
  }, [patternId]);

  const phaseIdxRef = useRef(phaseIdx);
  phaseIdxRef.current = phaseIdx;

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev > 1) return prev - 1;
        const nextIdx = (phaseIdxRef.current + 1) % pattern.phases.length;
        if (nextIdx === 0) {
          setCompletedCycles((c) => c + 1);
        }
        setPhaseIdx(nextIdx);
        if (chimeEnabled) {
          const freqs = [396, 432, 349.23];
          playSoftBreathChime(freqs[nextIdx % freqs.length]);
        }
        return pattern.phases[nextIdx].seconds;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [chimeEnabled, pattern.phases, running]);

  const handleToggleBreath = () => {
    if (!running && chimeEnabled) {
      playSoftBreathChime(396);
    }
    setRunning((v) => !v);
  };

  const handleResetBreath = () => {
    setRunning(false);
    setPhaseIdx(0);
    setSecondsLeft(pattern.phases[0].seconds);
    setCompletedCycles(0);
  };

  // Gratitude Jar State
  const [gratitudeInput, setGratitudeInput] = useState('');
  const [savingGratitude, setSavingGratitude] = useState(false);
  const [guestSlips, setGuestSlips] = useState<GuestGratitudeItem[]>(() => readGuestGratitudes());
  const [drawnSlip, setDrawnSlip] = useState<{ id: string; text: string; date: string } | null>(
    null
  );

  const memberGratitudes = useMemo(() => {
    return recentEntries
      .filter(
        (e) =>
          (e.moods.includes('grateful') ||
            e.tags.some((t) => t.toLowerCase().includes('biết ơn'))) &&
          e.content.trim().length > 0
      )
      .map((e) => ({
        id: e.id,
        text: e.content.trim(),
        date: e.entryDate,
      }));
  }, [recentEntries]);

  const allSlips = user ? memberGratitudes : guestSlips;

  const handleAddGratitude = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = gratitudeInput.trim();
    if (clean.length < 3) {
      showToast('Hãy viết ít nhất vài chữ về điều khiến bạn thấy biết ơn hôm nay.', 'info');
      return;
    }

    const today = getTodayIsoDate();
    if (!user) {
      const nextSlip: GuestGratitudeItem = {
        id: `guest-${Date.now()}`,
        text: clean,
        date: today,
      };
      const updated = [nextSlip, ...guestSlips].slice(0, 40);
      setGuestSlips(updated);
      try {
        localStorage.setItem(GUEST_GRATITUDE_KEY, JSON.stringify(updated));
      } catch {
        // Ignore storage error
      }
      setGratitudeInput('');
      setDrawnSlip(nextSlip);
      showToast('Đã thả một điều biết ơn vào hũ trên thiết bị này.', 'success');
      return;
    }

    setSavingGratitude(true);
    try {
      const saved = await saveDiaryEntry(user, {
        title: 'Điều biết ơn hôm nay',
        content: clean,
        entryDate: today,
        moods: ['grateful'],
        tags: ['Biết ơn'],
        images: [],
        visibility: 'private',
        isFavorite: false,
      });
      setGratitudeInput('');
      setDrawnSlip({ id: saved.id, text: saved.content.trim(), date: saved.entryDate });
      bumpCommunityVersion();
      showToast('Đã lưu điều biết ơn vào hũ kỷ niệm riêng tư.', 'success');
    } catch (err) {
      showToast(getFriendlyFirebaseErrorMessage(err, 'Không thể lưu điều biết ơn.'), 'error');
    } finally {
      setSavingGratitude(false);
    }
  };

  const handleDrawRandomSlip = useCallback(() => {
    if (allSlips.length === 0) return;
    const pool =
      drawnSlip && allSlips.length > 1
        ? allSlips.filter((s) => s.id !== drawnSlip.id)
        : allSlips;
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    setDrawnSlip(chosen);
  }, [allSlips, drawnSlip]);

  const circleScale = running ? currentPhase.targetScale : 1;

  return (
    <section
      aria-labelledby="mindful-rituals-heading"
      className={
        hasCustomBg
          ? 'site-paper-sheet rounded-2xl border p-5 sm:p-8'
          : 'pt-8 border-t site-hairline'
      }
    >
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2
            id="mindful-rituals-heading"
            className="font-serif-display text-2xl font-semibold text-[#18221E] dark:text-[#EEF3F0]"
          >
            Khoảnh khắc tĩnh tâm hôm nay
          </h2>
          <p className="mt-1 text-sm text-[#52605A] dark:text-[#9EB0A8]">
            Dành một phút điều hòa nhịp thở hoặc gửi lại một điều nhỏ khiến lòng thấy ấm áp.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Interactive Breathing Guide */}
        <div className="lg:col-span-6 rounded-2xl site-paper-sheet border p-5 sm:p-6 flex flex-col justify-between gap-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-2 text-xs font-medium text-[#4C7E6D] dark:text-[#62B89A]">
                <Wind className="w-4 h-4 shrink-0" />
                <span>Nhịp thở dẫn lối</span>
              </div>
              <p className="mt-1 text-xs text-[#52605A] dark:text-[#9EB0A8]">
                {pattern.subtitle}
              </p>
            </div>

            <button
              type="button"
              onClick={() => setChimeEnabled((v) => !v)}
              className={`p-2 min-w-[38px] min-h-[38px] rounded-xl border site-hairline flex items-center justify-center transition-colors ${
                chimeEnabled
                  ? 'bg-[#EAF2EE] dark:bg-[#1D2C27] text-[#4C7E6D] dark:text-[#62B89A]'
                  : 'text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]'
              }`}
              aria-label={chimeEnabled ? 'Tắt tiếng chuông chuyển nhịp' : 'Bật tiếng chuông nhẹ chuyển nhịp'}
              title={chimeEnabled ? 'Đang bật chuông nhẹ' : 'Bật chuông nhẹ chuyển nhịp'}
            >
              {chimeEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>
          </div>

          {/* Segmented Pattern Selector */}
          <div
            role="tablist"
            aria-label="Chọn nhịp thở"
            className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#EBF0ED] dark:bg-[#111615] border site-hairline"
          >
            {(Object.keys(BREATH_PATTERNS) as BreathPatternId[]).map((id) => {
              const active = patternId === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setPatternId(id)}
                  className={`relative px-2 py-2 min-h-[38px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap truncate ${
                    active
                      ? 'text-[#18221E] dark:text-[#EEF3F0]'
                      : 'text-[#52605A] dark:text-[#9EB0A8] hover:text-[#18221E] dark:hover:text-[#EEF3F0]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="mindful-breath-pill"
                      transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                      className="absolute inset-0 rounded-lg bg-white dark:bg-[#222B28] shadow-xs"
                    />
                  )}
                  <span className="relative z-10 truncate">{BREATH_PATTERNS[id].label}</span>
                </button>
              );
            })}
          </div>

          {/* Interactive 60fps Breathing Orb */}
          <div className="py-4 flex flex-col items-center justify-center text-center">
            <div className="relative w-44 h-44 flex items-center justify-center">
              <div
                aria-hidden="true"
                className="absolute inset-4 rounded-full bg-[#4C7E6D]/12 dark:bg-[#62B89A]/15 border border-[#4C7E6D]/25 dark:border-[#62B89A]/30 transition-transform ease-in-out will-change-transform"
                style={{
                  transform: `scale(${circleScale})`,
                  transitionDuration: `${running ? currentPhase.seconds * 900 : 350}ms`,
                }}
              />
              <div
                aria-hidden="true"
                className="absolute inset-8 rounded-full bg-[#EAF2EE] dark:bg-[#1D2C27] border border-[#4C7E6D]/20 dark:border-[#62B89A]/25 transition-transform ease-in-out will-change-transform"
                style={{
                  transform: `scale(${running ? 0.92 + (circleScale - 1) * 0.65 : 1})`,
                  transitionDuration: `${running ? currentPhase.seconds * 900 : 350}ms`,
                }}
              />
              <div className="relative z-10 px-3">
                <p className="font-serif-display text-lg font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                  {running ? currentPhase.label : 'Sẵn sàng'}
                </p>
                <p className="mt-0.5 text-2xl font-mono-nums font-semibold text-[#4C7E6D] dark:text-[#62B89A]">
                  {running ? `${secondsLeft}s` : `${pattern.phases[0].seconds}s`}
                </p>
                <p className="mt-1 text-[11px] text-[#52605A] dark:text-[#9EB0A8] max-w-[120px] leading-snug">
                  {running ? currentPhase.hint : 'Bấm bắt đầu để tập'}
                </p>
              </div>
            </div>

            <p className="mt-2 text-xs font-mono-nums text-[#6E7D76] dark:text-[#9EB0A8]">
              {completedCycles > 0
                ? `Đã hoàn thành ${completedCycles} chu kỳ tĩnh tâm`
                : 'Gợi ý: thử 3 chu kỳ nhẹ trước khi viết'}
            </p>
          </div>

          {/* Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-4 border-t site-hairline">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleToggleBreath}
                className="px-4 py-2.5 min-h-[42px] rounded-xl site-btn-primary text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                {running ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{running ? 'Tạm dừng' : 'Bắt đầu thở'}</span>
              </button>
              <button
                type="button"
                onClick={handleResetBreath}
                className="p-2.5 min-w-[42px] min-h-[42px] rounded-xl border site-hairline text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] flex items-center justify-center transition-colors"
                aria-label="Đặt lại nhịp thở"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() =>
                navigate('diary', {
                  prefillPrompt: {
                    title: 'Sau vài phút lắng lại',
                    content: 'Sau khi dành ít phút hít thở chậm lại, điều mình cảm nhận rõ nhất lúc này là ',
                    moods: ['peaceful'],
                    tags: ['Suy tư'],
                  },
                })
              }
              className="px-3.5 py-2.5 min-h-[42px] rounded-xl border site-hairline text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <PenLine className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />
              <span>Viết sau khi thở</span>
            </button>
          </div>
        </div>

        {/* Right: Daily Gratitude Jar */}
        <div className="lg:col-span-6 rounded-2xl site-paper-sheet border p-5 sm:p-6 flex flex-col justify-between gap-5">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2 text-xs font-medium text-[#4C7E6D] dark:text-[#62B89A]">
                <HeartHandshake className="w-4 h-4 shrink-0" />
                <span>Hũ điều biết ơn</span>
              </div>
              <span className="text-xs font-mono-nums text-[#6E7D76] dark:text-[#9EB0A8]">
                {allSlips.length} mảnh ghi chú
              </span>
            </div>

            <h3 className="mt-2 font-serif-display text-xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
              Gửi lại một điều nhỏ khiến hôm nay dễ chịu
            </h3>
            <p className="mt-1 text-xs text-[#52605A] dark:text-[#9EB0A8] leading-relaxed">
              {user
                ? 'Mỗi mảnh ghi chú sẽ được cất riêng tư trong Kỷ niệm để bạn mở lại vào những ngày mệt mỏi.'
                : 'Lưu tạm trên trình duyệt này — đăng nhập bằng Google để đồng bộ mãi mãi vào Kỷ niệm.'}
            </p>
          </div>

          <form onSubmit={handleAddGratitude} className="space-y-3">
            <textarea
              rows={3}
              maxLength={240}
              value={gratitudeInput}
              onChange={(e) => setGratitudeInput(e.target.value)}
              placeholder="Ví dụ: Sáng nay được uống ly trà ấm khi trời còn dịu mát..."
              aria-label="Nhập điều biết ơn hôm nay"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-sm text-[#18221E] dark:text-[#EEF3F0] placeholder:text-[#86948E] resize-none focus:outline-none focus:border-[#4C7E6D]"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-mono-nums text-[#6E7D76] dark:text-[#9EB0A8]">
                {gratitudeInput.length}/240 ký tự
              </span>
              <button
                type="submit"
                disabled={savingGratitude || gratitudeInput.trim().length < 3}
                className="px-4 py-2.5 min-h-[42px] rounded-xl site-btn-primary text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
              >
                <span>{savingGratitude ? 'Đang cất giữ...' : 'Gửi vào hũ'}</span>
              </button>
            </div>
          </form>

          {/* Random Gratitude Draw Box */}
          <div className="pt-4 border-t site-hairline space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#52605A] dark:text-[#9EB0A8]">
                Mở lại ký ức tích cực
              </span>
              <button
                type="button"
                disabled={allSlips.length === 0}
                onClick={handleDrawRandomSlip}
                className="px-3.5 py-2 min-h-[38px] rounded-xl border site-hairline text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] inline-flex items-center gap-1.5 disabled:opacity-45 transition-colors whitespace-nowrap"
              >
                <Shuffle className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />
                <span>{drawnSlip ? 'Rút mảnh khác' : 'Rút một mảnh giấy cũ'}</span>
              </button>
            </div>

            <AnimatePresence mode="wait" initial={false}>
              {drawnSlip ? (
                <motion.div
                  key={drawnSlip.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4, transition: { duration: 0.1 } }}
                  transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                  className="rounded-xl bg-[#F6F8F7] dark:bg-[#141A18] border site-hairline p-4 space-y-1.5"
                >
                  <p className="text-[11px] font-mono-nums text-[#6E7D76] dark:text-[#9EB0A8]">
                    {formatVietnameseDateFull(drawnSlip.date)}
                  </p>
                  <p className="font-serif-display italic text-sm sm:text-base text-[#18221E] dark:text-[#EEF3F0] leading-relaxed">
                    “{drawnSlip.text}”
                  </p>
                </motion.div>
              ) : (
                <motion.div
                  key="empty-drawn-slip"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0, transition: { duration: 0.1 } }}
                  transition={{ duration: 0.18 }}
                  className="rounded-xl bg-[#F6F8F7]/70 dark:bg-[#141A18]/70 border site-hairline p-4 text-xs text-[#6E7D76] dark:text-[#9EB0A8]"
                >
                  {allSlips.length > 0
                    ? `Bạn đang có ${allSlips.length} mảnh ghi chú biết ơn. Bấm rút ngẫu nhiên để đọc lại một kỷ niệm đẹp.`
                    : 'Hũ ghi chú đang chờ mảnh giấy đầu tiên của bạn hôm nay.'}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </section>
  );
});
