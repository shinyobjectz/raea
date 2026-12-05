// <Title>: a hook, a title or an offer line on a cut, placed by raea's <Region> inside the app's UI zones (the same
// zones the check holds text to) and clear of the face when the edit knows where it is. Put there by the box's prep,
// beside Framed.tsx: 12-05, agents typed each title's top (140-190 px) into the app's top 220 px, over faces, run after
// run. Change the look freely; never give it a top or left.
import type React from "react";
import { Region } from "raea";

type Props = {
  children: React.ReactNode;
  /** the band: "top" (default) for a hook, "bottom" for an offer or a CTA, "center" for a card */
  region?: "top" | "bottom" | "center";
  /** the size in px at 1080 wide (64) */
  size?: number;
  /** merged over the title's own style (colour, font, a backing box); not its place */
  style?: React.CSSProperties;
};

export default function Title({ children, region = "top", size = 64, style }: Props) {
  const align = region === "bottom" ? "flex-end" : region === "center" ? "center" : "flex-start";
  return (
    <Region name={region} style={{ display: "flex", flexDirection: "column", justifyContent: align, alignItems: "center" }}>
      <div
        style={{
          maxWidth: "100%",
          textAlign: "center",
          fontFamily: "var(--brand-font-heading, var(--brand-font, inherit))",
          fontWeight: 800,
          fontSize: size,
          lineHeight: 1.1,
          color: "var(--brand-text, #fff)",
          textShadow: "0 4px 24px rgba(0,0,0,0.55)",
          ...style,
          position: undefined,
          top: undefined,
          left: undefined,
        }}
      >
        {children}
      </div>
    </Region>
  );
}
