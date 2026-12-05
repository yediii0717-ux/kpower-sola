// 방문·전화 클릭 집계 (Upstash Redis REST, Vercel 환경변수 사용)
// 필요 환경변수: KV_REST_API_URL, KV_REST_API_TOKEN (Vercel Marketplace > Upstash Redis 연결 시 자동 생성)
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const EVENTS = { visit: 'visit', call: 'call' };

function kstDate() {
  return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

async function redis(commands) {
  const r = await fetch(`${URL_}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands),
  });
  if (!r.ok) throw new Error(`redis ${r.status}`);
  return r.json();
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!URL_ || !TOKEN) return res.status(503).json({ ready: false });

  try {
    if (req.method === 'POST') {
      const e = EVENTS[(req.query && req.query.e) || ''];
      if (!e) return res.status(400).json({ error: 'bad event' });
      const day = kstDate();
      await redis([
        ['INCR', `kps:total:${e}`],
        ['HINCRBY', `kps:daily:${e}`, day, 1],
      ]);
      return res.status(204).end();
    }

    // GET: 누적 + 일자별 (비밀번호 필요)
    const pw = process.env.STATS_PASSWORD;
    const given = req.headers['x-stats-key'] || '';
    if (!pw || given !== pw) return res.status(401).json({ ready: true, auth: false });
    const out = await redis([
      ['GET', 'kps:total:visit'],
      ['GET', 'kps:total:call'],
      ['HGETALL', 'kps:daily:visit'],
      ['HGETALL', 'kps:daily:call'],
    ]);
    const toObj = (arr) => {
      const o = {};
      for (let i = 0; arr && i < arr.length; i += 2) o[arr[i]] = Number(arr[i + 1]);
      return o;
    };
    const dv = toObj(out[2].result);
    const dc = toObj(out[3].result);
    const days = [...new Set([...Object.keys(dv), ...Object.keys(dc)])].sort().reverse();
    return res.status(200).json({
      ready: true,
      total: { visit: Number(out[0].result || 0), call: Number(out[1].result || 0) },
      daily: days.map((d) => ({ date: d, visit: dv[d] || 0, call: dc[d] || 0 })),
    });
  } catch (err) {
    return res.status(500).json({ ready: false, error: String(err.message || err) });
  }
};
