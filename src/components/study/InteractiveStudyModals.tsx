import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ImageOff,
  Link2,
  List,
  Lock,
  Music,
  PartyPopper,
  Pause,
  Play,
  RotateCw,
  ShieldCheck,
  Timer,
  TimerOff,
  Turtle,
  Volume2,
  VolumeX,
  X,
  XCircle,
  Zap,
  ZoomIn,
} from 'lucide-react';
import { ModalDialog } from '@/components/ui/ModalPortal';
import {
  triggerEncouragingFeedbackBurst,
  triggerGoodFeedbackBurst,
  triggerGrandConfetti,
  triggerMiniConfetti,
} from '@/lib/confetti';
import {
  getSfxEnabled,
  playCardEncouragingSound,
  playCardFlipSound,
  playCardGoodSound,
  playCardNavigateSound,
  playCardSelectSound,
  playQuizCorrectSound,
  playSessionCompleteSound,
  playTimerExpiredSound,
  playTimerTickSound,
  setSfxEnabled,
} from '@/lib/soundEffects';
import type {
  Lesson,
  LessonKeyword,
  QuizQuestion,
  SrsCardProgress,
  SupportedTtsLang,
} from '@/types/domain';
import {
  classifySrsCardBucket,
  computeNextSrsState,
  detectTextTtsLang,
  inferDefaultTtsLang,
  isQuizRelatedTermVisibleInQuestion,
  isVietnameseText,
  makeSrsCardKey,
  shouldShowQuizOptionAudio,
  speakTextWithTts,
  type SrsBucket,
  type SrsReviewRating,
} from '@/lib/studyAiAndSrs';
import {
  buildVerificationPlan,
  buildVerifiedSummaryNote,
  computeVerifiedSrsOutcome,
  determineFlashcardSessionMode,
  hydrateDeckCardsWithPoolImages,
  resolveCardTtsLang,
  type StudyDeckCard,
  type VerificationPlan,
} from '@/lib/flashcardVerification';
import { normalizeFlashcardImageUrl } from '@/lib/flashcardImageSuggestions';
import {
  BASE_QUESTION_SECONDS,
  FLASHCARD_BACK_DECISION_SECONDS,
  formatCountdownLabel,
  getCardTimerSeconds,
  getMatchingBoardTimerSeconds,
  getQuizTakeTotalSeconds,
  getSrsTimingHint,
  getTimerUrgencyLevel,
  QUIZ_INACTIVITY_NUDGE_SECONDS,
  type TimerUrgencyLevel,
} from '@/lib/studyTimer';

export type { StudyDeckCard };

function getUrgencyFrameClass(
  urgency: TimerUrgencyLevel,
  enabled: boolean,
  paused: boolean
): string {
  if (!enabled || paused) return '';
  if (urgency === 'warning') {
    return 'ring-2 ring-amber-400/50 transition-shadow duration-300';
  }
  if (urgency === 'critical') {
    return 'ring-2 ring-rose-500/75 shadow-lg shadow-rose-500/15 transition-shadow duration-300';
  }
  if (urgency === 'expired') {
    return 'ring-2 ring-rose-500/80 animate-btn-shake';
  }
  return '';
}

function FocusCountdownBar({
  secondsLeft,
  totalSeconds,
  enabled,
  paused,
  hintLabel,
  expiredLabel,
  compact = false,
}: {
  secondsLeft: number;
  totalSeconds: number;
  enabled: boolean;
  paused: boolean;
  hintLabel?: string;
  expiredLabel?: string;
  compact?: boolean;
}) {
  if (!enabled) return null;

  const urgency = getTimerUrgencyLevel(secondsLeft, totalSeconds);
  const percent =
    totalSeconds > 0
      ? Math.max(0, Math.min(100, (secondsLeft / totalSeconds) * 100))
      : 0;

  const boxStyle = paused
    ? 'border-slate-200 bg-slate-50/90 text-slate-600 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300'
    : urgency === 'expired'
    ? 'border-rose-400 bg-rose-100/90 text-rose-900 animate-btn-shake dark:border-rose-700 dark:bg-rose-950/60 dark:text-rose-200'
    : urgency === 'critical'
    ? 'border-rose-400 bg-rose-50/95 text-rose-900 ring-1 ring-rose-400/50 dark:border-rose-700 dark:bg-rose-950/45 dark:text-rose-200'
    : urgency === 'warning'
    ? 'border-amber-300 bg-amber-50/90 text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200'
    : 'border-emerald-200/90 bg-emerald-50/60 text-emerald-900 dark:border-emerald-900/70 dark:bg-emerald-950/25 dark:text-emerald-200';

  const badgeStyle = paused
    ? 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
    : urgency === 'expired'
    ? 'bg-rose-700 text-white'
    : urgency === 'critical'
    ? 'bg-rose-600 text-white animate-timer-pulse shadow-xs'
    : urgency === 'warning'
    ? 'bg-amber-500 text-white'
    : 'bg-emerald-600 text-white';

  const barStyle = paused
    ? 'bg-slate-400'
    : urgency === 'expired'
    ? 'bg-rose-600'
    : urgency === 'critical'
    ? 'bg-gradient-to-r from-rose-500 via-orange-400 to-rose-600 animate-timer-shimmer'
    : urgency === 'warning'
    ? 'bg-amber-500'
    : 'bg-emerald-500';

  const statusText = paused
    ? 'Đang tạm dừng đồng hồ'
    : urgency === 'expired'
    ? expiredLabel || 'Hết giờ rồi!'
    : urgency === 'critical'
    ? 'Sắp hết giờ rồi!'
    : urgency === 'warning'
    ? 'Tăng tốc nhẹ nhé'
    : hintLabel || 'Đang tập trung';

  return (
    <div
      className={`rounded-2xl border transition-colors duration-300 ${
        compact ? 'px-3 py-2' : 'px-3.5 py-2.5'
      } ${boxStyle}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          {urgency === 'expired' && !paused ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
          ) : (
            <Timer
              className={`h-4 w-4 shrink-0 ${
                !paused && (urgency === 'warning' || urgency === 'critical')
                  ? 'animate-timer-wiggle'
                  : ''
              }`}
            />
          )}
          <span className="text-[11px] sm:text-xs font-bold truncate">
            {statusText}
          </span>
        </div>

        <span
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-black tabular-nums shrink-0 transition-colors ${badgeStyle}`}
        >
          {formatCountdownLabel(secondsLeft)}
        </span>
      </div>

      <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-white/80 dark:bg-slate-900/80">
        <div
          className={`h-full rounded-full transition-[width,background-color] duration-1000 linear ${barStyle}`}
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}

export function SrsStatusBadge({
  bucket,
  nextReviewDate,
  rating,
}: {
  bucket?: SrsBucket;
  nextReviewDate?: string;
  rating?: SrsReviewRating;
}) {
  // Nếu có đánh giá trực tiếp từ học sinh (rating)
  if (rating === 'forgot') {
    return (
      <span
        title={nextReviewDate ? `Hẹn ôn: ${nextReviewDate}` : undefined}
        className="inline-flex items-center gap-1.5 rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-bold text-rose-800 dark:bg-rose-950/70 dark:text-rose-300"
      >
        <span className="h-2 w-2 rounded-full bg-rose-500" />
        Chưa thuộc
      </span>
    );
  }
  if (rating === 'good') {
    return (
      <span
        title={nextReviewDate ? `Hẹn ôn: ${nextReviewDate}` : undefined}
        className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900 dark:bg-amber-950/70 dark:text-amber-300"
      >
        <span className="h-2 w-2 rounded-full bg-amber-500" />
        Tạm nhớ
      </span>
    );
  }
  if (rating === 'easy') {
    return (
      <span
        title={nextReviewDate ? `Hẹn ôn: ${nextReviewDate}` : undefined}
        className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300"
      >
        <span className="h-2 w-2 rounded-full bg-emerald-500" />
        Đã nhớ kỹ
      </span>
    );
  }

  // Fallback theo bucket tích lũy của SRS
  if (bucket === 'struggling') {
    return (
      <span
        title={nextReviewDate ? `Hẹn ôn: ${nextReviewDate}` : undefined}
        className="inline-flex items-center gap-1.5 rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-bold text-rose-800 dark:bg-rose-950/70 dark:text-rose-300"
      >
        <span className="h-2 w-2 rounded-full bg-rose-500" />
        Hay quên
      </span>
    );
  }
  if (bucket === 'due_soon') {
    return (
      <span
        title={nextReviewDate ? `Hẹn ôn: ${nextReviewDate}` : undefined}
        className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900 dark:bg-amber-950/70 dark:text-amber-300"
      >
        <span className="h-2 w-2 rounded-full bg-amber-500" />
        Tạm nhớ
      </span>
    );
  }
  if (bucket === 'mastered') {
    return (
      <span
        title={nextReviewDate ? `Hẹn ôn: ${nextReviewDate}` : undefined}
        className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300"
      >
        <span className="h-2 w-2 rounded-full bg-emerald-500" />
        Đã nhớ kỹ
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
      <span className="h-2 w-2 rounded-full bg-slate-400" />
      Mới học
    </span>
  );
}

const SRS_FLASHCARD_THEMES: Record<
  SrsBucket,
  {
    frontBorder: string;
    backBorder: string;
    frontBg: string;
    backBg: string;
    tagText: string;
  }
> = {
  new: {
    frontBorder:
      'border-2 border-slate-200/90 hover:border-slate-300 dark:border-slate-700/80 dark:hover:border-slate-600',
    backBorder:
      'border-2 border-slate-200/90 hover:border-slate-300 dark:border-slate-700/80 dark:hover:border-slate-600',
    frontBg: 'bg-white dark:bg-slate-900',
    backBg: 'bg-white dark:bg-slate-900',
    tagText: 'text-slate-600 dark:text-slate-300',
  },
  struggling: {
    frontBorder:
      'border-2 border-rose-300 hover:border-rose-400 dark:border-rose-800 dark:hover:border-rose-700',
    backBorder:
      'border-2 border-rose-300 hover:border-rose-400 dark:border-rose-800 dark:hover:border-rose-700',
    frontBg:
      'bg-gradient-to-br from-rose-50/70 via-white to-rose-50/30 dark:from-slate-900 dark:via-slate-900 dark:to-rose-950/30',
    backBg:
      'bg-gradient-to-br from-rose-50/70 via-white to-rose-50/30 dark:from-slate-900 dark:via-slate-900 dark:to-rose-950/30',
    tagText: 'text-rose-700 dark:text-rose-300',
  },
  due_soon: {
    frontBorder:
      'border-2 border-amber-300 hover:border-amber-400 dark:border-amber-800 dark:hover:border-amber-700',
    backBorder:
      'border-2 border-amber-300 hover:border-amber-400 dark:border-amber-800 dark:hover:border-amber-700',
    frontBg:
      'bg-gradient-to-br from-amber-50/70 via-white to-amber-50/30 dark:from-slate-900 dark:via-slate-900 dark:to-amber-950/30',
    backBg:
      'bg-gradient-to-br from-amber-50/70 via-white to-amber-50/30 dark:from-slate-900 dark:via-slate-900 dark:to-amber-950/30',
    tagText: 'text-amber-800 dark:text-amber-300',
  },
  mastered: {
    frontBorder:
      'border-2 border-emerald-400 hover:border-emerald-500 dark:border-emerald-700 dark:hover:border-emerald-600',
    backBorder:
      'border-2 border-teal-400 hover:border-teal-500 dark:border-teal-700 dark:hover:border-teal-600',
    frontBg:
      'bg-gradient-to-br from-emerald-50/70 via-white to-sky-50/30 dark:from-slate-900 dark:via-slate-900 dark:to-emerald-950/30',
    backBg:
      'bg-gradient-to-br from-teal-50/80 via-white to-emerald-50/50 dark:from-slate-900 dark:via-slate-900 dark:to-teal-950/30',
    tagText: 'text-emerald-700 dark:text-emerald-300',
  },
};

type StudyPhase = 'flashcard' | 'matching' | 'quiz' | 'finished';

export function FlashcardStudyModal({
  title,
  cards: rawCards,
  srsStates,
  todayStr,
  distractorPool = [],
  initialMode = 'auto',
  onClose,
  onSaveProgress,
}: {
  title: string;
  cards: StudyDeckCard[];
  srsStates: Record<string, SrsCardProgress>;
  todayStr: string;
  distractorPool?: StudyDeckCard[];
  initialMode?: 'auto' | 'learn' | 'verify';
  onClose: () => void;
  onSaveProgress: (params: {
    updatedSrsPatch: Record<string, SrsCardProgress>;
    summaryNote: string;
  }) => Promise<void>;
}) {
  // Đồng bộ ảnh mới nhất từ thư viện bài học (giúp bài giao trước khi duyệt ảnh vẫn hiện hình)
  const cards = useMemo(
    () => hydrateDeckCardsWithPoolImages(rawCards, distractorPool),
    [rawCards, distractorPool]
  );

  // Chốt chế độ khởi đầu khi mở modal để không bị đổi phase giữa chừng nếu props cập nhật
  const [resolvedMode] = useState<'learn' | 'verify'>(() => {
    if (initialMode === 'learn' || initialMode === 'verify') {
      return initialMode;
    }
    return determineFlashcardSessionMode(cards, srsStates);
  });

  const [verificationPlan, setVerificationPlan] = useState<VerificationPlan>(() =>
    buildVerificationPlan({
      cards,
      srsStates,
      distractorPool,
      todayStr,
    })
  );

  const [phase, setPhase] = useState<StudyPhase>(() => {
    if (resolvedMode === 'verify') {
      if (verificationPlan.matchingBoards.length > 0) return 'matching';
      if (verificationPlan.quizItems.length > 0) return 'quiz';
    }
    return 'flashcard';
  });

  const [isReferencePreview, setIsReferencePreview] = useState<boolean>(false);
  const [refIndex, setRefIndex] = useState<number>(0);
  const [refFlipped, setRefFlipped] = useState<boolean>(false);

  // Giai đoạn 1: Lật thẻ làm quen
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [flipped, setFlipped] = useState<boolean>(false);
  const [autoSpeechEnabled, setAutoSpeechEnabled] = useState<boolean>(true);
  const [sfxEnabled, setSfxEnabledState] = useState<boolean>(() =>
    getSfxEnabled()
  );
  const [flashcardChoices, setFlashcardChoices] = useState<
    Record<string, 'forgot' | 'understood'>
  >({});
  const [fcFeedback, setFcFeedback] = useState<{
    type: 'forgot' | 'understood';
    text: string;
  } | null>(null);
  const [slideDirection, setSlideDirection] = useState<'next' | 'prev' | null>(
    null
  );
  const [brokenImageUrls, setBrokenImageUrls] = useState<
    Record<string, boolean>
  >({});
  const [zoomedImage, setZoomedImage] = useState<{
    url: string;
    term: string;
    meaning: string;
  } | null>(null);
  const advanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Giai đoạn 2: Nối từ 2 cột
  const [boardIndex, setBoardIndex] = useState<number>(0);
  const [selectedLeftKey, setSelectedLeftKey] = useState<string | null>(null);
  const [matchedKeysOnBoard, setMatchedKeysOnBoard] = useState<string[]>([]);
  const [completedMatchKeys, setCompletedMatchKeys] = useState<string[]>([]);
  const [matchMistakenKeys, setMatchMistakenKeys] = useState<string[]>([]);
  const [matchMistakeCount, setMatchMistakeCount] = useState<number>(0);
  const [matchErrorPair, setMatchErrorPair] = useState<{
    leftKey: string;
    rightKey: string;
  } | null>(null);
  const [matchBanner, setMatchBanner] = useState<{
    type: 'info' | 'success' | 'error';
    text: string;
  } | null>(null);
  const matchErrorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Giai đoạn 3: Trắc nghiệm ngẫu nhiên đảo chiều
  const [quizIndex, setQuizIndex] = useState<number>(0);
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [quizResultsByKey, setQuizResultsByKey] = useState<
    Record<string, boolean>
  >({});

  // Giai đoạn 4: Hoàn thành & Lưu
  const [saving, setSaving] = useState<boolean>(false);
  const [confirmExitOpen, setConfirmExitOpen] = useState<boolean>(false);

  // Đồng hồ tập trung chống sao nhãng (thích ứng theo mức nhớ SRS)
  const [timerEnabled, setTimerEnabled] = useState<boolean>(true);
  const [timerPaused, setTimerPaused] = useState<boolean>(false);
  const [timedOutBoardIds, setTimedOutBoardIds] = useState<
    Record<string, boolean>
  >({});
  const [boardRetryNonce, setBoardRetryNonce] = useState<number>(0);
  const [quizTimedOutIds, setQuizTimedOutIds] = useState<
    Record<string, boolean>
  >({});
  const [fastQuizCorrectIds, setFastQuizCorrectIds] = useState<
    Record<string, boolean>
  >({});
  const [fastMatchingBoards, setFastMatchingBoards] = useState<
    Record<string, boolean>
  >({});
  const [fcTimeoutNotice, setFcTimeoutNotice] = useState<string | null>(null);
  const handledTimeoutKeyRef = useRef<string | null>(null);
  const onStepTimeoutRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (phase === 'finished') {
      triggerGrandConfetti();
      playSessionCompleteSound();
    }
  }, [phase]);

  // Dọn dẹp timer và TTS khi unmount
  useEffect(() => {
    return () => {
      if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current);
      if (matchErrorTimerRef.current) clearTimeout(matchErrorTimerRef.current);
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const currentCard = isReferencePreview
    ? cards[refIndex] || cards[0]
    : cards[currentIndex] || cards[0];
  const cardKey = currentCard
    ? makeSrsCardKey(currentCard.lessonId, currentCard.keyword.term)
    : '';
  const effectiveSrs = cardKey ? srsStates[cardKey] : undefined;
  const currentBucket = classifySrsCardBucket(effectiveSrs, todayStr);
  const srsTheme =
    SRS_FLASHCARD_THEMES[currentBucket] || SRS_FLASHCARD_THEMES.new;
  const activeTtsLang = currentCard ? resolveCardTtsLang(currentCard) : '';

  const currentBoard = verificationPlan.matchingBoards[boardIndex];
  const currentQuizItem = verificationPlan.quizItems[quizIndex];

  const isCurrentBoardCompleted = Boolean(
    currentBoard && matchedKeysOnBoard.length === currentBoard.leftItems.length
  );
  const isCurrentBoardTimedOut = Boolean(
    currentBoard && timedOutBoardIds[currentBoard.id]
  );

  const activeStepTimer = useMemo(() => {
    if (isReferencePreview || phase === 'finished') {
      return {
        key: 'idle',
        total: BASE_QUESTION_SECONDS,
        active: false,
        hintLabel: '',
      };
    }

    if (phase === 'flashcard' && currentCard) {
      if (flipped) {
        return {
          key: `fc_back_${currentIndex}`,
          total: FLASHCARD_BACK_DECISION_SECONDS,
          active: timerEnabled && !fcFeedback,
          hintLabel: 'Chọn mức nhớ để qua thẻ tiếp',
        };
      }
      return {
        key: `fc_front_${currentIndex}`,
        total: getCardTimerSeconds({ card: currentCard, srsStates, todayStr }),
        active: timerEnabled && !fcFeedback,
        hintLabel: getSrsTimingHint(currentBucket),
      };
    }

    if (phase === 'matching' && currentBoard) {
      const boardSeconds = getMatchingBoardTimerSeconds({
        cards: currentBoard.leftItems.map((i) => i.card),
        srsStates,
        todayStr,
      });
      return {
        key: `match_${currentBoard.id}_${boardRetryNonce}`,
        total: boardSeconds,
        active:
          timerEnabled && !isCurrentBoardCompleted && !isCurrentBoardTimedOut,
        hintLabel: 'Nhịp nối từ (theo độ thuộc thẻ)',
      };
    }

    if (phase === 'quiz' && currentQuizItem) {
      const quizCardBucket = classifySrsCardBucket(
        srsStates[currentQuizItem.cardKey],
        todayStr
      );
      const isAnswered = quizAnswers[currentQuizItem.id] !== undefined;
      const isTimedOut = Boolean(quizTimedOutIds[currentQuizItem.id]);
      return {
        key: `quiz_${currentQuizItem.id}`,
        total: getCardTimerSeconds({
          card: currentQuizItem.card,
          srsStates,
          todayStr,
        }),
        active: timerEnabled && !isAnswered && !isTimedOut,
        hintLabel: getSrsTimingHint(quizCardBucket),
      };
    }

    return {
      key: 'idle',
      total: BASE_QUESTION_SECONDS,
      active: false,
      hintLabel: '',
    };
  }, [
    isReferencePreview,
    phase,
    currentCard,
    flipped,
    currentIndex,
    fcFeedback,
    timerEnabled,
    srsStates,
    todayStr,
    currentBucket,
    currentBoard,
    boardRetryNonce,
    isCurrentBoardCompleted,
    isCurrentBoardTimedOut,
    currentQuizItem,
    quizAnswers,
    quizTimedOutIds,
  ]);

  const [secondsLeft, setSecondsLeft] = useState<number>(activeStepTimer.total);

  useEffect(() => {
    handledTimeoutKeyRef.current = null;
    setSecondsLeft(activeStepTimer.total);
  }, [activeStepTimer.key, activeStepTimer.total]);

  // Prefetch ảnh mặt sau cho thẻ hiện tại & thẻ kế tiếp để khi lật thẻ hiển thị tức thì
  useEffect(() => {
    const idx = isReferencePreview ? refIndex : currentIndex;
    setZoomedImage(null);
    if (typeof window === 'undefined') return;
    const urlsToPreload = [cards[idx], cards[idx + 1]]
      .map((c) => normalizeFlashcardImageUrl(c?.keyword?.imageUrl))
      .filter((u): u is string => Boolean(u) && !brokenImageUrls[u]);

    for (const url of urlsToPreload) {
      const img = new window.Image();
      img.referrerPolicy = 'no-referrer';
      img.src = url;
    }
  }, [isReferencePreview, refIndex, currentIndex, cards, brokenImageUrls]);

  // Prefetch ảnh cho câu hiện tại & câu kế tiếp trong chặng Trắc nghiệm & Chọn tranh
  useEffect(() => {
    if (phase !== 'quiz' || isReferencePreview || typeof window === 'undefined') {
      return;
    }
    const items = [
      verificationPlan.quizItems[quizIndex],
      verificationPlan.quizItems[quizIndex + 1],
    ];
    const urls = new Set<string>();
    for (const item of items) {
      if (!item) continue;
      if (item.promptImageUrl) urls.add(item.promptImageUrl);
      for (const imgOpt of item.optionImages || []) {
        if (imgOpt.url) urls.add(imgOpt.url);
      }
      const cardImg = normalizeFlashcardImageUrl(item.card.keyword.imageUrl);
      if (cardImg) urls.add(cardImg);
    }

    for (const url of urls) {
      if (brokenImageUrls[url]) continue;
      const img = new window.Image();
      img.referrerPolicy = 'no-referrer';
      img.src = url;
    }
  }, [
    phase,
    isReferencePreview,
    quizIndex,
    verificationPlan.quizItems,
    brokenImageUrls,
  ]);

  useEffect(() => {
    if (!activeStepTimer.active || timerPaused || secondsLeft <= 0) {
      return;
    }
    const interval = setInterval(() => {
      setSecondsLeft((prev) => {
        const next = Math.max(0, prev - 1);
        if (next >= 1 && next <= 5) {
          playTimerTickSound(next <= 3);
        }
        return next;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [activeStepTimer.active, timerPaused, secondsLeft]);

  useEffect(() => {
    if (!activeStepTimer.active || timerPaused || secondsLeft !== 0) {
      return;
    }
    if (handledTimeoutKeyRef.current === activeStepTimer.key) {
      return;
    }
    handledTimeoutKeyRef.current = activeStepTimer.key;
    onStepTimeoutRef.current();
  }, [activeStepTimer.active, activeStepTimer.key, timerPaused, secondsLeft]);

  // Tự động phát âm mặt trước khi đang ở chế độ Lật thẻ
  useEffect(() => {
    const activeFlip = isReferencePreview ? refFlipped : flipped;
    const isFlashcardView = isReferencePreview || phase === 'flashcard';
    if (
      !autoSpeechEnabled ||
      !isFlashcardView ||
      !currentCard ||
      !activeTtsLang ||
      activeFlip
    ) {
      return;
    }

    const textToSpeak = currentCard.keyword.term?.trim();
    if (textToSpeak) {
      const timer = setTimeout(() => {
        speakTextWithTts(textToSpeak, activeTtsLang, false);
      }, 140);
      return () => clearTimeout(timer);
    }
  }, [
    phase,
    isReferencePreview,
    currentIndex,
    refIndex,
    flipped,
    refFlipped,
    autoSpeechEnabled,
    currentCard,
    activeTtsLang,
  ]);

  // Tự động phát âm ở câu hỏi trắc nghiệm chiều Từ -> Nghĩa (không lộ đáp án ở chiều Nghĩa -> Từ)
  useEffect(() => {
    if (
      !autoSpeechEnabled ||
      isReferencePreview ||
      phase !== 'quiz' ||
      !currentQuizItem?.spokenText ||
      !currentQuizItem.spokenLang
    ) {
      return;
    }
    const timer = setTimeout(() => {
      speakTextWithTts(
        currentQuizItem.spokenText!,
        currentQuizItem.spokenLang!,
        false
      );
    }, 150);
    return () => clearTimeout(timer);
  }, [phase, isReferencePreview, quizIndex, autoSpeechEnabled, currentQuizItem]);

  // Tính kết quả khách quan chỉ cho các thẻ đã thực sự học/kiểm chứng trong phiên (an toàn cho bộ thẻ lớn)
  const sessionOutcomes = useMemo(() => {
    const quizKeySet = new Set(verificationPlan.quizCardKeys);
    const matchedSet = new Set(completedMatchKeys);
    const mistakenSet = new Set(matchMistakenKeys);
    const interactedKeys = new Set<string>([
      ...Object.keys(flashcardChoices),
      ...completedMatchKeys,
      ...matchMistakenKeys,
      ...Object.keys(quizResultsByKey),
    ]);

    const targetCards =
      interactedKeys.size > 0
        ? cards.filter((c) =>
            interactedKeys.has(makeSrsCardKey(c.lessonId, c.keyword.term))
          )
        : cards;

    return targetCards.map((card) => {
      const k = makeSrsCardKey(card.lessonId, card.keyword.term);
      const prevSrs = srsStates[k];
      const hasQuiz = quizKeySet.has(k);
      const quizPassed = quizResultsByKey[k] === true;
      const quizFailed = quizResultsByKey[k] === false;

      return computeVerifiedSrsOutcome({
        card,
        prevSrs,
        todayStr,
        hadFlashcardForgot: flashcardChoices[k] === 'forgot',
        hadMatchMistake: mistakenSet.has(k),
        hadQuizWrong: quizFailed,
        passedQuiz: quizPassed,
        passedMatchOnly: !hasQuiz && matchedSet.has(k),
      });
    });
  }, [
    cards,
    srsStates,
    todayStr,
    verificationPlan.quizCardKeys,
    completedMatchKeys,
    matchMistakenKeys,
    quizResultsByKey,
    flashcardChoices,
  ]);

  if (cards.length === 0) return null;

  const startVerificationFromFlashcard = (
    updatedChoices: Record<string, 'forgot' | 'understood'>
  ) => {
    const plan = buildVerificationPlan({
      cards,
      srsStates,
      distractorPool,
      flashcardChoices: updatedChoices,
      todayStr,
    });
    setVerificationPlan(plan);
    setBoardIndex(0);
    setSelectedLeftKey(null);
    setMatchedKeysOnBoard([]);
    setCompletedMatchKeys([]);
    setMatchMistakenKeys([]);
    setMatchMistakeCount(0);
    setMatchBanner(null);
    setQuizIndex(0);
    setQuizAnswers({});
    setQuizResultsByKey({});
    setTimedOutBoardIds({});
    setBoardRetryNonce(0);
    setQuizTimedOutIds({});
    setFastQuizCorrectIds({});
    setFastMatchingBoards({});
    setFcTimeoutNotice(null);
    setTimerPaused(false);
    handledTimeoutKeyRef.current = null;

    if (plan.matchingBoards.length > 0) {
      setPhase('matching');
    } else if (plan.quizItems.length > 0) {
      setPhase('quiz');
    } else {
      setPhase('finished');
    }
  };

  const handleFlipCard = () => {
    playCardFlipSound();
    setFcTimeoutNotice(null);
    if (isReferencePreview) {
      setRefFlipped((f) => !f);
    } else {
      setFlipped((f) => !f);
    }
  };

  const handleFlashcardChoice = (
    choice: 'forgot' | 'understood',
    event?: React.MouseEvent,
    customFeedbackText?: string
  ) => {
    if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current);

    const origin = event
      ? { x: event.clientX, y: event.clientY }
      : undefined;

    if (choice === 'forgot') {
      playCardEncouragingSound();
      triggerEncouragingFeedbackBurst(origin);
    } else {
      playCardGoodSound();
      triggerGoodFeedbackBurst(origin);
    }

    const updatedChoices = {
      ...flashcardChoices,
      [cardKey]: choice,
    };
    setFlashcardChoices(updatedChoices);
    setFcTimeoutNotice(null);
    setFcFeedback(
      choice === 'forgot'
        ? {
            type: 'forgot',
            text:
              customFeedbackText ||
              `Rất trung thực! Hệ thống đã đánh dấu "${currentCard.keyword.term}" để em ôn kỹ hơn.`,
          }
        : {
            type: 'understood',
            text:
              customFeedbackText ||
              `Đã ghi nhận làm quen! Từ "${currentCard.keyword.term}" sẽ vào vòng kiểm chứng.`,
          }
    );

    advanceTimerRef.current = setTimeout(() => {
      setFcFeedback(null);
      setFlipped(false);

      if (currentIndex + 1 < cards.length) {
        setSlideDirection('next');
        setCurrentIndex((prev) => prev + 1);
      } else {
        startVerificationFromFlashcard(updatedChoices);
      }
    }, 520);
  };

  const handleSelectMatchRight = (
    rightKey: string,
    event?: React.MouseEvent
  ) => {
    if (
      !currentBoard ||
      isCurrentBoardTimedOut ||
      matchedKeysOnBoard.includes(rightKey)
    ) {
      return;
    }
    if (!selectedLeftKey) {
      setMatchBanner({
        type: 'info',
        text: 'Em hãy bấm chọn 1 thẻ ở cột bên trái trước nhé.',
      });
      return;
    }

    const origin = event
      ? { x: event.clientX, y: event.clientY }
      : undefined;

    if (selectedLeftKey === rightKey) {
      const matchedItem = currentBoard.leftItems.find((i) => i.key === rightKey);
      const nextBoardMatched = [...matchedKeysOnBoard, rightKey];
      const completedCurrentBoard =
        nextBoardMatched.length === currentBoard.leftItems.length;

      if (completedCurrentBoard) {
        playQuizCorrectSound();
        triggerMiniConfetti(origin);
        if (
          timerEnabled &&
          activeStepTimer.total > 0 &&
          secondsLeft / activeStepTimer.total > 0.5
        ) {
          setFastMatchingBoards((prev) => ({
            ...prev,
            [currentBoard.id]: true,
          }));
        }
      } else {
        playCardGoodSound();
        triggerGoodFeedbackBurst(origin);
      }

      setMatchedKeysOnBoard(nextBoardMatched);
      setCompletedMatchKeys((prev) =>
        prev.includes(rightKey) ? prev : [...prev, rightKey]
      );
      setSelectedLeftKey(null);
      setMatchErrorPair(null);
      setMatchBanner({
        type: 'success',
        text: matchedItem
          ? `Chính xác: "${matchedItem.term}" nghĩa là "${matchedItem.meaning}".`
          : 'Ghép cặp chính xác!',
      });
    } else {
      playCardEncouragingSound();
      const leftItem = currentBoard.leftItems.find(
        (i) => i.key === selectedLeftKey
      );
      setMatchMistakeCount((c) => c + 1);
      setMatchMistakenKeys((prev) =>
        prev.includes(selectedLeftKey) ? prev : [...prev, selectedLeftKey]
      );
      setMatchErrorPair({ leftKey: selectedLeftKey, rightKey });
      setSelectedLeftKey(null);
      setMatchBanner({
        type: 'error',
        text: leftItem
          ? `Chưa khớp rồi, thử lại nhé! Từ "${leftItem.term}" đã được ghi nhận để ôn kỹ hơn.`
          : 'Chưa khớp rồi, em thử chọn lại nhé!',
      });
      if (matchErrorTimerRef.current) clearTimeout(matchErrorTimerRef.current);
      matchErrorTimerRef.current = setTimeout(() => {
        setMatchErrorPair(null);
      }, 650);
    }
  };

  const handleRetryCurrentBoard = () => {
    if (!currentBoard) return;
    playCardNavigateSound();
    setSelectedLeftKey(null);
    setMatchErrorPair(null);
    setMatchBanner(null);
    setMatchedKeysOnBoard([]);
    setTimedOutBoardIds((prev) => ({ ...prev, [currentBoard.id]: false }));
    setBoardRetryNonce((n) => n + 1);
  };

  const handleNextMatchingStep = () => {
    playCardNavigateSound();
    setSelectedLeftKey(null);
    setMatchErrorPair(null);
    setMatchBanner(null);
    setMatchedKeysOnBoard([]);

    if (boardIndex + 1 < verificationPlan.matchingBoards.length) {
      setBoardIndex((idx) => idx + 1);
    } else if (verificationPlan.quizItems.length > 0) {
      setPhase('quiz');
    } else {
      setPhase('finished');
    }
  };

  const handleAnswerVerificationQuiz = (
    optIndex: number,
    event?: React.MouseEvent
  ) => {
    if (
      !currentQuizItem ||
      quizAnswers[currentQuizItem.id] !== undefined ||
      quizTimedOutIds[currentQuizItem.id]
    ) {
      return;
    }
    const isCorrect = optIndex === currentQuizItem.correctIndex;
    const origin = event
      ? { x: event.clientX, y: event.clientY }
      : undefined;

    if (isCorrect) {
      playQuizCorrectSound();
      triggerMiniConfetti(origin);
      if (
        timerEnabled &&
        activeStepTimer.total > 0 &&
        secondsLeft / activeStepTimer.total > 0.5
      ) {
        setFastQuizCorrectIds((prev) => ({
          ...prev,
          [currentQuizItem.id]: true,
        }));
      }
    } else {
      playCardEncouragingSound();
      triggerEncouragingFeedbackBurst(origin);
    }

    setQuizAnswers((prev) => ({
      ...prev,
      [currentQuizItem.id]: optIndex,
    }));
    setQuizResultsByKey((prev) => ({
      ...prev,
      [currentQuizItem.cardKey]: isCorrect,
    }));
  };

  const handleNextQuizQuestion = () => {
    playCardNavigateSound();
    if (quizIndex + 1 < verificationPlan.quizItems.length) {
      setQuizIndex((idx) => idx + 1);
    } else {
      setPhase('finished');
    }
  };

  onStepTimeoutRef.current = () => {
    if (isReferencePreview || phase === 'finished') return;

    if (phase === 'flashcard' && currentCard) {
      playTimerExpiredSound();
      if (!flipped) {
        setFlipped(true);
        setFcTimeoutNotice(
          'Hết giờ nhẩm nghĩa! Em xem lại nghĩa rồi chọn mức nhớ bên dưới nhé.'
        );
      } else if (!fcFeedback) {
        handleFlashcardChoice(
          'forgot',
          undefined,
          `Hết giờ chọn mức nhớ — Hệ thống đã đánh dấu "${currentCard.keyword.term}" để em ôn lại.`
        );
      }
      return;
    }

    if (phase === 'matching' && currentBoard && !isCurrentBoardCompleted) {
      playTimerExpiredSound();
      setTimedOutBoardIds((prev) => ({ ...prev, [currentBoard.id]: true }));
      setSelectedLeftKey(null);
      setMatchErrorPair(null);
      const unmatchedKeys = currentBoard.leftItems
        .map((i) => i.key)
        .filter((k) => !matchedKeysOnBoard.includes(k));
      if (unmatchedKeys.length > 0) {
        setMatchMistakenKeys((prev) => {
          const next = new Set(prev);
          for (const k of unmatchedKeys) next.add(k);
          return Array.from(next);
        });
      }
      setMatchBanner({
        type: 'error',
        text: `Hết giờ tập trung! ${unmatchedKeys.length} cặp chưa nối xong đã được xếp vào Cần ôn (+1 ngày).`,
      });
      return;
    }

    if (
      phase === 'quiz' &&
      currentQuizItem &&
      quizAnswers[currentQuizItem.id] === undefined
    ) {
      playTimerExpiredSound();
      setQuizTimedOutIds((prev) => ({ ...prev, [currentQuizItem.id]: true }));
      setQuizResultsByKey((prev) => ({
        ...prev,
        [currentQuizItem.cardKey]: false,
      }));
    }
  };

  const handleRestartSession = () => {
    if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current);
    if (matchErrorTimerRef.current) clearTimeout(matchErrorTimerRef.current);
    setConfirmExitOpen(false);
    const freshPlan = buildVerificationPlan({
      cards,
      srsStates,
      distractorPool,
      todayStr,
    });
    setVerificationPlan(freshPlan);
    setIsReferencePreview(false);
    setRefIndex(0);
    setRefFlipped(false);
    setCurrentIndex(0);
    setFlipped(false);
    setFlashcardChoices({});
    setFcFeedback(null);
    setFcTimeoutNotice(null);
    setBoardIndex(0);
    setSelectedLeftKey(null);
    setMatchedKeysOnBoard([]);
    setCompletedMatchKeys([]);
    setMatchMistakenKeys([]);
    setMatchMistakeCount(0);
    setMatchErrorPair(null);
    setMatchBanner(null);
    setTimedOutBoardIds({});
    setBoardRetryNonce(0);
    setQuizIndex(0);
    setQuizAnswers({});
    setQuizResultsByKey({});
    setQuizTimedOutIds({});
    setFastQuizCorrectIds({});
    setFastMatchingBoards({});
    setTimerPaused(false);
    handledTimeoutKeyRef.current = null;

    if (resolvedMode === 'verify') {
      if (freshPlan.matchingBoards.length > 0) setPhase('matching');
      else if (freshPlan.quizItems.length > 0) setPhase('quiz');
      else setPhase('flashcard');
    } else {
      setPhase('flashcard');
    }
  };

  const handleClose = () => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    onClose();
  };

  const handleCompleteSession = async () => {
    setConfirmExitOpen(false);
    setSaving(true);
    try {
      const updatedSrsPatch: Record<string, SrsCardProgress> = {};
      for (const outcome of sessionOutcomes) {
        updatedSrsPatch[outcome.cardKey] = outcome.nextState;
      }
      const summaryNote = buildVerifiedSummaryNote(sessionOutcomes);
      await onSaveProgress({
        updatedSrsPatch,
        summaryNote,
      });
      handleClose();
    } finally {
      setSaving(false);
    }
  };

  // Danh sách các chặng hiển thị trên thanh Stepper
  const hasMatching = verificationPlan.matchingBoards.length > 0;
  const hasQuiz = verificationPlan.quizItems.length > 0;
  const hasImageQuiz = verificationPlan.quizItems.some(
    (q) => q.direction === 'term_to_image' || q.direction === 'image_to_term'
  );
  const stepperItems: Array<{ id: StudyPhase; label: string }> = [
    ...(resolvedMode === 'learn'
      ? [{ id: 'flashcard' as const, label: 'Lật thẻ làm quen' }]
      : []),
    ...(hasMatching ? [{ id: 'matching' as const, label: 'Nối từ 2 cột' }] : []),
    ...(hasQuiz
      ? [
          {
            id: 'quiz' as const,
            label: hasImageQuiz ? 'Trắc nghiệm & Chọn tranh' : 'Trắc nghiệm',
          },
        ]
      : []),
    { id: 'finished' as const, label: 'Kết quả' },
  ];
  const activeStepIdx = stepperItems.findIndex((s) => s.id === phase);

  const isBoardCompleted = isCurrentBoardCompleted;
  const activeUrgency = getTimerUrgencyLevel(
    secondsLeft,
    activeStepTimer.total
  );
  const fastAnswerCount =
    Object.keys(fastQuizCorrectIds).length +
    Object.keys(fastMatchingBoards).length;

  const masteredCount = sessionOutcomes.filter(
    (o) => o.nextState.level >= 3
  ).length;
  const dueSoonCount = sessionOutcomes.filter(
    (o) => o.nextState.level === 2
  ).length;
  const forgotCount = sessionOutcomes.filter(
    (o) => o.nextState.level <= 1
  ).length;
  const firstTryCorrectCount = sessionOutcomes.filter(
    (o) => !o.hadMistake
  ).length;

  const hasInProgressSession =
    phase !== 'finished' &&
    (Object.keys(flashcardChoices).length > 0 ||
      matchedKeysOnBoard.length > 0 ||
      completedMatchKeys.length > 0 ||
      Object.keys(quizAnswers).length > 0 ||
      currentIndex > 0 ||
      boardIndex > 0 ||
      quizIndex > 0);

  const handleRequestClose = () => {
    if (saving) return;
    if (hasInProgressSession) {
      setConfirmExitOpen(true);
      return;
    }
    handleClose();
  };

  const activeFlashcardFlipped = isReferencePreview ? refFlipped : flipped;
  const activeFlashcardIdx = isReferencePreview ? refIndex : currentIndex;

  return (
    <ModalDialog
      open={true}
      onClose={handleClose}
      closedBy={saving || hasInProgressSession ? 'none' : 'closerequest'}
      ariaLabel={title}
      className="max-w-2xl"
    >
      <div
        data-prevent-pull-to-refresh="true"
        className="w-full overscroll-contain rounded-3xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-bold uppercase tracking-wider text-brand-700 dark:text-brand-400">
                {currentCard.subject} • {currentCard.unitTitle}
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                  resolvedMode === 'verify'
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                    : 'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300'
                }`}
              >
                {resolvedMode === 'verify' ? (
                  <>
                    <ShieldCheck className="h-3 w-3" />
                    Kiểm chứng ôn tập
                  </>
                ) : (
                  <>
                    <BookOpen className="h-3 w-3" />
                    Học &amp; Kiểm chứng
                  </>
                )}
              </span>
            </div>
            <h2 className="mt-0.5 text-lg font-extrabold text-slate-900 dark:text-white truncate">
              {title}
            </h2>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
            {phase !== 'finished' && !isReferencePreview && timerEnabled && (
              <button
                type="button"
                onClick={() => {
                  playCardSelectSound();
                  setTimerPaused((p) => !p);
                }}
                title={
                  timerPaused
                    ? 'Tiếp tục đồng hồ tập trung'
                    : 'Tạm dừng đồng hồ (khi cần giải thích thêm)'
                }
                className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-bold transition active:scale-95 ${
                  timerPaused
                    ? 'border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                    : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                }`}
              >
                {timerPaused ? (
                  <>
                    <Play className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                    <span className="hidden sm:inline">Tiếp tục</span>
                  </>
                ) : (
                  <>
                    <Pause className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Tạm dừng</span>
                  </>
                )}
              </button>
            )}

            {phase !== 'finished' && !isReferencePreview && (
              <button
                type="button"
                onClick={() => {
                  playCardSelectSound();
                  setTimerEnabled((prev) => {
                    const next = !prev;
                    if (next) {
                      setTimerPaused(false);
                      setSecondsLeft(activeStepTimer.total);
                      handledTimeoutKeyRef.current = null;
                    }
                    return next;
                  });
                }}
                title={
                  timerEnabled
                    ? 'Tắt hẹn giờ tập trung'
                    : 'Bật hẹn giờ tập trung'
                }
                className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-bold transition active:scale-95 ${
                  timerEnabled
                    ? 'border border-brand-300 bg-brand-50 text-brand-800 hover:bg-brand-100 dark:border-brand-800 dark:bg-brand-950/60 dark:text-brand-300'
                    : 'border border-slate-200 bg-slate-100 text-slate-500 hover:bg-slate-200 dark:border-slate-800 dark:bg-slate-800 dark:text-slate-400'
                }`}
              >
                {timerEnabled ? (
                  <>
                    <Timer className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
                    <span className="hidden sm:inline">Hẹn giờ: Bật</span>
                  </>
                ) : (
                  <>
                    <TimerOff className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Hẹn giờ: Tắt</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                const next = !sfxEnabled;
                setSfxEnabledState(next);
                setSfxEnabled(next);
                if (next) playCardSelectSound();
              }}
              title={
                sfxEnabled
                  ? 'Tắt âm thanh hiệu ứng tương tác'
                  : 'Bật âm thanh hiệu ứng tương tác'
              }
              className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-bold transition active:scale-95 ${
                sfxEnabled
                  ? 'border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : 'border border-slate-200 bg-slate-100 text-slate-500 hover:bg-slate-200 dark:border-slate-800 dark:bg-slate-800 dark:text-slate-400'
              }`}
            >
              {sfxEnabled ? (
                <>
                  <Music className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span className="hidden sm:inline">Âm thanh: Bật</span>
                </>
              ) : (
                <>
                  <VolumeX className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Âm thanh: Tắt</span>
                </>
              )}
            </button>

            {activeTtsLang && (
              <button
                type="button"
                onClick={() => setAutoSpeechEnabled((prev) => !prev)}
                title={autoSpeechEnabled ? 'Tắt tự động đọc' : 'Bật tự động đọc phát âm'}
                className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-bold transition active:scale-95 ${
                  autoSpeechEnabled
                    ? 'border border-brand-300 bg-brand-50 text-brand-800 hover:bg-brand-100 dark:border-brand-800 dark:bg-brand-950/60 dark:text-brand-300'
                    : 'border border-slate-200 bg-slate-100 text-slate-500 hover:bg-slate-200 dark:border-slate-800 dark:bg-slate-800 dark:text-slate-400'
                }`}
              >
                {autoSpeechEnabled ? (
                  <>
                    <Volume2 className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
                    <span className="hidden sm:inline">Tự đọc: Bật</span>
                  </>
                ) : (
                  <>
                    <VolumeX className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Tự đọc: Tắt</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={handleRequestClose}
              disabled={saving}
              aria-label="Đóng"
              className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 disabled:opacity-50 active:scale-95 dark:hover:bg-slate-800"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {confirmExitOpen && hasInProgressSession && (
          <div className="mt-3 rounded-2xl border border-amber-300 bg-amber-50/95 px-3.5 py-2.5 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2 dark:border-amber-800 dark:bg-amber-950/55 dark:text-amber-200">
            <span className="inline-flex items-center gap-1.5 font-bold">
              <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              Em đang học dở phiên Flashcard. Thoát bây giờ sẽ mất tiến độ chưa lưu.
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setConfirmExitOpen(false)}
                className="rounded-xl bg-amber-600 px-3 py-1.5 text-xs font-extrabold text-white hover:bg-amber-700 active:scale-95 transition"
              >
                Tiếp tục học
              </button>
              <button
                type="button"
                onClick={handleClose}
                className="rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200 transition"
              >
                Vẫn thoát
              </button>
            </div>
          </div>
        )}

        {/* Thanh chuyển 2 chế độ to rõ (Lật thẻ Flashcard <-> Kiểm chứng trí nhớ) */}
        {phase !== 'finished' && (hasMatching || hasQuiz || resolvedMode === 'verify') && (
          <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-2xl bg-slate-100 p-1 dark:bg-slate-800/80">
            <button
              type="button"
              onClick={() => {
                playCardSelectSound();
                if (phase !== 'flashcard') {
                  setIsReferencePreview(true);
                }
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold transition ${
                isReferencePreview || phase === 'flashcard'
                  ? 'bg-white text-brand-700 shadow-xs dark:bg-slate-900 dark:text-brand-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5 shrink-0" />
              <span>
                {resolvedMode === 'learn' && phase === 'flashcard'
                  ? `Lật thẻ làm quen (${cards.length})`
                  : `Lật thẻ xem lại (${cards.length})`}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (isReferencePreview) {
                  playCardSelectSound();
                  setIsReferencePreview(false);
                } else if (phase === 'flashcard') {
                  playCardNavigateSound();
                  startVerificationFromFlashcard(flashcardChoices);
                }
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold transition ${
                !isReferencePreview && (phase === 'matching' || phase === 'quiz')
                  ? 'bg-white text-emerald-700 shadow-xs dark:bg-slate-900 dark:text-emerald-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">
                Kiểm chứng (Nối từ &amp; Trắc nghiệm)
              </span>
              <span className="sm:hidden">Kiểm chứng</span>
            </button>
          </div>
        )}

        {/* Stepper chặng kiểm chứng */}
        {!isReferencePreview && phase !== 'flashcard' && stepperItems.length > 1 && (
          <div className="mt-3 flex items-center gap-1.5 overflow-x-auto pb-1 text-[11px] font-bold">
            {stepperItems.map((stepItem, idx) => {
              const isCurrent = idx === activeStepIdx;
              const isDone = idx < activeStepIdx;
              return (
                <div key={stepItem.id} className="flex items-center gap-1.5 shrink-0">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 transition ${
                      isCurrent
                        ? 'bg-brand-600 text-white shadow-2xs'
                        : isDone
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                        : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                    }`}
                  >
                    <span>{idx + 1}.</span>
                    <span>{stepItem.label}</span>
                  </span>
                  {idx < stepperItems.length - 1 && (
                    <ChevronRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* GIAI ĐOẠN 4: TỔNG KẾT KHÁCH QUAN */}
        {phase === 'finished' && !isReferencePreview ? (
          <div className="py-6 text-center space-y-5 animate-card-next">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-emerald-100 text-emerald-600 shadow-inner dark:bg-emerald-950 dark:text-emerald-400">
              <PartyPopper className="h-8 w-8 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div>
              <h3 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">
                Hoàn thành kiểm chứng ({sessionOutcomes.length} thẻ
                {sessionOutcomes.length < cards.length
                  ? ` trong bộ ${cards.length} thẻ`
                  : ''}
                )
              </h3>
              <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                Đúng ngay lần đầu:{' '}
                <strong className="text-slate-900 dark:text-white">
                  {firstTryCorrectCount}/{sessionOutcomes.length} thẻ
                </strong>
                . Hệ thống đã cập nhật lịch ôn theo kết quả thực tế của em.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2.5 max-w-md mx-auto">
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3 shadow-2xs dark:border-emerald-900 dark:bg-emerald-950/30">
                <div className="text-2xl font-black text-emerald-700 dark:text-emerald-300">
                  {masteredCount}
                </div>
                <div className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 dark:text-emerald-400">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" />
                  Nhớ kỹ (+14 ngày)
                </div>
              </div>
              <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3 shadow-2xs dark:border-amber-900 dark:bg-amber-950/30">
                <div className="text-2xl font-black text-amber-700 dark:text-amber-300">
                  {dueSoonCount}
                </div>
                <div className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 dark:text-amber-400">
                  <span className="h-2 w-2 rounded-full bg-amber-500" />
                  Tạm nhớ (+3 ngày)
                </div>
              </div>
              <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-3 shadow-2xs dark:border-rose-900 dark:bg-rose-950/30">
                <div className="text-2xl font-black text-rose-700 dark:text-rose-300">
                  {forgotCount}
                </div>
                <div className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-800 dark:text-rose-400">
                  <span className="h-2 w-2 rounded-full bg-rose-500" />
                  Cần ôn (+1 ngày)
                </div>
              </div>
            </div>

            {forgotCount > 0 && (
              <div className="max-w-lg mx-auto rounded-2xl border border-rose-200 bg-rose-50/60 p-3.5 text-left dark:border-rose-900/60 dark:bg-rose-950/30 space-y-2">
                <div className="text-xs font-extrabold text-rose-800 dark:text-rose-300">
                  Các từ sẽ tự động hiện lại vào ngày mai ({forgotCount} thẻ):
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {sessionOutcomes
                    .filter((o) => o.nextState.level <= 1)
                    .map((o) => (
                      <span
                        key={o.cardKey}
                        className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-xs font-bold text-rose-900 border border-rose-200 dark:bg-slate-900 dark:border-rose-800 dark:text-rose-200"
                      >
                        <span>{o.card.keyword.term}</span>
                        <span className="font-normal opacity-75">
                          ({o.card.keyword.meaning})
                        </span>
                      </span>
                    ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-center gap-2">
              {fastAnswerCount > 0 && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-extrabold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                  <Zap className="h-3.5 w-3.5 text-amber-500" />
                  Phản xạ nhanh: {fastAnswerCount} lượt
                </span>
              )}
            </div>

            <div className="flex flex-wrap justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={handleRestartSession}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-bold text-slate-700 shadow-2xs hover:bg-slate-50 active:scale-95 transition dark:border-slate-700 dark:text-slate-300"
              >
                <RotateCw className="h-4 w-4" />
                Luyện lại lần nữa
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleCompleteSession()}
                className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-6 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-brand-700 active:scale-95 transition disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                {saving ? 'Đang lưu tiến độ...' : 'Hoàn thành & Lưu kết quả'}
              </button>
            </div>
          </div>
        ) : phase === 'matching' && !isReferencePreview && currentBoard ? (
          /* GIAI ĐOẠN 2: NỐI TỪ 2 CỘT */
          <div className="mt-4 space-y-4 animate-card-next">
            <FocusCountdownBar
              secondsLeft={secondsLeft}
              totalSeconds={activeStepTimer.total}
              enabled={timerEnabled}
              paused={timerPaused}
              hintLabel={activeStepTimer.hintLabel}
              expiredLabel="Hết giờ nối từ!"
            />
            {isBoardCompleted && fastMatchingBoards[currentBoard.id] && (
              <div className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-extrabold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
                <Zap className="h-3.5 w-3.5 text-amber-500" />
                Phản xạ nhanh! Em nối xong bảng khi vẫn còn nhiều thời gian.
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Link2 className="h-4 w-4 text-brand-600 dark:text-brand-400" />
                  <span>
                    Nối từ 2 cột
                    {verificationPlan.matchingBoards.length > 1
                      ? ` • Bảng ${boardIndex + 1}/${verificationPlan.matchingBoards.length}`
                      : ''}
                  </span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Chọn 1 thẻ bên trái rồi ghép với nghĩa đúng ở bên phải.
                </p>
              </div>
              <div className="flex items-center gap-1.5 text-xs font-bold">
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  Đã nối: {matchedKeysOnBoard.length}/{currentBoard.leftItems.length}
                </span>
                {matchMistakeCount > 0 && (
                  <span className="rounded-full bg-rose-100 px-2.5 py-1 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300">
                    Nhầm: {matchMistakeCount}
                  </span>
                )}
              </div>
            </div>

            {matchBanner && (
              <div
                className={`rounded-xl border px-3.5 py-2 text-xs font-bold flex items-center gap-2 ${
                  matchBanner.type === 'success'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : matchBanner.type === 'error'
                    ? 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300'
                    : 'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-300'
                }`}
              >
                {matchBanner.type === 'error' ? (
                  <XCircle className="h-4 w-4 shrink-0" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                )}
                <span>{matchBanner.text}</span>
              </div>
            )}

            <div
              className={`grid grid-cols-2 gap-2.5 sm:gap-4 rounded-2xl p-1 transition ${getUrgencyFrameClass(
                activeUrgency,
                timerEnabled && !isBoardCompleted && !isCurrentBoardTimedOut,
                timerPaused
              )}`}
            >
              {/* Cột trái */}
              <div className="space-y-2 min-w-0">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                  Từ / Mẫu câu
                </div>
                {currentBoard.leftItems.map((item) => {
                  const isMatched = matchedKeysOnBoard.includes(item.key);
                  const isSelected = selectedLeftKey === item.key;
                  const isError = matchErrorPair?.leftKey === item.key;
                  return (
                    <div
                      key={item.key}
                      className={`flex items-stretch rounded-2xl border transition ${
                        isMatched
                          ? 'border-emerald-300 bg-emerald-50/70 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200 opacity-85'
                          : isError
                          ? 'border-rose-500 bg-rose-50 text-rose-900 dark:border-rose-700 dark:bg-rose-950/50 dark:text-rose-200'
                          : isSelected
                          ? 'border-brand-600 bg-brand-50 ring-2 ring-brand-500/30 text-brand-950 dark:bg-brand-950/60 dark:text-brand-100'
                          : 'border-slate-200 bg-white text-slate-900 hover:border-brand-400 dark:border-slate-700 dark:bg-slate-800/70 dark:text-white'
                      }`}
                    >
                      <button
                        type="button"
                        disabled={isMatched || isCurrentBoardTimedOut}
                        onClick={() => {
                          playCardSelectSound();
                          setSelectedLeftKey((prev) =>
                            prev === item.key ? null : item.key
                          );
                          setMatchErrorPair(null);
                        }}
                        className="flex-1 min-w-0 px-3 py-2.5 text-left flex items-center justify-between gap-1.5 disabled:cursor-default"
                      >
                        <div className="min-w-0">
                          <div className="text-xs sm:text-sm font-extrabold break-words">
                            {item.term}
                          </div>
                          {item.pronunciation && (
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                              {item.pronunciation}
                            </div>
                          )}
                        </div>
                        {isMatched && (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        )}
                      </button>

                      {item.ttsLang && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            speakTextWithTts(item.term, item.ttsLang, false);
                          }}
                          title="Nghe phát âm"
                          aria-label={`Nghe ${item.term}`}
                          className="shrink-0 px-2 border-l border-slate-200/70 text-slate-500 hover:text-brand-600 dark:border-slate-700 dark:text-slate-400"
                        >
                          <Volume2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Cột phải */}
              <div className="space-y-2 min-w-0">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                  Nghĩa / Đáp án
                </div>
                {currentBoard.rightItems.map((item) => {
                  const isMatched = matchedKeysOnBoard.includes(item.key);
                  const isError = matchErrorPair?.rightKey === item.key;
                  return (
                      <button
                        key={item.key}
                        type="button"
                        disabled={isMatched || isCurrentBoardTimedOut}
                        onClick={(e) => handleSelectMatchRight(item.key, e)}
                      className={`w-full min-h-[52px] rounded-2xl border px-3 py-2.5 text-left flex items-center justify-between gap-2 transition disabled:cursor-default ${
                        isMatched
                          ? 'border-emerald-300 bg-emerald-50/70 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200 opacity-85'
                          : isError
                          ? 'border-rose-500 bg-rose-50 text-rose-900 dark:border-rose-700 dark:bg-rose-950/50 dark:text-rose-200'
                          : 'border-slate-200 bg-slate-50/70 text-slate-800 hover:border-brand-400 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-100'
                      }`}
                    >
                      <span className="text-xs sm:text-sm font-bold break-words">
                        {item.meaning}
                      </span>
                      {isMatched && (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              {isCurrentBoardTimedOut && !isBoardCompleted ? (
                <button
                  type="button"
                  onClick={handleRetryCurrentBoard}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100 active:scale-95 transition dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  Làm lại bảng này
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                disabled={!isBoardCompleted && !isCurrentBoardTimedOut}
                onClick={handleNextMatchingStep}
                className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-5 py-2.5 text-xs sm:text-sm font-bold text-white shadow-sm hover:bg-brand-700 active:scale-95 transition disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <span>
                  {boardIndex + 1 < verificationPlan.matchingBoards.length
                    ? 'Sang bảng nối tiếp theo'
                    : hasQuiz
                    ? hasImageQuiz
                      ? 'Tiếp tục: Trắc nghiệm & Chọn tranh'
                      : 'Tiếp tục: Trắc nghiệm ngẫu nhiên'
                    : 'Xem kết quả'}
                </span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        ) : phase === 'quiz' && !isReferencePreview && currentQuizItem ? (
          /* GIAI ĐOẠN 3: TRẮC NGHIỆM NGẪU NHIÊN ĐẢO CHIỀU */
          (() => {
            const chosenIdx = quizAnswers[currentQuizItem.id];
            const isAnswered = chosenIdx !== undefined;
            const isQuizTimedOut = Boolean(quizTimedOutIds[currentQuizItem.id]);
            const isQuizResolved = isAnswered || isQuizTimedOut;
            const isCorrect = isAnswered && chosenIdx === currentQuizItem.correctIndex;
            const isFastCorrect = Boolean(fastQuizCorrectIds[currentQuizItem.id]);
            const quizCardTts = resolveCardTtsLang(currentQuizItem.card);
            const prevCardSrs = srsStates[currentQuizItem.cardKey];
            const canGraduate = Boolean(
              prevCardSrs &&
                prevCardSrs.level >= 2 &&
                prevCardSrs.lastReviewedDate &&
                prevCardSrs.lastReviewedDate < todayStr
            );

            return (
              <div className="mt-4 space-y-4 animate-card-next">
                <FocusCountdownBar
                  secondsLeft={secondsLeft}
                  totalSeconds={activeStepTimer.total}
                  enabled={timerEnabled}
                  paused={timerPaused}
                  hintLabel={activeStepTimer.hintLabel}
                  expiredLabel="Hết giờ câu này!"
                />
                <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                  <span>
                    Câu kiểm chứng {quizIndex + 1} / {verificationPlan.quizItems.length}
                  </span>
                  <span className="rounded-full bg-violet-100 px-2.5 py-0.5 text-[11px] font-bold text-violet-800 dark:bg-violet-950/70 dark:text-violet-300">
                    {currentQuizItem.direction === 'term_to_image'
                      ? 'Nghe & Nhìn từ -> Chọn tranh'
                      : currentQuizItem.direction === 'image_to_term'
                      ? 'Nhìn tranh -> Chọn từ'
                      : currentQuizItem.direction === 'meaning_to_term'
                      ? 'Đảo chiều: Nghĩa -> Từ'
                      : 'Từ -> Chọn nghĩa'}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-brand-500 transition-all duration-300"
                    style={{
                      width: `${Math.round(
                        ((quizIndex + 1) / verificationPlan.quizItems.length) * 100
                      )}%`,
                    }}
                  />
                </div>

                <div
                  className={`rounded-2xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 space-y-4 dark:border-slate-800 dark:bg-slate-800/40 ${getUrgencyFrameClass(
                    activeUrgency,
                    timerEnabled && !isQuizResolved,
                    timerPaused
                  )}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                      {currentQuizItem.prompt}
                    </div>
                    {currentQuizItem.spokenText && currentQuizItem.spokenLang && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            speakTextWithTts(
                              currentQuizItem.spokenText!,
                              currentQuizItem.spokenLang!,
                              false
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-xl bg-brand-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-brand-700"
                        >
                          <Volume2 className="h-3.5 w-3.5" />
                          Nghe
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            speakTextWithTts(
                              currentQuizItem.spokenText!,
                              currentQuizItem.spokenLang!,
                              true
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-xl border border-brand-300 bg-white px-2.5 py-1.5 text-xs font-bold text-brand-800 hover:bg-brand-50 dark:border-brand-800 dark:bg-slate-900 dark:text-brand-300"
                        >
                          <Turtle className="h-3.5 w-3.5" />
                          Chậm
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Tranh minh họa trên đề bài cho dạng Nhìn tranh -> Chọn từ */}
                  {currentQuizItem.direction === 'image_to_term' &&
                    currentQuizItem.promptImageUrl &&
                    (!brokenImageUrls[currentQuizItem.promptImageUrl] ? (
                      <div className="flex justify-center">
                        <div className="h-36 w-36 sm:h-40 sm:w-40 rounded-2xl border border-slate-200 bg-white p-2.5 shadow-xs flex items-center justify-center overflow-hidden dark:border-slate-700">
                          <img
                            src={currentQuizItem.promptImageUrl}
                            alt="Hình minh họa câu hỏi"
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setBrokenImageUrls((prev) => ({
                                ...prev,
                                [currentQuizItem.promptImageUrl!]: true,
                              }))
                            }
                            className="h-full w-full object-contain"
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-center text-xs font-bold text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                        Gợi ý nghĩa (ảnh tạm thời không tải được): &ldquo;
                        {currentQuizItem.card.keyword.meaning}&rdquo;
                      </div>
                    ))}

                  {/* Lưới 4 tranh đáp án cho dạng Nghe & Nhìn từ -> Chọn tranh */}
                  {currentQuizItem.direction === 'term_to_image' &&
                  currentQuizItem.optionImages &&
                  currentQuizItem.optionImages.length > 0 ? (
                    <div className="grid grid-cols-2 gap-3">
                      {currentQuizItem.optionImages.map((imgOpt, optIdx) => {
                        const isOptionCorrect =
                          optIdx === currentQuizItem.correctIndex;
                        const isPicked = chosenIdx === optIdx;
                        const isImgBroken = Boolean(brokenImageUrls[imgOpt.url]);

                        let tileClass =
                          'border-slate-200 bg-white hover:border-brand-400 hover:shadow-sm dark:border-slate-700 dark:bg-slate-900';
                        if (isQuizResolved) {
                          if (isOptionCorrect) {
                            tileClass =
                              'border-emerald-600 bg-emerald-50 ring-2 ring-emerald-500/25 dark:border-emerald-500 dark:bg-emerald-950/50';
                          } else if (isPicked) {
                            tileClass =
                              'border-rose-500 bg-rose-50 ring-2 ring-rose-500/20 dark:border-rose-600 dark:bg-rose-950/45';
                          } else {
                            tileClass =
                              'border-slate-200 bg-white/60 opacity-55 dark:border-slate-800 dark:bg-slate-900/50';
                          }
                        }

                        return (
                          <button
                            key={optIdx}
                            type="button"
                            disabled={isQuizResolved}
                            onClick={(e) =>
                              handleAnswerVerificationQuiz(optIdx, e)
                            }
                            className={`relative flex flex-col items-center justify-between gap-2 rounded-2xl border-2 p-2.5 transition disabled:cursor-default ${tileClass}`}
                          >
                            <div className="flex w-full items-center justify-between">
                              <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-slate-100 text-xs font-extrabold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                                {String.fromCharCode(65 + optIdx)}
                              </span>
                              {isQuizResolved && isOptionCorrect && (
                                <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                              )}
                              {isAnswered && isPicked && !isOptionCorrect && (
                                <XCircle className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                              )}
                            </div>

                            <div className="flex h-28 sm:h-32 w-full items-center justify-center overflow-hidden rounded-xl border border-slate-200/80 bg-white p-2">
                              {!isImgBroken ? (
                                <img
                                  src={imgOpt.url}
                                  alt={`Đáp án ${String.fromCharCode(65 + optIdx)}`}
                                  referrerPolicy="no-referrer"
                                  onError={() =>
                                    setBrokenImageUrls((prev) => ({
                                      ...prev,
                                      [imgOpt.url]: true,
                                    }))
                                  }
                                  className="h-full w-full object-contain"
                                />
                              ) : (
                                <div className="flex flex-col items-center gap-1 px-2 text-center text-xs font-semibold text-slate-500">
                                  <ImageOff className="h-5 w-5" />
                                  <span>{imgOpt.meaning}</span>
                                </div>
                              )}
                            </div>

                            {isQuizResolved && (
                              <div className="w-full text-center leading-tight">
                                <div className="truncate text-xs font-extrabold text-slate-900 dark:text-white">
                                  {imgOpt.term}
                                </div>
                                <div className="truncate text-xs text-slate-500 dark:text-slate-400">
                                  {imgOpt.meaning}
                                </div>
                              </div>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {currentQuizItem.options.map((opt, optIdx) => {
                        const isOptionCorrect =
                          optIdx === currentQuizItem.correctIndex;
                        const isPicked = chosenIdx === optIdx;
                        const showAudio = shouldShowQuizOptionAudio(
                          opt,
                          quizCardTts
                        );

                        let optClass =
                          'border-slate-200 bg-white text-slate-800 hover:border-brand-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100';
                        if (isQuizResolved) {
                          if (isOptionCorrect) {
                            optClass =
                              'border-emerald-600 bg-emerald-50 text-emerald-950 font-extrabold dark:border-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-200';
                          } else if (isPicked) {
                            optClass =
                              'border-rose-500 bg-rose-50 text-rose-900 line-through dark:border-rose-700 dark:bg-rose-950/50 dark:text-rose-200';
                          } else {
                            optClass =
                              'border-slate-200 bg-white/60 text-slate-400 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-500';
                          }
                        }

                        return (
                          <div
                            key={optIdx}
                            className={`flex items-stretch rounded-2xl border text-xs sm:text-sm font-semibold transition ${optClass}`}
                          >
                            <button
                              type="button"
                              disabled={isQuizResolved}
                              onClick={(e) =>
                                handleAnswerVerificationQuiz(optIdx, e)
                              }
                              className="flex-1 min-w-0 flex items-center gap-2.5 px-3.5 py-3 text-left rounded-l-2xl disabled:cursor-default"
                            >
                              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-xs font-extrabold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                                {String.fromCharCode(65 + optIdx)}
                              </span>
                              <span className="flex-1 break-words">{opt}</span>
                              {isQuizResolved && isOptionCorrect && (
                                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                              )}
                              {isAnswered && isPicked && !isOptionCorrect && (
                                <XCircle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                              )}
                            </button>

                            {showAudio && (
                              <button
                                type="button"
                                onClick={() =>
                                  speakTextWithTts(opt, quizCardTts, false)
                                }
                                title={`Nghe đáp án ${String.fromCharCode(65 + optIdx)}`}
                                className="shrink-0 px-2.5 border-l border-slate-200/80 text-slate-500 hover:text-brand-600 dark:border-slate-700 dark:text-slate-400"
                              >
                                <Volume2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Phản hồi sau khi chọn hoặc hết giờ */}
                  {isQuizResolved && (
                    isCorrect ? (
                      <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs font-bold text-emerald-900 flex flex-wrap items-center justify-between gap-2 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
                        <div className="flex items-center gap-2">
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                          <span>
                            {canGraduate
                              ? 'Chính xác! Thẻ này đã vượt qua kiểm chứng ở ngày ôn mới và đạt Đã nhớ kỹ (+14 ngày).'
                              : 'Chính xác! Ghi nhận Tạm nhớ (+3 ngày) và sẽ chốt Đã nhớ kỹ ở lần ôn tới.'}
                          </span>
                        </div>
                        {isFastCorrect && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-extrabold text-white">
                            <Zap className="h-3 w-3 text-amber-300" />
                            Phản xạ nhanh!
                          </span>
                        )}
                      </div>
                    ) : (
                      /* Bung lại thẻ Flashcard đầy đủ khi trả lời sai hoặc hết giờ */
                      <div className="rounded-2xl border border-rose-300 bg-rose-50/80 p-4 space-y-2.5 dark:border-rose-900 dark:bg-rose-950/35">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-rose-800 dark:text-rose-300">
                            {isQuizTimedOut && !isAnswered ? (
                              <>
                                <AlertCircle className="h-4 w-4" />
                                Hết giờ rồi — Xem lại thẻ ghi nhớ ngay bên dưới:
                              </>
                            ) : (
                              <>
                                <XCircle className="h-4 w-4" />
                                Chưa đúng — Xem lại thẻ ghi nhớ ngay bên dưới:
                              </>
                            )}
                          </span>
                          <span className="rounded-full bg-rose-600 px-2.5 py-0.5 text-[11px] font-bold text-white">
                            Tự động xếp Cần ôn (+1 ngày)
                          </span>
                        </div>
                        <div className="rounded-xl border border-slate-200 bg-white p-3.5 flex items-start gap-3 dark:border-slate-800 dark:bg-slate-900">
                          {(() => {
                            const reviewImgUrl = normalizeFlashcardImageUrl(
                              currentQuizItem.card.keyword.imageUrl
                            );
                            if (!reviewImgUrl || brokenImageUrls[reviewImgUrl]) {
                              return null;
                            }
                            return (
                              <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-1">
                                <img
                                  src={reviewImgUrl}
                                  alt={currentQuizItem.card.keyword.meaning}
                                  referrerPolicy="no-referrer"
                                  onError={() =>
                                    setBrokenImageUrls((prev) => ({
                                      ...prev,
                                      [reviewImgUrl]: true,
                                    }))
                                  }
                                  className="h-full w-full object-contain"
                                />
                              </div>
                            );
                          })()}
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <span className="text-base font-black text-slate-900 dark:text-white">
                                  {currentQuizItem.card.keyword.term}
                                </span>
                                {currentQuizItem.card.keyword.pronunciation && (
                                  <span className="ml-2 text-xs font-mono text-brand-700 dark:text-brand-400">
                                    {currentQuizItem.card.keyword.pronunciation}
                                  </span>
                                )}
                              </div>
                              {quizCardTts && (
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      speakTextWithTts(
                                        currentQuizItem.card.keyword.term,
                                        quizCardTts,
                                        false
                                      )
                                    }
                                    className="inline-flex items-center gap-1 rounded-lg bg-brand-50 px-2 py-1 text-[11px] font-bold text-brand-700 dark:bg-brand-950 dark:text-brand-300"
                                  >
                                    <Volume2 className="h-3 w-3" />
                                    Nghe
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      speakTextWithTts(
                                        currentQuizItem.card.keyword.term,
                                        quizCardTts,
                                        true
                                      )
                                    }
                                    className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                  >
                                    <Turtle className="h-3 w-3" />
                                    Chậm
                                  </button>
                                </div>
                              )}
                            </div>
                            <div className="text-sm font-extrabold text-brand-700 dark:text-brand-300">
                              Nghĩa: {currentQuizItem.card.keyword.meaning}
                            </div>
                            {currentQuizItem.card.keyword.example && (
                              <div className="text-xs text-slate-600 dark:text-slate-400">
                                Ví dụ: {currentQuizItem.card.keyword.example}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    )
                  )}
                </div>

                <div className="flex items-center justify-end border-t border-slate-100 pt-3 dark:border-slate-800">
                  <button
                    type="button"
                    disabled={!isQuizResolved}
                    onClick={handleNextQuizQuestion}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-5 py-2.5 text-xs sm:text-sm font-bold text-white shadow-sm hover:bg-brand-700 active:scale-95 transition disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <span>
                      {quizIndex + 1 < verificationPlan.quizItems.length
                        ? 'Câu tiếp theo'
                        : 'Xem kết quả tổng kết'}
                    </span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })()
        ) : (
          /* GIAI ĐOẠN 1 (LÀM QUEN) HOẶC CHẾ ĐỘ XEM LẠI THẺ THAM KHẢO */
          <div className="mt-4 space-y-4">
            {isReferencePreview && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-2 text-xs font-semibold text-amber-900 flex flex-wrap items-center justify-between gap-2 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                <span>
                  Chế độ xem lại thẻ tự do (không tự cộng điểm Đã nhớ).
                </span>
                <button
                  type="button"
                  onClick={() => {
                    playCardSelectSound();
                    setIsReferencePreview(false);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-brand-700 active:scale-95 transition"
                >
                  <ShieldCheck className="h-3 w-3" />
                  <span>Vào kiểm chứng</span>
                </button>
              </div>
            )}

            {!isReferencePreview && (
              <FocusCountdownBar
                secondsLeft={secondsLeft}
                totalSeconds={activeStepTimer.total}
                enabled={timerEnabled}
                paused={timerPaused}
                hintLabel={activeStepTimer.hintLabel}
                expiredLabel={
                  flipped
                    ? 'Hết thời gian chọn mức nhớ!'
                    : 'Hết giờ nhẩm nghĩa!'
                }
                compact
              />
            )}

            {!isReferencePreview && fcTimeoutNotice && !fcFeedback && (
              <div className="rounded-xl border border-amber-300 bg-amber-50/90 px-3.5 py-2 text-xs font-bold text-amber-900 flex items-center gap-2 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>{fcTimeoutNotice}</span>
              </div>
            )}

            {/* Thanh tiến độ */}
            <div className="flex items-center justify-between text-xs font-bold text-slate-500">
              <span>
                Thẻ {activeFlashcardIdx + 1} / {cards.length}
              </span>
              <SrsStatusBadge
                bucket={currentBucket}
                nextReviewDate={effectiveSrs?.nextReviewDate}
              />
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-brand-500 transition-all duration-300 shadow-xs"
                style={{
                  width: `${Math.round(((activeFlashcardIdx + 1) / cards.length) * 100)}%`,
                }}
              />
            </div>

            {/* Thẻ Flashcard chính với 3D Flip */}
            <div
              key={`${isReferencePreview ? 'ref' : 'learn'}_${activeFlashcardIdx}`}
              className={`w-full ${
                slideDirection === 'next'
                  ? 'animate-card-next'
                  : slideDirection === 'prev'
                  ? 'animate-card-prev'
                  : ''
              }`}
            >
              <div className="perspective-1000 w-full select-none">
                <div
                  onClick={handleFlipCard}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleFlipCard();
                    }
                  }}
                  aria-label={
                    activeFlashcardFlipped ? 'Lật về mặt trước' : 'Lật xem mặt sau'
                  }
                  className={`grid w-full min-h-[270px] cursor-pointer transition-transform duration-500 preserve-3d rounded-3xl ${
                    activeFlashcardFlipped ? 'rotate-y-180' : ''
                  } ${getUrgencyFrameClass(
                    activeUrgency,
                    timerEnabled && !isReferencePreview && !fcFeedback,
                    timerPaused
                  )}`}
                >
                  {/* Mặt trước */}
                  <div
                    className={`col-start-1 row-start-1 relative w-full min-h-[270px] backface-hidden rounded-3xl ${srsTheme.frontBorder} ${srsTheme.frontBg} p-5 sm:p-7 flex flex-col justify-between text-center shadow-md hover:shadow-lg transition-all duration-300 ${
                      activeFlashcardFlipped
                        ? 'opacity-0 invisible pointer-events-none'
                        : 'opacity-100 visible pointer-events-auto'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span
                        className={`rounded-lg bg-white/95 px-2.5 py-1 text-[11px] font-bold shadow-2xs dark:bg-slate-800 ${srsTheme.tagText}`}
                      >
                        Mặt trước (Từ / Mẫu câu / Câu hỏi)
                      </span>

                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200">
                        <RotateCw className="h-3.5 w-3.5" />
                        Bấm để lật thẻ
                      </span>
                    </div>

                    <div className="my-auto py-3 max-w-lg mx-auto space-y-3 w-full">
                      <div
                        lang={activeTtsLang || undefined}
                        className="text-3xl sm:text-4xl font-black text-slate-900 dark:text-white tracking-tight"
                      >
                        {currentCard.keyword.term}
                      </div>

                      {currentCard.keyword.pronunciation && (
                        <div className="text-sm sm:text-base font-mono font-semibold text-brand-700 dark:text-brand-400">
                          {currentCard.keyword.pronunciation}
                        </div>
                      )}

                      {activeTtsLang && (
                        <div
                          className="flex flex-wrap items-center justify-center gap-2 pt-2"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              speakTextWithTts(
                                currentCard.keyword.term,
                                activeTtsLang,
                                false
                              )
                            }
                            className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-brand-700 active:scale-95 transition"
                          >
                            <Volume2 className="h-4 w-4" />
                            Nghe phát âm ({activeTtsLang})
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              speakTextWithTts(
                                currentCard.keyword.term,
                                activeTtsLang,
                                true
                              )
                            }
                            className="inline-flex items-center gap-1.5 rounded-xl border border-brand-300 bg-white px-3 py-1.5 text-xs font-bold text-brand-800 hover:bg-brand-50 active:scale-95 transition dark:border-brand-800 dark:bg-slate-800 dark:text-brand-300"
                          >
                            <Turtle className="h-4 w-4" />
                            Đọc chậm
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Mặt sau */}
                  <div
                    className={`col-start-1 row-start-1 relative w-full min-h-[270px] backface-hidden rotate-y-180 rounded-3xl ${srsTheme.backBorder} ${srsTheme.backBg} p-5 sm:p-7 flex flex-col justify-between text-center shadow-md hover:shadow-lg transition-all duration-300 ${
                      !activeFlashcardFlipped
                        ? 'opacity-0 invisible pointer-events-none'
                        : 'opacity-100 visible pointer-events-auto'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span
                        className={`rounded-lg bg-white/95 px-2.5 py-1 text-[11px] font-bold shadow-2xs dark:bg-slate-800 ${srsTheme.tagText}`}
                      >
                        Mặt sau (Nghĩa / Đáp án)
                      </span>

                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200">
                        <RotateCw className="h-3.5 w-3.5" />
                        Bấm để quay lại
                      </span>
                    </div>

                    {(() => {
                      const backImageUrl = normalizeFlashcardImageUrl(
                        currentCard.keyword.imageUrl
                      );
                      const showBackImage =
                        Boolean(backImageUrl) && !brokenImageUrls[backImageUrl];

                      return (
                        <div className="my-auto py-2 max-w-lg mx-auto space-y-3 w-full">
                          {showBackImage ? (
                            <div className="flex flex-col sm:flex-row items-center justify-center gap-4 text-center sm:text-left">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setZoomedImage({
                                    url: backImageUrl,
                                    term: currentCard.keyword.term,
                                    meaning: currentCard.keyword.meaning,
                                  });
                                }}
                                title="Bấm để phóng to ảnh minh họa"
                                className="group relative h-24 w-24 sm:h-28 sm:w-28 shrink-0 overflow-hidden rounded-2xl border border-slate-200 bg-white p-2 shadow-xs hover:scale-[1.03] transition dark:border-slate-700"
                              >
                                <img
                                  src={backImageUrl}
                                  alt={currentCard.keyword.meaning}
                                  referrerPolicy="no-referrer"
                                  onError={() =>
                                    setBrokenImageUrls((prev) => ({
                                      ...prev,
                                      [backImageUrl]: true,
                                    }))
                                  }
                                  className="h-full w-full object-contain"
                                />
                                <span className="absolute bottom-1 right-1 inline-flex items-center justify-center rounded-md bg-slate-900/75 p-1 text-white opacity-85 group-hover:opacity-100">
                                  <ZoomIn className="h-3 w-3" />
                                </span>
                              </button>

                              <div className="min-w-0 space-y-1.5">
                                <div
                                  lang={activeTtsLang || undefined}
                                  className="text-xs font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500"
                                >
                                  {currentCard.keyword.term}
                                </div>

                                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                                  <span className="text-2xl sm:text-3xl font-black text-brand-700 dark:text-brand-300">
                                    {currentCard.keyword.meaning}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      speakTextWithTts(
                                        currentCard.keyword.meaning,
                                        'vi-VN',
                                        false
                                      );
                                    }}
                                    title="Nghe đọc nghĩa tiếng Việt (vi-VN)"
                                    className="inline-flex items-center gap-1 rounded-lg bg-brand-100 px-2.5 py-1 text-xs font-bold text-brand-800 hover:bg-brand-200 active:scale-95 dark:bg-brand-950 dark:text-brand-300 transition"
                                  >
                                    <Volume2 className="h-3.5 w-3.5" />
                                    <span>Đọc nghĩa</span>
                                  </button>
                                </div>
                              </div>
                            </div>
                          ) : (
                            <>
                              <div
                                lang={activeTtsLang || undefined}
                                className="text-xs font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500"
                              >
                                {currentCard.keyword.term}
                              </div>

                              <div className="flex flex-wrap items-center justify-center gap-2">
                                <span className="text-2xl sm:text-3xl font-black text-brand-700 dark:text-brand-300">
                                  {currentCard.keyword.meaning}
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    speakTextWithTts(
                                      currentCard.keyword.meaning,
                                      'vi-VN',
                                      false
                                    );
                                  }}
                                  title="Nghe đọc nghĩa tiếng Việt (vi-VN)"
                                  className="inline-flex items-center gap-1 rounded-lg bg-brand-100 px-2.5 py-1 text-xs font-bold text-brand-800 hover:bg-brand-200 active:scale-95 dark:bg-brand-950 dark:text-brand-300 transition"
                                >
                                  <Volume2 className="h-3.5 w-3.5" />
                                  <span>Đọc nghĩa</span>
                                </button>
                              </div>
                            </>
                          )}

                          {currentCard.keyword.example &&
                            (() => {
                              const exampleTtsLang = detectTextTtsLang(
                                currentCard.keyword.example,
                                activeTtsLang
                              );
                              const isExampleVi = isVietnameseText(
                                currentCard.keyword.example
                              );

                              return (
                                <div className="rounded-2xl bg-white/90 p-3.5 text-xs sm:text-sm text-slate-700 border border-slate-200/80 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-200 shadow-2xs text-left">
                                  <strong>Ví dụ / Ghi chú:</strong>{' '}
                                  {currentCard.keyword.example}
                                  {exampleTtsLang && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        speakTextWithTts(
                                          currentCard.keyword.example,
                                          exampleTtsLang,
                                          false
                                        );
                                      }}
                                      className="ml-2 inline-flex items-center gap-1 text-xs font-bold text-brand-700 hover:underline active:scale-95 dark:text-brand-400"
                                    >
                                      <Volume2 className="h-3.5 w-3.5" />
                                      {isExampleVi
                                        ? 'Đọc ghi chú'
                                        : `Đọc câu (${exampleTtsLang})`}
                                    </button>
                                  )}
                                </div>
                              );
                            })()}
                        </div>
                      );
                    })()}
                  </div>
                </div>
              </div>
            </div>

            {/* Khu vực hành động: Bắt buộc lật mới hiện nút đánh giá ở chế độ Learn */}
            {!isReferencePreview && (
              !flipped ? (
                <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 p-4 text-center space-y-3 dark:border-slate-700 dark:bg-slate-800/40">
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                    <Lock className="h-3.5 w-3.5" />
                    <span>
                      Em thử tự nhẩm nghĩa trước khi lật thẻ nhé — nút tiếp tục sẽ mở ở mặt sau.
                    </span>
                  </div>
                  <div>
                    <button
                      type="button"
                      onClick={handleFlipCard}
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand-600 px-6 py-2.5 text-sm font-extrabold text-white shadow-sm hover:bg-brand-700 active:scale-95 transition"
                    >
                      <RotateCw className="h-4 w-4" />
                      Lật xem nghĩa / đáp án
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {fcFeedback ? (
                    <div
                      className={`rounded-xl border px-3.5 py-2 text-center text-xs font-bold ${
                        fcFeedback.type === 'forgot'
                          ? 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200'
                          : 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
                      }`}
                    >
                      {fcFeedback.text}
                    </div>
                  ) : (
                    <div className="text-center text-xs font-semibold text-slate-500 dark:text-slate-400">
                      Chọn mức làm quen (hệ thống sẽ kiểm chứng lại ở chặng sau):
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <button
                      type="button"
                      disabled={Boolean(fcFeedback)}
                      onClick={(e) => handleFlashcardChoice('forgot', e)}
                      className="flex flex-col items-center rounded-2xl border border-rose-200 bg-rose-50/80 px-4 py-3 text-rose-900 transition hover:bg-rose-100 active:scale-95 disabled:opacity-60 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200"
                    >
                      <span className="inline-flex items-center gap-1.5 text-xs font-extrabold">
                        <span className="h-2 w-2 rounded-full bg-rose-500" />
                        Chưa thuộc (ôn kỹ hơn)
                      </span>
                      <span className="mt-0.5 text-[11px] opacity-80">
                        Đưa vào danh sách ưu tiên ôn lại
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={Boolean(fcFeedback)}
                      onClick={(e) => handleFlashcardChoice('understood', e)}
                      className="flex flex-col items-center rounded-2xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-emerald-950 transition hover:bg-emerald-100 active:scale-95 disabled:opacity-60 dark:border-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-200"
                    >
                      <span className="inline-flex items-center gap-1.5 text-xs font-extrabold">
                        <span className="h-2 w-2 rounded-full bg-emerald-500" />
                        Đã hiểu (vào vòng kiểm chứng)
                      </span>
                      <span className="mt-0.5 text-[11px] opacity-80">
                        Vượt qua Nối từ &amp; Trắc nghiệm để ghi nhận nhớ
                      </span>
                    </button>
                  </div>
                </div>
              )
            )}

            {/* Điều hướng qua lại */}
            <div className="flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
              <button
                type="button"
                disabled={activeFlashcardIdx === 0}
                onClick={() => {
                  playCardNavigateSound();
                  setSlideDirection('prev');
                  if (isReferencePreview) {
                    setRefFlipped(false);
                    setRefIndex((i) => Math.max(0, i - 1));
                  } else {
                    setFlipped(false);
                    setCurrentIndex((i) => Math.max(0, i - 1));
                  }
                }}
                className="inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 active:scale-95 transition disabled:opacity-40 dark:text-slate-300"
              >
                <ChevronLeft className="h-4 w-4" /> Thẻ trước
              </button>

              <button
                type="button"
                onClick={handleFlipCard}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-4 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-200 active:scale-95 transition dark:bg-slate-800 dark:text-slate-200"
              >
                <RotateCw className="h-3.5 w-3.5 text-slate-500" />
                {activeFlashcardFlipped
                  ? 'Lật về mặt trước'
                  : 'Lật xem nghĩa / đáp án'}
              </button>

              {isReferencePreview ? (
                <button
                  type="button"
                  disabled={refIndex >= cards.length - 1}
                  onClick={() => {
                    playCardNavigateSound();
                    setSlideDirection('next');
                    setRefFlipped(false);
                    setRefIndex((i) => Math.min(cards.length - 1, i + 1));
                  }}
                  className="inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 active:scale-95 transition disabled:opacity-40 dark:text-slate-300"
                >
                  Thẻ tiếp <ChevronRight className="h-4 w-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    playCardNavigateSound();
                    startVerificationFromFlashcard(flashcardChoices);
                  }}
                  className="inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold text-brand-700 hover:bg-brand-50 active:scale-95 transition dark:text-brand-300 dark:hover:bg-brand-950/40"
                >
                  Kiểm chứng ngay <ChevronRight className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {zoomedImage && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs"
          onClick={(e) => {
            e.stopPropagation();
            setZoomedImage(null);
          }}
        >
          <div
            className="w-full max-w-xs rounded-3xl border border-slate-200 bg-white p-4 shadow-2xl dark:border-slate-700 dark:bg-slate-900 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                  {zoomedImage.term}
                </div>
                <div className="text-xs font-semibold text-brand-700 dark:text-brand-400 truncate">
                  {zoomedImage.meaning}
                </div>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setZoomedImage(null);
                }}
                aria-label="Đóng xem ảnh lớn"
                className="rounded-xl border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex h-60 w-full items-center justify-center rounded-2xl border border-slate-200 bg-white p-3">
              <img
                src={zoomedImage.url}
                alt={zoomedImage.meaning}
                referrerPolicy="no-referrer"
                className="h-full w-full object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </ModalDialog>
  );
}

export function QuizTakeModal({
  title,
  subject,
  unitTitle,
  ttsLang,
  questions,
  lessons,
  srsStates,
  todayStr,
  isPreviewMode = false,
  isAlreadyConfirmed = false,
  existingAttemptsCount = 0,
  onClose,
  onSubmitQuizResult,
}: {
  title: string;
  subject: string;
  unitTitle?: string;
  ttsLang?: SupportedTtsLang;
  questions: QuizQuestion[];
  lessons: Lesson[];
  srsStates: Record<string, SrsCardProgress>;
  todayStr: string;
  isPreviewMode?: boolean;
  isAlreadyConfirmed?: boolean;
  existingAttemptsCount?: number;
  onClose: () => void;
  onSubmitQuizResult: (params: {
    score: number;
    total: number;
    studentNote: string;
    selectedAnswers: Record<string, number>;
    updatedSrsPatch: Record<string, SrsCardProgress>;
  }) => Promise<void>;
}) {
  const [selectedAnswers, setSelectedAnswers] = useState<
    Record<string, number>
  >({});
  const [currentQuestionIdx, setCurrentQuestionIdx] = useState<number>(0);
  const [quizSlideDir, setQuizSlideDir] = useState<'next' | 'prev' | null>(
    null
  );
  const [showAllReview, setShowAllReview] = useState<boolean>(false);
  const [isEvaluated, setIsEvaluated] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [confirmExitOpen, setConfirmExitOpen] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [savedAttemptsInSession, setSavedAttemptsInSession] = useState<number>(0);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // Đồng hồ tổng cả bài (nhân theo số câu & thích ứng theo độ thuộc từ liên quan)
  const questionsKey = useMemo(
    () => questions.map((q) => q.id).join('|'),
    [questions]
  );

  const [totalQuizSeconds, setTotalQuizSeconds] = useState<number>(() =>
    getQuizTakeTotalSeconds({
      questions,
      lessons,
      srsStates,
      todayStr,
    })
  );

  const [timerEnabled, setTimerEnabled] = useState<boolean>(true);
  const [timerPaused, setTimerPaused] = useState<boolean>(false);
  const [secondsLeft, setSecondsLeft] = useState<number>(totalQuizSeconds);
  const [isTimedOut, setIsTimedOut] = useState<boolean>(false);
  const [idleSeconds, setIdleSeconds] = useState<number>(0);
  const handledQuizTimeoutRef = useRef<boolean>(false);
  const onQuizTimeoutRef = useRef<() => void>(() => {});
  const prevQuestionsKeyRef = useRef<string>(questionsKey);

  useEffect(() => {
    if (prevQuestionsKeyRef.current === questionsKey) {
      return;
    }
    prevQuestionsKeyRef.current = questionsKey;
    const nextTotal = getQuizTakeTotalSeconds({
      questions,
      lessons,
      srsStates,
      todayStr,
    });
    setTotalQuizSeconds(nextTotal);
    setSecondsLeft(nextTotal);
    setCurrentQuestionIdx(0);
    setQuizSlideDir(null);
    setShowAllReview(false);
    setIsTimedOut(false);
    setIdleSeconds(0);
    handledQuizTimeoutRef.current = false;
  }, [questionsKey, questions, lessons, srsStates, todayStr]);

  const effectiveTtsLang = inferDefaultTtsLang(subject, ttsLang);

  const answeredCount = Object.keys(selectedAnswers).length;
  const hasInProgressAnswers = !isEvaluated && answeredCount > 0;
  const isAllAnswered =
    answeredCount === questions.length && questions.length > 0;
  const remainingCount = Math.max(0, questions.length - answeredCount);

  const correctCount = questions.reduce((acc, q) => {
    return selectedAnswers[q.id] === q.correctIndex ? acc + 1 : acc;
  }, 0);
  const scorePercentage = Math.round(
    (correctCount / (questions.length || 1)) * 100
  );

  const quizUrgency = getTimerUrgencyLevel(secondsLeft, totalQuizSeconds);

  useEffect(() => {
    if (
      !timerEnabled ||
      timerPaused ||
      isEvaluated ||
      isTimedOut ||
      submitting ||
      secondsLeft <= 0
    ) {
      return;
    }
    const interval = setInterval(() => {
      setSecondsLeft((prev) => {
        const next = Math.max(0, prev - 1);
        if (next >= 1 && next <= 5) {
          playTimerTickSound(next <= 3);
        }
        return next;
      });
      setIdleSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [
    timerEnabled,
    timerPaused,
    isEvaluated,
    isTimedOut,
    submitting,
    secondsLeft,
  ]);

  const safeQuestionIdx = Math.min(
    currentQuestionIdx,
    Math.max(0, questions.length - 1)
  );
  const activeQuestion = questions[safeQuestionIdx];

  const goToQuestionIdx = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(questions.length - 1, nextIdx));
    if (clamped === safeQuestionIdx) return;
    playCardNavigateSound();
    setConfirmExitOpen(false);
    setQuizSlideDir(clamped > safeQuestionIdx ? 'next' : 'prev');
    setCurrentQuestionIdx(clamped);
    setIdleSeconds(0);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleRetake = () => {
    const freshTotal = getQuizTakeTotalSeconds({
      questions,
      lessons,
      srsStates,
      todayStr,
    });
    setConfirmExitOpen(false);
    setSelectedAnswers({});
    setCurrentQuestionIdx(0);
    setQuizSlideDir(null);
    setShowAllReview(false);
    setIsEvaluated(false);
    setSubmitError(null);
    setIsTimedOut(false);
    setTimerPaused(false);
    setIdleSeconds(0);
    setTotalQuizSeconds(freshTotal);
    setSecondsLeft(freshTotal);
    handledQuizTimeoutRef.current = false;
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleJumpToFirstUnanswered = () => {
    const firstUnansweredIdx = questions.findIndex(
      (q) => selectedAnswers[q.id] === undefined
    );
    if (firstUnansweredIdx >= 0) {
      goToQuestionIdx(firstUnansweredIdx);
    } else {
      setIdleSeconds(0);
    }
  };

  const handleRequestClose = () => {
    if (submitting) return;
    if (hasInProgressAnswers) {
      setConfirmExitOpen(true);
      return;
    }
    onClose();
  };

  const handleEvaluateAndSubmit = async (options?: {
    allowIncomplete?: boolean;
    timedOut?: boolean;
  }) => {
    const allowIncomplete = Boolean(options?.allowIncomplete);
    const timedOutSubmission = Boolean(options?.timedOut);
    if ((!allowIncomplete && !isAllAnswered) || submitting) return;
    setConfirmExitOpen(false);
    setSubmitting(true);
    setSubmitError(null);
    try {
      // Tự động cập nhật Đường cong quên lãng (SRS) dựa trên câu trả lời Đúng / Sai của đúng lần làm này
      const srsPatch: Record<string, SrsCardProgress> = {};
      const wrongTerms: string[] = [];

      for (const q of questions) {
        const isCorrect = selectedAnswers[q.id] === q.correctIndex;
        const related = q.relatedTerm?.trim();
        if (!isCorrect && related) {
          wrongTerms.push(related);
        }
        if (!related) continue;

        // Tìm thẻ gốc trong danh sách bài học để cập nhật SRS
        let matchedLesson: Lesson | undefined;
        let matchedKw: LessonKeyword | undefined;
        for (const les of lessons) {
          const found = les.keywords.find(
            (k) => k.term.trim().toLowerCase() === related.toLowerCase()
          );
          if (found) {
            matchedLesson = les;
            matchedKw = found;
            break;
          }
        }

        const lessonId = matchedLesson?.id || 'quiz_general';
        const kw: LessonKeyword = matchedKw || {
          term: related,
          meaning: q.options[q.correctIndex] || '',
          example: q.explanation || '',
          ttsLang: effectiveTtsLang,
        };
        const key = makeSrsCardKey(lessonId, kw.term);
        const prev = srsPatch[key] || srsStates[key];

        srsPatch[key] = computeNextSrsState({
          prev,
          rating: isCorrect ? 'good' : 'forgot',
          todayStr,
          lessonId,
          subject: matchedLesson?.subject || subject || 'Chung',
          unitTitle: matchedLesson?.unitTitle || unitTitle || 'Chung',
          keyword: kw,
          lessonTtsLang: effectiveTtsLang,
        });
      }

      const wrongSummary =
        wrongTerms.length > 0
          ? ` • Cần ôn lại: ${wrongTerms.slice(0, 5).join(', ')}`
          : isAllAnswered
          ? ' • Làm đúng toàn bộ!'
          : '';
      const timeoutPrefix = timedOutSubmission ? 'Hết giờ • ' : '';
      const studentNote = `${timeoutPrefix}Kết quả trắc nghiệm: ${correctCount}/${questions.length} câu đúng (${scorePercentage}%)${wrongSummary}`;

      if (!isPreviewMode) {
        await onSubmitQuizResult({
          score: correctCount,
          total: questions.length,
          studentNote,
          selectedAnswers: { ...selectedAnswers },
          updatedSrsPatch: srsPatch,
        });
        setSavedAttemptsInSession((prev) => prev + 1);
      }

      const firstWrongIdx = questions.findIndex(
        (q) => selectedAnswers[q.id] !== q.correctIndex
      );
      setIsEvaluated(true);
      setShowAllReview(false);
      setQuizSlideDir(null);
      setCurrentQuestionIdx(firstWrongIdx >= 0 ? firstWrongIdx : 0);
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } catch (err) {
      console.error('Lỗi khi nộp bài trắc nghiệm:', err);
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'Không thể lưu kết quả bài làm. Vui lòng thử lại!'
      );
    } finally {
      setSubmitting(false);
    }
  };

  onQuizTimeoutRef.current = () => {
    setIsTimedOut(true);
    playTimerExpiredSound();
    void handleEvaluateAndSubmit({ allowIncomplete: true, timedOut: true });
  };

  useEffect(() => {
    if (
      !timerEnabled ||
      timerPaused ||
      isEvaluated ||
      secondsLeft !== 0 ||
      handledQuizTimeoutRef.current
    ) {
      return;
    }
    handledQuizTimeoutRef.current = true;
    onQuizTimeoutRef.current();
  }, [timerEnabled, timerPaused, isEvaluated, secondsLeft]);

  const quizTimerPercent =
    totalQuizSeconds > 0
      ? Math.max(0, Math.min(100, (secondsLeft / totalQuizSeconds) * 100))
      : 0;

  const quizTimerPillClass = timerPaused
    ? 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
    : quizUrgency === 'expired'
    ? 'border-rose-400 bg-rose-600 text-white animate-btn-shake'
    : quizUrgency === 'critical'
    ? 'border-rose-400 bg-rose-600 text-white animate-timer-pulse shadow-xs'
    : quizUrgency === 'warning'
    ? 'border-amber-300 bg-amber-500 text-white'
    : 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/80 dark:bg-emerald-950/50 dark:text-emerald-300';

  const quizHeaderBarClass =
    !isEvaluated && timerEnabled
      ? timerPaused
        ? 'bg-slate-400'
        : quizUrgency === 'expired'
        ? 'bg-rose-600'
        : quizUrgency === 'critical'
        ? 'bg-gradient-to-r from-rose-500 via-orange-400 to-rose-600 animate-timer-shimmer'
        : quizUrgency === 'warning'
        ? 'bg-amber-500'
        : 'bg-emerald-500'
      : 'bg-brand-500';

  const quizHeaderBarWidth =
    !isEvaluated && timerEnabled
      ? `${quizTimerPercent}%`
      : `${Math.round((answeredCount / (questions.length || 1)) * 100)}%`;

  return (
    <ModalDialog
      open={true}
      onClose={onClose}
      closedBy={submitting || hasInProgressAnswers ? 'none' : 'closerequest'}
      ariaLabel={title}
      className="max-w-3xl"
    >
      <div
        data-prevent-pull-to-refresh="true"
        className={`relative flex flex-col w-full max-h-[94dvh] overscroll-contain rounded-3xl bg-white shadow-2xl border border-slate-200 dark:border-slate-800 dark:bg-slate-900 overflow-hidden ${getUrgencyFrameClass(
          quizUrgency,
          timerEnabled && !isEvaluated,
          timerPaused
        )}`}
      >
          {/* Header Modal - Siêu gọn 1 dòng kết hợp đồng hồ inline */}
          <div className="relative shrink-0 border-b border-slate-100 bg-slate-50/90 px-4 sm:px-5 py-2.5 sm:py-3 dark:border-slate-800 dark:bg-slate-900/95 z-10 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                  {title}
                </h2>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  <span className="font-bold uppercase tracking-wide text-brand-700 dark:text-brand-400 truncate">
                    {subject}
                    {unitTitle ? ` • ${unitTitle}` : ''}
                  </span>
                  <span aria-hidden="true">•</span>
                  <span
                    className={`inline-flex items-center gap-1 font-bold ${
                      isAllAnswered
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        isAllAnswered ? 'bg-emerald-500' : 'bg-amber-500'
                      }`}
                    />
                    {isAllAnswered
                      ? `Đã làm đủ ${questions.length}/${questions.length}`
                      : `Đã làm ${answeredCount}/${questions.length} câu`}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {!isEvaluated && timerEnabled && (
                  <div
                    title={`Tổng thời gian (${questions.length} câu, chuẩn 30s/câu theo độ thuộc)`}
                    className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 text-xs font-black tabular-nums transition-colors ${quizTimerPillClass}`}
                  >
                    {quizUrgency === 'expired' && !timerPaused ? (
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <Timer
                        className={`h-3.5 w-3.5 shrink-0 ${
                          !timerPaused &&
                          (quizUrgency === 'warning' ||
                            quizUrgency === 'critical')
                            ? 'animate-timer-wiggle'
                            : ''
                        }`}
                      />
                    )}
                    <span>{formatCountdownLabel(secondsLeft)}</span>
                    {timerPaused && (
                      <span className="hidden sm:inline text-[10px] font-bold opacity-80">
                        (Tạm dừng)
                      </span>
                    )}
                    {isTimedOut && !timerPaused && (
                      <span className="hidden sm:inline text-[10px] font-bold">
                        (Hết giờ)
                      </span>
                    )}
                  </div>
                )}

                {!isEvaluated && timerEnabled && !isTimedOut && (
                  <button
                    type="button"
                    onClick={() => {
                      playCardSelectSound();
                      setTimerPaused((p) => !p);
                    }}
                    aria-label={
                      timerPaused
                        ? 'Tiếp tục đồng hồ'
                        : 'Tạm dừng đồng hồ'
                    }
                    title={
                      timerPaused
                        ? 'Tiếp tục đồng hồ'
                        : 'Tạm dừng đồng hồ (khi cần giảng thêm)'
                    }
                    className={`inline-flex items-center justify-center rounded-xl border p-1.5 transition active:scale-95 ${
                      timerPaused
                        ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                    }`}
                  >
                    {timerPaused ? (
                      <Play className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                    ) : (
                      <Pause className="h-3.5 w-3.5" />
                    )}
                  </button>
                )}

                {!isEvaluated && !isTimedOut && (
                  <button
                    type="button"
                    onClick={() => {
                      playCardSelectSound();
                      setTimerEnabled((prev) => {
                        const next = !prev;
                        if (next) {
                          setTimerPaused(false);
                          setIdleSeconds(0);
                          if (secondsLeft <= 0) {
                            setSecondsLeft(totalQuizSeconds);
                          }
                        }
                        return next;
                      });
                    }}
                    aria-label={
                      timerEnabled
                        ? 'Tắt hẹn giờ làm bài'
                        : 'Bật hẹn giờ làm bài'
                    }
                    title={
                      timerEnabled
                        ? 'Tắt hẹn giờ làm bài'
                        : 'Bật hẹn giờ làm bài'
                    }
                    className={`inline-flex items-center gap-1 rounded-xl border px-2 py-1.5 text-[11px] font-bold transition active:scale-95 ${
                      timerEnabled
                        ? 'border-brand-300 bg-brand-50 text-brand-700 hover:bg-brand-100 dark:border-brand-800 dark:bg-brand-950/60 dark:text-brand-300'
                        : 'border-slate-200 bg-slate-100 text-slate-500 hover:bg-slate-200 dark:border-slate-800 dark:bg-slate-800 dark:text-slate-400'
                    }`}
                  >
                    {timerEnabled ? (
                      <Timer className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
                    ) : (
                      <>
                        <TimerOff className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Đã tắt giờ</span>
                      </>
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleRequestClose}
                  disabled={submitting}
                  aria-label="Đóng bài trắc nghiệm"
                  className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 disabled:opacity-50 dark:hover:bg-slate-800 transition"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {!isEvaluated &&
              timerEnabled &&
              !timerPaused &&
              !isTimedOut &&
              !isAllAnswered &&
              idleSeconds >= QUIZ_INACTIVITY_NUDGE_SECONDS && (
                <div className="rounded-xl border border-amber-300 bg-amber-50/90 px-3 py-1.5 text-xs font-bold text-amber-900 flex flex-wrap items-center justify-between gap-2 dark:border-amber-800 dark:bg-amber-950/45 dark:text-amber-200">
                  <span className="inline-flex items-center gap-1.5">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                    Em dừng hơi lâu rồi đó, tập trung chọn đáp án tiếp nhé!
                  </span>
                  <button
                    type="button"
                    onClick={handleJumpToFirstUnanswered}
                    className="rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-extrabold text-white hover:bg-amber-700 active:scale-95 transition"
                  >
                    Tới câu chưa làm
                  </button>
                </div>
              )}

            {confirmExitOpen && hasInProgressAnswers && (
              <div className="rounded-xl border border-amber-300 bg-amber-50/95 px-3 py-1.5 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2 dark:border-amber-800 dark:bg-amber-950/55 dark:text-amber-200">
                <span className="inline-flex items-center gap-1.5 font-bold">
                  <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  Em đang làm dở {answeredCount}/{questions.length} câu. Thoát bây giờ sẽ mất các đáp án đã chọn.
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setConfirmExitOpen(false)}
                    className="rounded-lg bg-amber-600 px-2.5 py-1 text-xs font-extrabold text-white hover:bg-amber-700 active:scale-95 transition"
                  >
                    Tiếp tục làm bài
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-bold text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200 transition"
                  >
                    Vẫn thoát
                  </button>
                </div>
              </div>
            )}

            {/* Thanh tiến độ thời gian / số câu mỏng ở mép dưới Header */}
            <div className="absolute bottom-0 left-0 right-0 h-1 bg-slate-200/70 dark:bg-slate-800">
              <div
                className={`h-full transition-[width,background-color] duration-500 linear ${quizHeaderBarClass}`}
                style={{ width: quizHeaderBarWidth }}
              />
            </div>
          </div>

          {/* Thanh chọn nhanh số câu hỏi cố định gọn ngay dưới Header */}
          {questions.length > 1 && (
            <div className="shrink-0 border-b border-slate-100 bg-slate-50/50 px-4 sm:px-5 py-2 dark:border-slate-800/80 dark:bg-slate-900/60">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1">
                  {questions.map((q, qIdx) => {
                    const chosen = selectedAnswers[q.id];
                    const isAnswered = chosen !== undefined;
                    const isCorrect = chosen === q.correctIndex;
                    const isCurrent =
                      (!isEvaluated || !showAllReview) &&
                      qIdx === safeQuestionIdx;

                    let pillClass =
                      'border-slate-200 bg-white text-slate-600 hover:border-brand-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300';
                    if (isEvaluated) {
                      pillClass = isCorrect
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300';
                    } else if (isCurrent) {
                      pillClass =
                        'border-brand-600 bg-brand-600 text-white shadow-xs';
                    } else if (isAnswered) {
                      pillClass =
                        'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300';
                    }

                    if (isCurrent && isEvaluated) {
                      pillClass +=
                        ' ring-2 ring-brand-500 ring-offset-1 dark:ring-offset-slate-900';
                    } else if (isCurrent) {
                      pillClass += ' ring-2 ring-brand-400/50';
                    }

                    return (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => {
                          if (isEvaluated && showAllReview) {
                            setShowAllReview(false);
                          }
                          goToQuestionIdx(qIdx);
                        }}
                        aria-label={`Chuyển tới câu ${qIdx + 1}`}
                        className={`flex h-6 min-w-[1.6rem] items-center justify-center rounded-md border px-1.5 text-[11px] font-extrabold transition active:scale-95 ${pillClass}`}
                      >
                        {qIdx + 1}
                      </button>
                    );
                  })}
                </div>

                {isEvaluated && (
                  <button
                    type="button"
                    onClick={() => setShowAllReview((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    <List className="h-3 w-3" />
                    {showAllReview ? 'Xem từng câu' : 'Xem tất cả câu'}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Vùng cuộn nội dung câu hỏi */}
          <div
            ref={scrollContainerRef}
            data-prevent-pull-to-refresh="true"
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-5 py-3 sm:py-3.5 space-y-3"
          >
            {/* Banner kết quả khi đã nộp & chấm điểm */}
            {isEvaluated && (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/80 p-3.5 sm:p-4 shadow-xs dark:border-emerald-900/60 dark:bg-emerald-950/40">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="space-y-1">
                    <div className="inline-flex flex-wrap items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="h-4 w-4" />
                      {isPreviewMode
                        ? 'Kết quả làm thử (Xem trước)'
                        : isAlreadyConfirmed
                        ? 'Kết quả ôn luyện thêm (Bài đã được duyệt sao)'
                        : `Đã ghi nhận bài nộp Lần ${existingAttemptsCount + savedAttemptsInSession}`}
                    </div>
                    <div className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">
                      {correctCount} / {questions.length} câu đúng{' '}
                      <span className="text-base sm:text-lg font-bold text-emerald-600 dark:text-emerald-400">
                        ({scorePercentage}%)
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      {isTimedOut
                        ? 'Đã hết thời gian làm bài nên hệ thống tự động chốt kết quả theo các câu em đã chọn.'
                        : scorePercentage === 100
                        ? 'Xuất sắc! Em đã trả lời đúng tất cả các câu hỏi.'
                        : scorePercentage >= 80
                        ? 'Rất tốt! Em đã nắm vững hầu hết kiến thức của bài.'
                        : scorePercentage >= 50
                        ? 'Khá tốt! Hãy xem lại các câu chưa đúng bên dưới để nhớ sâu hơn nhé.'
                        : 'Hãy xem lại lời giải thích bên dưới hoặc bấm làm lại để cải thiện điểm số nhé.'}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleRetake}
                      disabled={submitting}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 shadow-xs hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 transition"
                    >
                      <RotateCw className="h-4 w-4" />
                      Làm lại lần nữa
                    </button>
                    <button
                      type="button"
                      onClick={onClose}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-brand-700 transition"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      Hoàn tất &amp; Đóng
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Thẻ câu hỏi (Mỗi câu 1 màn hình, hoặc danh sách toàn bộ khi bật Xem tất cả sau chấm) */}
            {(() => {
              const renderQuestionCard = (
                q: QuizQuestion,
                qIdx: number,
                animateSlide: boolean
              ) => {
                const chosen = selectedAnswers[q.id];
                const isAnswered = chosen !== undefined;
                const isCorrect = chosen === q.correctIndex;
                const slideClass = animateSlide
                  ? quizSlideDir === 'next'
                    ? 'animate-card-next'
                    : quizSlideDir === 'prev'
                    ? 'animate-card-prev'
                    : ''
                  : '';

                return (
                  <div
                    key={animateSlide ? `${q.id}_${qIdx}` : q.id}
                    className={`rounded-2xl border border-slate-200 bg-slate-50/60 p-3.5 sm:p-4 space-y-3 dark:border-slate-800 dark:bg-slate-800/40 ${slideClass}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-0.5 text-xs font-extrabold text-brand-700 border border-slate-200/80 shadow-2xs dark:bg-slate-900 dark:border-slate-700 dark:text-brand-300">
                        Câu {qIdx + 1} / {questions.length}
                      </span>

                      <div className="flex items-center gap-2">
                        {isEvaluated ? (
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                              isCorrect
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                                : 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300'
                            }`}
                          >
                            {isCorrect ? 'Đúng' : 'Chưa đúng'}
                          </span>
                        ) : (
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                              isAnswered
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                                : 'bg-slate-200/80 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {isAnswered ? 'Đã chọn' : 'Chưa chọn'}
                          </span>
                        )}

                        {effectiveTtsLang &&
                          q.relatedTerm &&
                          isQuizRelatedTermVisibleInQuestion(
                            q.question,
                            q.relatedTerm
                          ) && (
                            <button
                              type="button"
                              onClick={() =>
                                speakTextWithTts(
                                  q.relatedTerm!,
                                  effectiveTtsLang,
                                  false
                                )
                              }
                              title="Nghe phát âm cụm từ trong câu hỏi"
                              aria-label={`Nghe phát âm cụm từ trong câu ${qIdx + 1}`}
                              className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-brand-100 px-2.5 py-1 text-xs font-bold text-brand-800 hover:bg-brand-200 dark:bg-brand-950 dark:text-brand-300 transition"
                            >
                              <Volume2 className="h-3.5 w-3.5" />
                              Nghe
                            </button>
                          )}
                      </div>
                    </div>

                    <div className="text-sm sm:text-base font-extrabold leading-snug text-slate-900 dark:text-white">
                      {q.question}
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:gap-2.5 sm:grid-cols-2">
                      {q.options.map((opt, oIdx) => {
                        const isSelected = chosen === oIdx;
                        const showOptionAudio = shouldShowQuizOptionAudio(
                          opt,
                          effectiveTtsLang
                        );
                        let optionStyle =
                          'border-slate-200 bg-white text-slate-800 hover:border-brand-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200';

                        if (!isEvaluated && isSelected) {
                          optionStyle =
                            'border-brand-600 bg-brand-50 text-brand-950 ring-2 ring-brand-500/40 dark:bg-brand-950/60 dark:text-brand-200';
                        } else if (isEvaluated) {
                          if (oIdx === q.correctIndex) {
                            optionStyle =
                              'border-emerald-600 bg-emerald-100/90 text-emerald-950 font-extrabold dark:bg-emerald-950/70 dark:text-emerald-200';
                          } else if (isSelected && oIdx !== q.correctIndex) {
                            optionStyle =
                              'border-rose-500 bg-rose-100/80 text-rose-900 line-through dark:bg-rose-950/60 dark:text-rose-200';
                          }
                        }

                        return (
                          <div
                            key={oIdx}
                            className={`flex items-stretch rounded-xl border text-xs sm:text-sm font-semibold transition ${optionStyle}`}
                          >
                            <button
                              type="button"
                              disabled={isEvaluated || isTimedOut}
                              onClick={() => {
                                playCardSelectSound();
                                setConfirmExitOpen(false);
                                setIdleSeconds(0);
                                setSelectedAnswers((prev) => ({
                                  ...prev,
                                  [q.id]: oIdx,
                                }));
                              }}
                              className="flex flex-1 min-w-0 items-center gap-2 px-3 py-2.5 text-left rounded-l-xl focus-visible:z-10 leading-snug"
                            >
                              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-xs font-extrabold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                {String.fromCharCode(65 + oIdx)}
                              </span>
                              <span className="flex-1 break-words">{opt}</span>
                            </button>

                            {showOptionAudio && (
                              <button
                                type="button"
                                onClick={() =>
                                  speakTextWithTts(opt, effectiveTtsLang, false)
                                }
                                title={`Nghe phát âm đáp án ${String.fromCharCode(65 + oIdx)}`}
                                aria-label={`Nghe phát âm đáp án ${String.fromCharCode(65 + oIdx)}`}
                                className="shrink-0 inline-flex items-center justify-center rounded-r-xl border-l border-slate-200/80 px-2.5 text-slate-500 hover:bg-brand-50 hover:text-brand-700 dark:border-slate-700/80 dark:text-slate-400 dark:hover:bg-brand-950/50 dark:hover:text-brand-300 transition"
                              >
                                <Volume2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Giải thích khi đã chấm điểm */}
                    {isEvaluated && (
                      <div
                        className={`rounded-xl p-3 text-xs space-y-1.5 ${
                          isCorrect
                            ? 'bg-emerald-100/70 text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200'
                            : 'bg-rose-100/70 text-rose-900 dark:bg-rose-950/50 dark:text-rose-200'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 font-extrabold">
                            {isCorrect ? (
                              <>
                                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                                Chính xác!
                              </>
                            ) : (
                              <>
                                <XCircle className="h-4 w-4 text-rose-600" />
                                {isAnswered
                                  ? `Chưa đúng (Đáp án đúng là ${String.fromCharCode(
                                      65 + q.correctIndex
                                    )}: ${q.options[q.correctIndex]})`
                                  : `Chưa chọn đáp án (Đáp án đúng là ${String.fromCharCode(
                                      65 + q.correctIndex
                                    )}: ${q.options[q.correctIndex]})`}
                              </>
                            )}
                          </div>

                          {effectiveTtsLang && q.relatedTerm && (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  speakTextWithTts(
                                    q.relatedTerm!,
                                    effectiveTtsLang,
                                    false
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-lg bg-white/90 px-2 py-1 text-[11px] font-bold text-brand-800 shadow-2xs hover:bg-white dark:bg-slate-900/80 dark:text-brand-300"
                              >
                                <Volume2 className="h-3 w-3" />
                                Nghe từ đúng
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  speakTextWithTts(
                                    q.relatedTerm!,
                                    effectiveTtsLang,
                                    true
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-lg bg-white/90 px-2 py-1 text-[11px] font-bold text-slate-700 shadow-2xs hover:bg-white dark:bg-slate-900/80 dark:text-slate-200"
                              >
                                <Turtle className="h-3 w-3" />
                                Đọc chậm
                              </button>
                            </div>
                          )}
                        </div>
                        {q.explanation && (
                          <p className="opacity-90">
                            <strong>Giải thích:</strong> {q.explanation}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              };

              if (isEvaluated && showAllReview) {
                return (
                  <div className="space-y-4">
                    {questions.map((q, qIdx) =>
                      renderQuestionCard(q, qIdx, false)
                    )}
                  </div>
                );
              }

              return activeQuestion
                ? renderQuestionCard(activeQuestion, safeQuestionIdx, true)
                : null;
            })()}
          </div>

          {/* Footer Modal - Cố định ở đáy (Sticky/Fixed Footer) */}
          <div className="shrink-0 border-t border-slate-200 bg-slate-50/90 px-4 sm:px-5 py-2.5 backdrop-blur-xs dark:border-slate-800 dark:bg-slate-900/90 z-10 space-y-1.5">
            {submitError && (
              <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                {submitError}
              </div>
            )}
            {!isEvaluated ? (
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <button
                  type="button"
                  disabled={safeQuestionIdx <= 0}
                  onClick={() => goToQuestionIdx(safeQuestionIdx - 1)}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 shadow-2xs hover:bg-slate-100 active:scale-95 transition disabled:opacity-40 disabled:cursor-not-allowed dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <ChevronLeft className="h-4 w-4" />
                  Câu trước
                </button>

                <div className="flex flex-wrap items-center justify-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-400">
                  {isAllAnswered ? (
                    <span className="inline-flex items-center gap-1 font-bold text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      Đã đủ {questions.length}/{questions.length} câu
                    </span>
                  ) : (
                    <>
                      <span>
                        Còn{' '}
                        <strong className="text-amber-600 dark:text-amber-400">
                          {remainingCount}
                        </strong>{' '}
                        câu chưa làm
                      </span>
                      {safeQuestionIdx === questions.length - 1 && (
                        <button
                          type="button"
                          onClick={handleJumpToFirstUnanswered}
                          className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
                        >
                          Tới câu chưa làm ({remainingCount})
                        </button>
                      )}
                    </>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {safeQuestionIdx < questions.length - 1 && !isTimedOut && (
                    <button
                      type="button"
                      onClick={() => goToQuestionIdx(safeQuestionIdx + 1)}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs sm:text-sm font-bold shadow-sm active:scale-95 transition ${
                        isAllAnswered
                          ? 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                          : 'bg-brand-600 text-white hover:bg-brand-700'
                      }`}
                    >
                      <span>Câu tiếp theo</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  )}

                  {(safeQuestionIdx === questions.length - 1 ||
                    isAllAnswered ||
                    isTimedOut) && (
                    <button
                      type="button"
                      disabled={(!isAllAnswered && !isTimedOut) || submitting}
                      onClick={() =>
                        void handleEvaluateAndSubmit({
                          allowIncomplete: isTimedOut,
                          timedOut: isTimedOut,
                        })
                      }
                      title={
                        !isAllAnswered && !isTimedOut
                          ? `Em cần trả lời tất cả ${questions.length} câu trước khi nộp bài (còn ${remainingCount} câu)`
                          : 'Nộp bài, chấm điểm và lưu lại lịch sử làm bài'
                      }
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-brand-600 px-4 sm:px-5 py-2 text-xs sm:text-sm font-bold text-white shadow-sm hover:bg-brand-700 active:scale-95 transition disabled:opacity-40 disabled:cursor-not-allowed disabled:pointer-events-none"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      {submitting
                        ? 'Đang lưu...'
                        : isTimedOut
                        ? 'Nộp bài ngay'
                        : isPreviewMode
                        ? 'Chấm điểm & Xem kết quả'
                        : 'Nộp bài & Chấm điểm'}
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2">
                  {!showAllReview && questions.length > 1 && (
                    <>
                      <button
                        type="button"
                        disabled={safeQuestionIdx <= 0}
                        onClick={() => goToQuestionIdx(safeQuestionIdx - 1)}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                        Câu trước
                      </button>
                      <button
                        type="button"
                        disabled={safeQuestionIdx >= questions.length - 1}
                        onClick={() => goToQuestionIdx(safeQuestionIdx + 1)}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        Câu tiếp
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleRetake}
                    disabled={submitting}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 shadow-xs hover:bg-slate-50 active:scale-95 transition disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <RotateCw className="h-4 w-4" />
                    Làm lại lần nữa
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs sm:text-sm font-bold text-white shadow-sm hover:bg-brand-700 active:scale-95 transition"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Hoàn tất &amp; Đóng
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
    </ModalDialog>
  );
}

