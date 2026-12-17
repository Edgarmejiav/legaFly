import type { MusicTrackState } from '../types';

export const EXPORT_SAMPLE_RATE = 48000;
export const EXPORT_CHANNELS = 2;

/**
 * Synthesizes a clean, royalty-free stereo AudioBuffer matching `durationSec`
 * with smooth fade-in and fade-out, or decodes + loops/trims a user-uploaded audio file.
 */
export async function prepareAudioBuffer(
  music: MusicTrackState,
  durationSec: number
): Promise<AudioBuffer | null> {
  if (music.preset === 'none' || durationSec <= 0.2) return null;

  const sampleRate = EXPORT_SAMPLE_RATE;
  const totalSamples = Math.max(1, Math.ceil(durationSec * sampleRate));
  const offline = new OfflineAudioContext(EXPORT_CHANNELS, totalSamples, sampleRate);

  if (music.preset === 'custom' && music.customArrayBuffer) {
    try {
      // Clone buffer so decodeAudioData can be called multiple times safely
      const copy = music.customArrayBuffer.slice(0);
      const decoded = await offline.decodeAudioData(copy);

      const src = offline.createBufferSource();
      src.buffer = decoded;
      src.loop = true;

      const gain = offline.createGain();
      const vol = Math.max(0.05, Math.min(1, music.volume));
      const fadeIn = Math.min(0.6, durationSec * 0.12);
      const fadeOut = Math.min(1.6, durationSec * 0.2);

      gain.gain.setValueAtTime(0.0001, 0);
      gain.gain.linearRampToValueAtTime(vol, fadeIn);
      gain.gain.setValueAtTime(vol, Math.max(fadeIn, durationSec - fadeOut));
      gain.gain.linearRampToValueAtTime(0.0001, durationSec);

      src.connect(gain);
      gain.connect(offline.destination);
      src.start(0);
      return await offline.startRendering();
    } catch {
      return null;
    }
  }

  // Synthesized royalty-free travel soundscapes (zero external network assets needed)
  const buf = offline.createBuffer(EXPORT_CHANNELS, totalSamples, sampleRate);
  const left = buf.getChannelData(0);
  const right = buf.getChannelData(1);

  const vol = Math.max(0.05, Math.min(1, music.volume)) * 0.28;
  const fadeInSec = Math.min(1.2, durationSec * 0.15);
  const fadeOutSec = Math.min(2.0, durationSec * 0.22);

  // Warm cinematic 4-chord progression (Cmaj9 -> Am9 -> Fmaj9 -> G6)
  const chords =
    music.preset === 'travel-pulse'
      ? [
          [261.63, 329.63, 392.0, 493.88],
          [220.0, 261.63, 329.63, 392.0],
          [174.61, 220.0, 261.63, 329.63],
          [196.0, 246.94, 293.66, 392.0],
        ]
      : [
          [130.81, 196.0, 246.94, 293.66, 329.63],
          [110.0, 164.81, 220.0, 246.94, 329.63],
          [87.31, 130.81, 174.61, 220.0, 261.63],
          [98.0, 146.83, 196.0, 246.94, 293.66],
        ];

  const barDuration = music.preset === 'travel-pulse' ? 3.2 : 4.5;

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const barIdx = Math.floor(t / barDuration) % chords.length;
    const barPos = (t % barDuration) / barDuration;
    const chord = chords[barIdx];

    // Smooth crossfade envelope per bar so chord changes never click
    const barEnv =
      barPos < 0.08
        ? barPos / 0.08
        : barPos > 0.92
          ? (1 - barPos) / 0.08
          : 1.0;

    let l = 0;
    let r = 0;

    for (let n = 0; n < chord.length; n++) {
      const f = chord[n];
      const detune = n % 2 === 0 ? 1.0018 : 0.9982;
      const sL = Math.sin(2 * Math.PI * f * t);
      const sR = Math.sin(2 * Math.PI * f * detune * t + 0.4);
      const weight = 1 / (chord.length * (n === 0 ? 0.9 : 1.15));
      l += sL * weight;
      r += sR * weight;
    }

    if (music.preset === 'travel-pulse') {
      // Gentle rhythmic travel arpeggio shimmer
      const stepDur = 0.4;
      const stepIdx = Math.floor(t / stepDur);
      const stepPos = (t % stepDur) / stepDur;
      const noteFreq = chord[stepIdx % chord.length] * 2;
      const pluckEnv = Math.exp(-stepPos * 5.2) * 0.24;
      const arp = Math.sin(2 * Math.PI * noteFreq * t) * pluckEnv;
      const pan = stepIdx % 2 === 0 ? 0.65 : 0.35;
      l += arp * pan;
      r += arp * (1 - pan);
    }

    // Master fade-in & fade-out envelope
    let masterEnv = 1.0;
    if (t < fadeInSec) masterEnv = t / Math.max(0.01, fadeInSec);
    else if (t > durationSec - fadeOutSec)
      masterEnv = Math.max(0, (durationSec - t) / Math.max(0.01, fadeOutSec));

    const amp = vol * barEnv * masterEnv;
    left[i] = Math.max(-0.95, Math.min(0.95, l * amp));
    right[i] = Math.max(-0.95, Math.min(0.95, r * amp));
  }

  return buf;
}

export async function detectAacSupport(): Promise<AudioEncoderConfig | null> {
  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') {
    return null;
  }
  const config: AudioEncoderConfig = {
    codec: 'mp4a.40.2',
    numberOfChannels: EXPORT_CHANNELS,
    sampleRate: EXPORT_SAMPLE_RATE,
    bitrate: 128_000,
  };
  try {
    const res = await AudioEncoder.isConfigSupported(config);
    if (res.supported) return res.config ?? config;
  } catch {
    return null;
  }
  return null;
}

/**
 * Encodes a stereo AudioBuffer into AAC chunks and feeds them into `onChunk`.
 */
export async function encodeAudioBufferToAac(
  buffer: AudioBuffer,
  config: AudioEncoderConfig,
  onChunk: (chunk: EncodedAudioChunk, meta?: EncodedAudioChunkMetadata) => void
): Promise<void> {
  let errOut: Error | null = null;
  const encoder = new AudioEncoder({
    output: (chunk, meta) => onChunk(chunk, meta),
    error: (err) => {
      errOut = err instanceof Error ? err : new Error(String(err));
    },
  });
  encoder.configure(config);

  const sampleRate = buffer.sampleRate;
  const numChannels = Math.min(EXPORT_CHANNELS, buffer.numberOfChannels);
  const totalFrames = buffer.length;
  const chunkFrames = 2048;

  const ch0 = buffer.getChannelData(0);
  const ch1 = numChannels > 1 ? buffer.getChannelData(1) : ch0;

  for (let offset = 0; offset < totalFrames; offset += chunkFrames) {
    if (errOut) throw errOut;
    const frames = Math.min(chunkFrames, totalFrames - offset);
    // f32-planar layout: all channel 0 samples followed by all channel 1 samples
    const planar = new Float32Array(frames * EXPORT_CHANNELS);
    planar.set(ch0.subarray(offset, offset + frames), 0);
    planar.set(ch1.subarray(offset, offset + frames), frames);

    const timestampUs = Math.round((offset / sampleRate) * 1_000_000);
    const audioData = new AudioData({
      format: 'f32-planar',
      sampleRate,
      numberOfFrames: frames,
      numberOfChannels: EXPORT_CHANNELS,
      timestamp: timestampUs,
      data: planar,
    });
    encoder.encode(audioData);
    audioData.close();
  }

  await encoder.flush();
  encoder.close();
  if (errOut) throw errOut;
}
