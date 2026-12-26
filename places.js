// Where a thought was saved. The device gives its position, and the town's name
// comes from places.bin, a list of the world's towns that is looked through right
// here. The position is never sent to a map or address service.

const LIST = 'places.bin';
const CACHE = 'places-1'; // sw.js keeps it when the app is updated
const FRESH = 2 * 60e3; // how old a position may be and still be "here"

const supported = 'geolocation' in navigator;
/** Whether new thoughts get a location: on unless turned off in the preferences. */
export const isOn = () => supported && localStorage.getItem('ic.location') !== 'off';

/** 'granted', 'denied', 'prompt', or '' where the browser doesn't tell. */
export async function permission() {
  if (!supported) return 'denied';
  try {
    return (await navigator.permissions.query({ name: 'geolocation' })).state;
  } catch {
    return '';
  }
}

const position = (options) => new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, options));

let last = null; // { at, spot }
let looking = null;

async function look() {
  try {
    const p = await position({ enableHighAccuracy: true, timeout: 12e3, maximumAge: FRESH }).catch((e) => {
      if (e.code === 1) throw e; // not allowed
      return position({ enableHighAccuracy: false, timeout: 10e3, maximumAge: 5 * FRESH });
    });
    const { latitude, longitude, accuracy } = p.coords;
    const spot = { lat: +latitude.toFixed(5), lon: +longitude.toFixed(5), accuracy: Math.round(accuracy) };
    last = { at: Date.now(), spot };
    return spot;
  } catch {
    return null;
  }
}

/** Where the device is now, `{ lat, lon, accuracy }`, or null. The browser may ask the user first. */
export function here() {
  if (!isOn()) return Promise.resolve(null);
  if (last && Date.now() - last.at < FRESH) return Promise.resolve(last.spot);
  looking ||= look().finally(() => (looking = null));
  return looking;
}

/** Starts looking when a thought is begun, so it is ready when it's saved. Never makes the browser ask. */
export async function getReady() {
  if (isOn() && (await permission()) === 'granted') await here();
}

async function readList() {
  if (!('DecompressionStream' in window)) return '';
  const cache = 'caches' in window ? await caches.open(CACHE).catch(() => null) : null;
  let res = await cache?.match(LIST);
  if (!res) {
    res = await fetch(LIST);
    if (!res.ok) throw new Error(`No place names (${res.status})`);
    await cache?.put(LIST, res.clone()).catch(() => {});
  }
  return new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).text();
}

/** The town at a position, from the list's text. A big city reaches further than a village. */
export function nearest(text, lat, lon) {
  const flat = Math.cos((lat * Math.PI) / 180);
  let best = null;
  let area = '';
  let y = 0;
  let x = 0;
  for (const line of text.split('\n')) {
    if (line[0] === '#') {
      area = line.slice(1);
      y = x = 0;
      continue;
    }
    const [name, dy, dx, size] = line.split('\t');
    if (!size) continue;
    y += parseInt(dy, 36);
    x += parseInt(dx, 36);
    const north = Math.abs(y / 1000 - lat);
    if (north > 0.6) continue;
    let east = Math.abs(x / 1000 - lon);
    if (east > 180) east = 360 - east;
    const km = Math.hypot(north, east * flat) * 111.2;
    const score = km - parseInt(size, 36) / 2;
    if (score < 30 && (!best || score < best.score)) best = { score, name, area };
  }
  return best && { name: best.name, area: best.area };
}

function label({ name, area }) {
  const [country, state] = area.split('|');
  if (state) return `${name}, ${state}`;
  let long = country;
  try {
    long = new Intl.DisplayNames(['en'], { type: 'region' }).of(country);
  } catch {}
  return long === name ? name : `${name}, ${long}`;
}

/** "Cambridge, MA" or "Paris, France". '' far from any town, null when the list can't be read now. */
export async function nameOf({ lat, lon }) {
  try {
    const text = await readList();
    const found = text && nearest(text, lat, lon);
    return found ? label(found) : '';
  } catch {
    return null;
  }
}

/** What to call a note's location. */
export const placeLabel = (location) => location.name || 'On the map';

/** Opens the exact spot: Apple Maps on Apple devices, Google Maps elsewhere. */
export function mapLink({ lat, lon }) {
  const spot = `${lat},${lon}`;
  return /iPhone|iPad|Macintosh/.test(navigator.userAgent) ? `https://maps.apple.com/?ll=${spot}&q=${spot}` : `https://www.google.com/maps/search/?api=1&query=${spot}`;
}
