import { useState } from 'react';
import {
  Check,
  Image as ImageIcon,
  ImageOff,
  Link2,
  Loader2,
  Search,
  X,
} from 'lucide-react';
import {
  normalizeFlashcardImageUrl,
  type FlashcardImageCandidate,
} from '@/lib/flashcardImageSuggestions';

interface FlashcardImagePickerProps {
  term: string;
  eligible: boolean;
  isEnglishDeck: boolean;
  selectedImageUrl?: string;
  suggestions?: FlashcardImageCandidate[];
  loading?: boolean;
  hasFetched?: boolean;
  onSelectImage: (url: string) => void;
  onRequestSuggestions: (customQuery?: string) => Promise<void> | void;
}

export function FlashcardImagePicker({
  term,
  eligible,
  isEnglishDeck,
  selectedImageUrl,
  suggestions = [],
  loading = false,
  hasFetched = false,
  onSelectImage,
  onRequestSuggestions,
}: FlashcardImagePickerProps) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [customInput, setCustomInput] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);
  const [brokenPreviewUrls, setBrokenPreviewUrls] = useState<Record<string, boolean>>({});

  const normalizedSelected = normalizeFlashcardImageUrl(selectedImageUrl);
  const trimmedTerm = term.trim();

  if (!eligible) {
    if (normalizedSelected) {
      return (
        <div className="mt-2 pt-2 border-t border-slate-200/80 dark:border-slate-700/70 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            {!brokenPreviewUrls[normalizedSelected] && (
              <div className="h-9 w-9 shrink-0 rounded-lg border border-slate-200 bg-white p-0.5 overflow-hidden">
                <img
                  src={normalizedSelected}
                  alt={trimmedTerm || 'Ảnh minh họa'}
                  referrerPolicy="no-referrer"
                  onError={() =>
                    setBrokenPreviewUrls((prev) => ({
                      ...prev,
                      [normalizedSelected]: true,
                    }))
                  }
                  className="h-full w-full object-contain"
                />
              </div>
            )}
            <span className="text-slate-600 dark:text-slate-300 font-semibold">
              Thẻ này đang gắn sẵn 1 ảnh minh họa mặt sau.
            </span>
          </div>
          <button
            type="button"
            onClick={() => onSelectImage('')}
            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-bold text-rose-700 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
          >
            <X className="h-3.5 w-3.5" />
            Bỏ ảnh
          </button>
        </div>
      );
    }

    if (isEnglishDeck && trimmedTerm.length > 0) {
      return (
        <div className="mt-2 pt-2 border-t border-slate-200/70 dark:border-slate-800 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
          <ImageOff className="h-3.5 w-3.5 shrink-0" />
          <span>
            Bỏ qua gợi ý ảnh (chỉ áp dụng cho thẻ tiếng Anh 1 từ đơn).
          </span>
        </div>
      );
    }

    return null;
  }

  const trimmedCustom = customInput.trim();
  const isCustomUrl =
    /^https?:\/\//i.test(trimmedCustom);

  const handleApplyCustom = async () => {
    setInputError(null);
    if (!trimmedCustom) {
      setInputError('Nhập từ tiếng Anh khác hoặc dán link ảnh https://...');
      return;
    }

    if (isCustomUrl) {
      const validUrl = normalizeFlashcardImageUrl(trimmedCustom);
      if (!validUrl) {
        setInputError('Link ảnh không hợp lệ (chỉ hỗ trợ http/https).');
        return;
      }
      onSelectImage(validUrl);
      setCustomInput('');
      setSearchOpen(false);
      return;
    }

    if (!/^[A-Za-z][A-Za-z\s-]{1,35}$/.test(trimmedCustom)) {
      setInputError('Chỉ nhập 1-2 từ tiếng Anh (chữ cái Latin) hoặc dán URL ảnh.');
      return;
    }

    await onRequestSuggestions(trimmedCustom.toLowerCase());
    setSearchOpen(false);
  };

  const selectedInSuggestions =
    Boolean(normalizedSelected) &&
    suggestions.some((s) => s.url === normalizedSelected);
  const showTray =
    loading || hasFetched || suggestions.length > 0 || Boolean(normalizedSelected);

  return (
    <div className="mt-2 pt-2 border-t border-slate-200/80 dark:border-slate-700/70 space-y-2">
      {/* Hàng tiêu đề & thao tác nhanh */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-slate-600 dark:text-slate-400">
            Ảnh mặt sau:
          </span>
          {normalizedSelected ? (
            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2 py-0.5 font-bold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
              <Check className="h-3 w-3" />
              Đã chọn ảnh
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
              Chưa chọn ảnh
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!hasFetched && !loading && (
            <button
              type="button"
              onClick={() => void onRequestSuggestions()}
              className="inline-flex items-center gap-1 rounded-lg border border-brand-300 bg-brand-50 px-2.5 py-1 text-xs font-bold text-brand-800 hover:bg-brand-100 dark:border-brand-800 dark:bg-brand-950/50 dark:text-brand-300"
            >
              <ImageIcon className="h-3.5 w-3.5" />
              Gợi ý ảnh
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setSearchOpen((v) => !v);
              setInputError(null);
            }}
            className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline dark:text-brand-400"
          >
            {isCustomUrl ? (
              <Link2 className="h-3.5 w-3.5" />
            ) : (
              <Search className="h-3.5 w-3.5" />
            )}
            {searchOpen ? 'Đóng tìm thêm' : 'Tìm từ khác / Dán link'}
          </button>
          {normalizedSelected && (
            <button
              type="button"
              onClick={() => onSelectImage('')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:underline dark:text-rose-400"
            >
              <X className="h-3.5 w-3.5" />
              Bỏ ảnh
            </button>
          )}
        </div>
      </div>

      {/* Ô nhập từ đồng nghĩa hoặc dán URL ảnh */}
      {searchOpen && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 space-y-1.5 dark:border-slate-700 dark:bg-slate-800/70">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={customInput}
              onChange={(e) => {
                setCustomInput(e.target.value);
                if (inputError) setInputError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleApplyCustom();
                }
              }}
              placeholder="VD: rubber, pencil eraser hoặc dán URL https://..."
              className="flex-1 min-w-[180px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900"
            />
            <button
              type="button"
              onClick={() => void handleApplyCustom()}
              className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-brand-700"
            >
              {isCustomUrl ? 'Dùng link này' : 'Tìm gợi ý'}
            </button>
          </div>
          {inputError && (
            <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">
              {inputError}
            </p>
          )}
        </div>
      )}

      {/* Trạng thái đang tải */}
      {loading && (
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-brand-600 dark:text-brand-400" />
          <span>Đang tìm gợi ý ảnh cho &ldquo;{trimmedTerm}&rdquo;...</span>
        </div>
      )}

      {/* Khay ảnh ứng viên */}
      {!loading && showTray && (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-6">
            {normalizedSelected && !selectedInSuggestions && (
              <button
                type="button"
                onClick={() => onSelectImage('')}
                title="Bấm để bỏ ảnh đang chọn"
                className="relative flex flex-col items-center rounded-xl border-2 border-brand-500 bg-brand-50/60 p-2 text-center ring-2 ring-brand-500/20 transition dark:bg-brand-950/30"
              >
                <span className="absolute top-1.5 right-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-brand-600 text-white">
                  <Check className="h-3 w-3" />
                </span>
                <div className="h-14 w-14 rounded-lg border border-slate-200 bg-white p-1 overflow-hidden flex items-center justify-center">
                  {!brokenPreviewUrls[normalizedSelected] ? (
                    <img
                      src={normalizedSelected}
                      alt={trimmedTerm}
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      onError={() =>
                        setBrokenPreviewUrls((prev) => ({
                          ...prev,
                          [normalizedSelected]: true,
                        }))
                      }
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <ImageOff className="h-5 w-5 text-slate-400" />
                  )}
                </div>
                <span className="mt-1 text-xs font-bold text-slate-800 dark:text-slate-100">
                  Ảnh đang chọn
                </span>
                <span className="w-full truncate text-xs text-slate-500 dark:text-slate-400">
                  Đã lưu
                </span>
              </button>
            )}

            {suggestions.map((opt) => {
              const isSelected = normalizedSelected === opt.url;
              const isBroken = Boolean(brokenPreviewUrls[opt.url]);
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onSelectImage(isSelected ? '' : opt.url)}
                  title={`${opt.sourceLabel}: ${opt.caption}`}
                  className={`relative flex flex-col items-center rounded-xl border-2 p-2 text-center transition ${
                    isSelected
                      ? 'border-brand-500 bg-brand-50/60 ring-2 ring-brand-500/20 dark:bg-brand-950/30'
                      : 'border-slate-200 bg-white hover:border-brand-300 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-brand-700'
                  }`}
                >
                  {isSelected && (
                    <span className="absolute top-1.5 right-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-brand-600 text-white">
                      <Check className="h-3 w-3" />
                    </span>
                  )}
                  <div className="h-14 w-14 rounded-lg border border-slate-200 bg-white p-1 overflow-hidden flex items-center justify-center">
                    {!isBroken ? (
                      <img
                        src={opt.url}
                        alt={opt.caption}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        onError={() =>
                          setBrokenPreviewUrls((prev) => ({
                            ...prev,
                            [opt.url]: true,
                          }))
                        }
                        className="h-full w-full object-contain"
                      />
                    ) : (
                      <ImageOff className="h-5 w-5 text-slate-400" />
                    )}
                  </div>
                  <span className="mt-1 text-xs font-bold leading-tight text-slate-800 dark:text-slate-100">
                    {opt.sourceLabel}
                  </span>
                  <span className="w-full truncate text-xs leading-tight text-slate-500 dark:text-slate-400">
                    {opt.caption}
                  </span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => onSelectImage('')}
              className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-2 text-center transition min-h-[96px] ${
                !normalizedSelected
                  ? 'border-brand-500 bg-brand-50/50 dark:bg-brand-950/20'
                  : 'border-slate-300 bg-white hover:border-slate-400 dark:border-slate-700 dark:bg-slate-900'
              }`}
            >
              <ImageOff className="h-4 w-4 text-slate-400 mb-1" />
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                Không dùng ảnh
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Chỉ hiện chữ
              </span>
            </button>
          </div>

          {hasFetched && suggestions.length === 0 && (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Chưa tìm thấy gợi ý tự động cho &ldquo;{trimmedTerm}&rdquo; — bạn có thể bấm &ldquo;Tìm từ khác / Dán link&rdquo;.
            </p>
          )}
        </>
      )}
    </div>
  );
}
