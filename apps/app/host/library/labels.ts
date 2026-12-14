// Zero-shot labels (raea-platform docs/libraries.feature, "Labels and tags"): phrases for what's in a shot, embedded once as queries
// and matched by cosine to each segment's picture (or sound, for the sound list). They are the indexer's guesses,
// shown as suggestions. LB1 (11-04, 25 real files, 251 segment rows) set the cuts: a right picture label scored
// 0.66-0.76 against its segment and wrong ones 0.61-0.70 ("a desert" on a rock app, "a road" on a still), so a picture
// label needs 0.66 and to be within 0.02 of the segment's best. Sound scores lower across the board (speech 0.61-0.67,
// music and explosions 0.69-0.75), so it gets its own cut; speech under it is fine, the words carry speech.

export const THRESHOLD = { picture: 0.66, sound: 0.65 }
/** only labels this close to the best one: a fixed cut alone let "night" onto a sunny cartoon (11-04) */
export const NEAR_BEST = 0.02
export const MAX = 3

export const PICTURE = [
  // people
  "a person talking to the camera", "a close-up of a face", "a group of people", "a crowd", "a child", "hands holding a product",
  "a person walking", "a person running", "people dancing", "a person cooking", "a person working at a computer", "an interview",
  // places
  "a beach", "the ocean", "a forest", "mountains", "a desert", "snow", "a city street", "a city skyline at night", "a park",
  "a kitchen", "a living room", "a bedroom", "an office", "a studio with lights", "a stage", "a store", "a restaurant", "a cafe",
  "a gym", "a car interior", "a road", "an airport", "a field of grass", "a garden", "a river", "a lake", "the sky", "clouds",
  // time and light
  "sunset", "sunrise", "night", "golden hour light", "rain", "fog", "neon lights", "a dark scene", "a bright white background",
  // things
  "a phone", "a laptop", "a car", "a bicycle", "food on a plate", "a drink", "coffee", "a bottle", "clothing", "shoes",
  "jewelry", "makeup", "a product on a table", "a logo", "text on screen", "a screen recording", "a chart", "a game being played",
  "a dog", "a cat", "a bird", "a horse", "flowers", "a building", "a house", "furniture", "a musical instrument", "a guitar",
  // shots
  "an aerial drone shot", "a wide shot", "a close-up", "a slow motion shot", "a time-lapse", "a handheld shot", "a selfie video",
  "an animation", "a 3D render", "a cartoon", "a black and white shot", "a title card",
]

export const SOUND = [
  "speech", "a man speaking", "a woman speaking", "music", "a song with vocals", "drums", "piano", "guitar music", "applause",
  "laughter", "crowd noise", "traffic", "wind", "rain sounds", "ocean waves", "birds singing", "a dog barking", "footsteps",
  "silence", "an engine", "a phone ringing", "typing on a keyboard", "cooking sounds", "water running", "an explosion",
]
