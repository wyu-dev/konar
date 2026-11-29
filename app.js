// Konar — Motorcycle Curvy Roundtrip PWA + Live Start Ride Cockpit
import {
  DIRECTION_ANGLES,
  DIRECTION_LABELS,
  computeTargetKm,
  destinationPoint,
  haversineKm,
  bearingBetween,
  snapToRoute,
  generateRoundtrip,
  generatePointToPoint,
  rerouteFromPosition,
  searchPlaces,
  reverseGeocode,
} from './engine.js';

// Free Map Styles (Zero API Keys!)
const FREE_MAP_STYLES = {
  liberty: 'https://tiles.openfreemap.org/styles/liberty',
  bright: 'https://tiles.openfreemap.org/styles/bright',
  positron: 'https://tiles.openfreemap.org/styles/positron',
  osm: {
    version: 8,
    sources: {
      osm: {
        type: 'raster',
        tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
        tileSize: 256,
        attribution: '&copy; OpenStreetMap contributors',
      },
    },
    layers: [{ id: 'osm-tiles', type: 'raster', source: 'osm' }],
  },
};

const state = {
  mode: 'ROUNDTRIP', // 'ROUNDTRIP' | 'AB'
  start: { lat: 3.8985, lon: 103.3568, label: 'Current Location (Sungai Karang, Kuantan)' },
  end: null,
  durationLevel: 4, // 1..8
  direction: 'North',
  randomAngle: Math.floor(Math.random() * 315),
  jitter: Math.floor(Math.random() * 20),
  profile: 'curvy', // 'direct' | 'curvy' | 'supercurvy'
  excludes: new Set(['ferry']),
  mapStyle: 'liberty',
  showHeatmap: true,
  showCone: true,
  autoReroute: true,
  keepScreenOn: true,
  strictCardo: false,
  lastResult: null,
  requestSeq: 0,

  // Live Ride Cockpit state
  riding: false,
  simulating: false,
  voiceEnabled: true,
  followCamera: true,
  watchId: null,
  simTimer: null,
  elapsedTimer: null,
  rideStartMs: 0,
  simIdx: 0,
  lastRouteIdx: 0,
  lastSpokenStep: -1,
  lastSpokenStage: 0, // 0=none, 1=500m, 2=150m, 3=now
  activeStepIdx: 0,
  landscapeLocked: false,
  wakeLock: null,
  wakeFallbackVideo: null,
  wakeFallbackTimer: null,
  wakeActiveMode: null, // 'wakelock' | 'video' | null

  // Rerouting state machine
  rerouting: false,
  offRouteHits: 0,
  lastRerouteAt: 0,
  rerouteCount: 0,
  lastRiderPos: null, // { lat, lon, heading }
  simDeviateSteps: 0,

  // High-accuracy GPS locator state
  locateWatchId: null,
  locateStopTimer: null,
  gpsAccuracyMeters: null,
  bestLiveGpsAcc: Infinity,
};

const $ = (id) => document.getElementById(id);
const els = {
  installPwaBtn: $('installPwaBtn'),
  tabDestination: $('tabDestination'),
  tabRoundtrip: $('tabRoundtrip'),
  startInput: $('startInput'),
  startResults: $('startResults'),
  endInput: $('endInput'),
  endResults: $('endResults'),
  destRow: $('destRow'),
  gpsBtn: $('gpsBtn'),
  gpsStatusRow: $('gpsStatusRow'),
  roundtripSummary: $('roundtripSummary'),
  durationTrigger: $('durationTrigger'),
  directionTrigger: $('directionTrigger'),
  durationPillFill: $('durationPillFill'),
  durationMeta: $('durationMeta'),
  directionDisplay: $('directionDisplay'),
  bearingMeta: $('bearingMeta'),
  rtEditor: $('rtEditor'),
  closeRtEditor: $('closeRtEditor'),
  durationSlider: $('durationSlider'),
  sliderKmLabel: $('sliderKmLabel'),
  compassGrid: $('compassGrid'),
  compassNeedleWrap: $('compassNeedleWrap'),
  pillDirect: $('pillDirect'),
  pillCurvy: $('pillCurvy'),
  pillSupercurvy: $('pillSupercurvy'),
  infoBanner: $('infoBanner'),
  loadingIndicator: $('loadingIndicator'),
  loadingText: $('loadingText'),
  errorBanner: $('errorBanner'),
  statsContent: $('statsContent'),
  startRideBtn: $('startRideBtn'),
  startRideFab: $('startRideFab'),
  statDistance: $('statDistance'),
  statTarget: $('statTarget'),
  statDuration: $('statDuration'),
  statEngine: $('statEngine'),
  statCurvature: $('statCurvature'),
  statDegKm: $('statDegKm'),
  statHairpins: $('statHairpins'),
  barStraight: $('barStraight'),
  barCurvy: $('barCurvy'),
  barSuper: $('barSuper'),
  lblStraight: $('lblStraight'),
  lblCurvy: $('lblCurvy'),
  lblSuper: $('lblSuper'),
  shuffleBtn: $('shuffleBtn'),
  exportGpxBtn: $('exportGpxBtn'),
  turnsCount: $('turnsCount'),
  turnsList: $('turnsList'),
  mapHint: $('mapHint'),
  mobilePanelToggle: $('mobilePanelToggle'),
  mobilePanelToggleLabel: $('mobilePanelToggleLabel'),
  cancelFab: $('cancelFab'),
  cancelFabLabel: $('cancelFabLabel'),
  settingsFab: $('settingsFab'),
  settingsModal: $('settingsModal'),
  closeSettingsBtn: $('closeSettingsBtn'),
  mapStyleGrid: $('mapStyleGrid'),
  optMotorway: $('optMotorway'),
  optToll: $('optToll'),
  optFerry: $('optFerry'),
  optAutoReroute: $('optAutoReroute'),
  optKeepScreenOn: $('optKeepScreenOn'),
  optHeatmap: $('optHeatmap'),
  optCone: $('optCone'),
  optStrictCardo: $('optStrictCardo'),
  shareAppBtn: $('shareAppBtn'),
  shareRouteBtn: $('shareRouteBtn'),
  shareModal: $('shareModal'),
  closeShareBtn: $('closeShareBtn'),
  shareTabApp: $('shareTabApp'),
  shareTabRoute: $('shareTabRoute'),
  shareDesc: $('shareDesc'),
  shareUrlInput: $('shareUrlInput'),
  copyShareUrlBtn: $('copyShareUrlBtn'),
  shareNativeBtn: $('shareNativeBtn'),
  shareWhatsappLink: $('shareWhatsappLink'),
  shareTelegramLink: $('shareTelegramLink'),
  rotateScreenBtn: $('rotateScreenBtn'),
  rotateBtnLabel: $('rotateBtnLabel'),
  openInspectorBtn: $('openInspectorBtn'),
  inspectorModal: $('inspectorModal'),
  closeInspectorBtn: $('closeInspectorBtn'),
  inspectorJson: $('inspectorJson'),
  konarToast: $('konarToast'),

  // Ride Cockpit elements
  rideNavBanner: $('rideNavBanner'),
  navBannerToggle: $('navBannerToggle'),
  navArrowBox: $('navArrowBox'),
  navStepDist: $('navStepDist'),
  navTrackingBadge: $('navTrackingBadge'),
  navWakeBadge: $('navWakeBadge'),
  navWakeText: $('navWakeText'),
  navRerouteBadge: $('navRerouteBadge'),
  navInstruction: $('navInstruction'),
  navVoiceBtn: $('navVoiceBtn'),
  navThenStrip: $('navThenStrip'),
  navThenArrow: $('navThenArrow'),
  navThenText: $('navThenText'),
  navThenChevron: $('navThenChevron'),
  rideTurnsDrawer: $('rideTurnsDrawer'),
  rideTurnsList: $('rideTurnsList'),
  closeRideTurnsBtn: $('closeRideTurnsBtn'),
  rideHud: $('rideHud'),
  rideProgressFill: $('rideProgressFill'),
  hudSpeed: $('hudSpeed'),
  hudRemainKm: $('hudRemainKm'),
  hudRemainTime: $('hudRemainTime'),
  hudElapsed: $('hudElapsed'),
  hudRecenterBtn: $('hudRecenterBtn'),
  hudStepsBtn: $('hudStepsBtn'),
  hudRotateBtn: $('hudRotateBtn'),
  hudRerouteBtn: $('hudRerouteBtn'),
  hudSimBtn: $('hudSimBtn'),
  endRideBtn: $('endRideBtn'),
};

// ---------------- PWA Registration & Install Prompt ----------------

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('[Konar SW]', e));
  });
}

let deferredInstallPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  els.installPwaBtn.classList.remove('hidden');
});

els.installPwaBtn.addEventListener('click', async () => {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  els.installPwaBtn.classList.add('hidden');
});

// ---------------- Helpers ----------------

function getEffectiveBearing() {
  const base = state.direction === 'Random' ? state.randomAngle : (DIRECTION_ANGLES[state.direction] ?? 0);
  return { base, total: (base + state.jitter) % 360 };
}

function formatTime(mins) {
  if (mins < 60) return `${Math.max(1, Math.round(mins))} min`;
  const h = Math.floor(mins / 60);
  const m = Math.round(mins % 60);
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function formatStepDist(km) {
  if (km < 1) return `${Math.max(10, Math.round((km * 1000) / 10) * 10)} m`;
  return `${km.toFixed(1)} km`;
}

function formatElapsed(ms) {
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildCompassConeGeoJSON() {
  if (!state.showCone || state.mode !== 'ROUNDTRIP' || state.riding) {
    return { type: 'FeatureCollection', features: [] };
  }
  const { total } = getEffectiveBearing();
  const radiusKm = Math.max(8, computeTargetKm(state.durationLevel) / 3.6);
  const coords = [[state.start.lon, state.start.lat]];
  for (let a = total - 28; a <= total + 28; a += 4) {
    const pt = destinationPoint(state.start.lat, state.start.lon, radiusKm, a);
    coords.push([pt.lon, pt.lat]);
  }
  coords.push([state.start.lon, state.start.lat]);
  return {
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [coords] } }],
  };
}

// ---------------- MapLibre GL Setup (Free OpenFreeMap) ----------------

const map = new maplibregl.Map({
  container: 'map',
  style: FREE_MAP_STYLES[state.mapStyle],
  center: [state.start.lon, state.start.lat],
  zoom: 11.2,
  attributionControl: true,
});

map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');

// Start Pin Marker
const startEl = document.createElement('div');
startEl.className = 'rider-pin';
startEl.textContent = 'S';
const startMarker = new maplibregl.Marker({ element: startEl, draggable: true, anchor: 'bottom' })
  .setLngLat([state.start.lon, state.start.lat])
  .addTo(map);

startMarker.on('dragend', () => {
  if (state.riding) return;
  stopLocateWatch();
  updateGpsAccuracyCircle(0, 0, 0);
  setGpsStatus('', '');
  const { lng, lat } = startMarker.getLngLat();
  state.start = { lat, lon: lng, label: `${lat.toFixed(4)}, ${lng.toFixed(4)}` };
  els.startInput.value = state.start.label;
  updateConeLayer();
  updateStartLabelReverse(lat, lng);
  fetchRoute();
});

// Destination Pin Marker
let endMarker = null;
function setEndMarker(lat, lon) {
  if (!endMarker) {
    const el = document.createElement('div');
    el.className = 'dest-pin';
    el.textContent = 'B';
    endMarker = new maplibregl.Marker({ element: el, draggable: true, anchor: 'center' })
      .setLngLat([lon, lat])
      .addTo(map);
    endMarker.on('dragend', () => {
      if (state.riding) return;
      const pos = endMarker.getLngLat();
      state.end = { lat: pos.lat, lon: pos.lng, label: `${pos.lat.toFixed(4)}, ${pos.lng.toFixed(4)}` };
      els.endInput.value = state.end.label;
      fetchRoute();
    });
  } else {
    endMarker.setLngLat([lon, lat]);
  }
}

function clearEndMarker() {
  if (endMarker) {
    endMarker.remove();
    endMarker = null;
  }
}

// Live Ride Rider Arrow Marker
let liveRiderMarker = null;
function ensureLiveRiderMarker(lon, lat) {
  if (!liveRiderMarker) {
    const el = document.createElement('div');
    el.className = 'live-puck';
    el.innerHTML = `<svg width="40" height="40" viewBox="0 0 40 40">
      <circle cx="20" cy="20" r="18" fill="#3B82B6" fill-opacity="0.22" />
      <polygon points="20,4 32,33 20,26 8,33" fill="#2563EB" stroke="#FFFFFF" stroke-width="2.6" stroke-linejoin="round"/>
    </svg>`;
    liveRiderMarker = new maplibregl.Marker({
      element: el,
      rotationAlignment: 'map',
      pitchAlignment: 'map',
    })
      .setLngLat([lon, lat])
      .addTo(map);
  } else {
    liveRiderMarker.setLngLat([lon, lat]);
  }
}

function removeLiveRiderMarker() {
  if (liveRiderMarker) {
    liveRiderMarker.remove();
    liveRiderMarker = null;
  }
}

let mapReady = false;

function initMapLayers() {
  if (map.getSource('compass-cone')) return;

  map.addSource('compass-cone', { type: 'geojson', data: buildCompassConeGeoJSON() });
  map.addLayer({
    id: 'compass-cone-fill',
    type: 'fill',
    source: 'compass-cone',
    paint: { 'fill-color': '#3B82B6', 'fill-opacity': 0.11 },
  });
  map.addLayer({
    id: 'compass-cone-line',
    type: 'line',
    source: 'compass-cone',
    paint: { 'line-color': '#3B82B6', 'line-width': 1.5, 'line-dasharray': [4, 3], 'line-opacity': 0.45 },
  });

  map.addSource('route-full', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({
    id: 'route-casing',
    type: 'line',
    source: 'route-full',
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': '#FFFFFF', 'line-width': 9, 'line-opacity': 0.92 },
  });
  map.addLayer({
    id: 'route-solid',
    type: 'line',
    source: 'route-full',
    layout: { 'line-join': 'round', 'line-cap': 'round', visibility: state.showHeatmap ? 'none' : 'visible' },
    paint: { 'line-color': '#3B82B6', 'line-width': 5.5 },
  });

  map.addSource('route-segments', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({
    id: 'route-heatmap',
    type: 'line',
    source: 'route-segments',
    layout: { 'line-join': 'round', 'line-cap': 'round', visibility: state.showHeatmap ? 'visible' : 'none' },
    paint: {
      'line-width': 5.5,
      'line-color': [
        'match',
        ['get', 'level'],
        'supercurvy', '#EF4444',
        'curvy', '#F59E0B',
        '#3B82B6',
      ],
    },
  });

  map.addSource('route-anchors', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({
    id: 'route-anchors-circle',
    type: 'circle',
    source: 'route-anchors',
    paint: {
      'circle-radius': 5,
      'circle-color': '#FFFFFF',
      'circle-stroke-color': '#3B82B6',
      'circle-stroke-width': 2.5,
    },
  });

  // GPS accuracy radius circle
  map.addSource('gps-accuracy', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({
    id: 'gps-accuracy-fill',
    type: 'fill',
    source: 'gps-accuracy',
    paint: { 'fill-color': '#2563EB', 'fill-opacity': 0.14 },
  });
  map.addLayer({
    id: 'gps-accuracy-line',
    type: 'line',
    source: 'gps-accuracy',
    paint: { 'line-color': '#2563EB', 'line-width': 1.5, 'line-opacity': 0.5 },
  });

  // Next Turn highlight ring during Turn-by-Turn Ride Mode
  map.addSource('next-turn-point', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({
    id: 'next-turn-outer',
    type: 'circle',
    source: 'next-turn-point',
    paint: {
      'circle-radius': 14,
      'circle-color': '#F59E0B',
      'circle-opacity': 0.28,
      'circle-stroke-color': '#F59E0B',
      'circle-stroke-width': 2.5,
    },
  });
  map.addLayer({
    id: 'next-turn-inner',
    type: 'circle',
    source: 'next-turn-point',
    paint: {
      'circle-radius': 6,
      'circle-color': '#FFFFFF',
      'circle-stroke-color': '#E84C1C',
      'circle-stroke-width': 3,
    },
  });

  if (state.lastResult) {
    drawRouteOnMap(state.lastResult, false);
  }
}

map.on('load', () => {
  mapReady = true;
  initMapLayers();
  if (hydrateFromUrlParams()) {
    // Loaded a shared route link — fly to shared start & compute exact route!
    startMarker.setLngLat([state.start.lon, state.start.lat]);
    map.flyTo({ center: [state.start.lon, state.start.lat], zoom: 11.5, duration: 500 });
    if (state.mode === 'AB' && state.end) {
      setEndMarker(state.end.lat, state.end.lon);
    }
    syncUI();
    updateStartLabelReverse(state.start.lat, state.start.lon);
    fetchRoute();
    showToast('Loaded shared Konar route!');
  } else {
    // Auto-detect user's high-accuracy GPS on launch; fallback to default Kuantan route if unavailable
    locateUserHighAccuracy({ auto: true });
  }
});

map.on('style.load', () => {
  if (mapReady) initMapLayers();
});

map.on('dragstart', () => {
  if (state.riding) {
    state.followCamera = false;
  }
});

map.on('click', (e) => {
  if (state.riding) return;
  const { lng, lat } = e.lngLat;
  if (state.mode === 'ROUNDTRIP') {
    stopLocateWatch();
    updateGpsAccuracyCircle(0, 0, 0);
    setGpsStatus('', '');
    state.start = { lat, lon: lng, label: `${lat.toFixed(4)}, ${lng.toFixed(4)}` };
    startMarker.setLngLat([lng, lat]);
    els.startInput.value = state.start.label;
    updateConeLayer();
    updateStartLabelReverse(lat, lng);
    fetchRoute();
  } else {
    state.end = { lat, lon: lng, label: `${lat.toFixed(4)}, ${lng.toFixed(4)}` };
    els.endInput.value = state.end.label;
    setEndMarker(lat, lng);
    fetchRoute();
  }
});

function updateConeLayer() {
  if (!mapReady) return;
  map.getSource('compass-cone')?.setData(buildCompassConeGeoJSON());
}

function updateGpsAccuracyCircle(lat, lon, accuracyMeters) {
  if (!mapReady) return;
  const src = map.getSource('gps-accuracy');
  if (!src) return;
  if (!accuracyMeters || accuracyMeters <= 0 || accuracyMeters > 5000) {
    src.setData({ type: 'FeatureCollection', features: [] });
    return;
  }
  const radiusKm = Math.max(0.01, accuracyMeters / 1000);
  const ring = [];
  for (let a = 0; a <= 360; a += 12) {
    const pt = destinationPoint(lat, lon, radiusKm, a);
    ring.push([pt.lon, pt.lat]);
  }
  src.setData({
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } }],
  });
}

function setGpsStatus(text, tone = '') {
  if (!text) {
    els.gpsStatusRow.classList.add('hidden');
    els.gpsStatusRow.textContent = '';
    els.gpsStatusRow.className = 'gps-status-row hidden';
    return;
  }
  els.gpsStatusRow.textContent = text;
  els.gpsStatusRow.className = `gps-status-row ${tone}`.trim();
}

function stopLocateWatch() {
  if (state.locateWatchId !== null && 'geolocation' in navigator) {
    navigator.geolocation.clearWatch(state.locateWatchId);
    state.locateWatchId = null;
  }
  if (state.locateStopTimer) {
    clearTimeout(state.locateStopTimer);
    state.locateStopTimer = null;
  }
  els.gpsBtn.classList.remove('locating');
}

function formatAccuracy(meters) {
  if (meters >= 1000) return `${(meters / 1000).toFixed(1)} km`;
  return `${Math.round(meters)} m`;
}

// High-accuracy progressive GPS lock: watches multiple readings with enableHighAccuracy:true
// and maximumAge:0 so coarse Wi-Fi/cell fixes refine down to true satellite GPS (±5–20m).
function locateUserHighAccuracy({ auto = false } = {}) {
  if (!('geolocation' in navigator)) {
    if (auto) {
      fetchRoute();
    } else {
      setGpsStatus('Geolocation not supported by this browser.', 'err');
    }
    return;
  }

  stopLocateWatch();
  els.gpsBtn.classList.add('locating');
  setGpsStatus('Detecting high-accuracy GPS location...', '');

  let bestAcc = Infinity;
  let bestCoords = null;
  let hasFetchedInitial = false;
  let userMovedManually = false;

  const applyFix = (lat, lon, acc, isFinal = false) => {
    state.gpsAccuracyMeters = acc;
    state.start = { lat, lon, label: `${lat.toFixed(5)}, ${lon.toFixed(5)}` };
    startMarker.setLngLat([lon, lat]);
    updateGpsAccuracyCircle(lat, lon, acc);
    updateConeLayer();

    const zoomTarget = acc <= 50 ? 15 : acc <= 250 ? 13.5 : 12;
    map.flyTo({ center: [lon, lat], zoom: zoomTarget, duration: 700 });
    updateStartLabelReverse(lat, lon);

    const accTxt = formatAccuracy(acc);
    if (!isFinal) {
      setGpsStatus(`Refining GPS lock... (±${accTxt})`, '');
    } else if (acc <= 50) {
      setGpsStatus(`GPS locked accurately (±${accTxt})`, 'good');
    } else if (acc <= 300) {
      setGpsStatus(`Location detected (±${accTxt})`, '');
    } else {
      setGpsStatus(
        `Low accuracy (±${accTxt} — Wi-Fi/IP estimate). Enable phone Precise Location or drag green pin.`,
        'warn'
      );
    }

    if (isFinal || !hasFetchedInitial) {
      hasFetchedInitial = true;
      scheduleRouteFetch(isFinal ? 120 : 600);
    }
  };

  const finishLock = () => {
    stopLocateWatch();
    if (bestCoords && !userMovedManually) {
      applyFix(bestCoords.latitude, bestCoords.longitude, bestAcc, true);
    } else if (auto && !hasFetchedInitial) {
      setGpsStatus('', '');
      fetchRoute();
    }
  };

  // Refine up to 8 seconds for satellite lock, or stop early once <= 20m accuracy is achieved
  state.locateStopTimer = setTimeout(finishLock, 8000);

  state.locateWatchId = navigator.geolocation.watchPosition(
    (pos) => {
      const { latitude, longitude, accuracy } = pos.coords;
      const acc = typeof accuracy === 'number' && accuracy > 0 ? accuracy : 9999;

      // Keep only the first fix or strictly more accurate fixes
      if (acc < bestAcc || !bestCoords) {
        bestAcc = acc;
        bestCoords = { latitude, longitude };
        if (acc <= 20) {
          stopLocateWatch();
          applyFix(latitude, longitude, acc, true);
        } else {
          applyFix(latitude, longitude, acc, false);
        }
      }
    },
    (err) => {
      stopLocateWatch();
      if (auto) {
        setGpsStatus(
          err.code === 1
            ? 'Location permission denied — tap GPS icon or click map to set Start.'
            : 'Using default Start — tap GPS icon or click map to set your location.',
          'warn'
        );
        if (!state.lastResult) fetchRoute();
      } else {
        const msg =
          err.code === 1
            ? 'Location permission blocked. Please allow Precise Location in browser settings.'
            : err.code === 2
            ? 'GPS signal unavailable. Move outdoors or drag the green pin on map.'
            : 'GPS timed out. Try again or tap your exact spot on the map.';
        setGpsStatus(msg, 'err');
      }
    },
    {
      enableHighAccuracy: true,
      maximumAge: 0,
      timeout: 18000,
    }
  );
}

function updateRouteLayerStyle() {
  if (!mapReady || !map.getLayer('route-heatmap')) return;
  map.setLayoutProperty('route-heatmap', 'visibility', state.showHeatmap ? 'visible' : 'none');
  map.setLayoutProperty('route-solid', 'visibility', state.showHeatmap ? 'none' : 'visible');
}

function drawRouteOnMap(data, shouldFit = true) {
  if (!mapReady || !data?.route?.coordinates?.length) return;
  const coords = data.route.coordinates;
  map.getSource('route-full')?.setData({
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: coords },
  });
  map.getSource('route-segments')?.setData(data.analysis.segmentsGeoJSON);

  const anchors = (data.route.waypoints || []).slice(1, -1).map((wp, i) => ({
    type: 'Feature',
    properties: { idx: i + 1 },
    geometry: { type: 'Point', coordinates: [wp.lon, wp.lat] },
  }));
  map.getSource('route-anchors')?.setData({ type: 'FeatureCollection', features: anchors });
  updateRouteLayerStyle();

  if (shouldFit) {
    const bounds = coords.reduce(
      (b, c) => b.extend(c),
      new maplibregl.LngLatBounds(coords[0], coords[0])
    );
    map.fitBounds(bounds, {
      padding: { top: 55, bottom: 80, left: 45, right: 45 },
      duration: 650,
      maxZoom: 13.5,
    });
  }
}

function clearMapRoute() {
  if (!mapReady) return;
  map.getSource('route-full')?.setData({ type: 'FeatureCollection', features: [] });
  map.getSource('route-segments')?.setData({ type: 'FeatureCollection', features: [] });
  map.getSource('route-anchors')?.setData({ type: 'FeatureCollection', features: [] });
  els.statsContent.classList.add('hidden');
  els.startRideFab.classList.add('hidden');
  els.cancelFabLabel.textContent = 'Generate';
  state.lastResult = null;
}

// ---------------- UI Sync ----------------

function syncUI() {
  const isRT = state.mode === 'ROUNDTRIP';
  els.tabRoundtrip.classList.toggle('active', isRT);
  els.tabDestination.classList.toggle('active', !isRT);
  els.roundtripSummary.classList.toggle('hidden', !isRT);
  els.destRow.classList.toggle('hidden', isRT);
  if (!isRT) els.rtEditor.classList.add('hidden');
  els.mapHint.textContent = isRT
    ? 'Click map or drag green pin to relocate Start'
    : 'Click anywhere on map to set Destination';

  const km = computeTargetKm(state.durationLevel);
  els.durationPillFill.style.width = `${(state.durationLevel / 8) * 100}%`;
  els.durationMeta.textContent = `~${km} km · ${state.durationLevel}/8`;
  els.durationSlider.value = String(state.durationLevel);
  els.sliderKmLabel.textContent = `${km} km (Level ${state.durationLevel}/8)`;

  const { base, total } = getEffectiveBearing();
  els.directionDisplay.textContent = DIRECTION_LABELS[state.direction] || state.direction;
  els.bearingMeta.textContent = `${base}° + ${state.jitter}° = ${total}°`;

  els.compassNeedleWrap.style.transform = `rotate(${total}deg)`;
  els.compassGrid.querySelectorAll('[data-dir]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.dir === state.direction);
  });

  const directDisabled = isRT && state.strictCardo;
  els.pillDirect.disabled = directDisabled;
  els.pillDirect.classList.toggle('muted-cardo', isRT && state.profile !== 'direct');

  [
    ['direct', els.pillDirect],
    ['curvy', els.pillCurvy],
    ['supercurvy', els.pillSupercurvy],
  ].forEach(([key, btn]) => {
    btn.classList.toggle('active', state.profile === key);
  });

  if (isRT && state.profile === 'direct') {
    els.infoBanner.textContent =
      'Direct mode unlocked in Konar so you can compare Straight vs Curvy vs Supercurvy loops.';
    els.infoBanner.classList.remove('hidden');
  } else {
    els.infoBanner.classList.add('hidden');
  }

  updateConeLayer();
}

// ---------------- Routing Computation ----------------

let debounceTimer = null;
function scheduleRouteFetch(delay = 220) {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(fetchRoute, delay);
}

async function fetchRoute() {
  if (state.mode === 'AB' && !state.end) {
    els.statsContent.classList.add('hidden');
    els.startRideFab.classList.add('hidden');
    els.errorBanner.classList.add('hidden');
    return;
  }

  const seq = ++state.requestSeq;
  els.errorBanner.classList.add('hidden');
  els.loadingIndicator.classList.remove('hidden');
  els.loadingText.textContent =
    state.profile === 'supercurvy'
      ? 'Scoring 3 Supercurvy motorcycle loops...'
      : state.profile === 'curvy'
      ? 'Optimizing Curvy motorcycle route...'
      : 'Calculating Direct route...';

  try {
    const params = {
      start: { lat: state.start.lat, lon: state.start.lon },
      end: state.end ? { lat: state.end.lat, lon: state.end.lon } : undefined,
      durationLevel: state.durationLevel,
      direction: state.direction,
      randomAngle: state.randomAngle,
      jitter: state.jitter,
      profile: state.profile,
      excludes: Array.from(state.excludes),
    };

    const data =
      state.mode === 'AB'
        ? await generatePointToPoint(params)
        : await generateRoundtrip(params);

    if (seq !== state.requestSeq) return;
    state.lastResult = data;
    renderRouteResult(data);
  } catch (err) {
    if (seq !== state.requestSeq) return;
    els.errorBanner.textContent = err.message || 'Failed to compute route.';
    els.errorBanner.classList.remove('hidden');
  } finally {
    if (seq === state.requestSeq) {
      els.loadingIndicator.classList.add('hidden');
    }
  }
}

function renderRouteResult(data) {
  const { route, analysis } = data;
  drawRouteOnMap(data, true);

  els.statDistance.textContent = `${route.distanceKm.toFixed(1)} km`;
  els.statTarget.textContent = data.mode === 'ROUNDTRIP' ? `Target ${data.targetKm} km` : 'A → B route';
  els.statDuration.textContent = formatTime(route.durationMin);
  els.statEngine.textContent = route.engine;
  els.statCurvature.textContent = `${analysis.curvatureScore}/100`;
  els.statDegKm.textContent = `${analysis.avgDegPerKm}°/km avg`;
  els.statHairpins.textContent = `${analysis.hairpinCount} sharp bends · ${Math.round(analysis.overlapRatio * 100)}% overlap`;

  const totalBar = Math.max(0.1, analysis.straightKm + analysis.curvyKm + analysis.supercurvyKm);
  els.barStraight.style.width = `${(analysis.straightKm / totalBar) * 100}%`;
  els.barCurvy.style.width = `${(analysis.curvyKm / totalBar) * 100}%`;
  els.barSuper.style.width = `${(analysis.supercurvyKm / totalBar) * 100}%`;
  els.lblStraight.textContent = `${analysis.straightKm} km`;
  els.lblCurvy.textContent = `${analysis.curvyKm} km`;
  els.lblSuper.textContent = `${analysis.supercurvyKm} km`;

  if (data.adjustedBearingNote) {
    els.infoBanner.textContent = data.adjustedBearingNote;
    els.infoBanner.classList.remove('hidden');
  } else if (route.containsFerry) {
    els.infoBanner.textContent = 'Heads up: This route includes a ferry crossing.';
    els.infoBanner.classList.remove('hidden');
  }

  const steps = route.maneuvers || [];
  els.turnsCount.textContent = `${steps.length} steps`;
  els.turnsList.innerHTML = steps
    .map(
      (s) =>
        `<li>${escapeHtml(s.instruction || 'Continue')}<span class="turn-dist">${s.distanceKm > 0 ? `${s.distanceKm} km` : ''}</span></li>`
    )
    .join('');

  els.inspectorJson.textContent = JSON.stringify(
    {
      routingParameters: data.equivalentSpec,
      telemetry: {
        mapStyle: `OpenFreeMap (${state.mapStyle})`,
        engine: route.engine,
        candidatesEvaluated: data.candidatesEvaluated,
        actualDistanceKm: route.distanceKm,
        durationMin: route.durationMin,
        curvatureScore: analysis.curvatureScore,
        avgDegPerKm: analysis.avgDegPerKm,
        hairpinCount: analysis.hairpinCount,
        overlapRatio: analysis.overlapRatio,
      },
    },
    null,
    2
  );

  els.statsContent.classList.remove('hidden');
  els.startRideFab.classList.remove('hidden');
  els.cancelFabLabel.textContent = 'Cancel';
}

// ---------------- LIVE START RIDE COCKPIT ----------------

function speakInstruction(text) {
  if (!state.voiceEnabled || !('speechSynthesis' in window) || !text) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 1.02;
    utter.lang = 'en-US';
    window.speechSynthesis.speak(utter);
  } catch {
    // ignore speech errors
  }
}

function getTurnArrowSvg(maneuverType = 8, size = 32) {
  // Valhalla/OSRM maneuver types:
  // 14 sharp left, 15 left, 16 slight left, 9 slight right, 10 right, 11 sharp right,
  // 12/13 uturn, 26/27 roundabout, 4/5/6 arrive
  if (maneuverType === 14) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M17 19V7l-10 9"/><polyline points="7 11 7 16 12 16"/></svg>`;
  }
  if ([15, 19, 21].includes(maneuverType)) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M16 19v-7a3 3 0 0 0-3-3H5"/><polyline points="9 5 5 9 9 13"/></svg>`;
  }
  if (maneuverType === 16) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15 19v-5l-7-8"/><polyline points="13 6 8 6 8 11"/></svg>`;
  }
  if (maneuverType === 11) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M7 19V7l10 9"/><polyline points="17 11 17 16 12 16"/></svg>`;
  }
  if ([10, 18, 20].includes(maneuverType)) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M8 19v-7a3 3 0 0 1 3-3h8"/><polyline points="15 5 19 9 15 13"/></svg>`;
  }
  if (maneuverType === 9) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 19v-5l7-8"/><polyline points="11 6 16 6 16 11"/></svg>`;
  }
  if ([12, 13].includes(maneuverType)) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14L4 9l5-5"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>`;
  }
  if ([26, 27].includes(maneuverType)) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><path d="M12 20v-3"/><path d="M15.5 8.5L20 4"/><polyline points="16 4 20 4 20 8"/></svg>`;
  }
  if ([4, 5, 6].includes(maneuverType)) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><polyline points="9 12 11 14 15 10"/></svg>`;
  }
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>`;
}

let toastTimer = null;
function showToast(msg, ms = 3200) {
  if (!els.konarToast) return;
  clearTimeout(toastTimer);
  els.konarToast.textContent = msg;
  els.konarToast.classList.remove('hidden');
  toastTimer = setTimeout(() => {
    els.konarToast.classList.add('hidden');
  }, ms);
}

function updateNextTurnMarker(coord) {
  if (!mapReady) return;
  const src = map.getSource('next-turn-point');
  if (!src) return;
  if (!coord || !state.riding) {
    src.setData({ type: 'FeatureCollection', features: [] });
    return;
  }
  src.setData({
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: coord } }],
  });
}

function renderRideTurnsGuide(activeIdx = 0) {
  const maneuvers = state.lastResult?.route?.maneuvers || [];
  state.activeStepIdx = activeIdx;
  if (!maneuvers.length) {
    els.rideTurnsList.innerHTML = '';
    return;
  }
  els.rideTurnsList.innerHTML = maneuvers
    .map((m, idx) => {
      const cls = idx === activeIdx ? 'active' : idx < activeIdx ? 'done' : '';
      const distLabel = m.distanceKm > 0 ? formatStepDist(m.distanceKm) : idx === maneuvers.length - 1 ? 'Finish' : '';
      return `<li class="ride-turn-item ${cls}" data-step-idx="${idx}">
        <span class="ride-turn-icon">${getTurnArrowSvg(m.type, 16)}</span>
        <span class="ride-turn-body">${escapeHtml(m.instruction || 'Continue')}</span>
        <span class="ride-turn-meta">${distLabel}</span>
      </li>`;
    })
    .join('');

  els.rideTurnsList.querySelectorAll('.ride-turn-item').forEach((el) => {
    el.addEventListener('click', () => {
      const idx = Number(el.dataset.stepIdx);
      const m = maneuvers[idx];
      if (m?.location) {
        state.followCamera = false;
        map.easeTo({ center: m.location, zoom: 16, pitch: 40, duration: 500 });
        els.rideTurnsDrawer.classList.add('hidden');
        els.navThenChevron.textContent = '▾';
      }
    });
  });

  if (!els.rideTurnsDrawer.classList.contains('hidden')) {
    const activeEl = els.rideTurnsList.querySelector('.ride-turn-item.active');
    if (activeEl) activeEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
}

function toggleRideTurnsDrawer(forceState = null) {
  const shouldOpen = forceState !== null ? forceState : els.rideTurnsDrawer.classList.contains('hidden');
  els.rideTurnsDrawer.classList.toggle('hidden', !shouldOpen);
  els.hudStepsBtn.classList.toggle('active', shouldOpen);
  els.navThenChevron.textContent = shouldOpen ? '▴' : '▾';
  if (shouldOpen) {
    renderRideTurnsGuide(state.activeStepIdx);
  }
}

// ---------------- Screen Rotation & Landscape Control ----------------

function unlockAutoRotate() {
  try {
    if (screen.orientation && typeof screen.orientation.unlock === 'function') {
      screen.orientation.unlock();
    }
  } catch {
    // ignore if browser restricts unlock
  }
}

async function toggleLandscapeOrientation() {
  const isCurrentlyLandscape = window.innerWidth > window.innerHeight;
  try {
    if (!state.landscapeLocked && !isCurrentlyLandscape) {
      // Request fullscreen first (required by Chrome Android to allow screen.orientation.lock)
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen().catch(() => {});
      }
      if (screen.orientation && typeof screen.orientation.lock === 'function') {
        await screen.orientation.lock('landscape');
        state.landscapeLocked = true;
        els.rotateBtnLabel.textContent = 'Portrait';
        els.hudRotateBtn.classList.add('active');
        showToast('Landscape mode enabled');
        setTimeout(() => map.resize(), 250);
        return;
      }
    } else if (state.landscapeLocked) {
      unlockAutoRotate();
      if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen().catch(() => {});
      }
      state.landscapeLocked = false;
      els.rotateBtnLabel.textContent = 'Rotate';
      els.hudRotateBtn.classList.remove('active');
      showToast('Auto-rotate restored');
      setTimeout(() => map.resize(), 250);
      return;
    }
  } catch {
    // Fallback below (e.g. iOS Safari or desktop browser)
  }

  unlockAutoRotate();
  showToast(
    isCurrentlyLandscape
      ? 'Turn phone upright to return to Portrait (ensure phone Auto-Rotate is ON).'
      : 'Turn phone sideways for Landscape (ensure phone Auto-Rotate is ON; reinstall PWA if icon was added earlier).',
    4200
  );
}

const OFF_ROUTE_METERS = 55;
const REROUTE_COOLDOWN_MS = 10000;

function showRerouteBadge(text, updated = false) {
  if (!text) {
    els.navRerouteBadge.classList.add('hidden');
    els.navRerouteBadge.classList.remove('updated');
    return;
  }
  els.navRerouteBadge.textContent = text;
  els.navRerouteBadge.classList.toggle('updated', updated);
  els.navRerouteBadge.classList.remove('hidden');
}

function getRemainingRoundtripAnchors(curLat, curLon) {
  const rt = state.lastResult?.route;
  if (!rt?.waypoints || rt.waypoints.length <= 2) return [];
  const coords = rt.coordinates || [];
  const intermediates = rt.waypoints.slice(1, -1);

  return intermediates.filter((wp) => {
    const distKm = haversineKm(curLat, curLon, wp.lat, wp.lon);
    if (distKm < 0.4) return false; // already reached
    const snap = snapToRoute(wp.lat, wp.lon, coords, 0, coords.length - 1);
    return snap.nearestIdx > state.lastRouteIdx + 6;
  });
}

async function triggerReroute(lat, lon, headingDeg, { manual = false } = {}) {
  if (!state.riding || !state.lastResult || state.rerouting) return;
  const now = Date.now();
  if (!manual && now - state.lastRerouteAt < REROUTE_COOLDOWN_MS) return;

  state.rerouting = true;
  state.offRouteHits = 0;
  state.lastRerouteAt = now;

  els.hudRerouteBtn.classList.add('busy');
  showRerouteBadge('Rerouting...', false);
  els.navInstruction.textContent = 'Off route — recalculating motorcycle route...';
  speakInstruction('Off route. Recalculating.');

  try {
    const wps = state.lastResult.route.waypoints || [];
    const finishPos =
      state.mode === 'AB' && state.end
        ? { lat: state.end.lat, lon: state.end.lon }
        : wps[wps.length - 1] || { lat: state.start.lat, lon: state.start.lon };

    const remainingWaypoints =
      state.mode === 'ROUNDTRIP' ? getRemainingRoundtripAnchors(lat, lon) : [];

    const newResult = await rerouteFromPosition({
      currentPos: { lat, lon },
      headingDeg,
      remainingWaypoints,
      finishPos,
      mode: state.mode,
      profile: state.profile,
      excludes: Array.from(state.excludes),
      previousMeta: {
        targetKm: state.lastResult.targetKm,
        durationLevel: state.lastResult.durationLevel,
        direction: state.lastResult.direction,
        baseAngle: state.lastResult.baseAngle,
        jitter: state.lastResult.jitter,
        bearingDeg: state.lastResult.bearingDeg,
      },
    });

    if (!state.riding) return;
    state.lastResult = newResult;
    state.lastRouteIdx = 0;
    state.simIdx = 0;
    state.simDeviateSteps = 0;
    state.lastSpokenStep = -1;
    state.rerouteCount += 1;

    // Update map polyline & curvature heatmap without resetting 3D ride camera
    drawRouteOnMap(newResult, false);
    const steps = newResult.route.maneuvers || [];
    els.turnsCount.textContent = `${steps.length} steps`;
    renderRideTurnsGuide(0);

    showRerouteBadge('Updated', true);
    setTimeout(() => {
      if (!state.rerouting) showRerouteBadge('', false);
    }, 2600);

    const firstStep = steps[0]?.instruction || 'Continue along updated route';
    speakInstruction(`Route updated. ${firstStep}`);
    updateRidePosition(lat, lon, headingDeg, Number(els.hudSpeed.textContent) || 0, 0, 10);
  } catch (err) {
    console.warn('[Konar Reroute] failed:', err);
    showRerouteBadge('Retry soon', false);
    setTimeout(() => {
      if (!state.rerouting) showRerouteBadge('', false);
    }, 2500);
  } finally {
    state.rerouting = false;
    els.hudRerouteBtn.classList.remove('busy');
  }
}

function updateRidePosition(lat, lon, headingDeg, speedKmh, nearestIdxHint = null, gpsAccMeters = 10) {
  if (!state.riding || !state.lastResult) return;
  const coords = state.lastResult.route.coordinates;
  const cumDist = state.lastResult.analysis.cumDistKm;
  const totalKm = cumDist[cumDist.length - 1] || state.lastResult.route.distanceKm || 1;
  const maneuvers = state.lastResult.route.maneuvers || [];

  // Snap to route using exact perpendicular point-to-segment distance
  let bestIdx = nearestIdxHint ?? state.lastRouteIdx;
  let crossTrackMeters = 0;

  if (nearestIdxHint === null) {
    const winBack = 12;
    const winFwd = Math.max(45, Math.floor(coords.length * 0.18));
    const minI = Math.max(0, state.lastRouteIdx - winBack);
    const maxI = Math.min(coords.length - 1, state.lastRouteIdx + winFwd);

    let snap = snapToRoute(lat, lon, coords, minI, maxI);

    // If rider looks off-route in local window, check full route (guarding closed-loop finish early on)
    if (snap.distMeters > OFF_ROUTE_METERS) {
      const searchMax =
        state.mode === 'ROUNDTRIP' && state.lastRouteIdx < coords.length * 0.25
          ? Math.floor(coords.length * 0.82)
          : coords.length - 1;
      const globalSnap = snapToRoute(lat, lon, coords, 0, searchMax);
      if (globalSnap.distMeters < snap.distMeters - 20) {
        snap = globalSnap;
      }
    }

    bestIdx = snap.nearestIdx;
    crossTrackMeters = snap.distMeters;
  }
  state.lastRouteIdx = bestIdx;

  const coveredKm = cumDist[bestIdx] || 0;
  const remainKm = Math.max(0, totalKm - coveredKm);
  const progressPct = Math.min(100, Math.max(0, (coveredKm / totalKm) * 100));

  // Derive heading from next polyline point if GPS heading missing
  let heading = headingDeg;
  if (typeof heading !== 'number' || Number.isNaN(heading)) {
    const nextPt = coords[Math.min(coords.length - 1, bestIdx + 2)];
    heading = bearingBetween(lat, lon, nextPt[1], nextPt[0]);
  }

  state.lastRiderPos = { lat, lon, heading };

  // Update live rider puck
  ensureLiveRiderMarker(lon, lat);
  liveRiderMarker.setRotation(heading);

  // Follow camera in 3D heading-up cockpit perspective
  if (state.followCamera) {
    map.easeTo({
      center: [lon, lat],
      bearing: heading,
      pitch: 56,
      zoom: 15.8,
      duration: 500,
      essential: true,
    });
  }

  // Off-route detection state machine (requires 2 consecutive readings >55m & good GPS accuracy)
  if (state.autoReroute && nearestIdxHint === null && !state.rerouting && remainKm > 0.12) {
    if (crossTrackMeters > OFF_ROUTE_METERS && gpsAccMeters <= 45) {
      state.offRouteHits += 1;
      if (state.offRouteHits === 1) {
        showRerouteBadge(`Off route (${Math.round(crossTrackMeters)} m)`, false);
      }
      if (state.offRouteHits >= 2) {
        triggerReroute(lat, lon, heading, { manual: false });
      }
    } else if (crossTrackMeters <= 40) {
      state.offRouteHits = 0;
      if (!state.rerouting && els.navRerouteBadge.textContent.startsWith('Off route')) {
        showRerouteBadge('', false);
      }
    }
  }

  // Find upcoming maneuver (with accurate shapeIndex on both Valhalla & OSRM)
  let nextStepIdx = maneuvers.findIndex((m, idx) => idx > 0 && (m.shapeIndex ?? 0) > bestIdx);
  if (nextStepIdx === -1) nextStepIdx = Math.max(0, maneuvers.length - 1);
  const step = maneuvers[nextStepIdx] || { instruction: 'Follow route', type: 8, shapeIndex: coords.length - 1 };
  const distToTurnKm = Math.max(0, (cumDist[step.shapeIndex] ?? totalKm) - coveredKm);

  els.navArrowBox.innerHTML = getTurnArrowSvg(step.type, 32);
  els.navStepDist.textContent = formatStepDist(distToTurnKm);
  if (!state.rerouting) {
    els.navInstruction.textContent = step.instruction || 'Continue on route';
  }

  // Highlight upcoming turn intersection on map
  const turnCoord = step.location || coords[step.shapeIndex] || null;
  updateNextTurnMarker(turnCoord);

  // Update "THEN" next-turn preview strip
  const afterStep = maneuvers[nextStepIdx + 1];
  if (afterStep) {
    els.navThenArrow.innerHTML = getTurnArrowSvg(afterStep.type, 16);
    const legGapKm = Math.max(0, (cumDist[afterStep.shapeIndex] ?? totalKm) - (cumDist[step.shapeIndex] ?? coveredKm));
    els.navThenText.textContent = `${afterStep.instruction}${legGapKm > 0.05 ? ` · ${formatStepDist(legGapKm)}` : ''}`;
    els.navThenStrip.classList.remove('hidden');
  } else {
    els.navThenStrip.classList.add('hidden');
  }

  // Refresh active step highlight in the Turn-by-Turn Guide drawer if step changed
  if (nextStepIdx !== state.activeStepIdx) {
    renderRideTurnsGuide(nextStepIdx);
  }

  // 3-Stage Voice Guidance (500m, 150m, and 40m "Now")
  if (!state.rerouting && step.instruction) {
    if (nextStepIdx !== state.lastSpokenStep) {
      state.lastSpokenStep = nextStepIdx;
      state.lastSpokenStage = 0;
    }
    const distMeters = distToTurnKm * 1000;
    if (distMeters <= 45 && state.lastSpokenStage < 3) {
      state.lastSpokenStage = 3;
      speakInstruction(`${step.instruction}`);
    } else if (distMeters <= 180 && distMeters > 45 && state.lastSpokenStage < 2) {
      state.lastSpokenStage = 2;
      speakInstruction(`In ${formatStepDist(distToTurnKm)}, ${step.instruction}`);
    } else if (distMeters <= 550 && distMeters > 180 && state.lastSpokenStage < 1) {
      state.lastSpokenStage = 1;
      speakInstruction(`In ${formatStepDist(distToTurnKm)}, ${step.instruction}`);
    }
  }

  // Update HUD telemetry
  els.hudSpeed.textContent = String(Math.max(0, Math.round(speedKmh || 0)));
  els.hudRemainKm.textContent = `${remainKm.toFixed(1)} km`;
  const estSpeed = speedKmh > 15 ? speedKmh : Math.max(40, (totalKm / Math.max(10, state.lastResult.route.durationMin)) * 60);
  els.hudRemainTime.textContent = formatTime((remainKm / estSpeed) * 60);
  els.rideProgressFill.style.width = `${progressPct.toFixed(1)}%`;
}

// ---------------- Dual-Layer Screen Always-On Manager ----------------

function updateWakeBadgeUI() {
  const on = Boolean(state.keepScreenOn && state.wakeActiveMode);
  els.navWakeBadge.classList.toggle('active', on);
  els.navWakeText.textContent = on ? 'Awake' : 'Sleep';
}

function startNoSleepVideoFallback() {
  if (state.wakeFallbackVideo) return true;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 16;
    canvas.height = 16;
    const ctx = canvas.getContext('2d');
    let tick = 0;
    const drawFrame = () => {
      if (!ctx) return;
      ctx.fillStyle = tick % 2 === 0 ? '#000001' : '#000002';
      ctx.fillRect(0, 0, 16, 16);
      tick++;
    };
    drawFrame();
    if (typeof canvas.captureStream !== 'function') return false;
    const stream = canvas.captureStream(1);
    const video = document.createElement('video');
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');
    video.muted = true;
    video.loop = true;
    video.autoplay = true;
    video.srcObject = stream;
    video.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0.001;pointer-events:none;bottom:0;left:0;';
    document.body.appendChild(video);

    const playPromise = video.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {});
    }

    state.wakeFallbackVideo = video;
    state.wakeFallbackTimer = setInterval(drawFrame, 1000);
    return true;
  } catch {
    return false;
  }
}

function stopNoSleepVideoFallback() {
  if (state.wakeFallbackTimer) {
    clearInterval(state.wakeFallbackTimer);
    state.wakeFallbackTimer = null;
  }
  if (state.wakeFallbackVideo) {
    try {
      const stream = state.wakeFallbackVideo.srcObject;
      if (stream && typeof stream.getTracks === 'function') {
        stream.getTracks().forEach((t) => t.stop());
      }
      state.wakeFallbackVideo.pause();
      state.wakeFallbackVideo.remove();
    } catch {
      // ignore cleanup error
    }
    state.wakeFallbackVideo = null;
  }
}

async function requestWakeLock() {
  if (!state.keepScreenOn || !state.riding) {
    releaseWakeLock();
    return;
  }

  // Primary: Native W3C Screen Wake Lock API (Chrome Android, Safari iOS 16.4+, Edge, Firefox)
  if ('wakeLock' in navigator) {
    try {
      if (!state.wakeLock || state.wakeLock.released) {
        const sentinel = await navigator.wakeLock.request('screen');
        state.wakeLock = sentinel;
        state.wakeActiveMode = 'wakelock';
        stopNoSleepVideoFallback();
        updateWakeBadgeUI();

        sentinel.addEventListener('release', () => {
          if (state.wakeLock === sentinel) state.wakeLock = null;
          if (state.riding && state.keepScreenOn && document.visibilityState === 'visible') {
            // Re-acquire automatically if OS temporarily dropped wake lock
            setTimeout(() => {
              if (state.riding && state.keepScreenOn && document.visibilityState === 'visible') {
                requestWakeLock();
              }
            }, 400);
          } else if (!state.wakeFallbackVideo) {
            state.wakeActiveMode = null;
            updateWakeBadgeUI();
          }
        });
        return;
      } else {
        state.wakeActiveMode = 'wakelock';
        updateWakeBadgeUI();
        return;
      }
    } catch {
      // Fall through to silent video fallback if Wake Lock was rejected/unavailable
    }
  }

  // Secondary fallback: silent 1fps canvas video stream (keeps screen awake on older iOS / WebViews)
  if (startNoSleepVideoFallback()) {
    state.wakeActiveMode = 'video';
  } else {
    state.wakeActiveMode = null;
  }
  updateWakeBadgeUI();
}

function releaseWakeLock() {
  if (state.wakeLock) {
    const s = state.wakeLock;
    state.wakeLock = null;
    s.release().catch(() => {});
  }
  stopNoSleepVideoFallback();
  state.wakeActiveMode = null;
  updateWakeBadgeUI();
}

// Automatically re-acquire Screen Wake Lock whenever rider returns to the Konar tab/PWA
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && state.riding && state.keepScreenOn) {
    requestWakeLock();
  }
});
window.addEventListener('focus', () => {
  if (state.riding && state.keepScreenOn) {
    requestWakeLock();
  }
});
window.addEventListener('pageshow', () => {
  if (state.riding && state.keepScreenOn) {
    requestWakeLock();
  }
});

function startRide() {
  if (!state.lastResult?.route?.coordinates?.length) return;
  state.riding = true;
  state.followCamera = true;
  state.simulating = false;
  state.rerouting = false;
  state.offRouteHits = 0;
  state.lastRerouteAt = 0;
  state.simDeviateSteps = 0;
  state.lastRouteIdx = 0;
  state.lastSpokenStep = -1;
  state.lastSpokenStage = 0;
  state.activeStepIdx = 0;
  state.rideStartMs = Date.now();

  document.body.classList.remove('panel-collapsed');
  document.body.classList.add('riding-mode');
  els.rideNavBanner.classList.remove('hidden');
  els.rideHud.classList.remove('hidden');
  els.rideTurnsDrawer.classList.add('hidden');
  els.hudStepsBtn.classList.remove('active');
  els.hudSimBtn.classList.remove('active');
  els.hudRerouteBtn.classList.remove('busy');
  showRerouteBadge('', false);
  els.navTrackingBadge.textContent = 'GPS';
  els.navTrackingBadge.classList.remove('sim');

  // Unlock orientation for auto-rotate + keep screen awake
  unlockAutoRotate();
  setTimeout(() => map.resize(), 60);
  updateConeLayer();
  requestWakeLock();
  renderRideTurnsGuide(1);

  const coords = state.lastResult.route.coordinates;
  const initBrng = bearingBetween(coords[0][1], coords[0][0], coords[Math.min(3, coords.length - 1)][1], coords[Math.min(3, coords.length - 1)][0]);
  updateRidePosition(coords[0][1], coords[0][0], initBrng, 0, 0, 10);

  const firstInstr = state.lastResult.route.maneuvers?.[0]?.instruction || 'Starting your Konar roundtrip ride.';
  speakInstruction(`Ride started. ${firstInstr}`);

  // Start elapsed clock
  els.hudElapsed.textContent = '00:00';
  clearInterval(state.elapsedTimer);
  state.elapsedTimer = setInterval(() => {
    els.hudElapsed.textContent = formatElapsed(Date.now() - state.rideStartMs);
  }, 1000);

  // Start live GPS tracking
  startGpsWatch();
}

function startGpsWatch() {
  stopSimulation();
  stopLocateWatch();
  state.bestLiveGpsAcc = Infinity;
  if (state.watchId !== null && 'geolocation' in navigator) {
    navigator.geolocation.clearWatch(state.watchId);
    state.watchId = null;
  }
  if (!('geolocation' in navigator)) return;
  state.watchId = navigator.geolocation.watchPosition(
    (pos) => {
      if (!state.riding || state.simulating) return;
      const { latitude, longitude, heading, speed, accuracy } = pos.coords;
      const acc = typeof accuracy === 'number' && accuracy > 0 ? accuracy : 999;
      // Ignore noisy coarse jumps once a high-accuracy GPS fix is active
      if (state.bestLiveGpsAcc <= 35 && acc > 100) return;
      if (acc < state.bestLiveGpsAcc) state.bestLiveGpsAcc = acc;
      updateGpsAccuracyCircle(latitude, longitude, acc);
      const speedKmh = typeof speed === 'number' && speed >= 0 ? speed * 3.6 : 0;
      updateRidePosition(latitude, longitude, heading, speedKmh, null, acc);
    },
    (err) => {
      console.warn('[Konar GPS]', err.message);
    },
    { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
  );
}

function toggleSimulation() {
  if (!state.riding || !state.lastResult) return;
  if (state.simulating) {
    stopSimulation();
    els.hudSimBtn.classList.remove('active');
    els.navTrackingBadge.textContent = 'GPS';
    els.navTrackingBadge.classList.remove('sim');
    startGpsWatch();
    return;
  }

  state.simulating = true;
  state.followCamera = true;
  state.simIdx = 0;
  state.simDeviateSteps = 0;
  els.hudSimBtn.classList.add('active');
  els.navTrackingBadge.textContent = 'SIM';
  els.navTrackingBadge.classList.add('sim');

  state.simTimer = setInterval(() => {
    if (!state.riding || !state.simulating || !state.lastResult) return;
    const coords = state.lastResult.route.coordinates || [];
    if (coords.length < 2) return;
    const stepJump = Math.max(1, Math.floor(coords.length / 180));

    if (state.simIdx >= coords.length - 1) {
      els.navInstruction.textContent = 'Roundtrip complete! Welcome back.';
      els.navStepDist.textContent = '0 m';
      els.hudSpeed.textContent = '0';
      speakInstruction('Roundtrip complete. Welcome back.');
      stopSimulation();
      return;
    }

    const curr = coords[state.simIdx];
    const nextIdx = Math.min(coords.length - 1, state.simIdx + stepJump);
    const next = coords[nextIdx];
    const brng = bearingBetween(curr[1], curr[0], next[1], next[0]);
    const simSpeed = 62 + Math.round(Math.sin(state.simIdx * 0.25) * 14);

    if (state.simDeviateSteps > 0) {
      // Simulate drifting ~200m sideways off the road so real off-route detection triggers rerouting!
      state.simDeviateSteps -= 1;
      const offPt = destinationPoint(curr[1], curr[0], 0.22, brng + 90);
      updateRidePosition(offPt.lat, offPt.lon, (brng + 45) % 360, simSpeed, null, 8);
      return;
    }

    updateRidePosition(curr[1], curr[0], brng, simSpeed, state.simIdx, 8);
    state.simIdx = nextIdx;
  }, 550);
}

function stopSimulation() {
  state.simulating = false;
  state.simDeviateSteps = 0;
  if (state.simTimer) {
    clearInterval(state.simTimer);
    state.simTimer = null;
  }
}

function endRide() {
  state.riding = false;
  state.rerouting = false;
  state.offRouteHits = 0;
  stopSimulation();
  if (state.watchId !== null && 'geolocation' in navigator) {
    navigator.geolocation.clearWatch(state.watchId);
    state.watchId = null;
  }
  clearInterval(state.elapsedTimer);
  releaseWakeLock();
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  removeLiveRiderMarker();
  updateNextTurnMarker(null);
  showRerouteBadge('', false);
  els.hudRerouteBtn.classList.remove('busy');
  els.rideTurnsDrawer.classList.add('hidden');
  els.hudStepsBtn.classList.remove('active');

  document.body.classList.remove('riding-mode');
  els.rideNavBanner.classList.add('hidden');
  els.rideHud.classList.add('hidden');

  map.easeTo({ pitch: 0, bearing: 0, duration: 450 });
  setTimeout(() => {
    map.resize();
    updateConeLayer();
    if (state.lastResult) drawRouteOnMap(state.lastResult, true);
  }, 120);
}

// ---------------- Geocoding UI ----------------

async function updateStartLabelReverse(lat, lon) {
  const name = await reverseGeocode(lat, lon);
  if (name) {
    state.start.label = name;
    els.startInput.value = name;
  }
}

function wireSearchInput(inputEl, resultsEl, onPick) {
  let timer = null;
  inputEl.addEventListener('input', () => {
    const q = inputEl.value.trim();
    clearTimeout(timer);
    if (q.length < 3) {
      resultsEl.classList.add('hidden');
      return;
    }
    timer = setTimeout(async () => {
      try {
        const items = await searchPlaces(q);
        if (!items.length) {
          resultsEl.classList.add('hidden');
          return;
        }
        resultsEl.innerHTML = items
          .map((it, idx) => `<div class="search-item" data-idx="${idx}">${escapeHtml(it.displayName)}</div>`)
          .join('');
        resultsEl.classList.remove('hidden');
        resultsEl.querySelectorAll('.search-item').forEach((el) => {
          el.addEventListener('click', () => {
            const picked = items[Number(el.dataset.idx)];
            onPick(picked);
            resultsEl.classList.add('hidden');
          });
        });
      } catch {
        resultsEl.classList.add('hidden');
      }
    }, 320);
  });

  document.addEventListener('click', (e) => {
    if (!resultsEl.contains(e.target) && e.target !== inputEl) {
      resultsEl.classList.add('hidden');
    }
  });
}

wireSearchInput(els.startInput, els.startResults, (loc) => {
  stopLocateWatch();
  updateGpsAccuracyCircle(0, 0, 0);
  setGpsStatus('', '');
  state.start = { lat: loc.lat, lon: loc.lon, label: loc.label };
  els.startInput.value = loc.label;
  startMarker.setLngLat([loc.lon, loc.lat]);
  map.flyTo({ center: [loc.lon, loc.lat], zoom: 11 });
  updateConeLayer();
  fetchRoute();
});

wireSearchInput(els.endInput, els.endResults, (loc) => {
  state.end = { lat: loc.lat, lon: loc.lon, label: loc.label };
  els.endInput.value = loc.label;
  setEndMarker(loc.lat, loc.lon);
  fetchRoute();
});

// ---------------- GPX Export ----------------

function exportGPX() {
  if (!state.lastResult?.route?.coordinates?.length) return;
  const coords = state.lastResult.route.coordinates;
  const name = `Konar_${state.profile}_${state.direction}_${state.lastResult.route.distanceKm}km`;
  const trkpts = coords
    .map(([lon, lat]) => `      <trkpt lat="${lat.toFixed(6)}" lon="${lon.toFixed(6)}"></trkpt>`)
    .join('\n');
  const gpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Konar PWA" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata>
    <name>${name}</name>
    <time>${new Date().toISOString()}</time>
  </metadata>
  <trk>
    <name>${name}</name>
    <trkseg>
${trkpts}
    </trkseg>
  </trk>
</gpx>`;

  const blob = new Blob([gpx], { type: 'application/gpx+xml' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name}.gpx`;
  a.click();
  URL.revokeObjectURL(url);
}

// ---------------- Event Listeners ----------------

function setMode(mode) {
  state.mode = mode;
  if (mode === 'ROUNDTRIP') {
    clearEndMarker();
    if (state.strictCardo && state.profile === 'direct') {
      state.profile = 'curvy';
    }
  }
  syncUI();
  fetchRoute();
}

els.tabDestination.addEventListener('click', () => setMode('AB'));
els.tabRoundtrip.addEventListener('click', () => setMode('ROUNDTRIP'));

function toggleRtEditor() {
  const closed = els.rtEditor.classList.toggle('hidden');
  els.durationTrigger.classList.toggle('open', !closed);
  els.directionTrigger.classList.toggle('open', !closed);
}

els.durationTrigger.addEventListener('click', toggleRtEditor);
els.directionTrigger.addEventListener('click', toggleRtEditor);
els.closeRtEditor.addEventListener('click', () => {
  els.rtEditor.classList.add('hidden');
  els.durationTrigger.classList.remove('open');
  els.directionTrigger.classList.remove('open');
});

els.durationSlider.addEventListener('input', (e) => {
  state.durationLevel = Number(e.target.value);
  syncUI();
  scheduleRouteFetch(260);
});

els.compassGrid.querySelectorAll('[data-dir]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const dir = btn.dataset.dir;
    state.direction = dir;
    if (dir === 'Random') state.randomAngle = Math.floor(Math.random() * 315);
    state.jitter = Math.floor(Math.random() * 20);
    syncUI();
    scheduleRouteFetch(160);
  });
});

[
  ['direct', els.pillDirect],
  ['curvy', els.pillCurvy],
  ['supercurvy', els.pillSupercurvy],
].forEach(([key, btn]) => {
  btn.addEventListener('click', () => {
    if (btn.disabled) return;
    state.profile = key;
    syncUI();
    fetchRoute();
  });
});

els.gpsBtn.addEventListener('click', () => {
  locateUserHighAccuracy({ auto: false });
});

els.shuffleBtn.addEventListener('click', () => {
  state.jitter = Math.floor(Math.random() * 20);
  if (state.direction === 'Random') state.randomAngle = Math.floor(Math.random() * 315);
  syncUI();
  fetchRoute();
});

els.exportGpxBtn.addEventListener('click', exportGPX);

els.cancelFab.addEventListener('click', () => {
  if (state.lastResult) clearMapRoute();
  else fetchRoute();
});

// Start Ride & Cockpit buttons
els.startRideBtn.addEventListener('click', startRide);
els.startRideFab.addEventListener('click', startRide);
els.endRideBtn.addEventListener('click', endRide);
els.hudSimBtn.addEventListener('click', toggleSimulation);
els.hudRerouteBtn.addEventListener('click', () => {
  if (!state.riding || !state.lastResult) return;
  if (state.simulating) {
    // In Sim mode: drift 220m off-route for 2 ticks so user watches live auto-rerouting!
    state.lastRerouteAt = 0;
    state.simDeviateSteps = 2;
  } else if (state.lastRiderPos) {
    triggerReroute(state.lastRiderPos.lat, state.lastRiderPos.lon, state.lastRiderPos.heading, { manual: true });
  }
});
els.hudRecenterBtn.addEventListener('click', () => {
  state.followCamera = true;
});
els.hudStepsBtn.addEventListener('click', () => toggleRideTurnsDrawer());
els.navBannerToggle.addEventListener('click', (e) => {
  if (e.target.closest('#navWakeBadge')) return;
  toggleRideTurnsDrawer();
});
els.navThenStrip.addEventListener('click', () => toggleRideTurnsDrawer());
els.closeRideTurnsBtn.addEventListener('click', () => toggleRideTurnsDrawer(false));

els.rotateScreenBtn.addEventListener('click', toggleLandscapeOrientation);
els.hudRotateBtn.addEventListener('click', toggleLandscapeOrientation);
unlockAutoRotate();
els.navVoiceBtn.addEventListener('click', () => {
  state.voiceEnabled = !state.voiceEnabled;
  els.navVoiceBtn.classList.toggle('active', state.voiceEnabled);
  if (!state.voiceEnabled && 'speechSynthesis' in window) window.speechSynthesis.cancel();
});
els.navWakeBadge.addEventListener('click', () => {
  state.keepScreenOn = !state.keepScreenOn;
  els.optKeepScreenOn.checked = state.keepScreenOn;
  if (state.keepScreenOn) requestWakeLock();
  else releaseWakeLock();
});

// Mobile Full-Map / Planner Collapse Toggle
els.mobilePanelToggle.addEventListener('click', () => {
  const collapsed = document.body.classList.toggle('panel-collapsed');
  els.mobilePanelToggleLabel.textContent = collapsed ? 'Show Planner' : 'Full Map';
  setTimeout(() => map.resize(), 80);
});

// Auto-rotate & responsive resize handling for MapLibre GL
const mapContainerEl = document.getElementById('map');
if ('ResizeObserver' in window && mapContainerEl) {
  new ResizeObserver(() => {
    if (mapReady) map.resize();
  }).observe(mapContainerEl);
}
window.addEventListener('orientationchange', () => {
  setTimeout(() => {
    if (mapReady) map.resize();
  }, 220);
});

// Settings Modal
els.settingsFab.addEventListener('click', () => els.settingsModal.classList.remove('hidden'));
els.closeSettingsBtn.addEventListener('click', () => els.settingsModal.classList.add('hidden'));
els.settingsModal.addEventListener('click', (e) => {
  if (e.target === els.settingsModal) els.settingsModal.classList.add('hidden');
});

// Free Map Style Switcher
els.mapStyleGrid.querySelectorAll('.style-chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    const styleKey = chip.dataset.style;
    if (!FREE_MAP_STYLES[styleKey] || styleKey === state.mapStyle) return;
    state.mapStyle = styleKey;
    els.mapStyleGrid.querySelectorAll('.style-chip').forEach((c) => c.classList.toggle('active', c === chip));
    map.setStyle(FREE_MAP_STYLES[styleKey]);
  });
});

function wireExcludeCheckbox(checkbox, key) {
  checkbox.addEventListener('change', () => {
    if (checkbox.checked) state.excludes.add(key);
    else state.excludes.delete(key);
    fetchRoute();
  });
}
wireExcludeCheckbox(els.optMotorway, 'motorway');
wireExcludeCheckbox(els.optToll, 'toll');
wireExcludeCheckbox(els.optFerry, 'ferry');

els.optAutoReroute.addEventListener('change', () => {
  state.autoReroute = els.optAutoReroute.checked;
  if (!state.autoReroute) {
    state.offRouteHits = 0;
    showRerouteBadge('', false);
  }
});

els.optKeepScreenOn.addEventListener('change', () => {
  state.keepScreenOn = els.optKeepScreenOn.checked;
  if (state.riding) {
    if (state.keepScreenOn) requestWakeLock();
    else releaseWakeLock();
  }
});

els.optHeatmap.addEventListener('change', () => {
  state.showHeatmap = els.optHeatmap.checked;
  updateRouteLayerStyle();
});

els.optCone.addEventListener('change', () => {
  state.showCone = els.optCone.checked;
  updateConeLayer();
});

els.optStrictCardo.addEventListener('change', () => {
  state.strictCardo = els.optStrictCardo.checked;
  if (state.strictCardo && state.mode === 'ROUNDTRIP' && state.profile === 'direct') {
    state.profile = 'curvy';
    fetchRoute();
  }
  syncUI();
});

els.openInspectorBtn.addEventListener('click', () => els.inspectorModal.classList.remove('hidden'));
els.closeInspectorBtn.addEventListener('click', () => els.inspectorModal.classList.add('hidden'));
els.inspectorModal.addEventListener('click', (e) => {
  if (e.target === els.inspectorModal) els.inspectorModal.classList.add('hidden');
});

// ---------------- Share Konar PWA & Deep-Link Route ----------------

const CANONICAL_PWA_URL = 'https://wyu-dev.github.io/konar/';
let activeShareKind = 'app';

function getShareBaseUrl() {
  const host = window.location.hostname;
  if (host === 'localhost' || host === '127.0.0.1') return CANONICAL_PWA_URL;
  return `${window.location.origin}${window.location.pathname}`;
}

function buildRouteShareUrl() {
  const url = new URL(getShareBaseUrl());
  url.searchParams.set('mode', state.mode);
  url.searchParams.set('lat', state.start.lat.toFixed(5));
  url.searchParams.set('lon', state.start.lon.toFixed(5));
  url.searchParams.set('profile', state.profile);
  if (state.mode === 'ROUNDTRIP') {
    url.searchParams.set('level', String(state.durationLevel));
    url.searchParams.set('dir', state.direction);
    url.searchParams.set('jitter', String(state.jitter));
    if (state.direction === 'Random') {
      url.searchParams.set('rand', String(state.randomAngle));
    }
  } else if (state.end) {
    url.searchParams.set('elat', state.end.lat.toFixed(5));
    url.searchParams.set('elon', state.end.lon.toFixed(5));
  }
  if (state.excludes.size > 0) {
    url.searchParams.set('ex', Array.from(state.excludes).join(','));
  }
  return url.toString();
}

function hydrateFromUrlParams() {
  const sp = new URLSearchParams(window.location.search);
  const lat = Number(sp.get('lat'));
  const lon = Number(sp.get('lon'));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !sp.has('lat')) return false;

  state.start = { lat, lon, label: `${lat.toFixed(4)}, ${lon.toFixed(4)}` };
  els.startInput.value = state.start.label;

  const mode = sp.get('mode');
  if (mode === 'AB' || mode === 'ROUNDTRIP') state.mode = mode;

  const prof = sp.get('profile');
  if (['direct', 'curvy', 'supercurvy'].includes(prof)) state.profile = prof;

  const level = Number(sp.get('level'));
  if (Number.isFinite(level) && level >= 1 && level <= 8) state.durationLevel = Math.round(level);

  const dir = sp.get('dir');
  if (dir && (DIRECTION_ANGLES[dir] !== undefined || dir === 'Random')) state.direction = dir;

  const jitter = Number(sp.get('jitter'));
  if (Number.isFinite(jitter)) state.jitter = Math.max(0, Math.min(19, Math.round(jitter)));

  const rand = Number(sp.get('rand'));
  if (Number.isFinite(rand)) state.randomAngle = Math.max(0, Math.min(314, Math.round(rand)));

  if (state.mode === 'AB' && sp.has('elat') && sp.has('elon')) {
    const elat = Number(sp.get('elat'));
    const elon = Number(sp.get('elon'));
    if (Number.isFinite(elat) && Number.isFinite(elon)) {
      state.end = { lat: elat, lon: elon, label: `${elat.toFixed(4)}, ${elon.toFixed(4)}` };
      els.endInput.value = state.end.label;
    }
  }

  if (sp.has('ex')) {
    const exList = sp.get('ex').split(',').filter((x) => ['motorway', 'toll', 'ferry'].includes(x));
    state.excludes = new Set(exList);
    els.optMotorway.checked = state.excludes.has('motorway');
    els.optToll.checked = state.excludes.has('toll');
    els.optFerry.checked = state.excludes.has('ferry');
  }
  return true;
}

function getSharePayload(kind) {
  if (kind === 'route') {
    const km = state.lastResult?.route?.distanceKm ? `${state.lastResult.route.distanceKm} km ` : '';
    const title = `Konar — ${km}${state.profile} motorcycle ride`;
    const text = `Jom ride! Cuba laluan ${km}${state.profile} (${state.direction}) di Konar PWA:`;
    return { title, text, url: buildRouteShareUrl() };
  }
  return {
    title: 'Konar — Motorcycle Curvy Roundtrip PWA',
    text: 'Cuba Konar — aplikasi PWA percuma untuk rancang laluan motosikal Curvy & Supercurvy Roundtrip dengan panduan Turn-by-Turn:',
    url: getShareBaseUrl(),
  };
}

function refreshShareModalUI() {
  const payload = getSharePayload(activeShareKind);
  els.shareTabApp.classList.toggle('active', activeShareKind === 'app');
  els.shareTabRoute.classList.toggle('active', activeShareKind === 'route');
  els.shareDesc.textContent =
    activeShareKind === 'route'
      ? 'Kongsi pautan laluan ini — rakan yang buka link akan terus nampak laluan curvy yang sama!'
      : 'Kongsi pautan PWA Konar supaya rakan boleh terus buka atau pasang di telefon mereka.';
  els.shareUrlInput.value = payload.url;
  els.copyShareUrlBtn.textContent = 'Copy';

  const fullMsg = `${payload.text} ${payload.url}`;
  els.shareWhatsappLink.href = `https://wa.me/?text=${encodeURIComponent(fullMsg)}`;
  els.shareTelegramLink.href = `https://t.me/share/url?url=${encodeURIComponent(payload.url)}&text=${encodeURIComponent(payload.text)}`;

  if (typeof navigator.share === 'function') {
    els.shareNativeBtn.classList.remove('hidden');
  } else {
    els.shareNativeBtn.classList.add('hidden');
  }
}

function openShareModal(kind = 'app') {
  activeShareKind = kind;
  refreshShareModalUI();
  els.shareModal.classList.remove('hidden');
}

els.shareAppBtn.addEventListener('click', () => openShareModal('app'));
els.shareRouteBtn.addEventListener('click', () => openShareModal('route'));
els.closeShareBtn.addEventListener('click', () => els.shareModal.classList.add('hidden'));
els.shareModal.addEventListener('click', (e) => {
  if (e.target === els.shareModal) els.shareModal.classList.add('hidden');
});
els.shareTabApp.addEventListener('click', () => {
  activeShareKind = 'app';
  refreshShareModalUI();
});
els.shareTabRoute.addEventListener('click', () => {
  activeShareKind = 'route';
  refreshShareModalUI();
});

els.copyShareUrlBtn.addEventListener('click', async () => {
  const url = els.shareUrlInput.value;
  try {
    await navigator.clipboard.writeText(url);
    els.copyShareUrlBtn.textContent = 'Copied!';
    showToast('Link copied to clipboard');
  } catch {
    els.shareUrlInput.select();
    document.execCommand('copy');
    els.copyShareUrlBtn.textContent = 'Copied!';
    showToast('Link copied');
  }
  setTimeout(() => {
    els.copyShareUrlBtn.textContent = 'Copy';
  }, 1800);
});

els.shareNativeBtn.addEventListener('click', async () => {
  const payload = getSharePayload(activeShareKind);
  try {
    await navigator.share(payload);
    els.shareModal.classList.add('hidden');
  } catch {
    // User cancelled native share sheet
  }
});

syncUI();
