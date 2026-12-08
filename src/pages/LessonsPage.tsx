import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  FileEdit,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  PlayCircle,
  Plus,
  RotateCcw,
  RotateCw,
  Search,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import type {
  Assignment,
  ClassMember,
  CurriculumMetadata,
  CurriculumResource,
  LearningRecord,
  Lesson,
  LessonKeyword,
  LessonStatus,
  QuizQuestion,
  SrsCardProgress,
  SupportedTtsLang,
} from '@/types/domain';
import { useAuth } from '@/contexts/AuthContext';
import { useClassContext } from '@/contexts/ClassContext';
import {
  getStudentSrsStates,
  listAssignments,
  listClassMembers,
  listCurriculumMetadata,
  listLearningRecords,
  listLessons,
  saveAssignment,
  saveCurriculumResources,
  saveLessonWithTeacherNote,
  saveStudentSrsStates,
  submitStudentCompletion,
} from '@/services/studyNestService';
import { validateLessonInput } from '@/lib/validation';
import { ModalDialog } from '@/components/ui/ModalPortal';
import { showAlertDialog } from '@/lib/alertDialog';
import {
  addDaysToDateStr,
  formatDateInTimezone,
  formatVietnameseDate,
} from '@/lib/date';
import { AssignToDatePopover } from '@/components/study/AssignToDatePopover';
import {
  buildCurriculumSrsOverview,
  buildCurriculumSummaries,
  buildFlashcardAiPrompt,
  buildQuizAiPrompt,
  doesLessonMatchSearch,
  getLessonStudyStats,
  getUniqueUnitTitlesForSubject,
  inferDefaultTtsLang,
  makeSrsCardKey,
  parseFlashcardAiResponse,
  parseQuizAiResponse,
  resolveCreateLessonModalDefaults,
  speakTextWithTts,
  TTS_LANGUAGE_OPTIONS,
} from '@/lib/studyAiAndSrs';
import {
  FlashcardStudyModal,
  QuizTakeModal,
  type StudyDeckCard,
} from '@/components/study/InteractiveStudyModals';
import { buildDeckCardsFromLessons } from '@/lib/flashcardVerification';
import { EmptyState } from '@/components/ui/ThemeBadges';
import { CurriculumResourcesModal } from '@/components/study/CurriculumResourcesModal';
import { SubmissionDetailModal } from '@/components/study/SubmissionDetailModal';
import { FlashcardImagePicker } from '@/components/study/FlashcardImagePicker';
import { CurriculumImageReviewModal } from '@/components/study/CurriculumImageReviewModal';
import {
  cleanLessonKeywordForStorage,
  countPendingCurriculumImages,
  fetchEnglishWordImageSuggestions,
  fetchImageSuggestionsForTerms,
  isSingleEnglishWordEligibleForImage,
  normalizeFlashcardImageUrl,
  type FlashcardImageCandidate,
} from '@/lib/flashcardImageSuggestions';

export function LessonsPage() {
  const { user } = useAuth();
  const { studyClass, role, isInstructorOrOwner, isStudent } =
    useClassContext();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [students, setStudents] = useState<ClassMember[]>([]);
  const [selectedSrsStudentUid, setSelectedSrsStudentUid] =
    useState<string>('');
  const [srsStates, setSrsStates] = useState<Record<string, SrsCardProgress>>(
    {}
  );
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [curriculumMetaList, setCurriculumMetaList] = useState<
    CurriculumMetadata[]
  >([]);
  const [editingResourceSubject, setEditingResourceSubject] = useState<
    string | null
  >(null);
  const [reviewingImagesSubject, setReviewingImagesSubject] = useState<
    string | null
  >(null);
  const [addingLessonId, setAddingLessonId] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  // Điều hướng 2 cấp: Danh sách Giáo trình -> Danh sách Unit của giáo trình đang chọn
  const selectedCurriculum = searchParams.get('curriculum') || null;
  const subjectFilter = selectedCurriculum || 'ALL';

  // Bộ lọc Unit & Bài học bên trong giáo trình
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [unitFilter, setUnitFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | LessonStatus>('ALL');
  const [studyFilter, setStudyFilter] = useState<
    'ALL' | 'completed' | 'in_progress' | 'unstudied'
  >('ALL');

  // Modal luyện tập Flashcard tương tác
  const [activeStudyDeck, setActiveStudyDeck] = useState<{
    title: string;
    cards: StudyDeckCard[];
  } | null>(null);

  // Modal Tạo bài học thủ công / thông qua AI Flashcard
  const [showLessonModal, setShowLessonModal] = useState<boolean>(false);
  const [lessonCreationMode, setLessonCreationMode] = useState<'ai' | 'manual'>(
    'ai'
  );
  const [subjectInputMode, setSubjectInputMode] = useState<'select' | 'custom'>(
    'select'
  );
  const [unitInputMode, setUnitInputMode] = useState<'select' | 'custom'>(
    'select'
  );
  const [subject, setSubject] = useState<string>('');
  const [unitTitle, setUnitTitle] = useState<string>('');
  const [title, setTitle] = useState<string>('');
  const [ttsLang, setTtsLang] = useState<SupportedTtsLang>('');
  const [goal, setGoal] = useState<string>('');
  const [explanation, setExplanation] = useState<string>('');
  const [resourceUrl] = useState<string>('');
  const [status] = useState<LessonStatus>('published');
  const [teacherNoteContent] = useState<string>('');
  const [keywords, setKeywords] = useState<LessonKeyword[]>([
    { term: '', pronunciation: '', meaning: '', example: '' },
  ]);
  const [assignFlashcardImmediately, setAssignFlashcardImmediately] =
    useState<boolean>(true);
  const [assignStars, setAssignStars] = useState<number>(3);

  // Trạng thái AI Flashcard trong Modal
  const [aiRawNotes, setAiRawNotes] = useState<string>('');
  const [aiPastedJson, setAiPastedJson] = useState<string>('');
  const [copiedFlashcardPrompt, setCopiedFlashcardPrompt] =
    useState<boolean>(false);
  const [imageSuggestionsByTerm, setImageSuggestionsByTerm] = useState<
    Record<string, FlashcardImageCandidate[]>
  >({});
  const [imageLoadingTerms, setImageLoadingTerms] = useState<
    Record<string, boolean>
  >({});
  const [imageFetchedTerms, setImageFetchedTerms] = useState<
    Record<string, boolean>
  >({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState<boolean>(false);

  // Modal Tạo Đề Trắc Nghiệm bằng AI (Theo Unit hoặc Theo Đường cong quên lãng)
  const [showQuizAiModal, setShowQuizAiModal] = useState<boolean>(false);
  const [editingQuizAssignment, setEditingQuizAssignment] =
    useState<Assignment | null>(null);
  const [activeQuizTask, setActiveQuizTask] = useState<Assignment | null>(null);
  const [viewingQuizHistory, setViewingQuizHistory] = useState<{
    record: LearningRecord;
    quiz: Assignment;
  } | null>(null);
  const [records, setRecords] = useState<LearningRecord[]>([]);
  const [assignQuizToday, setAssignQuizToday] = useState<boolean>(true);
  const [addingQuizTodayId, setAddingQuizTodayId] = useState<string | null>(
    null
  );
  const [quizSuccessMessage, setQuizSuccessMessage] = useState<string | null>(
    null
  );
  const [quizSubject, setQuizSubject] = useState<string>('ALL');
  const [quizSourceMode, setQuizSourceMode] = useState<'unit' | 'srs_due'>(
    'unit'
  );
  const [quizUnitTitle, setQuizUnitTitle] = useState<string>('ALL');
  const [quizQuestionCount, setQuizQuestionCount] = useState<number>(10);
  const [quizExtraNotes] = useState<string>('');
  const [copiedQuizPrompt, setCopiedQuizPrompt] = useState<boolean>(false);
  const [quizPastedJson, setQuizPastedJson] = useState<string>('');
  const [quizTitle, setQuizTitle] = useState<string>('');
  const [quizDescription, setQuizDescription] = useState<string>('');
  const [quizQuestions, setQuizQuestions] = useState<QuizQuestion[]>([]);
  const [quizStarsReward, setQuizStarsReward] = useState<number>(5);
  const [quizError, setQuizError] = useState<string | null>(null);
  const [savingQuiz, setSavingQuiz] = useState<boolean>(false);

  const loadData = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!studyClass || !user || !role) return;
      if (!options?.silent) {
        setLoading(true);
      }
      try {
        const [les, mems, asgs, recs, curMetas] = await Promise.all([
          listLessons(studyClass.id, role),
          listClassMembers(studyClass.id),
          listAssignments(studyClass.id, user.uid, role),
          listLearningRecords(studyClass.id, user.uid, role, 250),
          listCurriculumMetadata(studyClass.id),
        ]);
        setLessons(les);
        setAssignments(asgs);
        setRecords(recs);
        setCurriculumMetaList(curMetas);
        const studentList = mems.filter((m) => m.role === 'student');
        setStudents(studentList);

        const targetUid = isStudent
          ? user.uid
          : selectedSrsStudentUid || studentList[0]?.uid || user.uid;
        if (!selectedSrsStudentUid && targetUid) {
          setSelectedSrsStudentUid(targetUid);
        }

        const srs = await getStudentSrsStates(studyClass.id, targetUid);
        setSrsStates(srs);
      } finally {
        if (!options?.silent) {
          setLoading(false);
        }
      }
    },
    [studyClass, user, role, isStudent, selectedSrsStudentUid]
  );

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Danh sách các Giáo trình độc lập (subjects) và các Unit trong giáo trình đang chọn
  const curriculums = useMemo(
    () =>
      Array.from(
        new Set(lessons.map((l) => (l.subject || '').trim() || 'Giáo trình chung'))
      ).sort((a, b) => a.localeCompare(b, 'vi')),
    [lessons]
  );

  const curriculumSummaries = useMemo(
    () =>
      buildCurriculumSummaries({
        lessons,
        srsStates,
        assignments,
        searchTerm,
      }),
    [lessons, srsStates, assignments, searchTerm]
  );

  // Ánh xạ nhanh danh sách link tài liệu (PDF/Drive) theo tên giáo trình
  const resourcesBySubject = useMemo(() => {
    const map = new Map<string, CurriculumResource[]>();
    for (const meta of curriculumMetaList) {
      const key = (meta.subject || '').trim().toLowerCase();
      if (key && Array.isArray(meta.resources) && meta.resources.length > 0) {
        map.set(key, meta.resources);
      }
    }
    return map;
  }, [curriculumMetaList]);

  const getResourcesForSubject = useCallback(
    (subjectName: string): CurriculumResource[] =>
      resourcesBySubject.get((subjectName || '').trim().toLowerCase()) || [],
    [resourcesBySubject]
  );

  const handleSaveCurriculumResources = async (
    targetSubject: string,
    cleanedResources: CurriculumResource[]
  ) => {
    if (!studyClass || !user) return;
    const saved = await saveCurriculumResources({
      classId: studyClass.id,
      uid: user.uid,
      subject: targetSubject,
      resources: cleanedResources,
    });
    setCurriculumMetaList((prev) => [
      ...prev.filter((m) => m.id !== saved.id),
      saved,
    ]);
    setQuizSuccessMessage(
      cleanedResources.length > 0
        ? `Đã lưu ${cleanedResources.length} link tài liệu cho giáo trình "${targetSubject}"!`
        : `Đã cập nhật danh sách tài liệu giáo trình "${targetSubject}".`
    );
    setTimeout(() => setQuizSuccessMessage(null), 4000);
  };

  const handleSelectCurriculum = useCallback(
    (cur: string | null) => {
      const nextParams = new URLSearchParams(searchParams);
      if (cur) {
        nextParams.set('curriculum', cur);
      } else {
        nextParams.delete('curriculum');
        setSearchTerm('');
      }
      setSearchParams(nextParams);
      setUnitFilter('ALL');
      setStatusFilter('ALL');
      setStudyFilter('ALL');
    },
    [searchParams, setSearchParams]
  );

  const unitsInSelectedCurriculum = useMemo(() => {
    const base =
      subjectFilter === 'ALL'
        ? lessons
        : lessons.filter(
            (l) => ((l.subject || '').trim() || 'Giáo trình chung') === subjectFilter
          );
    return Array.from(
      new Set(base.map((l) => l.unitTitle?.trim() || 'Chưa phân Unit'))
    );
  }, [lessons, subjectFilter]);

  // Danh sách Unit đã tồn tại của Giáo trình đang chọn trong Modal tạo bài mới
  const unitsInModalSubject = useMemo(
    () => getUniqueUnitTitlesForSubject(lessons, subject),
    [lessons, subject]
  );

  const openCreateLessonModal = (defaultSubject?: string, defaultUnit?: string) => {
    setLessonCreationMode('ai');
    setFormError(null);
    setAiRawNotes('');
    setAiPastedJson('');
    setCopiedFlashcardPrompt(false);
    setTitle('');
    setGoal('');
    setExplanation('');
    setKeywords([{ term: '', pronunciation: '', meaning: '', example: '' }]);
    setImageSuggestionsByTerm({});
    setImageLoadingTerms({});
    setImageFetchedTerms({});

    const { subject: chosenSubject, unitTitle: chosenUnit } =
      resolveCreateLessonModalDefaults({
        defaultSubject,
        defaultUnit,
        currentCurriculumFilter: subjectFilter,
        currentUnitFilter: unitFilter,
      });

    handleSubjectInputChange(chosenSubject);
    if (!chosenSubject) {
      setSubjectInputMode(curriculums.length > 0 ? 'select' : 'custom');
      setUnitInputMode('custom');
      setUnitTitle('');
    } else {
      setSubjectInputMode(
        curriculums.length > 0 && curriculums.includes(chosenSubject)
          ? 'select'
          : 'custom'
      );
      const existingUnits = getUniqueUnitTitlesForSubject(
        lessons,
        chosenSubject
      );
      setUnitTitle(chosenUnit);
      setUnitInputMode(
        existingUnits.length > 0 &&
          (!chosenUnit || existingUnits.includes(chosenUnit))
          ? 'select'
          : 'custom'
      );
    }

    setShowLessonModal(true);
  };

  const todayStr = studyClass
    ? formatDateInTimezone(new Date(), studyClass.timezone)
    : '2026-11-08';

  const handleAddLessonToDate = async (
    targetLesson: Lesson,
    targetDate: string = todayStr
  ) => {
    if (!studyClass || !user) return;
    setAddingLessonId(targetLesson.id);
    try {
      const lang = inferDefaultTtsLang(targetLesson.subject, targetLesson.ttsLang);
      const newAsg = await saveAssignment(studyClass.id, user.uid, {
        sessionId: null,
        lessonId: targetLesson.id,
        title: `Học bài: ${targetLesson.title}`,
        description:
          targetLesson.goal ||
          `Học và luyện tập từ vựng bài "${targetLesson.title}" (${targetLesson.subject}).`,
        dueDate: targetDate,
        assignedStudentUids: ['ALL'],
        starsReward: 2,
        taskType: targetLesson.keywords.length > 0 ? 'flashcard' : 'standard',
        subject: targetLesson.subject,
        unitTitle: targetLesson.unitTitle || '',
        ttsLang: lang,
        flashcards: targetLesson.keywords.map((kw) => ({
          ...kw,
          sourceLessonId: targetLesson.id,
          sourceSubject: targetLesson.subject,
          sourceUnitTitle: targetLesson.unitTitle || 'Chung',
        })),
      });
      setAssignments((prev) => [
        ...prev.filter((a) => a.id !== newAsg.id),
        newAsg,
      ]);
      setQuizSuccessMessage(
        targetDate === todayStr
          ? `Đã thêm bài "${targetLesson.title}" vào Hôm nay học gì!`
          : `Đã lên lịch bài "${targetLesson.title}" vào ${formatVietnameseDate(targetDate)}!`
      );
      setTimeout(() => setQuizSuccessMessage(null), 4000);
    } finally {
      setAddingLessonId(null);
    }
  };

  // Các thẻ nguồn dùng để tạo Đề kiểm tra trắc nghiệm AI
  const quizSourceCards = useMemo(() => {
    const overview = buildCurriculumSrsOverview({
      lessons,
      srsStates,
      todayStr,
      subjectFilter: quizSubject,
      unitFilter: quizSourceMode === 'unit' ? quizUnitTitle : 'ALL',
    });
    if (quizSourceMode === 'srs_due') {
      return overview.reviewDueCards;
    }
    return overview.allCards;
  }, [
    lessons,
    srsStates,
    todayStr,
    quizSubject,
    quizSourceMode,
    quizUnitTitle,
  ]);

  if (!studyClass || !user || !role) return null;

  const buildDeckForLessons = (targetLessons: Lesson[]): StudyDeckCard[] =>
    targetLessons.flatMap((les) => {
      const lang = inferDefaultTtsLang(les.subject, les.ttsLang);
      return les.keywords.map((kw) => ({
        lessonId: les.id,
        subject: les.subject,
        unitTitle: les.unitTitle || 'Chung',
        keyword: kw,
        ttsLang: kw.ttsLang !== undefined ? kw.ttsLang : lang,
      }));
    });

  const filteredLessons = lessons.filter((l) => {
    const normalizedSub = (l.subject || '').trim() || 'Giáo trình chung';
    if (subjectFilter !== 'ALL' && normalizedSub !== subjectFilter) return false;
    const u = l.unitTitle?.trim() || 'Chưa phân Unit';
    if (unitFilter !== 'ALL' && u !== unitFilter) return false;
    if (statusFilter !== 'ALL' && l.status !== statusFilter) return false;
    if (studyFilter !== 'ALL') {
      const stats = getLessonStudyStats(l, srsStates);
      if (stats.status !== studyFilter) return false;
    }
    if (!doesLessonMatchSearch(l, searchTerm)) return false;
    return true;
  });

  // Gom nhóm các bài học theo Giáo trình + Unit
  const groupedByUnit = filteredLessons.reduce<Record<string, Lesson[]>>(
    (acc, les) => {
      const groupKey = `${les.subject} — ${les.unitTitle?.trim() || 'Bài học chung'}`;
      if (!acc[groupKey]) acc[groupKey] = [];
      acc[groupKey].push(les);
      return acc;
    },
    {}
  );

  // Toàn bộ Flashcard trong các bài học đang hiển thị theo bộ lọc
  const allCardsInView: StudyDeckCard[] = buildDeckForLessons(filteredLessons);

  const handleSubjectInputChange = (val: string) => {
    setSubject(val);
    setTtsLang(inferDefaultTtsLang(val));
  };

  const handleCopyFlashcardPrompt = async () => {
    const prompt = buildFlashcardAiPrompt({
      subject,
      unitTitle,
      lessonTitle: title,
      ttsLang,
      rawNotes: aiRawNotes,
    });
    try {
      await navigator.clipboard.writeText(prompt);
      setCopiedFlashcardPrompt(true);
      setTimeout(() => setCopiedFlashcardPrompt(false), 2500);
    } catch {
      // Ignore
    }
  };

  const loadSuggestionsForKeywords = async (
    targetKeywords: LessonKeyword[],
    targetLang: SupportedTtsLang,
    onlyMissing = false
  ) => {
    const eligibleTerms = Array.from(
      new Set(
        targetKeywords
          .filter((kw) => {
            if (!isSingleEnglishWordEligibleForImage(kw, targetLang)) {
              return false;
            }
            if (onlyMissing && normalizeFlashcardImageUrl(kw.imageUrl)) {
              return false;
            }
            return true;
          })
          .map((kw) => kw.term.trim().toLowerCase())
      )
    );
    if (eligibleTerms.length === 0) return;

    setImageLoadingTerms((prev) => {
      const next = { ...prev };
      for (const term of eligibleTerms) next[term] = true;
      return next;
    });

    try {
      const loaded = await fetchImageSuggestionsForTerms(eligibleTerms, 4);
      setImageSuggestionsByTerm((prev) => ({ ...prev, ...loaded }));
      setImageFetchedTerms((prev) => {
        const next = { ...prev };
        for (const term of eligibleTerms) next[term] = true;
        return next;
      });
    } finally {
      setImageLoadingTerms((prev) => {
        const next = { ...prev };
        for (const term of eligibleTerms) next[term] = false;
        return next;
      });
    }
  };

  const loadSuggestionsForSingleCard = async (
    cardTerm: string,
    queryWord?: string
  ) => {
    const termKey = cardTerm.trim().toLowerCase();
    const searchWord = (queryWord || cardTerm).trim().toLowerCase();
    if (!termKey || !searchWord) return;

    setImageLoadingTerms((prev) => ({ ...prev, [termKey]: true }));
    try {
      const candidates = await fetchEnglishWordImageSuggestions(searchWord);
      setImageSuggestionsByTerm((prev) => {
        const existing = queryWord ? prev[termKey] || [] : [];
        const seen = new Set<string>();
        const merged: FlashcardImageCandidate[] = [];
        for (const item of [...candidates, ...existing]) {
          if (!seen.has(item.url)) {
            seen.add(item.url);
            merged.push(item);
          }
        }
        return { ...prev, [termKey]: merged };
      });
      setImageFetchedTerms((prev) => ({ ...prev, [termKey]: true }));
    } finally {
      setImageLoadingTerms((prev) => ({ ...prev, [termKey]: false }));
    }
  };

  const handleParseAiFlashcardJson = () => {
    setFormError(null);
    const parsed = parseFlashcardAiResponse(aiPastedJson, subject, unitTitle);
    if (parsed.error) {
      setFormError(parsed.error);
      return;
    }
    const nextSubject = parsed.subject;
    const nextUnit = parsed.unitTitle;
    setSubject(nextSubject);
    if (
      curriculums.length > 0 &&
      (!nextSubject || curriculums.includes(nextSubject))
    ) {
      setSubjectInputMode('select');
    } else {
      setSubjectInputMode('custom');
    }

    const unitsForNextSubject = getUniqueUnitTitlesForSubject(
      lessons,
      nextSubject
    );
    setUnitTitle(nextUnit);
    if (
      unitsForNextSubject.length > 0 &&
      (!nextUnit || unitsForNextSubject.includes(nextUnit))
    ) {
      setUnitInputMode('select');
    } else {
      setUnitInputMode('custom');
    }

    setTitle(parsed.title);
    setTtsLang(parsed.ttsLang);
    setGoal(parsed.goal);
    setExplanation(parsed.explanation);
    setKeywords(parsed.keywords);
    void loadSuggestionsForKeywords(parsed.keywords, parsed.ttsLang, false);
  };

  const handleAddKeywordRow = () => {
    setKeywords((prev) => [
      ...prev,
      { term: '', pronunciation: '', meaning: '', example: '', ttsLang },
    ]);
  };

  const handleRemoveKeywordRow = (index: number) => {
    setKeywords((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleKeywordChange = (
    index: number,
    field: keyof LessonKeyword,
    value: string
  ) => {
    setKeywords((prev) =>
      prev.map((item, idx) =>
        idx === index ? { ...item, [field]: value } : item
      )
    );
  };

  const handleCreateLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const validation = validateLessonInput({
      title,
      subject,
      goal,
      explanation,
      resourceUrl,
    });
    if (!validation.valid) {
      setFormError(validation.error || 'Dữ liệu bài học không hợp lệ.');
      return;
    }

    const cleanedKeywords: LessonKeyword[] = keywords
      .map((k) => cleanLessonKeywordForStorage(k, ttsLang))
      .filter((k) => k.term.length > 0 && k.meaning.length > 0);

    setSaving(true);
    try {
      const created = await saveLessonWithTeacherNote(studyClass.id, user.uid, {
        subject,
        unitTitle,
        ttsLang,
        title,
        goal,
        keywords: cleanedKeywords,
        explanation,
        resourceUrl,
        status,
        teacherNoteContent,
      });

      // Nếu bật "Giao luôn bộ Flashcard làm nhiệm vụ cho học sinh"
      if (assignFlashcardImmediately && cleanedKeywords.length > 0) {
        await saveAssignment(studyClass.id, user.uid, {
          sessionId: null,
          lessonId: created.id,
          title: `Học Flashcard: ${unitTitle ? `${unitTitle} - ` : ''}${title}`,
          description: `Lật ôn ${cleanedKeywords.length} thẻ ghi nhớ trong giáo trình ${subject} và tự đánh giá mức độ thuộc bài.`,
          dueDate: addDaysToDateStr(todayStr, 1),
          assignedStudentUids: ['ALL'],
          starsReward: assignStars,
          taskType: 'flashcard',
          subject,
          unitTitle,
          ttsLang,
          flashcards: cleanedKeywords,
        });
      }

      setShowLessonModal(false);
      await loadData();
      navigate(`/app/classes/${studyClass.id}/lessons/${created.id}`);
    } catch (err: unknown) {
      setFormError(
        err instanceof Error ? err.message : 'Không thể lưu bài học.'
      );
    } finally {
      setSaving(false);
    }
  };

  // Xử lý tạo / sửa Đề Trắc Nghiệm AI
  const openQuizGeneratorModal = (
    defaultSub = subjectFilter,
    defaultUnit = unitFilter
  ) => {
    const resolvedSub =
      defaultSub !== 'ALL' ? defaultSub : curriculums[0] || 'Everybody Up';
    setEditingQuizAssignment(null);
    setQuizSubject(resolvedSub);
    setQuizUnitTitle(defaultUnit);
    setQuizSourceMode('unit');
    setQuizPastedJson('');
    setQuizQuestions([]);
    setQuizTitle(
      `Kiểm tra trắc nghiệm: ${
        defaultUnit !== 'ALL' ? defaultUnit : resolvedSub
      }`
    );
    setQuizDescription('');
    setQuizStarsReward(5);
    setAssignQuizToday(true);
    setQuizError(null);
    setShowQuizAiModal(true);
  };

  const openEditQuizModal = (quiz: Assignment) => {
    setEditingQuizAssignment(quiz);
    setQuizSubject(quiz.subject || 'ALL');
    setQuizUnitTitle(quiz.unitTitle || 'ALL');
    setQuizTitle(quiz.title);
    setQuizDescription(quiz.description);
    setQuizQuestions(quiz.quizQuestions || []);
    setQuizStarsReward(quiz.starsReward || 5);
    setAssignQuizToday(quiz.dueDate === todayStr);
    setQuizPastedJson('');
    setQuizError(null);
    setShowQuizAiModal(true);
  };

  const handleAddQuizToDate = async (
    targetQuiz: Assignment,
    targetDate: string = todayStr
  ) => {
    if (!studyClass || !user) return;
    setAddingQuizTodayId(targetQuiz.id);
    try {
      const updated = await saveAssignment(studyClass.id, user.uid, {
        id: targetQuiz.id,
        sessionId: targetQuiz.sessionId,
        lessonId: targetQuiz.lessonId,
        title: targetQuiz.title,
        description: targetQuiz.description,
        dueDate: targetDate,
        assignedStudentUids: targetQuiz.assignedStudentUids || ['ALL'],
        starsReward: targetQuiz.starsReward || 5,
        taskType: 'quiz',
        subject: targetQuiz.subject,
        unitTitle: targetQuiz.unitTitle,
        ttsLang: targetQuiz.ttsLang,
        quizQuestions: targetQuiz.quizQuestions,
      });
      setAssignments((prev) =>
        prev.map((a) => (a.id === updated.id ? updated : a))
      );
      setQuizSuccessMessage(
        targetDate === todayStr
          ? `Đã thêm bài kiểm tra "${targetQuiz.title}" vào Hôm nay học gì cho học sinh!`
          : `Đã lên lịch bài kiểm tra "${targetQuiz.title}" vào ${formatVietnameseDate(targetDate)}!`
      );
      setTimeout(() => setQuizSuccessMessage(null), 4000);
    } catch (err: unknown) {
      showAlertDialog(
        err instanceof Error ? err.message : 'Không thể lên lịch đề thi.'
      );
    } finally {
      setAddingQuizTodayId(null);
    }
  };

  const handleCopyQuizPrompt = async () => {
    const scopeLabel =
      quizSourceMode === 'srs_due'
        ? 'Ôn tập các từ Hay quên & Sắp quên (Đường cong quên lãng)'
        : quizUnitTitle === 'ALL'
        ? `Tổng hợp giáo trình ${quizSubject}`
        : quizUnitTitle;

    const prompt = buildQuizAiPrompt({
      subject: quizSubject === 'ALL' ? 'Tổng hợp' : quizSubject,
      unitTitle: scopeLabel,
      questionCount: quizQuestionCount,
      cards: quizSourceCards.map((c) => ({
        term: c.keyword.term,
        meaning: c.keyword.meaning,
        example: c.keyword.example,
        pronunciation: c.keyword.pronunciation,
        bucket: c.bucket,
      })),
      extraNotes: quizExtraNotes,
    });

    try {
      await navigator.clipboard.writeText(prompt);
      setCopiedQuizPrompt(true);
      setTimeout(() => setCopiedQuizPrompt(false), 2500);
    } catch {
      // Ignore
    }
  };

  const handleParseQuizJson = () => {
    setQuizError(null);
    const scopeLabel =
      quizUnitTitle !== 'ALL' ? quizUnitTitle : quizSubject;
    const parsed = parseQuizAiResponse(
      quizPastedJson,
      `Kiểm tra trắc nghiệm: ${scopeLabel}`
    );
    if (parsed.error) {
      setQuizError(parsed.error);
      return;
    }
    setQuizTitle(parsed.title);
    setQuizDescription(parsed.description);
    setQuizQuestions(parsed.questions);
  };

  const handleSaveAndAssignQuiz = async () => {
    if (quizQuestions.length === 0) {
      setQuizError('Vui lòng phân tích JSON hoặc thêm ít nhất 1 câu hỏi.');
      return;
    }
    setSavingQuiz(true);
    setQuizError(null);
    try {
      const targetSubject =
        quizSubject === 'ALL' ? curriculums[0] || 'Tổng hợp' : quizSubject;
      const targetDueDate = assignQuizToday
        ? todayStr
        : editingQuizAssignment?.dueDate || addDaysToDateStr(todayStr, 2);

      const saved = await saveAssignment(studyClass.id, user.uid, {
        id: editingQuizAssignment ? editingQuizAssignment.id : undefined,
        sessionId: editingQuizAssignment?.sessionId || null,
        lessonId: editingQuizAssignment?.lessonId || null,
        title:
          quizTitle.trim() ||
          `Bài kiểm tra trắc nghiệm (${quizQuestions.length} câu)`,
        description:
          quizDescription.trim() ||
          `Hoàn thành ${quizQuestions.length} câu hỏi trắc nghiệm giáo trình ${targetSubject}.`,
        dueDate: targetDueDate,
        assignedStudentUids: ['ALL'],
        starsReward: quizStarsReward,
        taskType: 'quiz',
        subject: targetSubject,
        unitTitle: quizUnitTitle === 'ALL' ? 'Tổng hợp' : quizUnitTitle,
        ttsLang: inferDefaultTtsLang(targetSubject),
        quizQuestions,
      });

      setAssignments((prev) => {
        const idx = prev.findIndex((a) => a.id === saved.id);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = saved;
          return next;
        }
        return [saved, ...prev];
      });

      setShowQuizAiModal(false);
      const isEdit = Boolean(editingQuizAssignment);
      setEditingQuizAssignment(null);
      setQuizSuccessMessage(
        isEdit
          ? `Đã cập nhật bài kiểm tra "${saved.title}" thành công!`
          : `Đã lưu và giao bài kiểm tra "${saved.title}" thành công!`
      );
      setTimeout(() => setQuizSuccessMessage(null), 4000);
    } catch (err: unknown) {
      setQuizError(
        err instanceof Error ? err.message : 'Không thể lưu đề kiểm tra.'
      );
    } finally {
      setSavingQuiz(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. Header Thư viện & Bộ lọc theo cấp Giáo trình / Unit */}
      <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs space-y-4 dark:border-slate-800 dark:bg-slate-900">
        {selectedCurriculum && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
            <button
              type="button"
              onClick={() => handleSelectCurriculum(null)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Quay lại danh sách giáo trình
            </button>

            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <button
                type="button"
                onClick={() => handleSelectCurriculum(null)}
                className="font-semibold hover:text-brand-700 dark:hover:text-brand-400"
              >
                Thư viện giáo trình
              </button>
              <span>/</span>
              {curriculums.length > 1 ? (
                <select
                  aria-label="Chuyển nhanh giáo trình"
                  value={selectedCurriculum}
                  onChange={(e) => handleSelectCurriculum(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  {curriculums.map((cur) => (
                    <option key={cur} value={cur}>
                      {cur}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="font-bold text-slate-800 dark:text-white">
                  {selectedCurriculum}
                </span>
              )}
            </div>
          </div>
        )}

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-brand-100 text-brand-700 dark:bg-brand-950 dark:text-brand-300">
                <BookOpen className="h-4 w-4" />
              </span>
              <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
                {selectedCurriculum
                  ? selectedCurriculum
                  : 'Thư viện Giáo trình & Bài học'}
              </h1>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {selectedCurriculum
                  ? `${unitsInSelectedCurriculum.length} Unit • ${filteredLessons.length} bài`
                  : `${curriculums.length} giáo trình • ${lessons.length} bài`}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {selectedCurriculum
                ? `Danh sách Unit, bài học và bộ thẻ Flashcard thuộc giáo trình ${selectedCurriculum}.`
                : 'Chọn một giáo trình hoặc môn học bên dưới để xem danh sách Unit và bài học chi tiết.'}
            </p>
          </div>

          {isInstructorOrOwner && (
            <div className="flex flex-wrap items-center gap-2">
              {selectedCurriculum &&
                (() => {
                  const activeCurSummary = curriculumSummaries.find(
                    (c) => c.subject === selectedCurriculum
                  );
                  const curTts =
                    activeCurSummary?.ttsLang ||
                    inferDefaultTtsLang(selectedCurriculum);
                  if (!curTts.toLowerCase().startsWith('en')) return null;
                  const pendingCount = countPendingCurriculumImages(
                    lessons,
                    selectedCurriculum
                  );
                  return (
                    <button
                      type="button"
                      onClick={() =>
                        setReviewingImagesSubject(selectedCurriculum)
                      }
                      className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold shadow-xs transition ${
                        pendingCount > 0
                          ? 'border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200'
                          : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <ImageIcon className="h-4 w-4" />
                      {pendingCount > 0
                        ? `Duyệt ảnh nhanh (${pendingCount})`
                        : 'Duyệt ảnh nhanh'}
                    </button>
                  );
                })()}

              <button
                type="button"
                onClick={() => openCreateLessonModal()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:bg-brand-700"
              >
                <Plus className="h-4 w-4" />
                Thêm Bài học & Flashcard (AI)
              </button>

              <button
                type="button"
                onClick={() => openQuizGeneratorModal()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:bg-violet-700"
              >
                <ClipboardCheck className="h-4 w-4" />
                Tạo Đề Trắc Nghiệm (AI)
              </button>
            </div>
          )}
        </div>

        {/* Thanh tài liệu PDF / Drive đính kèm của Giáo trình đang mở (Cấp 2) */}
        {selectedCurriculum &&
          (getResourcesForSubject(selectedCurriculum).length > 0 ||
            isInstructorOrOwner) && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-sky-200/80 bg-sky-50/60 px-3.5 py-2.5 dark:border-sky-900/60 dark:bg-sky-950/25">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-sky-900 dark:text-sky-200">
                  <FileText className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                  Tài liệu giáo trình:
                </span>
                {getResourcesForSubject(selectedCurriculum).length === 0 ? (
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    Chưa gắn link PDF / Google Drive cho giáo trình này.
                  </span>
                ) : (
                  getResourcesForSubject(selectedCurriculum).map((res) => (
                    <a
                      key={res.id}
                      href={res.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-xl border border-sky-200 bg-white px-2.5 py-1 text-xs font-bold text-sky-800 shadow-2xs hover:border-sky-400 hover:bg-sky-50 dark:border-sky-800 dark:bg-slate-900 dark:text-sky-300 transition"
                    >
                      <ExternalLink className="h-3 w-3 shrink-0" />
                      <span className="truncate max-w-[200px]">{res.title}</span>
                    </a>
                  ))
                )}
              </div>
              {isInstructorOrOwner && (
                <button
                  type="button"
                  onClick={() => setEditingResourceSubject(selectedCurriculum)}
                  className="inline-flex items-center gap-1 rounded-xl border border-sky-300 bg-white px-2.5 py-1 text-[11px] font-bold text-sky-800 hover:bg-sky-100 dark:border-sky-800 dark:bg-slate-900 dark:text-sky-300"
                >
                  <FileText className="h-3 w-3" />
                  {getResourcesForSubject(selectedCurriculum).length > 0
                    ? 'Sửa link tài liệu'
                    : '+ Thêm link PDF'}
                </button>
              )}
            </div>
          )}

        {/* Thanh công cụ lọc & tìm kiếm gọn gàng 1 hàng */}
        <search
          aria-label="Tìm kiếm và lọc thư viện bài học"
          className="flex flex-wrap items-center gap-2.5 border-t border-slate-100 pt-3.5 dark:border-slate-800"
        >
          {/* Ô tìm kiếm */}
          <div className="relative flex-1 min-w-[200px]">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="search"
              aria-label="Tìm bài học hoặc từ vựng"
              enterKeyHint="search"
              autoComplete="off"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={
                selectedCurriculum
                  ? `Tìm kiếm bài học, từ vựng trong ${selectedCurriculum}...`
                  : 'Tìm kiếm giáo trình, bài học, từ vựng...'
              }
              className="w-full rounded-xl border border-slate-300 bg-slate-50 pl-9 pr-3.5 py-2 text-xs text-slate-900 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          {selectedCurriculum && (
            <>
              {/* Droplist chọn Unit */}
              <select
                aria-label="Lọc theo Unit / Chương"
                value={unitFilter}
                onChange={(e) => setUnitFilter(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <option value="ALL">Tất cả Unit / Chương</option>
                {unitsInSelectedCurriculum.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>

              {/* Droplist Lọc theo tiến độ học Flashcard */}
              <select
                aria-label="Lọc theo trạng thái học Flashcard"
                value={studyFilter}
                onChange={(e) =>
                  setStudyFilter(
                    e.target.value as
                      | 'ALL'
                      | 'completed'
                      | 'in_progress'
                      | 'unstudied'
                  )
                }
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <option value="ALL">Mọi tiến độ</option>
                <option value="completed">Đã học xong</option>
                <option value="in_progress">Đang học dở</option>
                <option value="unstudied">Chưa học</option>
              </select>
            </>
          )}

          {/* Droplist chọn học sinh để theo dõi (khi giáo viên có nhiều học sinh) */}
          {isInstructorOrOwner && students.length > 1 && (
            <select
              aria-label="Xem tiến độ theo học sinh"
              value={selectedSrsStudentUid}
              onChange={(e) => setSelectedSrsStudentUid(e.target.value)}
              className="rounded-xl border border-brand-300 bg-brand-50/70 px-3 py-2 text-xs font-bold text-brand-900 dark:border-brand-800 dark:bg-brand-950/40 dark:text-brand-200"
            >
              {students.map((st) => (
                <option key={st.uid} value={st.uid}>
                  Học sinh: {st.displayName}
                </option>
              ))}
            </select>
          )}

          {/* Droplist Trạng thái (cho Instructor khi đang xem trong Giáo trình) */}
          {selectedCurriculum && isInstructorOrOwner && (
            <select
              aria-label="Lọc theo trạng thái bài học"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'ALL' | LessonStatus)
              }
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="ALL">Mọi trạng thái</option>
              <option value="published">Đã công bố</option>
              <option value="draft">Bản nháp</option>
            </select>
          )}

          {/* Nút lật toàn bộ Flashcard trong giáo trình/kết quả lọc */}
          {allCardsInView.length > 0 && (
            <button
              type="button"
              onClick={() =>
                setActiveStudyDeck({
                  title: `Bộ Flashcard: ${
                    selectedCurriculum || 'Tất cả giáo trình'
                  }${unitFilter !== 'ALL' ? ` • ${unitFilter}` : ''}`,
                  cards: allCardsInView,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-xl border border-brand-300 bg-brand-50/80 px-3 py-2 text-xs font-bold text-brand-800 hover:bg-brand-100 dark:border-brand-800 dark:bg-brand-950/40 dark:text-brand-300 shrink-0"
            >
              <Layers className="h-3.5 w-3.5" />
              Lật toàn bộ ({allCardsInView.length} thẻ)
            </button>
          )}

          {/* Nút xóa nhanh bộ lọc nếu đang lọc */}
          {(searchTerm ||
            unitFilter !== 'ALL' ||
            statusFilter !== 'ALL' ||
            studyFilter !== 'ALL') && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setUnitFilter('ALL');
                setStatusFilter('ALL');
                setStudyFilter('ALL');
              }}
              title="Đặt lại bộ lọc"
              className="rounded-xl border border-slate-200 p-2 text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 shrink-0"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          )}
        </search>
      </div>

      {/* 2. Nội dung chính: Cấp 1 (Danh sách Giáo trình) hoặc Cấp 2 (Danh sách Unit) */}
      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-44 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/60"
            />
          ))}
        </div>
      ) : !selectedCurriculum ? (
        lessons.length === 0 ? (
          <EmptyState
            icon={<BookOpen className="h-6 w-6" />}
            title="Chưa có giáo trình hoặc bài học nào"
            description={
              isInstructorOrOwner
                ? 'Bấm nút "Thêm Bài học & Flashcard (AI)" để tạo giáo trình và bộ thẻ Flashcard đầu tiên cho lớp học.'
                : 'Người hướng dẫn chưa công bố giáo trình hoặc bài học nào.'
            }
          />
        ) : curriculumSummaries.length === 0 ? (
          <EmptyState
            icon={<Search className="h-6 w-6" />}
            title="Không tìm thấy giáo trình phù hợp"
            description="Không có giáo trình, bài học hoặc từ vựng nào khớp với từ khóa bạn vừa nhập."
            action={
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-bold text-white hover:bg-brand-700"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Xóa từ khóa tìm kiếm
              </button>
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {curriculumSummaries.map((cur) => {
              const progressPercent =
                cur.totalCards > 0
                  ? Math.round((cur.studiedCards / cur.totalCards) * 100)
                  : 0;
              const isCompleted =
                cur.totalCards > 0 && cur.studiedCards === cur.totalCards;
              const isInProgress = cur.studiedCards > 0 && !isCompleted;
              const curriculumLessons = lessons.filter(
                (l) =>
                  ((l.subject || '').trim() || 'Giáo trình chung') ===
                  cur.subject
              );
              const curriculumDeck = buildDeckForLessons(curriculumLessons);
              const previewUnits = cur.unitTitles.slice(0, 3);
              const remainingUnitsCount =
                cur.unitTitles.length - previewUnits.length;

              return (
                <div
                  key={cur.subject}
                  onClick={() => handleSelectCurriculum(cur.subject)}
                  className={`group flex cursor-pointer flex-col justify-between gap-4 rounded-3xl border p-5 shadow-2xs transition hover:shadow-md ${
                    isCompleted
                      ? 'border-slate-200 bg-white hover:border-brand-400 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-brand-700'
                      : 'border-slate-200 bg-white hover:border-brand-400 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-brand-700'
                  }`}
                >
                  <div className="space-y-3.5">
                    {/* Hàng tiêu đề giáo trình + huy hiệu tiến độ */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl transition ${
                            isCompleted
                              ? 'bg-emerald-600 text-white shadow-xs'
                              : 'bg-slate-100 text-slate-600 transition group-hover:bg-brand-600 group-hover:text-white dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          <BookOpen className="h-5 w-5" />
                        </span>
                        <div className="min-w-0">
                          <h2 className="truncate text-base sm:text-lg font-extrabold text-slate-900 group-hover:text-brand-700 dark:text-white dark:group-hover:text-brand-400">
                            {cur.subject}
                          </h2>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                            {cur.ttsLang && (
                              <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                <Volume2 className="h-2.5 w-2.5" />
                                {cur.ttsLang}
                              </span>
                            )}
                            {searchTerm.trim() && cur.matchingLessonsCount > 0 && (
                              <span className="inline-flex items-center rounded-md bg-brand-100 px-1.5 py-0.5 text-[10px] font-bold text-brand-800 dark:bg-brand-950 dark:text-brand-300">
                                Khớp {cur.matchingLessonsCount} bài học
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {isCompleted ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                          <CheckCircle2 className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                          Hoàn thành
                        </span>
                      ) : isInProgress ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                          Đang học ({progressPercent}%)
                        </span>
                      ) : cur.totalCards > 0 ? (
                        <span className="inline-flex shrink-0 items-center rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          Chưa học
                        </span>
                      ) : null}
                    </div>

                    {/* Thống kê Unit / Bài học / Thẻ / Đề kiểm tra */}
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-2.5 py-1 font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                        <FolderOpen className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                        {cur.unitCount} Unit
                      </span>
                      <span className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-2.5 py-1 font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                        <BookOpen className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                        {cur.lessonCount} bài học
                        {isInstructorOrOwner && cur.draftCount > 0 && (
                          <span className="text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                            ({cur.draftCount} nháp)
                          </span>
                        )}
                      </span>
                      <span className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-2.5 py-1 font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                        <Layers className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                        {cur.totalCards} thẻ
                      </span>
                      {cur.quizCount > 0 && (
                        <span className="inline-flex items-center gap-1.5 rounded-xl bg-violet-50 px-2.5 py-1 font-bold text-violet-700 dark:bg-violet-950/60 dark:text-violet-300">
                          <ClipboardCheck className="h-3.5 w-3.5" />
                          {cur.quizCount} đề kiểm tra
                        </span>
                      )}
                    </div>

                    {/* Thanh tiến độ học Flashcard của giáo trình */}
                    {cur.totalCards > 0 && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          <span>
                            Tiến độ Flashcard: {cur.studiedCards}/
                            {cur.totalCards} thẻ
                          </span>
                          <span>
                            {cur.completedLessonsCount}/{cur.lessonCount} bài
                            xong
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                          <div
                            className={`h-full rounded-full transition-all ${
                              isCompleted ? 'bg-emerald-500' : 'bg-amber-400'
                            }`}
                            style={{ width: `${progressPercent}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {/* Xem trước một số Unit tiêu biểu */}
                    {previewUnits.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {previewUnits.map((unitName) => (
                          <span
                            key={unitName}
                            className="max-w-[210px] truncate rounded-lg border border-slate-200/80 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300"
                          >
                            {unitName}
                          </span>
                        ))}
                        {remainingUnitsCount > 0 && (
                          <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                            +{remainingUnitsCount} Unit khác
                          </span>
                        )}
                      </div>
                    )}

                    {/* Danh sách link tài liệu PDF / Drive của giáo trình */}
                    {getResourcesForSubject(cur.subject).length > 0 && (
                      <div
                        className="flex flex-wrap items-center gap-1.5 pt-0.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-700 dark:text-sky-300">
                          <FileText className="h-3 w-3" />
                          Tài liệu:
                        </span>
                        {getResourcesForSubject(cur.subject)
                          .slice(0, 3)
                          .map((res) => (
                            <a
                              key={res.id}
                              href={res.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={`Mở tài liệu: ${res.title}`}
                              className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50/80 px-2 py-0.5 text-[11px] font-bold text-sky-800 hover:border-sky-400 hover:bg-sky-100 dark:border-sky-800/80 dark:bg-sky-950/50 dark:text-sky-300 transition"
                            >
                              <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                              <span className="truncate max-w-[140px]">
                                {res.title}
                              </span>
                            </a>
                          ))}
                        {getResourcesForSubject(cur.subject).length > 3 && (
                          <span className="text-[10px] font-bold text-slate-500">
                            +{getResourcesForSubject(cur.subject).length - 3} link
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Hàng nút thao tác dưới đáy thẻ giáo trình */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <div
                      className="flex flex-wrap items-center gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {curriculumDeck.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setActiveStudyDeck({
                              title: `Bộ Flashcard: ${cur.subject}`,
                              cards: curriculumDeck,
                            })
                          }
                          className="inline-flex items-center gap-1.5 rounded-xl border border-brand-200 bg-brand-50/70 px-3 py-1.5 text-xs font-bold text-brand-800 hover:bg-brand-100 dark:border-brand-800 dark:bg-brand-950/50 dark:text-brand-300"
                        >
                          <Layers className="h-3.5 w-3.5" />
                          Ôn nhanh ({curriculumDeck.length} thẻ)
                        </button>
                      )}
                      {isInstructorOrOwner && (
                        <>
                          {cur.ttsLang.toLowerCase().startsWith('en') &&
                            (() => {
                              const pendingImgCount = countPendingCurriculumImages(
                                lessons,
                                cur.subject
                              );
                              return (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setReviewingImagesSubject(cur.subject)
                                  }
                                  title="Mở Trạm duyệt ảnh nhanh cho toàn bộ giáo trình này"
                                  className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-bold transition ${
                                    pendingImgCount > 0
                                      ? 'border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200'
                                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                                  }`}
                                >
                                  <ImageIcon className="h-3.5 w-3.5" />
                                  {pendingImgCount > 0
                                    ? `Duyệt ảnh (${pendingImgCount})`
                                    : 'Duyệt ảnh'}
                                </button>
                              );
                            })()}
                          <button
                            type="button"
                            onClick={() => openCreateLessonModal(cur.subject)}
                            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Thêm bài
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingResourceSubject(cur.subject)}
                            title="Lưu link tài liệu PDF / Google Drive cho giáo trình này"
                            className="inline-flex items-center gap-1 rounded-xl border border-sky-200 bg-sky-50/70 px-2.5 py-1.5 text-xs font-bold text-sky-800 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300"
                          >
                            <FileText className="h-3.5 w-3.5" />
                            {getResourcesForSubject(cur.subject).length > 0
                              ? `Tài liệu (${getResourcesForSubject(cur.subject).length})`
                              : 'Link PDF'}
                          </button>
                        </>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSelectCurriculum(cur.subject);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 py-2 text-xs font-bold text-white shadow-2xs transition hover:bg-brand-700"
                    >
                      <span>Xem danh sách Unit</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : !curriculums.includes(selectedCurriculum) ? (
        <EmptyState
          icon={<BookOpen className="h-6 w-6" />}
          title="Không tìm thấy giáo trình này"
          description="Giáo trình này chưa có bài học nào hoặc đã được chuyển tên."
          action={
            <button
              type="button"
              onClick={() => handleSelectCurriculum(null)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-bold text-white hover:bg-brand-700"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Quay lại danh sách giáo trình
            </button>
          }
        />
      ) : filteredLessons.length === 0 ? (
        <EmptyState
          icon={<BookOpen className="h-6 w-6" />}
          title="Chưa có bài học nào khớp bộ lọc trong giáo trình này"
          description={
            isInstructorOrOwner
              ? 'Thử đặt lại bộ lọc hoặc bấm nút "Thêm Bài học & Flashcard (AI)" để bổ sung bài mới cho giáo trình.'
              : 'Không có bài học nào khớp với bộ lọc hiện tại.'
          }
        />
      ) : (
        <div className="space-y-8">
          {Object.entries(groupedByUnit).map(([groupHeader, unitLessons]) => {
            const firstLes = unitLessons[0];
            const unitCards = buildDeckForLessons(unitLessons);

            const unitTotalCards = unitCards.length;
            const unitStudiedCards = unitCards.filter((c) => {
              const cardKey = makeSrsCardKey(c.lessonId, c.keyword.term);
              const s = srsStates[cardKey];
              return s && (s.level > 0 || Boolean(s.lastReviewedDate));
            }).length;
            const isUnitCompleted =
              unitTotalCards > 0 && unitStudiedCards === unitTotalCards;
            const isUnitInProgress = unitStudiedCards > 0 && !isUnitCompleted;

            // Tìm đề kiểm tra trắc nghiệm của Unit này (nếu đã tạo)
            const unitQuiz = assignments.find(
              (a) =>
                a.taskType === 'quiz' &&
                a.subject === firstLes.subject &&
                (firstLes.unitTitle ? a.unitTitle === firstLes.unitTitle.trim() : true)
            );
            const studentQuizRecord = unitQuiz
              ? records.find(
                  (r) =>
                    r.studentUid === user.uid &&
                    (r.assignmentId === unitQuiz.id ||
                      (r.title &&
                        unitQuiz.title &&
                        r.title.trim().toLowerCase() ===
                          unitQuiz.title.trim().toLowerCase()))
                )
              : undefined;
            const isQuizAddedToToday = unitQuiz
              ? unitQuiz.dueDate === todayStr
              : false;

            return (
              <section key={groupHeader} className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-slate-100/80 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-800/60">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-lg bg-slate-200/80 px-2.5 py-0.5 text-xs font-extrabold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      {firstLes.subject}
                    </span>
                    <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                      {firstLes.unitTitle?.trim() || 'Các bài học chung'} (
                      {unitLessons.length} bài • {unitCards.length} thẻ)
                    </h2>
                    {isUnitCompleted ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 text-emerald-800 px-2 py-0.5 text-[10px] font-bold dark:bg-emerald-950 dark:text-emerald-300">
                        <CheckCircle2 className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                        Đã học xong Unit
                      </span>
                    ) : isUnitInProgress ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 text-[10px] font-bold dark:bg-amber-950 dark:text-amber-300">
                        Đã học {unitStudiedCards}/{unitTotalCards} thẻ
                      </span>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {isInstructorOrOwner && (
                      <button
                        type="button"
                        onClick={() =>
                          openCreateLessonModal(
                            firstLes.subject,
                            firstLes.unitTitle?.trim() || ''
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-xl border border-brand-300 bg-white px-3 py-1.5 text-xs font-bold text-brand-700 hover:bg-brand-50 dark:border-brand-800 dark:bg-slate-900 dark:text-brand-300"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Thêm bài vào Unit này
                      </button>
                    )}

                    {unitCards.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setActiveStudyDeck({
                            title: `Ôn Flashcard: ${groupHeader}`,
                            cards: unitCards,
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-1.5 text-xs font-bold text-brand-700 shadow-2xs hover:bg-brand-50 dark:bg-slate-900 dark:text-brand-300"
                      >
                        <Layers className="h-3.5 w-3.5" />
                        Ôn cả Unit ({unitCards.length} thẻ)
                      </button>
                    )}

                    {/* Xử lý Đề kiểm tra Trắc nghiệm của Unit: Phân biệt rõ ĐÃ CÓ vs CHƯA CÓ */}
                    {unitQuiz ? (
                      <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-violet-50/90 p-1 border border-violet-200/80 dark:bg-violet-950/40 dark:border-violet-900/50">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-extrabold text-violet-800 dark:text-violet-300">
                          <ClipboardCheck className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
                          Đề kiểm tra ({unitQuiz.quizQuestions?.length || 0} câu)
                        </span>

                        {/* Góc nhìn HỌC SINH */}
                        {isStudent && (
                          studentQuizRecord ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                                <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                                Đã nộp: {studentQuizRecord.quizScore !== undefined ? `${studentQuizRecord.quizScore}/${studentQuizRecord.quizTotal || unitQuiz.quizQuestions?.length} điểm` : 'Đã làm'}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setViewingQuizHistory({
                                    record: studentQuizRecord,
                                    quiz: unitQuiz,
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                              >
                                <Eye className="h-3 w-3" />
                                Xem lại
                                {studentQuizRecord.quizAttempts &&
                                studentQuizRecord.quizAttempts.length > 1
                                  ? ` (${studentQuizRecord.quizAttempts.length} lần)`
                                  : ''}
                              </button>
                              <button
                                type="button"
                                onClick={() => setActiveQuizTask(unitQuiz)}
                                className="inline-flex items-center gap-1 rounded-lg border border-violet-300 bg-white px-2 py-0.5 text-[11px] font-bold text-violet-700 hover:bg-violet-100 dark:border-violet-800 dark:bg-slate-900 dark:text-violet-300"
                              >
                                <PlayCircle className="h-3 w-3" />
                                Làm lại
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setActiveQuizTask(unitQuiz)}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1 text-xs font-bold text-white hover:bg-violet-700 active:scale-95 shadow-xs transition"
                            >
                              <PlayCircle className="h-3.5 w-3.5" />
                              Làm bài kiểm tra ({unitQuiz.quizQuestions?.length || 0} câu)
                            </button>
                          )
                        )}

                        {/* Góc nhìn GIÁO VIÊN & CHỦ LỚP */}
                        {isInstructorOrOwner && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setActiveQuizTask(unitQuiz)}
                              className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-0.5 text-[11px] font-bold text-violet-700 hover:bg-violet-100 dark:bg-slate-900 dark:text-violet-300 shadow-2xs"
                              title="Làm thử đề thi với tư cách học sinh"
                            >
                              <Eye className="h-3 w-3" />
                              Làm thử
                            </button>

                            <button
                              type="button"
                              onClick={() => openEditQuizModal(unitQuiz)}
                              className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-0.5 text-[11px] font-bold text-violet-700 hover:bg-violet-100 dark:bg-slate-900 dark:text-violet-300 shadow-2xs"
                              title="Chỉnh sửa câu hỏi, đáp án đúng và điểm thưởng"
                            >
                              <Edit3 className="h-3 w-3" />
                              Sửa đề thi
                            </button>

                            <AssignToDatePopover
                              todayStr={todayStr}
                              isAddedToToday={isQuizAddedToToday}
                              scheduledFutureDates={
                                unitQuiz.dueDate > todayStr
                                  ? [unitQuiz.dueDate]
                                  : []
                              }
                              busy={addingQuizTodayId === unitQuiz.id}
                              onAssignToDate={(targetDate) =>
                                handleAddQuizToDate(unitQuiz, targetDate)
                              }
                            />

                            <button
                              type="button"
                              onClick={() =>
                                openQuizGeneratorModal(
                                  firstLes.subject,
                                  firstLes.unitTitle?.trim() || 'ALL'
                                )
                              }
                              className="ml-1 text-[10px] font-semibold text-slate-500 hover:text-violet-700 hover:underline dark:text-slate-400"
                              title="Tạo thêm hoặc soạn đề mới cho Unit"
                            >
                              Soạn đề mới...
                            </button>
                          </div>
                        )}
                      </div>
                    ) : (
                      /* Nếu chưa có đề thi: hiển thị nút Tạo đề cho Giáo viên */
                      isInstructorOrOwner && unitCards.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            openQuizGeneratorModal(
                              firstLes.subject,
                              firstLes.unitTitle?.trim() || 'ALL'
                            )
                          }
                          className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-violet-700 shadow-xs"
                        >
                          <ClipboardCheck className="h-3.5 w-3.5" />
                          Tạo đề kiểm tra Unit này
                        </button>
                      )
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {unitLessons.map((lesson) => {
                    const lessonLang = inferDefaultTtsLang(
                      lesson.subject,
                      lesson.ttsLang
                    );
                    const isAddedToToday = assignments.some(
                      (a) => a.lessonId === lesson.id && a.dueDate === todayStr
                    );
                    const studyStats = getLessonStudyStats(lesson, srsStates);
                    const isCompleted = studyStats.status === 'completed';
                    const isInProgress = studyStats.status === 'in_progress';
                    const lessonDetailTo =
                      isInstructorOrOwner && selectedSrsStudentUid
                        ? `/app/classes/${studyClass.id}/lessons/${lesson.id}?student=${encodeURIComponent(
                            selectedSrsStudentUid
                          )}`
                        : `/app/classes/${studyClass.id}/lessons/${lesson.id}`;

                    return (
                      <div
                        key={lesson.id}
                        className="group flex flex-col justify-between gap-2.5 rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 shadow-2xs transition hover:border-brand-400 hover:shadow-xs dark:border-slate-800 dark:bg-slate-900 dark:hover:border-brand-700"
                      >
                        {/* Hàng 1: Icon + Tên bài học + Trạng thái đã học Flashcard */}
                        <div className="flex items-start justify-between gap-2">
                          <Link
                            to={lessonDetailTo}
                            className="flex items-center gap-2.5 min-w-0 flex-1"
                          >
                            <span
                              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition ${
                                isInProgress
                                  ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                                  : 'bg-slate-100 text-slate-600 group-hover:bg-brand-600 group-hover:text-white dark:bg-slate-800 dark:text-slate-300'
                              }`}
                              title={
                                isCompleted
                                  ? `Đã học ${studyStats.studiedCardsCount}/${studyStats.totalCards} thẻ`
                                  : isInProgress
                                  ? `Đang học (${studyStats.studiedCardsCount}/${studyStats.totalCards} thẻ)`
                                  : undefined
                              }
                            >
                              <BookOpen className="h-4 w-4" />
                            </span>
                            <h3 className="text-sm font-extrabold text-slate-900 group-hover:text-brand-700 transition truncate dark:text-white dark:group-hover:text-brand-400">
                              {lesson.title}
                            </h3>
                          </Link>

                          {/* Nhóm huy hiệu trạng thái */}
                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            {isCompleted ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 text-emerald-800 px-2 py-0.5 text-[10px] font-bold dark:bg-emerald-950 dark:text-emerald-300">
                                <CheckCircle2 className="h-2.5 w-2.5 text-emerald-600 dark:text-emerald-400" />
                                <span>Đã học ({studyStats.studiedCardsCount}/{studyStats.totalCards})</span>
                              </span>
                            ) : isInProgress ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 text-[10px] font-bold dark:bg-amber-950 dark:text-amber-300">
                                <span>Đang học ({studyStats.studiedCardsCount}/{studyStats.totalCards})</span>
                              </span>
                            ) : studyStats.totalCards > 0 ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 text-slate-500 px-2 py-0.5 text-[10px] font-medium dark:bg-slate-800 dark:text-slate-400">
                                <span>Chưa học</span>
                              </span>
                            ) : null}

                            {/* Trạng thái bài học cho giáo viên */}
                            {isInstructorOrOwner && (
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  lesson.status === 'published'
                                    ? 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                    : 'bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
                                }`}
                              >
                                {lesson.status === 'published' ? (
                                  <>
                                    <Eye className="h-2.5 w-2.5" /> Đã công bố
                                  </>
                                ) : (
                                  <>
                                    <FileEdit className="h-2.5 w-2.5" /> Bản nháp
                                  </>
                                )}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Hàng 2: Thông số ngắn gọn + Nút thao tác nhanh */}
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-xs text-slate-500 dark:border-slate-800/80">
                          <div className="flex flex-wrap items-center gap-2">
                            {lesson.keywords.length > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setActiveStudyDeck({
                                    title: `${lesson.title}`,
                                    cards: lesson.keywords.map((kw) => ({
                                      lessonId: lesson.id,
                                      subject: lesson.subject,
                                      unitTitle: lesson.unitTitle || 'Chung',
                                      keyword: kw,
                                      ttsLang:
                                        kw.ttsLang !== undefined
                                          ? kw.ttsLang
                                          : lessonLang,
                                    })),
                                  })
                                }
                                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-bold active:scale-95 transition ${
                                  isCompleted
                                    ? 'border-slate-200 bg-slate-100 text-slate-700 hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                                    : isInProgress
                                    ? 'border-slate-200 bg-slate-100 text-slate-700 hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                                    : 'border-slate-200 bg-slate-100 text-slate-700 hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                                }`}
                              >
                                <Layers className="h-3 w-3" />
                                {lesson.keywords.length} thẻ
                              </button>
                            )}

                            {lessonLang && (
                              <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                <Volume2 className="h-2.5 w-2.5" /> {lessonLang}
                              </span>
                            )}

                            {isInstructorOrOwner && (
                              <AssignToDatePopover
                                todayStr={todayStr}
                                isAddedToToday={isAddedToToday}
                                scheduledFutureDates={assignments
                                  .filter(
                                    (a) =>
                                      a.lessonId === lesson.id &&
                                      a.dueDate > todayStr
                                  )
                                  .map((a) => a.dueDate)}
                                busy={addingLessonId === lesson.id}
                                onAssignToDate={(targetDate) =>
                                  handleAddLessonToDate(lesson, targetDate)
                                }
                              />
                            )}

                            {lesson.resourceUrl && (
                              <span className="inline-flex items-center gap-1 text-[11px] text-sky-600">
                                <ExternalLink className="h-3 w-3" /> Tài liệu
                              </span>
                            )}
                          </div>

                          <Link
                            to={lessonDetailTo}
                            className="inline-flex items-center gap-1 text-xs font-bold text-slate-600 transition hover:text-brand-700 dark:text-slate-400 dark:hover:text-brand-300"
                          >
                            {isInstructorOrOwner ? (
                              <span>Chi tiết</span>
                            ) : isCompleted ? (
                              <>
                                <RotateCw className="h-3 w-3" />
                                <span>Ôn lại</span>
                              </>
                            ) : isInProgress ? (
                              <span>Học tiếp</span>
                            ) : (
                              <span>Vào học</span>
                            )}
                            <ArrowRight className="h-3 w-3" />
                          </Link>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Modal học Flashcard tương tác */}
      {activeStudyDeck && (
        <FlashcardStudyModal
          title={activeStudyDeck.title}
          cards={activeStudyDeck.cards}
          srsStates={srsStates}
          todayStr={todayStr}
          distractorPool={buildDeckCardsFromLessons(lessons)}
          onClose={() => setActiveStudyDeck(null)}
          onSaveProgress={async ({ updatedSrsPatch, summaryNote }) => {
            const targetUid = isStudent
              ? user.uid
              : selectedSrsStudentUid || user.uid;
            const targetName =
              students.find((s) => s.uid === targetUid)?.displayName ||
              user.displayName;
            const merged = await saveStudentSrsStates({
              classId: studyClass.id,
              studentUid: targetUid,
              studentName: targetName,
              todayDateStr: todayStr,
              srsStates: updatedSrsPatch,
            });
            setSrsStates(merged);

            if (isStudent) {
              await submitStudentCompletion({
                classId: studyClass.id,
                studentUid: user.uid,
                studentName: user.displayName,
                type: 'assignment',
                assignmentId: null,
                sessionId: null,
                title: activeStudyDeck.title,
                date: todayStr,
                studentNote: summaryNote,
                srsStates: updatedSrsPatch,
              });
            }
          }}
        />
      )}

      {/* ===================================================================== */}
      {/* MODAL 1: TẠO BÀI HỌC & FLASHCARD BẰNG AI HOẶC THỦ CÔNG                 */}
      {/* ===================================================================== */}
      {isInstructorOrOwner && showLessonModal && (
        <ModalDialog
          open={showLessonModal}
          onClose={() => setShowLessonModal(false)}
          closedBy="closerequest"
          ariaLabelledBy="modal-lesson-title"
          className="max-w-3xl"
        >
          <div className="w-full rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900 max-h-[90dvh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
              <div>
                <h2
                  id="modal-lesson-title"
                  className="text-lg font-extrabold text-slate-900 dark:text-white"
                >
                  Tạo Bài học & Bộ thẻ Flashcard
                </h2>
                <p className="text-xs text-slate-500">
                  Hỗ trợ tạo nhanh bằng AI từ ghi chú buổi học / ảnh chụp trang sách hoặc nhập thủ công.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowLessonModal(false)}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Chuyển chế độ AI vs Thủ công */}
            <div className="mt-4 inline-flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setLessonCreationMode('ai')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                  lessonCreationMode === 'ai'
                    ? 'bg-white text-brand-700 shadow-xs dark:bg-slate-900 dark:text-brand-400'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Bot className="h-3.5 w-3.5" />
                Tạo nhanh bằng AI (Copy Prompt & Dán JSON)
              </button>
              <button
                type="button"
                onClick={() => setLessonCreationMode('manual')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                  lessonCreationMode === 'manual'
                    ? 'bg-white text-brand-700 shadow-xs dark:bg-slate-900 dark:text-brand-400'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Plus className="h-3.5 w-3.5" />
                Soạn thủ công
              </button>
            </div>

            <form
              onSubmit={(e) => void handleCreateLesson(e)}
              className="mt-4 space-y-4"
            >
              {formError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-800">
                  {formError}
                </div>
              )}

              {/* Thông tin Giáo trình (Droplist), Unit (Droplist), Tên bài & Ngôn ngữ đọc âm thanh */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="les-subject"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300"
                  >
                    Chọn Giáo trình / Môn học *
                  </label>
                  {subjectInputMode === 'select' && curriculums.length > 0 ? (
                    <div className="mt-1 flex gap-2">
                      <select
                        id="les-subject"
                        required
                        value={curriculums.includes(subject) ? subject : ''}
                        onChange={(e) => {
                          if (e.target.value === '__NEW_CURRICULUM__') {
                            setSubjectInputMode('custom');
                            handleSubjectInputChange('');
                            setUnitInputMode('custom');
                            setUnitTitle('');
                          } else {
                            const nextSub = e.target.value;
                            handleSubjectInputChange(nextSub);
                            const nextUnits = getUniqueUnitTitlesForSubject(
                              lessons,
                              nextSub
                            );
                            setUnitTitle('');
                            setUnitInputMode(
                              nextUnits.length > 0 ? 'select' : 'custom'
                            );
                          }
                        }}
                        className={`flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 ${
                          subject
                            ? 'font-bold text-slate-900 dark:text-white'
                            : 'font-normal text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        <option value="">-- Chọn giáo trình / môn học --</option>
                        {curriculums.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                        <option value="__NEW_CURRICULUM__">
                          + Tạo giáo trình mới...
                        </option>
                      </select>
                    </div>
                  ) : (
                    <div className="mt-1 flex gap-2">
                      <input
                        id="les-subject"
                        type="text"
                        required
                        value={subject}
                        onChange={(e) => handleSubjectInputChange(e.target.value)}
                        placeholder="Nhập tên giáo trình mới (VD: Everybody Up 1, Toán Lớp 3...)"
                        className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                      />
                      {curriculums.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setSubjectInputMode('select');
                            handleSubjectInputChange('');
                            setUnitInputMode('custom');
                            setUnitTitle('');
                          }}
                          className="shrink-0 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                        >
                          Chọn có sẵn
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="les-unit"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300"
                  >
                    Chọn Unit / Chương
                  </label>
                  {unitInputMode === 'select' && unitsInModalSubject.length > 0 ? (
                    <div className="mt-1 flex gap-2">
                      <select
                        id="les-unit"
                        value={
                          unitsInModalSubject.includes(unitTitle)
                            ? unitTitle
                            : ''
                        }
                        onChange={(e) => {
                          if (e.target.value === '__NEW_UNIT__') {
                            setUnitInputMode('custom');
                            setUnitTitle('');
                          } else {
                            setUnitTitle(e.target.value);
                          }
                        }}
                        className={`flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 ${
                          unitTitle
                            ? 'font-bold text-slate-900 dark:text-white'
                            : 'font-normal text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        <option value="">
                          -- Chọn Unit / Chương (hoặc tạo mới) --
                        </option>
                        {unitsInModalSubject.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                        <option value="__NEW_UNIT__">
                          + Thêm Unit / Chương mới...
                        </option>
                      </select>
                    </div>
                  ) : (
                    <div className="mt-1 flex gap-2">
                      <input
                        id="les-unit"
                        type="text"
                        value={unitTitle}
                        onChange={(e) => setUnitTitle(e.target.value)}
                        placeholder="VD: Unit 1: First Day, Unit 2: Art Class..."
                        className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                      />
                      {unitsInModalSubject.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setUnitInputMode('select');
                            setUnitTitle('');
                          }}
                          className="shrink-0 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                        >
                          Chọn Unit có sẵn
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="les-title"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300"
                  >
                    Tên bài học (Lesson) *
                  </label>
                  <input
                    id="les-title"
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="VD: Lesson 1: School Supplies"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>

                <div>
                  <label
                    htmlFor="les-tts-lang"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300"
                  >
                    Chế độ Loa đọc phát âm trên Flashcard
                  </label>
                  <select
                    id="les-tts-lang"
                    value={ttsLang}
                    onChange={(e) =>
                      setTtsLang(e.target.value as SupportedTtsLang)
                    }
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  >
                    {TTS_LANGUAGE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Khối trợ lý AI (khi chọn chế độ AI) */}
              {lessonCreationMode === 'ai' && (
                <div className="rounded-2xl border border-violet-200 bg-violet-50/60 p-4 space-y-3 dark:border-violet-900/50 dark:bg-violet-950/20">
                  <div>
                    <label
                      htmlFor="ai-lesson-notes"
                      className="block text-xs font-extrabold text-violet-950 dark:text-violet-200"
                    >
                      Bước 1: Nhập nhanh từ mới / mẫu câu vừa học (hoặc để trống nếu bạn gửi kèm ảnh chụp trang sách cho AI)
                    </label>
                    <textarea
                      id="ai-lesson-notes"
                      rows={2}
                      value={aiRawNotes}
                      onChange={(e) => setAiRawNotes(e.target.value)}
                      placeholder="VD: Từ mới: pen, pencil, eraser, ruler, pencil case, backpack. Mẫu câu: What is it? It's a pen. / It's an eraser."
                      className="mt-1.5 w-full rounded-xl border border-violet-300 bg-white px-3 py-2 text-xs sm:text-sm dark:border-violet-800 dark:bg-slate-900"
                    />
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] text-violet-800 dark:text-violet-300">
                        Bấm Copy Prompt rồi dán vào ChatGPT / Gemini (có thể đính kèm ảnh chụp trang sách).
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopyFlashcardPrompt()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-violet-700"
                      >
                        {copiedFlashcardPrompt ? (
                          <>
                            <Check className="h-3.5 w-3.5" /> Đã Copy Prompt!
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" /> Copy Prompt tạo Flashcard
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="border-t border-violet-200/80 pt-3 dark:border-violet-800/60">
                    <label
                      htmlFor="ai-lesson-json"
                      className="block text-xs font-extrabold text-violet-950 dark:text-violet-200"
                    >
                      Bước 2: Dán kết quả JSON từ AI vào đây để xem Preview & Chỉnh sửa
                    </label>
                    <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
                      <textarea
                        id="ai-lesson-json"
                        rows={2}
                        value={aiPastedJson}
                        onChange={(e) => setAiPastedJson(e.target.value)}
                        placeholder='Dán codeblock ```json { "keywords": [...] } ``` từ AI vào đây...'
                        className="flex-1 rounded-xl border border-violet-300 bg-white px-3 py-2 font-mono text-xs dark:border-violet-800 dark:bg-slate-900"
                      />
                      <button
                        type="button"
                        onClick={handleParseAiFlashcardJson}
                        className="shrink-0 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900"
                      >
                        Đọc JSON & Xem Preview
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Preview & Chỉnh sửa danh sách thẻ Flashcard */}
              {(() => {
                const isEnglishDeck = ttsLang.toLowerCase().startsWith('en');
                const eligibleKeywords = keywords.filter((kw) =>
                  isSingleEnglishWordEligibleForImage(kw, ttsLang)
                );
                const totalSelectedImages = keywords.filter((kw) =>
                  Boolean(normalizeFlashcardImageUrl(kw.imageUrl))
                ).length;
                const hasAnySuggestions = eligibleKeywords.some((kw) => {
                  const list =
                    imageSuggestionsByTerm[kw.term.trim().toLowerCase()];
                  return Array.isArray(list) && list.length > 0;
                });

                return (
                  <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                        Bộ thẻ Flashcard trong bài ({keywords.length} thẻ)
                      </span>
                      <button
                        type="button"
                        onClick={handleAddKeywordRow}
                        className="text-xs font-bold text-brand-700 hover:underline dark:text-brand-400"
                      >
                        + Thêm thẻ mới
                      </button>
                    </div>

                    {isEnglishDeck && (eligibleKeywords.length > 0 || totalSelectedImages > 0) && (
                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-2.5 text-xs dark:border-slate-700 dark:bg-slate-900">
                        <div className="flex items-center gap-2">
                          <ImageIcon className="h-4 w-4 shrink-0 text-brand-600 dark:text-brand-400" />
                          <span>
                            Ảnh mặt sau: <strong>{totalSelectedImages}</strong> đã chọn
                            {eligibleKeywords.length > 0
                              ? ` (tự gợi ý cho ${eligibleKeywords.length} thẻ 1 từ)`
                              : ''}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {eligibleKeywords.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                void loadSuggestionsForKeywords(
                                  keywords,
                                  ttsLang,
                                  false
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-brand-300 bg-brand-50 px-2.5 py-1 text-xs font-bold text-brand-800 hover:bg-brand-100 dark:border-brand-800 dark:bg-brand-950/50 dark:text-brand-300"
                            >
                              <RotateCw className="h-3.5 w-3.5" />
                              Tải gợi ý ảnh
                            </button>
                          )}
                          {hasAnySuggestions && (
                            <button
                              type="button"
                              onClick={() =>
                                setKeywords((prev) =>
                                  prev.map((item) => {
                                    if (
                                      !isSingleEnglishWordEligibleForImage(
                                        item,
                                        ttsLang
                                      ) ||
                                      normalizeFlashcardImageUrl(item.imageUrl)
                                    ) {
                                      return item;
                                    }
                                    const list =
                                      imageSuggestionsByTerm[
                                        item.term.trim().toLowerCase()
                                      ];
                                    if (!list || list.length === 0) return item;
                                    return { ...item, imageUrl: list[0].url };
                                  })
                                )
                              }
                              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                            >
                              Chọn nhanh ảnh đầu
                            </button>
                          )}
                          {totalSelectedImages > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setKeywords((prev) =>
                                  prev.map((item) => ({
                                    ...item,
                                    imageUrl: '',
                                  }))
                                )
                              }
                              className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-500 hover:text-rose-600 dark:border-slate-700 dark:text-slate-400"
                            >
                              Bỏ chọn tất cả
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    <div className="mt-3 space-y-2.5 max-h-[28rem] overflow-y-auto pr-1">
                      {keywords.map((kw, index) => {
                        const termKey = kw.term.trim().toLowerCase();
                        const cardEligible =
                          isSingleEnglishWordEligibleForImage(kw, ttsLang);
                        const showImagePicker =
                          isEnglishDeck ||
                          Boolean(normalizeFlashcardImageUrl(kw.imageUrl));

                        return (
                          <div
                            key={index}
                            className="rounded-xl border border-slate-200/80 bg-white p-2.5 dark:border-slate-700 dark:bg-slate-900"
                          >
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 items-start">
                              <input
                                type="text"
                                placeholder="Mặt trước (Từ mới / Mẫu câu / Câu hỏi)"
                                value={kw.term}
                                onChange={(e) =>
                                  handleKeywordChange(
                                    index,
                                    'term',
                                    e.target.value
                                  )
                                }
                                className="sm:col-span-3 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold dark:border-slate-700 dark:bg-slate-800"
                              />
                              <input
                                type="text"
                                placeholder="Phiên âm (IPA/Pinyin)"
                                value={kw.pronunciation || ''}
                                onChange={(e) =>
                                  handleKeywordChange(
                                    index,
                                    'pronunciation',
                                    e.target.value
                                  )
                                }
                                className="sm:col-span-2 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-mono dark:border-slate-700 dark:bg-slate-800"
                              />
                              <input
                                type="text"
                                placeholder="Mặt sau (Nghĩa TV / Đáp án)"
                                value={kw.meaning}
                                onChange={(e) =>
                                  handleKeywordChange(
                                    index,
                                    'meaning',
                                    e.target.value
                                  )
                                }
                                className="sm:col-span-3 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                              />
                              <input
                                type="text"
                                placeholder="Câu ví dụ / Ghi chú"
                                value={kw.example}
                                onChange={(e) =>
                                  handleKeywordChange(
                                    index,
                                    'example',
                                    e.target.value
                                  )
                                }
                                className="sm:col-span-3 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                              />
                              <div className="sm:col-span-1 flex items-center justify-end gap-1">
                                {ttsLang && kw.term && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      speakTextWithTts(kw.term, ttsLang, false)
                                    }
                                    title="Nghe thử"
                                    className="rounded-lg p-1.5 text-brand-600 hover:bg-brand-50 dark:text-brand-400 dark:hover:bg-brand-950/40"
                                  >
                                    <Volume2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleRemoveKeywordRow(index)}
                                  aria-label="Xóa thẻ"
                                  className="rounded-lg p-1.5 text-slate-400 hover:text-rose-600"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>

                            {showImagePicker && (
                              <FlashcardImagePicker
                                term={kw.term}
                                eligible={cardEligible}
                                isEnglishDeck={isEnglishDeck}
                                selectedImageUrl={kw.imageUrl}
                                isSkipped={Boolean(kw.imageSkipped)}
                                suggestions={imageSuggestionsByTerm[termKey]}
                                loading={Boolean(imageLoadingTerms[termKey])}
                                hasFetched={Boolean(imageFetchedTerms[termKey])}
                                onSelectImage={(url) =>
                                  setKeywords((prev) =>
                                    prev.map((item, idx) =>
                                      idx === index
                                        ? {
                                            ...item,
                                            imageUrl: url,
                                            imageSkipped: false,
                                          }
                                        : item
                                    )
                                  )
                                }
                                onMarkSkipped={() =>
                                  setKeywords((prev) =>
                                    prev.map((item, idx) =>
                                      idx === index
                                        ? {
                                            ...item,
                                            imageUrl: '',
                                            imageSkipped: true,
                                          }
                                        : item
                                    )
                                  )
                                }
                                onRequestSuggestions={(customQuery) =>
                                  loadSuggestionsForSingleCard(
                                    kw.term,
                                    customQuery
                                  )
                                }
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="les-goal"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300"
                  >
                    Mục tiêu bài học
                  </label>
                  <input
                    id="les-goal"
                    type="text"
                    value={goal}
                    onChange={(e) => setGoal(e.target.value)}
                    placeholder="VD: Thuộc 6 đồ dùng học tập và mẫu câu What is it?"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>

                <div>
                  <label
                    htmlFor="les-explanation"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300"
                  >
                    Tóm tắt ngữ pháp / kiến thức cần nhớ
                  </label>
                  <input
                    id="les-explanation"
                    type="text"
                    value={explanation}
                    onChange={(e) => setExplanation(e.target.value)}
                    placeholder="VD: Dùng 'an' trước nguyên âm (an eraser), 'a' trước phụ âm (a pen)..."
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              {/* Tùy chọn giao luôn bộ Flashcard làm nhiệm vụ cho em */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand-200 bg-brand-50/70 p-3.5 dark:border-brand-900/50 dark:bg-brand-950/30">
                <label className="flex items-center gap-2.5 text-xs sm:text-sm font-bold text-brand-950 cursor-pointer dark:text-brand-200">
                  <input
                    type="checkbox"
                    checked={assignFlashcardImmediately}
                    onChange={(e) =>
                      setAssignFlashcardImmediately(e.target.checked)
                    }
                    className="h-4 w-4 rounded border-brand-400 text-brand-600 accent-brand-600"
                  />
                  Giao luôn bộ Flashcard này vào danh sách Nhiệm vụ của học sinh
                </label>

                {assignFlashcardImmediately && (
                  <div className="flex items-center gap-2 text-xs font-bold">
                    <span>Thưởng:</span>
                    <select
                      aria-label="Số sao thưởng nhiệm vụ Flashcard"
                      value={assignStars}
                      onChange={(e) => setAssignStars(Number(e.target.value))}
                      className="rounded-lg border border-brand-300 bg-white px-2.5 py-1 text-xs font-bold dark:border-brand-800 dark:bg-slate-900"
                    >
                      {[1, 2, 3, 4, 5].map((s) => (
                        <option key={s} value={s}>
                          +{s} sao
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowLessonModal(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-brand-600 px-5 py-2.5 text-xs sm:text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-50"
                >
                  {saving
                    ? 'Đang lưu...'
                    : assignFlashcardImmediately
                    ? 'Lưu bài học & Giao Flashcard cho em'
                    : 'Lưu bài học'}
                </button>
              </div>
            </form>
          </div>
        </ModalDialog>
      )}

      {/* ===================================================================== */}
      {/* MODAL 2: TẠO ĐỀ KIỂM TRA TRẮC NGHIỆM BẰNG AI (REVIEW & EDIT)          */}
      {/* ===================================================================== */}
      {isInstructorOrOwner && showQuizAiModal && (
        <ModalDialog
          open={showQuizAiModal}
          onClose={() => {
            setShowQuizAiModal(false);
            setEditingQuizAssignment(null);
          }}
          closedBy="closerequest"
          ariaLabelledBy="modal-quiz-ai-title"
          className="max-w-4xl"
        >
          <div className="w-full rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900 max-h-[90dvh] overflow-y-auto space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
              <div>
                <h2
                  id="modal-quiz-ai-title"
                  className="text-lg font-extrabold text-slate-900 dark:text-white"
                >
                  {editingQuizAssignment
                    ? `Chỉnh Sửa Đề Kiểm Tra: ${editingQuizAssignment.title}`
                    : 'Tạo Đề Kiểm Tra Trắc Nghiệm bằng AI (Theo Unit / Từ sắp quên)'}
                </h2>
                <p className="text-xs text-slate-500">
                  {editingQuizAssignment
                    ? 'Xem lại, chỉnh sửa câu hỏi, đáp án đúng hoặc thêm bớt câu trước khi lưu lại.'
                    : 'Hệ thống tự động gom các từ vựng, mẫu câu hoặc kiến thức đã học trong Unit để tạo Prompt cho AI.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowQuizAiModal(false);
                  setEditingQuizAssignment(null);
                }}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {quizError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-800">
                {quizError}
              </div>
            )}

            {/* Bước 1: Chọn Giáo trình & Phạm vi từ vựng/kiến thức */}
            <div className="rounded-2xl border border-violet-200 bg-violet-50/50 p-4 space-y-3 dark:border-violet-900/50 dark:bg-violet-950/20">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div>
                  <label
                    htmlFor="quiz-ai-subject"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300"
                  >
                    Giáo trình / Môn học
                  </label>
                  <select
                    id="quiz-ai-subject"
                    value={quizSubject}
                    onChange={(e) => {
                      setQuizSubject(e.target.value);
                      setQuizUnitTitle('ALL');
                    }}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="ALL">Tất cả giáo trình</option>
                    {curriculums.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="quiz-ai-source-mode"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300"
                  >
                    Nguồn kiến thức kiểm tra
                  </label>
                  <select
                    id="quiz-ai-source-mode"
                    value={quizSourceMode}
                    onChange={(e) =>
                      setQuizSourceMode(e.target.value as 'unit' | 'srs_due')
                    }
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="unit">Theo Unit / Chương đã học</option>
                    <option value="srs_due">
                      Theo Đường cong quên lãng (Từ Hay quên / Sắp quên)
                    </option>
                  </select>
                </div>

                {quizSourceMode === 'unit' && (
                  <div>
                    <label
                      htmlFor="quiz-ai-unit"
                      className="block text-xs font-bold text-slate-700 dark:text-slate-300"
                    >
                      Chọn Unit
                    </label>
                    <select
                      id="quiz-ai-unit"
                      value={quizUnitTitle}
                      onChange={(e) => setQuizUnitTitle(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="ALL">Tất cả Unit của giáo trình</option>
                      {Array.from(
                        new Set(
                          lessons
                            .filter(
                              (l) =>
                                quizSubject === 'ALL' ||
                                l.subject === quizSubject
                            )
                            .map((l) => l.unitTitle?.trim() || 'Chưa phân Unit')
                        )
                      ).map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="quiz-ai-count"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300"
                  >
                    Số lượng câu hỏi
                  </label>
                  <select
                    id="quiz-ai-count"
                    value={quizQuestionCount}
                    onChange={(e) =>
                      setQuizQuestionCount(Number(e.target.value))
                    }
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold dark:border-slate-700 dark:bg-slate-800"
                  >
                    {[5, 8, 10, 12, 15, 20].map((n) => (
                      <option key={n} value={n}>
                        {n} câu trắc nghiệm
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="text-xs font-semibold text-violet-900 dark:text-violet-200">
                  Đã gom tự động{' '}
                  <strong>{quizSourceCards.length} từ mới / mẫu câu</strong> từ
                  các bài học đã chọn vào Prompt.
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyQuizPrompt()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-xs font-bold text-white hover:bg-violet-700"
                >
                  {copiedQuizPrompt ? (
                    <>
                      <Check className="h-4 w-4" /> Đã Copy Prompt Đề Thi!
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" /> Bước 1: Copy Prompt gửi AI
                    </>
                  )}
                </button>
              </div>

              <div className="border-t border-violet-200/80 pt-3 dark:border-violet-800/60">
                <label className="block text-xs font-extrabold text-violet-950 dark:text-violet-200">
                  Bước 2: Dán JSON đề kiểm tra từ AI trả về vào đây
                </label>
                <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
                  <textarea
                    rows={2}
                    value={quizPastedJson}
                    onChange={(e) => setQuizPastedJson(e.target.value)}
                    placeholder='Dán codeblock ```json { "title": "...", "questions": [...] } ``` vào đây...'
                    className="flex-1 rounded-xl border border-violet-300 bg-white px-3 py-2 font-mono text-xs dark:border-violet-800 dark:bg-slate-900"
                  />
                  <button
                    type="button"
                    onClick={handleParseQuizJson}
                    className="shrink-0 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900"
                  >
                    Review & Chỉnh sửa đề thi
                  </button>
                </div>
              </div>
            </div>

            {/* Bước 3: Review & Edit từng câu hỏi trước khi giao cho học sinh */}
            {quizQuestions.length > 0 && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                      Tiêu đề bài kiểm tra
                    </label>
                    <input
                      type="text"
                      value={quizTitle}
                      onChange={(e) => setQuizTitle(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                      Sao thưởng khi hoàn thành
                    </label>
                    <select
                      value={quizStarsReward}
                      onChange={(e) =>
                        setQuizStarsReward(Number(e.target.value))
                      }
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold dark:border-slate-700 dark:bg-slate-800"
                    >
                      {[2, 3, 5, 8, 10].map((s) => (
                        <option key={s} value={s}>
                          Thưởng +{s} sao
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
                  {quizQuestions.map((q, qIdx) => (
                    <div
                      key={q.id}
                      className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5 dark:border-slate-800 dark:bg-slate-800/40"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-brand-700 dark:text-brand-400">
                          Câu {qIdx + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setQuizQuestions((prev) =>
                              prev.filter((_, i) => i !== qIdx)
                            )
                          }
                          className="text-xs font-bold text-rose-600 hover:underline"
                        >
                          Xóa câu này
                        </button>
                      </div>

                      <input
                        type="text"
                        value={q.question}
                        onChange={(e) =>
                          setQuizQuestions((prev) =>
                            prev.map((item, i) =>
                              i === qIdx
                                ? { ...item, question: e.target.value }
                                : item
                            )
                          )
                        }
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm font-bold dark:border-slate-700 dark:bg-slate-900"
                      />

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {q.options.map((opt, oIdx) => (
                          <div key={oIdx} className="flex items-center gap-2">
                            <input
                              type="radio"
                              name={`correct-${q.id}`}
                              checked={q.correctIndex === oIdx}
                              onChange={() =>
                                setQuizQuestions((prev) =>
                                  prev.map((item, i) =>
                                    i === qIdx
                                      ? { ...item, correctIndex: oIdx }
                                      : item
                                  )
                                )
                              }
                              title="Chọn làm đáp án đúng"
                            />
                            <input
                              type="text"
                              value={opt}
                              onChange={(e) =>
                                setQuizQuestions((prev) =>
                                  prev.map((item, i) => {
                                    if (i !== qIdx) return item;
                                    const nextOpts = [...item.options];
                                    nextOpts[oIdx] = e.target.value;
                                    return { ...item, options: nextOpts };
                                  })
                                )
                              }
                              className={`flex-1 rounded-lg border px-2.5 py-1.5 text-xs ${
                                q.correctIndex === oIdx
                                  ? 'border-emerald-500 bg-emerald-50 font-bold text-emerald-950 dark:bg-emerald-950/50 dark:text-emerald-200'
                                  : 'border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900'
                              }`}
                            />
                          </div>
                        ))}
                      </div>

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <input
                          type="text"
                          placeholder="Giải thích đáp án"
                          value={q.explanation}
                          onChange={(e) =>
                            setQuizQuestions((prev) =>
                              prev.map((item, i) =>
                                i === qIdx
                                  ? { ...item, explanation: e.target.value }
                                  : item
                              )
                            )
                          }
                          className="sm:col-span-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                        />
                        <input
                          type="text"
                          placeholder="Từ liên kết SRS (relatedTerm)"
                          value={q.relatedTerm || ''}
                          onChange={(e) =>
                            setQuizQuestions((prev) =>
                              prev.map((item, i) =>
                                i === qIdx
                                  ? { ...item, relatedTerm: e.target.value }
                                  : item
                              )
                            )
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Tùy chọn giao bài thi làm ngay hôm nay */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-violet-200 bg-violet-50/70 p-3.5 dark:border-violet-900/50 dark:bg-violet-950/30">
              <label className="flex items-center gap-2.5 text-xs sm:text-sm font-bold text-violet-950 cursor-pointer dark:text-violet-200">
                <input
                  type="checkbox"
                  checked={assignQuizToday}
                  onChange={(e) => setAssignQuizToday(e.target.checked)}
                  className="h-4 w-4 rounded border-violet-400 text-violet-600 focus:ring-violet-500"
                />
                <span>Giao cho học sinh làm ngay hôm nay (xuất hiện trong mục Hôm nay học gì)</span>
              </label>
              <span className="text-xs font-semibold text-slate-500">
                {assignQuizToday
                  ? `Hạn nộp: Hôm nay (${todayStr})`
                  : `Hạn nộp: Sau 2 ngày (${addDaysToDateStr(todayStr, 2)})`}
              </span>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setShowQuizAiModal(false);
                  setEditingQuizAssignment(null);
                }}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600"
              >
                Đóng
              </button>
              <button
                type="button"
                disabled={savingQuiz || quizQuestions.length === 0}
                onClick={() => void handleSaveAndAssignQuiz()}
                className="rounded-xl bg-brand-600 px-5 py-2.5 text-xs sm:text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-50"
              >
                {savingQuiz
                  ? 'Đang lưu đề thi...'
                  : editingQuizAssignment
                  ? `Lưu thay đổi (${quizQuestions.length} câu)`
                  : `Lưu & Giao đề thi (${quizQuestions.length} câu)`}
              </button>
            </div>
          </div>
        </ModalDialog>
      )}

      {/* ===================================================================== */}
      {/* MODAL 3: HỌC SINH & GIÁO VIÊN LÀM BÀI TRẮC NGHIỆM TRỰC TIẾP          */}
      {/* ===================================================================== */}
      {activeQuizTask && activeQuizTask.quizQuestions && (() => {
        const existingQuizRec = isStudent
          ? records.find(
              (r) => r.assignmentId === activeQuizTask.id && r.studentUid === user.uid
            )
          : undefined;
        const isQuizConfirmed = existingQuizRec?.instructorStatus === 'confirmed';
        const attemptsCount = Array.isArray(existingQuizRec?.quizAttempts)
          ? existingQuizRec.quizAttempts.length
          : typeof existingQuizRec?.quizScore === 'number'
          ? 1
          : 0;

        return (
          <QuizTakeModal
            title={activeQuizTask.title}
            subject={activeQuizTask.subject || 'Giáo trình'}
            unitTitle={activeQuizTask.unitTitle}
            ttsLang={activeQuizTask.ttsLang}
            questions={activeQuizTask.quizQuestions}
            lessons={lessons}
            srsStates={srsStates}
            todayStr={todayStr}
            isPreviewMode={isInstructorOrOwner}
            isAlreadyConfirmed={isQuizConfirmed}
            existingAttemptsCount={attemptsCount}
            onClose={() => setActiveQuizTask(null)}
            onSubmitQuizResult={async ({
              score,
              total,
              studentNote,
              selectedAnswers,
              updatedSrsPatch,
            }) => {
              const currentTask = activeQuizTask;
              if (Object.keys(updatedSrsPatch).length > 0) {
                try {
                  await saveStudentSrsStates({
                    classId: studyClass.id,
                    studentUid: user.uid,
                    studentName: user.displayName,
                    todayDateStr: todayStr,
                    srsStates: updatedSrsPatch,
                  });
                } catch (srsErr) {
                  console.warn(
                    'Không thể lưu trạng thái SRS khi nộp trắc nghiệm:',
                    srsErr
                  );
                }
              }
              if (isStudent && !isQuizConfirmed) {
                const savedRecord = await submitStudentCompletion({
                  classId: studyClass.id,
                  studentUid: user.uid,
                  studentName: user.displayName,
                  type: 'assignment',
                  assignmentId: currentTask.id,
                  sessionId: currentTask.sessionId ?? null,
                  title: currentTask.title,
                  date: todayStr,
                  studentNote,
                  quizScore: score,
                  quizTotal: total,
                  selectedAnswers,
                  srsStates: updatedSrsPatch,
                });
                setRecords((prev) => [
                  savedRecord,
                  ...prev.filter((r) => r.id !== savedRecord.id),
                ]);
              }
              await loadData({ silent: true });
            }}
          />
        );
      })()}

      {/* Học sinh xem lại lịch sử các lần làm bài kiểm tra */}
      {viewingQuizHistory && studyClass && (
        <SubmissionDetailModal
          record={viewingQuizHistory.record}
          studyClass={studyClass}
          assignment={viewingQuizHistory.quiz}
          lesson={null}
          student={null}
          isInstructorOrOwner={false}
          onClose={() => setViewingQuizHistory(null)}
        />
      )}

      {/* Trạm duyệt ảnh nhanh xuyên suốt giáo trình */}
      {isInstructorOrOwner && reviewingImagesSubject && studyClass && (
        <CurriculumImageReviewModal
          classId={studyClass.id}
          subject={reviewingImagesSubject}
          lessons={lessons}
          onClose={() => setReviewingImagesSubject(null)}
          onSavedLessons={(updatedByLessonId) => {
            setLessons((prev) =>
              prev.map((l) =>
                updatedByLessonId[l.id]
                  ? { ...l, keywords: updatedByLessonId[l.id] }
                  : l
              )
            );
          }}
        />
      )}

      {/* Modal quản lý link tài liệu (PDF, Google Drive, Audio...) của Giáo trình */}
      {isInstructorOrOwner && editingResourceSubject && (
        <CurriculumResourcesModal
          key={editingResourceSubject}
          open={true}
          subject={editingResourceSubject}
          initialResources={getResourcesForSubject(editingResourceSubject)}
          onClose={() => setEditingResourceSubject(null)}
          onSave={(cleaned) =>
            handleSaveCurriculumResources(editingResourceSubject, cleaned)
          }
        />
      )}

      {/* Toast thông báo thành công */}
      {quizSuccessMessage && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2 rounded-2xl bg-emerald-600 px-4 py-3 text-xs sm:text-sm font-bold text-white shadow-xl animate-fade-in">
          <CheckCircle2 className="h-4 w-4" />
          <span>{quizSuccessMessage}</span>
        </div>
      )}
    </div>
  );
}
