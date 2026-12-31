// Pip — one vector drawing for both the live component and standalone animated SVGs.
(() => {
  const states = {
    // Seconds per loop, then the representative still as a fraction of that loop.
    idle: [5.2, 0],
    listening: [3.2, 0.16],
    thinking: [4, 0.44],
    speaking: [2.4, 0.5],
    working: [2.8, 0.22],
    searching: [3.6, 0.2],
    reading: [4, 0.45],
    writing: [3.2, 0.31],
    waiting: [4.8, 0.18],
    success: [2.6, 0.34],
    error: [2.2, 0.25],
    sleeping: [5, 0.4],
  };
  const emotions = {
    happy: [3.2, 0.45],
    excited: [2, 0.2],
    love: [3.2, 0.4],
    curious: [3.6, 0.36],
    surprised: [2.4, 0.22],
    confused: [3.2, 0.2],
    sad: [4, 0.4],
    angry: [2.4, 0.4],
    nervous: [2.8, 0.3],
    shy: [4, 0.32],
    playful: [3, 0.36],
    cool: [3.6, 0.4],
  };
  const loops = { ...states, ...emotions };
  const validState = (name) => (Object.hasOwn(loops, name) ? name : "idle");
  const validSpeed = (value) => Math.min(4, Math.max(0.1, Number(value) || 1));
  const validColor = (color) => (/^#[\da-f]{6}$/i.test(color) ? color : "#f52e46");

  function palette(color) {
    const channels = color
      .slice(1)
      .match(/../g)
      .map((v) => parseInt(v, 16));
    const tint = (f) =>
      "#" +
      channels
        .map((v) =>
          Math.max(0, Math.min(255, Math.round(f(v))))
            .toString(16)
            .padStart(2, "0"),
        )
        .join("");
    const [r, g, b] = channels;
    const light = r * 0.21 + g * 0.72 + b * 0.07 > 200;
    return {
      dark: tint((v) => 1.02 * v - 20),
      soft: tint((v) => 0.83 * v + 48),
      ink: light ? "#292835" : "#fff",
    };
  }

  // Each track closes automatically. Subcycles divide the loop by a whole number,
  // so even the fastest secondary motions land on the same frame at the seam.
  function draw(state, color, speed) {
    const seconds = loops[state][0] / speed;
    const { dark, soft, ink } = palette(color);
    const paint = "url(#fur)",
      iris = "url(#iris)";
    const is = (...names) => names.includes(state);
    function track(attr, values, times, cycles = 1, end = values[0]) {
      const transform = ["translate", "rotate", "scale"].includes(attr);
      const tag = transform
        ? `animateTransform attributeName="transform" type="${attr}"`
        : `animate attributeName="${attr}"`;
      const keys = times ? ` keyTimes="${[...times, 1].join(";")}"` : "";
      const easing =
        end !== values[0]
          ? ""
          : ` calcMode="spline" keySplines="${values.map(() => ".42 0 .28 1").join(";")}"`;
      return `<${tag} values="${[...values, end].join(";")}"${keys}${easing} dur="${seconds / cycles}s" repeatCount="indefinite"/>`;
    }
    const group = (transform, inner) => `<g transform="${transform}">${inner}</g>`;
    const at = (x, y, inner) => group(`translate(${x} ${y})`, inner);
    const motion = (inner, ...tracks) =>
      tracks.reduce((html, t) => (t ? `<g>${t}${html}</g>` : html), inner);
    const move = (...a) => track("translate", ...a);
    const turn = (...a) => track("rotate", ...a);
    const spin = (s = 1, cycles = 1) => turn([0], null, cycles, s * 360);
    const scale = (...a) => track("scale", ...a);
    const fade = (...a) => track("opacity", ...a);
    const path = (d, fill = ink, anim = "") => `<path fill="${fill}" d="${d}">${anim}</path>`;
    const line = (d, w = 12, stroke = ink, anim = "") =>
      `<path fill="none" stroke="${stroke}" stroke-width="${w}" d="${d}">${anim}</path>`;
    const oval = (x, y, w, h, fill = ink) =>
      `<ellipse cx="${x}" cy="${y}" rx="${w}" ry="${h}" fill="${fill}"/>`;
    const dot = (x, y, r, fill) => oval(x, y, r, r, fill);
    const pair = (f) => f(-1) + f(1);
    const series = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join("");
    const glint = (size, fill = color) =>
      group(
        `scale(${size / 24})`,
        path("M0 -26 Q4 -5 23 0 Q4 4 0 26 Q-4 5 -23 0 Q-4 -4 0 -26", fill),
      );
    const heart = (fill) =>
      path(
        "M0 40 C-8 36 -49 8 -49 -15 C-49 -46 -13 -52 0 -28 C16 -52 49 -46 49 -15 C49 8 8 36 0 40",
        fill,
      );
    const star = path(
      "M-6 -44 Q0 -57 6 -44 L18 -20 L45 -16 Q57 -14 48 -5 L28 14 L33 42 Q35 53 23 47 L0 35 L-24 47 Q-35 53 -33 42 L-28 14 L-48 -5 Q-57 -14 -45 -16 L-18 -20Z",
    );
    const sparkle = (x, y, r, beat = 2) =>
      at(x, y, motion(glint(r), scale([1, 0.22], null, beat), turn([-12, 18], null, beat)));
    const rays = (x, y) =>
      at(
        x,
        y,
        motion(
          line("M0 0 l13 -29 M24 16 l28 -13 M35 39 l23 3", 11, color),
          scale([0.82, 1.12, 0.82], [0, 0.2, 0.5], 2),
        ),
      );

    // The left ear has two small notches. Moving its control points keeps the
    // entire silhouette a single path, including during the flick and rebound.
    const contour = (l, r) => `M242 338 Q244 333 244 314
      C244 302 ${255 + l * 0.5} 306 ${255 + l * 0.5} 300 C${255 + l * 0.5} 295 ${245 + l * 0.5} 295 ${245 + l * 0.5} 287
      C${245 + l * 0.5} 280 ${260 + l * 0.6} 280 ${260 + l * 0.6} 274 C${260 + l * 0.6} 268 ${246 + l * 0.7} 266 ${247 + l * 0.7} 258
      L${249 + l} ${216 - l * 0.4} C${250 + l} ${199 - l * 0.4} ${268 + l} ${194 - l * 0.4} ${279 + l} ${206 - l * 0.4}
      L361 305 Q369 314 383 313 L404 313 Q411 313 419 307 L${493 + r} ${253 + r * 0.5}
      C${505 + r} ${244 + r * 0.5} ${522 + r} ${256 + r * 0.5} ${519 + r} ${270 + r * 0.5} L500 365
      Q499 371 501 378 C526 452 476 517 405 517 H311 C226 517 178 418 231 353 Q240 343 242 338Z`;
    const flick = is("angry", "listening", "curious") ? 23 : is("sleeping", "sad") ? 6 : 14;
    const head = path(
      contour(0, 0),
      paint,
      track(
        "d",
        [
          contour(0, 0),
          contour(0, 0),
          contour(-flick, 0),
          contour(5, 0),
          contour(0, 0),
          contour(0, 0),
          contour(0, flick),
          contour(0, -4),
          contour(0, 0),
        ],
        [0, 0.13, 0.18, 0.23, 0.3, 0.62, 0.68, 0.73, 0.8],
      ),
    );
    const whiskers = pair((s) =>
      at(
        s < 0 ? 211 : 500,
        461,
        motion(
          line(s < 0 ? "M-13 -5 l-11 3 M-6 20 l-27 16" : "M18 -10 l11 5 M7 17 l25 18", 14, paint),
          turn([0, s * 9, 0, -s * 5], null, is("excited", "speaking", "working") ? 4 : 2),
        ),
      ),
    );
    const blink = scale(["1 1", "1 1", "1 .055", "1 1", "1 1"], [0, 0.71, 0.736, 0.774, 0.9]);
    function gaze(s) {
      switch (state) {
        case "idle":
          return move(
            ["0 0", "0 0", "10 -5", "10 -5", "0 0", "0 0", "-9 4", "-9 4", "0 0"],
            [0, 0.19, 0.23, 0.35, 0.41, 0.63, 0.68, 0.77, 0.83],
          );
        case "listening":
          return move(["10 -8", "12 -10", "8 -5", "8 -5"], null, 2);
        case "thinking":
          return move(["-7 -13", "-7 -13", "12 -16", "12 -16", "5 -12"], [0, 0.2, 0.28, 0.72, 0.8]);
        case "reading":
          return move(["-14 10", "10 10", "-14 14", "12 14"], [0, 0.4, 0.5, 0.9], 2);
        case "writing":
          return move(["-10 12", "10 13", "-4 12", "13 12"], null, 2);
        case "waiting":
          return move(["0 4", "-12 -9", "-12 -9", "3 2", "3 2"], [0, 0.12, 0.29, 0.34, 0.8]);
        case "curious":
          return move(["0 0", "12 -7", "12 -7", "0 0"], [0, 0.18, 0.64, 0.74]);
        case "searching":
          return move(["-16 0", "10 -7", "6 6", "-18 4"]);
        case "nervous":
          return move(["-14 0", "-14 0", "10 -3", "10 -3"], [0, 0.35, 0.5, 0.83], 2);
        case "sad":
          return move(["0 9", "-6 11", "-6 11", "0 8"]);
        case "shy":
          return move(["0 3", "10 14", "10 14", "0 6"], [0, 0.22, 0.58, 0.72]);
        case "surprised":
          return move([`${s * 9} 0`, `${s * 10} -6`]);
        default:
          return "";
      }
    }
    function eye(s) {
      const left = s < 0;
      const closed = line("M-36 -5 Q0 25 36 -5", 15);
      const smile = line("M-36 10 Q0 -35 36 10", 16);
      if (is("happy", "success")) return smile;
      if (is("sleeping")) return closed;
      if (is("playful") && !left)
        return motion(line("M35 -21 L-23 1 L35 17", 15), scale([0.96, 1.12], null, 2));
      if (is("love"))
        return motion(heart(ink), scale([1, 1.12, 1, 1.07, 1], [0, 0.16, 0.31, 0.5, 0.7], 2));
      if (is("excited"))
        return motion(star, turn([s * -10, s * 16], null, 2), scale([1, 0.88], null, 2));
      if (is("error"))
        return motion(
          line("M-27 -29 L27 29 M27 -29 L-27 29", 17),
          scale([1, 0.87, 1], [0, 0.15, 0.33], 2),
        );
      if (is("confused"))
        return motion(
          line(
            "M0 0 C0 -15 20 -14 20 2 C20 29 -18 32 -29 9 C-45 -27 6 -54 33 -21 C55 6 33 48 -6 46",
            12,
          ),
          spin(s, 2),
        );
      if (is("cool")) return "";
      if (is("working")) return group(`scale(${s} 1)`, line("M-18 -34 L19 0 L-18 34", 17));
      let x = -s * 16,
        w = 53,
        h = 61,
        pw = 21,
        ph = 33;
      if (is("surprised")) {
        w = 61;
        h = 68;
        pw = 14;
        ph = 21;
      }
      if (is("curious")) {
        w = left ? 45 : 58;
        h = left ? 49 : 65;
        x = -s * 6;
        pw = left ? 17 : 22;
      }
      if (is("shy", "waiting")) {
        h = 51;
        ph = 25;
        x = -s * 9;
      }
      if (is("angry", "sad")) {
        h = 53;
        ph = 26;
        x = -s * 10;
      }
      if (is("thinking", "listening", "nervous", "reading", "searching", "writing")) x = -s * 8;
      if (is("reading", "writing", "thinking", "listening")) {
        pw = 19;
        ph = 30;
      }
      const tilt = group(`rotate(${-s * 7})`, oval(0, 0, w, h));
      const pupil = motion(group(`rotate(${-s * 6})`, oval(x, 1, pw, ph, iris)), gaze(s));
      let open = tilt + pupil;
      if (is("angry", "sad")) {
        const angle = is("angry") ? -s * 32 : s * 19;
        open = `<clipPath id="lid${s}"><path transform="rotate(${angle})" d="M-75 -18 Q0 -14 75 -18 V76 H-75Z"/></clipPath><g clip-path="url(#lid${s})">${open}</g>`;
      }
      return motion(
        open,
        blink,
        is("thinking", "curious") && left
          ? scale(["1 1", "1 .72", "1 .72", "1 1"], [0, 0.18, 0.54, 0.7])
          : "",
      );
    }

    const grin = line("M-24 -5 Q0 21 24 -5", 11);
    const frown = line("M-19 8 Q0 -12 19 8", 10);
    const cheeks = pair((s) =>
      at(
        s * 90,
        -3,
        group("rotate(-16)", `<g opacity=".55">${line("M-13 -8 v14 M1 -8 v14 M15 -8 v14", 7)}</g>`),
      ),
    );
    function mouth() {
      switch (state) {
        case "speaking":
          return motion(
            oval(0, 0, 18, 17),
            scale(
              [".83 .25", "1.1 1", ".84 .34", "1 1.24", ".98 .75", "1 .26"],
              [0, 0.15, 0.34, 0.52, 0.69, 0.84],
              3,
            ),
          );
        case "sleeping":
          return motion(oval(0, 0, 10, 9), scale([0.55, 1.35]));
        case "surprised":
          return motion(oval(0, 0, 14, 19), scale([0.7, 1.1, 0.94, 0.94], [0, 0.16, 0.34, 0.76]));
        case "happy":
          return cheeks + motion(grin, scale([1, 1.18], null, 2));
        case "success":
        case "excited":
          return motion(
            path("M-26 -9 Q-32 -10 -29 -2 C-22 28 22 28 29 -2 Q32 -10 26 -9Z"),
            scale([1, 0.84], null, 2),
          );
        case "love":
          return grin;
        case "sad":
        case "angry":
        case "error":
          return frown;
        case "shy":
          return (
            motion(cheeks, fade([0.35, 1, 1, 0.35], [0, 0.22, 0.55, 0.9])) +
            group("scale(.66)", grin)
          );
        case "nervous":
          return motion(
            line("M-26 3 q7 -13 14 -4 t14 0 t14 0 t14 0", 9),
            move(["-2 0", "2 0"], null, 8),
          );
        case "confused":
          return group("rotate(-15)", line("M-14 0 H14", 10));
        case "cool":
          return line("M-7 3 Q10 12 30 -5", 10);
        case "playful":
          return line("M-30 -8 Q-17 12 0 -7 Q17 12 30 -8", 10);
        default:
          return "";
      }
    }
    const drop =
      path("M0 -29 C-6 -15 -19 0 -19 13 A19 19 0 0 0 19 13 C19 0 6 -15 0 -29", "#56c3ff") +
      line("M8 10 q2 7 -5 10", 5, "white");
    const shades =
      pair((s) =>
        at(
          s * 70,
          0,
          group(
            `scale(${s} 1)`,
            path(
              "M-58 -30 Q-58 -43 -43 -43 H52 Q67 -43 62 -26 L53 12 Q47 44 6 44 Q-45 44 -53 5Z",
              "#262534",
            ) +
              motion(
                line("M-24 6 L-4 -21 M-5 9 L16 -20", 8, "#fff"),
                move(["0 0", "12 0", "0 0"], [0, 0.3, 0.7]),
                fade([0.34, 0.83, 0.34], [0, 0.3, 0.7]),
              ),
          ),
        ),
      ) + line("M-23 -19 Q0 -31 23 -19", 15, "#262534");
    function detail() {
      switch (state) {
        case "cool":
          return (
            at(357, 408, motion(shades, move(["0 0", "0 7", "0 0"], [0, 0.3, 0.5], 2))) +
            sparkle(463, 362, 23)
          );
        case "working":
          return at(
            357,
            416,
            motion(group("rotate(18)", line("M0 -32 V32", 13)), scale([1.14, 0.88], null, 2)),
          );
        case "searching":
          return motion(
            line("M466 452 l47 50", 32, "white") +
              line("M465 451 l44 47", 19, dark) +
              dot(423, 406, 75, "white") +
              dot(423, 406, 65, dark) +
              dot(423, 406, 55, "#e9f9ff") +
              oval(409, 407, 26, 38, iris) +
              line("M445 373 q12 7 14 20", 8, "white"),
            move(["2 0", "24 -21", "14 8", "-26 -8"]),
          );
        case "sad":
        case "nervous":
          return at(
            is("sad") ? 269 : 480,
            is("sad") ? 458 : 356,
            motion(
              drop,
              move(["0 0", "0 4", "-4 56", "0 76"], [0, 0.27, 0.63, 0.87]),
              scale([0.18, 0.8, 1, 0.12], [0, 0.25, 0.52, 0.77]),
              fade([0, 1, 1, 0], [0, 0.17, 0.55, 0.75]),
            ),
          );
        case "angry":
          return at(
            435,
            333,
            motion(
              line(
                "M-20 -4 q16 0 16 -16 M4 -20 q0 16 16 16 M20 4 q-16 0 -16 16 M-4 20 q0 -16 -16 -16",
                7,
              ),
              scale([0.6, 1.16, 1], [0, 0.27, 0.43], 2),
            ),
          );
        default:
          return "";
      }
    }
    function effects() {
      switch (state) {
        case "listening":
          return series(3, (i) =>
            at(
              521 + 20 * i,
              282,
              motion(
                line(`M0 ${-19 - i * 10} Q${14 + 9 * i} 0 0 ${19 + i * 10}`, 10, color),
                fade(
                  [0.32, 0.32, 1, 1, 0.32],
                  [0, 0.04 + i * 0.1, 0.22 + i * 0.1, 0.42 + i * 0.1, 0.76 + i * 0.1],
                  3,
                ),
                move(["-4 0", "4 0"], null, 3),
              ),
            ),
          );
        case "thinking":
          return series(3, (i) =>
            at(
              367 + i * 42,
              218 - i * 10,
              motion(
                dot(0, 0, 13 + i, color),
                move(
                  ["0 0", "0 0", "0 -25", "0 0"],
                  [0, 0.04 + i * 0.17, 0.22 + i * 0.17, 0.46 + i * 0.17],
                  2,
                ),
                scale(
                  [0.8, 0.8, 1.24, 0.8],
                  [0, 0.04 + i * 0.17, 0.22 + i * 0.17, 0.46 + i * 0.17],
                  2,
                ),
              ),
            ),
          );
        case "speaking":
          return at(
            540,
            390,
            series(3, (i) =>
              at(
                i * 19,
                0,
                motion(
                  line("M0 -28 V28", 11, color),
                  scale(
                    ["1 .46", "1 1.35", "1 .46", "1 .9"],
                    [0, 0.16 + 0.08 * i, 0.46 + 0.04 * i, 0.73],
                    3,
                  ),
                ),
              ),
            ),
          );
        case "working":
          return at(
            356,
            535,
            series(5, (i) =>
              at(
                (i - 2) * 37,
                0,
                motion(
                  line("M-10 0 H10", 12, color),
                  move(
                    ["0 0", "0 0", "0 9", "0 0"],
                    [0, 0.04 + i * 0.13, 0.16 + i * 0.13, 0.32 + i * 0.13],
                    2,
                  ),
                ),
              ),
            ),
          );
        case "reading":
          return at(
            355,
            508,
            motion(
              pair((s) =>
                group(
                  `scale(${s} 1)`,
                  `<path d="M0 48 Q40 24 98 33 V-37 Q46 -48 0 -22Z" fill="white" stroke="${color}" stroke-width="9"/>` +
                    line("M20 -14 Q44 -24 75 -20 M20 5 Q44 -5 75 -1", 6, soft),
                ),
              ),
              turn([-3, 3], null, 2),
              move(["0 -2", "0 5"], null, 2),
            ),
          );
        case "writing":
          return at(
            364,
            538,
            motion(
              line("M-76 0 h142", 9, color),
              scale([0.05, 1, 1, 0.05], [0, 0.6, 0.81, 0.97]),
              move(["-72 0", "0 0", "0 0", "-72 0"], [0, 0.6, 0.81, 0.97]),
            ) +
              motion(
                group(
                  "rotate(39)",
                  `<path fill="${dark}" stroke="white" stroke-width="7" d="M0 4 L-17 -28 V-120 Q0 -132 17 -120 V-28Z"/>` +
                    line("M-14 -97 H14 M-14 -32 H14", 7, "white"),
                ),
                move(
                  ["-74 0", "-34 -5", "-18 0", "20 -4", "32 0", "68 -3", "67 -20", "-76 -18"],
                  [0, 0.16, 0.23, 0.36, 0.43, 0.6, 0.73, 0.9],
                ),
                turn([-6, 6], null, 4),
              ),
          );
        case "waiting":
          return at(
            533,
            222,
            dot(0, 0, 52, "white") +
              dot(0, 0, 45, color) +
              dot(0, 0, 34, "white") +
              motion(line("M0 0 v-24", 8, dark), spin()) +
              motion(line("M0 0 l16 7", 8, dark), turn([-30, 20])),
          );
        case "success":
          return (
            sparkle(191, 319, 26) +
            sparkle(535, 365, 20) +
            at(
              405,
              225,
              motion(
                line("M-34 0 L-9 24 L39 -29", 19, color),
                scale([0.74, 1.18, 0.98, 1], [0, 0.2, 0.32, 0.67]),
                turn([-7, 4]),
              ),
            )
          );
        case "error":
          return at(
            402,
            210,
            motion(
              line("M0 -33 v41", 22, color) + dot(0, 37, 11, color),
              turn([0, 14, -14, 0], [0, 0.12, 0.27, 0.45], 2),
            ),
          );
        case "sleeping":
          return series(3, (i) =>
            at(
              427 + i * 52,
              239 - 27 * i,
              motion(
                group(
                  `scale(${0.62 + i * 0.17}) rotate(8)`,
                  line("M-17 -20 H17 L-17 20 H17", 10, color),
                ),
                move(["0 10", "8 -8"], null, 2),
                fade(
                  [0.1, 0.1, 1, 1, 0.1],
                  [0, 0.03 + i * 0.12, 0.15 + i * 0.12, 0.5 + i * 0.1, 0.76 + i * 0.1],
                ),
              ),
            ),
          );
        case "happy":
          return sparkle(190, 345, 22) + sparkle(540, 357, 27);
        case "excited":
          return (
            rays(517, 200) +
            sparkle(181, 324, 35, 3) +
            sparkle(533, 384, 25) +
            sparkle(377, 215, 21)
          );
        case "love":
          return pair((s) =>
            at(
              355 + s * 175,
              342,
              motion(
                group(`scale(.51) rotate(${s * 16})`, heart(color)),
                move(["0 9", `${s * 24} -109`, "0 9"], [0, 0.73, 0.98]),
                scale([0.4, 1.2, 0.9, 0.4], [0, 0.3, 0.62, 0.73]),
                fade([0, 1, 1, 0], [0, 0.19, 0.52, 0.73]),
              ),
            ),
          );
        case "curious":
          return at(
            421,
            209,
            motion(
              line("M-24 -18 C-21 -54 34 -49 26 -14 C23 -1 0 -4 0 13", 16, color) +
                dot(0, 40, 9, color),
              turn([-9, 14]),
              scale([0.8, 1.1]),
            ),
          );
        case "surprised":
          return rays(527, 274) + group("translate(195 275) scale(-1 1)", rays(0, 0));
        case "shy":
          return at(
            395,
            241,
            motion(group("scale(.44)", heart(color)), scale([0.55, 1.2]), turn([-16, 8])),
          );
        case "playful":
          return sparkle(534, 350, 33) + sparkle(552, 313, 13, 3);
        default:
          return "";
      }
    }

    function acting() {
      const bounce = (height, cycles) => [
        scale(
          ["1.055 .91", ".95 1.055", "1 1", ".98 1.04", "1.06 .92", "1 1"],
          [0, 0.12, 0.32, 0.54, 0.68, 0.83],
          cycles,
        ),
        move(["0 7", `0 ${-height}`, "0 6", "0 0"], [0, 0.3, 0.67, 0.82], cycles),
        turn([-5, 6]),
      ];
      switch (state) {
        case "listening":
          return [
            turn([1, -11, -8, -11, 1], [0, 0.19, 0.37, 0.59, 0.82]),
            move(["0 1", "-4 -10"], null, 2),
          ];
        case "thinking":
          return [turn([-2, 8, 9, -2], [0, 0.24, 0.67, 0.85]), move(["0 2", "0 -5"])];
        case "speaking":
          return [
            scale(["1 .97", "1 1.02", "1 .99"], [0, 0.22, 0.64], 3),
            turn([-3, 3]),
            move(["0 3", "0 -6"], null, 3),
          ];
        case "working":
          return [turn([-4, 4], null, 2), move(["0 -4", "0 5"], null, 6)];
        case "searching":
          return [move(["-20 2", "16 -12", "22 3", "-8 10"]), turn([-6, 7, 4, -3])];
        case "reading":
          return [turn([-4, 4, -2], [0, 0.76, 0.92], 2), move(["0 -7", "0 1"], null, 2)];
        case "writing":
          return [turn([-8, 3, -8], [0, 0.6, 0.92]), move(["-6 0", "4 5"], null, 4)];
        case "waiting":
          return [
            turn([0, -5, -5, 0], [0, 0.17, 0.34, 0.49]),
            scale(["1 1", "1 .99", "1.04 .94", "1 1"], [0, 0.45, 0.68, 0.87]),
          ];
        case "success":
          return bounce(24, 1);
        case "error":
          return [
            move(
              ["0 0", "-18 0", "15 0", "-10 0", "8 0", "-4 0", "0 0"],
              [0, 0.06, 0.13, 0.2, 0.27, 0.34, 0.43],
            ),
            turn([0, -6, 4, 0], [0, 0.09, 0.24, 0.39]),
          ];
        case "sleeping":
          return [turn([7, 12]), move(["0 18", "0 5"]), scale(["1.045 .91", "1 1"])];
        case "happy":
          return [turn([-8, 8]), move(["0 1", "0 -15"], null, 2)];
        case "excited":
          return bounce(33, 2);
        case "love":
          return [turn([-6, 6]), scale([0.98, 1.045, 0.98, 1.02], [0, 0.16, 0.31, 0.5], 2)];
        case "curious":
          return [turn([1, 15, 15, 0], [0, 0.25, 0.54, 0.75]), move(["0 0", "3 -12"])];
        case "surprised":
          return [
            move(["0 0", "0 -27", "0 -9", "0 -10"], [0, 0.14, 0.25, 0.63]),
            scale(["1 .96", ".99 1.1", "1 1.02", "1 1"], [0, 0.15, 0.3, 0.65]),
          ];
        case "confused":
          return [turn([-11, 12]), move(["0 0", "0 -10"], null, 2)];
        case "sad":
          return [turn([-5, -9]), move(["0 8", "0 19"]), scale(["1 1", "1.05 .93"])];
        case "angry":
          return [
            move(["-3 0", "3 0"], null, 10),
            scale([1, 1.05, 1.04, 1], [0, 0.24, 0.62, 0.76]),
          ];
        case "nervous":
          return [turn([-2, 2], null, 5), move(["-3 0", "3 -4"], null, 5)];
        case "shy":
          return [turn([0, -9, -9, 0], [0, 0.25, 0.62, 0.8]), move(["0 0", "6 17"])];
        case "playful":
          return [turn([-2, 10, 7, -2], [0, 0.21, 0.45, 0.72]), move(["0 4", "0 -11"], null, 2)];
        case "cool":
          return [turn([-9, 5]), move(["0 0", "0 10", "0 -5"], [0, 0.29, 0.6], 2)];
        default:
          return [
            turn([0, 2, 0, -2]),
            move(["0 0", "0 -11"], null, 2),
            scale(["1 1", ".99 1.018"], null, 2),
          ];
      }
    }

    const face =
      head +
      whiskers +
      at(287, 417, eye(-1)) +
      at(431, 418, eye(1)) +
      at(359, 468, mouth()) +
      detail();
    const puppet = at(355, 408, motion(at(-355, -408, face), ...acting()));
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="105 105 500 500" width="512" height="512" role="img" aria-label="Pip, ${state}" stroke-linecap="round" stroke-linejoin="round">
      <defs>
        <linearGradient id="fur" x2="0" y2="1"><stop stop-color="${dark}"/><stop offset=".32" stop-color="${dark}"/><stop offset=".62" stop-color="${color}"/><stop offset="1" stop-color="${soft}"/></linearGradient>
        <linearGradient id="iris" x2="0" y2="1"><stop stop-color="${dark}"/><stop offset=".44" stop-color="${dark}"/><stop offset="1" stop-color="${soft}"/></linearGradient>
      </defs>
      ${puppet}${effects()}
    </svg>`;
  }

  class PipAvatar extends HTMLElement {
    static states = Object.keys(states);
    static emotions = Object.keys(emotions);
    static observedAttributes = ["state", "color", "speed", "paused"];
    static svg(state, color, speed) {
      return draw(validState(state), validColor(color), validSpeed(speed));
    }
    #root = this.attachShadow({ mode: "open" });
    #image;
    #period;
    #show() {
      const changed =
        this.#image && this.#image.getAttribute("aria-label") !== `Pip, ${this.state}`;
      const phase = changed || !this.#image ? (this.paused ? this.poster : 0) : this.progress;
      this.#root.innerHTML =
        `<style>:host{display:inline-block;width:100px;aspect-ratio:1}svg{display:block;width:100%;height:100%}</style>` +
        PipAvatar.svg(this.state, this.color, this.speed);
      this.#image = this.#root.querySelector("svg");
      this.#period = this.duration;
      this.progress = phase;
      this.#playback();
      if (changed && !this.paused && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
        this.#image.animate(
          [
            { transform: "scale(1.02,.91)" },
            { transform: "scale(.99,1.035)" },
            { transform: "none" },
          ],
          { duration: 240, easing: "ease-out" },
        );
      }
    }
    #playback() {
      if (this.paused) this.#image.pauseAnimations();
      else this.#image.unpauseAnimations();
    }
    connectedCallback() {
      this.#show();
    }
    disconnectedCallback() {
      this.#image?.pauseAnimations();
    }
    attributeChangedCallback(name, oldValue, value) {
      if (!this.isConnected || oldValue === value) return;
      if (name === "paused" && this.#image) this.#playback();
      else this.#show();
    }
    get state() {
      return validState(this.getAttribute("state"));
    }
    set state(value) {
      this.setAttribute("state", value);
    }
    get color() {
      return validColor(this.getAttribute("color"));
    }
    set color(value) {
      this.setAttribute("color", value);
    }
    get speed() {
      return validSpeed(this.getAttribute("speed"));
    }
    set speed(value) {
      this.setAttribute("speed", value);
    }
    get paused() {
      return this.hasAttribute("paused");
    }
    set paused(value) {
      this.toggleAttribute("paused", value);
    }
    get duration() {
      return loops[this.state][0] / this.speed;
    }
    get poster() {
      return loops[this.state][1];
    }
    get progress() {
      return this.#image ? (this.#image.getCurrentTime() / this.#period) % 1 : this.poster;
    }
    set progress(value) {
      this.#image?.setCurrentTime(this.duration * Math.min(1, Math.max(0, value)));
    }
    toSVG() {
      return PipAvatar.svg(this.state, this.color, this.speed);
    }
  }

  if (!customElements.get("pip-avatar")) customElements.define("pip-avatar", PipAvatar);
})();
