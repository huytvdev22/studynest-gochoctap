import { describe, expect, it } from 'vitest';
import { Timestamp } from 'firebase/firestore';
import {
  formatMonthYearVi,
  formatShortDayMonth,
  getMonthRange,
  getStartOfWeekMon,
  parseYearMonthFromDateStr,
} from '@/lib/date';
import {
  buildCalendarDayMap,
  buildCustomFlashcardCandidates,
  buildMonthGridCells,
  buildSubmissionFlashcardEntries,
  buildTodayAutoSrsReviewSummary,
  buildWeekDateStrings,
  computeUpcoming7DaysSummary,
  DEFAULT_CALENDAR_LAYER_FILTERS,
  makeDailySrsReviewRecordId,
  resolveAssignmentCardMeta,
  summarizeDailySrsStates,
} from '@/lib/studyCalendar';
import { makeSrsCardKey } from '@/lib/studyAiAndSrs';
import type {
  Assignment,
  LearningRecord,
  Lesson,
  ScheduleException,
  ScheduleItem,
  SrsCardProgress,
} from '@/types/domain';

const nowTs = Timestamp.fromDate(new Date('2026-11-26T00:00:00Z'));

describe('Calendar Date Helpers', () => {
  it('tính đúng khoảng tháng cho năm nhuận và năm thường', () => {
    expect(getMonthRange(2024, 1)).toEqual({
      firstDayStr: '2024-02-01',
      lastDayStr: '2024-02-29',
      daysInMonth: 29,
    });
    expect(getMonthRange(2026, 1)).toEqual({
      firstDayStr: '2026-02-01',
      lastDayStr: '2026-02-28',
      daysInMonth: 28,
    });
    expect(formatMonthYearVi(2026, 10)).toBe('Tháng 11, 2026');
    expect(formatShortDayMonth('2026-11-26')).toBe('26/11');
    expect(parseYearMonthFromDateStr('2026-11-26')).toEqual({
      year: 2026,
      monthIndex0: 10,
    });
  });

  it('tính đúng Thứ Hai đầu tuần cho mọi ngày kể cả Chủ Nhật', () => {
    // 2026-11-26 là Thứ Năm -> Thứ Hai là 2026-11-23
    expect(getStartOfWeekMon('2026-11-26')).toBe('2026-11-23');
    // 2026-11-29 là Chủ Nhật -> Thứ Hai vẫn là 2026-11-23
    expect(getStartOfWeekMon('2026-11-29')).toBe('2026-11-23');
    // 2026-11-23 là Thứ Hai
    expect(getStartOfWeekMon('2026-11-23')).toBe('2026-11-23');
  });

  it('buildMonthGridCells luôn bắt đầu từ Thứ Hai và kết thúc ở Chủ Nhật', () => {
    const cellsOct2026 = buildMonthGridCells(2026, 9); // Tháng 10/2026
    expect(cellsOct2026.length % 7).toBe(0);
    expect(cellsOct2026.length).toBeGreaterThanOrEqual(35);
    expect(cellsOct2026[0].dayOfWeek).toBe(1); // Thứ 2
    expect(cellsOct2026[cellsOct2026.length - 1].dayOfWeek).toBe(0); // Chủ Nhật
    expect(cellsOct2026.filter((c) => c.isCurrentMonth)).toHaveLength(31);
  });

  it('buildWeekDateStrings sinh chính xác 7 ngày qua ranh giới tháng', () => {
    // 2026-11-30 là Thứ Hai -> tuần kéo sang 2026-12-06
    const week = buildWeekDateStrings('2026-12-02');
    expect(week).toEqual([
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
    ]);
  });
});

describe('Study Calendar Engine (SRS Forecast & Assignments)', () => {
  const sampleLessons: Lesson[] = [
    {
      id: 'les_en_1',
      classId: 'cls_1',
      subject: 'Everybody Up 1',
      unitTitle: 'Unit 1: First Day',
      ttsLang: 'en-US',
      title: 'School Supplies',
      goal: 'Nhớ đồ dùng học tập',
      keywords: [
        { term: 'pen', meaning: 'cây bút mực', example: 'This is a pen.' },
        { term: 'pencil', meaning: 'bút chì', example: 'I have a pencil.' },
        { term: 'eraser', meaning: 'cục tẩy', example: 'Use an eraser.' },
      ],
      explanation: '',
      resourceUrl: '',
      status: 'published',
      createdBy: 'owner_1',
      createdAt: nowTs,
      updatedAt: nowTs,
    },
    {
      id: 'les_zh_1',
      classId: 'cls_1',
      subject: 'Tiếng Trung HSK 1',
      unitTitle: 'Bài 1',
      ttsLang: 'zh-CN',
      title: 'Chào hỏi cơ bản',
      goal: '',
      keywords: [
        { term: '你好', meaning: 'xin chào', example: '你好！' },
      ],
      explanation: '',
      resourceUrl: '',
      status: 'published',
      createdBy: 'owner_1',
      createdAt: nowTs,
      updatedAt: nowTs,
    },
  ];

  const penKey = makeSrsCardKey('les_en_1', 'pen');
  const pencilKey = makeSrsCardKey('les_en_1', 'pencil');
  const niHaoKey = makeSrsCardKey('les_zh_1', '你好');

  const sampleSrs: Record<string, SrsCardProgress> = {
    [penKey]: {
      key: penKey,
      lessonId: 'les_en_1',
      subject: 'Everybody Up 1',
      unitTitle: 'Unit 1: First Day',
      term: 'pen',
      meaning: 'cây bút mực',
      example: '',
      level: 1,
      streakCorrect: 0,
      lastReviewedDate: '2026-11-23',
      nextReviewDate: '2026-11-24', // Quá hạn 2 ngày so với 2026-11-26
      history: [{ date: '2026-11-23', rating: 'forgot', intervalDays: 1 }],
    },
    [pencilKey]: {
      key: pencilKey,
      lessonId: 'les_en_1',
      subject: 'Everybody Up 1',
      unitTitle: 'Unit 1: First Day',
      term: 'pencil',
      meaning: 'bút chì',
      example: '',
      level: 2,
      streakCorrect: 1,
      lastReviewedDate: '2026-11-25',
      nextReviewDate: '2026-11-28', // Tương lai +2 ngày
      history: [{ date: '2026-11-25', rating: 'good', intervalDays: 3 }],
    },
    [niHaoKey]: {
      key: niHaoKey,
      lessonId: 'les_zh_1',
      subject: 'Tiếng Trung HSK 1',
      unitTitle: 'Bài 1',
      term: '你好',
      meaning: 'xin chào',
      example: '',
      level: 2,
      streakCorrect: 1,
      lastReviewedDate: '2026-11-23',
      nextReviewDate: '2026-11-26', // Đến hạn đúng hôm nay
      history: [{ date: '2026-11-23', rating: 'good', intervalDays: 3 }],
    },
  };

  const sampleAssignments: Assignment[] = [
    {
      id: 'tsk_1',
      classId: 'cls_1',
      sessionId: null,
      lessonId: 'les_en_1',
      title: 'Học bài: School Supplies',
      description: '',
      dueDate: '2026-11-28',
      assignedStudentUids: ['ALL'],
      starsReward: 3,
      taskType: 'flashcard',
      subject: 'Everybody Up 1',
      unitTitle: 'Unit 1: First Day',
      flashcards: sampleLessons[0].keywords,
      createdBy: 'owner_1',
      createdAt: nowTs,
      updatedAt: nowTs,
    },
    {
      id: 'tsk_2',
      classId: 'cls_1',
      sessionId: null,
      lessonId: null,
      title: 'Kiểm tra Unit 1',
      description: '',
      dueDate: '2026-11-29',
      assignedStudentUids: ['stu_2'],
      starsReward: 5,
      taskType: 'quiz',
      subject: 'Everybody Up 1',
      createdBy: 'owner_1',
      createdAt: nowTs,
      updatedAt: nowTs,
    },
  ];

  const sampleRecords: LearningRecord[] = [];
  const sampleExceptions: ScheduleException[] = [
    {
      id: '2026-11-29',
      classId: 'cls_1',
      date: '2026-11-29',
      reason: 'Nghỉ cuối tuần gia đình đi chơi',
      isDayOff: true,
      createdBy: 'owner_1',
      createdAt: nowTs,
    },
  ];
  const sampleSchedules: ScheduleItem[] = [];

  it('gom thẻ SRS quá hạn vào đúng ngày hôm nay, thẻ tương lai vào đúng ngày dự báo và thẻ quá khứ vào lịch sử đã ôn', () => {
    const visibleDates = buildWeekDateStrings('2026-11-26');
    const dayMap = buildCalendarDayMap({
      visibleDates,
      todayStr: '2026-11-26',
      assignments: sampleAssignments,
      records: sampleRecords,
      lessons: sampleLessons,
      srsStates: sampleSrs,
      exceptions: sampleExceptions,
      schedules: sampleSchedules,
      viewerRole: 'owner',
      viewerUid: 'owner_1',
      selectedStudentUid: 'stu_1',
      totalStudentsCount: 2,
      filters: DEFAULT_CALENDAR_LAYER_FILTERS,
    });

    // Hôm nay (26/11): có 'pen' (quá hạn từ 24/11) và '你好' (đến hạn đúng 26/11)
    expect(dayMap['2026-11-26'].srsDueCards.map((c) => c.keyword.term)).toEqual([
      'pen',
      '你好',
    ]);
    expect(dayMap['2026-11-26'].srsDueCards[0].isOverdue).toBe(true);
    expect(dayMap['2026-11-26'].srsDueCards[1].isOverdue).toBe(false);

    // Quá khứ (24/11): không hiện thẻ quá hạn như "đến hạn" ở quá khứ nữa
    expect(dayMap['2026-11-24'].srsDueCards).toHaveLength(0);
    // Quá khứ (23/11): ghi nhận 2 thẻ đã ôn (pen, 你好)
    expect(dayMap['2026-11-23'].srsReviewedCards).toHaveLength(2);
    // Tương lai (28/11): dự báo 'pencil' đến hạn + có bài tsk_1
    expect(dayMap['2026-11-28'].srsDueCards.map((c) => c.keyword.term)).toEqual([
      'pencil',
    ]);
    expect(dayMap['2026-11-28'].assignments.map((a) => a.assignment.id)).toEqual([
      'tsk_1',
    ]);
    // 29/11: tsk_2 chỉ giao cho stu_2 nên khi chọn stu_1 sẽ bị ẩn, nhưng vẫn hiện ngày nghỉ
    expect(dayMap['2026-11-29'].assignments).toHaveLength(0);
    expect(dayMap['2026-11-29'].exception?.isDayOff).toBe(true);
  });

  it('lọc chính xác theo Giáo trình (subjectFilter) và lớp hiển thị (filters)', () => {
    const visibleDates = buildWeekDateStrings('2026-11-26');
    const dayMap = buildCalendarDayMap({
      visibleDates,
      todayStr: '2026-11-26',
      assignments: sampleAssignments,
      records: sampleRecords,
      lessons: sampleLessons,
      srsStates: sampleSrs,
      exceptions: sampleExceptions,
      schedules: sampleSchedules,
      viewerRole: 'owner',
      viewerUid: 'owner_1',
      selectedStudentUid: 'stu_1',
      totalStudentsCount: 2,
      filters: {
        ...DEFAULT_CALENDAR_LAYER_FILTERS,
        subjectFilter: 'Everybody Up 1',
        showFlashcardTasks: false,
      },
    });

    // Chỉ còn 'pen' của Everybody Up 1, loại bỏ '你好'
    expect(dayMap['2026-11-26'].srsDueCards.map((c) => c.keyword.term)).toEqual([
      'pen',
    ]);
    // tsk_1 là flashcard nên đã bị ẩn khi showFlashcardTasks = false
    expect(dayMap['2026-11-28'].assignments).toHaveLength(0);
  });

  it('resolveAssignmentCardMeta bảo toàn sourceLessonId khi ghép thẻ từ nhiều bài học', () => {
    const customTask: Pick<
      Assignment,
      'id' | 'lessonId' | 'subject' | 'unitTitle' | 'ttsLang'
    > = {
      id: 'tsk_mixed',
      lessonId: null,
      subject: 'Tổng hợp nhiều môn',
      unitTitle: 'Chọn lọc',
      ttsLang: 'en-US',
    };

    const meta = resolveAssignmentCardMeta(
      {
        term: '你好',
        meaning: 'xin chào',
        example: '',
        ttsLang: 'zh-CN',
        sourceLessonId: 'les_zh_1',
        sourceSubject: 'Tiếng Trung HSK 1',
        sourceUnitTitle: 'Bài 1',
      },
      customTask
    );

    expect(meta.lessonId).toBe('les_zh_1');
    expect(meta.subject).toBe('Tiếng Trung HSK 1');
    expect(meta.ttsLang).toBe('zh-CN');
    expect(makeSrsCardKey(meta.lessonId, '你好')).toBe(niHaoKey);
  });

  it('buildCustomFlashcardCandidates ưu tiên thẻ đến hạn ngày mục tiêu và gắn sẵn sourceLessonId', () => {
    const candidates = buildCustomFlashcardCandidates({
      lessons: sampleLessons,
      srsStates: sampleSrs,
      todayStr: '2026-11-26',
      targetDateStr: '2026-11-28',
    });
    expect(candidates[0].keyword.term).toBe('pencil');
    expect(candidates[0].isDueOnTargetDate).toBe(true);
    expect(candidates[0].keyword.sourceLessonId).toBe('les_en_1');
  });

  it('computeUpcoming7DaysSummary thống kê đúng số thẻ đến hạn và số bài 7 ngày tới', () => {
    const summary = computeUpcoming7DaysSummary({
      todayStr: '2026-11-26',
      assignments: sampleAssignments,
      srsStates: sampleSrs,
      viewerRole: 'owner',
      viewerUid: 'owner_1',
      selectedStudentUid: 'stu_1',
    });
    expect(summary).toEqual({
      dueTodayCount: 2,
      overdueCount: 1,
      dueNext7DaysCount: 3,
      scheduledTasksNext7Days: 1,
    });
  });

  it('buildTodayAutoSrsReviewSummary tự động gom thẻ đến hạn, khử trùng lặp bài giao hôm nay và phân nhóm theo giáo trình', () => {
    // Giả sử giáo viên đã giao bài 'les_en_1' (chứa 'pen') hôm nay -> 'pen' phải bị khử trùng lặp, chỉ còn '你好'
    const summaryWithDedup = buildTodayAutoSrsReviewSummary({
      todayStr: '2026-11-26',
      lessons: sampleLessons,
      srsStates: sampleSrs,
      todayPendingFlashcardTasks: [
        {
          ...sampleAssignments[0],
          dueDate: '2026-11-26',
        },
      ],
    });

    expect(summaryWithDedup.excludedDuplicateCount).toBe(1);
    expect(summaryWithDedup.dueCards.map((c) => c.keyword.term)).toEqual(['你好']);
    expect(summaryWithDedup.bySubject).toHaveLength(1);
    expect(summaryWithDedup.bySubject[0].subject).toBe('Tiếng Trung HSK 1');

    // Khi không có bài Flashcard nào giao hôm nay -> hiện đủ cả 2 thẻ (ưu tiên 'pen' hay quên + quá hạn trước '你好')
    const summaryNoDedup = buildTodayAutoSrsReviewSummary({
      todayStr: '2026-11-26',
      lessons: sampleLessons,
      srsStates: sampleSrs,
      todayPendingFlashcardTasks: [],
    });

    expect(summaryNoDedup.excludedDuplicateCount).toBe(0);
    expect(summaryNoDedup.dueCards.map((c) => c.keyword.term)).toEqual([
      'pen',
      '你好',
    ]);
    expect(summaryNoDedup.urgentCount).toBe(1);
    expect(summaryNoDedup.overdueCount).toBe(1);
    expect(summaryNoDedup.bySubject).toHaveLength(2);
  });

  it('makeDailySrsReviewRecordId không bắt đầu bằng srs_ và kết thúc bằng _studentUid để khớp Firestore Rules', () => {
    const id = makeDailySrsReviewRecordId('2026-11-26', 'stu_abc');
    expect(id).toBe('daily_review_2026-11-26_stu_abc');
    expect(id.startsWith('srs_')).toBe(false);
    expect(id.endsWith('_stu_abc')).toBe(true);
  });

  it('summarizeDailySrsStates và buildSubmissionFlashcardEntries tổng hợp đủ toàn bộ thẻ đã ôn nhiều đợt trong ngày', () => {
    const multiBatchSrs: Record<string, SrsCardProgress> = {
      // Thẻ 1 ôn trong đợt trước của ngày 2026-11-29
      [penKey]: {
        key: penKey,
        lessonId: 'les_en_1',
        subject: 'Everybody Up 1',
        unitTitle: 'Unit 1: First Day',
        term: 'pen',
        meaning: 'cây bút mực',
        example: '',
        level: 2,
        streakCorrect: 1,
        lastReviewedDate: '2026-11-29',
        nextReviewDate: '2026-12-02',
        lastRating: 'good',
        history: [{ date: '2026-11-29', rating: 'good', intervalDays: 3 }],
      },
      // Thẻ 2 ôn ở đợt cuối cùng của ngày 2026-11-29
      [niHaoKey]: {
        key: niHaoKey,
        lessonId: 'les_zh_1',
        subject: 'Tiếng Trung HSK 1',
        unitTitle: 'Bài 1',
        term: '你好',
        meaning: 'xin chào',
        example: '',
        level: 3,
        streakCorrect: 2,
        lastReviewedDate: '2026-11-29',
        nextReviewDate: '2026-12-13',
        lastRating: 'easy',
        history: [{ date: '2026-11-29', rating: 'easy', intervalDays: 14 }],
      },
      // Thẻ 3 ôn ngày khác (2026-11-25) -> KHÔNG được tính vào ngày 29/11
      [pencilKey]: {
        key: pencilKey,
        lessonId: 'les_en_1',
        subject: 'Everybody Up 1',
        unitTitle: 'Unit 1: First Day',
        term: 'pencil',
        meaning: 'bút chì',
        example: '',
        level: 2,
        streakCorrect: 1,
        lastReviewedDate: '2026-11-25',
        nextReviewDate: '2026-11-28',
        lastRating: 'good',
        history: [{ date: '2026-11-25', rating: 'good', intervalDays: 3 }],
      },
    };

    const daily = summarizeDailySrsStates(multiBatchSrs, '2026-11-29');
    expect(daily.total).toBe(2);
    expect(daily.easyCount).toBe(1);
    expect(daily.goodCount).toBe(1);
    expect(daily.forgotCount).toBe(0);
    expect(daily.summaryNote).toContain('Đã ôn xong 2 thẻ Flashcard hôm nay');

    // Khi giáo viên mở SubmissionDetailModal cho phiếu daily_review_ (record.srsStates có thể chỉ chứa 1 thẻ cuối,
    // nhưng studentSrs chứa đủ các thẻ đã ôn trong ngày 2026-11-29) -> phải hiển thị đủ cả 2 thẻ, không hiện 0 thẻ!
    const entries = buildSubmissionFlashcardEntries({
      record: {
        date: '2026-11-29',
        srsStates: { [niHaoKey]: multiBatchSrs[niHaoKey] },
      },
      assignment: null,
      lesson: null,
      studentSrs: multiBatchSrs,
      defaultTtsLang: '',
    });

    expect(entries.map((e) => e.keyword.term)).toEqual(['pen', '你好']);
    expect(entries[0].subject).toBe('Everybody Up 1');
    expect(entries[1].ttsLang).toBe('zh-CN');
  });
});
