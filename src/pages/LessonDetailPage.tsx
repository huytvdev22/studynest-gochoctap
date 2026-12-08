import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileEdit,
  Image as ImageIcon,
  Layers,
  Lock,
  Pencil,
  Plus,
  RotateCw,
  Save,
  Sparkles,
  Target,
  Trash2,
  Turtle,
  Volume2,
  X,
} from 'lucide-react';
import type {
  Assignment,
  ClassMember,
  Lesson,
  LessonKeyword,
  LessonNote,
  SrsCardProgress,
  SupportedTtsLang,
} from '@/types/domain';
import { useAuth } from '@/contexts/AuthContext';
import { useClassContext } from '@/contexts/ClassContext';
import {
  deleteLesson,
  getLessonById,
  getLessonTeacherNote,
  getStudentSrsStates,
  listAssignments,
  listClassMembers,
  listLessons,
  saveAssignment,
  saveLessonWithTeacherNote,
  saveStudentSrsStates,
  submitStudentCompletion,
} from '@/services/studyNestService';
import { formatDateInTimezone, formatVietnameseDate } from '@/lib/date';
import { AssignToDatePopover } from '@/components/study/AssignToDatePopover';
import { ModalDialog } from '@/components/ui/ModalPortal';
import { showAlertDialog } from '@/lib/alertDialog';
import {
  TTS_LANGUAGE_OPTIONS,
  buildFlashcardAiPrompt,
  classifySrsCardBucket,
  inferDefaultTtsLang,
  makeSrsCardKey,
  parseFlashcardAiResponse,
  speakTextWithTts,
} from '@/lib/studyAiAndSrs';
import {
  FlashcardStudyModal,
  SrsStatusBadge,
} from '@/components/study/InteractiveStudyModals';
import { buildDeckCardsFromLessons } from '@/lib/flashcardVerification';
import { FlashcardImagePicker } from '@/components/study/FlashcardImagePicker';
import {
  cleanLessonKeywordForStorage,
  fetchEnglishWordImageSuggestions,
  fetchImageSuggestionsForTerms,
  isSingleEnglishWordEligibleForImage,
  normalizeFlashcardImageUrl,
  type FlashcardImageCandidate,
} from '@/lib/flashcardImageSuggestions';

export function LessonDetailPage() {
  const { lessonId = '' } = useParams<{ lessonId: string }>();
  const { user } = useAuth();
  const { studyClass, role, isInstructorOrOwner, isStudent } = useClassContext();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const studentQueryUid = searchParams.get('student') || '';

  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [allLessons, setAllLessons] = useState<Lesson[]>([]);
  const [students, setStudents] = useState<ClassMember[]>([]);
  const [selectedSrsStudentUid, setSelectedSrsStudentUid] =
    useState<string>(studentQueryUid);
  const [classAssignments, setClassAssignments] = useState<Assignment[]>([]);
  const [teacherNote, setTeacherNote] = useState<LessonNote | null>(null);
  const [noteDraft, setNoteDraft] = useState<string>('');
  const [srsStates, setSrsStates] = useState<Record<string, SrsCardProgress>>(
    {}
  );
  const [showFlashcardPlayer, setShowFlashcardPlayer] =
    useState<boolean>(false);
  const [assignMessage, setAssignMessage] = useState<string | null>(null);
  const [assignDateLink, setAssignDateLink] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [savingNote, setSavingNote] = useState<boolean>(false);

  // State Chỉnh sửa bài học & Flashcard
  const [isEditing, setIsEditing] = useState<boolean>(false);
  const [editSubjectMode, setEditSubjectMode] = useState<'select' | 'custom'>(
    'select'
  );
  const [editUnitMode, setEditUnitMode] = useState<'select' | 'custom'>(
    'select'
  );
  const [editSubject, setEditSubject] = useState<string>('');
  const [editUnitTitle, setEditUnitTitle] = useState<string>('');
  const [editTitle, setEditTitle] = useState<string>('');
  const [editTtsLang, setEditTtsLang] = useState<SupportedTtsLang>('en-US');
  const [editGoal, setEditGoal] = useState<string>('');
  const [editExplanation, setEditExplanation] = useState<string>('');
  const [editResourceUrl, setEditResourceUrl] = useState<string>('');
  const [editKeywords, setEditKeywords] = useState<LessonKeyword[]>([]);
  const [showAiHelperInEdit, setShowAiHelperInEdit] = useState<boolean>(false);
  const [aiRawNotes, setAiRawNotes] = useState<string>('');
  const [aiPastedJson, setAiPastedJson] = useState<string>('');
  const [copiedAiPrompt, setCopiedAiPrompt] = useState<boolean>(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [editImageSuggestions, setEditImageSuggestions] = useState<
    Record<string, FlashcardImageCandidate[]>
  >({});
  const [editImageLoading, setEditImageLoading] = useState<
    Record<string, boolean>
  >({});
  const [editImageFetched, setEditImageFetched] = useState<
    Record<string, boolean>
  >({});
  const [brokenDetailImageUrls, setBrokenDetailImageUrls] = useState<
    Record<string, boolean>
  >({});
  const [lightboxCard, setLightboxCard] = useState<{
    term: string;
    meaning: string;
    imageUrl: string;
  } | null>(null);
  const editKeywordsSectionRef = useRef<HTMLDivElement | null>(null);

  // Xác nhận xóa bài học
  const [showDeleteConfirm, setShowDeleteConfirm] = useState<boolean>(false);
  const [deleting, setDeleting] = useState<boolean>(false);

  const syncEditFormFromLesson = useCallback((les: Lesson) => {
    setEditSubject(les.subject);
    setEditUnitTitle(les.unitTitle || 'Unit 1: First Day');
    setEditTitle(les.title);
    setEditTtsLang(inferDefaultTtsLang(les.subject, les.ttsLang));
    setEditGoal(les.goal || '');
    setEditExplanation(les.explanation || '');
    setEditResourceUrl(les.resourceUrl || '');
    setEditKeywords(
      les.keywords.length > 0
        ? les.keywords
        : [{ term: '', pronunciation: '', meaning: '', example: '' }]
    );
    setEditSubjectMode('select');
    setEditUnitMode('select');
    setEditError(null);
    setEditImageSuggestions({});
    setEditImageLoading({});
    setEditImageFetched({});
  }, []);

  const loadDetail = useCallback(async () => {
    if (!studyClass || !role || !lessonId || !user) return;
    setLoading(true);
    try {
      // 1. Tải thông tin bài học chính
      const les = await getLessonById(studyClass.id, lessonId, role);
      setLesson(les);

      if (!les) {
        return;
      }

      syncEditFormFromLesson(les);

      // 2. Tải danh sách học sinh (nếu là giáo viên), SRS đúng theo học sinh đang theo dõi và nhiệm vụ
      try {
        const [asgs, mems] = await Promise.all([
          listAssignments(studyClass.id, user.uid, role),
          isInstructorOrOwner ? listClassMembers(studyClass.id) : Promise.resolve([]),
        ]);
        setClassAssignments(asgs);

        const studentList = mems.filter((m) => m.role === 'student');
        if (isInstructorOrOwner) {
          setStudents(studentList);
        }

        const preferredUid = selectedSrsStudentUid || studentQueryUid;
        const targetUid = isStudent
          ? user.uid
          : studentList.some((s) => s.uid === preferredUid)
          ? preferredUid
          : studentList[0]?.uid || user.uid;

        if (isInstructorOrOwner && targetUid !== selectedSrsStudentUid) {
          setSelectedSrsStudentUid(targetUid);
        }

        const srs = await getStudentSrsStates(studyClass.id, targetUid);
        setSrsStates(srs);
      } catch (err) {
        console.warn('Lỗi lấy tiến độ SRS/Nhiệm vụ học sinh:', err);
      }

      // 3. Nếu là Người hướng dẫn hoặc Chủ lớp, tải thêm danh sách bài học và ghi chú sư phạm
      if (isInstructorOrOwner) {
        try {
          const [lessonList, note] = await Promise.all([
            listLessons(studyClass.id, role),
            getLessonTeacherNote(studyClass.id, lessonId, role),
          ]);
          setAllLessons(lessonList);
          setTeacherNote(note);
          setNoteDraft(note?.content || '');
        } catch (err) {
          console.warn('Lỗi lấy dữ liệu quản trị bài học:', err);
        }
      }
    } catch (err) {
      console.error('Lỗi khi tải chi tiết bài học:', err);
      setLesson(null);
    } finally {
      setLoading(false);
    }
  }, [
    studyClass,
    role,
    lessonId,
    user,
    isInstructorOrOwner,
    isStudent,
    selectedSrsStudentUid,
    studentQueryUid,
    syncEditFormFromLesson,
  ]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const existingCurriculums = useMemo(() => {
    const set = new Set(allLessons.map((l) => l.subject.trim()).filter(Boolean));
    if (lesson?.subject) set.add(lesson.subject.trim());
    return Array.from(set).sort();
  }, [allLessons, lesson]);

  const existingUnitsForSubject = useMemo(() => {
    const set = new Set(
      allLessons
        .filter((l) => l.subject === editSubject)
        .map((l) => (l.unitTitle || '').trim())
        .filter(Boolean)
    );
    if (editUnitTitle.trim()) set.add(editUnitTitle.trim());
    return Array.from(set);
  }, [allLessons, editSubject, editUnitTitle]);

  if (!studyClass || !user || !role) return null;

  if (loading) {
    return (
      <div className="h-64 animate-pulse rounded-3xl bg-slate-200/70 dark:bg-slate-800/60" />
    );
  }

  if (!lesson) {
    return (
      <div className="rounded-3xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300">
          <BookOpen className="h-6 w-6" />
        </div>
        <h2 className="mt-4 text-lg font-extrabold text-slate-900 dark:text-white">
          Không tìm thấy bài học hoặc bài học chưa được công bố
        </h2>
        <p className="mx-auto mt-2 max-w-md text-xs sm:text-sm text-slate-500 dark:text-slate-400">
          Bài học này có thể đang ở trạng thái Bản nháp hoặc đã được chuyển mục. Nếu bạn là học sinh, hãy nhờ Người hướng dẫn hoặc Chủ lớp kiểm tra và bấm &quot;Công bố cho học sinh&quot; nhé.
        </p>
        <Link
          to={`/app/classes/${studyClass.id}/lessons`}
          className="mt-5 inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-brand-700"
        >
          <ArrowLeft className="h-4 w-4" />
          Quay lại Thư viện bài học
        </Link>
      </div>
    );
  }

  const todayStr = formatDateInTimezone(new Date(), studyClass.timezone);
  const lessonTtsLang = inferDefaultTtsLang(lesson.subject, lesson.ttsLang);

  const handleTogglePublish = async () => {
    const nextStatus = lesson.status === 'published' ? 'draft' : 'published';
    setSavingNote(true);
    try {
      const updated = await saveLessonWithTeacherNote(studyClass.id, user.uid, {
        id: lesson.id,
        subject: lesson.subject,
        unitTitle: lesson.unitTitle,
        ttsLang: lesson.ttsLang,
        title: lesson.title,
        goal: lesson.goal,
        keywords: lesson.keywords,
        explanation: lesson.explanation,
        resourceUrl: lesson.resourceUrl,
        status: nextStatus,
        teacherNoteContent: noteDraft,
      });
      setLesson(updated);
      if (nextStatus === 'draft') {
        syncEditFormFromLesson(updated);
        setIsEditing(true);
      }
    } finally {
      setSavingNote(false);
    }
  };

  const handleSaveEditedLesson = async (publishAfterSave = false) => {
    setEditError(null);
    if (!editSubject.trim() || !editTitle.trim()) {
      setEditError('Vui lòng nhập đầy đủ Tên giáo trình và Tên bài học.');
      return;
    }

    const cleanedKeywords: LessonKeyword[] = editKeywords
      .map((k) => cleanLessonKeywordForStorage(k, editTtsLang))
      .filter((k) => k.term.length > 0 && k.meaning.length > 0);

    setSavingNote(true);
    try {
      const nextStatus = publishAfterSave ? 'published' : lesson.status;
      const updated = await saveLessonWithTeacherNote(studyClass.id, user.uid, {
        id: lesson.id,
        subject: editSubject.trim(),
        unitTitle: editUnitTitle.trim() || 'Unit 1: First Day',
        ttsLang: editTtsLang,
        title: editTitle.trim(),
        goal: editGoal.trim(),
        keywords: cleanedKeywords,
        explanation: editExplanation.trim(),
        resourceUrl: editResourceUrl.trim(),
        status: nextStatus,
        teacherNoteContent: noteDraft,
      });
      setLesson(updated);
      setIsEditing(false);
      setAssignMessage(
        publishAfterSave
          ? 'Đã lưu chỉnh sửa và công bố bài học cho học sinh!'
          : 'Đã lưu cập nhật bài học & bộ thẻ Flashcard!'
      );
      setTimeout(() => setAssignMessage(null), 3500);
      await loadDetail();
    } catch (err: unknown) {
      setEditError(
        err instanceof Error ? err.message : 'Không thể lưu chỉnh sửa bài học.'
      );
    } finally {
      setSavingNote(false);
    }
  };

  const handleCopyEditAiPrompt = async () => {
    const prompt = buildFlashcardAiPrompt({
      subject: editSubject,
      unitTitle: editUnitTitle,
      lessonTitle: editTitle,
      ttsLang: editTtsLang,
      rawNotes: aiRawNotes,
    });
    try {
      await navigator.clipboard.writeText(prompt);
      setCopiedAiPrompt(true);
      setTimeout(() => setCopiedAiPrompt(false), 2500);
    } catch {
      // Ignore
    }
  };

  const loadEditImageSuggestions = async (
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

    setEditImageLoading((prev) => {
      const next = { ...prev };
      for (const term of eligibleTerms) next[term] = true;
      return next;
    });

    try {
      const loaded = await fetchImageSuggestionsForTerms(eligibleTerms, 4);
      setEditImageSuggestions((prev) => ({ ...prev, ...loaded }));
      setEditImageFetched((prev) => {
        const next = { ...prev };
        for (const term of eligibleTerms) next[term] = true;
        return next;
      });
    } finally {
      setEditImageLoading((prev) => {
        const next = { ...prev };
        for (const term of eligibleTerms) next[term] = false;
        return next;
      });
    }
  };

  const loadSingleEditImageSuggestion = async (
    cardTerm: string,
    queryWord?: string
  ) => {
    const termKey = cardTerm.trim().toLowerCase();
    const searchWord = (queryWord || cardTerm).trim().toLowerCase();
    if (!termKey || !searchWord) return;

    setEditImageLoading((prev) => ({ ...prev, [termKey]: true }));
    try {
      const candidates = await fetchEnglishWordImageSuggestions(searchWord);
      setEditImageSuggestions((prev) => {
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
      setEditImageFetched((prev) => ({ ...prev, [termKey]: true }));
    } finally {
      setEditImageLoading((prev) => ({ ...prev, [termKey]: false }));
    }
  };

  const handleParseEditAiJson = () => {
    setEditError(null);
    const parsed = parseFlashcardAiResponse(
      aiPastedJson,
      editSubject,
      editUnitTitle
    );
    if (parsed.error) {
      setEditError(parsed.error);
      return;
    }
    setEditSubject(parsed.subject);
    setEditUnitTitle(parsed.unitTitle);
    setEditTitle(parsed.title);
    setEditTtsLang(parsed.ttsLang);
    if (parsed.goal) setEditGoal(parsed.goal);
    if (parsed.explanation) setEditExplanation(parsed.explanation);
    setEditKeywords(parsed.keywords);
    void loadEditImageSuggestions(parsed.keywords, parsed.ttsLang, false);
  };

  const handleSaveTeacherNote = async () => {
    setSavingNote(true);
    try {
      await saveLessonWithTeacherNote(studyClass.id, user.uid, {
        id: lesson.id,
        subject: lesson.subject,
        unitTitle: lesson.unitTitle,
        ttsLang: lesson.ttsLang,
        title: lesson.title,
        goal: lesson.goal,
        keywords: lesson.keywords,
        explanation: lesson.explanation,
        resourceUrl: lesson.resourceUrl,
        status: lesson.status,
        teacherNoteContent: noteDraft,
      });
      await loadDetail();
    } finally {
      setSavingNote(false);
    }
  };

  const handleAssignFlashcardDeck = async (targetDate: string = todayStr) => {
    setSavingNote(true);
    try {
      const created = await saveAssignment(studyClass.id, user.uid, {
        sessionId: null,
        lessonId: lesson.id,
        title:
          lesson.keywords.length > 0
            ? `Học Flashcard: ${lesson.unitTitle ? `${lesson.unitTitle} - ` : ''}${lesson.title}`
            : `Học bài: ${lesson.title}`,
        description:
          lesson.keywords.length > 0
            ? `Ôn tập ${lesson.keywords.length} thẻ ghi nhớ trong bài "${lesson.title}" (${lesson.subject}).`
            : lesson.goal || `Học bài "${lesson.title}" (${lesson.subject}).`,
        dueDate: targetDate,
        assignedStudentUids: ['ALL'],
        starsReward: 3,
        taskType: lesson.keywords.length > 0 ? 'flashcard' : 'standard',
        subject: lesson.subject,
        unitTitle: lesson.unitTitle,
        ttsLang: lessonTtsLang,
        flashcards: lesson.keywords.map((kw) => ({
          ...kw,
          sourceLessonId: lesson.id,
          sourceSubject: lesson.subject,
          sourceUnitTitle: lesson.unitTitle || 'Chung',
        })),
      });
      setClassAssignments((prev) => [
        ...prev.filter((a) => a.id !== created.id),
        created,
      ]);
      setAssignMessage(
        targetDate === todayStr
          ? 'Đã thêm bài học này vào mục "Hôm nay học gì" của học sinh!'
          : `Đã lên lịch bài học này vào ${formatVietnameseDate(targetDate)}!`
      );
      setAssignDateLink(targetDate);
      setTimeout(() => {
        setAssignMessage(null);
        setAssignDateLink(null);
      }, 5000);
    } finally {
      setSavingNote(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await deleteLesson(studyClass.id, lesson.id);
      navigate(`/app/classes/${studyClass.id}/lessons`);
    } finally {
      setDeleting(false);
      setShowDeleteConfirm(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to={`/app/classes/${studyClass.id}/lessons?curriculum=${encodeURIComponent(
            (lesson.subject || '').trim() || 'Giáo trình chung'
          )}`}
          className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          Quay lại giáo trình {lesson.subject}
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          {lesson.keywords.length > 0 && (
            <button
              type="button"
              onClick={() => setShowFlashcardPlayer(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-brand-700"
            >
              <Layers className="h-4 w-4" />
              Lật thẻ học bài này ({lesson.keywords.length} thẻ)
            </button>
          )}

          {isInstructorOrOwner && (
            <AssignToDatePopover
              todayStr={todayStr}
              isAddedToToday={classAssignments.some(
                (a) => a.lessonId === lesson.id && a.dueDate === todayStr
              )}
              scheduledFutureDates={classAssignments
                .filter((a) => a.lessonId === lesson.id && a.dueDate > todayStr)
                .map((a) => a.dueDate)}
              busy={savingNote}
              size="md"
              primaryLabel="Thêm vào hôm nay"
              addedLabel="Đã thêm hôm nay"
              onAssignToDate={(targetDate) =>
                handleAssignFlashcardDeck(targetDate)
              }
            />
          )}

          {isInstructorOrOwner && (
            <>
              <button
                type="button"
                onClick={() => {
                  syncEditFormFromLesson(lesson);
                  setIsEditing((prev) => !prev);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900"
              >
                <Pencil className="h-3.5 w-3.5" />
                {isEditing ? 'Đóng chỉnh sửa' : 'Chỉnh sửa bài học & Flashcard'}
              </button>

              <button
                type="button"
                disabled={savingNote}
                onClick={() => void handleTogglePublish()}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                  lesson.status === 'published'
                    ? 'border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                    : 'bg-brand-600 text-white hover:bg-brand-700'
                }`}
              >
                {lesson.status === 'published' ? (
                  <>
                    <EyeOff className="h-3.5 w-3.5" /> Chuyển về Bản nháp (Ẩn với học sinh)
                  </>
                ) : (
                  <>
                    <Eye className="h-3.5 w-3.5" /> Công bố cho học sinh
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => setShowDeleteConfirm(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Xóa bài
              </button>
            </>
          )}
        </div>
      </div>

      {assignMessage && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs font-bold text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            {assignMessage}
          </span>
          {assignDateLink && (
            <Link
              to={`/app/classes/${studyClass.id}/sessions?view=calendar&date=${assignDateLink}`}
              className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
            >
              Xem trên Lịch
            </Link>
          )}
        </div>
      )}

      {/* Thanh nhắc khi bài học đang ở Bản nháp hoặc chưa có thẻ Flashcard */}
      {isInstructorOrOwner && !isEditing && lesson.status === 'draft' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50/90 p-4 text-xs sm:text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <div className="font-semibold flex items-center gap-2">
            <FileEdit className="h-4 w-4 shrink-0 text-amber-600" />
            <span>
              Bài học này đang ở trạng thái <strong>Bản nháp</strong> (Học sinh chưa nhìn thấy). Bạn có thể chỉnh sửa nội dung, bổ sung thẻ Flashcard bằng AI rồi bấm Công bố.
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              syncEditFormFromLesson(lesson);
              setIsEditing(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white hover:bg-amber-700"
          >
            <Pencil className="h-3.5 w-3.5" />
            Mở khung chỉnh sửa ngay
          </button>
        </div>
      )}

      {/* Khung Chỉnh sửa bài học & Bộ thẻ Flashcard trực tiếp */}
      {isInstructorOrOwner && isEditing && (
        <section className="rounded-3xl border-2 border-brand-400 bg-white p-6 shadow-md space-y-5 dark:border-brand-700 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4 dark:border-slate-800">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-extrabold text-slate-900 dark:text-white">
                <Pencil className="h-5 w-5 text-brand-600 dark:text-brand-400" />
                Chỉnh sửa Bài học & Bộ thẻ Flashcard
              </h2>
              <p className="text-xs text-slate-500">
                Chọn Giáo trình / Unit từ danh sách có sẵn, cập nhật thẻ Flashcard thủ công hoặc dùng AI.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowAiHelperInEdit((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-violet-100 px-3.5 py-1.5 text-xs font-bold text-violet-800 hover:bg-violet-200 dark:bg-violet-950 dark:text-violet-300"
              >
                <Bot className="h-3.5 w-3.5" />
                {showAiHelperInEdit
                  ? 'Ẩn trợ lý AI'
                  : 'Dùng AI tạo / cập nhật Flashcard'}
              </button>
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {editError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-bold text-rose-800">
              {editError}
            </div>
          )}

          {/* 4 trường: Giáo trình (Droplist), Unit (Droplist), Tên bài học, Loa đọc phát âm */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                Giáo trình / Môn học *
              </label>
              {editSubjectMode === 'select' && existingCurriculums.length > 0 ? (
                <div className="mt-1 flex gap-2">
                  <select
                    value={editSubject}
                    onChange={(e) => {
                      if (e.target.value === '__NEW__') {
                        setEditSubjectMode('custom');
                        setEditSubject('');
                      } else {
                        setEditSubject(e.target.value);
                        setEditTtsLang(inferDefaultTtsLang(e.target.value));
                      }
                    }}
                    className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold dark:border-slate-700 dark:bg-slate-800"
                  >
                    {existingCurriculums.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                    <option value="__NEW__">+ Tạo giáo trình mới...</option>
                  </select>
                </div>
              ) : (
                <div className="mt-1 flex gap-2">
                  <input
                    type="text"
                    value={editSubject}
                    onChange={(e) => {
                      setEditSubject(e.target.value);
                      setEditTtsLang(inferDefaultTtsLang(e.target.value));
                    }}
                    placeholder="Nhập tên giáo trình mới (VD: Everybody Up)..."
                    className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                  {existingCurriculums.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditSubjectMode('select');
                        setEditSubject(existingCurriculums[0]);
                      }}
                      className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100"
                    >
                      Chọn có sẵn
                    </button>
                  )}
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                Unit / Chương
              </label>
              {editUnitMode === 'select' && existingUnitsForSubject.length > 0 ? (
                <div className="mt-1 flex gap-2">
                  <select
                    value={editUnitTitle}
                    onChange={(e) => {
                      if (e.target.value === '__NEW_UNIT__') {
                        setEditUnitMode('custom');
                        setEditUnitTitle('');
                      } else {
                        setEditUnitTitle(e.target.value);
                      }
                    }}
                    className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold dark:border-slate-700 dark:bg-slate-800"
                  >
                    {existingUnitsForSubject.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                    <option value="__NEW_UNIT__">+ Thêm Unit / Chương mới...</option>
                  </select>
                </div>
              ) : (
                <div className="mt-1 flex gap-2">
                  <input
                    type="text"
                    value={editUnitTitle}
                    onChange={(e) => setEditUnitTitle(e.target.value)}
                    placeholder="VD: Unit 1: First Day, Unit 2: Art Class..."
                    className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                  {existingUnitsForSubject.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditUnitMode('select');
                        setEditUnitTitle(existingUnitsForSubject[0]);
                      }}
                      className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100"
                    >
                      Chọn có sẵn
                    </button>
                  )}
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                Tên bài học (Lesson) *
              </label>
              <input
                type="text"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                placeholder="VD: Lesson 1: School Supplies"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                Chế độ Loa đọc phát âm
              </label>
              <select
                value={editTtsLang}
                onChange={(e) =>
                  setEditTtsLang(e.target.value as SupportedTtsLang)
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

          {/* Khối AI hỗ trợ tạo / cập nhật nhanh trong lúc sửa bài */}
          {showAiHelperInEdit && (
            <div className="rounded-2xl border border-violet-200 bg-violet-50/60 p-4 space-y-3 dark:border-violet-900/50 dark:bg-violet-950/20">
              <div>
                <label className="block text-xs font-extrabold text-violet-950 dark:text-violet-200">
                  Bước 1: Nhập ghi chú từ mới / mẫu câu (hoặc để trống nếu gửi kèm ảnh trang sách cho AI)
                </label>
                <textarea
                  rows={2}
                  value={aiRawNotes}
                  onChange={(e) => setAiRawNotes(e.target.value)}
                  placeholder="VD: pen, pencil, eraser, ruler, pencil case, backpack. Mẫu câu: What is it? It's a pen."
                  className="mt-1.5 w-full rounded-xl border border-violet-300 bg-white px-3 py-2 text-xs sm:text-sm dark:border-violet-800 dark:bg-slate-900"
                />
                <div className="mt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => void handleCopyEditAiPrompt()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-violet-700"
                  >
                    {copiedAiPrompt ? (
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
                <label className="block text-xs font-extrabold text-violet-950 dark:text-violet-200">
                  Bước 2: Dán JSON từ AI vào đây để điền bộ thẻ Flashcard & Kiến thức
                </label>
                <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
                  <textarea
                    rows={2}
                    value={aiPastedJson}
                    onChange={(e) => setAiPastedJson(e.target.value)}
                    placeholder='Dán codeblock ```json { "keywords": [...] } ``` vào đây...'
                    className="flex-1 rounded-xl border border-violet-300 bg-white px-3 py-2 font-mono text-xs dark:border-violet-800 dark:bg-slate-900"
                  />
                  <button
                    type="button"
                    onClick={handleParseEditAiJson}
                    className="shrink-0 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900"
                  >
                    Đọc JSON & Điền vào bài
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Danh sách thẻ Flashcard */}
          {(() => {
            const isEnglishEditDeck = editTtsLang.toLowerCase().startsWith('en');
            const eligibleEditKeywords = editKeywords.filter((kw) =>
              isSingleEnglishWordEligibleForImage(kw, editTtsLang)
            );
            const missingImageCount = eligibleEditKeywords.filter(
              (kw) => !normalizeFlashcardImageUrl(kw.imageUrl)
            ).length;
            const totalSelectedEditImages = editKeywords.filter((kw) =>
              Boolean(normalizeFlashcardImageUrl(kw.imageUrl))
            ).length;
            const hasAnyEditSuggestions = eligibleEditKeywords.some((kw) => {
              const list = editImageSuggestions[kw.term.trim().toLowerCase()];
              return Array.isArray(list) && list.length > 0;
            });

            return (
              <div
                ref={editKeywordsSectionRef}
                className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    Bộ thẻ Flashcard trong bài ({editKeywords.length} thẻ)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setEditKeywords((prev) => [
                        ...prev,
                        {
                          term: '',
                          pronunciation: '',
                          meaning: '',
                          example: '',
                          ttsLang: editTtsLang,
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 text-xs font-bold text-brand-700 hover:underline dark:text-brand-400"
                  >
                    <Plus className="h-3.5 w-3.5" /> Thêm thẻ mới
                  </button>
                </div>

                {isEnglishEditDeck && (eligibleEditKeywords.length > 0 || totalSelectedEditImages > 0) && (
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-2.5 text-xs dark:border-slate-700 dark:bg-slate-900">
                    <div className="flex items-center gap-2">
                      <ImageIcon className="h-4 w-4 shrink-0 text-brand-600 dark:text-brand-400" />
                      <span>
                        Ảnh mặt sau: <strong>{totalSelectedEditImages}</strong> đã duyệt
                        {eligibleEditKeywords.length > 0
                          ? ` (tự gợi ý cho ${eligibleEditKeywords.length} thẻ 1 từ)`
                          : ''}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {eligibleEditKeywords.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            void loadEditImageSuggestions(
                              editKeywords,
                              editTtsLang,
                              missingImageCount > 0
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-brand-300 bg-brand-50 px-2.5 py-1 text-xs font-bold text-brand-800 hover:bg-brand-100 dark:border-brand-800 dark:bg-brand-950/50 dark:text-brand-300"
                        >
                          <RotateCw className="h-3.5 w-3.5" />
                          {missingImageCount > 0
                            ? `Tải gợi ý cho ${missingImageCount} thẻ chưa có ảnh`
                            : 'Tải lại gợi ý ảnh'}
                        </button>
                      )}
                      {hasAnyEditSuggestions && missingImageCount > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setEditKeywords((prev) =>
                              prev.map((item) => {
                                if (
                                  !isSingleEnglishWordEligibleForImage(
                                    item,
                                    editTtsLang
                                  ) ||
                                  normalizeFlashcardImageUrl(item.imageUrl)
                                ) {
                                  return item;
                                }
                                const list =
                                  editImageSuggestions[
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
                      {totalSelectedEditImages > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setEditKeywords((prev) =>
                              prev.map((item) => ({ ...item, imageUrl: '' }))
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

                <div className="mt-3 space-y-2.5 max-h-[32rem] overflow-y-auto pr-1">
                  {editKeywords.map((kw, index) => {
                    const termKey = kw.term.trim().toLowerCase();
                    const cardEligible = isSingleEnglishWordEligibleForImage(
                      kw,
                      editTtsLang
                    );
                    const showImagePicker =
                      isEnglishEditDeck ||
                      Boolean(normalizeFlashcardImageUrl(kw.imageUrl));

                    return (
                      <div
                        key={index}
                        className="rounded-xl border border-slate-200/80 bg-white p-2.5 dark:border-slate-700 dark:bg-slate-900"
                      >
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 items-start">
                          <input
                            type="text"
                            placeholder="Mặt trước (Từ mới / Mẫu câu)"
                            value={kw.term}
                            onChange={(e) =>
                              setEditKeywords((prev) =>
                                prev.map((item, i) =>
                                  i === index
                                    ? { ...item, term: e.target.value }
                                    : item
                                )
                              )
                            }
                            className="sm:col-span-3 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold dark:border-slate-700 dark:bg-slate-800"
                          />
                          <input
                            type="text"
                            placeholder="Phiên âm (IPA/Pinyin)"
                            value={kw.pronunciation || ''}
                            onChange={(e) =>
                              setEditKeywords((prev) =>
                                prev.map((item, i) =>
                                  i === index
                                    ? { ...item, pronunciation: e.target.value }
                                    : item
                                )
                              )
                            }
                            className="sm:col-span-2 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-mono dark:border-slate-700 dark:bg-slate-800"
                          />
                          <input
                            type="text"
                            placeholder="Mặt sau (Nghĩa TV / Đáp án)"
                            value={kw.meaning}
                            onChange={(e) =>
                              setEditKeywords((prev) =>
                                prev.map((item, i) =>
                                  i === index
                                    ? { ...item, meaning: e.target.value }
                                    : item
                                )
                              )
                            }
                            className="sm:col-span-3 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                          />
                          <input
                            type="text"
                            placeholder="Câu ví dụ / Ghi chú"
                            value={kw.example}
                            onChange={(e) =>
                              setEditKeywords((prev) =>
                                prev.map((item, i) =>
                                  i === index
                                    ? { ...item, example: e.target.value }
                                    : item
                                )
                              )
                            }
                            className="sm:col-span-3 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                          />
                          <div className="sm:col-span-1 flex items-center justify-end gap-1">
                            {editTtsLang && kw.term && (
                              <button
                                type="button"
                                onClick={() =>
                                  speakTextWithTts(kw.term, editTtsLang, false)
                                }
                                title="Nghe thử"
                                className="rounded-lg p-1.5 text-brand-600 hover:bg-brand-50 dark:text-brand-400 dark:hover:bg-brand-950/40"
                              >
                                <Volume2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setEditKeywords((prev) =>
                                  prev.filter((_, i) => i !== index)
                                )
                              }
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
                            isEnglishDeck={isEnglishEditDeck}
                            selectedImageUrl={kw.imageUrl}
                            isSkipped={Boolean(kw.imageSkipped)}
                            suggestions={editImageSuggestions[termKey]}
                            loading={Boolean(editImageLoading[termKey])}
                            hasFetched={Boolean(editImageFetched[termKey])}
                            onSelectImage={(url) =>
                              setEditKeywords((prev) =>
                                prev.map((item, i) =>
                                  i === index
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
                              setEditKeywords((prev) =>
                                prev.map((item, i) =>
                                  i === index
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
                              loadSingleEditImageSuggestion(kw.term, customQuery)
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

          {/* Mục tiêu & Nội dung giải thích ngữ pháp */}
          <div className="space-y-3">
            <div>
              <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                <Target className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
                Mục tiêu bài học
              </label>
              <input
                type="text"
                value={editGoal}
                onChange={(e) => setEditGoal(e.target.value)}
                placeholder="VD: Thuộc 6 đồ dùng học tập và mẫu câu hỏi đáp What is it?"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                <BookOpen className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
                Hướng dẫn & Ghi chú ngữ pháp / kiến thức chi tiết
              </label>
              <textarea
                rows={4}
                value={editExplanation}
                onChange={(e) => setEditExplanation(e.target.value)}
                placeholder="Nhập tóm tắt ngữ pháp, mẫu câu quan trọng hoặc hướng dẫn làm bài cho học sinh..."
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setIsEditing(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={savingNote}
              onClick={() => void handleSaveEditedLesson(false)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900"
            >
              <Save className="h-3.5 w-3.5" />
              Lưu thay đổi
            </button>
            {lesson.status === 'draft' && (
              <button
                type="button"
                disabled={savingNote}
                onClick={() => void handleSaveEditedLesson(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-brand-700"
              >
                <Eye className="h-3.5 w-3.5" />
                Lưu & Công bố cho học sinh
              </button>
            )}
          </div>
        </section>
      )}

      {/* Cảnh báo bài học ở dạng bản nháp cho giáo viên */}
      {isInstructorOrOwner && lesson.status === 'draft' && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs sm:text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              Bài học này đang ở trạng thái <strong>Bản nháp</strong>. Học sinh trong lớp chưa thể nhìn thấy hoặc vào học bài này.
            </span>
          </div>
          <button
            type="button"
            disabled={savingNote}
            onClick={() => void handleTogglePublish()}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-brand-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-brand-700"
          >
            <Eye className="h-3.5 w-3.5" /> Công bố cho học sinh ngay
          </button>
        </div>
      )}

      {/* Nội dung bài học chính */}
      <article className="rounded-3xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm space-y-6 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-lg bg-slate-100 px-3 py-1 text-xs font-extrabold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              Giáo trình: {lesson.subject}
            </span>
            {lesson.unitTitle && (
              <span className="rounded-lg bg-violet-100 px-3 py-1 text-xs font-extrabold text-violet-800 dark:bg-violet-950 dark:text-violet-300">
                {lesson.unitTitle}
              </span>
            )}
            {lessonTtsLang && (
              <span className="inline-flex items-center gap-1 rounded-lg bg-sky-100 px-2.5 py-1 text-xs font-bold text-sky-800 dark:bg-sky-950 dark:text-sky-300">
                <Volume2 className="h-3.5 w-3.5" /> Phát âm: {lessonTtsLang}
              </span>
            )}
            {isInstructorOrOwner && (
              <span
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold ${
                  lesson.status === 'published'
                    ? 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                }`}
              >
                {lesson.status === 'published' ? (
                  <>
                    <Eye className="h-3.5 w-3.5" /> Đã công bố
                  </>
                ) : (
                  <>
                    <EyeOff className="h-3.5 w-3.5" /> Bản nháp (Đang ẩn với học sinh)
                  </>
                )}
              </span>
            )}
          </div>

          <h1 className="mt-3 text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white leading-snug">
            {lesson.title}
          </h1>

          {lesson.goal && (
            <div className="mt-4 rounded-2xl border border-brand-200/80 bg-brand-50/40 p-4 text-sm sm:text-base text-brand-950 dark:border-brand-900/50 dark:bg-brand-950/30 dark:text-brand-200">
              <strong className="inline-flex items-center gap-1.5 font-bold">
                <Target className="h-4 w-4 text-brand-700 dark:text-brand-300" />
                Mục tiêu bài học:
              </strong>{' '}
              {lesson.goal}
            </div>
          )}
        </div>

        {/* Bộ thẻ Flashcards (Từ mới / Mẫu câu / Khái niệm) */}
        {lesson.keywords.length > 0 && (
          <section aria-labelledby="lesson-keywords-heading">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2
                id="lesson-keywords-heading"
                className="flex items-center gap-2 text-base sm:text-lg font-extrabold text-slate-900 dark:text-white"
              >
                <Sparkles className="h-5 w-5 text-amber-500" />
                Bộ thẻ Flashcard cần nhớ ({lesson.keywords.length} thẻ)
              </h2>

              <div className="flex flex-wrap items-center gap-2">
                {isInstructorOrOwner && students.length > 0 && (
                  <select
                    aria-label="Xem tiến độ SRS theo học sinh"
                    value={selectedSrsStudentUid}
                    onChange={(e) => {
                      const nextUid = e.target.value;
                      setSelectedSrsStudentUid(nextUid);
                      const nextParams = new URLSearchParams(searchParams);
                      if (nextUid) {
                        nextParams.set('student', nextUid);
                      } else {
                        nextParams.delete('student');
                      }
                      setSearchParams(nextParams, { replace: true });
                    }}
                    className="rounded-xl border border-brand-300 bg-brand-50/70 px-3 py-1.5 text-xs font-bold text-brand-900 dark:border-brand-800 dark:bg-brand-950/40 dark:text-brand-200"
                  >
                    {students.map((st) => (
                      <option key={st.uid} value={st.uid}>
                        Học sinh: {st.displayName}
                      </option>
                    ))}
                  </select>
                )}

                <button
                  type="button"
                  onClick={() => setShowFlashcardPlayer(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-brand-700"
                >
                  <Layers className="h-3.5 w-3.5" />
                  Mở chế độ Lật thẻ &amp; Tự đánh giá
                </button>
              </div>
            </div>

            {isInstructorOrOwner &&
              !isEditing &&
              (() => {
                const unreviewedImageCount = lesson.keywords.filter(
                  (kw) =>
                    isSingleEnglishWordEligibleForImage(kw, lessonTtsLang) &&
                    !normalizeFlashcardImageUrl(kw.imageUrl) &&
                    kw.imageSkipped !== true
                ).length;

                if (unreviewedImageCount === 0) return null;

                return (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-amber-200 bg-amber-50/75 px-4 py-3 text-xs text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                    <div className="flex items-center gap-2">
                      <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                      <span>
                        Bài học này còn{' '}
                        <strong>{unreviewedImageCount} thẻ tiếng Anh 1 từ</strong>{' '}
                        chưa xác nhận ảnh minh họa mặt sau.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        syncEditFormFromLesson(lesson);
                        setIsEditing(true);
                        void loadEditImageSuggestions(
                          lesson.keywords,
                          inferDefaultTtsLang(lesson.subject, lesson.ttsLang),
                          true
                        );
                        setTimeout(() => {
                          editKeywordsSectionRef.current?.scrollIntoView({
                            behavior: 'smooth',
                            block: 'start',
                          });
                        }, 120);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700"
                    >
                      <ImageIcon className="h-3.5 w-3.5" />
                      Vào duyệt ảnh cho bài này
                    </button>
                  </div>
                );
              })()}

            <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
              {lesson.keywords.map((kw, idx) => {
                const key = makeSrsCardKey(lesson.id, kw.term);
                const srs = srsStates[key];
                const bucket = classifySrsCardBucket(srs, todayStr);
                const cardLang =
                  kw.ttsLang !== undefined ? kw.ttsLang : lessonTtsLang;
                const safeImgUrl = normalizeFlashcardImageUrl(kw.imageUrl);
                const showCardImg =
                  Boolean(safeImgUrl) && !brokenDetailImageUrls[safeImgUrl];

                const borderClass =
                  bucket === 'struggling'
                    ? 'border-rose-300 bg-rose-50/40 dark:border-rose-900/60 dark:bg-rose-950/20'
                    : bucket === 'due_soon'
                    ? 'border-amber-300 bg-amber-50/40 dark:border-amber-900/60 dark:bg-amber-950/20'
                    : bucket === 'mastered'
                    ? 'border-emerald-300 bg-white dark:border-emerald-900/60 dark:bg-slate-900'
                    : 'border-slate-200/90 bg-white dark:border-slate-800 dark:bg-slate-900/60';

                return (
                  <div
                    key={idx}
                    className={`rounded-2xl border ${borderClass} p-4 space-y-2 transition shadow-2xs`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div
                          lang={cardLang || undefined}
                          className="text-base font-extrabold text-brand-700 dark:text-brand-400"
                        >
                          {kw.term}
                        </div>
                        {kw.pronunciation && (
                          <div className="text-xs font-mono text-slate-500">
                            {kw.pronunciation}
                          </div>
                        )}
                      </div>

                      <SrsStatusBadge
                        bucket={bucket}
                        nextReviewDate={srs?.nextReviewDate}
                      />
                    </div>

                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-2">
                        {cardLang && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                speakTextWithTts(kw.term, cardLang, false)
                              }
                              className="inline-flex items-center gap-1 rounded-lg bg-brand-100 px-2.5 py-1 text-xs font-bold text-brand-800 hover:bg-brand-200 dark:bg-brand-950 dark:text-brand-300"
                            >
                              <Volume2 className="h-3.5 w-3.5" /> Nghe phát âm
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                speakTextWithTts(kw.term, cardLang, true)
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                            >
                              <Turtle className="h-3.5 w-3.5" /> Đọc chậm
                            </button>
                          </div>
                        )}

                        <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                          {kw.meaning}
                        </p>
                      </div>

                      {showCardImg && (
                        <button
                          type="button"
                          onClick={() =>
                            setLightboxCard({
                              term: kw.term,
                              meaning: kw.meaning,
                              imageUrl: safeImgUrl,
                            })
                          }
                          title="Bấm để xem ảnh minh họa lớn"
                          className="h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-2xs hover:scale-105 transition dark:border-slate-700"
                        >
                          <img
                            src={safeImgUrl}
                            alt={kw.meaning}
                            referrerPolicy="no-referrer"
                            loading="lazy"
                            onError={() =>
                              setBrokenDetailImageUrls((prev) => ({
                                ...prev,
                                [safeImgUrl]: true,
                              }))
                            }
                            className="h-full w-full object-contain"
                          />
                        </button>
                      )}
                    </div>

                    {kw.example && (
                      <p className="rounded-xl bg-white p-2.5 text-xs text-slate-600 border border-slate-200/60 dark:bg-slate-900 dark:border-slate-700 dark:text-slate-300">
                        <strong>Ví dụ / Ghi chú:</strong> {kw.example}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Nội dung giải thích chi tiết */}
        <section aria-labelledby="lesson-explanation-heading">
          <h2
            id="lesson-explanation-heading"
            className="flex items-center gap-2 text-base sm:text-lg font-extrabold text-slate-900 dark:text-white"
          >
            <BookOpen className="h-5 w-5 text-brand-600 dark:text-brand-400" />
            Hướng dẫn & Ghi chú ngữ pháp / kiến thức
          </h2>
          <div className="mt-3 whitespace-pre-line rounded-2xl border border-slate-200/80 bg-slate-50/50 p-5 text-base leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-800/30 dark:text-slate-200">
            {lesson.explanation || 'Chưa có nội dung giải thích chi tiết.'}
          </div>
        </section>

        {lesson.resourceUrl && (
          <div className="flex items-center justify-between rounded-2xl border border-sky-200 bg-sky-50/70 p-4 dark:border-sky-900/50 dark:bg-sky-950/30">
            <div>
              <div className="text-sm font-bold text-slate-900 dark:text-white">
                Tài liệu tham khảo / Phiếu bài tập PDF
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-400 truncate max-w-md">
                {lesson.resourceUrl}
              </div>
            </div>
            <a
              href={lesson.resourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-bold text-white hover:bg-sky-700"
            >
              Mở tài liệu <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        )}
      </article>

      {/* Khu vực Ghi chú riêng chỉ dành cho Owner / Instructor */}
      {isInstructorOrOwner && (
        <section className="rounded-3xl border border-amber-300 bg-amber-50/80 p-6 shadow-xs dark:border-amber-900/60 dark:bg-amber-950/30">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Lock className="h-5 w-5 text-amber-700 dark:text-amber-400" />
              <h2 className="text-base font-extrabold text-amber-950 dark:text-amber-200">
                Ghi chú sư phạm riêng tư (Chỉ Người hướng dẫn & Chủ lớp thấy)
              </h2>
            </div>
            <span className="rounded-md bg-amber-200/80 px-2 py-0.5 text-[11px] font-bold text-amber-950">
              Bảo mật bởi Firestore Rules
            </span>
          </div>

          <textarea
            rows={3}
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            placeholder="Nhập ghi chú phương pháp kèm, lỗi học sinh hay gặp..."
            className="mt-3 w-full rounded-2xl border border-amber-300 bg-white p-3.5 text-sm text-slate-900 dark:border-amber-800 dark:bg-slate-900 dark:text-white"
          />

          <div className="mt-3 flex items-center justify-between">
            <span className="text-xs text-amber-800 dark:text-amber-300">
              {teacherNote ? 'Đã lưu trong lessonNotes' : 'Chưa có ghi chú riêng'}
            </span>
            <button
              type="button"
              disabled={savingNote}
              onClick={() => void handleSaveTeacherNote()}
              className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50"
            >
              {savingNote ? 'Đang lưu...' : 'Cập nhật ghi chú giáo viên'}
            </button>
          </div>
        </section>
      )}

      {/* Modal học Flashcard tương tác */}
      {showFlashcardPlayer && (
        <FlashcardStudyModal
          title={lesson.title}
          cards={lesson.keywords.map((kw) => ({
            lessonId: lesson.id,
            subject: lesson.subject,
            unitTitle: lesson.unitTitle || 'Chung',
            keyword: kw,
            ttsLang: kw.ttsLang !== undefined ? kw.ttsLang : lessonTtsLang,
          }))}
          srsStates={srsStates}
          todayStr={todayStr}
          distractorPool={buildDeckCardsFromLessons(allLessons)}
          onClose={() => setShowFlashcardPlayer(false)}
          onSaveProgress={async ({ updatedSrsPatch, summaryNote }) => {
            try {
              const targetUid = isStudent
                ? user.uid
                : selectedSrsStudentUid || user.uid;
              const targetName = isStudent
                ? user.displayName
                : students.find((s) => s.uid === targetUid)?.displayName ||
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
                const matchingAssignment = classAssignments.find(
                  (a) => a.lessonId === lesson.id
                );
                await submitStudentCompletion({
                  classId: studyClass.id,
                  studentUid: user.uid,
                  studentName: user.displayName,
                  type: 'assignment',
                  assignmentId: matchingAssignment ? matchingAssignment.id : null,
                  sessionId: matchingAssignment?.sessionId || null,
                  title:
                    matchingAssignment?.title ||
                    `Học bài: ${lesson.title}`,
                  date: todayStr,
                  studentNote: summaryNote,
                  srsStates: updatedSrsPatch,
                });
                setAssignMessage(
                  'Đã lưu kết quả ôn tập và ghi nhận hoàn thành bài học thành công!'
                );
                try {
                  const refreshed = await listAssignments(
                    studyClass.id,
                    user.uid,
                    role
                  );
                  setClassAssignments(refreshed);
                } catch {
                  // ignore
                }
              }
            } catch (err) {
              console.error('Lỗi khi lưu kết quả ôn tập:', err);
              showAlertDialog(
                'Không thể lưu kết quả học tập. Vui lòng kiểm tra lại kết nối mạng!'
              );
            }
          }}
        />
      )}

      {lightboxCard && (
        <ModalDialog
          open={true}
          onClose={() => setLightboxCard(null)}
          closedBy="closerequest"
          ariaLabel={`Xem ảnh minh họa: ${lightboxCard.term}`}
          className="max-w-sm"
        >
          <div className="w-full rounded-3xl border border-slate-200 bg-white p-4 shadow-2xl dark:border-slate-800 dark:bg-slate-900 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                  {lightboxCard.term}
                </div>
                <div className="text-xs font-semibold text-brand-700 dark:text-brand-400 truncate">
                  {lightboxCard.meaning}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLightboxCard(null)}
                aria-label="Đóng xem ảnh"
                className="rounded-xl border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex h-64 w-full items-center justify-center rounded-2xl border border-slate-200 bg-white p-3">
              <img
                src={lightboxCard.imageUrl}
                alt={lightboxCard.meaning}
                referrerPolicy="no-referrer"
                className="h-full w-full object-contain"
              />
            </div>
          </div>
        </ModalDialog>
      )}

      {showDeleteConfirm && (
        <ModalDialog
          open={showDeleteConfirm}
          onClose={() => {
            if (!deleting) setShowDeleteConfirm(false);
          }}
          closedBy={deleting ? 'none' : 'closerequest'}
          ariaLabel="Xác nhận xóa bài học"
          className="max-w-md"
        >
          <div className="w-full rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900 space-y-4">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-rose-100 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
                  <AlertTriangle className="h-6 w-6" />
                </div>
                <div>
                  <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                    Xác nhận xóa bài học?
                  </h2>
                  <p className="text-xs text-slate-500">
                    Hành động này không thể hoàn tác sau khi thực hiện.
                  </p>
                </div>
              </div>

              <div className="rounded-2xl border border-rose-200/80 bg-rose-50/60 p-4 text-xs text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200 leading-relaxed">
                Bạn có chắc chắn muốn xóa bài học{' '}
                <strong>"{lesson.title}"</strong> thuộc giáo trình{' '}
                <strong>{lesson.subject}</strong> ({lesson.unitTitle}) không?
                {lesson.keywords.length > 0 && (
                  <span className="block mt-1 font-bold">
                    Toàn bộ {lesson.keywords.length} thẻ Flashcard trong bài học này sẽ bị xóa vĩnh viễn.
                  </span>
                )}
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setShowDeleteConfirm(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Hủy bỏ
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => void handleDelete()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50 shadow-xs"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {deleting ? 'Đang xóa bài học...' : 'Xác nhận xóa'}
                </button>
              </div>
            </div>
        </ModalDialog>
      )}
    </div>
  );
}
