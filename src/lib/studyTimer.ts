import type { Lesson, QuizQuestion, SrsCardProgress } from '@/types/domain';
import {
  classifySrsCardBucket,
  makeSrsCardKey,
  type SrsBucket,
} from './studyAiAndSrs';
import type { StudyDeckCard } from './flashcardVerification';

/**
 * Thời lượng chuẩn (giây) cho 1 câu/thẻ ở mức Tạm nhớ (`due_soon`) hoặc mặc định.
 * - Mới học (`new`): 40s (cần thời gian đọc, nghe phát âm và làm quen)
 * - Hay quên / Chưa thuộc (`struggling`): 45s (lâu hơn để nhớ lại mà không bị hoảng)
 * - Tạm nhớ (`due_soon`): 30s (mức chuẩn theo thiết lập)
 * - Đã nhớ kỹ / Đã thuộc (`mastered`): 20s (ngắn hơn để rèn phản xạ nhanh)
 */
export const SRS_BUCKET_SECONDS: Record<SrsBucket, number> = {
  new: 40,
  struggling: 45,
  due_soon: 30,
  mastered: 20,
};

export const BASE_QUESTION_SECONDS = 30;
export const FLASHCARD_BACK_DECISION_SECONDS = 20;
export const QUIZ_INACTIVITY_NUDGE_SECONDS = 25;

export type TimerUrgencyLevel = 'calm' | 'warning' | 'critical' | 'expired';

export function getSecondsForSrsBucket(bucket: SrsBucket): number {
  return SRS_BUCKET_SECONDS[bucket] ?? BASE_QUESTION_SECONDS;
}

export function getCardTimerSeconds(params: {
  card: StudyDeckCard;
  srsStates: Record<string, SrsCardProgress>;
  todayStr: string;
}): number {
  const { card, srsStates, todayStr } = params;
  const key = makeSrsCardKey(card.lessonId, card.keyword.term);
  const bucket = classifySrsCardBucket(srsStates[key], todayStr);
  return getSecondsForSrsBucket(bucket);
}

export function getMatchingBoardTimerSeconds(params: {
  cards: StudyDeckCard[];
  srsStates: Record<string, SrsCardProgress>;
  todayStr: string;
}): number {
  const { cards, srsStates, todayStr } = params;
  if (cards.length === 0) return BASE_QUESTION_SECONDS;
  return cards.reduce(
    (sum, card) => sum + getCardTimerSeconds({ card, srsStates, todayStr }),
    0
  );
}

export function getQuizTakeTotalSeconds(params: {
  questions: QuizQuestion[];
  lessons: Lesson[];
  srsStates: Record<string, SrsCardProgress>;
  todayStr: string;
}): number {
  const { questions, lessons, srsStates, todayStr } = params;
  if (questions.length === 0) return BASE_QUESTION_SECONDS;

  // Tạo map term -> lessonId để tra cứu nhanh SRS của từ liên quan (nếu có)
  const termToLessonId = new Map<string, string>();
  for (const les of lessons) {
    for (const kw of les.keywords || []) {
      const normalized = kw.term?.trim().toLowerCase();
      if (normalized && !termToLessonId.has(normalized)) {
        termToLessonId.set(normalized, les.id);
      }
    }
  }

  return questions.reduce((sum, q) => {
    const related = q.relatedTerm?.trim().toLowerCase();
    if (!related) {
      return sum + BASE_QUESTION_SECONDS;
    }

    const lessonId = termToLessonId.get(related) || 'quiz_general';
    const key = makeSrsCardKey(lessonId, related);
    const srs = srsStates[key];
    if (!srs) {
      return sum + BASE_QUESTION_SECONDS;
    }
    const bucket = classifySrsCardBucket(srs, todayStr);
    return sum + getSecondsForSrsBucket(bucket);
  }, 0);
}

/**
 * Xác định cấp độ hiệu ứng hình ảnh khi thời gian giảm dần.
 * - `calm`: > 50% thời gian
 * - `warning`: 25% < tỷ lệ <= 50%
 * - `critical`: > 0s và (tỷ lệ <= 25% hoặc còn <= 5 giây)
 * - `expired`: <= 0s
 */
export function getTimerUrgencyLevel(
  secondsLeft: number,
  totalSeconds: number
): TimerUrgencyLevel {
  if (secondsLeft <= 0) return 'expired';
  if (totalSeconds <= 0) return 'calm';

  const ratio = secondsLeft / totalSeconds;
  if (secondsLeft <= 5 || ratio <= 0.25) {
    return 'critical';
  }
  if (ratio <= 0.5) {
    return 'warning';
  }
  return 'calm';
}

export function formatCountdownLabel(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  if (safe < 60) {
    return `${safe}s`;
  }
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function getSrsTimingHint(bucket: SrsBucket): string {
  if (bucket === 'struggling') return 'Từ hay quên (+thêm giờ)';
  if (bucket === 'new') return 'Từ mới (+thêm giờ)';
  if (bucket === 'mastered') return 'Đã thuộc (nhịp nhanh)';
  return 'Nhịp chuẩn 30s';
}
