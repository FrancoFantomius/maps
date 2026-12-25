// maps API Request Service - js/api/api-service.js

// Keep in sync with TranslationController.supportedLanguages. Used only to
// pick a Nominatim `accept-language` value for place names (e.g. "Rome"
// vs "Roma"); UI strings are handled separately by TranslationController.
const PLACE_LANGUAGE_CODES = ['en', 'it', 'es', 'fr', 'de', 'zh', 'ja', 'ar', 'ru', 'pt', 'hi'];

function normalizePlaceLanguage(code) {
    if (typeof code !== 'string') return null;
    const normalized = code.trim().split('-')[0].toLowerCase();
    return PLACE_LANGUAGE_CODES.includes(normalized) ? normalized : null;
}

/**
 * Resolve the language Nominatim should use for place names.
 * Priority: explicit argument > ApiService.language > saved app preference
 * (language_preference) > browser language > 'en'. A 'system' preference
 * therefore follows the browser, exactly like TranslationController does.
 */
export function resolvePlaceLanguage(explicit) {
    const fromExplicit = normalizePlaceLanguage(explicit);
    if (fromExplicit) return fromExplicit;
    if (typeof ApiService !== 'undefined' && ApiService.language) {
        const fromOverride = normalizePlaceLanguage(ApiService.language);
        if (fromOverride) return fromOverride;
    }
    try {
        const pref = typeof localStorage !== 'undefined' ? localStorage.getItem('language_preference') : null;
        if (pref && pref !== 'system') {
            const fromPref = normalizePlaceLanguage(pref);
            if (fromPref) return fromPref;
        }
    } catch (e) { /* storage unavailable: fall through */ }
    try {
        if (typeof navigator !== 'undefined') {
            const raw = (navigator.languages && navigator.languages.length ? navigator.languages[0] : navigator.language) || '';
            const fromBrowser = normalizePlaceLanguage(raw);
            if (fromBrowser) return fromBrowser;
        }
    } catch (e) { /* ignore */ }
    return 'en';
}

export const ApiService = {
    // Optional override (e.g. set by TranslationController); null = auto-resolve.
    language: null,

    async reverseGeocode(lat, lng, language) {
        const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1&accept-language=${encodeURIComponent(resolvePlaceLanguage(language))}`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Nominatim reverse geocode failed: ${res.statusText}`);
        return await res.json();
    },

    async searchGeocode(query, limit = null, options = {}, language) {
        let url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&addressdetails=1&extratags=1&namedetails=1`;
        if (limit) {
            url += `&limit=${limit}`;
        }
        if (options) {
            if (typeof options === 'string') {
                url += `&viewbox=${encodeURIComponent(options)}`;
            } else if (typeof options === 'object') {
                if (options.viewbox) {
                    url += `&viewbox=${encodeURIComponent(options.viewbox)}`;
                }
                if (options.bounded !== undefined) {
                    url += `&bounded=${options.bounded ? 1 : 0}`;
                }
                if (!language && options.language) language = options.language;
            }
        }
        url += `&accept-language=${encodeURIComponent(resolvePlaceLanguage(language))}`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Nominatim search geocode failed: ${res.statusText}`);
        return await res.json();
    },

    async fetchWikipediaNearby(lat, lng, radius = 100) {
        const url = `https://en.wikipedia.org/w/api.php?action=query&list=geosearch&gsradius=${radius}&gscoord=${lat}|${lng}&format=json&origin=*`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Wikipedia search failed: ${res.statusText}`);
        return await res.json();
    },

    async fetchWikipediaSummary(title) {
        const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Wikipedia summary failed: ${res.statusText}`);
        return await res.json();
    },

    async fetchOverpassFeatures(lat, lng) {
        const query = `[out:json][timeout:15];(way(around:25,${lat},${lng})[highway];node(around:50,${lat},${lng})[shop];node(around:50,${lat},${lng})[amenity];relation(around:35,${lat},${lng})[route~"bus|tram|subway|light_rail|train|ferry"];node(around:50,${lat},${lng})[highway=bus_stop];node(around:50,${lat},${lng})[railway~"tram_stop|station|halt"];node(around:50,${lat},${lng})[public_transport~"platform|stop_position"];);out body;>;out body geom qt 250;`;
        const url = `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(query)}`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Overpass query failed: ${res.statusText}`);
        return await res.json();
    },

    async fetchTransitRoutesInBounds(bounds) {
        // One Overpass query for a whole (uncovered) area. `>;` pulls in
        // relation members and `out body geom` gives full way geometry,
        // so cached routes stay detailed at every zoom level.
        const { west, south, east, north } = bounds;
        const bbox = `${south},${west},${north},${east}`;
        const query = `[out:json][timeout:25];(relation["route"~"bus|tram|subway|light_rail|train|ferry|monorail|trolleybus"](bbox);node["highway"="bus_stop"](bbox);node["railway"~"tram_stop|station|halt"](bbox);node["public_transport"~"platform|stop_position"](bbox););out body;>;out body geom qt;`
            .replaceAll('bbox', bbox);
        const url = `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(query)}`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Transit bounds fetch failed: ${res.statusText}`);
        return await res.json();
    },

    async fetchTransitRelation(relationId) {
        const query = `[out:json][timeout:15];relation(${relationId});out body;>;out body geom qt;`;
        const url = `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(query)}`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Transit relation fetch failed: ${res.statusText}`);
        return await res.json();
    },

    async calculateRoute(start, end, profile = 'driving') {
        let profileSlug = 'driving';
        if (profile === 'cycling') profileSlug = 'bike';
        if (profile === 'foot') profileSlug = 'foot';

        const url = `https://router.project-osrm.org/route/v1/${profileSlug}/${start.lng},${start.lat};${end.lng},${end.lat}?geometries=geojson&overview=full&steps=true&alternatives=true`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`OSRM routing failed: ${res.statusText}`);
        return await res.json();
    },

    async calculateMultiPointRoute(points, profile = 'driving') {
        if (!points || points.length < 2) return null;
        let profileSlug = 'driving';
        if (profile === 'cycling') profileSlug = 'bike';
        if (profile === 'foot') profileSlug = 'foot';

        const coordsStr = points.map(p => `${p.lng},${p.lat}`).join(';');
        const url = `https://router.project-osrm.org/route/v1/${profileSlug}/${coordsStr}?geometries=geojson&overview=full&steps=true&alternatives=false`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`OSRM routing failed: ${res.statusText}`);
        return await res.json();
    },

    async fetchWikimediaImage(lat, lng, radius = 1000) {
        const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=geosearch&ggsnamespace=6&ggsradius=${radius}&ggscoord=${lat}|${lng}&ggslimit=5&prop=imageinfo&iiprop=url|mime&iiurlwidth=800&format=json&origin=*`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Wikimedia Commons query failed: ${res.statusText}`);
        const data = await res.json();
        if (data.query && data.query.pages) {
            const pages = Object.values(data.query.pages);
            // Find first actual image (not SVG, not audio, etc.)
            for (const page of pages) {
                if (page.imageinfo && page.imageinfo.length > 0) {
                    const info = page.imageinfo[0];
                    if (info.mime && info.mime.startsWith('image/') && !info.mime.includes('svg')) {
                        return info.thumburl || info.url;
                    }
                }
            }
        }
        return null;
    }
};

export default ApiService;

