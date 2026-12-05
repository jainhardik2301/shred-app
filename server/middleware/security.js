// Supabase Auth verifies the access token against the configured project.
export function createAuthMiddleware({ url, key, fetchImpl = globalThis.fetch }) {
  if (!url || !key) throw new Error("Missing SUPABASE_URL or SUPABASE_PUBLISHABLE_KEY.");
  const base = new URL(url);
  if (base.protocol !== "https:" || base.username || base.password || base.pathname !== "/" || base.search || base.hash) {
    throw new Error("SUPABASE_URL must be an HTTPS project origin.");
  }
  const endpoint = new URL("/auth/v1/user", base).href;
  return async function requireAuth(req, res, next) {
    const token = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i.exec(req.get("authorization") || "")?.[1];
    if (!token || token.length > 8192) {
      return res.status(401).json({ error: "Please sign in to use SHRED AI." });
    }
    try {
      const result = await fetchImpl(endpoint, {
        headers: { apikey: key, Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(8000), redirect: "error", cache: "no-store",
      });
      if ([400, 401, 403].includes(result.status)) {
        return res.status(401).json({ error: "Session invalid or expired. Please sign in again." });
      }
      if (!result.ok) return res.status(503).json({ error: "Authentication is temporarily unavailable." });
      const user = await result.json();
      if (!user || typeof user.id !== "string" || !user.id || user.is_anonymous === true || user.role !== "authenticated") {
        return res.status(401).json({ error: "A registered user session is required." });
      }
      req.authUserId = user.id;
    } catch {
      return res.status(503).json({ error: "Authentication is temporarily unavailable." });
    }
    return next();
  };
}

// Fixed windows; counters are process-local and reset after restart.
export function createRateLimiter({ now = Date.now, windowMs = 60_000,
  perUser = 20, global = 60, dailyUser = 200, dailyGlobal = 500 } = {}) {
  let minute = -1, day = -1, minuteTotal = 0, dayTotal = 0;
  const minuteUsers = new Map(), dayUsers = new Map();
  return function limit(req, res, next) {
    if (!req.authUserId) return res.status(401).json({ error: "Authentication required." });
    const t = now(), m = Math.floor(t / windowMs), d = Math.floor(t / 86_400_000);
    if (minute !== m) { minute = m; minuteTotal = 0; minuteUsers.clear(); }
    if (day !== d) { day = d; dayTotal = 0; dayUsers.clear(); }
    const id = req.authUserId, mu = minuteUsers.get(id) || 0, du = dayUsers.get(id) || 0;
    const dailyExceeded = dayTotal >= dailyGlobal || du >= dailyUser;
    if (dailyExceeded || minuteTotal >= global || mu >= perUser) {
      const end = dailyExceeded ? (d + 1) * 86_400_000 : (m + 1) * windowMs;
      res.set("Retry-After", String(Math.max(1, Math.ceil((end - t) / 1000))));
      return res.status(429).json({ error: "AI request limit reached. Please try again later." });
    }
    minuteTotal++; dayTotal++; minuteUsers.set(id, mu + 1); dayUsers.set(id, du + 1);
    return next();
  };
}

const object = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const nonempty = (x) => object(x) && Object.keys(x).length > 0;
const text = (x, max) => typeof x === "string" && x.trim().length > 0 && x.length <= max;
export function validateApiRequest(req, res, next) {
  const path = req.path.replace(/\/+$/, "").toLowerCase();
  let valid = true;
  if (req.method === "GET" && ["/food-search", "/exercise-search"].includes(path)) {
    valid = text(req.query.q, 200);
  } else if (req.method === "POST") {
    if (!req.is("application/json")) return res.status(415).json({ error: "JSON request required." });
    const body = req.body;
    valid = object(body);
    if (valid) {
      if (path === "/coach") valid = text(body.message, 4000) && (body.context == null || object(body.context));
      if (["/workout-plan/generate", "/assessment/generate"].includes(path)) valid = nonempty(body);
      if (path === "/nutrition-plan/generate") valid = nonempty(body.profile) && (body.assessment == null || object(body.assessment));
      if (path === "/daily-coach/generate") valid = nonempty(body.onboardingProfile) && (body.todayProgress == null || object(body.todayProgress));
    }
  }
  if (!valid) return res.status(400).json({ error: "Invalid or missing AI request data." });
  return next();
}

export function safeApiError(label, error) {
  // Never log raw messages, prompts, health data, access tokens or provider responses.
  const status = Number(error?.status ?? error?.statusCode ?? error?.code);
  console.error(label, { status: Number.isInteger(status) && status >= 400 && status <= 599 ? status : "unknown" });
}
