import { useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader, IScannerControls } from '@zxing/browser';
import { Camera, Loader2, ScanLine, X } from 'lucide-react';
import { getDictionary } from '../i18n/translations';
import { Language } from '../types/database';

interface BarcodeScannerModalProps {
  open: boolean;
  lang: Language;
  onClose: () => void;
  onDetected: (code: string) => void;
}

export function BarcodeScannerModal({
  open,
  lang,
  onClose,
  onDetected,
}: BarcodeScannerModalProps) {
  const t = getDictionary(lang);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const detectedOnceRef = useRef(false);
  const [starting, setStarting] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      detectedOnceRef.current = false;
      setErrorMsg(null);
      setStarting(true);
      return;
    }

    let cancelled = false;
    detectedOnceRef.current = false;
    setErrorMsg(null);
    setStarting(true);

    const reader = new BrowserMultiFormatReader();

    async function startScanner() {
      const videoEl = videoRef.current;
      if (!videoEl) return;

      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          throw new Error('Camera API unavailable');
        }

        const controls = await reader.decodeFromConstraints(
          {
            audio: false,
            video: {
              facingMode: { ideal: 'environment' },
            },
          },
          videoEl,
          (result, _err, ctrl) => {
            if (cancelled) {
              ctrl?.stop();
              return;
            }
            if (result && !detectedOnceRef.current) {
              const text = result.getText().trim();
              if (text) {
                detectedOnceRef.current = true;
                ctrl?.stop();
                onDetected(text);
                onClose();
              }
            }
          },
        );

        if (cancelled) {
          controls.stop();
          return;
        }
        controlsRef.current = controls;
        setStarting(false);
      } catch {
        if (!cancelled) {
          setStarting(false);
          setErrorMsg(t.scanner.cameraError);
        }
      }
    }

    void startScanner();

    return () => {
      cancelled = true;
      try {
        controlsRef.current?.stop();
      } catch {
        // ignore cleanup errors
      }
      controlsRef.current = null;
      const v = videoRef.current;
      if (v && v.srcObject) {
        const stream = v.srcObject as MediaStream;
        stream.getTracks().forEach((track) => track.stop());
        v.srcObject = null;
      }
    };
  }, [open, onClose, onDetected, t.scanner.cameraError]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.scanner.title}
        className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-4 py-3">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
              <Camera className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {t.scanner.title}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {t.scanner.hint}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200"
            aria-label={t.common.close}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="relative bg-slate-950 aspect-[4/3] w-full overflow-hidden">
          <video
            ref={videoRef}
            className="h-full w-full object-cover"
            muted
            playsInline
            autoPlay
          />

          {!errorMsg && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="relative h-40 w-64 rounded-xl border-2 border-emerald-400/90 shadow-[0_0_0_9999px_rgba(2,6,23,0.45)]">
                <ScanLine className="absolute inset-x-0 top-1/2 -translate-y-1/2 mx-auto h-6 w-6 text-emerald-400 animate-pulse" />
              </div>
            </div>
          )}

          {starting && !errorMsg && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/80 text-white">
              <Loader2 className="h-6 w-6 animate-spin text-emerald-400" />
              <span className="text-xs font-medium">{t.scanner.starting}</span>
            </div>
          )}

          {errorMsg && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950/95 p-6 text-center text-white">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-rose-500/20 text-rose-400">
                <Camera className="h-6 w-6" />
              </div>
              <p className="text-sm font-medium text-slate-200">{errorMsg}</p>
            </div>
          )}
        </div>

        <div className="flex justify-end border-t border-slate-200 dark:border-slate-800 px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {t.common.close}
          </button>
        </div>
      </div>
    </div>
  );
}
