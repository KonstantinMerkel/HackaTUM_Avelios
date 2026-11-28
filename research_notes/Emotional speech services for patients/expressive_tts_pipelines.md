# Expressive TTS services and cascaded voice pipelines for simulated emotional patients

Research date: 2026-11-28. All prices USD list unless noted. Where a number comes from a vendor's competitor-comparison page it is marked `[vendor-comparison]`; where it comes from a third-party blog aggregator it is marked `[secondary]`. Latency figures from vendors are "median, excluding application and network latency" unless stated.

Two facts change the whole 2026 landscape and are easy to miss in older material:

1. **Hume's TTS and EVI APIs are gone.** Access ended 13 Nov 2026 and account data was deleted.
2. **PlayHT is gone.** PlayAI's team went to Meta in July 2025; the platform shut down 31 Dec 2025 and the domain no longer resolves.

Any comparison table that still recommends Octave 2 or PlayHT 3.0 for new work is out of date.

---

## Per-provider: how emotion is steered, granularity, non-verbals, latency, cloning, price, compliance

### Takeaway
There are now three distinct control surfaces, and they are not interchangeable: **inline bracketed tags the LLM can emit** (ElevenLabs v3/v4, Gemini 3.1+ Flash TTS, Inworld, Cartesia laughter), **natural-language style prompts set per request** (Google Gemini-TTS, OpenAI `instructions`), and **structural markup / numeric parameters** (Azure SSML `express-as` + `styledegree`, Cartesia `emotion` + `speed`). Only the tag-based models let emotion change *inside* a single request, sentence by sentence, which is what a patient simulator needs. Sub-200 ms speech-to-first-audio with usable emotion tags is available in late 2026 (ElevenLabs v4 Turbo ~100 ms, Cartesia Sonic ~166-190 ms measured, Inworld TTS-2 Flash ~100 ms), so "expressive" no longer implies "too slow for a live patient".

### Cited Findings

**ElevenLabs**

- Current model line-up as documented: `eleven_v4` (100,000 char limit, "most emotionally rich"), `eleven_v4_turbo` ("most expressive, real-time", ~100 ms median, **audio tags for fine-grained control**), `eleven_v3` (5,000 chars), `eleven_v3_conversational` (~165 ms, audio tags), `eleven_flash_v2_5` (~100 ms, 40,000 chars, no tags), `eleven_ttv_v3` (voice design from text). The same docs list `eleven_realtime_v1_mini` / `_max` as full speech-to-speech agents (ASR + turn-taking + LLM + TTS tuned as one system, OpenAI-Realtime-API compatible) — [ElevenLabs Models docs](https://elevenlabs.io/docs/overview/models) (fetched 2026-11-28).
- Audio Tags are bracketed inline cues, e.g. `[sighs]`, `[laughs]`, `[whispers]`, `[crying]`, `[sarcastic]`, `[clears throat]`, `[gasps]`, placed anywhere in the script and combinable; v3/v4 **replace SSML** rather than supporting it — [ElevenLabs, Audio Tags 101](https://elevenlabs.io/blog/v3-audiotags); [ElevenLabs, Eleven v3 audio tags](https://elevenlabs.io/blog/eleven-v3-audio-tags-expressing-emotional-context-in-speech).
- Tag effectiveness is voice-dependent: "an over-the-top tag on a calm, neutral voice may do nothing", so tags must be tested per voice — [Ekly guide](https://www.ekly.ai/guides/elevenlabs-prompting) `[secondary]`.
- v3 became publicly available March 2026; v4 arrived ~September 2026 (`[secondary]`, consistent with the model list above) — [Haass, ElevenLabs vs Cartesia](https://haass.io/blog/elevenlabs-vs-cartesia); [ElevenLabs blog](https://elevenlabs.io/blog/v3-audiotags).
- API price: $0.04 per 1,000 chars for v4 Turbo / v3 Conversational / Flash v2.5, $0.08 per 1,000 for v4 / v3 / Multilingual v2; ElevenAgents voice agents $0.08 per call minute plus LLM and telephony; Business plan $990/mo with "low-latency TTS as low as 5c/minute" — [Cartesia's ElevenLabs pricing guide](https://www.cartesia.ai/learn/elevenlabs-pricing) `[vendor-comparison, read 2026-11-22]`; [ElevenLabs pricing](https://elevenlabs.io/pricing).
- Compliance: SOC 2 Type 2, ISO 27001, PCI DSS Level 1, GDPR, HIPAA with BAA on Enterprise — [Haass, ElevenLabs vs Fish Audio](https://haass.io/blog/elevenlabs-vs-fish-audio) `[secondary]`. Primary confirmation of the BAA path exists for speech-to-text: Scribe v2 Medical is "eligible for HIPAA, with Business Associate Agreements available to Enterprise customers as well as Zero Retention Mode", and customers "must contact ElevenLabs Sales to sign a BAA before sending protected health information" — [ElevenLabs Models docs](https://elevenlabs.io/docs/overview/models).
- Dated claim to discard: an Inworld review states "ElevenLabs explicitly states that v3 has higher latency and is not suitable for real-time", comparing it against Inworld Realtime TTS-2 — [Inworld, ElevenLabs v3 review](https://inworld.ai/resources/elevenlabs-v3-review) `[vendor-comparison]`. This was true of `eleven_v3` (5,000-char, non-streaming) but `eleven_v3_conversational` and `eleven_v4_turbo` now carry tags at 165 ms / 100 ms.

**Hume (defunct for new work)**

- Hume announced on 2 Oct 2026 that TTS and EVI API access ends 13 Nov 2026 at 12:01 a.m. EST and account data is permanently deleted after that date — quoted from `dev.hume.ai/voice/changelog` by [Versely](https://www.versely.studio/blog/hume-octave-2-emotional-tts-2026) and [Behavioral Signals](https://behavioralsignals.com/hume-ai-alternative/) `[secondary, consistent across sources]`; also [Neocortex](https://neocortex.link/blog/hume-evi-shutdown-alternative) and [Burki](https://burki.dev/blog/hume-api-shutdown-migration-guide) `[secondary]`.
- What Octave 2 was, for the record: launched 1 Oct 2025, 11 languages, "under 200 ms" generation, 15-second voice clone, half the price of Octave 1; Hume never published a flat per-character rate — [Bland migration note](https://www.bland.ai/blog/migrate-from-hume-tts) `[vendor-comparison]`; [Versely](https://www.versely.studio/blog/hume-octave-2-emotional-tts-2026) `[secondary]`.
- Hume's distinguishing idea was that **the words themselves are the control surface** ("emotional" came from writing delivery into the text, not from tags or sliders) — [Versely](https://www.versely.studio/blog/hume-octave-2-emotional-tts-2026) `[secondary]`.
- Consequence: any patient-simulator design that assumed Hume Octave 2 as the expressive voice must be re-platformed. Do not cite Octave 2 latency/price as a live option.

**Cartesia Sonic**

- SSM-architecture streaming TTS. Sonic 3 shipped Oct 2025 (42 languages, emotion and laughter, ~190 ms median); Sonic 3.5 GA May 2026; Sonic 3.6 current. Vendor claims "under 90 ms" first audio; measured **166 ms median including network round-trip** (Vapi Humanness Index, June 2026) and ~190 ms by Cartesia's own changelog — [invideo Sonic 3/3.5 review](https://invideo.io/blog/cartesia-sonic-ai-voice/) `[secondary but explicitly separates vendor claim from measurement]`.
- Emotion control is a per-request parameter, not inline text: `generation_config={"emotion": "sympathetic", "speed": 0.95}` with a named emotive voice — [Cartesia, text-to-speech with emotion](https://www.cartesia.ai/learn/text-to-speech-with-emotion).
- Speed 0.6-1.5, volume 0.5-2.0, plus emotion controls that are **in beta and English-only**; inline laughter and non-verbal expressions are supported — [Bland, Cartesia review](https://www.bland.ai/blog/cartesia-review) `[vendor-comparison]`; [Haass](https://haass.io/blog/elevenlabs-vs-cartesia) `[secondary]`.
- Price: one credit per character, ~750-800 characters per minute of Sonic audio; plan-derived $37.38-$50 per million chars, overage $38-$65 per million; Free 20k credits, Pro $5, Startup $49, Scale $299; Managed Agents (STT + runtime + Sonic) $0.03/min, telephony on a Cartesia number $0.014/min — [Cartesia pricing](https://www.cartesia.ai/pricing); [Bland](https://www.bland.ai/blog/cartesia-vs-minimax) `[vendor-comparison]`; [Soniox comparison](https://soniox.com/pricing/tts/soniox-vs-cartesia) `[vendor-comparison]` estimates ~$0.031/min.
- Practical read for patient simulation: emotion is settable per utterance (one request per patient turn), but there is no documented "change emotion mid-sentence" mechanism; you would split text.

**Inworld**

- Realtime TTS-2 (expressive) and TTS-2 Flash (latency-critical): $25 -> $12.50 per million chars (TTS-2), $15 -> $7 (Flash) depending on tier — [inworld.ai/tts](https://inworld.ai/tts).
- Inworld's own comparison puts TTS-2 at #1 on the Artificial Analysis TTS arena (ELO 1,236), "<250 ms P90", "emotion awareness: yes (closed-loop)", and states that TTS-2 supports free-form natural-language steering **plus non-verbals** while **Flash does not support audio tags/steering** — [Inworld, ElevenLabs v3 review](https://inworld.ai/resources/elevenlabs-v3-review) `[vendor-comparison]`; [Inworld real-time TTS benchmarks](https://inworld.ai/resources/best-voice-ai-tts-apis-for-real-time-voice-agents-2026-benchmarks) `[vendor-comparison]`.
- Documented pattern for LLM-driven expressiveness: prompt the LLM to emit `*asterisk emphasis*`, punctuation for tone, and inline `[laugh]`, `[sigh]`, `[breathe]`, plus filler words and IPA for proper nouns; Inworld publishes copy-paste system-prompt templates for exactly this — [Inworld docs, generating speech](https://docs.inworld.ai/tts/best-practices/generating-speech).
- Price corroboration: $15-$25 per million chars on demand (Oct 2026), enterprise floor ~$5 — [TextToLab](https://texttolab.com/blog/inworld-pricing) `[secondary]`.

**Azure Neural TTS (SSML)**

- `mstts:express-as` takes `style` (required: cheerfulness, empathy, calmness, sadness, newscast, customer service, voice assistant, whispering, etc., per voice), `styledegree` 0.01-2 (default 1, "2 results in a doubling of the default style intensity"), and `role` (age/gender role-play: "a male voice can raise the pitch and change its intonation to imitate a female voice, but the voice name isn't changed") — [Microsoft Learn, SSML voice and sound](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/speech-synthesis-markup-voice).
- Granularity is structural: `express-as` wraps any span, so emotion can differ per sentence or per clause inside one SSML document — [Microsoft Learn](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/speech-synthesis-markup-voice); [Chant, ExpressAs reference](https://www.chant.net/support/documentation/voicemarkupkit/reference/azure/expressas).
- Non-verbals are style-dependent (whispering, shouting, "sad" styles carry breaths/sobs in some voices) plus `<break>`, `<emphasis>`, `<prosody>`, `<mstts:silence>` — [Microsoft Learn](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/speech-synthesis-markup-voice); [Azure SSML structure](https://docs.azure.cn/en-us/ai-services/speech-service/speech-synthesis-markup-structure).
- Unverified here: Azure per-character price, streaming TTFA, and EU-region residency for neural voices. None were confirmed in this session (gap).

**Google (Chirp 3 HD / Gemini-TTS)**

- Gemini-TTS steers "style, accent, pace, tone, and even emotional expression ... through natural-language prompts", with style described as "the primary driver of the overall emotional tone and delivery", and can "adapt the delivery within the conversation" including whisper — [Google Cloud, Gemini-TTS](https://docs.cloud.google.com/text-to-speech/docs/gemini-tts); [Google Cloud TTS product page](https://cloud.google.com/text-to-speech).
- Chirp 3: HD is the same generation of voices described as delivering "realism and emotional resonance" with 30 prebuilt studio voices — [Google Cloud, Chirp 3 HD](https://docs.cloud.google.com/text-to-speech/docs/chirp3-hd).
- Gemini 3.1 Flash TTS Preview added **200+ inline audio tags** (`[whispers]`, `[laughs]`, `[excited]`) that "let developers steer delivery, emotion, and pacing mid-sentence", up to two speakers with independent voice and style, 24 kHz/16-bit PCM output, SynthID watermark, 32k context; Voice Design (custom voice from text description) and Voice Replication (clone from short sample) are exposed through `voice_...` identifiers in the 3.8 family — [OpenRouter model pages](https://openrouter.ai/google/gemini-3.1-flash-tts-preview) `[secondary, but parameter-level detail]`.
- Price (primary): Gemini 3.8 Flash TTS $0.50/1M text input and $9.00/1M audio output through 31 Dec 2026, doubling to $1.00/$18.00 on 1 Jan 2027 ("equivalent to $0.00225 per 10s audio"); Flash-Lite TTS $0.50/$6.00; Gemini 2.5 Flash TTS $0.50/$10.00; 2.5 Pro TTS $1.00/$20.00 — [Gemini API pricing](https://aistudio.google.com/docs/pricing); corroborated at [Google Cloud TTS pricing](https://cloud.google.com/text-to-speech/pricing).
- Latency warning: Gemini 2.5 Pro TTS measured P50 4.66 s, P90 20 s, P99 87 s latency-to-playback across providers tracked by OpenRouter (Nov 2026) — [OpenRouter](https://openrouter.ai/google/gemini-2.5-pro-tts) `[secondary]`. That is narration-grade, not conversation-grade. A separate aggregator claims ~250 ms for Gemini Flash TTS — [TextToLab](https://texttolab.com/blog/openai-tts-pricing) `[secondary, unverified]`. Treat Google TTS latency as something to measure yourself.

**OpenAI**

- `gpt-4o-mini-tts` (released 20 Mar 2025) exposes an `instructions` free-text parameter controlling emotion, pace, accent and "character direction"; 13 voices; max input 2,000 tokens — [OpenAI model page](https://developers.openai.com/api/docs/models/gpt-4o-mini-tts); [Simon Willison launch notes](https://simonwillison.net/2025/Mar/20/new-openai-audio-models/) cited by [TheRouter](https://therouter.ai/models/openai--gpt-4o-mini-tts/).
- Billing is token-based: $0.60/1M text input tokens and $12/1M audio output tokens, ~$15 per million characters, ~$0.015/min — [TheRouter](https://therouter.ai/models/openai--gpt-4o-mini-tts/) `[secondary]`; [TextToLab](https://texttolab.com/blog/openai-tts-pricing) `[secondary]`.
- Steering is *per request*, not inline. There is no documented bracketed-tag syntax; `instructions` counts toward input tokens, so changing emotion sentence by sentence costs extra and needs separate requests — same sources.
- For contrast, native S2S `gpt-realtime-2.1` bills $32/1M audio input and $64/1M audio output tokens, ~$0.0192/min of caller audio and ~$0.0768/min of agent audio, **plus the whole conversation resent per response** — [Cartesia, S2S vs cascaded](https://www.cartesia.ai/learn/speech-to-speech-vs-cascaded), citing OpenAI pricing and the OpenAI voice latency/cost guide.

**Others**

- **Fish Audio**: OpenAudio S1, ELO 1,074, $15 per 1M UTF-8 bytes (S2.1 Pro) and $50 (Drama 3); billing by bytes makes non-Latin scripts more expensive than ElevenLabs' per-character rate — [Inworld benchmark page](https://inworld.ai/resources/best-voice-ai-tts-apis-for-real-time-voice-agents-2026-benchmarks) `[vendor-comparison]`; [Haass](https://haass.io/blog/elevenlabs-vs-fish-audio) `[secondary]`.
- **Resemble AI Chatterbox HD**: ~$40 per 1M chars, ELO 1,050 — [Inworld benchmark page](https://inworld.ai/resources/best-voice-ai-tts-apis-for-real-time-voice-agents-2026-benchmarks) `[vendor-comparison]`.
- **Deepgram Aura / Flux TTS**: $0.045 per 1,000 characters PAYG (~$0.045/min at ~1,000 chars/min), with a dollar-for-dollar credit match up to $500 through 31 Dec 2026; positioned as conversational, low-emotion-range — [Deepgram pricing](https://deepgram.com/pricing); [Cekura](https://www.cekura.ai/blogs/deepgram-pricing) `[secondary]`.
- **PlayHT / PlayAI**: permanently shut down 31 Dec 2025; team acquired by Meta July 2025; play.ht domain no longer resolves as of July 2026; voice clones deleted — [Inworld migration note](https://inworld.ai/resources/migrate-from-playht) `[vendor-comparison]`; [Haass](https://haass.io/blog/elevenlabs-vs-murf-vs-playht) `[secondary]`.
- **Murf**: marketed for business/e-learning voiceover and a separate conversational-agent product; no verified real-time emotion-tag or TTFA data — [murf.ai](https://murf.ai/). **Rime**: no current pricing/feature data surfaced in this session (gap).

### Inferences
- For an emotional patient that must react turn-by-turn, the viable shortlist on **2026 evidence** is ElevenLabs `eleven_v4_turbo` (tags + ~100 ms), ElevenLabs `eleven_v3_conversational` (tags + ~165 ms, 5k-char/request but conversational model), Cartesia Sonic 3.6 (per-request `emotion` + speed + inline laughter, 166-190 ms measured), and Inworld Realtime TTS-2 (natural-language steering + non-verbals, ~100-250 ms, no tags on Flash).
- Azure is the only provider with **explicit, numeric intensity control** (`styledegree` 0.01-2) and a documented age/gender `role` parameter. That maps unusually well onto a persona model with `baselineEmotion` plus an intensity scalar, and onto "the patient is a 70-year-old woman" without inventing a new voice.
- Because ElevenLabs and Gemini 200+-tag systems accept bracketed tags in the text stream, the same prompt can serve both a tag-based and a prompt-based provider if the tags are standardised (`[sighs]`, `[laughs]`, `[whispering]`, `[pained]`).
- Price per patient session: a 12-minute session with ~1,200 spoken words is roughly 7,000-8,000 characters, i.e. ~$0.30 at ElevenLabs v4 Turbo rates ($0.04/1k), ~$0.26 at Cartesia ($37.38/1M), ~$0.10 at Inworld Flash tier. TTS is not the cost driver; STT minutes and LLM tokens dominate.

### Gaps
- No verified per-character price, TTFA, or EU-region statement for Azure Neural TTS in this session.
- Rime, Murf real-time, and Deepgram Aura-2 emotion capabilities are unverified; no primary docs found.
- Cartesia's "emotion in beta, English only" was sourced from a competitor page and may be stale.
- No independent head-to-head of *emotion accuracy* (does `[pained]` actually sound pained) exists in what was gathered; Artificial Analysis TTS arena ranks preference, not emotion fidelity.

---

## Can an LLM emit emotion tags inline so emotion changes per patient utterance?

### Takeaway
Yes, and it is the standard pattern in 2026: the LLM writes bracketed tags into its own output, and the TTS reads them as direction rather than words. It works cleanly with ElevenLabs v3/v4, Gemini 3.1+ Flash TTS, and Inworld's documented `[laugh]/[sigh]/[breathe]` convention. It does not work with models that only accept a per-request style field or prompt (OpenAI `instructions`, Cartesia `emotion`, Azure SSML) unless you post-process the text and issue one request per segment.

### Cited Findings
- The pattern is described as "markup the LLM emits inline. The LLM controls delivery here by writing emotion tags directly into the text it generates" — [Deepgram, emotional TTS in live voice agents](https://deepgram.com/blog/tts-emotion-control-live-voice-agents).
- Inworld publishes a production system-prompt template instructing the model to "insert non-verbal tags where organic: [laugh], [sigh], [breathe]", use `*asterisks*` for emphasis and ellipses for hesitation, and never emit markdown — [Inworld docs](https://docs.inworld.ai/tts/best-practices/generating-speech). The same page provides a strict variant that forbids fillers and non-verbals for professional contexts, which is the right shape for a configurable persona.
- ElevenLabs' own tag taxonomy is emotion + non-verbal + delivery, combinable and placeable anywhere in the script, explicitly framed as "directing the performance" rather than describing it — [ElevenLabs, Audio Tags 101](https://elevenlabs.io/blog/v3-audiotags); [Ekly](https://www.ekly.ai/guides/elevenlabs-prompting) `[secondary]`.
- Gemini 3.1 Flash TTS's 200+ tags are documented as steering "delivery, emotion, and pacing mid-sentence" — [OpenRouter](https://openrouter.ai/google/gemini-3.1-flash-tts-preview) `[secondary]`.
- Known failure mode: tag effect is voice-dependent and over-strong tags on a neutral voice are ignored — [Ekly](https://www.ekly.ai/guides/elevenlabs-prompting) `[secondary]`. A second failure mode is that a tag the model does not recognise may be *spoken aloud*; none of the sources gathered quantify this.

### Inferences
- For a patient simulator the clean design is: persona defines a small, closed tag vocabulary; the runner prompt names those tags and forbids others; the TTS layer validates the output against the same vocabulary before synthesis, stripping unknown tags. That keeps an unrecognised tag from being read out as words in front of a student.
- Because tags travel inside the text, the transcript (what the student reads or what evaluation scores) must strip them, while the audio keeps them. The stored utterance should probably keep the raw tagged string so a replay can be re-synthesised identically.
- Per-utterance emotion change is a solved problem; *per-clause within one utterance* is only reliable with tag models, and even there it is probabilistic.

### Gaps
- No source quantifies tag-recognition accuracy or how often a model speaks an unknown tag literally.
- No public example found of an LLM+TTS loop where emotion is chosen by a separate classifier per turn (all examples are prompt-driven); this is an inference, not a documented pattern.

---

## Orchestration frameworks: turn detection, barge-in, transcripts, backend control, browser WebRTC, pricing

### Takeaway
LiveKit Agents and Pipecat are the two that give you full backend authority (hard limits, your own LLM/TTS, your own transcript store) and browser WebRTC; LiveKit is the one with a shipped semantic end-of-turn model and SIP in the same product. Vapi and Retell are managed phone-agent platforms priced per minute with less control over the pipeline. Twilio ConversationRelay is a WebSocket text bridge priced at $0.07/min and is the wrong shape for a browser-based training app. None of them will enforce a *domain* rule like "end the session at the record's hard limit" for you — that stays in your backend.

### Cited Findings
- **LiveKit Agents** ships `TurnDetector` (v1.0) as the default turn detection: "With this release, we consider end-of-turn detection a solved problem for agents built on LiveKit", configured via `turn_detection=TurnDetector()` in Python or `turnDetection: new inference.TurnDetector()` in TS — [LiveKit, solving end-of-turn detection](https://livekit.com/blog/solving-end-of-turn-detection). Older comparisons that describe LiveKit's turn detection as "VAD silence thresholds" are stale — [Evalgent, Nov 2026](https://www.evalgent.com/blog/pipecat-vs-livekit) `[secondary]`.
- LiveKit exposes three turn-detection modes (`"stt"` endpointing, VAD, and the semantic model) plus explicit interruption handling — [LiveKit, turn detection and interruption handling](https://livekit.com/blog/turn-detection-and-interruption-handling).
- Pricing: Build free (1,000 agent minutes, 5,000 WebRTC minutes, 100 concurrent); Ship from $50/mo (5,000 agent minutes, $0.01/min overage); Scale from $500/mo (50,000 agent minutes) with **HIPAA / SOC 2 Type II and RBAC**; fully-loaded example voice agent ~$0.0769/min (agent session $0.01 + telephony $0.01 + LLM $0.0077 + STT $0.0092 + TTS $0.03 + observability $0.01) — [trtc.io LiveKit pricing breakdown](https://trtc.io/blog/details/livekit-pricing-2026) `[secondary, but itemised from LiveKit's published rates]`. Open-source server is self-hostable for data-residency — same source.
- **Pipecat**: open-source Python frame pipeline (`transport.input -> stt -> ctx.user -> llm -> tts -> transport.output`), transport-agnostic (WebRTC/Daily/LiveKit/Twilio), Silero VAD, barge-in and interruption built in, `MetricsFrame`/`TTFBMetricsData` for per-service time-to-first-byte — [Pipecat low-latency tutorial](https://dev.to/stalwartcoder/build-a-low-latency-voice-agent-in-python-with-pipecat-3plb). No per-minute platform fee; you pay the model providers.
- **Vapi**: $0.05/min hosting only, with STT/LLM/TTS at cost; its own estimator puts 1,000 min/month at $82-$129 (~$0.08-$0.13/min); HIPAA is a **$2,000/month add-on**; 4 concurrent calls base — [builtwithagents, Oct 2026](https://www.builtwithagents.ai/blog/retell-vs-vapi-small-business) `[secondary]`; [Revoyant](https://www.revoyant.com/compare/vapi-vs-retell-ai) `[vendor-comparison]`.
- **Retell**: $0.07-$0.31/min all-in, with a default example at $0.11/min (model $0.04 + voice infra $0.055 + TTS $0.015), telephony $0.015/min and $2/month per number, 20 free concurrent calls — [builtwithagents](https://www.builtwithagents.ai/blog/retell-vs-vapi-small-business) `[secondary]`.
- **Twilio ConversationRelay**: $0.07/min on top of voice minutes ($0.0085/min inbound local, $0.014/min outbound), i.e. ~$0.0785/min floor inbound before LLM; STT and TTS are included and "real-time transcription is included"; your app speaks text over a WebSocket — [Twilio conversational AI pricing](https://www.twilio.com/en-us/products/conversational-ai/pricing); [Cartesia's Twilio pricing guide](https://www.cartesia.ai/learn/twilio-pricing) `[vendor-comparison]`; [Thunderphone](https://thunderphone.com/guides/twilio-conversationrelay-pricing) `[secondary]`.
- Latency framing for all of these: humans leave about 200 ms between turns, so a 1 s agent response already reads as a pause — [rtcleague](https://rtcleague.com/blogs/livekit-vs-pipecat-ai-voice-agents) `[secondary]`.

### Inferences
- The only framework feature that matters for a *training* app and is not automatic anywhere: server-authoritative session end. Both LiveKit and Pipecat let your backend own the session object, so a timer that calls `endSession` and a transcript table you control fit naturally. Vapi/Retell/ConversationRelay own more of the session lifecycle and make "hard limit, evaluated server-side, transcript timestamped relative to session start" awkward.
- Browser WebRTC narrows it further: LiveKit and Pipecat are the two with first-class browser transports; Vapi/Retell/ConversationRelay are telephony-first.
- Cost reality check for this app: a 12-minute session is ~$0.12 of LiveKit agent minutes plus ~$0.03 STT plus ~$0.30 TTS plus LLM. The existing OpenAI Realtime S2S path at $0.0192 + $0.0768/min with conversation resend is roughly comparable per minute but loses transcript/tag control.

### Gaps
- **Daily** was not verified in this session (its current agent framework, semantic turn model, and pricing) — gap, despite being a common Pipecat transport.
- No source compared these frameworks on *transcript timestamp fidelity* or on enforcing a wall-clock limit mid-call.
- Vapi/Retell figures come from a single Oct 2026 secondary comparison; both vendors' own pricing pages were not fetched.

---

## Real-time STT with timestamps, and whether anything detects emotion

### Takeaway
Streaming STT accuracy is now good enough that the cascade's weak point is endpointing, not words: independent benchmarks show 0.8-2.4% WER for the best real-time models with 247-307 ms median time-to-final-transcript. Timestamps are standard (word-level). **Emotion/tone detection is not part of any mainstream streaming STT product** — the providers that sold prosody/emotion as a feature have exited (Hume Expression Measurement ended June 2026), so affect must come from the LLM reading the transcript, or from a separate SER model.

### Cited Findings
- Pipecat-run shared benchmark on phone audio: AssemblyAI Universal-3.6 Pro Realtime 0.80% semantic WER at 307 ms median time to final transcript; Deepgram Nova-3 1.37% at 247 ms; AssemblyAI Universal-Streaming English 2.42% at 256 ms — [Dograh](https://www.dograh.com/hub/blogs/deepgram-vs-assemblyai) `[secondary]`.
- Deepgram pricing (Nov 2026, promotions ended): Nova-3 monolingual streaming $0.0077/min, multilingual $0.0092, Flux English $0.0077, Flux Multilingual $0.0078, pre-recorded Nova-3 $0.0043; per-second billing that stops when audio stops; 150 concurrent streams PAYG; **EU and Australian endpoints exist** — [Cartesia's Deepgram pricing guide](https://www.cartesia.ai/learn/deepgram-pricing) `[vendor-comparison, read Nov 2026]`; [Deepgram pricing](https://deepgram.com/pricing) still shows a lower promotional rate ($0.0048) that the guide says ended.
- Flux is Deepgram's voice-agent model with **turn detection inside the model**; Nova-3 is general transcription — [Deepgram pricing](https://deepgram.com/pricing); [Deepgram comparison](https://deepgram.com/blog/deepgram-vs-speechmatics-vs-assemblyai).
- AssemblyAI: Universal-3.6 Pro Realtime $0.45/hr (~$0.0075/min), Universal-Streaming $0.15/hr (~$0.0025/min); **BAA self-serve at no premium**; streaming bills while the session is open, including idle time; entity-aware endpointing waits through spelled-out numbers — [Dograh](https://www.dograh.com/hub/blogs/deepgram-vs-assemblyai) `[secondary]`; rates corroborated by [Cekura](https://www.cekura.ai/blogs/assemblyai-pricing) via [Cekura Deepgram guide](https://www.cekura.ai/blogs/deepgram-pricing).
- ElevenLabs Scribe v3 Live: ~150 ms median time to committed transcript (Scribe v2 Realtime figure, carried forward as the same API), **turn prediction** (`commit_strategy=turn_prediction`) that commits when the model predicts the speaker finished rather than on silence, word-level timestamps, realtime diarization, 90+ languages, medical variant available in ElevenAgents with HIPAA BAA and Zero Retention Mode — [ElevenLabs Models docs](https://elevenlabs.io/docs/overview/models).
- Cartesia Ink-2 claims 3.4% WER on the Artificial Analysis streaming benchmark (Oct 2026) against 6.6% for Nova-3 Realtime and 7.4% for Flux, at 3 credits/second — [Cartesia's Deepgram guide](https://www.cartesia.ai/learn/deepgram-pricing) `[vendor-comparison]`. This conflicts with the Pipecat numbers above (which favour Nova-3/AssemblyAI), so treat cross-vendor WER claims as benchmark-dependent.
- Groq Whisper (Whisper large-v3-turbo) is request/segment based with segment timestamps, not a streaming socket: Groq exposes `response_format=verbose_json` with segment granularity, which is why an audio-file upload plus post-hoc merge is the natural integration — this is also the pattern documented in the Colloquium Medicum backend (`GROQ_MODEL_TRANSCRIBER`, whole-call upload, merge with patient turns).
- Emotion/tone: Hume's Expression Measurement (prosody) is listed as legacy and ended June 2026 — [Behavioral Signals](https://behavioralsignals.com/hume-ai-alternative/) `[vendor-comparison, single source]`. No streaming STT pricing page or docs page gathered advertises an emotion or tone label in the response.

### Inferences
- For a training app, transcript quality matters more than 50 ms of endpointing, because evaluation reads the transcript. A model with entity-aware endpointing (AssemblyAI Pro) or turn prediction (Scribe v3 Live, Deepgram Flux) reduces the "student paused to think, agent talked over them" failure that poisons both the transcript and the student's experience.
- Since self-serve BAAs are available (AssemblyAI) and EU endpoints exist (Deepgram), a GDPR/HIPAA-clean cascade is buildable without an enterprise sales cycle, which is not true of the EVI-style all-in-one vendors.
- Detecting the *patient's* emotion is unnecessary (it is simulated and authored). Detecting the *student's* tone is the interesting signal, and it currently requires a speech-emotion-recognition model or an LLM judgement on text, not an STT feature.

### Gaps
- Speechmatics and Gladia were not verified on price, latency or emotion output in this session; only marketing pages surfaced. Gladia's own benchmark page exists but was not read.
- No primary source confirms or denies emotion/prosody labels in Deepgram, AssemblyAI, Speechmatics or Gladia streaming responses. The absence is inferred from pricing/docs coverage, not from an explicit vendor statement.
- Groq Whisper streaming latency and per-minute price were not re-verified (project-specific knowledge used instead).

---

## Cascaded (STT + LLM + TTS) vs native speech-to-speech

### Takeaway
The latency argument for S2S has largely collapsed: measured voice-to-voice latency for commercial S2S models ranges 825-1,780 ms, while a tuned streaming cascade lands 750-950 ms. What remains is a genuine trade: cascade gives you the transcript, per-stage control, tag-driven emotion, PII redaction at the text boundary and cheaper text tokens; S2S gives more natural prosody and backchannel behaviour but opaque failure modes and, on OpenAI, a resend-the-whole-conversation cost curve. For a simulator that must *score* the conversation, the transcript is not a nice-to-have, which pushes hard toward cascade.

### Cited Findings
- Coval 2026 independent benchmark, voice-to-voice turn latency: PolyAI Dialog Rsn 1 825 ms, Gemini 3.8 Live 861 ms, Gemini 3.1 Flash Live 931 ms, Qwen3.8 Omni Flash Realtime 1,376 ms, Eleven Realtime v1 Mini 1,402 ms, Eleven Realtime v1 Max 1,435 ms, GPT Realtime 2 1,576 ms, GPT-Live-1 1,780 ms; instruction adherence 88.2-97.4% — [Cartesia, S2S vs cascaded](https://www.cartesia.ai/learn/speech-to-speech-vs-cascaded) `[vendor-comparison, quoting Coval]`; same range stated as "825 ms to 1,780 ms ... optimized streaming cascades land between 750 ms and 950 ms" — [onepin](https://onepin.ai/blog/speech-to-speech-vs-cascaded-voice-agents-2026) `[secondary]`.
- Cascade budget decomposition: streaming STT final transcript 100-300 ms (partials overlap user speech), turn detection 50-300 ms, LLM TTFT, TTS TTFA "down to ~100 ms median" (Inworld TTS-2 Flash) — [Inworld, cascaded vs S2S](https://inworld.ai/resources/cascaded-vs-speech-to-speech-voice-architecture) `[vendor-comparison]`.
- Cost meters differ structurally, which makes naive rate-card comparison misleading: OpenAI gpt-realtime-2 bills $32/1M audio in and $64/1M audio out and **resends the entire conversation for each response** (cached at $0.40/1M where applicable); Gemini 3.8 Live bills ~$0.005/min in and $0.018/min out; GPT-Live 1 bills $0.05/min of session time including silence; a cascade bills STT per audio minute, LLM per text token, TTS per character — [Cartesia, S2S vs cascaded](https://www.cartesia.ai/learn/speech-to-speech-vs-cascaded).
- Cascaded TTS cost at ~700-900 chars per spoken minute: ~$0.02/spoken minute on Inworld TTS-2 at $25/1M chars, before LLM; Inworld STT $0.15/hr ($0.0025/min) — [Inworld, cascaded vs S2S](https://inworld.ai/resources/cascaded-vs-speech-to-speech-voice-architecture) `[vendor-comparison]`.
- Controllability: cascade lets you "log the transcript, inject tool calls, redact PII at the text boundary, and route the LLM independently. Each stage is observable and testable. The cost is a latency floor set by the boundaries and the loss of non-linguistic signal" — [Cerebrium](https://cerebrium.ai/resources/speech-to-speech-vs-cascaded-voice-agent-latency) `[secondary]`.
- S2S critique from the other direction: "S2S models can match cascade on latency. They also introduce opaque failure modes that are harder to trace", with auditability and failure isolation as the decision points — [Deepgram, S2S vs cascade](https://deepgram.com/blog/speech-to-speech-vs-cascade-voice-agent-architecture) `[vendor-comparison]`.
- Bundled flat-rate cascade exists: Deepgram Voice Agent API $0.075/min Standard, $0.163/min Advanced, lower ($0.050-$0.122) if you bring your own LLM/TTS — [Deepgram pricing](https://deepgram.com/pricing); [Cartesia's Deepgram guide](https://www.cartesia.ai/learn/deepgram-pricing) `[vendor-comparison]`.

### Inferences
- The decisive dimension for medical training is not latency but **evaluability**. A cascade produces, by construction, a text transcript with per-turn timestamps, which is what the evaluation pipeline consumes (metrics, checklist fulfilment, transcript markers, uncertain-signal gating). An S2S model gives you a transcript as a *by-product* with less control over turn boundaries, and the project's own voice mode already shows the consequence: whole-call upload, deferred evaluation, 202 pending state, and a 60 s fallback timeout.
- A hybrid is the realistic target: cascade for the scored conversation, with the option of tag-driven TTS for expressiveness. If prosody naturalness proves insufficient, the escape hatch is per-utterance synthesis through Sonic/v4 Turbo rather than moving the whole session to S2S.
- Emotion control is the second decisive dimension: with S2S you steer emotion only through instructions (as the current project does), with no guarantee that the model renders `[pained]`; with a tag-based TTS you get an explicit, testable artifact.
- Cost is roughly a wash per minute, so it should not decide the architecture. Debuggability and scoring fidelity should.

### Gaps
- No independent measurement of *emotion fidelity* or *patient realism* for either architecture; all quality claims gathered are preference or instruction-adherence scores.
- No source compares cascade vs S2S specifically on medical/clinical simulated-patient training outcomes.
- The "750-950 ms for cascades" figure is vendor-adjacent; no first-party latency trace for a four-stage cascade with a reasoning model was found.
