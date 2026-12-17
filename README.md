# LegaFly — Vídeo de Viajes 3D

[![Deploy to GitHub Pages](https://github.com/Edgarmejiav/legaFly/actions/workflows/deploy.yml/badge.svg)](https://github.com/Edgarmejiav/legaFly/actions/workflows/deploy.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-white.svg)](LICENSE)
![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-WebGL2-000000?logo=threedotjs)
![WebCodecs](https://img.shields.io/badge/Export-MP4%20H.264%20%2B%20AAC-10B981)

Aplicación web para convertir cualquier itinerario de viaje en un vídeo cinematográfico sobre un **globo 3D interactivo**, con exportación directa a **MP4 (H.264 + audio AAC)**, **WebM** y **póster PNG** 100% en el navegador — sin cuentas, sin API keys y sin marcas forzadas.

## Características

| Módulo | Qué incluye |
|---|---|
| **Globo 3D y 8 estilos** | `Graphite`, `Midnight`, `Light`, `Rose`, `Sage`, `Ocean`, `Nature` y `Satellite` HD con relieve, fronteras vectoriales y resaltado progresivo de países visitados. |
| **6 vehículos 3D esculpidos** | Avión Jet, Avión Jumbo (arcos geodésicos elevados), Coche, Autobús, Tren bala y Barco, con ondas de llegada (*arrival pulse*) en cada parada. |
| **Rutas reales por carretera (OSRM)** | Los tramos en coche, autobús y tren trazan automáticamente las curvas reales de carretera vía OSRM (con respaldo geodésico automático). |
| **3 formas de crear tu ruta** | Buscador instantáneo de ciudades/aeropuertos + OpenStreetMap, **escritura en lenguaje natural** (*«Madrid a París en tren, luego Tokio en avión»*) o importación de archivos **GPX / KML / GeoJSON**. |
| **Cámaras y efectos** | Cámara **Cinemática**, **Seguimiento** (*chase cam*) y **Cenital**, estilos de línea (**Sólida**, **Brillo**, **Punteada**), control rápido de velocidad (`1×`, `1.25×`, `1.5×`, `2×` y rango `0.6×–3×`). |
| **Recuerdos y resumen** | Fotos Polaroid y notas por parada, contador de distancia animado (`km`/`mi`) y tarjeta final **«En resumen»**. |
| **Música y exportación MP4** | Pistas ambientales integradas o subida de tu propio `.mp3`/`.wav`, mezclado en **AAC** dentro del **MP4 H.264** renderizado fotograma a fotograma (720p / 1080p a 30/60 fps) en `9:16`, `4:5`, `1:1` y `16:9`. |
| **Guardar y compartir** | Guarda y reimporta todo el viaje en un archivo `.legafly.geojson` compatible con herramientas GIS. |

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

## Despliegue automático (GitHub Pages)

El flujo `.github/workflows/deploy.yml` compila y publica `dist/` en GitHub Pages en cada push a `main`. Para activarlo en tu repositorio: **Settings → Pages → Source: GitHub Actions**.

## Licencia

[MIT](LICENSE)
