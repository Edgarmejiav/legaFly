import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Plane } from 'lucide-react';
import type {
  AspectRatioId,
  CityEntry,
  MapStyleId,
  MusicTrackState,
  TransportMode,
  TripSettings,
  TripStop,
} from './types';
import { ASPECT_RATIOS } from './data/themes';
import { TRIP_PRESETS } from './data/cities';
import { buildTripTimeline } from './utils/timeline';
import { haversineKm } from './utils/geo';
import { fetchRealRoadPath, isGroundTransport } from './utils/routing';
import { buildProjectGeoJSON, importTripFromFile } from './utils/tripIO';
import { triggerDownload } from './engine/videoExporter';
import { prepareAudioBuffer } from './engine/audioEngine';
import { GlobeStage } from './components/GlobeStage';
import { StopsPanel } from './components/StopsPanel';
import { CustomizePanel } from './components/CustomizePanel';
import { PlaceSearchModal } from './components/PlaceSearchModal';
import { ExportModal } from './components/ExportModal';

const STORAGE_KEY = 'legafly:trip:v1';

const DEFAULT_SETTINGS: TripSettings = {
  title: '2026 Travel Recap',
  showTitle: true,
  introCard: true,
  introDuration: 4,
  introSubtitle: '',
  mapStyle: 'satellite',
  aspectRatio: '9:16',
  pace: 1.25,
  introSpin: true,
  outroSummary: true,
  outroDuration: 5,
  outroSubtitle: '',
  cameraMode: 'cinematic',
  routeStyle: 'solid',
  routeColor: 'auto',
  showBorders: true,
  showVisitedPins: true,
  fadeFinishedRoutes: false,
  highlightCountries: true,
  showDistance: true,
  showCityLabels: true,
  showLegDistance: true,
  showFlags: true,
  distanceUnit: 'km',
  watermark: true,
};

const DEFAULT_MUSIC: MusicTrackState = {
  preset: 'none',
  name: 'Sin música',
  volume: 0.75,
  customArrayBuffer: null,
};

function loadInitialState(): { stops: TripStop[]; settings: TripSettings } {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as {
        stops?: TripStop[];
        settings?: Partial<TripSettings>;
      };
      if (Array.isArray(parsed.stops) && parsed.stops.length > 0) {
        return {
          stops: parsed.stops,
          settings: { ...DEFAULT_SETTINGS, ...(parsed.settings ?? {}) },
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  return {
    stops: TRIP_PRESETS[0].stops,
    settings: DEFAULT_SETTINGS,
  };
}

function smartDefaultTransport(prevStop: TripStop | undefined, nextLat: number, nextLng: number): TransportMode {
  if (!prevStop) return 'plane-jet';
  const dist = haversineKm(prevStop.lat, prevStop.lng, nextLat, nextLng);
  if (dist < 350) return 'car';
  if (dist < 900) return 'train';
  if (dist > 4500) return 'plane-jumbo';
  return 'plane-jet';
}

export function App() {
  const initial = useMemo(() => loadInitialState(), []);
  const [stops, setStops] = useState<TripStop[]>(initial.stops);
  const [settings, setSettings] = useState<TripSettings>(initial.settings);
  const [music, setMusic] = useState<MusicTrackState>(DEFAULT_MUSIC);
  const [activeTab, setActiveTab] = useState<'stops' | 'customize'>('stops');

  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);

  const [searchOpen, setSearchOpen] = useState(false);
  const [insertAtIndex, setInsertAtIndex] = useState<number | undefined>(undefined);
  const [exportOpen, setExportOpen] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  const timeline = useMemo(
    () => buildTripTimeline(stops, settings),
    [stops, settings]
  );

  // Automatically fetch real highway/road geometry via OSRM for ground legs (car, bus, train)
  const groundLegsSig = useMemo(
    () =>
      stops
        .slice(1)
        .map((s, idx) => {
          const prev = stops[idx];
          return isGroundTransport(s.transportFromPrev) && !s.roadPath
            ? `${s.id}:${prev.lat.toFixed(3)},${prev.lng.toFixed(3)}->${s.lat.toFixed(3)},${s.lng.toFixed(3)}`
            : '';
        })
        .filter(Boolean)
        .join('|'),
    [stops]
  );

  useEffect(() => {
    if (!groundLegsSig) return;
    let cancelled = false;

    const resolveGroundLegs = async () => {
      const updates = new Map<string, Array<[number, number]>>();
      for (let i = 1; i < stops.length; i++) {
        const prev = stops[i - 1];
        const cur = stops[i];
        if (!isGroundTransport(cur.transportFromPrev) || cur.roadPath) continue;
        const path = await fetchRealRoadPath(prev.lat, prev.lng, cur.lat, cur.lng);
        if (cancelled) return;
        if (path && path.length >= 2) {
          updates.set(cur.id, path);
        }
      }
      if (!cancelled && updates.size > 0) {
        setStops((prev) =>
          prev.map((s) => (updates.has(s.id) ? { ...s, roadPath: updates.get(s.id) } : s))
        );
      }
    };

    void resolveGroundLegs();
    return () => {
      cancelled = true;
    };
  }, [groundLegsSig]);

  // Live preview audio playback synced with Play/Pause when background music is selected
  useEffect(() => {
    if (!isPlaying || music.preset === 'none') return;
    let cancelled = false;
    let ctx: AudioContext | null = null;
    let src: AudioBufferSourceNode | null = null;

    const startAudio = async () => {
      try {
        const buf = await prepareAudioBuffer(music, Math.max(4, timeline.totalDuration));
        if (cancelled || !buf) return;
        ctx = new AudioContext();
        src = ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        src.connect(ctx.destination);
        const offset = currentTime % buf.duration;
        src.start(0, offset);
      } catch {
        // Autoplay may be blocked until user interaction; ignore cleanly
      }
    };

    void startAudio();
    return () => {
      cancelled = true;
      try {
        src?.stop();
        void ctx?.close();
      } catch {
        // ignore
      }
    };
  }, [isPlaying, music, timeline.totalDuration]);

  // Clamp currentTime if timeline shrinks
  useEffect(() => {
    setCurrentTime((t) => Math.min(t, timeline.totalDuration));
  }, [timeline.totalDuration]);

  // Persist locally (omitting oversized photo data URLs if storage quota exceeded)
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ stops, settings }));
    } catch {
      try {
        const slimStops = stops.map(({ photoUrl: _p, ...rest }) => rest);
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ stops: slimStops, settings }));
      } catch {
        // ignore quota error
      }
    }
  }, [stops, settings]);

  // Spacebar toggles play/pause when not typing in an input
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || searchOpen || exportOpen) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      e.preventDefault();
      setIsPlaying((p) => !p);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [searchOpen, exportOpen]);

  const handleUpdateSettings = useCallback(
    (patch: Partial<TripSettings>) => {
      if (patch.pace !== undefined && patch.pace !== settings.pace) {
        const nextSettings = { ...settings, ...patch };
        const newTimeline = buildTripTimeline(stops, nextSettings);
        const rel = timeline.totalDuration > 0 ? currentTime / timeline.totalDuration : 0;
        setSettings(nextSettings);
        setCurrentTime(Math.min(newTimeline.totalDuration, rel * newTimeline.totalDuration));
        return;
      }
      setSettings((prev) => ({ ...prev, ...patch }));
    },
    [settings, stops, timeline.totalDuration, currentTime]
  );

  const handleChangePace = useCallback(
    (pace: number) => {
      handleUpdateSettings({ pace });
    },
    [handleUpdateSettings]
  );

  const handleSelectMapStyle = useCallback((mapStyle: MapStyleId) => {
    setSettings((prev) => ({ ...prev, mapStyle }));
  }, []);

  const handleOpenAddStop = useCallback((atIndex?: number) => {
    setInsertAtIndex(atIndex);
    setSearchOpen(true);
  }, []);

  const handleSelectPlace = useCallback(
    (place: CityEntry) => {
      setStops((prev) => {
        const targetIdx =
          insertAtIndex !== undefined
            ? Math.max(0, Math.min(prev.length, insertAtIndex))
            : prev.length;
        const prevStop = targetIdx > 0 ? prev[targetIdx - 1] : undefined;
        const newStop: TripStop = {
          id: `stop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: place.name,
          country: place.country,
          countryCode: place.countryCode,
          countryNumericId: place.countryNumericId,
          region: place.region,
          lat: place.lat,
          lng: place.lng,
          transportFromPrev: smartDefaultTransport(prevStop, place.lat, place.lng),
        };
        const next = [...prev];
        next.splice(targetIdx, 0, newStop);
        return next;
      });
      if (insertAtIndex !== undefined) {
        setInsertAtIndex((v) => (v !== undefined ? v + 1 : undefined));
      }
    },
    [insertAtIndex]
  );

  const handleUpdateStop = useCallback((id: string, patch: Partial<TripStop>) => {
    setStops((prev) =>
      prev.map((s) => {
        if (s.id !== id) return s;
        // Clear cached roadPath if transport switches away from ground mode
        const nextTransport = patch.transportFromPrev ?? s.transportFromPrev;
        const clearRoad =
          patch.transportFromPrev !== undefined && !isGroundTransport(nextTransport);
        return { ...s, ...patch, ...(clearRoad ? { roadPath: undefined } : {}) };
      })
    );
  }, []);

  const handleDeleteStop = useCallback((id: string) => {
    setStops((prev) => {
      const idx = prev.findIndex((s) => s.id === id);
      const next = prev.filter((s) => s.id !== id);
      // Invalidate roadPath of the stop that now follows a different predecessor
      if (idx >= 0 && next[idx]) {
        next[idx] = { ...next[idx], roadPath: undefined };
      }
      return next;
    });
  }, []);

  const handleReorderStops = useCallback((fromIndex: number, toIndex: number) => {
    setStops((prev) => {
      const next = prev.map((s) => ({ ...s, roadPath: undefined }));
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  }, []);

  const handleImportParsedStops = useCallback((parsed: TripStop[], replace: boolean) => {
    setStops((prev) => (replace ? parsed : [...prev, ...parsed]));
    if (replace) {
      setCurrentTime(0);
      setIsPlaying(true);
    }
  }, []);

  const handleImportFile = useCallback(async (file: File) => {
    setImportError(null);
    try {
      const res = await importTripFromFile(file);
      setStops(res.stops);
      if (res.settings) {
        setSettings((prev) => ({ ...prev, ...res.settings }));
      } else if (res.title) {
        setSettings((prev) => ({ ...prev, title: res.title! }));
      }
      setCurrentTime(0);
      setIsPlaying(true);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'No se pudo importar el archivo.');
    }
  }, []);

  const handleExportProject = useCallback(() => {
    const blob = buildProjectGeoJSON(stops, settings);
    const slug = (settings.title || 'legafly-viaje')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    triggerDownload(blob, `${slug || 'legafly-viaje'}.legafly.geojson`);
  }, [stops, settings]);

  const handleLoadPreset = useCallback((presetId: string) => {
    const preset = TRIP_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setStops(preset.stops.map((s) => ({ ...s })));
    setSettings((prev) => ({ ...prev, title: preset.title }));
    setCurrentTime(0);
    setIsPlaying(true);
  }, []);

  const handleClearAll = useCallback(() => {
    setStops([]);
    setCurrentTime(0);
    setIsPlaying(false);
  }, []);

  const handleOpenExport = useCallback(() => {
    setIsPlaying(false);
    setExportOpen(true);
  }, []);

  const handleRestart = useCallback(() => {
    setCurrentTime(0);
    setIsPlaying(true);
  }, []);

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#090A0C] text-[#F5F6F8]">
      {/* Studio Top Bar */}
      <header className="shrink-0 h-14 px-4 sm:px-5 border-b border-white/8 bg-[#0E1014]/90 backdrop-blur-md flex items-center justify-between gap-3 z-20">
        {/* Brand */}
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="w-8 h-8 rounded-[10px] bg-white text-[#090A0C] flex items-center justify-center shadow-sm">
            <Plane className="w-4 h-4 -rotate-45 fill-current" />
          </div>
          <span className="font-extrabold tracking-tight text-[15px] text-white hidden sm:inline">
            LegaFly
          </span>
        </div>

        {/* Inline Editable Trip Title */}
        <div className="flex-1 max-w-sm flex justify-center min-w-0">
          <input
            type="text"
            value={settings.title}
            onChange={(e) => handleUpdateSettings({ title: e.target.value })}
            aria-label="Título del viaje"
            placeholder="Título del viaje"
            className="w-full max-w-[260px] text-center bg-transparent hover:bg-white/5 focus:bg-white/8 text-sm sm:text-[15px] font-bold text-white px-3 py-1.5 rounded-full focus:outline-none focus:ring-1 focus:ring-white/25 transition truncate"
          />
        </div>

        {/* Right Controls: Quick Aspect Ratio + Export CTA */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden md:inline-flex items-center p-0.5 rounded-full bg-[#171A21] border border-white/8">
            {(Object.keys(ASPECT_RATIOS) as AspectRatioId[]).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => handleUpdateSettings({ aspectRatio: r })}
                className={`px-2.5 py-1 rounded-full text-xs font-semibold tabular-nums transition cursor-pointer ${
                  settings.aspectRatio === r
                    ? 'bg-white/16 text-white'
                    : 'text-[#8E95A2] hover:text-white'
                }`}
              >
                {r}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleOpenExport}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white text-[#090A0C] text-sm font-bold hover:bg-white/90 active:scale-95 transition shadow-sm cursor-pointer"
          >
            <Download className="w-4 h-4 stroke-[2.4]" />
            <span>Exportar</span>
          </button>
        </div>
      </header>

      {/* Main Two-Column Studio Workspace */}
      <main className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Left / Top: 3D Globe Preview Stage */}
        <section className="flex-1 min-h-[52vh] lg:min-h-0 flex flex-col overflow-hidden">
          <GlobeStage
            stops={stops}
            settings={settings}
            timeline={timeline}
            currentTime={currentTime}
            isPlaying={isPlaying}
            onTimeChange={setCurrentTime}
            onTogglePlay={() => setIsPlaying((p) => !p)}
            onRestart={handleRestart}
            onSelectMapStyle={handleSelectMapStyle}
            onChangePace={handleChangePace}
          />
        </section>

        {/* Right / Bottom: FlyCut Inspector Panel (Paradas | Personalizar) */}
        <aside className="w-full lg:w-[392px] xl:w-[416px] shrink-0 border-t lg:border-t-0 lg:border-l border-white/8 bg-[#111318] flex flex-col min-h-0 max-h-[46vh] lg:max-h-none">
          {/* Segmented Tabs matching FlyCut iOS */}
          <div className="shrink-0 p-3.5 pb-2.5">
            <div className="grid grid-cols-2 p-1 rounded-full bg-[#191C23] border border-white/7">
              <button
                type="button"
                onClick={() => setActiveTab('stops')}
                className={`py-2 rounded-full text-sm font-bold transition cursor-pointer ${
                  activeTab === 'stops'
                    ? 'bg-white text-[#090A0C] shadow-sm'
                    : 'text-[#9AA1AE] hover:text-white'
                }`}
              >
                Paradas
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('customize')}
                className={`py-2 rounded-full text-sm font-bold transition cursor-pointer ${
                  activeTab === 'customize'
                    ? 'bg-white text-[#090A0C] shadow-sm'
                    : 'text-[#9AA1AE] hover:text-white'
                }`}
              >
                Personalizar
              </button>
            </div>
          </div>

          {/* Scrollable Tab Content */}
          <div className="flex-1 min-h-0 overflow-y-auto studio-scroll px-3.5 pt-1">
            {activeTab === 'stops' ? (
              <StopsPanel
                stops={stops}
                distanceUnit={settings.distanceUnit}
                totalDistanceKm={timeline.totalDistanceKm}
                onAddStopClick={handleOpenAddStop}
                onUpdateStop={handleUpdateStop}
                onDeleteStop={handleDeleteStop}
                onReorderStops={handleReorderStops}
                onLoadPreset={handleLoadPreset}
                onClearAll={handleClearAll}
                onImportFile={handleImportFile}
                onExportProject={handleExportProject}
                importError={importError}
              />
            ) : (
              <CustomizePanel
                settings={settings}
                music={music}
                totalDurationSec={timeline.totalDuration}
                onChange={handleUpdateSettings}
                onChangeMusic={setMusic}
              />
            )}
          </div>
        </aside>
      </main>

      {/* Add Place Search Sheet */}
      <PlaceSearchModal
        isOpen={searchOpen}
        onClose={() => {
          setSearchOpen(false);
          setInsertAtIndex(undefined);
        }}
        onSelectPlace={handleSelectPlace}
        onImportParsedStops={handleImportParsedStops}
        insertLabel={
          insertAtIndex !== undefined ? 'Insertar parada intermedia' : 'Añadir parada'
        }
      />

      {/* Export Video / Poster / Caption Modal */}
      <ExportModal
        isOpen={exportOpen}
        onClose={() => setExportOpen(false)}
        stops={stops}
        settings={settings}
        timeline={timeline}
        currentTime={currentTime}
        music={music}
      />
    </div>
  );
}

export default App;
