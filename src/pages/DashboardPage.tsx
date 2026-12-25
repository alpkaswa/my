import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronLeft,
  ChevronRight,
  PenLine,
  BookOpen,
  Calendar as CalendarIcon,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useApp } from '../contexts/AppContext';
import { formatVietnameseDateFull, getTodayIsoDate } from '../lib/api';
import { computeDashboardOverview, type DashboardOverviewData } from '../lib/firebaseService';
import { MOOD_MAP, type MoodId } from '../shared/moods';
import { RefreshButton } from '../components/RefreshButton';
import { NumberTicker } from '../components/ui/NumberTicker';

interface TrendPoint {
  date: string;
  label: string;
  avgValence: number | null;
  primaryMood: MoodId | null;
  entryCount: number;
}

type DashboardResponse = DashboardOverviewData;

function MoodTrendTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: TrendPoint }>;
}) {
  if (!active || !payload?.length || !payload[0]?.payload) return null;
  const pt = payload[0].payload;
  const moodDef = pt.primaryMood ? MOOD_MAP[pt.primaryMood] : null;
  return (
    <div className="rounded-xl bg-white/98 dark:bg-[#19201E]/98 border border-[#DCE4DF] dark:border-[#2B3632] shadow-lg shadow-black/8 dark:shadow-black/35 px-3 py-2 text-xs">
      <p className="font-mono-nums font-medium text-[#18221E] dark:text-[#EEF3F0]">
        {pt.label}
      </p>
      <p className="mt-0.5 text-[#52605A] dark:text-[#9EB0A8] flex items-center gap-1.5">
        <span>
          {moodDef ? `${moodDef.emoji} ${moodDef.label}` : 'Chưa ghi nhận'}
        </span>
        <span aria-hidden="true">·</span>
        <span className="font-mono-nums text-[#4C7E6D] dark:text-[#62B89A] font-medium">
          {pt.entryCount} bài
        </span>
      </p>
    </div>
  );
}

function MonthlyCountTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: { label: string; count: number } }>;
}) {
  if (!active || !payload?.length || !payload[0]?.payload) return null;
  const item = payload[0].payload;
  return (
    <div className="rounded-xl bg-white/98 dark:bg-[#19201E]/98 border border-[#DCE4DF] dark:border-[#2B3632] shadow-lg shadow-black/8 dark:shadow-black/35 px-3 py-2 text-xs">
      <p className="font-medium text-[#18221E] dark:text-[#EEF3F0]">
        Tháng {item.label.replace(/^T/i, '')}
      </p>
      <p className="mt-0.5 font-mono-nums text-[#4C7E6D] dark:text-[#62B89A] font-medium">
        {item.count} bài viết
      </p>
    </div>
  );
}

function MoodTrendRechart({ series }: { series: TrendPoint[] }) {
  const xInterval = series.length > 12 ? Math.max(1, Math.floor(series.length / 6)) : 0;

  return (
    <div className="w-full h-[220px]" role="img" aria-label="Biểu đồ xu hướng tâm trạng">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={series} margin={{ top: 12, right: 12, left: -4, bottom: 2 }}>
          <defs>
            <linearGradient id="moodTrendAreaFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--accent-sage-deep)" stopOpacity={0.22} />
              <stop offset="100%" stopColor="var(--accent-sage-deep)" stopOpacity={0.01} />
            </linearGradient>
          </defs>
          <CartesianGrid
            strokeDasharray="4 4"
            vertical={false}
            stroke="var(--border-hairline)"
          />
          <XAxis
            dataKey="label"
            interval={xInterval}
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            tick={{ fontSize: 11, fill: 'var(--text-secondary)' }}
          />
          <YAxis
            domain={[1, 5]}
            ticks={[1, 3, 5]}
            width={66}
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 11, fill: 'var(--text-secondary)' }}
            tickFormatter={(v: number) =>
              v === 5 ? 'Rất vui' : v === 3 ? 'Cân bằng' : v === 1 ? 'Trầm lắng' : ''
            }
          />
          <Tooltip
            cursor={{ stroke: 'var(--border-hairline)', strokeDasharray: '3 3' }}
            content={<MoodTrendTooltip />}
          />
          <Area
            type="monotone"
            dataKey="avgValence"
            connectNulls
            stroke="var(--accent-sage-deep)"
            strokeWidth={2.25}
            fill="url(#moodTrendAreaFill)"
            isAnimationActive={false}
            dot={(dotProps) => {
              const { cx, cy, payload } = dotProps;
              if (typeof cx !== 'number' || typeof cy !== 'number' || payload?.avgValence === null) {
                return <g key={`empty-${payload?.date ?? cx}`} />;
              }
              const moodColor =
                payload?.primaryMood && MOOD_MAP[payload.primaryMood as MoodId]
                  ? MOOD_MAP[payload.primaryMood as MoodId].dotColor
                  : '#4C7E6D';
              return (
                <circle
                  key={`dot-${payload.date}`}
                  cx={cx}
                  cy={cy}
                  r={4.5}
                  fill={moodColor}
                  stroke="var(--bg-surface)"
                  strokeWidth={2}
                />
              );
            }}
            activeDot={{
              r: 6,
              fill: 'var(--accent-sage-deep)',
              stroke: 'var(--bg-surface)',
              strokeWidth: 2,
            }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function DashboardPage() {
  const { user, navigate, communityVersion, showToast } = useApp();

  const [range, setRange] = useState<'day' | 'week' | 'month' | 'year'>('month');
  const [selectedMonth, setSelectedMonth] = useState(() => getTodayIsoDate().slice(0, 7));
  const [trendMode, setTrendMode] = useState<'7' | '30'>('7');
  const [selectedDay, setSelectedDay] = useState<string | null>(getTodayIsoDate());

  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadDashboard = useCallback(
    async (opts?: { throwOnError?: boolean }) => {
      if (!user) {
        setLoading(false);
        return;
      }
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await computeDashboardOverview(user.id, range, selectedMonth);
        setData(res);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Không thể tải dữ liệu thống kê.';
        setErrorMsg(msg);
        if (opts?.throwOnError) throw err;
        showToast(msg, 'error');
      } finally {
        setLoading(false);
      }
    },
    [range, selectedMonth, showToast, user]
  );

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard, communityVersion]);

  const shiftMonth = (delta: number) => {
    const [y, m] = selectedMonth.split('-').map(Number);
    const dt = new Date(y, m - 1 + delta, 1);
    const nextYm = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    setSelectedMonth(nextYm);
    setSelectedDay(null);
  };

  const rangeLabels: { id: 'day' | 'week' | 'month' | 'year'; label: string }[] = [
    { id: 'day', label: 'Hôm nay' },
    { id: 'week', label: 'Tuần qua' },
    { id: 'month', label: 'Tháng qua' },
    { id: 'year', label: 'Năm nay' },
  ];

  // Build monthly calendar grid
  const [calYear, calMonth] = selectedMonth.split('-').map(Number);
  const daysInMonth = new Date(calYear, calMonth, 0).getDate();
  const firstWeekdayRaw = new Date(calYear, calMonth - 1, 1).getDay(); // 0 = Sun
  const mondayStartOffset = (firstWeekdayRaw + 6) % 7; // Mon=0..Sun=6
  const monthHeading = new Date(calYear, calMonth - 1, 1).toLocaleDateString('vi-VN', {
    month: 'long',
    year: 'numeric',
  });

  const activeTrendSeries =
    data && trendMode === '7' ? data.trend7Days : data ? data.trend30Days : [];

  const maxMoodCount = data
    ? Math.max(1, ...data.moodDistribution.map((m) => m.count))
    : 1;

  const selectedDayInfo =
    data && selectedDay ? data.calendarDays[selectedDay] ?? null : null;

  const joyfulCount = data
    ? data.moodDistribution
        .filter((m) => ['joyful', 'happy', 'peaceful', 'grateful'].includes(m.id))
        .reduce((s, m) => s + m.count, 0)
    : 0;
  const heavyCount = data
    ? data.moodDistribution
        .filter((m) => ['sad', 'hurt', 'angry', 'anxious', 'tired', 'lonely'].includes(m.id))
        .reduce((s, m) => s + m.count, 0)
    : 0;

  return (
    <div className="space-y-8">
      {/* Header + Time Range Filter */}
      <div className="pb-6 border-b site-hairline flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif-display text-3xl sm:text-4xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
            Theo dõi cảm xúc & thói quen
          </h1>
          <p className="mt-2 text-sm sm:text-base text-[#52605A] dark:text-[#9EB0A8]">
            Thống kê từ các bài nhật ký và bản ghi âm của bạn.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
          <RefreshButton
            compact
            onRefresh={() => loadDashboard({ throwOnError: true })}
            ariaLabel="Làm mới thống kê cảm xúc"
          />
          <div className="flex items-center gap-1 p-1 bg-[#EBF0ED] dark:bg-[#222B28] rounded-xl overflow-x-auto no-scrollbar flex-1 sm:flex-initial">
            {rangeLabels.map((item) => {
              const active = range === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setRange(item.id)}
                  className={`relative flex-1 sm:flex-initial text-center px-3 sm:px-3.5 py-2 min-h-[38px] text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                    active
                      ? 'text-[#18221E] dark:text-[#EEF3F0]'
                      : 'text-[#52605A] dark:text-[#9EB0A8] hover:text-[#18221E] dark:hover:text-[#EEF3F0]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="dashboard-range-pill"
                      transition={{ type: 'spring', stiffness: 520, damping: 42, mass: 0.8 }}
                      className="absolute inset-0 rounded-lg bg-white dark:bg-[#19201E] shadow-xs"
                    />
                  )}
                  <span className="relative z-10">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Unified Architectural 5-Metric Strip */}
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={loading && !data ? 'loading' : errorMsg && !data ? 'error' : data ? `range-${range}` : 'empty'}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4, transition: { duration: 0.1 } }}
          transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
          className="space-y-8"
        >
      {loading && !data ? (
        <div className="h-28 rounded-2xl site-paper-sheet border animate-pulse" />
      ) : errorMsg && !data ? (
        <div className="site-paper-sheet rounded-2xl border p-8 text-center space-y-3">
          <p className="text-sm text-[#B55654] dark:text-[#E58E87]">{errorMsg}</p>
          <button
            type="button"
            onClick={() => void loadDashboard()}
            className="px-4 py-2 min-h-[40px] rounded-xl site-btn-primary text-xs font-medium"
          >
            Thử tải lại
          </button>
        </div>
      ) : data ? (
        <>
          <section className="grid grid-cols-2 sm:grid-cols-6 lg:grid-cols-5 gap-px bg-[#DCE4DF] dark:bg-[#2B3632] rounded-2xl border site-hairline overflow-hidden shadow-xs">
            <div className="sm:col-span-2 lg:col-span-1 bg-[var(--bg-surface)] dark:bg-[#19201E] p-4 sm:p-5 lg:p-6">
              <p className="text-xs text-[#52605A] dark:text-[#9EB0A8]">Tổng bài nhật ký</p>
              <p className="mt-2 font-mono-nums text-2xl sm:text-3xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                <NumberTicker value={data.summary.totalEntries} />
              </p>
              <p className="mt-1 text-[11px] text-[#6E7D76] dark:text-[#9EB0A8] font-mono-nums">
                Tất cả: {data.summary.totalAllEntries} bài
              </p>
            </div>

            <div className="sm:col-span-2 lg:col-span-1 bg-[var(--bg-surface)] dark:bg-[#19201E] p-4 sm:p-5 lg:p-6">
              <p className="text-xs text-[#52605A] dark:text-[#9EB0A8]">Ngày ghi cảm xúc</p>
              <p className="mt-2 font-mono-nums text-2xl sm:text-3xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                <NumberTicker value={data.summary.moodLoggedDays} />
              </p>
              <p className="mt-1 text-[11px] text-[#6E7D76] dark:text-[#9EB0A8]">Trong khoảng đã chọn</p>
            </div>

            <div className="sm:col-span-2 lg:col-span-1 bg-[var(--bg-surface)] dark:bg-[#19201E] p-4 sm:p-5 lg:p-6">
              <p className="text-xs text-[#52605A] dark:text-[#9EB0A8]">Số bản ghi âm</p>
              <p className="mt-2 font-mono-nums text-2xl sm:text-3xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                <NumberTicker value={data.summary.voiceCount} />
              </p>
              <p className="mt-1 text-[11px] text-[#6E7D76] dark:text-[#9EB0A8]">Bản ghi âm riêng tư</p>
            </div>

            <div className="sm:col-span-3 lg:col-span-1 bg-[var(--bg-surface)] dark:bg-[#19201E] p-4 sm:p-5 lg:p-6">
              <p className="text-xs text-[#52605A] dark:text-[#9EB0A8]">Chuỗi ngày liên tiếp</p>
              <p className="mt-2 font-mono-nums text-2xl sm:text-3xl font-semibold text-[#4C7E6D] dark:text-[#62B89A]">
                <NumberTicker value={data.summary.streakDays} />
              </p>
              <p className="mt-1 text-[11px] text-[#6E7D76] dark:text-[#9EB0A8]">Ngày viết đều đặn</p>
            </div>

            <div className="col-span-2 sm:col-span-3 lg:col-span-1 bg-[var(--bg-surface)] dark:bg-[#19201E] p-4 sm:p-5 lg:p-6">
              <p className="text-xs text-[#52605A] dark:text-[#9EB0A8]">Tổng số từ đã viết</p>
              <p className="mt-2 font-mono-nums text-2xl sm:text-3xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                <NumberTicker value={data.summary.totalWords} />
              </p>
              <p className="mt-1 text-[11px] text-[#6E7D76] dark:text-[#9EB0A8]">Tổng số từ</p>
            </div>
          </section>

          {/* Charts Row: Trend + Distribution */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8">
            {/* 7-day / 30-day Mood Trend */}
            <div className="lg:col-span-7 site-paper-sheet rounded-2xl border p-4 sm:p-6 lg:p-7">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <h2 className="font-serif-display text-xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                    Biểu đồ tâm trạng
                  </h2>
                  <p className="mt-0.5 text-xs text-[#52605A] dark:text-[#9EB0A8]">
                    Di chuột hoặc chạm vào điểm trên biểu đồ để xem chi tiết từng ngày
                  </p>
                </div>

                <div className="flex items-center gap-1 p-1 bg-[#EBF0ED] dark:bg-[#222B28] rounded-xl">
                  {(
                    [
                      { id: '7' as const, label: '7 ngày' },
                      { id: '30' as const, label: '30 ngày' },
                    ] as const
                  ).map((opt) => {
                    const active = trendMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setTrendMode(opt.id)}
                        className={`relative px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                          active
                            ? 'text-[#18221E] dark:text-[#EEF3F0]'
                            : 'text-[#52605A] dark:text-[#9EB0A8] hover:text-[#18221E] dark:hover:text-[#EEF3F0]'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="dashboard-trend-pill"
                            transition={{ type: 'spring', stiffness: 520, damping: 42, mass: 0.8 }}
                            className="absolute inset-0 rounded-lg bg-white dark:bg-[#19201E] shadow-xs"
                          />
                        )}
                        <span className="relative z-10">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={trendMode}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, transition: { duration: 0.08 } }}
                  transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                >
                  <MoodTrendRechart series={activeTrendSeries} />
                </motion.div>
              </AnimatePresence>

              <div className="mt-4 pt-4 border-t site-hairline flex flex-wrap items-center justify-between gap-4 text-xs text-[#52605A] dark:text-[#9EB0A8]">
                <span>
                  Cảm xúc tích cực & bình yên:{' '}
                  <strong className="font-mono-nums text-[#4C7E6D] dark:text-[#62B89A]">
                    {joyfulCount} lượt
                  </strong>
                </span>
                <span>
                  Ngày buồn, lo lắng hoặc mệt mỏi:{' '}
                  <strong className="font-mono-nums text-[#18221E] dark:text-[#EEF3F0]">
                    {heavyCount} lượt
                  </strong>
                </span>
              </div>
            </div>

            {/* Emotion Distribution */}
            <div className="lg:col-span-5 site-paper-sheet site-card-hover rounded-2xl border p-4 sm:p-6 lg:p-7">
              <h2 className="font-serif-display text-xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                Phân bố cảm xúc
              </h2>
              <p className="mt-0.5 text-xs text-[#52605A] dark:text-[#9EB0A8] mb-5">
                Tần suất 11 trạng thái cảm xúc bạn đã ghi nhận
              </p>

              <div className="space-y-3">
                {data.moodDistribution.map((m) => (
                  <div key={m.id} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[#18221E] dark:text-[#EEF3F0] flex items-center gap-2">
                        <span aria-hidden="true">{m.emoji}</span>
                        <span>{m.label}</span>
                      </span>
                      <span className="font-mono-nums text-[#52605A] dark:text-[#9EB0A8]">
                        {m.count}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[#EBF0ED] dark:bg-[#222B28] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-[width] duration-200 ease-out"
                        style={{
                          width: `${m.count === 0 ? 0 : Math.max(6, (m.count / maxMoodCount) * 100)}%`,
                          backgroundColor: m.dotColor,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Monthly Mood Calendar + Selected Day Drawer */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8">
            <div className="lg:col-span-7 site-paper-sheet rounded-2xl border p-4 sm:p-6 lg:p-7">
              <div className="flex items-center justify-between gap-4 mb-5">
                <div>
                  <h2 className="font-serif-display text-xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                    Lịch cảm xúc
                  </h2>
                  <p className="text-xs text-[#52605A] dark:text-[#9EB0A8] capitalize mt-0.5">
                    {monthHeading} · Nhấn vào ngày để xem lại nhật ký
                  </p>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => shiftMonth(-1)}
                    className="w-10 h-10 rounded-xl border site-hairline flex items-center justify-center text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] transition-colors"
                    aria-label="Tháng trước"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => shiftMonth(1)}
                    className="w-10 h-10 rounded-xl border site-hairline flex items-center justify-center text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] transition-colors"
                    aria-label="Tháng sau"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-7 gap-1 sm:gap-1.5 text-center text-[11px] font-medium text-[#52605A] dark:text-[#9EB0A8] mb-2">
                {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((w) => (
                  <div key={w} className="py-1">
                    {w}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
                {Array.from({ length: mondayStartOffset }).map((_, i) => (
                  <div key={`empty-${i}`} className="aspect-square" />
                ))}
                {Array.from({ length: daysInMonth }).map((_, idx) => {
                  const dayNum = idx + 1;
                  const dateStr = `${selectedMonth}-${String(dayNum).padStart(2, '0')}`;
                  const info = data.calendarDays[dateStr];
                  const primaryMood = info?.moods[0];
                  const moodDef = primaryMood ? MOOD_MAP[primaryMood] : null;
                  const isSelected = selectedDay === dateStr;

                  return (
                    <button
                      key={dateStr}
                      type="button"
                      onClick={() => setSelectedDay(dateStr)}
                      style={
                        moodDef && !isSelected
                          ? {
                              backgroundColor: `color-mix(in srgb, ${moodDef.dotColor} 9%, var(--bg-surface))`,
                            }
                          : undefined
                      }
                      className={`aspect-square rounded-xl border flex flex-col items-center justify-center gap-0.5 transition-[border-color,background-color,box-shadow,transform] duration-150 active:scale-[0.97] ${
                        isSelected
                          ? 'border-[#4C7E6D] ring-2 ring-[#4C7E6D]/30 bg-[#EAF2EE]/70 dark:bg-[#1D2C27]'
                          : 'site-hairline hover:border-[#4C7E6D]/50'
                      } ${
                        info
                          ? 'text-[#18221E] dark:text-[#EEF3F0]'
                          : 'bg-transparent text-[#52605A] dark:text-[#9EB0A8]'
                      }`}
                    >
                      <span className="text-[11px] font-mono-nums">{dayNum}</span>
                      {moodDef ? (
                        <span className="text-sm leading-none" aria-label={moodDef.label}>
                          {moodDef.emoji}
                        </span>
                      ) : info ? (
                        <span className="w-1.5 h-1.5 rounded-full bg-[#4C7E6D] dark:bg-[#62B89A]" />
                      ) : (
                        <span className="h-3.5" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Selected Day Details */}
            <div className="lg:col-span-5 site-paper-sheet rounded-2xl border p-4 sm:p-6 lg:p-7 flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2 text-xs text-[#52605A] dark:text-[#9EB0A8]">
                  <CalendarIcon className="w-4 h-4 text-[#4C7E6D] dark:text-[#62B89A]" />
                  <span>{selectedDay ? formatVietnameseDateFull(selectedDay) : 'Chọn một ngày'}</span>
                </div>

                <h3 className="mt-2 font-serif-display text-xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                  Nhật ký ngày đã chọn
                </h3>

                {!selectedDay ? (
                  <p className="mt-4 text-sm text-[#52605A] dark:text-[#9EB0A8]">
                    Hãy chạm vào một ô trên lịch để xem lại cảm xúc và bài viết trong ngày hôm đó.
                  </p>
                ) : !selectedDayInfo ? (
                  <div className="mt-6 py-6 text-center rounded-2xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline px-4">
                    <p className="text-sm text-[#52605A] dark:text-[#9EB0A8]">
                      Bạn chưa ghi lại nhật ký hay cảm xúc nào trong ngày này.
                    </p>
                    <button
                      type="button"
                      onClick={() => navigate('diary', { prefillDate: selectedDay })}
                      className="mt-4 px-4 py-2.5 min-h-[42px] rounded-xl site-btn-primary text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <PenLine className="w-3.5 h-3.5" />
                      <span>Viết bổ sung cho ngày này</span>
                    </button>
                  </div>
                ) : (
                  <div className="mt-4 space-y-4">
                    {selectedDayInfo.moods.length > 0 && (
                      <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-[#18221E] dark:text-[#EEF3F0]">
                        {selectedDayInfo.moods.map((m) => (
                          <span key={m}>
                            {MOOD_MAP[m]?.emoji} {MOOD_MAP[m]?.label}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="divide-y site-hairline">
                      {selectedDayInfo.entries.map((e) => (
                        <div key={e.id} className="py-3 first:pt-0">
                          <div className="flex items-start justify-between gap-2">
                            <h4 className="font-serif-display text-base font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                              {e.title || 'Trang nhật ký không tiêu đề'}
                            </h4>
                            <button
                              type="button"
                              onClick={() => navigate('diary', { editEntryId: e.id })}
                              className="text-xs font-medium text-[#4C7E6D] dark:text-[#62B89A] hover:underline shrink-0"
                            >
                              Mở
                            </button>
                          </div>
                          <p className="mt-1 text-xs text-[#52605A] dark:text-[#9EB0A8] line-clamp-3 leading-relaxed">
                            {e.content}
                          </p>
                        </div>
                      ))}

                      {selectedDayInfo.voices.map((v) => (
                        <div key={v.id} className="py-3">
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-xs font-medium text-[#4C7E6D] dark:text-[#62B89A]">
                              Bản ghi âm · {v.title}
                            </p>
                            <button
                              type="button"
                              onClick={() => navigate('voice')}
                              className="text-xs font-medium text-[#4C7E6D] dark:text-[#62B89A] hover:underline shrink-0"
                            >
                              Mở Ghi âm
                            </button>
                          </div>
                          {v.transcript && (
                            <p className="mt-1 text-xs text-[#52605A] dark:text-[#9EB0A8] line-clamp-2">
                              {v.transcript}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {selectedDay && selectedDayInfo && (
                <button
                  type="button"
                  onClick={() => navigate('diary', { prefillDate: selectedDay })}
                  className="mt-6 w-full py-2.5 min-h-[42px] rounded-xl border site-hairline text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>Viết thêm cho ngày này</span>
                </button>
              )}
            </div>
          </section>

          {/* Habit Tracking Section */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8">
            {/* Writing Hours & Unlogged Days */}
            <div className="lg:col-span-5 site-paper-sheet rounded-2xl border p-4 sm:p-6 lg:p-7 space-y-6">
              <div>
                <h2 className="font-serif-display text-xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                  Thời gian thường viết
                </h2>
                <p className="mt-0.5 text-xs text-[#52605A] dark:text-[#9EB0A8]">
                  Khung giờ bạn hay viết nhất
                </p>
                <div className="mt-4 space-y-2.5">
                  {data.habits.timeBuckets.map((b) => (
                    <div key={b.id} className="flex items-center justify-between text-xs py-1.5 border-b site-hairline last:border-0">
                      <span className="text-[#18221E] dark:text-[#EEF3F0]">{b.label}</span>
                      <span className="font-mono-nums font-medium text-[#4C7E6D] dark:text-[#62B89A]">
                        {b.count} bài
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-4 border-t site-hairline">
                <h3 className="text-sm font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                  Ngày chưa ghi cảm xúc trong tháng ({data.unloggedDaysInMonth.length} ngày)
                </h3>
                {data.unloggedDaysInMonth.length === 0 ? (
                  <p className="mt-2 text-xs text-[#4C7E6D] dark:text-[#62B89A]">
                    Bạn đã ghi nhật ký đủ tất cả các ngày từ đầu tháng đến nay.
                  </p>
                ) : (
                  <div className="mt-2.5 flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                    {data.unloggedDaysInMonth.slice(0, 18).map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => navigate('diary', { prefillDate: d })}
                        className="px-2.5 py-1 rounded-lg bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-[11px] font-mono-nums text-[#52605A] dark:text-[#9EB0A8] hover:border-[#4C7E6D] hover:text-[#18221E] dark:hover:text-[#EEF3F0] transition-colors"
                      >
                        {d.slice(8)}/{d.slice(5, 7)}
                      </button>
                    ))}
                    {data.unloggedDaysInMonth.length > 18 && (
                      <span className="text-[11px] text-[#52605A] dark:text-[#9EB0A8] self-center px-1">
                        +{data.unloggedDaysInMonth.length - 18} ngày khác
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Monthly Entries Volume */}
            <div className="lg:col-span-7 site-paper-sheet rounded-2xl border p-4 sm:p-6 lg:p-7">
              <h2 className="font-serif-display text-xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                Số lượng bài viết theo tháng ({calYear})
              </h2>
              <p className="mt-0.5 text-xs text-[#52605A] dark:text-[#9EB0A8] mb-6">
                Số bài viết theo từng tháng
              </p>

              <div className="w-full h-[208px]" role="img" aria-label={`Biểu đồ số lượng bài viết theo tháng năm ${calYear}`}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.habits.monthlyCounts} margin={{ top: 10, right: 8, left: -18, bottom: 2 }}>
                    <CartesianGrid
                      strokeDasharray="4 4"
                      vertical={false}
                      stroke="var(--border-hairline)"
                    />
                    <XAxis
                      dataKey="label"
                      tickLine={false}
                      axisLine={false}
                      tickMargin={8}
                      tick={{ fontSize: 11, fill: 'var(--text-secondary)' }}
                    />
                    <YAxis
                      allowDecimals={false}
                      tickLine={false}
                      axisLine={false}
                      tick={{ fontSize: 11, fill: 'var(--text-secondary)' }}
                    />
                    <Tooltip
                      cursor={{ fill: 'color-mix(in srgb, var(--accent-sage-deep) 8%, transparent)' }}
                      content={<MonthlyCountTooltip />}
                    />
                    <Bar dataKey="count" radius={[6, 6, 0, 0]} maxBarSize={28} isAnimationActive={false}>
                      {data.habits.monthlyCounts.map((m) => (
                        <Cell
                          key={m.month}
                          fill={m.count > 0 ? 'var(--accent-sage-deep)' : 'var(--bg-muted)'}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </section>
        </>
      ) : null}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
