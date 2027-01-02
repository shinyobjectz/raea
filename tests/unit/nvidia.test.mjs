import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import { nvidiaDevices, walled, walls } from "../../sdk/wall.ts";

test("only numbered cards, control and UVM character devices qualify", () => {
  const names = [
    "nvidia0",
    "nvidiactl",
    "nvidia-uvm",
    "nvidia12",
    "nvidia-modeset",
    "nvidia-uvm-tools",
    "nvidia-caps",
    "nvidia2",
    "nvidia3x",
  ];
  assert.deepEqual(
    nvidiaDevices(names.map((name) => ({ name, isCharacterDevice: () => name !== "nvidia2" }))),
    ["/dev/nvidia0", "/dev/nvidiactl", "/dev/nvidia-uvm", "/dev/nvidia12"],
  );
});

test("Bubblewrap exposes NVIDIA nodes only to graphics jobs", { skip: !walls() }, () => {
  const devices = nvidiaDevices(readdirSync("/dev", { withFileTypes: true })).sort();
  for (const nvidia of [false, true]) {
    const [command, ...args] = walled(
      [
        process.execPath,
        "-e",
        'console.log(JSON.stringify(require("node:fs").readdirSync("/dev").filter(f=>f.startsWith("nvidia")).map(f=>"/dev/"+f).sort()))',
      ],
      { change: [], nvidia, must: true },
    );
    const r = spawnSync(command, args, { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout), nvidia ? devices : []);
  }
});

test("a render node without VAAPI still allows FFmpeg to encode", {
  skip: process.platform !== "linux" || !Bun.which("ffmpeg"),
}, async () => {
  const path = new URL("../../sdk/ffmpeg.ts", import.meta.url).href;
  const r = spawnSync(
    process.execPath,
    [
      "-e",
      `import {encoder,chip} from "${path}";
    console.log(JSON.stringify({args:encoder(),decoder:chip({codec:'h264',format:'yuv420p'})}));`,
    ],
    { encoding: "utf8", env: { ...process.env, RAEA_VIDEO_DEVICE: "/dev/does-not-exist" } },
  );
  assert.equal(r.status, 0, r.stderr);
  const { args, decoder } = JSON.parse(r.stdout);
  assert.match(args.join(" "), /h264_nvenc|libx264|libopenh264/);
  assert.equal(decoder, undefined);
});
