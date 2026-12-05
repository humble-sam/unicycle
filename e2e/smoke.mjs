/**
 * Browser smoke test, round 2 (two real browser sessions, mobile viewport):
 *   signup (API, with college) → login (UI) → Home Joined/Everything → join a community → anonymous post (UI)
 *   → second user votes + comments → community chat between two sessions (realtime) → DM started from the post
 *   (UI, anonymous) → recipient accepts the request → freelancing task posted → marketplace filters → report.
 *
 *   node e2e/smoke.mjs [baseUrl=http://localhost:3000] [apiUrl=<baseUrl>/api]
 * Requires the app and API running, plus Chrome or Edge installed. Creates throwaway @example.test accounts.
 */
import { chromium } from "playwright-core";
import { randomBytes } from "node:crypto";

const BASE = process.argv[2] || "http://localhost:3000";
const API = process.argv[3] || `${BASE}/api`;
const stamp = Date.now().toString(36);
const results = [];
const step = async (name, fn) => {
  const t = Date.now();
  try { await fn(); results.push({ name, ok: true, ms: Date.now() - t }); console.log(`  ✓ ${name} (${Date.now() - t} ms)`); }
  catch (e) { results.push({ name, ok: false, error: e.message }); console.log(`  ✗ ${name}\n      ${e.message.split("\n")[0]}`); throw e; }
};

async function collegeId(name) {
  const res = await fetch(`${API}/colleges`);
  const data = await res.json();
  for (const city of data.cities) for (const c of city.colleges) if (c.name === name) return c.id;
  throw new Error(`college not found: ${name}`);
}

async function apiSignup(name) {
  const email = `e2e.${name.toLowerCase()}.${stamp}@example.test`;
  const testPass = randomBytes(8).toString("hex");
  const res = await fetch(`${API}/auth/signup`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: testPass, fullName: `${name} E2E`, collegeId: await collegeId("IIIT Bhopal"), consent: "true" }),
  });
  const data = await res.json();
  if (res.status !== 201) throw new Error(`signup failed: ${JSON.stringify(data)}`);
  return { email, password: testPass, name: `${name} E2E` };
}

async function login(page, user) {
  await page.goto(`${BASE}/auth`);
  await page.fill("#email", user.email);
  await page.fill("#password", user.password);
  await page.locator("form button[type=submit]").click();
  await page.waitForURL(/\/home/, { timeout: 15000 });
}

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "chrome", headless: process.env.HEADED !== "1" });
const ctxA = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const ctxB = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const a = await ctxA.newPage();
const b = await ctxB.newPage();
const errors = [];
for (const [who, p] of [["A", a], ["B", b]]) p.on("pageerror", (e) => errors.push(`${who}: ${e.message}`));

console.log(`Smoke test against ${BASE}`);
let userA; let userB; let postTitle; let postUrl;
try {
  await step("create two accounts (with college + consent)", async () => { userA = await apiSignup("Asha"); userB = await apiSignup("Bilal"); });
  await step("log in through the UI (both sessions)", async () => { await login(a, userA); await login(b, userB); });

  await step("Home: Joined feed and Everything tab with eligible communities", async () => {
    await a.getByRole("tab", { name: "Everything" }).click();
    await a.getByText("MBA Zone").first().waitFor({ timeout: 10000 });
    if (await a.getByText("Lucknow City").count()) throw new Error("ineligible community shown");
  });

  await step("join MBA Zone (state survives refresh)", async () => {
    await a.goto(`${BASE}/c/mba-zone`);
    const join = a.getByRole("button", { name: /^join$/i }).first();
    await join.click();
    await a.getByRole("button", { name: /joined/i }).first().waitFor({ timeout: 10000 });
    await a.reload();
    await a.getByRole("button", { name: /joined/i }).first().waitFor({ timeout: 10000 });
  });

  await step("create an anonymous post (identity chip visible)", async () => {
    postTitle = `E2E smoke post ${stamp}`;
    await a.goto(`${BASE}/c/iiit-bhopal/submit`);
    await a.getByText(/Posting anonymously as/).waitFor({ timeout: 10000 });
    await a.fill("#title", postTitle);
    await a.getByRole("button", { name: /^post$/i }).click();
    await a.waitForURL(/\/p\//, { timeout: 15000 });
    await a.getByRole("heading", { name: postTitle }).waitFor();
    if (await a.getByText("Asha E2E").count()) throw new Error("real name shown on an anonymous post");
    postUrl = a.url();
  });

  await step("second user upvotes and comments", async () => {
    await b.goto(postUrl);
    await b.getByRole("button", { name: "Upvote" }).first().click();
    await b.getByRole("button", { name: "Upvote", pressed: true }).first().waitFor({ timeout: 8000 });
    await b.getByPlaceholder("Add a comment…").fill("Nice one — from the other browser.");
    await b.getByRole("button", { name: /^comment$/i }).click();
    await b.getByText("Nice one — from the other browser.").waitFor({ timeout: 8000 });
  });

  await step("community chat delivers a message to the other session (realtime)", async () => {
    await a.goto(`${BASE}/c/iiit-bhopal/chat`);
    await b.goto(`${BASE}/c/iiit-bhopal/chat`);
    await a.locator("#chat-input").waitFor({ timeout: 10000 });
    await b.locator("#chat-input").waitFor({ timeout: 10000 });
    await a.waitForTimeout(1500);
    const text = `hello from A ${stamp}`;
    await a.fill("#chat-input", text);
    await a.getByRole("button", { name: "Send" }).click();
    await b.getByText(text).waitFor({ timeout: 20000 });
  });

  await step("DM started from the post lands in Requests; recipient accepts", async () => {
    await b.goto(postUrl);
    await b.getByRole("button", { name: /^message$/i }).first().click();
    await b.getByRole("dialog").getByRole("textbox").fill(`Hi from B ${stamp}`);
    await b.getByRole("dialog").getByRole("button", { name: /^send$/i }).click();
    await b.waitForURL(/\/messages\//, { timeout: 15000 });
    await a.goto(`${BASE}/messages?box=requests`);
    await a.getByRole("link").filter({ hasText: `Hi from B ${stamp}` }).first().click();
    await a.getByRole("button", { name: /^accept$/i }).click();
    await a.locator("#chat-input").waitFor({ timeout: 10000 });
  });

  await step("post a freelancing task", async () => {
    await a.goto(`${BASE}/freelancing/new`);
    await a.getByPlaceholder("e.g. Edit a 30-second reel").fill(`E2E task ${stamp}`);
    await a.locator("textarea").first().fill("Automated smoke test task — please ignore.");
    await a.locator("select").first().selectOption("writing");
    await a.getByPlaceholder("200").fill("150");
    await a.getByRole("button", { name: /post task/i }).click();
    await a.waitForURL(/\/freelancing\/[0-9a-f-]{36}/, { timeout: 15000 });
  });

  await step("marketplace filters are reflected in the URL", async () => {
    await b.goto(`${BASE}/browse`);
    await b.getByRole("button", { name: /electronics/i }).first().click();
    await b.waitForURL(/category=electronics/, { timeout: 8000 });
  });

  await step("report the post", async () => {
    await b.goto(postUrl);
    await b.getByRole("button", { name: "Post options" }).first().click();
    await b.getByRole("menuitem", { name: /report/i }).click();
    await b.getByRole("dialog").getByText(/spam/i).first().click();
    await b.getByRole("dialog").getByRole("button", { name: /report|send|submit/i }).last().click();
    await b.getByText(/moderators will review/i).waitFor({ timeout: 8000 });
  });
} catch {
  // reported below
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.ok).length;
if (errors.length) console.log(`\nPage errors:\n  ${errors.join("\n  ")}`);
console.log(`\n${results.length - failed}/${results.length} steps passed${errors.length ? `, ${errors.length} page error(s)` : ""}`);
process.exit(failed || errors.length ? 1 : 0);
