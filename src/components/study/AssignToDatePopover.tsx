import React, { useId, useRef, useState } from 'react';
import { CalendarCheck2, CalendarDays, CalendarPlus, Check, Plus } from 'lucide-react';
import {
  addDaysToDateString,
  formatShortDayMonth,
  formatVietnameseDate,
  getDayOfWeekFromDateString,
} from '@/lib/date';

interface AssignToDatePopoverProps {
  todayStr: string;
  isAddedToToday: boolean;
  scheduledFutureDates?: string[];
  busy?: boolean;
  size?: 'sm' | 'md';
  primaryLabel?: string;
  addedLabel?: string;
  onAssignToDate: (targetDateStr: string) => Promise<void> | void;
}

/**
 * Split Button "Thêm vào hôm nay" + Popover chọn ngày cụ thể (Popover API + CSS Anchor Positioning).
 */
export function AssignToDatePopover({
  todayStr,
  isAddedToToday,
  scheduledFutureDates = [],
  busy = false,
  size = 'sm',
  primaryLabel = 'Thêm vào hôm nay',
  addedLabel = 'Đã thêm hôm nay',
  onAssignToDate,
}: AssignToDatePopoverProps) {
  const rawId = useId();
  const popoverId = `assign-date-popover-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const popoverRef = useRef<HTMLDivElement>(null);

  const tomorrowStr = addDaysToDateString(todayStr, 1);
  const dayAfterStr = addDaysToDateString(todayStr, 2);

  // Tìm ngày Thứ 7 và Chủ Nhật sắp tới
  const todayDow = getDayOfWeekFromDateString(todayStr);
  const daysToSat = todayDow === 6 ? 7 : (6 - todayDow + 7) % 7;
  const nextSatStr = addDaysToDateString(todayStr, daysToSat === 0 ? 7 : daysToSat);
  const nextSunStr = addDaysToDateString(nextSatStr, 1);

  const [customDate, setCustomDate] = useState<string>(tomorrowStr);

  const closePopover = () => {
    const el = popoverRef.current;
    if (el && typeof el.hidePopover === 'function') {
      try {
        el.hidePopover();
      } catch {
        // Bỏ qua nếu popover đã đóng sẵn
      }
    }
  };

  const handlePickDate = async (dateStr: string) => {
    if (!dateStr) return;
    closePopover();
    await onAssignToDate(dateStr);
  };

  const isCompact = size === 'sm';
  const sortedFutureDates = Array.from(
    new Set(scheduledFutureDates.filter((d) => d > todayStr))
  ).sort((a, b) => a.localeCompare(b));
  const nearestFutureDate = sortedFutureDates[0];
  const isScheduledFutureOnly = !isAddedToToday && Boolean(nearestFutureDate);

  const getFutureLabel = (dateStr: string) => {
    if (dateStr === tomorrowStr) {
      return `Đã lên lịch ngày mai (${formatShortDayMonth(dateStr)})`;
    }
    if (dateStr === dayAfterStr) {
      return `Đã lên lịch ngày kia (${formatShortDayMonth(dateStr)})`;
    }
    return `Đã lên lịch ${formatShortDayMonth(dateStr)}`;
  };

  const triggerProps = {
    popoverTarget: popoverId,
  } as React.ButtonHTMLAttributes<HTMLButtonElement>;

  const popoverProps = {
    popover: 'auto',
  } as React.HTMLAttributes<HTMLDivElement>;

  return (
    <div className="inline-flex items-center gap-1.5">
      <div className="inline-flex items-stretch rounded-lg shadow-2xs">
        {isAddedToToday ? (
          <span
            className={`inline-flex items-center gap-1 rounded-l-lg border border-r-0 border-cyan-200 bg-cyan-50 font-bold text-cyan-800 dark:border-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-300 ${
              isCompact ? 'px-2 py-0.5 text-[11px]' : 'px-3 py-2 text-xs'
            }`}
          >
            <Check className={isCompact ? 'h-3 w-3' : 'h-3.5 w-3.5'} />
            {addedLabel}
          </span>
        ) : isScheduledFutureOnly && nearestFutureDate ? (
          <button
            type="button"
            disabled={busy}
            {...triggerProps}
            title={`Đã lên lịch vào ${formatVietnameseDate(nearestFutureDate)}. Bấm để đổi ngày hoặc thêm ngày khác.`}
            className={`inline-flex items-center gap-1 rounded-l-lg border border-r-0 border-indigo-200 bg-indigo-50 font-bold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200 dark:hover:bg-indigo-900/60 transition ${
              isCompact ? 'px-2 py-0.5 text-[11px]' : 'px-3 py-2 text-xs'
            }`}
          >
            <CalendarCheck2 className={isCompact ? 'h-3 w-3' : 'h-3.5 w-3.5'} />
            {busy ? 'Đang lưu...' : getFutureLabel(nearestFutureDate)}
          </button>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => void onAssignToDate(todayStr)}
            className={`inline-flex items-center gap-1 rounded-l-lg border border-r-0 border-brand-300 bg-white font-bold text-brand-700 hover:bg-brand-50 active:scale-95 disabled:opacity-50 dark:border-brand-700 dark:bg-slate-900 dark:text-brand-300 dark:hover:bg-brand-950/50 transition ${
              isCompact ? 'px-2 py-0.5 text-[11px]' : 'px-3 py-2 text-xs'
            }`}
          >
            <Plus className={isCompact ? 'h-3 w-3' : 'h-3.5 w-3.5'} />
            {busy ? 'Đang thêm...' : primaryLabel}
          </button>
        )}

        <button
          type="button"
          disabled={busy}
          {...triggerProps}
          title="Lên lịch vào ngày cụ thể khác"
          aria-label="Chọn ngày khác để lên lịch bài học"
          className={`inline-flex items-center justify-center rounded-r-lg border font-bold transition disabled:opacity-50 ${
            isAddedToToday
              ? 'border-cyan-200 bg-cyan-50 text-cyan-700 hover:bg-cyan-100 dark:border-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-300 dark:hover:bg-cyan-900/60'
              : isScheduledFutureOnly
              ? 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900/60'
              : 'border-brand-300 bg-brand-50/70 text-brand-700 hover:bg-brand-100 dark:border-brand-700 dark:bg-brand-950/40 dark:text-brand-300 dark:hover:bg-brand-900/60'
          } ${isCompact ? 'px-1.5 py-0.5' : 'px-2.5 py-2'}`}
        >
          <CalendarPlus className={isCompact ? 'h-3 w-3' : 'h-3.5 w-3.5'} />
        </button>
      </div>

      {/* Nếu vừa có lịch hôm nay lẫn lịch tương lai (hoặc nhiều ngày tương lai khác nhau) mới hiện thêm badge phụ */}
      {(isAddedToToday ? nearestFutureDate : sortedFutureDates[1]) && (
        <span
          title={`Cũng đã lên lịch vào ${formatVietnameseDate(
            isAddedToToday ? nearestFutureDate : sortedFutureDates[1]
          )}`}
          className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
        >
          <CalendarDays className="h-2.5 w-2.5" />
          Hẹn{' '}
          {formatShortDayMonth(
            isAddedToToday ? nearestFutureDate : sortedFutureDates[1]
          )}
        </span>
      )}

      {/* Panel chọn ngày gắn Popover API + CSS Anchor Positioning */}
      <div
        ref={popoverRef}
        id={popoverId}
        {...popoverProps}
        className="anchored-date-popover"
      >
        <div className="w-64 rounded-2xl border border-slate-200 bg-white p-3.5 text-left shadow-xl dark:border-slate-700 dark:bg-slate-900 space-y-3">
          <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900 dark:text-white">
            <CalendarPlus className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
            <span>Lên lịch vào ngày cụ thể</span>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => void handlePickDate(todayStr)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left text-[11px] font-bold text-slate-700 hover:border-brand-400 hover:bg-brand-50 hover:text-brand-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-brand-600 dark:hover:bg-brand-950/50 transition"
            >
              <div>Hôm nay</div>
              <div className="text-[10px] font-medium text-slate-500">
                {formatShortDayMonth(todayStr)}
              </div>
            </button>
            <button
              type="button"
              onClick={() => void handlePickDate(tomorrowStr)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left text-[11px] font-bold text-slate-700 hover:border-brand-400 hover:bg-brand-50 hover:text-brand-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-brand-600 dark:hover:bg-brand-950/50 transition"
            >
              <div>Ngày mai</div>
              <div className="text-[10px] font-medium text-slate-500">
                {formatShortDayMonth(tomorrowStr)}
              </div>
            </button>
            <button
              type="button"
              onClick={() => void handlePickDate(dayAfterStr)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left text-[11px] font-bold text-slate-700 hover:border-brand-400 hover:bg-brand-50 hover:text-brand-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-brand-600 dark:hover:bg-brand-950/50 transition"
            >
              <div>Ngày kia</div>
              <div className="text-[10px] font-medium text-slate-500">
                {formatShortDayMonth(dayAfterStr)}
              </div>
            </button>
            <button
              type="button"
              onClick={() => void handlePickDate(nextSatStr)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left text-[11px] font-bold text-slate-700 hover:border-brand-400 hover:bg-brand-50 hover:text-brand-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-brand-600 dark:hover:bg-brand-950/50 transition"
            >
              <div>Thứ 7 tới</div>
              <div className="text-[10px] font-medium text-slate-500">
                {formatShortDayMonth(nextSatStr)}
              </div>
            </button>
          </div>

          <button
            type="button"
            onClick={() => void handlePickDate(nextSunStr)}
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left text-[11px] font-bold text-slate-700 hover:border-brand-400 hover:bg-brand-50 hover:text-brand-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-brand-600 dark:hover:bg-brand-950/50 transition flex items-center justify-between"
          >
            <span>Chủ Nhật tới</span>
            <span className="text-[10px] font-medium text-slate-500">
              {formatShortDayMonth(nextSunStr)}
            </span>
          </button>

          <div className="border-t border-slate-100 pt-2.5 dark:border-slate-800 space-y-2">
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300">
              Hoặc chọn ngày bất kỳ:
            </label>
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={customDate}
                onChange={(e) => setCustomDate(e.target.value)}
                className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
              <button
                type="button"
                disabled={!customDate}
                onClick={() => void handlePickDate(customDate)}
                className="shrink-0 rounded-xl bg-brand-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-brand-700 disabled:opacity-50"
              >
                Chọn
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
