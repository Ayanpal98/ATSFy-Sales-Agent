const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");

test("commerce routes share one Vercel function and stay within Hobby limit", () => {
  const config = JSON.parse(read("vercel.json"));
  const routes = new Map(config.rewrites.map(x => [x.source, x.destination]));
  assert.equal(routes.get("/api/catalogue"), "/api/commerce?route=catalogue");
  assert.equal(routes.get("/api/admin/catalogue"), "/api/commerce?route=admin-catalogue");
  assert.equal(routes.get("/api/admin/bookings"), "/api/commerce?route=admin-bookings");
  assert.equal(routes.get("/api/bookings/link"), "/api/commerce?route=booking-link");
  assert.equal(routes.get("/api/bookings"), "/api/commerce?route=bookings");
  assert.equal(routes.get("/api/razorpay/verify"), "/api/commerce?route=razorpay-verify");
  assert.equal(routes.get("/api/razorpay/webhook"), "/api/commerce?route=razorpay-webhook");
  const apiFiles = fs.readdirSync(path.join(root, "api"), { recursive: true }).filter(x => String(x).endsWith(".js"));
  assert.ok(apiFiles.length <= 12, "Vercel Hobby supports at most 12 API functions");
});

test("commerce dispatcher preserves raw webhook body and dispatches all routes", () => {
  const source = read("api/commerce.js");
  for (const route of ["catalogue", "admin-catalogue", "admin-bookings", "bookings", "booking-link", "razorpay-verify", "razorpay-webhook"]) {
    assert.ok(source.includes(route), "missing dispatcher route: " + route);
  }
  assert.match(source, /bodyParser:\s*false/);
  assert.match(source, /req\.rawBody\s*=\s*Buffer\.concat/);
});

test("booking defaults require explicit admin activation", () => {
  const migration = read("supabase/migrations/20261210101311_sales_catalogue_bookings_payments.sql");
  assert.match(migration, /booking_enabled boolean not null default false/);
  assert.match(migration, /'INR',18,false,'full',NULL,true/);
  assert.match(migration, /alter table public\.sales_catalogue enable row level security/);
  assert.match(migration, /ATSFY admins manage sales catalogue/);
});

test("captured payments are idempotent and atomically credited", () => {
  const migration = read("supabase/migrations/20261210101331_sales_payment_atomic_recording.sql");
  assert.match(migration, /on conflict\(provider_payment_id\) do nothing/);
  assert.match(migration, /for update/);
  assert.match(migration, /amount_paid=amount_paid\+p_amount/);
  const verify = read("lib/commerce/razorpay-verify.js");
  const webhook = read("lib/commerce/razorpay-webhook.js");
  assert.match(verify, /timingSafeEqual/);
  assert.match(verify, /payment\.status!==\"captured\"/);
  assert.match(webhook, /x-razorpay-signature/);
  assert.match(webhook, /record_sales_payment/);
});

test("admin and customer booking pages expose required workflows", () => {
  const admin = read("admin-commerce.html");
  const customer = read("book.html");
  assert.match(admin, /\/api\/admin\/catalogue/);
  assert.match(admin, /\/api\/admin\/bookings/);
  assert.match(admin, /data-tab=\"booking\"/);
  assert.match(admin, /wa\.me/);
  assert.match(customer, /checkout\.razorpay\.com/);
  assert.match(customer, /\/api\/razorpay\/verify/);
  assert.match(customer, /Pay full amount/);
});
