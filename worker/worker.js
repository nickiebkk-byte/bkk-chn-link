// BKK CHN LINK backend — Cloudflare Worker + D1 (binding: DB) + Gemini
// Secrets / vars: TEAM_KEY (secret), GEMINI_API_KEY (secret), GEMINI_MODEL (var, optional), ALLOW_ORIGIN (var, optional)
const COLS = new Set(["requests", "offers"]);

export default {
  async fetch(req, env) {
    const origin = env.ALLOW_ORIGIN || "*";
    const cors = {
      "access-control-allow-origin": origin,
      "access-control-allow-headers": "content-type,x-team-key",
      "access-control-allow-methods": "GET,PUT,POST,OPTIONS",
      "access-control-max-age": "86400",
    };
    const json = (o, status = 200) =>
      new Response(JSON.stringify(o), { status, headers: { ...cors, "content-type": "application/json" } });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    try {
      if (!env.TEAM_KEY || req.headers.get("x-team-key") !== env.TEAM_KEY) return json({ error: "unauthorized" }, 401);
      const url = new URL(req.url);
      const p = url.pathname.replace(/\/+$/, "").split("/").filter(Boolean); // ["api", ...]
      if (p[0] !== "api") return json({ error: "not found" }, 404);

      if (p[1] === "docs" && COLS.has(p[2])) {
        if (req.method === "GET" && p.length === 3) {
          const r = await env.DB.prepare("SELECT data FROM docs WHERE col=?1 ORDER BY updated DESC LIMIT 1000").bind(p[2]).all();
          return json({ docs: (r.results || []).map((x) => JSON.parse(x.data)) });
        }
        if (req.method === "PUT" && p.length === 4) {
          const body = await req.text();
          if (body.length > 400000) return json({ error: "too large" }, 413);
          JSON.parse(body);
          await env.DB.prepare(
            "INSERT INTO docs(col,id,data,updated) VALUES(?1,?2,?3,?4) ON CONFLICT(col,id) DO UPDATE SET data=?3, updated=?4"
          ).bind(p[2], decodeURIComponent(p[3]), body, Date.now()).run();
          return json({ ok: true });
        }
      }

      if (p[1] === "extract" && req.method === "POST") {
        if (!env.GEMINI_API_KEY) return json({ error: "no GEMINI_API_KEY" }, 500);
        const { prompt, images } = await req.json();
        const parts = [{ text: String(prompt || "").slice(0, 12000) }];
        for (const b of (images || []).slice(0, 8)) parts.push({ inline_data: { mime_type: "image/jpeg", data: b } });
        const model = env.GEMINI_MODEL || "gemini-2.5-flash";
        const r = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${env.GEMINI_API_KEY}`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              contents: [{ role: "user", parts }],
              generationConfig: { responseMimeType: "application/json", temperature: 0.1 },
            }),
          }
        );
        if (!r.ok) return json({ error: "gemini " + r.status, detail: (await r.text()).slice(0, 300) }, 502);
        const g = await r.json();
        let txt = ((g.candidates || [])[0]?.content?.parts || []).map((x) => x.text || "").join("");
        txt = txt.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
        let result;
        try { result = JSON.parse(txt); } catch { result = { products: [] }; }
        return json({ result });
      }
      return json({ error: "not found" }, 404);
    } catch (e) {
      return json({ error: String((e && e.message) || e) }, 500);
    }
  },
};
