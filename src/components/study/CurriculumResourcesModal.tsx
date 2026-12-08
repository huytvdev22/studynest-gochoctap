import React, { useState } from 'react';
import {
  ExternalLink,
  FileText,
  Link2,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import type { CurriculumResource } from '@/types/domain';
import { ModalDialog } from '@/components/ui/ModalPortal';
import {
  normalizeAndValidateResourceUrl,
  validateCurriculumResources,
} from '@/lib/validation';

interface CurriculumResourcesModalProps {
  open: boolean;
  subject: string;
  initialResources: CurriculumResource[];
  onClose: () => void;
  onSave: (cleanedResources: CurriculumResource[]) => Promise<void>;
}

const PRESET_RESOURCE_TITLES = [
  'Sách giáo khoa (PDF)',
  'Sách bài tập (PDF)',
  'File nghe Audio',
  'Tài liệu tham khảo',
];

export function CurriculumResourcesModal({
  open,
  subject,
  initialResources,
  onClose,
  onSave,
}: CurriculumResourcesModalProps) {
  const [rows, setRows] = useState<Array<{ id: string; title: string; url: string }>>(
    initialResources.length > 0
      ? initialResources.map((r) => ({ ...r }))
      : [{ id: 'new_1', title: 'Sách giáo khoa (PDF)', url: '' }]
  );
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleAddRow = (defaultTitle = '') => {
    if (rows.length >= 15) return;
    setRows((prev) => [
      ...prev,
      {
        id: `new_${Date.now()}_${prev.length}`,
        title: defaultTitle,
        url: '',
      },
    ]);
  };

  const handleUpdateRow = (
    idx: number,
    field: 'title' | 'url',
    value: string
  ) => {
    setRows((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, [field]: value } : row))
    );
    setError(null);
  };

  const handleRemoveRow = (idx: number) => {
    setRows((prev) => prev.filter((_, i) => i !== idx));
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const check = validateCurriculumResources(rows);
    if (!check.valid) {
      setError(check.error || 'Danh sách tài liệu không hợp lệ.');
      return;
    }

    setSaving(true);
    try {
      await onSave(check.cleaned);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Không thể lưu link tài liệu giáo trình. Vui lòng thử lại!'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      closedBy={saving ? 'none' : 'closerequest'}
      ariaLabel={`Tài liệu giáo trình ${subject}`}
      className="max-w-xl"
    >
      <div className="w-full rounded-3xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-sky-100 text-sky-700 dark:bg-sky-950/70 dark:text-sky-300">
              <FileText className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white truncate">
                Tài liệu giáo trình: {subject}
              </h2>
              <p className="text-xs text-slate-500">
                Lưu link PDF online, Google Drive hoặc thư mục file nghe để mở nhanh khi học.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Đóng hộp thoại tài liệu"
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-4">
          {/* Nút thêm nhanh theo tên gợi ý */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-500 mr-1">
              Thêm nhanh:
            </span>
            {PRESET_RESOURCE_TITLES.map((preset) => (
              <button
                key={preset}
                type="button"
                disabled={rows.length >= 15}
                onClick={() => handleAddRow(preset)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-bold text-slate-700 hover:border-sky-400 hover:bg-sky-50 hover:text-sky-800 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <Plus className="h-3 w-3" />
                {preset}
              </button>
            ))}
          </div>

          {/* Danh sách từng link tài liệu */}
          <div className="max-h-72 overflow-y-auto space-y-2.5 pr-1">
            {rows.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-slate-800">
                Chưa có link tài liệu nào. Bấm nút gợi ý phía trên hoặc “Thêm link mới” để đính kèm PDF/Drive.
              </div>
            ) : (
              rows.map((row, idx) => {
                const urlCheck = row.url.trim()
                  ? normalizeAndValidateResourceUrl(row.url)
                  : null;
                return (
                  <div
                    key={row.id}
                    className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/40 space-y-2"
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={row.title}
                        onChange={(e) =>
                          handleUpdateRow(idx, 'title', e.target.value)
                        }
                        placeholder="Tên tài liệu (VD: Sách học sinh PDF)"
                        className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                      />
                      {urlCheck?.valid && (
                        <a
                          href={urlCheck.normalizedUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Mở thử đường dẫn trong tab mới"
                          className="inline-flex items-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-[11px] font-bold text-sky-700 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          Mở thử
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => handleRemoveRow(idx)}
                        aria-label={`Xóa tài liệu dòng ${idx + 1}`}
                        className="rounded-xl p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="relative">
                      <Link2 className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                      <input
                        type="url"
                        value={row.url}
                        onChange={(e) =>
                          handleUpdateRow(idx, 'url', e.target.value)
                        }
                        placeholder="https://drive.google.com/... hoặc link PDF online"
                        className="w-full rounded-xl border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <button
            type="button"
            disabled={rows.length >= 15}
            onClick={() => handleAddRow('')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-dashed border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-700 hover:border-brand-400 hover:text-brand-700 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300"
          >
            <Plus className="h-3.5 w-3.5" />
            Thêm link tài liệu ({rows.length}/15)
          </button>

          {error && (
            <div className="rounded-xl bg-rose-50 p-3 text-xs font-bold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-5 py-2 text-xs font-bold text-white shadow-xs hover:bg-brand-700 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Đang lưu...' : 'Lưu tài liệu'}
            </button>
          </div>
        </form>
      </div>
    </ModalDialog>
  );
}
