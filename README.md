# Konar — Motorcycle Curvy Roundtrip PWA

**Konar** is an installable Progressive Web App (PWA) for planning **Direct, Curvy, and Supercurvy** motorcycle roundtrip loops and A→B rides with a live **Start Ride** turn-by-turn navigation cockpit — built 100% on **free, zero-API-key OpenStreetMap services**.

## Features

- **Roundtrip Loop Generator**
  - **Duration Slider (1–8 levels):** Targets `43 km` to `350 km` (`floor(350 × level / 8)`).
  - **3×3 Compass Rose Direction:** `N`, `NE`, `E`, `SE`, `S`, `SW`, `W`, `NW`, and `Random` with anti-repetition bearing jitter (`0–19°`) and automatic inland shift near coastlines.
  - **Route Types:** **Direct** (`fastest`), **Curvy** (`curvature`), and **Supercurvy** (`super_curvature`) — evaluates multiple motorcycle loop candidates and picks the twistiest real road loop.
- **Real Curvature Heatmap & Telemetry**
  - Color-codes road segments into **Straight (blue)**, **Curvy (amber)**, and **Twisties (red)** with a `0–100` Twistiness score, average `°/km`, sharp bend count, and overlap percentage.
- **Start Ride Live Navigation Cockpit**
  - Full-screen 3D heading-up follow camera (`pitch: 56°`), live GPS tracking (`watchPosition`), real-time speed (`km/h`), remaining distance, ETA, progress bar, **Web Speech voice guidance**, **Screen Wake Lock**, and built-in **Sim** demo mode so you can preview any route before riding.
- **Installable PWA & GPX Export**
  - Offline app shell caching (`sw.js`), Web App Manifest (`manifest.webmanifest`), custom icons, and one-click `.gpx` download.
- **100% Free Map & Routing APIs (No API Keys)**
  - **Maps:** [OpenFreeMap](https://openfreemap.org/) (`Liberty`, `Bright`, `Positron`) + OpenStreetMap Classic raster tiles via MapLibre GL JS.
  - **Motorcycle Routing:** [Valhalla OpenStreetMap](https://valhalla1.openstreetmap.de/) (`costing: "motorcycle"`) with automatic [OSRM](https://router.project-osrm.org/) fallback.
  - **Search & Geocoding:** [Photon (Komoot)](https://photon.komoot.io/).

## Run Locally

```bash
npm start
# Opens at http://localhost:5173
```

Because Konar runs 100% client-side, you can also host the repository directly on **GitHub Pages** for instant HTTPS PWA installation on Android & iOS.
