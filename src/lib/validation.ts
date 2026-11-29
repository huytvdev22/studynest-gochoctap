import type { ClassThemeColor, ClassThemeIcon, SessionChecklistItem } from '@/types/domain';
import { isValidDateString } from './date';

export const ALLOWED_CLASS_COLORS: ClassThemeColor[] = [
  'emerald',
  'sky',
  'amber',
  'violet',
  'rose',
];

export const ALLOWED_CLASS_ICONS: ClassThemeIcon[] = [
  'book-open',
  'star',
  'compass',
  'sparkles',
  'graduation-cap',
];

export const DEFAULT_SESSION_CHECKLIST: SessionChecklistItem[] = [
  {
    id: 'step-review',
    label: 'Kiểm tra bài cũ & ôn từ khóa hôm trước',
    durationMinutes: 15,
    completed: false,
  },
  {
    id: 'step-new-lesson',
    label: 'Học bài mới & làm bài tập thực hành',
    durationMinutes: 30,
    completed: false,
  },
  {
    id: 'step-pack-bag',
    label: 'Soạn cặp sách vở theo thời khóa biểu ngày mai',
    durationMinutes: 10,
    completed: false,
  },
  {
    id: 'step-wrap-up',
    label: 'Tổng kết buổi học, nhận xét & thưởng sao',
    durationMinutes: 5,
    completed: false,
  },
];

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

export function validateClassInput(input: {
  name: string;
  description: string;
  color: ClassThemeColor;
  icon: ClassThemeIcon;
  studyDaysOfWeek: number[];
}): ValidationResult {
  const name = input.name.trim();
  const description = input.description.trim();

  if (name.length < 2 || name.length > 100) {
    return { valid: false, error: 'Tên lớp cần từ 2 đến 100 ký tự.' };
  }
  if (description.length > 500) {
    return { valid: false, error: 'Mô tả lớp không vượt quá 500 ký tự.' };
  }
  if (!ALLOWED_CLASS_COLORS.includes(input.color)) {
    return { valid: false, error: 'Màu chủ đề không hợp lệ.' };
  }
  if (!ALLOWED_CLASS_ICONS.includes(input.icon)) {
    return { valid: false, error: 'Biểu tượng lớp không hợp lệ.' };
  }
  if (
    !Array.isArray(input.studyDaysOfWeek) ||
    input.studyDaysOfWeek.length < 1 ||
    input.studyDaysOfWeek.length > 7 ||
    input.studyDaysOfWeek.some((d) => !Number.isInteger(d) || d < 0 || d > 6)
  ) {
    return {
      valid: false,
      error: 'Vui lòng chọn ít nhất 1 ngày học cố định trong tuần.',
    };
  }
  return { valid: true };
}

export function validateLessonInput(input: {
  title: string;
  subject: string;
  goal: string;
  explanation: string;
  resourceUrl?: string;
}): ValidationResult {
  const title = input.title.trim();
  const subject = input.subject.trim();

  if (title.length < 2 || title.length > 150) {
    return { valid: false, error: 'Tiêu đề bài học cần từ 2 đến 150 ký tự.' };
  }
  if (subject.length < 1 || subject.length > 80) {
    return { valid: false, error: 'Môn học cần từ 1 đến 80 ký tự.' };
  }
  if (input.goal.trim().length > 500) {
    return { valid: false, error: 'Mục tiêu bài học tối đa 500 ký tự.' };
  }
  if (input.explanation.trim().length > 10000) {
    return { valid: false, error: 'Nội dung giải thích tối đa 10.000 ký tự.' };
  }
  if (input.resourceUrl && input.resourceUrl.trim().length > 0) {
    try {
      const url = new URL(input.resourceUrl.trim());
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        return { valid: false, error: 'Link tài liệu chỉ hỗ trợ http hoặc https.' };
      }
    } catch {
      return { valid: false, error: 'Link tài liệu không đúng định dạng URL.' };
    }
  }
  return { valid: true };
}

export function validateSessionInput(input: {
  title: string;
  date: string;
  durationMinutes: number;
}): ValidationResult {
  if (input.title.trim().length < 2 || input.title.trim().length > 150) {
    return { valid: false, error: 'Tiêu đề buổi học cần từ 2 đến 150 ký tự.' };
  }
  if (!isValidDateString(input.date)) {
    return { valid: false, error: 'Ngày buổi học không hợp lệ (YYYY-MM-DD).' };
  }
  if (
    !Number.isInteger(input.durationMinutes) ||
    input.durationMinutes < 5 ||
    input.durationMinutes > 300
  ) {
    return {
      valid: false,
      error: 'Thời lượng buổi học cần nằm trong khoảng 5 đến 300 phút.',
    };
  }
  return { valid: true };
}

export function validateAssignmentInput(input: {
  title: string;
  dueDate: string;
  starsReward: number;
  assignedStudentUids: string[];
}): ValidationResult {
  if (input.title.trim().length < 2 || input.title.trim().length > 150) {
    return { valid: false, error: 'Tiêu đề nhiệm vụ cần từ 2 đến 150 ký tự.' };
  }
  if (!isValidDateString(input.dueDate)) {
    return { valid: false, error: 'Hạn hoàn thành không hợp lệ (YYYY-MM-DD).' };
  }
  if (
    !Number.isInteger(input.starsReward) ||
    input.starsReward < 1 ||
    input.starsReward > 10
  ) {
    return { valid: false, error: 'Số sao thưởng phải từ 1 đến 10.' };
  }
  if (!Array.isArray(input.assignedStudentUids) || input.assignedStudentUids.length === 0) {
    return { valid: false, error: 'Cần chọn ít nhất một học sinh hoặc Cả lớp.' };
  }
  return { valid: true };
}

/**
 * Chuẩn hóa & kiểm tra link tài liệu giáo trình (PDF online, Google Drive...).
 * Tự động thêm `https://` nếu người dùng dán link thiếu protocol (VD: `drive.google.com/...`).
 */
export function normalizeAndValidateResourceUrl(rawUrl: string): {
  valid: boolean;
  normalizedUrl: string;
  error?: string;
} {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { valid: false, normalizedUrl: '', error: 'Vui lòng nhập đường dẫn tài liệu.' };
  }
  const withProtocol = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  try {
    const parsed = new URL(withProtocol);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        valid: false,
        normalizedUrl: '',
        error: 'Link tài liệu chỉ hỗ trợ giao thức http hoặc https.',
      };
    }
    if (withProtocol.length > 2000) {
      return {
        valid: false,
        normalizedUrl: '',
        error: 'Đường dẫn tài liệu quá dài (tối đa 2.000 ký tự).',
      };
    }
    return { valid: true, normalizedUrl: parsed.toString() };
  } catch {
    return {
      valid: false,
      normalizedUrl: '',
      error: 'Link tài liệu không đúng định dạng URL (VD: https://drive.google.com/...).',
    };
  }
}

export function validateCurriculumResources(
  resources: Array<{ title: string; url: string }>
): {
  valid: boolean;
  cleaned: Array<{ id: string; title: string; url: string }>;
  error?: string;
} {
  if (resources.length > 15) {
    return {
      valid: false,
      cleaned: [],
      error: 'Mỗi giáo trình lưu tối đa 15 đường dẫn tài liệu.',
    };
  }

  const cleaned: Array<{ id: string; title: string; url: string }> = [];
  for (let i = 0; i < resources.length; i++) {
    const title = (resources[i].title || '').trim();
    const rawUrl = (resources[i].url || '').trim();
    if (!title && !rawUrl) continue;

    if (title.length < 1 || title.length > 120) {
      return {
        valid: false,
        cleaned: [],
        error: `Tên tài liệu dòng ${i + 1} cần từ 1 đến 120 ký tự.`,
      };
    }

    const urlRes = normalizeAndValidateResourceUrl(rawUrl);
    if (!urlRes.valid) {
      return {
        valid: false,
        cleaned: [],
        error: `Dòng ${i + 1} (${title}): ${urlRes.error}`,
      };
    }

    cleaned.push({
      id: `res_${i + 1}_${Date.now().toString(36)}`,
      title,
      url: urlRes.normalizedUrl,
    });
  }

  return { valid: true, cleaned };
}

