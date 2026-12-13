// Pitch on the sound's spectrogram (docs/fingerprint.feature FP11c): a box drawn on it keeps its band in 0-1 of the mel
// scale up to SOUND_TOP (host/spectrum.ts TOP), 0 the lowest; these read it back in Hz.

/** Hz at the top of the spectrogram a box is drawn on */
export const SOUND_TOP = 11025
const MEL_TOP = 2595 * Math.log10(1 + SOUND_TOP / 700)
/** a pitch in 0-1 of the mel scale, in Hz */
export const hzAt = (m: number) => 700 * (10 ** ((Math.min(1, Math.max(0, m)) * MEL_TOP) / 2595) - 1)
/** Hz as a person reads them: 80 Hz, 1.2 kHz */
export const hzLabel = (hz: number) => (hz >= 1000 ? `${Math.round(hz / 100) / 10} kHz` : `${Math.round(hz / 10) * 10} Hz`)
/** a band as a person reads it: 120 Hz to 2.4 kHz */
export const bandLabel = (band: [number, number]) => `${hzLabel(hzAt(band[0]))} to ${hzLabel(hzAt(band[1]))}`
