import type {
  Lesson,
  LessonKeyword,
  SrsCardProgress,
  SupportedTtsLang,
} from '@/types/domain';
import {
  classifySrsCardBucket,
  computeNextSrsState,
  inferDefaultTtsLang,
  makeSrsCardKey,
  type SrsBucket,
  type SrsReviewRating,
} from './studyAiAndSrs';
import { normalizeFlashcardImageUrl } from './flashcardImageSuggestions';

export interface StudyDeckCard {
  lessonId: string;
  subject: string;
  unitTitle: string;
  keyword: LessonKeyword;
  ttsLang: SupportedTtsLang;
}

export type FlashcardSessionMode = 'learn' | 'verify';

export interface MatchingPairItem {
  key: string;
  card: StudyDeckCard;
  term: string;
  meaning: string;
  pronunciation?: string;
  ttsLang: SupportedTtsLang;
}

export interface MatchingBoard {
  id: string;
  leftItems: MatchingPairItem[];
  rightItems: MatchingPairItem[];
}

export type VerificationQuizDirection =
  | 'meaning_to_term'
  | 'term_to_meaning'
  | 'term_to_image'
  | 'image_to_term';

export interface VerificationQuizOptionImage {
  url: string;
  term: string;
  meaning: string;
}

export interface VerificationQuizItem {
  id: string;
  cardKey: string;
  card: StudyDeckCard;
  direction: VerificationQuizDirection;
  prompt: string;
  promptImageUrl?: string;
  spokenText?: string;
  spokenLang?: SupportedTtsLang;
  options: string[];
  optionImages?: VerificationQuizOptionImage[];
  correctIndex: number;
}

export interface VerificationPlan {
  matchingBoards: MatchingBoard[];
  quizItems: VerificationQuizItem[];
  matchingCardKeys: string[];
  quizCardKeys: string[];
}

export interface VerifiedCardOutcome {
  cardKey: string;
  card: StudyDeckCard;
  nextState: SrsCardProgress;
  hadMistake: boolean;
  reason: string;
  bucket: SrsBucket;
}

const MAX_MATCHING_TERM_LENGTH = 42;
const MAX_MATCHING_MEANING_LENGTH = 48;
const MAX_QUIZ_ITEMS_PER_SESSION = 12;

function normalizeMatchValue(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

function defaultShuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function resolveCardTtsLang(card: StudyDeckCard): SupportedTtsLang {
  if (card.keyword.ttsLang !== undefined) {
    return card.keyword.ttsLang;
  }
  return inferDefaultTtsLang(card.subject, card.ttsLang);
}

/**
 * Chuyển đổi danh sách bài học trong lớp thành danh sách thẻ phẳng dùng làm nguồn đáp án nhiễu.
 */
export function buildDeckCardsFromLessons(lessons: Lesson[]): StudyDeckCard[] {
  const deck: StudyDeckCard[] = [];
  for (const lesson of lessons) {
    const lessonTts = inferDefaultTtsLang(lesson.subject, lesson.ttsLang);
    const unitTitle = lesson.unitTitle?.trim() || 'Chung';
    for (const kw of lesson.keywords || []) {
      if (!kw.term?.trim() || !kw.meaning?.trim()) continue;
      deck.push({
        lessonId: lesson.id,
        subject: lesson.subject,
        unitTitle,
        keyword: kw,
        ttsLang: kw.ttsLang !== undefined ? kw.ttsLang : lessonTts,
      });
    }
  }
  return deck;
}

/**
 * Bổ sung `imageUrl` mới nhất từ danh sách bài học trong lớp (`referencePool`)
 * cho các thẻ Flashcard nằm trong nhiệm vụ được giao từ trước khi giáo viên duyệt ảnh.
 */
export function hydrateDeckCardsWithPoolImages(
  cards: StudyDeckCard[],
  referencePool: StudyDeckCard[]
): StudyDeckCard[] {
  if (!referencePool || referencePool.length === 0) {
    return cards;
  }

  const byLessonAndTerm = new Map<string, string>();
  const bySubjectAndTerm = new Map<string, string>();
  const byTermOnly = new Map<string, string>();

  for (const ref of referencePool) {
    const url = normalizeFlashcardImageUrl(ref.keyword?.imageUrl);
    if (!url) continue;
    const normTerm = normalizeMatchValue(ref.keyword.term || '');
    if (!normTerm) continue;

    if (ref.lessonId) {
      const lessonKey = `${ref.lessonId}::${normTerm}`;
      if (!byLessonAndTerm.has(lessonKey)) {
        byLessonAndTerm.set(lessonKey, url);
      }
    }

    const normSubject = normalizeMatchValue(ref.subject || '');
    if (normSubject) {
      const subjectKey = `${normSubject}::${normTerm}`;
      if (!bySubjectAndTerm.has(subjectKey)) {
        bySubjectAndTerm.set(subjectKey, url);
      }
    }

    if (!byTermOnly.has(normTerm)) {
      byTermOnly.set(normTerm, url);
    }
  }

  if (byTermOnly.size === 0) {
    return cards;
  }

  return cards.map((card) => {
    if (
      normalizeFlashcardImageUrl(card.keyword?.imageUrl) ||
      card.keyword?.imageSkipped === true
    ) {
      return card;
    }

    const normTerm = normalizeMatchValue(card.keyword?.term || '');
    if (!normTerm) return card;

    const normSubject = normalizeMatchValue(card.subject || '');
    const matchedUrl =
      (card.lessonId
        ? byLessonAndTerm.get(`${card.lessonId}::${normTerm}`)
        : undefined) ||
      (normSubject
        ? bySubjectAndTerm.get(`${normSubject}::${normTerm}`)
        : undefined) ||
      byTermOnly.get(normTerm);

    if (!matchedUrl) {
      return card;
    }

    return {
      ...card,
      keyword: {
        ...card.keyword,
        imageUrl: matchedUrl,
      },
    };
  });
}

/**
 * Xác định chế độ mở đầu của phiên học:
 * - `'learn'`: Còn ít nhất 1 thẻ mới chưa học (`level === 0`) -> lật Flashcard làm quen trước rồi kiểm chứng.
 * - `'verify'`: Toàn bộ thẻ đã từng học (`level >= 1`) -> vào thẳng Nối từ 2 cột & Trắc nghiệm ngẫu nhiên.
 */
export function determineFlashcardSessionMode(
  cards: StudyDeckCard[],
  srsStates: Record<string, SrsCardProgress>
): FlashcardSessionMode {
  for (const card of cards) {
    const key = makeSrsCardKey(card.lessonId, card.keyword.term);
    const srs = srsStates[key];
    if (!srs || srs.level === 0) {
      return 'learn';
    }
  }
  return cards.length > 0 ? 'verify' : 'learn';
}

function canGraduatedToMastered(
  prev: SrsCardProgress | undefined,
  todayStr: string
): boolean {
  return Boolean(
    prev &&
      prev.level >= 2 &&
      prev.lastReviewedDate &&
      prev.lastReviewedDate < todayStr
  );
}

/**
 * Tự sinh kế hoạch kiểm chứng 2 chặng (Nối từ 2 cột + Trắc nghiệm ngẫu nhiên đảo chiều)
 * hoàn toàn từ dữ liệu thẻ sẵn có (0 đồng API).
 */
export function buildVerificationPlan(params: {
  cards: StudyDeckCard[];
  srsStates: Record<string, SrsCardProgress>;
  distractorPool?: StudyDeckCard[];
  flashcardChoices?: Record<string, 'forgot' | 'understood'>;
  todayStr: string;
  shuffleFn?: <T>(arr: T[]) => T[];
}): VerificationPlan {
  const {
    cards,
    srsStates,
    distractorPool = [],
    flashcardChoices = {},
    todayStr,
    shuffleFn = defaultShuffle,
  } = params;

  const validCards = cards.filter(
    (c) => c.keyword.term?.trim() && c.keyword.meaning?.trim()
  );

  // 1. Tạo các bảng Nối từ 2 cột (tối đa 2 bảng, mỗi bảng 3-4 cặp ngắn gọn, không trùng nghĩa/từ)
  const matchingCandidates: MatchingPairItem[] = [];
  const seenMatchingTerms = new Set<string>();
  const seenMatchingMeanings = new Set<string>();

  const orderedForMatching = [...validCards].sort((a, b) => {
    const aKey = makeSrsCardKey(a.lessonId, a.keyword.term);
    const bKey = makeSrsCardKey(b.lessonId, b.keyword.term);
    const aForgot = flashcardChoices[aKey] === 'forgot' ? 1 : 0;
    const bForgot = flashcardChoices[bKey] === 'forgot' ? 1 : 0;
    return aForgot - bForgot;
  });

  for (const card of orderedForMatching) {
    const term = card.keyword.term.trim();
    const meaning = card.keyword.meaning.trim();
    if (
      term.length > MAX_MATCHING_TERM_LENGTH ||
      meaning.length > MAX_MATCHING_MEANING_LENGTH
    ) {
      continue;
    }
    const normTerm = normalizeMatchValue(term);
    const normMeaning = normalizeMatchValue(meaning);
    if (seenMatchingTerms.has(normTerm) || seenMatchingMeanings.has(normMeaning)) {
      continue;
    }
    seenMatchingTerms.add(normTerm);
    seenMatchingMeanings.add(normMeaning);
    matchingCandidates.push({
      key: makeSrsCardKey(card.lessonId, term),
      card,
      term,
      meaning,
      pronunciation: card.keyword.pronunciation,
      ttsLang: resolveCardTtsLang(card),
    });
  }

  const matchingBoards: MatchingBoard[] = [];
  const matchingCardKeys: string[] = [];

  if (matchingCandidates.length >= 3) {
    const selectedForMatching = matchingCandidates.slice(0, 8);
    let boardSizes: number[];
    const count = selectedForMatching.length;
    if (count <= 4) {
      boardSizes = [count];
    } else if (count === 5) {
      boardSizes = [4];
    } else if (count === 6) {
      boardSizes = [3, 3];
    } else if (count === 7) {
      boardSizes = [4, 3];
    } else {
      boardSizes = [4, 4];
    }

    let cursor = 0;
    boardSizes.forEach((size, idx) => {
      const slice = selectedForMatching.slice(cursor, cursor + size);
      cursor += size;
      if (slice.length < 3) return;

      const leftItems = [...slice];
      let rightItems = shuffleFn([...slice]);
      if (
        rightItems.length > 1 &&
        rightItems.every((item, i) => item.key === leftItems[i].key)
      ) {
        rightItems = [...rightItems.slice(1), rightItems[0]];
      }

      matchingBoards.push({
        id: `match_board_${idx + 1}`,
        leftItems,
        rightItems,
      });
      for (const item of slice) {
        matchingCardKeys.push(item.key);
      }
    });
  }

  // 2. Tạo danh sách câu hỏi Trắc nghiệm ngẫu nhiên đảo chiều
  const matchingKeySet = new Set(matchingCardKeys);
  let quizTargets: StudyDeckCard[];

  if (validCards.length <= MAX_QUIZ_ITEMS_PER_SESSION) {
    quizTargets = [...validCards];
  } else {
    quizTargets = [...validCards]
      .sort((a, b) => {
        const aKey = makeSrsCardKey(a.lessonId, a.keyword.term);
        const bKey = makeSrsCardKey(b.lessonId, b.keyword.term);
        const aCanGrad = canGraduatedToMastered(srsStates[aKey], todayStr) ? 0 : 1;
        const bCanGrad = canGraduatedToMastered(srsStates[bKey], todayStr) ? 0 : 1;
        if (aCanGrad !== bCanGrad) return aCanGrad - bCanGrad;
        const aNotMatched = matchingKeySet.has(aKey) ? 1 : 0;
        const bNotMatched = matchingKeySet.has(bKey) ? 1 : 0;
        return aNotMatched - bNotMatched;
      })
      .slice(0, MAX_QUIZ_ITEMS_PER_SESSION);
  }

  const allUniquePool: StudyDeckCard[] = [];
  const seenPoolKeys = new Set<string>();
  for (const c of [...validCards, ...distractorPool]) {
    if (!c.keyword.term?.trim() || !c.keyword.meaning?.trim()) continue;
    const k = makeSrsCardKey(c.lessonId, c.keyword.term);
    if (seenPoolKeys.has(k)) continue;
    seenPoolKeys.add(k);
    allUniquePool.push(c);
  }

  const quizItems: VerificationQuizItem[] = [];
  const quizCardKeys: string[] = [];
  let imageQuestionCounter = 0;

  quizTargets.forEach((targetCard, idx) => {
    const targetKey = makeSrsCardKey(targetCard.lessonId, targetCard.keyword.term);
    const targetTerm = targetCard.keyword.term.trim();
    const targetMeaning = targetCard.keyword.meaning.trim();
    const targetSubject = targetCard.subject.trim().toLowerCase();
    const targetType = targetCard.keyword.cardType || 'vocab';
    const activeTtsLang = resolveCardTtsLang(targetCard);
    const targetImageUrl = normalizeFlashcardImageUrl(
      targetCard.keyword.imageUrl
    );

    const cardKeySet = new Set(
      validCards.map((c) => makeSrsCardKey(c.lessonId, c.keyword.term))
    );

    const scoreCandidate = (candidate: StudyDeckCard): number => {
      const cKey = makeSrsCardKey(candidate.lessonId, candidate.keyword.term);
      const inCurrentDeck = cardKeySet.has(cKey);
      const sameSubject = candidate.subject.trim().toLowerCase() === targetSubject;
      const sameType = (candidate.keyword.cardType || 'vocab') === targetType;

      if (inCurrentDeck && sameSubject && sameType) return 0;
      if (inCurrentDeck && sameSubject) return 1;
      if (inCurrentDeck) return 2;
      if (sameSubject && sameType) return 3;
      if (sameSubject) return 4;
      return 5;
    };

    const sortedCandidates = allUniquePool
      .filter((c) => makeSrsCardKey(c.lessonId, c.keyword.term) !== targetKey)
      .sort((a, b) => scoreCandidate(a) - scoreCandidate(b));

    const seenTerms = new Set<string>([normalizeMatchValue(targetTerm)]);
    const seenMeanings = new Set<string>([normalizeMatchValue(targetMeaning)]);
    const distractors: StudyDeckCard[] = [];

    for (const cand of sortedCandidates) {
      if (distractors.length >= 3) break;
      const cTerm = normalizeMatchValue(cand.keyword.term);
      const cMeaning = normalizeMatchValue(cand.keyword.meaning);
      if (seenTerms.has(cTerm) || seenMeanings.has(cMeaning)) continue;
      seenTerms.add(cTerm);
      seenMeanings.add(cMeaning);
      distractors.push(cand);
    }

    if (distractors.length === 0) {
      return;
    }

    // Tìm thêm tối đa 3 thẻ nhiễu có ảnh hợp lệ, không trùng ảnh/từ/nghĩa để tạo câu hỏi Chọn tranh
    const imageDistractors: Array<{ card: StudyDeckCard; imageUrl: string }> = [];
    if (targetImageUrl) {
      const seenImgUrls = new Set<string>([targetImageUrl]);
      const seenImgTerms = new Set<string>([normalizeMatchValue(targetTerm)]);
      const seenImgMeanings = new Set<string>([
        normalizeMatchValue(targetMeaning),
      ]);

      for (const cand of sortedCandidates) {
        if (imageDistractors.length >= 3) break;
        const candImageUrl = normalizeFlashcardImageUrl(cand.keyword.imageUrl);
        if (!candImageUrl || seenImgUrls.has(candImageUrl)) continue;
        const cTerm = normalizeMatchValue(cand.keyword.term);
        const cMeaning = normalizeMatchValue(cand.keyword.meaning);
        if (seenImgTerms.has(cTerm) || seenImgMeanings.has(cMeaning)) continue;
        seenImgUrls.add(candImageUrl);
        seenImgTerms.add(cTerm);
        seenImgMeanings.add(cMeaning);
        imageDistractors.push({ card: cand, imageUrl: candImageUrl });
      }
    }

    const textFallbackDirection: VerificationQuizDirection =
      idx % 2 === 0 ? 'meaning_to_term' : 'term_to_meaning';

    let direction: VerificationQuizDirection = textFallbackDirection;
    if (targetImageUrl) {
      if (imageDistractors.length >= 2) {
        const slot = imageQuestionCounter % 3;
        direction =
          slot === 0
            ? 'term_to_image'
            : slot === 1
            ? 'image_to_term'
            : textFallbackDirection;
      } else {
        direction =
          imageQuestionCounter % 2 === 0
            ? 'image_to_term'
            : textFallbackDirection;
      }
      imageQuestionCounter += 1;
    }

    if (direction === 'term_to_image' && targetImageUrl) {
      const imageChoices = [
        {
          url: targetImageUrl,
          term: targetTerm,
          meaning: targetMeaning,
          isCorrect: true,
        },
        ...imageDistractors.map((d) => ({
          url: d.imageUrl,
          term: d.card.keyword.term.trim(),
          meaning: d.card.keyword.meaning.trim(),
          isCorrect: false,
        })),
      ];
      const shuffledImageChoices = shuffleFn(imageChoices);
      const correctIndex = shuffledImageChoices.findIndex((o) => o.isCorrect);

      quizItems.push({
        id: `vquiz_${idx + 1}_${targetKey}`,
        cardKey: targetKey,
        card: targetCard,
        direction: 'term_to_image',
        prompt: activeTtsLang
          ? `Chọn bức tranh đúng với từ "${targetTerm}"`
          : `Chọn hình minh họa đúng cho "${targetTerm}"`,
        spokenText: targetTerm,
        spokenLang: activeTtsLang || undefined,
        options: shuffledImageChoices.map((o) => o.meaning),
        optionImages: shuffledImageChoices.map((o) => ({
          url: o.url,
          term: o.term,
          meaning: o.meaning,
        })),
        correctIndex,
      });
      quizCardKeys.push(targetKey);
      return;
    }

    if (direction === 'image_to_term' && targetImageUrl) {
      const indexedOptions = [
        { text: targetTerm, isCorrect: true },
        ...distractors.map((d) => ({
          text: d.keyword.term.trim(),
          isCorrect: false,
        })),
      ];
      const shuffledOptions = shuffleFn(indexedOptions);
      const correctIndex = shuffledOptions.findIndex((o) => o.isCorrect);

      quizItems.push({
        id: `vquiz_${idx + 1}_${targetKey}`,
        cardKey: targetKey,
        card: targetCard,
        direction: 'image_to_term',
        prompt: activeTtsLang
          ? 'Bức tranh này ứng với từ tiếng Anh nào?'
          : 'Hình minh họa này ứng với từ nào?',
        promptImageUrl: targetImageUrl,
        options: shuffledOptions.map((o) => o.text),
        correctIndex,
      });
      quizCardKeys.push(targetKey);
      return;
    }

    const rawOptions =
      direction === 'meaning_to_term'
        ? [targetTerm, ...distractors.map((d) => d.keyword.term.trim())]
        : [targetMeaning, ...distractors.map((d) => d.keyword.meaning.trim())];

    const indexedOptions = rawOptions.map((text, optionIdx) => ({
      text,
      isCorrect: optionIdx === 0,
    }));
    const shuffledOptions = shuffleFn(indexedOptions);
    const correctIndex = shuffledOptions.findIndex((o) => o.isCorrect);

    const prompt =
      direction === 'meaning_to_term'
        ? activeTtsLang
          ? `Từ hoặc mẫu câu nào có nghĩa là "${targetMeaning}"?`
          : `Đáp án nào tương ứng với "${targetMeaning}"?`
        : activeTtsLang
        ? `"${targetTerm}" có nghĩa là gì?`
        : `Đáp án đúng cho "${targetTerm}" là gì?`;

    quizItems.push({
      id: `vquiz_${idx + 1}_${targetKey}`,
      cardKey: targetKey,
      card: targetCard,
      direction,
      prompt,
      spokenText: direction === 'term_to_meaning' ? targetTerm : undefined,
      spokenLang:
        direction === 'term_to_meaning' && activeTtsLang
          ? activeTtsLang
          : undefined,
      options: shuffledOptions.map((o) => o.text),
      correctIndex,
    });
    quizCardKeys.push(targetKey);
  });

  return {
    matchingBoards,
    quizItems,
    matchingCardKeys,
    quizCardKeys,
  };
}

/**
 * Tính trạng thái SRS cuối cùng của một thẻ dựa trên kết quả kiểm chứng thực tế.
 */
export function computeVerifiedSrsOutcome(params: {
  card: StudyDeckCard;
  prevSrs?: SrsCardProgress;
  todayStr: string;
  hadFlashcardForgot?: boolean;
  hadMatchMistake?: boolean;
  hadQuizWrong?: boolean;
  passedQuiz?: boolean;
  passedMatchOnly?: boolean;
}): VerifiedCardOutcome {
  const {
    card,
    prevSrs,
    todayStr,
    hadFlashcardForgot = false,
    hadMatchMistake = false,
    hadQuizWrong = false,
    passedQuiz = false,
    passedMatchOnly = false,
  } = params;

  const cardKey = makeSrsCardKey(card.lessonId, card.keyword.term);
  const activeTtsLang = resolveCardTtsLang(card);
  const hadMistake = hadFlashcardForgot || hadMatchMistake || hadQuizWrong;

  let rating: SrsReviewRating = 'good';
  let reason = 'Hoàn thành làm quen thẻ mới';

  if (hadMistake) {
    rating = 'forgot';
    const causes: string[] = [];
    if (hadFlashcardForgot) causes.push('chưa thuộc khi lật thẻ');
    if (hadMatchMistake) causes.push('nối nhầm ở bảng 2 cột');
    if (hadQuizWrong) causes.push('chọn sai ở trắc nghiệm');
    reason = `Cần ôn lại vì ${causes.join(', ')}`;
  } else if (passedQuiz) {
    if (canGraduatedToMastered(prevSrs, todayStr)) {
      rating = 'easy';
      reason = 'Vượt qua kiểm chứng trắc nghiệm ở ngày ôn mới';
    } else {
      rating = 'good';
      reason = 'Đúng kiểm chứng ngày đầu (tối đa Tạm nhớ)';
    }
  } else if (passedMatchOnly) {
    rating = 'good';
    reason = 'Hoàn thành nối từ 2 cột (tạm nhớ, chờ trắc nghiệm lần sau)';
  }

  const nextState = computeNextSrsState({
    prev: prevSrs,
    rating,
    todayStr,
    lessonId: card.lessonId,
    subject: card.subject,
    unitTitle: card.unitTitle,
    keyword: card.keyword,
    lessonTtsLang: activeTtsLang,
  });

  return {
    cardKey,
    card,
    nextState,
    hadMistake,
    reason,
    bucket: classifySrsCardBucket(nextState, todayStr),
  };
}

/**
 * Tạo chuỗi tóm tắt báo cáo khách quan gửi về cho giáo viên (`<= 500` ký tự theo firestore.rules).
 */
export function buildVerifiedSummaryNote(
  outcomes: VerifiedCardOutcome[]
): string {
  const total = outcomes.length;
  const firstTryOk = outcomes.filter((o) => !o.hadMistake).length;
  const masteredCount = outcomes.filter((o) => o.nextState.level >= 3).length;
  const dueSoonCount = outcomes.filter((o) => o.nextState.level === 2).length;
  const forgotCount = outcomes.filter((o) => o.nextState.level <= 1).length;

  return `Kiểm chứng ${total} thẻ Flashcard: Đúng ngay lần đầu ${firstTryOk}/${total} thẻ (Nhớ kỹ: ${masteredCount}, Tạm nhớ: ${dueSoonCount}, Cần ôn lại: ${forgotCount}).`;
}
