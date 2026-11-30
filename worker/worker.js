// BKK CHN LINK backend — Cloudflare Worker + D1 (binding: DB) + Gemini
// Secrets / vars: TEAM_KEY (secret = ADMIN master key), GEMINI_API_KEY (secret),
//                 GEMINI_MODEL (var, optional), ALLOW_ORIGIN (var, optional)
//
// Auth (header x-team-key):
//   • TEAM_KEY            -> admin (full access, can create / revoke per-user keys)
//   • a key from `users`  -> role "homepro" (full data) or "vendor" (only its own vendor's data)
// OPEN_MODE = true  -> no login: anyone with the link can use the app (guest access, AI allowed).
// Set to false to require accounts / keys again (everything for sign-in is still in place).
const OPEN_MODE = true;
const COLS = new Set(["requests", "offers", "products", "files", "fchunks"]);
let ready = false;

async function ensureSchema(env) {
  if (ready) return;
  await env.DB.prepare(
    "CREATE TABLE IF NOT EXISTS docs (col TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY (col, id))"
  ).run();
  await env.DB.prepare(
    "CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, vendor TEXT, key TEXT NOT NULL UNIQUE, active INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL)"
  ).run();
  for (const c of ["email TEXT", "first_name TEXT", "last_name TEXT", "position TEXT", "status TEXT NOT NULL DEFAULT 'approved'", "ai INTEGER NOT NULL DEFAULT 1", "pw TEXT", "salt TEXT", "fails INTEGER NOT NULL DEFAULT 0", "locked INTEGER NOT NULL DEFAULT 0"]) {
    try { await env.DB.prepare("ALTER TABLE users ADD COLUMN " + c).run(); } catch (_) {}
  }
  ready = true;
}

const b64u = (u8) => btoa(String.fromCharCode(...u8)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function verifySso(token, secret) {
  const [body, sig] = String(token || "").split(".");
  if (!body || !sig || !secret) return null;
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const exp = b64u(new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(body))));
  if (exp !== sig) return null;
  let d;
  try { d = JSON.parse(atob(body.replace(/-/g, "+").replace(/_/g, "/"))); } catch { return null; }
  if (!d || !d.email || !(d.exp > Date.now())) return null;
  return d;
}

async function hashPw(pw, salt) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: new TextEncoder().encode(salt), iterations: 15000, hash: "SHA-256" }, k, 256);
  return b64u(new Uint8Array(bits));
}

function rnd(n) {
  const b = crypto.getRandomValues(new Uint8Array(n));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export default {
  async fetch(req, env) {
    const origin = env.ALLOW_ORIGIN || "*";
    const cors = {
      "access-control-allow-origin": origin,
      "access-control-allow-headers": "content-type,x-team-key",
      "access-control-allow-methods": "GET,PUT,POST,PATCH,DELETE,OPTIONS",
      "access-control-max-age": "86400",
    };
    const json = (o, status = 200) =>
      new Response(JSON.stringify(o), { status, headers: { ...cors, "content-type": "application/json" } });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    try {
      await ensureSchema(env);
      {
        // Single sign-on from BKK-YIWU LINK: signed ticket -> personal key
        const pu = new URL(req.url);
        if (pu.pathname === "/api/sso" && req.method === "POST") {
          const d = await verifySso((await req.json()).token, env.SSO_SECRET);
          if (!d) return json({ error: "bad ticket" }, 401);
          const role = d.role === "admin" ? "admin" : d.role === "vendor" ? "vendor" : "homepro";
          const vendor = role === "vendor" ? String(d.vendor || "").slice(0, 120) : null;
          if (role === "vendor" && !vendor) return json({ error: "vendor missing" }, 400);
          const email = String(d.email).toLowerCase();
          let u = await env.DB.prepare("SELECT id,key,active FROM users WHERE email=?1").bind(email).first();
          if (u && !u.active) return json({ error: "disabled" }, 403);
          if (u) {
            await env.DB.prepare("UPDATE users SET name=?2,role=?3,vendor=?4 WHERE id=?1").bind(u.id, String(d.name || email).slice(0, 80), role, vendor).run();
            return json({ key: u.key });
          }
          const nu = { id: rnd(9), key: "chn_" + rnd(24) };
          await env.DB.prepare("INSERT INTO users(id,name,role,vendor,key,active,created,email) VALUES(?1,?2,?3,?4,?5,1,?6,?7)")
            .bind(nu.id, String(d.name || email).slice(0, 80), role, vendor, nu.key, Date.now(), email).run();
          return json({ key: nu.key });
        }
      }
      if (new URL(req.url).pathname === "/api/login" && req.method === "POST") {
        const b = await req.json();
        const email = String(b.email || "").trim().toLowerCase(), pw = String(b.password || "");
        const u = email ? await env.DB.prepare("SELECT id,key,pw,salt,fails,locked,status FROM users WHERE email=?1 AND status!='rejected' AND pw IS NOT NULL").bind(email).first() : null;
        const bad = () => json({ error: "login", detail: "อีเมลหรือรหัสผ่านไม่ถูกต้อง" }, 401);
        if (!u) return bad();
        if (u.locked > Date.now()) return json({ error: "locked", detail: "ลองผิดหลายครั้ง รอ 15 นาทีแล้วลองใหม่" }, 429);
        if ((await hashPw(pw, u.salt)) !== u.pw) {
          const f = (u.fails || 0) + 1;
          await env.DB.prepare("UPDATE users SET fails=?2, locked=?3 WHERE id=?1").bind(u.id, f >= 5 ? 0 : f, f >= 5 ? Date.now() + 900000 : 0).run();
          return bad();
        }
        await env.DB.prepare("UPDATE users SET fails=0, locked=0 WHERE id=?1").bind(u.id).run();
        return json({ key: u.key });
      }
      if (new URL(req.url).pathname === "/api/signup" && req.method === "POST") {
        const b = await req.json();
        const cl = (v, n) => String(v || "").trim().slice(0, n);
        const first = cl(b.first, 60), last = cl(b.last, 60), position = cl(b.position, 80);
        const role = b.role === "vendor" ? "vendor" : "homepro";
        const vendor = role === "vendor" ? cl(b.vendor, 120) : null;
        const email = cl(b.email, 120).toLowerCase();
        if (!first || !last || !position || (role === "vendor" && !vendor)) return json({ error: "missing fields" }, 400);
        const pw = String(b.password || "");
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "email", detail: "กรอกอีเมลให้ถูกต้อง" }, 400);
        if (pw.length < 6 || pw.length > 100) return json({ error: "password", detail: "รหัสผ่านอย่างน้อย 6 ตัว" }, 400);
        if (role === "homepro" && !/^[^\s@]+@homepro\.co\.th$/.test(email)) return json({ error: "email", detail: "HomePro ต้องใช้อีเมล @homepro.co.th" }, 400);
        if (email && (await env.DB.prepare("SELECT 1 FROM users WHERE email=?1 AND status!='rejected'").bind(email).first())) return json({ error: "email used", detail: "อีเมลนี้สมัครแล้ว" }, 409);
        const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE status='pending'").first();
        if (n && n.n >= 200) return json({ error: "too many pending" }, 429);
        const u = { id: rnd(9), key: "chn_" + rnd(24) };
        await env.DB.prepare("INSERT INTO users(id,name,role,vendor,key,active,created,first_name,last_name,position,status,ai,email,pw,salt) VALUES(?1,?2,?3,?4,?5,0,?6,?7,?8,?9,'pending',0,?10,?11,?12)")
          .bind(u.id, first + " " + last, role, vendor, u.key, Date.now(), first, last, position, email, await hashPw(pw, u.id), u.id).run();
        return json({ key: u.key });
      }
      const key = req.headers.get("x-team-key") || "";
      let me = null;
      if (env.TEAM_KEY && key === env.TEAM_KEY) me = { role: "admin", name: "Admin", vendor: null, ai: true, status: "approved" };
      else if (key) {
        const u = await env.DB.prepare("SELECT id,name,role,vendor,active,status,ai,position FROM users WHERE key=?1").bind(key).first();
        if (u) me = { id: u.id, role: u.role, name: u.name, vendor: u.vendor, position: u.position, ai: !!u.ai || u.role === "admin", status: u.status === "approved" && !u.active ? "disabled" : u.status };
      }
      if (!me && OPEN_MODE) me = { role: "guest", name: "Guest", vendor: null, ai: true, status: "approved" };
      if (!me) return json({ error: "unauthorized" }, 401);
      if (me.status !== "approved") {
        const pp = new URL(req.url).pathname;
        if (pp === "/api/me" && req.method === "GET") return json(me);
        return json({ error: "not approved", detail: me.status }, 403);
      }

      const url = new URL(req.url);
      const p = url.pathname.replace(/\/+$/, "").split("/").filter(Boolean);
      if (p[0] !== "api") return json({ error: "not found" }, 404);

      // ---- who am I ----
      if (p[1] === "me" && req.method === "GET") return json(me);

      // ---- user management (admin only) ----
      if (p[1] === "users") {
        if (me.role !== "admin") return json({ error: "forbidden" }, 403);
        if (req.method === "GET" && p.length === 2) {
          const r = await env.DB.prepare("SELECT id,name,role,vendor,key,active,created,first_name,last_name,position,status,ai,email FROM users ORDER BY created DESC").all();
          return json({ users: r.results || [] });
        }
        if (req.method === "POST" && p.length === 2) {
          const b = await req.json();
          const name = String(b.name || "").trim().slice(0, 80);
          const role = b.role === "vendor" ? "vendor" : "homepro";
          const vendor = role === "vendor" ? String(b.vendor || "").trim().slice(0, 120) : null;
          if (!name) return json({ error: "name required" }, 400);
          if (role === "vendor" && !vendor) return json({ error: "vendor required" }, 400);
          const u = { id: rnd(9), name, role, vendor, key: "chn_" + rnd(24), active: 1, created: Date.now() };
          await env.DB.prepare("INSERT INTO users(id,name,role,vendor,key,active,created) VALUES(?1,?2,?3,?4,?5,1,?6)")
            .bind(u.id, u.name, u.role, u.vendor, u.key, u.created).run();
          return json({ user: u });
        }
        if (p.length === 3 && req.method === "PATCH") {
          const b = await req.json();
          if (b.status === "approved" || b.status === "rejected") {
            await env.DB.prepare("UPDATE users SET status=?2, active=?3, ai=?4 WHERE id=?1").bind(p[2], b.status, b.status === "approved" ? 1 : 0, b.ai ? 1 : 0).run();
          }
          if (b.active !== undefined) await env.DB.prepare("UPDATE users SET active=?2 WHERE id=?1").bind(p[2], b.active ? 1 : 0).run();
          if (b.ai !== undefined && !b.status) await env.DB.prepare("UPDATE users SET ai=?2 WHERE id=?1").bind(p[2], b.ai ? 1 : 0).run();
          return json({ ok: true });
        }
        if (p.length === 3 && req.method === "DELETE") {
          await env.DB.prepare("DELETE FROM users WHERE id=?1").bind(p[2]).run();
          return json({ ok: true });
        }
        return json({ error: "not found" }, 404);
      }

      // ---- stored files (uploaded originals; bytes kept as base64 chunks in D1) ----
      if ((p[1] === "fget" && req.method === "GET") || (p[1] === "fdel" && req.method === "POST")) {
        const fid = decodeURIComponent(p[2] || "");
        if (!/^[A-Za-z0-9]+$/.test(fid)) return json({ error: "bad id" }, 400);
        const mrow = await env.DB.prepare("SELECT data FROM docs WHERE col='files' AND id=?1").bind(fid).first();
        if (!mrow) return json({ error: "not found" }, 404);
        const meta = JSON.parse(mrow.data) || {};
        if (me.role === "vendor" && meta.vendor !== me.vendor) return json({ error: "forbidden" }, 403);
        if (p[1] === "fdel") {
          await env.DB.prepare("DELETE FROM docs WHERE col='fchunks' AND id LIKE ?1").bind(fid + "_%").run();
          return json({ ok: true });
        }
        const rs = await env.DB.prepare("SELECT data FROM docs WHERE col='fchunks' AND id LIKE ?1").bind(fid + "_%").all();
        const parts = (rs.results || []).map((x) => JSON.parse(x.data)).sort((a, b) => a.i - b.i);
        return json({ name: meta.name, type: meta.type, chunks: parts.map((x) => x.d) });
      }

      // ---- shared documents ----
      if (p[1] === "docs" && COLS.has(p[2])) {
        const isVendor = me.role === "vendor";
        if (isVendor && !me.vendor) return json({ error: "forbidden" }, 403);
        if (req.method === "GET" && p.length === 3) {
          const since = Number(url.searchParams.get("since")) || 0;
          const r = await env.DB.prepare("SELECT data,updated FROM docs WHERE col=?1 AND updated>?2 ORDER BY updated ASC LIMIT 3000").bind(p[2], since).all();
          const rows = r.results || [];
          let docs = rows.map((x) => JSON.parse(x.data));
          if (isVendor) docs = docs.filter((d) => d && d.vendor === me.vendor);
          return json({ docs, since: rows.length ? rows[rows.length - 1].updated : since });
        }
        if (req.method === "PUT" && p.length === 4) {
          const body = await req.text();
          if (body.length > 400000) return json({ error: "too large" }, 413);
          const doc = JSON.parse(body);
          const id = decodeURIComponent(p[3]);
          if (isVendor) {
            const old = await env.DB.prepare("SELECT data FROM docs WHERE col=?1 AND id=?2").bind(p[2], id).first();
            const oldV = old ? (JSON.parse(old.data) || {}).vendor : null;
            const ok = old ? oldV === me.vendor : doc.vendor === me.vendor;
            if (!ok || (doc.vendor && doc.vendor !== me.vendor)) return json({ error: "forbidden" }, 403);
          }
          await env.DB.prepare(
            "INSERT INTO docs(col,id,data,updated) VALUES(?1,?2,?3,?4) ON CONFLICT(col,id) DO UPDATE SET data=?3, updated=?4"
          ).bind(p[2], id, body, Date.now()).run();
          return json({ ok: true });
        }
      }

      // ---- AI reading of PDF / PPT / images ----
      if (p[1] === "extract" && req.method === "POST") {
        if (!me.ai) return json({ error: "ai", detail: "ไม่มีสิทธิ์ใช้ AI — ติดต่อ Admin" }, 403);
        if (!env.GEMINI_API_KEY) return json({ error: "no GEMINI_API_KEY" }, 500);
        const { prompt, images } = await req.json();
        const parts = [{ text: String(prompt || "").slice(0, 12000) }];
        for (const b of (images || []).slice(0, 8)) parts.push({ inline_data: { mime_type: "image/jpeg", data: b } });
        const model = env.GEMINI_MODEL || "gemini-3.8-flash";
        const r = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${env.GEMINI_API_KEY}`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              contents: [{ role: "user", parts }],
              generationConfig: { responseMimeType: "application/json" },
            }),
          }
        );
        if (!r.ok) return json({ error: "gemini " + r.status, detail: (await r.text()).slice(0, 300) }, 502);
        const g = await r.json();
        const cand = (g.candidates || [])[0];
        let txt = ((cand && cand.content && cand.content.parts) || []).filter((x) => !x.thought).map((x) => x.text || "").join("");
        txt = txt.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
        if (!txt) {
          const why = (g.promptFeedback && g.promptFeedback.blockReason) || (cand && cand.finishReason) || "empty";
          return json({ error: "gemini empty", detail: String(why) }, 502);
        }
        let result;
        try { result = JSON.parse(txt); } catch { return json({ error: "gemini bad json", detail: txt.slice(0, 200) }, 502); }
        if (Array.isArray(result)) result = { products: result };
        return json({ result });
      }
      return json({ error: "not found" }, 404);
    } catch (e) {
      return json({ error: String((e && e.message) || e) }, 500);
    }
  },
};
