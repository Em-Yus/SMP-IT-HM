import React, { useEffect, useId, useRef, useState } from 'react';
import { ZoomIn, ZoomOut, RotateCcw, X, Maximize2 } from 'lucide-react';

/**
 * Komponen Gambar CBT Lebar Penuh (100% sampai border kanan card) dengan Lightbox Zoom layar penuh.
 * - Menggunakan elemen native `<dialog>` dengan `showModal()` dan `closedby="any"` (+ fallback pointer-outside untuk Safari).
 * - Menggunakan unit dinamis `dvh`/`dvw` dan menjaga rasio asli gambar (`w-full h-auto`).
 */
export default function CbtZoomableImage({
  src,
  alt = 'Gambar Soal',
  caption = '',
  className = '',
  containerClassName = '',
  maxHeightClass = 'max-h-[75dvh]',
  compact = false,
}) {
  const dialogRef = useRef(null);
  const titleId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [zoomScale, setZoomScale] = useState(1);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      if (!dialog.open) {
        try {
          dialog.showModal();
        } catch (_e) {}
      }
    } else if (dialog.open) {
      try {
        dialog.close();
      } catch (_e) {}
    }
  }, [isOpen]);

  // Fallback light-dismiss klik luar area konten dialog untuk browser tanpa dukungan `closedby` (mis. Safari)
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      setZoomScale(1);
      setIsOpen(false);
    };

    dialog.addEventListener('close', handleClose);

    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const isOutside = (e) => {
        const rect = dialog.getBoundingClientRect();
        return (
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom
        );
      };
      let pressedOutside = false;
      const handlePointerDown = (e) => {
        pressedOutside = isOutside(e);
      };
      const handlePointerUp = (e) => {
        if (pressedOutside && isOutside(e)) {
          dialog.close();
        }
        pressedOutside = false;
      };

      dialog.addEventListener('pointerdown', handlePointerDown);
      dialog.addEventListener('pointerup', handlePointerUp);

      return () => {
        dialog.removeEventListener('close', handleClose);
        dialog.removeEventListener('pointerdown', handlePointerDown);
        dialog.removeEventListener('pointerup', handlePointerUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
    };
  }, []);

  if (!src) return null;

  const openLightbox = (e) => {
    e.stopPropagation();
    setZoomScale(1);
    setIsOpen(true);
  };

  const closeLightbox = () => {
    const dialog = dialogRef.current;
    if (dialog?.open) {
      dialog.close();
    } else {
      setZoomScale(1);
      setIsOpen(false);
    }
  };

  return (
    <>
      <div
        className={`group relative w-full rounded-xl border border-slate-200 bg-white overflow-hidden shadow-2xs ${containerClassName}`}
      >
        <button
          type="button"
          onClick={openLightbox}
          aria-label={`Perbesar ${caption || alt}`}
          title="Klik untuk memperbesar gambar"
          className="block w-full text-left cursor-zoom-in focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E257F]"
        >
          <img
            src={src}
            alt={alt}
            loading="lazy"
            className={`block w-full h-auto ${maxHeightClass} object-contain bg-white ${className}`}
          />
          <span
            className={`pointer-events-none absolute top-2 right-2 inline-flex items-center gap-1 rounded-lg bg-slate-900/75 text-white font-bold shadow-sm backdrop-blur-xs transition opacity-85 group-hover:opacity-100 ${
              compact ? 'px-2 py-1 text-[10px]' : 'px-2.5 py-1 text-[11px]'
            }`}
          >
            <Maximize2 size={compact ? 11 : 12} aria-hidden="true" />
            <span>Perbesar</span>
          </span>
        </button>
      </div>

      <dialog
        ref={dialogRef}
        closedby="any"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
        className="cbt-image-lightbox m-auto w-[min(96dvw,1120px)] max-h-[94dvh] rounded-2xl border border-white/15 bg-slate-950/95 p-0 text-white shadow-2xl overflow-hidden"
      >
        <div className="flex flex-col max-h-[94dvh]">
          {/* Header Lightbox */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-slate-900 border-b border-white/10 shrink-0">
            <h1 id={titleId} className="text-xs sm:text-sm font-bold text-white truncate max-w-[55%]">
              {caption || alt}
            </h1>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setZoomScale((z) => Math.max(1, Number((z - 0.5).toFixed(2))))}
                disabled={zoomScale <= 1}
                aria-label="Perkecil gambar"
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-40 text-white transition cursor-pointer"
              >
                <ZoomOut size={16} />
              </button>
              <span className="min-w-[48px] text-center text-xs font-extrabold text-indigo-200 tabular-nums">
                {Math.round(zoomScale * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoomScale((z) => Math.min(3, Number((z + 0.5).toFixed(2))))}
                disabled={zoomScale >= 3}
                aria-label="Perbesar gambar"
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-40 text-white transition cursor-pointer"
              >
                <ZoomIn size={16} />
              </button>
              {zoomScale !== 1 && (
                <button
                  type="button"
                  onClick={() => setZoomScale(1)}
                  aria-label="Reset ukuran gambar"
                  className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
                >
                  <RotateCcw size={15} />
                </button>
              )}
              <button
                type="button"
                autoFocus
                onClick={closeLightbox}
                aria-label="Tutup pratinjau gambar"
                className="ml-1 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition cursor-pointer"
              >
                <X size={15} />
                <span>Tutup</span>
              </button>
            </div>
          </div>

          {/* Area Gambar Zoomable */}
          <div className="flex-1 overflow-auto p-3 sm:p-5 bg-slate-950 flex items-center justify-center min-h-[40dvh]">
            <img
              src={src}
              alt={alt}
              onClick={() => setZoomScale((z) => (z >= 2 ? 1 : Number((z + 0.5).toFixed(2))))}
              style={{
                width: `${zoomScale * 100}%`,
                maxWidth: zoomScale === 1 ? '100%' : 'none',
              }}
              className={`h-auto rounded-xl bg-white object-contain shadow-xl transition-all duration-150 ${
                zoomScale >= 2 ? 'cursor-zoom-out' : 'cursor-zoom-in'
              } ${zoomScale === 1 ? 'max-h-[78dvh]' : ''}`}
            />
          </div>
        </div>
      </dialog>
    </>
  );
}
