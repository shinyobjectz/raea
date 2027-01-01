// The CLI and page bundlers agree on which imports are assets. A recording
// in another format can opt in with "./file.ext?audio" and its own decoder.
export const MEDIA =
  /\.(mp4|mov|webm|wav|mp3|m4a|ogg|opus|flac|aac|png|jpe?g|webp|svg|woff2?|ttf|otf|ttc|glb|cube)$|\?audio$/i;
export const AUDIO = /\.(wav|mp3|m4a|ogg|opus|flac|aac)$/i;
// Games preload one-shots. A sample bank decodes its own sources on demand.
export const mediaKind = (name: string) => (/\?audio$/i.test(name) ? "sample" : "media");
export const mediaPath = (name: string) => name.replace(/\?audio$/i, "");
