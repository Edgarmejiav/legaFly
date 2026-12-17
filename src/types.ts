export type MapStyleId =
  | 'graphite'
  | 'midnight'
  | 'light'
  | 'rose'
  | 'sage'
  | 'ocean'
  | 'nature'
  | 'satellite';

export type TransportMode =
  | 'plane-jet'
  | 'plane-jumbo'
  | 'car'
  | 'bus'
  | 'train'
  | 'boat';

export type AspectRatioId = '9:16' | '4:5' | '1:1' | '16:9';

export type CameraMode = 'cinematic' | 'top-down';

export type DistanceUnit = 'km' | 'mi';

export type RouteColorMode =
  | 'auto'
  | '#FFFFFF'
  | '#F43F5E'
  | '#3B82F6'
  | '#22C55E'
  | '#EAB308'
  | '#EF4444'
  | '#06B6D4'
  | string;

export interface TripStop {
  id: string;
  name: string;
  country: string;
  countryCode: string; // ISO2 uppercase e.g. 'ES', 'FR'
  countryNumericId?: string; // ISO 3166-1 numeric (3-digit string e.g. '724') matching world-atlas
  region?: string;
  lat: number;
  lng: number;
  dateLabel?: string; // e.g. '14 Feb'
  transportFromPrev: TransportMode; // transport used to arrive at this stop from previous
  photoUrl?: string; // optional data URL or object URL for stop memory card
}

export interface TripSettings {
  title: string;
  showTitle: boolean;
  mapStyle: MapStyleId;
  aspectRatio: AspectRatioId;
  pace: number; // 0.6 | 0.8 | 1 | 1.25 | 1.5 | 2 | 3
  introSpin: boolean;
  outroSummary: boolean;
  cameraMode: CameraMode;
  routeColor: RouteColorMode;
  showBorders: boolean;
  showVisitedPins: boolean;
  fadeFinishedRoutes: boolean;
  highlightCountries: boolean;
  showDistance: boolean;
  showCityLabels: boolean;
  showLegDistance: boolean;
  showFlags: boolean;
  distanceUnit: DistanceUnit;
  watermark: boolean;
}

export interface MapThemeConfig {
  id: MapStyleId;
  label: string;
  ocean: string;
  land: string;
  landHighlight: string;
  border: string;
  borderHighlight: string;
  atmosphere: string;
  atmosphereOpacity: number;
  defaultRouteColor: string;
  pinFill: string;
  pinStroke: string;
  vehicleColor: string;
  vehicleAccent: string;
  hudTextColor: string;
  hudPillBg: string;
  hudPillText: string;
  isDark: boolean;
  useSatellite?: boolean;
  swatchOcean: string;
  swatchLand: string;
}

export interface CityEntry {
  name: string;
  country: string;
  countryCode: string;
  countryNumericId: string;
  region?: string;
  iata?: string;
  lat: number;
  lng: number;
}

export interface LegMetrics {
  fromStop: TripStop;
  toStop: TripStop;
  distanceKm: number;
  transport: TransportMode;
  startTime: number;
  endTime: number;
  dwellEndTime: number;
}

export interface ExportOptions {
  resolution: '720p' | '1080p';
  fps: 30 | 60;
  format: 'mp4' | 'webm';
}
