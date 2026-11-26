import { useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Calendar,
  CalendarClock,
  CalendarDays,
  CalendarOff,
  CalendarPlus,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Filter,
  GripVertical,
  Layers,
  Play,
  Plus,
  SlidersHorizontal,
  Star,
  Trash2,
  Volume2,
  X,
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
import { UserAvatar } from '@/components/ui/ThemeBadges';
import { SrsStatusBadge } from '@/components/study/InteractiveStudyModals';
import {
  addDaysToDateString,
  DAY_OF_WEEK_SHORT_LABELS,
  formatMonthYearVi,
  formatShortDayMonth,
  formatVietnameseDate,
  ORDERED_DAYS_OF_WEEK,
  parseYearMonthFromDateStr,
} from '@/lib/date';
import { speakTextWithTts } from '@/lib/studyAiAndSrs';
import {
  buildCalendarDayMap,
  buildMonthGridCells,
  buildWeekDateStrings,
  collectCalendarSubjects,
  computeUpcoming7DaysSummary,
  DEFAULT_CALENDAR_LAYER_FILTERS,
  type CalendarAssignmentItem,
  type CalendarDayData,
  type CalendarLayerFilters,
  type CalendarSrsCardItem,
  type CalendarViewMode,
} from '@/lib/studyCalendar';

interface StudyCalendarViewProps {
  todayStr: string;
  initialDate?: string;
  viewerRole: 'owner' | 'instructor' | 'student';
  viewerUid: string;
  isInstructorOrOwner: boolean;
  students: ClassMember[];
  selectedStudentUid: string | null;
  onSelectStudentUid: (uid: string | null) => void;
  loadingStudentSrs?: boolean;
  assignments: Assignment[];
  records: LearningRecord[];
  lessons: Lesson[];
  srsStates: Record<string, SrsCardProgress>;
  exceptions: ScheduleException[];
  schedules: ScheduleItem[];
  onOpenScheduleModal: (params: {
    dateStr: string;
    tab?: 'lesson' | 'custom_flashcards' | 'standard';
    cardKeys?: string[];
  }) => void;
  onRescheduleAssignment: (assignmentId: string, newDueDate: string) => Promise<void>;
  onDeleteAssignment: (assignmentId: string) => Promise<void>;
  onOpenFlashcardTask: (task: Assignment) => void;
  onOpenQuizTask: (task: Assignment) => void;
  onPracticeSrsCards: (cards: CalendarSrsCardItem[], title: string) => void;
  onRescheduleSrsCards: (cardKeys: string[], newDateStr: string) => Promise<void>;
  onToggleDayOff: (dateStr: string, existing?: ScheduleException) => Promise<void>;
}

const SESSION_OF_DAY_LABEL: Record<ScheduleItem['sessionOfDay'], string> = {
  morning: 'Sáng',
  afternoon: 'Chiều',
  evening: 'Tối',
};

export function StudyCalendarView({
  todayStr,
  initialDate,
  viewerRole,
  viewerUid,
  isInstructorOrOwner,
  students,
  selectedStudentUid,
  onSelectStudentUid,
  loadingStudentSrs = false,
  assignments,
  records,
  lessons,
  srsStates,
  exceptions,
  schedules,
  onOpenScheduleModal,
  onRescheduleAssignment,
  onDeleteAssignment,
  onOpenFlashcardTask,
  onOpenQuizTask,
  onPracticeSrsCards,
  onRescheduleSrsCards,
  onToggleDayOff,
}: StudyCalendarViewProps) {
  const startDate = initialDate || todayStr;
  const startYm = parseYearMonthFromDateStr(startDate);

  const [viewMode, setViewMode] = useState<CalendarViewMode>('month');
  const [displayYear, setDisplayYear] = useState<number>(startYm.year);
  const [displayMonth0, setDisplayMonth0] = useState<number>(startYm.monthIndex0);
  const [selectedDateStr, setSelectedDateStr] = useState<string>(startDate);
  const [filters, setFilters] = useState<CalendarLayerFilters>(
    DEFAULT_CALENDAR_LAYER_FILTERS
  );
  const [mobileFilterOpen, setMobileFilterOpen] = useState<boolean>(false);

  // Kéo-thả đổi ngày bài học / nhiệm vụ (Desktop - Giáo viên)
  const [draggingAssignmentId, setDraggingAssignmentId] = useState<string | null>(
    null
  );
  const [dragOverDateStr, setDragOverDateStr] = useState<string | null>(null);

  // Đổi ngày thủ công cho một nhiệm vụ trong Ngăn chi tiết ngày
  const [reschedulingTaskId, setReschedulingTaskId] = useState<string | null>(null);
  const [rescheduleDateDraft, setRescheduleDateDraft] = useState<string>('');

  // Giãn lịch SRS cho giáo viên
  const [showSrsRescheduleBar, setShowSrsRescheduleBar] = useState<boolean>(false);
  const [srsTargetDateDraft, setSrsTargetDateDraft] = useState<string>(
    addDaysToDateString(todayStr, 1)
  );
  const [busySrsReschedule, setBusySrsReschedule] = useState<boolean>(false);

  const monthCells = useMemo(
    () => buildMonthGridCells(displayYear, displayMonth0),
    [displayYear, displayMonth0]
  );

  const weekDates = useMemo(
    () => buildWeekDateStrings(selectedDateStr),
    [selectedDateStr]
  );

  // Các ngày cần tính dữ liệu (bao gồm cả tháng đang hiển thị lẫn tuần đang chọn)
  const visibleDates = useMemo(() => {
    const set = new Set<string>(monthCells.map((c) => c.dateStr));
    for (const d of weekDates) set.add(d);
    set.add(selectedDateStr);
    set.add(todayStr);
    return Array.from(set);
  }, [monthCells, weekDates, selectedDateStr, todayStr]);

  const subjects = useMemo(
    () => collectCalendarSubjects({ lessons, assignments, srsStates }),
    [lessons, assignments, srsStates]
  );

  const dayMap = useMemo(
    () =>
      buildCalendarDayMap({
        visibleDates,
        todayStr,
        assignments,
        records,
        lessons,
        srsStates,
        exceptions,
        schedules,
        viewerRole,
        viewerUid,
        selectedStudentUid,
        totalStudentsCount: students.length,
        filters,
      }),
    [
      visibleDates,
      todayStr,
      assignments,
      records,
      lessons,
      srsStates,
      exceptions,
      schedules,
      viewerRole,
      viewerUid,
      selectedStudentUid,
      students.length,
      filters,
    ]
  );

  const weeklySummary = useMemo(
    () =>
      computeUpcoming7DaysSummary({
        todayStr,
        assignments,
        srsStates,
        viewerRole,
        viewerUid,
        selectedStudentUid,
      }),
    [todayStr, assignments, srsStates, viewerRole, viewerUid, selectedStudentUid]
  );

  const selectedDayData: CalendarDayData = dayMap[selectedDateStr] || {
    dateStr: selectedDateStr,
    dayOfWeek: 1,
    assignments: [],
    srsDueCards: [],
    srsReviewedCards: [],
    srsDueBySubject: [],
    schoolSchedules: [],
    workloadLevel: 'none',
  };

  const activeStudent = students.find((s) => s.uid === selectedStudentUid) || null;

  const shiftMonth = (delta: number) => {
    const d = new Date(Date.UTC(displayYear, displayMonth0 + delta, 1));
    setDisplayYear(d.getUTCFullYear());
    setDisplayMonth0(d.getUTCMonth());
  };

  const handleNavigate = (direction: -1 | 1) => {
    if (viewMode === 'month') {
      shiftMonth(direction);
    } else {
      const nextAnchor = addDaysToDateString(selectedDateStr, direction * 7);
      setSelectedDateStr(nextAnchor);
      const ym = parseYearMonthFromDateStr(nextAnchor);
      setDisplayYear(ym.year);
      setDisplayMonth0(ym.monthIndex0);
    }
  };

  const handleJumpToday = () => {
    setSelectedDateStr(todayStr);
    const ym = parseYearMonthFromDateStr(todayStr);
    setDisplayYear(ym.year);
    setDisplayMonth0(ym.monthIndex0);
  };

  const handleSelectDate = (dateStr: string) => {
    setSelectedDateStr(dateStr);
    setShowSrsRescheduleBar(false);
    setReschedulingTaskId(null);
    const ym = parseYearMonthFromDateStr(dateStr);
    if (ym.year !== displayYear || ym.monthIndex0 !== displayMonth0) {
      setDisplayYear(ym.year);
      setDisplayMonth0(ym.monthIndex0);
    }
  };

  const handleDropOnDate = async (targetDateStr: string) => {
    const taskId = draggingAssignmentId;
    setDraggingAssignmentId(null);
    setDragOverDateStr(null);
    if (!taskId || !isInstructorOrOwner) return;
    const task = assignments.find((a) => a.id === taskId);
    if (!task || task.dueDate === targetDateStr) return;
    await onRescheduleAssignment(taskId, targetDateStr);
    setSelectedDateStr(targetDateStr);
  };

  const toggleFilterKey = (
    key: Exclude<keyof CalendarLayerFilters, 'subjectFilter'>
  ) => {
    setFilters((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const getTaskPillStyle = (item: CalendarAssignmentItem) => {
    if (item.taskType === 'flashcard') {
      return 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800/80 dark:bg-emerald-950/60 dark:text-emerald-200';
    }
    if (item.taskType === 'quiz') {
      return 'border-violet-200 bg-violet-50 text-violet-900 dark:border-violet-800/80 dark:bg-violet-950/60 dark:text-violet-200';
    }
    return 'border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-800/80 dark:bg-sky-950/60 dark:text-sky-200';
  };

  const getTaskDotClass = (taskType: CalendarAssignmentItem['taskType']) => {
    if (taskType === 'flashcard') return 'bg-emerald-500';
    if (taskType === 'quiz') return 'bg-violet-500';
    return 'bg-sky-500';
  };

  const renderSidebarFilters = () => (
    <div className="space-y-4">
      {/* Mini Calendar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-extrabold text-slate-900 dark:text-white">
            {formatMonthYearVi(displayYear, displayMonth0)}
          </span>
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              aria-label="Tháng trước"
              className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              aria-label="Tháng sau"
              className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-0.5 text-center text-[10px] font-bold text-slate-400 mb-1">
          {ORDERED_DAYS_OF_WEEK.map((dow) => (
            <div key={dow}>{DAY_OF_WEEK_SHORT_LABELS[dow]}</div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-0.5">
          {monthCells.map((cell) => {
            const d = dayMap[cell.dateStr];
            const isToday = cell.dateStr === todayStr;
            const isSelected = cell.dateStr === selectedDateStr;
            const hasSrsDue = (d?.srsDueCards.length || 0) > 0;
            const hasTasks = (d?.assignments.length || 0) > 0;

            return (
              <button
                key={cell.dateStr}
                type="button"
                onClick={() => handleSelectDate(cell.dateStr)}
                className={`relative flex h-7 flex-col items-center justify-center rounded-lg text-[11px] font-semibold transition ${
                  isSelected
                    ? 'bg-brand-600 text-white font-extrabold shadow-2xs'
                    : isToday
                    ? 'bg-brand-100 text-brand-800 font-extrabold dark:bg-brand-950 dark:text-brand-300'
                    : cell.isCurrentMonth
                    ? 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                    : 'text-slate-400/70 dark:text-slate-600'
                }`}
              >
                <span>{cell.dayNumber}</span>
                {(hasSrsDue || hasTasks) && !isSelected && (
                  <span className="absolute bottom-0.5 flex items-center gap-0.5">
                    {hasSrsDue && (
                      <span className="h-1 w-1 rounded-full bg-rose-500" />
                    )}
                    {hasTasks && (
                      <span className="h-1 w-1 rounded-full bg-emerald-500" />
                    )}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Bộ chọn học sinh (Giáo viên / Chủ lớp) */}
      {isInstructorOrOwner && students.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
              Tiến độ SRS theo học sinh
            </span>
            {loadingStudentSrs && (
              <span className="text-[10px] font-semibold text-brand-600">
                Đang tải...
              </span>
            )}
          </div>
          <div className="space-y-1">
            {students.map((st) => {
              const active = selectedStudentUid === st.uid;
              return (
                <button
                  key={st.uid}
                  type="button"
                  onClick={() => onSelectStudentUid(st.uid)}
                  className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-bold transition ${
                    active
                      ? 'bg-brand-50 text-brand-800 ring-1 ring-brand-200 dark:bg-brand-950/60 dark:text-brand-200 dark:ring-brand-800'
                      : 'text-slate-700 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  <UserAvatar
                    name={st.displayName}
                    avatarUrl={st.avatarUrl}
                    size="sm"
                  />
                  <span className="truncate flex-1">{st.displayName}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Tóm tắt 7 ngày tới */}
      <div className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900 space-y-2">
        <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
          Dự báo 7 ngày tới
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-xl bg-rose-50/80 p-2 dark:bg-rose-950/40">
            <div className="text-lg font-extrabold text-rose-700 dark:text-rose-300 leading-tight">
              {weeklySummary.dueTodayCount}
            </div>
            <div className="text-[10px] font-bold text-rose-800/80 dark:text-rose-300/80">
              Từ cần ôn hôm nay
            </div>
          </div>
          <div className="rounded-xl bg-amber-50/80 p-2 dark:bg-amber-950/40">
            <div className="text-lg font-extrabold text-amber-700 dark:text-amber-300 leading-tight">
              {weeklySummary.dueNext7DaysCount}
            </div>
            <div className="text-[10px] font-bold text-amber-800/80 dark:text-amber-300/80">
              Từ đến hạn 7 ngày
            </div>
          </div>
        </div>
        <div className="flex items-center justify-between rounded-xl bg-slate-50 px-2.5 py-1.5 text-[11px] dark:bg-slate-800/70">
          <span className="text-slate-600 dark:text-slate-300">
            Bài đã lên lịch 7 ngày:
          </span>
          <strong className="text-slate-900 dark:text-white">
            {weeklySummary.scheduledTasksNext7Days} bài
          </strong>
        </div>
      </div>

      {/* Bộ lọc lớp hiển thị kiểu Apple Calendar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900 space-y-2.5">
        <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
          <Filter className="h-3 w-3" />
          <span>Lớp hiển thị</span>
        </div>

        <div className="space-y-1.5 text-xs">
          {[
            {
              key: 'showSrsDue' as const,
              label: 'Từ mới đến hạn (SRS)',
              dotClass: 'bg-rose-500',
            },
            {
              key: 'showFlashcardTasks' as const,
              label: 'Bài học & Flashcard',
              dotClass: 'bg-emerald-500',
            },
            {
              key: 'showQuizTasks' as const,
              label: 'Bài kiểm tra Quiz',
              dotClass: 'bg-violet-500',
            },
            {
              key: 'showStandardTasks' as const,
              label: 'Bài tập thường',
              dotClass: 'bg-sky-500',
            },
            {
              key: 'showExceptions' as const,
              label: 'Ngày nghỉ / Ngoại lệ',
              dotClass: 'bg-amber-500',
            },
            {
              key: 'showSchoolTimetable' as const,
              label: 'Đối chiếu TKB ở trường',
              dotClass: 'bg-slate-400',
            },
          ].map((layer) => (
            <label
              key={layer.key}
              className="flex cursor-pointer items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-slate-50 dark:hover:bg-slate-800/60"
            >
              <input
                type="checkbox"
                checked={filters[layer.key]}
                onChange={() => toggleFilterKey(layer.key)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
              />
              <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${layer.dotClass}`} />
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                {layer.label}
              </span>
            </label>
          ))}
        </div>

        {/* Lọc theo Giáo trình */}
        {subjects.length > 0 && (
          <div className="border-t border-slate-100 pt-2.5 dark:border-slate-800">
            <label className="block text-[11px] font-bold text-slate-500 mb-1">
              Lọc theo Giáo trình
            </label>
            <select
              value={filters.subjectFilter}
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, subjectFilter: e.target.value }))
              }
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="ALL">Tất cả giáo trình</option>
              {subjects.map((sub) => (
                <option key={sub} value={sub}>
                  {sub}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
    </div>
  );

  const isSelectedPast = selectedDateStr < todayStr;
  const isSelectedToday = selectedDateStr === todayStr;

  return (
    <div className="space-y-4">
      {/* Thanh công cụ đầu Lịch (kiểu Apple Calendar) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2 sm:gap-3">
          <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white min-w-[140px]">
            {viewMode === 'month'
              ? formatMonthYearVi(displayYear, displayMonth0)
              : `Tuần ${formatShortDayMonth(weekDates[0])} – ${formatShortDayMonth(weekDates[6])}`}
          </h2>

          <div className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => handleNavigate(-1)}
              aria-label={viewMode === 'month' ? 'Tháng trước' : 'Tuần trước'}
              className="rounded-lg p-1.5 text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleJumpToday}
              className="rounded-lg px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-white dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Hôm nay
            </button>
            <button
              type="button"
              onClick={() => handleNavigate(1)}
              aria-label={viewMode === 'month' ? 'Tháng sau' : 'Tuần sau'}
              className="rounded-lg p-1.5 text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Chuyển đổi Tuần / Tháng */}
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setViewMode('week')}
              className={`rounded-lg px-3 py-1 text-xs font-bold transition ${
                viewMode === 'week'
                  ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
              }`}
            >
              Tuần
            </button>
            <button
              type="button"
              onClick={() => setViewMode('month')}
              className={`rounded-lg px-3 py-1 text-xs font-bold transition ${
                viewMode === 'month'
                  ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
              }`}
            >
              Tháng
            </button>
          </div>

          <button
            type="button"
            onClick={() => setMobileFilterOpen((prev) => !prev)}
            className="inline-flex lg:hidden items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Bộ lọc
          </button>

          {isInstructorOrOwner && (
            <button
              type="button"
              onClick={() =>
                onOpenScheduleModal({ dateStr: selectedDateStr, tab: 'lesson' })
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:bg-brand-700"
            >
              <Plus className="h-4 w-4" />
              Lên lịch học
            </button>
          )}
        </div>
      </div>

      {/* Mobile collapsible filters */}
      {mobileFilterOpen && (
        <div className="lg:hidden">{renderSidebarFilters()}</div>
      )}

      {/* Bố cục chính: Sidebar trái (lg) + Lưới lịch giữa + Ngăn chi tiết ngày */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
        {/* Cột trái: Sidebar bộ lọc */}
        <aside className="hidden lg:block lg:col-span-3">
          {renderSidebarFilters()}
        </aside>

        {/* Cột giữa: Lưới Lịch Tháng / Tuần */}
        <div className="lg:col-span-6 space-y-3">
          {viewMode === 'month' ? (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
              {/* Header Thứ 2 -> Chủ Nhật */}
              <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-950/60">
                {ORDERED_DAYS_OF_WEEK.map((dow) => (
                  <div
                    key={dow}
                    className={`py-2 text-center text-[11px] font-extrabold uppercase tracking-wide ${
                      dow === 0 || dow === 6
                        ? 'text-slate-500 dark:text-slate-400'
                        : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {DAY_OF_WEEK_SHORT_LABELS[dow]}
                  </div>
                ))}
              </div>

              {/* Các ô ngày trong tháng */}
              <div className="grid grid-cols-7 divide-x divide-y divide-slate-100 dark:divide-slate-800/80">
                {monthCells.map((cell) => {
                  const data = dayMap[cell.dateStr];
                  const isToday = cell.dateStr === todayStr;
                  const isSelected = cell.dateStr === selectedDateStr;
                  const isPast = cell.dateStr < todayStr;
                  const isDragTarget = dragOverDateStr === cell.dateStr;

                  const srsDueCount = data?.srsDueCards.length || 0;
                  const srsReviewedCount = data?.srsReviewedCards.length || 0;
                  const hasUrgentSrs =
                    data?.srsDueCards.some(
                      (c) => c.isOverdue || c.bucket === 'struggling'
                    ) || false;
                  const dayAssignments = data?.assignments || [];
                  const maxVisiblePills = srsDueCount > 0 ? 2 : 3;
                  const hiddenCount = Math.max(
                    0,
                    dayAssignments.length - maxVisiblePills
                  );

                  return (
                    <div
                      key={cell.dateStr}
                      role="button"
                      tabIndex={0}
                      onClick={() => handleSelectDate(cell.dateStr)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleSelectDate(cell.dateStr);
                        }
                      }}
                      onDragOver={(e) => {
                        if (!isInstructorOrOwner || !draggingAssignmentId) return;
                        e.preventDefault();
                        if (dragOverDateStr !== cell.dateStr) {
                          setDragOverDateStr(cell.dateStr);
                        }
                      }}
                      onDragLeave={() => {
                        if (dragOverDateStr === cell.dateStr) {
                          setDragOverDateStr(null);
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        void handleDropOnDate(cell.dateStr);
                      }}
                      className={`group relative min-h-[82px] sm:min-h-[112px] p-1.5 text-left transition cursor-pointer ${
                        isDragTarget
                          ? 'bg-brand-100/70 ring-2 ring-inset ring-brand-500 dark:bg-brand-950/60'
                          : isSelected
                          ? 'bg-brand-50/70 ring-2 ring-inset ring-brand-500 dark:bg-brand-950/40 dark:ring-brand-500'
                          : !cell.isCurrentMonth
                          ? 'bg-slate-50/60 dark:bg-slate-950/40'
                          : data?.exception?.isDayOff
                          ? 'bg-amber-50/40 dark:bg-amber-950/20'
                          : 'bg-white hover:bg-slate-50/80 dark:bg-slate-900 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      {/* Header số ngày + nút + nhanh */}
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <span
                          className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-extrabold ${
                            isToday
                              ? 'bg-brand-600 text-white shadow-2xs'
                              : cell.isCurrentMonth
                              ? 'text-slate-800 dark:text-slate-100'
                              : 'text-slate-400 dark:text-slate-600'
                          }`}
                        >
                          {cell.dayNumber}
                        </span>

                        <div className="flex items-center gap-0.5">
                          {data?.exception?.isDayOff && (
                            <span
                              title={`Ngày nghỉ: ${data.exception.reason}`}
                              className="text-amber-600 dark:text-amber-400"
                            >
                              <CalendarOff className="h-3 w-3" />
                            </span>
                          )}
                          {isInstructorOrOwner && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedDateStr(cell.dateStr);
                                onOpenScheduleModal({
                                  dateStr: cell.dateStr,
                                  tab: 'lesson',
                                });
                              }}
                              aria-label={`Thêm lịch vào ngày ${formatShortDayMonth(cell.dateStr)}`}
                              title={`Thêm bài/Flashcard vào ngày ${formatShortDayMonth(cell.dateStr)}`}
                              className="opacity-0 group-hover:opacity-100 focus:opacity-100 rounded-md p-0.5 text-slate-400 hover:bg-brand-100 hover:text-brand-700 dark:hover:bg-brand-900/60 dark:hover:text-brand-300 transition"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Desktop pills */}
                      <div className="hidden sm:block space-y-1">
                        {/* Chip gom nhóm SRS */}
                        {srsDueCount > 0 && (
                          <div
                            className={`flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-extrabold truncate ${
                              hasUrgentSrs
                                ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/80 dark:text-rose-200'
                                : 'bg-amber-100 text-amber-900 dark:bg-amber-950/80 dark:text-amber-200'
                            }`}
                          >
                            <span
                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                hasUrgentSrs ? 'bg-rose-500' : 'bg-amber-500'
                              }`}
                            />
                            <span className="truncate">
                              {srsDueCount} từ đến hạn
                            </span>
                          </div>
                        )}

                        {isPast && srsDueCount === 0 && srsReviewedCount > 0 && (
                          <div className="flex items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 truncate">
                            <CheckCircle2 className="h-2.5 w-2.5 shrink-0" />
                            <span className="truncate">
                              Đã ôn {srsReviewedCount} thẻ
                            </span>
                          </div>
                        )}

                        {/* Pills bài học / nhiệm vụ */}
                        {dayAssignments.slice(0, maxVisiblePills).map((item) => {
                          const isDone =
                            viewerRole === 'student'
                              ? item.myRecord?.instructorStatus === 'confirmed'
                              : item.completedCount >= item.targetCount &&
                                item.targetCount > 0;
                          return (
                            <div
                              key={item.assignment.id}
                              draggable={isInstructorOrOwner}
                              onDragStart={(e) => {
                                if (!isInstructorOrOwner) return;
                                e.stopPropagation();
                                setDraggingAssignmentId(item.assignment.id);
                                e.dataTransfer.effectAllowed = 'move';
                              }}
                              onDragEnd={() => {
                                setDraggingAssignmentId(null);
                                setDragOverDateStr(null);
                              }}
                              title={`${item.assignment.title}${isInstructorOrOwner ? ' (Kéo thả sang ngày khác để đổi lịch)' : ''}`}
                              className={`flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-bold truncate ${getTaskPillStyle(item)} ${
                                isInstructorOrOwner ? 'cursor-grab active:cursor-grabbing' : ''
                              }`}
                            >
                              <span
                                className={`h-1.5 w-1.5 shrink-0 rounded-full ${getTaskDotClass(item.taskType)}`}
                              />
                              <span
                                className={`truncate ${
                                  isDone ? 'line-through opacity-70' : ''
                                }`}
                              >
                                {item.assignment.title}
                              </span>
                            </div>
                          );
                        })}

                        {hiddenCount > 0 && (
                          <div className="px-1 text-[10px] font-bold text-slate-500">
                            +{hiddenCount} mục khác
                          </div>
                        )}

                        {filters.showSchoolTimetable &&
                          (data?.schoolSchedules.length || 0) > 0 && (
                            <div className="px-1 text-[9px] font-semibold text-slate-400 truncate">
                              TKB: {data.schoolSchedules.length} tiết
                            </div>
                          )}
                      </div>

                      {/* Mobile compact indicators (kiểu iOS Calendar) */}
                      <div className="flex sm:hidden flex-wrap items-center gap-1 mt-1.5">
                        {srsDueCount > 0 && (
                          <span
                            className={`rounded px-1 text-[9px] font-extrabold ${
                              hasUrgentSrs
                                ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                                : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                            }`}
                          >
                            {srsDueCount}
                          </span>
                        )}
                        {dayAssignments.slice(0, 3).map((item) => (
                          <span
                            key={item.assignment.id}
                            className={`h-1.5 w-1.5 rounded-full ${getTaskDotClass(item.taskType)}`}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            /* Chế độ xem Tuần (Week View) rộng rãi */
            <div className="space-y-2.5">
              {weekDates.map((dStr) => {
                const data = dayMap[dStr];
                const isToday = dStr === todayStr;
                const isSelected = dStr === selectedDateStr;
                const srsDueCount = data?.srsDueCards.length || 0;
                const hasUrgentSrs =
                  data?.srsDueCards.some(
                    (c) => c.isOverdue || c.bucket === 'struggling'
                  ) || false;
                const isDragTarget = dragOverDateStr === dStr;

                return (
                  <div
                    key={dStr}
                    role="button"
                    tabIndex={0}
                    onClick={() => handleSelectDate(dStr)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleSelectDate(dStr);
                      }
                    }}
                    onDragOver={(e) => {
                      if (!isInstructorOrOwner || !draggingAssignmentId) return;
                      e.preventDefault();
                      setDragOverDateStr(dStr);
                    }}
                    onDragLeave={() => {
                      if (dragOverDateStr === dStr) setDragOverDateStr(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      void handleDropOnDate(dStr);
                    }}
                    className={`rounded-2xl border p-3.5 transition cursor-pointer ${
                      isDragTarget
                        ? 'border-brand-500 bg-brand-50/70 dark:bg-brand-950/40'
                        : isSelected
                        ? 'border-brand-500 bg-white ring-1 ring-brand-500 shadow-xs dark:bg-slate-900'
                        : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`inline-flex items-center rounded-lg px-2 py-0.5 text-xs font-extrabold ${
                            isToday
                              ? 'bg-brand-600 text-white'
                              : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {formatVietnameseDate(dStr)}
                        </span>
                        {isToday && (
                          <span className="text-[11px] font-extrabold text-brand-700 dark:text-brand-400">
                            Hôm nay
                          </span>
                        )}
                        {data?.exception?.isDayOff && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                            <CalendarOff className="h-3 w-3" />
                            Nghỉ: {data.exception.reason}
                          </span>
                        )}
                      </div>

                      {isInstructorOrOwner && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedDateStr(dStr);
                            onOpenScheduleModal({ dateStr: dStr, tab: 'lesson' });
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-bold text-slate-600 hover:border-brand-400 hover:text-brand-700 dark:border-slate-700 dark:text-slate-300"
                        >
                          <Plus className="h-3 w-3" />
                          Thêm
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {srsDueCount > 0 && (
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-extrabold ${
                            hasUrgentSrs
                              ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-200'
                              : 'bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-200'
                          }`}
                        >
                          <span
                            className={`h-2 w-2 rounded-full ${
                              hasUrgentSrs ? 'bg-rose-500' : 'bg-amber-500'
                            }`}
                          />
                          {srsDueCount} từ mới đến hạn
                          {data.srsDueBySubject.length > 0 && (
                            <span className="font-semibold opacity-80">
                              (
                              {data.srsDueBySubject
                                .slice(0, 2)
                                .map((s) => `${s.subject}: ${s.count}`)
                                .join(', ')}
                              )
                            </span>
                          )}
                        </span>
                      )}

                      {data?.assignments.map((item) => (
                        <span
                          key={item.assignment.id}
                          draggable={isInstructorOrOwner}
                          onDragStart={(e) => {
                            if (!isInstructorOrOwner) return;
                            e.stopPropagation();
                            setDraggingAssignmentId(item.assignment.id);
                          }}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold ${getTaskPillStyle(item)}`}
                        >
                          {isInstructorOrOwner && (
                            <GripVertical className="h-3 w-3 opacity-50" />
                          )}
                          <span
                            className={`h-2 w-2 rounded-full ${getTaskDotClass(item.taskType)}`}
                          />
                          {item.assignment.title}
                        </span>
                      ))}

                      {srsDueCount === 0 && (data?.assignments.length || 0) === 0 && (
                        <span className="text-xs text-slate-400">
                          Chưa có lịch học hoặc từ đến hạn trong ngày này.
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {isInstructorOrOwner && viewMode === 'month' && (
            <p className="hidden sm:flex items-center gap-1.5 text-[11px] text-slate-500 px-1">
              <GripVertical className="h-3.5 w-3.5 text-slate-400" />
              Mẹo: Bạn có thể kéo-thả bài học từ ô ngày này sang ô ngày khác để dời lịch nhanh, hoặc bấm nút dấu cộng trên từng ô ngày để thêm bài mới.
            </p>
          )}
        </div>

        {/* Cột phải: Ngăn chi tiết ngày đang chọn (Day Inspector) */}
        <section className="lg:col-span-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-4">
          <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
            <div>
              <div className="flex items-center gap-1.5">
                <CalendarDays className="h-4 w-4 text-brand-600 dark:text-brand-400" />
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  {formatVietnameseDate(selectedDateStr)}
                </h3>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                {isSelectedToday && (
                  <span className="rounded-md bg-brand-100 px-1.5 py-0.5 font-bold text-brand-800 dark:bg-brand-950 dark:text-brand-300">
                    Hôm nay
                  </span>
                )}
                {isInstructorOrOwner && activeStudent && (
                  <span className="text-slate-500">
                    SRS: <strong className="text-slate-700 dark:text-slate-200">{activeStudent.displayName}</strong>
                  </span>
                )}
              </div>
            </div>

            {isInstructorOrOwner && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    void onToggleDayOff(selectedDateStr, selectedDayData.exception)
                  }
                  title={
                    selectedDayData.exception?.isDayOff
                      ? 'Bỏ đánh dấu ngày nghỉ'
                      : 'Đánh dấu là ngày nghỉ'
                  }
                  className={`rounded-lg p-1.5 transition ${
                    selectedDayData.exception?.isDayOff
                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                      : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800'
                  }`}
                >
                  <CalendarOff className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onOpenScheduleModal({ dateStr: selectedDateStr, tab: 'lesson' })
                  }
                  title="Thêm bài học / Flashcard vào ngày này"
                  className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-brand-700"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Thêm
                </button>
              </div>
            )}
          </div>

          {selectedDayData.exception?.isDayOff && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-xs font-semibold text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              <CalendarOff className="h-4 w-4 shrink-0 text-amber-600" />
              <span>Ngày nghỉ: {selectedDayData.exception.reason}</span>
            </div>
          )}

          {/* PHẦN 1: TỪ MỚI ĐẾN HẠN ÔN (SRS) */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-slate-700 dark:text-slate-200">
                <Clock className="h-3.5 w-3.5 text-rose-500" />
                <span>
                  {isSelectedPast
                    ? `Từ đã ôn (${selectedDayData.srsReviewedCards.length})`
                    : `Từ mới đến hạn (${selectedDayData.srsDueCards.length})`}
                </span>
              </h4>
            </div>

            {!isSelectedPast && selectedDayData.srsDueCards.length > 0 ? (
              <div className="space-y-2.5">
                {/* Các nút hành động nhanh cho bộ từ đến hạn */}
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      onPracticeSrsCards(
                        selectedDayData.srsDueCards,
                        isSelectedToday
                          ? `Ôn từ mới đến hạn hôm nay (${selectedDayData.srsDueCards.length} thẻ)`
                          : `Ôn sớm từ đến hạn ngày ${formatShortDayMonth(selectedDateStr)} (${selectedDayData.srsDueCards.length} thẻ)`
                      )
                    }
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-3 py-2 text-xs font-bold text-white hover:bg-rose-700 shadow-2xs"
                  >
                    <Play className="h-3.5 w-3.5" />
                    {isSelectedToday ? 'Ôn ngay bộ từ này' : 'Ôn sớm bộ từ này'}
                  </button>

                  {isInstructorOrOwner && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          onOpenScheduleModal({
                            dateStr: selectedDateStr,
                            tab: 'custom_flashcards',
                            cardKeys: selectedDayData.srsDueCards.map((c) => c.key),
                          })
                        }
                        title="Đóng gói các từ đến hạn này thành một nhiệm vụ Flashcard có sao thưởng"
                        className="inline-flex items-center gap-1 rounded-xl border border-brand-300 bg-brand-50 px-2.5 py-2 text-[11px] font-bold text-brand-800 hover:bg-brand-100 dark:border-brand-800 dark:bg-brand-950/60 dark:text-brand-300"
                      >
                        <CalendarPlus className="h-3.5 w-3.5" />
                        Giao thành bài
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setSrsTargetDateDraft(
                            addDaysToDateString(selectedDateStr, 1)
                          );
                          setShowSrsRescheduleBar((prev) => !prev);
                        }}
                        title="Giãn tải: dời lịch ôn các thẻ này sang một ngày khác"
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-[11px] font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <CalendarClock className="h-3.5 w-3.5" />
                        Giãn lịch
                      </button>
                    </>
                  )}
                </div>

                {/* Thanh chọn ngày giãn tải SRS (chỉ Giáo viên) */}
                {isInstructorOrOwner && showSrsRescheduleBar && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-2.5 dark:border-amber-900 dark:bg-amber-950/40 space-y-2">
                    <div className="text-[11px] font-bold text-amber-900 dark:text-amber-200">
                      Dời {selectedDayData.srsDueCards.length} thẻ SRS sang ngày:
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="date"
                        value={srsTargetDateDraft}
                        onChange={(e) => setSrsTargetDateDraft(e.target.value)}
                        className="min-w-0 flex-1 rounded-lg border border-amber-300 bg-white px-2 py-1 text-xs dark:border-amber-800 dark:bg-slate-900"
                      />
                      <button
                        type="button"
                        disabled={busySrsReschedule || !srsTargetDateDraft}
                        onClick={async () => {
                          setBusySrsReschedule(true);
                          try {
                            await onRescheduleSrsCards(
                              selectedDayData.srsDueCards.map((c) => c.key),
                              srsTargetDateDraft
                            );
                            setShowSrsRescheduleBar(false);
                          } finally {
                            setBusySrsReschedule(false);
                          }
                        }}
                        className="rounded-lg bg-amber-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50"
                      >
                        {busySrsReschedule ? 'Đang dời...' : 'Xác nhận'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowSrsRescheduleBar(false)}
                        className="rounded-lg p-1 text-slate-500 hover:bg-white"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                {/* Danh sách thẻ đến hạn */}
                <div className="max-h-60 overflow-y-auto space-y-1.5 pr-0.5">
                  {selectedDayData.srsDueCards.map((card) => (
                    <div
                      key={card.key}
                      className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/40"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                              {card.keyword.term}
                            </span>
                            {card.ttsLang && (
                              <button
                                type="button"
                                onClick={() =>
                                  speakTextWithTts(card.keyword.term, card.ttsLang)
                                }
                                aria-label={`Phát âm ${card.keyword.term}`}
                                className="rounded p-0.5 text-slate-400 hover:text-brand-600"
                              >
                                <Volume2 className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-300">
                            {card.keyword.meaning}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500">
                            <span className="truncate max-w-[140px]">
                              {card.subject}
                            </span>
                            {card.isOverdue && (
                              <span className="inline-flex items-center gap-0.5 font-bold text-rose-600 dark:text-rose-400">
                                <AlertCircle className="h-2.5 w-2.5" />
                                Quá hạn từ {formatShortDayMonth(card.srs.nextReviewDate)}
                              </span>
                            )}
                          </div>
                        </div>
                        <SrsStatusBadge
                          bucket={card.bucket}
                          nextReviewDate={card.srs.nextReviewDate}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : isSelectedPast && selectedDayData.srsReviewedCards.length > 0 ? (
              <div className="max-h-48 overflow-y-auto space-y-1.5">
                {selectedDayData.srsReviewedCards.map((card) => (
                  <div
                    key={card.key}
                    className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200/70 bg-emerald-50/40 px-2.5 py-2 text-xs dark:border-emerald-900/50 dark:bg-emerald-950/20"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-slate-900 dark:text-white truncate">
                        {card.keyword.term}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {card.keyword.meaning}
                      </div>
                    </div>
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-200 p-3 text-center text-xs text-slate-500 dark:border-slate-800">
                {isSelectedPast
                  ? 'Không ghi nhận lượt ôn thẻ SRS nào trong ngày này.'
                  : 'Không có từ mới nào đến hạn ôn trong ngày này.'}
              </div>
            )}
          </div>

          {/* PHẦN 2: BÀI HỌC, FLASHCARD & BÀI TẬP ĐƯỢC LÊN LỊCH */}
          <div className="space-y-2.5 border-t border-slate-100 pt-3 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <h4 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-slate-700 dark:text-slate-200">
                <BookOpen className="h-3.5 w-3.5 text-brand-600" />
                <span>Bài học &amp; Nhiệm vụ ({selectedDayData.assignments.length})</span>
              </h4>
            </div>

            {selectedDayData.assignments.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 p-3 text-center text-xs text-slate-500 dark:border-slate-800 space-y-2">
                <p>Chưa có bài học hay bài tập nào được xếp cho ngày này.</p>
                {isInstructorOrOwner && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenScheduleModal({ dateStr: selectedDateStr, tab: 'lesson' })
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-brand-50 px-2.5 py-1 text-[11px] font-bold text-brand-700 hover:bg-brand-100 dark:bg-brand-950/60 dark:text-brand-300"
                  >
                    <Plus className="h-3 w-3" />
                    Thêm bài vào ngày {formatShortDayMonth(selectedDateStr)}
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                {selectedDayData.assignments.map((item) => {
                  const task = item.assignment;
                  const isEditingDate = reschedulingTaskId === task.id;
                  const isConfirmedForStudent =
                    item.myRecord?.instructorStatus === 'confirmed';

                  return (
                    <div
                      key={task.id}
                      className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950/40 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5 mb-1">
                            <span
                              className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-extrabold ${
                                item.taskType === 'flashcard'
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                  : item.taskType === 'quiz'
                                  ? 'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300'
                                  : 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300'
                              }`}
                            >
                              {item.taskType === 'flashcard' ? (
                                <>
                                  <Layers className="h-2.5 w-2.5" />
                                  Flashcard ({task.flashcards?.length || 0})
                                </>
                              ) : item.taskType === 'quiz' ? (
                                <>
                                  <ClipboardCheck className="h-2.5 w-2.5" />
                                  Quiz ({task.quizQuestions?.length || 0})
                                </>
                              ) : (
                                'Bài tập'
                              )}
                            </span>
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                              <Star className="h-2.5 w-2.5 fill-amber-400 text-amber-500" />
                              +{task.starsReward}
                            </span>
                            {isConfirmedForStudent && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                                <CheckCircle2 className="h-3 w-3" />
                                Đã xong
                              </span>
                            )}
                          </div>
                          <div className="text-xs font-extrabold text-slate-900 dark:text-white leading-snug">
                            {task.title}
                          </div>
                          {task.subject && (
                            <div className="text-[10px] text-slate-500 mt-0.5">
                              {task.subject}
                              {task.unitTitle ? ` • ${task.unitTitle}` : ''}
                            </div>
                          )}
                        </div>

                        {isInstructorOrOwner && (
                          <div className="flex shrink-0 items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => {
                                if (isEditingDate) {
                                  setReschedulingTaskId(null);
                                } else {
                                  setReschedulingTaskId(task.id);
                                  setRescheduleDateDraft(task.dueDate);
                                }
                              }}
                              title="Đổi ngày thực hiện"
                              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-brand-600 dark:hover:bg-slate-800"
                            >
                              <CalendarClock className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void onDeleteAssignment(task.id)}
                              title="Xóa nhiệm vụ"
                              className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Thanh đổi ngày nhanh */}
                      {isInstructorOrOwner && isEditingDate && (
                        <div className="flex items-center gap-1.5 rounded-lg bg-slate-50 p-1.5 dark:bg-slate-800">
                          <input
                            type="date"
                            value={rescheduleDateDraft}
                            onChange={(e) => setRescheduleDateDraft(e.target.value)}
                            className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-900"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              if (!rescheduleDateDraft) return;
                              await onRescheduleAssignment(
                                task.id,
                                rescheduleDateDraft
                              );
                              setReschedulingTaskId(null);
                              handleSelectDate(rescheduleDateDraft);
                            }}
                            className="rounded-md bg-brand-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-brand-700"
                          >
                            Lưu
                          </button>
                        </div>
                      )}

                      {/* Nút vào học Flashcard / Quiz */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {item.taskType === 'flashcard' &&
                          (task.flashcards?.length || 0) > 0 && (
                            <button
                              type="button"
                              onClick={() => onOpenFlashcardTask(task)}
                              className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-brand-700"
                            >
                              <Layers className="h-3 w-3" />
                              Học Flashcard
                            </button>
                          )}
                        {item.taskType === 'quiz' &&
                          (task.quizQuestions?.length || 0) > 0 && (
                            <button
                              type="button"
                              onClick={() => onOpenQuizTask(task)}
                              className="inline-flex items-center gap-1 rounded-lg bg-violet-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-violet-700"
                            >
                              <ClipboardCheck className="h-3 w-3" />
                              Làm Quiz
                            </button>
                          )}
                        {isInstructorOrOwner && (
                          <span className="ml-auto text-[10px] font-semibold text-slate-500">
                            Đã duyệt: {item.completedCount}/{item.targetCount}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* PHẦN 3: ĐỐI CHIẾU THỜI KHÓA BIỂU Ở TRƯỜNG (KHI BẬT LAYER) */}
          {filters.showSchoolTimetable && (
            <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <h4 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                <Calendar className="h-3.5 w-3.5 text-slate-400" />
                <span>
                  Thời khóa biểu ở trường ({selectedDayData.schoolSchedules.length} tiết)
                </span>
              </h4>
              {selectedDayData.schoolSchedules.length === 0 ? (
                <p className="text-xs text-slate-400">
                  Không có tiết học cố định nào trong thứ này.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {selectedDayData.schoolSchedules.map((sc) => (
                    <span
                      key={sc.id}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      {SESSION_OF_DAY_LABEL[sc.sessionOfDay]} T{sc.periodNumber}:{' '}
                      {sc.subject}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
