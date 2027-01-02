// The release Mac signs the Windows archive after CI has installed and tried it.
// Nothing from the archive runs here. The caller checks the CI run.
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdtempSync, readdirSync, renameSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const required = [
  "bin/raea.exe",
  "share/raea/sdk/bin/raea.exe",
  "share/raea/bin/bun.exe",
  "share/raea/bin/ffmpeg.exe",
  "share/raea/bin/ffprobe.exe",
  "share/raea/bin/rays.dll",
];
// A bad signature must fail verification, never be mistaken for a missing one and silently replaced.
export async function certificate(file) {
  const pe = Bun.file(file);
  const head = Buffer.from(await pe.slice(0, 64).arrayBuffer());
  if (head.length < 64 || head.readUInt16LE(0) !== 0x5a4d)
    throw new Error("Not a Windows binary: " + file);
  const offset = head.readUInt32LE(60);
  const table = Buffer.from(await pe.slice(offset, offset + 176).arrayBuffer());
  if (table.length < 176 || table.readUInt32LE(0) !== 0x4550 || table.readUInt16LE(24) !== 0x20b)
    throw new Error("Not a PE32+ binary: " + file);
  // PE signature, COFF header, optional header, then directory number four (security).
  const entry = 24 + 112 + 4 * 8;
  return table.readUInt32LE(entry) !== 0 || table.readUInt32LE(entry + 4) !== 0;
}

function verify(file) {
  const ca = process.env.RAEA_SIGN_CA;
  const args = ["verify", ...(ca ? ["-CAfile", ca, "-TSA-CAfile", ca] : []), "-in", file];
  const output = execFileSync("osslsigncode", args, { encoding: "utf8" });
  if (
    !output.includes("Signature verification: ok") ||
    !output.includes("Timestamp Server Signature verification: ok")
  )
    throw new Error("An Authenticode signature and trusted timestamp are required on " + file);
}

function sign(files) {
  const {
    RAEA_SIGN_ACCOUNT: account,
    RAEA_SIGN_PROFILE: profile,
    RAEA_SIGN_ENDPOINT: endpoint,
  } = process.env;
  if (!account || !profile || !endpoint)
    throw new Error(
      "Set RAEA_SIGN_ACCOUNT, RAEA_SIGN_PROFILE and RAEA_SIGN_ENDPOINT for Azure Artifact Signing",
    );
  if (!/^[a-z0-9-]+\.codesigning\.azure\.net$/i.test(endpoint))
    throw new Error("RAEA_SIGN_ENDPOINT must be an Azure Artifact Signing host name");
  const token = execFileSync(
    "az",
    [
      "account",
      "get-access-token",
      "--resource",
      "https://codesigning.azure.net",
      "--query",
      "accessToken",
      "-o",
      "tsv",
    ],
    { encoding: "utf8" },
  ).trim();
  if (!token) throw new Error("Sign in to Azure before preparing a Windows release");
  execFileSync(
    "jsign",
    [
      "--storetype",
      "TRUSTEDSIGNING",
      "--keystore",
      endpoint,
      "--storepass",
      "env:AZURE_ACCESS_TOKEN",
      "--alias",
      account + "/" + profile,
      "--alg",
      "SHA-256",
      "--tsaurl",
      "http://timestamp.acs.microsoft.com",
      "--tsmode",
      "RFC3161",
      "--name",
      "raea",
      "--url",
      "https://raea.io",
      ...files,
    ],
    { stdio: "inherit", env: { ...process.env, AZURE_ACCESS_TOKEN: token } },
  );
}

/** Keep verified vendor signatures. Check newly signed files independently, including native Bun addons. */
export async function signTree(root) {
  const files = [];
  for (const rel of readdirSync(root, { recursive: true })) {
    const at = join(root, rel),
      stat = lstatSync(at);
    if (stat.isSymbolicLink()) throw new Error("Unexpected link: " + rel);
    if (stat.isFile() && /\.(exe|dll|node)$/i.test(rel)) files.push(at);
  }
  for (const rel of required)
    if (!files.includes(join(root, rel))) throw new Error("Missing Windows binary: " + rel);
  const unsigned = [];
  for (const at of files) {
    if (await certificate(at)) verify(at);
    else unsigned.push(at);
  }
  if (unsigned.length) sign(unsigned);
  for (const at of unsigned) verify(at);
  console.log(`Windows: ${unsigned.length} signed, ${files.length} verified with timestamps`);
}

if (import.meta.main) {
  const [source, target, version] = process.argv.slice(2);
  if (!source || !target || !version || existsSync(target))
    throw new Error("Expected an input ZIP, new output ZIP and version");
  const work = mkdtempSync(join(dirname(resolve(target)), ".windows-"));
  try {
    const input = join(work, "input");
    execFileSync("unzip", ["-q", resolve(source), "-d", input]);
    const root = join(input, "raea");
    if (!lstatSync(root).isDirectory()) throw new Error("Invalid archive root");
    if ((await Bun.file(join(root, "share/raea/package.json")).json()).version !== version)
      throw new Error("Wrong Windows package version");
    await signTree(root);
    execFileSync("zip", ["-qr", join(work, "signed.zip"), "raea"], { cwd: input });
    execFileSync("unzip", ["-tq", join(work, "signed.zip")]);
    renameSync(join(work, "signed.zip"), resolve(target));
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
