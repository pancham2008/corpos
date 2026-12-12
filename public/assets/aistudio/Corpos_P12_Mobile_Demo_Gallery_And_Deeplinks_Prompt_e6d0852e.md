# CorpOS v4.16.0 — Part 12: Mobile-First Instant Niche Picker + 6 Live Interactive 3D Demos (`public/demos/*.html`) + Deep-Linked WhatsApp/Email Outreach

You are executing **Part 12** of the CorpOS v4.16.0 upgrade (pure Node.js ESM built-ins, zero external npm dependencies, 100% hermetic `npm test`, zero secrets in SQLite or Git).

## OBJECTIVE
Turn `public/agency.html` into an ultra-fast, **mobile-first local SMB conversion machine** with **6 real, live, interactive 3D demo websites** hosted free on GitHub Pages (`public/demos/*.html`) and wire **niche-targeted deep-links** (`?niche=hotel`, `?niche=clinic`, etc.) directly into **Meera's WhatsApp (`wa.me`) and Email outreach** so every local client lands straight on their own industry's live interactive demo!

---

## 1. Create 6 Standalone Interactive Demo Pages in `public/demos/`
Build 6 crisp, mobile-first, 3D-styled, zero-dependency HTML/CSS/JS demo websites (served automatically alongside `public/agency.html` on GitHub Pages):

1. **`public/demos/hotel-qr-menu.html`** — *Spice Courtyard, Pune*
   - Style: `OBSIIDIAN` Dark Luxury Fine-Dine + Sticky Veg/Non-Veg Category Filters + Anti-Tamper Table Badge (`Table T05 · Signed`) + Interactive Dish Order Cart with live INR total.
2. **`public/demos/clinic-qr-token.html`** — *Althea Dental & Skin Care, Pimpri*
   - Style: `Althea` Calm Clinical-Luxury Light 3D + Doctor Credentials + Transparent Fee Guide (`From ₹...`) + Interactive Zero-Wait Token Booking form (shows live token confirmation).
3. **`public/demos/salon-gym-booking.html`** — *IronPulse Fitness & Studio, Wakad*
   - Style: `Fit 3D Kinetic` Dark Asymmetric + Interactive Service/Membership Rate Card + Slot/Batch Booking selector.
4. **`public/demos/coaching-admission.html`** — *Apex Science Academy, Pune*
   - Style: `CourseTake` Interactive 6-Module Syllabus Tabs + Topper Results Proof + Free Demo Class Pass Generator.
5. **`public/demos/midc-catalog.html`** — *Bhosari Precision Components (MIDC)*
   - Style: `Datum` Technical Blueprint Ruled Grid + Spec Table + Multi-Product Bulk Quote Cart with live quantity/RFQ summary.
6. **`public/demos/realestate-showcase.html`** — *Skyline Greens, Wakad*
   - Style: `Forma` Architectural Editorial + Interactive 2/3 BHK Floor Plan Selector + Working **Live Home Loan EMI Calculator** (Principal, Rate, Tenure sliders -> live monthly ₹ EMI).

**Strict Rules for ALL 6 Demo Pages:**
- Top sticky slim Studio Banner: `← Back to Studio` (`href="../agency.html"`) + `Get This For Your Business →` (`href="../agency.html?niche=<slug>#inquiry"`).
- **ZERO personal owner phone numbers**, zero fake `hello@corpos.studio` emails, zero secrets, zero external npm dependencies.
- Pure CSS 3D / subtle interactive motion respecting `@media (prefers-reduced-motion: reduce)` and mobile-first touch targets (44px+ buttons).
- Every demo page must pass **Zoya QA** cleanly (valid HTML5, compilable JS, zero broken links, zero horizontal overflow).

---

## 2. Upgrade & Polish `public/agency.html` (Mobile-First + Quick Polish)
Update `public/agency.html` while keeping **100% compatibility with Tests #138 and #144** (all 13 synced services, 2-tab pricing toggle, zero personal phone numbers, Zoya 100/100 QA):

1. **Real Studio Email:** Replace EVERY occurrence of `hello@corpos.studio` (visible text, `mailto:` links, and Safe Contact Form mailto fallback) with **`praduman.studio@gmail.com`**. Keep ZERO personal phone numbers, `tel:`, or `wa.me` links anywhere on the page.
2. **Above-the-Fold Mobile Quick Business Picker ("Pick Your Business — Instant Preview"):**
   - Right inside/below the Hero (immediately visible on mobile without scrolling!), render 7 thumb-friendly icon chips:
     `🍽️ Hotel / Cafe`, `🏥 Clinic / Dental`, `💇 Salon / Gym`, `🎓 Coaching`, `🏭 MIDC / Shop`, `🏠 Real Estate`, `🌐 Business Website`.
   - Tapping any chip immediately filters & highlights that niche's demo card, pre-selects that service in the quote form, and shows a quick `Open Live Demo →` button!
3. **Smart URL Deep-Link Handler (`?niche=hotel|clinic|salon|coaching|midc|realestate|website`):**
   - On page load, read `URLSearchParams(window.location.search).get('niche')`.
   - If matched, auto-activate that niche's Quick Picker chip + Demo Filter, pre-select the matching service in `#inquiry`, and show a clean personalized banner (e.g., *"Viewing Live Demo & Pricing for Hotel / Restaurant"* with a 1-tap `Open Live Demo →` link directly to `./demos/hotel-qr-menu.html`).
4. **Demo Cards Polish (01–06):**
   - Remove the duplicate `01 `..`06 ` prefix from card headings (keep only the top mint-green badge `01`..`06`, clean titles: `Hotel QR Menu`, `Clinic Token Pass`, `Salon & Gym Booking`, `Coaching Admission`, `MIDC Digital Catalog`, `Real Estate Showcase`).
   - Give each card **2 clear actions**:
     - Primary button: **`Live Preview →`** (`href="./demos/<demo-file>.html"`) opening the real interactive demo!
     - Secondary button: **`Select This Plan`** (pre-selects the service in `#inquiry` and scrolls smoothly to the quote form).
5. **Floating Bottom Dock Scroll-Spy:**
   - Add an `IntersectionObserver` so the `.is-active` mint-green dot in the Floating Bottom Dock updates automatically as the user scrolls through `#top`, `#demos`, `#rate-card`, `#faq`, and `#inquiry`.

---

## 3. Wire Targeted Niche Deep-Links into WhatsApp & Email Outreach
Update `src/agency/omnichannelOutreach.ts` (and `src/business/agencyPipeline.ts` / Meera outreach helpers):
- Export `buildTargetedAgencyShowcaseUrl(nicheOrServiceId?: string | null): string`:
  - Maps keywords / service IDs to canonical `?niche=` slugs:
    - hotel/restaurant/cafe/dhaba/hotel_qr_menu -> `https://pancham2008.github.io/corpos/agency.html?niche=hotel`
    - clinic/dental/doctor/lab/clinic_qr_token -> `https://pancham2008.github.io/corpos/agency.html?niche=clinic`
    - salon/spa/gym/fitness/turf/salon_gym_qr_booking -> `https://pancham2008.github.io/corpos/agency.html?niche=salon`
    - coaching/class/academy/coaching_qr_admission -> `https://pancham2008.github.io/corpos/agency.html?niche=coaching`
    - midc/factory/manufacturing/shop/midc_qr_catalog -> `https://pancham2008.github.io/corpos/agency.html?niche=midc`
    - real estate/builder/flat/property/realestate_qr_showcase -> `https://pancham2008.github.io/corpos/agency.html?niche=realestate`
    - default -> `https://pancham2008.github.io/corpos/agency.html`
- Inject this targeted deep-link automatically into:
  - **WhatsApp (`wa.me`) outreach text** (`PHONE_WHATSAPP_DUAL` & `SOCIAL_DM_HANDOFF`),
  - **30-second Calling Script** (so Owner knows which exact demo link to send right after the call), and
  - **Cold Email / Follow-Up outreach drafts** (keeping word count crisp and human-tone!).

---

## 4. Add Hermetic Automated Tests (`tests/corpos.test.mjs`)
Append **Test 147** and **Test 148** to `tests/corpos.test.mjs`:
- **Test 147:** `Part 12 Live Interactive Demo Gallery (6 public/demos/*.html) & Mobile-First agency.html Polish: verifies all 6 demo HTML files exist, contain interactive widgets (Cart, Token Booking, Slot Booking, Syllabus Tabs, Bulk Quote, EMI Calculator) and Back-to-Studio links with zero personal phone/secret leaks, and verifies public/agency.html uses praduman.studio@gmail.com (zero hello@corpos.studio), has Quick Business Picker + ?niche= deep-link handler + IntersectionObserver scroll-spy + valid links to all 6 demos passing Zoya 100/100 QA.`
- **Test 148:** `Part 12 Targeted Niche Deep-Links in WhatsApp & Email Outreach: verifies buildTargetedAgencyShowcaseUrl() maps all 6 niches cleanly to ?niche= deep-links and automatically embeds them in Meera WhatsApp wa.me drafts, call scripts, and email outreach with zero secret leakage.`

---

## VERIFICATION CHECKLIST
1. Run `npm test` — ALL **148 / 148** tests must pass with `0` failures and `0` live network calls.
2. Verify `git status` has zero untracked temp files or secrets.
3. Commit cleanly and push to `main`.
