// Writes src/data/time-zone-countries.json: each IANA time zone and the
// two-letter country it belongs to, from the tz database's zone.tab. Office
// Hours uses it to guess which country's public holidays a mentor keeps.
//
//   curl -o zone.tab https://data.iana.org/time-zones/data/zone.tab
//   node scripts/generate-time-zone-countries.js zone.tab
import { readFileSync, writeFileSync } from "node:fs";

const source = process.argv[2];
if (!source) {
  console.error("Usage: node scripts/generate-time-zone-countries.js zone.tab");
  process.exit(1);
}
const zones = {};
for (const line of readFileSync(source, "utf8").split(/\r?\n/)) {
  if (!line || line.startsWith("#")) continue;
  const [country, , zone] = line.split("\t");
  if (/^[A-Z]{2}$/.test(country) && zone) zones[zone] = country;
}
const sorted = Object.fromEntries(
  Object.entries(zones).sort(([a], [b]) => a.localeCompare(b)),
);
writeFileSync(
  new URL("../src/data/time-zone-countries.json", import.meta.url),
  `${JSON.stringify(sorted, null, 2)}\n`,
);
console.log(`Wrote ${Object.keys(sorted).length} time zones.`);
