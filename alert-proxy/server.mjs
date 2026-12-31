import http from 'node:http';

const token = process.env.ALERTS_IN_UA_TOKEN;
if (!token) throw new Error('Set ALERTS_IN_UA_TOKEN before starting');
let cached;
let pending;

async function readLevels() {
  if (cached && Date.now() - cached.updatedAt < 60000) return cached;
  if (!pending) {
    pending = (async () => {
      const options = {
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
        signal: AbortSignal.timeout(12000)
      };
      const [regional, active] = await Promise.all([
        fetch('https://api.alerts.in.ua/v2/iot/active_air_raid_alerts_by_oblast.json', options),
        fetch('https://api.alerts.in.ua/v1/alerts/active.json', options)
      ]);
      if (!regional.ok || !active.ok) throw new Error('Upstream unavailable');
      const levels = await regional.json();
      if (typeof levels !== 'string' || !/^[RYPN]{27}$/.test(levels)) throw new Error('Invalid response');
      const records = (await active.json()).alerts;
      if (!Array.isArray(records)) throw new Error('Invalid response');
      const cities = records
        .filter(a => a.location_type === 'city' && a.alert_type === 'air_raid')
        .map(a => ({
          title: a.location_title,
          oblast: a.location_oblast || '',
          level: a.alert_level === 'red' ? 'R' : a.alert_level === 'yellow' ? 'Y' : 'P'
        }))
        .filter(a => typeof a.title === 'string');
      cached = { levels, cities, updatedAt: Date.now() };
      return cached;
    })().finally(() => { pending = undefined; });
  }
  return pending;
}

http.createServer(async (req, res) => {
  if (req.method !== 'GET' || req.url !== '/alerts') {
    res.writeHead(404).end();
    return;
  }
  try {
    const data = await readLevels();
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(data));
  } catch {
    res.writeHead(503, { 'Content-Type': 'application/json' }).end('{"error":"Data unavailable"}');
  }
}).listen(Number(process.env.PORT || 8080));
