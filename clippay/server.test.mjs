import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createHmac } from "node:crypto";
import { createApp } from "./server.mjs";

test("authenticated clip review and withdrawals preserve ledger balances", async t => {
  const directory = await mkdtemp(join(tmpdir(), "clippay-test-"));
  const dbPath = join(directory, "test.sqlite");
  const piiKey = Buffer.alloc(32, 7).toString("base64");
  let nextTransferStatus = "otp";
  let nextTransferHttpStatus = 200;
  const paystackCalls = [];
  const paystackFetch = async (url, options = {}) => {
    paystackCalls.push({ url, options });
    const parsed = new URL(url);
    let data = {};
    if (parsed.pathname === "/bank") {
      data = [{ name: "GTBank", code: "058", active: true }];
    } else if (parsed.pathname === "/bank/resolve") {
      data = {
        account_name: "Clipper",
        account_number: parsed.searchParams.get("account_number")
      };
    } else if (parsed.pathname === "/transferrecipient") {
      data = { recipient_code: "RCP_test_123" };
    } else if (parsed.pathname === "/transfer") {
      const body = JSON.parse(options.body);
      data = {
        status: nextTransferStatus,
        transfer_code: "TRF_test_123",
        reference: body.reference
      };
    } else if (parsed.pathname === "/transfer/otp") {
      data = { status: "success" };
    }
    const status = parsed.pathname === "/transfer" ? nextTransferHttpStatus : 200;
    return new Response(JSON.stringify({ status: true, data }), {
      status,
      headers: { "Content-Type": "application/json" }
    });
  };
  const app = createApp({ dbPath, piiKey, paystackSecretKey: "sk_test_clippay", paystackFetch });
  await new Promise(resolve => app.server.listen(0, "127.0.0.1", resolve));
  const address = app.server.address();
  const origin = `http://127.0.0.1:${address.port}`;

  t.after(async () => {
    await new Promise(resolve => app.server.close(resolve));
    app.close();
    await rm(directory, { recursive: true, force: true });
  });

  const homepage = await fetch(`${origin}/`);
  assert.equal(homepage.status, 200);
  const csp = homepage.headers.get("content-security-policy");
  const nonce = csp.match(/script-src 'nonce-([^']+)'/)?.[1];
  assert.ok(nonce);
  assert.ok((await homepage.text()).includes(`<script nonce="${nonce}">`));
  const health = await fetch(`${origin}/api/healthz`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: "ok" });

  async function request(path, { method = "GET", cookie, body, requestOrigin, signature } = {}) {
    const headers = {};
    if (cookie) headers.Cookie = cookie;
    if (signature) headers["x-paystack-signature"] = signature;
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      headers.Origin = requestOrigin || origin;
    }
    const response = await fetch(`${origin}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const content = await response.json();
    return { response, content, cookie: response.headers.get("set-cookie")?.split(";")[0] };
  }

  const crossOrigin = await request("/api/signup", {
    method: "POST",
    requestOrigin: "https://attacker.example",
    body: { name: "Cross Origin", email: "cross-origin@example.test", password: "a-secure-demo-password" }
  });
  assert.equal(crossOrigin.response.status, 403);

  const signup = await request("/api/signup", {
    method: "POST",
    body: { name: "Clipper", email: "clipper@example.test", password: "a-secure-demo-password" }
  });
  assert.equal(signup.response.status, 201);
  const userCookie = signup.cookie;
  const banks = await request("/api/banks", { cookie: userCookie });
  assert.equal(banks.content.banks[0].code, "058");
  const resolved = await request("/api/resolve-account", {
    method: "POST",
    cookie: userCookie,
    body: { bankCode: "058", accountNumber: "1234567890" }
  });
  assert.equal(resolved.content.accountName, "Clipper");

  const adminSignup = await request("/api/signup", {
    method: "POST",
    body: { name: "Reviewer", email: "reviewer@example.test", password: "another-secure-password" }
  });
  assert.equal(adminSignup.response.status, 201);
  const db = new DatabaseSync(dbPath);
  db.prepare("UPDATE users SET role = 'admin' WHERE email = ?").run("reviewer@example.test");
  db.close();
  const adminLogin = await request("/api/login", {
    method: "POST",
    body: { email: "reviewer@example.test", password: "another-secure-password" }
  });
  assert.equal(adminLogin.response.status, 200);
  const adminCookie = adminLogin.cookie;

  const adminClip = await request("/api/clips", {
    method: "POST",
    cookie: adminCookie,
    body: { url: "https://www.tiktok.com/@demo/video/50", views: 1000 }
  });
  assert.equal(adminClip.response.status, 403);
  const adminWithdrawal = await request("/api/withdrawals", {
    method: "POST",
    cookie: adminCookie,
    body: {
      bankName: "Demo Bank",
      bankCode: "058",
      accountName: "Clipper",
      accountNumber: "1234567890",
      amountKobo: 100,
      idempotencyKey: "11111111-1111-4111-8111-111111111111"
    }
  });
  assert.equal(adminWithdrawal.response.status, 403);

  const clip = await request("/api/clips", {
    method: "POST",
    cookie: userCookie,
    body: { url: "https://www.tiktok.com/@demo/video/42", views: 20000 }
  });
  assert.equal(clip.response.status, 201);
  const duplicateClip = await request("/api/clips", {
    method: "POST",
    cookie: userCookie,
    body: { url: "https://tiktok.com/@demo/video/42?utm_source=duplicate", views: 99999 }
  });
  assert.equal(duplicateClip.response.status, 409);
  const overflowClip = await request("/api/clips", {
    method: "POST",
    cookie: userCookie,
    body: { url: "https://www.tiktok.com/@demo/video/overflow", views: 100 }
  });
  assert.equal(overflowClip.response.status, 201);
  const overflowApproval = await request(`/api/admin/clips/${overflowClip.content.id}/review`, {
    method: "POST",
    cookie: adminCookie,
    body: { decision: "approve", verifiedViews: Number.MAX_SAFE_INTEGER }
  });
  assert.equal(overflowApproval.response.status, 400);
  const rejectOverflow = await request(`/api/admin/clips/${overflowClip.content.id}/review`, {
    method: "POST",
    cookie: adminCookie,
    body: { decision: "reject", note: "Test overflow guard" }
  });
  assert.equal(rejectOverflow.response.status, 200);

  const unauthorizedQueue = await request("/api/admin/review-queue", { cookie: userCookie });
  assert.equal(unauthorizedQueue.response.status, 403);

  let dashboard = await request("/api/dashboard", { cookie: userCookie });
  assert.equal(dashboard.content.balanceKobo, 0);
  assert.equal(dashboard.content.approvedViews, 0);
  assert.equal(dashboard.content.clips.find(item => item.id === clip.content.id).status, "pending");

  const approved = await request(`/api/admin/clips/${clip.content.id}/review`, {
    method: "POST",
    cookie: adminCookie,
    body: { decision: "approve", verifiedViews: 19000 }
  });
  assert.equal(approved.response.status, 200);
  const duplicateReview = await request(`/api/admin/clips/${clip.content.id}/review`, {
    method: "POST",
    cookie: adminCookie,
    body: { decision: "approve", verifiedViews: 19000 }
  });
  assert.equal(duplicateReview.response.status, 404);
  dashboard = await request("/api/dashboard", { cookie: userCookie });
  assert.equal(dashboard.content.balanceKobo, 950000);
  assert.equal(dashboard.content.approvedViews, 19000);
  const auditDb = new DatabaseSync(dbPath);
  const auditEntry = auditDb.prepare("SELECT actor_id, action FROM admin_audit WHERE subject_id = ?").get(clip.content.id);
  auditDb.close();
  assert.equal(auditEntry.action, "clip_approve");
  assert.equal(auditEntry.actor_id, adminLogin.content.user.id);

  const invalidUrl = await request("/api/clips", {
    method: "POST",
    cookie: userCookie,
    body: { url: "https://example.com/video", views: 1 }
  });
  assert.equal(invalidUrl.response.status, 400);

  const overdraw = await request("/api/withdrawals", {
    method: "POST",
    cookie: userCookie,
    body: {
      bankName: "Demo Bank",
      bankCode: "058",
      accountName: "Clipper",
      accountNumber: "1234567890",
      amountKobo: 950001,
      idempotencyKey: "22222222-2222-4222-8222-222222222222"
    }
  });
  assert.equal(overdraw.response.status, 400);
  dashboard = await request("/api/dashboard", { cookie: userCookie });
  assert.equal(dashboard.content.balanceKobo, 950000);

  const withdrawal = await request("/api/withdrawals", {
    method: "POST",
    cookie: userCookie,
    body: {
      bankName: "Demo Bank",
      bankCode: "058",
      accountName: "Clipper",
      accountNumber: "1234567890",
      amountKobo: 500000,
      idempotencyKey: "33333333-3333-4333-8333-333333333333"
    }
  });
  assert.equal(withdrawal.response.status, 201);
  const retryWithdrawal = await request("/api/withdrawals", {
    method: "POST",
    cookie: userCookie,
    body: {
      bankName: "Demo Bank",
      bankCode: "058",
      accountName: "Clipper",
      accountNumber: "1234567890",
      amountKobo: 500000,
      idempotencyKey: "33333333-3333-4333-8333-333333333333"
    }
  });
  assert.equal(retryWithdrawal.response.status, 201);
  assert.equal(retryWithdrawal.content.id, withdrawal.content.id);
  const reusedKey = await request("/api/withdrawals", {
    method: "POST",
    cookie: userCookie,
    body: {
      bankName: "Different Bank",
      bankCode: "058",
      accountName: "Clipper",
      accountNumber: "1234567890",
      amountKobo: 500000,
      idempotencyKey: "33333333-3333-4333-8333-333333333333"
    }
  });
  assert.equal(reusedKey.response.status, 409);
  dashboard = await request("/api/dashboard", { cookie: userCookie });
  assert.equal(dashboard.content.balanceKobo, 450000);

  const queue = await request("/api/admin/review-queue", { cookie: adminCookie });
  assert.equal(queue.content.withdrawals.length, 1);
  assert.equal(queue.content.withdrawals[0].bankName, "Demo Bank");
  assert.equal(queue.content.withdrawals[0].accountNumber, "1234567890");
  const privateDataDb = new DatabaseSync(dbPath);
  const storedPayout = privateDataDb.prepare(`
    SELECT bank_name_encrypted, account_number_encrypted FROM withdrawals WHERE id = ?
  `).get(withdrawal.content.id);
  privateDataDb.close();
  assert.notEqual(storedPayout.bank_name_encrypted, "Demo Bank");
  assert.notEqual(storedPayout.account_number_encrypted, "1234567890");

  const refunded = await request(`/api/admin/withdrawals/${withdrawal.content.id}/review`, {
    method: "POST",
    cookie: adminCookie,
    body: { decision: "reject", note: "Payout account needs correction" }
  });
  assert.equal(refunded.response.status, 200);
  dashboard = await request("/api/dashboard", { cookie: userCookie });
  assert.equal(dashboard.content.balanceKobo, 950000);
  assert.equal(dashboard.content.withdrawals[0].status, "rejected");

  const secondWithdrawal = await request("/api/withdrawals", {
    method: "POST",
    cookie: userCookie,
    body: {
      bankName: "Demo Bank",
      bankCode: "058",
      accountName: "Clipper",
      accountNumber: "1234567890",
      amountKobo: 250000,
      idempotencyKey: "44444444-4444-4444-8444-444444444444"
    }
  });
  assert.equal(secondWithdrawal.response.status, 201);
  const transfer = await request(`/api/admin/withdrawals/${secondWithdrawal.content.id}/paystack`, {
    method: "POST",
    cookie: adminCookie,
    body: {}
  });
  assert.equal(transfer.response.status, 200);
  assert.equal(transfer.content.status, "otp_required");
  assert.equal(paystackCalls.some(call => call.url.endsWith("/transfer")), true);
  const adminQueue = await request("/api/admin/review-queue", { cookie: adminCookie });
  assert.equal(adminQueue.content.withdrawals[0].status, "otp_required");
  const otp = await request(`/api/admin/withdrawals/${secondWithdrawal.content.id}/paystack/otp`, {
    method: "POST",
    cookie: adminCookie,
    body: { otp: "123456" }
  });
  assert.equal(otp.response.status, 200);
  assert.equal(otp.content.status, "processing");

  const successEvent = JSON.stringify({
    event: "transfer.success",
    data: { reference: transfer.content.reference, amount: 250000, currency: "NGN" }
  });
  const signature = createHmac("sha512", "sk_test_clippay").update(successEvent).digest("hex");
  const webhook = await request("/api/webhooks/paystack", {
    method: "POST",
    body: JSON.parse(successEvent),
    signature
  });
  assert.equal(webhook.response.status, 200);
  const duplicateWebhook = await request("/api/webhooks/paystack", {
    method: "POST",
    body: JSON.parse(successEvent),
    signature
  });
  assert.equal(duplicateWebhook.response.status, 200);
  dashboard = await request("/api/dashboard", { cookie: userCookie });
  assert.equal(dashboard.content.balanceKobo, 700000);
  assert.equal(dashboard.content.withdrawals[0].status, "paid");
  const reversalEvent = JSON.stringify({
    event: "transfer.reversed",
    data: { reference: transfer.content.reference, amount: 250000, currency: "NGN" }
  });
  const reversalSignature = createHmac("sha512", "sk_test_clippay").update(reversalEvent).digest("hex");
  const reversalWebhook = await request("/api/webhooks/paystack", {
    method: "POST",
    body: JSON.parse(reversalEvent),
    signature: reversalSignature
  });
  assert.equal(reversalWebhook.response.status, 200);
  dashboard = await request("/api/dashboard", { cookie: userCookie });
  assert.equal(dashboard.content.balanceKobo, 950000);
  assert.equal(dashboard.content.withdrawals[0].status, "failed");
  const unsignedWebhook = await request("/api/webhooks/paystack", {
    method: "POST",
    body: JSON.parse(successEvent),
    signature: "0".repeat(128)
  });
  assert.equal(unsignedWebhook.response.status, 401);

  const failedWithdrawal = await request("/api/withdrawals", {
    method: "POST",
    cookie: userCookie,
    body: {
      bankName: "Demo Bank",
      bankCode: "058",
      accountName: "Clipper",
      accountNumber: "1234567890",
      amountKobo: 10000,
      idempotencyKey: "66666666-6666-4666-8666-666666666666"
    }
  });
  assert.equal(failedWithdrawal.response.status, 201);
  nextTransferStatus = "pending";
  const failedTransfer = await request(`/api/admin/withdrawals/${failedWithdrawal.content.id}/paystack`, {
    method: "POST",
    cookie: adminCookie,
    body: {}
  });
  assert.equal(failedTransfer.response.status, 200);
  const failureEvent = JSON.stringify({
    event: "transfer.failed",
    data: { reference: failedTransfer.content.reference, amount: 10000, currency: "NGN" }
  });
  const failureSignature = createHmac("sha512", "sk_test_clippay").update(failureEvent).digest("hex");
  const failureWebhook = await request("/api/webhooks/paystack", {
    method: "POST",
    body: JSON.parse(failureEvent),
    signature: failureSignature
  });
  assert.equal(failureWebhook.response.status, 200);
  dashboard = await request("/api/dashboard", { cookie: userCookie });
  assert.equal(dashboard.content.balanceKobo, 950000);
  assert.equal(dashboard.content.withdrawals[0].status, "failed");

  const uncertainWithdrawal = await request("/api/withdrawals", {
    method: "POST",
    cookie: userCookie,
    body: {
      bankName: "Demo Bank",
      bankCode: "058",
      accountName: "Clipper",
      accountNumber: "1234567890",
      amountKobo: 1000,
      idempotencyKey: "77777777-7777-4777-8777-777777777777"
    }
  });
  assert.equal(uncertainWithdrawal.response.status, 201);
  nextTransferHttpStatus = 500;
  const uncertainTransfer = await request(`/api/admin/withdrawals/${uncertainWithdrawal.content.id}/paystack`, {
    method: "POST",
    cookie: adminCookie,
    body: {}
  });
  assert.equal(uncertainTransfer.response.status, 502);
  assert.match(uncertainTransfer.content.error, /remains reserved and processing/);
  dashboard = await request("/api/dashboard", { cookie: userCookie });
  assert.equal(dashboard.content.balanceKobo, 949000);
  assert.equal(dashboard.content.withdrawals[0].status, "processing");
  nextTransferHttpStatus = 200;
  const duplicateUncertainTransfer = await request(`/api/admin/withdrawals/${uncertainWithdrawal.content.id}/paystack`, {
    method: "POST",
    cookie: adminCookie,
    body: {}
  });
  assert.equal(duplicateUncertainTransfer.response.status, 409);

  const logout = await request("/api/logout", { method: "POST", cookie: userCookie, body: {} });
  assert.equal(logout.response.status, 200);
  const afterLogout = await request("/api/dashboard", { cookie: userCookie });
  assert.equal(afterLogout.response.status, 401);
});

test("withdrawal requests stay disabled until payout-detail encryption is configured", async t => {
  const directory = await mkdtemp(join(tmpdir(), "clippay-no-key-"));
  const app = createApp({ dbPath: join(directory, "test.sqlite"), piiKey: "" });
  await new Promise(resolve => app.server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${app.server.address().port}`;

  t.after(async () => {
    await new Promise(resolve => app.server.close(resolve));
    app.close();
    await rm(directory, { recursive: true, force: true });
  });

  const signupResponse = await fetch(`${origin}/api/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify({ name: "Member", email: "no-key@example.test", password: "a-secure-demo-password" })
  });
  const cookie = signupResponse.headers.get("set-cookie").split(";")[0];
  const withdrawalResponse = await fetch(`${origin}/api/withdrawals`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin, Cookie: cookie },
    body: JSON.stringify({
      bankName: "Demo Bank",
      accountNumber: "1234567890",
      amountKobo: 100,
      idempotencyKey: "55555555-5555-4555-8555-555555555555"
    })
  });
  assert.equal(withdrawalResponse.status, 503);
});

test("upgrades the previous withdrawal table without dropping existing rows", async t => {
  const directory = await mkdtemp(join(tmpdir(), "clippay-migration-"));
  const dbPath = join(directory, "legacy.sqlite");
  const legacy = new DatabaseSync(dbPath);
  legacy.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE users (id TEXT PRIMARY KEY);
    INSERT INTO users (id) VALUES ('legacy-user');
    CREATE TABLE withdrawals (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      amount_kobo INTEGER NOT NULL CHECK (amount_kobo > 0),
      idempotency_key TEXT NOT NULL,
      request_hash TEXT NOT NULL,
      bank_name_encrypted TEXT NOT NULL,
      account_number_encrypted TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'rejected')),
      payout_reference TEXT,
      review_note TEXT,
      created_at TEXT NOT NULL,
      reviewed_at TEXT
    );
    INSERT INTO withdrawals (
      id, user_id, amount_kobo, idempotency_key, request_hash,
      bank_name_encrypted, account_number_encrypted, status, created_at
    ) VALUES (
      'legacy-withdrawal', 'legacy-user', 5000, 'legacy-key', 'legacy-hash',
      'encrypted-bank', 'encrypted-account', 'pending', '2026-01-01T00:00:00.000Z'
    );
    CREATE INDEX withdrawals_review_queue ON withdrawals(status, created_at);
  `);
  legacy.close();

  const app = createApp({ dbPath, piiKey: "" });
  try {
    const migrated = new DatabaseSync(dbPath);
    const row = migrated.prepare("SELECT id, status, amount_kobo FROM withdrawals").get();
    const schema = migrated.prepare("SELECT sql FROM sqlite_master WHERE name = 'withdrawals'").get().sql;
    migrated.close();
    assert.equal(row.id, "legacy-withdrawal");
    assert.equal(row.status, "pending");
    assert.equal(row.amount_kobo, 5000);
    assert.ok(schema.includes("'processing'"));
  } finally {
    app.close();
    await rm(directory, { recursive: true, force: true });
  }
});
