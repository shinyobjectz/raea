// Simplified Chinese localization: locale detection, lossless translation, persistence, and on-demand pack bundling.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  detectLang,
  LOCALES,
  lang,
  langPref,
  onLang,
  setLang,
  setLangPack,
  translate,
} from "../../ui/lang.ts";
import { ZH_EXACT, ZH_PATTERNS } from "../../ui/lang-zh.ts";
import { page } from "../../ui/page.ts";

setLangPack({ exact: ZH_EXACT, patterns: ZH_PATTERNS });

test("detectLang checks browser languages and OS/system locale", () => {
  assert.equal(detectLang({ languages: ["zh-CN", "en-US"], systemLocale: "en-US" }), "zh");
  assert.equal(detectLang({ languages: ["zh-Hant-TW"], systemLocale: "en-US" }), "en");
  assert.equal(detectLang({ languages: ["en-US"], systemLocale: "zh-Hans-CN" }), "en");
  assert.equal(detectLang({ languages: ["en-US", "zh-CN"], systemLocale: "en-US" }), "en");
  assert.equal(detectLang({ languages: ["en-US"], systemLocale: "en-US" }), "en");
  assert.equal(detectLang({ languages: [], systemLocale: "zh-Hans-CN" }), "zh");
  assert.equal(detectLang({ languages: ["zh-HK"] }), "en");
  assert.equal(translate("constructor", "zh"), "constructor");
  assert.equal(translate("Workspace: D’Arcy", "zh"), "工作区：D’Arcy");
  assert.equal(detectLang({ languages: ["ja-JP"], systemLocale: "en-GB" }), "en");
});

test("translate covers raea UI copy and safe dynamic patterns without mangling entities", () => {
  assert.equal(translate("All projects", "zh"), "全部项目");
  assert.equal(translate("Settings", "zh"), "设置");
  assert.equal(translate("Language", "zh"), "语言");
  assert.equal(translate("System", "zh"), "跟随系统");
  assert.equal(translate("As the computer", "zh"), "跟随系统");
  assert.equal(translate("Couldn’t finish", "zh"), "未能完成");
  assert.equal(translate("  Approve  ", "zh"), "  通过  ");
  assert.equal(translate("Workspace: Acme", "zh"), "工作区：Acme");
  assert.equal(translate("Hand to Ana", "zh"), "交给 Ana");
  assert.equal(translate("Stops at $50 a month", "zh"), "每月上限 $50");
  assert.equal(translate("2 to review", "zh"), "2 项待审片");
  assert.equal(translate("3 comments nobody has answered", "zh"), "3 条评论待回复");
  assert.equal(translate("2 spaces, 4 people", "zh"), "2 个空间，4 位成员");
  assert.equal(translate("Open Settings", "zh"), "打开设置");

  // English passthrough & user/brand entities stay untouched
  assert.equal(translate("All projects", "en"), "All projects");
  assert.equal(translate("Sunmelt", "zh"), "Sunmelt");
  assert.equal(translate("Ana Ruiz", "zh"), "Ana Ruiz");
  assert.equal(translate("Hooks for the spring drop", "zh"), "Hooks for the spring drop");
  assert.equal(translate("Claude", "zh"), "Claude");
  assert.equal(translate("Meta Ads", "zh"), "Meta Ads");
  assert.equal(translate("Open Sunmelt", "zh"), "Open Sunmelt");
});

test("setLang updates preference, notifies listeners, and exposes 3-way locales", () => {
  assert.deepEqual(
    LOCALES.map((l) => l.id),
    ["system", "zh", "en"],
  );
  const events = [];
  const off = onLang((resolved, pref) => events.push([resolved, pref]));
  try {
    assert.equal(setLang("zh"), "zh");
    assert.equal(langPref(), "zh");
    assert.equal(lang(), "zh");
    assert.equal(setLang("en"), "en");
    assert.equal(langPref(), "en");
    assert.equal(lang(), "en");
    setLang("system");
    assert.equal(langPref(), "system");
    assert.ok(events.length >= 2);
  } finally {
    off();
    setLang("system");
  }
});

test("lang-zh.js builds cleanly on demand without bloating app.js", async () => {
  const res = await page("lang-zh.js");
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type") ?? "", /text\/javascript/);
  const zh = await res.text();
  assert.ok(zh.includes("ZH_EXACT") && zh.includes("ZH_PATTERNS"));
  assert.ok(!/node:fs|bun:sqlite/.test(zh));
  const app = await (await page("app.js")).text();
  assert.ok(app.length < 480000, `app.js is ${app.length} letters`);
  assert.ok(!app.includes("全部项目"), "zh dictionary stays out of app.js");
});

test("no swallowed empty catch blocks in localization modules", () => {
  for (const file of ["../../ui/lang.ts", "../../ui/lang-zh.ts"]) {
    const src = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.doesNotMatch(src, /catch\s*(?:\([^)]*\))?\s*\{\s*\}/);
  }
});

test("switching UI languages preserves project, space and profile names, comments and titles", async () => {
  const { chrome, CHROME } = await import("./chrome.ts");
  if (!CHROME) return;
  const { folder, clear } = await import("./clear.mjs");
  const { root, put } = folder("locale");
  const old = process.env.RAEA_HOME;
  process.env.RAEA_HOME = root + "/home";
  const { serve } = await import("../../sdk/serve.ts");
  put("workspace.md", "---\nname: Review\n---\n");
  put("people/sam.md", "---\nname: Done\n---\n");
  put("cedar/space.md", "---\nname: Search\n---\n");
  put("cedar/may/brief.md", "---\nname: Settings\n---\nReview");
  const s = serve(root, { port: 0, person: "sam" });
  let c;
  try {
    c = await chrome(s.url + "?lang=zh");
    const wait = async (condition) => {
      for (let tries = 0; tries < 100; tries++) {
        if (await c.run(condition)) return;
        await Bun.sleep(50);
      }
      assert.fail(condition + " " + c.said.join("\n"));
    };
    await wait(
      'document.querySelector("nav button[aria-label=设置]")!==null && document.body.innerText.includes("Settings")',
    );
    assert.equal(await c.run('document.querySelector("nav button").ariaLabel'), "工作区：Review");
    assert.ok(await c.run('!!document.querySelector("nav button[aria-label=Search]")'));
    await c.run('location.hash="/~settings/people/sam"');
    await wait('document.body.innerText.includes("English")');
    await c.run(
      `const user=document.createElement("blockquote");user.title="Review";user.textContent="Done";document.body.append(user);`,
    );
    for (const [button, lang] of [
      ["English", "en"],
      ["简体中文", "zh-CN"],
    ]) {
      await c.run(
        `[...document.querySelectorAll("button")].find(e=>e.innerText==="${button}").click()`,
      );
      await wait(
        `document.documentElement.lang==="${lang}" && !!document.querySelector("nav button[aria-label=${lang === "en" ? "Settings" : "设置"}]")`,
      );
      assert.deepEqual(
        await c.run(
          '[user.title,user.textContent,document.querySelector("input.raea-input")?.value]',
        ),
        ["Review", "Done", "Done"],
      );
    }
  } finally {
    await c?.close();
    s.stop(true);
    if (old === undefined) delete process.env.RAEA_HOME;
    else process.env.RAEA_HOME = old;
    clear(root);
  }
});
