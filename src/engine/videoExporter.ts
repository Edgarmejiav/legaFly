import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import type { ExportOptions, MusicTrackState, TripSettings, TripStop } from '../types';
import { ASPECT_RATIOS } from '../data/themes';
import {
  buildTripTimeline,
  evaluateTripAtTime,
  type TripTimeline,
} from '../utils/timeline';
import { countryCodeToFlag } from '../data/cities';
import { formatDistance } from '../utils/geo';
import { GlobeEngine } from './GlobeEngine';
import { loadSatelliteImage } from './worldTexture';
import {
  detectAacSupport,
  encodeAudioBufferToAac,
  EXPORT_CHANNELS,
  EXPORT_SAMPLE_RATE,
  prepareAudioBuffer,
} from './audioEngine';

export interface ExportProgress {
  progress: number; // 0..1
  currentFrame: number;
  totalFrames: number;
  stage: 'preparing' | 'rendering' | 'finalizing';
  codecLabel: string;
}

export interface ExportResult {
  blob: Blob;
  filename: string;
  mimeType: string;
  extension: 'mp4' | 'webm';
}

function getTargetDimensions(
  aspectRatio: TripSettings['aspectRatio'],
  resolution: ExportOptions['resolution']
): { width: number; height: number } {
  const cfg = ASPECT_RATIOS[aspectRatio];
  const rawW = resolution === '1080p' ? cfg.w1080 : cfg.w720;
  const rawH = resolution === '1080p' ? cfg.h1080 : cfg.h720;
  // H.264 requires dimensions divisible by 2
  return {
    width: rawW - (rawW % 2),
    height: rawH - (rawH % 2),
  };
}

function sanitizeFilename(name: string): string {
  const base = (name || 'legafly-viaje')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base || 'legafly-viaje';
}

async function detectH264Support(
  width: number,
  height: number,
  fps: number,
  bitrate: number
): Promise<VideoEncoderConfig | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    return null;
  }
  const codecs = [
    'avc1.640028', // High Profile Level 4.0 (up to 1080p60)
    'avc1.4D002A', // Main Profile Level 4.2
    'avc1.42E028', // Baseline Profile Level 4.0
    'avc1.42001F', // Baseline Level 3.1
  ];
  for (const codec of codecs) {
    const config: VideoEncoderConfig = {
      codec,
      width,
      height,
      bitrate,
      framerate: fps,
      hardwareAcceleration: 'prefer-hardware',
    };
    try {
      const support = await VideoEncoder.isConfigSupported(config);
      if (support.supported) return support.config ?? config;
    } catch {
      // try software fallback for same codec
    }
    try {
      const swConfig: VideoEncoderConfig = {
        ...config,
        hardwareAcceleration: 'no-preference',
      };
      const support = await VideoEncoder.isConfigSupported(swConfig);
      if (support.supported) return support.config ?? swConfig;
    } catch {
      // continue
    }
  }
  return null;
}

/**
 * Deterministic, studio-grade client-side video exporter.
 * Uses WebCodecs H.264 + mp4-muxer for frame-exact MP4 export with zero dropped frames,
 * and gracefully falls back to MediaRecorder (WebM/MP4) when requested or when WebCodecs isn't available.
 */
export async function exportTripVideo(
  stops: TripStop[],
  settings: TripSettings,
  options: ExportOptions,
  onProgress: (info: ExportProgress) => void,
  signal?: AbortSignal,
  music?: MusicTrackState
): Promise<ExportResult> {
  if (settings.mapStyle === 'satellite') {
    await loadSatelliteImage();
  }

  const { width, height } = getTargetDimensions(settings.aspectRatio, options.resolution);
  const fps = options.fps;
  const timeline = buildTripTimeline(stops, settings);
  const totalFrames = Math.max(1, Math.ceil(timeline.totalDuration * fps));
  const bitrate = options.resolution === '1080p' ? 9_000_000 : 5_000_000;

  onProgress({
    progress: 0,
    currentFrame: 0,
    totalFrames,
    stage: 'preparing',
    codecLabel: options.format === 'mp4' ? 'H.264 MP4' : 'WebM VP9',
  });

  // Create dedicated offscreen WebGL + HUD + Composite canvases so live preview stays undisturbed
  const glCanvas = document.createElement('canvas');
  glCanvas.width = width;
  glCanvas.height = height;

  const hudCanvas = document.createElement('canvas');
  hudCanvas.width = width;
  hudCanvas.height = height;

  const compositeCanvas = document.createElement('canvas');
  compositeCanvas.width = width;
  compositeCanvas.height = height;
  const compCtx = compositeCanvas.getContext('2d')!;

  const engine = new GlobeEngine(glCanvas);
  engine.setSize(width, height, 1);

  const renderCompositeFrame = (frameIndex: number) => {
    const t = Math.min(timeline.totalDuration, frameIndex / fps);
    const frameState = evaluateTripAtTime(stops, timeline, settings, t);
    engine.renderFrame(stops, timeline, settings, frameState, hudCanvas);

    compCtx.clearRect(0, 0, width, height);
    compCtx.drawImage(glCanvas, 0, 0, width, height);
    compCtx.drawImage(hudCanvas, 0, 0, width, height);
  };

  try {
    const h264Config =
      options.format === 'mp4'
        ? await detectH264Support(width, height, fps, bitrate)
        : null;

    if (h264Config) {
      // PATH A: Deterministic WebCodecs H.264 (+ optional AAC audio) -> MP4
      const wantAudio = Boolean(music && music.preset !== 'none');
      const aacConfig = wantAudio ? await detectAacSupport() : null;
      const audioBuffer =
        wantAudio && aacConfig && music
          ? await prepareAudioBuffer(music, timeline.totalDuration)
          : null;
      const hasAudio = Boolean(audioBuffer && aacConfig);

      const target = new ArrayBufferTarget();
      const muxer = new Muxer({
        target,
        video: {
          codec: 'avc',
          width,
          height,
        },
        ...(hasAudio
          ? {
              audio: {
                codec: 'aac',
                numberOfChannels: EXPORT_CHANNELS,
                sampleRate: EXPORT_SAMPLE_RATE,
              },
            }
          : {}),
        fastStart: 'in-memory',
      });

      const codecDisplay = hasAudio ? 'MP4 (H.264 + AAC)' : 'MP4 (H.264)';

      let encoderError: Error | null = null;
      const encoder = new VideoEncoder({
        output: (chunk, meta) => {
          muxer.addVideoChunk(chunk, meta);
        },
        error: (err) => {
          encoderError = err instanceof Error ? err : new Error(String(err));
        },
      });
      encoder.configure(h264Config);

      const frameDurationUs = Math.round(1_000_000 / fps);

      for (let i = 0; i < totalFrames; i++) {
        if (signal?.aborted) {
          encoder.close();
          throw new DOMException('Exportación cancelada', 'AbortError');
        }
        if (encoderError) throw encoderError;

        renderCompositeFrame(i);

        const videoFrame = new VideoFrame(compositeCanvas, {
          timestamp: i * frameDurationUs,
          duration: frameDurationUs,
        });

        const keyFrame = i % (fps * 2) === 0;
        encoder.encode(videoFrame, { keyFrame });
        videoFrame.close();

        if (encoder.encodeQueueSize > 8) {
          await new Promise<void>((resolve) => {
            const check = () => {
              if (encoder.encodeQueueSize <= 4 || encoderError || signal?.aborted) {
                resolve();
              } else {
                setTimeout(check, 8);
              }
            };
            check();
          });
        }

        if (i % 3 === 0 || i === totalFrames - 1) {
          onProgress({
            progress: (i + 1) / totalFrames,
            currentFrame: i + 1,
            totalFrames,
            stage: 'rendering',
            codecLabel: codecDisplay,
          });
          await new Promise((r) => setTimeout(r, 0));
        }
      }

      onProgress({
        progress: 0.98,
        currentFrame: totalFrames,
        totalFrames,
        stage: 'finalizing',
        codecLabel: codecDisplay,
      });

      await encoder.flush();
      encoder.close();
      if (encoderError) throw encoderError;

      if (hasAudio && audioBuffer && aacConfig) {
        await encodeAudioBufferToAac(audioBuffer, aacConfig, (chunk, meta) => {
          muxer.addAudioChunk(chunk, meta);
        });
      }

      muxer.finalize();

      const blob = new Blob([target.buffer], { type: 'video/mp4' });
      return {
        blob,
        filename: `${sanitizeFilename(settings.title)}-${settings.aspectRatio.replace(':', 'x')}.mp4`,
        mimeType: 'video/mp4',
        extension: 'mp4',
      };
    }

    // PATH B: Real-time MediaRecorder fallback (WebM VP9/VP8 or browser MP4)
    const mimeCandidates =
      options.format === 'mp4'
        ? [
            'video/mp4;codecs=avc1.42E01E',
            'video/mp4',
            'video/webm;codecs=vp9',
            'video/webm;codecs=vp8',
            'video/webm',
          ]
        : [
            'video/webm;codecs=vp9',
            'video/webm;codecs=vp8',
            'video/webm',
            'video/mp4',
          ];

    const mimeType =
      mimeCandidates.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) ||
      'video/webm';
    const isMp4 = mimeType.includes('mp4');

    const stream = compositeCanvas.captureStream(fps);
    const chunks: BlobPart[] = [];
    const recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: bitrate,
    });

    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    const stoppedPromise = new Promise<void>((resolve, reject) => {
      recorder.onstop = () => resolve();
      recorder.onerror = () => reject(new Error('Error en MediaRecorder'));
    });

    recorder.start(250);
    const frameIntervalMs = 1000 / fps;

    for (let i = 0; i < totalFrames; i++) {
      if (signal?.aborted) {
        recorder.stop();
        throw new DOMException('Exportación cancelada', 'AbortError');
      }
      const frameStart = performance.now();
      renderCompositeFrame(i);

      if (i % 3 === 0 || i === totalFrames - 1) {
        onProgress({
          progress: (i + 1) / totalFrames,
          currentFrame: i + 1,
          totalFrames,
          stage: 'rendering',
          codecLabel: isMp4 ? 'MP4' : 'WebM',
        });
      }

      const elapsed = performance.now() - frameStart;
      const wait = Math.max(0, frameIntervalMs - elapsed);
      await new Promise((r) => setTimeout(r, wait));
    }

    onProgress({
      progress: 0.99,
      currentFrame: totalFrames,
      totalFrames,
      stage: 'finalizing',
      codecLabel: isMp4 ? 'MP4' : 'WebM',
    });

    recorder.stop();
    await stoppedPromise;

    const blob = new Blob(chunks, { type: mimeType });
    const ext = isMp4 ? 'mp4' : 'webm';
    return {
      blob,
      filename: `${sanitizeFilename(settings.title)}-${settings.aspectRatio.replace(':', 'x')}.${ext}`,
      mimeType,
      extension: ext,
    };
  } finally {
    engine.dispose();
  }
}

/**
 * Exports a crisp high-resolution PNG poster of the journey at a given timestamp.
 */
export async function exportPosterPng(
  stops: TripStop[],
  settings: TripSettings,
  timeSeconds?: number
): Promise<{ blob: Blob; filename: string }> {
  if (settings.mapStyle === 'satellite') {
    await loadSatelliteImage();
  }
  const { width, height } = getTargetDimensions(settings.aspectRatio, '1080p');
  const timeline = buildTripTimeline(stops, settings);
  const t = timeSeconds !== undefined ? timeSeconds : timeline.totalDuration;

  const glCanvas = document.createElement('canvas');
  glCanvas.width = width;
  glCanvas.height = height;

  const hudCanvas = document.createElement('canvas');
  hudCanvas.width = width;
  hudCanvas.height = height;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = width;
  outCanvas.height = height;

  const engine = new GlobeEngine(glCanvas);
  engine.setSize(width, height, 1);

  try {
    const frameState = evaluateTripAtTime(stops, timeline, settings, t);
    engine.renderFrame(stops, timeline, settings, frameState, hudCanvas);

    const ctx = outCanvas.getContext('2d')!;
    ctx.drawImage(glCanvas, 0, 0, width, height);
    ctx.drawImage(hudCanvas, 0, 0, width, height);

    const blob = await new Promise<Blob>((resolve, reject) => {
      outCanvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('No se pudo generar el póster PNG'))),
        'image/png'
      );
    });

    return {
      blob,
      filename: `${sanitizeFilename(settings.title)}-poster.png`,
    };
  } finally {
    engine.dispose();
  }
}

/**
 * Generates a ready-to-paste social media caption (Instagram Reels / TikTok) just like FlyCut.
 */
export function generateTripCaption(
  stops: TripStop[],
  timeline: TripTimeline,
  settings: TripSettings
): string {
  const flags = timeline.uniqueCountries.map((c) => countryCodeToFlag(c.code)).join(' ');
  const route = stops.map((s) => `${countryCodeToFlag(s.countryCode)} ${s.name}`).join(' → ');
  const dist = formatDistance(timeline.totalDistanceKm, settings.distanceUnit);

  return [
    `✈️ ${settings.title || 'Mi viaje 3D'} ${flags}`,
    '',
    route,
    '',
    `📍 ${stops.length} paradas · 🌎 ${timeline.uniqueCountries.length} países · 🧭 ${dist}`,
    '#travelrecap #viajes #3dmap #legafly',
  ].join('\n');
}

export function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
