// Konar Routing & Curvature Engine (100% Client-Side, Free OpenStreetMap APIs)
// Uses Valhalla OpenStreetMap Motorcycle costing + OSRM fallback + Photon/Nominatim geocoding.

const EARTH_RADIUS_KM = 6371.0088;
const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

export const DIRECTION_ANGLES = {
  North: 0,
  NorthEast: 45,
  East: 90,
  SouthEast: 135,
  South: 180,
  SouthWest: 225,
  West: 270,
  NorthWest: 315,
};

export const DIRECTION_LABELS = {
  North: 'North',
  NorthEast: 'North-East',
  East: 'East',
  SouthEast: 'South-East',
  South: 'South',
  SouthWest: 'South-West',
  West: 'West',
  NorthWest: 'North-West',
  Random: 'Random',
};

const WEIGHTING_MAP = {
  direct: 'fastest',
  curvy: 'curvature',
  supercurvy: 'super_curvature',
};

// ---------------- Geodesic Math ----------------

export function destinationPoint(lat, lon, distanceKm, bearingDeg) {
  const brng = (((bearingDeg % 360) + 360) % 360) * DEG2RAD;
  const angDist = distanceKm / EARTH_RADIUS_KM;
  const lat1 = lat * DEG2RAD;
  const lon1 = lon * DEG2RAD;

  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(angDist) +
    Math.cos(lat1) * Math.sin(angDist) * Math.cos(brng)
  );
  const lon2 = lon1 + Math.atan2(
    Math.sin(brng) * Math.sin(angDist) * Math.cos(lat1),
    Math.cos(angDist) - Math.sin(lat1) * Math.sin(lat2)
  );
  return { lat: lat2 * RAD2DEG, lon: ((lon2 * RAD2DEG + 540) % 360) - 180 };
}

export function haversineKm(lat1, lon1, lat2, lon2) {
  const dLat = (lat2 - lat1) * DEG2RAD;
  const dLon = (lon2 - lon1) * DEG2RAD;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * DEG2RAD) * Math.cos(lat2 * DEG2RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function bearingBetween(lat1, lon1, lat2, lon2) {
  const y = Math.sin((lon2 - lon1) * DEG2RAD) * Math.cos(lat2 * DEG2RAD);
  const x =
    Math.cos(lat1 * DEG2RAD) * Math.sin(lat2 * DEG2RAD) -
    Math.sin(lat1 * DEG2RAD) * Math.cos(lat2 * DEG2RAD) * Math.cos((lon2 - lon1) * DEG2RAD);
  return (Math.atan2(y, x) * RAD2DEG + 360) % 360;
}

export function angleDiff(a, b) {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

// Fast accurate point-to-segment distance in meters using local equirectangular projection
export function pointToSegmentDistMeters(lat, lon, latA, lonA, latB, lonB) {
  const cosLat = Math.cos(lat * DEG2RAD);
  const M_PER_DEG_LAT = 111132.954;
  const M_PER_DEG_LON = 111319.49 * cosLat;

  const px = (lon - lonA) * M_PER_DEG_LON;
  const py = (lat - latA) * M_PER_DEG_LAT;
  const bx = (lonB - lonA) * M_PER_DEG_LON;
  const by = (latB - latA) * M_PER_DEG_LAT;

  const lenSq = bx * bx + by * by;
  let t = 0;
  if (lenSq > 1e-6) {
    t = Math.max(0, Math.min(1, (px * bx + py * by) / lenSq));
  }
  const dx = px - t * bx;
  const dy = py - t * by;
  return Math.hypot(dx, dy);
}

// Snap rider position onto route polyline [minI..maxI] with exact cross-track distance
export function snapToRoute(lat, lon, coords, minI = 0, maxI = coords.length - 1) {
  if (!coords || coords.length < 2) return { nearestIdx: 0, distMeters: 0 };
  const lo = Math.max(0, minI);
  const hi = Math.min(coords.length - 2, maxI);
  let bestDist = Infinity;
  let bestIdx = lo;
  for (let i = lo; i <= hi; i++) {
    const d = pointToSegmentDistMeters(
      lat, lon,
      coords[i][1], coords[i][0],
      coords[i + 1][1], coords[i + 1][0]
    );
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return { nearestIdx: bestIdx, distMeters: bestDist };
}

export function computeTargetKm(level) {
  return Math.floor((350.0 * level) / 8.0);
}

function decodePolyline(encoded, precision = 6) {
  const factor = 10 ** precision;
  let index = 0;
  let lat = 0;
  let lng = 0;
  const coords = [];
  while (index < encoded.length) {
    let result = 0;
    let shift = 0;
    let b;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    result = 0;
    shift = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;

    coords.push([lng / factor, lat / factor]); // GeoJSON [lon, lat]
  }
  return coords;
}

// ---------------- Curvature & Overlap Analyzer ----------------

export function analyzeCurvature(coords) {
  if (!coords || coords.length < 3) {
    return {
      curvatureScore: 0,
      avgDegPerKm: 0,
      totalTurnDegrees: 0,
      hairpinCount: 0,
      straightKm: 0,
      curvyKm: 0,
      supercurvyKm: 0,
      overlapRatio: 0,
      cumDistKm: [0],
      segmentsGeoJSON: { type: 'FeatureCollection', features: [] },
    };
  }

  const cumDist = [0];
  for (let i = 1; i < coords.length; i++) {
    cumDist.push(
      cumDist[i - 1] + haversineKm(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0])
    );
  }
  const totalKm = cumDist[cumDist.length - 1] || 0.001;

  // Out-and-back overlap estimator (~120m grid)
  const cellCounts = new Map();
  let uniqueCells = 0;
  let revisitedCells = 0;
  let lastCell = '';
  for (let i = 0; i < coords.length; i++) {
    const key = `${Math.round(coords[i][0] * 900)},${Math.round(coords[i][1] * 900)}`;
    if (key === lastCell) continue;
    lastCell = key;
    const prev = cellCounts.get(key) || 0;
    if (prev === 0) uniqueCells++;
    else if (prev === 1) revisitedCells++;
    cellCounts.set(key, prev + 1);
  }
  const overlapRatio = uniqueCells > 0 ? revisitedCells / uniqueCells : 0;

  const CHUNK_KM = 0.35;
  const features = [];
  let totalTurnDegrees = 0;
  let hairpinCount = 0;
  let straightKm = 0;
  let curvyKm = 0;
  let supercurvyKm = 0;

  let chunkStart = 0;
  while (chunkStart < coords.length - 1) {
    let chunkEnd = chunkStart + 1;
    while (chunkEnd < coords.length - 1 && cumDist[chunkEnd] - cumDist[chunkStart] < CHUNK_KM) {
      chunkEnd++;
    }
    const segDist = cumDist[chunkEnd] - cumDist[chunkStart];
    let chunkTurn = 0;
    let prevBrng = null;
    for (let j = chunkStart; j < chunkEnd; j++) {
      const stepKm = cumDist[j + 1] - cumDist[j];
      if (stepKm < 0.004) continue;
      const brng = bearingBetween(coords[j][1], coords[j][0], coords[j + 1][1], coords[j + 1][0]);
      if (prevBrng !== null) {
        const diff = angleDiff(prevBrng, brng);
        if (diff > 3) {
          chunkTurn += diff;
          if (diff >= 55) hairpinCount++;
        }
      }
      prevBrng = brng;
    }

    totalTurnDegrees += chunkTurn;
    const degPerKm = segDist > 0.02 ? chunkTurn / segDist : 0;
    let level = 'straight';
    if (degPerKm >= 115) {
      level = 'supercurvy';
      supercurvyKm += segDist;
    } else if (degPerKm >= 42) {
      level = 'curvy';
      curvyKm += segDist;
    } else {
      straightKm += segDist;
    }

    features.push({
      type: 'Feature',
      properties: { level, degPerKm: Math.round(degPerKm) },
      geometry: {
        type: 'LineString',
        coordinates: coords.slice(chunkStart, chunkEnd + 1),
      },
    });
    chunkStart = chunkEnd;
  }

  const avgDegPerKm = totalTurnDegrees / totalKm;
  const curvyShare = (curvyKm + supercurvyKm * 1.6) / totalKm;
  const rawScore = Math.min(100, Math.round(avgDegPerKm * 0.42 + curvyShare * 48));

  return {
    curvatureScore: Math.max(5, Math.min(100, rawScore)),
    avgDegPerKm: Math.round(avgDegPerKm * 10) / 10,
    totalTurnDegrees: Math.round(totalTurnDegrees),
    hairpinCount,
    straightKm: Math.round(straightKm * 10) / 10,
    curvyKm: Math.round(curvyKm * 10) / 10,
    supercurvyKm: Math.round(supercurvyKm * 10) / 10,
    overlapRatio: Math.round(overlapRatio * 100) / 100,
    cumDistKm: cumDist,
    segmentsGeoJSON: { type: 'FeatureCollection', features },
  };
}

// ---------------- Free Routing Providers (Valhalla + OSRM) ----------------

async function callValhalla(waypoints, profile, excludes, headingDeg) {
  const avoidMotorway = excludes.includes('motorway');
  const avoidToll = excludes.includes('toll');
  const avoidFerry = excludes.includes('ferry');

  let useHighways = 0.85;
  let useTrails = 0.0;
  let maneuverPenalty = 5;
  if (profile === 'curvy') {
    useHighways = avoidMotorway ? 0.0 : 0.15;
    useTrails = 0.1;
    maneuverPenalty = 2;
  } else if (profile === 'supercurvy') {
    useHighways = 0.0;
    useTrails = 0.35;
    maneuverPenalty = 0;
  } else if (avoidMotorway) {
    useHighways = 0.05;
  }

  const locations = waypoints.map((wp, idx) => {
    const loc = {
      lat: Number(wp.lat.toFixed(6)),
      lon: Number(wp.lon.toFixed(6)),
      type: idx === 0 || idx === waypoints.length - 1 ? 'break' : 'through',
    };
    if (idx === 0 && typeof headingDeg === 'number') {
      loc.heading = Math.round(((headingDeg % 360) + 360) % 360);
      loc.heading_tolerance = 65;
    }
    return loc;
  });

  const payload = {
    locations,
    costing: 'motorcycle',
    costing_options: {
      motorcycle: {
        use_highways: useHighways,
        use_tolls: avoidToll ? 0.0 : profile === 'direct' ? 0.85 : 0.2,
        use_ferry: avoidFerry ? 0.0 : 0.5,
        use_trails: useTrails,
        maneuver_penalty: maneuverPenalty,
        use_living_streets: 0.05,
        use_tracks: 0.0,
      },
    },
    directions_options: {
      units: 'kilometers',
      language: 'en-US',
    },
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 14000);
  try {
    const res = await fetch('https://valhalla1.openstreetmap.de/route', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Valhalla HTTP ${res.status}`);
    }
    const data = await res.json();
    if (!data?.trip?.legs?.length) throw new Error('Valhalla returned no legs');

    let allCoords = [];
    const maneuvers = [];
    let containsFerry = false;

    for (const leg of data.trip.legs) {
      const baseIdx = allCoords.length > 0 ? allCoords.length - 1 : 0;
      const decoded = decodePolyline(leg.shape, 6);
      if (allCoords.length > 0 && decoded.length > 0) {
        allCoords = allCoords.concat(decoded.slice(1));
      } else {
        allCoords = allCoords.concat(decoded);
      }
      for (const m of leg.maneuvers || []) {
        if (m.type === 28 || m.type === 29 || /ferry/i.test(m.instruction || '')) {
          containsFerry = true;
        }
        const shapeIdx = Math.min(allCoords.length - 1, baseIdx + (m.begin_shape_index || 0));
        maneuvers.push({
          instruction: m.instruction,
          distanceKm: Math.round((m.length || 0) * 100) / 100,
          timeSec: Math.round(m.time || 0),
          streetNames: m.street_names || [],
          type: m.type,
          shapeIndex: shapeIdx,
          location: allCoords[shapeIdx] || null,
        });
      }
    }

    return {
      engine: 'Valhalla (Motorcycle)',
      distanceKm: Math.round(data.trip.summary.length * 10) / 10,
      durationMin: Math.round(data.trip.summary.time / 60),
      containsFerry,
      coordinates: allCoords,
      maneuvers,
      waypoints,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function callOSRM(waypoints, excludes) {
  const coordStr = waypoints.map((w) => `${w.lon.toFixed(6)},${w.lat.toFixed(6)}`).join(';');
  // Public OSRM demo server only supports single exclude values like motorway or toll (not ferry)
  const supported = [];
  if (excludes.includes('motorway')) supported.push('motorway');
  else if (excludes.includes('toll')) supported.push('toll');
  const excludeParam = supported.length ? `&exclude=${supported[0]}` : '';
  const baseUrl = `https://router.project-osrm.org/route/v1/driving/${coordStr}?overview=full&geometries=geojson&steps=true`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 11000);
  try {
    let res = await fetch(`${baseUrl}${excludeParam}`, { signal: controller.signal });
    if (res.status === 400 && excludeParam) {
      res = await fetch(baseUrl, { signal: controller.signal });
    }
    if (!res.ok) throw new Error(`OSRM HTTP ${res.status}`);
    const data = await res.json();
    if (!data?.routes?.length) throw new Error('OSRM returned no routes');
    const rt = data.routes[0];
    const coords = rt.geometry.coordinates || [];
    const maneuvers = [];
    let containsFerry = false;
    let searchCursor = 0;

    const totalLegs = (rt.legs || []).length;
    for (let legIdx = 0; legIdx < totalLegs; legIdx++) {
      const leg = rt.legs[legIdx];
      const legSteps = leg.steps || [];
      for (let sIdx = 0; sIdx < legSteps.length; sIdx++) {
        const step = legSteps[sIdx];
        if (step.mode === 'ferry') containsFerry = true;
        const mType = step.maneuver?.type || 'continue';
        const mod = step.maneuver?.modifier || '';
        const isIntermediateStop =
          (mType === 'arrive' && legIdx < totalLegs - 1) ||
          (mType === 'depart' && legIdx > 0);
        if (isIntermediateStop) continue;

        // Snap step maneuver location forward along polyline for accurate shapeIndex
        const loc = step.maneuver?.location;
        let shapeIdx = searchCursor;
        if (loc && coords.length > 1) {
          const searchEnd = Math.min(coords.length - 1, searchCursor + Math.max(80, Math.floor(coords.length * 0.35)));
          let bestD = Infinity;
          for (let ci = searchCursor; ci <= searchEnd; ci++) {
            const d = haversineKm(loc[1], loc[0], coords[ci][1], coords[ci][0]);
            if (d < bestD) {
              bestD = d;
              shapeIdx = ci;
            }
          }
          if (bestD > 0.25) {
            // Broader forward search if step was very long
            for (let ci = searchCursor; ci < coords.length; ci++) {
              const d = haversineKm(loc[1], loc[0], coords[ci][1], coords[ci][0]);
              if (d < bestD) {
                bestD = d;
                shapeIdx = ci;
              }
            }
          }
          searchCursor = shapeIdx;
        }

        const instruction = formatOsrmInstruction(step);
        maneuvers.push({
          instruction,
          distanceKm: Math.round((step.distance / 1000) * 100) / 100,
          timeSec: Math.round(step.duration || 0),
          streetNames: step.name ? [step.name] : [],
          type: mapOsrmType(mType, mod),
          roundaboutExit: step.maneuver?.exit || null,
          shapeIndex: shapeIdx,
          location: loc || coords[shapeIdx] || null,
        });
      }
    }
    return {
      engine: 'OSRM (Free Fallback)',
      distanceKm: Math.round((rt.distance / 1000) * 10) / 10,
      durationMin: Math.round(rt.duration / 60),
      containsFerry,
      coordinates: coords,
      maneuvers,
      waypoints,
    };
  } finally {
    clearTimeout(timer);
  }
}

function formatOsrmInstruction(step) {
  const m = step.maneuver || {};
  const type = m.type || 'continue';
  const mod = (m.modifier || '').replace(/_/g, ' ');
  const road = step.name ? ` onto ${step.name}` : '';
  const onRoad = step.name ? ` on ${step.name}` : '';

  if (type === 'depart') return `Head ${mod || 'forward'}${onRoad}`;
  if (type === 'arrive') return 'Arrive at destination';
  if (type === 'roundabout' || type === 'rotary') {
    const exitTxt = m.exit ? `, take exit ${m.exit}` : '';
    return `Enter roundabout${exitTxt}${road}`;
  }
  if (type === 'exit roundabout' || type === 'exit rotary') return `Exit roundabout${road}`;
  if (type === 'fork') return `Keep ${mod || 'straight'} at fork${road}`;
  if (type === 'merge') return `Merge ${mod || ''}${road}`.replace(/\s+/g, ' ');
  if (type === 'on ramp' || type === 'off ramp') return `Take ramp ${mod || ''}${road}`.replace(/\s+/g, ' ');
  if (type === 'new name' || type === 'continue') return `Continue ${mod || 'straight'}${road}`.replace(/\s+/g, ' ');
  if (mod.includes('uturn')) return `Make a U-turn${road}`;
  if (type === 'turn' || type === 'end of road') return `Turn ${mod || 'ahead'}${road}`;
  return `${type.charAt(0).toUpperCase() + type.slice(1).replace(/_/g, ' ')} ${mod}${road}`.replace(/\s+/g, ' ').trim();
}

function mapOsrmType(type, modifier = '') {
  if (type === 'arrive') return 4;
  if (type === 'roundabout' || type === 'rotary') return 26;
  if (modifier.includes('uturn')) return 12;
  if (modifier.includes('sharp left')) return 14;
  if (modifier.includes('slight left')) return 16;
  if (modifier.includes('left')) return 15;
  if (modifier.includes('sharp right')) return 11;
  if (modifier.includes('slight right')) return 9;
  if (modifier.includes('right')) return 10;
  return 8;
}

async function routeWithFallback(waypoints, profile, excludes, headingDeg) {
  try {
    return await callValhalla(waypoints, profile, excludes, headingDeg);
  } catch (err) {
    console.warn('[Konar] Valhalla unavailable, falling back to OSRM:', err.message);
    return await callOSRM(waypoints, excludes);
  }
}

// ---------------- Roundtrip Generator ----------------

function buildLoopWaypoints(start, targetKm, bearingDeg, profile, variantIdx = 0) {
  const detour = profile === 'supercurvy' ? 1.68 : profile === 'curvy' ? 1.46 : 1.26;
  const effectivePerimeter = targetKm / detour;

  const spin = variantIdx % 2 === 0 ? 1 : -1;
  const bearingShift = variantIdx === 0 ? 0 : variantIdx === 1 ? 14 : variantIdx === 2 ? -18 : variantIdx * 24;
  const mainB = bearingDeg + bearingShift;

  if (profile === 'direct') {
    const R = Math.max(4, effectivePerimeter / 2.75);
    const w1 = destinationPoint(start.lat, start.lon, R * 0.62, mainB - 28 * spin);
    const w2 = destinationPoint(start.lat, start.lon, R * 1.0, mainB);
    const w3 = destinationPoint(start.lat, start.lon, R * 0.62, mainB + 28 * spin);
    return [start, w1, w2, w3, start];
  }

  if (profile === 'curvy') {
    const R = Math.max(4.5, effectivePerimeter / 3.15);
    const spread = variantIdx === 0 ? 36 : 44;
    const w1 = destinationPoint(start.lat, start.lon, R * 0.52, mainB - spread * spin);
    const w2 = destinationPoint(start.lat, start.lon, R * 0.96, mainB - 12 * spin);
    const w3 = destinationPoint(start.lat, start.lon, R * 0.92, mainB + 18 * spin);
    const w4 = destinationPoint(start.lat, start.lon, R * 0.50, mainB + spread * spin);
    return [start, w1, w2, w3, w4, start];
  }

  // Supercurvy: 5-waypoint scalloped loop favoring winding secondary roads
  const R = Math.max(4.5, effectivePerimeter / 3.45);
  const spread = variantIdx === 0 ? 46 : variantIdx === 1 ? 54 : 38;
  const w1 = destinationPoint(start.lat, start.lon, R * 0.48, mainB - spread * spin);
  const w2 = destinationPoint(start.lat, start.lon, R * 0.88, mainB - 24 * spin);
  const w3 = destinationPoint(start.lat, start.lon, R * 1.04, mainB + 4 * spin);
  const w4 = destinationPoint(start.lat, start.lon, R * 0.82, mainB + 30 * spin);
  const w5 = destinationPoint(start.lat, start.lon, R * 0.44, mainB + (spread - 6) * spin);
  return [start, w1, w2, w3, w4, w5, start];
}

function scoreCandidate(route, analysis, targetKm, profile, avoidFerry) {
  const distErrRatio = Math.abs(route.distanceKm - targetKm) / Math.max(10, targetKm);
  let score = 0;

  if (profile === 'supercurvy') {
    score += analysis.curvatureScore * 1.85 + analysis.hairpinCount * 2.2 - analysis.overlapRatio * 85 - distErrRatio * 45;
  } else if (profile === 'curvy') {
    score += analysis.curvatureScore * 1.35 - analysis.overlapRatio * 75 - distErrRatio * 55;
  } else {
    score += 60 - distErrRatio * 70 - analysis.overlapRatio * 60;
  }

  if (avoidFerry && route.containsFerry) score -= 120;
  return score;
}

export async function generateRoundtrip(params) {
  const start = { lat: Number(params.start.lat), lon: Number(params.start.lon) };
  const durationLevel = Math.max(1, Math.min(8, Math.round(Number(params.durationLevel) || 4)));
  const direction = params.direction || 'North';
  const profile = ['direct', 'curvy', 'supercurvy'].includes(params.profile) ? params.profile : 'curvy';
  const excludes = Array.isArray(params.excludes) ? params.excludes : ['ferry'];
  const avoidFerry = excludes.includes('ferry');

  const targetKm = computeTargetKm(durationLevel);
  const baseAngle =
    direction === 'Random'
      ? (typeof params.randomAngle === 'number' ? params.randomAngle : Math.floor(Math.random() * 315))
      : (DIRECTION_ANGLES[direction] ?? 0);
  const jitter = typeof params.jitter === 'number' ? params.jitter : Math.floor(Math.random() * 20);
  const bearingDeg = (baseAngle + jitter) % 360;

  const variantCount = profile === 'supercurvy' ? 3 : profile === 'curvy' ? 2 : 1;

  const tryVariants = async (kmBudget, extraBearingOffset = 0) => {
    const tasks = [];
    for (let v = 0; v < variantCount; v++) {
      const wps = buildLoopWaypoints(start, kmBudget, bearingDeg + extraBearingOffset, profile, v);
      tasks.push(
        routeWithFallback(wps, profile, excludes, bearingDeg + extraBearingOffset)
          .then((rt) => {
            const analysis = analyzeCurvature(rt.coordinates);
            const score = scoreCandidate(rt, analysis, targetKm, profile, avoidFerry);
            return { route: rt, analysis, score, variant: v };
          })
          .catch((err) => ({ error: err.message, variant: v }))
      );
    }
    const results = await Promise.all(tasks);
    return results.filter((r) => !r.error);
  };

  let valid = await tryVariants(targetKm, 0);
  let adjustedBearingNote = null;
  if (valid.length === 0) {
    for (const shift of [-45, 45, -90, 90, 180]) {
      valid = await tryVariants(targetKm * 0.85, shift);
      if (valid.length > 0) {
        adjustedBearingNote = `Shifted ${shift > 0 ? '+' : ''}${shift}° inland to avoid ocean/unroutable area`;
        break;
      }
    }
  }

  if (valid.length === 0) {
    throw new Error('Could not find a drivable roundtrip loop near this location. Try moving the start pin inland.');
  }

  valid.sort((a, b) => b.score - a.score);
  let best = valid[0];

  const ratio = best.route.distanceKm / Math.max(10, targetKm);
  if (ratio > 1.32 || ratio < 0.68) {
    const clampedFactor = Math.max(0.55, Math.min(1.55, targetKm / Math.max(8, best.route.distanceKm)));
    const recalibratedWps = buildLoopWaypoints(start, targetKm * clampedFactor, bearingDeg, profile, best.variant);
    try {
      const recalRt = await routeWithFallback(recalibratedWps, profile, excludes, bearingDeg);
      const recalAnalysis = analyzeCurvature(recalRt.coordinates);
      const recalScore = scoreCandidate(recalRt, recalAnalysis, targetKm, profile, avoidFerry);
      if (recalScore > best.score - 5) {
        best = { route: recalRt, analysis: recalAnalysis, score: recalScore, variant: best.variant };
      }
    } catch {
      // keep initial best
    }
  }

  return {
    mode: 'ROUNDTRIP',
    targetKm,
    durationLevel,
    direction,
    baseAngle,
    jitter,
    bearingDeg,
    profile,
    adjustedBearingNote,
    candidatesEvaluated: valid.length,
    equivalentSpec: {
      weighting: WEIGHTING_MAP[profile],
      waypoints: `${start.lon.toFixed(6)},${start.lat.toFixed(6)}`,
      roundtrip: true,
      roundtrip_distance: targetKm,
      bearings: String(bearingDeg),
      exclude: excludes.join(','),
      allow_ferry: !avoidFerry,
    },
    route: best.route,
    analysis: best.analysis,
  };
}

export async function generatePointToPoint(params) {
  const start = { lat: Number(params.start.lat), lon: Number(params.start.lon) };
  const end = { lat: Number(params.end.lat), lon: Number(params.end.lon) };
  const profile = ['direct', 'curvy', 'supercurvy'].includes(params.profile) ? params.profile : 'curvy';
  const excludes = Array.isArray(params.excludes) ? params.excludes : ['ferry'];
  const avoidFerry = excludes.includes('ferry');

  if (profile === 'supercurvy') {
    const directDist = haversineKm(start.lat, start.lon, end.lat, end.lon);
    const brng = bearingBetween(start.lat, start.lon, end.lat, end.lon);
    const mid = destinationPoint(start.lat, start.lon, directDist * 0.5, brng);
    const offsetKm = Math.min(28, Math.max(2.5, directDist * 0.22));
    const leftVia = destinationPoint(mid.lat, mid.lon, offsetKm, brng - 90);
    const rightVia = destinationPoint(mid.lat, mid.lon, offsetKm, brng + 90);

    const cands = await Promise.all([
      routeWithFallback([start, end], profile, excludes).catch(() => null),
      routeWithFallback([start, leftVia, end], profile, excludes).catch(() => null),
      routeWithFallback([start, rightVia, end], profile, excludes).catch(() => null),
    ]);
    const valid = cands
      .filter(Boolean)
      .map((rt) => {
        const analysis = analyzeCurvature(rt.coordinates);
        return { route: rt, analysis, score: analysis.curvatureScore * 1.5 - analysis.overlapRatio * 60 };
      });
    if (!valid.length) throw new Error('Could not compute A→B route');
    valid.sort((a, b) => b.score - a.score);
    const best = valid[0];
    return {
      mode: 'AB',
      profile,
      candidatesEvaluated: valid.length,
      equivalentSpec: {
        weighting: WEIGHTING_MAP[profile],
        waypoints: `${start.lon.toFixed(6)},${start.lat.toFixed(6)};${end.lon.toFixed(6)},${end.lat.toFixed(6)}`,
        roundtrip: false,
        exclude: excludes.join(','),
        allow_ferry: !avoidFerry,
      },
      route: best.route,
      analysis: best.analysis,
    };
  }

  const route = await routeWithFallback([start, end], profile, excludes);
  const analysis = analyzeCurvature(route.coordinates);
  return {
    mode: 'AB',
    profile,
    candidatesEvaluated: 1,
    equivalentSpec: {
      weighting: WEIGHTING_MAP[profile],
      waypoints: `${start.lon.toFixed(6)},${start.lat.toFixed(6)};${end.lon.toFixed(6)},${end.lat.toFixed(6)}`,
      roundtrip: false,
      exclude: excludes.join(','),
      allow_ferry: !avoidFerry,
    },
    route,
    analysis,
  };
}

// ---------------- Live Off-Route Recalculation (Roundtrip + A->B) ----------------

export async function rerouteFromPosition({
  currentPos,
  headingDeg,
  remainingWaypoints,
  finishPos,
  mode,
  profile,
  excludes,
  previousMeta = {},
}) {
  const cur = { lat: Number(currentPos.lat), lon: Number(currentPos.lon) };
  const fin = { lat: Number(finishPos.lat), lon: Number(finishPos.lon) };

  // Filter out any remaining waypoint that is already very close (<350m) to current position
  const filteredAnchors = (remainingWaypoints || []).filter(
    (wp) => haversineKm(cur.lat, cur.lon, wp.lat, wp.lon) > 0.35
  );

  const waypoints = [cur, ...filteredAnchors, fin];
  const heading = typeof headingDeg === 'number' && !Number.isNaN(headingDeg) ? headingDeg : undefined;

  let route;
  try {
    route = await routeWithFallback(waypoints, profile, excludes, heading);
  } catch {
    // Fallback: route straight back to finish if an intermediate anchor became unreachable
    route = await routeWithFallback([cur, fin], profile, excludes, heading);
  }

  const analysis = analyzeCurvature(route.coordinates);
  const avoidFerry = excludes.includes('ferry');

  return {
    ...previousMeta,
    mode,
    profile,
    rerouted: true,
    reroutedAt: Date.now(),
    candidatesEvaluated: 1,
    equivalentSpec: {
      endpoint: '/v2/reroute',
      weighting: WEIGHTING_MAP[profile] || 'curvature',
      waypoints: waypoints.map((w) => `${w.lon.toFixed(6)},${w.lat.toFixed(6)}`).join(';'),
      roundtrip: mode === 'ROUNDTRIP',
      bearings: heading !== undefined ? String(Math.round(heading)) : null,
      exclude: excludes.join(','),
      allow_ferry: !avoidFerry,
    },
    route,
    analysis,
  };
}

// ---------------- Free Geocoding (Photon + Nominatim) ----------------

export async function searchPlaces(query) {
  const res = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=5`);
  if (!res.ok) return [];
  const data = await res.json();
  return (data.features || []).map((f) => {
    const p = f.properties || {};
    const parts = [p.name, p.city || p.town || p.village, p.state, p.country].filter(Boolean);
    return {
      lat: f.geometry.coordinates[1],
      lon: f.geometry.coordinates[0],
      label: parts.slice(0, 2).join(', ') || p.name || 'Selected location',
      displayName: parts.join(', '),
    };
  });
}

export async function reverseGeocode(lat, lon) {
  // Prefer Nominatim zoom=18 for street/taman/kampung precision, fallback to Photon
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&zoom=18&addressdetails=1`
    );
    if (res.ok) {
      const data = await res.json();
      const a = data?.address || {};
      const primary = a.road || a.neighbourhood || a.suburb || a.village || a.hamlet || a.residential || data?.name;
      const secondary = a.suburb !== primary && a.suburb
        ? a.suburb
        : (a.town || a.city || a.municipality || a.county || a.state);
      const label = [primary, secondary].filter(Boolean).join(', ');
      if (label) return label;
    }
  } catch {
    // fallback to Photon below
  }

  try {
    const res = await fetch(
      `https://photon.komoot.io/reverse?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`
    );
    if (!res.ok) return null;
    const data = await res.json();
    const p = data?.features?.[0]?.properties;
    if (!p) return null;
    return [p.street || p.name, p.district || p.city || p.town || p.village || p.county].filter(Boolean).join(', ') || null;
  } catch {
    return null;
  }
}
