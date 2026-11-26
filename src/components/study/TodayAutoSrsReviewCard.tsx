import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  Clock,
  Layers,
  Play,
  RotateCw,
  Star,
} from 'lucide-react';
import type { LearningRecord } from '@/types/domain';
import {
  DEFAULT_AUTO_SRS_BATCH_SIZE,
  type CalendarSrsCardItem,
  type TodayAutoSrsReviewSummary,
} from '@/lib/studyCalendar';

interface TodayAutoSrsReviewCardProps {
  classId: string;
  summary: TodayAutoSrsReviewSummary;
  dailyReviewRecord?: LearningRecord;
  onStartReview: (cards: CalendarSrsCardItem[], title: string) => void;
}

/**
 * Thẻ tự động hiển thị các từ mới SRS đến hạn cần ôn lại ngay đầu mục "Hôm nay học gì".
 * - Khi có từ đến hạn: hỗ trợ lọc theo từng giáo trình và chia đợt vừa sức (15 thẻ/lượt).
 * - Khi đã ôn hết các từ đến hạn hôm nay: chuyển sang thẻ trạng thái hoàn thành đầy khích lệ.
 */
export function TodayAutoSrsReviewCard({
  classId,
  summary,
  dailyReviewRecord,
  onStartReview,
}: TodayAutoSrsReviewCardProps) {
  const [selectedSubject, setSelectedSubject] = useState<string>('ALL');

  const hasDueCards = summary.dueCards.length > 0;
  const hasReviewedToday = summary.reviewedTodayCount > 0;

  // Không có thẻ nào đến hạn và cũng chưa ôn thẻ nào hôm nay -> không hiển thị để giữ Dashboard sạch
  if (!hasDueCards && !hasReviewedToday && !dailyReviewRecord) {
    return null;
  }

  const isConfirmed = dailyReviewRecord?.instructorStatus === 'confirmed';
  const isSubmitted = dailyReviewRecord?.studentStatus === 'submitted';

  // Trạng thái đã ôn hết toàn bộ thẻ đến hạn hôm nay
  if (!hasDueCards) {
    return (
      <div className="rounded-2xl border border-emerald-200 bg-gradient-to-r from-emerald-50/90 via-teal-50/50 to-white p-3 dark:border-emerald-900/70 dark:from-emerald-950/40 dark:via-slate-900 dark:to-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-2xs">
              <CheckCircle2 className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs sm:text-sm font-extrabold text-emerald-950 dark:text-emerald-200">
                  Đã ôn hết thẻ từ mới đến hạn hôm nay
                </span>
                {isConfirmed ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-black text-white">
                    <Star className="h-2.5 w-2.5 fill-amber-300 text-amber-300" />
                    +{dailyReviewRecord?.starsAwarded} sao
                  </span>
                ) : isSubmitted ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-white">
                    <Clock className="h-2.5 w-2.5" />
                    Đã gửi báo cáo • Chờ duyệt
                  </span>
                ) : null}
              </div>
              <p className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80">
                Em đã luyện tập {summary.reviewedTodayCount} thẻ hôm nay theo đường cong quên lãng.
              </p>
            </div>
          </div>

          <Link
            to={`/app/classes/${classId}/sessions?view=calendar`}
            className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-50 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-300"
          >
            <CalendarDays className="h-3 w-3" />
            Xem lịch ôn tới
          </Link>
        </div>
      </div>
    );
  }

  // Lọc theo giáo trình đang chọn (nếu giáo trình đó vẫn còn thẻ)
  const activeSubjectGroup =
    selectedSubject !== 'ALL'
      ? summary.bySubject.find((g) => g.subject === selectedSubject)
      : undefined;
  const effectiveSubject = activeSubjectGroup ? activeSubjectGroup.subject : 'ALL';
  const activeCards = activeSubjectGroup
    ? activeSubjectGroup.cards
    : summary.dueCards;

  const totalCount = activeCards.length;
  const needsBatching = totalCount > DEFAULT_AUTO_SRS_BATCH_SIZE;
  const batchCards = needsBatching
    ? activeCards.slice(0, DEFAULT_AUTO_SRS_BATCH_SIZE)
    : activeCards;

  const reviewTitlePrefix =
    effectiveSubject === 'ALL'
      ? 'Ôn thẻ đến hạn hôm nay'
      : `Ôn thẻ đến hạn • ${effectiveSubject}`;

  return (
    <div className="rounded-2xl border border-rose-200/90 bg-gradient-to-br from-rose-50/80 via-amber-50/40 to-white p-3 sm:p-3.5 shadow-2xs dark:border-rose-900/70 dark:from-rose-950/35 dark:via-slate-900 dark:to-slate-900 space-y-2.5">
      {/* Dòng 1: Tiêu đề + Badges */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-rose-600 text-white shadow-2xs">
            <RotateCw className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-md bg-rose-100 px-1.5 py-0.5 text-[10px] font-extrabold text-rose-800 dark:bg-rose-950/80 dark:text-rose-200">
                <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
                Tự động đến hạn SRS
              </span>
              {summary.urgentCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900 dark:bg-amber-950/70 dark:text-amber-200">
                  <AlertCircle className="h-2.5 w-2.5" />
                  {summary.urgentCount} thẻ ưu tiên
                </span>
              )}
              {isSubmitted && !isConfirmed && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-white">
                  <Clock className="h-2.5 w-2.5" />
                  Đã ôn 1 phần • Chờ duyệt
                </span>
              )}
              {isConfirmed && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-black text-white">
                  <Star className="h-2.5 w-2.5 fill-amber-300 text-amber-300" />
                  Đã thưởng +{dailyReviewRecord?.starsAwarded} sao
                </span>
              )}
            </div>

            <h3 className="mt-1 text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
              Ôn lại {summary.dueCards.length} từ mới đến hạn hôm nay
            </h3>
            <p className="text-[11px] text-slate-600 dark:text-slate-300">
              Hệ thống tự động chọn từ sắp quên để em ôn nhanh 3–5 phút
              {summary.excludedDuplicateCount > 0
                ? ` (đã ẩn ${summary.excludedDuplicateCount} từ trùng trong bài mới hôm nay)`
                : ''}
              .
            </p>
          </div>
        </div>

        <Link
          to={`/app/classes/${classId}/sessions?view=calendar`}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-bold text-slate-600 hover:border-rose-300 hover:text-rose-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
        >
          <CalendarDays className="h-3 w-3" />
          Lịch ôn
        </Link>
      </div>

      {/* Dòng 2: Chip lọc theo giáo trình (khi có >= 2 giáo trình có thẻ đến hạn) */}
      {summary.bySubject.length >= 2 && (
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => setSelectedSubject('ALL')}
            className={`rounded-lg px-2 py-1 text-[11px] font-bold transition ${
              effectiveSubject === 'ALL'
                ? 'bg-rose-600 text-white shadow-2xs'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            Tất cả ({summary.dueCards.length})
          </button>
          {summary.bySubject.map((group) => (
            <button
              key={group.subject}
              type="button"
              onClick={() => setSelectedSubject(group.subject)}
              className={`rounded-lg px-2 py-1 text-[11px] font-bold transition ${
                effectiveSubject === group.subject
                  ? 'bg-rose-600 text-white shadow-2xs'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {group.subject} ({group.cards.length})
            </button>
          ))}
        </div>
      )}

      {/* Dòng 3: Nút bắt đầu ôn (chia đợt 15 thẻ nếu quá nhiều) */}
      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        <button
          type="button"
          onClick={() =>
            onStartReview(
              batchCards,
              needsBatching
                ? `${reviewTitlePrefix} (${batchCards.length}/${totalCount} thẻ)`
                : `${reviewTitlePrefix} (${totalCount} thẻ)`
            )
          }
          className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-extrabold text-white shadow-xs hover:bg-rose-700 active:scale-95 transition"
        >
          <Play className="h-3.5 w-3.5 fill-current" />
          {needsBatching
            ? `Ôn đợt vừa sức (${batchCards.length}/${totalCount} thẻ)`
            : `Ôn ngay ${totalCount} thẻ đến hạn`}
        </button>

        {needsBatching && (
          <button
            type="button"
            onClick={() =>
              onStartReview(
                activeCards,
                `${reviewTitlePrefix} (Toàn bộ ${totalCount} thẻ)`
              )
            }
            className="inline-flex items-center gap-1 rounded-xl border border-rose-300 bg-white px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-300"
          >
            <Layers className="h-3.5 w-3.5" />
            Ôn tất cả ({totalCount})
          </button>
        )}

        {summary.reviewedTodayCount > 0 && (
          <span className="ml-auto text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
            Đã ôn hôm nay: {summary.reviewedTodayCount} thẻ
          </span>
        )}
      </div>
    </div>
  );
}
