# ATSFy Sales Agent

ATSFy's AI-assisted sales and lead-management workspace. Public sales conversations are powered by Google Gemini; private CRM data is stored in a dedicated Supabase project; Vercel hosts the application and server-side APIs.

## Public assistant
- Qualifies enquiries for websites, e-commerce, mobile apps, AI chatbots and business automation.
- Responds in English, Hindi and Bengali.
- Uses indicative pricing only; all scope, price and delivery commitments require ATSFy confirmation.
- Offers a consent-based enquiry form and a manual WhatsApp hand-off.
- Does not send automated outbound messages.

## Private sales workspace

Open `/admin.html` and sign in with an administrator account.

- **Overview:** pipeline totals, stage distribution, recent leads and pending follow-ups.
- **Lead pipeline:** search and filter prospects, review contact and requirement details, view a transparent completeness score, update stages, set next follow-up dates and maintain internal notes.
- **Activity timeline:** log notes, calls, email discussions, WhatsApp discussions and meetings.
- **Follow-up planner:** create dated tasks with internal briefs or draft messages; tasks require an administrator's explicit approval.
- **Proposal desk:** create INR proposal drafts with scope and indicative price ranges; review and approve or reject them.
- **Sales learning:** generate aggregate pipeline, qualification and sector insights. Insights remain proposed until an administrator approves them; approved insights can guide future assistant conversations. The rules-based scoring and insight summaries are prioritisation aids, not predictions or guarantees.
- **Conversation context:** visitors may separately opt in to saving their recent chat transcript with an enquiry. Transcript storage is optional and not enabled by the contact-consent checkbox alone.
- **Approval boundary:** approving a task or proposal records an internal decision only. It does not send a message, issue a quote, or create a customer commitment.
- **WhatsApp reply:** an administrator can send a free-form reply only when the latest inbound WhatsApp message is within the 24-hour customer-service window. Outside that window, an approved message template is required.
- **WhatsApp inbound:** the signed webhook validates Meta's `X-Hub-Signature-256`, deduplicates provider message IDs, creates/updates a lead and records inbound activity. The customer-service window timestamp is stored on the lead.

## Product catalogue, booking and payments

- `/admin-commerce.html` is the admin-only catalogue and booking workspace, linked directly from each CRM lead drawer.
- Existing 99 service/product tiers are seeded into `sales_catalogue`; admins can edit prices, descriptions, inclusions, GST, visibility and booking settings.
- Customer booking is disabled by default for every imported offer. An administrator must explicitly enable it and choose full payment, a fixed advance or a percentage advance.
- Salespeople can generate lead-attributed booking links from the CRM. Consented website enquiries can also create a booking link from the public assistant catalogue.
- `/book.html` displays the selected offer, configured GST and balance, and opens Razorpay Checkout.
- Razorpay Orders are created server-side. Checkout signatures and payment/order status are verified server-side; only captured payments update the ledger.
- `sales_bookings`, `sales_payments` and `sales_payment_events` track booking value, collected amount, balance and idempotent webhook processing. Payment recording is atomic.
- Configure the Razorpay webhook for `payment.captured` and `order.paid` at `/api/razorpay/webhook`. Use the webhook secret separately from the API key secret.
- Commerce API paths are rewritten to a single `/api/commerce` function to stay within the Vercel Hobby 12-function limit.

## Backend

- Dedicated Supabase project: `atsfy-sales-agent` (Mumbai region).
- Tables: `leads`, `conversations`, `lead_activities`, `followup_tasks`, `proposals`, `agent_insights`, and `agent_runs`.
- Row-level security is enabled. Authenticated access is restricted to users whose trusted `app_metadata.role` is `admin`.
- Public lead intake runs server-side with the Supabase service key. The service key must never be exposed in browser code.
- Admin reads and updates use the signed-in user's JWT and RLS.
- Lead completeness score is calculated from the presence of company, industry, location, requirement, budget, timeline and contact fields; it is not an AI score.
- Stage changes and meaningful contact activities are added to the lead activity history.
- `POST /api/admin/workspace` creates activities, follow-up tasks and proposal drafts; `GET` loads the workspace; `PATCH` updates approved CRM fields.
- The SQL migrations in `supabase/migrations` document the schema and hardening.

## Required Vercel environment variables

- `GEMINI_API_KEY` — server-side Gemini key. Use a newly rotated key; never reuse an exposed key.
- `SUPABASE_URL` — dedicated project URL.
- `SUPABASE_ANON_KEY` — publishable/anon key used with authenticated admin JWTs.
- `SUPABASE_SERVICE_ROLE_KEY` — server-side only, used for public lead intake, booking links, payment records and signed webhook processing. Never use this in frontend code.
- `RAZORPAY_KEY_ID` — Razorpay test/live key ID; only the public key ID is returned to Checkout.
- `RAZORPAY_KEY_SECRET` — Razorpay API secret; server-side only, never expose in browser code.
- `RAZORPAY_WEBHOOK_SECRET` — independent secret configured in the Razorpay webhook settings.
- `WHATSAPP_API_VERSION` — configured Meta Graph API version, for example the version shown in your Meta app.
- `WHATSAPP_PHONE_NUMBER_ID` — API phone-number ID for the connected WhatsApp number.
- `WHATSAPP_ACCESS_TOKEN` — server-side token with WhatsApp messaging permissions.
- `WHATSAPP_VERIFY_TOKEN` — private random string used to verify the webhook subscription.
- `WHATSAPP_APP_SECRET` — Meta app secret used to validate webhook signatures.

Keep Supabase and Razorpay variables scoped to the feature branch Preview environment until the application has passed review. Use Razorpay Test Mode first. Do not commit secrets or paste them into chat.

## Production readiness gates

Before enabling the new CRM in Production:
1. Configure a distributed abuse-control layer (for example, Cloudflare Turnstile plus server-side verification, or suitable Vercel Firewall rate limits) for public chat and lead intake.
2. Confirm the administrator has a verified Supabase Auth account and trusted `app_metadata.role = admin`.
3. Test lead intake, workspace login, lead updates, activities, follow-up creation/approval, proposal drafts, catalogue editing, booking creation, Razorpay test payments, webhook verification and RLS in Preview.
4. Review privacy/retention language before storing conversation transcripts or other personal data.
5. Apply `supabase/migrations/20261101000000_whatsapp_coexistence.sql` to the dedicated Supabase project before enabling WhatsApp code.
6. Complete Meta/BSP WhatsApp Coexistence onboarding for the existing WhatsApp Business app number; confirm eligibility and preserve mobile-app access.
7. Configure the WhatsApp environment variables above in Vercel Preview first, subscribe `https://<preview-domain>/api/whatsapp/webhook` to the `messages` webhook field, and test inbound delivery and signature validation.
8. Submit and obtain approval for any required message templates before enabling proactive messages outside the 24-hour window.
9. Keep automated campaigns, scheduled follow-ups and customer quote delivery disabled until separately approved and tested.
10. Review the feature branch and explicitly approve any merge or Production deployment.

## Deployment

The connected Vercel project creates Preview deployments from feature branches. Changes pushed to `main` deploy to Production; do not merge this feature branch without explicit approval.

## Local development

Use Vercel CLI (`vercel dev`) after securely configuring the required environment variables locally.

## Reliability tests

Run the built-in API validation suite with Node.js 20 or later:

```bash
npm test
```

The suite checks origin rejection, malformed and oversized chat history, server-owned system instructions, and retryable provider throttling. GitHub Actions runs the suite on pull requests and pushes to `main`.
