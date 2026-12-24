# Copihue Visor — Shared Web + Desktop (Tauri v2) Prototype

Minimal parallel test repo demonstrating a **single shared frontend (`web/`)** deployed to both:
- **Web (Firebase Hosting):** `firebase.json` serves `web/`.
- **Desktop (macOS + Windows via Tauri v2):** `src-tauri/tauri.conf.json` bundles the exact same `web/` folder.

## Key Optimizations Included in This Prototype

- **Trimmed sample data:** `web/data/region_6.json` keeps only the 17 columns used by the visor and rounds coordinates to 5 decimal places (~144 MB → ~35 MB uncompressed).
- **Zero CPU re-triangulation on UI updates:** `visor.js` keeps a stable `FeatureCollection` reference for `deck.GeoJsonLayer`, uses GPU `DataFilterExtension` for Urbano/Rural and percentile filtering, and caches sorted values & Jenks breaks so opacity/palette/border updates are instant.
- **Self-contained frontend code:** All pinned JS/CSS dependencies (`deck.gl@8.9.36`, `maplibre-gl@3.6.2`, `simple-statistics@7.8.3`, `chroma-js@2.4.2`, `noUiSlider@15.7.1`) are vendored locally in `web/vendor/` with an automatic offline basemap fallback (`Sin mapa base (Offline)`).
- **Dropbox-safe Rust builds:** `.cargo/config.toml` directs Cargo build artifacts to `/tmp/copihue-visor-tauri-target`.

## Quick Start

### 1. Install JS dependencies
```bash
npm install
```

### 2. Run as a Web App (same as Firebase Hosting)
```bash
npm run web
# Open http://localhost:8080
```

### 3. Run as a Native Desktop App (Tauri v2)
```bash
npm run dev
```

### 4. Build Native Installers
- **macOS (`.app` / `.dmg`):** run `npm run build` on macOS.
- **Windows (`.msi` / `.exe`):** run `npm run build` on Windows (or via a GitHub Actions `windows-latest` runner).

## Next Steps for National Scale

- Convert national census geometries to **PMTiles** (`tippecanoe`) so all 16 regions load instantaneously without bundling large GeoJSON files inside the installer.
