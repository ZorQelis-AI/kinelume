// Writes clip/cities.json: 100 cities and the moment the sun rises there on 1 January 2027, worked out from where they are
// (the sunrise equation of NOAA's solar calculator: the sun's upper edge on a flat horizon, with refraction).
//   node films/hundred/cities.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// name | latitude | longitude | time zone | landscape
const CITIES = `Jaipur|26.92|75.79|Asia/Kolkata|dunes
Tokyo|35.68|139.69|Asia/Tokyo|skyline
Reykjavik|64.15|-21.94|Atlantic/Reykjavik|peaks
Rio de Janeiro|-22.91|-43.17|America/Sao_Paulo|coast
Nairobi|-1.29|36.82|Africa/Nairobi|savanna
Zurich|47.37|8.54|Europe/Zurich|peaks
Sydney|-33.87|151.21|Australia/Sydney|coast
New York|40.71|-74.01|America/New_York|skyline
Marrakesh|31.63|-7.99|Africa/Casablanca|dunes
Tromsø|69.65|18.96|Europe/Oslo|pines
Mumbai|19.08|72.88|Asia/Kolkata|coast
Kyoto|35.01|135.77|Asia/Tokyo|hills
Lisbon|38.72|-9.14|Europe/Lisbon|coast
Denver|39.74|-104.99|America/Denver|peaks
Dubai|25.20|55.27|Asia/Dubai|dunes
Singapore|1.35|103.82|Asia/Singapore|skyline
Oslo|59.91|10.75|Europe/Oslo|pines
Cape Town|-33.92|18.42|Africa/Johannesburg|peaks
Paris|48.86|2.35|Europe/Paris|skyline
Honolulu|21.31|-157.86|Pacific/Honolulu|palms
Udaipur|24.58|73.71|Asia/Kolkata|hills
Seoul|37.57|126.98|Asia/Seoul|skyline
Cusco|-13.53|-71.97|America/Lima|peaks
Cairo|30.04|31.24|Africa/Cairo|dunes
Helsinki|60.17|24.94|Europe/Helsinki|pines
Bengaluru|12.97|77.59|Asia/Kolkata|palms
London|51.51|-0.13|Europe/London|skyline
Queenstown|-45.03|168.66|Pacific/Auckland|peaks
Havana|23.11|-82.37|America/Havana|palms
Florence|43.77|11.26|Europe/Rome|hills
Dakar|14.72|-17.47|Africa/Dakar|coast
Vancouver|49.28|-123.12|America/Vancouver|pines
Hanoi|21.03|105.85|Asia/Ho_Chi_Minh|hills
Petra|30.33|35.44|Asia/Amman|dunes
Chicago|41.88|-87.63|America/Chicago|skyline
Leh|34.15|77.58|Asia/Kolkata|peaks
Barcelona|41.39|2.17|Europe/Madrid|coast
Accra|5.60|-0.19|Africa/Accra|palms
Stockholm|59.33|18.07|Europe/Stockholm|pines
Hong Kong|22.32|114.17|Asia/Hong_Kong|skyline
Arusha|-3.39|36.68|Africa/Dar_es_Salaam|savanna
Santorini|36.39|25.46|Europe/Athens|coast
Kathmandu|27.72|85.32|Asia/Kathmandu|peaks
Muscat|23.59|58.41|Asia/Muscat|dunes
Toronto|43.65|-79.38|America/Toronto|skyline
Ubud|-8.51|115.26|Asia/Makassar|palms
Edinburgh|55.95|-3.19|Europe/London|hills
Anchorage|61.22|-149.90|America/Anchorage|peaks
Kochi|9.93|76.27|Asia/Kolkata|palms
Istanbul|41.01|28.98|Europe/Istanbul|coast
Phoenix|33.45|-112.07|America/Phoenix|dunes
Shanghai|31.23|121.47|Asia/Shanghai|skyline
Banff|51.18|-115.57|America/Edmonton|peaks
Windhoek|-22.56|17.08|Africa/Windhoek|savanna
Bergen|60.39|5.32|Europe/Oslo|pines
Auckland|-36.85|174.76|Pacific/Auckland|coast
Jodhpur|26.24|73.02|Asia/Kolkata|dunes
Buenos Aires|-34.60|-58.38|America/Argentina/Buenos_Aires|skyline
Innsbruck|47.27|11.39|Europe/Vienna|peaks
Colombo|6.93|79.86|Asia/Colombo|palms
Kampala|0.35|32.58|Africa/Kampala|savanna
Kolkata|22.57|88.36|Asia/Kolkata|skyline
Porto|41.15|-8.61|Europe/Lisbon|coast
Sapporo|43.06|141.35|Asia/Tokyo|pines
Tashkent|41.30|69.24|Asia/Tashkent|dunes
Santiago|-33.45|-70.67|America/Santiago|peaks
Bangkok|13.76|100.50|Asia/Bangkok|palms
Dublin|53.35|-6.26|Europe/Dublin|hills
Manali|32.24|77.19|Asia/Kolkata|pines
Lagos|6.52|3.38|Africa/Lagos|palms
Los Angeles|34.05|-118.24|America/Los_Angeles|coast
Prague|50.08|14.44|Europe/Prague|hills
Ulaanbaatar|47.89|106.91|Asia/Ulaanbaatar|savanna
Hyderabad|17.39|78.49|Asia/Kolkata|skyline
Hobart|-42.88|147.33|Australia/Hobart|hills
Tunis|36.81|10.18|Africa/Tunis|dunes
Riga|56.95|24.11|Europe/Riga|pines
San Juan|18.47|-66.11|America/Puerto_Rico|palms
Almaty|43.24|76.95|Asia/Almaty|peaks
Berlin|52.52|13.41|Europe/Berlin|skyline
Varanasi|25.32|82.97|Asia/Kolkata|hills
Lima|-12.05|-77.04|America/Lima|coast
Gaborone|-24.63|25.92|Africa/Gaborone|savanna
Tallinn|59.44|24.75|Europe/Tallinn|pines
Manila|14.60|120.98|Asia/Manila|palms
Riyadh|24.71|46.68|Asia/Riyadh|dunes
Quito|-0.18|-78.47|America/Guayaquil|peaks
Milan|45.46|9.19|Europe/Rome|skyline
Goa|15.49|73.83|Asia/Kolkata|palms
Perth|-31.95|115.86|Australia/Perth|coast
Darjeeling|27.04|88.26|Asia/Kolkata|hills
Montreal|45.50|-73.57|America/Toronto|skyline
Lusaka|-15.39|28.32|Africa/Lusaka|savanna
Halifax|44.65|-63.57|America/Halifax|coast
Chennai|13.08|80.27|Asia/Kolkata|coast
Bogotá|4.71|-74.07|America/Bogota|hills
Osaka|34.69|135.50|Asia/Tokyo|skyline
Alice Springs|-23.70|133.88|Australia/Darwin|dunes
Vienna|48.21|16.37|Europe/Vienna|hills
Ushuaia|-54.80|-68.30|America/Argentina/Ushuaia|peaks`;

const rad = Math.PI / 180;
/** Minutes after midnight UTC at which the sun rises, or null when it does not. */
function sunrise(latitude, longitude, day) {
  let minutes = 720 - 4 * longitude;
  for (let pass = 0; pass < 4; pass++) {
    const T = (day + minutes / 1440 - 2451545) / 36525;
    const L = (280.46646 + T * (36000.76983 + T * 0.0003032)) % 360, M = 357.52911 + T * (35999.05029 - 0.0001537 * T), e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
    const C = Math.sin(M * rad) * (1.914602 - T * (0.004817 + 0.000014 * T)) + Math.sin(2 * M * rad) * (0.019993 - 0.000101 * T) + Math.sin(3 * M * rad) * 0.000289;
    const omega = 125.04 - 1934.136 * T, apparent = L + C - 0.00569 - 0.00478 * Math.sin(omega * rad);
    const tilt = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60 + 0.00256 * Math.cos(omega * rad);
    const declination = Math.asin(Math.sin(tilt * rad) * Math.sin(apparent * rad)) / rad;
    const y = Math.tan((tilt / 2) * rad) ** 2;
    const equation = (4 / rad) * (y * Math.sin(2 * L * rad) - 2 * e * Math.sin(M * rad) + 4 * e * y * Math.sin(M * rad) * Math.cos(2 * L * rad) - 0.5 * y * y * Math.sin(4 * L * rad) - 1.25 * e * e * Math.sin(2 * M * rad));
    const cosine = Math.cos(90.833 * rad) / (Math.cos(latitude * rad) * Math.cos(declination * rad)) - Math.tan(latitude * rad) * Math.tan(declination * rad);
    if (Math.abs(cosine) > 1) return null;
    minutes = 720 - 4 * (longitude + Math.acos(cosine) / rad) - equation;
  }
  return minutes;
}

const rows = CITIES.split('\n').map((line) => {
  const [city, latitude, longitude, zone, land] = line.split('|');
  // Midnight UTC of the local day: far to the east it is already the next one when the sun rises there.
  const midnight = Date.UTC(2027, 0, 1);
  const local = (ms) => Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: zone, day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  let time = null;
  for (const shift of [0, -1, 1]) {
    const at = sunrise(Number(latitude), Number(longitude), 2461406.5 + shift);
    if (at === null) break;
    const seen = local(midnight + shift * 864e5 + Math.round(at) * 6e4);
    if (seen.day === '1') { time = `${seen.hour}:${seen.minute}`; break; }
  }
  return { city, time, land };
});
writeFileSync(fileURLToPath(new URL('clip/cities.json', import.meta.url)), `[\n${rows.map((r) => `  ${JSON.stringify(r)}`).join(',\n')}\n]\n`);
const count = {};
for (const { land } of rows) count[land] = (count[land] ?? 0) + 1;
console.log(`${rows.length} cities, ${new Set(rows.map((r) => r.city)).size} different`, count);
for (const name of ['Jaipur', 'London', 'New York', 'Sydney', 'Reykjavik', 'Tromsø', 'Singapore', 'Ushuaia', 'Auckland', 'Honolulu']) console.log(name, rows.find((r) => r.city === name).time);
