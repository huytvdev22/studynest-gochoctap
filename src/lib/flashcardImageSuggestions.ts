import type { Lesson, LessonKeyword, SupportedTtsLang } from '@/types/domain';
import { inferDefaultTtsLang } from './studyAiAndSrs';

export interface FlashcardImageCandidate {
  id: string;
  url: string;
  source: 'reused' | 'arasaac' | 'wikipedia';
  sourceLabel: string; // 'Đã dùng bài khác' | 'Tranh vẽ' | 'Ảnh thật'
  caption: string;
}

const ENGLISH_SINGLE_WORD_REGEX = /^[A-Za-z]{2,24}$/;
const MAX_ENGLISH_SEARCH_QUERY_LENGTH = 48;

// Các từ chức năng / đại từ / chào hỏi trừu tượng không phù hợp minh họa bằng ảnh đơn lẻ
const ENGLISH_IMAGE_STOP_WORDS = new Set<string>([
  'the',
  'and',
  'for',
  'are',
  'but',
  'not',
  'you',
  'all',
  'can',
  'had',
  'her',
  'was',
  'one',
  'our',
  'out',
  'has',
  'his',
  'how',
  'its',
  'may',
  'who',
  'did',
  'get',
  'let',
  'too',
  'use',
  'yes',
  'she',
  'him',
  'they',
  'them',
  'this',
  'that',
  'these',
  'those',
  'with',
  'from',
  'have',
  'were',
  'been',
  'will',
  'would',
  'could',
  'should',
  'what',
  'when',
  'where',
  'which',
  'why',
  'because',
  'very',
  'just',
  'also',
  'then',
  'than',
  'here',
  'there',
  'some',
  'any',
  'many',
  'much',
  'more',
  'most',
  'other',
  'such',
  'into',
  'onto',
  'about',
  'your',
  'their',
  'mine',
  'yours',
  'hello',
  'hi',
  'bye',
  'goodbye',
  'please',
  'sorry',
  'thanks',
  'thank',
  'okay',
  'name',
  'is',
  'am',
  'be',
  'do',
  'does',
  'to',
  'of',
  'in',
  'on',
  'at',
  'by',
  'as',
  'or',
  'if',
  'so',
  'no',
  'my',
  'we',
  'he',
  'it',
  'us',
  'me',
]);

const SUGGESTION_CACHE = new Map<string, FlashcardImageCandidate[]>();
const IN_FLIGHT_SUGGESTIONS = new Map<string, Promise<FlashcardImageCandidate[]>>();

/**
 * Chuẩn hóa và kiểm tra URL ảnh minh họa Flashcard.
 * Chỉ chấp nhận giao thức http/https và giới hạn độ dài an toàn để lưu Firestore.
 */
export function normalizeFlashcardImageUrl(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 600) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return '';
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

/**
 * Kiểm tra xem thẻ có phải là thẻ tiếng Anh gồm đúng 1 từ đơn hợp lệ để gợi ý ảnh hay không.
 */
export function isSingleEnglishWordEligibleForImage(
  keyword: Pick<LessonKeyword, 'term' | 'cardType' | 'ttsLang'>,
  fallbackTtsLang?: SupportedTtsLang
): boolean {
  const effectiveLang =
    keyword.ttsLang !== undefined ? keyword.ttsLang : fallbackTtsLang || '';
  if (!effectiveLang.toLowerCase().startsWith('en')) {
    return false;
  }

  if (keyword.cardType === 'sentence' || keyword.cardType === 'concept') {
    return false;
  }

  const trimmed = (keyword.term || '').trim();
  if (!ENGLISH_SINGLE_WORD_REGEX.test(trimmed)) {
    return false;
  }

  return !ENGLISH_IMAGE_STOP_WORDS.has(trimmed.toLowerCase());
}

/**
 * Làm sạch chuỗi tiếng Anh dùng để tìm gợi ý ảnh (hỗ trợ cả cụm nhiều từ, gạch nối và bỏ dấu câu).
 */
export function sanitizeEnglishImageSearchQuery(rawText?: string | null): string {
  if (!rawText || typeof rawText !== 'string') return '';
  let cleaned = rawText
    .replace(/[^A-Za-z\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/^-+|-+$/g, '');

  if (cleaned.length > MAX_ENGLISH_SEARCH_QUERY_LENGTH) {
    const truncated = cleaned.slice(0, MAX_ENGLISH_SEARCH_QUERY_LENGTH);
    const lastSpace = truncated.lastIndexOf(' ');
    cleaned = (lastSpace > 10 ? truncated.slice(0, lastSpace) : truncated).trim();
  }

  return cleaned.length >= 2 ? cleaned : '';
}

/**
 * Trích xuất tối đa `maxKeywords` từ khóa chính từ một cụm từ / mẫu câu tiếng Anh
 * để tìm ảnh fallback khi cả cụm dài không có kết quả trực tiếp.
 */
export function extractFallbackKeywordsFromPhrase(
  rawText?: string | null,
  maxKeywords = 2
): string[] {
  const cleaned = sanitizeEnglishImageSearchQuery(rawText);
  if (!cleaned || maxKeywords <= 0) return [];

  const tokens = cleaned
    .split(/\s+/)
    .map((t) => t.replace(/^-+|-+$/g, ''))
    .filter(
      (t) =>
        /^[a-z]{2,24}$/.test(t) && !ENGLISH_IMAGE_STOP_WORDS.has(t)
    );

  const unique = Array.from(new Set(tokens));
  if (unique.length <= maxKeywords) return unique;

  // Ưu tiên từ nằm gần cuối câu (thường là danh từ/tân ngữ chính) và từ dài hơn
  return unique
    .map((word, idx) => ({
      word,
      score: idx * 2 + Math.min(word.length, 10) * 0.25,
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, maxKeywords)
    .map((item) => item.word);
}

/**
 * Chuẩn hóa danh sách ứng viên tranh vẽ sư phạm từ ARASAAC Pictograms API.
 */
export function parseArasaacPictogramsResponse(
  raw: unknown,
  queryWord: string,
  maxItems = 5
): FlashcardImageCandidate[] {
  if (!Array.isArray(raw) || maxItems <= 0) return [];

  const cleanItems = raw
    .filter((item): item is Record<string, unknown> => {
      if (!item || typeof item !== 'object') return false;
      const obj = item as Record<string, unknown>;
      const id = obj._id;
      if (typeof id !== 'number' || !Number.isInteger(id) || id <= 0) {
        return false;
      }
      if (obj.sex === true || obj.violence === true) {
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      const aSchematic = a.schematic === true ? 1 : 0;
      const bSchematic = b.schematic === true ? 1 : 0;
      if (aSchematic !== bSchematic) return aSchematic - bSchematic;

      const aColor = a.aacColor === false ? 1 : 0;
      const bColor = b.aacColor === false ? 1 : 0;
      return aColor - bColor;
    });

  const seenIds = new Set<number>();
  const results: FlashcardImageCandidate[] = [];

  for (const item of cleanItems) {
    const id = item._id as number;
    if (seenIds.has(id)) continue;
    seenIds.add(id);

    const url = normalizeFlashcardImageUrl(
      `https://static.arasaac.org/pictograms/${id}/${id}_300.png`
    );
    if (!url) continue;

    let caption = queryWord.trim();
    if (Array.isArray(item.keywords) && item.keywords.length > 0) {
      const firstKw = item.keywords.find(
        (kw): kw is { keyword: string } =>
          Boolean(kw) &&
          typeof kw === 'object' &&
          typeof (kw as { keyword?: unknown }).keyword === 'string' &&
          (kw as { keyword: string }).keyword.trim().length > 0
      );
      if (firstKw) {
        caption = firstKw.keyword.trim();
      }
    }

    results.push({
      id: `arasaac_${id}`,
      url,
      source: 'arasaac',
      sourceLabel: 'Tranh vẽ',
      caption,
    });

    if (results.length >= maxItems) break;
  }

  return results;
}

/**
 * Chuẩn hóa ứng viên ảnh chụp thực tế từ Wikipedia REST Summary API.
 */
export function parseWikipediaSummaryResponse(
  raw: unknown,
  queryWord: string
): FlashcardImageCandidate | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (obj.type !== 'standard') return null;

  const thumbnail = obj.thumbnail;
  if (!thumbnail || typeof thumbnail !== 'object') return null;
  const rawSource = (thumbnail as { source?: unknown }).source;
  if (typeof rawSource !== 'string') return null;

  const normalizedUrl = normalizeFlashcardImageUrl(rawSource);
  if (!normalizedUrl) return null;

  // Bỏ qua ảnh SVG dạng biểu tượng/sơ đồ của Wikipedia, ưu tiên ảnh chụp raster
  try {
    const pathname = new URL(normalizedUrl).pathname.toLowerCase();
    if (pathname.endsWith('.svg')) {
      return null;
    }
  } catch {
    return null;
  }

  const description =
    typeof obj.description === 'string' && obj.description.trim()
      ? obj.description.trim()
      : '';
  const title =
    typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim() : '';

  return {
    id: `wiki_${queryWord.trim().toLowerCase().replace(/\s+/g, '_')}`,
    url: normalizedUrl,
    source: 'wikipedia',
    sourceLabel: 'Ảnh thật',
    caption: description || title || queryWord.trim(),
  };
}

async function fetchJsonWithTimeout(
  url: string,
  timeoutMs = 8000
): Promise<unknown | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchDirectCandidatesForQuery(
  normalizedQuery: string
): Promise<FlashcardImageCandidate[]> {
  const encodedWord = encodeURIComponent(normalizedQuery);
  const wikiSlug = encodeURIComponent(normalizedQuery.replace(/\s+/g, '_'));

  const [arasaacResult, wikiResult] = await Promise.allSettled([
    fetchJsonWithTimeout(
      `https://api.arasaac.org/v1/pictograms/en/bestsearch/${encodedWord}`
    ),
    fetchJsonWithTimeout(
      `https://en.wikipedia.org/api/rest_v1/page/summary/${wikiSlug}`
    ),
  ]);

  const arasaacCandidates =
    arasaacResult.status === 'fulfilled'
      ? parseArasaacPictogramsResponse(arasaacResult.value, normalizedQuery, 5)
      : [];

  const wikiCandidate =
    wikiResult.status === 'fulfilled'
      ? parseWikipediaSummaryResponse(wikiResult.value, normalizedQuery)
      : null;

  const merged: FlashcardImageCandidate[] = [];
  const seenUrls = new Set<string>();

  for (const item of arasaacCandidates) {
    if (!seenUrls.has(item.url)) {
      seenUrls.add(item.url);
      merged.push(item);
    }
  }

  if (wikiCandidate && !seenUrls.has(wikiCandidate.url)) {
    seenUrls.add(wikiCandidate.url);
    merged.push(wikiCandidate);
  }

  return merged;
}

/**
 * Gọi song song ARASAAC + Wikipedia để lấy tối đa 5 tranh vẽ + 1 ảnh thật cho 1 từ/cụm tìm kiếm tiếng Anh.
 * Nếu cụm nhiều từ không có kết quả trực tiếp, tự động tách 1-2 từ khóa chính để gợi ý.
 */
export async function fetchEnglishWordImageSuggestions(
  rawWord: string
): Promise<FlashcardImageCandidate[]> {
  const normalizedQuery = sanitizeEnglishImageSearchQuery(rawWord);
  if (!normalizedQuery) {
    return [];
  }

  const cached = SUGGESTION_CACHE.get(normalizedQuery);
  if (cached) {
    return cached;
  }

  const existingPromise = IN_FLIGHT_SUGGESTIONS.get(normalizedQuery);
  if (existingPromise) {
    return existingPromise;
  }

  const task = (async () => {
    let merged = await fetchDirectCandidatesForQuery(normalizedQuery);

    if (merged.length === 0 && normalizedQuery.includes(' ')) {
      const fallbackKeywords = extractFallbackKeywordsFromPhrase(
        normalizedQuery,
        2
      );
      if (fallbackKeywords.length > 0) {
        const keywordLists = await Promise.all(
          fallbackKeywords.map((kw) => fetchDirectCandidatesForQuery(kw))
        );
        const seenUrls = new Set<string>();
        const fallbackMerged: FlashcardImageCandidate[] = [];
        for (const list of keywordLists) {
          for (const item of list) {
            if (!seenUrls.has(item.url)) {
              seenUrls.add(item.url);
              fallbackMerged.push(item);
            }
            if (fallbackMerged.length >= 6) break;
          }
          if (fallbackMerged.length >= 6) break;
        }
        merged = fallbackMerged;
      }
    }

    SUGGESTION_CACHE.set(normalizedQuery, merged);
    return merged;
  })();

  IN_FLIGHT_SUGGESTIONS.set(normalizedQuery, task);
  try {
    return await task;
  } finally {
    IN_FLIGHT_SUGGESTIONS.delete(normalizedQuery);
  }
}

/**
 * Tải gợi ý ảnh hàng loạt cho danh sách từ với giới hạn đồng thời gọn nhẹ.
 */
export async function fetchImageSuggestionsForTerms(
  words: string[],
  concurrency = 4
): Promise<Record<string, FlashcardImageCandidate[]>> {
  const uniqueTerms = Array.from(
    new Set(
      words
        .map((w) => sanitizeEnglishImageSearchQuery(w))
        .filter((w) => w.length >= 2)
    )
  );

  const result: Record<string, FlashcardImageCandidate[]> = {};
  if (uniqueTerms.length === 0) return result;

  const batchSize = Math.max(1, Math.min(6, concurrency));
  for (let i = 0; i < uniqueTerms.length; i += batchSize) {
    const chunk = uniqueTerms.slice(i, i + batchSize);
    const chunkResults = await Promise.all(
      chunk.map(async (term) => ({
        term,
        candidates: await fetchEnglishWordImageSuggestions(term),
      }))
    );
    for (const entry of chunkResults) {
      result[entry.term] = entry.candidates;
    }
  }

  return result;
}

export type CurriculumImageReviewStatus = 'pending' | 'approved' | 'skipped';

export interface CurriculumImageReviewItem {
  itemId: string; // `${lessonId}::${keywordIndex}`
  lessonId: string;
  lessonTitle: string;
  unitTitle: string;
  subject: string;
  keywordIndex: number;
  keyword: LessonKeyword;
  ttsLang: SupportedTtsLang;
  isSingleWord: boolean;
  reviewStatus: CurriculumImageReviewStatus;
}

/**
 * Chuẩn hóa một thẻ Flashcard trước khi lưu lên Firestore,
 * tuyệt đối không giữ giá trị `undefined` trên các trường tùy chọn.
 */
export function cleanLessonKeywordForStorage(
  kw: LessonKeyword,
  fallbackTtsLang: SupportedTtsLang
): LessonKeyword {
  const cleanImageUrl = normalizeFlashcardImageUrl(kw.imageUrl);
  const resolvedTtsLang =
    kw.ttsLang !== undefined ? kw.ttsLang : fallbackTtsLang;

  const cleaned: LessonKeyword = {
    term: (kw.term || '').trim(),
    pronunciation: (kw.pronunciation || '').trim(),
    meaning: (kw.meaning || '').trim(),
    example: (kw.example || '').trim(),
    cardType: kw.cardType || 'vocab',
    ttsLang: resolvedTtsLang,
  };

  if (cleanImageUrl) {
    cleaned.imageUrl = cleanImageUrl;
  } else if (kw.imageSkipped === true) {
    cleaned.imageSkipped = true;
  }

  return cleaned;
}

/**
 * Tổng hợp bản đồ URL ảnh đã được duyệt theo từng từ khóa tiếng Anh (viết thường)
 * trong toàn lớp để gợi ý tái sử dụng cho các bài học khác bị trùng từ.
 */
export function buildApprovedImageMapByTerm(
  lessons: Lesson[]
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const les of lessons) {
    for (const kw of les.keywords || []) {
      const termKey = (kw.term || '').trim().toLowerCase();
      if (!termKey || map[termKey]) continue;
      const safeUrl = normalizeFlashcardImageUrl(kw.imageUrl);
      if (safeUrl) {
        map[termKey] = safeUrl;
      }
    }
  }
  return map;
}

/**
 * Xây dựng danh sách phẳng toàn bộ thẻ tiếng Anh trong một giáo trình
 * để phục vụ Trạm duyệt ảnh nhanh xuyên suốt các Unit.
 */
export function buildCurriculumImageReviewItems(
  lessons: Lesson[],
  subject: string
): CurriculumImageReviewItem[] {
  const normalizedTarget = subject.trim();
  const items: CurriculumImageReviewItem[] = [];

  for (const les of lessons) {
    const lesSubject = (les.subject || '').trim() || 'Giáo trình chung';
    if (lesSubject !== normalizedTarget) continue;

    const lessonDefaultLang = inferDefaultTtsLang(lesSubject, les.ttsLang);
    const unitTitle = (les.unitTitle || '').trim() || 'Chưa phân Unit';

    (les.keywords || []).forEach((kw, keywordIndex) => {
      if (!kw.term || !kw.term.trim()) return;
      const cardLang =
        kw.ttsLang !== undefined ? kw.ttsLang : lessonDefaultLang;
      if (!cardLang.toLowerCase().startsWith('en')) return;

      const safeUrl = normalizeFlashcardImageUrl(kw.imageUrl);
      const reviewStatus: CurriculumImageReviewStatus = safeUrl
        ? 'approved'
        : kw.imageSkipped === true
        ? 'skipped'
        : 'pending';

      items.push({
        itemId: `${les.id}::${keywordIndex}`,
        lessonId: les.id,
        lessonTitle: les.title,
        unitTitle,
        subject: lesSubject,
        keywordIndex,
        keyword: kw,
        ttsLang: cardLang,
        isSingleWord: isSingleEnglishWordEligibleForImage(kw, cardLang),
        reviewStatus,
      });
    });
  }

  return items.sort((a, b) => {
    const unitCmp = a.unitTitle.localeCompare(b.unitTitle, 'vi');
    if (unitCmp !== 0) return unitCmp;
    const lessonCmp = a.lessonTitle.localeCompare(b.lessonTitle, 'vi');
    if (lessonCmp !== 0) return lessonCmp;
    return a.keywordIndex - b.keywordIndex;
  });
}

/**
 * Đếm số thẻ tiếng Anh 1 từ đơn đang chờ duyệt ảnh trong một giáo trình.
 */
export function countPendingCurriculumImages(
  lessons: Lesson[],
  subject: string
): number {
  return buildCurriculumImageReviewItems(lessons, subject).filter(
    (item) => item.isSingleWord && item.reviewStatus === 'pending'
  ).length;
}
