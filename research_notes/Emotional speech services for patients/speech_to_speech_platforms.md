# Emotional speech-to-speech platforms for simulated patients

Scope: hosted real-time voice conversation APIs that could drive an emotional, steerable simulated patient for English-language medical-student training, as of 28 November 2026. The OpenAI Realtime API and GPT-Live are treated as the baseline to beat, not analysed in depth. Prices are list prices in USD and exclude telephony unless stated. Anything unverified is marked.

## How is emotion and prosody steered?

### Takeaway
Three distinct control models exist: explicit performance tags/parameters (ElevenLabs v4, Cartesia Sonic, Gemini TTS), prompt-only acting on a native speech model (Gemini Live 3.8, Nova Sonic, xAI, Azure realtime models), and affect-aware adaptation where the model reacts to the user's measured prosody (Hume EVI, Inworld TTS-2, ElevenLabs turn-taking via Scribe). Only Cartesia exposes a large enumerated emotion parameter with mid-stream changes. None of the native speech-to-speech models gives a documented, reliable "set emotion to X for this turn" API independent of prompt and voice choice.

### Cited Findings

**Hume EVI / Octave**
- EVI streams measurements of the user's prosody (tune, rhythm, timbre) and uses them in the response, which is the original differentiator of the product. [Hume EVI launch](https://www.hume.ai/blog/introducing-hume-evi-api)
- In EVI 3, assistant prosody is delivered as a separate asynchronous `assistant_prosody` message with named emotion scores keyed to the assistant message id, rather than inside `assistant_message`. [Hume migration notes, mirrored](https://www.docingest.com/docs/dev.hume)
- Octave, Hume's TTS, supports voice design from a free-text description such as "a patient, empathetic counselor" or "a dramatic medieval knight", plus voice cloning. [Hume docs mirror](https://www.docingest.com/docs/dev.hume)
- EVI tool use is only available with supplemental LLMs (Claude, GPT, Gemini, Moonshot) or a custom OpenAI-function-calling LLM. [Hume tool-use docs, mirrored](https://www.docingest.com/docs/dev.hume)
- EVI has a built-in `hang_up` server tool that closes the WebSocket with status 1000. [Hume tool-use docs, mirrored](https://www.docingest.com/docs/dev.hume)
- Hume's public documentation index now lists only Audio Decisions and Expression Measurement; the old `/docs/speech-to-speech-evi/overview` URL redirects to Audio Decisions. [Hume llms.txt](https://dev.hume.ai/llms.txt)
- Hume's homepage now leads with an audio-native decision model, Expression APIs and voice evaluation, not EVI. Its VoiceEQ leaderboard ranks Gemini 3.1 Flash Live first (3.76), gpt-realtime-2 second (3.74), ElevenLabs agent third (3.45), grok-voice-2.0 fourth (3.41). [Hume](https://www.hume.ai/)
- Google DeepMind hired Hume CEO Alan Cowen and roughly seven engineers under a licensing deal giving Google non-exclusive rights to Hume's emotion-aware voice tech; Hume reportedly continues under a new CEO. [Mezha report](https://mezha.net/eng/news/google-deepmind-acquires-hume-ai-team-to-boost-gemini-voice-features/); [secondary summary](https://www.fullduplex.ai/blog/v04-hume-ai)
- Hume's release line ran EVI 1 (March 2024) through Octave 2 and EVI 4-mini (October 2025). [Secondary summary](https://www.fullduplex.ai/blog/v04-hume-ai)
- SambaNova launched Hume's EVI 4 Mini and Octave 2 on SambaCloud, implying the models are still licensable through partners even if Hume's own docs de-emphasise them. [IT Brief](https://itbrief.news/story/sambanova-debuts-hume-ai-voice-models-for-emotional-speech-ai)

**Google Gemini Live**
- Gemini 3.8 Live is GA and the recommended low-latency voice model, with native audio, input/output transcription, VAD, proactive audio, tool use and live avatar. [Gemini Enterprise Agent Platform model table](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/live-api)
- Affective dialog, the explicit "adapt response style to the input expression and tone" switch, is supported only on Gemini 2.5 Flash Live. Gemini 3.8 Live permanently enables proactive audio and returns an error if `proactive_audio: false` is sent; `enable_affective_dialog` is removed and must be omitted. [Live API capabilities](https://aistudio.google.com/docs/live-api/capabilities)
- Gemini 2.5 Flash Native Audio, the last model with the affective-dialog switch, is reported to shut down on 17 November 2026. [Cekura pricing analysis](https://www.cekura.ai/blogs/gemini-live-api-pricing) (third-party, not confirmed on Google's deprecation page)
- Gemini TTS (separate from Live) steers delivery with natural-language style prompts, a `speech_metadata.style` field per turn, and inline markup: `[sigh]` inserts a sigh with high reliability, `[sarcasm]` imparts a sarcastic tone, and adjectives are better expressed in the style prompt. [Gemini TTS docs](https://docs.cloud.google.com/text-to-speech/docs/gemini-tts); [Gemini 3.8 Flash TTS guide](https://aistudio.google.com/learn/gemini-3-8-flash-tts-developer-guide)
- Gemini 3.8 Flash TTS costs $9 per 1M audio tokens through 31 December 2026 ($0.00225 per 10 s), doubling in 2027. [Gemini API pricing](https://aistudio.google.com/docs/pricing)

**ElevenLabs Agents**
- Expressive mode is enabled automatically with Eleven v4 Turbo. It combines context-aware delivery, explicit emotional control through system-prompt rules, and expressive tags such as `[laughs]`, `[whispers]`, `[sighs]`, `[slow]`, `[excited]`. [ElevenLabs expressive mode docs](https://elevenlabs.io/docs/eleven-agents/customization/voice/expressive-mode)
- Each expressive tag affects roughly the next 4 to 5 words before delivery returns to normal, and expressiveness varies by voice and language. [ElevenLabs expressive mode docs](https://elevenlabs.io/docs/eleven-agents/customization/voice/expressive-mode)
- The agent adapts tone to conversational context, for example calmer when the user sounds worried, and the turn-taking system reads emotional cues and prosody from Scribe v2 Realtime, not just the transcript. [ElevenLabs expressive mode docs](https://elevenlabs.io/docs/eleven-agents/customization/voice/expressive-mode)
- Audio tags are bracketed natural-language direction rather than words to speak; a tag plays more reliably when the chosen voice already contains that delivery in its training data. [ElevenLabs audio tags](https://elevenlabs.io/blog/v3-audiotags); [Micdrop developer notes](https://micdrop.dev/blog/elevenlabs-audio-tags-voice-agent)

**Amazon Nova Sonic**
- AWS's prompting guidance tells builders to express emotion verbally through phrases like "Haha", "Wow", "Hmm", "Oh!" and "That's amazing!", rather than through a documented emotion parameter. [AWS Nova speech prompting](https://docs.aws.amazon.com/nova/latest/userguide/prompting-speech-bp-speech.html)
- Nova Sonic is trained to preserve acoustic context such as tone, prosody and speaking style from input speech. [Nova Sonic technical report](https://cdn.amazon.science/86/bb/4316d28940bd9a719abb28f45aaf/amazon-nova-sonic-technical-report-and-model-card-6-12.pdf)
- Nova Sonic 2.5 has safety behaviour around voice impersonation and cloning that the system prompt cannot disable; requests to "sound like" a specific person are refused. [Nova Sonic 2.5 prompting guide](https://raw.githubusercontent.com/aws-samples/amazon-nova-samples/main/speech-to-speech/amazon-nova-2.5-sonic/Nova_Sonic_2.5_Prompting_Guide.md)
- Nova 2 Sonic added Amazon Polly-compatible voices and cut p50 user-perceived latency by 150 ms in its March 2026 refresh. [Miraflow analysis](https://miraflow.ai/blog/amazon-nova-2-sonic-speech-to-speech-explained-2026) (secondary)

**Azure Voice Live**
- Voice Live can pair a GPT realtime model with Azure text-to-speech voices, including custom voice, so the output voice and its SSML speaking style are selectable independently of the model. [Voice Live overview](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/voice-live)
- The service exposes global, data-zone and regional variants (`gpt-realtime-2.1`, `-datazone`, `-regional`), with data-zone prompts and responses staying inside the associated geography. [Voice Live overview](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/voice-live)
- Azure Speech at Build 2026 positioned Voice Live as one API for STT, TTS, turn detection, interruption handling and avatars. [Azure Build 2026 blog](https://techcommunity.microsoft.com/blog/azure-ai-foundry-blog/azure-speech-at-build-2026-powering-voice-agents-with-real-time-and-life-like-ex/4524638)

**Inworld**
- Inworld Realtime TTS-2 is a closed-loop voice model that adapts tone, pacing and delivery to the user's emotional state in real time ("contextual empathy"), launched May 2026. [BusinessWire](https://www.businesswire.com/news/home/20260505096579/en/Inworld-Launches-New-Frontier-Voice-Model-That-Gives-AI-Agents-Contextual-Empathy); [MarkTechPost](https://www.marktechpost.com/2026/05/05/inworld-ai-launches-realtime-tts-2-a-closed-loop-voice-model-that-adapts-to-how-you-actually-talk/)
- TTS-2 pricing starts at $25 per 1M characters; TTS-2 Flash is listed at $15 per 1M characters with 70 free minutes. [Yahoo Finance](https://finance.yahoo.com/technology/ai/articles/inworld-launches-realtime-tts-2-160000791.html); [Verli comparison](https://verli.app/blog/choosing-a-text-to-speech-api)
- Inworld's Realtime API combines Realtime STT with semantic VAD and diarization, a router across 100+ LLMs, and TTS, and added image content parts to speech-to-speech in May 2026. [Inworld voice agents](https://inworld.ai/voice-agents); [Inworld realtime API comparison](https://inworld.ai/resources/best-realtime-ai-api)

**Cartesia**
- Sonic 3.6 accepts 58 emotion values, from `neutral` and `calm` to `sarcastic`, `apologetic` and `determined`, either as a `generation_config.emotion` for a whole request or as inline `<emotion value="..."/>` tags that can change mid-transcript and mid-stream. [Cartesia emotion guide](https://www.cartesia.ai/learn/text-to-speech-with-emotion)
- Cartesia also supports `[laughter]` in the transcript and streaming emotion changes through its WebSocket context API. [Cartesia emotion guide](https://www.cartesia.ai/learn/text-to-speech-with-emotion)

**xAI Grok Voice**
- Grok Voice exposes an OpenAI-Realtime-shaped WebSocket (`wss://api.x.ai/v1/realtime?model=grok-voice-latest`) with `session.update`, instructions, `server_vad` and tools including `web_search`. [xAI voice docs](https://docs.x.ai/developers/model-capabilities/audio/voice)
- Grok Voice 3.0 is listed at $0.08/min with sub-second latency, 25+ languages and 26 voices. [xAI Voice API](https://x.ai/api/voice); [eesel summary](https://www.eesel.ai/blog/grok-voice-3) (secondary)

**Sesame**
- Sesame's CSM is a multimodal text-and-speech model operating on RVQ tokens, known for natural timing and disfluency; the consumer product has no public developer API. [Sesame CSM post](https://www.sesame.com/journal/crossing-the-uncanny-valley-of-voice); [Sesame API status](https://10tools.online/tool/sesame/)

### Inferences
- For a patient that must switch from anxious to relieved to tearful within one call, prompt-only control (Gemini 3.8, Nova, xAI, Azure realtime) is the weakest lever: it depends on the model's acting ability and the voice's range. Tag-based control (ElevenLabs, Gemini TTS, Cartesia) is more deterministic but still short-lived per tag.
- ElevenLabs and Cartesia are the only options where a developer can encode a reproducible "emotion script" per turn rather than hoping the model interprets a persona paragraph consistently.
- Hume's affect loop is conceptually the closest match to a patient who reacts to the student's tone, but the product's centre of gravity has moved to evaluation, and the EVI docs are no longer in Hume's public index. Betting a core product flow on EVI now carries platform risk.
- Inworld's "contextual empathy" is the most direct competitor to Hume's original pitch, but it is a TTS layer reacting to detected emotion, not a full native speech-to-speech affect loop.
- Gemini's removal of the affective-dialog switch from 3.8 means the flagship no longer has a first-class affect feature; emotional acting must come from the system instruction and the voice. Do not architect around `enable_affective_dialog` in 2026.

### Gaps
- No vendor publishes an objective, independent measure of "emotional range per voice". Hume's VoiceEQ is vendor-run and its methodology is a 2026 arXiv paper, so treat the ranking as directional.
- Hume EVI current availability, pricing and roadmap could not be confirmed from Hume's own site; the public pricing page appears removed and the docs index omits EVI. Verify with sales before any dependency.
- No source documents a per-turn emotion parameter for Gemini Live native audio, Nova Sonic or xAI. Absence of documentation is not proof of absence, but none is advertised.
- Whether ElevenLabs or Gemini can reliably produce crying, coughing or trembling voice on demand is not quantified; vendor examples show laughs, sighs, whispers and gasps.

## Voice realism and variety

### Takeaway
ElevenLabs and Hume have the largest voice libraries and the strongest cloning/voice-design story. Gemini and Azure have broad, professionally recorded voice sets but less character range. Nova Sonic is the most constrained (Polly-compatible voices, 7 languages in 2.5). Non-verbal sounds are best supported by ElevenLabs tags and Gemini TTS markup; native speech-to-speech models produce them inconsistently because they are emergent, not parameterised.

### Cited Findings
- ElevenLabs supports a large voice library, instant and professional voice clones, multi-voice agents, and 90+ languages in v4 Turbo (up from about 32 in Flash). [Expressive mode docs](https://elevenlabs.io/docs/eleven-agents/customization/voice/expressive-mode)
- ElevenLabs v4 Turbo is the real-time variant of v4 with a median TTS latency of about 100 ms and context maintained across turns. [Expressive mode docs](https://elevenlabs.io/docs/eleven-agents/customization/voice/expressive-mode)
- Hume Octave supports voice design from a description and voice cloning; EVI 3 requires an explicit voice from the library or custom voices, with no default. [Hume docs mirror](https://www.docingest.com/docs/dev.hume)
- Gemini Live supports native audio output at 24 kHz 16-bit PCM and audio transcriptions; Gemini TTS offers single- and multi-speaker generation with style control. [Live API overview](https://aistudio.google.com/docs/live-api); [Gemini TTS docs](https://docs.cloud.google.com/text-to-speech/docs/gemini-tts)
- Gemini TTS markup includes non-speech sounds such as `[sigh]` and style modifiers such as `[sarcasm]`, with reliability flags published per tag. [Gemini TTS docs](https://docs.cloud.google.com/text-to-speech/docs/gemini-tts)
- Nova Sonic 2.5 supports 7 languages, expressive voices, and Polly-compatible voice IDs; earlier Nova Sonic used a small set of built-in voices such as `matthew`. [About Amazon Nova](https://www.aboutamazon.com/news/aws/amazon-nova-foundation-models-guide); [Miraflow](https://miraflow.ai/blog/amazon-nova-2-sonic-speech-to-speech-explained-2026)
- Azure Voice Live can use Azure neural and custom neural voices, giving access to Azure's large locale/accent catalogue and custom brand voices. [Voice Live overview](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/voice-live)
- Deepgram's own TTS (Aura) is available, but the Voice Agent API explicitly supports bringing a third-party TTS provider if you need a more expressive voice. [Deepgram Voice Agent](https://deepgram.com/product/voice-agent)
- Inworld TTS-2 ranked first on Artificial Analysis' realtime TTS arena according to Inworld, and TTS-2 is multilingual; third-party reviews place ElevenLabs v4 above it. [Inworld review](https://www.dograh.com/hub/blogs/inworld-ai-review) (secondary, conflicting with Inworld's own claim)
- xAI expanded Grok Voice to 26 voices, all natively multilingual across 25+ languages. [xAI voice docs](https://docs.x.ai/developers/model-capabilities/audio/voice); [secondary](https://www.eesel.ai/blog/grok-voice-3)
- Cartesia can clone a voice from about 10 seconds of audio on self-serve plans, with professional clones requiring 30+ minutes. [Cartesia pricing analysis](https://www.cekura.ai/blogs/cartesia-pricing) (secondary)

### Inferences
- For a simulated patient, voice identity matters less than the ability to sound like a specific age, gender and affect. ElevenLabs' clone/design plus tags is the most controllable combination; Hume's prompt-to-voice design is the most novel but platform-risky.
- Nova Sonic's 7 languages and Polly voice set are adequate for English-only training but leave little room for accent diversity across patients.
- Native speech-to-speech models can produce laughs and sighs as emergent behaviour, but a training product that needs a patient to sigh at a specific moment should prefer a TTS layer with explicit tags, or accept retries.

### Gaps
- No independent, per-voice age/gender/accent coverage audit was found for any vendor. Vendor catalogues list voices but not a standard taxonomy.
- No source quantifies how often native speech-to-speech models produce a requested non-verbal sound (sigh, cough, cry). This needs a listening test.
- Hume Octave 2's current voice count and language coverage could not be confirmed from primary docs.

## Turn-taking, barge-in and latency

### Takeaway
Deepgram publishes the most concrete turn-taking number (about 260 ms end-of-turn detection with Flux) and the most explicit backchannel/silence behaviour. ElevenLabs has a purpose-built emotional turn-taking system (Scribe v2 Realtime) and a tunable "turn eagerness". Nova Sonic exposes endpointing sensitivity as a session parameter. Gemini and Azure expose VAD configuration but publish no end-to-end latency. Hume and Inworld advertise fast TTS but not full-loop latency.

### Cited Findings
- Deepgram Voice Agent uses Flux model-integrated turn detection, interrupts agent audio when the user speaks, and detects end of turn in about 260 ms without a separate VAD; `ForceEndTurn` is available for explicit control. [Deepgram Voice Agent](https://deepgram.com/product/voice-agent)
- Deepgram's agent fills silence when someone trails off, stays quiet through pauses, and checks in on a silent line. [Deepgram Voice Agent](https://deepgram.com/product/voice-agent)
- Every Deepgram turn returns a latency report broken down by STT, LLM time to first token, tool time and TTS, on by default. [Deepgram Voice Agent](https://deepgram.com/product/voice-agent)
- ElevenLabs' expressive turn-taking uses real-time Scribe v2 signals including prosody to decide whether "yeah" is an acknowledgement or a lead-in, and exposes turn eagerness (for example patient vs eager). [Expressive mode docs](https://elevenlabs.io/docs/eleven-agents/customization/voice/expressive-mode)
- Nova Sonic exposes `turnDetectionConfiguration.endpointingSensitivity` as `HIGH`, `MEDIUM` or `LOW`; HIGH responds faster but can cut off deliberate speakers, LOW waits longer. [Nova turn-taking docs](https://docs.aws.amazon.com/nova/latest/nova2-userguide/sonic-turn-taking.html)
- Nova Sonic handles barge-in natively on the server and signals an interruption, but the client must discard buffered audio chunks that were generated faster than real time. [Nova barge-in docs](https://docs.aws.amazon.com/nova/latest/nova2-userguide/sonic-barge-in.html)
- Gemini Live exposes VAD configuration and proactive audio, which lets the model decide not to respond when content is irrelevant; on 3.8 proactive audio cannot be disabled. [Live API capabilities](https://aistudio.google.com/docs/live-api/capabilities)
- Inworld Realtime TTS reports under 100 ms time to first byte, and its Realtime API includes semantic VAD and intelligent turn-taking. [Inworld voice agents](https://inworld.ai/voice-agents)
- ElevenLabs v4 Turbo reports about 100 ms median TTS latency, which is synthesis latency, not full turn latency. [Expressive mode docs](https://elevenlabs.io/docs/eleven-agents/customization/voice/expressive-mode)
- Grok Voice 3.0 advertises sub-second latency. [eesel summary](https://www.eesel.ai/blog/grok-voice-3) (secondary)
- Deepgram claims 99.99% reliability and 47M minutes of voice-agent conversation across 1,000+ organisations. [Deepgram Voice Agent](https://deepgram.com/product/voice-agent)

### Inferences
- For a training conversation, barge-in matters in both directions: the student must be able to interrupt the patient, and the patient should sometimes talk over a hesitant student. Only Deepgram and ElevenLabs describe the second behaviour explicitly (backchannels, emotional turn-taking).
- A patient that waits too long feels unrealistic; a patient that cuts in too fast prevents the student from finishing a question. Nova's endpointing sensitivity and ElevenLabs' turn eagerness are the two most directly tunable knobs.
- Published "latency" figures are not comparable: TTS TTFB, end-of-turn detection, and time-to-first-audio are different measurements.

### Gaps
- No vendor publishes a p50/p95 end-to-end time-to-first-audio for a live WebRTC call under realistic network conditions. Independent latency benchmarks for 2026 were not found.
- Gemini Live, Azure Voice Live and Hume EVI end-to-end latency figures are unpublished; do not quote a number for them.
- Backchannel generation (saying "mm-hmm" while the student speaks) is only explicitly documented by Deepgram. Whether ElevenLabs, Gemini or Hume emit backchannels unprompted is unverified.

## Integration: transport, server control, transcripts, tools and BYO LLM

### Takeaway
ElevenLabs, Azure and OpenAI-style realtime APIs are the most complete for a browser product: WebRTC or WebSocket, browser-oriented session/token flows, server-side session control, tool calling and transcripts. Gemini Live is WebSocket-first and usually needs a relay or a third-party WebRTC gateway. Nova Sonic is an HTTP/2 bidirectional stream on Bedrock, not browser-friendly. Deepgram is WebSocket-first but has the cleanest observability and BYO-LLM story. Hume EVI has the strongest built-in call-control tools but an uncertain roadmap.

### Cited Findings
- ElevenLabs Agents documents WebRTC and WebSocket transports, browser-session tokens (signed URLs), multi-voice, tools, and custom LLM ("bring your own LLM") configurations. [Expressive mode docs](https://elevenlabs.io/docs/eleven-agents/customization/voice/expressive-mode); [ElevenLabs docs index](https://elevenlabs.io/docs/llms.txt) (transport and token details are in the Agents docs; the specific pages were not fetched)
- ElevenLabs documents system tools for call termination and server-side conversation control, and returns transcripts with word-level timing through its conversation API and webhooks. [ElevenLabs docs index](https://elevenlabs.io/docs/llms.txt) (exact tool name and timestamp schema not verified; check before implementation)
- Azure Voice Live supports WebRTC and WebSocket, server-created sessions, turn detection, interruption handling, avatars, and Azure TTS voices; agent mode does not support key-based authentication, so browser auth must use token/identity flows. [Voice Live overview](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/voice-live); [Microsoft Q&A](https://learn.microsoft.com/en-us/answers/questions/5974825/what-is-the-secure-way-to-use-azure-voice-live-ser)
- Gemini Live connects over WebSocket, supports input and output audio transcription, tool use, session resumption and context-window compression; Google's own samples use a server-side proxy rather than exposing the API key to the browser. [Live API capabilities](https://aistudio.google.com/docs/live-api/capabilities); [Vertex native audio guide](https://cloud.google.com/blog/topics/developers-practitioners/how-to-use-gemini-live-api-native-audio-in-vertex-ai)
- Gemini Live output transcription is delivered as text chunks (`output_transcription.text`), not word-level timestamped segments. [Live API capabilities](https://aistudio.google.com/docs/live-api/capabilities)
- Nova Sonic is invoked through the Bedrock `InvokeModelWithBidirectionalStream` HTTP/2 API with `sessionStart`, `promptStart`, `contentStart`, `audioInput`, `contentEnd`, `promptEnd` and `sessionEnd` events; it is not a browser API and needs a backend relay. [AWS Nova samples](https://github.com/aws-samples/amazon-nova-samples); [architecture write-up](https://hidekazu-konishi.com/entry/realtime_voice_ai_agent_architecture_amazon_nova_sonic.html)
- Nova Sonic supports asynchronous tool calling so a slow tool does not freeze the turn, and requires an 8-minute session-continuation pattern. [Nova architecture write-up](https://hidekazu-konishi.com/entry/realtime_voice_ai_agent_architecture_amazon_nova_sonic.html)
- Deepgram exposes one WebSocket for STT, LLM orchestration and TTS, supports bringing your own OpenAI-compatible or Bedrock LLM with ordered fallback, and can swap model or voice mid-conversation. [Deepgram Voice Agent](https://deepgram.com/product/voice-agent)
- Deepgram returns conversation text, agent thinking and function calls as inspectable events, plus per-turn latency reports. [Deepgram Voice Agent](https://deepgram.com/product/voice-agent)
- Hume EVI supports function tools and built-in `web_search` and `hang_up`, and can resume a chat from a stored `chat_group_id` unless data retention is disabled. [Hume docs mirror](https://www.docingest.com/docs/dev.hume)
- Inworld's Realtime API uses a WebSocket session at `wss://api.inworld.ai/api/v1/realtime/session`, with STT, LLM routing and TTS in one connection. [Inworld voice agents](https://inworld.ai/voice-agents)
- Grok Voice uses an OpenAI-compatible realtime WebSocket with `session.update`, `server_vad` and tools, which lowers integration cost if the app already speaks the OpenAI Realtime event schema. [xAI voice docs](https://docs.x.ai/developers/model-capabilities/audio/voice)
- Ultravox, now owned by Inworld, is a speech-native LLM that takes audio directly without a separate ASR step, and is priced at $0.05/min after 30 free minutes. [Ultravox pricing](https://www.ultravox.ai/pricing); [GetStream comparison](https://getstream.io/blog/speech-apis/)

### Inferences
- The app's hard requirement to end a call from the backend for a time limit is satisfiable everywhere, but the mechanism differs: an explicit end-call tool or session close on ElevenLabs/Hume/Azure, aborting the WebSocket/peer connection on Gemini/Deepgram/xAI, and `sessionEnd` on Nova. ElevenLabs and Hume document a hang-up tool; the others rely on closing the session/transport.
- Gemini, Nova and Deepgram need a server-side relay or gateway to keep credentials off the browser; ElevenLabs and Azure document browser-oriented session/token flows. For a single-local-student app, a relay is acceptable, but it adds a hop and a state machine.
- Word-level transcript timestamps are a real differentiator: ElevenLabs and Deepgram provide them; Gemini and Nova provide text events whose timing must be inferred from arrival. For utterance-level training metrics, arrival-time timestamping is sufficient, and matches the existing Realtime integration pattern.
- Tool calling is table stakes. The more important question for a patient simulator is whether the model can be prevented from revealing hidden case data; that is a prompt/architecture problem, not a vendor feature.

### Gaps
- No fetched primary source confirms ElevenLabs' exact server-side end-call API and transcript timestamp schema; the docs index was fetched but not the specific pages.
- Azure Voice Live's browser token flow and per-event transcript timestamp format were not verified in detail.
- Hume EVI's transcript timestamp and event schema could not be confirmed from current primary docs because EVI docs are no longer indexed.
- Whether Gemini Live supports WebRTC natively (without LiveKit/Daily) in late 2026 was not confirmed; the documented transport is WebSocket.
- Pricing for Inworld's full Realtime API (STT + LLM + TTS bundled) is not published as a per-minute rate.

## Pricing and free tiers

### Takeaway
List prices span roughly $0.015/min (Nova Sonic, estimated) to $0.235/min (OpenAI gpt-realtime-2.1, estimated effective). Gemini 3.8 Live is the cheapest credible native speech-to-speech option at an effective $0.03/min for a 5-minute call, but history re-billing pushes longer calls to about $0.07/min. ElevenLabs and xAI cluster at $0.08/min before LLM costs. Deepgram is $0.075/min all-in or $0.050 with your own LLM and TTS.

### Cited Findings

| Service | List price | Free tier | What is included / excluded |
|---|---|---|---|
| OpenAI GPT-Live | $0.05/min, billed per second | none stated | Backend model and tool use charged separately [OpenAI pricing](https://developers.openai.com/api/docs/pricing); [Dograh comparison](https://www.dograh.com/hub/blogs/ultravox-alternatives) |
| OpenAI gpt-realtime-2.1 | $32 per 1M audio input tokens, $64 per 1M audio output | none stated | About $0.235/min for a 5-minute call [Dograh](https://www.dograh.com/hub/blogs/openai-realtime-api-pricing) |
| Gemini 3.8 Live | $3 per 1M audio input ($0.005/min), $12 per 1M audio output ($0.018/min) | limited free tier for some models | Effective ~$0.03/min on a 5-min call, ~$0.07/min on 15 min because every turn re-bills history [Cekura](https://www.cekura.ai/blogs/gemini-live-api-pricing); [official pricing](https://aistudio.google.com/docs/pricing) |
| Gemini 3.8 Flash TTS | $9 per 1M audio tokens through 31 Dec 2026, $18 after | free tier listed | About $0.00225 per 10 s at current rate [official pricing](https://aistudio.google.com/docs/pricing) |
| ElevenLabs Agents | $0.08/min platform on every paid plan; $0.16/min burst above concurrency | 15 min, 4 concurrent calls | LLM at provider cost, telephony extra; text messages $0.003 [ElevenLabs Agents pricing](https://elevenlabs.io/pricing/agents); [CloudZero](https://www.cloudzero.com/blog/elevenlabs-pricing/) |
| Azure Voice Live Pro | $4 per 1M text input; $16 per 1M output (gpt-realtime/4o/4.1/5) or $24 (realtime-2/2.1); cached input $0.40 | F0 tier lists Voice Live new-connection quota as "not applicable", so assume no free Voice Live | Audio via Azure TTS billed separately [Azure Speech pricing](https://azure.microsoft.com/en-us/pricing/details/speech/); [quotas](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/speech-services-quotas-and-limits) |
| Azure Voice Live Standard | $0.66 input, $2.64 output per 1M text tokens | as above | Mini models [Azure Speech pricing](https://azure.microsoft.com/en-us/pricing/details/speech/) |
| Azure Voice Live Lite | $0.11 input, $0.44 output per 1M text tokens | as above | Small models [Azure Speech pricing](https://azure.microsoft.com/en-us/pricing/details/speech/) |
| Azure Voice Live BYO | $12.50 per 1M audio input, $23 per 1M audio output | as above | Bring your own model [Azure Speech pricing](https://azure.microsoft.com/en-us/pricing/details/speech/) |
| Amazon Nova 2.5 Sonic | $3 per 1M speech input tokens, $12 per 1M speech output tokens | AWS free credits only | Estimated ~$0.015/min by a third party [AWS Nova pricing](https://aws.amazon.com/nova/pricing/); [Ry Walker](https://rywalker.com/research/aws-nova-2-sonic) |
| Deepgram Voice Agent Standard | $0.075/min all-in; $0.065 with own TTS; $0.065 with own LLM; $0.050 with own LLM and TTS | none stated | Advanced tier $0.163/min [Deepgram Voice Agent](https://deepgram.com/product/voice-agent); [Cartesia tier table](https://www.cartesia.ai/learn/deepgram-pricing) |
| Ultravox | $0.05/min after 30 free minutes; Pro $100/month | 30 minutes | 5 concurrent calls on pay-as-you-go [Ultravox pricing](https://www.ultravox.ai/pricing) |
| Inworld TTS-2 | $25 per 1M characters; TTS-2 Flash $15 per 1M | 70 minutes of synthesis | Realtime API billed per component, no per-minute list [Yahoo Finance](https://finance.yahoo.com/technology/ai/articles/inworld-launches-realtime-tts-2-160000791.html); [Verli](https://verli.app/blog/choosing-a-text-to-speech-api) |
| Cartesia Managed Agents | $0.03/min plus LLM; phone number $0.014/min | $1 prepaid agent usage, 20K credits | TTS/STT drawn from credits [Cartesia pricing](https://www.cartesia.ai/pricing) |
| xAI Grok Voice | $0.08/min | none stated | 25+ languages, tools included [xAI Voice API](https://x.ai/api/voice); [eesel](https://www.eesel.ai/blog/grok-voice-3) |
| Hume EVI | Roughly $0.04 to $0.07/min depending on plan (third-party) | 5 EVI minutes on free plan | Official pricing page removed; treat as unverified [Activepieces](https://www.activepieces.com/blog/hume-ai-pricing-free-tier-plans-and-costs-2026); [eesel](https://www.eesel.ai/blog/hume-ai-pricing) |
| Sesame | Free preview, Plus $20/month, Pro $100/month, 30 min/day cap | free tier | Consumer app, no API [Omid Saffari](https://omidsaffari.com/blog/sesame-pricing); [OrcaRouter](https://www.orcarouter.ai/blog/sesame-preview-android-launch) |

### Inferences
- At training volumes (say 20 sessions/day of 10 minutes), the absolute monthly spend is small for every option: 6,000 minutes/month costs $90 on Nova, $180 on Gemini, $300 on Ultravox, $450 on Deepgram and $480 on ElevenLabs before LLM. Cost should not decide the architecture; expressiveness and compliance should.
- Gemini's history re-billing makes long sessions disproportionately expensive. A 15-minute training session is the worst case for Gemini's pricing model, and our hard limits run from 12 to 23 minutes (8 to 15 minutes expected).
- Azure's token pricing is hard to compare with per-minute rates without a workload model; budget a pilot and measure.
- "Free tier" often excludes production use or has concurrency 1 to 4, which is fine for a single-student local app but not for a class.

### Gaps
- No vendor publishes a per-minute rate for a full Inworld Realtime session (STT + LLM + TTS); only component prices.
- Hume's current EVI list price and free-tier terms could not be verified from Hume.
- Azure's effective per-minute cost for Voice Live with Azure TTS voices depends on voice type and characters; no single figure.
- Whether Gemini's free tier covers Gemini 3.8 Live (as opposed to older Flash models) was not confirmed on the pricing page excerpt.

## Data protection: EU residency, HIPAA/BAA, zero retention

### Takeaway
ElevenLabs, Deepgram, Azure and Google Cloud have credible healthcare and EU residency stories, with BAAs and EU endpoints. AWS Bedrock is region-bound and BAA-eligible. Hume offers zero data retention but its healthcare posture is unclear. Inworld, xAI and Cartesia have weaker public evidence. For a medical training product handling student utterances (not real patient data), a BAA may not be legally required, but EU residency and no-training guarantees still matter.

### Cited Findings
- ElevenLabs Agents is HIPAA-eligible, offers BAAs to enterprise customers, and requires Zero Retention Mode for PHI handling under a BAA. [ElevenLabs HIPAA docs](https://elevenlabs.io/docs/eleven-agents/legal/hipaa)
- ElevenLabs European data residency is available exclusively to Enterprise customers. [ElevenLabs EU residency blog](https://elevenlabs.io/blog/introducing-european-data-residency); [data residency docs](https://elevenlabs.io/docs/overview/administration/data-residency)
- ElevenLabs Agents and API are HDS certified, the French standard for hosting personal health data. [ElevenLabs announcement](https://www.linkedin.com/posts/elevenlabs_our-agents-and-api-platforms-are-now-hds-activity-7420834794592374784-qnus) (secondary, company post)
- Deepgram provides HIPAA-eligible infrastructure with a BAA and Zero Data Retention for enterprise deployments, deployable in managed cloud, on-premises or VPC. [Deepgram healthcare](https://deepgram.com/solutions/healthcare)
- Deepgram's EU endpoint is generally available with full EU data residency. [Deepgram EU endpoint blog](https://deepgram.com/blog/deepgram-eu-endpoint-now-generally-available)
- Deepgram notes that Voice Agent customers using a third-party LLM rely on that provider's residency and processing guarantees independently. [Deepgram data privacy](https://developers.deepgram.com/trust-security/data-privacy-compliance)
- Azure Voice Live offers global, data-zone and regional model variants, with data-zone prompts and responses staying inside the associated geography. [Voice Live overview](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/voice-live)
- Google Cloud offers a HIPAA BAA and data-residency controls for Vertex AI; Gemini API paid tier states content is not used to improve products. [Google Cloud BAA](https://baagenerator.com/blog/does-google-cloud-sign-a-baa) (secondary); [Gemini pricing terms](https://aistudio.google.com/docs/pricing)
- Nova Sonic runs on Bedrock in the chosen AWS region; AWS offers a BAA for Bedrock and does not train on customer data. [AWS Nova docs](https://docs.aws.amazon.com/nova/latest/userguide/speech.html) (region/BAA specifics not re-fetched)
- Hume offers zero data retention and data-usage options; enabling zero retention disables chat resumption. [Hume docs mirror](https://www.docingest.com/docs/dev.hume)
- A 2026 comparison states that Bland, Deepgram, ElevenLabs, PolyAI and Vapi document EU data hosting, and that Bland, Deepgram, ElevenLabs, LiveKit, Retell and Vapi state HIPAA compliance or a BAA. [CofounderBase comparison](https://cofounderbase.com/tools/voice-ai-agent-platforms/) (secondary)

### Inferences
- If the product is sold to EU medical schools, ElevenLabs Enterprise, Azure data-zone and Google Vertex EU are the only three with explicit, documented EU processing for the voice layer. Deepgram's EU endpoint is a strong alternative if the voice layer is assembled.
- For a single local student on a self-hosted backend, data residency is less about law and more about procurement: a university will ask for a DPA, a no-training statement and an EU region. ElevenLabs and Azure answer all three.
- Zero retention conflicts with resumable conversations and with keeping audio for evaluation. Our app already keeps transcripts, not audio, which is a defensible middle ground.
- Hume's zero-retention option is technically attractive, but combined with the docs/product uncertainty it is not a safe primary dependency.

### Gaps
- No public confirmation of HIPAA/BAA or EU residency for Inworld, xAI or Cartesia. Absence of evidence, not evidence of absence; ask sales.
- Hume's current HIPAA/BAA status and EU region were not confirmed.
- Azure Voice Live's data-zone guarantee for audio (not just text) needs legal confirmation; the docs describe prompts and responses.
- Whether Google's BAA covers Gemini 3.8 Live specifically (as opposed to Vertex AI generally) was not confirmed from a primary Google page.

## Maturity, limitations and fit for medical training

### Takeaway
ElevenLabs Agents and Azure Voice Live are the most production-ready for an emotionally expressive, compliant patient simulator. Gemini 3.8 Live is the best value and the strongest native audio model, but its affect feature was removed and its model lifecycle is fast. Nova Sonic is cheap and has good turn-taking but weak explicit emotional control. Deepgram is the best orchestration layer if you bring an expressive voice. Hume EVI is conceptually ideal but carries platform risk. Inworld, Cartesia and xAI are credible but less proven. Sesame is not an API.

### Cited Findings
- Gemini 3.8 Live and 3.8 Live Extended Thinking launched as Google's "most advanced live dialogue models", with GA status and a recommended default. [Google blog](https://blog.google/innovation-and-ai/models-and-research/gemini-models/gemini-3-8-live-gemini-3-8-live-extended-thinking/); [model table](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/live-api)
- Gemini 2.5 Flash Native Audio, the model that still supports affective dialog, is scheduled to shut down in November 2026 according to a third-party analysis. [Cekura](https://www.cekura.ai/blogs/gemini-live-api-pricing)
- ElevenLabs Expressive Mode is a 2026 launch, generally available in ElevenAgents, with a documented limitation that tag effects last 4 to 5 words and vary by voice and language. [ElevenLabs blog](https://elevenlabs.io/blog/introducing-expressive-mode); [docs](https://elevenlabs.io/docs/eleven-agents/customization/voice/expressive-mode)
- Azure Voice Live uses API version `2026-04-10` and supports a long list of GA and preview models, including `gpt-realtime-2.1` and `microsoft-realtime-flash-1` (preview). [Voice Live overview](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/voice-live)
- Nova Sonic 2.5 retains expressive voices, natural turn-taking, barge-in, content moderation and watermarking, and improves reasoning, tool calling and latency over 2 Sonic. [About Amazon Nova](https://www.aboutamazon.com/news/aws/amazon-nova-foundation-models-guide)
- Nova Sonic 2.5 supports 7 languages and has platform-level refusal behaviour for voice impersonation that cannot be prompted away. [Nova Sonic 2.5 prompting guide](https://raw.githubusercontent.com/aws-samples/amazon-nova-samples/main/speech-to-speech/amazon-nova-2.5-sonic/Nova_Sonic_2.5_Prompting_Guide.md)
- Deepgram has 1,000+ organisations, 47M minutes of voice-agent conversation and 99.99% claimed reliability. [Deepgram Voice Agent](https://deepgram.com/product/voice-agent)
- Ultravox was acquired by Inworld in September 2026, so its roadmap and pricing are now controlled by Inworld. [GetStream](https://getstream.io/blog/speech-apis/)
- Inworld Realtime TTS-2 launched in May 2026 and is positioned as the top realtime TTS; independent reviews place ElevenLabs v4 above it, so vendor claims conflict. [BusinessWire](https://www.businesswire.com/news/home/20260505096579/en/Inworld-Launches-New-Frontier-Voice-Model-That-Gives-AI-Agents-Contextual-Empathy); [Dograh review](https://www.dograh.com/hub/blogs/inworld-ai-review)
- Sesame has no public API, pricing or production developer product; API access is gated or waitlisted, and the consumer app is in public preview with a 30-minute daily cap. [10tools](https://10tools.online/tool/sesame/); [Omid Saffari](https://omidsaffari.com/blog/sesame-pricing)
- Grok Voice is a newer entrant (Grok Voice 3.0), with an OpenAI-compatible API and 26 voices, but no published healthcare compliance evidence. [xAI voice docs](https://docs.x.ai/developers/model-capabilities/audio/voice)
- Vapi, Retell, LiveKit Agents and Pipecat are orchestration/transport layers that wrap the models above rather than speech models themselves; they were excluded from the expressiveness comparison. [Cartesia platform comparison](https://www.cartesia.ai/learn/ai-voice-agent-platforms); [Pipecat service list](https://docs.pipecat.ai/api-reference/server/services/s2s/azure-voice-live)
- Hume's own VoiceEQ benchmark ranks Gemini 3.1 Flash Live above gpt-realtime-2, ElevenLabs and Grok Voice on a composite of emotion alignment, naturalness, acting/role-fit and reliability. [Hume VoiceEQ](https://www.hume.ai/) (vendor-run)

### Inferences
- For this app, the shortlist is ElevenLabs Agents, Azure Voice Live and Gemini 3.8 Live. ElevenLabs wins on emotional control and integration; Azure wins on compliance and custom voice; Gemini wins on cost and native audio quality but loses the explicit affect feature.
- A two-layer architecture (Deepgram or Gemini for conversation, ElevenLabs or Cartesia for voice) is technically attractive but doubles the latency budget and the failure modes. Only choose it if native speech-to-speech emotional range proves insufficient in a listening test.
- The patient persona is the real control surface. Even with tags, the model must decide when to use them; a well-written persona plus a small tag vocabulary is likely more robust than a large emotion taxonomy.
- Do not build on Hume EVI without a written availability commitment. The team and the docs have moved toward evaluation, and the pricing page is gone.
- Sesame is a reference for realism, not a dependency. Its open CSM weights are a research option if self-hosting becomes acceptable.

### Gaps
- No head-to-head listening test of the same clinical persona across ElevenLabs, Gemini, Azure, Nova and Hume was found. Vendor and affiliate comparisons are conflicted.
- No public data on how these models handle sensitive medical role-play (for example a patient disclosing suicidal ideation or receiving a bad diagnosis) or whether safety filters refuse such scenes. This is a critical unknown for the product.
- No source quantifies mid-session emotion switching reliability in a live agent (as opposed to offline TTS). This needs an experiment.
- Real microphone/WebRTC behaviour for each vendor in a browser was not tested; only documented transports were reviewed.
