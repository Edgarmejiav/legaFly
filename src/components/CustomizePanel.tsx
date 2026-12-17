import React, { useRef } from 'react';
import { Music, Upload } from 'lucide-react';
import type {
  AspectRatioId,
  CameraMode,
  MusicPresetId,
  MusicTrackState,
  RouteStyleId,
  TripSettings,
} from '../types';
import {
  ASPECT_RATIOS,
  PACE_OPTIONS,
  ROUTE_COLOR_SWATCHES,
} from '../data/themes';

interface CustomizePanelProps {
  settings: TripSettings;
  music: MusicTrackState;
  totalDurationSec: number;
  onChange: (patch: Partial<TripSettings>) => void;
  onChangeMusic: (music: MusicTrackState) => void;
}

function ToggleRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (val: boolean) => void;
}) {
  return (
    <label className="flex items-center justify-between py-2.5 cursor-pointer select-none">
      <span className="text-sm text-[#E5E7EB] font-medium">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative w-11 h-6 rounded-full transition-colors cursor-pointer ${
          checked ? 'bg-white' : 'bg-[#2C303A]'
        }`}
      >
        <span
          className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full transition-transform shadow-sm ${
            checked ? 'translate-x-5 bg-[#090A0C]' : 'translate-x-0 bg-[#9CA3AF]'
          }`}
        />
      </button>
    </label>
  );
}

function paceDescriptor(pace: number): string {
  if (pace <= 0.6) return 'Muy lento';
  if (pace <= 0.8) return 'Lento';
  if (pace === 1) return 'Normal';
  if (pace <= 1.25) return 'Fluido';
  if (pace <= 1.5) return 'Rápido';
  if (pace <= 2) return 'Muy rápido';
  return 'Turbo';
}

function formatDur(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export const CustomizePanel: React.FC<CustomizePanelProps> = ({
  settings,
  music,
  totalDurationSec,
  onChange,
  onChangeMusic,
}) => {
  const audioInputRef = useRef<HTMLInputElement>(null);
  const isCustomHex =
    settings.routeColor !== 'auto' &&
    !ROUTE_COLOR_SWATCHES.some((s) => s.color === settings.routeColor);

  const handleAudioUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buf = await file.arrayBuffer();
    onChangeMusic({
      preset: 'custom',
      name: file.name.replace(/\.[^.]+$/, ''),
      volume: music.volume || 0.75,
      customArrayBuffer: buf,
    });
    e.target.value = '';
  };

  return (
    <div className="flex flex-col gap-4 pb-8">
      {/* Motion & Camera Group */}
      <div className="rounded-2xl bg-[#171A20] border border-white/7 px-4 py-3.5 space-y-3.5">
        {/* Pace */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm font-semibold text-white">Ritmo</span>
            <span className="text-xs text-[#8E95A2]">{paceDescriptor(settings.pace)}</span>
          </div>
          <div className="grid grid-cols-7 gap-1 p-1 rounded-full bg-[#101216] border border-white/6">
            {PACE_OPTIONS.map((p) => {
              const active = settings.pace === p;
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => onChange({ pace: p })}
                  className={`py-1.5 rounded-full text-[11px] font-semibold tabular-nums transition cursor-pointer ${
                    active
                      ? 'bg-[#383D49] text-white shadow'
                      : 'text-[#8E95A2] hover:text-white'
                  }`}
                >
                  {p}×
                </button>
              );
            })}
          </div>
          <p className="text-xs text-[#8E95A2] mt-2 tabular-nums">
            Duración del vídeo: <span className="text-white/90 font-medium">{formatDur(totalDurationSec)}</span>
          </p>
        </div>

        <div className="border-t border-white/7 pt-1">
          <ToggleRow
            label="Giro inicial del globo"
            checked={settings.introSpin}
            onChange={(v) => onChange({ introSpin: v })}
          />
        </div>

        {/* Camera Mode */}
        <div className="border-t border-white/7 pt-3">
          <div className="text-sm font-semibold text-white mb-2">Cámara</div>
          <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-[#101216] border border-white/6">
            {(
              [
                { id: 'cinematic', label: 'Cinemática' },
                { id: 'follow', label: 'Seguimiento' },
                { id: 'top-down', label: 'Cenital' },
              ] as Array<{ id: CameraMode; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChange({ cameraMode: opt.id })}
                className={`py-1.5 rounded-full text-xs font-semibold transition cursor-pointer ${
                  settings.cameraMode === opt.id
                    ? 'bg-[#383D49] text-white'
                    : 'text-[#8E95A2] hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Aspect Ratio Format */}
        <div className="border-t border-white/7 pt-3">
          <div className="text-sm font-semibold text-white mb-2">Formato</div>
          <div className="grid grid-cols-4 gap-1.5">
            {(Object.keys(ASPECT_RATIOS) as AspectRatioId[]).map((ratioId) => {
              const cfg = ASPECT_RATIOS[ratioId];
              const active = settings.aspectRatio === ratioId;
              return (
                <button
                  key={ratioId}
                  type="button"
                  onClick={() => onChange({ aspectRatio: ratioId })}
                  className={`py-2 px-1 rounded-xl border text-center transition cursor-pointer ${
                    active
                      ? 'bg-white text-[#090A0C] border-white font-bold'
                      : 'bg-[#101216] text-[#C4CAD5] border-white/8 hover:border-white/20'
                  }`}
                >
                  <div className="text-xs font-bold tabular-nums">{cfg.label}</div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Look Group (Route color & Map toggles matching FlyCut Screenshot 05) */}
      <div>
        <h3 className="text-xs font-semibold text-[#8E95A2] px-1 mb-2">Aspecto</h3>
        <div className="rounded-2xl bg-[#171A20] border border-white/7 px-4 py-3.5">
          <div className="mb-3">
            <div className="text-sm font-semibold text-white mb-2.5">Color de ruta</div>
            <div className="flex items-center flex-wrap gap-2">
              {ROUTE_COLOR_SWATCHES.map((sw) => {
                const selected = settings.routeColor === sw.color;
                return (
                  <button
                    key={sw.id}
                    type="button"
                    title={sw.label}
                    onClick={() => onChange({ routeColor: sw.color })}
                    className={`w-7 h-7 rounded-full flex items-center justify-center transition cursor-pointer ${
                      selected
                        ? 'ring-2 ring-white ring-offset-2 ring-offset-[#171A20] scale-105'
                        : 'hover:scale-105 ring-1 ring-white/15'
                    }`}
                    style={
                      sw.color === 'auto'
                        ? {
                            background:
                              'conic-gradient(from 0deg, #F43F5E, #EAB308, #22C55E, #3B82F6, #A855F7, #F43F5E)',
                          }
                        : { backgroundColor: sw.color }
                    }
                  >
                    {sw.color === 'auto' && (
                      <span className="text-[11px] font-extrabold text-[#090A0C] bg-white/85 rounded-full w-4 h-4 flex items-center justify-center">
                        A
                      </span>
                    )}
                  </button>
                );
              })}

              {/* Native custom color wheel */}
              <label
                title="Color personalizado"
                className={`relative w-7 h-7 rounded-full cursor-pointer flex items-center justify-center overflow-hidden ${
                  isCustomHex
                    ? 'ring-2 ring-white ring-offset-2 ring-offset-[#171A20]'
                    : 'ring-1 ring-white/20'
                }`}
                style={{
                  background: isCustomHex
                    ? settings.routeColor
                    : 'radial-gradient(circle, #171A20 28%, transparent 30%), conic-gradient(#EF4444, #F59E0B, #10B981, #3B82F6, #EC4899, #EF4444)',
                }}
              >
                <input
                  type="color"
                  value={
                    settings.routeColor === 'auto' ? '#3B82F6' : settings.routeColor
                  }
                  onChange={(e) => onChange({ routeColor: e.target.value })}
                  className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                />
              </label>
            </div>
          </div>

          {/* Route Line Style */}
          <div className="mb-3 pt-2.5 border-t border-white/7">
            <div className="text-sm font-semibold text-white mb-2">Estilo de línea</div>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-[#101216] border border-white/6">
              {(
                [
                  { id: 'solid', label: 'Sólida' },
                  { id: 'glow', label: 'Brillo' },
                  { id: 'dashed', label: 'Punteada' },
                ] as Array<{ id: RouteStyleId; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChange({ routeStyle: opt.id })}
                  className={`py-1.5 rounded-full text-xs font-semibold transition cursor-pointer ${
                    settings.routeStyle === opt.id
                      ? 'bg-[#383D49] text-white'
                      : 'text-[#8E95A2] hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-white/7 border-t border-white/7">
            <ToggleRow
              label="Mostrar fronteras"
              checked={settings.showBorders}
              onChange={(v) => onChange({ showBorders: v })}
            />
            <ToggleRow
              label="Pines visitados"
              checked={settings.showVisitedPins}
              onChange={(v) => onChange({ showVisitedPins: v })}
            />
            <ToggleRow
              label="Atenuar rutas pasadas"
              checked={settings.fadeFinishedRoutes}
              onChange={(v) => onChange({ fadeFinishedRoutes: v })}
            />
            <ToggleRow
              label="Resaltar países"
              checked={settings.highlightCountries}
              onChange={(v) => onChange({ highlightCountries: v })}
            />
          </div>
        </div>
      </div>

      {/* Overlays & Units Group */}
      <div>
        <h3 className="text-xs font-semibold text-[#8E95A2] px-1 mb-2">
          Títulos y datos en pantalla
        </h3>
        <div className="rounded-2xl bg-[#171A20] border border-white/7 px-4 py-3">
          <div className="pb-3">
            <label className="block text-xs text-[#8E95A2] mb-1.5">
              Título del vídeo
            </label>
            <input
              type="text"
              value={settings.title}
              onChange={(e) => onChange({ title: e.target.value })}
              placeholder="Ej. Mi viaje 2026"
              className="w-full px-3 py-2 rounded-xl bg-[#101216] border border-white/10 text-sm text-white placeholder-[#6A7180] focus:outline-none focus:border-white/30"
            />
          </div>

          {/* Route Line Style */}
          <div className="mb-3 pt-2.5 border-t border-white/7">
            <div className="text-sm font-semibold text-white mb-2">Estilo de línea</div>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-[#101216] border border-white/6">
              {(
                [
                  { id: 'solid', label: 'Sólida' },
                  { id: 'glow', label: 'Brillo' },
                  { id: 'dashed', label: 'Punteada' },
                ] as Array<{ id: RouteStyleId; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChange({ routeStyle: opt.id })}
                  className={`py-1.5 rounded-full text-xs font-semibold transition cursor-pointer ${
                    settings.routeStyle === opt.id
                      ? 'bg-[#383D49] text-white'
                      : 'text-[#8E95A2] hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-white/7 border-t border-white/7">
            <ToggleRow
              label="Mostrar título"
              checked={settings.showTitle}
              onChange={(v) => onChange({ showTitle: v })}
            />
            <ToggleRow
              label="Etiquetas de ciudad"
              checked={settings.showCityLabels}
              onChange={(v) => onChange({ showCityLabels: v })}
            />
            <ToggleRow
              label="Banderas"
              checked={settings.showFlags}
              onChange={(v) => onChange({ showFlags: v })}
            />
            <ToggleRow
              label="Distancia por tramo"
              checked={settings.showLegDistance}
              onChange={(v) => onChange({ showLegDistance: v })}
            />
            <ToggleRow
              label="Contador de distancia"
              checked={settings.showDistance}
              onChange={(v) => onChange({ showDistance: v })}
            />
            <div className="flex items-center justify-between py-2.5">
              <span className="text-sm text-[#E5E7EB] font-medium">Unidades</span>
              <div className="inline-flex p-0.5 rounded-full bg-[#101216] border border-white/8">
                {(['km', 'mi'] as const).map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => onChange({ distanceUnit: u })}
                    className={`px-3 py-1 rounded-full text-xs font-semibold transition cursor-pointer ${
                      settings.distanceUnit === u
                        ? 'bg-white text-[#090A0C]'
                        : 'text-[#8E95A2] hover:text-white'
                    }`}
                  >
                    {u}
                  </button>
                ))}
              </div>
            </div>
            <ToggleRow
              label="Marca LegaFly"
              checked={settings.watermark}
              onChange={(v) => onChange({ watermark: v })}
            />
          </div>
        </div>
      </div>

      {/* Intro & Outro Timing and Custom Captions */}
      <div>
        <h3 className="text-xs font-semibold text-[#8E95A2] px-1 mb-2">
          Inicio y final del vídeo
        </h3>
        <div className="rounded-2xl bg-[#171A20] border border-white/7 px-4 py-3 space-y-3">
          {/* Intro Card */}
          <div>
            <ToggleRow
              label="Portada de entrada"
              checked={settings.introCard}
              onChange={(v) => onChange({ introCard: v })}
            />
            {settings.introCard && (
              <div className="space-y-2.5 pb-2 pt-1">
                <div>
                  <div className="flex items-center justify-between text-xs text-[#8E95A2] mb-1.5">
                    <span>Duración de entrada</span>
                    <span className="font-mono-num text-white/85">{settings.introDuration}s</span>
                  </div>
                  <div className="grid grid-cols-4 gap-1 p-1 rounded-full bg-[#101216] border border-white/6">
                    {[2.5, 4, 5.5, 7].map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => onChange({ introDuration: sec })}
                        className={`py-1 rounded-full text-xs font-semibold tabular-nums transition cursor-pointer ${
                          settings.introDuration === sec
                            ? 'bg-[#383D49] text-white'
                            : 'text-[#8E95A2] hover:text-white'
                        }`}
                      >
                        {sec}s
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  type="text"
                  value={settings.introSubtitle}
                  onChange={(e) => onChange({ introSubtitle: e.target.value })}
                  placeholder="Subtítulo inicial (opcional, ej. Mi aventura 2026)"
                  className="w-full px-3 py-2 rounded-xl bg-[#101216] border border-white/10 text-xs text-white placeholder-[#6A7180] focus:outline-none focus:border-white/30"
                />
              </div>
            )}
          </div>

          {/* Outro Card */}
          <div className="border-t border-white/7 pt-1">
            <ToggleRow
              label="Final «En resumen»"
              checked={settings.outroSummary}
              onChange={(v) => onChange({ outroSummary: v })}
            />
            {settings.outroSummary && (
              <div className="space-y-2.5 pb-1 pt-1">
                <div>
                  <div className="flex items-center justify-between text-xs text-[#8E95A2] mb-1.5">
                    <span>Duración de salida</span>
                    <span className="font-mono-num text-white/85">{settings.outroDuration}s</span>
                  </div>
                  <div className="grid grid-cols-4 gap-1 p-1 rounded-full bg-[#101216] border border-white/6">
                    {[3, 5, 7, 9].map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => onChange({ outroDuration: sec })}
                        className={`py-1 rounded-full text-xs font-semibold tabular-nums transition cursor-pointer ${
                          settings.outroDuration === sec
                            ? 'bg-[#383D49] text-white'
                            : 'text-[#8E95A2] hover:text-white'
                        }`}
                      >
                        {sec}s
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  type="text"
                  value={settings.outroSubtitle}
                  onChange={(e) => onChange({ outroSubtitle: e.target.value })}
                  placeholder="Mensaje de cierre (opcional, ej. ¡Hasta el próximo viaje!)"
                  className="w-full px-3 py-2 rounded-xl bg-[#101216] border border-white/10 text-xs text-white placeholder-[#6A7180] focus:outline-none focus:border-white/30"
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Background Music Group (synced preview + AAC muxed into exported MP4) */}
      <div>
        <h3 className="text-xs font-semibold text-[#8E95A2] px-1 mb-2">
          Música de fondo (MP4 con audio)
        </h3>
        <div className="rounded-2xl bg-[#171A20] border border-white/7 px-4 py-3.5 space-y-3">
          <input
            ref={audioInputRef}
            type="file"
            accept="audio/*"
            className="hidden"
            onChange={handleAudioUpload}
          />
          <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-[#101216] border border-white/6">
            {(
              [
                { id: 'none', label: 'Ninguna', name: 'Sin música' },
                { id: 'ambient-horizon', label: 'Horizonte', name: 'Horizonte (Ambient)' },
                { id: 'travel-pulse', label: 'Impulso', name: 'Impulso (Viaje)' },
              ] as Array<{ id: MusicPresetId; label: string; name: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() =>
                  onChangeMusic({
                    preset: opt.id,
                    name: opt.name,
                    volume: music.volume || 0.75,
                    customArrayBuffer: null,
                  })
                }
                className={`py-1.5 rounded-full text-xs font-semibold transition cursor-pointer ${
                  music.preset === opt.id
                    ? 'bg-[#383D49] text-white'
                    : 'text-[#8E95A2] hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => audioInputRef.current?.click()}
            className={`w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl border text-xs font-semibold transition cursor-pointer ${
              music.preset === 'custom'
                ? 'bg-white/12 border-white/25 text-white'
                : 'bg-[#101216] border-white/8 text-[#C4CAD5] hover:border-white/20'
            }`}
          >
            {music.preset === 'custom' ? (
              <>
                <Music className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="truncate">{music.name}</span>
              </>
            ) : (
              <>
                <Upload className="w-3.5 h-3.5 shrink-0" />
                <span>Subir música propia (.mp3, .wav, .m4a)</span>
              </>
            )}
          </button>

          {music.preset !== 'none' && (
            <div className="flex items-center gap-3 pt-1">
              <span className="text-xs text-[#8E95A2] shrink-0">Volumen</span>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={music.volume}
                onChange={(e) =>
                  onChangeMusic({ ...music, volume: parseFloat(e.target.value) })
                }
                className="studio-range flex-1"
                style={{
                  background: `linear-gradient(to right, #ffffff ${Math.round(
                    music.volume * 100
                  )}%, rgba(255,255,255,0.16) ${Math.round(music.volume * 100)}%)`,
                  height: '5px',
                  borderRadius: '9999px',
                }}
              />
              <span className="text-xs font-mono-num text-white/80 w-9 text-right">
                {Math.round(music.volume * 100)}%
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
