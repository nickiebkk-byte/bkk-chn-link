# BKK CHN LINK

Vendor catalog + request/offer web app (HomePro ⇄ Vendor), same theme as BKK-YIWU LINK.

- `index.html` – the whole app (JSZip + pdf.js inlined, no build). Hosted on GitHub Pages.
- `worker/` – optional backend: Cloudflare Worker + D1 (shared data) + Gemini (AI reading of PDF/PPT/images).

Without the backend the app still works (Excel reading, compare, export; data kept in each browser).

## Deploy the backend (browser only, no install)
1. Cloudflare dashboard → **Storage & Databases → D1 → Create** database `bkk-chin-link`. Open it → **Console** → paste `worker/schema.sql` → Run.
2. **Workers & Pages → Create → Worker** (name `bkk-chin-link`) → Deploy → **Edit code** → paste all of `worker/worker.js` → Deploy.
3. Worker → **Settings → Bindings → Add → D1 database**: variable name `DB`, choose `bkk-chin-link`.
4. Worker → **Settings → Variables and Secrets** add:
   - `TEAM_KEY` (secret) – any password; everyone on the team types the same one
   - `GEMINI_API_KEY` (secret) – from https://aistudio.google.com/apikey
   - `ALLOW_ORIGIN` (text, optional) – `https://nickiebkk-byte.github.io`
5. Open the web app → ⚙ → **Connect backend**: paste the Worker URL (`https://bkk-chin-link.<account>.workers.dev`) and the team key → Save & reload. Do this once per device.

Status 🟢 in ⚙ means shared data and AI reading are on.

## คีย์รายคน (Team Key ต่อผู้ใช้)
- `TEAM_KEY` (secret ใน Cloudflare) = คีย์แอดมิน ใช้เข้าได้ทุกอย่าง
- แอดมิน: ตั้งค่า → "ผู้ใช้ในทีม" → กรอกชื่อ/บทบาท (Vendor ใส่ชื่อ vendor) → "สร้างคีย์ + ส่งลิงก์" → ส่งทาง LINE/แชท
- ผู้ใช้แตะลิงก์ → เข้าใช้ได้ทันที (ไม่ต้องกรอกรหัส) / Vendor เห็นเฉพาะข้อมูล vendor ของตัวเอง
- ปิด/ลบคีย์ได้ทุกเมื่อ ตาราง `users` ถูกสร้างอัตโนมัติ ไม่ต้องรัน SQL

## เปิดจาก Worker โดยตรง
แอปถูกเสิร์ฟจาก Worker ด้วย (`assets` ใน wrangler.jsonc) → เปิดลิงก์ `*.workers.dev` ของ bkk-chin-link ได้เลย ไม่ต้องใส่ URL หลังบ้าน หน้า login กรอกแค่คีย์

## สมัครใช้งาน + อนุมัติ
- ผู้ใช้กด "สมัครใช้งาน" กรอก ชื่อ นามสกุล ตำแหน่ง บทบาท (Vendor ใส่ชื่อบริษัท) → รอ Admin อนุมัติ (เครื่องเดิมเข้าอัตโนมัติเมื่ออนุมัติ ไม่ต้องตั้งรหัส)
- Admin: ตั้งค่า → ผู้ใช้ในทีม → "รออนุมัติ" เลือก อนุมัติ + AI / อนุมัติ (ไม่ให้ AI) / ปฏิเสธ และสลับสิทธิ์ AI ภายหลังได้

## Login ด้วยอีเมล + รหัสผ่าน
สมัครใช้งานต้องใส่อีเมลและตั้งรหัสผ่าน (HomePro ต้อง @homepro.co.th) → Admin อนุมัติ → login ด้วยอีเมล+รหัสผ่านได้ทุกเครื่อง · ลองผิด 5 ครั้งล็อก 15 นาที · Admin ยังใช้ TEAM_KEY ผ่านลิงก์ "ใช้คีย์/ลิงก์แทน"

## โหมดเปิด (ไม่มี login) — ตอนนี้เปิดอยู่
`OPEN_MODE = true` ใน worker/worker.js → เปิดแอปแล้วเลือก HomePro / Vendor ได้เลย (ใครมีลิงก์ก็เข้าได้) · ถ้าจะกลับมาบังคับ login ให้เปลี่ยนเป็น `false` ระบบสมัคร/อนุมัติ/อีเมล+รหัสผ่านยังอยู่ครบ
