# BKK CHN LINK

Vendor catalog + request/offer web app (HomePro ⇄ Vendor), same theme as BKK-YIWU LINK.

Single file app: `index.html` (JSZip + pdf.js inlined, no build step, no install).

## Deploy on GitHub Pages (browser only)
1. Create a new repo `-bkk-chn-link-` on GitHub.
2. Upload `index.html`, `.nojekyll`, `README.md` (Add file → Upload files → Commit).
3. Settings → Pages → Source: `Deploy from a branch` → `main` / `(root)` → Save.
4. Open `https://<username>.github.io/-bkk-chn-link-/`.

## Notes
- Excel reading, compare, export work offline in the browser.
- Requests/offers are saved in each device's localStorage (not shared between devices).
- Real AI reading (PDF/PPT/images) and shared data need a backend (Cloudflare Worker + D1 + Gemini, as in BKK-YIWU LINK) – not included yet.
