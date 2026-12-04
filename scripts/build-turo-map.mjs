#!/usr/bin/env node
/**
 * Builds the simplified map of the Turo-host page (shop -> YVR) from OpenStreetMap data and writes
 * src/lib/turo-map-data.ts. Run by hand when the map needs refreshing:  node scripts/build-turo-map.mjs
 *
 * Sources (all queried live, nothing is a screenshot of another map service):
 *  - OpenStreetMap roads, runways and water via the Overpass API.  Data (c) OpenStreetMap contributors, ODbL.
 *    The page shows the required credit and links to https://www.openstreetmap.org/copyright.
 *  - Shop position: BC Address Geocoder (province of BC, civic number match) for 2980 No 3 Rd, Richmond.
 *  - Driving route: OSRM (open source routing on OSM data) from the shop to the YVR terminals.
 * The drive time and distance quoted on the page were cross-checked against Google Maps (see the copy file).
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const OUT = fileURLToPath(new URL("../src/lib/turo-map-data.ts", import.meta.url));
const UA = { "User-Agent": "speedxrental.com map builder (one-off)" };

// Canvas: 600 x 400 px, equal scale in both directions at this latitude.
const W = 600;
const H = 400;
const WEST = -123.2;
const EAST = -123.105;
const CENTER_LAT = 49.1947;
const cos = Math.cos((CENTER_LAT * Math.PI) / 180);
const KM_PER_DEG_LAT = 111.2;
const heightDeg = ((EAST - WEST) * cos * 111.32 * (H / W)) / KM_PER_DEG_LAT;
const SOUTH = CENTER_LAT - heightDeg / 2;
const NORTH = CENTER_LAT + heightDeg / 2;

const px = (lon) => ((lon - WEST) / (EAST - WEST)) * W;
const py = (lat) => ((NORTH - lat) / (NORTH - SOUTH)) * H;
const pt = (p) => [px(p.lon ?? p[0]), py(p.lat ?? p[1])];

async function getJson(url, init) {
  const res = await fetch(url, { ...init, headers: { ...UA, ...(init?.headers ?? {}) } });
  if (!res.ok) throw new Error(`${url} -> ${res.status}`);
  return res.json();
}

// 1. Real positions.
const geo = await getJson(
  "https://geocoder.api.gov.bc.ca/addresses.json?addressString=" +
    encodeURIComponent("2980 No 3 Rd, Richmond, BC") +
    "&maxResults=1&outputSRS=4326",
);
const hit = geo.features[0];
if (hit.properties.matchPrecision !== "CIVIC_NUMBER" || hit.properties.score < 95) throw new Error("shop geocode is not exact");
const [shopLon, shopLat] = hit.geometry.coordinates;
// YVR International Terminal (OSM terminal relation centre); the Domestic Terminal is 0.4 km west of it.
const yvr = { lon: -123.177088, lat: 49.196992 };

// 2. Driving route shop -> YVR.
const route = await getJson(
  `https://router.project-osrm.org/route/v1/driving/${shopLon},${shopLat};${yvr.lon},${yvr.lat}?overview=full&geometries=geojson`,
);
const leg = route.routes[0];

// 3. OSM features inside the canvas (+ margin so lines run off the edge).
const m = 0.004;
const bbox = `${SOUTH - m},${WEST - m},${NORTH + m},${EAST + m}`;
const query = `[out:json][timeout:90];(
  way["highway"~"^(motorway|trunk|primary|secondary|motorway_link|trunk_link|primary_link)$"](${bbox});
  way["aeroway"="runway"](${bbox});
  relation["natural"="water"](${bbox});
  relation["waterway"="riverbank"](${bbox});
  way["natural"="water"](${bbox});
  way["waterway"="riverbank"](${bbox});
);out geom;`;
let osm;
for (const [i, endpoint] of [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass-api.de/api/interpreter",
].entries()) {
  try {
    osm = await getJson(endpoint, { method: "POST", body: new URLSearchParams({ data: query }) });
    break;
  } catch (error) {
    console.warn(String(error), "- retrying");
    await new Promise((resolve) => setTimeout(resolve, 5000 * (i + 1)));
  }
}
if (!osm) throw new Error("Overpass did not answer");

// --- geometry helpers ---
function simplify(points, tolerance) {
  if (points.length < 3) return points;
  const [a, b] = [points[0], points.at(-1)];
  let index = -1;
  let max = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / len));
    const d = Math.hypot(x - (a[0] + t * dx), y - (a[1] + t * dy));
    if (d > max) {
      max = d;
      index = i;
    }
  }
  if (max <= tolerance) return [a, b];
  return [...simplify(points.slice(0, index + 1), tolerance).slice(0, -1), ...simplify(points.slice(index), tolerance)];
}

const MARGIN = 12;
const inside = (p) => p[0] >= -MARGIN && p[0] <= W + MARGIN && p[1] >= -MARGIN && p[1] <= H + MARGIN;

/** Cuts a polyline into runs that stay near the canvas. */
function runs(points) {
  const out = [];
  let cur = [];
  for (let i = 0; i < points.length; i++) {
    if (inside(points[i])) cur.push(points[i]);
    else {
      // keep the first point outside so the line reaches the edge
      if (cur.length) {
        cur.push(points[i]);
        out.push(cur);
        cur = [];
      }
      if (i + 1 < points.length && inside(points[i + 1])) cur.push(points[i]);
    }
  }
  if (cur.length) out.push(cur);
  return out.filter((r) => r.length > 1);
}

const fmt = (n) => (Math.round(n * 10) / 10).toString();
const d = (pts) => "M" + pts.map((p) => `${fmt(p[0])} ${fmt(p[1])}`).join("L");

// Sutherland-Hodgman clip of a polygon to the canvas rectangle.
function clipPolygon(poly) {
  const edges = [
    (p) => p[0] >= 0, (a, b) => [0, a[1] + ((b[1] - a[1]) * (0 - a[0])) / (b[0] - a[0])],
    (p) => p[0] <= W, (a, b) => [W, a[1] + ((b[1] - a[1]) * (W - a[0])) / (b[0] - a[0])],
    (p) => p[1] >= 0, (a, b) => [a[0] + ((b[0] - a[0]) * (0 - a[1])) / (b[1] - a[1]), 0],
    (p) => p[1] <= H, (a, b) => [a[0] + ((b[0] - a[0]) * (H - a[1])) / (b[1] - a[1]), H],
  ];
  let out = poly;
  for (let e = 0; e < edges.length; e += 2) {
    const keep = edges[e];
    const cut = edges[e + 1];
    const input = out;
    out = [];
    for (let i = 0; i < input.length; i++) {
      const cur = input[i];
      const prev = input[(i + input.length - 1) % input.length];
      if (keep(cur)) {
        if (!keep(prev)) out.push(cut(prev, cur));
        out.push(cur);
      } else if (keep(prev)) out.push(cut(prev, cur));
    }
    if (!out.length) break;
  }
  return out;
}

/** Joins open ways (end to end) into closed rings. */
function joinRings(ways) {
  const key = (p) => `${p.lat},${p.lon}`;
  const rings = [];
  const pool = ways.map((w) => w.slice());
  while (pool.length) {
    let ring = pool.pop();
    let grew = true;
    while (grew && key(ring[0]) !== key(ring.at(-1))) {
      grew = false;
      for (let i = 0; i < pool.length; i++) {
        const w = pool[i];
        if (key(w[0]) === key(ring.at(-1))) ring = ring.concat(w.slice(1));
        else if (key(w.at(-1)) === key(ring.at(-1))) ring = ring.concat(w.slice(0, -1).reverse());
        else if (key(w.at(-1)) === key(ring[0])) ring = w.concat(ring.slice(1));
        else if (key(w[0]) === key(ring[0])) ring = w.slice().reverse().concat(ring.slice(1));
        else continue;
        pool.splice(i, 1);
        grew = true;
        break;
      }
    }
    if (key(ring[0]) === key(ring.at(-1))) rings.push(ring);
  }
  return rings;
}

// --- build layers ---
const water = [];
for (const el of osm.elements) {
  const tags = el.tags ?? {};
  if (el.type === "way" && (tags.natural === "water" || tags.waterway === "riverbank") && el.geometry) {
    const g = el.geometry;
    if (g.length > 3 && g[0].lat === g.at(-1).lat && g[0].lon === g.at(-1).lon) water.push(g);
  }
  if (el.type === "relation" && (tags.natural === "water" || tags.waterway === "riverbank")) {
    const outer = el.members.filter((mm) => mm.type === "way" && mm.role !== "inner" && mm.geometry).map((mm) => mm.geometry);
    water.push(...joinRings(outer));
  }
}
const waterPaths = water
  .map((ring) => clipPolygon(ring.map(pt)))
  .filter((poly) => poly.length > 2)
  .map((poly) => d(simplify(poly, 0.5)) + "Z");

const classes = { major: ["motorway", "trunk", "motorway_link", "trunk_link"], minor: ["primary", "secondary", "primary_link"] };
const roadPaths = { major: [], minor: [] };
const runwayPaths = [];
for (const el of osm.elements) {
  if (el.type !== "way" || !el.geometry) continue;
  const tags = el.tags ?? {};
  const pts = el.geometry.map(pt);
  if (tags.aeroway === "runway") {
    for (const r of runs(pts)) runwayPaths.push(d(simplify(r, 0.4)));
    continue;
  }
  const group = Object.keys(classes).find((k) => classes[k].includes(tags.highway));
  if (!group) continue;
  for (const r of runs(pts)) roadPaths[group].push(d(simplify(r, 0.5)));
}

// The routing engine snaps to the nearest road; finish the line at the terminal itself.
const routePath = d([...simplify(leg.geometry.coordinates.map(pt), 0.4), pt(yvr)]);

const data = {
  source: "OpenStreetMap contributors (ODbL), BC Address Geocoder, OSRM",
  builtOn: new Date().toISOString().slice(0, 10),
  viewBox: [W, H],
  bounds: { west: WEST, east: EAST, south: +SOUTH.toFixed(5), north: +NORTH.toFixed(5) },
  shop: { lat: shopLat, lon: shopLon, x: +px(shopLon).toFixed(1), y: +py(shopLat).toFixed(1) },
  yvr: { lat: yvr.lat, lon: yvr.lon, x: +px(yvr.lon).toFixed(1), y: +py(yvr.lat).toFixed(1) },
  route: { km: +(leg.distance / 1000).toFixed(2), minutes: +(leg.duration / 60).toFixed(1), path: routePath },
  water: waterPaths,
  runways: runwayPaths,
  majorRoads: roadPaths.major.join(""),
  minorRoads: roadPaths.minor.join(""),
};

const banner = `/**
 * GENERATED by scripts/build-turo-map.mjs on ${data.builtOn}. Do not edit by hand.
 * Map data (c) OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright):
 * roads, runways and water are redrawn as plain vector paths; the page shows the credit.
 * Positions: shop from the BC Address Geocoder (exact civic number match), YVR International Terminal from OSM.
 * Route: OSRM driving route on OSM data (a model of free-flowing traffic, not a live time).
 */
`;
writeFileSync(OUT, `${banner}export const TURO_MAP = ${JSON.stringify(data, null, 2)} as const;\n`);
console.log(
  `wrote ${OUT}: water ${waterPaths.length}, major ${roadPaths.major.length}, minor ${roadPaths.minor.length}, runways ${runwayPaths.length}; route ${data.route.km} km / ${data.route.minutes} min; shop`,
  data.shop,
  "yvr",
  data.yvr,
);
