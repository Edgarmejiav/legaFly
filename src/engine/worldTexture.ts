import * as THREE from 'three';
import * as topojson from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import countriesAtlas from 'world-atlas/countries-50m.json';
import type { MapThemeConfig } from '../types';

interface CountryFeature {
  id: string;
  polygons: number[][][][];
}

let cachedFeatures: CountryFeature[] | null = null;
let satelliteImage: HTMLImageElement | null = null;
let satelliteLoadingPromise: Promise<HTMLImageElement | null> | null = null;

function padNumericId(id: string | number | undefined): string {
  if (id === undefined || id === null) return '';
  return String(id).padStart(3, '0');
}

export function getCountryFeatures(): CountryFeature[] {
  if (cachedFeatures) return cachedFeatures;

  const topo = countriesAtlas as unknown as Topology<{
    countries: GeometryCollection;
  }>;
  const geo = topojson.feature(topo, topo.objects.countries);

  const features: CountryFeature[] = [];
  if (geo.type === 'FeatureCollection') {
    for (const feat of geo.features) {
      const id = padNumericId(feat.id as string | number | undefined);
      const geom = feat.geometry;
      if (!geom) continue;
      if (geom.type === 'Polygon') {
        features.push({ id, polygons: [geom.coordinates as number[][][]] });
      } else if (geom.type === 'MultiPolygon') {
        features.push({ id, polygons: geom.coordinates as number[][][][] });
      }
    }
  }
  cachedFeatures = features;
  return features;
}

export function loadSatelliteImage(): Promise<HTMLImageElement | null> {
  if (satelliteImage) return Promise.resolve(satelliteImage);
  if (satelliteLoadingPromise) return satelliteLoadingPromise;

  satelliteLoadingPromise = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      satelliteImage = img;
      resolve(img);
    };
    img.onerror = () => {
      resolve(null);
    };
    const baseUrl = import.meta.env.BASE_URL || '/';
    img.src = `${baseUrl}textures/earth-satellite.jpg`;
  });

  return satelliteLoadingPromise;
}

function buildPath2DForPolygons(
  polygons: number[][][][],
  width: number,
  height: number
): Path2D {
  const path = new Path2D();
  for (const poly of polygons) {
    for (const ring of poly) {
      if (ring.length < 2) continue;
      let prevLng = ring[0][0];
      let x = ((prevLng + 180) / 360) * width;
      let y = ((90 - ring[0][1]) / 180) * height;
      path.moveTo(x, y);

      for (let i = 1; i < ring.length; i++) {
        const lng = ring[i][0];
        const lat = ring[i][1];
        x = ((lng + 180) / 360) * width;
        y = ((90 - lat) / 180) * height;

        if (Math.abs(lng - prevLng) > 180) {
          path.moveTo(x, y);
        } else {
          path.lineTo(x, y);
        }
        prevLng = lng;
      }
    }
  }
  return path;
}

// Pre-cached Path2D per country at texture resolution for instant (<2ms) country highlights
let cachedPathsDim = '';
let cachedPathsById: Map<string, Path2D[]> | null = null;
let cachedAllLandPath: Path2D | null = null;

function getCachedPaths(width: number, height: number) {
  const dimKey = `${width}x${height}`;
  if (cachedPathsDim === dimKey && cachedPathsById && cachedAllLandPath) {
    return { byId: cachedPathsById, allLand: cachedAllLandPath };
  }

  const features = getCountryFeatures();
  const byId = new Map<string, Path2D[]>();
  const allLand = new Path2D();

  for (const feat of features) {
    const p = buildPath2DForPolygons(feat.polygons, width, height);
    allLand.addPath(p);
    const list = byId.get(feat.id);
    if (list) list.push(p);
    else byId.set(feat.id, [p]);
  }

  cachedPathsDim = dimKey;
  cachedPathsById = byId;
  cachedAllLandPath = allLand;
  return { byId, allLand };
}

export class GlobeTextureManager {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private baseCanvas: HTMLCanvasElement;
  private baseCtx: CanvasRenderingContext2D;
  public texture: THREE.CanvasTexture;

  private lastBaseKey = '';
  private lastFullKey = '';
  // 2048x1024 with pre-cached Path2D uploads 4x faster to GPU (zero frame hitch on stop arrival!)
  private width = 2048;
  private height = 1024;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.width;
    this.canvas.height = this.height;
    this.ctx = this.canvas.getContext('2d')!;

    this.baseCanvas = document.createElement('canvas');
    this.baseCanvas.width = this.width;
    this.baseCanvas.height = this.height;
    this.baseCtx = this.baseCanvas.getContext('2d')!;

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 16;
    this.texture.generateMipmaps = true;
    this.texture.minFilter = THREE.LinearMipmapLinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.wrapS = THREE.RepeatWrapping;
    this.texture.wrapT = THREE.ClampToEdgeWrapping;
  }

  public update(
    theme: MapThemeConfig,
    showBorders: boolean,
    highlightCountries: boolean,
    visitedCountryIds: string[]
  ): boolean {
    const hasSat = Boolean(theme.useSatellite && satelliteImage);
    const baseKey = `${theme.id}|${showBorders}|${hasSat}`;

    const sortedVisited = highlightCountries
      ? [...visitedCountryIds].sort().join(',')
      : '';
    const fullKey = `${baseKey}|${sortedVisited}`;

    if (fullKey === this.lastFullKey) {
      return false;
    }

    const { byId, allLand } = getCachedPaths(this.width, this.height);

    // Re-render base layer only if theme / border toggle / satellite image changed
    if (baseKey !== this.lastBaseKey) {
      this.renderBase(theme, showBorders, allLand);
      this.lastBaseKey = baseKey;
    }

    // Fast blit of cached base + O(visited) pre-built Path2D highlights
    this.ctx.drawImage(this.baseCanvas, 0, 0);

    if (highlightCountries && visitedCountryIds.length > 0) {
      const visitedSet = new Set(visitedCountryIds.map(padNumericId));
      this.ctx.save();
      this.ctx.fillStyle = theme.landHighlight;
      this.ctx.strokeStyle = theme.borderHighlight;
      this.ctx.lineWidth = theme.useSatellite ? 0.65 : 0.6;
      this.ctx.lineJoin = 'round';

      for (const id of visitedSet) {
        const paths = byId.get(id);
        if (!paths) continue;
        for (const p of paths) {
          this.ctx.fill(p, 'evenodd');
          this.ctx.stroke(p);
        }
      }
      this.ctx.restore();
    }

    this.texture.needsUpdate = true;
    this.lastFullKey = fullKey;
    return true;
  }

  private renderBase(
    theme: MapThemeConfig,
    showBorders: boolean,
    allLand: Path2D
  ) {
    const ctx = this.baseCtx;
    const w = this.width;
    const h = this.height;

    if (theme.useSatellite && satelliteImage) {
      ctx.drawImage(satelliteImage, 0, 0, w, h);
      ctx.fillStyle = 'rgba(6, 16, 32, 0.08)';
      ctx.fillRect(0, 0, w, h);
    } else {
      ctx.fillStyle = theme.ocean;
      ctx.fillRect(0, 0, w, h);

      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, 'rgba(0,0,0,0.10)');
      grad.addColorStop(0.5, 'rgba(255,255,255,0.025)');
      grad.addColorStop(1, 'rgba(0,0,0,0.12)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      ctx.fillStyle = theme.land;
      ctx.fill(allLand, 'evenodd');
    }

    if (showBorders) {
      ctx.save();
      ctx.strokeStyle = theme.border;
      ctx.lineWidth = theme.useSatellite ? 0.5 : 0.45;
      ctx.lineJoin = 'round';
      ctx.stroke(allLand);
      ctx.restore();
    }
  }

  public dispose() {
    this.texture.dispose();
  }
}
