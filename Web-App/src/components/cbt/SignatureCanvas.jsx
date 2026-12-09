import React, { useRef, useState, useEffect } from 'react';
import { RotateCcw, Check } from 'lucide-react';
import { getSapaanKonteksAktif } from '../../utils/sapaanHelper';

export default function SignatureCanvas({
  onChange,
  onSave,
  onClear,
  initialValue,
  height = 180,
  confirmLabel = 'Gunakan Tanda Tangan',
}) {
  const canvasRef = useRef(null);
  const isDrawingRef = useRef(false);
  const hasUserDrawnRef = useRef(false);
  const [hasDrawn, setHasDrawn] = useState(false);
  const [isConfirmed, setIsConfirmed] = useState(false);

  const isCanvasReadyRef = useRef(false);

  const setupCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const dpr = Math.max(window.devicePixelRatio || 2, 2);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.strokeStyle = '#1e3a8a';
    ctx.fillStyle = '#1e3a8a';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    isCanvasReadyRef.current = true;
    return { canvas, ctx, rect };
  };

  // Inisialisasi resolusi kanvas HANYA sekali saat mount (agar goresan tidak pernah terhapus saat state berubah)
  useEffect(() => {
    setupCanvas();
  }, []);

  // Muat tanda tangan awal (jika ada) hanya sebelum user mulai menggambar
  useEffect(() => {
    if (!initialValue || hasUserDrawnRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!isCanvasReadyRef.current) {
      setupCanvas();
    }
    const rect = canvas.getBoundingClientRect();
    const ctx = canvas.getContext('2d');
    const img = new Image();
    img.onload = () => {
      if (hasUserDrawnRef.current) return;
      ctx.clearRect(0, 0, rect.width, rect.height);
      ctx.drawImage(img, 0, 0, rect.width, rect.height);
      setHasDrawn(true);
    };
    img.src = initialValue;
  }, [initialValue]);

  const getCoordinates = (e) => {
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  const handlePointerDown = (e) => {
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch (_err) {}

    const ctx = canvas.getContext('2d');
    const { x, y } = getCoordinates(e);

    ctx.strokeStyle = '#1e3a8a';
    ctx.fillStyle = '#1e3a8a';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Gambar titik awal agar goresan titik (seperti huruf 'i' / titik akhir) tetap tercatat
    ctx.beginPath();
    ctx.arc(x, y, 1.25, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(x, y);

    isDrawingRef.current = true;
    hasUserDrawnRef.current = true;
    setHasDrawn(true);
    setIsConfirmed(false);
  };

  const handlePointerMove = (e) => {
    if (!isDrawingRef.current) return;
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const { x, y } = getCoordinates(e);

    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handlePointerUpOrCancel = (e) => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
    } catch (_err) {}

    // Hanya perbarui draft state (onChange) — JANGAN pernah langsung menganggap selesai / auto-submit
    if (onChange) {
      onChange(canvas.toDataURL('image/png'));
    }
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const rect = canvas.getBoundingClientRect();
    ctx.clearRect(0, 0, rect.width, rect.height);
    hasUserDrawnRef.current = false;
    setHasDrawn(false);
    setIsConfirmed(false);
    if (onClear) onClear();
    if (onChange) onChange('');
  };

  const handleExplicitConfirm = () => {
    const canvas = canvasRef.current;
    if (!canvas || !hasDrawn) return;
    const dataUrl = canvas.toDataURL('image/png');
    setIsConfirmed(true);
    if (onChange) onChange(dataUrl);
    if (onSave) onSave(dataUrl);
  };

  // Jika pemanggil hanya memberi onSave (tanpa onChange), tampilkan tombol konfirmasi eksplisit
  const showInternalConfirmBtn = Boolean(onSave && !onChange);

  return (
    <div className="w-full">
      <div className="relative border-2 border-dashed border-gray-300 rounded-xl bg-gray-50 overflow-hidden shadow-inner group">
        <canvas
          ref={canvasRef}
          style={{ height: `${height}px` }}
          className="w-full touch-none select-none cursor-crosshair block"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUpOrCancel}
          onPointerCancel={handlePointerUpOrCancel}
        />
        {!hasDrawn && (
          <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center text-gray-400">
            <span className="text-sm font-medium">Goreskan tanda tangan {getSapaanKonteksAktif()} di sini</span>
            <span className="text-xs text-gray-400 mt-0.5">(Bisa beberapa goresan — Mouse / Layar Sentuh)</span>
          </div>
        )}
      </div>
      <div className="flex flex-wrap justify-between items-center gap-2 mt-2">
        <span className="text-[11px] text-gray-500 italic">
          {showInternalConfirmBtn
            ? '*Buat goresan lengkap, lalu klik tombol konfirmasi.'
            : '*Bisa beberapa goresan. Klik tombol simpan di bawah jika sudah lengkap.'}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleClear}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-600 bg-red-50 hover:bg-red-100 rounded-lg transition cursor-pointer"
          >
            <RotateCcw size={14} /> Hapus & Ulangi
          </button>
          {showInternalConfirmBtn && (
            <button
              type="button"
              disabled={!hasDrawn}
              onClick={handleExplicitConfirm}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                isConfirmed
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  : 'bg-[#1E257F] hover:bg-blue-900 text-white'
              }`}
            >
              <Check size={14} /> {isConfirmed ? 'TTD Diterapkan' : confirmLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
