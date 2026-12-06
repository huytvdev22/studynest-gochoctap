// Tổng hợp hiệu ứng âm thanh tương tác nhẹ nhàng bằng Web Audio API (không cần file MP3 ngoài)

const SFX_STORAGE_KEY = 'studynest_sfx_enabled';

interface WindowWithWebkitAudio extends Window {
  webkitAudioContext?: typeof AudioContext;
}

let sharedAudioCtx: AudioContext | null = null;

export function getSfxEnabled(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return true;
    return window.localStorage.getItem(SFX_STORAGE_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function setSfxEnabled(enabled: boolean): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(SFX_STORAGE_KEY, enabled ? 'true' : 'false');
    }
  } catch {
    // Bỏ qua lỗi quyền truy cập localStorage
  }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const AudioCtxCtor =
      window.AudioContext ||
      (window as WindowWithWebkitAudio).webkitAudioContext;
    if (!AudioCtxCtor) return null;

    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioCtxCtor();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

function playTone(params: {
  freqStart: number;
  freqEnd?: number;
  duration: number;
  delay?: number;
  type?: OscillatorType;
  gainValue?: number;
}) {
  if (!getSfxEnabled()) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const {
      freqStart,
      freqEnd = freqStart,
      duration,
      delay = 0,
      type = 'sine',
      gainValue = 0.08,
    } = params;

    const startTime = ctx.currentTime + delay;
    const endTime = startTime + duration;
    const clampedGain = Math.min(Math.max(gainValue, 0.01), 0.14);

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, startTime);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(freqEnd, 40),
        endTime
      );
    }

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(clampedGain, startTime + Math.min(0.015, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, endTime);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(startTime);
    osc.stop(endTime + 0.02);
  } catch {
    // Không làm gián đoạn tương tác người dùng nếu Web Audio gặp lỗi
  }
}

/** Tiếng "pop" nhẹ khi chọn 1 thẻ (ví dụ chọn thẻ cột trái ở Nối từ 2 cột). */
export function playCardSelectSound(): void {
  playTone({
    freqStart: 460,
    freqEnd: 580,
    duration: 0.075,
    type: 'sine',
    gainValue: 0.07,
  });
}

/** Tiếng lật thẻ êm khi lật mặt trước <-> mặt sau Flashcard. */
export function playCardFlipSound(): void {
  playTone({
    freqStart: 280,
    freqEnd: 540,
    duration: 0.095,
    type: 'triangle',
    gainValue: 0.08,
  });
}

/** Tiếng "tick" nhẹ khi chuyển Thẻ trước / Thẻ tiếp hoặc Câu tiếp theo. */
export function playCardNavigateSound(): void {
  playTone({
    freqStart: 540,
    freqEnd: 440,
    duration: 0.065,
    type: 'sine',
    gainValue: 0.06,
  });
}

/** 2 nốt ấm áp đi lên (C5 -> E5) khi chọn "Đã hiểu" hoặc ghép đúng 1 cặp. */
export function playCardGoodSound(): void {
  playTone({
    freqStart: 523.25,
    duration: 0.1,
    delay: 0,
    type: 'sine',
    gainValue: 0.09,
  });
  playTone({
    freqStart: 659.25,
    duration: 0.14,
    delay: 0.085,
    type: 'sine',
    gainValue: 0.1,
  });
}

/** 2 nốt trầm dịu nhẹ khi chọn "Chưa thuộc" hoặc nối nhầm / chọn sai (không gắt). */
export function playCardEncouragingSound(): void {
  playTone({
    freqStart: 329.63,
    duration: 0.11,
    delay: 0,
    type: 'triangle',
    gainValue: 0.075,
  });
  playTone({
    freqStart: 293.66,
    duration: 0.16,
    delay: 0.095,
    type: 'triangle',
    gainValue: 0.07,
  });
}

/** 3 nốt trong trẻo vui tai (C5 -> E5 -> G5) khi đúng trắc nghiệm hoặc xong 1 bảng nối từ. */
export function playQuizCorrectSound(): void {
  playTone({
    freqStart: 523.25,
    duration: 0.09,
    delay: 0,
    type: 'sine',
    gainValue: 0.09,
  });
  playTone({
    freqStart: 659.25,
    duration: 0.09,
    delay: 0.075,
    type: 'sine',
    gainValue: 0.095,
  });
  playTone({
    freqStart: 783.99,
    duration: 0.18,
    delay: 0.15,
    type: 'sine',
    gainValue: 0.11,
  });
}

/** Đoạn nhạc chúc mừng 4 nốt (C5 -> E5 -> G5 -> C6) khi hoàn thành phiên học. */
export function playSessionCompleteSound(): void {
  playTone({
    freqStart: 523.25,
    duration: 0.1,
    delay: 0,
    type: 'triangle',
    gainValue: 0.09,
  });
  playTone({
    freqStart: 659.25,
    duration: 0.1,
    delay: 0.09,
    type: 'triangle',
    gainValue: 0.095,
  });
  playTone({
    freqStart: 783.99,
    duration: 0.11,
    delay: 0.18,
    type: 'triangle',
    gainValue: 0.1,
  });
  playTone({
    freqStart: 1046.5,
    duration: 0.28,
    delay: 0.27,
    type: 'sine',
    gainValue: 0.12,
  });
}

/** Tiếng "tick" gỗ cực nhẹ ở những giây cuối để kéo lại sự tập trung. */
export function playTimerTickSound(urgent = false): void {
  playTone({
    freqStart: urgent ? 880 : 660,
    freqEnd: urgent ? 740 : 580,
    duration: 0.04,
    type: 'sine',
    gainValue: urgent ? 0.05 : 0.03,
  });
}

/** Âm báo nhẹ nhàng khi hết thời gian 1 câu/bảng (trầm ấm, không gây giật mình). */
export function playTimerExpiredSound(): void {
  playTone({
    freqStart: 392,
    freqEnd: 293.66,
    duration: 0.18,
    delay: 0,
    type: 'triangle',
    gainValue: 0.08,
  });
  playTone({
    freqStart: 293.66,
    freqEnd: 220,
    duration: 0.22,
    delay: 0.15,
    type: 'triangle',
    gainValue: 0.07,
  });
}
