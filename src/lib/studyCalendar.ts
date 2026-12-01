import type {
  Assignment,
  LearningRecord,
  Lesson,
  LessonKeyword,
  ScheduleException,
  ScheduleItem,
  SrsCardProgress,
  SupportedTtsLang,
} from '@/types/domain';
import {
  addDaysToDateString,
  getDayOfWeekFromDateString,
  getMonthRange,
  getStartOfWeekMon,
} from './date';
import {
  classifySrsCardBucket,
  inferDefaultTtsLang,
  makeSrsCardKey,
  type SrsBucket,
} from './studyAiAndSrs';

export type CalendarViewMode = 'month' | 'week';

export interface CalendarLayerFilters {
  showSrsDue: boolean;
  showFlashcardTasks: boolean;
  showQuizTasks: boolean;
  showStandardTasks: boolean;
  showExceptions: boolean;
  showSchoolTimetable: boolean;
  subjectFilter: string; // 'ALL' hoặc tên giáo trình cụ thể
}

export const DEFAULT_CALENDAR_LAYER_FILTERS: CalendarLayerFilters = {
  showSrsDue: true,
  showFlashcardTasks: true,
  showQuizTasks: true,
  showStandardTasks: true,
  showExceptions: true,
  showSchoolTimetable: false,
  subjectFilter: 'ALL',
};

export interface CalendarGridCell {
  dateStr: string;
  dayNumber: number;
  dayOfWeek: number; // 0 = CN, 1 = T2 .. 6 = T7
  isCurrentMonth: boolean;
}

export interface CalendarSrsCardItem {
  key: string;
  lessonId: string;
  lessonTitle: string;
  subject: string;
  unitTitle: string;
  keyword: LessonKeyword;
  ttsLang: SupportedTtsLang;
  srs: SrsCardProgress;
  bucket: SrsBucket;
  isOverdue: boolean;
}

export interface CalendarAssignmentItem {
  assignment: Assignment;
  taskType: 'standard' | 'flashcard' | 'quiz';
  completedCount: number;
  submittedCount: number;
  targetCount: number;
  myRecord?: LearningRecord;
}

export type CalendarWorkloadLevel = 'none' | 'light' | 'medium' | 'heavy';

export interface CalendarDayData {
  dateStr: string;
  dayOfWeek: number;
  assignments: CalendarAssignmentItem[];
  srsDueCards: CalendarSrsCardItem[];
  srsReviewedCards: CalendarSrsCardItem[];
  srsDueBySubject: Array<{ subject: string; count: number; hasUrgent: boolean }>;
  exception?: ScheduleException;
  schoolSchedules: ScheduleItem[];
  workloadLevel: CalendarWorkloadLevel;
}

export interface CustomFlashcardCandidate {
  key: string;
  lessonId: string;
  lessonTitle: string;
  subject: string;
  unitTitle: string;
  keyword: LessonKeyword;
  ttsLang: SupportedTtsLang;
  srs?: SrsCardProgress;
  bucket: SrsBucket;
  isDueOnTargetDate: boolean;
}

/**
 * Sinh lưới ô ngày cho một tháng (bắt đầu từ Thứ Hai, kết thúc ở Chủ Nhật; 35 hoặc 42 ô).
 */
export function buildMonthGridCells(
  year: number,
  monthIndex0: number
): CalendarGridCell[] {
  const { firstDayStr, lastDayStr } = getMonthRange(year, monthIndex0);
  const gridStartStr = getStartOfWeekMon(firstDayStr);
  const lastDow = getDayOfWeekFromDateString(lastDayStr);
  const trailingDays = lastDow === 0 ? 0 : 7 - lastDow;
  const gridEndStr = addDaysToDateString(lastDayStr, trailingDays);

  const cells: CalendarGridCell[] = [];
  let cursor = gridStartStr;
  // An toàn tối đa 42 ô (6 hàng x 7 cột)
  for (let i = 0; i < 42; i++) {
    const [, m, d] = cursor.split('-').map(Number);
    cells.push({
      dateStr: cursor,
      dayNumber: d,
      dayOfWeek: getDayOfWeekFromDateString(cursor),
      isCurrentMonth: m - 1 === monthIndex0,
    });
    if (cursor === gridEndStr) break;
    cursor = addDaysToDateString(cursor, 1);
  }
  return cells;
}

/**
 * Sinh 7 ngày Thứ Hai -> Chủ Nhật chứa anchorDateStr.
 */
export function buildWeekDateStrings(anchorDateStr: string): string[] {
  const monday = getStartOfWeekMon(anchorDateStr);
  return Array.from({ length: 7 }, (_, idx) => addDaysToDateString(monday, idx));
}

/**
 * Chuẩn hóa nguồn gốc bài học cho một thẻ Flashcard thuộc Assignment
 * (đảm bảo thẻ nhặt lẻ từ nhiều bài học vẫn giữ nguyên khóa SRS gốc).
 */
export function resolveAssignmentCardMeta(
  keyword: LessonKeyword,
  assignment: Pick<Assignment, 'id' | 'lessonId' | 'subject' | 'unitTitle' | 'ttsLang'>
): {
  lessonId: string;
  subject: string;
  unitTitle: string;
  ttsLang: SupportedTtsLang;
} {
  const lessonId = keyword.sourceLessonId || assignment.lessonId || assignment.id;
  const subject = keyword.sourceSubject || assignment.subject || 'Giáo trình';
  const unitTitle = keyword.sourceUnitTitle || assignment.unitTitle || 'Chung';
  const ttsLang =
    keyword.ttsLang !== undefined
      ? keyword.ttsLang
      : inferDefaultTtsLang(subject, assignment.ttsLang);

  return { lessonId, subject, unitTitle, ttsLang };
}

/**
 * Xác định danh sách giáo trình duy nhất từ lessons, assignments và srsStates.
 */
export function collectCalendarSubjects(params: {
  lessons: Lesson[];
  assignments: Assignment[];
  srsStates: Record<string, SrsCardProgress>;
}): string[] {
  const set = new Set<string>();
  for (const l of params.lessons) {
    if (l.subject?.trim()) set.add(l.subject.trim());
  }
  for (const a of params.assignments) {
    if (a.subject?.trim()) set.add(a.subject.trim());
  }
  for (const s of Object.values(params.srsStates)) {
    if (s.subject?.trim()) set.add(s.subject.trim());
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'));
}

/**
 * Gom toàn bộ dữ liệu Lịch (SRS đến hạn, SRS đã ôn, Nhiệm vụ, Ngày nghỉ, TKB trường) theo từng ngày hiển thị.
 */
export function buildCalendarDayMap(params: {
  visibleDates: string[];
  todayStr: string;
  assignments: Assignment[];
  records: LearningRecord[];
  lessons: Lesson[];
  srsStates: Record<string, SrsCardProgress>;
  exceptions: ScheduleException[];
  schedules: ScheduleItem[];
  viewerRole: 'owner' | 'instructor' | 'student';
  viewerUid: string;
  selectedStudentUid?: string | null;
  totalStudentsCount: number;
  filters: CalendarLayerFilters;
}): Record<string, CalendarDayData> {
  const {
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
    totalStudentsCount,
    filters,
  } = params;

  const visibleSet = new Set(visibleDates);
  const lessonById = new Map<string, Lesson>();
  for (const l of lessons) {
    lessonById.set(l.id, l);
  }

  const exceptionByDate = new Map<string, ScheduleException>();
  for (const ex of exceptions) {
    exceptionByDate.set(ex.date, ex);
  }

  const schedulesByDow = new Map<number, ScheduleItem[]>();
  for (const sc of schedules) {
    const arr = schedulesByDow.get(sc.dayOfWeek) || [];
    arr.push(sc);
    schedulesByDow.set(sc.dayOfWeek, arr);
  }
  for (const [dow, arr] of schedulesByDow.entries()) {
    arr.sort((a, b) => {
      const order = { morning: 0, afternoon: 1, evening: 2 };
      const diff = order[a.sessionOfDay] - order[b.sessionOfDay];
      return diff !== 0 ? diff : (a.periodNumber || 0) - (b.periodNumber || 0);
    });
    schedulesByDow.set(dow, arr);
  }

  const dayMap: Record<string, CalendarDayData> = {};
  for (const dateStr of visibleDates) {
    const dow = getDayOfWeekFromDateString(dateStr);
    dayMap[dateStr] = {
      dateStr,
      dayOfWeek: dow,
      assignments: [],
      srsDueCards: [],
      srsReviewedCards: [],
      srsDueBySubject: [],
      exception: filters.showExceptions ? exceptionByDate.get(dateStr) : undefined,
      schoolSchedules: filters.showSchoolTimetable
        ? schedulesByDow.get(dow) || []
        : [],
      workloadLevel: 'none',
    };
  }

  // 1. Ánh xạ Assignments vào từng ngày theo dueDate
  for (const task of assignments) {
    if (!task.dueDate || !visibleSet.has(task.dueDate)) continue;
    const taskType = task.taskType || 'standard';

    if (taskType === 'flashcard' && !filters.showFlashcardTasks) continue;
    if (taskType === 'quiz' && !filters.showQuizTasks) continue;
    if (taskType === 'standard' && !filters.showStandardTasks) continue;

    if (
      filters.subjectFilter !== 'ALL' &&
      (task.subject || '').trim() !== filters.subjectFilter
    ) {
      continue;
    }

    // Lọc theo học sinh nếu đang xem với vai trò học sinh hoặc giáo viên đang chọn 1 học sinh
    if (viewerRole === 'student') {
      const isForMe =
        task.assignedStudentUids.includes('ALL') ||
        task.assignedStudentUids.includes(viewerUid);
      if (!isForMe) continue;
    } else if (selectedStudentUid) {
      const isForStudent =
        task.assignedStudentUids.includes('ALL') ||
        task.assignedStudentUids.includes(selectedStudentUid);
      if (!isForStudent) continue;
    }

    const taskRecords = records.filter((r) => r.assignmentId === task.id);
    const targetStudentUid =
      viewerRole === 'student' ? viewerUid : selectedStudentUid || null;
    const myRecord = targetStudentUid
      ? taskRecords.find((r) => r.studentUid === targetStudentUid)
      : undefined;

    const targetCount = task.assignedStudentUids.includes('ALL')
      ? Math.max(totalStudentsCount, 1)
      : task.assignedStudentUids.length;
    const completedCount = taskRecords.filter(
      (r) => r.instructorStatus === 'confirmed'
    ).length;
    const submittedCount = taskRecords.filter(
      (r) => r.studentStatus === 'submitted'
    ).length;

    dayMap[task.dueDate].assignments.push({
      assignment: task,
      taskType,
      completedCount,
      submittedCount,
      targetCount,
      myRecord,
    });
  }

  // 2. Ánh xạ tiến độ SRS (từ mới đến hạn hôm nay/tương lai & từ đã ôn trong quá khứ)
  if (filters.showSrsDue) {
    const srsEntries = Object.values(srsStates);

    for (const srs of srsEntries) {
      if (!srs || !srs.term?.trim() || srs.level === 0) continue;

      const linkedLesson = lessonById.get(srs.lessonId);
      const subject = (linkedLesson?.subject || srs.subject || 'Giáo trình').trim();
      if (filters.subjectFilter !== 'ALL' && subject !== filters.subjectFilter) {
        continue;
      }

      const unitTitle = linkedLesson?.unitTitle?.trim() || srs.unitTitle || 'Chung';
      const lessonTitle = linkedLesson?.title || srs.unitTitle || 'Bài học';
      const matchedKw = linkedLesson?.keywords.find(
        (kw) =>
          makeSrsCardKey(linkedLesson.id, kw.term) === srs.key ||
          kw.term.trim().toLowerCase() === srs.term.trim().toLowerCase()
      );
      const ttsLang =
        matchedKw?.ttsLang !== undefined
          ? matchedKw.ttsLang
          : srs.ttsLang !== undefined
          ? srs.ttsLang
          : inferDefaultTtsLang(subject, linkedLesson?.ttsLang);

      const keyword: LessonKeyword = matchedKw
        ? {
            ...matchedKw,
            sourceLessonId: srs.lessonId,
            sourceSubject: subject,
            sourceUnitTitle: unitTitle,
          }
        : {
            term: srs.term,
            meaning: srs.meaning,
            example: srs.example || '',
            pronunciation: srs.pronunciation || '',
            ttsLang,
            sourceLessonId: srs.lessonId,
            sourceSubject: subject,
            sourceUnitTitle: unitTitle,
          };

      const bucket = classifySrsCardBucket(srs, todayStr);

      // 2a. Đến hạn hôm nay (gộp cả các thẻ quá hạn nextReviewDate <= todayStr) hoặc dự báo tương lai (nextReviewDate > todayStr)
      if (srs.nextReviewDate) {
        if (srs.nextReviewDate <= todayStr) {
          if (visibleSet.has(todayStr)) {
            dayMap[todayStr].srsDueCards.push({
              key: srs.key,
              lessonId: srs.lessonId,
              lessonTitle,
              subject,
              unitTitle,
              keyword,
              ttsLang,
              srs,
              bucket,
              isOverdue: srs.nextReviewDate < todayStr,
            });
          }
        } else if (visibleSet.has(srs.nextReviewDate)) {
          dayMap[srs.nextReviewDate].srsDueCards.push({
            key: srs.key,
            lessonId: srs.lessonId,
            lessonTitle,
            subject,
            unitTitle,
            keyword,
            ttsLang,
            srs,
            bucket,
            isOverdue: false,
          });
        }
      }

      // 2b. Lịch sử đã ôn trong quá khứ (hoặc đã ôn hôm nay)
      const reviewedDates = new Set<string>();
      if (Array.isArray(srs.history) && srs.history.length > 0) {
        for (const h of srs.history) {
          if (h?.date && visibleSet.has(h.date)) {
            reviewedDates.add(h.date);
          }
        }
      } else if (srs.lastReviewedDate && visibleSet.has(srs.lastReviewedDate)) {
        reviewedDates.add(srs.lastReviewedDate);
      }

      for (const rDate of reviewedDates) {
        dayMap[rDate].srsReviewedCards.push({
          key: srs.key,
          lessonId: srs.lessonId,
          lessonTitle,
          subject,
          unitTitle,
          keyword,
          ttsLang,
          srs,
          bucket,
          isOverdue: false,
        });
      }
    }
  }

  // 3. Sắp xếp ưu tiên & tính tải ôn tập cho từng ngày
  const bucketRank: Record<SrsBucket, number> = {
    struggling: 0,
    due_soon: 1,
    new: 2,
    mastered: 3,
  };

  for (const dateStr of visibleDates) {
    const day = dayMap[dateStr];
    day.srsDueCards.sort((a, b) => {
      if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
      const bDiff = bucketRank[a.bucket] - bucketRank[b.bucket];
      if (bDiff !== 0) return bDiff;
      return a.srs.nextReviewDate.localeCompare(b.srs.nextReviewDate);
    });

    const subjectCountMap = new Map<string, { count: number; hasUrgent: boolean }>();
    for (const c of day.srsDueCards) {
      const prev = subjectCountMap.get(c.subject) || { count: 0, hasUrgent: false };
      prev.count += 1;
      if (c.isOverdue || c.bucket === 'struggling') {
        prev.hasUrgent = true;
      }
      subjectCountMap.set(c.subject, prev);
    }
    day.srsDueBySubject = Array.from(subjectCountMap.entries())
      .map(([subject, info]) => ({
        subject,
        count: info.count,
        hasUrgent: info.hasUrgent,
      }))
      .sort((a, b) => b.count - a.count);

    // Điểm tải ước lượng: mỗi bài tập = 4 điểm, mỗi thẻ SRS đến hạn = 1 điểm
    const loadScore = day.assignments.length * 4 + day.srsDueCards.length;
    if (loadScore === 0) {
      day.workloadLevel = 'none';
    } else if (loadScore <= 8) {
      day.workloadLevel = 'light';
    } else if (loadScore <= 18) {
      day.workloadLevel = 'medium';
    } else {
      day.workloadLevel = 'heavy';
    }
  }

  return dayMap;
}

/**
 * Xây dựng danh sách tất cả thẻ từ vựng trong Thư viện kèm trạng thái SRS
 * để giáo viên tự nhặt thẻ lẻ tạo bộ Flashcard lên lịch cho một ngày cụ thể.
 */
export function buildCustomFlashcardCandidates(params: {
  lessons: Lesson[];
  srsStates: Record<string, SrsCardProgress>;
  todayStr: string;
  targetDateStr: string;
}): CustomFlashcardCandidate[] {
  const { lessons, srsStates, todayStr, targetDateStr } = params;
  const list: CustomFlashcardCandidate[] = [];

  for (const lesson of lessons) {
    const unitTitle = lesson.unitTitle?.trim() || 'Chung';
    const lessonTts = inferDefaultTtsLang(lesson.subject, lesson.ttsLang);

    for (const kw of lesson.keywords) {
      if (!kw.term.trim()) continue;
      const key = makeSrsCardKey(lesson.id, kw.term);
      const srs = srsStates[key];
      const bucket = classifySrsCardBucket(srs, todayStr);
      const isDueOnTargetDate = Boolean(
        srs &&
          srs.level > 0 &&
          srs.nextReviewDate &&
          (targetDateStr === todayStr
            ? srs.nextReviewDate <= todayStr
            : srs.nextReviewDate === targetDateStr)
      );

      const ttsLang = kw.ttsLang !== undefined ? kw.ttsLang : lessonTts;
      list.push({
        key,
        lessonId: lesson.id,
        lessonTitle: lesson.title,
        subject: lesson.subject,
        unitTitle,
        keyword: {
          ...kw,
          ttsLang,
          sourceLessonId: lesson.id,
          sourceSubject: lesson.subject,
          sourceUnitTitle: unitTitle,
        },
        ttsLang,
        srs,
        bucket,
        isDueOnTargetDate,
      });
    }
  }

  const bucketRank: Record<SrsBucket, number> = {
    struggling: 0,
    due_soon: 1,
    new: 2,
    mastered: 3,
  };

  return list.sort((a, b) => {
    if (a.isDueOnTargetDate !== b.isDueOnTargetDate) {
      return a.isDueOnTargetDate ? -1 : 1;
    }
    const diff = bucketRank[a.bucket] - bucketRank[b.bucket];
    if (diff !== 0) return diff;
    return a.subject.localeCompare(b.subject, 'vi');
  });
}

/**
 * Thống kê nhanh 7 ngày tới kể từ todayStr (dùng cho thẻ tóm tắt trên Sidebar Lịch).
 */
export function computeUpcoming7DaysSummary(params: {
  todayStr: string;
  assignments: Assignment[];
  srsStates: Record<string, SrsCardProgress>;
  viewerRole: 'owner' | 'instructor' | 'student';
  viewerUid: string;
  selectedStudentUid?: string | null;
}): {
  dueTodayCount: number;
  overdueCount: number;
  dueNext7DaysCount: number;
  scheduledTasksNext7Days: number;
} {
  const {
    todayStr,
    assignments,
    srsStates,
    viewerRole,
    viewerUid,
    selectedStudentUid,
  } = params;
  const end7Str = addDaysToDateString(todayStr, 6);

  let dueTodayCount = 0;
  let overdueCount = 0;
  let dueNext7DaysCount = 0;

  for (const srs of Object.values(srsStates)) {
    if (!srs || srs.level === 0 || !srs.nextReviewDate) continue;
    if (srs.nextReviewDate <= todayStr) {
      dueTodayCount += 1;
      dueNext7DaysCount += 1;
      if (srs.nextReviewDate < todayStr) overdueCount += 1;
    } else if (srs.nextReviewDate <= end7Str) {
      dueNext7DaysCount += 1;
    }
  }

  let scheduledTasksNext7Days = 0;
  for (const task of assignments) {
    if (!task.dueDate || task.dueDate < todayStr || task.dueDate > end7Str) {
      continue;
    }
    if (viewerRole === 'student') {
      if (
        !task.assignedStudentUids.includes('ALL') &&
        !task.assignedStudentUids.includes(viewerUid)
      ) {
        continue;
      }
    } else if (selectedStudentUid) {
      if (
        !task.assignedStudentUids.includes('ALL') &&
        !task.assignedStudentUids.includes(selectedStudentUid)
      ) {
        continue;
      }
    }
    scheduledTasksNext7Days += 1;
  }

  return {
    dueTodayCount,
    overdueCount,
    dueNext7DaysCount,
    scheduledTasksNext7Days,
  };
}

export const DEFAULT_AUTO_SRS_BATCH_SIZE = 15;

/**
 * Tạo ID chuẩn cho phiếu báo cáo hoàn thành ôn tập SRS tự động trong ngày.
 * KHÔNG bắt đầu bằng 'srs_' để không bị listLearningRecords ẩn, và kết thúc bằng `_${studentUid}` để khớp Firestore Rules.
 */
export function makeDailySrsReviewRecordId(
  todayStr: string,
  studentUid: string
): string {
  return `daily_review_${todayStr}_${studentUid}`;
}

export interface TodayAutoSrsSubjectGroup {
  subject: string;
  cards: CalendarSrsCardItem[];
  urgentCount: number;
}

export interface TodayAutoSrsReviewSummary {
  dueCards: CalendarSrsCardItem[];
  bySubject: TodayAutoSrsSubjectGroup[];
  urgentCount: number;
  overdueCount: number;
  excludedDuplicateCount: number;
  reviewedTodayCount: number;
}

/**
 * Tự động gom các thẻ SRS đến hạn cần ôn lại cho mục "Hôm nay học gì",
 * có khử trùng lặp với các bài Flashcard chưa hoàn thành đã được giáo viên giao hôm nay.
 */
export function buildTodayAutoSrsReviewSummary(params: {
  todayStr: string;
  lessons: Lesson[];
  srsStates: Record<string, SrsCardProgress>;
  todayPendingFlashcardTasks: Assignment[];
}): TodayAutoSrsReviewSummary {
  const { todayStr, lessons, srsStates, todayPendingFlashcardTasks } = params;

  // 1. Tập khóa SRS đã nằm trong các bài Flashcard chưa xong hôm nay -> tránh hiện trùng
  const duplicateKeys = new Set<string>();
  const duplicateTermFallback = new Set<string>();
  for (const task of todayPendingFlashcardTasks) {
    const taskCards =
      task.flashcards && task.flashcards.length > 0
        ? task.flashcards
        : lessons.find((l) => l.id === task.lessonId)?.keywords || [];
    for (const kw of taskCards) {
      if (!kw.term?.trim()) continue;
      const meta = resolveAssignmentCardMeta(kw, task);
      duplicateKeys.add(makeSrsCardKey(meta.lessonId, kw.term));
      duplicateTermFallback.add(
        `${meta.subject.trim().toLowerCase()}::${kw.term.trim().toLowerCase()}`
      );
    }
  }

  const lessonById = new Map<string, Lesson>();
  for (const l of lessons) {
    lessonById.set(l.id, l);
  }

  const dueCards: CalendarSrsCardItem[] = [];
  let excludedDuplicateCount = 0;
  let reviewedTodayCount = 0;

  for (const srs of Object.values(srsStates)) {
    if (!srs || !srs.term?.trim() || srs.level === 0) continue;

    // Kiểm tra đã ôn trong hôm nay chưa (để hiển thị trạng thái hoàn thành)
    const reviewedToday = Array.isArray(srs.history) && srs.history.length > 0
      ? srs.history.some((h) => h?.date === todayStr)
      : srs.lastReviewedDate === todayStr;
    if (reviewedToday) {
      reviewedTodayCount += 1;
    }

    // Chỉ lấy thẻ đang đến hạn hoặc quá hạn tính tới hôm nay
    if (!srs.nextReviewDate || srs.nextReviewDate > todayStr) continue;

    const linkedLesson = lessonById.get(srs.lessonId);
    const subject = (linkedLesson?.subject || srs.subject || 'Giáo trình').trim();
    const unitTitle = linkedLesson?.unitTitle?.trim() || srs.unitTitle || 'Chung';
    const lessonTitle = linkedLesson?.title || srs.unitTitle || 'Bài học';

    const exactKey = makeSrsCardKey(srs.lessonId, srs.term);
    const fallbackKey = `${subject.toLowerCase()}::${srs.term.trim().toLowerCase()}`;
    if (duplicateKeys.has(exactKey) || duplicateTermFallback.has(fallbackKey)) {
      excludedDuplicateCount += 1;
      continue;
    }

    const matchedKw = linkedLesson?.keywords.find(
      (kw) =>
        makeSrsCardKey(linkedLesson.id, kw.term) === srs.key ||
        kw.term.trim().toLowerCase() === srs.term.trim().toLowerCase()
    );
    const ttsLang =
      matchedKw?.ttsLang !== undefined
        ? matchedKw.ttsLang
        : srs.ttsLang !== undefined
        ? srs.ttsLang
        : inferDefaultTtsLang(subject, linkedLesson?.ttsLang);

    const keyword: LessonKeyword = matchedKw
      ? {
          ...matchedKw,
          sourceLessonId: srs.lessonId,
          sourceSubject: subject,
          sourceUnitTitle: unitTitle,
        }
      : {
          term: srs.term,
          meaning: srs.meaning,
          example: srs.example || '',
          pronunciation: srs.pronunciation || '',
          ttsLang,
          sourceLessonId: srs.lessonId,
          sourceSubject: subject,
          sourceUnitTitle: unitTitle,
        };

    const bucket = classifySrsCardBucket(srs, todayStr);
    dueCards.push({
      key: srs.key,
      lessonId: srs.lessonId,
      lessonTitle,
      subject,
      unitTitle,
      keyword,
      ttsLang,
      srs,
      bucket,
      isOverdue: srs.nextReviewDate < todayStr,
    });
  }

  // Ưu tiên: Hay quên (struggling) -> Quá hạn lâu nhất -> Tạm nhớ
  const bucketRank: Record<SrsBucket, number> = {
    struggling: 0,
    due_soon: 1,
    new: 2,
    mastered: 3,
  };
  dueCards.sort((a, b) => {
    const bDiff = bucketRank[a.bucket] - bucketRank[b.bucket];
    if (bDiff !== 0) return bDiff;
    if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
    return a.srs.nextReviewDate.localeCompare(b.srs.nextReviewDate);
  });

  const subjectMap = new Map<string, TodayAutoSrsSubjectGroup>();
  let urgentCount = 0;
  let overdueCount = 0;

  for (const card of dueCards) {
    const isUrgent = card.bucket === 'struggling' || card.isOverdue;
    if (isUrgent) urgentCount += 1;
    if (card.isOverdue) overdueCount += 1;

    const group = subjectMap.get(card.subject) || {
      subject: card.subject,
      cards: [],
      urgentCount: 0,
    };
    group.cards.push(card);
    if (isUrgent) group.urgentCount += 1;
    subjectMap.set(card.subject, group);
  }

  const bySubject = Array.from(subjectMap.values()).sort(
    (a, b) => b.cards.length - a.cards.length
  );

  return {
    dueCards,
    bySubject,
    urgentCount,
    overdueCount,
    excludedDuplicateCount,
    reviewedTodayCount,
  };
}

export interface DailySrsReviewStats {
  total: number;
  easyCount: number;
  goodCount: number;
  forgotCount: number;
  reviewedSrsPatch: Record<string, SrsCardProgress>;
  summaryNote: string;
}

/**
 * Tổng hợp toàn bộ các thẻ SRS đã được học sinh ôn trong một ngày `dateStr` (gộp qua nhiều lượt trong ngày).
 * Giúp phiếu `daily_review_${dateStr}_${studentUid}` luôn phản ánh đúng tổng số thẻ đã ôn thay vì chỉ lượt cuối cùng.
 */
export function summarizeDailySrsStates(
  srsStates: Record<string, SrsCardProgress>,
  dateStr: string
): DailySrsReviewStats {
  let easyCount = 0;
  let goodCount = 0;
  let forgotCount = 0;
  const reviewedSrsPatch: Record<string, SrsCardProgress> = {};

  for (const [key, srs] of Object.entries(srsStates)) {
    if (!srs || !srs.term?.trim() || srs.level === 0) continue;

    const historyEntry = Array.isArray(srs.history)
      ? srs.history.find((h) => h && h.date === dateStr)
      : undefined;
    const isReviewedOnDate =
      Boolean(historyEntry) || srs.lastReviewedDate === dateStr;
    if (!isReviewedOnDate) continue;

    const rating = historyEntry?.rating || srs.lastRating || 'good';
    if (rating === 'easy') easyCount += 1;
    else if (rating === 'forgot') forgotCount += 1;
    else goodCount += 1;

    reviewedSrsPatch[key] = srs;
  }

  const total = Object.keys(reviewedSrsPatch).length;
  const summaryNote = `Đã ôn xong ${total} thẻ Flashcard hôm nay (Nhớ kỹ: ${easyCount}, Tạm nhớ: ${goodCount}, Cần ôn lại: ${forgotCount}).`;

  return {
    total,
    easyCount,
    goodCount,
    forgotCount,
    reviewedSrsPatch,
    summaryNote,
  };
}

export interface SubmissionFlashcardEntry {
  key: string;
  keyword: LessonKeyword;
  subject: string;
  unitTitle: string;
  ttsLang: SupportedTtsLang;
  srsProg?: SrsCardProgress;
}

/**
 * Dựng danh sách thẻ Flashcard hiển thị trong SubmissionDetailModal:
 * - Ưu tiên lấy từ `assignment.flashcards` hoặc `lesson.keywords` nếu có.
 * - Với phiếu ôn tập tự do/tự động (`assignment === null && lesson === null`, VD: `daily_review_...`),
 *   tự động tổng hợp thẻ từ `record.srsStates` kết hợp các thẻ có lịch sử ôn đúng ngày `record.date` trong `studentSrs`.
 */
export function buildSubmissionFlashcardEntries(params: {
  record: Pick<LearningRecord, 'date' | 'srsStates'>;
  assignment?: Assignment | null;
  lesson?: Lesson | null;
  studentSrs: Record<string, SrsCardProgress>;
  defaultTtsLang: SupportedTtsLang;
}): SubmissionFlashcardEntry[] {
  const { record, assignment, lesson, studentSrs, defaultTtsLang } = params;
  const mergedSrsMap: Record<string, SrsCardProgress> = {
    ...(record.srsStates || {}),
  };
  for (const [k, srsVal] of Object.entries(studentSrs)) {
    const recVal = mergedSrsMap[k];
    if (
      !recVal ||
      (srsVal.lastReviewedDate || '') >= (recVal.lastReviewedDate || '')
    ) {
      mergedSrsMap[k] = srsVal;
    }
  }

  const staticKeywords: LessonKeyword[] =
    assignment?.flashcards && assignment.flashcards.length > 0
      ? assignment.flashcards
      : lesson?.keywords && lesson.keywords.length > 0
      ? lesson.keywords
      : [];

  if (staticKeywords.length > 0) {
    return staticKeywords.map((card) => {
      const targetLessonId =
        card.sourceLessonId || assignment?.lessonId || lesson?.id || '';
      const subject =
        card.sourceSubject || assignment?.subject || lesson?.subject || '';
      const unitTitle =
        card.sourceUnitTitle || assignment?.unitTitle || lesson?.unitTitle || '';
      const targetTermClean = card.term.trim().toLowerCase().replace(/\s+/g, '_');
      const directKey = targetLessonId
        ? makeSrsCardKey(targetLessonId, card.term)
        : '';

      let srsProg = directKey ? mergedSrsMap[directKey] : undefined;
      if (!srsProg) {
        const foundKey = Object.keys(mergedSrsMap).find((k) =>
          k.endsWith(`::${targetTermClean}`)
        );
        if (foundKey) {
          srsProg = mergedSrsMap[foundKey];
        }
      }

      const ttsLang =
        card.ttsLang !== undefined
          ? card.ttsLang
          : defaultTtsLang || inferDefaultTtsLang(subject);

      return {
        key: directKey || `${targetTermClean}_${subject}`,
        keyword: card,
        subject,
        unitTitle,
        ttsLang,
        srsProg,
      };
    });
  }

  // Trường hợp phiếu ôn tập SRS tổng hợp trong ngày (không gắn 1 bài cố định)
  const recordSrsKeys = new Set(Object.keys(record.srsStates || {}));
  const collected = new Map<string, SrsCardProgress>();

  for (const [key, srs] of Object.entries(mergedSrsMap)) {
    if (!srs || !srs.term?.trim()) continue;
    const reviewedOnRecordDate =
      (Array.isArray(srs.history) &&
        srs.history.some((h) => h && h.date === record.date)) ||
      srs.lastReviewedDate === record.date;

    if (recordSrsKeys.has(key) || reviewedOnRecordDate) {
      collected.set(key, srs);
    }
  }

  // Sắp xếp ưu tiên: Cần ôn lại -> Tạm nhớ -> Nhớ kỹ
  const ratingOrder: Record<string, number> = {
    forgot: 0,
    good: 1,
    easy: 2,
  };

  return Array.from(collected.entries())
    .sort(([, a], [, b]) => {
      const rA = ratingOrder[a.lastRating || 'good'] ?? 1;
      const rB = ratingOrder[b.lastRating || 'good'] ?? 1;
      if (rA !== rB) return rA - rB;
      return (a.subject || '').localeCompare(b.subject || '', 'vi');
    })
    .map(([key, srs]) => {
      const subject = srs.subject || '';
      const ttsLang =
        srs.ttsLang !== undefined ? srs.ttsLang : inferDefaultTtsLang(subject);
      return {
        key,
        keyword: {
          term: srs.term,
          meaning: srs.meaning,
          example: srs.example || '',
          pronunciation: srs.pronunciation || '',
          ttsLang,
          sourceLessonId: srs.lessonId,
          sourceSubject: subject,
          sourceUnitTitle: srs.unitTitle,
        },
        subject,
        unitTitle: srs.unitTitle || '',
        ttsLang,
        srsProg: srs,
      };
    });
}


