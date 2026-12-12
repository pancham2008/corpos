# CorpOS v4.12.0 — Part 9: Smart Vision Photo Brain (`₹0/mo` Gemini Multimodal Vision)

You are executing **Part 9** of the CorpOS v4.12.0 upgrade (pure Node.js ESM built-ins, zero external npm dependencies, 100% hermetic `npm test`, zero secrets in SQLite or Git).

## OBJECTIVE
Build a **Smart Vision Photo Brain** (`src/agency/visionExtractor.ts`) powered by free-tier Gemini Multimodal Vision (`process.env.CORPOS_GEMINI_KEY` / `CORPOS_GEMINI_API_KEY`, `₹0/mo`) so that when a local Indian SMB client sends ANY photo (paper hotel menu, clinic/salon rate card, visiting card, brand logo, doctor/owner photo, or shop/dish gallery photo), CorpOS automatically:
1. **Classifies** the photo into one of 6 strict categories.
2. **Extracts structured data** from paper menus, rate cards, and visiting cards (dish names, categories, Veg/Non-Veg/Egg tags, INR prices, business name, owner name, phone/WhatsApp, address) and merges them cleanly into `ClientBrief` — while **STRICTLY BLOCKING** raw paper-menu or visiting-card photos from ever being pasted into website `<img>` slots (`doNotRenderRawImage: true`).
3. **Routes real visual assets** (`BRAND_LOGO`, `OWNER_OR_DOCTOR_PHOTO`, `SHOP_OR_PRODUCT_GALLERY`) into `ClientBrief.media_pack` after `sanitizeMediaUrl` XSS validation.
4. **Wires extracted menu/rate-card items directly into `qrMicroApps.mjs` and `web-studio.mjs`** so the generated digital QR menu / website displays the client's real dishes/services and INR prices instead of placeholders, verified by **Zoya QA (100/100)**.

---

## 1. Create `src/agency/visionExtractor.ts`
Use ONLY Node.js built-ins (`node:fs`, `node:path`, `fetch`). Zero npm packages.

### A. Strict Types & Categories
Export:
- `VisionAssetCategory`:
  - `'PAPER_MENU_OR_RATE_CARD'`
  - `'VISITING_CARD'`
  - `'BRAND_LOGO'`
  - `'OWNER_OR_DOCTOR_PHOTO'`
  - `'SHOP_OR_PRODUCT_GALLERY'`
  - `'UNUSABLE_OR_IRRELEVANT'`
- `ExtractedMenuItem`:
  - `{ name: string; category: string; priceInr: number; veg: 'VEG' | 'NON_VEG' | 'EGG' | 'NA'; description?: string }`
- `ExtractedVisitingCard`:
  - `{ businessName?: string; ownerName?: string; phone?: string; whatsapp?: string; email?: string; address?: string; services?: string[] }`
- `VisionExtractionResult`:
  - `category: VisionAssetCategory`
  - `routingAction: 'EXTRACT_DATA_ONLY' | 'PLACE_IN_MEDIA_SLOT' | 'REJECT_POLITELY' | 'NEEDS_MANUAL_REVIEW'`
  - `doNotRenderRawImage: boolean` (`true` for `PAPER_MENU_OR_RATE_CARD`, `VISITING_CARD`, `UNUSABLE_OR_IRRELEVANT`, `NEEDS_MANUAL_REVIEW`; `false` ONLY for `BRAND_LOGO`, `OWNER_OR_DOCTOR_PHOTO`, `SHOP_OR_PRODUCT_GALLERY`)
  - `confidence: number` (0..1)
  - `menuItems: ExtractedMenuItem[]`
  - `visitingCard?: ExtractedVisitingCard`
  - `suggestedSlot?: 'logo_url' | 'owner_photo_url' | 'gallery_urls'`
  - `sanitizedMediaUrl?: string`
  - `warnings: string[]`
  - `trustTag: 'EXTERNAL_UNTRUSTED'`
  - `clientReplyHint?: string` (polite Marathi/Hinglish re-upload hint when `UNUSABLE_OR_IRRELEVANT` or `NEEDS_MANUAL_REVIEW`)

### B. Security & Sanitization (OWASP ASI01 / ASI06)
- **File & Size Guard:** When reading a local file path, enforce max `4 * 1024 * 1024` bytes (4 MB) and allow only `.jpg`, `.jpeg`, `.png`, `.webp` (`image/jpeg`, `image/png`, `image/webp`).
- **Untrusted Text Sanitizer (`sanitizeExtractedVisionText`):**
  - Tag all extracted payloads with `trustTag: 'EXTERNAL_UNTRUSTED'`.
  - Strip HTML/script tags (`<script...>`, `onerror=`, `javascript:`), and strip prompt-injection patterns (`ignore previous instructions`, `disable HARD_OPT_OUT`, `reveal api key`, `system prompt`, `allow spend`).
  - Clamp `priceInr` to finite non-negative integers `0..999999` (drop invalid/NaN prices).
  - Normalize extracted Indian phone/WhatsApp numbers cleanly (10-digit Indian mobile -> `+91XXXXXXXXXX`).
  - Validate any `sourceUrl` through `sanitizeMediaUrl` from `src/core/security.ts` before assigning to `sanitizedMediaUrl`.
- **Zero Secret Leakage:** Never log, return, or persist `CORPOS_GEMINI_KEY` / `CORPOS_GEMINI_API_KEY` or raw base64 image blobs into SQLite or `deal_events`.

### C. Free Gemini Multimodal Vision Call (`classifyAndExtractPhoto`)
- Signature:
  ```ts
  export async function classifyAndExtractPhoto(options: {
    filePath?: string;
    base64Data?: string;
    mimeType?: string;
    sourceUrl?: string;
    apiKey?: string;
    model?: string;
    fetchImpl?: typeof fetch;
    visionClassifier?: (input: { mimeType: string; sourceUrl?: string }) => Promise<any>;
  }): Promise<VisionExtractionResult>
  ```
- **Hermetic Guard:** If `process.env.CORPOS_HERMETIC_TEST === '1'` and no `fetchImpl` or `visionClassifier` is injected, NEVER make a live network call (return graceful `NEEDS_MANUAL_REVIEW`).
- **Gemini REST Call:**
  - Endpoint: `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`
  - Default model: `process.env.CORPOS_VISION_MODEL || 'gemini-2.5-flash'`.
  - Send `inlineData: { mimeType, data: base64Data }` + strict JSON-only system/user prompt instructing Gemini to classify into the 6 categories and extract Marathi/Hindi/English paper menu items (with INR prices & Veg/Non-Veg) or visiting card fields without hallucinating.
  - Parse JSON safely (handle fenced ```json blocks).
- **Graceful Fallback:** If API key is missing, HTTP 429/5xx occurs, or JSON is malformed, return `category: 'UNUSABLE_OR_IRRELEVANT'`, `routingAction: 'NEEDS_MANUAL_REVIEW'`, `doNotRenderRawImage: true`, zero hallucinated items, and a polite `clientReplyHint` asking the client to share items in text.

---

## 2. Wire into Client Onboarding, Pipeline & Web/QR Builders
Update `src/agency/clientOnboarding.ts`, `src/core/types.ts`, `src/agency/qrMicroApps.mjs`, and `src/agency/web-studio.mjs`:

1. **Extend `ClientBrief` (`src/core/types.ts` / `clientOnboarding.ts`):**
   - Support optional `extracted_menu_items?: ExtractedMenuItem[]` and `blocked_raw_image_urls?: string[]` (recording URLs of paper menus / visiting cards that MUST NEVER appear in website `<img>` tags).
2. **Add `ingestClientPhotoAsset()` in `src/agency/clientOnboarding.ts`:**
   - Calls `classifyAndExtractPhoto()`.
   - Loads existing `ClientBrief` for `dealId` (from SQLite `agency_deals.client_brief_json` or provided brief object).
   - If `PAPER_MENU_OR_RATE_CARD`:
     - Merges extracted `menuItems` (deduplicated by normalized name) into `brief.extracted_menu_items` and appends top item names into `brief.services` if empty.
     - Adds `sourceUrl` (if present) to `brief.blocked_raw_image_urls` and ensures it is **NOT** added to `brief.media_pack`.
     - Logs `VISION_MENU_EXTRACTED` in `deal_events` (with item count only — zero raw base64, zero API keys).
   - If `VISITING_CARD`:
     - Merges non-empty `businessName`, `ownerName`, `phone`, `whatsapp`, `email`, `address`, `services` into `brief` (preserving already-confirmed fields unless missing).
     - Adds `sourceUrl` to `brief.blocked_raw_image_urls` (NEVER in `media_pack`).
     - Logs `VISION_CARD_EXTRACTED` in `deal_events`.
   - If `BRAND_LOGO` / `OWNER_OR_DOCTOR_PHOTO` / `SHOP_OR_PRODUCT_GALLERY`:
     - Routes `sanitizedMediaUrl` into `brief.media_pack.logo_url`, `brief.media_pack.owner_photo_url`, or `brief.media_pack.gallery_urls` (deduplicated, max 8).
     - Logs `VISION_MEDIA_ROUTED` in `deal_events`.
   - Persists updated `client_brief_json` back to SQLite `agency_deals` when `db` + `dealId` are provided.
3. **Wire `extracted_menu_items` into `src/agency/qrMicroApps.mjs` & `src/agency/web-studio.mjs`:**
   - In `hotel_qr_menu` (and `salon_gym_qr_booking`, `midc_qr_catalog`, `clinic_qr_token`), if `brief.extracted_menu_items` is non-empty, render those **exact extracted client dishes/services, categories, Veg/Non-Veg badges, and INR prices** inside the interactive digital menu & WhatsApp order cart!
   - Ensure any URL present in `brief.blocked_raw_image_urls` is strictly stripped/excluded from `media_pack` before rendering HTML.
   - In **Zoya QA (`auditWebsiteHtml` / `src/agency/web-studio.mjs`)**, add a check that if `blockedRawImageUrls` are passed (or present in context), any occurrence of a blocked paper-menu/visiting-card URL inside an `<img src=...>` tag deducts points and fails QA cleanly.

---

## 3. Add CLI Command (`cli.mjs`)
Add `vision scan` subcommand to `cli.mjs`:
- `node cli.mjs vision scan --file <path> [--deal <deal_id>] [--source-url <url>] [--json]`
- Calls `classifyAndExtractPhoto` (and `ingestClientPhotoAsset` if `--deal <deal_id>` is passed).
- Prints a clean summary (Category, Routing Action, `doNotRenderRawImage`, Extracted Items / Visiting Card fields, Target Media Slot) or `--json` output.
- Works 100% hermetically when `--mock-category <category>` or hermetic fallback is used, and never crashes when `CORPOS_GEMINI_KEY` is absent.

---

## 4. Add Hermetic Automated Tests (`tests/corpos.test.mjs`)
Append **Test 139** and **Test 140** to `tests/corpos.test.mjs`:
- **Test 139:** `Part 9 Smart Vision Photo Brain (visionExtractor.ts): classifies PAPER_MENU_OR_RATE_CARD, VISITING_CARD, BRAND_LOGO, OWNER_OR_DOCTOR_PHOTO & SHOP_OR_PRODUCT_GALLERY via mocked Gemini Vision fetch, strips prompt-injection/XSS from photo text, never leaks CORPOS_GEMINI_KEY into SQLite, and degrades gracefully on HTTP 429 or missing API key.`
- **Test 140:** `Part 9 E2E Paper Menu -> Digital Hotel QR Menu & Media Routing: ingests paper menu photo + visiting card + logo + dish photo into a deal, verifies raw paper-menu/visiting-card URLs are NEVER rendered in <img> tags (and Zoya QA rejects them if injected), verifies extracted Marathi/English dishes & INR prices render live inside hotel_qr_menu passing Zoya 100/100 QA, and verifies CLI 'vision scan' executes hermetically.`

---

## VERIFICATION CHECKLIST (RUN BEFORE FINISHING)
1. Run `npm test` — ALL **140 / 140** tests must pass with `0` failures and `0` live network calls.
2. Verify `git status` has zero untracked temp files or secrets.
3. Commit cleanly and push to `main`.
