import * as THREE from 'three';
import type { MapThemeConfig, RouteStyleId, TransportMode, TripSettings, TripStop } from '../types';
import { MAP_THEMES } from '../data/themes';
import { GLOBE_RADIUS, latLngToVector3 } from '../utils/geo';
import { sampleLeg3DPoints } from '../utils/routing';
import type { PlaybackFrameState, TripTimeline } from '../utils/timeline';
import { GlobeTextureManager, loadSatelliteImage } from './worldTexture';
import { createVehicleMesh } from './vehicles';
import { drawHudOverlay, type ProjectedLabelPoint } from './hudRenderer';

interface RouteVisual {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  glowMesh?: THREE.Mesh;
  glowMaterial?: THREE.MeshBasicMaterial;
  totalIndices: number;
  glowTotalIndices: number;
}

interface PinVisual {
  group: THREE.Group;
  innerMat: THREE.MeshBasicMaterial;
  outerMat: THREE.MeshBasicMaterial;
  stopIndex: number;
  basePos: THREE.Vector3;
}

function createDashedAlphaTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 8;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, 64, 8);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, 38, 8);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(24, 1);
  return tex;
}

export class GlobeEngine {
  public readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private textureManager: GlobeTextureManager;

  private globeMesh: THREE.Mesh;
  private globeMaterial: THREE.MeshStandardMaterial;
  private bumpTexture: THREE.Texture | null = null;
  private atmosphereMesh: THREE.Mesh;
  private atmosphereUniforms: {
    uColor: { value: THREE.Color };
    uOpacity: { value: number };
  };
  private starField: THREE.Points;

  private routesGroup: THREE.Group;
  private routeVisuals: RouteVisual[] = [];
  private dashedAlphaTex: THREE.CanvasTexture;
  private pinsGroup: THREE.Group;
  private pinVisuals: PinVisual[] = [];
  private pulseRingMesh: THREE.Mesh;
  private pulseRingMat: THREE.MeshBasicMaterial;

  private vehiclesGroup: THREE.Group;
  private vehiclePool = new Map<TransportMode, THREE.Group>();
  private vehicleThemeKey = '';

  private currentStopsKey = '';
  private currentRouteColor = '';
  private currentRouteStyle: RouteStyleId = 'solid';
  private currentThemeId = '';

  private tmpMat4 = new THREE.Matrix4();
  private tmpRight = new THREE.Vector3();
  private tmpUp = new THREE.Vector3();
  private tmpFwd = new THREE.Vector3();
  private tmpProj = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#070A10');

    this.camera = new THREE.PerspectiveCamera(40, 9 / 16, 1, 2000);
    this.camera.position.set(0, 0, 280);

    const ambient = new THREE.AmbientLight('#FFFFFF', 1.65);
    this.scene.add(ambient);

    const keyLight = new THREE.DirectionalLight('#FFFFFF', 1.35);
    keyLight.position.set(220, 180, 260);
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#93C5FD', 0.55);
    rimLight.position.set(-240, -120, -180);
    this.scene.add(rimLight);

    // Globe sphere
    this.textureManager = new GlobeTextureManager();
    this.globeMaterial = new THREE.MeshStandardMaterial({
      map: this.textureManager.texture,
      roughness: 0.88,
      metalness: 0.04,
    });
    const globeGeo = new THREE.SphereGeometry(GLOBE_RADIUS, 96, 64);
    this.globeMesh = new THREE.Mesh(globeGeo, this.globeMaterial);
    this.scene.add(this.globeMesh);

    const baseUrl = import.meta.env.BASE_URL || '/';
    const texLoader = new THREE.TextureLoader();
    texLoader.load(`${baseUrl}textures/earth-bump.png`, (tex) => {
      this.bumpTexture = tex;
      if (this.currentThemeId === 'satellite') {
        this.globeMaterial.bumpMap = tex;
        this.globeMaterial.bumpScale = 1.1;
        this.globeMaterial.needsUpdate = true;
      }
    });
    void loadSatelliteImage();

    // Fresnel atmosphere halo
    this.atmosphereUniforms = {
      uColor: { value: new THREE.Color('#4A9BFF') },
      uOpacity: { value: 0.28 },
    };
    const atmosMat = new THREE.ShaderMaterial({
      uniforms: this.atmosphereUniforms,
      vertexShader: `
        varying vec3 vNormal;
        void main() {
          vNormal = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec3 vNormal;
        void main() {
          float intensity = pow(0.68 - dot(vNormal, vec3(0.0, 0.0, 1.0)), 3.2);
          gl_FragColor = vec4(uColor, clamp(intensity, 0.0, 1.0) * uOpacity * 2.2);
        }
      `,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
    });
    const atmosGeo = new THREE.SphereGeometry(GLOBE_RADIUS * 1.065, 64, 48);
    this.atmosphereMesh = new THREE.Mesh(atmosGeo, atmosMat);
    this.scene.add(this.atmosphereMesh);

    // Subtle deep-space starfield
    const starCount = 900;
    const starPositions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const r = 680 + Math.random() * 420;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPositions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      starPositions[i * 3 + 2] = r * Math.cos(phi);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    const starMat = new THREE.PointsMaterial({
      color: '#CBD5E1',
      size: 1.8,
      transparent: true,
      opacity: 0.42,
      sizeAttenuation: true,
    });
    this.starField = new THREE.Points(starGeo, starMat);
    this.scene.add(this.starField);

    // Arrival pulse ripple ring (inspired by TripTrail arrival feedback)
    const ringGeo = new THREE.RingGeometry(0.9, 1.35, 36);
    this.pulseRingMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#FFFFFF'),
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.pulseRingMesh = new THREE.Mesh(ringGeo, this.pulseRingMat);
    this.pulseRingMesh.visible = false;
    this.scene.add(this.pulseRingMesh);

    this.dashedAlphaTex = createDashedAlphaTexture();

    this.routesGroup = new THREE.Group();
    this.pinsGroup = new THREE.Group();
    this.vehiclesGroup = new THREE.Group();
    this.scene.add(this.routesGroup);
    this.scene.add(this.pinsGroup);
    this.scene.add(this.vehiclesGroup);
  }

  public setSize(width: number, height: number, pixelRatio?: number) {
    if (pixelRatio !== undefined) {
      this.renderer.setPixelRatio(pixelRatio);
    }
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  private resolveRouteColor(settings: TripSettings, theme: MapThemeConfig): string {
    return settings.routeColor === 'auto' ? theme.defaultRouteColor : settings.routeColor;
  }

  private rebuildStopsAndRoutes(stops: TripStop[], settings: TripSettings, theme: MapThemeConfig) {
    const routeColorHex = this.resolveRouteColor(settings, theme);
    const routeStyle = settings.routeStyle || 'solid';
    const stopsKey = stops
      .map(
        (s) =>
          `${s.id}:${s.lat.toFixed(4)},${s.lng.toFixed(4)}:${s.transportFromPrev}:${
            s.roadPath ? s.roadPath.length : 0
          }`
      )
      .join('|') + `::${routeStyle}`;

    if (stopsKey !== this.currentStopsKey) {
      for (const rv of this.routeVisuals) {
        rv.mesh.geometry.dispose();
        rv.material.dispose();
        this.routesGroup.remove(rv.mesh);
        if (rv.glowMesh && rv.glowMaterial) {
          rv.glowMesh.geometry.dispose();
          rv.glowMaterial.dispose();
          this.routesGroup.remove(rv.glowMesh);
        }
      }
      this.routeVisuals = [];

      for (const pv of this.pinVisuals) {
        pv.group.traverse((obj) => {
          if (obj instanceof THREE.Mesh) obj.geometry.dispose();
        });
        pv.innerMat.dispose();
        pv.outerMat.dispose();
        this.pinsGroup.remove(pv.group);
      }
      this.pinVisuals = [];

      const radialSegments = 8;
      for (let i = 1; i < stops.length; i++) {
        const from = stops[i - 1];
        const to = stops[i];
        const pts = sampleLeg3DPoints(
          from.lat,
          from.lng,
          to.lat,
          to.lng,
          to.transportFromPrev,
          to.roadPath,
          76
        );
        const curve = new THREE.CatmullRomCurve3(pts);
        const tubularSegments = Math.max(80, Math.min(140, pts.length));
        const isAir =
          to.transportFromPrev === 'plane-jet' || to.transportFromPrev === 'plane-jumbo';
        const radius = isAir ? 0.2 : 0.165;
        const tubeGeo = new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, false);
        const totalIndices = tubeGeo.index ? tubeGeo.index.count : tubeGeo.attributes.position.count;
        tubeGeo.setDrawRange(0, 0);

        const mat = new THREE.MeshBasicMaterial({
          color: new THREE.Color(routeColorHex),
          transparent: true,
          opacity: 1,
          alphaMap: routeStyle === 'dashed' ? this.dashedAlphaTex : null,
        });
        const mesh = new THREE.Mesh(tubeGeo, mat);
        this.routesGroup.add(mesh);

        let glowMesh: THREE.Mesh | undefined;
        let glowMaterial: THREE.MeshBasicMaterial | undefined;
        let glowTotalIndices = 0;

        if (routeStyle === 'glow') {
          const glowGeo = new THREE.TubeGeometry(
            curve,
            tubularSegments,
            radius * 2.55,
            radialSegments,
            false
          );
          glowTotalIndices = glowGeo.index
            ? glowGeo.index.count
            : glowGeo.attributes.position.count;
          glowGeo.setDrawRange(0, 0);
          glowMaterial = new THREE.MeshBasicMaterial({
            color: new THREE.Color(routeColorHex),
            transparent: true,
            opacity: 0.26,
            depthWrite: false,
            blending: theme.isDark ? THREE.AdditiveBlending : THREE.NormalBlending,
          });
          glowMesh = new THREE.Mesh(glowGeo, glowMaterial);
          this.routesGroup.add(glowMesh);
        }

        this.routeVisuals.push({
          mesh,
          material: mat,
          glowMesh,
          glowMaterial,
          totalIndices,
          glowTotalIndices,
        });
      }

      for (let i = 0; i < stops.length; i++) {
        const stop = stops[i];
        const group = new THREE.Group();
        const pos = latLngToVector3(stop.lat, stop.lng, GLOBE_RADIUS + 0.55);
        group.position.copy(pos);

        const normal = pos.clone().normalize();
        const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
        group.quaternion.copy(quat);

        const outerGeo = new THREE.CircleGeometry(0.86, 24);
        const outerMat = new THREE.MeshBasicMaterial({
          color: new THREE.Color(theme.pinStroke),
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.92,
        });
        const outer = new THREE.Mesh(outerGeo, outerMat);
        group.add(outer);

        const innerGeo = new THREE.CircleGeometry(0.58, 24);
        const innerMat = new THREE.MeshBasicMaterial({
          color: new THREE.Color(routeColorHex),
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 1,
        });
        const inner = new THREE.Mesh(innerGeo, innerMat);
        inner.position.z = 0.08;
        group.add(inner);

        this.pinsGroup.add(group);
        this.pinVisuals.push({
          group,
          innerMat,
          outerMat,
          stopIndex: i,
          basePos: pos,
        });
      }

      this.currentStopsKey = stopsKey;
      this.currentRouteColor = routeColorHex;
      this.currentRouteStyle = routeStyle;
    }

    if (
      routeColorHex !== this.currentRouteColor ||
      theme.id !== this.currentThemeId ||
      routeStyle !== this.currentRouteStyle
    ) {
      const col = new THREE.Color(routeColorHex);
      const strokeCol = new THREE.Color(theme.pinStroke);
      for (const rv of this.routeVisuals) {
        rv.material.color.copy(col);
        if (rv.glowMaterial) rv.glowMaterial.color.copy(col);
      }
      for (const pv of this.pinVisuals) {
        pv.innerMat.color.copy(col);
        pv.outerMat.color.copy(strokeCol);
      }
      this.pulseRingMat.color.copy(col);
      this.currentRouteColor = routeColorHex;
      this.currentRouteStyle = routeStyle;
    }
  }

  private ensureVehiclePool(theme: MapThemeConfig) {
    const key = `${theme.vehicleColor}|${theme.vehicleAccent}`;
    if (key === this.vehicleThemeKey) return;

    for (const mesh of this.vehiclePool.values()) {
      mesh.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
      this.vehiclesGroup.remove(mesh);
    }
    this.vehiclePool.clear();

    const modes: TransportMode[] = [
      'plane-jet',
      'plane-jumbo',
      'car',
      'bus',
      'train',
      'boat',
    ];
    for (const mode of modes) {
      const mesh = createVehicleMesh(mode, theme.vehicleColor, theme.vehicleAccent);
      mesh.visible = false;
      this.vehiclesGroup.add(mesh);
      this.vehiclePool.set(mode, mesh);
    }
    this.vehicleThemeKey = key;
  }

  public projectWorldPoint(
    worldPos: THREE.Vector3,
    width: number,
    height: number
  ): ProjectedLabelPoint {
    const camDir = this.camera.position.clone().normalize();
    const ptDir = worldPos.clone().normalize();
    if (camDir.dot(ptDir) < 0.08) {
      return { x: 0, y: 0, visible: false };
    }

    this.tmpProj.copy(worldPos).project(this.camera);
    const x = (this.tmpProj.x * 0.5 + 0.5) * width;
    const y = (-this.tmpProj.y * 0.5 + 0.5) * height;
    const visible =
      this.tmpProj.z < 1 && x >= -100 && x <= width + 100 && y >= -100 && y <= height + 100;
    return { x, y, visible };
  }

  public renderFrame(
    stops: TripStop[],
    timeline: TripTimeline,
    settings: TripSettings,
    frame: PlaybackFrameState,
    hudCanvas?: HTMLCanvasElement | null
  ) {
    const theme = MAP_THEMES[settings.mapStyle];

    if (theme.id !== this.currentThemeId) {
      if (theme.isDark) {
        this.scene.background = new THREE.Color(theme.useSatellite ? '#040B16' : '#080A0F');
      } else if (theme.id === 'rose') {
        this.scene.background = new THREE.Color('#CFA3AE');
      } else {
        this.scene.background = new THREE.Color('#BFC4CE');
      }
      this.atmosphereUniforms.uColor.value.set(theme.atmosphere);
      this.atmosphereUniforms.uOpacity.value = theme.atmosphereOpacity;
      this.starField.visible = theme.isDark;

      if (theme.useSatellite && this.bumpTexture) {
        this.globeMaterial.bumpMap = this.bumpTexture;
        this.globeMaterial.bumpScale = 1.05;
        this.globeMaterial.roughness = 0.78;
      } else {
        this.globeMaterial.bumpMap = null;
        this.globeMaterial.roughness = 0.92;
      }
      this.globeMaterial.needsUpdate = true;
      this.currentThemeId = theme.id;
    }

    this.textureManager.update(
      theme,
      settings.showBorders,
      settings.highlightCountries,
      frame.visitedCountryIds
    );

    this.rebuildStopsAndRoutes(stops, settings, theme);
    this.ensureVehiclePool(theme);

    this.camera.position.copy(frame.cameraPosition);
    this.camera.up.copy(frame.cameraUp);
    this.camera.lookAt(frame.cameraLookAt);
    this.camera.updateMatrixWorld();

    const camDist = this.camera.position.length();
    const zoomScale = THREE.MathUtils.clamp((camDist - GLOBE_RADIUS) / 135, 0.58, 1.85);

    // Subtle animated dash offset when routeStyle === 'dashed'
    if (settings.routeStyle === 'dashed') {
      this.dashedAlphaTex.offset.x = -frame.time * 1.4;
    }

    for (let i = 0; i < this.routeVisuals.length; i++) {
      const rv = this.routeVisuals[i];
      const legProg = frame.legProgresses[i] ?? 0;
      if (legProg <= 0.001) {
        rv.mesh.visible = false;
        if (rv.glowMesh) rv.glowMesh.visible = false;
      } else {
        rv.mesh.visible = true;
        const count = Math.min(rv.totalIndices, Math.floor(rv.totalIndices * legProg));
        const aligned = count - (count % 3);
        rv.mesh.geometry.setDrawRange(0, aligned);

        const isFinished = i < frame.activeLegIndex;
        const alpha =
          settings.fadeFinishedRoutes && isFinished && frame.phase !== 'outro' ? 0.36 : 0.96;
        rv.material.opacity = alpha;

        if (rv.glowMesh && rv.glowMaterial) {
          rv.glowMesh.visible = true;
          const gCount = Math.min(rv.glowTotalIndices, Math.floor(rv.glowTotalIndices * legProg));
          rv.glowMesh.geometry.setDrawRange(0, gCount - (gCount % 3));
          rv.glowMaterial.opacity = alpha * 0.28;
        }
      }
    }

    for (let i = 0; i < this.pinVisuals.length; i++) {
      const pv = this.pinVisuals[i];
      const isVisited = i < frame.visitedStopCount;
      pv.group.visible = settings.showVisitedPins && isVisited;
      if (pv.group.visible) {
        const isCurrent = frame.activeStop?.id === stops[i]?.id && frame.phase !== 'outro';
        const pinScale = zoomScale * (isCurrent ? 0.95 : 0.78);
        pv.group.scale.setScalar(pinScale);
      }
    }

    // Arrival pulse ripple ring around the active stop
    if (settings.showVisitedPins && frame.arrivalPulse > 0.01 && frame.activeStop) {
      const pos = latLngToVector3(frame.activeStop.lat, frame.activeStop.lng, GLOBE_RADIUS + 0.65);
      const normal = pos.clone().normalize();
      this.pulseRingMesh.visible = true;
      this.pulseRingMesh.position.copy(pos);
      this.pulseRingMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
      const expand = (1.0 + frame.arrivalPulse * 3.6) * zoomScale;
      this.pulseRingMesh.scale.setScalar(expand);
      this.pulseRingMat.color.set(this.resolveRouteColor(settings, theme));
      this.pulseRingMat.opacity = Math.max(0, (1 - frame.arrivalPulse) * 0.75);
    } else {
      this.pulseRingMesh.visible = false;
    }

    for (const [mode, mesh] of this.vehiclePool.entries()) {
      if (
        frame.vehiclePosition &&
        frame.vehicleTangent &&
        frame.vehicleUp &&
        frame.vehicleTransport === mode
      ) {
        mesh.visible = true;
        mesh.position.copy(frame.vehiclePosition);

        this.tmpFwd.copy(frame.vehicleTangent).normalize();
        this.tmpUp.copy(frame.vehicleUp).normalize();
        this.tmpRight.crossVectors(this.tmpUp, this.tmpFwd);
        if (this.tmpRight.lengthSq() < 1e-6) {
          this.tmpRight.set(1, 0, 0);
        } else {
          this.tmpRight.normalize();
        }
        this.tmpUp.crossVectors(this.tmpFwd, this.tmpRight).normalize();

        this.tmpMat4.makeBasis(this.tmpRight, this.tmpUp, this.tmpFwd);
        mesh.quaternion.setFromRotationMatrix(this.tmpMat4);

        const vScale = zoomScale * 1.28;
        mesh.scale.setScalar(vScale);
      } else {
        mesh.visible = false;
      }
    }

    this.renderer.render(this.scene, this.camera);

    if (hudCanvas) {
      const ctx = hudCanvas.getContext('2d');
      if (ctx) {
        const w = hudCanvas.width;
        const h = hudCanvas.height;
        const projActive = frame.activeStop
          ? this.projectWorldPoint(
              latLngToVector3(frame.activeStop.lat, frame.activeStop.lng, GLOBE_RADIUS + 1),
              w,
              h
            )
          : null;
        const projDest = frame.destinationStop
          ? this.projectWorldPoint(
              latLngToVector3(
                frame.destinationStop.lat,
                frame.destinationStop.lng,
                GLOBE_RADIUS + 1
              ),
              w,
              h
            )
          : null;

        drawHudOverlay(ctx, w, h, frame, settings, timeline, theme, projActive, projDest);
      }
    }
  }

  public dispose() {
    this.dashedAlphaTex.dispose();
    this.textureManager.dispose();
    this.renderer.dispose();
  }
}
