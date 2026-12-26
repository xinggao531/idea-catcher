// Makes places.bin, the list of towns that places.js reads. Only needed to update it:
//   in an empty folder: npm i all-the-cities pbf@3
//   then there: node <this file> <where to write places.bin>
// The data is from GeoNames (geonames.org), CC BY 4.0.
const { createRequire } = require('node:module');
const { writeFileSync } = require('node:fs');
const { gzipSync } = require('node:zlib');
const cities = createRequire(`${process.cwd()}/`)('all-the-cities');

// Neighborhoods are left out: with only some of them listed, the nearest is often wrong.
const SKIP = new Set(['PPLX', 'PPLQ', 'PPLH', 'PPLW', 'PPLCH']);
const groups = new Map();
for (const c of cities) {
  if (SKIP.has(c.featureCode)) continue;
  const [lon, lat] = c.loc.coordinates.map((n) => Math.round(n * 1000));
  const key = c.country === 'US' ? `US|${c.adminCode}` : c.country;
  // Roughly how far the town reaches, in half kilometers.
  const size = Math.min(35, Math.round((Math.sqrt(c.population || 0) / 300) * 2));
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push([c.name, lat, lon, size]);
}
let out = '';
for (const [key, list] of groups) {
  out += `#${key}\n`;
  let [y, x] = [0, 0];
  for (const [name, lat, lon, size] of list.sort((a, b) => Math.round(a[1] / 200) - Math.round(b[1] / 200) || a[2] - b[2])) {
    out += `${name}\t${(lat - y).toString(36)}\t${(lon - x).toString(36)}\t${size.toString(36)}\n`;
    [y, x] = [lat, lon];
  }
}
writeFileSync(process.argv[2], gzipSync(out, { level: 9 }));
