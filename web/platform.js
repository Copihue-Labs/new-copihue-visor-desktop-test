/**
 * Thin platform adapter shared by Web (Firebase Hosting) and Desktop (Tauri v2).
 * Keeps all map/UI code in visor.js completely environment-agnostic.
 */
(function () {
    const isTauri = Boolean(window.__TAURI_INTERNALS__ || window.__TAURI__);

    async function getRuntimeLabel() {
        if (!isTauri) return "Web";
        try {
            const invoke = window.__TAURI__?.core?.invoke;
            if (invoke) {
                const info = await invoke("runtime_info");
                return `Desktop · ${info.platform}`;
            }
        } catch (err) {
            console.warn("Could not read Tauri runtime info:", err);
        }
        return "Desktop (Tauri)";
    }

    async function loadGeoJson(relativePath) {
        const response = await fetch(relativePath);
        if (!response.ok) {
            throw new Error(`HTTP ${response.status} loading ${relativePath}`);
        }
        return response.json();
    }

    window.CopihuePlatform = {
        isDesktop: isTauri,
        getRuntimeLabel,
        loadGeoJson
    };
})();
