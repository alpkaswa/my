import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Mic,
  Pause,
  Play,
  Square,
  Save,
  Trash2,
  Check,
  Edit3,
  Volume2,
  AlertCircle,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import {
  formatDuration,
  formatVietnameseDateFull,
  getTodayIsoDate,
} from '../lib/api';
import { getFriendlyFirebaseErrorMessage } from '../lib/firebase';
import { fetchChunkedAudioBlobUrl } from '../lib/firebaseMedia';
import {
  createVoiceRecording,
  deleteVoiceRecording,
  fetchMyVoiceRecordings,
  updateVoiceRecording,
} from '../lib/firebaseService';
import { MOOD_LIST, MOOD_MAP, type MoodId, type VoiceRecording } from '../shared/moods';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function VoiceAudioPlayer({
  voiceId,
  mimeType,
  duration,
}: {
  voiceId: string;
  mimeType: string;
  duration: number;
}) {
  const { showToast } = useApp();
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [total, setTotal] = useState(duration);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const loadedUrlRef = useRef<string | null>(null);

  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      if (audio) {
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
      }
      loadedUrlRef.current = null;
    };
  }, []);

  const toggle = async () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
      setPlaying(false);
      return;
    }
    try {
      if (!loadedUrlRef.current) {
        const url = await fetchChunkedAudioBlobUrl({
          collectionName: 'voiceRecordings',
          docId: voiceId,
          mimeType,
        });
        if (!url) throw new Error('Không tìm thấy tệp âm thanh.');
        loadedUrlRef.current = url;
        audio.src = url;
      }
      await audio.play();
      setPlaying(true);
    } catch (err) {
      setPlaying(false);
      showToast(getFriendlyFirebaseErrorMessage(err, 'Không thể phát lại bản ghi âm.'), 'error');
    }
  };

  return (
    <div className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline">
      <audio
        ref={audioRef}
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          if (Number.isFinite(e.currentTarget.duration) && e.currentTarget.duration > 0) {
            setTotal(e.currentTarget.duration);
          }
        }}
        onEnded={() => {
          setPlaying(false);
          setCurrent(0);
        }}
      />
      <button
        type="button"
        onClick={toggle}
        className="w-10 h-10 rounded-xl site-btn-primary flex items-center justify-center shrink-0"
        aria-label={playing ? 'Tạm dừng nghe lại' : 'Nghe lại bản ghi'}
      >
        {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
      </button>
      <div className="flex-1 min-w-0">
        <input
          type="range"
          min={0}
          max={Math.max(1, total)}
          step={0.1}
          value={current}
          onChange={(e) => {
            const val = Number(e.target.value);
            setCurrent(val);
            if (audioRef.current) audioRef.current.currentTime = val;
          }}
          className="w-full accent-[#4C7E6D] cursor-pointer"
          aria-label="Tiến trình phát ghi âm"
        />
      </div>
      <span className="text-xs font-mono-nums text-[#52605A] dark:text-[#9EB0A8] shrink-0">
        {formatDuration(current)} / {formatDuration(total)}
      </span>
    </div>
  );
}

export function VoiceDiaryPage() {
  const { user, bumpCommunityVersion, showToast, confirmAction } = useApp();

  const [recState, setRecState] = useState<'idle' | 'recording' | 'paused' | 'review'>('idle');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [micPermissionMsg, setMicPermissionMsg] = useState<string | null>(null);
  const [speechSupported, setSpeechSupported] = useState(false);

  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [transcript, setTranscript] = useState('');
  const [interimText, setInterimText] = useState('');
  const [moods, setMoods] = useState<MoodId[]>([]);
  const [saveToDiary, setSaveToDiary] = useState(true);
  const [saving, setSaving] = useState(false);

  const [recordings, setRecordings] = useState<VoiceRecording[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editTranscript, setEditTranscript] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const listReqSeqRef = useRef(0);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const speechRef = useRef<SpeechRecognitionLike | null>(null);
  const recStateRef = useRef(recState);
  recStateRef.current = recState;

  useEffect(() => {
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    setSpeechSupported(Boolean(win.SpeechRecognition || win.webkitSpeechRecognition));
  }, []);

  const loadRecordings = async () => {
    const reqSeq = ++listReqSeqRef.current;
    if (!user?.id) {
      setRecordings([]);
      setEditingId(null);
      setListError(null);
      setLoadingList(false);
      return;
    }
    setLoadingList(true);
    setListError(null);
    try {
      const list = await fetchMyVoiceRecordings(user.id);
      if (reqSeq !== listReqSeqRef.current) return;
      setRecordings(list);
    } catch (err) {
      if (reqSeq !== listReqSeqRef.current) return;
      const msg = getFriendlyFirebaseErrorMessage(err, 'Không thể tải danh sách bản ghi âm.');
      setListError(msg);
      showToast(msg, 'error');
    } finally {
      if (reqSeq === listReqSeqRef.current) {
        setLoadingList(false);
      }
    }
  };

  useEffect(() => {
    void loadRecordings();
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      const mr = mediaRecorderRef.current;
      if (mr) {
        mr.onstop = null;
        mr.ondataavailable = null;
        if (mr.state !== 'inactive') {
          try {
            mr.stop();
          } catch {
            // ignore
          }
        }
        mediaRecorderRef.current = null;
      }
      if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => undefined);
      }
      if (speechRef.current) {
        try {
          speechRef.current.stop();
        } catch {
          // ignore
        }
      }
    };
  }, [user?.id]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const startVisualizer = (stream: MediaStream) => {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      source.connect(analyser);

      const bufferLength = analyser.frequencyBinCount;
      const dataArray = new Uint8Array(bufferLength);

      const draw = () => {
        if (recStateRef.current !== 'recording' && recStateRef.current !== 'paused') {
          return;
        }
        const canvas = canvasRef.current;
        if (!canvas) {
          animFrameRef.current = requestAnimationFrame(draw);
          return;
        }
        const c2d = canvas.getContext('2d');
        if (!c2d) {
          animFrameRef.current = requestAnimationFrame(draw);
          return;
        }

        analyser.getByteFrequencyData(dataArray);
        const w = canvas.width;
        const h = canvas.height;
        c2d.clearRect(0, 0, w, h);

        const bars = 28;
        const gap = 4;
        const barWidth = (w - gap * (bars - 1)) / bars;

        const accentCol =
          getComputedStyle(document.documentElement)
            .getPropertyValue('--accent-sage-deep')
            .trim() || '#4C7E6D';

        for (let i = 0; i < bars; i += 1) {
          const val = recStateRef.current === 'paused' ? 8 : dataArray[i % bufferLength] || 10;
          const barHeight = Math.max(6, (val / 255) * (h - 12));
          const x = i * (barWidth + gap);
          const y = (h - barHeight) / 2;
          c2d.fillStyle = recStateRef.current === 'paused' ? '#7E8D86' : accentCol;
          c2d.beginPath();
          c2d.roundRect(x, y, barWidth, barHeight, 4);
          c2d.fill();
        }

        animFrameRef.current = requestAnimationFrame(draw);
      };

      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = requestAnimationFrame(draw);
    } catch {
      // Waveform unavailable fallback silently
    }
  };

  const startSpeechRecognition = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) return;

    try {
      const sr = new SR();
      sr.lang = 'vi-VN';
      sr.continuous = true;
      sr.interimResults = true;

      sr.onresult = (event) => {
        let finalChunk = '';
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const res = event.results[i];
          if (res.isFinal) {
            finalChunk += res[0].transcript + ' ';
          } else {
            interim += res[0].transcript;
          }
        }
        if (finalChunk.trim()) {
          setTranscript((prev) => (prev ? `${prev.trim()} ${finalChunk.trim()}` : finalChunk.trim()));
        }
        setInterimText(interim);
      };

      sr.onerror = () => {
        // Keep recording audio cleanly even if speech API stops
      };

      sr.onend = () => {
        if (recStateRef.current === 'recording') {
          try {
            sr.start();
          } catch {
            // ignore restart error
          }
        }
      };

      sr.start();
      speechRef.current = sr;
    } catch {
      // ignore speech errors
    }
  };

  const handleStartRecording = async () => {
    setMicPermissionMsg(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setMicPermissionMsg('Trình duyệt hiện tại không hỗ trợ truy cập micro.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';

      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        setRecordedBlob(blob);
        const url = URL.createObjectURL(blob);
        setPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return url;
        });
        setRecState('review');
      };

      recorder.start(250);
      mediaRecorderRef.current = recorder;

      setRecordedBlob(null);
      setTitle('');
      setTranscript('');
      setInterimText('');
      setMoods([]);
      setElapsedSec(0);
      setRecState('recording');

      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = window.setInterval(() => {
        setElapsedSec((s) => s + 1);
      }, 1000);

      startVisualizer(stream);
      startSpeechRecognition();
    } catch {
      setMicPermissionMsg(
        'Chưa có quyền sử dụng micro. Vui lòng cho phép quyền micro trên trình duyệt để bắt đầu ghi âm.'
      );
      showToast('Không thể truy cập micro.', 'error');
    }
  };

  const handlePauseRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.pause();
      setRecState('paused');
      if (timerRef.current) clearInterval(timerRef.current);
      if (speechRef.current) {
        try {
          speechRef.current.stop();
        } catch {
          // ignore
        }
      }
    }
  };

  const handleResumeRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'paused') {
      mediaRecorderRef.current.resume();
      setRecState('recording');
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = window.setInterval(() => {
        setElapsedSec((s) => s + 1);
      }, 1000);
      startSpeechRecognition();
    }
  };

  const handleStopRecording = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    if (speechRef.current) {
      try {
        speechRef.current.stop();
      } catch {
        // ignore
      }
      speechRef.current = null;
    }
    if (interimText.trim()) {
      setTranscript((prev) => (prev ? `${prev} ${interimText.trim()}` : interimText.trim()));
      setInterimText('');
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
  };

  const handleDiscardRecording = () => {
    setRecordedBlob(null);
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    }
    setElapsedSec(0);
    setTranscript('');
    setTitle('');
    setMoods([]);
    setRecState('idle');
  };

  const handleSaveRecording = async () => {
    if (!recordedBlob || !user) return;
    setSaving(true);
    try {
      await createVoiceRecording(user, {
        audioBlob: recordedBlob,
        title: title.trim() || `Ghi âm ngày ${getTodayIsoDate()}`,
        transcript: transcript.trim(),
        durationSeconds: elapsedSec,
        moods,
        recordedDate: getTodayIsoDate(),
        saveAsDiary: saveToDiary,
      });

      if (saveToDiary) {
        bumpCommunityVersion();
      }
      showToast(
        saveToDiary
          ? 'Đã lưu bản ghi âm và thêm vào nhật ký.'
          : 'Đã lưu bản ghi âm.',
        'success'
      );
      handleDiscardRecording();
      await loadRecordings();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể lưu bản ghi âm.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateRecording = async (id: string) => {
    const trimmedTitle = editTitle.trim();
    if (!trimmedTitle) {
      showToast('Vui lòng nhập tiêu đề bản ghi.', 'error');
      return;
    }
    setSavingEdit(true);
    try {
      const updated = await updateVoiceRecording(id, {
        title: trimmedTitle,
        transcript: editTranscript,
      });
      setRecordings((prev) => prev.map((r) => (r.id === id ? updated : r)));
      setEditingId(null);
      showToast('Đã cập nhật nội dung ghi âm.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể cập nhật.', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteRecording = (rec: VoiceRecording) => {
    confirmAction({
      title: 'Xóa bản ghi âm này?',
      description: `Bản ghi "${rec.title}" sẽ bị xóa vĩnh viễn và không thể khôi phục.`,
      confirmLabel: 'Xóa bản ghi',
      dangerous: true,
      onConfirm: async () => {
        await deleteVoiceRecording(rec);
        setRecordings((prev) => prev.filter((r) => r.id !== rec.id));
        if (editingId === rec.id) setEditingId(null);
        showToast('Đã xóa bản ghi âm.', 'info');
      },
    });
  };

  return (
    <div className="space-y-8">
      {/* Open Page Header */}
      <div className="pb-6 border-b site-hairline">
        <h1 className="font-serif-display text-3xl sm:text-4xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
          Nhật ký giọng nói
        </h1>
        <p className="mt-2 text-sm sm:text-base text-[#52605A] dark:text-[#9EB0A8] max-w-xl">
          Ghi âm nhanh suy nghĩ của bạn. Chỉ mình bạn nghe được các bản ghi này.
        </p>
      </div>

      {/* Voice Studio Surface */}
      <section className="site-paper-sheet rounded-2xl border p-4 sm:p-7 lg:p-9">
        <div className="max-w-3xl mx-auto">
          {!speechSupported && (
            <div className="mb-5 px-4 py-3 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-xs text-[#52605A] dark:text-[#9EB0A8] flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-[#6E7D76] dark:text-[#9EB0A8] shrink-0 mt-0.5" />
              <span>
                Trình duyệt của bạn chưa hỗ trợ chuyển giọng nói thành văn bản tự động. Bạn vẫn có
                thể ghi âm, lưu tệp âm thanh và tự gõ lại ghi chú.
              </span>
            </div>
          )}

          {micPermissionMsg && (
            <div
              role="alert"
              className="mb-5 px-4 py-3 rounded-xl bg-[#FDF5F4] dark:bg-[#332020] border border-[#ECCAC7] dark:border-[#543130] text-sm text-[#B55654] dark:text-[#E58E87]"
            >
              {micPermissionMsg}
            </div>
          )}

          {/* Recorder Visual & Timer */}
          <div className="p-5 sm:p-8 rounded-2xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline flex flex-col items-center text-center">
            <div className="font-mono-nums text-4xl sm:text-5xl font-medium text-[#18221E] dark:text-[#EEF3F0] tracking-tight">
              {formatDuration(elapsedSec)}
            </div>

            <div className="mt-2 text-xs text-[#52605A] dark:text-[#9EB0A8] flex items-center gap-2">
              {recState === 'recording' && (
                <>
                  <span className="w-2.5 h-2.5 rounded-full bg-[#C9685D] animate-pulse" />
                  <span className="font-medium text-[#B55654] dark:text-[#E58E87]">Đang ghi âm...</span>
                </>
              )}
              {recState === 'paused' && <span>Đã tạm dừng ghi âm</span>}
              {recState === 'idle' && <span>Nhấn nút bên dưới để cấp quyền micro và bắt đầu nói</span>}
              {recState === 'review' && <span>Đã ghi âm xong · Bạn có thể nghe lại và chỉnh sửa văn bản</span>}
            </div>

            {/* Live Waveform Canvas */}
            <AnimatePresence initial={false}>
              {(recState === 'recording' || recState === 'paused') && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden w-full max-w-md"
                >
                  <div className="mt-6 w-full">
                    <canvas
                      ref={canvasRef}
                      width={420}
                      height={72}
                      className="w-full h-[72px]"
                    />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Transport Buttons */}
            <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
              {recState === 'idle' && (
                <button
                  type="button"
                  onClick={handleStartRecording}
                  className="px-6 py-3.5 min-h-[48px] rounded-xl site-btn-primary text-sm font-medium inline-flex items-center gap-2.5 whitespace-nowrap"
                >
                  <Mic className="w-4 h-4" />
                  <span>Bắt đầu ghi âm</span>
                </button>
              )}

              {recState === 'recording' && (
                <>
                  <button
                    type="button"
                    onClick={handlePauseRecording}
                    className="px-5 py-3 min-h-[46px] rounded-xl bg-[#EBF0ED] dark:bg-[#222B28] hover:bg-[#DDE6E1] dark:hover:bg-[#2B3632] text-[#18221E] dark:text-[#EEF3F0] text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <Pause className="w-4 h-4" />
                    <span>Tạm dừng</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleStopRecording}
                    className="px-5 py-3 min-h-[46px] rounded-xl bg-[#B55654] hover:bg-[#A54B49] text-white text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <Square className="w-4 h-4" />
                    <span>Kết thúc ghi âm</span>
                  </button>
                </>
              )}

              {recState === 'paused' && (
                <>
                  <button
                    type="button"
                    onClick={handleResumeRecording}
                    className="px-5 py-3 min-h-[46px] rounded-xl site-btn-primary text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap"
                  >
                    <Play className="w-4 h-4" />
                    <span>Tiếp tục ghi</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleStopRecording}
                    className="px-5 py-3 min-h-[46px] rounded-xl bg-[#B55654] hover:bg-[#A54B49] text-white text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <Square className="w-4 h-4" />
                    <span>Kết thúc ghi âm</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Live Transcript & Post-Recording Editor */}
          <AnimatePresence initial={false}>
            {(recState === 'recording' || recState === 'paused' || recState === 'review') && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4, transition: { duration: 0.12 } }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                className="mt-6 space-y-5"
              >
              {recState === 'review' && previewUrl && (
                <div className="p-4 rounded-2xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline space-y-2">
                  <p className="text-xs font-medium text-[#52605A] dark:text-[#9EB0A8]">
                    Nghe lại bản ghi vừa thu
                  </p>
                  <audio controls src={previewUrl} className="w-full" />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#52605A] dark:text-[#9EB0A8] mb-1.5">
                  Tiêu đề bản ghi
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={180}
                  placeholder={`Ghi âm ngày ${getTodayIsoDate()}`}
                  className="w-full px-4 py-2.5 min-h-[44px] rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-sm text-[#18221E] dark:text-[#EEF3F0] focus:outline-none focus:border-[#4C7E6D]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#52605A] dark:text-[#9EB0A8] mb-1.5">
                  Nội dung chuyển đổi thành văn bản (có thể chỉnh sửa)
                </label>
                <textarea
                  rows={5}
                  maxLength={30000}
                  value={transcript + (interimText ? ` ${interimText}` : '')}
                  onChange={(e) => {
                    setInterimText('');
                    setTranscript(e.target.value);
                  }}
                  placeholder="Văn bản giọng nói hoặc ghi chú của bạn sẽ hiển thị tại đây..."
                  className="w-full px-4 py-3 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-sm leading-relaxed text-[#18221E] dark:text-[#EEF3F0] focus:outline-none focus:border-[#4C7E6D]"
                />
              </div>

              {recState === 'review' && (
                <>
                  <div>
                    <p className="text-xs font-medium text-[#52605A] dark:text-[#9EB0A8] mb-2">
                      Cảm xúc đi kèm
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {MOOD_LIST.map((m) => {
                        const selected = moods.includes(m.id);
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() =>
                              setMoods((prev) => {
                                if (prev.includes(m.id)) return prev.filter((x) => x !== m.id);
                                if (prev.length >= 4) {
                                  showToast('Bạn có thể chọn tối đa 4 cảm xúc.', 'info');
                                  return prev;
                                }
                                return [...prev, m.id];
                              })
                            }
                            style={
                              selected
                                ? {
                                    borderColor: m.dotColor,
                                    backgroundColor: `color-mix(in srgb, ${m.dotColor} 14%, var(--bg-surface))`,
                                  }
                                : undefined
                            }
                            className={`px-3 py-2 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-[transform,background-color,border-color] duration-150 active:scale-[0.97] ${
                              selected
                                ? 'text-[#18221E] dark:text-[#EEF3F0] shadow-xs'
                                : 'bg-[#F6F8F7] dark:bg-[#111615] site-hairline text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]'
                            }`}
                          >
                            <span>{m.emoji}</span>
                            <span>{m.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-3 border-t site-hairline">
                    <label className="inline-flex items-center gap-2.5 text-sm text-[#18221E] dark:text-[#EEF3F0] cursor-pointer min-h-[36px]">
                      <input
                        type="checkbox"
                        checked={saveToDiary}
                        onChange={(e) => setSaveToDiary(e.target.checked)}
                        className="w-4 h-4 accent-[#4C7E6D] rounded"
                      />
                      <span>Lưu kèm thành một trang nhật ký</span>
                    </label>

                    <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end">
                      <button
                        type="button"
                        onClick={handleDiscardRecording}
                        className="px-4 py-2.5 min-h-[44px] rounded-xl border site-hairline text-sm text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] whitespace-nowrap"
                      >
                        Hủy bản ghi
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={handleSaveRecording}
                        className="flex-1 sm:flex-initial justify-center px-5 py-2.5 min-h-[44px] rounded-xl site-btn-primary text-sm font-medium inline-flex items-center gap-2 disabled:opacity-60 whitespace-nowrap"
                      >
                        <Save className="w-4 h-4" />
                        <span>{saving ? 'Đang lưu...' : 'Lưu bản ghi âm'}</span>
                      </button>
                    </div>
                  </div>
                </>
              )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </section>

      {/* Saved Recordings Archive */}
      <section className="site-paper-sheet rounded-2xl border p-4 sm:p-7 lg:p-8">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h2 className="font-serif-display text-xl sm:text-2xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
              Danh sách bản ghi âm
            </h2>
            <p className="mt-1 text-xs text-[#52605A] dark:text-[#9EB0A8] font-mono-nums">
              {recordings.length} bản ghi âm riêng tư
            </p>
          </div>
          <Volume2 className="w-5 h-5 text-[#4C7E6D] dark:text-[#62B89A]" />
        </div>

        {loadingList ? (
          <div className="space-y-4">
            {[1, 2].map((i) => (
              <div key={i} className="h-28 rounded-2xl bg-[#EBF0ED] dark:bg-[#222B28] animate-pulse" />
            ))}
          </div>
        ) : listError && recordings.length === 0 ? (
          <div className="py-8 px-4 text-center space-y-3">
            <AlertCircle className="w-7 h-7 text-[#B55654] dark:text-[#E58E87] mx-auto" />
            <p className="text-sm text-[#B55654] dark:text-[#E58E87]">{listError}</p>
            <button
              type="button"
              onClick={() => void loadRecordings()}
              className="px-4 py-2 min-h-[40px] rounded-xl site-btn-primary text-xs font-medium"
            >
              Thử tải lại
            </button>
          </div>
        ) : recordings.length === 0 ? (
          <p className="py-10 text-center text-sm text-[#52605A] dark:text-[#9EB0A8]">
            Chưa có bản ghi âm nào.
          </p>
        ) : (
          <div className="divide-y site-hairline">
            {recordings.map((rec) => {
              const isEditing = editingId === rec.id;
              const moodSummary = rec.moods
                .map((m) => (MOOD_MAP[m] ? `${MOOD_MAP[m].emoji} ${MOOD_MAP[m].label}` : m))
                .join(' · ');

              return (
                <article key={rec.id} className="py-5 first:pt-0 last:pb-0 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#52605A] dark:text-[#9EB0A8]">
                        <span>{formatVietnameseDateFull(rec.recordedDate)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-nums">{formatDuration(rec.durationSeconds)}</span>
                        {moodSummary && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{moodSummary}</span>
                          </>
                        )}
                      </div>

                      {isEditing ? (
                        <input
                          type="text"
                          maxLength={180}
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleUpdateRecording(rec.id);
                            } else if (e.key === 'Escape') {
                              setEditingId(null);
                            }
                          }}
                          className="mt-2 w-full px-3 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-sm font-medium text-[#18221E] dark:text-[#EEF3F0]"
                        />
                      ) : (
                        <h3 className="mt-1 font-serif-display text-lg font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                          {rec.title}
                        </h3>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {isEditing ? (
                        <>
                          <button
                            type="button"
                            disabled={savingEdit}
                            onClick={() => handleUpdateRecording(rec.id)}
                            className="px-3 py-2 min-h-[38px] rounded-xl site-btn-primary text-xs font-medium inline-flex items-center gap-1 disabled:opacity-60"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>{savingEdit ? 'Đang lưu...' : 'Lưu'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={savingEdit}
                            onClick={() => setEditingId(null)}
                            className="px-3 py-2 min-h-[38px] rounded-xl border site-hairline text-xs text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] transition-colors"
                          >
                            Hủy
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(rec.id);
                            setEditTitle(rec.title);
                            setEditTranscript(rec.transcript);
                          }}
                          className="p-2 min-w-[40px] min-h-[40px] rounded-xl text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] flex items-center justify-center transition-colors"
                          aria-label="Chỉnh sửa ghi chú"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteRecording(rec)}
                        className="p-2 min-w-[40px] min-h-[40px] rounded-xl text-[#B55654] dark:text-[#E58E87] hover:bg-[#FDF5F4] dark:hover:bg-[#332020] flex items-center justify-center transition-colors"
                        aria-label="Xóa bản ghi âm"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <VoiceAudioPlayer
                    voiceId={rec.id}
                    mimeType={rec.mimeType}
                    duration={rec.durationSeconds}
                  />

                  {isEditing ? (
                    <textarea
                      rows={3}
                      maxLength={30000}
                      value={editTranscript}
                      onChange={(e) => setEditTranscript(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-sm text-[#18221E] dark:text-[#EEF3F0]"
                    />
                  ) : (
                    rec.transcript && (
                      <p className="text-sm text-[#52605A] dark:text-[#9EB0A8] leading-relaxed whitespace-pre-wrap">
                        {rec.transcript}
                      </p>
                    )
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
