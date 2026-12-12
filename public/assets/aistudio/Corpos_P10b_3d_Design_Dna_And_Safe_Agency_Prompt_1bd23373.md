# CorpOS v4.14.0 — Part 10B: Framer-Grade 3D Design DNA Studio (24 Styles) + `public/agency.html` Safe Contact (Janeb + Gobo Hybrid) + Cloud Pulse Academy Guard

You are executing **Part 10B** of the CorpOS v4.14.0 upgrade (pure Node.js ESM built-ins, zero external npm dependencies, 100% hermetic `npm test`, zero secrets in SQLite or Git).

## OBJECTIVE
1. Build **`src/agency/designDnaCatalog.ts`** — a 24-style Framer-grade Creative 3D Design DNA library (8 service verticals × 3 distinct visual styles each) wired into **Aditi + Devansh + Zoya** so every generated website/QR micro-app looks unique, interactive, and 3D-animated while staying 100% standalone HTML/CSS/JS with Auto-Lite mobile performance protection.
2. Upgrade **`public/agency.html`** to a **Janeb + Gobo Hybrid** luxury showcase with **Option 1 Safe Contact** (ZERO exposed personal phone numbers — only a Janeb-style Glowing Mint Pill Callback/Free-Preview Form + Business Email in a dark rounded Gobo-style footer with a live `Pune, India · IST` clock), keeping all **13 Local Impulse-Buy services** synced with `pricingCatalog.ts` and passing **Zoya 100/100 QA** (including existing Test #138!).
3. Fix the **ephemeral GitHub Actions Academy bug** by adding `CORPOS_CLOUD_EPHEMERAL: "1"` to `.github/workflows/corpos-cloud-pulse.yml` and skipping Academy proposal dispatch in `runAgencyOnce()` when `CORPOS_CLOUD_EPHEMERAL === '1'` (or `--skip-academy`), so temporary cloud runners never send Telegram cards whose SQLite proposal disappears before the Owner taps Approve.

---

## 1. Create `src/agency/designDnaCatalog.ts`
Use ONLY Node.js ESM built-ins. Export:
- `DESIGN_DNA_CATALOG`: **24 curated styles** across **8 service archetypes** (3 distinct styles per archetype):
  1. **`agency_studio`** (Agency / Landing / Redesign):
     - `JANEB_CLEAN_3D` (Pure White + Mint Glow + `Urbanist` Light/Bold + Floating Bottom Pill Dock + Stacking Cards + 1-Field Pill Form)
     - `GOBO_DARK_WEBGL` (Dark Obsidian + `Geist` / `Geist Mono` + 3D Glass Cube + Numbered Work Index `01–08` + Live City Clock)
     - `CUBO_ORBITAL_3D` (Near-Black Editorial + Interactive Draggable 3D Orbit/Cube Stage + Pinned Manifesto)
  2. **`hotel_qr_menu`** (Hotel / Restaurant / Cafe):
     - `MENUMAISON_STICKY` (Warm Ivory + Sticky Mobile Category Pills + Crisp Dish Cards + Live Order Cart)
     - `LATTE_WARM_EDITORIAL` (Soft Cream/Espresso + Editorial Serif + Interactive Dish Carousel)
     - `OBSIIDIAN_DARK_DINE` (Dark Luxury Fine Dining + Gold/Amber Accent + Hover Dish Reveal)
  3. **`clinic_qr_token`** (Clinic / Dental / Lab):
     - `ALTHEA_CLINICAL_3D` (Calm Clinical Light + Soft 3D Glass Orbs + Custom SVG Icons + Consultation Flow)
     - `DENTALO_CONVERSION` (Clean Medical Teal + High-Conversion Appointment CTA + Gallery)
     - `DENTISTRY_TRUST_FEE` (Transparent Fee Guide `From ₹...` + Doctor Credentials & License Trust Block)
  4. **`salon_gym_qr_booking`** (Salon / Spa / Gym / Turf):
     - `FIT_3D_KINETIC` (Bold Editorial + Scroll-Spinning 3D Kinetic Hero Element + Lazy-Loaded 3D Guard)
     - `FITNEX_DARK_BOLD` (High-Contrast Dark + Asymmetric Condensed Type + Membership Tiers)
     - `BEAUTY_SPA_LUXURY` (Soft Plum/Ivory Minimal + Named Therapist/Slot Booking + Retail Showcase)
  5. **`coaching_qr_admission`** (Coaching Class / Academy):
     - `COURSETAKE_CURRICULUM` (Interactive 6-Module Syllabus Tabs + Free Demo Lesson Signup)
     - `TUTORFOLK_RESULTS` (Student Results & Progress Proof + Personal Faculty Spotlight)
     - `PLATO_ACADEMY_CLEAN` (Structured Academic Grid + Batch Schedule + Parent FAQ)
  6. **`midc_qr_catalog`** (MIDC / Factory / Wholesale Catalog):
     - `DATUM_BLUEPRINT_GRID` (Technical Blueprint Ruled Grid + Spec Tables + PDF Datasheets + Multi-Product Quote Cart)
     - `INDUSTRIAL_HEAVY` (Bold Steel/Slate + Plant Capabilities + Certifications & ISO Badges)
     - `MOULD_PRECISION_SPEC` (High-Contrast Engineering Spec Cards + CNC/Machinery Showcase)
  7. **`realestate_qr_showcase`** (Real Estate / Builder / Villas):
     - `FORMA_ARCHITECTURAL` (Editorial Architectural Hero + Muted Neutrals + Subtle Lime Accent + Project Selector)
     - `ARDEN_LUXURY_VILLA` (Curated Residence Gallery + Amenities Grid + Interactive EMI Calculator)
     - `AURVEN_RESORT_LIGHT` (Warm Resort Luxury + Lifestyle Investment Framing + Site Visit CTA)
  8. **`multipage_business`** (10–15 Page Multi-Page Corporate):
     - `WAYAN_STRUCTURED_10P` (Clean 10-Page SaaS/Business Hierarchy + Demo CTA)
     - `SAADAYS_LIGHT_SYSTEM` (Light Multi-Layout Global Design System + Changelog/Updates)
     - `GOBO_AGENCY_MULTIPAGE` (Dark Editorial Multi-Page Studio + Live Local Clock)

- Each entry must include:
  `id`, `archetype`, `inspirationName`, `themeMode` (`'light' | 'dark' | 'hybrid'`), `displayFont`, `bodyFont`, `palette` (`bg`, `surface`, `ink`, `muted`, `accent`, `accentGlow`), `motion3D` (`'glass_cube' | 'floating_orbs' | 'tilt_cards' | 'stacking_cards' | 'blueprint_grid' | 'kinetic_spin'`), `autoLiteMobileFallback: true`.
- Export `selectDesignDna({ serviceId, niche, styleOverride })` and `listDesignDnaCatalog(serviceId?)`.
- Export `renderCreative3DStageSnippet(dna)` returning a clean, zero-dependency HTML/CSS/JS snippet implementing:
  - Pure CSS 3D + lightweight Vanilla JS interactive 3D hero element (rotating Glass Cube / Floating Orbs / 3D Tilt Cards) with `perspective: 1000px` and `transform-style: preserve-3d`.
  - **Auto-Lite Mobile & Accessibility Guard:** respects `@media (prefers-reduced-motion: reduce)` and automatically downgrades heavy continuous animations on low-memory devices (`navigator.deviceMemory && navigator.deviceMemory <= 2`) so ₹10k Android phones stay smooth!

---

## 2. Wire Design DNA into `web-studio.mjs`, `qrMicroApps.mjs` & `cli.mjs`
1. In `src/agency/web-studio.mjs` and `src/agency/qrMicroApps.mjs`:
   - Accept optional `styleOverride` (`dnaId`) in builder options; default to `selectDesignDna({ serviceId, niche })`.
   - Embed the selected Design DNA CSS custom properties (`--dna-bg`, `--dna-accent`, etc.) and `renderCreative3DStageSnippet(dna)` cleanly without breaking any existing Zoya 100/100 QA checks or existing tests (#88–#142).
2. In `cli.mjs`:
   - Add `node cli.mjs studio styles [--service <service_id>] [--json]` to list curated 3D Design DNA styles.
   - Allow `--style <dna_id>` on `studio build-qr-app` and `studio build-multipage`.

---

## 3. Upgrade `public/agency.html` — Janeb + Gobo Hybrid + Option 1 Safe Contact
Update `public/agency.html` so it looks unmistakably luxury while keeping **100% compatibility with Test #138** (all 13 services from `pricingCatalog.ts`, Managed Live vs One-Time HTML pricing toggle, zero secrets, zero broken links, Zoya **100/100 QA**):
- **ZERO Personal Phone Number Exposure:** Do NOT display any raw personal phone number or `tel:`/`wa.me/+91...` personal number anywhere on `public/agency.html`.
- **Janeb-Inspired Hero & Aesthetic:**
  - Pure white (`#FFFFFF`) canvas, `Urbanist` Light + Bold contrast headings (*"Websites & QR Apps that **bring clients.**"*), subtle Mint-Green accent glow (`#10B981`), interactive 3D Glass Cube / 3D Tilt Preview Cards, and **Floating Bottom Pill Dock** (`Home · Demos · Pricing · FAQ · Contact`) with active mint-green indicator dot.
- **Gobo-Inspired Numbered Showcase Index (`01`–`06`):**
  - Clean numbered index of our 6 QR Micro-Web-App & Website archetypes (`01 Hotel QR Menu`, `02 Clinic Token Pass`, `03 Salon & Gym Booking`, `04 Coaching Admission`, `05 MIDC Digital Catalog`, `06 Real Estate Showcase`) with category filter pills.
- **Interactive 2-Tab Pricing Section:**
  - Exact 13-service Local Impulse-Buy Rate Card synced with `src/core/pricingCatalog.ts` (`Managed Live + ₹299/mo Care` vs `One-Time HTML Only`) + Market vs Our Price comparison.
- **Safe Contact Section (Janeb-Style Pill Form — Option 1):**
  - Headline: *"Got an idea? **Let's talk**"*
  - Clean **Safe Callback / Free Preview Pill Form** (Business Name, Client Phone or Email, Service Selector, Optional Note) with inline validation and instant confirmation message (zero personal owner phone leaked; supports optional Cloudflare `/lead-intake` endpoint or safe `mailto:` handoff).
- **Dark Rounded Footer (Janeb + Gobo Hybrid):**
  - Rounded `#0B0D10` dark card with subtle mint-green radial/dotted glow in the top-right corner, Business Email only, clean menu links, `Back to top ↑`, and a live **`Pune, India · Live IST`** clock!

---

## 4. Fix Ephemeral Cloud Pulse Training Academy Bug
1. In `.github/workflows/corpos-cloud-pulse.yml`:
   - Add `CORPOS_CLOUD_EPHEMERAL: "1"` under the `run-agency --once` step's `env:`.
2. In `src/business/agencyPipeline.ts` (and `cli.mjs` `run-agency --once` `--skip-academy` flag):
   - When `process.env.CORPOS_CLOUD_EPHEMERAL === '1'` or `skipAcademy === true`, skip scheduled Training Academy execution (`academyTrained = 0`, `academySkippedReason = 'EPHEMERAL_CLOUD_RUNNER'`) so ephemeral GitHub Actions runners NEVER send un-approvable Telegram SOP cards that disappear when the runner exits.
   - Keep existing Test #122 (`runAgencyOnce()` at 21:05 IST when NOT ephemeral) passing 100%!

---

## 5. Add Hermetic Automated Tests (`tests/corpos.test.mjs`)
Append **Test 143** and **Test 144** to `tests/corpos.test.mjs`:
- **Test 143:** `Part 10B Framer-Grade 3D Design DNA Studio (designDnaCatalog.ts): ships 24 curated styles across 8 service verticals, selects distinct styles per niche/override, embeds pure-HTML 3D motion with reduced-motion + low-memory mobile Auto-Lite guard passing Zoya 100/100 QA, and CLI 'studio styles' executes hermetically.`
- **Test 144:** `Part 10B Public Agency Showcase Safe Contact (Janeb+Gobo Hybrid) & Ephemeral Cloud Pulse Academy Guard: verifies public/agency.html exposes ZERO personal phone numbers, includes Safe Pill Callback Form + Floating Bottom Dock + Numbered Demo Index + Pune IST Clock + all 13 synced services passing Zoya 100/100 QA, and verifies CORPOS_CLOUD_EPHEMERAL=1 skips ephemeral Academy runs in runAgencyOnce() and is configured in .github/workflows/corpos-cloud-pulse.yml.`

---

## VERIFICATION CHECKLIST
1. Run `npm test` — ALL **144 / 144** tests must pass with `0` failures and `0` live network calls.
2. Verify `git status` has zero untracked temp files or secrets.
3. Commit cleanly and push to `main`.
