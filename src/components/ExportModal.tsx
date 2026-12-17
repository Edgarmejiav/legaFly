import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Film,
  Image as ImageIcon,
  Loader2,
  Music,
  X,
} from 'lucide-react';
import type { ExportOptions, MusicTrackState, TripSettings, TripStop } from '../types';
import { ASPECT_RATIOS } from '../data/themes';
import type { TripTimeline } from '../utils/timeline';
import {
  exportPosterPng,
  exportTripVideo,
  generateTripCaption,
  triggerDownload,
  type ExportProgress,
  type ExportResult,
} from '../engine/videoExporter';

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  stops: TripStop[];
  settings: TripSettings;
  timeline: TripTimeline;
  currentTime: number;
  music: MusicTrackState;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  isOpen,
  onClose,
  stops,
  settings,
  timeline,
  currentTime,
  music,
}) => {
  const [options, setOptions] = useState<ExportOptions>({
    resolution: '1080p',
    fps: 60,
    format: 'mp4',
  });
  const [isExporting, setIsExporting] = useState(false);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedCaption, setCopiedCaption] = useState(false);
  const [exportingPoster, setExportingPoster] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!isOpen) {
      abortRef.current?.abort();
      setIsExporting(false);
      setProgress(null);
      setErrorMsg(null);
    }
  }, [isOpen]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  if (!isOpen) return null;

  const ratioCfg = ASPECT_RATIOS[settings.aspectRatio];
  const dims =
    options.resolution === '1080p'
      ? `${ratioCfg.w1080} × ${ratioCfg.h1080}`
      : `${ratioCfg.w720} × ${ratioCfg.h720}`;

  const handleStartExport = async () => {
    if (stops.length < 2) {
      setErrorMsg('Añade al menos 2 paradas para exportar el vídeo.');
      return;
    }

    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    }
    setResult(null);
    setErrorMsg(null);
    setIsExporting(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const exported = await exportTripVideo(
        stops,
        settings,
        options,
        (info) => setProgress(info),
        controller.signal,
        music
      );
      setResult(exported);
      const url = URL.createObjectURL(exported.blob);
      setPreviewUrl(url);
      // Automatically download once finished so user immediately gets their video file
      triggerDownload(exported.blob, exported.filename);
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'No se pudo completar la exportación de vídeo.'
        );
      }
    } finally {
      setIsExporting(false);
      abortRef.current = null;
    }
  };

  const handleCancelExport = () => {
    abortRef.current?.abort();
    setIsExporting(false);
    setProgress(null);
  };

  const handleExportPoster = async () => {
    setExportingPoster(true);
    setErrorMsg(null);
    try {
      const poster = await exportPosterPng(stops, settings, currentTime);
      triggerDownload(poster.blob, poster.filename);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al exportar póster.');
    } finally {
      setExportingPoster(false);
    }
  };

  const handleCopyCaption = async () => {
    const text = generateTripCaption(stops, timeline, settings);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCaption(true);
      setTimeout(() => setCopiedCaption(false), 1800);
    } catch {
      setErrorMsg('No se pudo copiar al portapapeles.');
    }
  };

  const pct = progress ? Math.round(progress.progress * 100) : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
      onClick={() => {
        if (!isExporting) onClose();
      }}
    >
      <div
        className="w-full max-w-[480px] rounded-[24px] bg-[#14161B] border border-white/12 shadow-[0_24px_80px_rgba(0,0,0,0.8)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/8">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center">
              <Film className="w-4 h-4 text-white" />
            </div>
            <div>
              <h2 className="text-[16px] font-bold text-white">Exportar vídeo</h2>
              <p className="text-xs text-[#8E95A2] tabular-nums">
                {settings.aspectRatio} · {dims} px · {settings.pace}× · {Math.round(timeline.totalDuration)}s
              </p>
            </div>
          </div>
          {!isExporting && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar"
              className="w-8 h-8 rounded-full bg-white/8 hover:bg-white/14 text-white/80 flex items-center justify-center transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="p-5 space-y-4">
          {/* Quality & Format Selector */}
          {!isExporting && !result && (
            <div className="space-y-3.5">
              <div>
                <div className="text-xs font-semibold text-[#8E95A2] mb-2">Resolución</div>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: '720p', label: '720p HD', sub: 'Exportación rápida' },
                      { id: '1080p', label: '1080p Full HD', sub: 'Máxima nitidez' },
                    ] as const
                  ).map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setOptions((o) => ({ ...o, resolution: r.id }))}
                      className={`p-3 rounded-2xl border text-left transition cursor-pointer ${
                        options.resolution === r.id
                          ? 'bg-white text-[#090A0C] border-white'
                          : 'bg-[#1B1E25] text-white border-white/8 hover:border-white/20'
                      }`}
                    >
                      <div className="text-sm font-bold">{r.label}</div>
                      <div
                        className={`text-xs mt-0.5 ${
                          options.resolution === r.id ? 'text-[#374151]' : 'text-[#8E95A2]'
                        }`}
                      >
                        {r.sub}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="text-xs font-semibold text-[#8E95A2] mb-2">Fluidez</div>
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-[#101216] border border-white/8">
                    {([30, 60] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setOptions((o) => ({ ...o, fps: f }))}
                        className={`py-1.5 rounded-full text-xs font-semibold tabular-nums transition cursor-pointer ${
                          options.fps === f
                            ? 'bg-white text-[#090A0C]'
                            : 'text-[#8E95A2] hover:text-white'
                        }`}
                      >
                        {f} fps
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-xs font-semibold text-[#8E95A2] mb-2">Formato</div>
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-[#101216] border border-white/8">
                    {(['mp4', 'webm'] as const).map((fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() => setOptions((o) => ({ ...o, format: fmt }))}
                        className={`py-1.5 rounded-full text-xs font-semibold uppercase transition cursor-pointer ${
                          options.format === fmt
                            ? 'bg-white text-[#090A0C]'
                            : 'text-[#8E95A2] hover:text-white'
                        }`}
                      >
                        {fmt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <p className="text-xs text-[#8E95A2] leading-relaxed">
                El vídeo se renderiza fotograma a fotograma en tu navegador con el globo 3D y todos los textos. Privacidad total: nada se sube a servidores.
              </p>

              {music.preset !== 'none' && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white/6 border border-white/10 text-xs text-white/85">
                  <Music className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="truncate">
                    Audio incluido en MP4 (AAC): <strong>{music.name}</strong>
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Active Rendering Progress */}
          {isExporting && (
            <div className="py-4 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>
                    {progress?.stage === 'finalizing'
                      ? 'Finalizando archivo…'
                      : 'Renderizando vídeo 3D…'}
                  </span>
                </div>
                <span className="font-mono-num text-sm font-bold text-white">{pct}%</span>
              </div>

              <div className="h-2.5 w-full rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-white rounded-full transition-[width] duration-150"
                  style={{ width: `${Math.max(2, pct)}%` }}
                />
              </div>

              <div className="flex items-center justify-between text-xs text-[#8E95A2] tabular-nums">
                <span>
                  Fotograma {progress?.currentFrame ?? 0} de {progress?.totalFrames ?? '—'}
                </span>
                <span>{progress?.codecLabel ?? 'MP4 (H.264)'}</span>
              </div>

              <button
                type="button"
                onClick={handleCancelExport}
                className="w-full py-2.5 rounded-full bg-white/10 hover:bg-white/15 text-sm font-semibold text-white transition cursor-pointer"
              >
                Cancelar exportación
              </button>
            </div>
          )}

          {/* Exported Result + Embedded Video Preview */}
          {result && previewUrl && !isExporting && (
            <div className="space-y-3.5">
              <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-500/12 border border-emerald-500/25 text-xs font-medium text-emerald-300">
                <Check className="w-4 h-4 shrink-0" />
                <span>
                  Vídeo exportado ({(result.blob.size / (1024 * 1024)).toFixed(2)} MB ·{' '}
                  {result.extension.toUpperCase()})
                </span>
              </div>

              <div className="rounded-2xl overflow-hidden bg-black border border-white/10 flex items-center justify-center max-h-[280px]">
                <video
                  src={previewUrl}
                  controls
                  autoPlay
                  loop
                  playsInline
                  className="max-h-[280px] w-auto object-contain"
                />
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => triggerDownload(result.blob, result.filename)}
                  className="flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded-full bg-white text-[#090A0C] text-sm font-bold hover:bg-white/90 transition cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Descargar {result.extension.toUpperCase()}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setResult(null);
                    if (previewUrl) URL.revokeObjectURL(previewUrl);
                    setPreviewUrl(null);
                  }}
                  className="px-4 py-2.5 rounded-full bg-white/10 hover:bg-white/16 text-sm font-semibold text-white transition cursor-pointer"
                >
                  Otra calidad
                </button>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="px-3.5 py-2.5 rounded-xl bg-red-500/15 border border-red-500/30 text-xs text-red-300">
              {errorMsg}
            </div>
          )}

          {/* Primary Export CTA & Secondary Share Extras (Poster PNG + Caption) */}
          {!isExporting && !result && (
            <button
              type="button"
              onClick={handleStartExport}
              disabled={stops.length < 2}
              className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-full bg-white text-[#090A0C] text-sm font-bold hover:bg-white/90 disabled:opacity-40 disabled:cursor-not-allowed active:scale-[0.99] transition cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Exportar vídeo {options.format.toUpperCase()}</span>
            </button>
          )}

          {!isExporting && (
            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/8">
              <button
                type="button"
                onClick={handleExportPoster}
                disabled={exportingPoster || stops.length === 0}
                className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-[#1C1F26] hover:bg-[#242832] border border-white/8 text-xs font-semibold text-white/90 disabled:opacity-40 transition cursor-pointer"
              >
                {exportingPoster ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ImageIcon className="w-3.5 h-3.5" />
                )}
                <span>Exportar póster PNG</span>
              </button>

              <button
                type="button"
                onClick={handleCopyCaption}
                disabled={stops.length === 0}
                className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-[#1C1F26] hover:bg-[#242832] border border-white/8 text-xs font-semibold text-white/90 disabled:opacity-40 transition cursor-pointer"
              >
                {copiedCaption ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-emerald-300">Texto copiado</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copiar texto social</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
