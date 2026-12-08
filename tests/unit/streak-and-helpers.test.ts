import { describe, expect, it } from 'vitest';
import {
  addDaysToDateString,
  formatDateInTimezone,
  formatVietnameseDate,
  getDayOfWeekFromDateString,
  getTodayAndTomorrow,
  isValidDateString,
} from '@/lib/date';
import {
  calculateStudentProgressAndStreak,
  isScheduledStudyDay,
} from '@/lib/streak';
import {
  computeCurriculumDocId,
  computeInvitationCodeHash,
  decodeCompositeInviteToken,
  encodeCompositeInviteToken,
  generateJoinCode,
  generateRandomToken,
} from '@/lib/crypto';
import {
  normalizeAndValidateResourceUrl,
  validateAssignmentInput,
  validateClassInput,
  validateCurriculumResources,
  validateLessonInput,
  validateSessionInput,
} from '@/lib/validation';
import { parseScheduleJsonFromAiResponse } from '@/lib/scheduleAiParser';
import {
  formatBuildTime,
  getCurrentVersionInfo,
} from '@/services/versionService';
import {
  appendQuizAttemptRecord,
  buildCurriculumSummaries,
  buildFlashcardAiPrompt,
  classifySrsCardBucket,
  computeNextSrsState,
  detectTextTtsLang,
  doesLessonMatchSearch,
  getLessonStudyStats,
  getUniqueUnitTitlesForSubject,
  inferDefaultTtsLang,
  isQuizRelatedTermVisibleInQuestion,
  isVietnameseText,
  makeSrsCardKey,
  parseFlashcardAiResponse,
  parseQuizAiResponse,
  resolveCreateLessonModalDefaults,
  shouldShowQuizOptionAudio,
} from '@/lib/studyAiAndSrs';
import {
  buildLearningContributionCalendar,
  buildMonthlyContributionActivity,
  computeStudentAchievements,
} from '@/lib/learningProfile';
import {
  buildVerificationPlan,
  buildVerifiedSummaryNote,
  computeVerifiedSrsOutcome,
  determineFlashcardSessionMode,
  hydrateDeckCardsWithPoolImages,
  type StudyDeckCard,
} from '@/lib/flashcardVerification';
import {
  getSfxEnabled,
  playCardEncouragingSound,
  playCardFlipSound,
  playCardGoodSound,
  playCardNavigateSound,
  playCardSelectSound,
  playQuizCorrectSound,
  playSessionCompleteSound,
  playTimerExpiredSound,
  playTimerTickSound,
  setSfxEnabled,
} from '@/lib/soundEffects';
import {
  BASE_QUESTION_SECONDS,
  formatCountdownLabel,
  getCardTimerSeconds,
  getMatchingBoardTimerSeconds,
  getQuizTakeTotalSeconds,
  getSecondsForSrsBucket,
  getTimerUrgencyLevel,
} from '@/lib/studyTimer';
import {
  buildApprovedImageMapByTerm,
  buildCurriculumImageReviewItems,
  cleanLessonKeywordForStorage,
  countPendingCurriculumImages,
  extractFallbackKeywordsFromPhrase,
  isSingleEnglishWordEligibleForImage,
  normalizeFlashcardImageUrl,
  parseArasaacPictogramsResponse,
  parseWikipediaSummaryResponse,
  sanitizeEnglishImageSearchQuery,
} from '@/lib/flashcardImageSuggestions';
import { Timestamp } from 'firebase/firestore';
import type {
  Assignment,
  LearningRecord,
  Lesson,
  ScheduleException,
  SrsCardProgress,
} from '@/types/domain';

describe('Date & Timezone Helpers (Asia/Ho_Chi_Minh)', () => {
  it('chuyển đổi chính xác UTC sang ngày theo múi giờ Asia/Ho_Chi_Minh (+07:00)', () => {
    // 2026-11-07 18:30:00 UTC -> 2026-11-08 01:30:00 ICT (+07:00)
    const utcLateNight = new Date('2026-11-07T18:30:00.000Z');
    expect(formatDateInTimezone(utcLateNight, 'Asia/Ho_Chi_Minh')).toBe('2026-11-08');
  });

  it('kiểm tra định dạng YYYY-MM-DD và ngày hợp lệ (bao gồm năm nhuận)', () => {
    expect(isValidDateString('2026-11-07')).toBe(true);
    expect(isValidDateString('2024-02-29')).toBe(true);
    expect(isValidDateString('2026-02-29')).toBe(false);
    expect(isValidDateString('07-11-2026')).toBe(false);
  });

  it('tính đúng thứ trong tuần và cộng/trừ ngày', () => {
    // 2026-11-07 là Thứ Bảy (6)
    expect(getDayOfWeekFromDateString('2026-11-07')).toBe(6);
    expect(addDaysToDateString('2026-11-07', 1)).toBe('2026-11-08');
    expect(getDayOfWeekFromDateString('2026-11-08')).toBe(0); // Chủ Nhật
    expect(formatVietnameseDate('2026-11-07')).toBe('Thứ Bảy, 07/11/2026');
  });

  it('getTodayAndTomorrow trả về đúng cặp ngày hôm nay và ngày mai', () => {
    const sample = new Date('2026-11-07T12:00:00+07:00');
    const res = getTodayAndTomorrow(sample, 'Asia/Ho_Chi_Minh');
    expect(res.today).toBe('2026-11-07');
    expect(res.tomorrow).toBe('2026-11-08');
    expect(res.todayDayOfWeek).toBe(6);
    expect(res.tomorrowDayOfWeek).toBe(0);
  });
});

describe('Streak & Progress Engine', () => {
  it('KHÔNG tính streak hoặc sao khi học sinh chỉ tự bấm hoàn thành mà chưa được instructor xác nhận', () => {
    const summary = calculateStudentProgressAndStreak({
      todayDateStr: '2026-11-06',
      studyDaysOfWeek: [1, 2, 3, 4, 5],
      records: [
        {
          date: '2026-11-05',
          studentStatus: 'submitted',
          instructorStatus: 'unverified',
          starsAwarded: 5,
        },
        {
          date: '2026-11-06',
          studentStatus: 'submitted',
          instructorStatus: 'unverified',
          starsAwarded: 3,
        },
      ],
    });

    expect(summary.currentStreak).toBe(0);
    expect(summary.longestStreak).toBe(0);
    expect(summary.totalStars).toBe(0);
    expect(summary.pendingConfirmationCount).toBe(2);
  });

  it('tính đúng chuỗi ngày học liên tiếp khi có xác nhận của instructor', () => {
    // 2026-11-02 (T2), 2026-11-03 (T3), 2026-11-04 (T4)
    const summary = calculateStudentProgressAndStreak({
      todayDateStr: '2026-11-04',
      studyDaysOfWeek: [1, 2, 3, 4, 5],
      records: [
        {
          date: '2026-11-02',
          studentStatus: 'submitted',
          instructorStatus: 'confirmed',
          starsAwarded: 2,
        },
        {
          date: '2026-11-03',
          studentStatus: 'submitted',
          instructorStatus: 'confirmed',
          starsAwarded: 3,
        },
        {
          date: '2026-11-04',
          studentStatus: 'submitted',
          instructorStatus: 'confirmed',
          starsAwarded: 4,
        },
      ],
    });

    expect(summary.currentStreak).toBe(3);
    expect(summary.longestStreak).toBe(3);
    expect(summary.totalStars).toBe(9);
    expect(summary.isTodayConfirmed).toBe(true);
  });

  it('KHÔNG làm đứt streak qua ngày cuối tuần (T7, CN) hoặc ngày nghỉ ngoại lệ (dayOffDates)', () => {
    // Học T6 (2026-11-06), nghỉ cuối tuần T7 (07/11) & CN (08/11), nghỉ lễ T2 (09/11), học T3 (10/11)
    const summary = calculateStudentProgressAndStreak({
      todayDateStr: '2026-11-10',
      studyDaysOfWeek: [1, 2, 3, 4, 5], // Chỉ học T2 -> T6
      dayOffDates: ['2026-11-09'], // T2 nghỉ ngoại lệ
      records: [
        {
          date: '2026-11-05', // T5
          studentStatus: 'submitted',
          instructorStatus: 'confirmed',
          starsAwarded: 2,
        },
        {
          date: '2026-11-06', // T6
          studentStatus: 'submitted',
          instructorStatus: 'confirmed',
          starsAwarded: 3,
        },
        {
          date: '2026-11-10', // T3 tuần kế tiếp
          studentStatus: 'submitted',
          instructorStatus: 'confirmed',
          starsAwarded: 5,
        },
      ],
    });

    expect(isScheduledStudyDay('2026-11-07', [1, 2, 3, 4, 5])).toBe(false);
    expect(
      isScheduledStudyDay('2026-11-09', [1, 2, 3, 4, 5], new Set(['2026-11-09']))
    ).toBe(false);
    expect(summary.currentStreak).toBe(3);
    expect(summary.longestStreak).toBe(3);
    expect(summary.totalStars).toBe(10);
  });

  it('làm đứt currentStreak nếu bỏ lỡ một ngày học có lịch trong quá khứ nhưng vẫn giữ longestStreak', () => {
    // Học T2 (02/11), T3 (03/11), T4 (04/11) -> nghỉ không phép T5 (05/11) -> học T6 (06/11)
    const summary = calculateStudentProgressAndStreak({
      todayDateStr: '2026-11-06',
      studyDaysOfWeek: [1, 2, 3, 4, 5],
      records: [
        {
          date: '2026-11-02',
          studentStatus: 'submitted',
          instructorStatus: 'confirmed',
          starsAwarded: 2,
        },
        {
          date: '2026-11-03',
          studentStatus: 'submitted',
          instructorStatus: 'confirmed',
          starsAwarded: 2,
        },
        {
          date: '2026-11-04',
          studentStatus: 'submitted',
          instructorStatus: 'confirmed',
          starsAwarded: 2,
        },
        // Bỏ trống 2026-11-05 (Thứ Năm)
        {
          date: '2026-11-06',
          studentStatus: 'submitted',
          instructorStatus: 'confirmed',
          starsAwarded: 3,
        },
      ],
    });

    expect(summary.currentStreak).toBe(1);
    expect(summary.longestStreak).toBe(3);
    expect(summary.totalStars).toBe(9);
  });

  it('giữ nguyên streak của ngày hôm qua nếu hôm nay chưa kết thúc / chưa được xác nhận', () => {
    const summary = calculateStudentProgressAndStreak({
      todayDateStr: '2026-11-04',
      studyDaysOfWeek: [1, 2, 3, 4, 5],
      records: [
        {
          date: '2026-11-02',
          studentStatus: 'submitted',
          instructorStatus: 'confirmed',
          starsAwarded: 2,
        },
        {
          date: '2026-11-03',
          studentStatus: 'submitted',
          instructorStatus: 'confirmed',
          starsAwarded: 3,
        },
      ],
    });

    expect(summary.currentStreak).toBe(2);
    expect(summary.isTodayConfirmed).toBe(false);
  });
});

describe('Crypto, Invitation Token & Form Validation Helpers', () => {
  it('tạo token ngẫu nhiên, mã tham gia và băm SHA-256 nhất quán', async () => {
    const token = generateRandomToken(24);
    const code = generateJoinCode(6);
    expect(token).toHaveLength(24);
    expect(code).toHaveLength(6);

    const hashUpper = await computeInvitationCodeHash(token, code);
    const hashLowerWithSpace = await computeInvitationCodeHash(
      token,
      `  ${code.toLowerCase()} `
    );
    expect(hashUpper).toHaveLength(64);
    expect(hashUpper).toBe(hashLowerWithSpace);

    const composite = encodeCompositeInviteToken('cls_1234', token);
    expect(decodeCompositeInviteToken(composite)).toEqual({
      classId: 'cls_1234',
      invitationId: token,
    });
    expect(decodeCompositeInviteToken('invalid-token-without-dot')).toBeNull();
  });

  it('kiểm tra dữ liệu đầu vào cho Class, Lesson, Session, Assignment', () => {
    expect(
      validateClassInput({
        name: 'A',
        description: '',
        color: 'emerald',
        icon: 'book-open',
        studyDaysOfWeek: [1, 2, 3],
      }).valid
    ).toBe(false);

    expect(
      validateClassInput({
        name: 'Toán & Tiếng Việt Lớp 3',
        description: 'Học 60 phút mỗi tối cùng anh hai',
        color: 'emerald',
        icon: 'book-open',
        studyDaysOfWeek: [1, 2, 3, 4, 5],
      }).valid
    ).toBe(true);

    expect(
      validateLessonInput({
        title: 'Phép nhân trong phạm vi 1000',
        subject: 'Toán',
        goal: 'Nắm vững cách đặt tính rồi tính',
        explanation: 'Nhân lần lượt từ hàng đơn vị...',
        resourceUrl: 'javascript:alert(1)',
      }).valid
    ).toBe(false);

    expect(
      validateSessionInput({
        title: 'Buổi học tối thứ Hai',
        date: '2026-11-09',
        durationMinutes: 60,
      }).valid
    ).toBe(true);

    expect(
      validateAssignmentInput({
        title: 'Làm bài tập trang 42',
        dueDate: '2026-11-09',
        starsReward: 3,
        assignedStudentUids: ['ALL'],
      }).valid
    ).toBe(true);
  });

  it('bóc tách chính xác JSON từ phản hồi codeblock của AI và chuẩn hóa tiết chiều 6-8 về 1-3', () => {
    const sampleAiOutput = `
Dưới đây là kết quả trích xuất thời khóa biểu từ ảnh bạn gửi:

\`\`\`json
[
  {
    "dayOfWeek": "Thứ Hai",
    "sessionOfDay": "morning",
    "periodNumber": 1,
    "subject": "Chào cờ",
    "materialsNote": "Đội mũ ca lô",
    "startTime": "07:00",
    "endTime": "07:35",
    "type": "school"
  },
  {
    "dayOfWeek": 2,
    "sessionOfDay": "Chiều",
    "periodNumber": 6,
    "subject": "Tiếng Anh",
    "materialsNote": "SGK Tiếng Anh",
    "startTime": "",
    "endTime": "",
    "type": "school"
  },
  {
    "dayOfWeek": 3,
    "sessionOfDay": "afternoon",
    "periodNumber": 2,
    "subject": "Tiếng Anh tăng cường",
    "materialsNote": "Vở bài tập",
    "type": "extra"
  }
]
\`\`\`
Hy vọng thông tin này giúp ích cho bạn!`;

    const parsed = parseScheduleJsonFromAiResponse(sampleAiOutput);
    expect(parsed.error).toBeUndefined();
    expect(parsed.items).toHaveLength(3);
    expect(parsed.items[0].dayOfWeek).toBe(1);
    expect(parsed.items[0].sessionOfDay).toBe('morning');
    expect(parsed.items[0].periodNumber).toBe(1);
    expect(parsed.items[0].subject).toBe('Chào cờ');
    expect(parsed.items[0].type).toBe('regular');

    expect(parsed.items[1].dayOfWeek).toBe(2);
    expect(parsed.items[1].sessionOfDay).toBe('afternoon');
    expect(parsed.items[1].periodNumber).toBe(1); // Tiết 6 buổi chiều -> Tiết 1 buổi chiều
    expect(parsed.items[1].startTime).toBe('');
    expect(parsed.items[1].type).toBe('regular');

    expect(parsed.items[2].dayOfWeek).toBe(3);
    expect(parsed.items[2].type).toBe('extra');
  });

  it('tính đúng Đường cong quên lãng Ebbinghaus (SRS) và bóc tách JSON Flashcard + Quiz đa ngôn ngữ', () => {
    expect(inferDefaultTtsLang('Everybody Up 1')).toBe('en-US');
    expect(inferDefaultTtsLang('Tiếng Trung HSK 1')).toBe('zh-CN');
    expect(inferDefaultTtsLang('Toán lớp 3')).toBe('');

    const sampleKeyword = {
      term: 'pencil case',
      pronunciation: '/ˈpensl keɪs/',
      meaning: 'hộp bút',
      example: "It's a pencil case.",
    };

    const key = makeSrsCardKey('les_1', sampleKeyword.term);
    expect(classifySrsCardBucket(undefined, '2026-11-08')).toBe('new');

    // Lần 1 bấm "Tạm nhớ" (good) -> Mức 2, hẹn ôn sau +3 ngày
    const s1 = computeNextSrsState({
      prev: undefined,
      rating: 'good',
      todayStr: '2026-11-08',
      lessonId: 'les_1',
      subject: 'Everybody Up 1',
      unitTitle: 'Unit 1: First Day',
      keyword: sampleKeyword,
      lessonTtsLang: 'en-US',
    });
    expect(s1.key).toBe(key);
    expect(s1.level).toBe(2);
    expect(s1.nextReviewDate).toBe('2026-11-11');
    expect(classifySrsCardBucket(s1, '2026-11-08')).toBe('due_soon');

    // Lần 2 bấm "Đã nhớ kỹ" (easy) -> Mức 3, hẹn ôn sau +14 ngày
    const s2 = computeNextSrsState({
      prev: s1,
      rating: 'easy',
      todayStr: '2026-11-11',
      lessonId: 'les_1',
      subject: 'Everybody Up 1',
      unitTitle: 'Unit 1: First Day',
      keyword: sampleKeyword,
      lessonTtsLang: 'en-US',
    });
    expect(s2.level).toBe(3);
    expect(s2.nextReviewDate).toBe('2026-11-25');
    expect(classifySrsCardBucket(s2, '2026-11-11')).toBe('mastered');
    expect(classifySrsCardBucket(s2, '2026-11-25')).toBe('due_soon');

    // Nếu làm bài kiểm tra sai (forgot) -> hạ về Mức 1 (struggling, +1 ngày)
    const sForgot = computeNextSrsState({
      prev: s2,
      rating: 'forgot',
      todayStr: '2026-11-12',
      lessonId: 'les_1',
      subject: 'Everybody Up 1',
      unitTitle: 'Unit 1: First Day',
      keyword: sampleKeyword,
      lessonTtsLang: 'en-US',
    });
    expect(sForgot.level).toBe(1);
    expect(sForgot.nextReviewDate).toBe('2026-11-13');
    expect(classifySrsCardBucket(sForgot, '2026-11-12')).toBe('struggling');

    // Kiểm tra bóc tách JSON Flashcard từ AI (dùng ttsLang thay vì hardcode tiếng Anh)
    const flashcardAi = parseFlashcardAiResponse(
      `\`\`\`json
{
  "subject": "Everybody Up 1",
  "unitTitle": "Unit 1: First Day",
  "title": "Lesson 1: School Supplies",
  "goal": "Nhớ 2 từ vựng đồ dùng học tập",
  "explanation": "Cấu trúc What is it? It's a...",
  "ttsLang": "en-US",
  "keywords": [
    {
      "term": "pencil case",
      "pronunciation": "/ˈpensl keɪs/",
      "meaning": "hộp bút",
      "example": "It's a pencil case.",
      "cardType": "vocab"
    }
  ]
}
\`\`\``,
      'Everybody Up 1',
      'Unit 1: First Day'
    );
    expect(flashcardAi.error).toBeUndefined();
    expect(flashcardAi.ttsLang).toBe('en-US');
    expect(flashcardAi.keywords).toHaveLength(1);
    expect(flashcardAi.keywords[0].pronunciation).toBe('/ˈpensl keɪs/');

    // Kiểm tra bóc tách JSON Đề trắc nghiệm từ AI
    const quizAi = parseQuizAiResponse(
      `\`\`\`json
{
  "title": "Đề kiểm tra Unit 1",
  "description": "Chọn đáp án đúng nhất",
  "questions": [
    {
      "question": "Nghĩa của từ 'pencil case' là gì?",
      "options": ["Hộp bút", "Cục tẩy", "Thước kẻ", "Bút chì"],
      "correctIndex": 0,
      "explanation": "Pencil case nghĩa là hộp bút.",
      "relatedTerm": "pencil case"
    }
  ]
}
\`\`\``,
      'Đề kiểm tra Unit 1'
    );
    expect(quizAi.error).toBeUndefined();
    expect(quizAi.questions).toHaveLength(1);
    expect(quizAi.questions[0].correctIndex).toBe(0);
    expect(quizAi.questions[0].relatedTerm).toBe('pencil case');

    // Kiểm tra nhận diện tiếng Việt và chuyển giọng TTS thông minh
    expect(isVietnameseText('It is a book')).toBe(false);
    expect(isVietnameseText('Dùng để đính chính khi nhìn một đồ vật: khẳng định trước, phủ định sau.')).toBe(true);
    expect(isVietnameseText('Nó là một quyển sách')).toBe(true);

    expect(detectTextTtsLang('It is a book', 'en-US')).toBe('en-US');
    expect(detectTextTtsLang('Dùng để đính chính khi nhìn một đồ vật', 'en-US')).toBe('vi-VN');
    expect(detectTextTtsLang('', 'en-US')).toBe('');

    // Kiểm tra Version Service & Định dạng giờ đóng gói (Asia/Ho_Chi_Minh)
    const formatted = formatBuildTime('2026-11-08T12:00:00.000Z');
    expect(formatted).toContain('08/11/2026');
    expect(formatted).toContain('19:00:00'); // UTC+7

    const currentVer = getCurrentVersionInfo();
    expect(currentVer.version).toBeDefined();
    expect(currentVer.commitHash).toBeDefined();
    expect(currentVer.formattedBuildTime).toBeDefined();
  });

  it('lọc chính xác Bài học hôm nay cho Giáo viên (dueDate === today) và không dồn bài quá khứ', () => {
    const todayStr = '2026-11-12';
    const sampleAssignments = [
      {
        id: 'asg_1',
        title: 'Bài cũ từ tuần trước',
        dueDate: '2026-11-05',
        assignedStudentUids: ['ALL'],
      },
      {
        id: 'asg_2',
        title: 'Bài cũ từ hôm qua',
        dueDate: '2026-11-11',
        assignedStudentUids: ['ALL'],
      },
      {
        id: 'asg_3',
        title: 'Bài chỉ định cho hôm nay',
        dueDate: '2026-11-12',
        assignedStudentUids: ['student_A'],
      },
      {
        id: 'asg_4',
        title: 'Bài ngày mai',
        dueDate: '2026-11-13',
        assignedStudentUids: ['ALL'],
      },
    ];

    // Helper logic lọc cho Instructor:
    const filterInstructorTodayTasks = (studentUid = '') => {
      return sampleAssignments.filter((a) => {
        if (a.dueDate !== todayStr) return false;
        if (studentUid) {
          return (
            a.assignedStudentUids.includes('ALL') ||
            a.assignedStudentUids.includes(studentUid)
          );
        }
        return true;
      });
    };

    // Khi hôm nay chỉ có 1 bài dueDate === 2026-11-12 (asg_3 giao cho student_A):
    // 1. Khi xem Tất cả (không chọn học sinh):
    const allInstructorTasks = filterInstructorTodayTasks('');
    expect(allInstructorTasks).toHaveLength(1);
    expect(allInstructorTasks[0].id).toBe('asg_3');

    // 2. Khi lọc theo student_A (được giao bài này):
    const studentATasks = filterInstructorTodayTasks('student_A');
    expect(studentATasks).toHaveLength(1);
    expect(studentATasks[0].id).toBe('asg_3');

    // 3. Khi lọc theo student_B (không được giao bài này):
    const studentBTasks = filterInstructorTodayTasks('student_B');
    expect(studentBTasks).toHaveLength(0);

    // 4. Nếu hôm nay chưa giao bài nào (xóa asg_3):
    const noTodayAssignments = sampleAssignments.filter((a) => a.id !== 'asg_3');
    const emptyTodayTasks = noTodayAssignments.filter((a) => a.dueDate === todayStr);
    expect(emptyTodayTasks).toHaveLength(0);
  });

  it('tổng hợp danh sách giáo trình / môn học kèm tiến độ Unit, bài học và tìm kiếm từ khóa', () => {
    const sampleLessons: Lesson[] = [
      {
        id: 'les_1',
        subject: 'Everybody Up',
        unitTitle: 'Unit 1: First Day',
        ttsLang: 'en-US',
        title: 'Lesson 1: School Supplies',
        goal: '',
        keywords: [
          { term: 'pen', meaning: 'cây bút mực', example: 'It is a pen.' },
          { term: 'pencil', meaning: 'bút chì', example: 'It is a pencil.' },
        ],
        explanation: '',
        resourceUrl: '',
        status: 'published',
        createdBy: 'teacher_1',
        classId: 'cls_1',
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      },
      {
        id: 'les_2',
        subject: 'Everybody Up',
        unitTitle: 'Unit 2: Art Class',
        ttsLang: 'en-US',
        title: 'Lesson 1: Art',
        goal: '',
        keywords: [
          { term: 'paint', meaning: 'màu vẽ', example: 'I have paint.' },
        ],
        explanation: '',
        resourceUrl: '',
        status: 'draft',
        createdBy: 'teacher_1',
        classId: 'cls_1',
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      },
      {
        id: 'les_3',
        subject: 'Toán Lớp 3',
        unitTitle: 'Chương 1: Bảng nhân',
        ttsLang: '',
        title: 'Bảng nhân 6',
        goal: '',
        keywords: [
          { term: '6 x 4 = ?', meaning: '24', example: '' },
        ],
        explanation: '',
        resourceUrl: '',
        status: 'published',
        createdBy: 'teacher_1',
        classId: 'cls_1',
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      },
    ];

    const srsStates: Record<string, SrsCardProgress> = {
      [makeSrsCardKey('les_1', 'pen')]: {
        key: makeSrsCardKey('les_1', 'pen'),
        lessonId: 'les_1',
        subject: 'Everybody Up',
        unitTitle: 'Unit 1: First Day',
        term: 'pen',
        meaning: 'cây bút mực',
        example: '',
        level: 3,
        streakCorrect: 2,
        lastReviewedDate: '2026-11-12',
        nextReviewDate: '2026-11-26',
      },
      [makeSrsCardKey('les_1', 'pencil')]: {
        key: makeSrsCardKey('les_1', 'pencil'),
        lessonId: 'les_1',
        subject: 'Everybody Up',
        unitTitle: 'Unit 1: First Day',
        term: 'pencil',
        meaning: 'bút chì',
        example: '',
        level: 2,
        streakCorrect: 1,
        lastReviewedDate: '2026-11-12',
        nextReviewDate: '2026-11-15',
      },
    };

    const sampleAssignments = [
      { taskType: 'quiz', subject: 'Everybody Up' },
      { taskType: 'flashcard', subject: 'Everybody Up' },
    ];

    expect(getLessonStudyStats(sampleLessons[0], srsStates).status).toBe('completed');
    expect(getLessonStudyStats(sampleLessons[1], srsStates).status).toBe('unstudied');
    expect(doesLessonMatchSearch(sampleLessons[0], 'bút chì')).toBe(true);
    expect(doesLessonMatchSearch(sampleLessons[2], 'bút chì')).toBe(false);

    const summaries = buildCurriculumSummaries({
      lessons: sampleLessons,
      srsStates,
      assignments: sampleAssignments,
    });
    expect(summaries).toHaveLength(2);

    const eu = summaries.find((c) => c.subject === 'Everybody Up')!;
    expect(eu.unitCount).toBe(2);
    expect(eu.lessonCount).toBe(2);
    expect(eu.publishedCount).toBe(1);
    expect(eu.draftCount).toBe(1);
    expect(eu.totalCards).toBe(3);
    expect(eu.studiedCards).toBe(2);
    expect(eu.completedLessonsCount).toBe(1);
    expect(eu.quizCount).toBe(1);
    expect(eu.ttsLang).toBe('en-US');

    const math = summaries.find((c) => c.subject === 'Toán Lớp 3')!;
    expect(math.unitCount).toBe(1);
    expect(math.ttsLang).toBe('');

    const filteredByWord = buildCurriculumSummaries({
      lessons: sampleLessons,
      srsStates,
      searchTerm: 'bảng nhân',
    });
    expect(filteredByWord).toHaveLength(1);
    expect(filteredByWord[0].subject).toBe('Toán Lớp 3');
    expect(filteredByWord[0].matchingLessonsCount).toBe(1);
  });

  it('không tự động fill giáo trình hoặc Unit ngoài màn hình tổng, chỉ điền khi đang ở trong giáo trình đó hoặc bấm đúng ngữ cảnh', () => {
    // 1. Đang ở màn hình tổng /lessons (chưa vào giáo trình nào) -> bấm "+ Thêm Bài học & Flashcard (AI)"
    expect(
      resolveCreateLessonModalDefaults({
        currentCurriculumFilter: 'ALL',
        currentUnitFilter: 'ALL',
      })
    ).toEqual({ subject: '', unitTitle: '' });

    // 2. Đang ở trong giáo trình "Everybody Up" nhưng chưa lọc Unit cụ thể
    expect(
      resolveCreateLessonModalDefaults({
        currentCurriculumFilter: 'Everybody Up',
        currentUnitFilter: 'ALL',
      })
    ).toEqual({ subject: 'Everybody Up', unitTitle: '' });

    // 3. Đang ở trong giáo trình "Everybody Up" và đang lọc theo "Unit 5: The Park"
    expect(
      resolveCreateLessonModalDefaults({
        currentCurriculumFilter: 'Everybody Up',
        currentUnitFilter: 'Unit 5: The Park',
      })
    ).toEqual({ subject: 'Everybody Up', unitTitle: 'Unit 5: The Park' });

    // 4. Đang ở trong giáo trình nhưng lọc nhóm "Chưa phân Unit" -> không gán chuỗi giả vào ô Unit
    expect(
      resolveCreateLessonModalDefaults({
        currentCurriculumFilter: 'Everybody Up',
        currentUnitFilter: 'Chưa phân Unit',
      })
    ).toEqual({ subject: 'Everybody Up', unitTitle: '' });

    // 5. Bấm "+ Thêm bài" trên thẻ giáo trình cụ thể hoặc "+ Thêm bài vào Unit này"
    expect(
      resolveCreateLessonModalDefaults({
        defaultSubject: 'Everybody Up',
        currentCurriculumFilter: 'ALL',
        currentUnitFilter: 'ALL',
      })
    ).toEqual({ subject: 'Everybody Up', unitTitle: '' });
    expect(
      resolveCreateLessonModalDefaults({
        defaultSubject: 'Everybody Up',
        defaultUnit: 'Unit 6: The Zoo',
        currentCurriculumFilter: 'Everybody Up',
        currentUnitFilter: 'ALL',
      })
    ).toEqual({ subject: 'Everybody Up', unitTitle: 'Unit 6: The Zoo' });

    // Lọc danh sách Unit theo giáo trình
    expect(
      getUniqueUnitTitlesForSubject(
        [
          { subject: 'Everybody Up', unitTitle: 'Unit 6: The Zoo' },
          { subject: 'Everybody Up', unitTitle: 'Unit 5: The Park' },
          { subject: 'Everybody Up', unitTitle: 'Unit 6: The Zoo' },
          { subject: 'Toán Lớp 3', unitTitle: 'Chương 1' },
        ],
        'Everybody Up'
      )
    ).toEqual(['Unit 6: The Zoo', 'Unit 5: The Park']);
    expect(getUniqueUnitTitlesForSubject([], '')).toEqual([]);

    // Prompt AI khi chưa chọn giáo trình/Unit không được tự chèn "Everybody Up" / "Unit 1"
    const openPrompt = buildFlashcardAiPrompt({
      subject: '',
      unitTitle: '',
      lessonTitle: '',
      ttsLang: '',
      rawNotes: 'Bảng nhân 6',
    });
    expect(openPrompt).not.toContain('Everybody Up');
    expect(openPrompt).not.toContain('Unit 1: First Day');

    const scopedPrompt = buildFlashcardAiPrompt({
      subject: 'Everybody Up',
      unitTitle: 'Unit 6: The Zoo',
      lessonTitle: 'Lesson 1',
      ttsLang: 'en-US',
      rawNotes: 'tiger, monkey',
    });
    expect(scopedPrompt).toContain('"Everybody Up"');
    expect(scopedPrompt).toContain('"Unit 6: The Zoo"');
    expect(scopedPrompt).toContain('1 THẺ = 1 Ý DUY NHẤT');
    expect(scopedPrompt).toContain('CẤM đưa ký hiệu công thức');
    expect(scopedPrompt).toContain('CẤM viết định nghĩa ngữ pháp hàn lâm');
    expect(scopedPrompt).toContain('KHÔNG tạo nhiều câu mẫu lặp đi lặp lại');
    expect(scopedPrompt).toContain('KHÔNG nhét chú thích ngữ pháp trong ngoặc đơn');

    // Parse JSON khi AI không trả "subject"/"unitTitle" và người dùng cũng chưa chọn sẵn
    const omittedSubjectParse = parseFlashcardAiResponse(
      `\`\`\`json
{
  "title": "Bảng nhân 6",
  "keywords": [{ "term": "6 x 7", "meaning": "42" }]
}
\`\`\``
    );
    expect(omittedSubjectParse.subject).toBe('');
    expect(omittedSubjectParse.unitTitle).toBe('');
  });

  it('lưu history theo ngày cho SRS và tổng hợp đúng Heatmap 365 ngày, Activity theo tháng & Huy hiệu', () => {
    const nowTs = Timestamp.now();

    // 1. Kiểm tra computeNextSrsState bảo toàn ngày cũ (thẻ legacy) và ghi history mới không trùng lặp trong ngày
    const legacyCard: SrsCardProgress = {
      key: makeSrsCardKey('les_1', 'lion'),
      lessonId: 'les_1',
      subject: 'Everybody Up',
      unitTitle: 'Unit 6: The Zoo',
      term: 'lion',
      meaning: 'sư tử',
      example: '',
      level: 2,
      streakCorrect: 1,
      lastReviewedDate: '2026-11-10',
      nextReviewDate: '2026-11-13',
    };
    const updatedToday = computeNextSrsState({
      prev: legacyCard,
      rating: 'easy',
      todayStr: '2026-11-15',
      lessonId: 'les_1',
      subject: 'Everybody Up',
      unitTitle: 'Unit 6: The Zoo',
      keyword: { term: 'lion', meaning: 'sư tử', example: '' },
      lessonTtsLang: 'en-US',
    });
    expect(updatedToday.history).toHaveLength(2);
    expect(updatedToday.history?.map((h) => h.date)).toEqual([
      '2026-11-10',
      '2026-11-15',
    ]);

    // 2. Tạo dữ liệu mẫu qua 2 năm (2025 & 2026) để kiểm tra Heatmap + Activity + Milestones
    const sampleLessons: Lesson[] = [
      {
        id: 'les_eu',
        classId: 'cls_1',
        subject: 'Everybody Up',
        unitTitle: 'Unit 6: The Zoo',
        title: 'Lesson 1',
        goal: '',
        keywords: [],
        explanation: '',
        resourceUrl: '',
        status: 'published',
        createdBy: 'gv_1',
        createdAt: nowTs,
        updatedAt: nowTs,
      },
    ];
    const sampleAssignments: Assignment[] = [
      {
        id: 'asg_quiz',
        classId: 'cls_1',
        sessionId: null,
        lessonId: 'les_eu',
        title: 'Quiz Unit 6',
        description: '',
        dueDate: '2026-11-15',
        assignedStudentUids: ['ALL'],
        starsReward: 5,
        taskType: 'quiz',
        subject: 'Everybody Up',
        unitTitle: 'Unit 6: The Zoo',
        createdBy: 'gv_1',
        createdAt: nowTs,
        updatedAt: nowTs,
      },
    ];
    const sampleRecords: LearningRecord[] = [
      {
        id: 'asg_quiz_hs1',
        classId: 'cls_1',
        studentUid: 'hs1',
        studentName: 'Thiện Tâm',
        type: 'assignment',
        assignmentId: 'asg_quiz',
        sessionId: null,
        title: 'Quiz Unit 6',
        date: '2026-11-15',
        studentStatus: 'submitted',
        studentNote: 'Làm đúng hết!',
        submittedAt: nowTs,
        instructorStatus: 'confirmed',
        instructorComment: 'Xuất sắc!',
        starsAwarded: 5,
        confirmedBy: 'gv_1',
        confirmedAt: nowTs,
        quizScore: 10,
        quizTotal: 10,
        createdAt: nowTs,
        updatedAt: nowTs,
      },
      {
        id: 'session_old_hs1',
        classId: 'cls_1',
        studentUid: 'hs1',
        studentName: 'Thiện Tâm',
        type: 'session',
        assignmentId: null,
        sessionId: 'ses_old',
        title: 'Buổi học năm trước',
        date: '2025-12-20',
        studentStatus: 'submitted',
        studentNote: '',
        submittedAt: nowTs,
        instructorStatus: 'confirmed',
        instructorComment: '',
        starsAwarded: 3,
        confirmedBy: 'gv_1',
        confirmedAt: nowTs,
        createdAt: nowTs,
        updatedAt: nowTs,
      },
    ];
    const sampleExceptions: ScheduleException[] = [
      {
        id: '2026-11-14',
        classId: 'cls_1',
        date: '2026-11-14',
        reason: 'Nghỉ cuối tuần',
        isDayOff: true,
        createdBy: 'gv_1',
        createdAt: nowTs,
      },
    ];
    const sampleSrsMap: Record<string, SrsCardProgress> = {
      [updatedToday.key]: updatedToday,
      // Thẻ đã học năm 2025 chưa từng có history (chỉ có lastReviewedDate)
      'les_1::tiger': {
        key: 'les_1::tiger',
        lessonId: 'les_1',
        subject: 'Everybody Up',
        unitTitle: 'Unit 6: The Zoo',
        term: 'tiger',
        meaning: 'con hổ',
        example: '',
        level: 3,
        streakCorrect: 3,
        lastReviewedDate: '2025-10-05',
        nextReviewDate: '2025-11-05',
      },
    };

    const lastYearCal = buildLearningContributionCalendar({
      records: sampleRecords,
      srsStates: sampleSrsMap,
      lessons: sampleLessons,
      assignments: sampleAssignments,
      todayDateStr: '2026-11-15',
      selectedPeriod: 'last_year',
      scheduleExceptions: sampleExceptions,
    });

    expect(lastYearCal.weeks).toHaveLength(53);
    expect(lastYearCal.weeks.every((w) => w.length === 7)).toBe(true);
    expect(lastYearCal.availableYears).toEqual([2026, 2025]);
    // Ngày 2026-11-15: 1 quiz + 1 lượt ôn SRS = 2 hoạt động, +5 sao
    const todayCell = lastYearCal.dayLookup['2026-11-15'];
    expect(todayCell.activityCount).toBe(2);
    expect(todayCell.confirmedCount).toBe(1);
    expect(todayCell.flashcardCount).toBe(1);
    expect(todayCell.starsAwarded).toBe(5);
    expect(todayCell.intensityLevel).toBe(1);
    expect(lastYearCal.dayLookup['2026-11-14'].isDayOff).toBe(true);
    // 2025-10-05 nằm ngoài khung 53 tuần tính đến 2026-11-15, còn 2025-12-20 + 2026-11-10 + 2026-11-15 nằm trong khung
    expect(lastYearCal.totalActivities).toBe(4);

    // Kiểm tra chế độ lọc riêng năm 2025
    const cal2025 = buildLearningContributionCalendar({
      records: sampleRecords,
      srsStates: sampleSrsMap,
      lessons: sampleLessons,
      assignments: sampleAssignments,
      todayDateStr: '2026-11-15',
      selectedPeriod: 2025,
    });
    expect(cal2025.totalActivities).toBe(2); // 2025-12-20 + 2025-10-05

    // Kiểm tra gom Activity theo tháng & Milestones
    const monthly = buildMonthlyContributionActivity({
      calendar: lastYearCal,
      allTimeRecords: sampleRecords,
      srsStates: sampleSrsMap,
      lessons: sampleLessons,
      assignments: sampleAssignments,
    });
    expect(monthly[0].monthKey).toBe('2026-11');
    expect(monthly[0].subjectGroups[0].subject).toBe('Everybody Up');
    expect(monthly[0].flashcardGroups[0].reviewCount).toBe(2); // 11-15 (easy) + 11-10 (good)
    expect(monthly[0].milestones.some((m) => m.kind === 'perfect_quiz')).toBe(
      true
    );

    // Kiểm tra Huy hiệu thành tích
    const achievements = computeStudentAchievements({
      longestStreak: 8,
      totalStars: 52,
      confirmedDaysCount: 10,
      records: sampleRecords,
      srsStates: sampleSrsMap,
      totalYearlyActivities: 120,
    });
    expect(achievements.find((a) => a.id === 'first_day')?.unlocked).toBe(true);
    expect(achievements.find((a) => a.id === 'streak_7')?.unlocked).toBe(true);
    expect(achievements.find((a) => a.id === 'streak_30')?.unlocked).toBe(false);
    expect(achievements.find((a) => a.id === 'stars_50')?.unlocked).toBe(true);
    expect(achievements.find((a) => a.id === 'perfect_quiz')?.unlocked).toBe(
      true
    );
    expect(achievements.find((a) => a.id === 'yearly_100')?.unlocked).toBe(true);
  });
});

describe('Quiz Anti-Spoiler Audio Helpers', () => {
  it('chặn hiện nút Nghe khi relatedTerm không xuất hiện trong đề bài (tránh lộ đáp án)', () => {
    expect(
      isQuizRelatedTermVisibleInQuestion(
        'Khi cô giáo bắt đầu giờ học và muốn em mở sách giáo khoa ra, cô sẽ nói gì?',
        'Open your book, please!'
      )
    ).toBe(false);

    expect(
      isQuizRelatedTermVisibleInQuestion(
        'Điền từ còn thiếu: "___ your book, please!"',
        'open'
      )
    ).toBe(false);

    // Tránh khớp giả từ con "pen" bên trong "open"
    expect(
      isQuizRelatedTermVisibleInQuestion('Please open the door.', 'pen')
    ).toBe(false);
  });

  it('cho phép hiện nút Nghe ở đề bài khi relatedTerm đã xuất hiện công khai trong câu hỏi', () => {
    expect(
      isQuizRelatedTermVisibleInQuestion(
        "Cụm từ 'close your book' có nghĩa là gì?",
        'close your book'
      )
    ).toBe(true);

    expect(
      isQuizRelatedTermVisibleInQuestion(
        'Từ "你好" có nghĩa tiếng Việt là gì?',
        '你好'
      )
    ).toBe(true);
  });

  it('shouldShowQuizOptionAudio bật loa công bằng cho đáp án ngoại ngữ và tắt với nghĩa tiếng Việt / môn tắt loa', () => {
    expect(shouldShowQuizOptionAudio('Open your book, please!', 'en-US')).toBe(
      true
    );
    expect(shouldShowQuizOptionAudio('mở sách của bạn ra', 'en-US')).toBe(false);
    expect(shouldShowQuizOptionAudio('Open your book, please!', '')).toBe(false);
    expect(shouldShowQuizOptionAudio('mở sách của bạn ra', 'vi-VN')).toBe(true);
  });
});

describe('Curriculum PDF Resource Helpers', () => {
  it('chuẩn hóa và kiểm tra URL tài liệu giáo trình hợp lệ', () => {
    expect(
      normalizeAndValidateResourceUrl('drive.google.com/file/d/123/view')
    ).toEqual({
      valid: true,
      normalizedUrl: 'https://drive.google.com/file/d/123/view',
    });

    expect(normalizeAndValidateResourceUrl('javascript:alert(1)').valid).toBe(
      false
    );
    expect(normalizeAndValidateResourceUrl('').valid).toBe(false);
  });

  it('validateCurriculumResources bỏ qua dòng trống và kiểm tra tiêu đề + URL hợp lệ', async () => {
    const res = validateCurriculumResources([
      { title: 'Sách học sinh (PDF)', url: 'https://example.com/book.pdf' },
      { title: '', url: '' },
    ]);
    expect(res.valid).toBe(true);
    expect(res.cleaned).toHaveLength(1);
    expect(res.cleaned[0].title).toBe('Sách học sinh (PDF)');

    const invalidMissingTitle = validateCurriculumResources([
      { title: '', url: 'https://example.com/book.pdf' },
    ]);
    expect(invalidMissingTitle.valid).toBe(false);

    // computeCurriculumDocId tạo doc ID nhất quán và không chứa ký tự '/'
    const docId1 = await computeCurriculumDocId('Everybody Up');
    const docId2 = await computeCurriculumDocId('  everybody up  ');
    const docIdVi = await computeCurriculumDocId('Tiếng Anh 3 / Global Success');
    expect(docId1).toBe(docId2);
    expect(docId1.startsWith('cur_')).toBe(true);
    expect(docIdVi.includes('/')).toBe(false);
  });
});

describe('Quiz Attempt History (Lưu các lần làm bài)', () => {
  it('lưu nối tiếp Lần 1, Lần 2 kèm selectedAnswers mà không ghi đè mất lần trước', () => {
    const afterFirst = appendQuizAttemptRecord({
      newAttempt: {
        submittedAt: '2026-11-29T14:00:00.000Z',
        date: '2026-11-29',
        score: 12,
        total: 20,
        selectedAnswers: { q1: 0, q2: 1 },
      },
    });
    expect(afterFirst).toHaveLength(1);
    expect(afterFirst[0].attemptNumber).toBe(1);
    expect(afterFirst[0].score).toBe(12);
    expect(afterFirst[0].selectedAnswers).toEqual({ q1: 0, q2: 1 });

    const afterSecond = appendQuizAttemptRecord({
      existingAttempts: afterFirst,
      newAttempt: {
        submittedAt: '2026-11-29T14:05:00.000Z',
        date: '2026-11-29',
        score: 19,
        total: 20,
        selectedAnswers: { q1: 2, q2: 1 },
      },
    });
    expect(afterSecond).toHaveLength(2);
    expect(afterSecond[0].attemptNumber).toBe(1);
    expect(afterSecond[0].score).toBe(12);
    expect(afterSecond[1].attemptNumber).toBe(2);
    expect(afterSecond[1].score).toBe(19);
    expect(afterSecond[1].selectedAnswers).toEqual({ q1: 2, q2: 1 });
  });

  it('nâng cấp bản ghi cũ (legacyScore) thành Lần 1 trước khi nối Lần 2', () => {
    const upgraded = appendQuizAttemptRecord({
      legacyScore: 15,
      legacyTotal: 20,
      legacyDate: '2026-11-28',
      newAttempt: {
        submittedAt: '2026-11-29T14:10:00.000Z',
        date: '2026-11-29',
        score: 20,
        total: 20,
        selectedAnswers: { q1: 2 },
      },
    });
    expect(upgraded).toHaveLength(2);
    expect(upgraded[0]).toMatchObject({
      attemptNumber: 1,
      score: 15,
      total: 20,
      date: '2026-11-28',
    });
    expect(upgraded[1]).toMatchObject({
      attemptNumber: 2,
      score: 20,
      total: 20,
    });
  });
});

describe('Flashcard Verification Flow & SRS Anti-Cheat Gate', () => {
  const sampleDeck: StudyDeckCard[] = [
    {
      lessonId: 'les_art',
      subject: 'Everybody Up 1',
      unitTitle: 'Unit 2: Art Class',
      ttsLang: 'en-US',
      keyword: {
        term: 'eraser',
        meaning: 'cục tẩy',
        example: 'I have a white eraser.',
        cardType: 'vocab',
      },
    },
    {
      lessonId: 'les_art',
      subject: 'Everybody Up 1',
      unitTitle: 'Unit 2: Art Class',
      ttsLang: 'en-US',
      keyword: {
        term: 'marker',
        meaning: 'bút dạ',
        example: 'This is a blue marker.',
        cardType: 'vocab',
      },
    },
    {
      lessonId: 'les_art',
      subject: 'Everybody Up 1',
      unitTitle: 'Unit 2: Art Class',
      ttsLang: 'en-US',
      keyword: {
        term: 'notebook',
        meaning: 'quyển vở',
        example: 'Open your notebook.',
        cardType: 'vocab',
      },
    },
    {
      lessonId: 'les_art',
      subject: 'Everybody Up 1',
      unitTitle: 'Unit 2: Art Class',
      ttsLang: 'en-US',
      keyword: {
        term: 'paint',
        meaning: 'màu vẽ',
        example: 'She likes red paint.',
        cardType: 'vocab',
      },
    },
  ];

  it('chặn nhảy cóc lên Mức 3 (Đã nhớ kỹ) trong ngày đầu hoặc khi thẻ còn ở mức 0/1', () => {
    const kw = sampleDeck[0].keyword;

    // 1. Thẻ mới hoàn toàn (prev === undefined) bấm 'easy' -> bị giới hạn xuống Mức 2 (Tạm nhớ, +3 ngày)
    const firstDayEasy = computeNextSrsState({
      prev: undefined,
      rating: 'easy',
      todayStr: '2026-12-01',
      lessonId: 'les_art',
      subject: 'Everybody Up 1',
      unitTitle: 'Unit 2: Art Class',
      keyword: kw,
      lessonTtsLang: 'en-US',
    });
    expect(firstDayEasy.level).toBe(2);
    expect(firstDayEasy.lastRating).toBe('good');
    expect(firstDayEasy.nextReviewDate).toBe('2026-12-04');

    // 2. Cùng ngày hôm đó bấm 'easy' lần nữa -> vẫn chưa sang ngày mới nên vẫn giữ ở Mức 2
    const sameDayEasy = computeNextSrsState({
      prev: firstDayEasy,
      rating: 'easy',
      todayStr: '2026-12-01',
      lessonId: 'les_art',
      subject: 'Everybody Up 1',
      unitTitle: 'Unit 2: Art Class',
      keyword: kw,
      lessonTtsLang: 'en-US',
    });
    expect(sameDayEasy.level).toBe(2);

    // 3. Thẻ đang ở Mức 1 (Hay quên) sang ngày hôm sau bấm 'easy' -> chỉ được lên Mức 2, chưa được lên Mức 3
    const forgotState = computeNextSrsState({
      prev: firstDayEasy,
      rating: 'forgot',
      todayStr: '2026-12-02',
      lessonId: 'les_art',
      subject: 'Everybody Up 1',
      unitTitle: 'Unit 2: Art Class',
      keyword: kw,
      lessonTtsLang: 'en-US',
    });
    expect(forgotState.level).toBe(1);

    const recoveredFromForgot = computeNextSrsState({
      prev: forgotState,
      rating: 'easy',
      todayStr: '2026-12-03',
      lessonId: 'les_art',
      subject: 'Everybody Up 1',
      unitTitle: 'Unit 2: Art Class',
      keyword: kw,
      lessonTtsLang: 'en-US',
    });
    expect(recoveredFromForgot.level).toBe(2);

    // 4. Khi thẻ đã ở Mức 2 từ một ngày trước đó (2026-12-03) sang ngày mới (2026-12-06) mới được lên Mức 3 (+14/+30 ngày)
    const graduated = computeNextSrsState({
      prev: recoveredFromForgot,
      rating: 'easy',
      todayStr: '2026-12-06',
      lessonId: 'les_art',
      subject: 'Everybody Up 1',
      unitTitle: 'Unit 2: Art Class',
      keyword: kw,
      lessonTtsLang: 'en-US',
    });
    expect(graduated.level).toBe(3);
    expect(graduated.lastRating).toBe('easy');
  });

  it('xác định đúng chế độ phiên học (learn cho thẻ mới, verify cho thẻ ôn lại)', () => {
    expect(determineFlashcardSessionMode(sampleDeck, {})).toBe('learn');

    const allStudied: Record<string, SrsCardProgress> = {};
    for (const c of sampleDeck) {
      const k = makeSrsCardKey(c.lessonId, c.keyword.term);
      allStudied[k] = computeNextSrsState({
        prev: undefined,
        rating: 'good',
        todayStr: '2026-12-01',
        lessonId: c.lessonId,
        subject: c.subject,
        unitTitle: c.unitTitle,
        keyword: c.keyword,
        lessonTtsLang: 'en-US',
      });
    }
    expect(determineFlashcardSessionMode(sampleDeck, allStudied)).toBe('verify');
  });

  it('sinh bảng Nối từ 2 cột (<= 4 cặp, loại thẻ quá dài) và Trắc nghiệm đảo chiều có mượn đáp án nhiễu', () => {
    const identityShuffle = <T,>(arr: T[]) => [...arr];

    const deckWithLongCard: StudyDeckCard[] = [
      ...sampleDeck,
      {
        lessonId: 'les_art',
        subject: 'Everybody Up 1',
        unitTitle: 'Unit 2: Art Class',
        ttsLang: 'en-US',
        keyword: {
          term: 'Can I borrow your blue marker and white eraser, please?',
          meaning: 'Tôi có thể mượn bút dạ xanh và cục tẩy trắng của bạn không?',
          example: '',
          cardType: 'sentence',
        },
      },
    ];

    const plan = buildVerificationPlan({
      cards: deckWithLongCard,
      srsStates: {},
      todayStr: '2026-12-01',
      shuffleFn: identityShuffle,
    });

    // Bảng nối tối đa 4 cặp và tự loại bỏ câu quá dài
    expect(plan.matchingBoards).toHaveLength(1);
    expect(plan.matchingBoards[0].leftItems).toHaveLength(4);
    expect(
      plan.matchingBoards[0].leftItems.some((item) => item.term.length > 42)
    ).toBe(false);
    // Đảm bảo cột phải không trùng thứ tự 100% với cột trái kể cả khi shuffle trả nguyên trạng
    expect(
      plan.matchingBoards[0].rightItems.every(
        (item, idx) => item.key === plan.matchingBoards[0].leftItems[idx].key
      )
    ).toBe(false);

    // Trắc nghiệm có đủ 5 câu với 2 chiều đan xen và không lộ spokenText ở chiều Nghĩa -> Từ
    expect(plan.quizItems).toHaveLength(5);
    expect(plan.quizItems[0].direction).toBe('meaning_to_term');
    expect(plan.quizItems[0].spokenText).toBeUndefined();
    expect(plan.quizItems[1].direction).toBe('term_to_meaning');
    expect(plan.quizItems[1].spokenText).toBe('marker');

    // Bài ít thẻ (1 thẻ) tự mượn đáp án nhiễu từ distractorPool cùng giáo trình; nếu không có pool thì fallback an toàn
    const singleCardPlanWithPool = buildVerificationPlan({
      cards: [sampleDeck[0]],
      srsStates: {},
      distractorPool: sampleDeck.slice(1),
      todayStr: '2026-12-01',
      shuffleFn: identityShuffle,
    });
    expect(singleCardPlanWithPool.matchingBoards).toHaveLength(0);
    expect(singleCardPlanWithPool.quizItems).toHaveLength(1);
    expect(singleCardPlanWithPool.quizItems[0].options).toHaveLength(4);

    const singleCardNoPool = buildVerificationPlan({
      cards: [sampleDeck[0]],
      srsStates: {},
      distractorPool: [],
      todayStr: '2026-12-01',
      shuffleFn: identityShuffle,
    });
    expect(singleCardNoPool.matchingBoards).toHaveLength(0);
    expect(singleCardNoPool.quizItems).toHaveLength(0);
  });

  it('tính đúng kết quả SRS khách quan sau kiểm chứng và tạo báo cáo hợp lệ cho Firestore', () => {
    const prevLevel2 = computeNextSrsState({
      prev: undefined,
      rating: 'good',
      todayStr: '2026-11-28',
      lessonId: 'les_art',
      subject: 'Everybody Up 1',
      unitTitle: 'Unit 2: Art Class',
      keyword: sampleDeck[0].keyword,
      lessonTtsLang: 'en-US',
    });

    const outcomePassedDay2 = computeVerifiedSrsOutcome({
      card: sampleDeck[0],
      prevSrs: prevLevel2,
      todayStr: '2026-12-01',
      passedQuiz: true,
    });
    expect(outcomePassedDay2.nextState.level).toBe(3);
    expect(outcomePassedDay2.hadMistake).toBe(false);

    const outcomeWrongMatch = computeVerifiedSrsOutcome({
      card: sampleDeck[1],
      prevSrs: prevLevel2,
      todayStr: '2026-12-01',
      hadMatchMistake: true,
      passedQuiz: true,
    });
    expect(outcomeWrongMatch.nextState.level).toBe(1);
    expect(outcomeWrongMatch.hadMistake).toBe(true);

    const outcomeMatchOnly = computeVerifiedSrsOutcome({
      card: sampleDeck[2],
      prevSrs: prevLevel2,
      todayStr: '2026-12-01',
      passedMatchOnly: true,
    });
    // Chỉ nối 2 cột không được lên thẳng level 3
    expect(outcomeMatchOnly.nextState.level).toBe(2);

    const note = buildVerifiedSummaryNote([
      outcomePassedDay2,
      outcomeWrongMatch,
      outcomeMatchOnly,
    ]);
    expect(note).toContain('thẻ Flashcard');
    expect(note).toContain('2/3');
    expect(note.length).toBeLessThanOrEqual(500);
  });

  it('prompt tạo Flashcard AI có quy tắc phân biệt meaning và gán đúng cardType', () => {
    const prompt = buildFlashcardAiPrompt({
      subject: 'Everybody Up 1',
      unitTitle: 'Unit 2: Art Class',
      lessonTitle: 'Lesson 1',
      ttsLang: 'en-US',
      rawNotes: 'eraser, marker',
    });
    expect(prompt).toContain('KHÔNG để 2 thẻ khác nhau có cùng chuỗi "meaning" giống hệt nhau');
    expect(prompt).toContain('Gán chính xác "cardType"');
  });

  it('module âm thanh Web Audio API chạy an toàn khi môi trường không có AudioContext', () => {
    expect(typeof getSfxEnabled()).toBe('boolean');
    expect(() => {
      setSfxEnabled(true);
      playCardSelectSound();
      playCardFlipSound();
      playCardNavigateSound();
      playCardGoodSound();
      playCardEncouragingSound();
      playQuizCorrectSound();
      playSessionCompleteSound();
      playTimerTickSound(false);
      playTimerTickSound(true);
      playTimerExpiredSound();
    }).not.toThrow();
  });
});

describe('Study Timer Engine (Thích ứng SRS & Hiệu ứng đếm ngược)', () => {
  const todayStr = '2026-12-06';

  it('tính thời gian chuẩn 30s, từ chưa thuộc/mới lâu hơn và từ đã thuộc ngắn hơn', () => {
    expect(BASE_QUESTION_SECONDS).toBe(30);
    expect(getSecondsForSrsBucket('due_soon')).toBe(30);
    expect(getSecondsForSrsBucket('struggling')).toBeGreaterThan(30);
    expect(getSecondsForSrsBucket('new')).toBeGreaterThan(30);
    expect(getSecondsForSrsBucket('mastered')).toBeLessThan(30);
  });

  it('tính thời gian cho từng thẻ Flashcard và bảng Nối từ theo trạng thái SRS', () => {
    const cards: StudyDeckCard[] = [
      {
        lessonId: 'les_1',
        subject: 'English',
        unitTitle: 'Unit 1',
        ttsLang: 'en-US',
        keyword: { term: 'apple', meaning: 'quả táo', example: '' },
      },
      {
        lessonId: 'les_1',
        subject: 'English',
        unitTitle: 'Unit 1',
        ttsLang: 'en-US',
        keyword: { term: 'book', meaning: 'quyển sách', example: '' },
      },
      {
        lessonId: 'les_1',
        subject: 'English',
        unitTitle: 'Unit 1',
        ttsLang: 'en-US',
        keyword: { term: 'cat', meaning: 'con mèo', example: '' },
      },
    ];

    const makeSrs = (
      lessonId: string,
      term: string,
      meaning: string,
      level: 0 | 1 | 2 | 3,
      nextReviewDate: string
    ): SrsCardProgress => ({
      key: makeSrsCardKey(lessonId, term),
      lessonId,
      subject: 'English',
      unitTitle: 'Unit 1',
      term,
      meaning,
      example: '',
      level,
      streakCorrect: level >= 2 ? level - 1 : 0,
      lastReviewedDate: '2026-12-05',
      nextReviewDate,
    });

    const srsStates: Record<string, SrsCardProgress> = {
      [makeSrsCardKey('les_1', 'apple')]: makeSrs('les_1', 'apple', 'quả táo', 1, '2026-12-06'),
      [makeSrsCardKey('les_1', 'book')]: makeSrs('les_1', 'book', 'quyển sách', 2, '2026-12-08'),
      [makeSrsCardKey('les_1', 'cat')]: makeSrs('les_1', 'cat', 'con mèo', 3, '2026-12-15'),
    };

    const tApple = getCardTimerSeconds({ card: cards[0], srsStates, todayStr });
    const tBook = getCardTimerSeconds({ card: cards[1], srsStates, todayStr });
    const tCat = getCardTimerSeconds({ card: cards[2], srsStates, todayStr });

    expect(tApple).toBe(45);
    expect(tBook).toBe(30);
    expect(tCat).toBe(20);

    expect(
      getMatchingBoardTimerSeconds({ cards, srsStates, todayStr })
    ).toBe(tApple + tBook + tCat);
  });

  it('QuizTakeModal nhân 30s theo số câu và cộng/giảm theo độ thuộc từ liên quan', () => {
    const sampleLessons: Lesson[] = [
      {
        id: 'les_en',
        classId: 'cls_1',
        subject: 'English',
        unitTitle: 'Unit 1',
        title: 'Lesson 1',
        goal: '',
        keywords: [
          { term: 'pen', meaning: 'cây bút', example: '' },
          { term: 'desk', meaning: 'cái bàn', example: '' },
        ],
        explanation: '',
        resourceUrl: '',
        status: 'published',
        createdBy: 'teacher',
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      },
    ];

    const generalQuestions = [
      { id: 'q1', question: '1 + 1 = ?', options: ['1', '2', '3', '4'], correctIndex: 1, explanation: '' },
      { id: 'q2', question: '2 + 2 = ?', options: ['2', '3', '4', '5'], correctIndex: 2, explanation: '' },
      { id: 'q3', question: '3 + 3 = ?', options: ['5', '6', '7', '8'], correctIndex: 1, explanation: '' },
    ];

    expect(
      getQuizTakeTotalSeconds({
        questions: generalQuestions,
        lessons: sampleLessons,
        srsStates: {},
        todayStr,
      })
    ).toBe(90);

    const mixedQuestions = [
      { id: 'q1', question: 'Nghĩa của pen?', options: ['bút', 'vở'], correctIndex: 0, explanation: '', relatedTerm: 'pen' },
      { id: 'q2', question: 'Nghĩa của desk?', options: ['bàn', 'ghế'], correctIndex: 0, explanation: '', relatedTerm: 'desk' },
    ];

    const srsStates: Record<string, SrsCardProgress> = {
      [makeSrsCardKey('les_en', 'pen')]: {
        key: makeSrsCardKey('les_en', 'pen'),
        lessonId: 'les_en',
        subject: 'English',
        unitTitle: 'Unit 1',
        term: 'pen',
        meaning: 'cây bút',
        example: '',
        level: 1,
        streakCorrect: 0,
        lastReviewedDate: '2026-12-05',
        nextReviewDate: '2026-12-06',
      },
      [makeSrsCardKey('les_en', 'desk')]: {
        key: makeSrsCardKey('les_en', 'desk'),
        lessonId: 'les_en',
        subject: 'English',
        unitTitle: 'Unit 1',
        term: 'desk',
        meaning: 'cái bàn',
        example: '',
        level: 3,
        streakCorrect: 2,
        lastReviewedDate: '2026-12-01',
        nextReviewDate: '2026-12-15',
      },
    };

    expect(
      getQuizTakeTotalSeconds({
        questions: mixedQuestions,
        lessons: sampleLessons,
        srsStates,
        todayStr,
      })
    ).toBe(45 + 20);
  });

  it('phân ngưỡng hiệu ứng khẩn cấp và format nhãn đếm ngược chính xác', () => {
    expect(getTimerUrgencyLevel(25, 30)).toBe('calm');
    expect(getTimerUrgencyLevel(15, 30)).toBe('warning');
    expect(getTimerUrgencyLevel(7, 30)).toBe('critical');
    expect(getTimerUrgencyLevel(4, 30)).toBe('critical');
    expect(getTimerUrgencyLevel(0, 30)).toBe('expired');

    expect(formatCountdownLabel(45)).toBe('45s');
    expect(formatCountdownLabel(90)).toBe('1:30');
    expect(formatCountdownLabel(300)).toBe('5:00');
  });
});

describe('Flashcard Image Suggestions & Eligibility', () => {
  it('chỉ cho phép thẻ tiếng Anh đúng 1 từ đơn hợp lệ và loại bỏ mẫu câu / stop-words / ngôn ngữ khác', () => {
    expect(
      isSingleEnglishWordEligibleForImage(
        { term: 'apple', cardType: 'vocab', ttsLang: 'en-US' },
        'en-US'
      )
    ).toBe(true);
    expect(
      isSingleEnglishWordEligibleForImage(
        { term: '  Eraser ', cardType: 'vocab' },
        'en-GB'
      )
    ).toBe(true);
    expect(
      isSingleEnglishWordEligibleForImage(
        { term: 'watch', cardType: 'vocab', ttsLang: 'en-US' },
        'en-US'
      )
    ).toBe(true);
    expect(
      isSingleEnglishWordEligibleForImage(
        { term: 'swim', cardType: 'vocab', ttsLang: 'en-US' },
        'en-US'
      )
    ).toBe(true);

    // Loại mẫu câu nhiều từ, ký tự đặc biệt, từ 1 chữ cái
    expect(
      isSingleEnglishWordEligibleForImage(
        { term: 'What is it?', cardType: 'vocab', ttsLang: 'en-US' },
        'en-US'
      )
    ).toBe(false);
    expect(
      isSingleEnglishWordEligibleForImage(
        { term: 'play soccer', cardType: 'vocab', ttsLang: 'en-US' },
        'en-US'
      )
    ).toBe(false);
    expect(
      isSingleEnglishWordEligibleForImage(
        { term: 'a/b', cardType: 'vocab', ttsLang: 'en-US' },
        'en-US'
      )
    ).toBe(false);
    expect(
      isSingleEnglishWordEligibleForImage(
        { term: 'desk!', cardType: 'vocab', ttsLang: 'en-US' },
        'en-US'
      )
    ).toBe(false);
    expect(
      isSingleEnglishWordEligibleForImage(
        { term: '123', cardType: 'vocab', ttsLang: 'en-US' },
        'en-US'
      )
    ).toBe(false);
    expect(
      isSingleEnglishWordEligibleForImage(
        { term: 'a', cardType: 'vocab', ttsLang: 'en-US' },
        'en-US'
      )
    ).toBe(false);

    // Loại cardType sentence hoặc concept
    expect(
      isSingleEnglishWordEligibleForImage(
        { term: 'swim', cardType: 'sentence', ttsLang: 'en-US' },
        'en-US'
      )
    ).toBe(false);
    expect(
      isSingleEnglishWordEligibleForImage(
        { term: 'addition', cardType: 'concept', ttsLang: 'en-US' },
        'en-US'
      )
    ).toBe(false);

    // Loại stop-words
    for (const sw of ['the', 'is', 'can', 'hello', 'because', 'they']) {
      expect(
        isSingleEnglishWordEligibleForImage(
          { term: sw, cardType: 'vocab', ttsLang: 'en-US' },
          'en-US'
        )
      ).toBe(false);
    }

    // Loại ngôn ngữ không phải tiếng Anh
    expect(
      isSingleEnglishWordEligibleForImage(
        { term: 'apple', cardType: 'vocab', ttsLang: '' },
        ''
      )
    ).toBe(false);
    expect(
      isSingleEnglishWordEligibleForImage(
        { term: 'hello', cardType: 'vocab', ttsLang: 'vi-VN' },
        'vi-VN'
      )
    ).toBe(false);
    expect(
      isSingleEnglishWordEligibleForImage(
        { term: 'nihao', cardType: 'vocab', ttsLang: 'zh-CN' },
        'zh-CN'
      )
    ).toBe(false);
  });

  it('chuẩn hóa và lọc an toàn URL ảnh minh họa', () => {
    expect(
      normalizeFlashcardImageUrl(
        '  https://static.arasaac.org/pictograms/2462/2462_300.png  '
      )
    ).toBe('https://static.arasaac.org/pictograms/2462/2462_300.png');
    expect(normalizeFlashcardImageUrl('javascript:alert(1)')).toBe('');
    expect(
      normalizeFlashcardImageUrl('data:image/png;base64,iVBORw0KGgo=')
    ).toBe('');
    expect(normalizeFlashcardImageUrl('not-a-valid-url')).toBe('');
    expect(normalizeFlashcardImageUrl('')).toBe('');
  });

  it('lọc an toàn trẻ em, ưu tiên tranh màu không schematic và chuẩn hóa URL ARASAAC', () => {
    const rawArasaac = [
      {
        _id: 100,
        sex: true,
        violence: false,
        schematic: false,
        aacColor: true,
        keywords: [{ keyword: 'unsafe' }],
      },
      {
        _id: 101,
        sex: false,
        violence: true,
        schematic: false,
        aacColor: true,
        keywords: [{ keyword: 'unsafe2' }],
      },
      {
        _id: 202,
        sex: false,
        violence: false,
        schematic: true,
        aacColor: true,
        keywords: [{ keyword: 'schematic watch' }],
      },
      {
        _id: 303,
        sex: false,
        violence: false,
        schematic: false,
        aacColor: true,
        keywords: [{ keyword: 'wristwatch' }],
      },
      {
        _id: 303,
        sex: false,
        violence: false,
        schematic: false,
        aacColor: true,
        keywords: [{ keyword: 'duplicate' }],
      },
      {
        _id: 404,
        sex: false,
        violence: false,
        schematic: false,
        aacColor: false,
        keywords: [{ keyword: 'bw watch' }],
      },
    ];

    const parsed = parseArasaacPictogramsResponse(rawArasaac, 'watch', 2);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toEqual({
      id: 'arasaac_303',
      url: 'https://static.arasaac.org/pictograms/303/303_300.png',
      source: 'arasaac',
      sourceLabel: 'Tranh vẽ',
      caption: 'wristwatch',
    });
    expect(parsed[1].id).toBe('arasaac_404');
  });

  it('parse đúng ảnh Wikipedia standard và loại trang disambiguation / không có ảnh', () => {
    const standard = parseWikipediaSummaryResponse(
      {
        type: 'standard',
        title: 'Eraser',
        description: 'Stationery item used for erasing marks on paper',
        thumbnail: {
          source:
            'https://thumb.wikimedia.org/wikipedia/commons/thumb/e/e8/Office-pink-erasers.jpg/330px-Office-pink-erasers.jpg',
        },
      },
      'eraser'
    );
    expect(standard).toEqual({
      id: 'wiki_eraser',
      url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/e/e8/Office-pink-erasers.jpg/330px-Office-pink-erasers.jpg',
      source: 'wikipedia',
      sourceLabel: 'Ảnh thật',
      caption: 'Stationery item used for erasing marks on paper',
    });

    expect(
      parseWikipediaSummaryResponse(
        {
          type: 'disambiguation',
          title: 'Swim',
          thumbnail: { source: 'https://example.com/swim.jpg' },
        },
        'swim'
      )
    ).toBeNull();

    expect(
      parseWikipediaSummaryResponse(
        {
          type: 'standard',
          title: 'Symbol',
          thumbnail: { source: 'https://example.com/icon.svg' },
        },
        'symbol'
      )
    ).toBeNull();

    expect(
      parseWikipediaSummaryResponse({ type: 'standard', title: 'NoImg' }, 'noimg')
    ).toBeNull();
  });

  it('làm sạch cụm từ tiếng Anh và trích từ khóa chính cho thẻ nhiều từ', () => {
    expect(sanitizeEnglishImageSearchQuery('  Pencil case! ')).toBe(
      'pencil case'
    );
    expect(sanitizeEnglishImageSearchQuery('T-shirt')).toBe('t-shirt');
    expect(sanitizeEnglishImageSearchQuery('What is it?')).toBe('what is it');
    expect(sanitizeEnglishImageSearchQuery('a')).toBe('');
    expect(sanitizeEnglishImageSearchQuery('123!')).toBe('');

    expect(extractFallbackKeywordsFromPhrase('I can play soccer.')).toEqual([
      'play',
      'soccer',
    ]);
    expect(extractFallbackKeywordsFromPhrase('Fly a kite!')).toEqual([
      'fly',
      'kite',
    ]);
    expect(extractFallbackKeywordsFromPhrase('Fly a big red kite!')).toEqual([
      'kite',
      'red',
    ]);
    expect(extractFallbackKeywordsFromPhrase('What is it?')).toEqual([]);
  });

  it('tổng hợp trạm duyệt ảnh giáo trình, phân loại pending/approved/skipped và chuẩn hóa lưu Firestore', () => {
    const now = Timestamp.now();
    const mockLessons: Lesson[] = [
      {
        id: 'les_1',
        classId: 'cls_1',
        subject: 'Everybody Up 1',
        unitTitle: 'Unit 2',
        ttsLang: 'en-US',
        title: 'Lesson 2',
        goal: '',
        explanation: '',
        resourceUrl: '',
        status: 'published',
        createdBy: 'u1',
        createdAt: now,
        updatedAt: now,
        keywords: [
          {
            term: 'eraser',
            meaning: 'cục tẩy',
            example: '',
            cardType: 'vocab',
          },
          {
            term: 'apple',
            meaning: 'quả táo',
            example: '',
            cardType: 'vocab',
            imageUrl: 'https://static.arasaac.org/pictograms/2462/2462_300.png',
          },
        ],
      },
      {
        id: 'les_2',
        classId: 'cls_1',
        subject: 'Everybody Up 1',
        unitTitle: 'Unit 1',
        ttsLang: 'en-US',
        title: 'Lesson 1',
        goal: '',
        explanation: '',
        resourceUrl: '',
        status: 'published',
        createdBy: 'u1',
        createdAt: now,
        updatedAt: now,
        keywords: [
          {
            term: 'the',
            meaning: 'mạo từ',
            example: '',
            cardType: 'vocab',
          },
          {
            term: 'watch',
            meaning: 'đồng hồ',
            example: '',
            cardType: 'vocab',
            imageSkipped: true,
          },
          {
            term: 'What is it?',
            meaning: 'Đó là gì?',
            example: '',
            cardType: 'sentence',
          },
        ],
      },
    ];

    const approvedMap = buildApprovedImageMapByTerm(mockLessons);
    expect(approvedMap).toEqual({
      apple: 'https://static.arasaac.org/pictograms/2462/2462_300.png',
    });

    const items = buildCurriculumImageReviewItems(mockLessons, 'Everybody Up 1');
    expect(items).toHaveLength(5);
    // Sắp xếp Unit 1 trước Unit 2
    expect(items[0].unitTitle).toBe('Unit 1');
    expect(items.find((i) => i.keyword.term === 'apple')?.reviewStatus).toBe(
      'approved'
    );
    expect(items.find((i) => i.keyword.term === 'watch')?.reviewStatus).toBe(
      'skipped'
    );
    expect(items.find((i) => i.keyword.term === 'eraser')?.reviewStatus).toBe(
      'pending'
    );

    // Chỉ đếm 1 thẻ 1 từ hợp lệ đang pending là 'eraser' ('the' là stop-word, 'What is it?' là sentence, 'watch' đã skipped)
    expect(countPendingCurriculumImages(mockLessons, 'Everybody Up 1')).toBe(1);

    // Kiểm tra cleanLessonKeywordForStorage không bao giờ tạo undefined
    const cleanedWithImg = cleanLessonKeywordForStorage(
      {
        term: ' apple ',
        meaning: ' quả táo ',
        example: '',
        imageUrl: 'https://static.arasaac.org/pictograms/2462/2462_300.png',
        imageSkipped: true,
      },
      'en-US'
    );
    expect(cleanedWithImg.imageUrl).toBe(
      'https://static.arasaac.org/pictograms/2462/2462_300.png'
    );
    expect('imageSkipped' in cleanedWithImg).toBe(false);

    const cleanedSkipped = cleanLessonKeywordForStorage(
      {
        term: 'watch',
        meaning: 'đồng hồ',
        example: '',
        imageUrl: 'javascript:bad()',
        imageSkipped: true,
      },
      'en-US'
    );
    expect('imageUrl' in cleanedSkipped).toBe(false);
    expect(cleanedSkipped.imageSkipped).toBe(true);
  });

  it('sinh câu hỏi Chọn tranh (term_to_image & image_to_term) khi bộ thẻ có ảnh hợp lệ và giữ nguyên câu chữ khi thiếu ảnh', () => {
    const withImages: StudyDeckCard[] = [
      {
        lessonId: 'les_img',
        subject: 'Everybody Up 1',
        unitTitle: 'Unit 1',
        ttsLang: 'en-US',
        keyword: {
          term: 'apple',
          meaning: 'quả táo',
          example: '',
          cardType: 'vocab',
          imageUrl: 'https://static.arasaac.org/pictograms/2462/2462_300.png',
        },
      },
      {
        lessonId: 'les_img',
        subject: 'Everybody Up 1',
        unitTitle: 'Unit 1',
        ttsLang: 'en-US',
        keyword: {
          term: 'cat',
          meaning: 'con mèo',
          example: '',
          cardType: 'vocab',
          imageUrl: 'https://static.arasaac.org/pictograms/2406/2406_300.png',
        },
      },
      {
        lessonId: 'les_img',
        subject: 'Everybody Up 1',
        unitTitle: 'Unit 1',
        ttsLang: 'en-US',
        keyword: {
          term: 'kite',
          meaning: 'cái diều',
          example: '',
          cardType: 'vocab',
          imageUrl: 'https://static.arasaac.org/pictograms/2350/2350_300.png',
        },
      },
      {
        lessonId: 'les_img',
        subject: 'Everybody Up 1',
        unitTitle: 'Unit 1',
        ttsLang: 'en-US',
        keyword: {
          term: 'pencil',
          meaning: 'bút chì',
          example: '',
          cardType: 'vocab',
          imageUrl: 'https://static.arasaac.org/pictograms/2440/2440_300.png',
        },
      },
    ];

    const planWithImages = buildVerificationPlan({
      cards: withImages,
      srsStates: {},
      todayStr: '2026-12-08',
      shuffleFn: (arr) => [...arr],
    });

    const termToImgQ = planWithImages.quizItems.find(
      (q) => q.direction === 'term_to_image'
    );
    expect(termToImgQ).toBeDefined();
    expect(termToImgQ?.optionImages).toHaveLength(4);
    expect(new Set(termToImgQ?.optionImages?.map((o) => o.url)).size).toBe(4);
    expect(termToImgQ?.spokenText).toBe('apple');
    expect(termToImgQ?.spokenLang).toBe('en-US');
    expect(termToImgQ?.optionImages?.[termToImgQ.correctIndex]?.term).toBe(
      'apple'
    );

    const imgToTermQ = planWithImages.quizItems.find(
      (q) => q.direction === 'image_to_term'
    );
    expect(imgToTermQ).toBeDefined();
    expect(imgToTermQ?.promptImageUrl).toBe(
      'https://static.arasaac.org/pictograms/2406/2406_300.png'
    );
    expect(imgToTermQ?.spokenText).toBeUndefined();
    expect(imgToTermQ?.options[imgToTermQ.correctIndex]).toBe('cat');

    // Bộ thẻ chỉ có 1 thẻ có ảnh -> không sinh term_to_image thiếu hình, chỉ dùng image_to_term/chữ
    const singleImageOnly: StudyDeckCard[] = withImages.map((c, idx) =>
      idx === 0 ? c : { ...c, keyword: { ...c.keyword, imageUrl: '' } }
    );
    const planSingleImg = buildVerificationPlan({
      cards: singleImageOnly,
      srsStates: {},
      todayStr: '2026-12-08',
      shuffleFn: (arr) => [...arr],
    });
    expect(
      planSingleImg.quizItems.some((q) => q.direction === 'term_to_image')
    ).toBe(false);
    expect(
      planSingleImg.quizItems.some((q) => q.direction === 'image_to_term')
    ).toBe(true);

    // Bộ thẻ không có ảnh -> giữ 100% trắc nghiệm chữ
    const noImages: StudyDeckCard[] = withImages.map((c) => ({
      ...c,
      keyword: { ...c.keyword, imageUrl: '' },
    }));
    const planNoImages = buildVerificationPlan({
      cards: noImages,
      srsStates: {},
      todayStr: '2026-12-08',
      shuffleFn: (arr) => [...arr],
    });
    expect(
      planNoImages.quizItems.every(
        (q) => q.direction === 'meaning_to_term' || q.direction === 'term_to_meaning'
      )
    ).toBe(true);
  });

  it('hydrateDeckCardsWithPoolImages đồng bộ ảnh mới nhất từ thư viện bài học cho các nhiệm vụ đã giao trước đó', () => {
    const legacyTaskCards: StudyDeckCard[] = [
      {
        lessonId: 'les_1',
        subject: 'Everybody Up 1',
        unitTitle: 'Unit 1',
        ttsLang: 'en-US',
        keyword: { term: 'apple', meaning: 'quả táo', example: '' },
      },
      {
        lessonId: 'les_old_deleted',
        subject: 'Everybody Up 1',
        unitTitle: 'Unit 1',
        ttsLang: 'en-US',
        keyword: { term: 'kite', meaning: 'cái diều', example: '' },
      },
      {
        lessonId: 'les_1',
        subject: 'Everybody Up 1',
        unitTitle: 'Unit 1',
        ttsLang: 'en-US',
        keyword: {
          term: 'watch',
          meaning: 'đồng hồ',
          example: '',
          imageUrl: 'https://static.arasaac.org/pictograms/2549/2549_300.png',
        },
      },
      {
        lessonId: 'les_1',
        subject: 'Everybody Up 1',
        unitTitle: 'Unit 1',
        ttsLang: 'en-US',
        keyword: {
          term: 'cat',
          meaning: 'con mèo',
          example: '',
          imageSkipped: true,
        },
      },
    ];

    const pool: StudyDeckCard[] = [
      {
        lessonId: 'les_other',
        subject: 'Everybody Up 2',
        unitTitle: 'Unit 3',
        ttsLang: 'en-US',
        keyword: {
          term: 'apple',
          meaning: 'quả táo xanh',
          example: '',
          imageUrl: 'https://static.arasaac.org/pictograms/9999/9999_300.png',
        },
      },
      {
        lessonId: 'les_1',
        subject: 'Everybody Up 1',
        unitTitle: 'Unit 1',
        ttsLang: 'en-US',
        keyword: {
          term: 'apple',
          meaning: 'quả táo đỏ',
          example: '',
          imageUrl: 'https://static.arasaac.org/pictograms/2462/2462_300.png',
        },
      },
      {
        lessonId: 'les_2',
        subject: 'Everybody Up 1',
        unitTitle: 'Unit 2',
        ttsLang: 'en-US',
        keyword: {
          term: 'kite',
          meaning: 'cái diều',
          example: '',
          imageUrl: 'https://static.arasaac.org/pictograms/2350/2350_300.png',
        },
      },
      {
        lessonId: 'les_1',
        subject: 'Everybody Up 1',
        unitTitle: 'Unit 1',
        ttsLang: 'en-US',
        keyword: {
          term: 'watch',
          meaning: 'đồng hồ',
          example: '',
          imageUrl: 'https://static.arasaac.org/pictograms/1111/1111_300.png',
        },
      },
      {
        lessonId: 'les_1',
        subject: 'Everybody Up 1',
        unitTitle: 'Unit 1',
        ttsLang: 'en-US',
        keyword: {
          term: 'cat',
          meaning: 'con mèo',
          example: '',
          imageUrl: 'https://static.arasaac.org/pictograms/2406/2406_300.png',
        },
      },
    ];

    const hydrated = hydrateDeckCardsWithPoolImages(legacyTaskCards, pool);
    // Ưu tiên khớp đúng lessonId + term thay vì bài khác
    expect(hydrated[0].keyword.imageUrl).toBe(
      'https://static.arasaac.org/pictograms/2462/2462_300.png'
    );
    // Fallback theo subject + term khi lessonId không còn khớp
    expect(hydrated[1].keyword.imageUrl).toBe(
      'https://static.arasaac.org/pictograms/2350/2350_300.png'
    );
    // Giữ nguyên ảnh sẵn có của thẻ
    expect(hydrated[2].keyword.imageUrl).toBe(
      'https://static.arasaac.org/pictograms/2549/2549_300.png'
    );
    // Không tự gắn ảnh cho thẻ đã chủ động đánh dấu bỏ qua
    expect(hydrated[3].keyword.imageUrl).toBeUndefined();
  });
});


