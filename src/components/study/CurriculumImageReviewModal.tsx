import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CopyCheck,
  Image as ImageIcon,
  Layers,
  Loader2,
  RotateCw,
  Save,
  Volume2,
  X,
} from 'lucide-react';
import type { Lesson, LessonKeyword } from '@/types/domain';
import { ModalDialog } from '@/components/ui/ModalPortal';
import { FlashcardImagePicker } from '@/components/study/FlashcardImagePicker';
import {
  buildApprovedImageMapByTerm,
  buildCurriculumImageReviewItems,
  cleanLessonKeywordForStorage,
  fetchEnglishWordImageSuggestions,
  normalizeFlashcardImageUrl,
  type CurriculumImageReviewItem,
  type CurriculumImageReviewStatus,
  type FlashcardImageCandidate,
} from '@/lib/flashcardImageSuggestions';
import { inferDefaultTtsLang, speakTextWithTts } from '@/lib/studyAiAndSrs';
import { updateLessonsKeywordsBatch } from '@/services/studyNestService';

const PAGE_SIZE = 10;

type StatusFilter = 'ALL' | CurriculumImageReviewStatus;
type ScopeFilter = 'single' | 'ALL';

interface DraftImageDecision {
  imageUrl: string;
  imageSkipped: boolean;
}

interface CurriculumImageReviewModalProps {
  classId: string;
  subject: string;
  lessons: Lesson[];
  onClose: () => void;
  onSavedLessons: (updatedByLessonId: Record<string, LessonKeyword[]>) => void;
}

export function CurriculumImageReviewModal({
  classId,
  subject,
  lessons,
  onClose,
  onSavedLessons,
}: CurriculumImageReviewModalProps) {
  const [unitFilter, setUnitFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('pending');
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>('single');
  const [page, setPage] = useState<number>(0);

  const [drafts, setDrafts] = useState<Record<string, DraftImageDecision>>({});
  const [suggestionsByTerm, setSuggestionsByTerm] = useState<
    Record<string, FlashcardImageCandidate[]>
  >({});
  const [loadingTerms, setLoadingTerms] = useState<Record<string, boolean>>({});
  const [fetchedTerms, setFetchedTerms] = useState<Record<string, boolean>>({});

  const [saving, setSaving] = useState<boolean>(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  const mountedRef = useRef<boolean>(true);
  const requestedTermsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const allItems = useMemo(
    () => buildCurriculumImageReviewItems(lessons, subject),
    [lessons, subject]
  );

  const unitOptions = useMemo(() => {
    const set = new Set<string>();
    for (const item of allItems) {
      set.add(item.unitTitle);
    }
    return Array.from(set);
  }, [allItems]);

  const getEffectiveDecision = useCallback(
    (item: CurriculumImageReviewItem): {
      imageUrl: string;
      imageSkipped: boolean;
      status: CurriculumImageReviewStatus;
    } => {
      const draft = drafts[item.itemId];
      if (draft) {
        const cleanUrl = normalizeFlashcardImageUrl(draft.imageUrl);
        return {
          imageUrl: cleanUrl,
          imageSkipped: !cleanUrl && draft.imageSkipped,
          status: cleanUrl
            ? 'approved'
            : draft.imageSkipped
            ? 'skipped'
            : 'pending',
        };
      }
      const savedUrl = normalizeFlashcardImageUrl(item.keyword.imageUrl);
      const savedSkipped = !savedUrl && item.keyword.imageSkipped === true;
      return {
        imageUrl: savedUrl,
        imageSkipped: savedSkipped,
        status: savedUrl ? 'approved' : savedSkipped ? 'skipped' : 'pending',
      };
    },
    [drafts]
  );

  // Bản đồ ảnh đã duyệt theo từ khóa (gồm cả ảnh đã lưu trong lớp + ảnh vừa chọn trong drafts)
  const effectiveApprovedMap = useMemo(() => {
    const base = buildApprovedImageMapByTerm(lessons);
    for (const item of allItems) {
      const draft = drafts[item.itemId];
      if (!draft) continue;
      const cleanUrl = normalizeFlashcardImageUrl(draft.imageUrl);
      const termKey = item.keyword.term.trim().toLowerCase();
      if (cleanUrl && termKey) {
        base[termKey] = cleanUrl;
      }
    }
    return base;
  }, [lessons, allItems, drafts]);

  const counts = useMemo(() => {
    let pendingSingle = 0;
    let pendingAll = 0;
    let approved = 0;
    let skipped = 0;

    for (const item of allItems) {
      const eff = getEffectiveDecision(item);
      if (eff.status === 'approved') approved++;
      else if (eff.status === 'skipped') skipped++;
      else {
        pendingAll++;
        if (item.isSingleWord) pendingSingle++;
      }
    }

    return {
      pendingSingle,
      pendingAll,
      approved,
      skipped,
      total: allItems.length,
    };
  }, [allItems, getEffectiveDecision]);

  const filteredItems = useMemo(() => {
    return allItems.filter((item) => {
      if (unitFilter !== 'ALL' && item.unitTitle !== unitFilter) return false;
      if (scopeFilter === 'single' && !item.isSingleWord) return false;
      if (statusFilter !== 'ALL') {
        const eff = getEffectiveDecision(item);
        if (eff.status !== statusFilter) return false;
      }
      return true;
    });
  }, [allItems, unitFilter, scopeFilter, statusFilter, getEffectiveDecision]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);

  useEffect(() => {
    if (page !== safePage) {
      setPage(safePage);
    }
  }, [page, safePage]);

  const pageItems = useMemo(() => {
    const start = safePage * PAGE_SIZE;
    return filteredItems.slice(start, start + PAGE_SIZE);
  }, [filteredItems, safePage]);

  // Tự động nạp gợi ý ảnh cuốn chiếu cho 10 thẻ ở đợt hiện tại (từng từ xong là hiển thị ngay)
  useEffect(() => {
    const termsToFetch = Array.from(
      new Set(
        pageItems
          .map((item) => item.keyword.term.trim().toLowerCase())
          .filter((key) => Boolean(key) && !requestedTermsRef.current.has(key))
      )
    );

    if (termsToFetch.length === 0) return;

    for (const t of termsToFetch) {
      requestedTermsRef.current.add(t);
    }

    setLoadingTerms((prev) => {
      const next = { ...prev };
      for (const t of termsToFetch) next[t] = true;
      return next;
    });

    const runBatch = async () => {
      const concurrency = 4;
      for (let i = 0; i < termsToFetch.length; i += concurrency) {
        const chunk = termsToFetch.slice(i, i + concurrency);
        await Promise.all(
          chunk.map(async (termKey) => {
            try {
              const candidates = await fetchEnglishWordImageSuggestions(termKey);
              if (!mountedRef.current) return;
              setSuggestionsByTerm((prev) => ({
                ...prev,
                [termKey]: candidates,
              }));
              setFetchedTerms((prev) => ({ ...prev, [termKey]: true }));
            } finally {
              if (mountedRef.current) {
                setLoadingTerms((prev) => ({ ...prev, [termKey]: false }));
              }
            }
          })
        );
      }
    };

    void runBatch();
  }, [pageItems]);

  const handleRequestSingleSuggestions = async (
    cardTerm: string,
    customQuery?: string
  ) => {
    const termKey = cardTerm.trim().toLowerCase();
    const searchWord = (customQuery || cardTerm).trim().toLowerCase();
    if (!termKey || !searchWord) return;

    requestedTermsRef.current.add(termKey);
    setLoadingTerms((prev) => ({ ...prev, [termKey]: true }));
    try {
      const candidates = await fetchEnglishWordImageSuggestions(searchWord);
      if (!mountedRef.current) return;
      setSuggestionsByTerm((prev) => {
        const existing = customQuery ? prev[termKey] || [] : [];
        const seen = new Set<string>();
        const merged: FlashcardImageCandidate[] = [];
        for (const c of [...candidates, ...existing]) {
          if (!seen.has(c.url)) {
            seen.add(c.url);
            merged.push(c);
          }
        }
        return { ...prev, [termKey]: merged };
      });
      setFetchedTerms((prev) => ({ ...prev, [termKey]: true }));
    } finally {
      if (mountedRef.current) {
        setLoadingTerms((prev) => ({ ...prev, [termKey]: false }));
      }
    }
  };

  const setCardDraft = (
    item: CurriculumImageReviewItem,
    decision: DraftImageDecision
  ) => {
    setSaveError(null);
    setSaveNotice(null);
    setDrafts((prev) => ({
      ...prev,
      [item.itemId]: decision,
    }));
  };

  // Số thẻ trên trang hiện tại có thể áp dụng ngay ảnh trùng từ các bài khác
  const reusableItemsOnPage = useMemo(() => {
    return pageItems.filter((item) => {
      const eff = getEffectiveDecision(item);
      if (eff.imageUrl) return false;
      const termKey = item.keyword.term.trim().toLowerCase();
      return Boolean(effectiveApprovedMap[termKey]);
    });
  }, [pageItems, getEffectiveDecision, effectiveApprovedMap]);

  const handleApplyReusableOnPage = () => {
    if (reusableItemsOnPage.length === 0) return;
    setDrafts((prev) => {
      const next = { ...prev };
      for (const item of reusableItemsOnPage) {
        const termKey = item.keyword.term.trim().toLowerCase();
        const reusedUrl = effectiveApprovedMap[termKey];
        if (reusedUrl) {
          next[item.itemId] = { imageUrl: reusedUrl, imageSkipped: false };
        }
      }
      return next;
    });
  };

  const dirtyCount = Object.keys(drafts).length;

  const commitDraftsMap = async (
    nextDrafts: Record<string, DraftImageDecision>
  ) => {
    const keys = Object.keys(nextDrafts);
    if (keys.length === 0) return;

    setSaving(true);
    setSaveError(null);
    setSaveNotice(null);

    try {
      const lessonById = new Map<string, Lesson>();
      for (const l of lessons) {
        lessonById.set(l.id, l);
      }

      const itemById = new Map<string, CurriculumImageReviewItem>();
      for (const item of allItems) {
        itemById.set(item.itemId, item);
      }

      const groupedByLesson = new Map<
        string,
        Array<{ keywordIndex: number; decision: DraftImageDecision }>
      >();

      for (const [itemId, decision] of Object.entries(nextDrafts)) {
        const item = itemById.get(itemId);
        if (!item) continue;
        const list = groupedByLesson.get(item.lessonId);
        if (list) {
          list.push({ keywordIndex: item.keywordIndex, decision });
        } else {
          groupedByLesson.set(item.lessonId, [
            { keywordIndex: item.keywordIndex, decision },
          ]);
        }
      }

      const updates: Array<{ lessonId: string; keywords: LessonKeyword[] }> = [];
      const updatedMap: Record<string, LessonKeyword[]> = {};

      for (const [lessonId, changes] of groupedByLesson.entries()) {
        const lesson = lessonById.get(lessonId);
        if (!lesson) continue;

        const fallbackLang = inferDefaultTtsLang(
          lesson.subject,
          lesson.ttsLang
        );
        const clonedKeywords = [...(lesson.keywords || [])];

        for (const ch of changes) {
          const currentKw = clonedKeywords[ch.keywordIndex];
          if (!currentKw) continue;
          const cleanUrl = normalizeFlashcardImageUrl(ch.decision.imageUrl);
          clonedKeywords[ch.keywordIndex] = cleanLessonKeywordForStorage(
            {
              ...currentKw,
              imageUrl: cleanUrl,
              imageSkipped: !cleanUrl && ch.decision.imageSkipped,
            },
            fallbackLang
          );
        }

        const sanitizedAll = clonedKeywords.map((kw) =>
          cleanLessonKeywordForStorage(kw, fallbackLang)
        );
        updates.push({ lessonId, keywords: sanitizedAll });
        updatedMap[lessonId] = sanitizedAll;
      }

      if (updates.length === 0) return;

      await updateLessonsKeywordsBatch(classId, updates);
      onSavedLessons(updatedMap);
      setDrafts({});
      setSaveNotice(
        `Đã lưu cập nhật ảnh cho ${updates.length} bài học (${keys.length} thẻ)!`
      );
    } catch (err: unknown) {
      setSaveError(
        err instanceof Error
          ? err.message
          : 'Không thể lưu cập nhật ảnh. Vui lòng thử lại.'
      );
    } finally {
      setSaving(false);
    }
  };

  const pendingOnCurrentPageCount = useMemo(
    () =>
      pageItems.filter((item) => getEffectiveDecision(item).status === 'pending')
        .length,
    [pageItems, getEffectiveDecision]
  );

  const handleSkipUnchosenOnPageAndSave = async () => {
    const mergedDrafts: Record<string, DraftImageDecision> = { ...drafts };
    for (const item of pageItems) {
      const eff = getEffectiveDecision(item);
      if (eff.status === 'pending') {
        mergedDrafts[item.itemId] = { imageUrl: '', imageSkipped: true };
      }
    }
    setDrafts(mergedDrafts);
    await commitDraftsMap(mergedDrafts);
  };

  return (
    <ModalDialog
      open={true}
      onClose={() => {
        if (!saving) onClose();
      }}
      closedBy={saving ? 'none' : 'closerequest'}
      ariaLabel={`Duyệt ảnh nhanh: ${subject}`}
      className="max-w-5xl"
    >
      <div className="flex max-h-[90vh] w-full flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 bg-slate-50/80 px-5 py-4 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-brand-100 text-brand-700 dark:bg-brand-950 dark:text-brand-300">
                <ImageIcon className="h-4 w-4" />
              </span>
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white truncate">
                Trạm Duyệt ảnh nhanh — {subject}
              </h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Duyệt xuyên suốt tất cả Unit theo từng đợt {PAGE_SIZE} thẻ và lưu hàng loạt 1 chạm.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 font-bold text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                Chưa duyệt (1 từ): {counts.pendingSingle}
              </span>
              <span className="rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 font-bold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                Đã có ảnh: {counts.approved}
              </span>
              <span className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                Đã bỏ qua: {counts.skipped}
              </span>
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              aria-label="Đóng trạm duyệt ảnh"
              className="rounded-xl border border-slate-200 bg-white p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Thanh lọc & công cụ đợt hiện tại */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200 px-5 py-3 text-xs dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Lọc theo Unit"
              value={unitFilter}
              onChange={(e) => {
                setUnitFilter(e.target.value);
                setPage(0);
              }}
              className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              <option value="ALL">Tất cả Unit ({unitOptions.length})</option>
              {unitOptions.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>

            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800">
              {(
                [
                  { id: 'pending', label: 'Chưa duyệt' },
                  { id: 'approved', label: 'Đã có ảnh' },
                  { id: 'skipped', label: 'Đã bỏ qua' },
                  { id: 'ALL', label: 'Tất cả' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setStatusFilter(tab.id);
                    setPage(0);
                  }}
                  className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                    statusFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => {
                  setScopeFilter('single');
                  setPage(0);
                }}
                className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                  scopeFilter === 'single'
                    ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                }`}
              >
                Chỉ thẻ 1 từ
              </button>
              <button
                type="button"
                onClick={() => {
                  setScopeFilter('ALL');
                  setPage(0);
                }}
                className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                  scopeFilter === 'ALL'
                    ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                }`}
              >
                Tất cả thẻ
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {reusableItemsOnPage.length > 0 && (
              <button
                type="button"
                onClick={handleApplyReusableOnPage}
                className="inline-flex items-center gap-1.5 rounded-xl border border-sky-300 bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-800 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300"
              >
                <CopyCheck className="h-3.5 w-3.5" />
                Áp dụng ảnh từ trùng ({reusableItemsOnPage.length})
              </button>
            )}
            <span className="font-semibold text-slate-500 dark:text-slate-400">
              Khớp: {filteredItems.length} thẻ
            </span>
          </div>
        </div>

        {/* Thông báo lỗi / thành công */}
        {(saveError || saveNotice) && (
          <div className="px-5 pt-3">
            {saveError && (
              <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{saveError}</span>
              </div>
            )}
            {saveNotice && (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{saveNotice}</span>
              </div>
            )}
          </div>
        )}

        {/* Nội dung danh sách thẻ của đợt hiện tại */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {filteredItems.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-8 text-center space-y-3 dark:border-slate-700 dark:bg-slate-800/30">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  {statusFilter === 'pending'
                    ? 'Tuyệt vời! Toàn bộ thẻ trong phạm vi này đã được duyệt ảnh.'
                    : 'Không có thẻ nào khớp bộ lọc hiện tại.'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {statusFilter === 'pending'
                    ? 'Bạn có thể chuyển sang tab "Đã có ảnh" hoặc "Tất cả thẻ" (kể cả cụm từ nhiều từ) để tinh chỉnh thêm.'
                    : 'Hãy thử đổi Unit, trạng thái hoặc loại thẻ ở thanh lọc phía trên.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {statusFilter === 'pending' && scopeFilter === 'single' && (
                  <button
                    type="button"
                    onClick={() => {
                      setScopeFilter('ALL');
                      setPage(0);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-brand-300 bg-brand-50 px-3.5 py-2 text-xs font-bold text-brand-800 hover:bg-brand-100 dark:border-brand-800 dark:bg-brand-950/40 dark:text-brand-300"
                  >
                    <Layers className="h-3.5 w-3.5" />
                    Xem cả cụm từ &amp; mẫu câu
                  </button>
                )}
                {counts.approved > 0 && statusFilter !== 'approved' && (
                  <button
                    type="button"
                    onClick={() => {
                      setStatusFilter('approved');
                      setPage(0);
                    }}
                    className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    Xem thẻ đã có ảnh ({counts.approved})
                  </button>
                )}
              </div>
            </div>
          ) : (
            pageItems.map((item) => {
              const eff = getEffectiveDecision(item);
              const termKey = item.keyword.term.trim().toLowerCase();
              const rawSuggestions = suggestionsByTerm[termKey] || [];
              const reusedUrl = effectiveApprovedMap[termKey];

              // Đưa ảnh tái sử dụng (nếu có và chưa nằm trong danh sách) lên đầu khay
              const mergedSuggestions: FlashcardImageCandidate[] = (() => {
                if (!reusedUrl) return rawSuggestions;
                const reusedCandidate: FlashcardImageCandidate = {
                  id: `reused_${termKey}`,
                  url: reusedUrl,
                  source: 'reused',
                  sourceLabel: 'Đã dùng bài khác',
                  caption: 'Ảnh đã duyệt ở bài khác',
                };
                return [
                  reusedCandidate,
                  ...rawSuggestions.filter((s) => s.url !== reusedUrl),
                ];
              })();

              return (
                <div
                  key={item.itemId}
                  className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs dark:border-slate-700 dark:bg-slate-900/70"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        {item.unitTitle}
                      </span>
                      <span className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[200px]">
                        {item.lessonTitle}
                      </span>
                      <span className="text-slate-300 dark:text-slate-600">
                        •
                      </span>
                      <span
                        lang={item.ttsLang}
                        className="text-sm font-extrabold text-brand-700 dark:text-brand-400"
                      >
                        {item.keyword.term}
                      </span>
                      {item.keyword.pronunciation && (
                        <span className="text-xs font-mono text-slate-500">
                          {item.keyword.pronunciation}
                        </span>
                      )}
                      <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        — {item.keyword.meaning}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          speakTextWithTts(item.keyword.term, item.ttsLang, false)
                        }
                        title="Nghe phát âm"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <Volume2 className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
                        Nghe
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void handleRequestSingleSuggestions(item.keyword.term)
                        }
                        title="Tải lại gợi ý"
                        className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                      >
                        <RotateCw className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <FlashcardImagePicker
                    term={item.keyword.term}
                    eligible={item.isSingleWord}
                    isEnglishDeck={true}
                    selectedImageUrl={eff.imageUrl}
                    isSkipped={eff.imageSkipped}
                    suggestions={mergedSuggestions}
                    loading={Boolean(loadingTerms[termKey])}
                    hasFetched={Boolean(fetchedTerms[termKey])}
                    onSelectImage={(url) =>
                      setCardDraft(item, {
                        imageUrl: url,
                        imageSkipped: url === '',
                      })
                    }
                    onMarkSkipped={() =>
                      setCardDraft(item, {
                        imageUrl: '',
                        imageSkipped: true,
                      })
                    }
                    onRequestSuggestions={(customQuery) =>
                      handleRequestSingleSuggestions(
                        item.keyword.term,
                        customQuery
                      )
                    }
                  />
                </div>
              );
            })
          )}
        </div>

        {/* Footer cố định: phân trang + lưu hàng loạt */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/90 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-950/70">
          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              disabled={safePage <= 0 || saving}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Đợt trước
            </button>
            <span className="font-bold text-slate-700 dark:text-slate-300">
              Đợt {safePage + 1} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages - 1 || saving}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              Đợt sau
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {statusFilter === 'pending' && pendingOnCurrentPageCount > 0 && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSkipUnchosenOnPageAndSave()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Bỏ qua {pendingOnCurrentPageCount} thẻ chưa chọn &amp; Lưu đợt này
              </button>
            )}

            <button
              type="button"
              disabled={dirtyCount === 0 || saving}
              onClick={() => void commitDraftsMap(drafts)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-extrabold text-white shadow-xs hover:bg-brand-700 disabled:opacity-50"
            >
              {saving ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Đang lưu...
                </>
              ) : (
                <>
                  <Save className="h-3.5 w-3.5" />
                  Lưu thay đổi ({dirtyCount})
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </ModalDialog>
  );
}
