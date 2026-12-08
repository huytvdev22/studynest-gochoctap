import { useEffect, useState } from 'react';
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Eye,
  EyeOff,
  Layers,
  RotateCcw,
  Sparkles,
  Star,
  Turtle,
  Volume2,
  X,
  XCircle,
} from 'lucide-react';
import { ModalDialog } from '@/components/ui/ModalPortal';
import { UserAvatar } from '@/components/ui/ThemeBadges';
import type {
  Assignment,
  ClassMember,
  LearningRecord,
  Lesson,
  QuizAttemptRecord,
  QuizQuestion,
  SrsCardProgress,
  StudyClass,
} from '@/types/domain';
import { formatVietnameseDate, getTodayAndTomorrow } from '@/lib/date';
import {
  classifySrsCardBucket,
  computeNextSrsState,
  inferDefaultTtsLang,
  speakTextWithTts,
} from '@/lib/studyAiAndSrs';
import { buildSubmissionFlashcardEntries } from '@/lib/studyCalendar';
import {
  getStudentSrsStates,
  overrideStudentSrsCardByInstructor,
} from '@/services/studyNestService';
import { SrsStatusBadge } from '@/components/study/InteractiveStudyModals';

interface SubmissionDetailModalProps {
  record: LearningRecord;
  studyClass: StudyClass;
  assignment?: Assignment | null;
  lesson?: Lesson | null;
  student?: ClassMember | null;
  isInstructorOrOwner: boolean;
  onClose: () => void;
  onConfirm?: (
    record: LearningRecord,
    stars: number,
    comment: string
  ) => Promise<void>;
  onStudentSrsUpdated?: (
    studentUid: string,
    updatedSrs: Record<string, SrsCardProgress>
  ) => void;
  isConfirming?: boolean;
}

export function SubmissionDetailModal({
  record,
  studyClass,
  assignment,
  lesson,
  student,
  isInstructorOrOwner,
  onClose,
  onConfirm,
  onStudentSrsUpdated,
  isConfirming = false,
}: SubmissionDetailModalProps) {
  const defaultStars =
    record.starsAwarded > 0
      ? record.starsAwarded
      : assignment?.starsReward || (record.id.startsWith('daily_review_') ? 2 : 3);
  const [stars, setStars] = useState<number>(defaultStars);
  const [comment, setComment] = useState<string>(
    record.instructorComment || 'Làm bài rất tốt, tiếp tục phát huy nhé!'
  );
  const [studentSrs, setStudentSrs] = useState<Record<string, SrsCardProgress>>({});
  const [loadingSrs, setLoadingSrs] = useState<boolean>(false);
  const [oralHideMeaning, setOralHideMeaning] = useState<boolean>(false);
  const [overridingKey, setOverridingKey] = useState<string | null>(null);
  const [overrideError, setOverrideError] = useState<string | null>(null);
  const [overriddenOriginals, setOverriddenOriginals] = useState<
    Record<string, SrsCardProgress | undefined>
  >({});
  const [localCardOverrides, setLocalCardOverrides] = useState<
    Record<string, SrsCardProgress | null>
  >({});

  const { today } = getTodayAndTomorrow(new Date(), studyClass.timezone);

  const isFlashcard =
    assignment?.taskType === 'flashcard' ||
    record.id.startsWith('daily_review_') ||
    record.title.toLowerCase().includes('flashcard') ||
    record.studentNote.toLowerCase().includes('flashcard') ||
    record.studentNote.toLowerCase().includes('thẻ');

  const isQuiz =
    assignment?.taskType === 'quiz' ||
    typeof record.quizScore === 'number' ||
    record.title.toLowerCase().includes('trắc nghiệm') ||
    record.title.toLowerCase().includes('quiz');

  const ttsLang =
    assignment?.ttsLang ||
    lesson?.ttsLang ||
    inferDefaultTtsLang(assignment?.subject || lesson?.subject || '');

  // Dựng danh sách thẻ Flashcard từ assignment/lesson hoặc tự động tổng hợp từ SRS đã ôn trong ngày
  const flashcardEntries = isFlashcard
    ? buildSubmissionFlashcardEntries({
        record,
        assignment,
        lesson,
        studentSrs,
        defaultTtsLang: ttsLang,
      })
    : [];

  // Lấy danh sách câu hỏi trắc nghiệm từ assignment
  const quizQuestions: QuizQuestion[] = assignment?.quizQuestions || [];

  // Danh sách các lần làm bài (tương thích cả bản ghi cũ chưa có quizAttempts)
  const quizAttempts: QuizAttemptRecord[] =
    Array.isArray(record.quizAttempts) && record.quizAttempts.length > 0
      ? record.quizAttempts
      : typeof record.quizScore === 'number'
      ? [
          {
            attemptNumber: 1,
            submittedAt:
              record.submittedAt?.toDate?.()?.toISOString() ||
              `${record.date}T00:00:00.000Z`,
            date: record.date,
            score: record.quizScore,
            total: record.quizTotal || quizQuestions.length || 1,
            selectedAnswers: record.selectedAnswers || {},
          },
        ]
      : [];

  const [selectedAttemptIdx, setSelectedAttemptIdx] = useState<number>(
    Math.max(0, quizAttempts.length - 1)
  );
  const [quizQuestionFilter, setQuizQuestionFilter] = useState<'all' | 'wrong'>(
    'all'
  );

  // Load SRS của học sinh này nếu là bài Flashcard
  useEffect(() => {
    if (!isFlashcard || !record.studentUid || !studyClass.id) return;
    let isCancelled = false;
    setLoadingSrs(true);

    getStudentSrsStates(studyClass.id, record.studentUid)
      .then((data) => {
        if (!isCancelled) {
          setStudentSrs(data);
        }
      })
      .catch((err) => {
        console.error('Lỗi khi tải dữ liệu SRS của học sinh:', err);
      })
      .finally(() => {
        if (!isCancelled) setLoadingSrs(false);
      });

    return () => {
      isCancelled = true;
    };
  }, [isFlashcard, record.studentUid, studyClass.id]);

  const isPending = record.instructorStatus === 'unverified';

  const activeAttempt =
    quizAttempts[selectedAttemptIdx] || quizAttempts[quizAttempts.length - 1];
  const activeSelectedAnswers = activeAttempt?.selectedAnswers || {};
  const hasRecordedSelections = Object.keys(activeSelectedAnswers).length > 0;

  // Tính tỷ lệ điểm Quiz theo lần đang xem
  const quizScore = activeAttempt ? activeAttempt.score : record.quizScore;
  const quizTotal =
    activeAttempt?.total || record.quizTotal || quizQuestions.length;
  const quizPercentage =
    typeof quizScore === 'number' && quizTotal > 0
      ? Math.round((quizScore / quizTotal) * 100)
      : null;

  const wrongQuestionsCount = hasRecordedSelections
    ? quizQuestions.filter((q) => {
        const chosen = activeSelectedAnswers[q.id];
        return chosen === undefined || chosen !== q.correctIndex;
      }).length
    : 0;

  const displayedQuizQuestions =
    quizQuestionFilter === 'wrong' && hasRecordedSelections
      ? quizQuestions.filter((q) => {
          const chosen = activeSelectedAnswers[q.id];
          return chosen === undefined || chosen !== q.correctIndex;
        })
      : quizQuestions;

  const formatAttemptTime = (iso: string) => {
    try {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return '';
      return new Intl.DateTimeFormat('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
        day: '2-digit',
        month: '2-digit',
      }).format(d);
    } catch {
      return '';
    }
  };

  return (
    <ModalDialog
      open={true}
      onClose={onClose}
      closedBy="closerequest"
      ariaLabel={`Chi tiết bài nộp: ${record.studentName}`}
      className="max-w-3xl"
    >
      <div className="relative flex flex-col w-full max-h-[90dvh] rounded-3xl bg-white dark:bg-slate-900 shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
          {/* Header Modal */}
          <div className="flex items-start justify-between border-b border-slate-200 bg-slate-50/80 px-6 py-5 dark:border-slate-800 dark:bg-slate-850/80">
            <div className="flex items-center gap-3">
              <UserAvatar
                name={record.studentName}
                avatarUrl={student?.avatarUrl}
                size="md"
              />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                    {record.studentName}
                  </h2>
                  {isFlashcard ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-brand-100 px-2.5 py-0.5 text-xs font-bold text-brand-800 dark:bg-brand-950 dark:text-brand-300">
                      <Layers className="h-3 w-3" />
                      Bộ Flashcard
                    </span>
                  ) : isQuiz ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-2.5 py-0.5 text-xs font-bold text-violet-800 dark:bg-violet-950 dark:text-violet-300">
                      <ClipboardCheck className="h-3 w-3" />
                      Trắc nghiệm
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2.5 py-0.5 text-xs font-bold text-sky-800 dark:bg-sky-950 dark:text-sky-300">
                      <BookOpen className="h-3 w-3" />
                      Nhiệm vụ
                    </span>
                  )}

                  {isPending ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-900 dark:bg-amber-950 dark:text-amber-300">
                      <Clock className="h-3 w-3" />
                      Chờ xác nhận
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-extrabold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                      <Star className="h-3 w-3 fill-amber-400 text-amber-500" />
                      Đã tặng +{record.starsAwarded} sao
                    </span>
                  )}
                </div>

                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                    {record.title}
                  </span>
                  <span>•</span>
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="h-3 w-3" />
                    {formatVietnameseDate(record.date, false)}
                  </span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="rounded-full p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 transition"
              aria-label="Đóng"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Body Modal: Chi tiết bài làm */}
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {/* Lời nhắn báo cáo nộp bài của học sinh */}
            <div
              className={`rounded-2xl p-4 text-xs ${
                isFlashcard
                  ? 'border border-brand-200 bg-brand-50/70 text-brand-950 dark:border-brand-900/60 dark:bg-brand-950/30 dark:text-brand-200'
                  : isQuiz
                  ? 'border border-violet-200 bg-violet-50/70 text-violet-950 dark:border-violet-900/60 dark:bg-violet-950/30 dark:text-violet-200'
                  : 'border border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-200'
              }`}
            >
              <div className="font-bold flex items-center gap-1.5 mb-1.5 text-sm">
                <Sparkles className="h-4 w-4" />
                <span>Báo cáo kết quả của học sinh</span>
              </div>
              <p className="text-sm font-medium leading-relaxed">
                “{record.studentNote || 'Học sinh không để lại ghi chú.'}”
              </p>
            </div>

            {/* PHẦN 1: BÀI TRẮC NGHIỆM */}
            {isQuiz && (
              <div className="space-y-4">
                {/* Bộ chuyển đổi giữa các lần làm bài (Attempt Switcher) */}
                {quizAttempts.length > 0 && (
                  <div className="rounded-2xl border border-violet-200/80 bg-white p-3.5 dark:border-violet-900/60 dark:bg-slate-900 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                        Lịch sử các lần làm bài ({quizAttempts.length} lần)
                      </span>
                      {quizAttempts.length > 1 && (
                        <span className="text-[11px] font-bold text-violet-700 dark:text-violet-300">
                          Tiến bộ: Lần 1 ({quizAttempts[0].score}/{quizAttempts[0].total}) → Lần {quizAttempts[quizAttempts.length - 1].attemptNumber} ({quizAttempts[quizAttempts.length - 1].score}/{quizAttempts[quizAttempts.length - 1].total})
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {quizAttempts.map((att, idx) => {
                        const pct = Math.round(
                          (att.score / (att.total || 1)) * 100
                        );
                        const isSelected = idx === selectedAttemptIdx;
                        return (
                          <button
                            key={att.attemptNumber}
                            type="button"
                            onClick={() => setSelectedAttemptIdx(idx)}
                            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                              isSelected
                                ? 'border-violet-600 bg-violet-600 text-white shadow-2xs'
                                : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-violet-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                            }`}
                          >
                            <span>Lần {att.attemptNumber}</span>
                            <span
                              className={`rounded-md px-1.5 py-0.5 text-[10px] font-extrabold ${
                                isSelected
                                  ? 'bg-white/20 text-white'
                                  : pct >= 80
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                  : pct >= 50
                                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                                  : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                              }`}
                            >
                              {att.score}/{att.total} ({pct}%)
                            </span>
                            {att.submittedAt && (
                              <span className="text-[10px] opacity-75">
                                {formatAttemptTime(att.submittedAt)}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Thống kê điểm số của lần đang xem */}
                {typeof quizScore === 'number' && (
                  <div className="rounded-2xl border border-violet-200 bg-violet-50/40 p-4 dark:border-violet-900/50 dark:bg-violet-950/20">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-violet-700 dark:text-violet-300">
                        {activeAttempt
                          ? `Điểm Lần ${activeAttempt.attemptNumber}`
                          : 'Điểm bài kiểm tra'}
                      </span>
                      <span className="text-base font-black text-violet-800 dark:text-violet-200">
                        {quizScore} / {quizTotal} câu đúng ({quizPercentage}%)
                      </span>
                    </div>
                    {/* Progress bar */}
                    <div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-violet-100 dark:bg-violet-950">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          (quizPercentage ?? 0) >= 80
                            ? 'bg-emerald-500'
                            : (quizPercentage ?? 0) >= 50
                            ? 'bg-amber-500'
                            : 'bg-rose-500'
                        }`}
                        style={{ width: `${quizPercentage ?? 0}%` }}
                      />
                    </div>
                  </div>
                )}

                {/* Danh sách các câu hỏi trong đề */}
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      Chi tiết câu trả lời ({quizQuestions.length} câu)
                    </h3>
                    {hasRecordedSelections && quizQuestions.length > 0 && (
                      <div className="inline-flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
                        <button
                          type="button"
                          onClick={() => setQuizQuestionFilter('all')}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                            quizQuestionFilter === 'all'
                              ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-white'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          Tất cả ({quizQuestions.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setQuizQuestionFilter('wrong')}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                            quizQuestionFilter === 'wrong'
                              ? 'bg-white text-rose-700 shadow-2xs dark:bg-slate-900 dark:text-rose-300'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          Câu làm sai ({wrongQuestionsCount})
                        </button>
                      </div>
                    )}
                  </div>

                  {quizQuestions.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-slate-800">
                      Đề trắc nghiệm này không lưu kèm bộ câu hỏi chi tiết. Kết quả bài làm được ghi nhận theo điểm số báo cáo ở trên.
                    </div>
                  ) : displayedQuizQuestions.length === 0 ? (
                    <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-6 text-center text-xs font-bold text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300">
                      Không có câu nào làm sai ở Lần {activeAttempt?.attemptNumber || 1} — học sinh làm đúng 100%!
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {displayedQuizQuestions.map((q) => {
                        const originalIdx = quizQuestions.findIndex(
                          (orig) => orig.id === q.id
                        );
                        const qNumber = originalIdx >= 0 ? originalIdx + 1 : 1;
                        const chosenIdx = activeSelectedAnswers[q.id];
                        const hasChosen = chosenIdx !== undefined;
                        const studentAnsweredCorrectly =
                          hasChosen && chosenIdx === q.correctIndex;

                        return (
                          <div
                            key={q.id || qNumber}
                            className={`rounded-2xl border p-4 text-xs ${
                              hasRecordedSelections && hasChosen
                                ? studentAnsweredCorrectly
                                  ? 'border-emerald-200 bg-white dark:border-emerald-900/50 dark:bg-slate-850'
                                  : 'border-rose-200 bg-rose-50/20 dark:border-rose-900/60 dark:bg-rose-950/10'
                                : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-850'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="font-bold text-slate-900 dark:text-white text-sm">
                                <span className="text-violet-600 dark:text-violet-400 mr-1.5">
                                  Câu {qNumber}:
                                </span>
                                {q.question}
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                {hasRecordedSelections && hasChosen && (
                                  <span
                                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                                      studentAnsweredCorrectly
                                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                        : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                                    }`}
                                  >
                                    {studentAnsweredCorrectly ? (
                                      <>
                                        <CheckCircle2 className="h-3 w-3" />
                                        Chọn {String.fromCharCode(65 + chosenIdx)} • Đúng
                                      </>
                                    ) : (
                                      <>
                                        <XCircle className="h-3 w-3" />
                                        Chọn {String.fromCharCode(65 + chosenIdx)} • Sai
                                      </>
                                    )}
                                  </span>
                                )}
                                {q.relatedTerm && (
                                  <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                    {q.relatedTerm}
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* 4 phương án */}
                            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {q.options.map((opt, optIdx) => {
                                const isCorrect = optIdx === q.correctIndex;
                                const isStudentPick = hasChosen && chosenIdx === optIdx;
                                const optLetter = String.fromCharCode(65 + optIdx);
                                return (
                                  <div
                                    key={optIdx}
                                    className={`flex items-center gap-2 rounded-xl border p-2.5 transition ${
                                      isCorrect
                                        ? 'border-emerald-400 bg-emerald-50/80 font-bold text-emerald-950 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200'
                                        : isStudentPick
                                        ? 'border-rose-400 bg-rose-50/90 font-bold text-rose-900 dark:border-rose-700 dark:bg-rose-950/40 dark:text-rose-200'
                                        : 'border-slate-200 bg-slate-50/50 text-slate-700 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-300'
                                    }`}
                                  >
                                    <span
                                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                                        isCorrect
                                          ? 'bg-emerald-600 text-white'
                                          : isStudentPick
                                          ? 'bg-rose-600 text-white'
                                          : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                                      }`}
                                    >
                                      {optLetter}
                                    </span>
                                    <span className="flex-1">{opt}</span>
                                    {isCorrect && (
                                      <span className="inline-flex items-center gap-0.5 text-[10px] font-extrabold text-emerald-700 dark:text-emerald-400">
                                        <CheckCircle2 className="h-3.5 w-3.5" />
                                        {isStudentPick ? 'Em chọn (Đúng)' : 'Đáp án đúng'}
                                      </span>
                                    )}
                                    {!isCorrect && isStudentPick && (
                                      <span className="inline-flex items-center gap-0.5 text-[10px] font-extrabold text-rose-700 dark:text-rose-400">
                                        <XCircle className="h-3.5 w-3.5" />
                                        Em chọn (Sai)
                                      </span>
                                    )}
                                  </div>
                                );
                              })}
                            </div>

                            {/* Giải thích câu hỏi */}
                            {q.explanation && (
                              <div className="mt-2.5 rounded-xl bg-slate-50 p-2.5 text-[11px] text-slate-600 dark:bg-slate-900 dark:text-slate-400">
                                <span className="font-bold text-slate-700 dark:text-slate-300">
                                  Giải thích:{' '}
                                </span>
                                {q.explanation}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* PHẦN 2: BỘ FLASHCARD */}
            {isFlashcard && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      Danh sách thẻ đã ôn ({flashcardEntries.length} thẻ)
                    </h3>
                    {loadingSrs && (
                      <span className="text-xs text-slate-400">
                        Đang tải lịch sử nhớ SRS...
                      </span>
                    )}
                  </div>

                  {isInstructorOrOwner && flashcardEntries.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setOralHideMeaning((prev) => !prev)}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                        oralHideMeaning
                          ? 'border-brand-600 bg-brand-600 text-white shadow-2xs'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-brand-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {oralHideMeaning ? (
                        <>
                          <Eye className="h-3.5 w-3.5" />
                          <span>Đang ẩn nghĩa (Bấm để hiện)</span>
                        </>
                      ) : (
                        <>
                          <EyeOff className="h-3.5 w-3.5" />
                          <span>Hỏi miệng (Ẩn nghĩa)</span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                {overrideError && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">
                    {overrideError}
                  </div>
                )}

                {flashcardEntries.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-slate-800">
                    {loadingSrs
                      ? 'Đang tải danh sách thẻ Flashcard học sinh đã ôn...'
                      : 'Bài học này không chứa danh sách từ khóa cố định. Học sinh đã hoàn thành ôn tập theo ghi chú ở trên.'}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {flashcardEntries.map((entry, idx) => {
                      const card = entry.keyword;
                      const hasLocalOverride = Object.prototype.hasOwnProperty.call(
                        localCardOverrides,
                        entry.key
                      );
                      const srsProg = hasLocalOverride
                        ? localCardOverrides[entry.key] || undefined
                        : entry.srsProg;
                      const effectiveRating = srsProg?.lastRating;
                      const srsBucket = srsProg
                        ? classifySrsCardBucket(srsProg, today)
                        : 'new';

                      const cardLang = entry.ttsLang;
                      const isOverriddenInSession = Object.prototype.hasOwnProperty.call(
                        overriddenOriginals,
                        entry.key
                      );
                      const isBusy = overridingKey === entry.key;

                      const cardBorderClass =
                        effectiveRating === 'forgot' || srsBucket === 'struggling'
                          ? 'border-rose-300 bg-rose-50/30 dark:border-rose-900/60 dark:bg-rose-950/20'
                          : effectiveRating === 'good' || srsBucket === 'due_soon'
                          ? 'border-amber-300 bg-amber-50/30 dark:border-amber-900/60 dark:bg-amber-950/20'
                          : effectiveRating === 'easy' || srsBucket === 'mastered'
                          ? 'border-emerald-300 bg-white dark:border-emerald-900/60 dark:bg-slate-900'
                          : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900';

                      const handleDemoteCard = async () => {
                        setOverridingKey(entry.key);
                        setOverrideError(null);
                        try {
                          const targetLessonId =
                            srsProg?.lessonId ||
                            card.sourceLessonId ||
                            assignment?.lessonId ||
                            lesson?.id ||
                            (entry.key.includes('::')
                              ? entry.key.split('::')[0]
                              : 'flashcard_general');
                          const nextState = computeNextSrsState({
                            prev: srsProg,
                            rating: 'forgot',
                            todayStr: today,
                            lessonId: targetLessonId,
                            subject: entry.subject || 'Chung',
                            unitTitle: entry.unitTitle || 'Chung',
                            keyword: card,
                            lessonTtsLang: cardLang,
                          });
                          const targetKey = entry.key.includes('::')
                            ? entry.key
                            : nextState.key;
                          const finalState: SrsCardProgress = {
                            ...nextState,
                            key: targetKey,
                          };

                          const merged = await overrideStudentSrsCardByInstructor({
                            classId: studyClass.id,
                            studentUid: record.studentUid,
                            studentName: record.studentName,
                            todayDateStr: today,
                            cardKey: targetKey,
                            nextState: finalState,
                            submissionRecordId: record.id,
                          });

                          setOverriddenOriginals((prev) => ({
                            ...prev,
                            [entry.key]: srsProg,
                          }));
                          setLocalCardOverrides((prev) => ({
                            ...prev,
                            [entry.key]: finalState,
                          }));
                          setStudentSrs(merged);
                          onStudentSrsUpdated?.(record.studentUid, merged);
                        } catch (err) {
                          console.error('Lỗi khi hạ mức nhớ thẻ SRS:', err);
                          setOverrideError(
                            'Không thể cập nhật trạng thái thẻ. Vui lòng thử lại.'
                          );
                        } finally {
                          setOverridingKey(null);
                        }
                      };

                      const handleUndoDemote = async () => {
                        setOverridingKey(entry.key);
                        setOverrideError(null);
                        try {
                          const originalState = overriddenOriginals[entry.key];
                          const targetKey =
                            originalState?.key ||
                            (entry.key.includes('::')
                              ? entry.key
                              : srsProg?.key || entry.key);
                          const merged = await overrideStudentSrsCardByInstructor({
                            classId: studyClass.id,
                            studentUid: record.studentUid,
                            studentName: record.studentName,
                            todayDateStr: today,
                            cardKey: targetKey,
                            nextState: originalState,
                            submissionRecordId: record.id,
                          });

                          setOverriddenOriginals((prev) => {
                            const next = { ...prev };
                            delete next[entry.key];
                            return next;
                          });
                          setLocalCardOverrides((prev) => ({
                            ...prev,
                            [entry.key]: originalState || null,
                          }));
                          setStudentSrs(merged);
                          onStudentSrsUpdated?.(record.studentUid, merged);
                        } catch (err) {
                          console.error('Lỗi khi hoàn tác trạng thái thẻ:', err);
                          setOverrideError(
                            'Không thể hoàn tác trạng thái thẻ. Vui lòng thử lại.'
                          );
                        } finally {
                          setOverridingKey(null);
                        }
                      };

                      return (
                        <div
                          key={entry.key || idx}
                          className={`flex flex-col justify-between rounded-2xl border ${cardBorderClass} p-3.5 transition shadow-2xs`}
                        >
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <span className="text-base font-extrabold text-slate-900 dark:text-white break-words">
                                  {card.term}
                                </span>
                                {card.pronunciation && (
                                  <span className="ml-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                                    /{card.pronunciation}/
                                  </span>
                                )}
                              </div>

                              <SrsStatusBadge
                                bucket={srsBucket}
                                rating={effectiveRating}
                                nextReviewDate={srsProg?.nextReviewDate}
                              />
                            </div>

                            {(entry.subject || entry.unitTitle) && (
                              <div className="mt-1 flex flex-wrap items-center gap-1 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                                {entry.subject && (
                                  <span className="rounded bg-slate-100 px-1.5 py-0.5 dark:bg-slate-800">
                                    {entry.subject}
                                  </span>
                                )}
                                {entry.unitTitle && entry.unitTitle !== 'Chung' && (
                                  <span className="truncate max-w-[160px]">
                                    • {entry.unitTitle}
                                  </span>
                                )}
                              </div>
                            )}

                            {oralHideMeaning ? (
                              <div className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-500 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-400">
                                <EyeOff className="h-3.5 w-3.5" />
                                <span>Đang ẩn nghĩa để hỏi miệng</span>
                              </div>
                            ) : (
                              <>
                                <p className="mt-1 text-xs font-semibold text-brand-700 dark:text-brand-300">
                                  {card.meaning}
                                </p>

                                {card.example && (
                                  <p className="mt-1.5 text-[11px] italic text-slate-500 dark:text-slate-400">
                                    “{card.example}”
                                  </p>
                                )}
                              </>
                            )}
                          </div>

                          {/* Nút phát âm Web Speech API + Nút hạ mức nhớ hỏi miệng cho Giáo viên */}
                          {(cardLang || isInstructorOrOwner) && (
                            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                              <div className="flex items-center gap-1.5">
                                {cardLang && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        speakTextWithTts(card.term, cardLang, false)
                                      }
                                      className="inline-flex items-center gap-1 rounded-lg bg-brand-50 px-2 py-1 text-[11px] font-bold text-brand-700 hover:bg-brand-100 dark:bg-brand-950 dark:text-brand-300 transition"
                                    >
                                      <Volume2 className="h-3.5 w-3.5" />
                                      <span>Phát âm</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        speakTextWithTts(card.term, cardLang, true)
                                      }
                                      className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 transition"
                                    >
                                      <Turtle className="h-3.5 w-3.5" />
                                      <span>Chậm</span>
                                    </button>
                                  </>
                                )}
                              </div>

                              {isInstructorOrOwner && (
                                isOverriddenInSession ? (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => void handleUndoDemote()}
                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 transition"
                                  >
                                    <RotateCcw className="h-3 w-3" />
                                    <span>{isBusy ? 'Đang lưu...' : 'Hoàn tác'}</span>
                                  </button>
                                ) : effectiveRating !== 'forgot' &&
                                  srsBucket !== 'struggling' ? (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => void handleDemoteCard()}
                                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-300 transition"
                                  >
                                    <XCircle className="h-3 w-3" />
                                    <span>
                                      {isBusy
                                        ? 'Đang hạ...'
                                        : 'Chưa hiểu -> Hạ về Cần ôn'}
                                    </span>
                                  </button>
                                ) : null
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* PHẦN 3: NHIỆM VỤ THƯỜNG KHÔNG PHẢI QUIZ/FLASHCARD */}
            {!isQuiz && !isFlashcard && assignment && (
              <div className="rounded-2xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-850 space-y-2">
                <div className="font-bold text-slate-900 dark:text-white text-sm">
                  Yêu cầu nhiệm vụ
                </div>
                <p className="text-slate-600 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                  {assignment.description || 'Không có mô tả chi tiết.'}
                </p>
                <div className="mt-3 flex items-center gap-4 text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <span>Hạn nộp: {formatVietnameseDate(assignment.dueDate, false)}</span>
                  <span>•</span>
                  <span>Thưởng: tối đa {assignment.starsReward} sao</span>
                </div>
              </div>
            )}

            {/* PHẦN 4: ĐÁNH GIÁ CỦA GIÁO VIÊN */}
            {record.instructorStatus === 'confirmed' ? (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4 dark:border-emerald-900/50 dark:bg-emerald-950/20">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                    Đánh giá của bạn
                  </span>
                  <span className="inline-flex items-center gap-1 text-sm font-extrabold text-emerald-700 dark:text-emerald-300">
                    <Star className="h-4 w-4 fill-amber-400 text-amber-500" />
                    +{record.starsAwarded} sao
                  </span>
                </div>
                <p className="mt-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                  “{record.instructorComment || 'Đã xác nhận hoàn thành.'}”
                </p>
                {record.confirmedAt && (
                  <p className="mt-2 text-[10px] text-slate-400">
                    Xác nhận lúc {formatVietnameseDate(record.date, false)}
                  </p>
                )}
              </div>
            ) : isInstructorOrOwner && onConfirm ? (
              <div className="rounded-2xl border border-amber-200 bg-amber-50/40 p-4 dark:border-amber-900/50 dark:bg-amber-950/20 space-y-3">
                <div className="font-bold text-xs uppercase tracking-wider text-amber-900 dark:text-amber-300">
                  Duyệt & Tặng sao cho học sinh
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                  <div className="sm:col-span-4">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Số sao thưởng:
                    </label>
                    <select
                      value={stars}
                      onChange={(e) => setStars(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    >
                      {[1, 2, 3, 4, 5].map((s) => (
                        <option key={s} value={s}>
                          Thưởng +{s} sao
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-8">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Lời nhận xét khích lệ:
                    </label>
                    <input
                      type="text"
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                      placeholder="VD: Làm bài rất tốt, tiếp tục phát huy nhé!..."
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    type="button"
                    disabled={isConfirming}
                    onClick={async () => {
                      await onConfirm(record, stars, comment);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-bold text-white hover:bg-brand-700 disabled:opacity-50 shadow-xs transition"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>{isConfirming ? 'Đang lưu...' : 'Xác nhận & Tặng sao'}</span>
                  </button>
                </div>
              </div>
            ) : null}
          </div>

          {/* Footer Modal */}
          <div className="flex items-center justify-end border-t border-slate-200 bg-slate-50 px-6 py-3.5 dark:border-slate-800 dark:bg-slate-850">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 transition"
            >
              Đóng
            </button>
          </div>
        </div>
    </ModalDialog>
  );
}
