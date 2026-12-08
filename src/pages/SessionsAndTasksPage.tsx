import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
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
import {
  FlashcardStudyModal,
  QuizTakeModal,
  type StudyDeckCard,
} from '@/components/study/InteractiveStudyModals';
import { buildDeckCardsFromLessons } from '@/lib/flashcardVerification';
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

export function SessionsAndTasksPage() {
  const { user } = useAuth();
  const { studyClass, role, isInstructorOrOwner, isStudent } = useClassContext();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialDateParam = searchParams.get('date') || '';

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

  // Luyện tập Flashcard / Trắc nghiệm
  const [activeFlashcardTask, setActiveFlashcardTask] =
    useState<Assignment | null>(null);
  const [activeQuizTask, setActiveQuizTask] = useState<Assignment | null>(null);

  // Ôn tập bộ từ SRS đến hạn (từ Lịch - không cần gắn Assignment)
  const [activeSrsPractice, setActiveSrsPractice] = useState<{
    title: string;
    cards: StudyDeckCard[];
  } | null>(null);

  const loadAll = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!studyClass || !user || !role) return;
      if (!options?.silent) {
        setLoading(true);
      }
      try {
        const [asg, rec, les, mems, scheds, exs] = await Promise.all([
          listAssignments(studyClass.id, user.uid, role),
          listLearningRecords(studyClass.id, user.uid, role, 250),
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

  // Xóa param ?view=list/calendar cũ trên URL nếu có (chỉ còn chế độ Lịch học tập)
  useEffect(() => {
    if (searchParams.has('view')) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('view');
      setSearchParams(nextParams, { replace: true });
    }
  }, [searchParams, setSearchParams]);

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

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
            Lịch &amp; Nhiệm vụ học tập
          </h1>
          <p className="text-xs text-slate-500">
            Theo dõi từ mới đến hạn theo đường cong quên lãng, lên lịch bài học &amp; Flashcard vào từng ngày cụ thể.
          </p>
        </div>

        {isInstructorOrOwner && (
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

      {/* Lịch học tập (Calendar View) */}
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
                const savedRecord = await submitStudentCompletion({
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
                setRecords((prev) => [
                  savedRecord,
                  ...prev.filter((r) => r.id !== savedRecord.id),
                ]);
              }
              await loadAll({ silent: true });
            }}
          />
        );
      })()}
    </div>
  );
}
