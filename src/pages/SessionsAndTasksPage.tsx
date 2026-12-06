import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  BookOpen,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Edit3,
  Eye,
  Layers,
  List,
  Plus,
  Send,
  Star,
  Trash2,
} from 'lucide-react';
import type {
  Assignment,
  ClassMember,
  LearningRecord,
  Lesson,
  ScheduleException,
  ScheduleItem,
  SrsCardProgress,
} from '@/types/domain';
import { useAuth } from '@/contexts/AuthContext';
import { useClassContext } from '@/contexts/ClassContext';
import {
  confirmOrReviewLearningRecord,
  deleteAssignment,
  deleteScheduleException,
  getStudentSrsStates,
  listAssignments,
  listClassMembers,
  listLearningRecords,
  listLessons,
  listScheduleExceptions,
  listSchedules,
  rescheduleStudentSrsCards,
  saveAssignment,
  saveScheduleException,
  saveStudentSrsStates,
  submitStudentCompletion,
  updateAssignmentDueDate,
} from '@/services/studyNestService';
import { showAlertDialog } from '@/lib/alertDialog';
import {
  formatDateInTimezone,
  formatVietnameseDate,
  isValidDateString,
} from '@/lib/date';
import { EmptyState, UserAvatar } from '@/components/ui/ThemeBadges';
import {
  FlashcardStudyModal,
  QuizTakeModal,
  type StudyDeckCard,
} from '@/components/study/InteractiveStudyModals';
import { buildDeckCardsFromLessons } from '@/lib/flashcardVerification';
import { SubmissionDetailModal } from '@/components/study/SubmissionDetailModal';
import {
  ScheduleStudyModal,
  type ScheduleModalTab,
  type ScheduleStudySubmitPayload,
} from '@/components/study/ScheduleStudyModal';
import { StudyCalendarView } from '@/components/study/StudyCalendarView';
import {
  makeDailySrsReviewRecordId,
  resolveAssignmentCardMeta,
  summarizeDailySrsStates,
  type CalendarSrsCardItem,
} from '@/lib/studyCalendar';

type PageTabMode = 'calendar' | 'list';

export function SessionsAndTasksPage() {
  const { user } = useAuth();
  const { studyClass, role, isInstructorOrOwner, isStudent } = useClassContext();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialViewParam = searchParams.get('view');
  const initialDateParam = searchParams.get('date') || '';

  const [pageTab, setPageTab] = useState<PageTabMode>(
    initialViewParam === 'list' ? 'list' : 'calendar'
  );

  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [records, setRecords] = useState<LearningRecord[]>([]);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [students, setStudents] = useState<ClassMember[]>([]);
  const [schedules, setSchedules] = useState<ScheduleItem[]>([]);
  const [exceptions, setExceptions] = useState<ScheduleException[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  // Tiến độ SRS: học sinh xem của chính mình; giáo viên xem theo học sinh được chọn (có cache)
  const [selectedStudentUid, setSelectedStudentUid] = useState<string | null>(
    null
  );
  const [srsByStudent, setSrsByStudent] = useState<
    Record<string, Record<string, SrsCardProgress>>
  >({});
  const [loadingStudentSrs, setLoadingStudentSrs] = useState<boolean>(false);

  // Modal lên lịch học / Flashcard / Nhiệm vụ
  const [scheduleModalState, setScheduleModalState] = useState<{
    open: boolean;
    dateStr: string;
    tab: ScheduleModalTab;
    cardKeys: string[];
  }>({
    open: false,
    dateStr: '',
    tab: 'lesson',
    cardKeys: [],
  });

  // Đổi ngày nhanh trong chế độ Danh sách
  const [editingDateTaskId, setEditingDateTaskId] = useState<string | null>(null);
  const [editingDateDraft, setEditingDateDraft] = useState<string>('');

  // Học sinh nộp bài & Luyện tập
  const [studentNotes, setStudentNotes] = useState<Record<string, string>>({});
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [activeFlashcardTask, setActiveFlashcardTask] =
    useState<Assignment | null>(null);
  const [activeQuizTask, setActiveQuizTask] = useState<Assignment | null>(null);

  // Ôn tập bộ từ SRS đến hạn (từ Lịch - không cần gắn Assignment)
  const [activeSrsPractice, setActiveSrsPractice] = useState<{
    title: string;
    cards: StudyDeckCard[];
  } | null>(null);

  // Xem chi tiết bài làm của học sinh
  const [viewingRecord, setViewingRecord] = useState<LearningRecord | null>(null);
  const [viewingTask, setViewingTask] = useState<Assignment | null>(null);
  const [viewingStudent, setViewingStudent] = useState<ClassMember | null>(null);

  const viewingLesson = viewingTask?.lessonId
    ? lessons.find((l) => l.id === viewingTask.lessonId)
    : viewingRecord
    ? lessons.find((l) =>
        viewingRecord.title.toLowerCase().includes(l.title.toLowerCase())
      )
    : null;

  const loadAll = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!studyClass || !user || !role) return;
      if (!options?.silent) {
        setLoading(true);
      }
      try {
        const [asg, rec, les, mems, scheds, exs] = await Promise.all([
          listAssignments(studyClass.id, user.uid, role),
          listLearningRecords(studyClass.id, user.uid, role, 120),
          listLessons(studyClass.id, role),
          listClassMembers(studyClass.id),
          listSchedules(studyClass.id),
          listScheduleExceptions(studyClass.id),
        ]);

        const activeStudents = mems.filter((m) => m.role === 'student');
        setAssignments(asg);
        setRecords(rec);
        setLessons(les);
        setStudents(activeStudents);
        setSchedules(scheds);
        setExceptions(exs);

        const targetSrsUid =
          role === 'student'
            ? user.uid
            : selectedStudentUid &&
              activeStudents.some((s) => s.uid === selectedStudentUid)
            ? selectedStudentUid
            : activeStudents[0]?.uid || null;

        if (role !== 'student' && targetSrsUid !== selectedStudentUid) {
          setSelectedStudentUid(targetSrsUid);
        }

        if (targetSrsUid) {
          const srsMap = await getStudentSrsStates(studyClass.id, targetSrsUid);
          setSrsByStudent((prev) => ({
            ...prev,
            [targetSrsUid]: srsMap,
          }));
        }
      } finally {
        if (!options?.silent) {
          setLoading(false);
        }
      }
    },
    [studyClass, user, role, selectedStudentUid]
  );

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Đồng bộ tab nếu URL query param thay đổi từ bên ngoài (VD: bấm link từ Dashboard)
  useEffect(() => {
    const viewParam = searchParams.get('view');
    if (viewParam === 'list') {
      setPageTab('list');
    } else if (viewParam === 'calendar') {
      setPageTab('calendar');
    }
  }, [searchParams]);

  // Khi giáo viên đổi học sinh trên sidebar Lịch -> tải SRS của học sinh đó nếu chưa có trong cache
  const handleSelectStudent = async (uid: string | null) => {
    setSelectedStudentUid(uid);
    if (!studyClass || !uid || srsByStudent[uid]) return;
    setLoadingStudentSrs(true);
    try {
      const map = await getStudentSrsStates(studyClass.id, uid);
      setSrsByStudent((prev) => ({ ...prev, [uid]: map }));
    } finally {
      setLoadingStudentSrs(false);
    }
  };

  const activeSrsUid = isStudent ? user?.uid || null : selectedStudentUid;
  const activeSrsStates = useMemo(
    () => (activeSrsUid ? srsByStudent[activeSrsUid] || {} : {}),
    [activeSrsUid, srsByStudent]
  );

  if (!studyClass || !user || !role) return null;

  if (loading) {
    return (
      <div className="space-y-4">
        {[1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-28 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/60"
          />
        ))}
      </div>
    );
  }

  const today = formatDateInTimezone(new Date(), studyClass.timezone);
  const validInitialDate = isValidDateString(initialDateParam)
    ? initialDateParam
    : today;

  const handleSwitchTab = (nextTab: PageTabMode) => {
    setPageTab(nextTab);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('view', nextTab);
    setSearchParams(nextParams, { replace: true });
  };

  const handleCreateScheduledTask = async (
    payload: ScheduleStudySubmitPayload
  ) => {
    const saved = await saveAssignment(studyClass.id, user.uid, {
      sessionId: null,
      lessonId: payload.lessonId,
      title: payload.title,
      description: payload.description,
      dueDate: payload.dueDate,
      assignedStudentUids: payload.assignedStudentUids,
      starsReward: payload.starsReward,
      taskType: payload.taskType,
      subject: payload.subject,
      unitTitle: payload.unitTitle,
      ttsLang: payload.ttsLang,
      flashcards: payload.flashcards,
    });
    setAssignments((prev) =>
      [...prev.filter((a) => a.id !== saved.id), saved].sort((a, b) =>
        a.dueDate.localeCompare(b.dueDate)
      )
    );
  };

  const handleRescheduleAssignment = async (
    assignmentId: string,
    newDueDate: string
  ) => {
    if (!isValidDateString(newDueDate)) return;
    // Cập nhật lạc quan trên giao diện trước
    const previous = assignments;
    setAssignments((prev) =>
      prev
        .map((a) => (a.id === assignmentId ? { ...a, dueDate: newDueDate } : a))
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    );
    try {
      await updateAssignmentDueDate(studyClass.id, assignmentId, newDueDate);
    } catch (err) {
      console.error('Lỗi đổi ngày nhiệm vụ:', err);
      setAssignments(previous);
      showAlertDialog('Không thể đổi ngày nhiệm vụ. Vui lòng thử lại!');
    }
  };

  const handleDeleteTask = async (assignmentId: string) => {
    await deleteAssignment(studyClass.id, assignmentId);
    setAssignments((prev) => prev.filter((a) => a.id !== assignmentId));
  };

  const handleRescheduleSrsCards = async (
    cardKeys: string[],
    newDateStr: string
  ) => {
    if (!activeSrsUid || cardKeys.length === 0 || !isValidDateString(newDateStr)) {
      return;
    }
    try {
      const updatedMap = await rescheduleStudentSrsCards({
        classId: studyClass.id,
        studentUid: activeSrsUid,
        cardKeys,
        newNextReviewDate: newDateStr,
      });
      setSrsByStudent((prev) => ({
        ...prev,
        [activeSrsUid]: updatedMap,
      }));
    } catch (err) {
      console.error('Lỗi dời lịch ôn SRS:', err);
      showAlertDialog('Không thể dời ngày hẹn ôn thẻ SRS. Vui lòng thử lại!');
    }
  };

  const handleToggleDayOff = async (
    dateStr: string,
    existing?: ScheduleException
  ) => {
    try {
      if (existing?.isDayOff) {
        await deleteScheduleException(studyClass.id, existing.id);
        setExceptions((prev) => prev.filter((e) => e.id !== existing.id));
      } else {
        const saved = await saveScheduleException(studyClass.id, user.uid, {
          date: dateStr,
          reason: 'Ngày nghỉ linh hoạt',
          isDayOff: true,
        });
        setExceptions((prev) => [
          ...prev.filter((e) => e.id !== saved.id),
          saved,
        ]);
      }
    } catch (err) {
      console.error('Lỗi cập nhật ngày nghỉ:', err);
      showAlertDialog('Không thể cập nhật trạng thái ngày nghỉ.');
    }
  };

  const handleOpenPracticeSrsCards = (
    cards: CalendarSrsCardItem[],
    title: string
  ) => {
    if (cards.length === 0) return;
    setActiveSrsPractice({
      title,
      cards: cards.map((c) => ({
        lessonId: c.lessonId,
        subject: c.subject,
        unitTitle: c.unitTitle,
        keyword: c.keyword,
        ttsLang: c.ttsLang,
      })),
    });
  };

  const handleStudentSubmit = async (task: Assignment) => {
    setSubmittingId(task.id);
    try {
      await submitStudentCompletion({
        classId: studyClass.id,
        studentUid: user.uid,
        studentName: user.displayName,
        type: 'assignment',
        assignmentId: task.id,
        sessionId: task.sessionId,
        title: task.title,
        date: today,
        studentNote:
          studentNotes[task.id]?.trim() || 'Em đã hoàn thành nhiệm vụ ạ!',
      });
      await loadAll();
    } catch (err) {
      console.error('Lỗi khi nộp bài:', err);
      showAlertDialog(
        'Không thể gửi báo cáo hoàn thành. Vui lòng kiểm tra lại kết nối mạng!'
      );
    } finally {
      setSubmittingId(null);
    }
  };

  const handleQuickConfirmTask = async (
    task: Assignment,
    student: { uid: string; displayName: string },
    existingRec?: LearningRecord
  ) => {
    const recId = existingRec?.id || `${task.id}_${student.uid}`;
    setSubmittingId(recId);
    try {
      await confirmOrReviewLearningRecord({
        classId: studyClass.id,
        instructorUid: user.uid,
        recordId: recId,
        studentUid: student.uid,
        studentName: student.displayName,
        type: 'assignment',
        assignmentId: task.id,
        sessionId: task.sessionId,
        title: task.title,
        date: existingRec?.date || today,
        instructorStatus: 'confirmed',
        starsAwarded: task.starsReward,
        instructorComment: 'Đã kiểm tra bài làm, hoàn thành rất tốt!',
      });
      await loadAll();
    } catch (err) {
      console.error('Lỗi khi duyệt bài:', err);
      showAlertDialog('Không thể xác nhận bài nộp. Vui lòng thử lại!');
    } finally {
      setSubmittingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header + Bộ chuyển đổi chế độ Lịch học tập / Danh sách nhiệm vụ */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
            Lịch &amp; Nhiệm vụ học tập
          </h1>
          <p className="text-xs text-slate-500">
            Theo dõi từ mới đến hạn theo đường cong quên lãng, lên lịch bài học &amp; Flashcard vào từng ngày cụ thể.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-700 dark:bg-slate-800/80">
            <button
              type="button"
              onClick={() => handleSwitchTab('calendar')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                pageTab === 'calendar'
                  ? 'bg-white text-brand-700 shadow-2xs dark:bg-slate-900 dark:text-brand-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
              }`}
            >
              <CalendarDays className="h-3.5 w-3.5" />
              Lịch học tập
            </button>
            <button
              type="button"
              onClick={() => handleSwitchTab('list')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                pageTab === 'list'
                  ? 'bg-white text-brand-700 shadow-2xs dark:bg-slate-900 dark:text-brand-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
              }`}
            >
              <List className="h-3.5 w-3.5" />
              Danh sách ({assignments.length})
            </button>
          </div>

          {isInstructorOrOwner && pageTab === 'list' && (
            <button
              type="button"
              onClick={() =>
                setScheduleModalState({
                  open: true,
                  dateStr: today,
                  tab: 'lesson',
                  cardKeys: [],
                })
              }
              className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2 text-xs sm:text-sm font-bold text-white shadow-xs hover:bg-brand-700"
            >
              <Plus className="h-4 w-4" />
              Lên lịch / Giao nhiệm vụ
            </button>
          )}
        </div>
      </div>

      {/* CHẾ ĐỘ 1: LỊCH HỌC TẬP (Calendar View) */}
      {pageTab === 'calendar' ? (
        <StudyCalendarView
          todayStr={today}
          initialDate={validInitialDate}
          viewerRole={role}
          viewerUid={user.uid}
          isInstructorOrOwner={isInstructorOrOwner}
          students={students}
          selectedStudentUid={selectedStudentUid}
          onSelectStudentUid={(uid) => void handleSelectStudent(uid)}
          loadingStudentSrs={loadingStudentSrs}
          assignments={assignments}
          records={records}
          lessons={lessons}
          srsStates={activeSrsStates}
          exceptions={exceptions}
          schedules={schedules}
          onOpenScheduleModal={({ dateStr, tab = 'lesson', cardKeys = [] }) =>
            setScheduleModalState({
              open: true,
              dateStr,
              tab,
              cardKeys,
            })
          }
          onRescheduleAssignment={handleRescheduleAssignment}
          onDeleteAssignment={handleDeleteTask}
          onOpenFlashcardTask={(task) => setActiveFlashcardTask(task)}
          onOpenQuizTask={(task) => setActiveQuizTask(task)}
          onPracticeSrsCards={handleOpenPracticeSrsCards}
          onRescheduleSrsCards={handleRescheduleSrsCards}
          onToggleDayOff={handleToggleDayOff}
        />
      ) : (
        /* CHẾ ĐỘ 2: DANH SÁCH NHIỆM VỤ & BÀI TẬP (giữ đầy đủ tính năng cũ + đổi ngày nhanh) */
        <section className="space-y-4">
          {assignments.length === 0 ? (
            <EmptyState
              icon={<Star className="h-6 w-6" />}
              title="Chưa có nhiệm vụ nào"
              description="Người hướng dẫn có thể lên lịch bài học, bộ thẻ Flashcard hoặc bài tập ngắn theo từng ngày cụ thể."
            />
          ) : (
            <div className="space-y-4">
              {assignments.map((task) => {
                const taskRecords = records.filter(
                  (r) => r.assignmentId === task.id
                );
                const myRecord = taskRecords.find(
                  (r) => r.studentUid === user.uid
                );
                const isEditingDate = editingDateTaskId === task.id;

                return (
                  <div
                    key={task.id}
                    className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          {task.taskType === 'flashcard' && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-brand-100 px-2.5 py-0.5 text-xs font-extrabold text-brand-900 dark:bg-brand-950 dark:text-brand-300">
                              <Layers className="h-3.5 w-3.5" />
                              Thẻ Flashcard ({task.flashcards?.length || 0} thẻ)
                            </span>
                          )}
                          {task.taskType === 'quiz' && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-violet-100 px-2.5 py-0.5 text-xs font-extrabold text-violet-900 dark:bg-violet-950 dark:text-violet-300">
                              <ClipboardCheck className="h-3.5 w-3.5" />
                              Bài kiểm tra ({task.quizQuestions?.length || 0} câu)
                            </span>
                          )}
                          {task.subject && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                              <BookOpen className="h-3 w-3 text-slate-500" />
                              {task.subject}
                              {task.unitTitle ? ` • ${task.unitTitle}` : ''}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2.5 py-0.5 text-xs font-extrabold text-amber-900 dark:bg-amber-950 dark:text-amber-300">
                            <Star className="h-3 w-3 fill-amber-400 text-amber-500" />
                            Thưởng {task.starsReward} sao
                          </span>
                          <span className="text-xs text-slate-500">
                            Ngày: {formatVietnameseDate(task.dueDate, false)}
                          </span>
                          <span className="text-xs text-slate-500">
                            • Giao cho:{' '}
                            {task.assignedStudentUids.includes('ALL')
                              ? 'Cả lớp'
                              : `${task.assignedStudentUids.length} học sinh`}
                          </span>
                        </div>

                        <h3 className="mt-2 text-base font-extrabold text-slate-900 dark:text-white">
                          {task.title}
                        </h3>
                        {task.description && (
                          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                            {task.description}
                          </p>
                        )}

                        {isInstructorOrOwner && isEditingDate && (
                          <div className="mt-2.5 inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2 dark:border-slate-700 dark:bg-slate-800">
                            <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                              Đổi sang ngày:
                            </span>
                            <input
                              type="date"
                              value={editingDateDraft}
                              onChange={(e) => setEditingDateDraft(e.target.value)}
                              className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-600 dark:bg-slate-900"
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                if (!editingDateDraft) return;
                                await handleRescheduleAssignment(
                                  task.id,
                                  editingDateDraft
                                );
                                setEditingDateTaskId(null);
                              }}
                              className="rounded-lg bg-brand-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-brand-700"
                            >
                              Lưu
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingDateTaskId(null)}
                              className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-white"
                            >
                              Hủy
                            </button>
                          </div>
                        )}

                        {task.taskType === 'flashcard' &&
                          (task.flashcards?.length || 0) > 0 && (
                            <div className="mt-2">
                              <button
                                type="button"
                                onClick={() => setActiveFlashcardTask(task)}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-brand-700"
                              >
                                <Layers className="h-3.5 w-3.5" />
                                Vào học bộ Flashcard ({task.flashcards?.length} thẻ)
                              </button>
                            </div>
                          )}
                        {task.taskType === 'quiz' &&
                          (task.quizQuestions?.length || 0) > 0 && (
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setActiveQuizTask(task)}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-violet-700"
                              >
                                <ClipboardCheck className="h-3.5 w-3.5" />
                                {myRecord
                                  ? `Làm lại trắc nghiệm (${task.quizQuestions?.length} câu)`
                                  : `Làm bài trắc nghiệm (${task.quizQuestions?.length} câu)`}
                              </button>
                              {isStudent && myRecord && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setViewingRecord(myRecord);
                                    setViewingTask(task);
                                    setViewingStudent(null);
                                  }}
                                  className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                                >
                                  <Eye className="h-3.5 w-3.5" />
                                  Xem lại bài làm
                                  {myRecord.quizAttempts && myRecord.quizAttempts.length > 1
                                    ? ` (${myRecord.quizAttempts.length} lần)`
                                    : ''}
                                </button>
                              )}
                            </div>
                          )}
                      </div>

                      {isInstructorOrOwner && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              if (isEditingDate) {
                                setEditingDateTaskId(null);
                              } else {
                                setEditingDateTaskId(task.id);
                                setEditingDateDraft(task.dueDate);
                              }
                            }}
                            title="Đổi ngày thực hiện"
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                          >
                            <CalendarClock className="h-3.5 w-3.5" />
                            Đổi ngày
                          </button>
                          {task.taskType === 'quiz' && (
                            <Link
                              to={`/app/classes/${studyClass.id}/lessons`}
                              className="inline-flex items-center gap-1 rounded-lg border border-violet-300 bg-white px-2.5 py-1 text-xs font-bold text-violet-700 hover:bg-violet-50 dark:border-violet-800 dark:bg-slate-900 dark:text-violet-300 shadow-2xs"
                              title="Chỉnh sửa câu hỏi, đáp án đề thi trong Thư viện"
                            >
                              <Edit3 className="h-3 w-3" />
                              Sửa đề thi
                            </Link>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleDeleteTask(task.id)}
                            aria-label={`Xóa nhiệm vụ ${task.title}`}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Khu vực nộp bài cho Học sinh */}
                    {isStudent && (
                      <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800">
                        {myRecord?.instructorStatus === 'confirmed' ? (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-50 p-3 text-xs font-bold text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
                            <span className="inline-flex items-center gap-1.5">
                              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                              Đã được xác nhận hoàn thành (+{myRecord.starsAwarded} sao)
                            </span>
                            {myRecord.instructorComment && (
                              <span>Nhận xét: “{myRecord.instructorComment}”</span>
                            )}
                          </div>
                        ) : (
                          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                            <input
                              type="text"
                              aria-label="Ghi chú hoàn thành của em"
                              value={
                                studentNotes[task.id] ?? myRecord?.studentNote ?? ''
                              }
                              onChange={(e) =>
                                setStudentNotes((prev) => ({
                                  ...prev,
                                  [task.id]: e.target.value,
                                }))
                              }
                              placeholder="Nhập ghi chú kết quả làm bài của em..."
                              className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm dark:border-slate-700 dark:bg-slate-800"
                            />
                            <button
                              type="button"
                              disabled={submittingId === task.id}
                              onClick={() => void handleStudentSubmit(task)}
                              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-bold text-white hover:bg-brand-700 disabled:opacity-50"
                            >
                              <Send className="h-3.5 w-3.5" />
                              {myRecord?.studentStatus === 'submitted'
                                ? 'Cập nhật báo cáo (Đang chờ duyệt)'
                                : 'Đánh dấu đã làm xong'}
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Khu vực theo dõi & xác nhận theo từng học sinh cho Instructor/Owner */}
                    {isInstructorOrOwner && (
                      <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800">
                        <div className="text-xs font-bold text-slate-500 mb-2">
                          Tiến độ theo học sinh:
                        </div>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {students
                            .filter(
                              (st) =>
                                task.assignedStudentUids.includes('ALL') ||
                                task.assignedStudentUids.includes(st.uid)
                            )
                            .map((st) => {
                              const rec = taskRecords.find(
                                (r) => r.studentUid === st.uid
                              );
                              const confirmed =
                                rec?.instructorStatus === 'confirmed';
                              const submitted = rec?.studentStatus === 'submitted';

                              return (
                                <div
                                  key={st.uid}
                                  className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 text-xs transition ${
                                    confirmed
                                      ? 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                                      : submitted
                                      ? 'border-amber-200 bg-amber-50/40 dark:border-amber-900/50 dark:bg-amber-950/20'
                                      : 'border-slate-200/80 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-800/40'
                                  }`}
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <UserAvatar
                                      name={st.displayName}
                                      avatarUrl={
                                        st.avatarUrl ||
                                        (st.uid === user.uid ? user.photoURL : '')
                                      }
                                      size="sm"
                                    />
                                    <div className="min-w-0">
                                      <div className="font-bold text-slate-900 dark:text-white truncate">
                                        {st.displayName}
                                      </div>
                                      <div className="text-[11px] text-slate-500 flex items-center gap-1.5 flex-wrap">
                                        {confirmed ? (
                                          <span className="inline-flex items-center gap-1 font-bold text-emerald-700 dark:text-emerald-400">
                                            <CheckCircle2 className="h-3 w-3" />
                                            Đã xác nhận (+{rec?.starsAwarded} sao)
                                            {typeof rec?.quizScore === 'number' &&
                                              typeof rec?.quizTotal === 'number' && (
                                                <span className="text-violet-600 dark:text-violet-400">
                                                  • Điểm: {rec.quizScore}/{rec.quizTotal}
                                                </span>
                                              )}
                                          </span>
                                        ) : submitted ? (
                                          <span className="inline-flex items-center gap-1 font-bold text-amber-700 dark:text-amber-400">
                                            <Clock className="h-3 w-3" />
                                            Đã nộp (Chờ duyệt)
                                            {typeof rec?.quizScore === 'number' &&
                                              typeof rec?.quizTotal === 'number' && (
                                                <span>
                                                  • {rec.quizScore}/{rec.quizTotal} câu đúng
                                                </span>
                                              )}
                                          </span>
                                        ) : (
                                          <span className="text-slate-400 font-medium">
                                            Chưa nộp bài
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-1.5 shrink-0">
                                    {rec && (submitted || confirmed) && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setViewingRecord(rec);
                                          setViewingTask(task);
                                          setViewingStudent(st);
                                        }}
                                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-bold text-slate-700 shadow-2xs hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 transition"
                                        title="Xem chi tiết bài làm, câu hỏi, điểm số hoặc bộ thẻ Flashcard"
                                      >
                                        <Eye className="h-3 w-3" />
                                        <span>Xem bài</span>
                                      </button>
                                    )}

                                    {submitted && !confirmed && rec && (
                                      <button
                                        type="button"
                                        disabled={
                                          submittingId === `${task.id}_${st.uid}`
                                        }
                                        onClick={() =>
                                          void handleQuickConfirmTask(task, st, rec)
                                        }
                                        className="inline-flex items-center gap-1 shrink-0 rounded-lg bg-brand-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-brand-700 transition shadow-2xs disabled:opacity-50"
                                        title="Xác nhận hoàn thành và tặng sao cho học sinh"
                                      >
                                        <Star className="h-3 w-3 fill-amber-300 text-amber-300" />
                                        <span>
                                          {submittingId === `${task.id}_${st.uid}`
                                            ? 'Đang lưu...'
                                            : `Xác nhận +${task.starsReward} sao`}
                                        </span>
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Modal Lên lịch học tập & Flashcard cho một ngày cụ thể */}
      {isInstructorOrOwner && scheduleModalState.open && (
        <ScheduleStudyModal
          key={`${scheduleModalState.dateStr}-${scheduleModalState.tab}-${scheduleModalState.cardKeys.length}`}
          open={scheduleModalState.open}
          initialDate={scheduleModalState.dateStr || today}
          initialTab={scheduleModalState.tab}
          initialSelectedCardKeys={scheduleModalState.cardKeys}
          todayStr={today}
          lessons={lessons}
          students={students}
          srsStates={activeSrsStates}
          defaultStudentUid={null}
          onClose={() =>
            setScheduleModalState((prev) => ({ ...prev, open: false }))
          }
          onSubmit={handleCreateScheduledTask}
        />
      )}

      {/* Modal luyện tập Flashcard được giao (Assignment) */}
      {activeFlashcardTask && activeFlashcardTask.flashcards && (
        <FlashcardStudyModal
          title={activeFlashcardTask.title}
          cards={activeFlashcardTask.flashcards.map((kw) => {
            const meta = resolveAssignmentCardMeta(kw, activeFlashcardTask);
            return {
              lessonId: meta.lessonId,
              subject: meta.subject,
              unitTitle: meta.unitTitle,
              keyword: kw,
              ttsLang: meta.ttsLang,
            };
          })}
          srsStates={activeSrsStates}
          todayStr={today}
          distractorPool={buildDeckCardsFromLessons(lessons)}
          onClose={() => setActiveFlashcardTask(null)}
          onSaveProgress={async ({ updatedSrsPatch, summaryNote }) => {
            const currentTask = activeFlashcardTask;
            setActiveFlashcardTask(null);
            const targetUid = isStudent ? user.uid : activeSrsUid || user.uid;
            const targetName = isStudent
              ? user.displayName
              : students.find((s) => s.uid === targetUid)?.displayName ||
                user.displayName;
            const merged = await saveStudentSrsStates({
              classId: studyClass.id,
              studentUid: targetUid,
              studentName: targetName,
              todayDateStr: today,
              srsStates: updatedSrsPatch,
            });
            setSrsByStudent((prev) => ({ ...prev, [targetUid]: merged }));
            if (isStudent) {
              await submitStudentCompletion({
                classId: studyClass.id,
                studentUid: user.uid,
                studentName: user.displayName,
                type: 'assignment',
                assignmentId: currentTask.id,
                sessionId: currentTask.sessionId,
                title: currentTask.title,
                date: today,
                studentNote: summaryNote,
                srsStates: updatedSrsPatch,
              });
            }
            await loadAll({ silent: true });
          }}
        />
      )}

      {/* Modal ôn tập tự do bộ từ SRS đến hạn / ôn sớm từ Lịch */}
      {activeSrsPractice && (
        <FlashcardStudyModal
          title={activeSrsPractice.title}
          cards={activeSrsPractice.cards}
          srsStates={activeSrsStates}
          todayStr={today}
          distractorPool={buildDeckCardsFromLessons(lessons)}
          onClose={() => setActiveSrsPractice(null)}
          onSaveProgress={async ({ updatedSrsPatch, summaryNote }) => {
            setActiveSrsPractice(null);
            const targetUid = isStudent ? user.uid : activeSrsUid || user.uid;
            const targetName = isStudent
              ? user.displayName
              : students.find((s) => s.uid === targetUid)?.displayName ||
                user.displayName;
            const merged = await saveStudentSrsStates({
              classId: studyClass.id,
              studentUid: targetUid,
              studentName: targetName,
              todayDateStr: today,
              srsStates: updatedSrsPatch,
            });
            setSrsByStudent((prev) => ({ ...prev, [targetUid]: merged }));

            // Nếu học sinh ôn thẻ đến hạn từ Lịch hôm nay -> đồng bộ cộng dồn vào phiếu báo cáo ngày hôm nay
            if (isStudent) {
              const dailyRecordId = makeDailySrsReviewRecordId(today, user.uid);
              const existingDaily = records.find((r) => r.id === dailyRecordId);
              if (existingDaily?.instructorStatus !== 'confirmed') {
                const dailyStats = summarizeDailySrsStates(merged, today);
                await submitStudentCompletion({
                  classId: studyClass.id,
                  studentUid: user.uid,
                  studentName: user.displayName,
                  type: 'session',
                  assignmentId: null,
                  sessionId: null,
                  customRecordId: dailyRecordId,
                  title: `Ôn tập từ mới đến hạn (${formatVietnameseDate(today, false)})`,
                  date: today,
                  studentNote:
                    dailyStats.total > 0 ? dailyStats.summaryNote : summaryNote,
                  srsStates:
                    dailyStats.total > 0
                      ? dailyStats.reviewedSrsPatch
                      : updatedSrsPatch,
                });
                await loadAll({ silent: true });
              }
            }
          }}
        />
      )}

      {/* Modal làm Bài kiểm tra Trắc nghiệm được giao */}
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
            srsStates={activeSrsStates}
            todayStr={today}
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
              const targetUid = isStudent ? user.uid : activeSrsUid || user.uid;
              const targetName = isStudent
                ? user.displayName
                : students.find((s) => s.uid === targetUid)?.displayName ||
                  user.displayName;
              if (Object.keys(updatedSrsPatch).length > 0) {
                try {
                  const merged = await saveStudentSrsStates({
                    classId: studyClass.id,
                    studentUid: targetUid,
                    studentName: targetName,
                    todayDateStr: today,
                    srsStates: updatedSrsPatch,
                  });
                  setSrsByStudent((prev) => ({ ...prev, [targetUid]: merged }));
                } catch (srsErr) {
                  console.warn(
                    'Không thể lưu trạng thái SRS khi nộp trắc nghiệm:',
                    srsErr
                  );
                }
              }
              if (isStudent && !isQuizConfirmed) {
                await submitStudentCompletion({
                  classId: studyClass.id,
                  studentUid: user.uid,
                  studentName: user.displayName,
                  type: 'assignment',
                  assignmentId: currentTask.id,
                  sessionId: currentTask.sessionId ?? null,
                  title: currentTask.title,
                  date: today,
                  studentNote,
                  quizScore: score,
                  quizTotal: total,
                  selectedAnswers,
                  srsStates: updatedSrsPatch,
                });
              }
              await loadAll({ silent: true });
            }}
          />
        );
      })()}

      {/* Modal xem chi tiết bài làm học sinh */}
      {viewingRecord && studyClass && (
        <SubmissionDetailModal
          record={viewingRecord}
          studyClass={studyClass}
          assignment={viewingTask}
          lesson={viewingLesson}
          student={viewingStudent}
          isInstructorOrOwner={isInstructorOrOwner}
          onClose={() => {
            setViewingRecord(null);
            setViewingTask(null);
            setViewingStudent(null);
          }}
          onConfirm={async (rec, stars, comment) => {
            setSubmittingId(rec.id);
            try {
              await confirmOrReviewLearningRecord({
                classId: studyClass.id,
                instructorUid: user.uid,
                recordId: rec.id,
                studentUid: rec.studentUid,
                studentName: rec.studentName,
                type: rec.type,
                assignmentId: rec.assignmentId,
                sessionId: rec.sessionId,
                title: rec.title,
                date: rec.date,
                instructorStatus: 'confirmed',
                starsAwarded: stars,
                instructorComment: comment,
              });
              await loadAll();
              setViewingRecord(null);
              setViewingTask(null);
              setViewingStudent(null);
            } finally {
              setSubmittingId(null);
            }
          }}
          onStudentSrsUpdated={(sUid, updatedSrs) => {
            setSrsByStudent((prev) => ({ ...prev, [sUid]: updatedSrs }));
            void loadAll();
          }}
          isConfirming={submittingId === viewingRecord.id}
        />
      )}
    </div>
  );
}
