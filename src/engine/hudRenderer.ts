import type { MapThemeConfig, TripSettings, TripStop } from '../types';
import type { PlaybackFrameState, TripTimeline } from '../utils/timeline';
import { countryCodeToFlag } from '../data/cities';
import { formatDistance, formatDistanceShort } from '../utils/geo';

export interface ProjectedLabelPoint {
  x: number; // pixel x on target canvas
  y: number; // pixel y on target canvas
  visible: boolean;
}

const imageCache = new Map<string, HTMLImageElement>();

function getCachedImage(url: string): HTMLImageElement | null {
  const existing = imageCache.get(url);
  if (existing) {
    return existing.complete && existing.naturalWidth > 0 ? existing : null;
  }
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = url;
  imageCache.set(url, img);
  return null;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/**
 * Renders crisp FlyCut-style cinematic HUD overlays directly onto a 2D canvas.
 * Scales seamlessly from preview viewport sizes up to 1080x1920 / 1920x1080 export frames.
 */
export function drawHudOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  frame: PlaybackFrameState,
  settings: TripSettings,
  timeline: TripTimeline,
  theme: MapThemeConfig,
  projectedActiveStop: ProjectedLabelPoint | null,
  projectedDestStop: ProjectedLabelPoint | null
) {
  ctx.save();
  ctx.clearRect(0, 0, width, height);

  const shortSide = Math.min(width, height);
  const scale = shortSide / 540; // Reference scale calibrated for crisp typography across all aspect ratios
  const fontFamily = '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const safePadX = Math.round(28 * scale);
  const safePadY = Math.round(34 * scale);

  // Subtle top & bottom cinema vignette for HUD legibility on bright/satellite maps
  const topGrad = ctx.createLinearGradient(0, 0, 0, height * 0.16);
  topGrad.addColorStop(0, theme.isDark ? 'rgba(0,0,0,0.42)' : 'rgba(255,255,255,0.22)');
  topGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = topGrad;
  ctx.fillRect(0, 0, width, height * 0.16);

  const botGrad = ctx.createLinearGradient(0, height * 0.84, 0, height);
  botGrad.addColorStop(0, 'rgba(0,0,0,0)');
  botGrad.addColorStop(1, theme.isDark ? 'rgba(0,0,0,0.46)' : 'rgba(255,255,255,0.26)');
  ctx.fillStyle = botGrad;
  ctx.fillRect(0, height * 0.84, width, height * 0.16);

  // 1. TOP TITLE ("2026 Travel Recap") — crossfades smoothly with hero intro & outro cards
  if (settings.showTitle && settings.title.trim()) {
    const titleAlpha = (1 - frame.outroOpacity) * (1 - frame.introOpacity);
    if (titleAlpha > 0.02) {
      ctx.save();
      ctx.globalAlpha = titleAlpha;
      ctx.font = `700 ${Math.round(24 * scale)}px ${fontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = theme.hudTextColor;
      ctx.shadowColor = theme.isDark ? 'rgba(0, 0, 0, 0.55)' : 'rgba(255, 255, 255, 0.7)';
      ctx.shadowBlur = 12 * scale;
      ctx.shadowOffsetY = 2 * scale;
      ctx.fillText(settings.title.trim(), width / 2, safePadY);
      ctx.restore();
    }
  }

  // 1B. CINEMATIC HERO INTRO TITLE CARD (opening hold over spinning 3D globe)
  if (frame.introOpacity > 0.01 && settings.introCard) {
    ctx.save();
    ctx.globalAlpha = frame.introOpacity;

    // Subtle radial cinematic dim behind opening title for crisp legibility
    const scrim = ctx.createRadialGradient(
      width / 2,
      height * 0.48,
      10,
      width / 2,
      height * 0.48,
      Math.max(width, height) * 0.52
    );
    scrim.addColorStop(0, theme.isDark ? 'rgba(6, 9, 16, 0.62)' : 'rgba(255, 255, 255, 0.58)');
    scrim.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = scrim;
    ctx.fillRect(0, 0, width, height);

    const slideY = (1 - frame.introOpacity) * 14 * scale;
    const centerY = height * 0.47 + slideY;
    const fg = theme.isDark ? '#FFFFFF' : '#111827';
    const subFg = theme.isDark ? 'rgba(226, 232, 240, 0.88)' : 'rgba(31, 41, 55, 0.85)';

    // Visited flags strip above hero title
    if (settings.showFlags && timeline.uniqueCountries.length > 0) {
      const flagsRow = timeline.uniqueCountries
        .slice(0, 9)
        .map((c) => countryCodeToFlag(c.code))
        .join('  ');
      ctx.font = `600 ${Math.round(22 * scale)}px ${fontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(flagsRow, width / 2, centerY - 58 * scale, width - safePadX * 2);
    }

    // Main hero title
    const heroTitle = settings.title.trim() || 'Mi Viaje 3D';
    ctx.fillStyle = fg;
    ctx.font = `800 ${Math.round(36 * scale)}px ${fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = theme.isDark ? 'rgba(0, 0, 0, 0.65)' : 'rgba(255, 255, 255, 0.85)';
    ctx.shadowBlur = 18 * scale;
    ctx.shadowOffsetY = 3 * scale;
    ctx.fillText(heroTitle, width / 2, centerY - 6 * scale, width - safePadX * 2);

    // Subtle animated divider line
    ctx.shadowColor = 'transparent';
    const lineHalfW = Math.round(44 * scale * Math.min(1, frame.introProgress * 4.5));
    ctx.strokeStyle = theme.isDark ? 'rgba(255, 255, 255, 0.42)' : 'rgba(17, 24, 39, 0.32)';
    ctx.lineWidth = Math.max(1.5, 2 * scale);
    ctx.beginPath();
    ctx.moveTo(width / 2 - lineHalfW, centerY + 26 * scale);
    ctx.lineTo(width / 2 + lineHalfW, centerY + 26 * scale);
    ctx.stroke();

    // Subtitle: custom introSubtitle OR automatic route preview ("Madrid → Tokio · 7 paradas")
    const firstLeg = timeline.legs[0];
    const lastLeg = timeline.legs[timeline.legs.length - 1];
    const autoSub =
      firstLeg && lastLeg
        ? `${firstLeg.fromStop.name} → ${lastLeg.toStop.name} · ${timeline.legs.length + 1} paradas`
        : `${formatDistance(timeline.totalDistanceKm, settings.distanceUnit)}`;
    const subtitleText = settings.introSubtitle?.trim() || autoSub;

    ctx.fillStyle = subFg;
    ctx.font = `600 ${Math.round(16 * scale)}px ${fontFamily}`;
    ctx.shadowColor = theme.isDark ? 'rgba(0, 0, 0, 0.55)' : 'rgba(255, 255, 255, 0.75)';
    ctx.shadowBlur = 10 * scale;
    ctx.fillText(subtitleText, width / 2, centerY + 52 * scale, width - safePadX * 2);

    // Secondary pill showing total distance & countries count
    const metaText = `${formatDistance(timeline.totalDistanceKm, settings.distanceUnit)} · ${
      timeline.uniqueCountries.length
    } ${timeline.uniqueCountries.length === 1 ? 'país' : 'países'}`;
    ctx.shadowColor = 'transparent';
    ctx.font = `600 ${Math.round(12.5 * scale)}px ${fontFamily}`;
    const pillW = ctx.measureText(metaText).width + 26 * scale;
    const pillH = Math.round(28 * scale);
    const pillY = centerY + 86 * scale;
    drawRoundedRect(ctx, width / 2 - pillW / 2, pillY - pillH / 2, pillW, pillH, pillH / 2);
    ctx.fillStyle = theme.hudPillBg;
    ctx.fill();
    ctx.strokeStyle = theme.isDark ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.08)';
    ctx.lineWidth = Math.max(1, scale);
    ctx.stroke();
    ctx.fillStyle = theme.hudPillText;
    ctx.fillText(metaText, width / 2, pillY + 0.5 * scale);

    ctx.restore();
  }

  // 2. FLOATING CITY / COUNTRY LABEL + LEG DISTANCE BADGE
  if (
    settings.showCityLabels &&
    frame.phase !== 'outro' &&
    frame.introOpacity < 0.25 &&
    frame.activeStop
  ) {
    const labelStop: TripStop =
      frame.phase === 'travel' && frame.legTravelProgress > 0.35 && frame.destinationStop
        ? frame.destinationStop
        : frame.activeStop;

    const anchor =
      labelStop === frame.destinationStop && projectedDestStop?.visible
        ? projectedDestStop
        : projectedActiveStop?.visible
          ? projectedActiveStop
          : null;

    const flag = settings.showFlags ? `${countryCodeToFlag(labelStop.countryCode)} ` : '';
    const mainText = `${flag}${labelStop.name}`;

    ctx.save();
    const fontSize = Math.round(14.5 * scale);
    ctx.font = `700 ${fontSize}px ${fontFamily}`;
    const textMetrics = ctx.measureText(mainText);
    const pillPadX = Math.round(11 * scale);
    const pillH = Math.round(28 * scale);
    const pillW = textMetrics.width + pillPadX * 2;

    // Position anchored cleanly above projected globe pin, clamped to safe area
    const rawX = anchor ? anchor.x : width / 2;
    const rawY = anchor ? anchor.y - 46 * scale : height * 0.68;
    const clampedX = Math.max(
      safePadX + pillW / 2,
      Math.min(width - safePadX - pillW / 2, rawX)
    );
    const clampedY = Math.max(
      safePadY + 48 * scale,
      Math.min(height - safePadY - 90 * scale, rawY)
    );

    // Main city pill
    drawRoundedRect(ctx, clampedX - pillW / 2, clampedY - pillH / 2, pillW, pillH, pillH / 2);
    ctx.fillStyle = theme.hudPillBg;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
    ctx.shadowBlur = 14 * scale;
    ctx.shadowOffsetY = 4 * scale;
    ctx.fill();

    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = theme.isDark ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.08)';
    ctx.lineWidth = Math.max(1, 1.2 * scale);
    ctx.stroke();

    ctx.fillStyle = theme.hudPillText;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(mainText, clampedX, clampedY + 0.5 * scale);

    // Optional leg distance delta badge ("+5.842 km") below pill during travel/dwell
    if (
      settings.showLegDistance &&
      frame.activeLegDistanceKm > 1 &&
      (frame.phase === 'travel' || frame.phase === 'dwell')
    ) {
      const deltaText = formatDistanceShort(frame.activeLegDistanceKm, settings.distanceUnit);
      const subFont = Math.round(10.5 * scale);
      ctx.font = `600 ${subFont}px ${fontFamily}`;
      const subW = ctx.measureText(deltaText).width + 14 * scale;
      const subH = Math.round(19 * scale);
      const subY = clampedY + pillH / 2 + 12 * scale;

      drawRoundedRect(ctx, clampedX - subW / 2, subY - subH / 2, subW, subH, subH / 2);
      ctx.fillStyle = theme.isDark ? 'rgba(18,20,26,0.78)' : 'rgba(255,255,255,0.88)';
      ctx.fill();
      ctx.fillStyle = theme.hudPillText;
      ctx.fillText(deltaText, clampedX, subY + 0.5 * scale);
    }

    ctx.restore();
  }

  // 3. OPTIONAL STOP PHOTO MEMORY CARD (when dwelling on a stop with attached photo)
  if (frame.stopPhotoOpacity > 0.02 && frame.activeStop?.photoUrl) {
    const img = getCachedImage(frame.activeStop.photoUrl);
    if (img) {
      ctx.save();
      ctx.globalAlpha = frame.stopPhotoOpacity;
      const cardW = Math.round(168 * scale);
      const cardH = Math.round(202 * scale);
      const cardX = width - safePadX - cardW;
      const cardY = safePadY + Math.round(54 * scale);
      const radius = Math.round(16 * scale);

      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = 24 * scale;
      ctx.shadowOffsetY = 8 * scale;

      drawRoundedRect(ctx, cardX, cardY, cardW, cardH, radius);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.shadowColor = 'transparent';

      // Image crop (cover) inside top frame
      const imgPad = Math.round(8 * scale);
      const imgX = cardX + imgPad;
      const imgY = cardY + imgPad;
      const imgW = cardW - imgPad * 2;
      const imgH = cardH - Math.round(42 * scale);

      ctx.save();
      drawRoundedRect(ctx, imgX, imgY, imgW, imgH, Math.round(10 * scale));
      ctx.clip();

      const imgRatio = img.naturalWidth / img.naturalHeight;
      const boxRatio = imgW / imgH;
      let sx = 0, sy = 0, sw = img.naturalWidth, sh = img.naturalHeight;
      if (imgRatio > boxRatio) {
        sw = img.naturalHeight * boxRatio;
        sx = (img.naturalWidth - sw) / 2;
      } else {
        sh = img.naturalWidth / boxRatio;
        sy = (img.naturalHeight - sh) / 2;
      }
      ctx.drawImage(img, sx, sy, sw, sh, imgX, imgY, imgW, imgH);
      ctx.restore();

      // Caption inside Polaroid bottom margin
      ctx.fillStyle = '#14161B';
      ctx.font = `700 ${Math.round(12.5 * scale)}px ${fontFamily}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const cap = `${frame.activeStop.name}${frame.activeStop.dateLabel ? ` · ${frame.activeStop.dateLabel}` : ''}`;
      if (frame.activeStop.note?.trim()) {
        ctx.fillText(cap, imgX + 4 * scale, cardY + cardH - 25 * scale, imgW - 8 * scale);
        ctx.fillStyle = '#525866';
        ctx.font = `500 ${Math.round(10.5 * scale)}px ${fontFamily}`;
        ctx.fillText(frame.activeStop.note.trim(), imgX + 4 * scale, cardY + cardH - 11 * scale, imgW - 8 * scale);
      } else {
        ctx.fillText(cap, imgX + 4 * scale, cardY + cardH - 17 * scale, imgW - 8 * scale);
      }
      ctx.restore();
    }
  } else if (frame.phase === 'dwell' && frame.activeStop?.note?.trim()) {
    // Sleek note caption toast when a stop has a note but no photo
    const noteAlpha =
      frame.legDwellProgress < 0.2
        ? frame.legDwellProgress / 0.2
        : frame.legDwellProgress > 0.82
          ? (1 - frame.legDwellProgress) / 0.18
          : 1;
    if (noteAlpha > 0.02) {
      ctx.save();
      ctx.globalAlpha = noteAlpha;
      const noteText = frame.activeStop.note.trim();
      ctx.font = `600 ${Math.round(13.5 * scale)}px ${fontFamily}`;
      const maxW = width - safePadX * 2 - 24 * scale;
      const textW = Math.min(maxW, ctx.measureText(noteText).width);
      const boxW = textW + 28 * scale;
      const boxH = Math.round(34 * scale);
      const boxX = (width - boxW) / 2;
      const boxY = height - safePadY - Math.round(68 * scale);
      drawRoundedRect(ctx, boxX, boxY, boxW, boxH, boxH / 2);
      ctx.fillStyle = theme.hudPillBg;
      ctx.fill();
      ctx.strokeStyle = theme.isDark ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.08)';
      ctx.lineWidth = Math.max(1, scale);
      ctx.stroke();
      ctx.fillStyle = theme.hudPillText;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(noteText, width / 2, boxY + boxH / 2, maxW);
      ctx.restore();
    }
  }

  // 4. BOTTOM-LEFT CUMULATIVE DISTANCE ODOMETER
  if (settings.showDistance && frame.outroOpacity < 0.85 && frame.introOpacity < 0.85) {
    ctx.save();
    ctx.globalAlpha = (1 - frame.outroOpacity) * (1 - frame.introOpacity);
    const distStr = formatDistance(frame.cumulativeDistanceKm, settings.distanceUnit);
    ctx.font = `700 ${Math.round(21 * scale)}px ${fontFamily}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = theme.hudTextColor;
    ctx.shadowColor = theme.isDark ? 'rgba(0,0,0,0.6)' : 'rgba(255,255,255,0.8)';
    ctx.shadowBlur = 10 * scale;
    ctx.shadowOffsetY = 2 * scale;
    ctx.fillText(distStr, safePadX, height - safePadY);

    // Subtle date pill right above odometer if active stop has date
    if (frame.activeStop?.dateLabel) {
      ctx.font = `600 ${Math.round(13 * scale)}px ${fontFamily}`;
      ctx.globalAlpha = (1 - frame.outroOpacity) * 0.78;
      ctx.fillText(frame.activeStop.dateLabel, safePadX, height - safePadY - 26 * scale);
    }
    ctx.restore();
  }

  // 5. BOTTOM-RIGHT SUBTLE LEGAFLY MARK
  if (settings.watermark) {
    ctx.save();
    ctx.globalAlpha = 0.62;
    ctx.font = `600 ${Math.round(13 * scale)}px ${fontFamily}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = theme.hudTextColor;
    ctx.shadowColor = theme.isDark ? 'rgba(0,0,0,0.45)' : 'rgba(255,255,255,0.6)';
    ctx.shadowBlur = 6 * scale;
    ctx.fillText('✈ LegaFly', width - safePadX, height - safePadY);
    ctx.restore();
  }

  // 6. CINEMATIC OUTRO SUMMARY CARD ("En resumen") with smooth lift & longer readable hold
  if (frame.outroOpacity > 0.01 && settings.outroSummary) {
    ctx.save();
    ctx.globalAlpha = frame.outroOpacity;

    const hasOutroSub = Boolean(settings.outroSubtitle?.trim());
    const cardW = Math.min(width - safePadX * 2, Math.round(426 * scale));
    const cardH = Math.round((hasOutroSub ? 248 : 222) * scale);
    const slideUp = (1 - frame.outroOpacity) * 22 * scale;
    const cardX = (width - cardW) / 2;
    const cardY = height - safePadY - cardH - Math.round(18 * scale) + slideUp;
    const radius = Math.round(24 * scale);

    drawRoundedRect(ctx, cardX, cardY, cardW, cardH, radius);
    ctx.fillStyle = theme.isDark ? 'rgba(12, 15, 22, 0.88)' : 'rgba(255, 255, 255, 0.92)';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.42)';
    ctx.shadowBlur = 34 * scale;
    ctx.shadowOffsetY = 12 * scale;
    ctx.fill();

    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = theme.isDark ? 'rgba(255, 255, 255, 0.16)' : 'rgba(0, 0, 0, 0.1)';
    ctx.lineWidth = Math.max(1, 1.4 * scale);
    ctx.stroke();

    const fg = theme.isDark ? '#F8FAFC' : '#111827';
    const muted = theme.isDark ? 'rgba(226, 232, 240, 0.72)' : 'rgba(55, 65, 81, 0.75)';

    // Title
    ctx.fillStyle = fg;
    ctx.font = `800 ${Math.round(23 * scale)}px ${fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(
      settings.title || 'Resumen del viaje',
      width / 2,
      cardY + 22 * scale,
      cardW - 36 * scale
    );

    // Country flags strip
    const flagsStr = timeline.uniqueCountries
      .slice(0, 10)
      .map((c) => countryCodeToFlag(c.code))
      .join('  ');
    ctx.font = `600 ${Math.round(20 * scale)}px ${fontFamily}`;
    ctx.fillText(flagsStr, width / 2, cardY + 58 * scale, cardW - 32 * scale);

    // Hairline divider
    ctx.strokeStyle = theme.isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)';
    ctx.lineWidth = Math.max(1, 1 * scale);
    ctx.beginPath();
    ctx.moveTo(cardX + 24 * scale, cardY + 100 * scale);
    ctx.lineTo(cardX + cardW - 24 * scale, cardY + 100 * scale);
    ctx.stroke();

    // 3 Stats Columns: Distance | Paradas | Países
    const colW = cardW / 3;
    const stats = [
      { value: formatDistance(timeline.totalDistanceKm, settings.distanceUnit), label: 'Distancia' },
      { value: String(timeline.legs.length + 1), label: 'Paradas' },
      { value: String(timeline.uniqueCountries.length), label: 'Países' },
    ];

    stats.forEach((st, idx) => {
      const cx = cardX + colW * idx + colW / 2;
      ctx.fillStyle = fg;
      ctx.font = `800 ${Math.round(20 * scale)}px ${fontFamily}`;
      ctx.fillText(st.value, cx, cardY + 118 * scale, colW - 14 * scale);

      ctx.fillStyle = muted;
      ctx.font = `500 ${Math.round(12.5 * scale)}px ${fontFamily}`;
      ctx.fillText(st.label, cx, cardY + 149 * scale, colW - 14 * scale);
    });

    // Route start -> end footer line
    const firstLeg = timeline.legs[0];
    const lastLeg = timeline.legs[timeline.legs.length - 1];
    if (firstLeg && lastLeg) {
      ctx.fillStyle = muted;
      ctx.font = `600 ${Math.round(12.5 * scale)}px ${fontFamily}`;
      const routeLine = `${firstLeg.fromStop.name}  →  ${lastLeg.toStop.name}`;
      ctx.fillText(routeLine, width / 2, cardY + 184 * scale, cardW - 40 * scale);
    }

    // Optional closing message ("¡Hasta la próxima aventura!")
    if (hasOutroSub) {
      ctx.fillStyle = fg;
      ctx.font = `600 ${Math.round(13.5 * scale)}px ${fontFamily}`;
      ctx.fillText(
        settings.outroSubtitle.trim(),
        width / 2,
        cardY + 212 * scale,
        cardW - 40 * scale
      );
    }

    ctx.restore();
  }

  ctx.restore();
}
