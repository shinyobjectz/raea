// No signing keys or network needed. Test the decisions made before contacting Azure.
import assert from "node:assert/strict";
import { test } from "node:test";
import { certificate, signTree } from "../../deploy/engine/sign-windows.mjs";
import { clear, folder, lend } from "./clear.mjs";

function fixture(t) {
  const { root, put } = folder("signing");
  t.after(() => clear(root));
  const pe = Buffer.alloc(512);
  pe.write("MZ");
  pe.writeUInt32LE(128, 60);
  pe.write("PE", 128);
  pe.writeUInt16LE(0x20b, 128 + 24);
  return { root, put, pe };
}
test("Windows native add-ons with a certificate table need independent verification", async (t) => {
  const { pe, put } = fixture(t);
  assert.equal(await certificate(put("plain.dll", pe)), false);
  pe.writeUInt32LE(456, 128 + 24 + 112 + 4 * 8);
  pe.writeUInt32LE(56, 128 + 24 + 112 + 4 * 8 + 4);
  assert.equal(await certificate(put("vendor.node", pe)), true);
  await assert.rejects(certificate(put("broken.exe", "text")), /Not a Windows binary/);
});

test("a release requires both launchers, checks nested native files and refuses missing credentials", async (t) => {
  const { root, put, pe } = fixture(t);
  const restore = lend({
    RAEA_SIGN_ENDPOINT: undefined,
    RAEA_SIGN_PROFILE: undefined,
    RAEA_SIGN_ACCOUNT: undefined,
  });
  t.after(restore);
  put("bin/raea.exe", pe);
  await assert.rejects(signTree(root), /Missing Windows binary/);
  for (const name of [
    "sdk/bin/raea.exe",
    "bin/bun.exe",
    "bin/ffmpeg.exe",
    "bin/ffprobe.exe",
    "bin/rays.dll",
  ])
    put("share/raea/" + name, pe);
  await assert.rejects(signTree(root), /RAEA_SIGN_PROFILE/);
  put("share/raea/node_modules/sample/plugin.NODE", "invalid");
  await assert.rejects(signTree(root), /Not a Windows binary/);
});
