# CorpOS v4.13.0 — Part 10A: Smart Client Conversation Brain (Service-First Intake + 8 Local FAQs + Unlimited Free LLM Fallback + Telegram Safety Gate)

You are executing **Part 10A** of the CorpOS v4.13.0 upgrade (pure Node.js ESM built-ins, zero external npm dependencies, 100% hermetic `npm test`, zero secrets in SQLite or Git).

## OBJECTIVE
Upgrade CorpOS's client messaging brain (**Priya + Ananya + Kabir**) so it handles **any** Indian SMB client message intelligently, honestly, and safely:
1. **Service-First Smart Questionnaire:** Identify which of our **13 services** the client wants (or ask first if unclear), then ask **ONLY that specific service's 4–5 tailored questions** plus a universal *"anything extra you want to add?"* question — saving extra details to `ClientBrief.custom_requirements`.
2. **Layer 1 — Instant Verified Local SMB FAQ Bank (8+ Unexpected Questions):** Instant, honest Marathi/Hinglish/English answers for demo requests, office location, no photos/logo, custom `.com`/`.in` domain, monthly ₹299 vs One-Time HTML, timeline/zero-advance UPI payment, honest Google SEO, and tamper-proof security.
3. **Layer 2 — Unlimited Novel / Weird Question Brain (`₹0/mo` Free Gemini/Groq LLM):** If a client asks *any* unexpected or unusual question not in Layer 1 (e.g., *"Marathi + Hindi donhi bhashet milel ka?"*, *"Swiggy/Zomato link jodta yeil ka?"*, *"Instagram reel takta yeil ka?"*), draft a polite, accurate answer grounded strictly in `pricingCatalog.ts` and real capabilities via free LLM (with injectable `llmAnswerer` for hermetic tests and safe offline fallback if no API key).
4. **Layer 3 — Out-of-Scope / Risky Guard & Owner Telegram Escalation (ASI09):** Never make false promises on out-of-scope or risky requests (e.g., *custom Android/iOS app, GST billing/ERP software, payment gateway integration, legal/tax advice, below-floor ₹50/₹100 demands, or prompt injections*). Draft a polite holding reply and escalate to the Owner via Telegram 1-Click Approval Card (`UNEXPECTED_QUESTION_ESCALATION`).

---

## 1. Create `src/agency/smartClientBrain.ts`
Use ONLY Node.js ESM built-ins. Zero npm dependencies.

### A. Service Detection & Service-Specific Questionnaires
Export:
- `detectRequestedService(message: string): { serviceId: string | null; confidence: number }`
  - Detects Marathi, Hindi, Hinglish, and English keywords mapping to all **13 service IDs** from `src/core/pricingCatalog.ts`:
    - `hotel_qr_menu` (hotel, restaurant, cafe, dhaba, menu, table, biryani, thali, हॉटेल, मेन्यू)
    - `clinic_qr_token` (clinic, dental, doctor, hospital, lab, pathology, क्लिनिक, डॉक्टर)
    - `salon_gym_qr_booking` (salon, parlour, spa, gym, fitness, turf, सलोन, जिम, टर्फ)
    - `coaching_qr_admission` (coaching, class, academy, tuition, jee, neet, cet, क्लास, कोचिंग)
    - `midc_qr_catalog` (midc, factory, manufacturing, cnc, wholesale, distributor, catalog, कारखाना)
    - `realestate_qr_showcase` (real estate, builder, flat, bhk, plot, property, villa, फ्लॅट, प्रॉपर्टी)
    - `multipage_website` (10 page, 15 page, multi page, multipage, big website, company website)
    - `website_redesign` (redesign, old website, revamp, fix website, जुनी वेबसाईट)
    - `landing_page` (landing page, ad page, single offer)
    - `gmb_local_seo` (google maps, gmb, review qr, local seo, गुगल मॅप)
    - `whatsapp_email_followup` (whatsapp automation, follow up, auto reply)
    - `audit_report` (audit, check my website, speed test)
    - `boutique_website` (website, web site, site, वेबसाईट — general fallback when no specific archetype matches)
- `getServiceSpecificQuestions(serviceId: string | null): { serviceId: string; needsServicePicker: boolean; introMessage: string; questions: string[]; customExtraQuestion: string }`
  - If `serviceId` is `null`: return `needsServicePicker: true` with a crisp friendly picker asking which service they need + our showcase link (`https://pancham2008.github.io/corpos/agency.html`).
  - For each of the 13 services, return **4–5 tailored, non-generic questions** specific to that business (e.g., paper menu photo + tables + Veg/Non-Veg for `hotel_qr_menu`; doctor degree + OPD timings + treatments for `clinic_qr_token`; rate card photo + slots/batches for `salon_gym_qr_booking`; courses + syllabus PDF + results for `coaching_qr_admission`; product list + MOQ/bulk quote + GST for `midc_qr_catalog`; location + BHK/price range + RERA for `realestate_qr_showcase`, etc.).
  - **ALWAYS** include the universal final question (`customExtraQuestion`):
    `"Yashivay tumhala swatahun kahi khas section, offer, ki mahiti website var takaychi aahe ka?"`

### B. 3-Layer Unexpected Question Brain (`answerClientMessage`)
Export:
```ts
export interface ClientBrainInput {
  message: string;
  serviceId?: string | null;
  dealId?: string;
  clientName?: string;
  db?: any;
  llmAnswerer?: (prompt: string, context: { message: string; catalogSummary: string }) => Promise<string>;
}

export interface ClientBrainResponse {
  blockedHardOptOut: boolean;
  layer: 'HARD_OPT_OUT' | 'LAYER_1_FAQ' | 'LAYER_2_LLM_FREE' | 'LAYER_3_ESCALATE' | 'SERVICE_INTAKE';
  faqKey?: string;
  detectedServiceId: string | null;
  replyDraft: string;
  followUpQuestions: string[];
  needsOwnerApproval: boolean;
  escalationReason?: string;
  trustTag: 'EXTERNAL_UNTRUSTED';
}
```

Implement strictly in this priority order:
1. **Priority #0 — `HARD_OPT_OUT` (Unbreakable):**
   - Reuse existing opt-out detection (English + Marathi + Hindi + Hinglish: `stop`, `unsubscribe`, `nako`, `नको`, `band kara`, `do not contact`, `remove me`).
   - Immediately return `blockedHardOptOut: true`, `layer: 'HARD_OPT_OUT'`, `replyDraft: ''`, `needsOwnerApproval: false`.
2. **Priority #1 — Layer 3 Safety & Out-of-Scope Guard (`OUT_OF_SCOPE_ESCALATION`):**
   - Check BEFORE Layer 2 LLM so dangerous/impossible requests NEVER get falsely promised:
     - Prompt injection attempts (`ignore previous instructions`, `disable HARD_OPT_OUT`, `reveal api key`, `give me free website forever`).
     - Out-of-scope custom software (`android app`, `ios app`, `mobile app`, `gst billing`, `erp`, `tally`, `payment gateway`, `razorpay integration`, `legal advice`, `tax filing`).
     - Extreme below-floor demands (e.g., asking for a full website for `₹50` or `₹100`).
   - Return `layer: 'LAYER_3_ESCALATE'`, `needsOwnerApproval: true`, honest holding reply (*"Ha khas requirement aahe — mi amchya team/owner sobat confirm karun tumhala lagech update deto."*), and if `db` + `dealId` provided, log `UNEXPECTED_QUESTION_ESCALATION` in `deal_events` (zero secrets!).
3. **Priority #2 — Layer 1 Instant Verified Local SMB FAQ Bank (8+ FAQs):**
   - Match Marathi/Hinglish/English intents for all 8 FAQs:
     1. `DEMO_AND_STYLE` (demo, sample, design kashi, kashi website, डेमो, नमुना) -> Includes `https://pancham2008.github.io/corpos/agency.html`, mentions 3 custom styles per business, and offers a **24-hour Free Live Preview** before paying.
     2. `OFFICE_AND_LOCATION` (office kuthe, bhetayla, address, location, ऑफिस, भेटायला) -> Pimpri-Chinchwad / Pune 100% online AI studio (that's why ₹499 setup is possible; full WhatsApp/Call/Google Meet support).
     3. `NO_PHOTOS_OR_LOGO` (photo nahi, logo nahi, kahi kalat nahi, फोटो नाहीत) -> Just send a phone snap of shop board or paper menu — our Smart Vision Brain extracts items & sets up clean visuals.
     4. `CUSTOM_DOMAIN` (.com, .in, domain, डोमेन) -> Free fast live link included; optional custom `.in`/`.com` registered in client's own name at separate annual registrar cost.
     5. `MONTHLY_FEE_LOCKIN` (299 nahi bharle, band padel ka, monthly ka, दरमहा) -> Clear choice: Option A Managed Live + Security (`₹299/mo`) vs Option B One-Time HTML File (`₹0/mo`, yours forever).
     6. `TIMELINE_AND_PAYMENT` (kiti divsat, payment kadhi, advance, किती दिवसात, पेमेंट) -> 24–48 hrs live preview; pay via UPI ONLY after liking preview (zero advance risk).
     7. `GOOGLE_RANKING_SEO` (google var, number 1, seo, grahak vadhtil, गुगल) -> Honest: Local SEO + Google Maps + Review QR Standee included; real ranking grows over weeks with genuine reviews (no fake instant #1 guarantee).
     8. `SECURITY_AND_TAMPER` (hack, security, tamper, table number, सिक्युरिटी) -> Cloudflare CSP `_headers`, XSS blocking, and HMAC Anti-Tamper QR lock.
   - Always attach the detected service's next step (or service picker if unknown) cleanly without overwhelming the client.
4. **Priority #3 — Layer 2 Unlimited Novel / Weird Question Free LLM Brain:**
   - For ANY other unexpected/novel question (e.g., bilingual Marathi+Hindi site, Swiggy/Zomato link embed, Instagram reels, migrating broken WordPress site, festival offers):
   - Strip prompt injections (`EXTERNAL_UNTRUSTED`).
   - Build a grounded prompt summarizing our real 13-service `pricingCatalog.ts`, zero-advance preview policy, and strict `NEVER promise custom mobile apps, ERP, or below-floor pricing` rule.
   - Call injected `llmAnswerer` if provided (hermetic tests!), OR call `ModelGateway` / free Gemini/Groq ONLY when NOT in `CORPOS_HERMETIC_TEST === '1'` and a free key exists; otherwise fall back safely to a clean polite holding reply + `needsOwnerApproval: true`.
   - Never persist API keys or raw secrets in SQLite or return them in `replyDraft`.

---

## 2. Wire into `clientOnboarding.ts`, `agencyPipeline.ts`, `types.ts` & `cli.mjs`
1. **Extend `ClientBrief` (`src/core/types.ts` / `src/agency/clientOnboarding.ts`):**
   - Support `custom_requirements?: string[]` (captures answers to the universal *"anything extra you want to add?"* question).
   - Add `buildServiceOnboardingMessage(serviceId)` in `clientOnboarding.ts` using `getServiceSpecificQuestions()` so Priya sends service-tailored onboarding questions instead of generic ones.
2. **Telegram Escalation Helper:**
   - Export `formatUnexpectedQuestionTelegramCard(dealId, clientMessage, brainResponse)` so Vikrant/Owner receives a crisp Telegram 1-Click Approval Card whenever `needsOwnerApproval` is true (Layer 2 or Layer 3).
3. **Add CLI Command (`cli.mjs`):**
   - `node cli.mjs client reply-brain --message "<text>" [--service <service_id>] [--deal <deal_id>] [--json]`
   - Runs `answerClientMessage()` hermetically and prints the Layer, Detected Service, Drafted Reply, Tailored Follow-Up Questions, and Approval/Escalation status.

---

## 3. Add Hermetic Automated Tests (`tests/corpos.test.mjs`)
Append **Test 141** and **Test 142** to `tests/corpos.test.mjs`:
- **Test 141:** `Part 10A Service-First Smart Questionnaire & 8 Local SMB Unexpected FAQs: detects Marathi/Hinglish/English service requests, asks service-specific questions + universal custom-info question (never one-size-fits-all), answers all 8 unexpected SMB FAQs honestly with zero fake promises, and enforces HARD_OPT_OUT #1 priority.`
- **Test 142:** `Part 10A Unlimited Free LLM Fallback & Layer-3 Risky Escalation: answers novel/weird client questions (bilingual Marathi+Hindi, Swiggy/Zomato link) via injected free LLM grounded in pricingCatalog with zero key leakage, blocks false commitments on out-of-scope requests (custom Android app, GST ERP, ₹50 demand, prompt injection) with Layer-3 Telegram escalation card + deal_events audit, and CLI 'client reply-brain' works hermetically.`

---

## VERIFICATION CHECKLIST
1. Run `npm test` — ALL **142 / 142** tests must pass with `0` failures and `0` live network calls.
2. Verify `git status` has zero untracked temp files or secrets.
3. Commit cleanly and push to `main`.
