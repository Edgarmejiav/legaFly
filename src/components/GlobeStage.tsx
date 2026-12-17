import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import type { MapStyleId, TripSettings, TripStop } from '../types';
import { ASPECT_RATIOS, MAP_STYLE_ORDER, MAP_THEMES } from '../data/themes';
import { evaluateTripAtTime, type TripTimeline } from '../utils/timeline';
import { GlobeEngine } from '../engine/GlobeEngine';
import { loadSatelliteImage } from '../engine/worldTexture';

interface GlobeStageProps {
  stops: TripStop[];
  settings: TripSettings;
  timeline: TripTimeline;
  currentTime: number;
  isPlaying: boolean;
  onTimeChange: (t: number) => void;
  onTogglePlay: () => void;
  onRestart: () => void;
  onSelectMapStyle: (style: MapStyleId) => void;
  onChangePace: (pace: number) => void;
}

function formatTimecode(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const GlobeStage: React.FC<GlobeStageProps> = ({
  stops,
  settings,
  timeline,
  currentTime,
  isPlaying,
  onTimeChange,
  onTogglePlay,
  onRestart,
  onSelectMapStyle,
  onChangePace,
}) => {
  const stageWrapperRef = useRef<HTMLDivElement>(null);
  const glCanvasRef = useRef<HTMLCanvasElement>(null);
  const hudCanvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<GlobeEngine | null>(null);
  const [viewportSize, setViewportSize] = useState({ width: 320, height: 568 });
  const [satLoadedTick, setSatLoadedTick] = useState(0);

  // Refs for smooth animation loop without recreating rAF callbacks
  const timeRef = useRef(currentTime);
  timeRef.current = currentTime;
  const stopsRef = useRef(stops);
  stopsRef.current = stops;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const timelineRef = useRef(timeline);
  timelineRef.current = timeline;

  // Initialize Three.js engine once
  useEffect(() => {
    const glCanvas = glCanvasRef.current;
    if (!glCanvas) return;

    const engine = new GlobeEngine(glCanvas);
    engineRef.current = engine;

    // Trigger re-render once satellite texture finishes loading
    void loadSatelliteImage().then(() => {
      setSatLoadedTick((v) => v + 1);
    });

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Measure available stage container and fit aspect-ratio-locked preview frame cleanly
  useEffect(() => {
    const el = stageWrapperRef.current;
    if (!el) return;

    const computeSize = () => {
      const rect = el.getBoundingClientRect();
      const padX = 24;
      const padY = 16;
      const availW = Math.max(200, rect.width - padX);
      const availH = Math.max(220, rect.height - padY);
      const ratio = ASPECT_RATIOS[settings.aspectRatio].ratio;

      let w = availW;
      let h = w / ratio;
      if (h > availH) {
        h = availH;
        w = h * ratio;
      }
      setViewportSize({
        width: Math.max(180, Math.round(w)),
        height: Math.max(180, Math.round(h)),
      });
    };

    computeSize();
    const ro = new ResizeObserver(computeSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [settings.aspectRatio]);

  // Resize WebGL & HUD canvases whenever viewportSize changes
  useEffect(() => {
    const engine = engineRef.current;
    const hud = hudCanvasRef.current;
    if (!engine || !hud) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    engine.setSize(viewportSize.width, viewportSize.height, dpr);
    hud.width = Math.round(viewportSize.width * dpr);
    hud.height = Math.round(viewportSize.height * dpr);
  }, [viewportSize]);

  // Render frame whenever time, stops, settings, viewport, or satellite image updates
  useEffect(() => {
    const engine = engineRef.current;
    const hud = hudCanvasRef.current;
    if (!engine) return;

    const frame = evaluateTripAtTime(stops, timeline, settings, currentTime);
    engine.renderFrame(stops, timeline, settings, frame, hud);
  }, [stops, timeline, settings, currentTime, viewportSize, satLoadedTick]);

  // Playback rAF loop
  useEffect(() => {
    if (!isPlaying) return;

    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.08, (now - lastTs) / 1000);
      lastTs = now;

      const total = timelineRef.current.totalDuration;
      let nextTime = timeRef.current + dt;
      if (nextTime >= total) {
        // Loop smoothly back to start after reaching end, or pause cleanly at end
        nextTime = 0;
      }
      timeRef.current = nextTime;
      onTimeChange(nextTime);

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, onTimeChange]);

  const progressPct =
    timeline.totalDuration > 0
      ? Math.min(100, Math.max(0, (currentTime / timeline.totalDuration) * 100))
      : 0;

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#090A0C] select-none">
      {/* Centered aspect-ratio-locked 3D viewport */}
      <div
        ref={stageWrapperRef}
        className="flex-1 min-h-0 flex items-center justify-center relative overflow-hidden"
      >
        {/* Subtle ambient radial studio glow behind the video frame */}
        <div
          className="pointer-events-none absolute inset-0 opacity-40"
          style={{
            background:
              'radial-gradient(circle at 50% 48%, rgba(56, 86, 140, 0.20) 0%, rgba(9, 10, 12, 0) 68%)',
          }}
        />

        <div
          className="relative rounded-[22px] overflow-hidden shadow-[0_24px_80px_rgba(0,0,0,0.75)] ring-1 ring-white/12 transition-[width,height] duration-200 ease-out cursor-pointer"
          style={{
            width: `${viewportSize.width}px`,
            height: `${viewportSize.height}px`,
          }}
          onClick={onTogglePlay}
          title={isPlaying ? 'Pausar vista previa' : 'Reproducir vista previa'}
        >
          <canvas
            ref={glCanvasRef}
            className="block w-full h-full"
          />
          <canvas
            ref={hudCanvasRef}
            className="pointer-events-none absolute inset-0 w-full h-full"
          />
        </div>
      </div>

      {/* Bottom Dock: 8 Map Style Globes + Playback Timeline */}
      <div className="shrink-0 px-4 pb-4 pt-2 flex flex-col items-center gap-3">
        {/* FlyCut Map Style Globe Pill Bar */}
        <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-[#14171D]/95 border border-white/10 shadow-lg max-w-full overflow-x-auto studio-scroll">
          {MAP_STYLE_ORDER.map((styleId) => {
            const theme = MAP_THEMES[styleId];
            const active = settings.mapStyle === styleId;
            return (
              <button
                key={styleId}
                type="button"
                onClick={() => onSelectMapStyle(styleId)}
                title={theme.label}
                aria-label={`Estilo de mapa ${theme.label}`}
                className={`group relative flex items-center justify-center w-9 h-9 rounded-full transition-all shrink-0 cursor-pointer ${
                  active
                    ? 'ring-2 ring-white scale-105 shadow-md'
                    : 'opacity-78 hover:opacity-100 hover:scale-105'
                }`}
              >
                <svg viewBox="0 0 36 36" className="w-8 h-8 rounded-full overflow-hidden">
                  <defs>
                    <radialGradient id={`globe-shine-${styleId}`} cx="35%" cy="30%" r="70%">
                      <stop offset="0%" stopColor="rgba(255,255,255,0.28)" />
                      <stop offset="70%" stopColor="rgba(255,255,255,0)" />
                      <stop offset="100%" stopColor="rgba(0,0,0,0.34)" />
                    </radialGradient>
                  </defs>
                  <circle cx="18" cy="18" r="17" fill={theme.swatchOcean} />
                  {/* Stylized continents silhouette */}
                  <path
                    d="M11 7c3-1 7-1 9 1 1 2 4 1 5 3 1 2-1 4-2 5-1 2 1 5-1 7-2 2-5 3-6 1-1-3-3-4-2-7 1-2-2-3-3-5-1-2-1-4 0-5z"
                    fill={theme.swatchLand}
                  />
                  <path
                    d="M23 18c2-1 5 0 6 2 1 3-1 6-3 7-2 1-4-1-4-3 0-2-1-5 1-6z"
                    fill={theme.swatchLand}
                  />
                  <path
                    d="M4 13c2-1 4 0 5 2 0 2-2 4-1 6 1 2-1 4-3 3-2-1-2-5-2-8 0-1 0-2 1-3z"
                    fill={theme.swatchLand}
                  />
                  <circle cx="18" cy="18" r="17" fill={`url(#globe-shine-${styleId})`} />
                </svg>
              </button>
            );
          })}
        </div>

        {/* Playback Scrubber Bar + Quick Speed Selector */}
        <div className="w-full max-w-[660px] flex flex-wrap sm:flex-nowrap items-center gap-2.5 px-3 py-2 rounded-2xl bg-[#121418] border border-white/8">
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
            className="w-9 h-9 rounded-full bg-white text-[#090A0C] flex items-center justify-center hover:bg-white/90 active:scale-95 transition cursor-pointer shrink-0"
          >
            {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
          </button>

          <button
            type="button"
            onClick={onRestart}
            title="Reiniciar desde el principio"
            aria-label="Reiniciar"
            className="w-8 h-8 rounded-full bg-white/6 text-white/75 flex items-center justify-center hover:bg-white/12 hover:text-white transition cursor-pointer shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <div className="flex-1 min-w-[120px] flex items-center relative">
            <input
              type="range"
              min={0}
              max={Math.max(0.1, timeline.totalDuration)}
              step={0.02}
              value={Math.min(currentTime, timeline.totalDuration)}
              onChange={(e) => onTimeChange(parseFloat(e.target.value))}
              aria-label="Línea de tiempo del vídeo"
              className="studio-range w-full"
              style={{
                background: `linear-gradient(to right, #ffffff ${progressPct}%, rgba(255,255,255,0.16) ${progressPct}%)`,
                height: '6px',
                borderRadius: '9999px',
              }}
            />
          </div>

          <div className="font-mono-num text-xs text-[#9AA1AE] shrink-0 min-w-[68px] text-right">
            <span className="text-white">{formatTimecode(currentTime)}</span>
            <span className="mx-1 text-white/30">/</span>
            <span>{formatTimecode(timeline.totalDuration)}</span>
          </div>

          {/* Quick Speed Selector (1x, 1.25x, 1.5x, 2x) */}
          <div
            className="inline-flex items-center p-0.5 rounded-full bg-[#1A1D24] border border-white/8 shrink-0"
            role="group"
            aria-label="Velocidad del vídeo"
          >
            {[1, 1.25, 1.5, 2].map((speed) => {
              const active = settings.pace === speed;
              return (
                <button
                  key={speed}
                  type="button"
                  onClick={() => onChangePace(speed)}
                  title={`Velocidad ${speed}×`}
                  className={`px-2 py-1 rounded-full text-[11px] font-semibold tabular-nums transition cursor-pointer ${
                    active
                      ? 'bg-white text-[#090A0C]'
                      : 'text-[#9AA1AE] hover:text-white'
                  }`}
                >
                  {speed}×
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
