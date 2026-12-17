import React, { useRef, useState } from 'react';
import {
  Bus,
  Car,
  Check,
  ChevronDown,
  Download,
  FileUp,
  GripVertical,
  ImagePlus,
  MessageSquareText,
  Plane,
  Plus,
  Route,
  Ship,
  Sparkles,
  TrainFront,
  Trash2,
  X,
} from 'lucide-react';
import type { DistanceUnit, TransportMode, TripStop } from '../types';
import { countryCodeToFlag, TRIP_PRESETS } from '../data/cities';
import { TRANSPORT_MODES } from '../data/themes';
import { formatDistance, haversineKm } from '../utils/geo';
import { computePathDistanceKm, isGroundTransport } from '../utils/routing';

interface StopsPanelProps {
  stops: TripStop[];
  distanceUnit: DistanceUnit;
  totalDistanceKm: number;
  onAddStopClick: (insertAtIndex?: number) => void;
  onUpdateStop: (id: string, patch: Partial<TripStop>) => void;
  onDeleteStop: (id: string) => void;
  onReorderStops: (fromIndex: number, toIndex: number) => void;
  onLoadPreset: (presetId: string) => void;
  onClearAll: () => void;
  onImportFile: (file: File) => void;
  onExportProject: () => void;
  importError?: string | null;
}

export function TransportIcon({
  mode,
  className = 'w-3.5 h-3.5',
}: {
  mode: TransportMode;
  className?: string;
}) {
  switch (mode) {
    case 'plane-jet':
    case 'plane-jumbo':
      return <Plane className={className} />;
    case 'car':
      return <Car className={className} />;
    case 'bus':
      return <Bus className={className} />;
    case 'train':
      return <TrainFront className={className} />;
    case 'boat':
      return <Ship className={className} />;
  }
}

export const StopsPanel: React.FC<StopsPanelProps> = ({
  stops,
  distanceUnit,
  totalDistanceKm,
  onAddStopClick,
  onUpdateStop,
  onDeleteStop,
  onReorderStops,
  onLoadPreset,
  onClearAll,
  onImportFile,
  onExportProject,
  importError,
}) => {
  const [openTransportForId, setOpenTransportForId] = useState<string | null>(null);
  const [openNoteForId, setOpenNoteForId] = useState<string | null>(null);
  const [showPresets, setShowPresets] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const photoTargetIdRef = useRef<string | null>(null);

  const handlePhotoClick = (stopId: string) => {
    photoTargetIdRef.current = stopId;
    photoInputRef.current?.click();
  };

  const handlePhotoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetId = photoTargetIdRef.current;
    if (!file || !targetId) return;

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onUpdateStop(targetId, { photoUrl: reader.result });
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  return (
    <div className="flex flex-col gap-3 pb-6">
      <input
        ref={photoInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handlePhotoFileChange}
      />
      <input
        ref={importInputRef}
        type="file"
        accept=".gpx,.kml,.json,.geojson"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onImportFile(f);
          e.target.value = '';
        }}
      />

      {/* Action Bar: + Añadir parada & Presets */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onAddStopClick()}
          className="flex-1 flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-full bg-white text-[#090A0C] text-sm font-bold hover:bg-white/90 active:scale-[0.99] transition cursor-pointer"
        >
          <Plus className="w-4 h-4 stroke-[2.5]" />
          <span>Añadir parada</span>
        </button>

        <div className="relative">
          <button
            type="button"
            onClick={() => setShowPresets((v) => !v)}
            className="flex items-center gap-1.5 py-2.5 px-3.5 rounded-full bg-[#1C1F26] border border-white/10 text-xs font-semibold text-white/90 hover:bg-[#242832] transition cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-white/75" />
            <span>Ejemplos</span>
          </button>

          {showPresets && (
            <>
              <div
                className="fixed inset-0 z-20"
                onClick={() => setShowPresets(false)}
              />
              <div className="absolute right-0 mt-2 w-56 rounded-2xl bg-[#1A1D24] border border-white/12 shadow-2xl p-1.5 z-30">
                {TRIP_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      onLoadPreset(preset.id);
                      setShowPresets(false);
                    }}
                    className="w-full text-left px-3 py-2 rounded-xl hover:bg-white/8 transition cursor-pointer"
                  >
                    <div className="text-sm font-semibold text-white">
                      {preset.name}
                    </div>
                    <div className="text-[11px] text-[#8E95A2]">
                      {preset.stops.length} paradas
                    </div>
                  </button>
                ))}
                <div className="border-t border-white/8 mt-1 pt-1 space-y-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setShowPresets(false);
                      importInputRef.current?.click();
                    }}
                    className="w-full flex items-center gap-2 text-left px-3 py-2 rounded-xl hover:bg-white/8 text-xs font-semibold text-white/90 transition cursor-pointer"
                  >
                    <FileUp className="w-3.5 h-3.5 text-[#9AA1AE]" />
                    <span>Importar GPX / KML / JSON</span>
                  </button>
                  {stops.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        onExportProject();
                        setShowPresets(false);
                      }}
                      className="w-full flex items-center gap-2 text-left px-3 py-2 rounded-xl hover:bg-white/8 text-xs font-semibold text-white/90 transition cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-[#9AA1AE]" />
                      <span>Guardar proyecto (.geojson)</span>
                    </button>
                  )}
                </div>
                {stops.length > 0 && (
                  <div className="border-t border-white/8 mt-1 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        onClearAll();
                        setShowPresets(false);
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl hover:bg-red-500/15 text-xs font-semibold text-red-400 transition cursor-pointer"
                    >
                      Vaciar itinerario
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Summary line */}
      <div className="flex items-center justify-between px-1 text-xs text-[#8E95A2]">
        <span className="tabular-nums">
          {stops.length} {stops.length === 1 ? 'parada' : 'paradas'}
        </span>
        {stops.length >= 2 && (
          <span className="tabular-nums text-white/75 font-medium">
            Total: {formatDistance(totalDistanceKm, distanceUnit)}
          </span>
        )}
      </div>

      {importError && (
        <div className="px-3 py-2 rounded-xl bg-red-500/15 border border-red-500/25 text-xs text-red-300">
          {importError}
        </div>
      )}

      {/* Empty State */}
      {stops.length === 0 && (
        <div className="rounded-2xl bg-[#171A20] border border-dashed border-white/12 p-6 text-center">
          <p className="text-sm font-semibold text-white">Tu itinerario está vacío</p>
          <p className="text-xs text-[#8E95A2] mt-1 leading-relaxed">
            Añade al menos dos destinos para generar tu animación sobre el globo 3D.
          </p>
        </div>
      )}

      {/* Reorderable Stops + Leg Transport Connectors */}
      <div className="flex flex-col">
        {stops.map((stop, idx) => {
          const nextStop = stops[idx + 1];
          const hasRealRoad = Boolean(
            nextStop &&
              isGroundTransport(nextStop.transportFromPrev) &&
              nextStop.roadPath &&
              nextStop.roadPath.length >= 2
          );
          const legDistKm = nextStop
            ? hasRealRoad
              ? computePathDistanceKm(nextStop.roadPath!)
              : haversineKm(stop.lat, stop.lng, nextStop.lat, nextStop.lng)
            : 0;
          const isDragOver = dragOverIndex === idx && dragIndex !== null && dragIndex !== idx;
          const noteExpanded = openNoteForId === stop.id || Boolean(stop.note?.trim());

          return (
            <React.Fragment key={stop.id}>
              {/* Stop Card */}
              <div
                draggable
                onDragStart={(e) => {
                  setDragIndex(idx);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverIndex(idx);
                }}
                onDragLeave={() => {
                  if (dragOverIndex === idx) setDragOverIndex(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragIndex !== null && dragIndex !== idx) {
                    onReorderStops(dragIndex, idx);
                  }
                  setDragIndex(null);
                  setDragOverIndex(null);
                }}
                onDragEnd={() => {
                  setDragIndex(null);
                  setDragOverIndex(null);
                }}
                className={`group flex items-center gap-2.5 px-3 py-2.5 rounded-2xl bg-[#181B21] border transition ${
                  isDragOver
                    ? 'border-white/50 bg-[#20242D]'
                    : 'border-white/7 hover:border-white/14'
                }`}
              >
                <span className="text-xs font-mono-num text-[#7A818E] w-4 text-center shrink-0">
                  {idx + 1}
                </span>

                <span className="text-xl leading-none shrink-0" aria-hidden="true">
                  {countryCodeToFlag(stop.countryCode)}
                </span>

                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-white truncate">
                    {stop.name}
                  </div>
                  <div className="text-xs text-[#8E95A2] truncate">{stop.country}</div>
                </div>

                {/* Inline Date Pill */}
                <input
                  type="text"
                  value={stop.dateLabel ?? ''}
                  onChange={(e) => onUpdateStop(stop.id, { dateLabel: e.target.value })}
                  placeholder="Fecha"
                  aria-label={`Fecha para ${stop.name}`}
                  className="w-[68px] text-center text-[11px] font-medium px-2 py-1 rounded-full bg-[#242832] text-white/90 placeholder-[#6F7684] border border-transparent focus:border-white/25 focus:outline-none transition shrink-0"
                />

                {/* Optional Note Toggle */}
                <button
                  type="button"
                  onClick={() =>
                    setOpenNoteForId((cur) => (cur === stop.id ? null : stop.id))
                  }
                  title="Añadir nota de recuerdo"
                  className={`w-7 h-7 rounded-lg flex items-center justify-center transition cursor-pointer shrink-0 ${
                    stop.note?.trim()
                      ? 'text-white bg-white/12'
                      : 'text-[#7A818E] hover:text-white hover:bg-white/8'
                  }`}
                >
                  <MessageSquareText className="w-3.5 h-3.5" />
                </button>

                {/* Optional Photo Attachment */}
                {stop.photoUrl ? (
                  <div className="relative shrink-0">
                    <img
                      src={stop.photoUrl}
                      alt={stop.name}
                      className="w-7 h-7 rounded-lg object-cover ring-1 ring-white/25"
                    />
                    <button
                      type="button"
                      onClick={() => onUpdateStop(stop.id, { photoUrl: undefined })}
                      title="Quitar foto"
                      className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-black text-white flex items-center justify-center ring-1 ring-white/30 cursor-pointer"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => handlePhotoClick(stop.id)}
                    title="Añadir foto de recuerdo a esta parada"
                    className="w-7 h-7 rounded-lg text-[#7A818E] hover:text-white hover:bg-white/8 flex items-center justify-center transition cursor-pointer shrink-0"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                  </button>
                )}

                {/* Delete */}
                <button
                  type="button"
                  onClick={() => onDeleteStop(stop.id)}
                  title={`Eliminar ${stop.name}`}
                  className="w-7 h-7 rounded-lg text-[#7A818E] hover:text-red-400 hover:bg-red-500/10 flex items-center justify-center transition cursor-pointer shrink-0 opacity-70 group-hover:opacity-100"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>

                {/* Drag Grip */}
                <div
                  className="text-[#5C6370] hover:text-white/70 cursor-grab active:cursor-grabbing shrink-0"
                  title="Arrastra para reordenar"
                >
                  <GripVertical className="w-4 h-4" />
                </div>
              </div>

              {/* Inline Stop Note Field */}
              {noteExpanded && (
                <div className="mt-1 px-2">
                  <input
                    type="text"
                    value={stop.note ?? ''}
                    onChange={(e) => onUpdateStop(stop.id, { note: e.target.value })}
                    onBlur={() => {
                      if (!stop.note?.trim()) setOpenNoteForId(null);
                    }}
                    maxLength={80}
                    placeholder="Nota breve para esta parada (aparece en el vídeo)..."
                    className="w-full px-3 py-1.5 rounded-xl bg-[#14171D] border border-white/8 text-xs text-white/90 placeholder-[#6F7684] focus:outline-none focus:border-white/25"
                  />
                </div>
              )}

              {/* Leg Connector Pill between stop[idx] and stop[idx+1] */}
              {nextStop && (
                <div className="relative flex items-center gap-2 pl-5 pr-1 py-1.5">
                  {/* Vertical connector line */}
                  <div className="w-px h-7 bg-white/14 ml-1 shrink-0" />

                  {/* Transport selector pill */}
                  <div className="relative flex-1 min-w-0">
                    <button
                      type="button"
                      onClick={() =>
                        setOpenTransportForId(
                          openTransportForId === nextStop.id ? null : nextStop.id
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#1C1F26] hover:bg-[#252933] border border-white/8 text-xs text-[#C4CAD5] transition max-w-full cursor-pointer"
                    >
                      <TransportIcon
                        mode={nextStop.transportFromPrev}
                        className="w-3.5 h-3.5 text-white shrink-0"
                      />
                      <span className="truncate">
                        → {nextStop.name} ·{' '}
                        <span className="tabular-nums text-[#8E95A2]">
                          {formatDistance(legDistKm, distanceUnit)}
                        </span>
                      </span>
                      {hasRealRoad && (
                        <span
                          title="Ruta real por carretera (OSRM)"
                          className="inline-flex items-center text-emerald-400 shrink-0"
                        >
                          <Route className="w-3 h-3" />
                        </span>
                      )}
                      <ChevronDown className="w-3 h-3 text-[#7A818E] shrink-0" />
                    </button>

                    {/* FlyCut-style Glass Vehicle Picker Menu */}
                    {openTransportForId === nextStop.id && (
                      <>
                        <div
                          className="fixed inset-0 z-20"
                          onClick={() => setOpenTransportForId(null)}
                        />
                        <div className="absolute left-0 mt-1.5 w-48 rounded-2xl bg-[#1D2028]/96 backdrop-blur-xl border border-white/14 shadow-[0_16px_48px_rgba(0,0,0,0.65)] py-1.5 z-30">
                          {TRANSPORT_MODES.map((tm) => {
                            const selected = nextStop.transportFromPrev === tm.id;
                            return (
                              <button
                                key={tm.id}
                                type="button"
                                onClick={() => {
                                  onUpdateStop(nextStop.id, {
                                    transportFromPrev: tm.id,
                                  });
                                  setOpenTransportForId(null);
                                }}
                                className="w-full flex items-center gap-2.5 px-3.5 py-2 text-sm text-white hover:bg-white/10 transition cursor-pointer"
                              >
                                <span className="w-4 flex items-center justify-center">
                                  {selected ? (
                                    <Check className="w-3.5 h-3.5 text-white" />
                                  ) : (
                                    <TransportIcon
                                      mode={tm.id}
                                      className="w-3.5 h-3.5 text-white/75"
                                    />
                                  )}
                                </span>
                                <span className={selected ? 'font-semibold' : 'text-white/85'}>
                                  {tm.label}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </>
                    )}
                  </div>

                  {/* Quick insert stop between these two */}
                  <button
                    type="button"
                    onClick={() => onAddStopClick(idx + 1)}
                    title={`Insertar parada entre ${stop.name} y ${nextStop.name}`}
                    className="w-6 h-6 rounded-full bg-[#1C1F26] hover:bg-white/16 border border-white/10 text-[#9AA1AE] hover:text-white flex items-center justify-center transition cursor-pointer shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
};
