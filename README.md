# LegaFly

Aplicación web para convertir itinerarios de viaje en vídeos cinematográficos sobre un globo 3D con exportación directa a **MP4 (H.264)**, **WebM** y **póster PNG** desde el navegador.

## Características

- **Globo 3D interactivo (Three.js)** con 8 estilos de mapa: `Graphite`, `Midnight`, `Light`, `Rose`, `Sage`, `Ocean`, `Nature` y `Satellite` (textura satelital HD local).
- **6 vehículos 3D**: Avión Jet, Avión Jumbo (arcos geodésicos elevados), Coche, Autobús, Tren bala y Barco.
- **Editor de paradas**: búsqueda rápida de ciudades/aeropuertos + geocodificación global (OpenStreetMap Nominatim), arrastrar para reordenar, fechas, fotos por parada y rutas de ejemplo.
- **Personalización completa**: control rápido de velocidad (`1×`, `1.25×`, `1.5×`, `2×` y rango `0.6×–3×`), giro inicial, cámara `Cinemática` o `Cenital`, formatos `9:16`, `4:5`, `1:1` y `16:9`, colores de ruta, resaltado de países y tarjeta final *En resumen*.
- **Exportación 100% local**: renderizado determinista fotograma a fotograma en 720p o 1080p (30/60 fps) usando WebCodecs + `mp4-muxer` (con respaldo automático a `MediaRecorder`).

## Desarrollo local

```bash
npm install
npm run dev
```

## Build de producción

```bash
npm run build
npm run preview
```
