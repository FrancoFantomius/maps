// maps Localized Map Style - js/map/localized-style.js
// Rewrites symbol-layer `text-field` expressions in a MapLibre style so
// labels prefer `name:<lang>` (e.g. name:it -> "Roma") over the style's
// default `name_en` / `name` / `name:latin` + `name:nonlatin` fallback.
// The OpenFreeMap planet tiles carry `name:<lang>` for every supported
// language, so this is a style-only change: no tile or label data changes.
// Layers whose text is not a place name (e.g. road shields using `ref`)
// are left untouched.

import { DarkMapStyle } from './dark-style.js';

export const LIBERTY_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
export const DARK_STYLE_URL = 'https://tiles.openfreemap.org/styles/dark';

const LABEL_LANGUAGES = ['en', 'it', 'es', 'fr', 'de', 'zh', 'ja', 'ar', 'ru', 'pt', 'hi'];

function normalizeLabelLanguage(lang) {
    if (typeof lang !== 'string') return null;
    const code = lang.trim().split('-')[0].toLowerCase();
    return LABEL_LANGUAGES.includes(code) ? code : null;
}

// Only rewrite expressions that actually read a place name. Shield layers
// (`['to-string', ['get', 'ref']]`) and any other non-name text must keep
// their original expression.
function isNameTextField(expression) {
    if (!Array.isArray(expression)) return false;
    const serialized = JSON.stringify(expression);
    return serialized.includes('["get","name') || serialized.includes('["get","name_en"]');
}

export function localizeStyle(style, lang) {
    if (!style || !Array.isArray(style.layers)) return style;
    const code = normalizeLabelLanguage(lang);
    if (!code) return style; // Unknown language: keep the style as-is.
    // Deep clone so the shared DarkMapStyle / cached Liberty base is never mutated.
    const localized = JSON.parse(JSON.stringify(style));
    for (const layer of localized.layers) {
        if (layer.type !== 'symbol' || !layer.layout || !Array.isArray(layer.layout['text-field'])) continue;
        if (!isNameTextField(layer.layout['text-field'])) continue;
        layer.layout['text-field'] = ['coalesce', ['get', `name:${code}`], layer.layout['text-field']];
    }
    return localized;
}

export function getLocalizedDarkStyle(lang) {
    return localizeStyle(DarkMapStyle, lang);
}

let libertyStylePromise = null;

export function resetLibertyStyleCache() {
    libertyStylePromise = null;
}

export async function fetchLibertyStyle() {
    if (!libertyStylePromise) {
        libertyStylePromise = fetch(LIBERTY_STYLE_URL).then(res => {
            if (!res.ok) throw new Error(`Liberty style fetch failed: ${res.statusText}`);
            return res.json();
        }).catch(err => {
            libertyStylePromise = null; // Allow a retry on the next call.
            throw err;
        });
    }
    return libertyStylePromise;
}

export async function getLocalizedLibertyStyle(lang) {
    return localizeStyle(await fetchLibertyStyle(), lang);
}
