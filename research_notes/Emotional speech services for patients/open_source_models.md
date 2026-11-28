# Open-Source and Self-Hostable Expressive Speech Models for Emotional Patient Simulation

Research snapshot: late November 2026. Everything below is flagged where it is older than 2026, marked **unverified** where a single secondary source is all that exists, or marked **conflicting** where sources disagree.

Framing for the report-writer: the assigning project (Colloquium Medicum) is a medical-student conversation trainer that currently runs speech-to-speech on the OpenAI Realtime API and is evaluating self-hosting for EU data protection. The relevant requirements are therefore: (a) a stable, plausible patient persona voice, (b) per-turn emotional steering that actually lands (anxious, tearful, irritated, relieved), (c) natural turn-taking and interruptions, (d) sub-500 ms response feel, (e) a licence that permits commercial/EU deployment, (f) GPU cost per concurrent student.

---

## Full-duplex / speech-to-speech open models: quality, emotional range, steering, latency, GPU

### Takeaway
Four open families can hear and speak in one network (Moshi, NVIDIA PersonaPlex, Qwen3-Omni, MiniCPM-o 4.5), plus Step-Audio 2 mini as a turn-based alternative and Kyutai Unmute as a cascade. None of them exposes an emotion dial the way emotional TTS does: emotion is steered only indirectly through the text/role prompt and the voice prompt. PersonaPlex is the closest to the training-simulator use case because it separates voice conditioning from role prompting, and MiniCPM-o 4.5 is the only one with a published emotion-control benchmark against a TTS baseline.

### Cited Findings

**Kyutai Moshi**
- Moshi is a 7B speech-text foundation model with a Mimi streaming codec, modelling user and assistant audio as parallel streams so there are no speaker turns - it handles overlap, backchannels and interruptions by design — [Kyutai release blog](https://kyutai.org/next/blog/2024-09-18-moshi-release/)
- Theoretical latency 160 ms (80 ms Mimi frame + 80 ms acoustic delay), practical latency as low as ~200 ms on an L4 GPU — [GitHub kyutai-labs/moshi](https://github.com/kyutai-labs/moshi)
- Needs about 24 GB of GPU memory in PyTorch, and Kyutai does not support quantization for the PyTorch version; runs on an L4 — [Dograh comparison, Nov 2026](https://www.dograh.com/hub/blogs/open-source-speech-to-speech-models)
- Licence: Python code MIT, Rust backend Apache-2.0, weights CC-BY-4.0 (attribution only, commercial use fine) — [GitHub kyutai-labs/moshi](https://github.com/kyutai-labs/moshi)
- Trained on 7 million hours of audio plus 170 hours of Kyutai-collected conversations; ships only two fixed synthetic voices, Moshiko (male) and Moshika (female); custom voices require the separate `moshi-finetune` project — [AI Potluck model record, verified 2026-09-27](https://www.aipotluck.org/product/moshi); [kyutai/moshiko-pytorch-bf16](https://huggingface.co/kyutai/moshiko-pytorch-bf16)
- The v0.1 checkpoints from September 2024 are still the current release; a 2026 gated research checkpoint `moshika-rl-seamless` (from the Interactivity Alignment paper) is CC-BY-NC-4.0 and non-commercial — [AI Potluck](https://www.aipotluck.org/product/moshi)
- Full-Duplex-Bench v2 scores as published: turn-taking fluency 3.98, instruction following 3.12, task score 3.35 (benchmark authors); a KRAFTON re-run on 72 sessions per model scored 3.27 / 2.53 / 2.26 — [Fullduplex model page, collected 2026-11-08](https://www.fullduplex.ai/models/moshi)
- Trailing-30-day Hugging Face downloads for `moshiko-pytorch-bf16`: 179,111 — [AI Potluck, recorded 2026-09-27](https://www.aipotluck.org/product/moshi)

**NVIDIA PersonaPlex**
- Released 15 January 2026; 7B, built on the Moshi architecture and Moshiko weights; real-time full-duplex speech-to-speech with **text role prompt + audio voice prompt** conditioning — [NVIDIA ADLR project page](https://research.nvidia.com/labs/adlr/personaplex); [GitHub NVIDIA/personaplex](https://github.com/NVIDIA/personaplex)
- Ships 16 packaged voice embeddings: NATF0-3 and NATM0-3 (natural female/male), VARF0-4 and VARM0-4 (variety) — [GitHub NVIDIA/personaplex](https://github.com/nvidia/personaplex)
- Reported Dialog Naturalness MOS 3.90 vs Gemini Live 3.72, Qwen 2.5 Omni 3.70 and Moshi 3.11; speaker-switch latency 0.07 s vs 1.3 s for Gemini Live — [The Decoder, Jan 2026](https://the-decoder.com/nvidia-open-sources-personaplex-a-voice-ai-that-listens-and-talks-at-the-same-time)
- Memory is a sliding window of the last ~2.5 minutes ((2048 − system_prompt_frames)/12.5); the system prompt now stays in context and acts as attention sink, enabling "endless" conversations with stable voice and role — [GitHub NVIDIA/personaplex](https://github.com/nvidia/personaplex)
- Licence: code MIT, weights under the **NVIDIA Open Model License** (gated download). NVIDIA states the model is "ready for commercial use" — [nvidia/personaplex-7b-v1](https://huggingface.co/nvidia/personaplex-7b-v1)
- Nvidia names A100/H100 on Linux and tested on an 80 GB A100 — [Dograh](https://www.dograh.com/hub/blogs/open-source-speech-to-speech-models)
- Served by vLLM-Omni on the "unified full-duplex framework": the shipped deploy sets `duplex_session.max_sessions` to **two sessions per replica**, 24 kHz mono float PCM, 80 ms model frames, continuous input while the assistant speaks — [vLLM docs: PersonaPlex duplex](https://docs.vllm.ai/projects/vllm-omni/en/latest/design/fullduplex-personaplex/)
- Also served by SGLang-Omni with an opt-in FP8 path; "the model decides for itself when to speak; there is no VAD" — [SGLang-Omni PersonaPlex cookbook, Nov 2026](https://sgl-project.github.io/sglang-omni/cookbook/personaplex.html)

**Qwen3-Omni (Alibaba)**
- 30B total / 3B active MoE with Thinker-Talker design; 119 text languages, 19 speech input, 10 speech output (English among them); streaming text and speech — [GitHub QwenLM/Qwen3-Omni](https://github.com/qwenlm/qwen3-omni)
- Apache-2.0 for both code and weights — [Qwen/Qwen3-Omni-30B-A3B-Instruct](https://huggingface.co/Qwen/Qwen3-Omni-30B-A3B-Instruct)
- ~79-80 GB of GPU memory minimum in BF16 with Transformers; vLLM recommended; an MLX 4-bit community build runs the text/image/audio-in parts in ~22 GB but spoken replies are experimental only — [Cyberax model page, verified 2026-10-28](https://cyberax.com/ai-playbook/models/qwen3-omni)
- vLLM-Omni three-stage pipeline (Thinker → Talker → Code2Wav) cut mean audio time-to-first-packet from ~5884 ms to **~632 ms at concurrency 64**, with async chunking the single largest contributor (to ~655 ms) — [vLLM blog, Jul 2026](https://vllm.ai/blog/2026-07-01-qwen3-omni-optimization)
- No newer open Qwen Omni release since September 2025 — [Cyberax, verified 2026-10-28](https://cyberax.com/ai-playbook/models/qwen3-omni)
- Control is "customize behavior via system prompts"; no documented emotion parameter — [GitHub QwenLM/Qwen3-Omni](https://github.com/qwenlm/qwen3-omni)

**Step-Audio 2 mini (StepFun)**
- Open-sourced 28 August 2025: Qwen2-Audio encoder + Qwen2.5-7B init, Apache-2.0, 16K context; turn-based (not full duplex) — [GitHub stepfun-ai/Step-Audio2](https://github.com/stepfun-ai/Step-Audio2); [Step-Audio 2 technical report](https://arxiv.org/html/2507.16632)
- StepEval-Audio-Paralinguistic: Step-Audio 2 mini averages 80.0 and full Step-Audio 2 83.1, vs Qwen-Omni 44.18 and GPT-4o Audio 43.45; on the **Emotion** sub-score mini scores 82 vs Qwen-Omni 76 and GPT-4o Audio 82 — [stepfun-ai/Step-Audio-2-mini](https://huggingface.co/stepfun-ai/Step-Audio-2-mini)
- Uses interleaved dual tokenization (1024-entry semantic codebook at ~16.7 Hz + 4096-entry acoustic codebook at ~25 Hz, 2:3 ratio) with a flow-matching + mel-to-wave decoder, so emotion/speed/style can be controlled while keeping intelligibility — [hwlibre explainer](https://en.hwlibre.com/what-is-stepfun-ai-step-audio-2-mini-complete-guide) (**secondary source**)
- Caveat from a hands-on review: only male/female voice choices exposed, one free conversation per user on the demo, and factual/reasoning errors were observed — [zhidx hands-on, Sep 2025](https://zhidx.com/p/500930) (Chinese)

**MiniCPM-o 4.5 (OpenBMB)**
- 9B total: SigLIP2 vision + Whisper-medium audio + CosyVoice2 speech decoder + Qwen3-8B LLM, densely connected via hidden states; Apache-2.0 — [openbmb/MiniCPM-o-4_5](https://huggingface.co/openbmb/MiniCPM-o-4_5)
- Native full-duplex: the model decides once per second whether to speak, so no external VAD; supports instant replies, interruptions, proactive interjections — [OpenBMB technical-share writeup, Feb 2026](https://openbmb.cn/en/blog/minicpm-o-4-5-multimodal-more-human)
- **Emotion control is measured**: on Expresso with neutral reference audio it scores 29.8 vs CosyVoice2 17.9; on ESD 82.1 vs 53.4. Seed-TTS test-en WER 2.38%, SIM-o 64.9; LongTTS-en WER 3.37% vs CosyVoice2 5.27% and Qwen3-Omni 17.33% — [MiniCPM-o 4.5 model doc](https://github.com/OpenBMB/MiniCPM-V/blob/main/docs/minicpm_o4dot5_en.md)
- Two system prompts (text + audio) enable voice cloning and role-play from a single reference clip at inference time — [OpenBMB technical report announcement](https://openbmb.cn/en/blog/minicpm-o-4-5-technical-report)
- Footprint: int4 11.0 GB VRAM, 212.3 tok/s, 0.6 s time-to-first-token; bf16 OOMs on the Qwen3-Omni comparison row — [model doc](https://github.com/OpenBMB/MiniCPM-V/blob/main/docs/minicpm_o4dot5_en.md)
- Official PyTorch demo needs a GPU with more than 28 GB VRAM, ~21.5 GB per worker after init, and full-duplex per-unit latency ~0.9 s on A100 (~0.5 s with `torch.compile`) — [MiniCPM-o-Demo](https://github.com/OpenBMB/MiniCPM-o-Demo)
- llama.cpp-omni path: half-duplex on 12 GB VRAM / M3-M5 Mac with 16 GB RAM; full-duplex omni on 12 GB VRAM or M4 Max with 24 GB; an RTX 5070 with 12 GB runs full duplex "smoothly (RTF 0.4)" — [OpenBMB announcement](https://openbmb.cn/en/blog/minicpm-o-4-5-technical-report)
- English and Chinese only for speech — [Cyberax, verified 2026-10-28](https://cyberax.com/ai-playbook/models/qwen3-omni) (comparison entry)

**Others in the same class**
- NemotronLabs VoiceChat 11B: OpenMDW License 1.1 (permissive with patent/redistribution conditions); the only one of the four in that comparison that calls tools; "values right 42.2% of the time" — [Dograh, Nov 2026](https://www.dograh.com/hub/blogs/open-source-speech-to-speech-models)
- GLM-4-Voice (Zhipu, Oct 2024): full-duplex, zh+en, licence listed as "unclear" — [Fullduplex model table](https://www.fullduplex.ai/models/moshi) (**older information, licence unresolved**)
- Hertz-dev (Standard Intelligence, Nov 2024): full-duplex, 120 ms, open — same source, **older**
- Sesame CSM-1B: on EmergentTTS-Eval "Emotions" it wins only 15.96% of comparisons against gpt-4o-mini-tts (below the 50% baseline), the weakest emotional performance in that table — [Higgs Audio v2 model card](https://huggingface.co/bosonai/higgs-audio-v2-generation-3B-base). **No 2026 CSM release was found** (gap).

**Kyutai Unmute (cascade, not full duplex)**
- Wraps any text LLM in Kyutai's streaming STT (1B) and TTS (1.6B); MIT glue; CPU-only deployment not supported — [GitHub kyutai-labs/unmute](https://github.com/kyutai-labs/unmute)
- Minimum 16 GB VRAM total: STT 2.5 GB, TTS 5.3 GB, LLM 6.1 GB+, ~2 GB overhead; TTS latency ~750 ms on a single L40S, ~450 ms when split across three GPUs; total response ~1150-1450 ms; **4 concurrent users per backend instance, limited by the Python GIL** — [Unmute requirements docs](https://kyutai-labs-unmute.mintlify.app/requirements)
- Kyutai TTS 1.6B batches up to 32 streams simultaneously on an L40S at 350 ms latency, faster than real time; voice is set from a 10 s sample and Kyutai deliberately withholds general voice cloning — [Kyutai TTS/Unmute release blog](https://kyutai.org/blog/2025-07-03-tts-unmute-open-source)
- Kyutai states the cascade's core limitation explicitly: "since the LLM 'brain' communicates using text, it loses access to emotion, emphasis, intonation, hesitation, and tone of voice" — [Kyutai Unmute page](https://kyutai.org/unmute)

### Inferences
- For a patient simulator, full-duplex is a *turn-taking* feature, not an *emotional* feature. Moshi, PersonaPlex and Qwen3-Omni all lack an emotion parameter; PersonaPlex's role prompt and voice prompt are the only levers, which means emotional state must be carried in prompt text and re-stated per turn.
- PersonaPlex is architecturally the best match for "one consistent patient persona that reacts emotionally": voice is fixed by the audio prompt and role by the text prompt, and the persona survives the whole conversation. Its ~2.5-minute memory window is a real constraint for a 10-15 minute consultation, so the persona/emotion state would need re-injection.
- MiniCPM-o 4.5 is the only open full-duplex model with a published emotion-control benchmark against a TTS baseline (Expresso 29.8 vs CosyVoice2 17.9), which makes it the most defensible choice if emotional range is the primary requirement and English-only is acceptable.
- A 7B full-duplex model at 24 GB VRAM per *two* concurrent sessions (vLLM-Omni default for PersonaPlex) is roughly an order of magnitude more expensive per student than a 1.7B emotional TTS behind a cascade.
- Step-Audio 2 mini's paralinguistic strength is mostly *understanding* the student's emotion, not producing its own; its emotion sub-score is no better than GPT-4o Audio's, so it is not a differentiator for output expressiveness.

### Gaps
- No source found that measures emotional *expressiveness* (as opposed to naturalness) of Moshi, PersonaPlex or Qwen3-Omni with a speech-emotion recogniser. The 2026 ACL paper "On the Emotion Understanding of Synthesized Speech" measured CosyVoice2, IndexTTS2, Kimi-Audio and GLM-4-Voice but not the full-duplex models above — [ACL 2026](https://aclanthology.org/2026.acl-long.372.pdf).
- No published concurrency benchmark for Moshi or PersonaPlex beyond the vLLM-Omni default of two sessions per replica.
- GLM-4-Voice's licence remains ambiguous in every source consulted.
- No 2026 successor to Sesame CSM was found; treat CSM as legacy.
- Amosi/Moshi "v1" or "Moshi 2": **no evidence of a Moshi 2 release was found**. The v0.1 checkpoints remain current.

---

## Emotional open TTS: control mechanism, non-verbal sounds, streaming latency, cloning, licence

### Takeaway
Control mechanisms divide into four kinds: inline tags (`<laugh>`, `[whispers]`), reference-audio emotion prompts, numeric vectors/sliders, and natural-language instructions. Only **Qwen3-TTS** survived an independent test of whether the requested emotion actually arrives in the output; several popular models (Zonos, Chatterbox) shift prosody strongly but land the requested emotion at chance. Per missive licences, the clean commercial set is Qwen3-TTS, Chatterbox, CosyVoice 3, Dia2, Kokoro, Orpheus (with Llama caveat), MiniCPM-o, Moshi and Kani-TTS-2; IndexTTS2, Fish Audio Drama 3, VibeVoice and Higgs are encumbered.

### Cited Findings

**The central quality caveat (independent measurement)**
- A five-model instrumented comparison measured "expressive range" (how much pitch/intensity/pause prosody moves when the emotion changes) and "hit rate" (how often a speech-emotion classifier labels the output with the requested emotion): Qwen3-TTS range 0.408, hit rate **0.403 (2.42x chance)**; Zonos range 0.452, hit rate 0.167 (**1.00x, chance**); Chatterbox-ML range 0.445, hit rate 0.181 (**1.08x, chance**); Supertonic-3 range 0.255, hit 0.222; Kokoro-82M range 0.024, hit 0.167 (the noise floor) — [Thaki Cloud, Aug 2026](https://thakicloud.com/tech-blog/en/llmops/tts-comparison-showcase)
- Interpretation from the same source: the top three are effectively tied on expressive range, but "move to hit rate and the first two collapse to chance while only Qwen3-TTS survives" — same source
- A separate 2026 paper reaches a compatible conclusion from the other direction: speech LLMs "tend to infer emotion from textual semantics while ignoring paralinguistic cues", and prompt engineering does not change this — [On the Emotion Understanding of Synthesized Speech, ACL 2026](https://aclanthology.org/2026.acl-long.372.pdf)

**Qwen3-TTS (Alibaba, Jan 2026)**
- Apache-2.0, no revenue ceiling, no MAU trigger, no geographic carve-out; 0.6B and 1.7B; five open checkpoints (Base / CustomVoice / VoiceDesign) — [GitHub QwenLM/Qwen3-TTS](https://github.com/QwenLM/Qwen3-TTS); [ai-opensource summary](https://ai-opensource.com/models/qwen3-tts)
- Control mechanism: **natural-language instructions** for timbre, emotion and prosody (e.g. `instruct="用特别愤怒的语气说"`), plus text-semantic adaptation; VoiceDesign invents a voice from a written description — [Qwen3-TTS-12Hz-1.7B-CustomVoice](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice)
- Streaming: bidirectional, first audio packet after a single character; first-packet latency 97 ms (0.6B) and 101 ms (1.7B) per the technical report — [arXiv 2601.15621](https://arxiv.org/html/2601.15621)
- Quality: zero-shot Seed-TTS test-en WER 1.24, test-zh WER 0.77 — [Qwen3-TTS-12Hz-1.7B-Base card via model doc]
- 3-second voice cloning from the Base checkpoints; 10 languages plus dialect profiles — [GitHub QwenLM/Qwen3-TTS](https://github.com/QwenLM/Qwen3-TTS)
- Real-hardware latency: with CUDA Graphs, 1.7B reaches TTFA 174 ms on an RTX 4090, 241 ms on H100, 460 ms on RTX 4060 — [Faster Qwen3-TTS benchmark tables](https://hangry-labs.github.io/faster-qwen3-tts-studio/docs/UPSTREAM_BENCHMARKS.html)
- No documented non-verbal tags; the mechanism is instruction text — same sources

**Chatterbox (Resemble AI)**
- 500M Llama backbone, MIT licence for code and weights, including commercial use, self-hosting and modification — [GitHub resemble-ai/chatterbox](https://github.com/resemble-ai/chatterbox); [Resemble model page](https://www.resemble.ai/learn/models/chatterbox)
- Control mechanism: a single **`exaggeration` scalar** (0.5 neutral, 0.7+ dramatic) plus `cfg_weight` (default 0.5, ~0.3 speeds delivery and pairs with higher exaggeration); no tag parser, no SSML, ALL CAPS and punctuation carry emphasis — [localaimaster setup guide, Jun 2026](https://localaimaster.com/blog/chatterbox-tts-setup-guide)
- Chatterbox-Turbo (350M) adds **native paralinguistic tags** `[cough]`, `[laugh]`, `[chuckle]` and distils the speech-token-to-mel decoder from 10 steps to 1 for low-latency agents — [ResembleAI/chatterbox-turbo](https://huggingface.co/ResembleAI/chatterbox-turbo)
- Chatterbox Multilingual V3: 500M, 23+ languages, PerTh watermark on every generation, zero-shot cloning from 5-20 s — [ResembleAI/chatterbox](https://huggingface.co/ResembleAI/chatterbox)
- Claimed ~200 ms latency and a Podonos blind test where listeners preferred Chatterbox over ElevenLabs 63.75% of the time — [Resemble model page](https://www.resemble.ai/learn/models/chatterbox); [echora summary](https://echora.audio/models/chatterbox-tts)
- **Status change**: "As of August 2026, Chatterbox is retired research and is no longer maintained"; Resemble now sells deepfake detection and states it does not sell TTS — [GitHub resemble-ai/chatterbox](https://github.com/resemble-ai/chatterbox). The ~200 ms figure and the ElevenLabs comparison are therefore stale vendor claims; a licence-first review explicitly says to treat the sub-200 ms figure as outdated — [aivoicebase, Nov 2026](https://www.aivoicebase.com/blog/best-open-source-text-to-speech-models)

**Orpheus (Canopy Labs, Mar 2025)**
- 3B on a Llama-3.2-3B-Instruct backbone, ~200 ms streaming latency, ~100 ms with input streaming; vLLM serving; emotion via eight inline tags `<laugh> <chuckle> <sigh> <cough> <sniffle> <groan> <yawn> <gasp>`; eight English voices (tara, leah, jess, leo, dan, mia, zac, zoe) — [GitHub canopyai/Orpheus-TTS](https://github.com/canopyai/Orpheus-TTS)
- Licence is **contested**: the card is tagged Apache-2.0 but names `meta-llama/Llama-3.2-3B-Instruct` as base and is gated; Vapi's index lists the weights as Llama 3.2 Community License — [canopylabs/orpheus-3b-0.1-ft](https://huggingface.co/canopylabs/orpheus-3b-0.1-ft); [Vapi Humanness Index](https://humannessindex.vapi.ai/models/canopy-orpheus)
- Humanness Index rank #6 of the field, score 88, 1,109 blind votes, standings 25 Nov 2026 — [Vapi Humanness Index](https://humannessindex.vapi.ai/models/canopy-orpheus)
- Serving cost: in a seven-model test Orpheus used about **18x more compute per clip than kokoro-82m**, and ranked second on tricky text and tied for best on phone numbers — [Dograh Orpheus test, Nov 2026](https://www.dograh.com/hub/blogs/orpheus-tts-voice-agents)
- No shipped 1B/400M/150M variants; README's last dated update is May 2025 — [cekura licence review, Nov 2026](https://www.cekura.ai/blogs/open-source-tts) (**older release, still current**)

**IndexTTS2 (bilibili, Sept 2025)**
- Achieves **disentanglement of emotion from speaker identity**: timbre comes from one prompt, emotion from a different prompt, plus a soft instruction mechanism fine-tuned on Qwen3 for natural-language emotion descriptions, plus precise duration control — [arXiv 2506.21619](https://arxiv.org/abs/2506.21619); [index-tts GitHub](https://github.com/index-tts/index-tts)
- Emotion vector order is `[happy, angry, sad, afraid, disgusted, melancholic, surprised, calm]`; conditioning precedence is `use_emo_text > emo_vector > emo_audio > same emotion as the speaker reference` — [vLLM-Omni IndexTTS-2 recipe](https://github.com/vllm-project/vllm-omni/blob/main/recipes/IndexTeam/IndexTTS-2.md)
- **Not a streaming model** in the bundled deployment: `async_chunk` is disabled because the S2Mel flow-matching stage needs the full mel-code sequence before it produces audio, so `stream=true` is an HTTP compatibility path only — same recipe
- Licence: a custom "bilibili Model Use License Agreement", not OSI. Commercial use is free but conditional: >100M MAU or >RMB 1B annual revenue needs a separate licence; **high-risk deployments including medical are prohibited**; derivative works must carry a disclaimer; governed by PRC law with arbitration in Shanghai — [IndexTTS-2 LICENSE.txt](https://huggingface.co/IndexTeam/IndexTTS-2/blob/main/LICENSE.txt); [localaimaster licence analysis](https://localaimaster.com/blog/indextts-2-setup-guide)
- Note the confusion risk: a third-party fork `iszhanjiawei/indexTTS2` carries a plain Apache-2.0 LICENSE, which does not apply to the official weights — [iszhanjiawei/indexTTS2 LICENSE](https://github.com/iszhanjiawei/indexTTS2/blob/main/LICENSE)
- An "IndexTTS-2.5" at 0.8B is referenced by a 2026 licence roundup with the same bilibili licence constraint — [yaps.ai, Oct 2026](https://www.yaps.ai/blog/best-local-tts-models)
- Academic corroboration: a 2026 paper names CosyVoice 2 and IndexTTS 2 as "the open-source models with the most pronounced emotional expression" — [ACL 2026](https://aclanthology.org/2026.acl-long.372.pdf)

**CosyVoice 2 / Fun-CosyVoice 3.0 (Alibaba)**
- Fun-CosyVoice3-0.5B-2512 released December 2025: 0.5B, 9 languages, 18+ Chinese dialects, zero-shot cloning from 3 s, 9 emotion styles, bi-streaming with latency as low as 150 ms, 50% lower first-token latency than CosyVoice 2 — [GitHub QwenAudio/CosyVoice](https://github.com/QwenAudio/CosyVoice); [Tongyi Lab announcement, Dec 2025](https://tongyilab.substack.com/p/fun-cosyvoice-3-major-upgrade-and)
- Control: instruction support for languages, dialects, **emotions**, speed and volume; CosyVoice 2 additionally documents `[laughter]` and `[breath]` tags — [cosyvoice.org control table](https://cosyvoice.org/emotional-tts)
- Licence: Apache-2.0 for code and weights (ungated), but the README also says content is "for academic and demonstration purposes" - **conflicting signals, needs legal review** — [cosyvoice.org FAQ](https://cosyvoice.org/cosyvoice-3); [AI Potluck CosyVoice record](https://www.aipotluck.org/product/cosyvoice)
- CosyVoice 3.5 exists as an Alibaba Cloud API model only; no weights published as of Nov 2026 — [cosyvoice.org](https://cosyvoice.org/cosyvoice-3)

**Fish Audio (S2 / Drama 3)**
- S2 (Mar 2026): fine-grained inline natural-language tags such as `[laugh]`, `[whispers]`, `[super happy]`; free-form rather than a fixed vocabulary; multi-speaker, multi-turn generation natively; 10M+ hours, ~50 languages; released with fine-tuning code and an SGLang-based streaming engine — [Fish Audio S2 blog](https://fish.audio/blog/fish-audio-open-sources-s2/). S2 Pro weights are under the **Fish Audio Research License (non-commercial)** — [gengrades licence summary](https://gengrades.com/fish-audio)
- Drama 3 (13 Oct 2026): 35B total / ~3B active MoE (hybrid Gated DeltaNet + full attention) with a codebook-MTP audio decoder; up to 16 speakers tagged in one text; **free-form bracketed directions** plus paired word-level tags; audio inpainting for single-word edits — [fishaudio/drama-3](https://huggingface.co/fishaudio/drama-3); [Fish Drama 3 blog](https://fish.audio/blog/fish-audio-drama-3); [AI/TLDR](https://ai-tldr.dev/models/fishaudio-drama-3/)
- Drama 3 licence (Community License v1.0): free for research/non-commercial; free commercial **only below USD 500,000 annual revenue**; any hosted TTS/voice-cloning/inference service needs a separate licence at any revenue; products must display "Built with Fish Audio"; must not be used to train other speech/foundation models — [LICENSE](https://huggingface.co/fishaudio/drama-3/blob/main/LICENSE); [techpilot summary](https://techpilot.ai/tools/fish-audio-drama-3)
- Drama 3 hardware: no official minimum; all official benchmarks on H200; weights ~mid-30 GB in FP8, so third-party guides recommend 48 GB VRAM; one community report ran it on two RTX 3090s at ~39 GB — [oflight hardware guide](https://www.oflight.co.jp/en/columns/fish-audio-drama-3-requirements-license-guide-2026)
- Drama 3 is **ranked 8th overall** on Artificial Analysis at Elo 1277 and is the best open-weight model on that board — [AA leaderboard via 17nas, Nov 2026](https://17nas.com/tts-leaderboard.php); [gpuwerk, Nov 2026](https://gpuwerk.com/blog/open-source-tts-models)

**Higgs Audio (Boson AI)**
- v2: Llama-3.2-3B backbone + 2.2B "DualFFN" audio adapter, 10M+ hours; EmergentTTS-Eval win rates of 75.7% (Emotions) and 55.7% (Questions) over gpt-4o-mini-tts, judged by Gemini 2.5 Pro; ESD SIM (emo2vec) 86.13 vs ElevenLabs Multilingual v2 65.87 — [Higgs Audio v2 blog](https://www.boson.ai/blog/higgs-audio-v2); [higgs-audio-v2-generation-3B-base](https://huggingface.co/bosonai/higgs-audio-v2-generation-3B-base)
- v2.5 condenses to 1B using GRPO on a curated voice bank, "surpassing speed and accuracy of the prior 3B model" — [README_V2.md](https://github.com/boson-ai/higgs-audio/blob/main/README_V2.md)
- **Licence is unresolved and contradictory**: the HF card says `License: other`, the weights LICENSE is the "Boson Higgs Audio 2 Community License Agreement" built on Meta Llama 3 terms with a separate-licence trigger above 100,000 annual active users — [BOSON HIGGS AUDIO 2 COMMUNITY LICENSE](https://huggingface.co/bosonai/higgs-tts-2-3b-base/blob/main/LICENSE); meanwhile a Boson maintainer wrote in a licensing issue that the pretrained model "may only be distributed under a non-commercial license CC-BY-NC" because of training-data restrictions, and the tokenizer adds another constraint; several third-party pages still assert Apache-2.0 — [k2-fsa/OmniVoice issue #60](https://github.com/k2-fsa/OmniVoice/issues/60); [mlx-audio README claiming Apache 2.0](https://github.com/Blaizzy/mlx-audio/blob/main/mlx_audio/tts/models/higgs_audio/README.md)
- Higgs Audio v3 is the current model and no longer depends on that repository — [README_V2.md](https://github.com/boson-ai/higgs-audio/blob/main/README_V2.md)

**VibeVoice (Microsoft)**
- MIT weights, up to 90 minutes and 4 speakers, 7.5 Hz continuous tokenizers; VibeVoice-1.5B MOS 3.54 / WER 1.11%, VibeVoice-7B MOS 3.76 / WER 1.29% — [GitHub microsoft/VibeVoice](https://github.com/microsoft/VibeVoice); [Arun Baby analysis](https://www.arunbaby.com/speech-tech/0070-vibevoice-multi-speaker-long-form-tts)
- Microsoft **removed the VibeVoice-TTS code from the repository on 5 Sept 2025** after misuse, and the 7B "Large" weights are community mirrors only — [GitHub microsoft/VibeVoice](https://github.com/microsoft/VibeVoice)
- The model card states use is "limited to research purpose", that Microsoft does "not recommend using VibeVoice in commercial or real-world applications", and every output carries an audible AI disclaimer plus a watermark — [VibeVoice-1.5B card analysis](https://texttolab.com/blog/vibevoice-review)
- VibeVoice-Realtime-0.5B (Dec 2025): streaming text input, ~300 ms to first audible audio — [Arun Baby](https://www.arunbaby.com/speech-tech/0070-vibevoice-multi-speaker-long-form-tts)

**Dia / Dia2 (Nari Labs)**
- Dia 1.6B: two-speaker dialogue from `[S1]`/`[S2]` tags, emotion and tone conditioned on an audio prompt, nonverbal sounds including laughter, coughing, throat clearing; ~4.4 GB VRAM at bfloat16 — [GitHub nari-labs/dia](https://github.com/nari-labs/dia)
- Dia2 (Nov 2025): 1B and 2B, streaming (starts from the first few words), per-speaker audio prefix, up to ~2 minutes, English only, Apache-2.0 code and weights with the Kyutai Mimi codec under CC-BY-4.0 — [GitHub nari-labs/dia2](https://github.com/nari-labs/dia2); [AI Potluck Dia record](https://www.aipotluck.org/product/dia)
- The README frames the model as "intended for research and educational use" while the licence is Apache-2.0 - a statement of intent rather than a licence restriction — same source

**Kokoro-82M**
- Apache-2.0, 54 voices across 8 languages, ~1.5 GB peak VRAM at BF16, trained for about $1,000 of A100 time on permissively licensed audio — [hexgrad/Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M); [LocalLLMChecker](https://localllmchecker.com/media/kokoro-82m)
- **No emotion control at all**: expressive range 0.024 (1.0x floor) and SER hit rate at chance, i.e. six identical renditions across six requested emotions — [Thaki Cloud](https://thakicloud.com/tech-blog/en/llmops/tts-comparison-showcase)
- CPU-real-time: RTF 0.640 on 32 cores at naturalness 73.87, within ~3 points of GPU models — same source

**Zonos (Zyphra)**
- Zonos-v0.1: Apache-2.0, 44 kHz output, five languages, cloning from 10-30 s, ~2x real time on an RTX 4090, 6 GB+ VRAM; control via a **direct 8-dimensional real-valued emotion vector** — [builderai open-weight survey](https://builderai.tools/blog/open-weight-text-to-speech-models-2026)
- Despite the largest measured expressive range (0.452), the requested emotion was recovered at chance (0.167) — [Thaki Cloud](https://thakicloud.com/tech-blog/en/llmops/tts-comparison-showcase)
- Zonos-v0.1 is the fixed Elo anchor (1000) for the Artificial Analysis TTS leaderboard — [17nas methodology](https://17nas.com/tts-leaderboard.php)

**Kani-TTS-2**
- 400M parameters on LiquidAI LFM2 with NVIDIA NanoCodec, Apache-2.0, 3 GB VRAM minimum, RTF ~0.2 on an RTX 5080, zero-shot cloning from 3-30 s, up to 40 s continuous audio, WavLM 128-dim speaker embeddings — [Clore.ai guide, Feb 2026](https://docs.clore.ai/guides/audio-and-voice/kani-tts)
- **No documented emotion control mechanism** - it is a cloning/efficiency model, not an expressive one (gap).

**Others worth noting**
- F5-TTS: code MIT but **official pretrained weights are CC-BY-NC (non-commercial)** — [CodeSOTA TTS licence table](https://www.codesota.com/guides/tts-models)
- Spark-TTS 0.5B: appears as a baseline in CosyVoice 3's emotional-cloning table (happy 0.80 / sad 0.56 / angry 0.50, text-related) — [CosyVoice 3 paper](https://arxiv.org/html/2505.17589). Licence and control mechanism **unverified**.
- Ming-3.0-tts-0.5B (Ant Group, Oct 2026): MIT, Artificial Analysis Elo 1187, "the best model you can ship under MIT or Apache 2.0" — [gpuwerk, Nov 2026](https://gpuwerk.com/blog/open-source-tts-models). Emotion mechanism **unverified**.
- Maya1 (Apache-2.0, Elo 1050), Supertonic-3 (inline style tags, range 0.255 / hit 0.222) — [Cartesia licence table](https://www.cartesia.ai/learn/open-source-tts); [Thaki Cloud](https://thakicloud.com/tech-blog/en/llmops/tts-comparison-showcase)
- EmoFI-TTS (Oct 2026): face-image-conditioned emotion with three intensity levels, MIT licence, but **research use only, trained on MEAD studio recordings only** — [luel/emofi-tts](https://huggingface.co/luel/emofi-tts)

### Inferences
- For a patient simulator the mechanism that matters is the one that reliably produces a *named* emotional state on demand. Numeric vectors and exaggeration scalars look controllable but empirically do not land the target emotion; natural-language instruction (Qwen3-TTS) is the only mechanism with published evidence of beating chance.
- Combining mechanisms is likely the practical answer: CosyVoice 3 or IndexTTS2 for reference-audio emotion cloning (pick a clip that already sounds tearful) plus Qwen3-TTS-style instruction for per-turn adjustment.
- Non-verbal sounds (sigh, cough, laugh, throat-clear) are what make a simulated patient feel ill rather than neutral. Only Orpheus, Chatterbox-Turbo, Dia/Dia2 and Fish S2/Drama 3 expose them as first-class tokens; Qwen3-TTS, CosyVoice and Kokoro do not.
- The `[laugh]`/`<sigh>` mechanism has an architectural consequence for a text-LLM-driven patient: the LLM must emit the tag in its reply, so the persona prompt has to instruct *when* to use tags, and the serving layer must not strip markup — [Dograh makes this point explicitly](https://www.dograh.com/hub/blogs/orpheus-tts-voice-agents).
- Licences that look permissive at the repo level frequently are not at the weights level (Orpheus, Higgs, F5-TTS). Any EU commercial deployment should read the weights LICENSE file, not the GitHub badge.

### Gaps
- No independent, instrumented emotion test (in the style of Thaki Cloud's) covers IndexTTS2, CosyVoice 3, Orpheus, Fish Drama 3, Higgs, MiniCPM-o's TTS head or Kani-TTS-2. The single strongest evidence for "emotion control works" rests on one five-model study.
- No source quantifies how often Orpheus's rarer tags (`<groan>`, `<yawn>`) land; one hands-on report calls them "a little more hit-or-miss" — [localaimaster](https://localaimaster.com/blog/orpheus-tts-setup-guide) (**single machine impression, not a benchmark**).
- Spark-TTS, Ming-3.0-tts, Supertonic-3 and Maya1 emotion mechanisms could not be verified from primary sources.
- Higgs Audio licence conflict could not be resolved; the maintainer's CC-BY-NC statement and the card's `other` tag directly contradict third-party Apache-2.0 claims.
- No English-language evidence on how well any of these models renders *clinical* emotional registers specifically (fear of a diagnosis, downplaying pain, irritability from chronic illness).

---

## Hosted inference of these models: providers and prices

### Takeaway
Hosted TTS is priced per character/byte, and open-weight models are typically 3-10x cheaper than frontier closed models: Qwen3-TTS at $20 per 1M characters on DeepInfra with zero retention, Fish S2.1 Pro at $15 per 1M UTF-8 bytes, Kokoro at $0.65. Fish Drama 3 at $50 is the exception and is priced like a premium closed model. Dedicated GPU hosting (Together, Baseten, fal, Replicate, Modal) runs $5-10/hour per H100/B200, which is the number to compare against self-hosting.

### Cited Findings
- **DeepInfra** hosts Qwen3-TTS at **$20.00 per 1M characters**, with 9 preset voices, ~3 s voice cloning via `voice_id`, natural-language `instruct` for tone/emotion, streaming PCM at ~97 ms first byte, and **"zero retention"** — [deepinfra.com/Qwen/Qwen3-TTS](https://deepinfra.com/Qwen/Qwen3-TTS)
- **Fish Audio API**: `s2.1-pro` and `s2-pro` $15.00 per 1M UTF-8 bytes; `s2.1-pro-free` $0.00; `drama-3` $50.00 per 1M UTF-8 bytes with a launch promotion at $10.00 through 1 December 2026; ASR $0.36 per audio hour. 1M UTF-8 bytes ≈ 180,000 English words ≈ 12 hours of speech — [Fish Audio pricing docs](https://docs.fish.audio/developer-guide/models-pricing/pricing-and-rate-limits)
- **Artificial Analysis list prices** for comparison (per 1M characters): Qwen-Audio-3.1-TTS-Plus $27.59; Eleven v4 Turbo $40.00; Eleven v4 $80.00; StepFun StepAudio 3 TTS $14.00; Cartesia Sonic 3.6 $49.00; OpenAI TTS-1 $15.00; **Kokoro 82M v1.0 $0.65** — [AA provider-voice leaderboard](https://artificialanalysis.ai/text-to-speech/leaderboard/provider-voice)
- **fal**: Google-style per-1,000-characters billing; ElevenLabs v3 at $0.10 per 1,000 characters (= ~$100 per 1M characters), i.e. fal resells closed models rather than hosting the open ones — [fal.ai pricing](https://fal.ai/pricing)
- **Baseten**: Canopy Labs selected Baseten as preferred inference provider for Orpheus with fp8 (throughput) and fp16 (fidelity) implementations; dedicated H100 ≈ $0.10833/min (~$6.50/hr), B200 ≈ $0.16633/min (~$9.98/hr); SOC 2 Type II and HIPAA compliant; self-hosted workload plane available on Enterprise so "inference payloads never leave your environment" — [Baseten/Orpheus announcement via GitHub](https://github.com/canopyai/Orpheus-TTS); [runpod platform comparison](https://www.runpod.io/articles/guides/best-ai-inference-platforms); [Inference Tribune, Nov 2026](https://inferencetribune.com/story/alternatives-to-hugging-face-inference-endpoints-in-2026-baseten-together-ai-rep)
- **Together AI dedicated**: H100 $5.49/hr, H200 $5.99/hr, B200 $9.29/hr, billed per minute while a replica runs regardless of load; same API for serverless and dedicated — [Inference Tribune, Nov 2026](https://inferencetribune.com/story/alternatives-to-hugging-face-inference-endpoints-in-2026-baseten-together-ai-rep)
- **Replicate / fal / Beam per-second**: H100 roughly $4.50-6.50/hr across Baseten, Together, Replicate and fal; Beam's H100 on-demand PCIe from $1.83/hr billed per second; Replicate's public Kokoro model bills only the seconds spent on your requests — [Inference Tribune](https://inferencetribune.com/story/alternatives-to-hugging-face-inference-endpoints-in-2026-baseten-together-ai-rep); [omnifeed GPU cloud comparison, Nov 2026](https://omnifeed.com/ai/best-gpu-cloud-platforms-for-ai-inference/)
- **Cerebrium** publishes a full-pipeline per-minute figure: an A10 at $1.44/hr for 160-180 concurrent STT connections plus TTS on an A10 at $1.20/hr for 180 concurrent conversations resolves to **$0.02932 per minute per call** — [Cerebrium Pipecat GPU guide, Aug 2026](https://cerebrium.ai/resources/pipecat-voice-agent-gpu-deployment)
- **Groq**: no open TTS hosting found. Groq's published speech offering is Whisper STT, and its positioning is "fast GPT-OSS and Whisper" — [agentscamp provider comparison, Sep 2026](https://agentscamp.com/guides/comparisons/best-llm-inference-providers-2026). Treat "Groq hosts an open emotional TTS" as **false/unverified**.
- **Hugging Face Inference Providers**: `kyutai/moshiko-pytorch-bf16` shows "This model isn't deployed by any Inference Provider" on its card, so full-duplex open models are largely *not* available as serverless APIs — [kyutai/moshiko-pytorch-bf16](https://huggingface.co/kyutai/moshiko-pytorch-bf16)
- **Model availability skew**: as of 30 September 2026 only 16 of 92 models on Artificial Analysis had open weights, "because a model must be hosted and served by the arena operator" — [HF Open TTS Leaderboard blog](https://huggingface.co/blog/open-tts-leaderboard)

### Inferences
- For an EU medical-education product, hosting through a processor with an EU region and zero retention (DeepInfra's zero-retention claim, Baseten's self-hosted workload plane, or Fish's EU-agnostic API) does not remove the need for a DPA and a transfer assessment; self-hosting remains the only route that is unambiguously clean under GDPR for patient-simulated clinical content.
- At $20 per 1M characters, a 10-minute consultation producing ~7,500 characters of patient speech costs about **$0.15** in TTS. Even 100,000 sessions a month is ~$15,000 in TTS alone - meaningful but not prohibitive; a single H100 at ~$5.50/hr for 730 hours is ~$4,000/month, so self-hosting wins above roughly 25,000-30,000 sessions/month at that volume.
- The absence of hosted full-duplex models means PersonaPlex and Moshi cannot be trialled via API; evaluating them requires standing up a GPU.

### Gaps
- No published per-minute or per-character price for hosting PersonaPlex, Moshi, Qwen3-Omni or MiniCPM-o on any of Together, fal, Replicate, DeepInfra, Baseten or Modal. All the pricing found is either for TTS models or for raw GPU time.
- Groq's TTS roadmap could not be established.
- No EU-region-specific pricing or data-residency guarantee was found for any TTS host (DeepInfra's "zero retention" is a storage claim, not a residency claim).
- Prices move; every figure above is a November 2026 snapshot and the Fish Drama 3 promo expires 1 December 2026.

---

## Practical self-hosting: GPU sizing, real-time frameworks, and the quality gap

### Takeaway
Self-hosting is viable on a single 24 GB GPU per 2-8 concurrent students depending on model class: a 1.7B emotional TTS or a 0.5B Chatterbox-class model is cheap, a 7B full-duplex model is not. Serving frameworks have consolidated on vLLM-Omni and SGLang-Omni for omni/full-duplex models and plain vLLM for TTS. Orchestration (LiveKit, Pipecat) sizes per *session*, not per token. The quality gap to the closed leaders is real but narrow at the top: the best open-weight model is about 59% likely to lose a blind head-to-head against ElevenLabs Eleven v4, and effectively ties on cloned voices.

### Cited Findings

**GPU footprint per model**
- Moshi: ~24 GB VRAM in PyTorch, runs on an L4 (24 GB); no PyTorch quantization support — [Dograh](https://www.dograh.com/hub/blogs/open-source-speech-to-speech-models)
- PersonaPlex: 80 GB A100 tested, A100/H100 named; vLLM-Omni ships **2 duplex sessions per replica** — [Dograh](https://www.dograh.com/hub/blogs/open-source-speech-to-speech-models); [vLLM docs](https://docs.vllm.ai/projects/vllm-omni/en/latest/design/fullduplex-personaplex/)
- Qwen3-Omni: ~79-80 GB VRAM BF16; an A100 is the benchmark GPU in vLLM's own tables — [Cyberax](https://cyberax.com/ai-playbook/models/qwen3-omni); [vLLM perf doc](https://docs.vllm.ai/projects/vllm-omni/en/latest/design/qwen3_omni_tts_performance_optimization/)
- Qwen3-TTS: each 1.7B checkpoint ~4.5 GB, each 0.6B ~2.5 GB plus a 0.7 GB tokenizer; FlashAttention 2 recommended — [ai-opensource](https://ai-opensource.com/models/qwen3-tts)
- MiniCPM-o 4.5: >28 GB for the PyTorch demo (~21.5 GB per worker), 11 GB at int4, 12 GB via llama.cpp-omni; vLLM-Omni offers 1-, 2-, 3- and 8x4090 deploy profiles with **max four sequences per stage** — [MiniCPM-o-Demo](https://github.com/OpenBMB/MiniCPM-o-Demo); [vLLM-Omni online serving doc](https://docs.vllm.ai/projects/vllm-omni/en/v0.26.0/user_guide/examples/online_serving/minicpmo/)
- Unmute: 16 GB VRAM total (STT 2.5 + TTS 5.3 + LLM 6.1 + ~2 overhead) — [Unmute requirements](https://kyutai-labs-unmute.mintlify.app/requirements)
- Chatterbox ~6 GB class; Orpheus ~8 GB at Q4/Q8 GGUF; Higgs Audio v2 ~12 GB (estimate); Dia 1.6B ~4.4 GB; Kokoro ~1.5 GB; Kani-TTS-2 3 GB; Drama 3 48 GB recommended — [localaimaster comparison table](https://localaimaster.com/blog/orpheus-tts-setup-guide); [OpenSpeech Higgs page](https://www.openspeech.dev/models/higgs-audio-v2); [webdiga](https://webdiga.com/local-text-to-speech-models); [oflight](https://www.oflight.co.jp/en/columns/fish-audio-drama-3-requirements-license-guide-2026)

**Concurrency per GPU (end-to-end voice agent, not TTS alone)**
- Estimated maximum concurrent voice sessions per GPU: RTX 5090 with Llama 3.1 8B INT4 + Kokoro ≈ **6**; H100 PCIe with Llama 3.2 11B FP16 + XTTS v2 ≈ **8**; H100 PCIe with Llama 3.1 8B INT4 + Kokoro ≈ **14**; 2x H100 with Llama 3.3 70B FP16 + NeuTTS Air ≈ **10** — [Spheron voice-AI infrastructure guide, Mar 2026](https://www.spheron.network/blog/voice-ai-gpu-infrastructure). These assume 500-2,000 tokens of accumulated history and advise running production at 50-70% of theoretical max.
- LiveKit self-hosted sizing: **4 cores and 8 GB per agent server, 10-25 concurrent jobs** depending on components; a published load test of 30 agents running Silero VAD peaked at ~3.8 cores and 2.8 GB on such a machine — [LiveKit deployment guidance via evalgent](https://www.evalgent.com/blog/livekit-vs-pipecat-scaling)
- LiveKit's default `load_threshold` is 0.7 of average CPU over a 5-second window, above which the server **stops accepting jobs**; with 0.127 cores/session that ceiling is ~22 sessions before hardware is saturated — [zian.ai capacity analysis, Sep 2026](https://zian.ai/how-many-voice-agent-workers-peak-calls)
- Pipecat Cloud runs **one active session per instance**; the default `agent-1x` profile is 0.5 vCPU / 1 GB; new idle instances take ~30 s; per-deployment pool cap 50 in Daily-hosted regions — [evalgent](https://www.evalgent.com/blog/livekit-vs-pipecat-scaling)
- Pipecat latency budget when self-hosting each stage: STT ~140 ms saved, LLM 400 ms or more, TTS ~70 ms, plus ~150 ms of network; co-locating them saves another ~150 ms; a single A10 sustains ~160-180 concurrent STT connections at $1.44/hr — [Cerebrium](https://cerebrium.ai/resources/pipecat-voice-agent-gpu-deployment)

**Serving frameworks**
- **vLLM-Omni** covers Qwen3-Omni (three stages), Qwen3-TTS (two stages), MiniCPM-o 4.5 (1/2/3/8-GPU profiles plus an experimental native-duplex overlay), PersonaPlex (unified full-duplex framework), and IndexTTS-2 (non-streaming) — [vLLM-Omni design docs](https://docs.vllm.ai/projects/vllm-omni/en/latest/design/qwen3_omni_tts_performance_optimization/); [MiniCPM-o recipe](https://github.com/vllm-project/vllm-omni/blob/main/recipes/OpenBMB/MiniCPM-o-4_5.md)
- **SGLang-Omni** serves PersonaPlex (offline pipeline plus `/v1/realtime` sessions) and Fish Drama 3 from day one — [SGLang-Omni cookbook](https://sgl-project.github.io/sglang-omni/cookbook/personaplex.html); [eesel Drama 3](https://www.eesel.ai/blog/fish-audio-drama-3)
- **vLLM** is the standard path for LLM-style TTS (Orpheus, Qwen3-TTS, CosyVoice) — [cekura](https://www.cekura.ai/blogs/open-source-tts)
- **Kyutai** ships PyTorch, Rust (Apache-2.0), MLX and Candle inference for Moshi, and a separate `moshi-finetune` repo — [GitHub kyutai-labs/moshi](https://github.com/kyutai-labs/moshi)
- **LiveKit** has a first-party TTS plugin surface plus a documented path for self-hosted TTS servers; a community Apache-2.0 project (`livekit-streaming-tts`) provides one WebSocket protocol with swappable backends (OmniVoice, Pocket TTS, Kokoro, KittenTTS, XTTS v2, Piper, Bark) and states its reason for existing: "most LiveKit TTS plugins are tightly coupled to one provider" — [LiveKit TTS integrations](https://docs.livekit.io/agents/integrations/tts); [livekit-streaming-tts](https://github.com/Thanush101/livekit-streaming-tts)
- LiveKit sessions are **stateful and bound to one worker process for their full duration**; scaling is by adding worker processes, with autoscaling on CPU — [LiveKit architecture blog](https://livekit.com/blog/voice-agent-architecture-stt-llm-tts-pipelines-explained)
- Hugging Face publishes a `speech-to-speech` package (Apache-2.0) that runs a full local pipeline - "Silero VAD → Parakeet TDT → Qwen3.5-4B → Qwen3-TTS", every stage swappable, speaking the OpenAI Realtime protocol over WebSocket and WebRTC so apps built for the OpenAI Realtime API can point at a local machine; "runs in production as the conversation backend for thousands of Reachy Mini robots" — [GitHub huggingface/speech-to-speech](https://github.com/huggingface/speech-to-speech). **This is directly relevant**: it is a drop-in local replacement for the current OpenAI Realtime integration.

**Quality gap to the closed leaders**
- Artificial Analysis, 21 November 2026: #1 Eleven v4 at Elo 1340; best open-weight is **Fish Audio Drama 3 at 1277, ranked 8th**; Ming-3.0-tts 1179; Kokoro 1060; Maya1 1050; Chatterbox 1023. Only 20 of 106 models are open-weight — [17nas aggregation](https://17nas.com/tts-leaderboard.php); [AA arena](https://artificialanalysis.ai/text-to-speech/arena?tab=leaderboard)
- Applying the standard Elo formula, Drama 3 (1275) vs Eleven v4 (1339) gives listeners preferring Eleven v4 in about **59% of pairs** — [gpuwerk, Nov 2026](https://gpuwerk.com/blog/open-source-tts-models)
- On the **controlled-voice board**, where every model clones the same eight voices, Drama 3 scores 1073 and Ming-3.0-tts 1067 - a statistical tie inside Drama 3's 1058-1088 interval; HeyGen Voice leads at 1189 — same source. In other words, the open/closed gap largely disappears once provider studio voices are removed.
- TTS Arena V2 (Hugging Face): best entry with downloadable weights is Chatterbox at 1468 (29th of 41), Kokoro v1.0 at 1465; the board's #1 is Speech-02-HD at 1585 — [17nas](https://17nas.com/tts-leaderboard.php); [gpuwerk](https://gpuwerk.com/blog/open-source-tts-models)
- **Arena disagreement to flag**: a third board (BenchmarkList's Design Arena TTS snapshot, 21 Nov 2026) puts Chatterbox 35th of 36 at 934 and Kokoro 27th at 1011, with Google Gemini 3.8 Flash TTS leading at 1480 — [BenchmarkList](https://benchmarklist.com/arenas/design_arena_tts/). Different voter pool and protocol; the absolute ranks do not transfer. Do not synthesise a single "rank" across arenas.
- The HF **Open TTS Leaderboard** (30 Sep 2026) measures objective WER, SIM and speed instead of preference, on an H200: Kokoro-82M, Supertonic 3 and Fish S2 Pro lead on English WER across Seed-TTS Eval and CV3 Eval; Higgs TTS 3 and VoxCPM2 are best when given a reference voice; result files require a login so the numbers could not be quoted — [HF blog](https://huggingface.co/blog/open-tts-leaderboard)
- Vendor-run evidence in the other direction: Higgs Audio v2 wins 75.7% of "Emotions" comparisons against gpt-4o-mini-tts (Gemini 2.5 Pro as judge) — [Boson AI](https://www.boson.ai/blog/higgs-audio-v2); Chatterbox was preferred over ElevenLabs 63.75% in a Podonos blind test — [echora](https://echora.audio/models/chatterbox-tts). Both are vendor-commissioned and should be weighted accordingly.

### Inferences
- A realistic self-hosted target for this project: one L40S/L4-class node (24-48 GB) running a 1.7B instruction-controlled TTS plus a small LLM, serving roughly 6-14 concurrent students per the Spheron figures, or 2 sessions per replica if a 7B full-duplex model is used instead. The full-duplex route costs 3-7x more per student.
- The "quality gap" argument against self-hosting is weaker than it looks: on cloned voices the best open model ties the best closed model, and the 59% head-to-head loss against Eleven v4 is against a model priced at $80 per 1M characters. For simulated patients, intelligibility and emotional plausibility matter more than studio-voice polish.
- The most defensible architecture for this product is a cascade, not full duplex: turn detection (Silero VAD or a semantic turn detector) + a text LLM carrying the patient persona and the emotion state + an instruction-controlled emotional TTS. It preserves the ability to steer emotion per turn, keeps the LLM swappable, and matches the pattern Hugging Face's `speech-to-speech` package already implements behind the OpenAI Realtime protocol.
- The cost of that cascade is exactly what Kyutai warns about: the LLM never hears the student's tone, only their words. For a training simulator that is a real loss - a student's hesitant delivery should make the patient more anxious. A hybrid (cascade for output, plus a lightweight SER pass feeding emotion labels back into the prompt) recovers most of it at low cost.
- Licensing for an EU commercial product narrows the shortlist to: Qwen3-TTS (Apache-2.0), CosyVoice 3 (Apache-2.0 with a README caveat), Chatterbox (MIT, but unmaintained), Dia2 (Apache-2.0), Kokoro (Apache-2.0, no emotion), Kani-TTS-2 (Apache-2.0, no emotion), Moshi (CC-BY-4.0), MiniCPM-o 4.5 (Apache-2.0), Qwen3-Omni (Apache-2.0), PersonaPlex (NVIDIA Open Model License). Excluded on licence grounds: IndexTTS2 (medical use prohibited outright), Fish Drama 3 (revenue cap + hosted-service ban), VibeVoice (research only by vendor statement), F5-TTS (CC-BY-NC weights), Higgs (unresolved, possibly CC-BY-NC).
- **IndexTTS2's licence explicitly prohibits high-risk deployments including medical.** That is a hard blocker for this project regardless of its technical fit, and it is worth stating plainly in the report.

### Gaps
- No published concurrency benchmark for any single open TTS model serving multiple simultaneous real-time sessions on one GPU; the Spheron and Cerebrium numbers are pipeline-level estimates from vendors, not reproducible measurements.
- No measurement of emotional fidelity under *streaming* conditions; the Thaki Cloud study synthesised offline, and streaming/partial-context generation may degrade prosody.
- No source evaluates MiniCPM-o 4.5, PersonaPlex or Moshi on English clinical dialogue, or on the specific emotional registers a patient simulator needs.
- Whether vLLM-Omni's `max_sessions` of two per PersonaPlex replica can be raised, and at what latency cost, is undocumented.
- No source compares wall-clock GPU cost of a full-duplex model versus a cascade for the same conversation length; the comparison above is inferred from VRAM and session limits, not measured.
