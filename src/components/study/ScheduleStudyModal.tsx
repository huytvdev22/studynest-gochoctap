import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  CalendarPlus,
  Check,
  ClipboardCheck,
  Layers,
  Search,
  Star,
  Volume2,
  X,
} from 'lucide-react';
import type {
  ClassMember,
  Lesson,
  LessonKeyword,
  SrsCardProgress,
  SupportedTtsLang,
} from '@/types/domain';
import { ModalDialog } from '@/components/ui/ModalPortal';
import { SrsStatusBadge } from '@/components/study/InteractiveStudyModals';
import {
  addDaysToDateString,
  formatShortDayMonth,
  formatVietnameseDate,
  getDayOfWeekFromDateString,
} from '@/lib/date';
import {
  inferDefaultTtsLang,
  speakTextWithTts,
  type SrsBucket,
} from '@/lib/studyAiAndSrs';
import { buildCustomFlashcardCandidates } from '@/lib/studyCalendar';
import { validateAssignmentInput } from '@/lib/validation';

export type ScheduleModalTab = 'lesson' | 'custom_flashcards' | 'standard';

export interface ScheduleStudySubmitPayload {
  lessonId: string | null;
  title: string;
  description: string;
  dueDate: string;
  assignedStudentUids: string[];
  starsReward: number;
  taskType: 'standard' | 'flashcard';
  subject: string;
  unitTitle: string;
  ttsLang: SupportedTtsLang;
  flashcards: LessonKeyword[];
}

interface ScheduleStudyModalProps {
  open: boolean;
  initialDate: string;
  initialTab?: ScheduleModalTab;
  initialSelectedCardKeys?: string[];
  todayStr: string;
  lessons: Lesson[];
  students: ClassMember[];
  srsStates: Record<string, SrsCardProgress>;
  defaultStudentUid?: string | null;
  onClose: () => void;
  onSubmit: (payload: ScheduleStudySubmitPayload) => Promise<void>;
}

export function ScheduleStudyModal({
  open,
  initialDate,
  initialTab = 'lesson',
  initialSelectedCardKeys = [],
  todayStr,
  lessons,
  students,
  srsStates,
  defaultStudentUid,
  onClose,
  onSubmit,
}: ScheduleStudyModalProps) {
  const [activeTab, setActiveTab] = useState<ScheduleModalTab>(initialTab);
  const [dueDate, setDueDate] = useState<string>(initialDate || todayStr);
  const [assignedUids, setAssignedUids] = useState<string[]>(
    defaultStudentUid ? [defaultStudentUid] : ['ALL']
  );
  const [starsReward, setStarsReward] = useState<number>(3);
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Tab 1: Chọn bài từ Thư viện
  const [selectedSubject, setSelectedSubject] = useState<string>('ALL');
  const [selectedUnit, setSelectedUnit] = useState<string>('ALL');
  const [selectedLessonId, setSelectedLessonId] = useState<string>('');
  const [lessonTitleOverride, setLessonTitleOverride] = useState<string>('');
  const [lessonDescOverride, setLessonDescOverride] = useState<string>('');

  // Tab 2: Tự nhặt thẻ Flashcard lẻ
  const [cardSubjectFilter, setCardSubjectFilter] = useState<string>('ALL');
  const [cardBucketFilter, setCardBucketFilter] = useState<
    'ALL' | 'due_target' | SrsBucket
  >(initialSelectedCardKeys.length > 0 ? 'ALL' : 'due_target');
  const [cardSearch, setCardSearch] = useState<string>('');
  const [selectedCardKeys, setSelectedCardKeys] = useState<string[]>(
    initialSelectedCardKeys
  );
  const [customDeckTitle, setCustomDeckTitle] = useState<string>(
    initialSelectedCardKeys.length > 0
      ? `Ôn tập ${initialSelectedCardKeys.length} thẻ từ vựng (${formatShortDayMonth(initialDate || todayStr)})`
      : ''
  );
  const [customDeckDesc, setCustomDeckDesc] = useState<string>('');

  // Tab 3: Nhiệm vụ / Bài tập tự do
  const [stdTitle, setStdTitle] = useState<string>('');
  const [stdDesc, setStdDesc] = useState<string>('');
  const [stdSubject, setStdSubject] = useState<string>('');

  const subjects = useMemo(() => {
    const set = new Set<string>();
    for (const l of lessons) {
      if (l.subject?.trim()) set.add(l.subject.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [lessons]);

  const unitsForSubject = useMemo(() => {
    const set = new Set<string>();
    for (const l of lessons) {
      if (selectedSubject !== 'ALL' && l.subject !== selectedSubject) continue;
      set.add(l.unitTitle?.trim() || 'Chung');
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [lessons, selectedSubject]);

  const filteredLessons = useMemo(() => {
    return lessons.filter((l) => {
      if (selectedSubject !== 'ALL' && l.subject !== selectedSubject) return false;
      const unit = l.unitTitle?.trim() || 'Chung';
      if (selectedUnit !== 'ALL' && unit !== selectedUnit) return false;
      return true;
    });
  }, [lessons, selectedSubject, selectedUnit]);

  const chosenLesson = useMemo(
    () => lessons.find((l) => l.id === selectedLessonId) || null,
    [lessons, selectedLessonId]
  );

  const allCardCandidates = useMemo(
    () =>
      buildCustomFlashcardCandidates({
        lessons,
        srsStates,
        todayStr,
        targetDateStr: dueDate || todayStr,
      }),
    [lessons, srsStates, todayStr, dueDate]
  );

  const filteredCardCandidates = useMemo(() => {
    const q = cardSearch.trim().toLowerCase();
    return allCardCandidates.filter((item) => {
      if (cardSubjectFilter !== 'ALL' && item.subject !== cardSubjectFilter) {
        return false;
      }
      if (cardBucketFilter === 'due_target' && !item.isDueOnTargetDate) {
        return false;
      }
      if (
        cardBucketFilter !== 'ALL' &&
        cardBucketFilter !== 'due_target' &&
        item.bucket !== cardBucketFilter
      ) {
        return false;
      }
      if (q) {
        const matchTerm = item.keyword.term.toLowerCase().includes(q);
        const matchMeaning = item.keyword.meaning.toLowerCase().includes(q);
        const matchLesson = item.lessonTitle.toLowerCase().includes(q);
        if (!matchTerm && !matchMeaning && !matchLesson) return false;
      }
      return true;
    });
  }, [allCardCandidates, cardSubjectFilter, cardBucketFilter, cardSearch]);

  const selectedCardsList = useMemo(() => {
    const keySet = new Set(selectedCardKeys);
    return allCardCandidates.filter((c) => keySet.has(c.key));
  }, [allCardCandidates, selectedCardKeys]);

  // Các nút chọn nhanh ngày
  const tomorrowStr = addDaysToDateString(todayStr, 1);
  const todayDow = getDayOfWeekFromDateString(todayStr);
  const daysToSat = todayDow === 6 ? 7 : (6 - todayDow + 7) % 7;
  const nextSatStr = addDaysToDateString(todayStr, daysToSat === 0 ? 7 : daysToSat);
  const nextSunStr = addDaysToDateString(nextSatStr, 1);

  const toggleStudentTarget = (uid: string) => {
    if (uid === 'ALL') {
      setAssignedUids(['ALL']);
      return;
    }
    setAssignedUids((prev) => {
      const withoutAll = prev.filter((x) => x !== 'ALL');
      if (withoutAll.includes(uid)) {
        const next = withoutAll.filter((x) => x !== uid);
        return next.length === 0 ? ['ALL'] : next;
      }
      return [...withoutAll, uid];
    });
  };

  const toggleCardKey = (key: string) => {
    setSelectedCardKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleSelectLesson = (lesson: Lesson) => {
    setSelectedLessonId(lesson.id);
    setLessonTitleOverride(`Học bài: ${lesson.title}`);
    setLessonDescOverride(
      lesson.goal ||
        `Học và luyện tập từ vựng bài "${lesson.title}" (${lesson.subject}).`
    );
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    let payload: ScheduleStudySubmitPayload;

    if (activeTab === 'lesson') {
      if (!chosenLesson) {
        setError('Vui lòng chọn một bài học trong Thư viện.');
        return;
      }
      const title = lessonTitleOverride.trim() || `Học bài: ${chosenLesson.title}`;
      const v = validateAssignmentInput({
        title,
        dueDate,
        starsReward,
        assignedStudentUids: assignedUids,
      });
      if (!v.valid) {
        setError(v.error || 'Dữ liệu lịch học không hợp lệ.');
        return;
      }
      const lang = inferDefaultTtsLang(chosenLesson.subject, chosenLesson.ttsLang);
      payload = {
        lessonId: chosenLesson.id,
        title,
        description:
          lessonDescOverride.trim() ||
          chosenLesson.goal ||
          `Ôn tập bài "${chosenLesson.title}" (${chosenLesson.subject}).`,
        dueDate,
        assignedStudentUids: assignedUids,
        starsReward,
        taskType: chosenLesson.keywords.length > 0 ? 'flashcard' : 'standard',
        subject: chosenLesson.subject,
        unitTitle: chosenLesson.unitTitle || '',
        ttsLang: lang,
        flashcards: chosenLesson.keywords.map((kw) => ({
          ...kw,
          sourceLessonId: chosenLesson.id,
          sourceSubject: chosenLesson.subject,
          sourceUnitTitle: chosenLesson.unitTitle || 'Chung',
        })),
      };
    } else if (activeTab === 'custom_flashcards') {
      if (selectedCardsList.length === 0) {
        setError('Vui lòng chọn ít nhất 1 thẻ Flashcard để lên lịch.');
        return;
      }
      const uniqueSubjects = Array.from(
        new Set(selectedCardsList.map((c) => c.subject))
      );
      const uniqueLessons = Array.from(
        new Set(selectedCardsList.map((c) => c.lessonId))
      );
      const subjectLabel =
        uniqueSubjects.length === 1 ? uniqueSubjects[0] : 'Tổng hợp nhiều môn';
      const defaultTitle = `Ôn Flashcard (${selectedCardsList.length} thẻ - ${formatShortDayMonth(dueDate)})`;
      const title = customDeckTitle.trim() || defaultTitle;
      const v = validateAssignmentInput({
        title,
        dueDate,
        starsReward,
        assignedStudentUids: assignedUids,
      });
      if (!v.valid) {
        setError(v.error || 'Dữ liệu bộ thẻ Flashcard không hợp lệ.');
        return;
      }
      const firstTts =
        selectedCardsList.find((c) => c.ttsLang)?.ttsLang ||
        inferDefaultTtsLang(subjectLabel);
      payload = {
        lessonId: uniqueLessons.length === 1 ? uniqueLessons[0] : null,
        title,
        description:
          customDeckDesc.trim() ||
          `Bộ ${selectedCardsList.length} thẻ từ vựng chọn lọc cho ngày ${formatVietnameseDate(dueDate, false)}.`,
        dueDate,
        assignedStudentUids: assignedUids,
        starsReward,
        taskType: 'flashcard',
        subject: subjectLabel,
        unitTitle:
          uniqueLessons.length === 1 ? selectedCardsList[0].unitTitle : 'Chọn lọc',
        ttsLang: firstTts,
        flashcards: selectedCardsList.map((c) => c.keyword),
      };
    } else {
      const title = stdTitle.trim();
      const v = validateAssignmentInput({
        title,
        dueDate,
        starsReward,
        assignedStudentUids: assignedUids,
      });
      if (!v.valid) {
        setError(v.error || 'Dữ liệu nhiệm vụ không hợp lệ.');
        return;
      }
      payload = {
        lessonId: null,
        title,
        description: stdDesc.trim(),
        dueDate,
        assignedStudentUids: assignedUids,
        starsReward,
        taskType: 'standard',
        subject: stdSubject.trim(),
        unitTitle: '',
        ttsLang: '',
        flashcards: [],
      };
    }

    setSaving(true);
    try {
      await onSubmit(payload);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Không thể lưu lịch học. Vui lòng thử lại!'
      );
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      ariaLabel="Lên lịch bài học và Flashcard"
      className="max-w-2xl"
    >
      <div className="w-full rounded-3xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-brand-100 text-brand-700 dark:bg-brand-950/70 dark:text-brand-300">
              <CalendarPlus className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                Lên lịch học tập &amp; Flashcard
              </h2>
              <p className="text-xs text-slate-500">
                Chọn ngày cụ thể và nội dung học (bài từ Thư viện, bộ thẻ chọn lọc hoặc bài tập tự do).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại lên lịch"
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-4">
          {/* 1. Ngày thực hiện + chọn nhanh */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/40 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
                Ngày thực hiện ({formatVietnameseDate(dueDate)})
              </label>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: 'Hôm nay', value: todayStr },
                  { label: 'Ngày mai', value: tomorrowStr },
                  { label: 'Thứ 7 tới', value: nextSatStr },
                  { label: 'Chủ Nhật', value: nextSunStr },
                ].map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => setDueDate(opt.value)}
                    className={`rounded-lg px-2 py-1 text-[11px] font-bold transition ${
                      dueDate === opt.value
                        ? 'bg-brand-600 text-white'
                        : 'border border-slate-200 bg-white text-slate-600 hover:border-brand-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <input
                  type="date"
                  required
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div className="flex items-center gap-2">
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300 whitespace-nowrap flex items-center gap-1">
                  <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />
                  Thưởng sao:
                </label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={starsReward}
                  onChange={(e) => setStarsReward(Number(e.target.value) || 1)}
                  className="w-20 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
            </div>

            {/* Giao cho học sinh */}
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="text-[11px] font-bold text-slate-500 mr-1">
                Giao cho:
              </span>
              <button
                type="button"
                onClick={() => toggleStudentTarget('ALL')}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                  assignedUids.includes('ALL')
                    ? 'bg-brand-600 text-white'
                    : 'border border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                }`}
              >
                Tất cả học sinh
              </button>
              {students.map((st) => {
                const active =
                  !assignedUids.includes('ALL') && assignedUids.includes(st.uid);
                return (
                  <button
                    key={st.uid}
                    type="button"
                    onClick={() => toggleStudentTarget(st.uid)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                      active
                        ? 'bg-brand-600 text-white'
                        : 'border border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    {st.displayName}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Chuyển 3 tab loại nội dung */}
          <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-slate-100 p-1 dark:bg-slate-800/80">
            <button
              type="button"
              onClick={() => {
                setActiveTab('lesson');
                setError(null);
              }}
              className={`flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-bold transition ${
                activeTab === 'lesson'
                  ? 'bg-white text-brand-700 shadow-xs dark:bg-slate-900 dark:text-brand-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Từ Thư viện</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('custom_flashcards');
                setError(null);
              }}
              className={`flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-bold transition ${
                activeTab === 'custom_flashcards'
                  ? 'bg-white text-brand-700 shadow-xs dark:bg-slate-900 dark:text-brand-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
              }`}
            >
              <Layers className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                Nhặt Flashcard ({selectedCardKeys.length})
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('standard');
                setError(null);
              }}
              className={`flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-bold transition ${
                activeTab === 'standard'
                  ? 'bg-white text-brand-700 shadow-xs dark:bg-slate-900 dark:text-brand-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
              }`}
            >
              <ClipboardCheck className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Bài tập tự do</span>
            </button>
          </div>

          {/* 3. Nội dung từng tab */}
          {activeTab === 'lesson' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Giáo trình
                  </label>
                  <select
                    value={selectedSubject}
                    onChange={(e) => {
                      setSelectedSubject(e.target.value);
                      setSelectedUnit('ALL');
                    }}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="ALL">Tất cả giáo trình ({lessons.length})</option>
                    {subjects.map((sub) => (
                      <option key={sub} value={sub}>
                        {sub}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Unit / Chương
                  </label>
                  <select
                    value={selectedUnit}
                    onChange={(e) => setSelectedUnit(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="ALL">Tất cả Unit</option>
                    {unitsForSubject.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="max-h-52 overflow-y-auto rounded-2xl border border-slate-200 divide-y divide-slate-100 dark:border-slate-800 dark:divide-slate-800">
                {filteredLessons.length === 0 ? (
                  <div className="p-4 text-center text-xs text-slate-500">
                    Chưa có bài học nào khớp bộ lọc.
                  </div>
                ) : (
                  filteredLessons.map((lesson) => {
                    const isSelected = selectedLessonId === lesson.id;
                    return (
                      <button
                        key={lesson.id}
                        type="button"
                        onClick={() => handleSelectLesson(lesson)}
                        className={`flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition ${
                          isSelected
                            ? 'bg-brand-50 dark:bg-brand-950/50'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-xs font-extrabold text-slate-900 dark:text-white">
                              {lesson.title}
                            </span>
                            {lesson.status === 'draft' && (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                                Nháp
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500 truncate">
                            {lesson.subject}
                            {lesson.unitTitle ? ` • ${lesson.unitTitle}` : ''}
                            {lesson.keywords.length > 0
                              ? ` • ${lesson.keywords.length} thẻ Flashcard`
                              : ''}
                          </div>
                        </div>
                        <div
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                            isSelected
                              ? 'border-brand-600 bg-brand-600 text-white'
                              : 'border-slate-300 dark:border-slate-600'
                          }`}
                        >
                          {isSelected && <Check className="h-3 w-3" />}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>

              {chosenLesson && (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                      Tiêu đề hiển thị trên Lịch
                    </label>
                    <input
                      type="text"
                      value={lessonTitleOverride}
                      onChange={(e) => setLessonTitleOverride(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                      Ghi chú ngắn cho học sinh
                    </label>
                    <input
                      type="text"
                      value={lessonDescOverride}
                      onChange={(e) => setLessonDescOverride(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'custom_flashcards' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={cardSearch}
                    onChange={(e) => setCardSearch(e.target.value)}
                    placeholder="Tìm từ hoặc nghĩa..."
                    className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-8 pr-2.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <select
                  value={cardSubjectFilter}
                  onChange={(e) => setCardSubjectFilter(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="ALL">Mọi giáo trình</option>
                  {subjects.map((sub) => (
                    <option key={sub} value={sub}>
                      {sub}
                    </option>
                  ))}
                </select>
                <select
                  value={cardBucketFilter}
                  onChange={(e) =>
                    setCardBucketFilter(
                      e.target.value as 'ALL' | 'due_target' | SrsBucket
                    )
                  }
                  className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="due_target">Đến hạn ngày đã chọn</option>
                  <option value="ALL">Tất cả thẻ ({allCardCandidates.length})</option>
                  <option value="struggling">Hay quên</option>
                  <option value="due_soon">Tạm nhớ / Sắp quên</option>
                  <option value="new">Mới học</option>
                  <option value="mastered">Đã nhớ kỹ</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="font-semibold text-slate-500">
                  Hiển thị {filteredCardCandidates.length} thẻ • Đã chọn{' '}
                  <strong className="text-brand-700 dark:text-brand-300">
                    {selectedCardKeys.length}
                  </strong>{' '}
                  thẻ
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const next = new Set(selectedCardKeys);
                      for (const c of filteredCardCandidates) next.add(c.key);
                      setSelectedCardKeys(Array.from(next));
                    }}
                    className="font-bold text-brand-700 hover:underline dark:text-brand-400"
                  >
                    Chọn tất cả đang lọc
                  </button>
                  {selectedCardKeys.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedCardKeys([])}
                      className="font-bold text-slate-500 hover:text-rose-600"
                    >
                      Bỏ chọn
                    </button>
                  )}
                </div>
              </div>

              <div className="max-h-52 overflow-y-auto rounded-2xl border border-slate-200 divide-y divide-slate-100 dark:border-slate-800 dark:divide-slate-800">
                {filteredCardCandidates.length === 0 ? (
                  <div className="p-5 text-center text-xs text-slate-500 space-y-1.5">
                    <p>Không có thẻ nào khớp bộ lọc hiện tại.</p>
                    {cardBucketFilter === 'due_target' && (
                      <button
                        type="button"
                        onClick={() => setCardBucketFilter('ALL')}
                        className="font-bold text-brand-600 hover:underline"
                      >
                        Xem tất cả thẻ trong Thư viện
                      </button>
                    )}
                  </div>
                ) : (
                  filteredCardCandidates.map((item) => {
                    const checked = selectedCardKeys.includes(item.key);
                    return (
                      <div
                        key={item.key}
                        className={`flex items-center justify-between gap-2.5 px-3 py-2 text-xs transition ${
                          checked
                            ? 'bg-brand-50/70 dark:bg-brand-950/40'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                        }`}
                      >
                        <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleCardKey(item.key)}
                            className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-extrabold text-slate-900 dark:text-white">
                                {item.keyword.term}
                              </span>
                              <span className="text-slate-500">
                                — {item.keyword.meaning}
                              </span>
                            </div>
                            <div className="text-[10px] text-slate-500 truncate">
                              {item.subject} • {item.lessonTitle}
                              {item.srs?.nextReviewDate
                                ? ` • Hẹn ôn: ${formatShortDayMonth(item.srs.nextReviewDate)}`
                                : ''}
                            </div>
                          </div>
                        </label>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <SrsStatusBadge
                            bucket={item.bucket}
                            nextReviewDate={item.srs?.nextReviewDate}
                          />
                          {item.ttsLang && (
                            <button
                              type="button"
                              onClick={() =>
                                speakTextWithTts(item.keyword.term, item.ttsLang)
                              }
                              aria-label={`Nghe phát âm ${item.keyword.term}`}
                              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-brand-600 dark:hover:bg-slate-800"
                            >
                              <Volume2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Tên bộ Flashcard
                  </label>
                  <input
                    type="text"
                    value={customDeckTitle}
                    onChange={(e) => setCustomDeckTitle(e.target.value)}
                    placeholder={`Ôn Flashcard (${selectedCardKeys.length} thẻ - ${formatShortDayMonth(dueDate)})`}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Ghi chú (tùy chọn)
                  </label>
                  <input
                    type="text"
                    value={customDeckDesc}
                    onChange={(e) => setCustomDeckDesc(e.target.value)}
                    placeholder="VD: Ôn kỹ các từ hay quên trước bài kiểm tra"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>
            </div>
          )}

          {activeTab === 'standard' && (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold mb-1">
                  Tên nhiệm vụ / bài tập *
                </label>
                <input
                  type="text"
                  required={activeTab === 'standard'}
                  value={stdTitle}
                  onChange={(e) => setStdTitle(e.target.value)}
                  placeholder="VD: Làm bài tập trang 14 vở bài tập Toán"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">
                  Môn học / Giáo trình (tùy chọn)
                </label>
                <input
                  type="text"
                  list="calendar-subjects-datalist"
                  value={stdSubject}
                  onChange={(e) => setStdSubject(e.target.value)}
                  placeholder="VD: Toán Lớp 3, Everybody Up 1..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
                <datalist id="calendar-subjects-datalist">
                  {subjects.map((sub) => (
                    <option key={sub} value={sub} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">
                  Mô tả chi tiết
                </label>
                <textarea
                  rows={3}
                  value={stdDesc}
                  onChange={(e) => setStdDesc(e.target.value)}
                  placeholder="Hướng dẫn các bước để học sinh hoàn thành..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-xl bg-rose-50 p-3 text-xs font-bold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-5 py-2 text-xs font-bold text-white shadow-xs hover:bg-brand-700 disabled:opacity-50"
            >
              <CalendarPlus className="h-4 w-4" />
              {saving
                ? 'Đang lưu...'
                : `Lưu vào ngày ${formatShortDayMonth(dueDate)}`}
            </button>
          </div>
        </form>
      </div>
    </ModalDialog>
  );
}
