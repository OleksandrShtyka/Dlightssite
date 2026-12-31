import http from 'node:http';

const token = process.env.ALERTS_IN_UA_TOKEN;
if (!token) throw new Error('Set ALERTS_IN_UA_TOKEN before starting');
let cached;
let pending;

async function readLevels() {
  if (cached && Date.now() - cached.updatedAt < 60000) return cached;
  if (!pending) {
    pending = (async () => {
      const response = await fetch('https://api.alerts.in.ua/v2/iot/active_air_raid_alerts_by_oblast.json', {
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
        signal: AbortSignal.timeout(12000)
      });
      if (!response.ok) throw new Error('Upstream unavailable');
      const levels = await response.json();
      if (typeof levels !== 'string' || !/^[RYPN]{27}$/.test(levels)) throw new Error('Invalid response');
      cached = { levels, updatedAt: Date.now() };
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
