import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync } from "node:fs";
import {
  createHash,
  createHmac,
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
  timingSafeEqual,
  randomUUID
} from "node:crypto";
import { DatabaseSync } from "node:sqlite";

const ROOT = dirname(fileURLToPath(import.meta.url));
const SESSION_COOKIE = "clippay_session";
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const RATE_KOBO_PER_VIEW = 50;
const MAX_BODY_BYTES = 16 * 1024;
const PASSWORD_SALT_BYTES = 16;
const PASSWORD_KEY_BYTES = 64;
const PAYSTACK_API = "https://api.paystack.co";

function hash(value) {
  return createHash("sha256").update(value).digest("hex");
}

function json(res, status, value, extraHeaders = {}) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...extraHeaders
  });
  res.end(JSON.stringify(value));
}

function cookie(value, secure) {
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(SESSION_MS / 1000)}${secure ? "; Secure" : ""}`;
}

function readCookie(req, name) {
  const header = req.headers.cookie || "";
  for (const pair of header.split(";")) {
    const separator = pair.indexOf("=");
    if (separator < 0) continue;
    if (pair.slice(0, separator).trim() === name) {
      return decodeURIComponent(pair.slice(separator + 1).trim());
    }
  }
  return "";
}

async function readJson(req) {
  const contentType = req.headers["content-type"] || "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    throw Object.assign(new Error("Expected an application/json request."), { status: 415 });
  }

  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      throw Object.assign(new Error("Request body is too large."), { status: 413 });
    }
    chunks.push(chunk);
  }

  try {
    const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    return value;
  } catch {
    throw Object.assign(new Error("Request body must be a JSON object."), { status: 400 });
  }
}

function passwordHash(password, salt = randomBytes(PASSWORD_SALT_BYTES)) {
  const derived = scryptSync(password, salt, PASSWORD_KEY_BYTES);
  return `${salt.toString("hex")}:${derived.toString("hex")}`;
}

function passwordMatches(password, stored) {
  const [saltHex, keyHex] = stored.split(":");
  if (!/^[\da-f]{32}$/i.test(saltHex || "") || !/^[\da-f]{128}$/i.test(keyHex || "")) return false;
  const expected = Buffer.from(keyHex, "hex");
  const actual = scryptSync(password, Buffer.from(saltHex, "hex"), PASSWORD_KEY_BYTES);
  return timingSafeEqual(expected, actual);
}

function equalHexDigest(expectedHex, actualHex) {
  if (!/^[\da-f]{128}$/i.test(expectedHex || "") || !/^[\da-f]{128}$/i.test(actualHex || "")) return false;
  return timingSafeEqual(Buffer.from(expectedHex, "hex"), Buffer.from(actualHex, "hex"));
}

function makeCipher(key) {
  if (!key) return null;
  const bytes = Buffer.from(key, "base64");
  if (bytes.length !== 32) {
    throw new Error("CLIPPAY_PII_KEY must be a base64-encoded 32-byte key.");
  }

  return {
    encrypt(value) {
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", bytes, iv);
      const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64");
    },
    decrypt(value) {
      const data = Buffer.from(value, "base64");
      if (data.length < 28) throw new Error("Invalid encrypted payout data.");
      const decipher = createDecipheriv("aes-256-gcm", bytes, data.subarray(0, 12));
      decipher.setAuthTag(data.subarray(12, 28));
      return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8");
    }
  };
}

function validateTikTokUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" ||
        !(url.hostname === "tiktok.com" || url.hostname.endsWith(".tiktok.com"))) return false;
    if (url.pathname === "/") return false;
    if (url.hostname === "www.tiktok.com") url.hostname = "tiktok.com";
    url.search = "";
    url.hash = "";
    url.pathname = url.pathname.replace(/\/+$/, "") || "/";
    return url.href;
  } catch {
    return "";
  }
}

function createDatabase(path) {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS clips (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      url TEXT NOT NULL,
      claimed_views INTEGER NOT NULL CHECK (claimed_views > 0),
      verified_views INTEGER,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
      review_note TEXT,
      reviewed_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ledger (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      amount_kobo INTEGER NOT NULL CHECK (amount_kobo != 0),
      kind TEXT NOT NULL CHECK (kind IN ('clip_credit', 'withdrawal_reserve', 'withdrawal_refund')),
      reference_id TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS withdrawals (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      amount_kobo INTEGER NOT NULL CHECK (amount_kobo > 0),
      idempotency_key TEXT NOT NULL,
      request_hash TEXT NOT NULL,
      bank_code TEXT,
      bank_name_encrypted TEXT NOT NULL,
      account_number_encrypted TEXT NOT NULL,
      account_name_encrypted TEXT,
      paystack_recipient_code TEXT,
      paystack_transfer_code TEXT,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'otp_required', 'paid', 'rejected', 'failed')),
      payout_reference TEXT,
      review_note TEXT,
      created_at TEXT NOT NULL,
      reviewed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS admin_audit (
      id TEXT PRIMARY KEY,
      actor_id TEXT NOT NULL REFERENCES users(id),
      action TEXT NOT NULL,
      subject_type TEXT NOT NULL,
      subject_id TEXT NOT NULL,
      details_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS paystack_webhook_events (
      event_hash TEXT PRIMARY KEY,
      event_type TEXT NOT NULL,
      reference TEXT,
      received_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
    CREATE INDEX IF NOT EXISTS clips_user_created ON clips(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS clips_review_queue ON clips(status, created_at);
    CREATE INDEX IF NOT EXISTS withdrawals_review_queue ON withdrawals(status, created_at);
    CREATE UNIQUE INDEX IF NOT EXISTS withdrawals_user_idempotency
      ON withdrawals(user_id, idempotency_key);
    CREATE UNIQUE INDEX IF NOT EXISTS clips_unique_url ON clips(url);
    CREATE INDEX IF NOT EXISTS ledger_user ON ledger(user_id, created_at);
  `);
  migrateWithdrawals(db);
  return db;
}

function migrateWithdrawals(db) {
  const table = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'withdrawals'").get();
  const columns = new Set(db.prepare("PRAGMA table_info(withdrawals)").all().map(column => column.name));

  if (!columns.has("bank_code")) db.exec("ALTER TABLE withdrawals ADD COLUMN bank_code TEXT");
  if (!columns.has("account_name_encrypted")) db.exec("ALTER TABLE withdrawals ADD COLUMN account_name_encrypted TEXT");
  if (!columns.has("paystack_recipient_code")) db.exec("ALTER TABLE withdrawals ADD COLUMN paystack_recipient_code TEXT");
  if (!columns.has("paystack_transfer_code")) db.exec("ALTER TABLE withdrawals ADD COLUMN paystack_transfer_code TEXT");

  if (table && !table.sql.includes("'processing'")) {
    db.exec(`
      DROP INDEX IF EXISTS withdrawals_review_queue;
      DROP INDEX IF EXISTS withdrawals_user_idempotency;
      ALTER TABLE withdrawals RENAME TO withdrawals_legacy;
      CREATE TABLE withdrawals (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id),
        amount_kobo INTEGER NOT NULL CHECK (amount_kobo > 0),
        idempotency_key TEXT NOT NULL,
        request_hash TEXT NOT NULL,
        bank_code TEXT,
        bank_name_encrypted TEXT NOT NULL,
        account_number_encrypted TEXT NOT NULL,
        account_name_encrypted TEXT,
        paystack_recipient_code TEXT,
        paystack_transfer_code TEXT,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'otp_required', 'paid', 'rejected', 'failed')),
        payout_reference TEXT,
        review_note TEXT,
        created_at TEXT NOT NULL,
        reviewed_at TEXT
      );
      INSERT INTO withdrawals (
        id, user_id, amount_kobo, idempotency_key, request_hash, bank_code,
        bank_name_encrypted, account_number_encrypted, account_name_encrypted,
        paystack_recipient_code, paystack_transfer_code, status, payout_reference,
        review_note, created_at, reviewed_at
      )
      SELECT
        id, user_id, amount_kobo, idempotency_key, request_hash, bank_code,
        bank_name_encrypted, account_number_encrypted, account_name_encrypted,
        paystack_recipient_code, paystack_transfer_code, status, payout_reference,
        review_note, created_at, reviewed_at
      FROM withdrawals_legacy;
      DROP TABLE withdrawals_legacy;
    `);
  }

  db.exec(`
    CREATE INDEX IF NOT EXISTS withdrawals_review_queue ON withdrawals(status, created_at);
    CREATE UNIQUE INDEX IF NOT EXISTS withdrawals_user_idempotency
      ON withdrawals(user_id, idempotency_key);
  `);
}

function transaction(db, work) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function balanceFor(db, userId) {
  const row = db.prepare("SELECT COALESCE(SUM(amount_kobo), 0) AS balance FROM ledger WHERE user_id = ?").get(userId);
  return Number(row.balance);
}

function writeAudit(db, actorId, action, subjectType, subjectId, details, createdAt) {
  db.prepare(`
    INSERT INTO admin_audit (id, actor_id, action, subject_type, subject_id, details_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(randomUUID(), actorId, action, subjectType, subjectId, JSON.stringify(details), createdAt);
}

async function readRawBody(req, maximum = MAX_BODY_BYTES) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maximum) {
      throw Object.assign(new Error("Request body is too large."), { status: 413 });
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function createSession(db, userId) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = Date.now() + SESSION_MS;
  db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)")
    .run(hash(token), userId, expiresAt, new Date().toISOString());
  return token;
}

export function createApp({
  dbPath = process.env.CLIPPAY_DB_PATH || join(ROOT, "data", "clippay.sqlite"),
  piiKey = process.env.CLIPPAY_PII_KEY,
  paystackSecretKey = process.env.PAYSTACK_SECRET_KEY || "",
  paystackFetch = globalThis.fetch,
  allowLivePaystackTransfers = process.env.PAYSTACK_LIVE_TRANSFERS === "true"
} = {}) {
  const db = createDatabase(dbPath);
  const cipher = makeCipher(piiKey);
  const loginAttempts = new Map();
  const secureCookies = process.env.NODE_ENV === "production";

  async function paystackRequest(path, { method = "GET", body, timeoutMs = 12000 } = {}) {
    if (!paystackSecretKey) {
      throw Object.assign(new Error("Paystack is not configured on this server."), { status: 503 });
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    try {
      response = await paystackFetch(`${PAYSTACK_API}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${paystackSecretKey}`,
          "Content-Type": "application/json",
          Accept: "application/json"
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal
      });
    } catch (error) {
      throw Object.assign(
        new Error(error.name === "AbortError"
          ? "Paystack did not respond in time. Check the transfer status before retrying."
          : "Unable to reach Paystack. Check the transfer status before retrying."),
        { status: 502, uncertain: method === "POST" }
      );
    } finally {
      clearTimeout(timeout);
    }

    let result;
    try {
      result = await response.json();
    } catch {
      throw Object.assign(new Error("Paystack returned an invalid response."), { status: 502, uncertain: method === "POST" });
    }
    if (!response.ok || result.status !== true) {
      throw Object.assign(new Error(result.message || "Paystack rejected the request."), {
        status: 502,
        providerRejected: response.status < 500 && (!response.ok || result.status !== true)
      });
    }
    return result.data;
  }

  function paystackReadyForTransfers() {
    if (!paystackSecretKey) return false;
    if (paystackSecretKey.startsWith("sk_test_")) return true;
    return paystackSecretKey.startsWith("sk_live_") && allowLivePaystackTransfers;
  }

  async function resolveAndSaveRecipient(withdrawal) {
    const accountNumber = cipher.decrypt(withdrawal.account_number_encrypted);
    const bankCode = withdrawal.bank_code;
    const account = await paystackRequest(
      `/bank/resolve?account_number=${encodeURIComponent(accountNumber)}&bank_code=${encodeURIComponent(bankCode)}`
    );
    if (!account.account_name || !account.account_number ||
        account.account_number.replace(/\s+/g, "") !== accountNumber) {
      throw Object.assign(new Error("Paystack could not verify this account. Ask the user to check the details."), { status: 400 });
    }

    const recipient = await paystackRequest("/transferrecipient", {
      method: "POST",
      body: {
        type: "nuban",
        name: account.account_name,
        account_number: accountNumber,
        bank_code: bankCode,
        currency: "NGN"
      }
    });
    if (!recipient.recipient_code) {
      throw Object.assign(new Error("Paystack did not return a transfer recipient code."), { status: 502 });
    }
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE withdrawals
      SET paystack_recipient_code = ?, account_name_encrypted = ?
      WHERE id = ? AND status IN ('pending', 'processing')
    `).run(recipient.recipient_code, cipher.encrypt(account.account_name), withdrawal.id);
    return recipient.recipient_code;
  }

  function finalizePaystackEvent(event, rawBody) {
    if (!event || typeof event !== "object" || Array.isArray(event)) return "invalid";
    const eventHash = hash(rawBody);
    const data = event.data || {};
    const reference = typeof data.reference === "string" ? data.reference : "";
    if (!reference || !["transfer.success", "transfer.failed", "transfer.reversed"].includes(event.event)) {
      db.prepare(`
        INSERT OR IGNORE INTO paystack_webhook_events (event_hash, event_type, reference, received_at)
        VALUES (?, ?, ?, ?)
      `).run(eventHash, String(event.event || "unknown"), reference || null, new Date().toISOString());
      return "ignored";
    }

    return transaction(db, () => {
      const duplicate = db.prepare("SELECT event_hash FROM paystack_webhook_events WHERE event_hash = ?").get(eventHash);
      if (duplicate) return "duplicate";

      const withdrawal = db.prepare(`
        SELECT id, user_id, amount_kobo, status, payout_reference
        FROM withdrawals WHERE payout_reference = ?
      `).get(reference);
      db.prepare(`
        INSERT INTO paystack_webhook_events (event_hash, event_type, reference, received_at)
        VALUES (?, ?, ?, ?)
      `).run(eventHash, event.event, reference, new Date().toISOString());
      const eligibleStatuses = event.event === "transfer.reversed"
        ? ["processing", "otp_required", "paid"]
        : ["processing", "otp_required"];
      if (!withdrawal || !eligibleStatuses.includes(withdrawal.status)) return "ignored";

      const amount = Number(data.amount);
      const currency = data.currency;
      if (amount !== withdrawal.amount_kobo || currency !== "NGN") return "mismatch";
      const now = new Date().toISOString();

      if (event.event === "transfer.success") {
        const result = db.prepare(`
          UPDATE withdrawals SET status = 'paid', reviewed_at = ?, review_note = NULL
          WHERE id = ? AND status IN ('processing', 'otp_required')
        `).run(now, withdrawal.id);
        if (!result.changes) return "ignored";
        return "paid";
      }

      const statusSql = event.event === "transfer.reversed"
        ? "'processing', 'otp_required', 'paid'"
        : "'processing', 'otp_required'";
      const result = db.prepare(`
        UPDATE withdrawals SET status = 'failed', reviewed_at = ?, review_note = ?
        WHERE id = ? AND status IN (${statusSql})
      `).run(now, event.event, withdrawal.id);
      if (!result.changes) return "ignored";
      db.prepare(`
        INSERT INTO ledger (id, user_id, amount_kobo, kind, reference_id, created_at)
        VALUES (?, ?, ?, 'withdrawal_refund', ?, ?)
      `).run(randomUUID(), withdrawal.user_id, withdrawal.amount_kobo, `withdrawal:${withdrawal.id}:refund`, now);
      return "refunded";
    });
  }

  function getUser(req) {
    const token = readCookie(req, SESSION_COOKIE);
    if (!token) return null;
    const session = db.prepare(`
      SELECT users.id, users.email, users.name, users.role
      FROM sessions JOIN users ON users.id = sessions.user_id
      WHERE sessions.token_hash = ? AND sessions.expires_at > ?
    `).get(hash(token), Date.now());
    return session || null;
  }

  function requireUser(req) {
    const user = getUser(req);
    if (!user) throw Object.assign(new Error("Sign in to continue."), { status: 401 });
    return user;
  }

  function requireAdmin(req) {
    const user = requireUser(req);
    if (user.role !== "admin") throw Object.assign(new Error("Administrator access required."), { status: 403 });
    return user;
  }

  function checkOrigin(req) {
    const origin = req.headers.origin;
    if (!origin) return;
    const host = req.headers.host;
    let parsedOrigin;
    try {
      parsedOrigin = new URL(origin);
    } catch {
      throw Object.assign(new Error("Cross-origin requests are not allowed."), { status: 403 });
    }
    if (!["http:", "https:"].includes(parsedOrigin.protocol) || parsedOrigin.host !== host) {
      throw Object.assign(new Error("Cross-origin requests are not allowed."), { status: 403 });
    }
  }

  function rateLimit(req) {
    const ip = req.socket.remoteAddress || "unknown";
    const now = Date.now();
    if (loginAttempts.size > 10000) {
      for (const [address, attempts] of loginAttempts) {
        if (!attempts.some(time => now - time < 10 * 60 * 1000)) loginAttempts.delete(address);
      }
    }
    const recent = (loginAttempts.get(ip) || []).filter(time => now - time < 10 * 60 * 1000);
    if (recent.length >= 10) {
      throw Object.assign(new Error("Too many sign-in attempts. Try again later."), { status: 429 });
    }
    recent.push(now);
    loginAttempts.set(ip, recent);
  }

  async function handleApi(req, res, url) {
    const method = req.method || "GET";
    const pathname = url.pathname;
    let responseHeaders = {};

    if (method === "GET" && pathname === "/api/healthz") {
      db.prepare("SELECT 1").get();
      return json(res, 200, { status: "ok" });
    }

    if (method === "POST" && pathname === "/api/webhooks/paystack") {
      if (!paystackSecretKey) return json(res, 503, { error: "Paystack webhook secret is not configured." });
      const raw = await readRawBody(req, 256 * 1024);
      const signature = req.headers["x-paystack-signature"];
      const expected = createHmac("sha512", paystackSecretKey).update(raw).digest("hex");
      if (typeof signature !== "string" || !equalHexDigest(expected, signature)) {
        return json(res, 401, { error: "Invalid Paystack signature." });
      }
      let event;
      try {
        event = JSON.parse(raw.toString("utf8"));
      } catch {
        return json(res, 400, { error: "Invalid webhook JSON." });
      }
      if (!event || typeof event !== "object" || Array.isArray(event) || typeof event.event !== "string") {
        return json(res, 400, { error: "Invalid Paystack webhook event." });
      }
      const result = finalizePaystackEvent(event, raw.toString("utf8"));
      if (result === "mismatch") {
        console.error("Paystack webhook amount or currency did not match withdrawal reference.");
      }
      return json(res, 200, { received: true });
    }

    if (method !== "GET") checkOrigin(req);

    if (method === "POST" && pathname === "/api/signup") {
      rateLimit(req);
      const body = await readJson(req);
      const name = typeof body.name === "string" ? body.name.trim() : "";
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      const password = typeof body.password === "string" ? body.password : "";
      if (name.length < 1 || name.length > 100 ||
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 ||
          password.length < 12 || password.length > 256) {
        return json(res, 400, { error: "Enter a valid name and email, and a password of at least 12 characters." });
      }

      const userId = randomUUID();
      try {
        db.prepare("INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)")
          .run(userId, email, name, passwordHash(password), new Date().toISOString());
      } catch (error) {
        if (String(error.message).includes("UNIQUE constraint failed: users.email")) {
          return json(res, 409, { error: "An account with that email already exists." });
        }
        throw error;
      }

      const token = createSession(db, userId);
      responseHeaders["Set-Cookie"] = cookie(token, secureCookies);
      return json(res, 201, { user: { id: userId, email, name, role: "user" } }, responseHeaders);
    }

    if (method === "POST" && pathname === "/api/login") {
      rateLimit(req);
      const body = await readJson(req);
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      const password = typeof body.password === "string" ? body.password : "";
      const user = db.prepare("SELECT id, email, name, role, password_hash FROM users WHERE email = ?").get(email);
      if (!user || !passwordMatches(password, user.password_hash)) {
        return json(res, 401, { error: "Email or password is incorrect." });
      }

      const token = createSession(db, user.id);
      responseHeaders["Set-Cookie"] = cookie(token, secureCookies);
      return json(res, 200, { user: { id: user.id, email: user.email, name: user.name, role: user.role } }, responseHeaders);
    }

    if (method === "POST" && pathname === "/api/logout") {
      const token = readCookie(req, SESSION_COOKIE);
      if (token) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hash(token));
      return json(res, 200, { ok: true }, { "Set-Cookie": `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureCookies ? "; Secure" : ""}` });
    }

    if (method === "GET" && pathname === "/api/me") {
      const user = getUser(req);
      if (!user) return json(res, 200, { user: null });
      return json(res, 200, { user: { id: user.id, email: user.email, name: user.name, role: user.role } });
    }

    if (method === "GET" && pathname === "/api/banks") {
      const user = requireUser(req);
      if (user.role === "admin") return json(res, 403, { error: "Admin accounts do not request payouts." });
      if (!paystackSecretKey || !cipher) {
        return json(res, 503, { error: "Paystack withdrawals are not configured on this server." });
      }
      try {
        const banks = await paystackRequest("/bank?country=nigeria&use_cursor=false&perPage=200");
        return json(res, 200, {
          banks: banks
            .filter(bank => bank.active && !bank.is_deleted && bank.code)
            .map(bank => ({ name: bank.name, code: bank.code }))
            .sort((a, b) => a.name.localeCompare(b.name))
        });
      } catch {
        return json(res, 502, { error: "Could not load supported Nigerian banks from Paystack." });
      }
    }

    if (method === "POST" && pathname === "/api/resolve-account") {
      const user = requireUser(req);
      if (user.role === "admin") return json(res, 403, { error: "Admin accounts do not request payouts." });
      if (!paystackSecretKey || !cipher) {
        return json(res, 503, { error: "Paystack withdrawals are not configured on this server." });
      }
      const body = await readJson(req);
      const bankCode = typeof body.bankCode === "string" ? body.bankCode.trim() : "";
      const accountNumber = typeof body.accountNumber === "string" ? body.accountNumber.replace(/\s+/g, "") : "";
      if (!/^[a-zA-Z0-9_-]{1,20}$/.test(bankCode) || !/^\d{10}$/.test(accountNumber)) {
        return json(res, 400, { error: "Choose a bank and enter a 10-digit Nigerian account number." });
      }
      try {
        const account = await paystackRequest(
          `/bank/resolve?account_number=${encodeURIComponent(accountNumber)}&bank_code=${encodeURIComponent(bankCode)}`
        );
        if (!account.account_name || account.account_number?.replace(/\s+/g, "") !== accountNumber) {
          return json(res, 400, { error: "Paystack could not verify that bank account." });
        }
        return json(res, 200, { accountName: account.account_name });
      } catch (error) {
        return json(res, error.status === 400 ? 400 : 502, {
          error: error.status === 400 ? error.message : "Paystack could not resolve that account."
        });
      }
    }

    if (method === "GET" && pathname === "/api/dashboard") {
      const user = requireUser(req);
      const clips = db.prepare(`
        SELECT id, url, claimed_views AS claimedViews, verified_views AS verifiedViews,
               status, review_note AS reviewNote, created_at AS createdAt
        FROM clips WHERE user_id = ? ORDER BY created_at DESC
      `).all(user.id);
      const approvedViews = Number(db.prepare(`
        SELECT COALESCE(SUM(verified_views), 0) AS total FROM clips WHERE user_id = ? AND status = 'approved'
      `).get(user.id).total);
      const withdrawals = db.prepare(`
        SELECT id, amount_kobo AS amountKobo, status, payout_reference AS payoutReference,
               created_at AS createdAt
        FROM withdrawals WHERE user_id = ? ORDER BY created_at DESC LIMIT 50
      `).all(user.id);
      return json(res, 200, {
        balanceKobo: balanceFor(db, user.id),
        approvedViews,
        clips,
        withdrawals,
        isAdmin: user.role === "admin",
        paystackConfigured: Boolean(paystackSecretKey && cipher)
      });
    }

    if (method === "POST" && pathname === "/api/clips") {
      const user = requireUser(req);
      if (user.role === "admin") {
        return json(res, 403, { error: "Admin accounts cannot submit clips for earnings." });
      }
      const body = await readJson(req);
      const urlValue = typeof body.url === "string" ? body.url.trim() : "";
      const views = Number(body.views);
      const canonicalUrl = validateTikTokUrl(urlValue);
      if (!canonicalUrl || !Number.isSafeInteger(views) || views < 1 ||
          !Number.isSafeInteger(views * RATE_KOBO_PER_VIEW)) {
        return json(res, 400, { error: "Enter a valid HTTPS TikTok URL and positive whole-number view count." });
      }
      const id = randomUUID();
      try {
        db.prepare(`
          INSERT INTO clips (id, user_id, url, claimed_views, created_at)
          VALUES (?, ?, ?, ?, ?)
        `).run(id, user.id, canonicalUrl, views, new Date().toISOString());
      } catch (error) {
        if (String(error.message).includes("UNIQUE constraint failed: clips.url")) {
          return json(res, 409, { error: "This TikTok clip has already been submitted." });
        }
        throw error;
      }
      return json(res, 201, { id, status: "pending" });
    }

    if (method === "POST" && pathname === "/api/withdrawals") {
      const user = requireUser(req);
      if (user.role === "admin") {
        return json(res, 403, { error: "Admin accounts cannot request withdrawals." });
      }
      if (!cipher) {
        return json(res, 503, { error: "Withdrawals are not configured. The operator must set CLIPPAY_PII_KEY first." });
      }
      if (!paystackSecretKey) {
        return json(res, 503, { error: "Set a Paystack test secret key before collecting payout details." });
      }
      const body = await readJson(req);
      const bankName = typeof body.bankName === "string" ? body.bankName.trim() : "";
      const bankCode = typeof body.bankCode === "string" ? body.bankCode.trim() : "";
      const accountNumber = typeof body.accountNumber === "string" ? body.accountNumber.replace(/\s+/g, "") : "";
      const accountName = typeof body.accountName === "string" ? body.accountName.trim() : "";
      const amountKobo = Number(body.amountKobo);
      const idempotencyKey = typeof body.idempotencyKey === "string" ? body.idempotencyKey : "";
      if (bankName.length < 2 || bankName.length > 100 ||
          !/^[a-zA-Z0-9_-]{1,20}$/.test(bankCode) || !/^\d{10}$/.test(accountNumber) ||
          accountName.length < 2 || accountName.length > 120 ||
          !Number.isSafeInteger(amountKobo) || amountKobo <= 0 ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(idempotencyKey)) {
        return json(res, 400, { error: "Enter valid bank details and a positive whole-kobo amount." });
      }

      let verifiedAccount;
      try {
        verifiedAccount = await paystackRequest(
          `/bank/resolve?account_number=${encodeURIComponent(accountNumber)}&bank_code=${encodeURIComponent(bankCode)}`
        );
      } catch (error) {
        return json(res, error.status === 503 ? 503 : 400, {
          error: error.status === 503
            ? "Paystack account verification is temporarily unavailable."
            : "Paystack could not verify this account. Check the bank and account number."
        });
      }
      if (!verifiedAccount.account_name ||
          verifiedAccount.account_number?.replace(/\s+/g, "") !== accountNumber ||
          verifiedAccount.account_name.trim().toLowerCase() !== accountName.toLowerCase()) {
        return json(res, 400, { error: "The account name must match the Paystack-verified account holder." });
      }

      const id = randomUUID();
      const now = new Date().toISOString();
      const bankEncrypted = cipher.encrypt(bankName);
      const accountEncrypted = cipher.encrypt(accountNumber);
      const accountNameEncrypted = cipher.encrypt(verifiedAccount.account_name.trim());
      const requestHash = hash(`${idempotencyKey}\0${bankCode}\0${bankName}\0${accountNumber}\0${amountKobo}`);
      try {
        const withdrawal = transaction(db, () => {
          const previous = db.prepare(`
            SELECT id, status, amount_kobo AS amountKobo, request_hash AS requestHash
            FROM withdrawals WHERE user_id = ? AND idempotency_key = ?
          `).get(user.id, idempotencyKey);
          if (previous) {
            if (previous.requestHash !== requestHash) {
              throw Object.assign(new Error("That withdrawal request key was already used for different details."), { status: 409 });
            }
            return previous;
          }

          const balance = balanceFor(db, user.id);
          if (amountKobo > balance) {
            throw Object.assign(new Error("Withdrawal exceeds your available balance."), { status: 400 });
          }
          db.prepare(`
            INSERT INTO withdrawals
              (id, user_id, amount_kobo, idempotency_key, request_hash, bank_code,
               bank_name_encrypted, account_number_encrypted, account_name_encrypted, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            id, user.id, amountKobo, idempotencyKey, requestHash, bankCode,
            bankEncrypted, accountEncrypted, accountNameEncrypted, now
          );
          db.prepare(`
            INSERT INTO ledger (id, user_id, amount_kobo, kind, reference_id, created_at)
            VALUES (?, ?, ?, 'withdrawal_reserve', ?, ?)
          `).run(randomUUID(), user.id, -amountKobo, `withdrawal:${id}:reserve`, now);
          return { id, status: "pending", amountKobo };
        });
        return json(res, 201, withdrawal);
      } catch (error) {
        if (error.status) return json(res, error.status, { error: error.message });
        throw error;
      }
    }

    if (method === "GET" && pathname === "/api/admin/review-queue") {
      const admin = requireAdmin(req);
      const clips = db.prepare(`
        SELECT clips.id, clips.url, clips.claimed_views AS claimedViews,
               clips.created_at AS createdAt, users.email AS userEmail, users.name AS userName
        FROM clips JOIN users ON users.id = clips.user_id
        WHERE clips.status = 'pending' AND clips.user_id != ? ORDER BY clips.created_at
      `).all(getUser(req).id);
      const withdrawals = db.prepare(`
        SELECT withdrawals.id, withdrawals.user_id AS userId,
               withdrawals.amount_kobo AS amountKobo, withdrawals.created_at AS createdAt,
               withdrawals.status, withdrawals.payout_reference AS payoutReference,
               withdrawals.paystack_transfer_code AS paystackTransferCode,
               withdrawals.bank_code AS bankCode,
               users.email AS userEmail, users.name AS userName,
               withdrawals.bank_name_encrypted AS bankNameEncrypted,
               withdrawals.account_number_encrypted AS accountNumberEncrypted,
               withdrawals.account_name_encrypted AS accountNameEncrypted
        FROM withdrawals JOIN users ON users.id = withdrawals.user_id
        WHERE withdrawals.status IN ('pending', 'processing', 'otp_required')
          AND withdrawals.user_id != ? ORDER BY withdrawals.created_at
      `).all(admin.id).map(row => ({
        id: row.id,
        userId: row.userId,
        amountKobo: row.amountKobo,
        createdAt: row.createdAt,
        status: row.status,
        payoutReference: row.payoutReference,
        paystackTransferCode: row.paystackTransferCode,
        bankCode: row.bankCode,
        userEmail: row.userEmail,
        userName: row.userName,
        bankName: cipher ? cipher.decrypt(row.bankNameEncrypted) : null,
        accountNumber: cipher ? cipher.decrypt(row.accountNumberEncrypted) : null,
        accountName: cipher && row.accountNameEncrypted ? cipher.decrypt(row.accountNameEncrypted) : null
      }));
      return json(res, 200, {
        clips,
        withdrawals,
        paystackAvailable: paystackReadyForTransfers(),
        manualPaymentsAllowed: !paystackSecretKey
      });
    }

    const paystackStartMatch = pathname.match(/^\/api\/admin\/withdrawals\/([0-9a-f-]+)\/paystack$/i);
    if (method === "POST" && paystackStartMatch) {
      const admin = requireAdmin(req);
      if (!paystackReadyForTransfers()) {
        return json(res, 503, { error: "Paystack test key is required. Live transfers also require PAYSTACK_LIVE_TRANSFERS=true." });
      }
      if (!cipher) return json(res, 503, { error: "Payout encryption is not configured." });
      if (paystackSecretKey.startsWith("sk_live_") && (!secureCookies || process.env.NODE_ENV !== "production")) {
        return json(res, 503, { error: "Live transfers require production mode and Secure HTTPS session cookies." });
      }

      const withdrawal = db.prepare(`
        SELECT id, user_id AS userId, amount_kobo AS amountKobo, bank_code AS bankCode,
               account_number_encrypted AS accountNumberEncrypted,
               paystack_recipient_code AS recipientCode, status
        FROM withdrawals WHERE id = ?
      `).get(paystackStartMatch[1]);
      if (!withdrawal || withdrawal.status !== "pending") {
        return json(res, 409, { error: "Withdrawal is not pending or has already been sent." });
      }
      if (withdrawal.userId === admin.id) return json(res, 403, { error: "Admins cannot pay their own withdrawals." });
      if (!withdrawal.bankCode) return json(res, 400, { error: "This withdrawal has no Paystack bank code." });

      const reference = `clippay-${withdrawal.id}`;
      const updated = transaction(db, () => db.prepare(`
        UPDATE withdrawals
        SET status = 'processing', payout_reference = ?, review_note = NULL
        WHERE id = ? AND status = 'pending'
      `).run(reference, withdrawal.id).changes);
      if (!updated) return json(res, 409, { error: "Another admin has already started this withdrawal." });

      writeAudit(db, admin.id, "paystack_transfer_initiated", "withdrawal", withdrawal.id, {
        reference,
        amountKobo: withdrawal.amountKobo
      }, new Date().toISOString());

      let transferAttempted = false;
      try {
        const recipientCode = withdrawal.recipientCode || await resolveAndSaveRecipient({
          id: withdrawal.id,
          bank_code: withdrawal.bankCode,
          account_number_encrypted: withdrawal.accountNumberEncrypted
        });
        transferAttempted = true;
        const transfer = await paystackRequest("/transfer", {
          method: "POST",
          body: {
            source: "balance",
            amount: withdrawal.amountKobo,
            recipient: recipientCode,
            reason: `ClipPay withdrawal ${withdrawal.id}`,
            reference
          }
        });
        if (transfer.reference && transfer.reference !== reference) {
          return json(res, 502, { error: "Paystack returned an unexpected reference. Check the Paystack dashboard; do not retry." });
        }
        const otpRequired = transfer.status === "otp";
        db.prepare(`
          UPDATE withdrawals SET status = ?, paystack_transfer_code = ?
          WHERE id = ? AND status = 'processing'
        `).run(otpRequired ? "otp_required" : "processing", transfer.transfer_code || null, withdrawal.id);
        return json(res, 200, {
          status: otpRequired ? "otp_required" : "processing",
          reference,
          message: otpRequired
            ? "Paystack requires an OTP from the account owner."
            : "Transfer initiated. Balance remains reserved pending Paystack confirmation."
        });
      } catch (error) {
        if (error.providerRejected || !transferAttempted) {
          db.prepare(`
            UPDATE withdrawals SET status = 'pending', payout_reference = NULL, review_note = ?
            WHERE id = ? AND status = 'processing'
          `).run(error.message.slice(0, 500), withdrawal.id);
          writeAudit(db, admin.id, "paystack_transfer_rejected", "withdrawal", withdrawal.id, {
            message: error.message.slice(0, 200)
          }, new Date().toISOString());
          return json(res, 502, { error: `Paystack rejected the transfer: ${error.message}` });
        }
        return json(res, error.status || 502, {
          error: `${error.message} Withdrawal remains reserved and processing. Check Paystack before taking further action.`
        });
      }
    }

    const paystackOtpMatch = pathname.match(/^\/api\/admin\/withdrawals\/([0-9a-f-]+)\/paystack\/otp$/i);
    if (method === "POST" && paystackOtpMatch) {
      const admin = requireAdmin(req);
      if (!paystackReadyForTransfers()) return json(res, 503, { error: "Paystack transfers are not enabled." });
      const body = await readJson(req);
      const otp = typeof body.otp === "string" ? body.otp.trim() : "";
      if (!/^\d{4,8}$/.test(otp)) return json(res, 400, { error: "Enter the 4- to 8-digit Paystack transfer OTP." });
      const withdrawal = db.prepare(`
        SELECT id, user_id AS userId, status, payout_reference AS payoutReference,
               paystack_transfer_code AS transferCode
        FROM withdrawals WHERE id = ?
      `).get(paystackOtpMatch[1]);
      if (!withdrawal || withdrawal.status !== "otp_required" || !withdrawal.transferCode) {
        return json(res, 409, { error: "Withdrawal is not waiting for a Paystack OTP." });
      }
      if (withdrawal.userId === admin.id) return json(res, 403, { error: "Admins cannot pay their own withdrawals." });
      try {
        await paystackRequest("/transfer/otp", {
          method: "POST",
          body: { otp, transfer_code: withdrawal.transferCode }
        });
        db.prepare(`
          UPDATE withdrawals SET status = 'processing', reviewed_at = ?
          WHERE id = ? AND status = 'otp_required'
        `).run(new Date().toISOString(), withdrawal.id);
        writeAudit(db, admin.id, "paystack_transfer_otp_submitted", "withdrawal", withdrawal.id, {
          reference: withdrawal.payoutReference
        }, new Date().toISOString());
        return json(res, 200, {
          status: "processing",
          message: "OTP accepted. Await Paystack confirmation before marking this paid."
        });
      } catch (error) {
        return json(res, error.status || 502, { error: error.message });
      }
    }

    const reviewMatch = pathname.match(/^\/api\/admin\/clips\/([0-9a-f-]+)\/review$/i);
    if (method === "POST" && reviewMatch) {
      const admin = requireAdmin(req);
      const body = await readJson(req);
      const decision = body.decision;
      const verifiedViews = Number(body.verifiedViews);
      const reviewNote = typeof body.note === "string" ? body.note.trim().slice(0, 500) : "";
      if (!["approve", "reject"].includes(decision) ||
          (decision === "approve" && (!Number.isSafeInteger(verifiedViews) || verifiedViews < 1 ||
            !Number.isSafeInteger(verifiedViews * RATE_KOBO_PER_VIEW)))) {
        return json(res, 400, { error: "Approval requires a positive whole-number verified view count." });
      }

      try {
        transaction(db, () => {
          const clip = db.prepare("SELECT id, user_id, status FROM clips WHERE id = ?").get(reviewMatch[1]);
          if (!clip || clip.status !== "pending") {
            throw Object.assign(new Error("Clip not found or already reviewed."), { status: 404 });
          }
          if (clip.user_id === admin.id) {
            throw Object.assign(new Error("Admins cannot review their own clips."), { status: 403 });
          }
          const now = new Date().toISOString();
          const status = decision === "approve" ? "approved" : "rejected";
          if (decision === "approve") {
            const earning = verifiedViews * RATE_KOBO_PER_VIEW;
            const nextBalance = balanceFor(db, clip.user_id) + earning;
            const nextViews = Number(db.prepare(`
              SELECT COALESCE(SUM(verified_views), 0) AS total FROM clips
              WHERE user_id = ? AND status = 'approved'
            `).get(clip.user_id).total) + verifiedViews;
            if (!Number.isSafeInteger(nextBalance) || !Number.isSafeInteger(nextViews)) {
              throw Object.assign(new Error("That approval would exceed the supported account total."), { status: 400 });
            }
          }
          db.prepare(`
            UPDATE clips SET status = ?, verified_views = ?, review_note = ?, reviewed_at = ? WHERE id = ?
          `).run(status, decision === "approve" ? verifiedViews : null, reviewNote || null, now, clip.id);
          if (decision === "approve") {
            db.prepare(`
              INSERT INTO ledger (id, user_id, amount_kobo, kind, reference_id, created_at)
              VALUES (?, ?, ?, 'clip_credit', ?, ?)
            `).run(randomUUID(), clip.user_id, verifiedViews * RATE_KOBO_PER_VIEW, `clip:${clip.id}:credit`, now);
          }
          writeAudit(db, admin.id, `clip_${decision}`, "clip", clip.id, {
            verifiedViews: decision === "approve" ? verifiedViews : null,
            note: reviewNote || null
          }, now);
        });
      } catch (error) {
        if (error.status) return json(res, error.status, { error: error.message });
        throw error;
      }
      return json(res, 200, { status: decision === "approve" ? "approved" : "rejected" });
    }

    const payoutMatch = pathname.match(/^\/api\/admin\/withdrawals\/([0-9a-f-]+)\/review$/i);
    if (method === "POST" && payoutMatch) {
      const admin = requireAdmin(req);
      const body = await readJson(req);
      const decision = body.decision;
      const reference = typeof body.reference === "string" ? body.reference.trim().slice(0, 120) : "";
      const note = typeof body.note === "string" ? body.note.trim().slice(0, 500) : "";
      if (!["paid", "reject"].includes(decision) || (decision === "paid" && !reference)) {
        return json(res, 400, { error: "Mark paid requires a provider or bank transfer reference." });
      }
      if (decision === "paid" && paystackSecretKey) {
        return json(res, 400, { error: "Paystack-enabled payouts can only be marked paid by a verified Paystack webhook." });
      }

      try {
        transaction(db, () => {
          const withdrawal = db.prepare("SELECT id, user_id, amount_kobo, status FROM withdrawals WHERE id = ?")
            .get(payoutMatch[1]);
          if (!withdrawal || withdrawal.status !== "pending") {
            throw Object.assign(new Error("Withdrawal not found or already reviewed."), { status: 404 });
          }
          if (withdrawal.user_id === admin.id) {
            throw Object.assign(new Error("Admins cannot review their own withdrawals."), { status: 403 });
          }
          const now = new Date().toISOString();
          db.prepare(`
            UPDATE withdrawals
            SET status = ?, payout_reference = ?, review_note = ?, reviewed_at = ?
            WHERE id = ?
          `).run(
            decision === "paid" ? "paid" : "rejected",
            decision === "paid" ? reference : null,
            decision === "reject" ? note || "rejected" : null,
            now,
            withdrawal.id
          );
          if (decision === "reject") {
            db.prepare(`
              INSERT INTO ledger (id, user_id, amount_kobo, kind, reference_id, created_at)
              VALUES (?, ?, ?, 'withdrawal_refund', ?, ?)
            `).run(randomUUID(), withdrawal.user_id, withdrawal.amount_kobo, `withdrawal:${withdrawal.id}:refund`, now);
          }
          writeAudit(db, admin.id, `withdrawal_${decision}`, "withdrawal", withdrawal.id, {
            amountKobo: withdrawal.amount_kobo,
            reference: decision === "paid" ? reference : null,
            note: decision === "reject" ? note || null : null
          }, now);
        });
      } catch (error) {
        if (error.status) return json(res, error.status, { error: error.message });
        throw error;
      }
      return json(res, 200, { status: decision === "paid" ? "paid" : "rejected" });
    }

    return json(res, 404, { error: "API route not found." });
  }

  const server = createServer(async (req, res) => {
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);

    try {
      if (url.pathname.startsWith("/api/")) {
        return await handleApi(req, res, url);
      }

      if (url.pathname === "/favicon.ico") {
        res.writeHead(204, { "Cache-Control": "public, max-age=86400" });
        return res.end();
      }

      if (req.method !== "GET" && req.method !== "HEAD") {
        return json(res, 405, { error: "Method not allowed." }, { Allow: "GET, HEAD" });
      }
      if (url.pathname !== "/" && url.pathname !== "/index.html") {
        return json(res, 404, { error: "Not found." });
      }
      const nonce = randomBytes(18).toString("base64");
      const html = (await readFile(join(ROOT, "index.html"), "utf8"))
        .replaceAll("__CSP_NONCE__", nonce);
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-cache",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "strict-origin-when-cross-origin",
        "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
        "Content-Security-Policy": `default-src 'self'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'`
      });
      res.end(req.method === "HEAD" ? undefined : html);
    } catch (error) {
      const status = Number.isInteger(error.status) ? error.status : 500;
      if (status === 500) console.error("Request failed:", error.message);
      if (!res.headersSent) json(res, status, { error: status === 500 ? "Server error." : error.message });
      else res.destroy();
    }
  });

  return {
    server,
    close() {
      if (server.listening) server.close();
      db.close();
    }
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const app = createApp();
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || "127.0.0.1";
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("PORT must be a valid TCP port.");
  app.server.listen(port, host, () => {
    console.log(`ClipPay listening at http://${host}:${port}. Use HTTPS when exposed publicly.`);
  });
  const shutdown = () => app.server.close(() => {
    app.close();
    process.exit(0);
  });
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
