export const DEFAULT_CLASS_TIMEZONE = 'Asia/Ho_Chi_Minh';

export const DAY_OF_WEEK_LABELS: Record<number, string> = {
  1: 'Thứ Hai',
  2: 'Thứ Ba',
  3: 'Thứ Tư',
  4: 'Thứ Năm',
  5: 'Thứ Sáu',
  6: 'Thứ Bảy',
  0: 'Chủ Nhật',
};

export const DAY_OF_WEEK_SHORT_LABELS: Record<number, string> = {
  1: 'T2',
  2: 'T3',
  3: 'T4',
  4: 'T5',
  5: 'T6',
  6: 'T7',
  0: 'CN',
};

export const ORDERED_DAYS_OF_WEEK = [1, 2, 3, 4, 5, 6, 0] as const;

/**
 * Chuyển một đối tượng Date thành chuỗi YYYY-MM-DD theo múi giờ chỉ định (mặc định Asia/Ho_Chi_Minh).
 */
export function formatDateInTimezone(
  date: Date = new Date(),
  timezone: string = DEFAULT_CLASS_TIMEZONE
): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = formatter.formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

/**
 * Kiểm tra chuỗi có đúng định dạng YYYY-MM-DD hợp lệ hay không.
 */
export function isValidDateString(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return false;
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  return (
    utc.getUTCFullYear() === y &&
    utc.getUTCMonth() === m - 1 &&
    utc.getUTCDate() === d
  );
}

/**
 * Trả về thứ trong tuần (0 = Chủ nhật .. 6 = Thứ bảy) của một chuỗi ngày YYYY-MM-DD.
 */
export function getDayOfWeekFromDateString(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  return utc.getUTCDay();
}

/**
 * Cộng hoặc trừ số ngày từ chuỗi YYYY-MM-DD, trả về YYYY-MM-DD mới.
 */
export function addDaysToDateString(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const year = utc.getUTCFullYear();
  const month = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const day = String(utc.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export const addDaysToDateStr = addDaysToDateString;

/**
 * Trả về ngày hôm nay (YYYY-MM-DD) và ngày mai (YYYY-MM-DD) theo múi giờ lớp.
 */
export function getTodayAndTomorrow(
  now: Date = new Date(),
  timezone: string = DEFAULT_CLASS_TIMEZONE
): { today: string; tomorrow: string; todayDayOfWeek: number; tomorrowDayOfWeek: number } {
  const today = formatDateInTimezone(now, timezone);
  const tomorrow = addDaysToDateString(today, 1);
  return {
    today,
    tomorrow,
    todayDayOfWeek: getDayOfWeekFromDateString(today),
    tomorrowDayOfWeek: getDayOfWeekFromDateString(tomorrow),
  };
}

/**
 * Định dạng hiển thị tiếng Việt thân thiện từ YYYY-MM-DD, ví dụ: "Thứ Bảy, 07/11/2026".
 */
export function formatVietnameseDate(dateStr: string, includeWeekday = true): string {
  if (!isValidDateString(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-');
  const formatted = `${d}/${m}/${y}`;
  if (!includeWeekday) return formatted;
  const dow = getDayOfWeekFromDateString(dateStr);
  return `${DAY_OF_WEEK_LABELS[dow]}, ${formatted}`;
}

/**
 * Định dạng ngày/tháng ngắn gọn từ YYYY-MM-DD, ví dụ: "26/11".
 */
export function formatShortDayMonth(dateStr: string): string {
  if (!isValidDateString(dateStr)) return dateStr;
  const [, m, d] = dateStr.split('-');
  return `${d}/${m}`;
}

/**
 * Định dạng tiêu đề tháng/năm tiếng Việt, ví dụ: "Tháng 11, 2026".
 * @param year Năm dương lịch (VD: 2026)
 * @param monthIndex0 Chỉ số tháng 0..11 (0 = Tháng 1, 11 = Tháng 12)
 */
export function formatMonthYearVi(year: number, monthIndex0: number): string {
  return `Tháng ${monthIndex0 + 1}, ${year}`;
}

/**
 * Trả về khoảng ngày đầu/cuối và số ngày trong một tháng dương lịch (tính theo UTC tránh lệch múi giờ).
 */
export function getMonthRange(
  year: number,
  monthIndex0: number
): { firstDayStr: string; lastDayStr: string; daysInMonth: number } {
  const firstUtc = new Date(Date.UTC(year, monthIndex0, 1));
  const lastUtc = new Date(Date.UTC(year, monthIndex0 + 1, 0));
  const y = firstUtc.getUTCFullYear();
  const m = String(firstUtc.getUTCMonth() + 1).padStart(2, '0');
  const daysInMonth = lastUtc.getUTCDate();
  return {
    firstDayStr: `${y}-${m}-01`,
    lastDayStr: `${y}-${m}-${String(daysInMonth).padStart(2, '0')}`,
    daysInMonth,
  };
}

/**
 * Trả về chuỗi ngày YYYY-MM-DD của Thứ Hai đầu tuần chứa dateStr (tuần bắt đầu từ Thứ 2 -> Chủ Nhật).
 */
export function getStartOfWeekMon(dateStr: string): string {
  const dow = getDayOfWeekFromDateString(dateStr); // 0 = CN, 1 = T2 .. 6 = T7
  const diffToMonday = dow === 0 ? -6 : 1 - dow;
  return addDaysToDateString(dateStr, diffToMonday);
}

/**
 * Tách năm và tháng (0-indexed) từ chuỗi ngày YYYY-MM-DD.
 */
export function parseYearMonthFromDateStr(dateStr: string): {
  year: number;
  monthIndex0: number;
} {
  const [y, m] = dateStr.split('-').map(Number);
  return { year: y, monthIndex0: m - 1 };
}


