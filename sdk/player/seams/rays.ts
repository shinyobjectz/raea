// A browser has no way to a chip's own ray tracing: WebGPU traces there.
import type { Chip } from "../../rays/chip";

export const chip = (): Chip | string => "a browser has no way to it";
