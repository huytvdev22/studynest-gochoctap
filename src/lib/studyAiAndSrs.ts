import type {
  Lesson,
  LessonKeyword,
  QuizAttemptRecord,
  QuizQuestion,
  SrsCardProgress,
  SrsMemoryLevel,
  SupportedTtsLang,
} from '@/types/domain';
import { addDaysToDateStr } from './date';

export const TTS_LANGUAGE_OPTIONS: Array<{
  value: SupportedTtsLang;
  label: string;
  shortBadge: string;
}> = [
  {
    value: '',
    label: 'Không bật loa đọc ngoại ngữ (Toán, Khoa học, Lịch sử...)',
    shortBadge: 'Tắt loa',
  },
  {
    value: 'en-US',
    label: 'Tiếng Anh – Mỹ (en-US)',
    shortBadge: 'EN-US',
  },
  {
    value: 'en-GB',
    label: 'Tiếng Anh – Anh (en-GB)',
    shortBadge: 'EN-GB',
  },
  {
    value: 'zh-CN',
    label: 'Tiếng Trung – Phổ thông (zh-CN)',
    shortBadge: 'ZH-CN',
  },
  {
    value: 'ja-JP',
    label: 'Tiếng Nhật (ja-JP)',
    shortBadge: 'JA-JP',
  },
  {
    value: 'ko-KR',
    label: 'Tiếng Hàn (ko-KR)',
    shortBadge: 'KO-KR',
  },
  {
    value: 'fr-FR',
    label: 'Tiếng Pháp (fr-FR)',
    shortBadge: 'FR-FR',
  },
  {
    value: 'vi-VN',
    label: 'Tiếng Việt (vi-VN)',
    shortBadge: 'VI-VN',
  },
];

const VALID_TTS_LANGS = new Set<SupportedTtsLang>([
  '',
  'en-US',
  'en-GB',
  'zh-CN',
  'ja-JP',
  'ko-KR',
  'fr-FR',
  'vi-VN',
]);

export function normalizeTtsLang(raw?: string | null): SupportedTtsLang {
  if (!raw) return '';
  const trimmed = raw.trim() as SupportedTtsLang;
  if (VALID_TTS_LANGS.has(trimmed)) return trimmed;
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('en-gb')) return 'en-GB';
  if (lower.startsWith('en')) return 'en-US';
  if (lower.startsWith('zh')) return 'zh-CN';
  if (lower.startsWith('ja')) return 'ja-JP';
  if (lower.startsWith('ko')) return 'ko-KR';
  if (lower.startsWith('fr')) return 'fr-FR';
  if (lower.startsWith('vi')) return 'vi-VN';
  return '';
}

export function inferDefaultTtsLang(
  subject: string,
  explicitLang?: SupportedTtsLang
): SupportedTtsLang {
  if (explicitLang !== undefined) {
    return normalizeTtsLang(explicitLang);
  }
  const s = subject.toLowerCase();
  if (
    s.includes('tiếng anh') ||
    s.includes('english') ||
    s.includes('everybody up') ||
    s.includes('family and friends') ||
    s.includes('oxford') ||
    s.includes('cambridge') ||
    s.includes('phonics')
  ) {
    return 'en-US';
  }
  if (s.includes('tiếng trung') || s.includes('chinese') || s.includes('hsk') || s.includes('hán ngữ')) {
    return 'zh-CN';
  }
  if (s.includes('tiếng nhật') || s.includes('japanese') || s.includes('jlpt')) {
    return 'ja-JP';
  }
  if (s.includes('tiếng hàn') || s.includes('korean') || s.includes('topik')) {
    return 'ko-KR';
  }
  if (s.includes('tiếng pháp') || s.includes('french')) {
    return 'fr-FR';
  }
  return '';
}

/**
 * Kiểm tra xem một đoạn văn bản có chứa ký tự tiếng Việt có dấu hay không.
 */
export function isVietnameseText(text: string): boolean {
  if (!text) return false;
  return /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(
    text
  );
}

/**
 * Tự động nhận diện ngôn ngữ phát âm phù hợp cho một đoạn văn bản ghi chú/ví dụ.
 * Nếu văn bản chứa tiếng Việt có dấu thì trả về 'vi-VN' thay vì dùng giọng ngoại ngữ.
 */
export function detectTextTtsLang(
  text: string,
  defaultLang: SupportedTtsLang = 'en-US'
): SupportedTtsLang {
  if (!text || !text.trim()) return '';
  if (isVietnameseText(text)) return 'vi-VN';
  return defaultLang;
}

/**
 * Phát âm văn bản bằng chuẩn Web Speech API (SpeechSynthesis) tích hợp sẵn trên trình duyệt.
 * Hoàn toàn miễn phí, không cần gọi API ngoài, hỗ trợ đọc tốc độ thường và tốc độ chậm (slow = true).
 */
export function speakTextWithTts(
  text: string,
  lang: SupportedTtsLang,
  slow = false
): boolean {
  if (
    typeof window === 'undefined' ||
    !('speechSynthesis' in window) ||
    !lang ||
    !text.trim()
  ) {
    return false;
  }

  try {
    const synth = window.speechSynthesis;
    synth.cancel();

    const utterance = new SpeechSynthesisUtterance(text.trim());
    utterance.lang = lang;
    utterance.rate = slow ? 0.72 : 0.92;
    utterance.pitch = 1;

    const voices = synth.getVoices();
    const langPrefix = lang.split('-')[0].toLowerCase();
    const matchedVoice =
      voices.find((v) => v.lang.toLowerCase() === lang.toLowerCase()) ||
      voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix));

    if (matchedVoice) {
      utterance.voice = matchedVoice;
    }

    synth.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

// ============================================================================
// Đường cong quên lãng (Ebbinghaus Forgetting Curve / Spaced Repetition - SRS)
// ============================================================================

export type SrsBucket = 'new' | 'struggling' | 'due_soon' | 'mastered';

export type SrsReviewRating = 'forgot' | 'good' | 'easy';

export function makeSrsCardKey(lessonId: string, term: string): string {
  const cleanTerm = term
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
    .slice(0, 80);
  return `${lessonId}::${cleanTerm}`;
}

export function classifySrsCardBucket(
  card: SrsCardProgress | undefined,
  todayStr: string
): SrsBucket {
  if (!card || card.level === 0) return 'new';
  if (card.level === 1) return 'struggling';
  if (card.nextReviewDate <= todayStr || card.level === 2) return 'due_soon';
  return 'mastered';
}

export function computeNextSrsState(params: {
  prev?: SrsCardProgress;
  rating: SrsReviewRating;
  todayStr: string;
  lessonId: string;
  subject: string;
  unitTitle?: string;
  keyword: LessonKeyword;
  lessonTtsLang?: SupportedTtsLang;
}): SrsCardProgress {
  const {
    prev,
    rating,
    todayStr,
    lessonId,
    subject,
    unitTitle = 'Chung',
    keyword,
    lessonTtsLang,
  } = params;

  const key = makeSrsCardKey(lessonId, keyword.term);
  const prevStreak = prev?.streakCorrect || 0;

  let nextLevel: SrsMemoryLevel = 1;
  let nextStreak = 0;
  let intervalDays = 1;
  let effectiveRating: SrsReviewRating = rating;

  if (rating === 'forgot') {
    // Quên hoặc làm sai -> Hạ về Mức 1 (Hay quên), bắt buộc ôn lại vào ngày mai (+1 ngày)
    nextLevel = 1;
    nextStreak = 0;
    intervalDays = 1;
    effectiveRating = 'forgot';
  } else if (rating === 'good') {
    // Tạm nhớ -> Giữ Mức 2 (Tạm nhớ), hẹn ôn sau 3 ngày (hoặc 7 ngày nếu đã liên tiếp nhớ)
    nextStreak = prevStreak + 1;
    nextLevel = 2; // Luôn giữ ở Mức 2 (Tạm nhớ), chỉ khi đạt điều kiện ở ngày ôn mới lên Mức 3
    intervalDays = nextStreak >= 2 ? 7 : 3;
    effectiveRating = 'good';
  } else {
    // Chặn nhảy cóc lên Mức 3 (Đã nhớ kỹ) ngay trong ngày học đầu hoặc khi thẻ còn ở Mức 0/1
    const canGraduateToMastered = Boolean(
      prev &&
        prev.level >= 2 &&
        prev.lastReviewedDate &&
        prev.lastReviewedDate < todayStr
    );

    nextStreak = prevStreak + 1;
    if (canGraduateToMastered) {
      nextLevel = 3;
      intervalDays = nextStreak >= 3 ? 30 : 14;
      effectiveRating = 'easy';
    } else {
      nextLevel = 2;
      intervalDays = nextStreak >= 2 ? 7 : 3;
      effectiveRating = 'good';
    }
  }

  const nextReviewDate = addDaysToDateStr(todayStr, intervalDays);
  const resolvedTts =
    keyword.ttsLang !== undefined
      ? keyword.ttsLang
      : inferDefaultTtsLang(subject, lessonTtsLang);

  // Bảo toàn ngày ôn trước đó (nếu thẻ cũ chưa từng có mảng history) và lưu tối đa 60 mốc gần nhất
  const prevHistory = Array.isArray(prev?.history)
    ? prev.history.filter((item) => item && item.date)
    : [];
  if (
    prevHistory.length === 0 &&
    prev?.lastReviewedDate &&
    prev.lastReviewedDate !== todayStr
  ) {
    prevHistory.push({
      date: prev.lastReviewedDate,
      rating: prev.lastRating || 'good',
      intervalDays: prev.level === 3 ? 14 : prev.level === 2 ? 3 : 1,
    });
  }
  const updatedHistory = [
    ...prevHistory.filter((item) => item.date !== todayStr),
    {
      date: todayStr,
      rating: effectiveRating,
      intervalDays,
    },
  ]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-60);

  return {
    key,
    lessonId,
    subject,
    unitTitle: unitTitle || 'Chung',
    term: keyword.term,
    meaning: keyword.meaning,
    example: keyword.example || '',
    pronunciation: keyword.pronunciation || '',
    ttsLang: resolvedTts,
    level: nextLevel,
    streakCorrect: nextStreak,
    lastReviewedDate: todayStr,
    nextReviewDate,
    lastRating: effectiveRating,
    history: updatedHistory,
  };
}

export interface EnrichedFlashcardItem {
  key: string;
  lessonId: string;
  lessonTitle: string;
  subject: string;
  unitTitle: string;
  keyword: LessonKeyword;
  ttsLang: SupportedTtsLang;
  srs?: SrsCardProgress;
  bucket: SrsBucket;
}

export function buildCurriculumSrsOverview(params: {
  lessons: Lesson[];
  srsStates: Record<string, SrsCardProgress>;
  todayStr: string;
  subjectFilter?: string;
  unitFilter?: string;
}): {
  allCards: EnrichedFlashcardItem[];
  counts: Record<SrsBucket, number>;
  reviewDueCards: EnrichedFlashcardItem[];
} {
  const {
    lessons,
    srsStates,
    todayStr,
    subjectFilter = 'ALL',
    unitFilter = 'ALL',
  } = params;

  const allCards: EnrichedFlashcardItem[] = [];
  const counts: Record<SrsBucket, number> = {
    new: 0,
    struggling: 0,
    due_soon: 0,
    mastered: 0,
  };

  for (const lesson of lessons) {
    if (subjectFilter !== 'ALL' && lesson.subject !== subjectFilter) continue;
    const lessonUnit = lesson.unitTitle?.trim() || 'Chưa phân Unit';
    if (unitFilter !== 'ALL' && lessonUnit !== unitFilter) continue;

    const lessonTts = inferDefaultTtsLang(lesson.subject, lesson.ttsLang);

    for (const kw of lesson.keywords) {
      if (!kw.term.trim()) continue;
      const key = makeSrsCardKey(lesson.id, kw.term);
      const srs = srsStates[key];
      const bucket = classifySrsCardBucket(srs, todayStr);
      counts[bucket] += 1;

      allCards.push({
        key,
        lessonId: lesson.id,
        lessonTitle: lesson.title,
        subject: lesson.subject,
        unitTitle: lessonUnit,
        keyword: kw,
        ttsLang: kw.ttsLang !== undefined ? kw.ttsLang : lessonTts,
        srs,
        bucket,
      });
    }
  }

  // Các thẻ cần ưu tiên ôn tập theo Đường cong quên lãng: Hay quên -> Sắp quên -> Mới học
  const priorityOrder: Record<SrsBucket, number> = {
    struggling: 0,
    due_soon: 1,
    new: 2,
    mastered: 3,
  };

  const reviewDueCards = allCards
    .filter((c) => c.bucket === 'struggling' || c.bucket === 'due_soon' || c.bucket === 'new')
    .sort((a, b) => priorityOrder[a.bucket] - priorityOrder[b.bucket]);

  return {
    allCards,
    counts,
    reviewDueCards,
  };
}

export interface LessonStudyStats {
  totalCards: number;
  studiedCardsCount: number;
  masteredCardsCount: number;
  status: 'no_cards' | 'completed' | 'in_progress' | 'unstudied';
}

/**
 * Tính toán nhanh tiến độ học thẻ Flashcard của một bài học dựa trên dữ liệu SRS.
 */
export function getLessonStudyStats(
  lesson: Lesson,
  srsStates: Record<string, SrsCardProgress>
): LessonStudyStats {
  const validKeywords = lesson.keywords.filter((kw) => kw.term.trim());
  const totalCards = validKeywords.length;
  if (totalCards === 0) {
    return {
      totalCards: 0,
      studiedCardsCount: 0,
      masteredCardsCount: 0,
      status: 'no_cards',
    };
  }

  let studiedCardsCount = 0;
  let masteredCardsCount = 0;

  for (const kw of validKeywords) {
    const cardKey = makeSrsCardKey(lesson.id, kw.term);
    const srs = srsStates[cardKey];
    if (srs && (srs.level > 0 || Boolean(srs.lastReviewedDate))) {
      studiedCardsCount++;
      if (srs.level >= 3) {
        masteredCardsCount++;
      }
    }
  }

  if (studiedCardsCount === totalCards) {
    return {
      totalCards,
      studiedCardsCount,
      masteredCardsCount,
      status: 'completed',
    };
  }

  if (studiedCardsCount > 0) {
    return {
      totalCards,
      studiedCardsCount,
      masteredCardsCount,
      status: 'in_progress',
    };
  }

  return {
    totalCards,
    studiedCardsCount: 0,
    masteredCardsCount: 0,
    status: 'unstudied',
  };
}

/**
 * Kiểm tra xem một bài học có khớp từ khóa tìm kiếm (tên bài, Unit, giáo trình hoặc từ vựng) hay không.
 */
export function doesLessonMatchSearch(
  lesson: Lesson,
  rawQuery: string
): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  if (lesson.title.toLowerCase().includes(q)) return true;
  if ((lesson.unitTitle || '').toLowerCase().includes(q)) return true;
  if (lesson.subject.toLowerCase().includes(q)) return true;
  return lesson.keywords.some(
    (k) =>
      k.term.toLowerCase().includes(q) || k.meaning.toLowerCase().includes(q)
  );
}

export interface CurriculumSummary {
  subject: string;
  lessonCount: number;
  publishedCount: number;
  draftCount: number;
  unitTitles: string[];
  unitCount: number;
  totalCards: number;
  studiedCards: number;
  masteredCards: number;
  completedLessonsCount: number;
  quizCount: number;
  ttsLang: SupportedTtsLang;
  matchingLessonsCount: number;
}

/**
 * Tổng hợp danh sách các Giáo trình / Môn học từ danh sách bài học để hiển thị ở màn Tổng quan Thư viện.
 */
export function buildCurriculumSummaries(params: {
  lessons: Lesson[];
  srsStates: Record<string, SrsCardProgress>;
  assignments?: Array<{ taskType?: string; subject?: string }>;
  searchTerm?: string;
}): CurriculumSummary[] {
  const { lessons, srsStates, assignments = [], searchTerm = '' } = params;
  const q = searchTerm.trim().toLowerCase();

  const bySubject = new Map<string, Lesson[]>();
  for (const les of lessons) {
    const sub = (les.subject || '').trim() || 'Giáo trình chung';
    const list = bySubject.get(sub);
    if (list) {
      list.push(les);
    } else {
      bySubject.set(sub, [les]);
    }
  }

  const summaries: CurriculumSummary[] = [];
  const sortedSubjects = Array.from(bySubject.keys()).sort((a, b) =>
    a.localeCompare(b, 'vi')
  );

  for (const subject of sortedSubjects) {
    const subjectLessons = bySubject.get(subject) || [];
    const matchingLessonsCount = q
      ? subjectLessons.filter((l) => doesLessonMatchSearch(l, q)).length
      : subjectLessons.length;

    if (q && !subject.toLowerCase().includes(q) && matchingLessonsCount === 0) {
      continue;
    }

    const unitSet = new Set<string>();
    let publishedCount = 0;
    let draftCount = 0;
    let totalCards = 0;
    let studiedCards = 0;
    let masteredCards = 0;
    let completedLessonsCount = 0;
    let explicitLang: SupportedTtsLang | undefined;

    for (const les of subjectLessons) {
      unitSet.add(les.unitTitle?.trim() || 'Chưa phân Unit');
      if (les.status === 'published') publishedCount++;
      else draftCount++;

      if (explicitLang === undefined && les.ttsLang !== undefined) {
        explicitLang = les.ttsLang;
      }

      const stats = getLessonStudyStats(les, srsStates);
      totalCards += stats.totalCards;
      studiedCards += stats.studiedCardsCount;
      masteredCards += stats.masteredCardsCount;
      if (stats.status === 'completed') {
        completedLessonsCount++;
      }
    }

    const unitTitles = Array.from(unitSet);
    const quizCount = assignments.filter(
      (a) => a.taskType === 'quiz' && (a.subject || '').trim() === subject
    ).length;

    summaries.push({
      subject,
      lessonCount: subjectLessons.length,
      publishedCount,
      draftCount,
      unitTitles,
      unitCount: unitTitles.length,
      totalCards,
      studiedCards,
      masteredCards,
      completedLessonsCount,
      quizCount,
      ttsLang: inferDefaultTtsLang(subject, explicitLang),
      matchingLessonsCount,
    });
  }

  return summaries;
}

// ============================================================================
// Modal Tạo Bài học: Xác định giá trị mặc định Giáo trình / Unit theo ngữ cảnh
// ============================================================================

/**
 * Lấy danh sách tên Unit duy nhất thuộc một giáo trình từ danh sách bài học.
 */
export function getUniqueUnitTitlesForSubject(
  lessons: ReadonlyArray<Pick<Lesson, 'subject' | 'unitTitle'>>,
  targetSubject: string
): string[] {
  const normalizedTarget = targetSubject.trim();
  if (!normalizedTarget) return [];
  const list = lessons
    .filter(
      (l) => ((l.subject || '').trim() || 'Giáo trình chung') === normalizedTarget
    )
    .map((l) => (l.unitTitle || '').trim())
    .filter(Boolean);
  return Array.from(new Set(list));
}

/**
 * Xác định Giáo trình và Unit mặc định khi mở modal Tạo Bài học & Flashcard.
 * Không tự động điền Giáo trình hoặc Unit khi đang ở màn hình tổng danh sách
 * giáo trình, trừ khi người dùng đang đứng bên trong giáo trình đó hoặc bấm từ
 * nút gắn với giáo trình / Unit cụ thể.
 */
export function resolveCreateLessonModalDefaults(params: {
  defaultSubject?: string;
  defaultUnit?: string;
  currentCurriculumFilter: string;
  currentUnitFilter: string;
}): { subject: string; unitTitle: string } {
  const {
    defaultSubject,
    defaultUnit,
    currentCurriculumFilter,
    currentUnitFilter,
  } = params;

  const subject =
    defaultSubject && defaultSubject !== 'ALL'
      ? defaultSubject.trim()
      : currentCurriculumFilter && currentCurriculumFilter !== 'ALL'
      ? currentCurriculumFilter.trim()
      : '';

  const unitTitle = !subject
    ? ''
    : defaultUnit &&
      defaultUnit !== 'ALL' &&
      defaultUnit !== 'Chưa phân Unit'
    ? defaultUnit.trim()
    : currentCurriculumFilter &&
      currentCurriculumFilter !== 'ALL' &&
      currentUnitFilter &&
      currentUnitFilter !== 'ALL' &&
      currentUnitFilter !== 'Chưa phân Unit'
    ? currentUnitFilter.trim()
    : '';

  return { subject, unitTitle };
}

// ============================================================================
// AI Prompt & JSON Parser #1: Tạo Bài học + Bộ thẻ Flashcard
// ============================================================================

export function buildFlashcardAiPrompt(params: {
  subject: string;
  unitTitle: string;
  lessonTitle: string;
  ttsLang: SupportedTtsLang;
  rawNotes: string;
}): string {
  const { subject, unitTitle, lessonTitle, ttsLang, rawNotes } = params;
  const trimmedSubject = subject.trim();
  const trimmedUnit = unitTitle.trim();
  const trimmedLesson = lessonTitle.trim();
  const hasSubject = Boolean(trimmedSubject);
  const hasForeignTts = Boolean(ttsLang);

  return `Bạn là trợ lý biên soạn bài học và thẻ ghi nhớ (Flashcard) cho học sinh tiểu học trên hệ thống StudyNest.
Hãy dựa vào thông tin buổi học (và ảnh chụp trang sách nếu có đính kèm) để tạo nội dung bài học và danh sách thẻ Flashcard.

THÔNG TIN BÀI HỌC:
- Giáo trình / Môn học: ${trimmedSubject ? `"${trimmedSubject}"` : '(Chưa chỉ định — hãy tự xác định từ ghi chú hoặc ảnh chụp trang sách)'}
- Chương / Unit: ${trimmedUnit ? `"${trimmedUnit}"` : '(Chưa chỉ định — hãy tự xác định từ ghi chú hoặc ảnh chụp trang sách, hoặc để "" nếu không chia Unit)'}
- Tên bài học (Lesson): ${trimmedLesson ? `"${trimmedLesson}"` : '(Hãy tự đặt tên bài học ngắn gọn từ ghi chú hoặc ảnh chụp)'}
- Mã ngôn ngữ phát âm (ttsLang): ${hasSubject ? `"${ttsLang}"` : 'Tự xác định theo môn học ("en-US" nếu Tiếng Anh, "zh-CN" nếu Tiếng Trung, "ja-JP" nếu Tiếng Nhật, "ko-KR" nếu Tiếng Hàn, "fr-FR" nếu Tiếng Pháp, hoặc "" nếu Tiếng Việt / Toán / Khoa học)'}
- Ghi chú buổi học / Từ mới / Mẫu câu cần nhớ:
"""
${rawNotes.trim() || 'Hãy trích xuất toàn bộ từ vựng mới, mẫu câu hỏi - đáp và điểm ngữ pháp quan trọng từ ảnh chụp trang sách đính kèm.'}
"""

YÊU CẦU ĐẦU RA:
Chỉ trả về duy nhất 1 khối codeblock \`\`\`json hợp lệ theo đúng cấu trúc dưới đây:

\`\`\`json
{
  "subject": "${trimmedSubject || 'Tên giáo trình hoặc môn học'}",
  "unitTitle": "${trimmedUnit || 'Tên Unit / Chương (hoặc để trống nếu không có)'}",
  "title": "${trimmedLesson || 'Tên bài học ngắn gọn'}",
  "ttsLang": "${ttsLang}",
  "goal": "Mục tiêu ngắn gọn học sinh cần nắm được sau bài học",
  "explanation": "Tóm tắt kiến thức / mẫu câu / ngữ pháp trọng tâm trình bày rõ ràng, dễ hiểu cho học sinh",
  "keywords": [
    {
      "term": "${hasForeignTts || !hasSubject ? 'Từ mới hoặc Mẫu câu / Câu hỏi mặt trước' : 'Câu hỏi / Khái niệm / Công thức mặt trước'}",
      "pronunciation": "${hasForeignTts ? 'Phiên âm IPA / Pinyin / Romaji (VD: /ɪˈreɪ.zər/)' : !hasSubject ? 'Phiên âm IPA / Pinyin / Romaji nếu là ngoại ngữ, hoặc để ""' : ''}",
      "meaning": "Nghĩa tiếng Việt hoặc Đáp án mặt sau ngắn gọn, dễ nhớ",
      "example": "Câu ví dụ minh họa hoặc mẹo ghi nhớ nhanh",
      "cardType": "vocab"
    }
  ]
}
\`\`\`

QUY TẮC BIÊN SOẠN THẺ FLASHCARD CHUẨN SƯ PHẠM & ĐỌC PHÁT ÂM (BẮT BUỘC):
1. ĐẦY ĐỦ TỪ VỰNG NHƯNG KHÔNG LẶP MẪU CÂU:
   - Lấy đầy đủ các từ vựng mới trọng tâm có trong bài học (tối đa 30 thẻ).
   - TUYỆT ĐỐI KHÔNG tạo nhiều câu mẫu lặp đi lặp lại cùng 1 cấu trúc ngữ pháp (VD: không tạo 5–6 câu chỉ để minh họa lại "in / on / next to"; chỉ giữ 2–3 câu tiêu biểu đại diện cho các đại từ hoặc dạng hỏi - đáp khác nhau).
2. NGUYÊN TẮC 1 THẺ = 1 Ý DUY NHẤT (Atomic Card):
   - Mỗi thẻ chỉ dạy 1 từ vựng ("cardType": "vocab"), 1 mẫu câu ("cardType": "sentence"), hoặc 1 khái niệm/công thức ("cardType": "concept").
   - Gán chính xác "cardType" cho từng thẻ ("vocab" cho từ/cụm từ đơn, "sentence" cho câu giao tiếp/hỏi-đáp, "concept" cho công thức/khái niệm) để hệ thống tự sinh bài Nối từ & Trắc nghiệm cùng loại chính xác.
   - TUYỆT ĐỐI KHÔNG gộp 2 câu hoặc 2 vế đối lập vào chung một thẻ (VD SAI: "I can play soccer. I can't fly a kite." -> PHẢI tách thành 2 thẻ riêng biệt).
3. MẶT TRƯỚC ("term") PHẢI TỰ NHIÊN & ĐỌC ĐƯỢC BẰNG LOA (TTS):
   - Viết đúng từ hoặc câu giao tiếp tự nhiên để trình duyệt đọc phát âm chuẩn xác.
   - CẤM đưa ký hiệu công thức như ngoặc vuông [ACTION], ngoặc nhọn, dấu "+", dấu "/" vào "term" của môn ngoại ngữ.
   - Ưu tiên dùng danh từ/câu tổng quát dễ hiểu khi ôn lại độc lập nhiều ngày sau (hạn chế phụ thuộc tên nhân vật trong tranh truyện nếu không cần thiết).
   - Khi dạy cấu trúc khẳng định/phủ định hoặc hỏi-đáp, HÃY TÁCH THÀNH CÁC THẺ CÂU MẪU CỤ THỂ hoặc cụm tự nhiên:
     • SAI: term = "I CAN / I CAN'T + [ACTION]"
     • ĐÚNG (tách thẻ rõ ràng):
       - Thẻ 1: term = "I can play soccer.", meaning = "Mình có thể chơi đá bóng."
       - Thẻ 2: term = "I can't fly a kite.", meaning = "Mình không thể thả diều."
       - (Hoặc nếu là câu hỏi - đáp, tách thẻ câu hỏi "Can you swim?" -> "Bạn có biết bơi không?" và thẻ trả lời "Yes, I can." / "No, I can't.")
4. MẶT SAU ("meaning") PHẢI THUẦN NGHĨA TRỰC QUAN, KHÔNG CHÚ THÍCH NGOẶC ĐƠN:
   - "meaning" phải là nghĩa tiếng Việt thuần túy sát với "term" (hoặc đáp án trực tiếp), ngắn gọn để nút Đọc nghĩa đọc tự nhiên.
   - Đảm bảo mỗi thẻ trong cùng bài có "meaning" phân biệt rõ ràng, KHÔNG để 2 thẻ khác nhau có cùng chuỗi "meaning" giống hệt nhau (để trò chơi Nối từ 2 cột và Trắc nghiệm tự sinh hoạt động chính xác).
   - KHÔNG nhét chú thích ngữ pháp trong ngoặc đơn vào "meaning" (VD SAI: "con cừu (số ít & số nhiều giữ nguyên)" -> ĐÚNG: meaning = "con cừu", còn ghi chú "One sheep, two sheep — số ít và số nhiều giữ nguyên" đưa xuống trường "example").
   - CẤM viết định nghĩa ngữ pháp hàn lâm, trừu tượng ở "meaning" (VD SAI: "Cấu trúc diễn tả khả năng bản thân có thể hoặc không thể làm một hoạt động nào đó"). Mọi phần giải thích quy tắc ngữ pháp/công thức tổng quát hãy đưa vào trường "explanation" của bài học, không nhét vào thẻ Flashcard.
5. TRƯỜNG "example" VÀ "pronunciation":
   - Nếu "term" là từ vựng đơn, "example" là 1 câu ví dụ ngắn chứa từ đó (hoặc ghi chú mẹo nhớ ngắn như quy tắc số nhiều đặc biệt). Nếu "term" đã là một câu hoàn chỉnh, "example" là 1 tình huống/câu ví dụ khác hoặc mẹo phân biệt ngắn gọn (tránh lặp nguyên văn "term").
   - Giữ ngôn từ trong sáng, gần gũi với học sinh tiểu học.${!hasSubject ? '\n6. Nếu chưa chỉ định sẵn giáo trình/môn học, hãy điền chính xác "subject", "unitTitle" (nếu có) và mã "ttsLang" phù hợp ("en-US", "zh-CN", "ja-JP", "ko-KR", "fr-FR", "vi-VN", hoặc "" nếu không cần đọc ngoại ngữ).' : ''}`;
}

export interface ParsedFlashcardLessonResult {
  subject: string;
  unitTitle: string;
  title: string;
  ttsLang: SupportedTtsLang;
  goal: string;
  explanation: string;
  keywords: LessonKeyword[];
  error?: string;
}

function extractJsonBlock(rawText: string): string {
  const trimmed = rawText.trim();
  const codeBlockMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (codeBlockMatch && codeBlockMatch[1]) {
    return codeBlockMatch[1].trim();
  }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

export function parseFlashcardAiResponse(
  rawText: string,
  fallbackSubject = '',
  fallbackUnit = ''
): ParsedFlashcardLessonResult {
  if (!rawText || !rawText.trim()) {
    return {
      subject: fallbackSubject,
      unitTitle: fallbackUnit,
      title: '',
      ttsLang: inferDefaultTtsLang(fallbackSubject),
      goal: '',
      explanation: '',
      keywords: [],
      error: 'Vui lòng dán nội dung JSON từ AI vào ô.',
    };
  }

  try {
    const jsonStr = extractJsonBlock(rawText);
    const parsed = JSON.parse(jsonStr) as Record<string, unknown>;

    const subject =
      typeof parsed.subject === 'string' && parsed.subject.trim()
        ? parsed.subject.trim()
        : fallbackSubject;
    const unitTitle =
      typeof parsed.unitTitle === 'string' && parsed.unitTitle.trim()
        ? parsed.unitTitle.trim()
        : fallbackUnit;
    const title =
      typeof parsed.title === 'string' && parsed.title.trim()
        ? parsed.title.trim()
        : 'Bài học mới';
    const ttsLang =
      typeof parsed.ttsLang === 'string'
        ? normalizeTtsLang(parsed.ttsLang)
        : inferDefaultTtsLang(subject);
    const goal =
      typeof parsed.goal === 'string' ? parsed.goal.trim() : '';
    const explanation =
      typeof parsed.explanation === 'string' ? parsed.explanation.trim() : '';

    const rawKeywords = Array.isArray(parsed.keywords)
      ? parsed.keywords
      : Array.isArray(parsed.flashcards)
      ? parsed.flashcards
      : [];

    const keywords: LessonKeyword[] = [];
    for (const item of rawKeywords) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const term =
        typeof rec.term === 'string'
          ? rec.term.trim()
          : typeof rec.front === 'string'
          ? rec.front.trim()
          : '';
      const meaning =
        typeof rec.meaning === 'string'
          ? rec.meaning.trim()
          : typeof rec.back === 'string'
          ? rec.back.trim()
          : '';
      if (!term || !meaning) continue;

      const example =
        typeof rec.example === 'string' ? rec.example.trim() : '';
      const pronunciation =
        typeof rec.pronunciation === 'string'
          ? rec.pronunciation.trim()
          : typeof rec.ipa === 'string'
          ? rec.ipa.trim()
          : '';
      const rawCardType =
        typeof rec.cardType === 'string' ? rec.cardType.trim() : 'vocab';
      const cardType: 'vocab' | 'sentence' | 'concept' =
        rawCardType === 'sentence' || rawCardType === 'concept'
          ? rawCardType
          : 'vocab';

      keywords.push({
        term,
        meaning,
        example,
        pronunciation,
        cardType,
        ttsLang,
      });
    }

    if (keywords.length === 0) {
      return {
        subject,
        unitTitle,
        title,
        ttsLang,
        goal,
        explanation,
        keywords: [],
        error: 'Không tìm thấy thẻ Flashcard hợp lệ trong JSON (cần có term và meaning).',
      };
    }

    return {
      subject,
      unitTitle,
      title,
      ttsLang,
      goal,
      explanation,
      keywords: keywords.slice(0, 30),
    };
  } catch (err: unknown) {
    return {
      subject: fallbackSubject,
      unitTitle: fallbackUnit,
      title: '',
      ttsLang: inferDefaultTtsLang(fallbackSubject),
      goal: '',
      explanation: '',
      keywords: [],
      error:
        err instanceof Error
          ? `Lỗi đọc JSON từ AI: ${err.message}`
          : 'JSON không đúng định dạng.',
    };
  }
}

// ============================================================================
// AI Prompt & JSON Parser #2: Tạo Bài kiểm tra Trắc nghiệm (Unit Quiz / SRS Quiz)
// ============================================================================

export function buildQuizAiPrompt(params: {
  subject: string;
  unitTitle: string;
  questionCount: number;
  cards: Array<{
    term: string;
    meaning: string;
    example?: string;
    pronunciation?: string;
    bucket?: SrsBucket;
  }>;
  extraNotes?: string;
}): string {
  const { subject, unitTitle, questionCount, cards, extraNotes = '' } = params;

  const cardsText = cards
    .map((c, idx) => {
      const statusTag =
        c.bucket === 'struggling'
          ? ' [HAY QUÊN - ƯU TIÊN HỎI]'
          : c.bucket === 'due_soon'
          ? ' [SẮP QUÊN - CẦN ÔN]'
          : '';
      return `${idx + 1}. "${c.term}"${c.pronunciation ? ` (${c.pronunciation})` : ''} -> Nghĩa/Đáp án: "${c.meaning}"${c.example ? ` | Ví dụ: "${c.example}"` : ''}${statusTag}`;
    })
    .join('\n');

  return `Bạn là giáo viên biên soạn đề kiểm tra trắc nghiệm cho học sinh tiểu học trên hệ thống StudyNest.
Hãy tạo một đề kiểm tra trắc nghiệm gồm ${questionCount} câu hỏi dựa trên danh sách kiến thức / từ vựng / mẫu câu đã học dưới đây.

THÔNG TIN ĐỀ KIỂM TRA:
- Giáo trình / Môn học: "${subject}"
- Phạm vi kiểm tra: "${unitTitle}"
${extraNotes.trim() ? `- Yêu cầu thêm của người hướng dẫn: "${extraNotes.trim()}"\n` : ''}
DANH SÁCH TỪ MỚI / MẪU CÂU / KIẾN THỨC ĐÃ HỌC (${cards.length} mục):
${cardsText || '(Chưa có thẻ nào, hãy tạo câu hỏi phù hợp với chủ đề trên)'}

YÊU CẦU ĐẦU RA:
Chỉ trả về duy nhất 1 khối codeblock \`\`\`json hợp lệ theo đúng cấu trúc dưới đây:

\`\`\`json
{
  "title": "Kiểm tra trắc nghiệm: ${unitTitle}",
  "description": "Bài kiểm tra ôn tập kiến thức ${subject} - ${unitTitle}",
  "questions": [
    {
      "question": "Nội dung câu hỏi rõ ràng, phù hợp học sinh (VD: Từ 'eraser' có nghĩa là gì? hoặc Điền vào chỗ trống: It's ___ eraser.)",
      "options": [
        "Đáp án A",
        "Đáp án B",
        "Đáp án C",
        "Đáp án D"
      ],
      "correctIndex": 0,
      "explanation": "Giải thích ngắn gọn vì sao đáp án đó đúng để học sinh hiểu bài",
      "relatedTerm": "Từ gốc hoặc mẫu câu gốc nằm trong danh sách trên (VD: eraser)"
    }
  ]
}
\`\`\`

QUY TẮC:
1. Mỗi câu hỏi phải có đúng 4 lựa chọn trong mảng "options", và "correctIndex" là số nguyên từ 0 đến 3 chỉ vị trí đáp án đúng.
2. Đa dạng hóa dạng câu hỏi: hỏi nghĩa từ, điền từ vào câu, hỏi - đáp theo mẫu câu, hoặc tình huống vận dụng.
3. Ưu tiên ra câu hỏi kỹ hơn cho các mục có nhãn [HAY QUÊN] hoặc [SẮP QUÊN].
4. Trường "relatedTerm" phải khớp chính xác với từ/cụm từ gốc trong danh sách để hệ thống tự động cập nhật Đường cong quên lãng sau khi học sinh nộp bài.`;
}

export interface ParsedQuizResult {
  title: string;
  description: string;
  questions: QuizQuestion[];
  error?: string;
}

export function parseQuizAiResponse(
  rawText: string,
  fallbackTitle = 'Bài kiểm tra trắc nghiệm'
): ParsedQuizResult {
  if (!rawText || !rawText.trim()) {
    return {
      title: fallbackTitle,
      description: '',
      questions: [],
      error: 'Vui lòng dán nội dung JSON đề kiểm tra từ AI vào ô.',
    };
  }

  try {
    const jsonStr = extractJsonBlock(rawText);
    const parsed = JSON.parse(jsonStr) as Record<string, unknown>;

    const title =
      typeof parsed.title === 'string' && parsed.title.trim()
        ? parsed.title.trim()
        : fallbackTitle;
    const description =
      typeof parsed.description === 'string'
        ? parsed.description.trim()
        : '';

    const rawQuestions = Array.isArray(parsed.questions)
      ? parsed.questions
      : [];

    const questions: QuizQuestion[] = [];
    rawQuestions.forEach((item, idx) => {
      if (!item || typeof item !== 'object') return;
      const rec = item as Record<string, unknown>;
      const question =
        typeof rec.question === 'string' ? rec.question.trim() : '';
      if (!question) return;

      const rawOpts = Array.isArray(rec.options) ? rec.options : [];
      const options = rawOpts
        .map((o) => String(o ?? '').trim())
        .filter((o) => o.length > 0)
        .slice(0, 4);

      while (options.length < 4) {
        options.push(`Phương án ${options.length + 1}`);
      }

      const rawCorrect = Number(rec.correctIndex);
      const correctIndex =
        Number.isInteger(rawCorrect) && rawCorrect >= 0 && rawCorrect <= 3
          ? rawCorrect
          : 0;

      const explanation =
        typeof rec.explanation === 'string' ? rec.explanation.trim() : '';
      const relatedTerm =
        typeof rec.relatedTerm === 'string' ? rec.relatedTerm.trim() : '';

      questions.push({
        id: `q_${idx + 1}_${Date.now()}`,
        question,
        options,
        correctIndex,
        explanation,
        relatedTerm,
      });
    });

    if (questions.length === 0) {
      return {
        title,
        description,
        questions: [],
        error: 'Không tìm thấy câu hỏi trắc nghiệm hợp lệ trong JSON.',
      };
    }

    return {
      title,
      description,
      questions,
    };
  } catch (err: unknown) {
    return {
      title: fallbackTitle,
      description: '',
      questions: [],
      error:
        err instanceof Error
          ? `Lỗi đọc JSON đề trắc nghiệm: ${err.message}`
          : 'JSON không đúng định dạng.',
    };
  }
}

function escapeRegExpChars(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeQuizMatchText(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/^[“”"'‘’`([{\s]+|[“”"'‘’`)\]}.,!?;:\s]+$/g, '')
    .replace(/\s+/g, ' ');
}

/**
 * Kiểm tra từ khóa `relatedTerm` có thực sự xuất hiện công khai ngay trong nội dung câu hỏi hay không.
 * Dùng để chặn lỗi lộ đáp án khi bấm nút Nghe (hoặc rê chuột xem tooltip) ở các câu hỏi tiếng Việt
 * yêu cầu chọn câu/từ ngoại ngữ tương ứng.
 */
export function isQuizRelatedTermVisibleInQuestion(
  question: string,
  relatedTerm?: string
): boolean {
  const normTerm = normalizeQuizMatchText(relatedTerm || '');
  const normQuestion = (question || '').toLowerCase().replace(/\s+/g, ' ');
  if (!normTerm || !normQuestion) return false;

  // Nếu relatedTerm là chữ Latin (Tiếng Anh, Tiếng Pháp...) -> kiểm tra ranh giới từ để tránh khớp giả (VD: "pen" trong "open")
  if (/^[a-z0-9]/.test(normTerm) && /[a-z0-9]$/.test(normTerm)) {
    const pattern = new RegExp(
      `(^|[^a-z0-9])${escapeRegExpChars(normTerm)}($|[^a-z0-9])`,
      'i'
    );
    return pattern.test(normQuestion);
  }

  // Các hệ chữ tượng hình / không dùng khoảng trắng (Trung, Nhật, Hàn...)
  return normQuestion.includes(normTerm);
}

/**
 * Quyết định có hiển thị nút loa đọc phát âm công bằng cho từng đáp án A/B/C/D hay không.
 * - Khi tắt loa (`''`): luôn ẩn.
 * - Khi giáo trình là ngoại ngữ (khác `vi-VN`): chỉ bật loa cho đáp án không chứa tiếng Việt có dấu,
 *   tránh đọc nghĩa tiếng Việt bằng giọng tiếng Anh/Trung/Nhật.
 */
export function shouldShowQuizOptionAudio(
  optionText: string,
  effectiveTtsLang: SupportedTtsLang
): boolean {
  const clean = (optionText || '').trim();
  if (!effectiveTtsLang || !clean) return false;
  if (effectiveTtsLang === 'vi-VN') return true;
  return !isVietnameseText(clean);
}

/**
 * Nối thêm một lượt làm bài trắc nghiệm (`QuizAttemptRecord`) vào lịch sử làm bài của học sinh,
 * đồng thời tương thích ngược với các bản ghi cũ trước đây chỉ lưu `quizScore`/`quizTotal` đơn lẻ.
 */
export function appendQuizAttemptRecord(params: {
  existingAttempts?: QuizAttemptRecord[];
  legacyScore?: number;
  legacyTotal?: number;
  legacyDate?: string;
  legacySubmittedAtIso?: string;
  legacySelectedAnswers?: Record<string, number>;
  newAttempt: {
    submittedAt: string;
    date: string;
    score: number;
    total: number;
    selectedAnswers: Record<string, number>;
  };
  maxAttempts?: number;
}): QuizAttemptRecord[] {
  const {
    existingAttempts,
    legacyScore,
    legacyTotal,
    legacyDate,
    legacySubmittedAtIso,
    legacySelectedAnswers,
    newAttempt,
    maxAttempts = 20,
  } = params;

  const baseList: QuizAttemptRecord[] = Array.isArray(existingAttempts)
    ? [...existingAttempts]
    : typeof legacyScore === 'number' && typeof legacyTotal === 'number'
    ? [
        {
          attemptNumber: 1,
          submittedAt:
            legacySubmittedAtIso || `${legacyDate || newAttempt.date}T00:00:00.000Z`,
          date: legacyDate || newAttempt.date,
          score: legacyScore,
          total: legacyTotal,
          selectedAnswers: legacySelectedAnswers || {},
        },
      ]
    : [];

  const nextNumber =
    (baseList[baseList.length - 1]?.attemptNumber || baseList.length) + 1;

  return [
    ...baseList,
    {
      attemptNumber: nextNumber,
      submittedAt: newAttempt.submittedAt,
      date: newAttempt.date,
      score: newAttempt.score,
      total: newAttempt.total,
      selectedAnswers: newAttempt.selectedAnswers || {},
    },
  ].slice(-maxAttempts);
}


