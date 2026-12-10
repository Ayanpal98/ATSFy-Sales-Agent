const handlers = {
  catalogue: require("../lib/commerce/catalogue"),
  "admin-catalogue": require("../lib/commerce/admin-catalogue"),
  "admin-bookings": require("../lib/commerce/admin-bookings"),
  bookings: require("../lib/commerce/bookings"),
  "booking-link": require("../lib/commerce/booking-link"),
  "razorpay-verify": require("../lib/commerce/razorpay-verify"),
  "razorpay-webhook": require("../lib/commerce/razorpay-webhook")
};

function reply(res, status, body) {
  return res.status(status).setHeader("Cache-Control", "no-store").json(body);
}

async function readRawBody(req) {
  if (Buffer.isBuffer(req.rawBody)) return req.rawBody;
  const chunks = [];
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  req.rawBody = Buffer.concat(chunks);
  return req.rawBody;
}

module.exports = async function commerceRouter(req, res) {
  const url = new URL(req.url || "/", "https://atsfy.local");
  const query = Object.fromEntries(url.searchParams.entries());
  req.query = { ...(req.query || {}), ...query };
  const route = String(req.query.route || "");
  const handler = handlers[route];
  if (!handler) return reply(res, 404, { error: "Commerce route not found." });

  if (req.method !== "GET" && req.method !== "HEAD") {
    try {
      const raw = await readRawBody(req);
      if (raw.length > 1024 * 1024) return reply(res, 413, { error: "Request body is too large." });
      if (route === "razorpay-webhook") {
        req.body = undefined;
      } else {
        const text = raw.toString("utf8");
        try { req.body = text ? JSON.parse(text) : {}; }
        catch { return reply(res, 400, { error: "Request body must be valid JSON." }); }
      }
    } catch (error) {
      return reply(res, 400, { error: "Request body could not be read." });
    }
  }

  try {
    return await handler(req, res);
  } catch (error) {
    console.error("Commerce router error:", route, error?.name || "Error");
    return reply(res, 500, { error: "Commerce service is temporarily unavailable." });
  }
};
module.exports.config = { api: { bodyParser: false } };
