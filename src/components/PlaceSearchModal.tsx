import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Building2, Loader2, MapPin, Plus, Search, X } from 'lucide-react';
import type { CityEntry } from '../types';
import {
  countryCodeToFlag,
  ISO2_TO_NUMERIC,
  POPULAR_CITIES,
} from '../data/cities';

interface PlaceSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectPlace: (place: CityEntry) => void;
  insertLabel?: string;
}

interface NominatimItem {
  display_name: string;
  lat: string;
  lon: string;
  name?: string;
  address?: {
    city?: string;
    town?: string;
    village?: string;
    municipality?: string;
    state?: string;
    country?: string;
    country_code?: string;
  };
}

export const PlaceSearchModal: React.FC<PlaceSearchModalProps> = ({
  isOpen,
  onClose,
  onSelectPlace,
  insertLabel,
}) => {
  const [query, setQuery] = useState('');
  const [remoteResults, setRemoteResults] = useState<CityEntry[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [recentlyAdded, setRecentlyAdded] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setRemoteResults([]);
      setRecentlyAdded(null);
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [isOpen]);

  // Fast local instant filtering over popular cities & airports
  const localResults = useMemo(() => {
    const q = query.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (!q) return POPULAR_CITIES.slice(0, 14);

    return POPULAR_CITIES.filter((c) => {
      const hay = `${c.name} ${c.country} ${c.region ?? ''} ${c.iata ?? ''}`
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      return hay.includes(q);
    }).slice(0, 12);
  }, [query]);

  // Debounced live OpenStreetMap Nominatim search for any place worldwide
  useEffect(() => {
    const trimmed = query.trim();
    if (!isOpen || trimmed.length < 3) {
      setRemoteResults([]);
      setIsSearching(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setIsSearching(true);
      try {
        const url = `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=6&accept-language=es&q=${encodeURIComponent(
          trimmed
        )}`;
        const res = await fetch(url, {
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) throw new Error('Geocoder unavailable');
        const data = (await res.json()) as NominatimItem[];

        const mapped: CityEntry[] = data
          .map((item): CityEntry | null => {
            const lat = parseFloat(item.lat);
            const lng = parseFloat(item.lon);
            if (Number.isNaN(lat) || Number.isNaN(lng)) return null;
            const cc = (item.address?.country_code || '').toUpperCase();
            const cityName =
              item.name ||
              item.address?.city ||
              item.address?.town ||
              item.address?.village ||
              item.address?.municipality ||
              item.display_name.split(',')[0].trim();
            const country = item.address?.country || cc || 'Mundo';
            const region = item.address?.state || '';
            return {
              name: cityName,
              country,
              countryCode: cc.length === 2 ? cc : 'UN',
              countryNumericId: ISO2_TO_NUMERIC[cc] || '',
              region,
              lat,
              lng,
            };
          })
          .filter((x): x is CityEntry => x !== null);

        // Deduplicate against local results by close proximity
        const deduped = mapped.filter(
          (rem) =>
            !localResults.some(
              (loc) =>
                Math.abs(loc.lat - rem.lat) < 0.25 && Math.abs(loc.lng - rem.lng) < 0.25
            )
        );
        setRemoteResults(deduped);
      } catch {
        setRemoteResults([]);
      } finally {
        setIsSearching(false);
      }
    }, 340);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, isOpen, localResults]);

  if (!isOpen) return null;

  const handleAdd = (place: CityEntry) => {
    onSelectPlace(place);
    setRecentlyAdded(place.name);
    setTimeout(() => setRecentlyAdded(null), 1100);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[460px] rounded-[24px] bg-[#14161B] border border-white/12 shadow-[0_24px_80px_rgba(0,0,0,0.75)] overflow-hidden flex flex-col max-h-[82vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header matching FlyCut Add Stop sheet */}
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-white/8">
          <div>
            <h2 className="text-[16px] font-bold text-white">
              {insertLabel || 'Añadir parada'}
            </h2>
            {recentlyAdded && (
              <p className="text-xs text-emerald-400 mt-0.5">
                Añadido: {recentlyAdded}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/16 text-sm font-semibold text-white transition cursor-pointer"
          >
            Listo
          </button>
        </div>

        {/* Search Input */}
        <div className="p-4 pb-2">
          <div className="relative flex items-center">
            <Search className="w-4 h-4 text-[#8E95A2] absolute left-3.5 pointer-events-none" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Busca ciudad, país o aeropuerto (ej. París, JFK)..."
              className="w-full pl-10 pr-9 py-2.5 rounded-2xl bg-[#1C1F26] border border-white/10 text-sm text-white placeholder-[#7A818E] focus:outline-none focus:border-white/30 transition"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-3 text-[#8E95A2] hover:text-white cursor-pointer"
                aria-label="Limpiar búsqueda"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Results List */}
        <div className="flex-1 overflow-y-auto studio-scroll px-4 pb-4 space-y-1.5">
          {localResults.length > 0 && (
            <div className="rounded-2xl bg-[#1A1D24] border border-white/6 divide-y divide-white/6 overflow-hidden">
              {localResults.map((place) => (
                <button
                  key={`${place.name}-${place.lat}-${place.lng}`}
                  type="button"
                  onClick={() => handleAdd(place)}
                  className="w-full flex items-center gap-3 px-3.5 py-3 hover:bg-white/6 active:bg-white/10 transition text-left cursor-pointer group"
                >
                  <div className="w-9 h-9 rounded-full bg-[#242832] flex items-center justify-center shrink-0 text-white/80">
                    <Building2 className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-white truncate">
                        {place.name}
                      </span>
                      {place.iata && (
                        <span className="text-[11px] font-mono-num px-1.5 py-0.5 rounded bg-white/8 text-[#A3AAB8]">
                          {place.iata}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[#8E95A2] truncate mt-0.5">
                      {countryCodeToFlag(place.countryCode)} {place.country}
                      {place.region ? ` · ${place.region}` : ''}
                    </div>
                  </div>
                  <div className="w-7 h-7 rounded-full flex items-center justify-center text-[#8E95A2] group-hover:text-white group-hover:bg-white/12 transition">
                    <Plus className="w-4 h-4" />
                  </div>
                </button>
              ))}
            </div>
          )}

          {/* Global OpenStreetMap results */}
          {(isSearching || remoteResults.length > 0) && (
            <div className="pt-2">
              <div className="flex items-center gap-2 px-1 pb-1.5 text-xs font-medium text-[#8E95A2]">
                {isSearching ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Buscando en el mapa mundial…</span>
                  </>
                ) : (
                  <span>Más lugares encontrados</span>
                )}
              </div>

              {remoteResults.length > 0 && (
                <div className="rounded-2xl bg-[#1A1D24] border border-white/6 divide-y divide-white/6 overflow-hidden">
                  {remoteResults.map((place, idx) => (
                    <button
                      key={`rem-${idx}-${place.lat}-${place.lng}`}
                      type="button"
                      onClick={() => handleAdd(place)}
                      className="w-full flex items-center gap-3 px-3.5 py-3 hover:bg-white/6 active:bg-white/10 transition text-left cursor-pointer group"
                    >
                      <div className="w-9 h-9 rounded-full bg-[#242832] flex items-center justify-center shrink-0 text-white/80">
                        <MapPin className="w-4 h-4" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-semibold text-white truncate">
                          {place.name}
                        </div>
                        <div className="text-xs text-[#8E95A2] truncate mt-0.5">
                          {countryCodeToFlag(place.countryCode)} {place.country}
                          {place.region ? ` · ${place.region}` : ''}
                        </div>
                      </div>
                      <div className="w-7 h-7 rounded-full flex items-center justify-center text-[#8E95A2] group-hover:text-white group-hover:bg-white/12 transition">
                        <Plus className="w-4 h-4" />
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {!isSearching && localResults.length === 0 && remoteResults.length === 0 && (
            <div className="py-10 text-center text-sm text-[#8E95A2]">
              No encontramos «{query}». Prueba con otra ciudad o código de aeropuerto.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
