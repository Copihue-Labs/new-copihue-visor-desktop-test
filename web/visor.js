const VAR_CONFIGS = {
    densidad_hab_ha: { label: "Densidad (hab/ha)" },
    n_per: { label: "Población Total" },
    n_vp: { label: "Total Viviendas" },
    prom_edad: { label: "Promedio de Edad" },
    n_inmigrantes: { label: "Población Inmigrante" },
    n_viv_hacinadas: { label: "Viviendas Hacinadas" },
    n_pueblos_orig: { label: "Pueblos Originarios" },
    n_discapacidad: { label: "Pers. con Discapacidad" },
    n_hog: { label: "Total Hogares" },
    n_internet: { label: "Acceso a Internet" },
    prom_escolaridad18: { label: "Promedio Escolaridad (18+)" },
    n_cine_terciaria_maestria_doctorado: { label: "Nivel Superior/Postgrado (Total)" },
    n_asistencia_superior: { label: "Asiste a Edu. Superior" },
    n_analfabet: { label: "Población Analfabeta" }
};

const PALETTES = {
    Semaforo: { colors: ["#d62828", "#fcbf49", "#00b4d8"], label: "Semáforo (R-A-V)" },
    Copihue: { colors: ["hsl(227, 75%, 30%)", "hsl(1, 73%, 43%)", "hsl(35, 90%, 55%)"], label: "Copihue (Brand)" },
    Viridis: { colors: ["#440154", "#3b528b", "#21918c", "#5ec962", "#fde725"], label: "Viridis" },
    YlOrRd: { colors: "YlOrRd", label: "YlOrRd (Warm)" },
    YlGnBu: { colors: "YlGnBu", label: "YlGnBu (Classic)" }
};

let deckgl = null;
let censusData = null; // Stable FeatureCollection reference (avoids GPU re-triangulation!)
let aprData = null;
let showAPR = false;
let showBorders = false;
let paletteInverted = false;
let rangeSlider = null;

// Cached classification state so opacity/palette/border changes never re-sort or re-run Jenks.
let statsCache = {
    key: "",
    sortedValues: [],
    minThreshold: -Infinity,
    maxThreshold: Infinity,
    breaks: [],
    visibleCount: 0,
    visiblePop: 0
};
let currentColors = [];

function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    }[ch]));
}

function toggleSidebar() {
    document.getElementById("sidebar")?.classList.toggle("collapsed");
    document.getElementById("sidebar-toggle")?.classList.toggle("collapsed-toggle");
    setTimeout(() => {
        window.dispatchEvent(new Event("resize"));
        if (deckgl) deckgl.setProps({ width: "100%", height: "100%" });
    }, 300);
}

function getColorForValue(val) {
    if (val === null || val === undefined || val === 0 || statsCache.breaks.length === 0) {
        return [240, 240, 240, 60];
    }
    for (let i = 0; i < statsCache.breaks.length; i++) {
        if (val <= statsCache.breaks[i]) return currentColors[i];
    }
    return currentColors[currentColors.length - 1];
}

const OFFLINE_STYLE = {
    version: 8,
    sources: {},
    layers: [{ id: "offline-bg", type: "background", paint: { "background-color": "#eef2f6" } }]
};

function updateMapStyle() {
    const val = document.getElementById("map-style-select")?.value;
    if (!deckgl || !val) return;
    let style = val;
    if (val === "offline") {
        style = OFFLINE_STYLE;
    } else if (val === "osm") {
        style = {
            version: 8,
            sources: {
                osm: {
                    type: "raster",
                    tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
                    tileSize: 256,
                    attribution: "&copy; OpenStreetMap contributors"
                }
            },
            layers: [{ id: "osm-layer", type: "raster", source: "osm", minzoom: 0, maxzoom: 19 }]
        };
    } else if (val === "esri-satellite") {
        style = {
            version: 8,
            sources: {
                esri: {
                    type: "raster",
                    tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
                    tileSize: 256,
                    attribution: "Tiles &copy; Esri"
                }
            },
            layers: [{ id: "esri-layer", type: "raster", source: "esri", minzoom: 0, maxzoom: 19 }]
        };
    }
    deckgl.setProps({ mapStyle: style });
}

function computeBreaks(values, nClasses, method) {
    if (values.length < nClasses) return [];
    let sample = values;
    const statusEl = document.getElementById("jenks-status");
    if (values.length > 15000) {
        const step = Math.ceil(values.length / 15000);
        sample = [];
        for (let i = 0; i < values.length; i += step) sample.push(values[i]);
        if (statusEl) statusEl.innerText = `* Clasificación sobre muestra (${sample.length.toLocaleString()})`;
    } else if (statusEl) {
        statusEl.innerText = "";
    }

    if (method === "jenks") {
        return ss.ckmeans(sample, nClasses).map((cluster) => cluster[cluster.length - 1]);
    }
    if (method === "quantiles") {
        const out = [];
        for (let i = 1; i <= nClasses; i++) out.push(ss.quantile(sample, i / nClasses));
        return out;
    }
    const min = sample[0];
    const max = sample[sample.length - 1];
    const step = (max - min) / nClasses;
    const out = [];
    for (let i = 1; i <= nClasses; i++) out.push(min + step * i);
    return out;
}

function updateLegend(label, breaks, hexColors, methodText) {
    const titleEl = document.getElementById("legend-title");
    const scaleEl = document.getElementById("legend-scale");
    const noteEl = document.getElementById("legend-note");
    if (titleEl) titleEl.innerText = label;
    if (!scaleEl) return;

    scaleEl.innerHTML = "";
    if (!breaks.length) {
        scaleEl.innerText = "Sin datos visibles";
        return;
    }
    if (noteEl) noteEl.innerText = `${methodText} (${breaks.length} clases)`;

    const uniqueBreaks = [];
    const uniqueColors = [];
    breaks.forEach((b, i) => {
        if (i === 0 || b !== breaks[i - 1]) {
            uniqueBreaks.push(b);
            uniqueColors.push(hexColors[i]);
        }
    });

    uniqueBreaks.forEach((b, i) => {
        const row = document.createElement("div");
        row.className = "scale-item";
        const lo = i === 0 ? "0" : uniqueBreaks[i - 1].toFixed(1);
        row.innerHTML = `<div class="color-box" style="background:${uniqueColors[i]}"></div>${lo} – ${b.toFixed(1)}`;
        scaleEl.appendChild(row);
    });
}

function recomputeStatsIfNeeded(varKey, showUrbano, showRural, rangePct, nClasses, method) {
    if (!censusData) return;

    const filterKey = `${varKey}|${showUrbano}|${showRural}`;
    if (statsCache.filterKey !== filterKey) {
        const vals = [];
        for (const f of censusData.features) {
            const area = (f.properties.AREA_C || "").toUpperCase();
            if (area === "URBANO" && !showUrbano) continue;
            if (area === "RURAL" && !showRural) continue;
            const v = f.properties[varKey];
            if (v !== null && v !== undefined) vals.push(v);
        }
        vals.sort((a, b) => a - b);
        statsCache.filterKey = filterKey;
        statsCache.sortedValues = vals;
    }

    const fullKey = `${filterKey}|${rangePct[0].toFixed(1)}-${rangePct[1].toFixed(1)}|${nClasses}|${method}`;
    if (statsCache.key === fullKey) return;

    const vals = statsCache.sortedValues;
    let minV = -Infinity;
    let maxV = Infinity;
    if (vals.length > 0) {
        minV = ss.quantileSorted(vals, rangePct[0] / 100);
        maxV = ss.quantileSorted(vals, rangePct[1] / 100);
        const fmt = (v) => (v % 1 === 0 ? v.toLocaleString() : v.toFixed(1));
        document.getElementById("range-min-val").innerText = `P${Math.round(rangePct[0])} (${fmt(minV)})`;
        document.getElementById("range-max-val").innerText = `P${Math.round(rangePct[1])} (${fmt(maxV)})`;
    }

    const inRange = [];
    let visibleCount = 0;
    let visiblePop = 0;
    for (const f of censusData.features) {
        const area = (f.properties.AREA_C || "").toUpperCase();
        if (area === "URBANO" && !showUrbano) continue;
        if (area === "RURAL" && !showRural) continue;
        const v = f.properties[varKey] ?? 0;
        if (v < minV || v > maxV) continue;
        visibleCount++;
        visiblePop += f.properties.n_per || 0;
        if (v > 0) inRange.push(v);
    }
    inRange.sort((a, b) => a - b);

    statsCache.key = fullKey;
    statsCache.minThreshold = minV;
    statsCache.maxThreshold = maxV;
    statsCache.breaks = computeBreaks(inRange, nClasses, method);
    statsCache.visibleCount = visibleCount;
    statsCache.visiblePop = visiblePop;
}

function updateLayers(resetSlider = false) {
    if (!deckgl || !censusData || !rangeSlider?.noUiSlider) return;

    const varKey = document.getElementById("var-select").value;
    const paletteKey = document.getElementById("palette-select").value;
    const nClasses = parseInt(document.getElementById("classes-select").value, 10);
    const methodEl = document.getElementById("method-select");
    const method = methodEl.value;
    const showUrbano = document.getElementById("area-urbano").checked;
    const showRural = document.getElementById("area-rural").checked;
    const opacity = parseInt(document.getElementById("opacity-slider").value, 10) / 100;

    if (resetSlider) {
        rangeSlider.noUiSlider.set([0, 100]);
    }
    const rangePct = rangeSlider.noUiSlider.get().map(Number);

    recomputeStatsIfNeeded(varKey, showUrbano, showRural, rangePct, nClasses, method);

    const hexPalette = chroma.scale(PALETTES[paletteKey].colors).colors(nClasses);
    if (paletteInverted) hexPalette.reverse();
    currentColors = hexPalette.map((c) => chroma(c).rgb());

    updateLegend(VAR_CONFIGS[varKey].label, statsCache.breaks, hexPalette, methodEl.options[methodEl.selectedIndex].text);

    const hasFilterExt = Boolean(deck.DataFilterExtension);
    const censusLayerProps = {
        id: "census-layer",
        data: censusData, // Stable reference — GPU keeps triangulated buffers!
        pickable: true,
        stroked: showBorders,
        filled: true,
        lineWidthUnits: "pixels",
        getLineWidth: showBorders ? 1 : 0,
        lineWidthMinPixels: showBorders ? 0.5 : 0,
        getLineColor: [0, 0, 0, 120],
        opacity,
        getFillColor: (f) => getColorForValue(f.properties[varKey]),
        updateTriggers: {
            getFillColor: [statsCache.key, paletteKey, paletteInverted],
            getLineWidth: [showBorders]
        }
    };

    if (hasFilterExt) {
        censusLayerProps.extensions = [new deck.DataFilterExtension({ filterSize: 1 })];
        censusLayerProps.getFilterValue = (f) => {
            const area = (f.properties.AREA_C || "").toUpperCase();
            if (area === "URBANO" && !showUrbano) return -1;
            if (area === "RURAL" && !showRural) return -1;
            const v = f.properties[varKey] ?? 0;
            return v >= statsCache.minThreshold && v <= statsCache.maxThreshold ? 1 : -1;
        };
        censusLayerProps.filterRange = [0.5, 1.5];
        censusLayerProps.updateTriggers.getFilterValue = [statsCache.key];
    }

    const layers = [new deck.GeoJsonLayer(censusLayerProps)];

    if (showAPR && aprData) {
        layers.push(
            new deck.ScatterplotLayer({
                id: "apr-layer",
                data: aprData.features,
                pickable: true,
                opacity: 0.9,
                stroked: true,
                filled: true,
                radiusMinPixels: 5,
                radiusMaxPixels: 14,
                getPosition: (f) => f.geometry.coordinates,
                getFillColor: [0, 119, 255],
                getLineColor: [255, 255, 255],
                getLineWidth: 1.5
            })
        );
    }

    deckgl.setProps({ layers });

    const infoEl = document.getElementById("selected-info");
    if (infoEl) {
        let html = `Polígonos visibles: ${statsCache.visibleCount.toLocaleString()}<br>Población: ${Math.round(statsCache.visiblePop).toLocaleString()}`;
        if (showAPR && aprData) html += `<br>Sistemas APR: ${aprData.features.length.toLocaleString()}`;
        infoEl.innerHTML = html;
    }
}

async function toggleAPRLayer(checked) {
    showAPR = checked;
    if (showAPR && !aprData) {
        try {
            const raw = await window.CopihuePlatform.loadGeoJson("data/Agua_potable_rural.geojson");
            aprData = {
                type: "FeatureCollection",
                features: raw.features.filter((f) => String(f.properties.COD || "").startsWith("06"))
            };
        } catch (err) {
            console.error("Failed loading APR layer:", err);
        }
    }
    updateLayers();
}

function handleLocalFileUpload(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
        try {
            const parsed = JSON.parse(String(reader.result));
            if (parsed.type !== "FeatureCollection" || !Array.isArray(parsed.features)) {
                throw new Error("El archivo debe ser un GeoJSON FeatureCollection.");
            }
            censusData = parsed;
            statsCache = { key: "", filterKey: "", sortedValues: [], minThreshold: -Infinity, maxThreshold: Infinity, breaks: [], visibleCount: 0, visiblePop: 0 };
            updateLayers(true);
        } catch (err) {
            alert(`No se pudo cargar el GeoJSON: ${err.message}`);
        }
    };
    reader.readAsText(file);
}

function renderSidebar() {
    const container = document.querySelector(".sidebar-content");
    if (!container) return;

    const varOptions = Object.entries(VAR_CONFIGS)
        .map(([k, cfg]) => `<option value="${k}">${cfg.label}</option>`)
        .join("");

    const paletteOptions = Object.entries(PALETTES)
        .map(([k, cfg]) => `<option value="${k}">${cfg.label}</option>`)
        .join("");

    container.innerHTML = `
        <div class="control-group">
            <label class="group-label">Mapa Base</label>
            <select id="map-style-select" onchange="updateMapStyle()">
                <option value="https://basemaps.cartocdn.com/gl/positron-gl-style/style.json">Claro (Carto)</option>
                <option value="https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json">Oscuro (Carto)</option>
                <option value="osm">OpenStreetMap</option>
                <option value="esri-satellite">Satelital (Esri)</option>
                <option value="offline">Sin mapa base (Offline)</option>
            </select>
        </div>

        <div class="control-group">
            <label class="group-label">Variable Censal</label>
            <select id="var-select" onchange="updateLayers(true)">${varOptions}</select>
        </div>

        <div class="control-group">
            <label class="group-label">Tipo de Área</label>
            <div style="display:flex; gap:18px; font-size:0.85rem;">
                <label style="display:flex; align-items:center; cursor:pointer;">
                    <input type="checkbox" id="area-urbano" checked onchange="updateLayers()" style="margin-right:7px;"> Urbana
                </label>
                <label style="display:flex; align-items:center; cursor:pointer;">
                    <input type="checkbox" id="area-rural" checked onchange="updateLayers()" style="margin-right:7px;"> Rural
                </label>
            </div>
        </div>

        <div class="control-group">
            <label class="group-label">Filtrar Rango (Percentiles)</label>
            <div id="range-slider" style="margin: 14px 10px 0 10px;"></div>
            <div class="range-values">
                <span id="range-min-val">P0</span>
                <span id="range-max-val">P100</span>
            </div>
        </div>

        <div class="control-group">
            <label class="group-label">Clasificación y Clases</label>
            <div style="display:flex; gap:8px;">
                <select id="method-select" onchange="updateLayers()" style="flex:1.4;">
                    <option value="jenks" selected>Natural Breaks</option>
                    <option value="quantiles">Quantiles</option>
                    <option value="equal">Equal Intervals</option>
                </select>
                <select id="classes-select" onchange="updateLayers()" style="flex:0.8;">
                    <option value="3">3</option>
                    <option value="5" selected>5</option>
                    <option value="8">8</option>
                    <option value="10">10</option>
                </select>
            </div>
        </div>

        <div class="control-group">
            <label class="group-label">Paleta</label>
            <div style="display:flex; gap:8px;">
                <select id="palette-select" onchange="updateLayers()" style="flex:1;">${paletteOptions}</select>
                <button onclick="paletteInverted=!paletteInverted; updateLayers();" title="Invertir paleta" style="padding:0 12px; border-radius:6px; border:1px solid #ddd; background:#fff; cursor:pointer;">⇄</button>
            </div>
        </div>

        <div class="control-group">
            <label class="group-label">Transparencia</label>
            <input type="range" id="opacity-slider" min="0" max="100" value="80" oninput="updateLayers()" style="width:100%; accent-color:#e63946;">
        </div>

        <div class="control-group">
            <label class="group-label">Capas</label>
            <div style="display:flex; flex-direction:column; gap:8px; font-size:0.85rem;">
                <label style="display:flex; align-items:center; cursor:pointer;">
                    <input type="checkbox" id="layer-borders" onchange="showBorders=this.checked; updateLayers();" style="margin-right:7px;"> Bordes de manzanas
                </label>
                <label style="display:flex; align-items:center; cursor:pointer;">
                    <input type="checkbox" id="layer-apr" onchange="toggleAPRLayer(this.checked)" style="margin-right:7px;"> Agua Potable Rural (APR)
                </label>
            </div>
        </div>

        <div class="control-group">
            <label class="group-label">Cargar otro GeoJSON local</label>
            <input type="file" id="local-geojson-input" accept=".json,.geojson" style="display:none;" onchange="handleLocalFileUpload(event)">
            <button class="action-btn" onclick="document.getElementById('local-geojson-input').click()">Abrir GeoJSON…</button>
        </div>
    `;
}

async function init() {
    renderSidebar();

    const badge = document.getElementById("runtime-badge");
    if (badge) {
        badge.innerText = await window.CopihuePlatform.getRuntimeLabel();
    }

    const sliderEl = document.getElementById("range-slider");
    noUiSlider.create(sliderEl, {
        start: [0, 100],
        connect: true,
        range: { min: 0, max: 100 }
    });
    rangeSlider = sliderEl;
    rangeSlider.noUiSlider.on("change", () => updateLayers());

    const initialOnline = navigator.onLine !== false;
    if (!initialOnline) {
        const styleSelect = document.getElementById("map-style-select");
        if (styleSelect) styleSelect.value = "offline";
    }

    deckgl = new deck.DeckGL({
        container: "map-container",
        initialViewState: {
            longitude: -71.0,
            latitude: -34.4,
            zoom: 8.5,
            pitch: 0,
            bearing: 0
        },
        controller: true,
        mapStyle: initialOnline ? "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json" : OFFLINE_STYLE,
        layers: [],
        getTooltip: ({ object }) => {
            if (!object) return null;
            const p = object.properties || {};
            if (p.LOCALIDAD && !p.MANZENT) {
                return {
                    html: `<div style="padding:8px;font-size:12px;"><strong>APR: ${escapeHtml(p.LOCALIDAD)}</strong><br>Comuna: ${escapeHtml(p.COMUNA)}<br>Código: ${escapeHtml(p.COD)}</div>`,
                    style: { backgroundColor: "#fff", color: "#333", borderRadius: "4px" }
                };
            }
            const varKey = document.getElementById("var-select").value;
            const val = p[varKey];
            const fmt = val == null ? "N/A" : (varKey.startsWith("prom") || varKey.includes("densidad") ? Number(val).toFixed(2) : Math.round(val).toLocaleString());
            return {
                html: `<div style="padding:8px;font-size:12px;"><strong>${escapeHtml(VAR_CONFIGS[varKey].label)}: ${escapeHtml(fmt)}</strong><br><span style="color:#666;">${escapeHtml(p.AREA_C)} — ${escapeHtml(p.COMUNA)}</span><br>Población: ${Math.round(p.n_per || 0).toLocaleString()} | Viviendas: ${Math.round(p.n_vp || 0).toLocaleString()}</div>`,
                style: { backgroundColor: "#fff", color: "#333", borderRadius: "4px" }
            };
        }
    });

    try {
        censusData = await window.CopihuePlatform.loadGeoJson("data/region_6.json");
        updateLayers(true);
    } catch (err) {
        console.error("Failed loading default region:", err);
        document.getElementById("selected-info").innerText = `Error cargando datos: ${err.message}`;
    }
}

window.addEventListener("DOMContentLoaded", init);
