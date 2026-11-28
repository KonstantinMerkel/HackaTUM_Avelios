const VOICES = {
  female: "marin",
  male: "cedar",
  neutral: "sage",
} as const;

const OPENAI_VOICES = new Set<string>([
  "alloy",
  "ash",
  "ballad",
  "cedar",
  "coral",
  "echo",
  "marin",
  "sage",
  "shimmer",
  "verse",
]);

/**
 * Maps a `voiceFor` id (`female-young`, `male-middle`, `neutral-older`, ...)
 * to an OpenAI Realtime voice. The sex decides the voice; the age band only
 * shapes delivery through the session instructions. Openai voice ids pass
 * through unchanged, so callers may pre-map a voice.
 */
export function openAiVoiceFor(voiceId: string): string {
  if (OPENAI_VOICES.has(voiceId)) {
    return voiceId;
  }

  const sex = voiceId.split("-")[0];

  if (sex === "female" || sex === "male" || sex === "neutral") {
    return VOICES[sex];
  }

  return VOICES.female;
}
