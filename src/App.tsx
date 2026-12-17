import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Plane } from 'lucide-react';
import type {
  AspectRatioId,
  CityEntry,
  MapStyleId,
  TransportMode,
  TripSettings,
  TripStop,
} from './types';
import { ASPECT_RATIOS } from './data/themes';
import { TRIP_PRESETS } from './data/cities';
import { buildTripTimeline } from './utils/timeline';
import { haversineKm } from './utils/geo';
import { GlobeStage } from './components/GlobeStage';
import { StopsPanel } from './components/StopsPanel';
import { CustomizePanel } from './components/CustomizePanel';
import { PlaceSearchModal } from './components/PlaceSearchModal';
import { ExportModal } from './components/ExportModal';

const STORAGE_KEY = 'legafly:trip:v1';

const DEFAULT_SETTINGS: TripSettings = {
  title: '2026 Travel Recap',
  showTitle: true,
  mapStyle: 'satellite',
  aspectRatio: '9:16',
  pace: 1.25,
  introSpin: true,
  outroSummary: true,
  cameraMode: 'cinematic',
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
  const [activeTab, setActiveTab] = useState<'stops' | 'customize'>('stops');

  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);

  const [searchOpen, setSearchOpen] = useState(false);
  const [insertAtIndex, setInsertAtIndex] = useState<number | undefined>(undefined);
  const [exportOpen, setExportOpen] = useState(false);

  const timeline = useMemo(
    () => buildTripTimeline(stops, settings),
    [stops, settings]
  );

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
    setStops((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  }, []);

  const handleDeleteStop = useCallback((id: string) => {
    setStops((prev) => prev.filter((s) => s.id !== id));
  }, []);

  const handleReorderStops = useCallback((fromIndex: number, toIndex: number) => {
    setStops((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  }, []);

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
              />
            ) : (
              <CustomizePanel
                settings={settings}
                totalDurationSec={timeline.totalDuration}
                onChange={handleUpdateSettings}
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
      />
    </div>
  );
}

export default App;
