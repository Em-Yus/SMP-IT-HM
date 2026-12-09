import React, { useState, useRef, useEffect, useId } from 'react';
import { Crop, ZoomIn, ZoomOut, RotateCw, Check, X, Move } from 'lucide-react';

export default function CbtImageCropModal({
  isOpen,
  imageFile,
  onCropComplete,
  onCancel,
  title = 'Sesuaikan & Crop Gambar Soal',
}) {
  const [imageSrc, setImageSrc] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [aspectRatio, setAspectRatio] = useState('4:3'); // 'free', '1:1', '4:3', '16:9'
  const [isApplying, setIsApplying] = useState(false);

  const dialogRef = useRef(null);
  const imageRef = useRef(null);
  const isOpenRef = useRef(isOpen);
  const onCancelRef = useRef(onCancel);
  const titleId = useId();

  isOpenRef.current = isOpen;
  onCancelRef.current = onCancel;

  useEffect(() => {
    let cancelled = false;
    if (isOpen && imageFile) {
      setIsApplying(false);
      const reader = new FileReader();
      reader.onload = (e) => {
        if (cancelled) return;
        const dataUrl = e.target?.result;
        if (!dataUrl) return;
        const img = new Image();
        img.onload = () => {
          if (cancelled) return;
          imageRef.current = img;
          setZoom(1);
          setRotation(0);
          setPan({ x: 0, y: 0 });
          setImageSrc(dataUrl);
        };
        img.src = dataUrl;
      };
      reader.readAsDataURL(imageFile);
    } else {
      setImageSrc(null);
      imageRef.current = null;
      setIsApplying(false);
    }
    return () => {
      cancelled = true;
    };
  }, [isOpen, imageFile]);

  // Buka/tutup native <dialog> di Top Layer agar selalu berada di atas modal Edit Butir Soal & sticky header
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen && imageSrc) {
      if (!dialog.open) {
        try {
          dialog.showModal();
        } catch (_e) {}
      }
    } else if (dialog.open) {
      try {
        dialog.close('programmatic');
      } catch (_e) {}
    }
  }, [isOpen, imageSrc]);

  // Sinkronkan event native `close` (termasuk tombol Esc / gestur kembali mobile) dan reset returnValue
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      const rv = dialog.returnValue;
      dialog.returnValue = '';
      if (rv !== 'programmatic' && isOpenRef.current) {
        onCancelRef.current?.();
      }
    };

    dialog.addEventListener('close', handleClose);
    return () => {
      dialog.removeEventListener('close', handleClose);
    };
  }, []);

  const handleRequestCancel = () => {
    const dialog = dialogRef.current;
    if (dialog?.open) {
      dialog.close('cancel');
    } else {
      onCancel?.();
    }
  };

  const handlePointerDown = (e) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setIsDragging(true);
    setDragStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
  };

  const handlePointerMove = (e) => {
    if (!isDragging) return;
    setPan({
      x: e.clientX - dragStart.x,
      y: e.clientY - dragStart.y,
    });
  };

  const handlePointerUp = (e) => {
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsDragging(false);
  };

  const handleApplyCrop = () => {
    if (!imageRef.current || isApplying) return;
    setIsApplying(true);

    const img = imageRef.current;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');

    // Tentukan ukuran output berdasarkan aspect ratio
    let outWidth = 800;
    let outHeight = 600;

    if (aspectRatio === '1:1') {
      outWidth = 600;
      outHeight = 600;
    } else if (aspectRatio === '16:9') {
      outWidth = 960;
      outHeight = 540;
    } else if (aspectRatio === '4:3') {
      outWidth = 800;
      outHeight = 600;
    } else {
      outWidth = img.width;
      outHeight = img.height;
    }

    canvas.width = outWidth;
    canvas.height = outHeight;

    // Bersihkan canvas
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outWidth, outHeight);

    ctx.save();
    ctx.translate(outWidth / 2, outHeight / 2);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.scale(zoom, zoom);

    // Hitung posisi dengan pan offset yang dinormalisasi
    const scaleFactor = Math.min(outWidth / img.width, outHeight / img.height);
    const drawWidth = img.width * scaleFactor;
    const drawHeight = img.height * scaleFactor;

    ctx.drawImage(
      img,
      -drawWidth / 2 + pan.x * (outWidth / 360),
      -drawHeight / 2 + pan.y * (outHeight / 270),
      drawWidth,
      drawHeight
    );
    ctx.restore();

    const baseName = (imageFile?.name || 'gambar_soal').replace(/\.[^/.]+$/, '');
    canvas.toBlob(
      (blob) => {
        setIsApplying(false);
        if (blob) {
          const croppedFile = new File([blob], `${baseName}_crop.webp`, {
            type: 'image/webp',
          });
          onCropComplete(croppedFile);
        }
      },
      'image/webp',
      0.9
    );
  };

  return (
    <dialog
      ref={dialogRef}
      closedby="closerequest"
      aria-labelledby={titleId}
      className="cbt-crop-dialog m-auto w-[min(calc(100dvw-2rem),36rem)] max-h-[92dvh] rounded-2xl border-0 bg-white p-0 shadow-2xl overflow-hidden"
    >
      {isOpen && imageSrc && (
        <div className="flex flex-col max-h-[92dvh]">
          <div className="p-4 bg-gray-900 text-white flex justify-between items-center shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <Crop size={18} className="text-emerald-400 shrink-0" aria-hidden="true" />
              <h1 id={titleId} className="font-bold text-sm truncate">
                {title}
              </h1>
            </div>
            <button
              type="button"
              onClick={handleRequestCancel}
              aria-label="Tutup jendela crop gambar"
              className="p-1 hover:bg-white/20 rounded-lg text-gray-300 hover:text-white transition cursor-pointer shrink-0"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>

          <div className="p-4 space-y-4 overflow-y-auto">
            {/* Preset Rasio */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-gray-700">Rasio Gambar:</span>
              <div className="flex flex-wrap gap-1">
                {[
                  { key: '4:3', label: '4:3 (Grafik/Geometri)' },
                  { key: '16:9', label: '16:9 (Lebar)' },
                  { key: '1:1', label: '1:1 (Venn/Persegi)' },
                ].map((r) => (
                  <button
                    key={r.key}
                    type="button"
                    onClick={() => setAspectRatio(r.key)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                      aspectRatio === r.key
                        ? 'bg-primary text-white shadow-xs'
                        : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Interactive Crop Viewport */}
            <div
              className="relative w-full h-72 bg-slate-900 rounded-xl overflow-hidden flex items-center justify-center cursor-grab active:cursor-grabbing select-none touch-none border-2 border-dashed border-gray-300"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
            >
              {/* Guide Grid overlay */}
              <div className="absolute inset-0 pointer-events-none grid grid-cols-3 grid-rows-3 opacity-25">
                <div className="border-r border-b border-white" />
                <div className="border-r border-b border-white" />
                <div className="border-b border-white" />
                <div className="border-r border-b border-white" />
                <div className="border-r border-b border-white" />
                <div className="border-b border-white" />
                <div className="border-r border-white" />
                <div className="border-r border-white" />
                <div />
              </div>

              <img
                src={imageSrc}
                alt="Pratinjau gambar yang akan dipotong"
                draggable={false}
                style={{
                  transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom}) rotate(${rotation}deg)`,
                  maxHeight: '100%',
                  maxWidth: '100%',
                  objectFit: 'contain',
                  transition: isDragging ? 'none' : 'transform 0.1s ease-out',
                }}
              />

              <div className="absolute bottom-2 right-2 bg-black/60 text-white text-[10px] px-2 py-0.5 rounded-md flex items-center gap-1 backdrop-blur-xs pointer-events-none">
                <Move size={10} aria-hidden="true" /> Geser untuk posisi gambar
              </div>
            </div>

            {/* Controls: Zoom & Rotate */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-gray-50 p-3 rounded-xl border border-gray-200">
              <div className="flex items-center gap-2 flex-1 min-w-[180px]">
                <ZoomOut size={16} className="text-gray-500 shrink-0" aria-hidden="true" />
                <input
                  type="range"
                  aria-label="Perbesaran gambar"
                  min="0.5"
                  max="3"
                  step="0.05"
                  value={zoom}
                  onChange={(e) => setZoom(parseFloat(e.target.value))}
                  className="w-full accent-primary cursor-pointer"
                />
                <ZoomIn size={16} className="text-gray-500 shrink-0" aria-hidden="true" />
                <span className="text-xs font-mono font-bold text-gray-700 min-w-[3rem] text-right">
                  {Math.round(zoom * 100)}%
                </span>
              </div>

              <button
                type="button"
                onClick={() => setRotation((prev) => (prev + 90) % 360)}
                className="flex items-center gap-1 px-3 py-1.5 bg-white border border-gray-300 rounded-lg text-xs font-bold text-gray-700 hover:bg-gray-100 transition shadow-2xs cursor-pointer"
              >
                <RotateCw size={14} aria-hidden="true" />
                <span>Putar 90°</span>
              </button>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
              <button
                type="button"
                onClick={handleRequestCancel}
                className="px-4 py-2 text-xs font-bold text-gray-600 hover:bg-gray-100 rounded-xl transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                autoFocus
                disabled={isApplying}
                onClick={handleApplyCrop}
                className="px-5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-xl transition shadow-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Check size={16} aria-hidden="true" />
                <span>{isApplying ? 'Memproses...' : 'Terapkan & Unggah Gambar'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </dialog>
  );
}
