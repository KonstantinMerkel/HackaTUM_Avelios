# Voice-Based AI Simulated Patients in Medical Education: Products, Evidence, Steering Techniques, Assessment and Pitfalls

Scope note for the report writer: findings below are 2024-2026 unless explicitly flagged as older. Everything is sourced inline. Where a vendor or paper does not disclose its speech stack, that is stated rather than guessed. Items marked **[unverified]** were seen only in secondary/aggregator sources and should not be presented as fact without a primary citation.

---

## 1. Which commercial products and academic projects offer voice-based AI simulated patients (2024-2026), and which speech providers do they use?

### Takeaway
The field has split into two architectures: (a) **speech-to-speech realtime APIs** (OpenAI Realtime, Hume EVI, ByteDance Doubao, and platform-bundled realtime voice) used where barge-in and emotional prosody matter, and (b) **cascaded ASR + LLM + TTS** (Whisper + GPT-4o + ElevenLabs being the most common academic combination). ElevenLabs is the dominant *voice* vendor in medical-education projects; OpenAI Realtime and Hume EVI dominate where the *patient itself* must react to the learner's tone.

### Cited Findings

**Speech-to-speech / realtime-native products**

- **RT-VP (Central South University, China)** - real-time voice virtual patient built on the **Doubao real-time voice generative AI platform** (ByteDance's model family); the first controlled comparison of realtime voice VPs against human standardized patients (n=134 residents, Medical Teacher 2026) — [Hu et al., Med Teach 2026](https://tandf.figshare.com/articles/dataset/Evaluating_real-time_voice_AI_based_virtual_patients_for_authentic_communication_training/31812912)
- **Clinical Mind AI (Stanford, IDEAL Research Lab)** - telehealth-style interface with an EHR, students interview simulated patients "by text or real-time voice" using **OpenAI's API**; 15 universities live, 22-23 on a waitlist, ~1,250 active medical students; the same engine is reused for nursing, dentistry, OT, PT, speech therapy and psychology — [OpenAI Academy, Jan 2026](https://academy.openai.com/public/blogs/clinical-reasoning-practiced-like-a-skill-2025-12-11)
- **CARE voice mode (Stanford CS, psychotherapy training)** - text platform augmented with **OpenAI Realtime API** for low-latency speech-to-speech; `whisper-1` for input transcription, ServerVAD with threshold 0.4 and 2000 ms silence (deliberately long so trainee thinking pauses do not end the turn); voice selected per patient persona and passed in session config — [Zhang, Stanford CS191W](https://cs191w.stanford.edu/projects/Zhang,%20Alan_CS191W.pdf)
- **EmpatientPX (Crescentic)** - commercial clinician-training platform on **Hume EVI**, a speech-to-speech model that "also measures the emotional expression in the speaker's voice" and attaches the speaker's top emotional expressions to each user message — [Crescentic engineering blog, Jun 2026](https://crescentic.com/blog/prompt-architecture-voice-ai-patient-hume-evi)
- **MedSimAI** - AI-standardized-patient library for pre-clerkship OSCE prep; chat on GPT-4o, voice on the **OpenAI Realtime API** with built-in transcription; feedback scored against the Master Interview Rating Scale (28 competencies, 5-point). Pilot: 104 first-year students, mean conversation 19.9 min, 38.7 turns, ~609 student words vs ~998 AI-SP words **[unverified - aggregator citing Hicke et al. 2025]** — [Emergent Mind topic page](https://www.emergentmind.com/topics/patient-simulator)

**Cascaded ASR + LLM + TTS products**

- **PAL (Palliative Assisted Learning-bot, arXiv 2025)** - FastAPI + Vue.js, two-way streaming; **Whisper** for ASR, **ElevenLabs** for TTS, **GPT-4o** for the patient; push-to-talk in voice mode; feedback grounded in the NURSE empathy framework — [arXiv 2507.02122](https://arxiv.org/html/2507.02122v1)
- **SCARLET (Journal of Dental Education 2025)** - dental communication agent combining speech recognition, an LLM and **ElevenLabs** TTS; the whole "system" is a single rich persona prompt (age, occupation, transport barrier, chief complaint, "express genuine worry") — [PMC12728782](https://pmc.ncbi.nlm.nih.gov/articles/PMC12728782/)
- **Sketchy (medical learning platform)** - replaced off-the-shelf voices with **ElevenLabs** because early models had "flat tone, robotic pacing, emotional disconnect"; built **phoneme dictionaries** so "98 °F" is not read as "ninety-eight degrees F"; designed distinct patient personalities (hesitant, warm, assertive, confused) — [ElevenLabs case study, Aug 2025](https://elevenlabs.io/blog/sketchy)
- **Radboud University Medical Center (NL)** - AI patients for bachelor/postgraduate communication training built on **ElevenLabs**, used in seminars and preparatory assignments, with a study of how students experience AI-generated feedback — [Radboud project page](https://www.ru.nl/en/projects/the-use-of-ai-patients-in-communication-training-on-the-medicine-programme)
- **Dx (hackathon project)** - **Gemini** generates structured patient cases from Columbia symptom/disease data; **ElevenLabs** powers the voice conversation — [Miller Ding, Sep 2026](https://www.millerding.com/projects/dx)
- **"AI Patient Voice Simulator" (community demo)** - ElevenLabs Conversational Agent role-playing a diabetic patient for consulting practice — [AI Tinkerers Seattle](https://seattle.aitinkerers.org/talks/rsvp_i7eeiSZT1Wo)

**Products whose speech stack is not publicly disclosed**

- **SimConverse** (UK) - "fully automated high-fidelity audio conversations in real time using voice recognition", TTS reply, static patient image; used in a two-medical-school RCT (n=396) — [JMIR Form Res 2025;9:e71667](https://formative.jmir.org/2025/1/e71667)
- **SimPatient** (UK) - browser-based patient-simulator chatbot used in a one-academic-year RCT (n=50) — [JMIR 2026;e91886](https://www.jmir.org/2026/1/e91886)
- **SOPHIE** (Standardized Online Patient for Healthcare Interaction Education) - real-time dialogue plus automated feedback delivered over videoconferencing; the abstract does not state whether the patient speaks or is text-with-voice — [JMIR Med Educ 2026;e93034](https://mededu.jmir.org/2026/1/e93034)
- **"SP-LLM" cultural dexterity platform** (surgical residents, n=16) - text and voice arms; no vendor named — [J Am Coll Surg 2025](https://doi.org/10.1097/xcs.0000000000001505)

**Notable text-only comparators** (useful for isolating what voice adds)

- **AIPatient** - RAG + six task-specific LLM agents + a knowledge graph built from MIMIC-III; all interactions ran through a **unified text interface to blind participants** — [Communications Medicine 2025](https://www.nature.com/articles/s43856-025-01283-x)
- **EasyMED** - multi-agent VSP (Patient Agent + Auxiliary intent agent + Evaluation agent), explicitly text-only, with the authors listing the absence of non-verbal/multimodal cues as a limitation — [arXiv 2511.14783](https://arxiv.org/html/2511.14783v2)
- **VSP-OSCE platform** - GPT-4.1 for offline scenario/checklist generation, GPT-4o for live role-play at temperature 0.5 and a **35-token cap**; real-time **text** interface; code public at github.com/JINAILAB/OSCE-SimBench — [arXiv 2610.29312](https://arxiv.org/abs/2610.29312)

### Inferences
- Regional platform divergence is real: US/EU projects cluster on OpenAI Realtime, Hume and ElevenLabs; the Chinese RCT used Doubao. Any claim that "the field uses OpenAI Realtime" is US/EU-centric.
- ElevenLabs' role is mostly *voice quality* on top of a text LLM; Hume's and OpenAI Realtime's pitch is *prosody in, prosody out*. That distinction matters for emotion steering: only the realtime speech-to-speech route gives the patient access to the learner's tone without a separate SER step.
- Text-only systems (AIPatient, EasyMED) still score well on "emotional realism" Likert items, which suggests those items measure *plausible emotional content*, not vocal expressiveness. Report writers should not treat text-mode emotional-realism scores as evidence about voice.

### Gaps
- No source found naming Azure Speech, Google Cloud TTS/Gemini Live, or Amazon Polly as the stack behind any named medical-education virtual patient. Absence of evidence, not evidence of absence.
- SimConverse, SimPatient and SOPHIE do not disclose providers in the accessible text; product pages would need direct checking.
- No public per-session cost figures from commercial VP vendors (only academic estimates, see Q5).

---

## 2. What do studies say about realism, emotional expressiveness, empathy-training value, latency tolerance and learner acceptance of voice AI patients?

### Takeaway
Realtime voice VPs now reach **statistical near-parity with human SPs on communication performance** but consistently lose on **emotional and contextual realism** and on satisfaction. Learners prefer voice over text for realism yet call the voices emotionless; the largest and most consistent complaint across studies is not accuracy but *affective flatness* and *conversational timing*.

### Cited Findings

**Head-to-head against human SPs**

- RT-VP vs SP vs peer role-play, 134 residents, SPIKES framework: post-training scores SP 26.6 ± 3.0, RT-VP 24.9 ± 2.9, PR 20.4 ± 4.3 (p<.001); SP vs RT-VP **not** significant (p=.06); realism ordered SP > RT-VP > PR, with RT-VP matching SP on **linguistic** realism but not on **contextual, emotional or engagement** realism — [Hu et al., Med Teach 2026](https://www.researchgate.net/publication/402817282_Evaluating_real-time_voice_AI-based_virtual_patients_for_authentic_communication_training)
- A follow-on three-arm trial (adaptive vs non-adaptive realtime voice VP vs SP, n=195 residents, breaking bad news, primary outcome a 4-week delayed mini-OSCE with a human SP) completed 2026-03-20; **results not yet located** — [NCT07615621](https://clinicaltrials.gov/study/NCT07615621)
- AI-driven consultation skills training vs actor-based, randomized crossover, n=396/378 analysed, two UK schools: both improved self-rated skills (AI +1.14, 95% CI 0.97-1.32; actors +1.50, 95% CI 1.35-1.66); AI inferior by 0.36 points (95% CI -0.60 to -0.13; p=.04); satisfaction 8.09 vs 9.21 (p<.001); cost £33.48 vs £61.75 per student — [JMIR Form Res 2025;9:e71667](https://formative.jmir.org/2025/1/e71667)
- One-academic-year RCT, SimPatient, n=50: AI group improved descriptively more but **not significantly**; authors conclude the simulator "was limited in capturing the affective complexity, vulnerability, and narrative unpredictability of real clinical encounters" — [JMIR 2026;e91886](https://www.jmir.org/2026/1/e91886)
- Text-based AI-SP vs human SP crossover (n=48, Chiba): human SP scored significantly higher on Mini-CEX (23.9 vs 22.7; mean difference 1.24; p=.001) — [JMIR Med Educ 2026;e111030](https://mededu.jmir.org/2026/1/e111030)
- Text-interface AIPatient vs human SP (n=20, paired crossover, blinded): AIPatient **beat** humans on emotional realism (4.37 vs 3.74, p<.01) and technical reliability (4.39 vs 3.79, p<.01) — [Communications Medicine 2025](https://www.nature.com/articles/s43856-025-01283-x)
- SP-LLM cultural dexterity pilot (16 surgical residents): clinical accuracy 4.27, realism 4.00, "helped address patient emotions" 3.87; **voice arm 3.13 vs text arm 4.00**, with qualitative calls for "improved voice realism" — [J Am Coll Surg 2025](https://doi.org/10.1097/xcs.0000000000001505)

**Learning-outcome RCTs with voice or voice-capable systems**

- LLM digital patient (voice-enabled, de-identified EHR-derived), single-centre RCT n=84: +10.50 points on history-taking (95% CI 4.66-16.33, p<.001) and greater empathy vs traditional methods — [npj Digital Medicine 2025](https://www.nature.com/articles/s41746-025-01841-6)
- SOPHIE vs reading module, RCT n=51: overall communication β=.09 (95% CI .04-.14, p=.001); Empathize β=.07, Be Explicit β=.08, Empower β=.11; confidence 4.31 vs 3.83 (p=.009) — [JMIR Med Educ 2026;e93034](https://pmc.ncbi.nlm.nih.gov/articles/PMC13683997/)
- AI VP vs peer role-play, dental undergraduates, RCT n=60: OSCE inquiry completeness 86.4 vs 73.8, communication 89.1 vs 76.3, JSE empathy 112.4 vs 103.7 (all p<.05), sustained at 3 months — [Med Teach 2026](https://doi.org/10.1080/0142159x.2026.2681199)

**Realism and learner acceptance, qualitative**

- ChatGPT-4o Advanced Voice as an SP, 27 students, 15-minute role-plays: confidence rose 3→4 in all three domains (p<.001), but themes were "technical challenges and **restricted emotional range**"; quotes include "I think the limitation was chat GPT's emotional range" and transcription-accuracy problems — [PMC12175028](https://pmc.ncbi.nlm.nih.gov/articles/PMC12175028/)
- Primary-care AI VP (18 participants): fidelity **6.0/10** and immersion 8.5/15 were mediocre while motivation (16.5/20) and psychological safety (5.0/5.0) were high; verbatims: "long pauses between questions… felt like emotionless answers", "it felt very robotic with a lot of miscommunication", but also "I think the voice was very realistic, the time delay wasn't too much of an issue" — [JMIR 2025;PMC12551969](https://pmc.ncbi.nlm.nih.gov/articles/PMC12551969/)
- PAL (17 trainees/clinicians): ease of use 4.5, feedback utility 4.1, relevance 4.5, skill learning 4.0 (1-5); 12 of 17 preferred voice for realism, but push-to-talk was "awkward" and broke flow — [arXiv 2507.02122](https://arxiv.org/html/2507.02122v1)
- Stanford CARE voice mode (n=4, 5-minute sessions): realism 4.5/7 in *both* voice and text; all four preferred voice; but "the voice of the AI patient still does not have enough emotion and tone, making it sound robotic"; one participant asked for the patient to **interrupt** sometimes to increase realism — [Zhang, CS191W](https://cs191w.stanford.edu/projects/Zhang,%20Alan_CS191W.pdf)
- GPT-4 VSP for abnormal mammogram results: "responded to learner inquiries using a voice replete with appropriate emotional inflections"; the VSP sounded worried at the outset and less anxious when the learner followed SPIKES — [JMIR Form Res 2025;9:e65670](https://doi.org/10.2196/65670)
- Voice-enabled VP for standardized psychiatric assessment (MADRS), 5 expert raters, 20 interviews, 4 personas: mean item difference from configured scores 0.52 (SD 0.75), inter-rater reliability 0.90 (95% CI 0.68-0.99), realism/cohesiveness rated between "Agree" and "Strongly Agree" — [arXiv 2511.00709](https://arxiv.org/abs/2511.00709)
- Systematic review of GenAI-supported virtual patients (15 studies) catalogues emotional-state modelling via personality profiles (e.g. Big Five) and confirms most systems remain text — [JMIR 2026;e82756](https://www.jmir.org/2026/1/e82756/)

**Latency tolerance (not VP-specific; general conversational-agent evidence)**

- Human turn-taking baseline: mean gap 239 ms in English, SD 519 ms — i.e. real conversation expects responses between about -280 and +758 ms — [arXiv 2404.16053, citing Stivers et al. 2009](https://arxiv.org/abs/2404.16053)
- VR conversational agents: latency above **4 s** degrades quality of experience; natural conversational fillers (thinking gesture + verbal cue) improve *perceived* response time, most strongly at 6.5 s — [ACM CUI 2025](https://dl.acm.org/doi/full/10.1145/3719160.3736636)
- Service robot, 94 participants: satisfaction holds up to ~4 s and drops at 8 s; notably **voice quality outweighed speed** — a higher-quality voice made users perceive the robot as responding faster even when it was slower — [CHI 2020 EA](https://zhenhuipeng.com/docs/chi2020lbw_Xiaowei.pdf)
- In-vehicle assistants: 1.5 s rated best, 5 s is the satisfaction ceiling, and the fastest response is not necessarily preferred because humans expect a natural delay — [TRID](https://trid.trb.org/View/2754236)

### Inferences
- The consistent pattern across the 2024-2026 evidence is: **content and structure are solved, affect is not.** Voice VPs match human SPs on linguistic realism and often on outcomes, but lose on emotional realism in every head-to-head that measured it separately.
- The "restricted emotional range" complaint appears in studies using GPT-4o Advanced Voice, ElevenLabs TTS and Hume-independent pipelines alike, which suggests the bottleneck is not TTS naturalness but the *model's willingness to perform emotion* and the *prompt's lack of an emotional trajectory*.
- Latency tolerance of ~4 s from general HCI work is a ceiling, not a target. A VP that pauses 2-4 s before answering reads as "emotionless" and "robotic" in the medical-education verbatims above even when accuracy is fine.

### Gaps
- No study found that isolates **latency as an experimental variable inside a medical VP** and measures learning or realism. The 4 s figure is imported from HCI/robot studies.
- No published results yet for NCT07615621 (adaptive vs non-adaptive vs SP, n=195) - this is the single most relevant pending trial for emotion-adaptivity.
- Effect sizes are mostly self-report and short follow-up; the one-year RCT found no significant advantage over conventional training.

---

## 3. Techniques for persona and emotion steering: state machines, emotion tags, prompt patterns, non-verbal cues, factual consistency, disclosure control

### Takeaway
The strongest 2025-2026 designs put the emotion **outside** the LLM as an explicit, turn-by-turn control signal (an "Emotion Director" or a disclosure score), and gate *what the patient knows* rather than only *how it speaks*. Prompt-only emotional instruction reliably fails to produce dynamics; architectural gating is what stops premature disclosure and factual drift.

### Cited Findings

**Emotion state as a separate controller**

- **EmoPatient** (palliative care) adds an **Emotion Director agent** that, each turn, (i) estimates current emotional state and (ii) schedules the next state, outputting target **intensity** and **regulatory stability** on 5-level rubrics plus a short guidance instruction; the Patient Agent then generates conditioned on that signal. One-shot exemplar utterances act as **style anchors** for each intensity/stability level; prompts are rebuilt every turn ("dynamic prompting"), producing escalation, temporary loss of composure and gradual reorganisation — [arXiv 2608.07495](https://arxiv.org/pdf/2608.07495)
- **Adaptive Virtual Patient (AVP)** controls **self-disclosure** as an ordinal state (Guarded / Medium / High), updated each turn from LLM-scored empathy (interpretation, emotional reaction, MI reflection) and exploration, 0-2 each, weights (1,1,1,3), plus a small constant and noise: `Δ = 0.15 + w_i·i + w_er·e + w_r·r + w_ex·x + ε`, cumulative × 0.20, thresholds 4.5 and 10; under neutral input it takes ~150 turns to reach Medium but 6-8 turns of high-skill input. Level-specific topics are **removed from the prompt and from memory retrieval** at low levels so the model cannot leak them. Evaluation: 20 clinicians/trainees, 80 sessions, 1,033 turns; disclosure rose with skill while a prompt-only baseline stayed flat — [arXiv 2606.10051](https://arxiv.org/html/2606.10051v2)
- **Adaptive-VP (nursing)** adapts patient resistance, emotional intensity and confrontational behaviour to trainee dialogue quality — [arXiv 2506.00386](https://arxiv.org/html/2506.00386v1)
- **State-Aware Virtual Patient** (psychiatry) updates patient state each turn from the clinician's response, the patient profile and conversation history; stance toward the clinician is grouped into four categories — [arXiv 2611.02067](https://arxiv.org/html/2611.02067v1)
- **EmoFSM** formalises emotional-support dialogue as a finite state machine (utterance → recognised emotion → strategy → response), showing FSM-structured prompting beats direct inference, CoT and fine-tuning on long-horizon satisfaction — [arXiv 2504.11837](https://arxiv.org/html/2504.11837)

**Prompt patterns that survived production testing (Hume EVI)**

- **Block order is a truncation strategy**: EVI's fast small-model path caps the system prompt near 8,000 characters and truncates **from the bottom**, so all voice-behaviour blocks go at the top and long case data last — [Crescentic](https://crescentic.com/blog/prompt-architecture-voice-ai-patient-hume-evi)
- **Facts are ground truth**: "Every fact in `<facts_you_know_for_certain>` is absolute… If the clinician states something that conflicts with your known facts, express gentle confusion ('I thought I was 48?') but do not accept the incorrect version" - explicit anti-sycophancy, because a patient who adopts the clinician's chart error silently corrupts the exercise — same source
- **Banned provider phrases**: abstract role instructions lose to the assistant prior ("What can I do for you today?", "You seem unsettled - what's on your mind?"); the fix is an enumerated banned-phrase list inside the always-on role rule, since role inversion happens mid-conversation — same source
- **Prosody-conditioned behaviour** (`<respond_to_expressions>`): rushed/curt → shorter answers, hesitation, withheld detail; dismissive → guarded, minimal; warm → opens up, asks questions back; closed with "these are tendencies, not hard rules, and intensity scales with the patient's personality" to avoid every patient reacting identically — same source
- **Trust-gated disclosure**: `<feelings_you_only_share_if_trust_is_built>` releases withheld information one item at a time, least vulnerable first, only after warmth is sustained across multiple turns - "time doesn't unlock disclosure; warmth does" — same source
- **Voice brevity as a buffer constraint**, not style: hard 1-3 sentence cap because long answers get cut off mid-sentence by the audio buffer; ban on markdown/lists because every token is spoken — same source
- **Medical literacy as a character field** (`none | basic | professional`) injects one line that makes a "none" patient ask what jargon means and a "professional" patient speak it back - a large believability gain from one field, and it exercises a scored clinician skill — same source
- **In-character recovery from ASR garble**: "Sorry - say that again? My hearing's not what it used to be" instead of "Your message appears to be garbled" — same source
- **Per-scenario examples only**; generic few-shot examples homogenise voice across characters ("if you can't afford bespoke examples per character, no examples beat shared ones") — same source
- **Randomised session mood** (`<current_situation>`, e.g. a long wait) capped with "background flavour only; do not punish the clinician for circumstances outside their control" — same source

**Statement-based emotion and non-verbal cues**

- PAL personas carry an explicit **emotional trajectory** (denial, grief) rather than a single mood; in text mode the system emits italicised stage directions indicating the patient is pausing, crying or hesitating — [arXiv 2507.02122](https://arxiv.org/html/2507.02122v1)
- GPT-4 mammogram VSP initial prompt = scenario description + **emotional state** + expectations for learner dialogue; behaviour was dynamic in practice: worried at the outset, less anxious and more receptive when the learner followed SPIKES, and it became irate and "hung up" when the learner lacked empathy — [JMIR Form Res 2025;9:e65670](https://doi.org/10.2196/65670)
- A registered psychiatric-nursing RCT protocol (Alexandria University) uses bracketed **non-verbal cues** in free-text chat with Egyptian colloquial Arabic and idioms of distress, plus a "Perspective-Taking Drill" and separate communication/empathy scores — [NCT07905469](https://clinicaltrials.gov/study/NCT07905469)

**Preventing premature disclosure and factual drift**

- **EasyMED** separates *intent recognition* from *response generation*: each learner question is mapped to a standardised clinical intent, the corresponding fact is retrieved from a structured record, then realised in language with the persona. Without this, the authors report premature information disclosure and cross-turn instability as the dominant failure mode of end-to-end VSPs. On their 8-criterion SPBench, EasyMED scored 96.98 vs human SP 97.33 and beat Gemini 2.5 Pro (95.04) and EvoPatient (93.33), with the largest gains on case consistency, controlled disclosure, cross-turn consistency and patient demeanour. CoT prompting *improved* reasoning but **reduced controlled disclosure** by amplifying verbosity — [arXiv 2511.14783](https://arxiv.org/html/2511.14783v2)
- VSP-OSCE constrains behaviour with a 35-token cap (1-2 sentences) and explicit rules to avoid unsolicited information, medical jargon and expressions of certainty about diagnoses; patient narratives are only retained if a downstream diagnostic model recovers the intended disease from them — [arXiv 2610.29312](https://arxiv.org/abs/2610.29312)
- The mammogram VSP paper documents the *inverse* failure: it "consistently more cooperative (willing to schedule a biopsy) in response to unempathetic (although clear) dialogue… as opposed to empathetic and clear dialogue" - i.e. the prompt's clarity instruction overrode its empathy instruction — [JMIR Form Res 2025;9:e65670](https://doi.org/10.2196/65670)

### Inferences
- Two independent lines converge on the same design rule: **state lives in a controller, not in the prompt**. EmoPatient (emotion), AVP (disclosure), EasyMED (intent) all report that prompt-only baselines stay flat or drift.
- Gating information at the *retrieval/prompt-assembly* layer (AVP, EasyMED) is stronger than instructing the model not to volunteer. If a fact is not in the context, it cannot leak.
- Voice imposes hard constraints that text research ignores: prompt length caps, sentence caps, and the impossibility of backchannelling inside a turn-based pipeline. An instruction the transport cannot execute is a bug, not a style choice.

### Gaps
- Almost no empirical work on **paralinguistic emotion tags** (e.g. ElevenLabs-style audio tags, SSML prosody markup) inside medical VPs; the emotion is carried by wording and by the realtime model's own prosody, not by explicit tags. No study found comparing tag-driven vs prompt-driven emotional delivery for VPs.
- No study found that measures whether a **calming-down dynamic** (patient de-escalates when the student shows empathy) improves learning outcomes; the evidence is on realism ratings and disclosure trajectories, not transfer.
- Non-verbal/visual cues (face, posture) are absent from every voice VP found; the Alexandria protocol uses bracketed textual cues only.

---

## 4. How is the student's communication evaluated from voice (prosody, empathy detection, talk-time balance), and is speech emotion recognition of the student used?

### Takeaway
In practice, **almost all learner assessment is transcript-based**, not acoustic: LLM rubrics, checklist coverage and empathy coding over ASR text. The clearest exception is Hume EVI, which feeds the learner's vocal prosody into the patient's behaviour; validated *scoring* of student empathy from prosody in a VP setting does not yet exist. Talk-time balance is used in adjacent education analytics but not, in the sources found, as a VP assessment metric.

### Cited Findings

- **Transcript-first assessment is the norm.** SimConverse gives "immediate objective grading and personalized feedback on their communication performance using a predeveloped rubric" derived from the conversation — [JMIR Form Res 2025;9:e71667](https://formative.jmir.org/2025/1/e71667). MedSimAI scores the transcript with GPT-4o against the 28-competency Master Interview Rating Scale **[unverified]** — [Emergent Mind](https://www.emergentmind.com/topics/patient-simulator). PAL quotes the transcript back with NURSE-framework improvement suggestions — [arXiv 2507.02122](https://arxiv.org/html/2507.02122v1). EasyMED's Evaluation Agent compares recognised intents and elicited facts against case checklists to flag "missed inquiries" — [arXiv 2511.14783](https://arxiv.org/html/2511.14783v2)
- **Automated empathy scoring uses text taxonomies, not acoustics.** AVP scores each learner turn with LLM evaluators on EPITOME's interpretation and emotional-reaction components plus motivational-interviewing reflection, and adds an exploration score; the detectors come from a validated pipeline reporting ICC(2,k) ≥ 0.60 against trained annotators — [arXiv 2606.10051](https://arxiv.org/html/2606.10051v2). A peer-support RCT uses an **EPITOME-based** module scoring emotional response, interpretation and exploration — [JMIR preprint 106268](https://doi.org/10.2196/preprints.106268)
- **The student's prosody is used to steer, not to grade.** Hume EVI "attaches the speaker's top emotional expressions (from vocal prosody) to each user message" and the EmpatientPX prompt maps those to patient behaviour (rushed/curt → withheld detail; dismissive → guarded; warm → opens up). The same author notes that ignoring this channel means "you're running a text bot over a voice channel" — [Crescentic](https://crescentic.com/blog/prompt-architecture-voice-ai-patient-hume-evi). Hume markets EVI as providing "streaming measurements of the tune, rhythm, and timbre of the user's speech" integrated with its empathic LLM, and states it uses tone of voice for end-of-turn detection — [Hume, EVI API](https://www.hume.ai/blog/introducing-hume-evi-api)
- **Prosody does predict perceived empathy in real clinical talk.** Clustering therapist utterance prosody classified psychotherapy sessions as high vs low empathy with **71% accuracy**; low empathy was associated with long utterances spoken slowly or short utterances spoken quickly, high empathy with "a steady tone and volume" — [Interspeech 2022](https://doi.org/10.21437/interspeech.2022-10416)
- **Turn-taking is itself an empathy signal to human raters.** In OSCE discourse analysis, of the features examined, the most salient to examiners was a **greater than normal occurrence of transition pauses** — [Communication & Medicine 2010, older](https://utppublishing.com/doi/10.1558/cam.v6i2.129)
- **Talk-time balance** appears as an engagement indicator in a GDPR-oriented tutoring analytics framework ("balance of tutor and learner talk and the pattern of questions and responses"), explicitly with no emotion inference and 30-day audio retention - not a medical VP, but the closest documented design pattern — [Privacy-by-Design in AI-Powered Online Tutoring](https://heconomic.cu.edu.ge/index.php/healthecosoc/article/download/12226/11652/21498)
- **Voice-only input may be sufficient for emotion detection by clinicians-in-training**: medical students recognised emotions from voice at 78.4% vs 31.8% from facial expressions (p<.001), with anger, fear and sadness best recognised by voice — [CoDAS/Audiol Commun Res 2024](https://doi.org/10.1590/2317-6431-2023-2889en)

### Inferences
- The assessment stack is: ASR → transcript → LLM rubric. Everything acoustic is discarded on the way in, which means a learner who says the right words in a cold or rushed voice scores the same. That is a real validity gap for an empathy-training product.
- Conversely, using the learner's prosody as an *input to the patient* (Hume) is cheap and already shipping; using it as an *outcome measure* is where the evidence stops.
- The 71% therapist-prosody classifier and the 78.4% student voice-emotion-recognition result together suggest acoustic empathy scoring is technically plausible, but neither was validated in a VP training context.

### Gaps
- No validated instrument found for scoring student empathy or rapport from **prosody/paralinguistics** inside a virtual-patient session.
- No study found that measures **talk-time ratio** or **latency of the student's responses** as a VP outcome, despite both being trivially computable from the audio and cited as clinically meaningful.
- No source found that reports using ASR confidence or word-level timings to detect hesitation/uncertainty in student speech for feedback.

---

## 5. Known pitfalls: barge-in and false interruptions, latency, uncanny voices, hallucinated facts, EU data protection, cost per session

### Takeaway
The failure modes are now well characterised and mostly *engineering*, not modelling: false interruptions from backchannels, ~4 s latency ceilings, hallucinated biography and sycophancy, and residual uncanniness reported by learners even with state-of-the-art voices. On the compliance side, learner voice is personal data and **inferring emotion from it may be prohibited or high-risk** under the EU AI Act, which is directly relevant to any product that uses Hume-style prosody analysis.

### Cited Findings

**Barge-in and false interruptions**

- Energy-threshold VAD "fired on 45% of the backchannels and non-speech noise it heard", rising to 52% in casual talk; in 30 hours of annotated conversation, listeners backchannelled **nearly seven times more often** than they cut the speaker off, so an energy detector makes far more false stops than real catches. Each false stop costs a full recovery cycle (halt, apologise, restart) — [Deepgram](https://deepgram.com/blog/backchannels-vs-interruptions-voice-agents)
- Mitigations with measured effect: a **minimum interruption duration** (~300 ms rather than the 500 ms framework default) and a **resume-after-false-positive timeout** (~1.5 s with no transcript → the agent continues its own sentence); a three-outcome design (ignore / **duck** / stop), where ducking ~300 ms absorbs most backchannels — [VoiceDock](https://voicedock.ai/en/insights/barge-in-voice-agents-vad-endpointing), [NEOB Labs](https://neob.dev/experiments/barge-in-turn-detection)
- Framework support: LiveKit exposes `false_interruption_timeout` and `resume_false_interruption` and emits `agent_false_interruption` when VAD fires but no words follow — [LiveKit docs](https://docs.livekit.io/agents/logic/turns/)
- The subtle bug: on a barge-in you must truncate the assistant turn in conversation state to **what was actually audible**, otherwise every later turn reasons about a reply the learner never heard — [NEOB Labs](https://neob.dev/experiments/barge-in-turn-detection)
- Prompt-side impossibility: instructing a patient to backchannel ("mmhm") during the clinician's explanation cannot work in a turn-based pipeline where the model only speaks when it holds the turn — [Crescentic](https://crescentic.com/blog/prompt-architecture-voice-ai-patient-hume-evi)

**Latency**

- >4 s degrades experience; fillers and thinking gestures partially compensate (Q2 sources). OpenAI itself documents that audio in = 1 token/100 ms and audio out = 1 token/50 ms, so output length is the dominant latency and cost lever — [OpenAI cost optimisation guide](https://developers.openai.com/api/docs/guides/voice-latency-cost?voice-api=realtime)
- Realtime session cap is **60 minutes**, and the `voice` cannot be changed after the first audio response - relevant to any design that wants the patient's voice to change as they become emotional — [OpenAI Realtime conversations](https://developers.openai.com/api/docs/guides/realtime-conversations)

**Uncanny / flat voices**

- Repeated learner verbatims: "flat tone, robotic pacing, emotional disconnect" (vendor framing of pre-ElevenLabs models), "robotic answers and there was a delay", "emotionless answers", "not enough emotion and tone, making it sound robotic", "limited emotional range" — [ElevenLabs](https://elevenlabs.io/blog/sketchy), [PMC12551969](https://pmc.ncbi.nlm.nih.gov/articles/PMC12551969/), [Zhang CS191W](https://cs191w.stanford.edu/projects/Zhang,%20Alan_CS191W.pdf), [PMC12175028](https://pmc.ncbi.nlm.nih.gov/articles/PMC12175028/)
- Pronunciation/domain failure: "98 °F" read as "ninety-eight degrees… F", fixed with phoneme dictionaries — [ElevenLabs](https://elevenlabs.io/blog/sketchy)
- Audio-only removes body language, which learners name as a fidelity limit — [PMC12551969](https://pmc.ncbi.nlm.nih.gov/articles/PMC12551969/)

**Hallucinated facts and role drift**

- The patient inventing biography ("Well, I actually just turned 35" against a chart age of 48) and props that do not exist ("this game-changing smoothie"), fixed by a named inviolability rule rather than a fact list — [Crescentic](https://crescentic.com/blog/prompt-architecture-voice-ai-patient-hume-evi)
- The assistant prior pulling the patient into the clinician role ("What can I do for you today?"), and the patient interviewing the interviewer — same source
- Over-accurate, AI-assistant-like answers and medical jargon from a "patient", and the empathy/clarity conflict that made the patient *more* cooperative with unempathetic learners — [JMIR Form Res 2025;9:e65670](https://doi.org/10.2196/65670)
- Repetitive responses producing "a sense of déjà vu", and patients volunteering information unprovoked — [PMC12551969](https://pmc.ncbi.nlm.nih.gov/articles/PMC12551969/)
- ASR errors breaking immersion when surfaced literally; the fix is in-character repair — [Crescentic](https://crescentic.com/blog/prompt-architecture-voice-ai-patient-hume-evi)

**EU data protection (GDPR / AI Act)**

- A person's **voice is personal data** where it can identify them; metadata (IP, connection, app usage) is also personal data and must be covered — [AEPD (Spanish DPA), Jan 2026](https://www.aepd.es/en/press-and-communication/blog/ai-voice-transcription)
- The controller must check whether the service performs **emotion inference or infers special-category data**; "transcription services that include emotion detection… will be subject to a strict data protection regime and may even involve the use of AI systems prohibited under Regulation (EU) 2024/1689" — same source. (AI Act Art. 5 prohibits emotion recognition in the workplace and in education.)
- Voice data is not automatically *biometric* data; it becomes special-category biometric data only when processed to uniquely identify a person. Emotion-recognition systems are a separate AI Act layer — [Privacy-by-Design in AI-Powered Online Tutoring](https://heconomic.cu.edu.ge/index.php/healthecosoc/article/download/12226/11652/21498)
- Practical controls that recur: DPIA before deployment, Art. 28 processor DPAs that flow down to the model provider, purpose limitation (no reuse for model training), data minimisation, short retention with automatic deletion, and no emotion detection as a default — [AEPD](https://www.aepd.es/en/press-and-communication/blog/ai-voice-transcription), [Dutch DPA guidance for education](https://www.autoriteitpersoonsgegevens.nl/uploads/imported/online_voice_and_video_calls_privacy_-_recommendations_for_educational_institutions.pdf)
- "We don't store the audio" is usually incomplete: it may not cover provider abuse-monitoring logs, crash logs, QA sampling, or backups outliving in-app deletion; the diligence question is the clause in both DPAs, not the marketing page — [LinguaLive GDPR checklist, 2026](https://www.lingualive.ai/blog/gdpr-checklist-ai-tools-education)
- Consent must be a clear affirmative act, not a default, and withdrawal must be as easy as giving it — [AEPD](https://www.aepd.es/en/press-and-communication/blog/ai-voice-transcription)
- A university project using Hume.ai reported that "practical and ethical challenges encountered in securing approval for the use of a voice-based AI tool in educational settings" were a headline finding of the work — [Curtin University, 2025 conference abstract](https://open-publishing.org/publications/index.php/APUB/article/view/2736)

**Cost per session**

- OpenAI Realtime, `gpt-realtime-2.1`: $32/1M audio input, $64/1M audio output, cached audio $0.40/1M. Because 1 min of learner speech = 600 tokens and 1 min of patient speech = 1,200 tokens, one minute of patient speech alone is $0.077; a worked 5-minute, 12-turn call lands around **$1.17 uncached ($0.235/min)** and **$0.41 best-case cached ($0.082/min)** — [Dograh](https://www.dograh.com/hub/blogs/openai-realtime-api-pricing), [Fora Soft](https://www.forasoft.com/blog/article/openai-realtime-api-pricing)
- Planning range from a second analysis: **$0.04-0.11 per minute** with stable prompt prefixes and caching; **$0.18-0.46 per minute** if caching breaks (e.g. rewriting the system prompt mid-session). The mini model is roughly 3× cheaper ($0.021-0.025/min cached) — [Fora Soft](https://www.forasoft.com/blog/article/openai-realtime-api-pricing), [Cekura](https://www.cekura.ai/blogs/openai-realtime-api-pricing)
- Prompt caching is the dominant lever (80× on cached audio input) and is "best-effort and not guaranteed"; changing instructions mid-session busts it — [OpenAI cost guide](https://developers.openai.com/api/docs/guides/voice-latency-cost?voice-api=realtime)
- Text-only VSP economics for comparison: EasyMED **$0.725 per session vs $52.95** for a human SP (~73× cheaper; computed from token usage, so not comparable to a voice session) — [arXiv 2511.14783](https://arxiv.org/html/2511.14783v2)
- Institutional cost per student for a full AI consultation-skills session, including platform and facilitation: **£33.48 (US$42.22) vs £61.75 (US$77.87)** for actor-based — [JMIR Form Res 2025;9:e71667](https://formative.jmir.org/2025/1/e71667)

### Inferences
- For a 12-15 minute voice session, expect roughly **$0.50-1.70 in inference alone** on the flagship realtime model if caching behaves, and considerably more if the prompt is reconstructed per turn. That is an order of magnitude below human SP cost, so cost is not the binding constraint; latency and affect are.
- The AI Act angle is sharper than GDPR alone: a training product that computes the student's emotional expressions (as Hume EVI does) is arguably an emotion-recognition system used in education, which Art. 5 prohibits outside narrow exceptions. Using prosody only as a transient input to the patient, without storing or scoring it, is the defensible design.
- The barge-in literature says the fix is policy plus a middle state (duck), not a better model. A VP that stops at every "mmhm" will feel more broken than one that occasionally talks over the student.

### Gaps
- No published per-session cost figure for commercial VP platforms (SimConverse, SimPatient, SOPHIE, Clinical Mind AI) or for Hume EVI / ElevenLabs agents at VP scale.
- No source found quantifying **how often realtime VPs mis-hear or falsely interrupt** medical students, or how that affects realism ratings.
- No legal analysis found that specifically addresses AI-Act Art. 5 emotion recognition in a *simulated-patient training* context; the prohibition framing above is inference from the DPA and privacy-framework sources, and should be presented as such.
- Vendor claims about latency and emotional expressiveness (OpenAI, Hume, ElevenLabs) are not independently benchmarked in any medical-education paper found.
