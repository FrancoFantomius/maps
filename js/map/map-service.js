// maps Map Engine Module (Facade Pattern) - js/MapService.js

import * as maplibregl from 'maplibre-gl';
import { MarkerController, createPathPin, browserAccentColor } from '../markers/index.js';
import { MeasurementController } from '../measurement/index.js';
import { RoutingController } from '../routing/index.js';
import { GPSController } from '../gps/index.js';
import { ApiService, resolvePlaceLanguage } from '../api/index.js';
import { DarkMapStyle } from './dark-style.js';
import { LIBERTY_STYLE_URL, DARK_STYLE_URL, getLocalizedDarkStyle, getLocalizedLibertyStyle } from './localized-style.js';
import { TransitOverlay } from './transit-overlay.js';
import { parseUrlCoordinates, formatUrlCoordinates, updateUrlHash } from './url-hash.js';

const STORAGE_KEY_LAYER = 'maps_active_layer';
const STORAGE_KEY_LABELS = 'maps_labels_enabled';

export const MapService = {
    map: null,
    currentStyleKind: null,
    appliedStyleKey: null,
    _styleRequestId: 0,
    activeLayerKey: 'street',
    activeOverlays: { labels: false, bike: false, trekking: false, perspective: false, transport: false },
    isUrlLocationEnabled: true,
    isImperialUnits: false,
    highlightedPathCoords: null,
    displayedPathCoords: null,
    pathStartMarker: null,
    pathEndMarker: null,

    init() {
        let initialLat = 45.4064; // DEFAULT_LAT
        let initialLng = 11.8768; // DEFAULT_LNG
        let initialZoom = 13;
        const DEFAULT_ZOOM = 13;
        const MIN_ZOOM = 3;
        const MAX_ZOOM = 18;

        const savedUrlLocation = localStorage.getItem('maps_url_location_enabled');
        this.isUrlLocationEnabled = (savedUrlLocation === 'true' || savedUrlLocation === null);

        const savedImperial = localStorage.getItem('maps_imperial_units');
        this.isImperialUnits = (savedImperial === 'true');

        // Step 0: Check URL coordinates if enabled (highest priority when link is opened)
        const urlCoords = this.isUrlLocationEnabled ? parseUrlCoordinates() : null;
        let hasUrlLocation = false;

        // Synchronously check Step 2 (last position) and Step 3 (home address) for initial map creation
        const lastPos = this.getLastPosition();
        const savedHome = this.getHomeAddress();

        if (urlCoords) {
            initialLat = urlCoords.lat;
            initialLng = urlCoords.lng;
            initialZoom = urlCoords.zoom;
            hasUrlLocation = true;
        } else if (lastPos) {
            initialLat = lastPos.lat;
            initialLng = lastPos.lng;
            if (typeof lastPos.zoom === 'number') {
                initialZoom = lastPos.zoom;
            }
        } else if (savedHome) {
            initialLat = savedHome.lat;
            initialLng = savedHome.lng;
        }

        const savedLayer = localStorage.getItem(STORAGE_KEY_LAYER);
        this.activeLayerKey = (savedLayer === 'satellite' || savedLayer === 'topo') ? savedLayer : 'street';

        const savedPerspective = localStorage.getItem('maps_perspective_enabled');
        this.activeOverlays.perspective = (savedPerspective === 'true' || savedPerspective === null);
        const savedPitch = localStorage.getItem('maps_pitch');
        let initialPitch = savedPitch ? parseFloat(savedPitch) : 0;
        if (urlCoords && typeof urlCoords.pitch === 'number' && urlCoords.pitch > 0) {
            initialPitch = urlCoords.pitch;
        }

        const savedBearing = localStorage.getItem('maps_bearing');
        let initialBearing = savedBearing ? parseFloat(savedBearing) : 0;
        if (urlCoords && typeof urlCoords.bearing === 'number' && urlCoords.bearing !== 0) {
            initialBearing = urlCoords.bearing;
        }

        const isDark = document.documentElement.classList.contains('dark');
        this.currentStyleKind = isDark ? 'dark' : 'liberty';
        const styleLanguage = resolvePlaceLanguage();
        // Dark is a local object, so localize it synchronously. Liberty is a
        // remote JSON: start from the URL and swap in the localized object
        // once fetched (see _applyLibertyStyle), which re-fires style.load.
        const initialStyle = isDark ? getLocalizedDarkStyle(styleLanguage) : LIBERTY_STYLE_URL;
        this.currentStyleUrl = initialStyle;
        this.appliedStyleKey = `${this.currentStyleKind}:${styleLanguage}`;
        if (!isDark) this._applyLibertyStyle(styleLanguage);

        this.map = new maplibregl.Map({
            container: 'map',
            style: initialStyle,
            center: [initialLng, initialLat],
            zoom: initialZoom,
            minZoom: MIN_ZOOM,
            maxZoom: MAX_ZOOM,
            pitch: initialPitch,
            bearing: initialBearing,
            antialias: true
        });

        this.map.on('load', () => {
            this.setupMapLayersAndSources();
            this.updateUrlCoordinates();
        });

        this.map.on('style.load', () => {
            this.setupMapLayersAndSources();
        });

        // Re-label the map when the app language changes (e.g. en -> it).
        window.addEventListener('languageChanged', () => {
            if (this.map && this.currentStyleKind) this.setStyle(this.currentStyleKind === 'dark' ? DarkMapStyle : LIBERTY_STYLE_URL);
        });

        this.map.on('rotate', () => {
            const bearing = this.getBearing();
            const compassNeedle = document.getElementById('compass-needle');
            if (compassNeedle) {
                compassNeedle.style.transform = `rotate(${-bearing}deg)`;
            }

            const btnCompass = document.getElementById('btn-compass');
            if (btnCompass) {
                if (Math.round(bearing) !== 0) {
                    btnCompass.classList.add('is-active');
                } else {
                    btnCompass.classList.remove('is-active');
                }
            }

            const bearingValue = document.getElementById('bearing-value');
            if (bearingValue) {
                bearingValue.textContent = `${Math.round(bearing)}°`;
            }

            const bearingSlider = document.getElementById('bearing-slider');
            if (bearingSlider) {
                bearingSlider.value = Math.round(bearing);
            }

            localStorage.setItem('maps_bearing', bearing);
            this.updateUrlCoordinates();
        });

        this.map.on('pitch', () => {
            const pitch = this.getPitch();
            const pitchValue = document.getElementById('pitch-value');
            if (pitchValue) {
                pitchValue.textContent = `${Math.round(pitch)}°`;
            }
            const pitchSlider = document.getElementById('pitch-slider');
            if (pitchSlider) {
                pitchSlider.value = Math.round(pitch);
            }
            localStorage.setItem('maps_pitch', pitch);
            this.syncPerspectiveButtonState();
            this.updateUrlCoordinates();
        });

        this.map.on('moveend', () => {
            this.updateLayerSwitcherPreview();
            this.saveLastPosition();
            this.updateUrlCoordinates();
        });

        this.setupUrlListener();

        // Determine main startup view using priority chain:
        // 0. URL location -> 1. Current position -> 2. Previous last position -> 3. Home address -> 4. IP position
        this.determineStartupView(lastPos, savedHome, DEFAULT_ZOOM, hasUrlLocation);

        this.syncLayerSwitcherUI();
    },

    getLastPosition() {
        try {
            const saved = localStorage.getItem('maps_last_position');
            if (saved) {
                const parsed = JSON.parse(saved);
                if (parsed && typeof parsed.lat === 'number' && typeof parsed.lng === 'number') {
                    return parsed;
                }
            }
        } catch (e) {
            console.warn("Failed to parse last position from localStorage", e);
        }
        return null;
    },

    saveLastPosition() {
        if (!this.map) return;
        try {
            const center = this.map.getCenter();
            const zoom = this.map.getZoom();
            const pos = {
                lat: center.lat,
                lng: center.lng,
                zoom: zoom
            };
            localStorage.setItem('maps_last_position', JSON.stringify(pos));
        } catch (e) {
            console.warn("Failed to save last position to localStorage", e);
        }
    },

    getLocalCountryLocation() {
        const timeZone = (typeof Intl !== 'undefined' && Intl.DateTimeFormat) ? Intl.DateTimeFormat().resolvedOptions().timeZone : '';
        const lang = (navigator.language || (navigator.languages && navigator.languages[0]) || '').toLowerCase();

        const tzMap = {
            'Europe/Rome': { lat: 41.8719, lng: 12.5674, zoom: 6, country: 'Italy' },
            'Europe/San_Marino': { lat: 43.9424, lng: 12.4578, zoom: 10, country: 'San Marino' },
            'Europe/Vatican': { lat: 41.9029, lng: 12.4534, zoom: 12, country: 'Vatican City' },
            'Europe/Paris': { lat: 46.2276, lng: 2.2137, zoom: 6, country: 'France' },
            'Europe/Berlin': { lat: 51.1657, lng: 10.4515, zoom: 6, country: 'Germany' },
            'Europe/London': { lat: 55.3781, lng: -3.4360, zoom: 6, country: 'United Kingdom' },
            'Europe/Madrid': { lat: 40.4637, lng: -3.7492, zoom: 6, country: 'Spain' },
            'Europe/Vienna': { lat: 47.5162, lng: 14.5501, zoom: 7, country: 'Austria' },
            'Europe/Zurich': { lat: 46.8182, lng: 8.2275, zoom: 8, country: 'Switzerland' },
            'Europe/Amsterdam': { lat: 52.1326, lng: 5.2913, zoom: 7, country: 'Netherlands' },
            'Europe/Brussels': { lat: 50.5039, lng: 4.4699, zoom: 8, country: 'Belgium' },
            'Europe/Lisbon': { lat: 39.3999, lng: -8.2245, zoom: 7, country: 'Portugal' },
            'Europe/Athens': { lat: 39.0742, lng: 21.8243, zoom: 6, country: 'Greece' },
            'Europe/Warsaw': { lat: 51.9194, lng: 19.1451, zoom: 6, country: 'Poland' },
            'Europe/Prague': { lat: 49.8175, lng: 15.4730, zoom: 7, country: 'Czech Republic' },
            'Europe/Budapest': { lat: 47.1625, lng: 19.5033, zoom: 7, country: 'Hungary' },
            'Europe/Stockholm': { lat: 60.1282, lng: 18.6435, zoom: 5, country: 'Sweden' },
            'Europe/Oslo': { lat: 60.4720, lng: 8.4689, zoom: 5, country: 'Norway' },
            'Europe/Copenhagen': { lat: 56.2639, lng: 9.5018, zoom: 7, country: 'Denmark' },
            'Europe/Helsinki': { lat: 61.9241, lng: 25.7482, zoom: 5, country: 'Finland' },
            'Europe/Dublin': { lat: 53.4129, lng: -8.2439, zoom: 7, country: 'Ireland' },
            'Europe/Bucharest': { lat: 45.9432, lng: 24.9668, zoom: 6, country: 'Romania' },
            'Europe/Sofia': { lat: 42.7339, lng: 25.4858, zoom: 7, country: 'Bulgaria' },
            'Europe/Zagreb': { lat: 45.1000, lng: 15.2000, zoom: 7, country: 'Croatia' },
            'Europe/Ljubljana': { lat: 46.1512, lng: 14.9955, zoom: 8, country: 'Slovenia' },
            'Europe/Bratislava': { lat: 48.6690, lng: 19.6990, zoom: 8, country: 'Slovakia' },
            'America/New_York': { lat: 40.7128, lng: -74.0060, zoom: 5, country: 'United States' },
            'America/Chicago': { lat: 41.8781, lng: -87.6298, zoom: 5, country: 'United States' },
            'America/Denver': { lat: 39.7392, lng: -104.9903, zoom: 5, country: 'United States' },
            'America/Los_Angeles': { lat: 34.0522, lng: -118.2437, zoom: 5, country: 'United States' },
            'America/Toronto': { lat: 43.6532, lng: -79.3832, zoom: 5, country: 'Canada' },
            'America/Vancouver': { lat: 49.2827, lng: -123.1207, zoom: 5, country: 'Canada' },
            'America/Mexico_City': { lat: 19.4326, lng: -99.1332, zoom: 5, country: 'Mexico' },
            'America/Sao_Paulo': { lat: -23.5505, lng: -46.6333, zoom: 5, country: 'Brazil' },
            'America/Buenos_Aires': { lat: -34.6037, lng: -58.3816, zoom: 5, country: 'Argentina' },
            'Asia/Tokyo': { lat: 36.2048, lng: 138.2529, zoom: 5, country: 'Japan' },
            'Asia/Seoul': { lat: 35.9078, lng: 127.7669, zoom: 7, country: 'South Korea' },
            'Asia/Shanghai': { lat: 35.8617, lng: 104.1954, zoom: 4, country: 'China' },
            'Asia/Singapore': { lat: 1.3521, lng: 103.8198, zoom: 11, country: 'Singapore' },
            'Asia/Kolkata': { lat: 20.5937, lng: 78.9629, zoom: 4, country: 'India' },
            'Asia/Dubai': { lat: 23.4241, lng: 53.8478, zoom: 7, country: 'United Arab Emirates' },
            'Australia/Sydney': { lat: -25.2744, lng: 133.7751, zoom: 4, country: 'Australia' }
        };

        if (timeZone && tzMap[timeZone]) {
            return tzMap[timeZone];
        }

        if (timeZone.startsWith('Europe/')) return { lat: 54.5260, lng: 15.2551, zoom: 4, country: 'Europe' };
        if (timeZone.startsWith('America/')) return { lat: 37.0902, lng: -95.7129, zoom: 4, country: 'North America' };
        if (timeZone.startsWith('Asia/')) return { lat: 34.0479, lng: 100.6197, zoom: 3, country: 'Asia' };

        if (lang.startsWith('it')) return { lat: 41.8719, lng: 12.5674, zoom: 6, country: 'Italy' };
        if (lang.startsWith('fr')) return { lat: 46.2276, lng: 2.2137, zoom: 6, country: 'France' };
        if (lang.startsWith('de')) return { lat: 51.1657, lng: 10.4515, zoom: 6, country: 'Germany' };
        if (lang.startsWith('es')) return { lat: 40.4637, lng: -3.7492, zoom: 6, country: 'Spain' };

        return { lat: 45.4064, lng: 11.8768, zoom: 6, country: 'Default Region' };
    },

    async determineStartupView(lastPos, savedHome, defaultZoom = 13, hasUrlLocation = false) {
        // Step 0: URL coordinates (already initialized if present)
        if (hasUrlLocation) {
            return;
        }

        // Step 1: Current position
        if (navigator.geolocation) {
            try {
                const currentPos = await new Promise((resolve) => {
                    let done = false;
                    const timer = setTimeout(() => {
                        if (!done) {
                            done = true;
                            resolve(null);
                        }
                    }, 4000);

                    navigator.geolocation.getCurrentPosition(
                        (p) => {
                            if (!done) {
                                done = true;
                                clearTimeout(timer);
                                resolve({ lat: p.coords.latitude, lng: p.coords.longitude });
                            }
                        },
                        (err) => {
                            if (!done) {
                                done = true;
                                clearTimeout(timer);
                                resolve(null);
                            }
                        },
                        { timeout: 4000, enableHighAccuracy: false }
                    );
                });

                if (currentPos) {
                    this.flyTo([currentPos.lng, currentPos.lat], defaultZoom);
                    return;
                }
            } catch (e) {
                console.warn("Geolocation startup check failed", e);
            }
        }

        // Step 2: Previous last position (already initialized if present)
        if (lastPos) {
            return;
        }

        // Step 3: Home address (already initialized if present)
        if (savedHome) {
            return;
        }

        // Step 4: Position determined by country/locale without calling external services
        const countryLoc = this.getLocalCountryLocation();
        if (countryLoc) {
            this.flyTo([countryLoc.lng, countryLoc.lat], countryLoc.zoom || 6);
        }
    },

    ensureTerrainSource() {
        if (!this.map) return;
        if (!this.map.getSource('terrain-source')) {
            this.map.addSource('terrain-source', {
                type: 'raster-dem',
                tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
                tileSize: 256,
                encoding: 'terrarium'
            });
        }
    },

    setupMapLayersAndSources() {
        if (!this.map) return;

        // 1. Add satellite source and layer
        if (!this.map.getSource('satellite-source')) {
            this.map.addSource('satellite-source', {
                type: 'raster',
                tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
                tileSize: 256,
                attribution: 'Tiles &copy; Esri'
            });
        }

        const layers = this.map.getStyle()?.layers || [];
        let firstLayerId = null;
        let firstSymbolId = null;
        for (const layer of layers) {
            if (!firstLayerId && layer.type !== 'background') {
                firstLayerId = layer.id;
            }
            if (!firstSymbolId && layer.type === 'symbol') {
                firstSymbolId = layer.id;
            }
        }

        if (!this.map.getLayer('satellite-layer')) {
            this.map.addLayer({
                id: 'satellite-layer',
                type: 'raster',
                source: 'satellite-source',
                layout: {
                    visibility: this.activeLayerKey === 'satellite' ? 'visible' : 'none'
                }
            }, firstLayerId);
        }

        // 1b. Add topological source and layer
        if (!this.map.getSource('topo-source')) {
            this.map.addSource('topo-source', {
                type: 'raster',
                tiles: [
                    'https://a.tile.opentopomap.org/{z}/{x}/{y}.png',
                    'https://b.tile.opentopomap.org/{z}/{x}/{y}.png',
                    'https://c.tile.opentopomap.org/{z}/{x}/{y}.png'
                ],
                tileSize: 256,
                maxzoom: 17,
                attribution: 'Map data &copy; OpenStreetMap contributors, SRTM | style &copy; OpenTopoMap'
            });
        }
        if (!this.map.getLayer('topo-layer')) {
            this.map.addLayer({
                id: 'topo-layer',
                type: 'raster',
                source: 'topo-source',
                layout: {
                    visibility: this.activeLayerKey === 'topo' ? 'visible' : 'none'
                }
            }, firstLayerId);
        }

        // 2. Add bike paths overlay
        if (!this.map.getSource('bike-source')) {
            this.map.addSource('bike-source', {
                type: 'raster',
                tiles: ['https://tile.waymarkedtrails.org/cycling/{z}/{x}/{y}.png'],
                tileSize: 256,
                attribution: 'Bike paths &copy; Waymarked Trails'
            });
        }
        if (!this.map.getLayer('bike-layer')) {
            this.map.addLayer({
                id: 'bike-layer',
                type: 'raster',
                source: 'bike-source',
                layout: {
                    visibility: this.activeOverlays.bike ? 'visible' : 'none'
                },
                paint: {
                    'raster-opacity': 0.75
                }
            });
        }

        // 2b. Add trekking / hiking paths overlay
        if (!this.map.getSource('trekking-source')) {
            this.map.addSource('trekking-source', {
                type: 'raster',
                tiles: ['https://tile.waymarkedtrails.org/hiking/{z}/{x}/{y}.png'],
                tileSize: 256,
                attribution: 'Hiking trails &copy; Waymarked Trails'
            });
        }
        if (!this.map.getLayer('trekking-layer')) {
            this.map.addLayer({
                id: 'trekking-layer',
                type: 'raster',
                source: 'trekking-source',
                layout: {
                    visibility: this.activeOverlays.trekking ? 'visible' : 'none'
                },
                paint: {
                    'raster-opacity': 0.75
                }
            });
        }

        // 2c. Add global public transport raster overlay (ÖPNV-Karte / Memomaps)
        if (!this.map.getSource('transport-source')) {
            this.map.addSource('transport-source', {
                type: 'raster',
                tiles: ['https://tile.memomaps.de/tilegen/{z}/{x}/{y}.png'],
                tileSize: 256,
                maxzoom: 18,
                attribution: 'Public transport map &copy; Memomaps.de, OpenStreetMap contributors'
            });
        }
        if (!this.map.getLayer('transport-layer')) {
            this.map.addLayer({
                id: 'transport-layer',
                type: 'raster',
                source: 'transport-source',
                layout: {
                    visibility: this.activeOverlays.transport ? 'visible' : 'none'
                },
                paint: {
                    'raster-opacity': 0.85
                }
            }, firstSymbolId || undefined);
        }

        // 2d. Add vector transit overlay (Interactive popups & vector base)
        TransitOverlay.setup(this.map, this.activeOverlays.transport);

        // 3. Add 3D buildings layer
        if (!this.map.getLayer('3d-buildings')) {
            const isDark = document.documentElement.classList.contains('dark');
            this.map.addLayer({
                id: '3d-buildings',
                source: 'openmaptiles',
                'source-layer': 'building',
                type: 'fill-extrusion',
                minzoom: 13,
                filter: ['!=', ['get', 'hide_3d'], true],
                layout: {
                    visibility: (this.activeOverlays.perspective && this.activeLayerKey !== 'satellite') ? 'visible' : 'none'
                },
                paint: {
                    'fill-extrusion-color': [
                        'interpolate',
                        ['linear'],
                        ['coalesce', ['get', 'render_height'], ['get', 'height'], 0],
                        0, isDark ? '#1e293b' : '#f1f5f9',
                        30, isDark ? '#2e3f56' : '#cbd5e1',
                        100, isDark ? '#3d526e' : '#94a3b8',
                        300, isDark ? '#4f688a' : '#64748b'
                    ],
                    'fill-extrusion-height': ['coalesce', ['get', 'render_height'], ['get', 'height'], 0],
                    'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], ['get', 'min_height'], 0],
                    'fill-extrusion-opacity': 0.85,
                    'fill-extrusion-vertical-gradient': true
                }
            }, firstSymbolId || undefined);

            this.map.setLight({
                anchor: 'viewport',
                color: '#ffffff',
                intensity: 0.45,
                position: [1.5, 210, 30]
            });
        }

        // Apply Level of Detail (LOD) parameters to allow loading higher-detail tiles at distance when pitched/rotated
        if (typeof this.map.setSourceTileLodParams === 'function') {
            try {
                this.map.setSourceTileLodParams(4.0, 8.0);
            } catch {}
        }

        // 4. Add 3D Terrain
        this.ensureTerrainSource();
        if (this.activeOverlays.perspective && this.map.getSource('terrain-source')) {
            this.map.setTerrain({ source: 'terrain-source', exaggeration: 1.2 });
        } else {
            this.map.setTerrain(null);
        }

        this.setAllExtrusionsVisibility(this.activeOverlays.perspective);

        // 5. Add route layers and sources
        if (!this.map.getSource('route-source')) {
            this.map.addSource('route-source', {
                type: 'geojson',
                data: { type: 'FeatureCollection', features: [] }
            });
        }
        if (!this.map.getLayer('route-outline')) {
            this.map.addLayer({
                id: 'route-outline',
                source: 'route-source',
                type: 'line',
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: {
                    'line-color': '#1a5cc8',
                    'line-width': 9,
                    'line-opacity': 0.4
                }
            });
        }
        if (!this.map.getLayer('route-main')) {
            this.map.addLayer({
                id: 'route-main',
                source: 'route-source',
                type: 'line',
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: {
                    'line-color': '#4285F4',
                    'line-width': 6,
                    'line-opacity': 0.9
                }
            });
        }

        if (!this.map.getSource('alternative-routes-source')) {
            this.map.addSource('alternative-routes-source', {
                type: 'geojson',
                data: { type: 'FeatureCollection', features: [] }
            });
        }
        if (!this.map.getLayer('alternative-routes-layer')) {
            this.map.addLayer({
                id: 'alternative-routes-layer',
                source: 'alternative-routes-source',
                type: 'line',
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: {
                    'line-color': '#9AA0A6',
                    'line-width': 5,
                    'line-opacity': 0.5
                }
            });
        }

        // 6. Add measurement line and fill layers and sources
        if (!this.map.getSource('measure-source')) {
            this.map.addSource('measure-source', {
                type: 'geojson',
                data: { type: 'Feature', geometry: { type: 'LineString', coordinates: [] } }
            });
        }
        if (!this.map.getLayer('measure-fill-layer')) {
            this.map.addLayer({
                id: 'measure-fill-layer',
                source: 'measure-source',
                type: 'fill',
                layout: {
                    visibility: (MeasurementController.isMeasureMode && MeasurementController.mode === 'area') ? 'visible' : 'none'
                },
                paint: {
                    'fill-color': '#14b8a6',
                    'fill-opacity': 0.18
                }
            });
        }
        if (!this.map.getLayer('measure-line-layer')) {
            this.map.addLayer({
                id: 'measure-line-layer',
                source: 'measure-source',
                type: 'line',
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: {
                    'line-color': '#14b8a6',
                    'line-width': 4,
                    'line-dasharray': [2, 2]
                }
            });
        }

        // 7. Add street highlighting path layer
        if (!this.map.getSource('highlight-path-source')) {
            this.map.addSource('highlight-path-source', {
                type: 'geojson',
                data: { type: 'Feature', geometry: { type: 'LineString', coordinates: [] } }
            });
        }
        if (!this.map.getLayer('highlight-path-bg')) {
            this.map.addLayer({
                id: 'highlight-path-bg',
                source: 'highlight-path-source',
                type: 'line',
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: {
                    'line-color': browserAccentColor('#6366f1'),
                    'line-width': 10,
                    'line-opacity': 0.4
                }
            });
        }
        if (!this.map.getLayer('highlight-path-fg')) {
            this.map.addLayer({
                id: 'highlight-path-fg',
                source: 'highlight-path-source',
                type: 'line',
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: {
                    'line-color': browserAccentColor('#4f46e5'),
                    'line-width': 3,
                    'line-opacity': 0.9
                }
            });
        }

        // 7b. Add Transit active stops point markers source and layers
        if (!this.map.getSource('transit-stops-source')) {
            this.map.addSource('transit-stops-source', {
                type: 'geojson',
                data: { type: 'FeatureCollection', features: [] }
            });
        }
        if (!this.map.getLayer('transit-stops-layer')) {
            this.map.addLayer({
                id: 'transit-stops-layer',
                source: 'transit-stops-source',
                type: 'circle',
                paint: {
                    'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 4, 14, 6.5, 17, 9],
                    'circle-color': ['coalesce', ['get', 'colour'], '#2563eb'],
                    'circle-stroke-color': '#ffffff',
                    'circle-stroke-width': 2,
                    'circle-opacity': 0.95
                }
            });
        }
        if (!this.map.getLayer('transit-stops-label')) {
            this.map.addLayer({
                id: 'transit-stops-label',
                source: 'transit-stops-source',
                type: 'symbol',
                minzoom: 12,
                layout: {
                    'text-field': ['get', 'name'],
                    'text-size': 11,
                    'text-offset': [0, 1.2],
                    'text-anchor': 'top',
                    'text-optional': true
                },
                paint: {
                    'text-color': '#0f172a',
                    'text-halo-color': '#ffffff',
                    'text-halo-width': 1.75
                }
            });
        }

        // 8. Add GPS source & pulsing indicator layer
        if (!this.map.getSource('gps-source')) {
            this.map.addSource('gps-source', {
                type: 'geojson',
                data: { type: 'FeatureCollection', features: [] }
            });
        }
        if (!this.map.getLayer('gps-accuracy-layer')) {
            this.map.addLayer({
                id: 'gps-accuracy-layer',
                source: 'gps-source',
                type: 'circle',
                paint: {
                    'circle-radius': ['get', 'accuracy_pixels'],
                    'circle-color': '#10b981',
                    'circle-opacity': 0.15,
                    'circle-stroke-width': 1,
                    'circle-stroke-color': '#10b981',
                    'circle-stroke-opacity': 0.4
                }
            });
        }

        // 9. Add saved path source & layers
        if (!this.map.getSource('saved-path-source')) {
            this.map.addSource('saved-path-source', {
                type: 'geojson',
                data: { type: 'Feature', geometry: { type: 'LineString', coordinates: [] } }
            });
        }
        if (!this.map.getLayer('saved-path-bg')) {
            this.map.addLayer({
                id: 'saved-path-bg',
                source: 'saved-path-source',
                type: 'line',
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: {
                    'line-color': '#0284c7',
                    'line-width': 9,
                    'line-opacity': 0.35
                }
            });
        }
        if (!this.map.getLayer('saved-path-fg')) {
            this.map.addLayer({
                id: 'saved-path-fg',
                source: 'saved-path-source',
                type: 'line',
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: {
                    'line-color': '#0284c7',
                    'line-width': 4,
                    'line-opacity': 0.95
                }
            });
        }

        // Register arrow icon for direction along paths
        if (this.map && typeof this.map.hasImage === 'function' && !this.map.hasImage('path-direction-arrow')) {
            try {
                const size = 24;
                const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
                if (canvas && typeof canvas.getContext === 'function') {
                    canvas.width = size;
                    canvas.height = size;
                    const ctx = canvas.getContext('2d');
                    if (ctx) {
                        ctx.fillStyle = '#ffffff';
                        ctx.beginPath();
                        ctx.moveTo(6, 5);
                        ctx.lineTo(18, 12);
                        ctx.lineTo(6, 19);
                        ctx.lineTo(10, 12);
                        ctx.closePath();
                        ctx.fill();

                        ctx.strokeStyle = 'rgba(2, 132, 199, 0.8)';
                        ctx.lineWidth = 1;
                        ctx.stroke();

                        const imgData = ctx.getImageData(0, 0, size, size);
                        if (typeof this.map.addImage === 'function') {
                            this.map.addImage('path-direction-arrow', imgData);
                        }
                    }
                }
            } catch (e) {
                console.warn("Could not register path arrow image:", e);
            }
        }

        if (!this.map.getLayer('saved-path-arrows')) {
            this.map.addLayer({
                id: 'saved-path-arrows',
                source: 'saved-path-source',
                type: 'symbol',
                layout: {
                    'symbol-placement': 'line',
                    'symbol-spacing': 75,
                    'icon-image': 'path-direction-arrow',
                    'icon-size': 0.7,
                    'icon-allow-overlap': true,
                    'icon-ignore-placement': true,
                    'icon-rotation-alignment': 'map',
                    'icon-keep-upright': false
                }
            });
        }

        this.setLabelsVisibility(this.activeOverlays.labels);
        this.updateStyleLayersVisibility();
        this.restoreActiveLayerData();
        MarkerController.renderAll();
    },

    restoreActiveLayerData() {
        if (!this.map) return;

        // Restore measurement
        if (MeasurementController.measurePoints && MeasurementController.measurePoints.length > 0) {
            MeasurementController.updateLine();
        } else {
            this.setMeasureFillVisibility(false);
        }

        // Restore routing path
        if (RoutingController.currentRouteGeoJSON) {
            this.updateSourceData('route-source', RoutingController.currentRouteGeoJSON);
        }
        if (RoutingController.currentAlternativesGeoJSON) {
            this.updateSourceData('alternative-routes-source', RoutingController.currentAlternativesGeoJSON);
        }

        // Restore saved displayed path
        if (this.displayedPathCoords) {
            this.updateSourceData('saved-path-source', {
                type: 'Feature',
                geometry: {
                    type: 'LineString',
                    coordinates: this.displayedPathCoords
                }
            });
            this.updatePathMarkers(this.displayedPathCoords);
        }

        // Restore street highlighted path
        if (this.highlightedPathCoords) {
            this.updateSourceData('highlight-path-source', {
                type: 'Feature',
                geometry: {
                    type: 'LineString',
                    coordinates: this.highlightedPathCoords
                }
            });
        }

        // Restore GPS Position indicator
        if (GPSController.gpsCoords && GPSController.gpsAccuracy !== undefined) {
            const pixels = this.metersToPixels(GPSController.gpsAccuracy, GPSController.gpsCoords.lat, this.getZoom());
            this.updateSourceData('gps-source', {
                type: 'FeatureCollection',
                features: [{
                    type: 'Feature',
                    properties: { accuracy_pixels: pixels },
                    geometry: {
                        type: 'Point',
                        coordinates: [GPSController.gpsCoords.lng, GPSController.gpsCoords.lat]
                    }
                }]
            });
        }
    },

    metersToPixels(meters, latitude, zoom) {
        const earthCircumference = 40075017;
        const latitudeRad = latitude * Math.PI / 180;
        const metersPerPixel = (earthCircumference * Math.cos(latitudeRad)) / Math.pow(2, zoom + 8);
        return meters / metersPerPixel;
    },

    getTileUrl(layerKey, zoom, lat, lng) {
        const n = Math.pow(2, zoom);
        const x = Math.max(0, Math.min(n - 1, Math.floor(((lng + 180) / 360) * n)));
        const latRad = (lat * Math.PI) / 180;
        const y = Math.max(0, Math.min(n - 1, Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n)));

        if (layerKey === 'satellite') {
            return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${zoom}/${y}/${x}`;
        }
        if (layerKey === 'topo') {
            return `https://a.tile.opentopomap.org/${zoom}/${x}/${y}.png`;
        }
        if (layerKey === 'bike') {
            return `https://tile.waymarkedtrails.org/cycling/${zoom}/${x}/${y}.png`;
        }
        if (layerKey === 'trekking') {
            return `https://tile.waymarkedtrails.org/hiking/${zoom}/${x}/${y}.png`;
        }
        if (layerKey === 'transport') {
            return `https://tile.memomaps.de/tilegen/${zoom}/${x}/${y}.png`;
        }
        return `https://a.tile.openstreetmap.org/${zoom}/${x}/${y}.png`;
    },

    updateLayerSwitcherPreview() {
        if (!this.map || typeof this.map.getCenter !== 'function' || typeof this.map.getZoom !== 'function') return;
        const center = this.map.getCenter();
        const zoom = Math.min(Math.floor(this.map.getZoom()), 15);
        const lat = center.lat;
        const lng = center.lng;

        const previewImg = document.getElementById('layer-toggle-preview');
        if (previewImg) {
            const otherLayer = this.activeLayerKey === 'street' ? 'satellite' : 'street';
            previewImg.src = this.getTileUrl(otherLayer, zoom, lat, lng);
        }

        this.updateSettingsPreviews();
    },

    updateSettingsPreviews() {
        if (!this.map || typeof this.map.getCenter !== 'function' || typeof this.map.getZoom !== 'function') return;
        const center = this.map.getCenter();
        const zoom = Math.min(Math.floor(this.map.getZoom()), 15);
        const lat = center.lat;
        const lng = center.lng;

        const streetImg = document.getElementById('preview-map-street');
        const satelliteImg = document.getElementById('preview-map-satellite');
        const topoImg = document.getElementById('preview-map-topo');
        const bikeImg = document.getElementById('preview-map-bike');
        const bikeBaseImg = document.getElementById('preview-map-bike-base');
        const trekkingImg = document.getElementById('preview-map-trekking');
        const trekkingBaseImg = document.getElementById('preview-map-trekking-base');
        const transportImg = document.getElementById('preview-map-transport');
        const transportBaseImg = document.getElementById('preview-map-transport-base');

        if (streetImg) streetImg.src = this.getTileUrl('street', zoom, lat, lng);
        if (satelliteImg) satelliteImg.src = this.getTileUrl('satellite', zoom, lat, lng);
        if (topoImg) topoImg.src = this.getTileUrl('topo', zoom, lat, lng);
        if (bikeImg) bikeImg.src = this.getTileUrl('bike', zoom, lat, lng);
        if (trekkingImg) trekkingImg.src = this.getTileUrl('trekking', zoom, lat, lng);
        if (transportImg) transportImg.src = this.getTileUrl('transport', zoom, lat, lng);

        const currentBase = (this.activeLayerKey === 'satellite') ? 'satellite' : (this.activeLayerKey === 'topo' ? 'topo' : 'street');
        const baseTileUrl = this.getTileUrl(currentBase, zoom, lat, lng);
        if (bikeBaseImg) bikeBaseImg.src = baseTileUrl;
        if (trekkingBaseImg) trekkingBaseImg.src = baseTileUrl;
        if (transportBaseImg) transportBaseImg.src = baseTileUrl;
    },

    syncSettingsSquaresUI() {
        const btnStreet = document.getElementById('btn-map-type-street');
        const btnSatellite = document.getElementById('btn-map-type-satellite');
        const btnTopo = document.getElementById('btn-map-type-topo');
        const btnBike = document.getElementById('btn-map-type-bike');
        const btnTrekking = document.getElementById('btn-map-type-trekking');
        const btnTransport = document.getElementById('btn-map-type-transport');

        const isStreet = this.activeLayerKey === 'street';
        const isSatellite = this.activeLayerKey === 'satellite';
        const isTopo = this.activeLayerKey === 'topo';
        const isBike = Boolean(this.activeOverlays?.bike);
        const isTrekking = Boolean(this.activeOverlays?.trekking);
        const isTransport = Boolean(this.activeOverlays?.transport);

        if (btnStreet) {
            btnStreet.classList.toggle('is-selected', isStreet);
            btnStreet.setAttribute('aria-pressed', isStreet ? 'true' : 'false');
        }
        if (btnSatellite) {
            btnSatellite.classList.toggle('is-selected', isSatellite);
            btnSatellite.setAttribute('aria-pressed', isSatellite ? 'true' : 'false');
        }
        if (btnTopo) {
            btnTopo.classList.toggle('is-selected', isTopo);
            btnTopo.setAttribute('aria-pressed', isTopo ? 'true' : 'false');
        }
        if (btnBike) {
            btnBike.classList.toggle('is-selected', isBike);
            btnBike.setAttribute('aria-pressed', isBike ? 'true' : 'false');
        }
        if (btnTrekking) {
            btnTrekking.classList.toggle('is-selected', isTrekking);
            btnTrekking.setAttribute('aria-pressed', isTrekking ? 'true' : 'false');
        }
        if (btnTransport) {
            btnTransport.classList.toggle('is-selected', isTransport);
            btnTransport.setAttribute('aria-pressed', isTransport ? 'true' : 'false');
        }
    },

    syncLayerSwitcherUI() {
        const label = document.getElementById('layer-toggle-label');
        const labelsBtn = document.getElementById('layer-labels-btn');

        if (label) {
            label.textContent = this.activeLayerKey === 'street' ? 'Satellite' : 'Map';
        }

        if (labelsBtn) {
            if (this.activeLayerKey === 'satellite') {
                labelsBtn.classList.remove('hidden');
            } else {
                labelsBtn.classList.add('hidden');
            }
        }

        this.syncLabelsButtonState();
        this.syncSettingsSquaresUI();
    },

    syncLabelsButtonState() {
        const labelsBtn = document.getElementById('layer-labels-btn');
        const overlayToggle = document.getElementById('toggle-overlay-labels');
        if (!labelsBtn) return;

        if (this.activeOverlays.labels) {
            labelsBtn.classList.add('active');
        } else {
            labelsBtn.classList.remove('active');
        }

        if (overlayToggle) {
            if ('selected' in overlayToggle) {
                overlayToggle.selected = this.activeOverlays.labels;
            }
            overlayToggle.checked = this.activeOverlays.labels;
        }
    },

    syncPerspectiveButtonState() {
        const btn = document.getElementById('btn-perspective');
        if (!btn) return;
        const isTilted = Math.round(this.getPitch()) > 0;
        if (isTilted) {
            btn.classList.add('is-active');
        } else {
            btn.classList.remove('is-active');
        }
    },

    cycleTilt() {
        const current = Math.round(this.getPitch());
        let target;
        if (current >= 45) {
            target = 30;
        } else if (current >= 15) {
            target = 0;
        } else {
            target = 60;
        }
        this.easeTo(undefined, target, 300);
        return target;
    },

    initOverlays() {
        const savedLabels = localStorage.getItem(STORAGE_KEY_LABELS);
        this.activeOverlays.labels = (savedLabels === 'true' || savedLabels === null);
        this.setLabelsVisibility(this.activeOverlays.labels);
        this.syncLabelsButtonState();

        const savedBike = localStorage.getItem('maps_bike_enabled') === 'true';
        this.activeOverlays.bike = savedBike;
        if (this.map && typeof this.map.getLayer === 'function' && this.map.getLayer('bike-layer')) {
            this.map.setLayoutProperty('bike-layer', 'visibility', savedBike ? 'visible' : 'none');
        }

        const savedTrekking = localStorage.getItem('maps_trekking_enabled') === 'true';
        this.activeOverlays.trekking = savedTrekking;
        if (this.map && typeof this.map.getLayer === 'function' && this.map.getLayer('trekking-layer')) {
            this.map.setLayoutProperty('trekking-layer', 'visibility', savedTrekking ? 'visible' : 'none');
        }

        const savedTransport = localStorage.getItem('maps_transport_enabled') === 'true';
        this.activeOverlays.transport = savedTransport;
        TransitOverlay.setVisible(savedTransport);
        if (this.map && typeof this.map.getLayer === 'function' && this.map.getLayer('transport-layer')) {
            this.map.setLayoutProperty('transport-layer', 'visibility', savedTransport ? 'visible' : 'none');
        }

        const savedPerspective = localStorage.getItem('maps_perspective_enabled');
        this.activeOverlays.perspective = (savedPerspective === 'true' || savedPerspective === null);

        const overlayTogglePerspective = document.getElementById('toggle-overlay-perspective');
        if (overlayTogglePerspective) {
            if ('selected' in overlayTogglePerspective) {
                overlayTogglePerspective.selected = this.activeOverlays.perspective;
            }
            overlayTogglePerspective.checked = this.activeOverlays.perspective;
        }

        const savedUrlLocation = localStorage.getItem('maps_url_location_enabled');
        this.isUrlLocationEnabled = (savedUrlLocation === 'true' || savedUrlLocation === null);
        const overlayToggleUrlLocation = document.getElementById('toggle-url-location');
        if (overlayToggleUrlLocation) {
            if ('selected' in overlayToggleUrlLocation) {
                overlayToggleUrlLocation.selected = this.isUrlLocationEnabled;
            }
            overlayToggleUrlLocation.checked = this.isUrlLocationEnabled;
        }

        const savedImperial = localStorage.getItem('maps_imperial_units');
        this.isImperialUnits = (savedImperial === 'true');
        const overlayToggleImperial = document.getElementById('toggle-imperial-units');
        if (overlayToggleImperial) {
            if ('selected' in overlayToggleImperial) {
                overlayToggleImperial.selected = this.isImperialUnits;
            }
            overlayToggleImperial.checked = this.isImperialUnits;
        }

        this.syncPerspectiveButtonState();
        this.syncSettingsSquaresUI();
        this.updateSettingsPreviews();
    },

    setBaseLayer(layerKey) {
        if (this.activeLayerKey === layerKey) return;
        this.activeLayerKey = layerKey;

        localStorage.setItem(STORAGE_KEY_LAYER, layerKey);

        this.updateStyleLayersVisibility();
        this.syncLayerSwitcherUI();
        this.updateLayerSwitcherPreview();
        this.syncSettingsSquaresUI();
        this.updateSettingsPreviews();
    },

    updateStyleLayersVisibility() {
        if (!this.map) return;
        const style = this.map.getStyle();
        if (!style || !style.layers) return;

        const isSatellite = this.activeLayerKey === 'satellite';
        const isTopo = this.activeLayerKey === 'topo';
        const isRasterBase = isSatellite || isTopo;

        style.layers.forEach(layer => {
            if (layer.id === 'satellite-layer') {
                this.map.setLayoutProperty(layer.id, 'visibility', isSatellite ? 'visible' : 'none');
                return;
            }

            if (layer.id === 'topo-layer') {
                this.map.setLayoutProperty(layer.id, 'visibility', isTopo ? 'visible' : 'none');
                return;
            }

            if (layer.id.startsWith('route-') ||
                layer.id.startsWith('measure-') ||
                layer.id.startsWith('gps-') ||
                layer.id.startsWith('highlight-') ||
                layer.id.startsWith('transit-') ||
                layer.id === 'bike-layer' ||
                layer.id === 'trekking-layer' ||
                layer.id === 'transport-layer' ||
                layer.id === '3d-buildings') {
                return;
            }

            if (layer.type === 'fill') {
                this.map.setLayoutProperty(layer.id, 'visibility', isRasterBase ? 'none' : 'visible');
            } else if (isTopo) {
                this.map.setLayoutProperty(layer.id, 'visibility', 'none');
            } else if (!isRasterBase) {
                this.map.setLayoutProperty(layer.id, 'visibility', 'visible');
            }
        });

        if (!isTopo) {
            this.setLabelsVisibility(this.activeOverlays.labels);
        }

        this.setAllExtrusionsVisibility(this.activeOverlays.perspective);
    },

    toggleOverlay(key, show) {
        this.activeOverlays[key] = show;

        if (key === 'labels') {
            this.setLabelsVisibility(show);
            localStorage.setItem(STORAGE_KEY_LABELS, show ? 'true' : 'false');
            this.syncLabelsButtonState();
        } else if (key === 'bike') {
            if (this.map && this.map.getLayer('bike-layer')) {
                this.map.setLayoutProperty('bike-layer', 'visibility', show ? 'visible' : 'none');
            }
            localStorage.setItem('maps_bike_enabled', show ? 'true' : 'false');
            const overlayToggleBike = document.getElementById('toggle-overlay-bike');
            if (overlayToggleBike) {
                overlayToggleBike.checked = show;
            }
            this.syncSettingsSquaresUI();
        } else if (key === 'trekking') {
            if (this.map && this.map.getLayer('trekking-layer')) {
                this.map.setLayoutProperty('trekking-layer', 'visibility', show ? 'visible' : 'none');
            }
            localStorage.setItem('maps_trekking_enabled', show ? 'true' : 'false');
            const overlayToggleTrekking = document.getElementById('toggle-overlay-trekking');
            if (overlayToggleTrekking) {
                overlayToggleTrekking.checked = show;
            }
            this.syncSettingsSquaresUI();
        } else if (key === 'transport') {
            TransitOverlay.setVisible(show);
            if (this.map && typeof this.map.getLayer === 'function' && this.map.getLayer('transport-layer')) {
                this.map.setLayoutProperty('transport-layer', 'visibility', show ? 'visible' : 'none');
            }
            localStorage.setItem('maps_transport_enabled', show ? 'true' : 'false');
            this.syncSettingsSquaresUI();
        } else if (key === 'perspective') {
            if (this.map) {
                this.setAllExtrusionsVisibility(show);
                if (show) {
                    if (typeof this.map.setSourceTileLodParams === 'function') {
                        try {
                            this.map.setSourceTileLodParams(4.0, 8.0);
                        } catch {}
                    }
                    this.ensureTerrainSource();
                    if (this.map.getSource('terrain-source')) {
                        this.map.setTerrain({ source: 'terrain-source', exaggeration: 1.2 });
                    }
                } else {
                    this.map.setTerrain(null);
                }
            }
            localStorage.setItem('maps_perspective_enabled', show ? 'true' : 'false');
            const overlayTogglePerspective = document.getElementById('toggle-overlay-perspective');
            if (overlayTogglePerspective) {
                if ('selected' in overlayTogglePerspective) {
                    overlayTogglePerspective.selected = show;
                }
                overlayTogglePerspective.checked = show;
            }
        }
    },

    setLabelsVisibility(show) {
        if (!this.map || typeof this.map.getStyle !== 'function') return;
        const style = this.map.getStyle();
        if (!style || !style.layers) return;
        style.layers.forEach(layer => {
            if (layer.type === 'symbol') {
                this.map.setLayoutProperty(layer.id, 'visibility', show ? 'visible' : 'none');
            }
        });
    },

    setAllExtrusionsVisibility(show) {
        if (!this.map || typeof this.map.getStyle !== 'function') return;
        const style = this.map.getStyle();
        if (!style || !style.layers) return;
        const isExtrusionVisible = Boolean(show) && this.activeLayerKey !== 'satellite';
        style.layers.forEach(layer => {
            if (layer.type === 'fill-extrusion') {
                this.map.setLayoutProperty(layer.id, 'visibility', isExtrusionVisible ? 'visible' : 'none');
            }
        });
    },

    setMeasureFillVisibility(show) {
        if (!this.map || typeof this.map.setLayoutProperty !== 'function') return;
        if (typeof this.map.getLayer === 'function' && this.map.getLayer('measure-fill-layer')) {
            this.map.setLayoutProperty('measure-fill-layer', 'visibility', show ? 'visible' : 'none');
        }
    },

    setStyle(styleUrl) {
        const kind = styleUrl === LIBERTY_STYLE_URL ? 'liberty'
            : (styleUrl === DARK_STYLE_URL || styleUrl === DarkMapStyle) ? 'dark' : null;
        if (!kind) { // Unknown style: preserve the previous pass-through behaviour.
            if (this.map && this.currentStyleUrl !== styleUrl) {
                this.currentStyleUrl = styleUrl;
                this.map.setStyle(styleUrl);
            }
            return;
        }
        const language = resolvePlaceLanguage();
        const key = `${kind}:${language}`;
        if (this.currentStyleKind === kind && this.appliedStyleKey === key) return;
        this.currentStyleKind = kind;
        this.appliedStyleKey = key;
        if (!this.map) return;
        if (kind === 'dark') {
            const targetStyle = getLocalizedDarkStyle(language);
            this.currentStyleUrl = targetStyle;
            this.map.setStyle(targetStyle);
        } else {
            this._applyLibertyStyle(language);
        }
    },

    async _applyLibertyStyle(language) {
        const requestId = ++this._styleRequestId;
        try {
            const targetStyle = await getLocalizedLibertyStyle(language);
            // A newer theme/language request superseded this one, or the
            // user already switched away from Liberty: do not clobber it.
            if (requestId !== this._styleRequestId || this.currentStyleKind !== 'liberty' || !this.map) return;
            this.currentStyleUrl = targetStyle;
            this.map.setStyle(targetStyle);
        } catch (err) {
            // Fall back to the unlocalized remote style rather than no map.
            if (requestId === this._styleRequestId && this.currentStyleKind === 'liberty' && this.map) {
                this.currentStyleUrl = LIBERTY_STYLE_URL;
                this.map.setStyle(LIBERTY_STYLE_URL);
            }
        }
    },

    flyTo(center, zoom, duration) {
        if (this.map) {
            const config = { center };
            if (zoom !== undefined) config.zoom = zoom;
            if (duration !== undefined) config.duration = duration;
            this.map.flyTo(config);
        }
    },

    easeTo(bearing, pitch, duration) {
        if (this.map) {
            const config = {};
            if (bearing !== undefined) config.bearing = bearing;
            if (pitch !== undefined) config.pitch = pitch;
            if (duration !== undefined) config.duration = duration;
            this.map.easeTo(config);
        }
    },

    panTo(center) {
        if (this.map) this.map.panTo(center);
    },

    getBearing() {
        return this.map ? this.map.getBearing() : 0;
    },

    setBearing(bearing) {
        if (this.map) this.map.setBearing(bearing);
    },

    getPitch() {
        return this.map ? this.map.getPitch() : 0;
    },

    setPitch(pitch) {
        if (this.map) this.map.setPitch(pitch);
    },

    getZoom() {
        return this.map ? this.map.getZoom() : 0;
    },

    zoomIn() {
        if (this.map && typeof this.map.zoomIn === 'function') {
            this.map.zoomIn();
        }
    },

    zoomOut() {
        if (this.map && typeof this.map.zoomOut === 'function') {
            this.map.zoomOut();
        }
    },

    getCenter() {
        if (this.map && typeof this.map.getCenter === 'function') {
            const center = this.map.getCenter();
            if (center && typeof center.lat === 'number' && typeof center.lng === 'number') {
                return { lat: center.lat, lng: center.lng };
            }
        }
        return null;
    },

    getBounds() {
        if (this.map && typeof this.map.getBounds === 'function') {
            return this.map.getBounds();
        }
        return null;
    },

    getContainer() {
        return this.map ? this.map.getContainer() : null;
    },

    updateSourceData(id, data) {
        if (this.map) {
            const source = this.map.getSource(id);
            if (source) {
                source.setData(data);
                return true;
            }
        }
        return false;
    },

    fitBounds(bounds, padding = 60) {
        if (this.map) {
            this.map.fitBounds(bounds, { padding });
        }
    },

    updatePathMarkers(coords) {
        if (this.pathStartMarker) {
            try { this.pathStartMarker.remove(); } catch (e) { /* ignore */ }
            this.pathStartMarker = null;
        }
        if (this.pathEndMarker) {
            try { this.pathEndMarker.remove(); } catch (e) { /* ignore */ }
            this.pathEndMarker = null;
        }

        if (!this.map || !coords || coords.length === 0) return;

        // Start pin at coords[0]
        const startEl = createPathPin('start');
        this.pathStartMarker = this.createMarker(startEl, false, 'bottom')
            .setLngLat(coords[0])
            .addTo(this.map);

        // End pin at coords[coords.length - 1] (if at least 2 points)
        if (coords.length > 1) {
            const endEl = createPathPin('end');
            this.pathEndMarker = this.createMarker(endEl, false, 'bottom')
                .setLngLat(coords[coords.length - 1])
                .addTo(this.map);
        }
    },

    displayPath(points) {
        if (!points || !Array.isArray(points) || points.length === 0) return;
        const coords = points.map(p => Array.isArray(p) ? p : [p.lng, p.lat]);
        this.displayedPathCoords = coords;
        this.updateSourceData('saved-path-source', {
            type: 'Feature',
            geometry: {
                type: 'LineString',
                coordinates: coords
            }
        });
        this.updatePathMarkers(coords);

        if (this.map && coords.length > 0) {
            if (maplibregl.LngLatBounds) {
                const bounds = coords.reduce((b, coord) => b.extend(coord), new maplibregl.LngLatBounds(coords[0], coords[0]));
                this.fitBounds(bounds, 60);
            } else if (typeof this.map.fitBounds === 'function') {
                let minLng = coords[0][0], maxLng = coords[0][0];
                let minLat = coords[0][1], maxLat = coords[0][1];
                for (const c of coords) {
                    if (c[0] < minLng) minLng = c[0];
                    if (c[0] > maxLng) maxLng = c[0];
                    if (c[1] < minLat) minLat = c[1];
                    if (c[1] > maxLat) maxLat = c[1];
                }
                this.fitBounds([[minLng, minLat], [maxLng, maxLat]], 60);
            }
        }
    },

    clearDisplayedPath() {
        this.displayedPathCoords = null;
        this.updateSourceData('saved-path-source', {
            type: 'Feature',
            geometry: {
                type: 'LineString',
                coordinates: []
            }
        });
        this.updatePathMarkers(null);
    },

    createMarker(element, draggable = false, anchor = 'center') {
        return new maplibregl.Marker({ element, draggable, anchor });
    },

    createPopup(options = {}) {
        return new maplibregl.Popup(options);
    },

    on(event, layerIdOrHandler, handler) {
        if (!this.map) return;
        if (typeof layerIdOrHandler === 'string') {
            this.map.on(event, layerIdOrHandler, handler);
        } else {
            this.map.on(event, layerIdOrHandler);
        }
    },

    queryRenderedFeatures(point, options) {
        return this.map ? this.map.queryRenderedFeatures(point, options) : [];
    },

    getHomeAddress() {
        const savedHomeAddress = localStorage.getItem('maps_home_address');
        if (savedHomeAddress) {
            try {
                const parsed = JSON.parse(savedHomeAddress);
                if (parsed && typeof parsed.lat === 'number' && typeof parsed.lng === 'number') {
                    return parsed;
                }
            } catch (e) {
                console.error("Failed to parse saved home address", e);
            }
        }
        return null;
    },

    setHomeAddress(data, skipSync = false) {
        if (!data || typeof data.lat !== 'number' || typeof data.lng !== 'number') return null;
        const homeObj = {
            address: data.address || data.fullName || data.name || `${data.lat.toFixed(4)}, ${data.lng.toFixed(4)}`,
            lat: data.lat,
            lng: data.lng,
            updatedAt: data.updatedAt || Date.now()
        };
        localStorage.setItem('maps_home_address', JSON.stringify(homeObj));
        if (!skipSync) {
            window.dispatchEvent(new CustomEvent('maps-home-updated', { detail: homeObj }));
        }
        return homeObj;
    },

    clearHomeAddress(skipSync = false) {
        localStorage.removeItem('maps_home_address');
        if (!skipSync) {
            window.dispatchEvent(new CustomEvent('maps-home-updated', { detail: null }));
        }
    },

    flyToHome() {
        const home = this.getHomeAddress();
        if (home) {
            this.flyTo([home.lng, home.lat], 15);
        }
    },

    setupUrlListener() {
        if (typeof window === 'undefined' || this._urlListenerAttached) return;
        this._urlListenerAttached = true;

        const onHashOrStateChange = () => {
            if (!this.isUrlLocationEnabled || this._isUpdatingUrl) return;
            const coords = parseUrlCoordinates();
            if (!coords || !this.map) return;

            const currentCenter = this.getCenter();
            const currentZoom = this.getZoom();

            if (currentCenter) {
                const latDiff = Math.abs(currentCenter.lat - coords.lat);
                const lngDiff = Math.abs(currentCenter.lng - coords.lng);
                const zoomDiff = Math.abs(currentZoom - coords.zoom);

                if (latDiff > 0.0001 || lngDiff > 0.0001 || zoomDiff > 0.1) {
                    this._isNavigatingFromUrl = true;
                    if (typeof this.map.jumpTo === 'function') {
                        this.map.jumpTo({
                            center: [coords.lng, coords.lat],
                            zoom: coords.zoom,
                            bearing: coords.bearing || 0,
                            pitch: coords.pitch || 0
                        });
                    } else if (typeof this.map.flyTo === 'function') {
                        this.map.flyTo({
                            center: [coords.lng, coords.lat],
                            zoom: coords.zoom
                        });
                    }
                    this._isNavigatingFromUrl = false;
                }
            }
        };

        window.addEventListener('hashchange', onHashOrStateChange);
        window.addEventListener('popstate', onHashOrStateChange);
    },

    updateUrlCoordinates() {
        if (!this.isUrlLocationEnabled || this._isNavigatingFromUrl || !this.map) return;
        const center = this.getCenter();
        if (!center) return;
        const zoom = this.getZoom();
        const bearing = this.getBearing();
        const pitch = this.getPitch();

        this._isUpdatingUrl = true;
        updateUrlHash(center.lat, center.lng, zoom, bearing, pitch);
        this._isUpdatingUrl = false;
    },

    getUrlCoordinates() {
        return parseUrlCoordinates();
    },

    setUrlLocationEnabled(enabled) {
        this.isUrlLocationEnabled = Boolean(enabled);
        localStorage.setItem('maps_url_location_enabled', this.isUrlLocationEnabled ? 'true' : 'false');
        const toggleSwitch = document.getElementById('toggle-url-location');
        if (toggleSwitch) {
            if ('selected' in toggleSwitch) {
                toggleSwitch.selected = this.isUrlLocationEnabled;
            }
            toggleSwitch.checked = this.isUrlLocationEnabled;
        }
        if (this.isUrlLocationEnabled) {
            this.updateUrlCoordinates();
        } else {
            this.clearUrlHash();
        }
    },

    setImperialUnits(enabled) {
        this.isImperialUnits = Boolean(enabled);
        localStorage.setItem('maps_imperial_units', this.isImperialUnits ? 'true' : 'false');
        const toggleSwitch = document.getElementById('toggle-imperial-units');
        if (toggleSwitch) {
            if ('selected' in toggleSwitch) {
                toggleSwitch.selected = this.isImperialUnits;
            }
            toggleSwitch.checked = this.isImperialUnits;
        }
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('maps-unit-changed', { detail: { imperial: this.isImperialUnits } }));
        }
        if (MeasurementController && MeasurementController.isMeasureMode) {
            MeasurementController.renderBreakdown();
        }
        if (RoutingController && RoutingController.lastRoutingData && RoutingController.lastRoutingData.routes && RoutingController.lastRoutingData.routes.length > 0) {
            RoutingController.renderRouteSummary(RoutingController.lastRoutingData.routes[0]);
            RoutingController.renderRouteSteps(RoutingController.lastRoutingData.routes[0]);
        }
    },

    getImperialUnits() {
        return this.isImperialUnits;
    },

    highlightTransitRoute(coordinates, color = '#2563eb') {
        if (!this.map || !coordinates || coordinates.length === 0) return;
        this.highlightedPathCoords = coordinates;
        this.updateSourceData('highlight-path-source', {
            type: 'Feature',
            geometry: {
                type: 'LineString',
                coordinates: coordinates
            }
        });
        if (this.map.getLayer && this.map.getLayer('highlight-path-fg')) {
            this.map.setPaintProperty('highlight-path-fg', 'line-color', color);
            this.map.setPaintProperty('highlight-path-fg', 'line-width', 5);
        }
        if (this.map.getLayer && this.map.getLayer('highlight-path-bg')) {
            this.map.setPaintProperty('highlight-path-bg', 'line-color', color);
            this.map.setPaintProperty('highlight-path-bg', 'line-width', 12);
            this.map.setPaintProperty('highlight-path-bg', 'line-opacity', 0.4);
        }
    },

    highlightTransitStops(stops, color = '#2563eb') {
        if (!this.map) return;
        const features = (stops || []).map((stop, idx) => {
            const lon = Number(stop.lon !== undefined ? stop.lon : stop.lng);
            const lat = Number(stop.lat);
            if (isNaN(lon) || isNaN(lat)) return null;
            return {
                type: 'Feature',
                id: stop.id || idx,
                properties: {
                    name: stop.name || `Stop ${idx + 1}`,
                    ref: stop.ref || '',
                    index: idx + 1,
                    colour: color
                },
                geometry: {
                    type: 'Point',
                    coordinates: [lon, lat]
                }
            };
        }).filter(Boolean);

        this.updateSourceData('transit-stops-source', {
            type: 'FeatureCollection',
            features: features
        });
    },

    clearTransitStops() {
        this.updateSourceData('transit-stops-source', {
            type: 'FeatureCollection',
            features: []
        });
    },

    fitCoordinates(coordinates, padding = 80) {
        if (!this.map || !coordinates || coordinates.length === 0) return;
        let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity;
        coordinates.forEach(pt => {
            const lng = pt[0] !== undefined ? pt[0] : pt.lng;
            const lat = pt[1] !== undefined ? pt[1] : pt.lat;
            if (typeof lng !== 'number' || typeof lat !== 'number') return;
            if (lng < minLng) minLng = lng;
            if (lng > maxLng) maxLng = lng;
            if (lat < minLat) minLat = lat;
            if (lat > maxLat) maxLat = lat;
        });
        if (isFinite(minLng) && isFinite(minLat) && isFinite(maxLng) && isFinite(maxLat)) {
            if (typeof this.map.fitBounds === 'function') {
                this.map.fitBounds([[minLng, minLat], [maxLng, maxLat]], {
                    padding: { top: padding, bottom: padding, left: padding + 150, right: padding },
                    maxZoom: 16,
                    duration: 800
                });
            }
        }
    },

    clearUrlHash() {
        if (typeof window === 'undefined') return;
        if (window.location.hash) {
            if (window.history && window.history.replaceState) {
                const newUrl = `${window.location.pathname}${window.location.search}`;
                window.history.replaceState(null, '', newUrl);
            } else {
                window.location.hash = '';
            }
        }
    }
};

export default MapService;
