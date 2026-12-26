# CHANGELOG

All notable changes to this project will be documented in this file.

## [2.0.2] - 2026-12-26

### Changed
- **Theme Tokens / `light-dark()`**: Consolidated the duplicated light/dark CSS token sets in `css/style.css` into single `light-dark()` definitions, added `color-scheme` / `accent-color` so native controls, scrollbars and form elements follow the selected theme, and added a `<meta name="color-scheme">` tag. Hard-coded indigo fallbacks were removed in favour of the theme-aware `--color-indigo` / `--md-sys-color-primary` variables across the account, layer switcher, map controls, settings panel, and sidebar styles.
- **Accent-Aware Pins & Route Lines**: POI/home pins and route lines now resolve the current M3 primary via the new `browserAccentColor()` helper (falling back to the previous static indigo where no document style is available), so they follow light/dark theme changes instead of staying fixed indigo.
- **Settings Map Types**: Reordered the settings map-type squares so Topological comes before Bike Paths.

### Fixed
- **Transit Fallback Layers**: When the dedicated transit archive is unreachable and the `openmaptiles` fallback is used, route/stop layers are now filtered to transit classes only. Previously `transportation` drew every road/path and `poi` drew a circle and label for every shop/POI in the transport view. Dedicated-archive layers remain unfiltered.
- **Tests**: Added coverage for the `openmaptiles` transit fallback filters and for the unfiltered dedicated-archive case.

## [2.0.1] - 2026-12-25

### Fixed
- **Production Map / Web Workers**: The Vite build did not emit MapLibre GL JS's `maplibre-gl-worker.mjs` (referenced only by a relative URL string), so every worker 404'd on GitHub Pages and the map never rendered there, while `vite dev` worked. The build now copies the worker into `dist/assets/` alongside the entry chunk.
- **Transit PMTiles 404**: The hard-coded Protomaps sample archive (`transit.pmtiles`) was removed upstream (HTTP 404). The transit overlay now probes the archive with a 1-byte Range request before adding a `pmtiles://` source and falls back to the `openmaptiles` layers when it is unreachable, instead of retrying a dead fetch on every tile.
- **Tests**: Added coverage for the transit archive-unreachable fallback.

## [2.0.0] - 2026-12-25

### Added
- **Material Design 3 Redesign**: Migrated the UI to `@francofantomius/material-components`, replacing Tailwind CSS and the previous styling, including the account, login, FAB, search, results, settings, and sidebar interfaces.
- **Public Transit**: Added transit layers, a transit cache, and a transit details section in the sidebar with a loading state.
- **Saved Paths / GPX**: Added support for importing, storing, syncing, and displaying saved paths (GPX), including a path modal.
- **Trekking Integration**: Added trekking-related map and settings support.
- **Localized Map Styles**: Added localized style support for the map, including localized labels.
- **URL Location Toggle**: Added a setting to enable/disable reflecting the current location in the URL.
- **Mobile Improvements**: Improved the mobile layout for the header search, layer switcher, map controls, and sidebar.
- **Responsive Directions / Measurement Sheets**: The directions (`nav-sheet`) and measurement (`measure-sheet`) sheets are side sheets on desktop and drag-resizable `md-bottom-sheet`s on mobile (≤767px), swapped automatically when the viewport crosses the breakpoint (deferred while a sheet is open). Dragging the handle contracts/expands them into a peek state instead of dismissing them, keeping the mode selector, waypoints, and summary visible while hiding the turn-by-turn list / point list.
- **Tests**: Added and updated tests covering paths, transit caching, localized styles, GPS, account, HUD, search, settings, and the map, including `syncResponsiveSheet` breakpoint swapping and the routing `handleClick` destination guard.

### Changed
- **Icons**: Replaced the Material Symbols font with local SVG icons (`img/M3icons/`), removing the subset font asset.
- **MapLibre GL JS**: Updated to MapLibre GL JS v6, with 3D rendering fixes.
- **Measurement Rework**: Reworked the distance/area measurement tools and UI.
- **Sidebar Rework**: Reworked the sidebar and its place-details presentation.
- **Home Address**: Improved home address handling.
- **Search**: Added a search preview and a dedicated search result list.
- **Dependencies**: Updated project dependencies, including `@francofantomius/material-components` and MapLibre GL JS.
- **Mobile Measurement Mode Buttons**: On mobile, unselected measurement-mode buttons are now icon-only (the selected button keeps its label), with `aria-label`s retained.
- **Direction Step Icons**: Turn-by-turn step icons now render via `<md-icon>` (local SVG) instead of Material Icons font glyphs, completing the SVG icon migration for directions.
- **Sheets Start Expanded**: Directions and measurement sheets reopen expanded, and a newly calculated route expands a drag-contracted directions sheet so the new directions are visible.

### Fixed
- **Routing**: Fixed routing issues and improved routing behaviour, including a map click no longer overwriting the destination once both start and end are set (alternative-route clicks still promote via their layer handler).
- **Settings Panel**: Fixed settings panel issues across the rework.
- **GPS**: Fixed GPS-related behaviour, including the locating animation.

## [1.4.0] - 2026-08-14

### Added
- **Interactive Search Pins on Map**: Search results are rendered as numbered custom pins (1, 2, 3...) directly on the map, with interactive hover popups displaying place names and numbers.
- **Proximity-Based Search Ranking**: Search results are prioritized and sorted based on geographical proximity using the Haversine distance formula, following a user location priority chain: Current Map View center → Active GPS coordinates → Saved Home address.
- **Viewport-Bounded Geocoding**: Enhanced `ApiService.searchGeocode` to support dynamic viewbox parameters (`viewbox`, `bounded`), biasing search results toward the current map extent.
- **Rich Place & POI Details**: Selecting a search place enriches details with Wikipedia summaries, images, and Overpass OpenStreetMap amenity tags (opening hours, website, phone, cuisine, shop type, brand).
- **Auto-Fit Map Bounds on Search**: Search results with multiple geographic coordinates automatically adjust map camera bounds to fit all markers with optimal padding.
- **MapService View Helpers**: Added `getCenter()` and `getBounds()` helper methods to `MapService` for map viewport querying.
- **Languages Parity Test Suite**: Added `tests/languages_parity.test.js` to ensure 100% key parity, valid schema, and non-empty translation strings across all localized languages.

### Changed
- **Filen Cloud Sync Directory**: Updated Filen cloud storage directory structure from `/maps/places.json` to `/Apps/maps/places.json`, automatically ensuring the remote directory hierarchy exists.
- **Streamlined 11 Core Global Languages**: Curated and focused the translation catalog to 11 major global languages (`en`, `it`, `es`, `fr`, `de`, `zh`, `ja`, `ar`, `ru`, `pt`, `hi`) with 100% full key parity with `en.json`.
- **Custom Numbered Pin Component**: Updated `MarkerController.createPin` to support custom numbers, text labels, and color overrides with `Inter` typography.
- **Language Assets Build Pipeline**: Enhanced `vite.config.js` to automatically copy localized language files into the public bundle during build and development.

### Fixed
- **Sync Reconciliation Loops**: Prevented infinite sync loops by ignoring internal sync-triggered `maps-home-updated` events.
- **Concurrent Sync Prevention**: Added `isSyncInProgress` concurrency locks to avoid overlapping sync requests.
- **Sync Status Event Deduplication**: Eliminated duplicate `maps-sync-status` event dispatches.
- **Search Marker Lifecycle**: Ensured search pins are cleanly removed when clearing search, closing search results, or switching HUD views.

## [1.3.2] - 2026-08-01
### Changed
- **Map Style**: Changed the map style to a custom dark theme.
- **GPS Button Animation**: when the GPS is locating, the button will have a pulsing animation.
### Fixed
- **Images**: Fixed images not loading.
- **Pin**: The position of the pins updates with the map view.
- **Home Adress**: The home address is now saved and loaded correctly when signing in.

## [1.3.1] - 2026-08-01

### Added
- **Vanilla Service Worker (`sw.js`)**: Implemented a lightweight, dependency-free Service Worker providing app-shell precaching, network-first caching for static assets, and custom tile caching with automatic LRU eviction.
- **Dynamic SW Version Injection Plugin**: Added `serviceWorkerPlugin` in `vite.config.js` to dynamically inject the app version from `package.json` into `sw.js` during dev server requests and production builds for reliable precache cache-busting.
- **Language Assets Plugin**: Integrated `languagesPlugin` in `vite.config.js` for seamless serving and bundling of localized JSON files from `/languages/`.

### Changed
- **Replaced `vite-plugin-pwa`**: Migrated away from `vite-plugin-pwa` to a fully customized vanilla Service Worker and Vite build pipeline for greater control and transparency.
- **PWA Auto-Reload on Update**: Simplified `js/pwa.js` to listen for Service Worker `controllerchange` events and automatically refresh the client application when new versions take control.
- **Refined PWA Web App Manifest**: Updated `manifest.json` with app `id`, `orientation`, aligned background theme colors, and enhanced app categories (`navigation`, `travel`, `utilities`).


## [1.3.0] - 2026-07-26

### Added
- **Comprehensive Multi-Language & i18n Support**: Added full internationalization (i18n) support across the UI with localization coverage for 60+ languages (including RTL language support).
- **Dynamic Translation Controller (`TranslationController.js`)**: Implemented a standalone translation manager supporting system language detection, fallback chains (English base fallback), and dynamic language switching without requiring page reloads.
- **Offline Translation Caching**: Integrated dynamic translation file fetching and caching in Cache API (`maps-translations-v1`) for complete offline availability.
- **Language Preference UI**: Added a language selection dropdown to the settings panel allowing users to choose between system default and explicit language selection.
- **Translation Unit Test Suite**: Added [TranslationController.test.js](file:///c:/Users/franc/Programmazione/maps/tests/TranslationController.test.js) to test language resolution, fallback handling, DOM translation application, and preference persistence.
- **Full Progressive Web App (PWA) Support**: Integrated `vite-plugin-pwa` with service worker auto-updates, standalone display mode, and web app manifest synchronization.
- **Offline Map Tile Caching**: Implemented Workbox runtime caching strategies for vector tiles (OpenFreeMap), raster tiles (OpenStreetMap), cycle path overlays (WaymarkedTrails), and 3D Terrain DEM elevation data.
- **PWA Icons & Assets**: Added comprehensive app icon sets (`48x48` through `512x512` and maskable variants) for PWA installation on desktop and mobile devices.
- **HTML Templating & Component Modularization**: Integrated `vite-plugin-handlebars` to decompose monolithic HTML files (`index.html`, `privacy.html`, `terms.html`) into modular partial templates (`templates/`).
- **PWA Lifecycle Management**: Created `js/pwa.js` to manage service worker registrations, offline connectivity indicators, and app update toasts.
- **PWA Unit Test Suite**: Added `tests/pwa.test.js` to test PWA registration, update flows, and prompt event handlers.

### Changed
- **Optimized Caching Policies**: Set satellite imagery layer requests to `NetworkOnly` to prevent excessive storage usage and enforce live tile fetching.
- **Cleaned Up HTML Pages**: Replaced duplicated meta headers, styles, headers, footers, and HUD layouts across all pages with clean Handlebars partial references.

## [1.2.0] - 2026-07-25

### Added
- **Saved Home Location**: You can now set and store a dedicated home address for fast navigation and routing.
- **Smart Initial Map View Sequence**: When opening the app, location resolution intelligently follows a fallback chain: active GPS position → last saved location → home address → IP-based location fallback.
- **Comprehensive Unit & Integration Test Suite**: Added a robust Vitest testing suite covering `MapService`, routing controllers, search logic, and database controllers.

### Changed
- **Accurate Walk & Bike ETA Calculations**: Overhauled walking and cycling route ETA estimations to reflect realistic speed profiles and personalized pace adjustments.
- **Self-Hosted Typography & Icons**: Replaced external Google CDN font links with local `@fontsource` npm packages (`Inter`, `Outfit`, `Material Icons Outlined`) for faster loading times, enhanced privacy, and offline support.
- **Cleaned UI Controls**: Removed redundant "Set current view as home" button to streamline the map interface and simplify view management.
- **Code Refactoring & Performance**: Refactored core controllers for cleaner state isolation, better memory usage, and improved maintainability.
