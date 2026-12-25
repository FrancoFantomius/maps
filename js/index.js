// maps - Interactive Map Platform
// Central Application Entry Point - js/index.js

import '../css/style.css';
import './icons/index.js';
import '@francofantomius/material-components/button';
import '@francofantomius/material-components/button-group';
import '@francofantomius/material-components/icon-button';
import '@francofantomius/material-components/text-field';
import '@francofantomius/material-components/fab';
import '@francofantomius/material-components/icon';
import '@francofantomius/material-components/app-drawer';
import '@francofantomius/material-components/account-menu';
import '@francofantomius/material-components/search-bar';
import '@francofantomius/material-components/chip';
import '@francofantomius/material-components/snackbar';
import '@francofantomius/material-components/side-sheet';
import '@francofantomius/material-components/bottom-sheet';
import '@francofantomius/material-components/switch';
import '@francofantomius/material-components/dialog';
import '@francofantomius/material-components/radio';
import '@francofantomius/material-components/list';
import '@francofantomius/material-components/badge';
import '@francofantomius/material-components/divider';
import { css } from 'lit';

// Compact icon-only md-button width when contracted or in narrow containers
const buttonClass = customElements.get('md-button');
if (buttonClass && buttonClass.elementStyles && !buttonClass._responsivePatched) {
    buttonClass._responsivePatched = true;
    buttonClass.elementStyles.push(css`
        :host([icon-only]) button,
        :host([icon-only]) a {
            min-width: 36px;
            padding: 0 8px;
        }
        :host-context(.nav-mode-group) button,
        :host-context(.nav-mode-group) a {
            min-width: 36px;
            padding: 0 8px;
        }
        /* Mobile only: unselected measure-mode buttons are icon-only
           (label hidden in css/sidebar.css), so drop the label padding. */
        @media (max-width: 767px) {
            :host-context(.measure-mode-group):not([variant="filled"]) button,
            :host-context(.measure-mode-group):not([variant="filled"]) a {
                min-width: 36px;
                padding: 0 8px;
            }
        }
    `);
}

// Remove duplicate horizontal line above footer in md-account-menu
const accountMenuClass = customElements.get('md-account-menu');
if (accountMenuClass && accountMenuClass.elementStyles && !accountMenuClass._borderPatched) {
    accountMenuClass._borderPatched = true;
    accountMenuClass.elementStyles.push(css`
        .popover-footer {
            border-top: none !important;
        }
    `);
}

// Disable fixed fullscreen scrim in md-search-bar so map clicks are not intercepted
const searchBarClass = customElements.get('md-search-bar');
if (searchBarClass && searchBarClass.elementStyles && !searchBarClass._scrimPatched) {
    searchBarClass._scrimPatched = true;
    searchBarClass.elementStyles.push(css`
        .scrim {
            display: none !important;
            pointer-events: none !important;
        }
    `);
}

// Disable fullscreen scrim in md-side-sheet so map clicks and gestures are not intercepted
const sideSheetClass = customElements.get('md-side-sheet');
if (sideSheetClass && sideSheetClass.elementStyles && !sideSheetClass._scrimPatched) {
    sideSheetClass._scrimPatched = true;
    sideSheetClass.elementStyles.push(css`
        .scrim {
            display: none !important;
            pointer-events: none !important;
        }
    `);
}

// Disable fullscreen scrim in md-bottom-sheet and compact settings bottom sheet height
const bottomSheetClass = customElements.get('md-bottom-sheet');
if (bottomSheetClass && !bottomSheetClass._scrimPatched) {
    bottomSheetClass._scrimPatched = true;
    const bottomSheetCustomRules = css`
        .scrim {
            display: none !important;
            pointer-events: none !important;
            visibility: hidden !important;
            opacity: 0 !important;
        }
        :host(#settings-panel) .drag-handle-container {
            padding: 6px 0 2px 0 !important;
        }
        :host(#settings-panel) .header {
            padding: 4px 16px 4px 20px !important;
            min-height: 36px !important;
        }
        :host(#settings-panel) .content {
            padding: 6px 20px 10px 20px !important;
            gap: 6px !important;
        }
        /* Animate the directions / measure sheets between expanded
           and the drag-contracted peek (--md-bottom-sheet-max-height). */
        :host(#nav-sheet) .sheet,
        :host(#measure-sheet) .sheet {
            transition: transform 300ms cubic-bezier(0.2, 0, 0, 1), max-height 300ms cubic-bezier(0.2, 0, 0, 1), visibility 300ms cubic-bezier(0.2, 0, 0, 1) !important;
            /* Stay above the md-fab stack (#map-controls-stack is
               z-index 1010 via .bottom-ui-element in
               css/settings-panel.css, above the component's own
               .sheet z-index 1000). */
            z-index: 1011 !important;
        }
    `;
    if (bottomSheetClass.styles) {
        if (Array.isArray(bottomSheetClass.styles)) {
            bottomSheetClass.styles.push(bottomSheetCustomRules);
        } else {
            bottomSheetClass.styles = [bottomSheetClass.styles, bottomSheetCustomRules];
        }
    }
    if (bottomSheetClass.elementStyles) {
        bottomSheetClass.elementStyles.push(bottomSheetCustomRules);
    }
}

// Feature Module Imports
import { MapService, DarkMapStyle, setupMapControlsUI, TransitOverlay, normalizeColor, parseUrlCoordinates, formatUrlCoordinates, updateUrlHash } from './map/index.js';
import { ApiService } from './api/index.js';
import { HUDController, setupHUDUI } from './hud/index.js';
import { MarkerController, setupMarkerModalUI, setupHomeAddressUI } from './markers/index.js';
import { MeasurementController, setupMeasurementUI } from './measurement/index.js';
import { RoutingController, setupRoutingUI } from './routing/index.js';
import { SearchController, setupSearchUI, setupPlaceDetailsSheet } from './search/index.js';
import { GPSController, setupGPSUI } from './gps/index.js';
import { ThemeController } from './theme/index.js';
import { AccountController, LoginController, setupAccountUI } from './account/index.js';
import { PathsController, setupPathsUI } from './paths/index.js';
import { TranslationController } from './translation/index.js';
import { setupSettingsUI, openSettingsPanel } from './settings/index.js';
import { initPWA } from './pwa/index.js';
import * as db from './db/index.js';

// Re-export all major features from index.js
export {
    MapService,
    DarkMapStyle,
    TransitOverlay,
    parseUrlCoordinates,
    formatUrlCoordinates,
    updateUrlHash,
    ApiService,
    HUDController,
    MarkerController,
    PathsController,
    MeasurementController,
    RoutingController,
    SearchController,
    GPSController,
    ThemeController,
    AccountController,
    LoginController,
    TranslationController,
    openSettingsPanel,
    initPWA,
    db
};

function getRenderedLabelName(point) {
    const renderedFeatures = MapService.queryRenderedFeatures(point) || [];
    const labelFeature = renderedFeatures.find(feature => {
        if (!feature || !feature.layer || feature.layer.type !== 'symbol' || !feature.properties) return false;
        return feature.properties.name || feature.properties['name:en'] || feature.properties['name:latin'] || feature.properties['name_int'];
    });

    if (!labelFeature) return '';

    const properties = labelFeature.properties;
    // Prefer the name in the app's current language (e.g. name:it -> "Roma")
    // over the English/default name used for the Wikipedia lookup.
    const lang = (typeof TranslationController !== 'undefined' && TranslationController.currentLang) || 'en';
    return properties[`name:${lang}`] || properties['name:en'] || properties.name || properties['name:latin'] || properties.name_int || '';
}

async function loadPoiAndPathDetails(latlng, labelName = '') {
    const lat = latlng.lat;
    const lng = latlng.lng;

    // Show loading HUD
    HUDController.setState('place-details', { isLoading: true });

    let placeName = labelName || "Dropped Pin";
    let wikiSummary = "";
    let wikiImage = "";
    let wikiUrl = "";
    let countryName = "";
    let addressLine = "";
    let shopInfo = null;
    let streetName = "";
    let transitInfo = null;

    try {
        // Run fetches in parallel via centralized ApiService
        const [nomRes, wikiRes, ovRes] = await Promise.allSettled([
            ApiService.reverseGeocode(lat, lng),
            ApiService.fetchWikipediaNearby(lat, lng),
            ApiService.fetchOverpassFeatures(lat, lng)
        ]);

        // Process Nominatim
        if (nomRes.status === 'fulfilled' && nomRes.value) {
            const val = nomRes.value;
            addressLine = val.display_name || "";
            if (val.address && val.address.country) {
                countryName = val.address.country;
            } else if (val.display_name) {
                const parts = val.display_name.split(',');
                countryName = parts[parts.length - 1].trim();
            }
            if (!labelName && val.name) {
                placeName = val.name;
            } else if (!labelName && val.address) {
                const addr = val.address;
                placeName = addr.shop || addr.amenity || addr.building || addr.tourism || addr.historic || addr.road || "Dropped Pin";
            }
        }

        // Process Wikipedia. Prefer the clicked label text, then fall back to nearby pages.
        if (labelName) {
            try {
                const summaryData = await ApiService.fetchWikipediaSummary(labelName);
                if (summaryData && summaryData.extract) {
                    wikiSummary = summaryData.extract;
                    wikiImage = summaryData.thumbnail?.source || summaryData.originalimage?.source || '';
                    wikiUrl = summaryData.content_urls?.desktop?.page || '';
                    placeName = summaryData.title || labelName;
                }
            } catch (e) {
                console.warn("Could not fetch Wikipedia summary for label; trying nearby pages", e);
            }
        }

        if (!wikiSummary && wikiRes.status === 'fulfilled' && wikiRes.value && wikiRes.value.query && wikiRes.value.query.geosearch) {
            const geosearch = wikiRes.value.query.geosearch;
            if (geosearch.length > 0) {
                const nearestPage = geosearch[0];
                try {
                    const summaryData = await ApiService.fetchWikipediaSummary(nearestPage.title);
                    if (summaryData && summaryData.extract) {
                        wikiSummary = summaryData.extract;
                        wikiImage = summaryData.thumbnail?.source || summaryData.originalimage?.source || '';
                        wikiUrl = summaryData.content_urls?.desktop?.page || '';
                        if (placeName === "Dropped Pin" || !placeName) {
                            placeName = nearestPage.title;
                        }
                    }
                } catch (e) {
                    console.error("Failed to fetch Wikipedia page summary", e);
                }
            }
        }

        // Wikimedia Commons fallback: fetch a nearby geotagged photo if Wikipedia didn't provide one
        if (!wikiImage) {
            try {
                const commonsImage = await ApiService.fetchWikimediaImage(lat, lng);
                if (commonsImage) {
                    wikiImage = commonsImage;
                }
            } catch (e) {
                console.warn("Wikimedia Commons image fallback failed", e);
            }
        }

        // Process Overpass results for path highlighting and shop details
        if (ovRes.status === 'fulfilled' && ovRes.value && ovRes.value.elements) {
            const elements = ovRes.value.elements;

            // Filter elements to find closest highway way
            const ways = elements.filter(el => el.type === 'way' && el.tags && el.tags.highway);
            let closestWay = null;
            let minDistance = Infinity;

            ways.forEach(way => {
                if (way.geometry) {
                    way.geometry.forEach(pt => {
                        const dist = MeasurementController.getDistance({ lat: pt.lat, lng: pt.lon }, latlng);
                        if (dist < minDistance) {
                            minDistance = dist;
                            closestWay = way;
                        }
                    });
                }
            });

            // Highlight street/trail if within 20 meters
            if (closestWay && minDistance <= 20) {
                streetName = closestWay.tags.name || closestWay.tags.highway.replace(/_/g, ' ');
                const coords = closestWay.geometry.map(pt => [pt.lon, pt.lat]); // MapLibre uses [lng, lat]
                MapService.highlightedPathCoords = coords;
                MapService.updateSourceData('highlight-path-source', {
                    type: 'Feature',
                    geometry: {
                        type: 'LineString',
                        coordinates: coords
                    }
                });
            }

            // Find closest shop or amenity node to display specific info
            const nodes = elements.filter(el => el.type === 'node' && el.tags && (el.tags.shop || el.tags.amenity));
            let closestNode = null;
            let nodeMinDist = Infinity;
            nodes.forEach(node => {
                const dist = MeasurementController.getDistance({ lat: node.lat, lng: node.lon }, latlng);
                if (dist < nodeMinDist) {
                    nodeMinDist = dist;
                    closestNode = node;
                }
            });

            if (closestNode && nodeMinDist <= 50) {
                const tags = closestNode.tags;
                shopInfo = {
                    name: tags.name || (tags.shop ? `Shop (${tags.shop})` : tags.amenity),
                    type: tags.shop || tags.amenity,
                    openingHours: tags.opening_hours || null,
                    website: tags.website || null,
                    phone: tags.phone || null,
                    cuisine: tags.cuisine || null,
                    brand: tags.brand || null
                };
                if (placeName === "Dropped Pin") {
                    placeName = shopInfo.name;
                }
            }

            // Process Transit Relations and Transit Stops
            const transitRelations = elements.filter(el => el.type === 'relation' && el.tags && el.tags.route);
            const transitNodes = elements.filter(el => el.type === 'node' && el.tags && (
                el.tags.highway === 'bus_stop' ||
                el.tags.railway === 'tram_stop' ||
                el.tags.railway === 'station' ||
                el.tags.railway === 'halt' ||
                el.tags.public_transport === 'platform' ||
                el.tags.public_transport === 'stop_position'
            ));

            if (transitRelations.length > 0) {
                const rel = transitRelations[0];
                const tags = rel.tags || {};
                const routeType = tags.route || 'transit';
                const ref = tags.ref || '';
                const lineName = tags.name || (ref ? `${routeType.toUpperCase()} ${ref}` : routeType);
                const colour = normalizeColor(tags.colour) || (
                    routeType === 'subway' ? '#ef4444' :
                    routeType === 'tram' ? '#ea580c' :
                    routeType === 'train' ? '#7c3aed' :
                    routeType === 'bus' ? '#0284c7' :
                    routeType === 'ferry' ? '#06b6d4' : '#2563eb'
                );

                const lineCoords = [];
                const stops = [];
                const nodeMap = new Map();
                elements.filter(el => el.type === 'node').forEach(n => nodeMap.set(n.id, n));

                if (Array.isArray(rel.members)) {
                    rel.members.forEach((m, idx) => {
                        if (m.type === 'way' && Array.isArray(m.geometry)) {
                            m.geometry.forEach(pt => lineCoords.push([pt.lon, pt.lat]));
                        } else if (m.type === 'node') {
                            const nodeObj = nodeMap.get(m.ref) || m;
                            const nodeTags = nodeObj.tags || {};
                            stops.push({
                                id: m.ref || idx,
                                name: nodeTags.name || nodeTags.ref || `Stop ${stops.length + 1}`,
                                ref: nodeTags.ref || '',
                                lat: nodeObj.lat || m.lat,
                                lon: nodeObj.lon || m.lon
                            });
                        }
                    });
                }

                if (lineCoords.length === 0) {
                    const waysWithGeom = elements.filter(el => el.type === 'way' && Array.isArray(el.geometry));
                    waysWithGeom.forEach(w => {
                        w.geometry.forEach(pt => lineCoords.push([pt.lon, pt.lat]));
                    });
                }

                if (stops.length === 0 && transitNodes.length > 0) {
                    transitNodes.forEach((n, idx) => {
                        stops.push({
                            id: n.id || idx,
                            name: n.tags.name || n.tags.ref || `Stop ${idx + 1}`,
                            ref: n.tags.ref || '',
                            lat: n.lat,
                            lon: n.lon
                        });
                    });
                }

                transitInfo = {
                    id: rel.id,
                    route: routeType,
                    ref: ref,
                    name: lineName,
                    from: tags.from || '',
                    to: tags.to || '',
                    operator: tags.operator || tags.network || '',
                    colour: colour,
                    stops: stops,
                    lineCoords: lineCoords
                };

                if (placeName === "Dropped Pin" || !labelName) {
                    placeName = lineName;
                }

                if (lineCoords.length > 0 && MapService) {
                    MapService.highlightTransitRoute(lineCoords, colour);
                    MapService.highlightTransitStops(stops, colour);
                    MapService.fitCoordinates(lineCoords);
                    MarkerController.removeTempMarker();
                    TransitOverlay.showTransitPopup(latlng, transitInfo);
                }
            } else if (transitNodes.length > 0) {
                const node = transitNodes[0];
                const tags = node.tags || {};
                const stopMode = tags.railway === 'tram_stop' ? 'tram'
                    : (tags.railway === 'station' || tags.railway === 'halt' ? 'train' : 'bus');

                transitInfo = {
                    id: node.id,
                    route: stopMode,
                    ref: tags.ref || '',
                    name: tags.name || `${stopMode.toUpperCase()} Stop`,
                    operator: tags.operator || tags.network || '',
                    colour: normalizeColor(tags.colour) || '#0284c7',
                    stops: [{
                        id: node.id,
                        name: tags.name || 'Stop',
                        ref: tags.ref || '',
                        lat: node.lat,
                        lon: node.lon
                    }],
                    lineCoords: []
                };

                if (placeName === "Dropped Pin" || !labelName) {
                    placeName = tags.name || `${stopMode.toUpperCase()} Stop`;
                }

                if (MapService) {
                    MapService.highlightTransitStops(transitInfo.stops, transitInfo.colour);
                    TransitOverlay.showTransitPopup(latlng, transitInfo);
                }
            }
        }

    } catch (err) {
        console.error("POI or geometry retrieval failed", err);
    }

    // Update HUD with loaded details
    HUDController.setState('place-details', {
        isTemp: true,
        lat: lat,
        lng: lng,
        name: placeName,
        wikiSummary: wikiSummary,
        wikiImage: wikiImage,
        wikiUrl: wikiUrl,
        country: countryName,
        address: addressLine,
        shopInfo: shopInfo,
        transitInfo: transitInfo,
        streetName: streetName
    });
}

function onMapClick(e) {
    const searchBar = document.getElementById('search-bar');
    if (searchBar && !SearchController.isShowingSearchResults) {
        if (typeof searchBar.close === 'function') {
            searchBar.close();
        } else {
            searchBar.active = false;
        }
        if (searchBar.inputElement && typeof searchBar.inputElement.blur === 'function') {
            searchBar.inputElement.blur();
        }
    }

    const latlng = { lat: e.lngLat.lat, lng: e.lngLat.lng };

    if (RoutingController.isRouteMode) {
        RoutingController.handleClick(latlng);
        return;
    }

    if (MeasurementController.isMeasureMode) {
        MeasurementController.handleClick(latlng);
        return;
    }

    HUDController.clearHighlightedPath();
    MarkerController.removeTempMarker();

    MarkerController.setTempMarker(latlng.lat, latlng.lng);
    MapService.panTo([latlng.lng, latlng.lat]);

    // Query rendered label under click point for high precision Wikipedia lookup
    const labelName = getRenderedLabelName(e.point);
    loadPoiAndPathDetails(latlng, labelName);
}

export function initApp() {
    initPWA();
    TranslationController.init();
    MapService.init();
    MapService.initOverlays();
    ThemeController.init();
    MarkerController.loadFromStorage();
    PathsController.loadFromStorage();
    LoginController.init();
    setupAccountUI(AccountController);

    // Setup UI components
    MapService.on('click', onMapClick);
    setupSettingsUI(MapService);
    setupMapControlsUI(MapService);
    setupHUDUI(HUDController, SearchController, MarkerController, MeasurementController, RoutingController);
    setupMarkerModalUI(MarkerController);
    setupHomeAddressUI(MapService, MarkerController);
    setupPathsUI(PathsController);
    setupGPSUI(GPSController, MapService);
    setupMeasurementUI(MeasurementController);
    setupRoutingUI(RoutingController, MapService);
    setupSearchUI(SearchController, HUDController, MarkerController, ApiService);
    setupPlaceDetailsSheet(SearchController, HUDController, MarkerController, RoutingController);
}

// Auto-initialize when window loads in browser
if (typeof window !== 'undefined') {
    window.addEventListener('load', () => {
        initApp();
    });
}

