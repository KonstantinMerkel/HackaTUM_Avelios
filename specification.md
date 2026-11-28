## Problem
Medical students practise history taking with simulated-patient actors.
There are too many students and not enough actors, so students cannot train as often as they want.

## Language
Everything is in English: UI, patients, feedback, code and docs.

## Idea
A web app for medical students to train patient conversations (history taking / anamnesis) with simulated patients,
scheduled like Anki.

Each case pairs one medical record with one persona, so the same clinical picture appears with a different patient.
The app selects the next case from the student's weak areas, shows a briefing, runs a text or voice conversation with a
timer, scores the conversation, and records progress across sessions.

## Implementation status
Text mode, voice mode, patient sets, case drafts, investigations, evaluation with next steps, sharing, the dashboard,
spaced repetition and the case map are implemented.

Voice mode uses the OpenAI Realtime API over WebRTC for speech-to-speech; Groq speech-to-text produces the student side
of the transcript after the call.
Automated tests run the backend against a realtime mock, and `pnpm e2e` exercises the voice HTTP flow with mocks.
They do not cover real microphone, playback or WebRTC behaviour.

## Data sources
The bundled seed contains 102 records and 30 personas in `packages/backend/seed`; a fresh database loads it on start.

Two import paths add records:
- PDF case files, for example a professor's anamnesis documents.
  The importer parses the text layer; when the fixed format does not match, the extractor model turns the pseudonymised
  text into a record.
- JSON dataset adapters, which let open anamnesis datasets use the same pipeline.
  No external open dataset is bundled.

The import pipeline pseudonymises every imported record and persona before storage.
It removes labelled names and titles, contact data, addresses and full dates, and shifts the age by a deterministic -2
to +2 offset derived from the content hash.

## Patient database
- The database ships with 102 records and 30 personas.
  Students do not create or edit patients.
- Records and personas enter through the import pipeline; the student UI has no editing or deletion.
- The import skips a record or persona whose normalised, pseudonymised content hash exists.
- Records and personas are reused across sessions.
  The scheduler never repeats a record and persona pair for the local profile.
- There are no user accounts.
  One local student profile owns the session history.
- A patient set is a saved filter over the library, not a frozen list of records.
  Imported records join every set they match.

## Patient model

A simulated patient combines two stored objects:

- **Medical record**: *what* is wrong with the patient.
  It holds every medically relevant fact, the diagnosis, and the checklist the student is graded against.
- **Persona**: *how* the patient talks.
  It holds personality, emotions, talkativeness and speech style, and no medical facts.

Any persona can pair with any medical record.
A session receives exactly one record and one persona.
The same record with a different persona is a different conversation, so the number of possible conversations is the
number of records multiplied by the number of personas.

### Medical record

```json
{
  "id": "string",
  "source": "string",                // dataset or PDF the record was imported from
  "age": 0,                          // integer, 0-130
  "sex": "male" | "female" | "diverse",
  "chiefComplaint": "string",        // reason for visit, in the patient's words
  "historyOfPresentIllness": "string",
  "preExistingConditions": ["string"],
  "medication": ["string"],
  "allergies": ["string"],
  "familyHistory": ["string"],
  "socialHistory": ["string"],       // smoking, alcohol, job, living situation, ...
  "diagnosis": "string",             // hidden from the student, compared with the suspected diagnosis
  "topics": ["string"],              // underlying patterns, e.g. "acute chest pain", "cardiology"
  "complexity": "low" | "medium" | "high",
  "expectedDurationMinutes": 0,      // hidden target duration, derived from complexity
  "hardLimitMinutes": 0,             // hard session time limit, derived from complexity
  "briefing": "string",              // setting and reason for visit shown before the session
  "checklist": [
    { "id": "string", "category": "string", "finding": "string" }
  ],
  "investigations": [                // significant and essential tests of this case
    { "testId": "string", "result": "string", "abnormal": true, "essential": true }
  ]
}
```

- Age and sex are part of the record because they are medically relevant.
- `checklist` holds the case-specific findings the student is expected to uncover.
  The case-file format requires `category` to be one of the canonical history categories: `current complaint`,
  `pre-existing conditions`, `medication`, `allergies`, `family history`, `social history`,
  `gynecological/reproductive`, `review of systems`.
- Spaced repetition treats `topics` as patterns.
  A curated map derives the 14 broad organ systems from the topics, so a patient set can scope by organ system instead
  of diagnosis.
- `investigations` lists only the significant or essential tests of the case.
  For every other catalogue test the backend returns a filler (see Investigations).
- The importer derives durations from complexity and never reads them from the source:

| Complexity | Expected duration | Hard limit |
|---|---|---|
| low | 8 min | 12 min |
| medium | 12 min | 18 min |
| high | 15 min | 23 min |

The app hides the expected duration from the student and uses it only for scoring.
The briefing and the conversation show the hard limit.

### Standard history checklist
The evaluator adds a standard checklist of questions to every session:

- allergies
- current medication
- pre-existing conditions
- family history
- smoking
- alcohol use

Female patients aged 15 to 50 also get:

- contraceptive pill
- possible pregnancy or last menstrual period

The checklist leaves out a standard question when a case item covers it: by category for allergies, medication,
pre-existing conditions and family history, and by keyword for smoking and alcohol.
The evaluator does not score a duplicated question twice.

### Persona

```json
{
  "id": "string",
  "personalityTraits": ["string"],   // e.g. "anxious", "impatient", "joking"
  "baselineEmotion": "string",       // e.g. "worried", "calm", "irritated"
  "talkativeness": "low" | "medium" | "high",
  "healthLiteracy": "low" | "medium" | "high",  // how well the patient understands jargon
  "speechStyle": "string",           // e.g. "short answers", "rambles", "dialect"
  "concerns": ["string"]             // fears or hidden agendas the student should explore (NURSE)
}
```

A persona has no age, sex, name or medical content.
Those come from the record or from the session.

### Combining a record and a persona

When the student starts a case draft, the backend builds the session patient:

1. Select a record, weighted by weak topics, checklist categories and skills (see Case selection).
2. Select a persona whose pair with the record is unused.
3. Generate details that depend on both:
   - the backend derives a name for the record's sex deterministically from the case draft id (or the session id without
     a draft; the case draft copies its name to the session);
   - a voice id from sex and age band: young under 40, middle under 65, older otherwise.
     In voice mode the id maps to an OpenAI voice (female `marin`, male `cedar`, neutral `sage`);
   - a free-text statement of how the persona's concerns attach to the complaint.
     A language model writes it, with a deterministic fallback.
4. Pass both parts to the patient runner.
   The runner states only medical facts from the record and follows the persona.

## Features

### 1. Conversation modes

The student plays a case in text or by voice.
The student chooses the mode on the briefing; it does not change during the session.

**Text mode**
- The student types questions and reads replies.
- The backend streams each patient reply token by token over a server-sent event stream.
- The app opens the test overlay from slash commands instead of sending a message: `/` opens it, `/test <query>` or
  `/exam <query>` pre-fills the search, and `/<query>` works as shorthand.

**Voice mode**
- The call is speech-to-speech on the OpenAI Realtime API (default model `gpt-realtime-2.1`, configurable) over WebRTC.
  The backend creates the call with its project key and sends no key to the browser.
- Voice mode is push-to-talk.
  The student holds `S` or the on-screen talk button, speaks, and releases it to let the patient answer.
  Pressing while the patient speaks cancels the patient's response.
  The browser discards presses under 300 ms; on release it waits 250 ms for audio already recorded, then commits the
  turn.
- `T` opens the test overlay.
  The app ignores keys in input fields and while the overlay or end dialog is open.
- The voice screen has a notes pad beside the call.
  The browser stores its text in localStorage under `student-notes:<sessionId>` and never sends it to the backend, the
  patient or the evaluation.
  The app appends ordered test results as editable lines, once per test.
- The browser plays the patient audio as it arrives.
  The Realtime API generates the speech; the app adds no separate text-to-speech.
  Session instructions steer emotion.
- The backend stores patient turns during the call.
  The browser records the student side as one file and uploads it after the call; the backend transcribes it with Groq
  Whisper (default `whisper-large-v3-turbo`) and merges both sides into one transcript.
  Audio is not stored by the backend.
- Evaluation waits for the upload.
  The feedback page shows a preparing state and refreshes until the transcript and feedback exist.
  If no upload arrives, evaluation uses the transcript that exists after 60 s.
- The avatar's mouth follows the playback audio level in voice mode and the reply stream in text mode.

### 2. Case import
- The importer reads text-layer PDFs and turns labelled sections into a record (`Age`, `Sex`, `Complexity`, `Briefing`,
  `Chief complaint`, `History of present illness`, list sections, `Topics`, `Diagnosis`, `Checklist`).
- If the file does not match the format, the extractor model receives the pseudonymised text and returns a record that
  is validated against the shared schema.
- The import rejects scanned PDFs without a text layer; they need OCR first.
- The extractor fills significant investigations.
  In offline mode a keyword-based mock answers; the backend logs a generation failure and imports the record without
  them.
- Open datasets can use the same pipeline through a JSON adapter.
- The import pseudonymises and deduplicates every item (see Patient database).

### 3. Case selection and spaced repetition
- After each session the student gets a score per skill (see Feedback).
- Spaced repetition tracks patterns rather than records or personas: skills (`skill:<metric>`), checklist categories and
  record topics.
  Each pattern stores a strength, ease, interval, due session and review count.
- Urgency is `(0.15 + 0.85 * weakness) * dueFactor`, where weakness is `1 - strength / 100` and the due factor falls
  with distance from the due session (never below 0.2).
  Unseen patterns get 0.35, so new material still appears.
- Review is SM-2-like.
  Initial strength is 50 and ease 2.5.
  A score below 60 resets the interval to 1 session; otherwise the interval goes 2, 3, then `interval * ease`, capped at
  30.
  Strength is the score on first review, then `0.45 * score + 0.55 * old strength`.
  Ease moves with the score between 1.3 and 2.8.
- The scheduler never repeats a record and persona pair for the local profile, except under `TEST=1`.
  A case draft does not reserve its pair, so an abandoned draft's pair can be drawn again.
- The scheduler weights a record by the patterns it trains:
  - before the first session, by complexity (low 1.6, medium 1, high 0.55);
  - afterwards, `0.4 + 2.4 * topic urgency + 2 * category urgency + 0.6 * goal-directedness urgency`.
- It weights the persona by weak empathy and weak lay comprehensibility.
  Concern (1 vs 0.35), a non-calm baseline emotion (1 vs 0.5) and health literacy (low 1, medium 0.6, high 0.3) each
  raise the weight, scaled by the urgency of the matching skill.
- The draw combines the scalar weight with a latent factor.
  The scheduler turns weak topics and categories (urgency at least 0.35, at most 12 points) into points in the centred
  record embedding space and clusters them with weighted k-medoids.
  It tries every k from 2 to 4, keeps the best silhouette, and leaves one cluster when the split scores below 0.25.
  It draws one cluster by weight, then ranks candidates by maximal marginal relevance: close to the cluster centroid and
  far from the last five records.
  The latent factor multiplies the scalar weight.
- 20% of draws ignore the focus clusters and seek novelty (`SCHEDULER_EXPLORATION_RATE`).
  The scheduler multiplies records from the last three sessions by 0.02, because the pair would be new but the student
  would know the diagnosis.
- It penalises personas by similarity to the last three.
  Without stored embeddings, the draw uses the scalar weight only.
- A patient set narrows the pool; weighting, clustering and the no-repeat rule work the same inside it.
- With `TEST=1`, the scheduler offers only the test persona from `src/import/test-persona.ts` and never raises `no_pair`
  for an exhausted pool.
  Once every record was played it draws played pairs again, and `storeSession` deletes the earlier session of that pair
  with its transcript, investigations and feedback before inserting the new one.

### 4. Timer and time effectiveness
- The conversation shows a timer with elapsed time and time left before the hard limit.
  It turns amber in the last two minutes and red at the limit.
- The session clock is real time plus the virtual minutes of ordered tests.
  It starts when the session is created (Begin conversation), not when the student selects the case.
- The session ends when the student ends it, when the hard limit is reached, or when a read finds an overdue session.
- Time effectiveness is checklist coverage per normalised time.
  Time is normalised by the hidden expected duration, so the reference line reaches 100% at the expected duration.
  The score is `min(1, coverage / max(1, duration / expected)) * 100`:
  - ending early scores the coverage reached;
  - running over divides coverage by the overrun factor;
  - a hard-limit end uses the same formula.
- Fewer than three substantive student turns cap the score at 20.
- The hidden expected duration grows by the cost of the record's essential tests; ordering what the case needs does not
  lower time effectiveness.
  The hard limit does not grow.
- The scored duration includes the test penalty.

### 5. Investigations (tests and examinations)
- The student orders from a fixed catalogue of 30 tests in five groups.
  The catalogue is fixed, so it gives no hint about a case.
- Typing `/` in the chat input opens the overlay; `/test <query>` (alias `/exam <query>`, or just `/<query>`) pre-fills
  the search.
  In voice mode, `T` opens the same overlay.
- The overlay lists every test and its cost.
  When the student orders a test, the overlay shows its result.
  The result stays visible as a marked entry in the text timeline, or in voice mode as a line in the notes pad that the
  student can edit.
  Ordering the same test again shows the first result and costs nothing.
- The overlay greys out a test when its cost is not strictly less than the remaining time.
  The backend returns 409 for the same attempt.
- **Time penalty**: every test has a fixed cost in virtual minutes.
  The session clock adds the cost: the timer shows real time plus penalties, the hard limit is reached earlier, and the
  scored duration includes the penalties.

| Group | Tests (cost in minutes) |
|---|---|
| Vital signs | vital signs (1) |
| Physical examination | cardiovascular (2), respiratory (2), abdominal (2), neurological (2), musculoskeletal (2), skin and lymph nodes (1), head/ENT/eye (1), pelvic and genital (2) |
| Bedside tests | 12-lead ECG (2), capillary glucose (1), urine dipstick (1), urine pregnancy test (1), blood gas (3), peak expiratory flow (1) |
| Laboratory | full blood count (3), C-reactive protein (3), electrolytes and renal function (3), liver function (3), high-sensitivity troponin (4), D-dimer (3), coagulation screen (3), lipase (3), thyroid function (4) |
| Imaging | chest X-ray (4), abdominal ultrasound (5), echocardiography (6), CT head (8), CT chest / CT pulmonary angiography (8), CT abdomen and pelvis (8) |

- **Results**: a record stores the significant investigations of its case.
  Each entry names a catalogue test, its result text, whether the result is abnormal, and whether the test is essential.
  Every other test returns a filler from the catalogue.
  The catalogue picks laboratory fillers deterministically per session and test: "Normal.", "Slightly elevated." or
  "Slightly low.", about 80% normal and 10% each of the other two.
  Fillers for examinations, bedside tests and imaging are the test's normal finding, for example "Unremarkable".
- The backend freezes the result at order time, so a later record change cannot rewrite it.
- The patient prompt lists ordered tests and their results.
  The patient never volunteers or interprets a result, and discusses one only after the student explains it.
  In voice mode an order sends updated instructions to the call.
- Essential tests extend the hidden expected duration by their cost.
  The hard limit does not grow.

### 6. Patient presentation and mood
- The app draws the patient as a figure from age and sex.
  Hair, eyes, skin and style come from the seed `patientName|age|sex`, so the patient looks the same on the briefing, in
  the conversation and in the feedback reveal.
- The face has six demeanours: `neutral`, `worried`, `scared`, `inPain`, `relieved`, `angry`.
- The opening demeanour comes only from the persona's free-text `baselineEmotion`: pain words first, then anger, then
  worry, otherwise neutral.
  Frightened or panicked counts as worry.
- During the conversation a decision model re-assesses the face after each text turn and each voice patient turn.
  It reads the visible briefing, the persona's baseline emotion, personality and speech traits, and the last six
  utterances.
  It never reads record fields, the diagnosis or the checklist, so the face reveals nothing about the case.
  It does not see the previous mood.
- The mood question returns one of the six demeanours or `hurt`.
  The session stores `hurt` as `angry`.
- The session applies an answer only when its mood score reaches 0.5.
  Below that, or on a provider error, it keeps the previous mood.
- The avatar blinks, breathes, shifts gaze, looks at the student while listening, and moves its mouth with the reply.

### 7. Patient sets
- A patient set is a named saved filter over case metadata: broad organ systems, detailed topics, complexity and
  checklist categories.
  It has no diagnosis facet, because picking by diagnosis would remove the diagnostic work.
  Detailed topics are available under an advanced option, because some come close to naming the diagnosis.
- The 14 organ systems are `Cardiovascular`, `Respiratory`, `Gastrointestinal and hepatic`, `Renal and urological`,
  `Neurological`, `Psychiatric`, `Musculoskeletal and rheumatological`, `Endocrine and metabolic`, `Haematological and
  oncological`, `Infectious disease`, `Dermatological`, `ENT and eye`, `Reproductive and obstetric`, `General and
  multisystem`.
- An empty facet matches everything.
  Within a facet the selected values are alternatives; every non-empty facet must match.
  Topics and categories compare case-insensitively.
- The app derives systems from topics; it does not store them.
  A record gets the union of its mapped systems; a topic that is already a system name maps to itself; records with no
  specific system get `General and multisystem`.
- The set editor lists every facet value with the number of records that carry it, and previews up to five matching
  cases.
  The preview carries chief complaint, broad systems and complexity only.
- A set narrows the scheduler's draw; it does not choose the case.
  The API recomputes match counts on read.
- Sets have no owner.
- Students can export one set or all sets as a bundle of filters, not record ids, so an imported set re-matches the
  local library.
  Import skips a name already in use.

### 8. Sharing a session
- The student can share the feedback of an ended session through a read-only link.
  The token is the only credential: anyone with the link can read that session.
- Sharing is idempotent; pressing share again returns the same link.
  An active session cannot be shared.
  No route revokes a link.
- The shared page calls no session route: its payload carries the session, transcript, feedback and revealed case.
  It has no developer panel and no link to the owner's other sessions.
- Because the app has one local profile, a person who opens a link on the same instance can see the diagnosis of a case
  they may not have played.

## Session flow
1. **Start a case**: the home page offers the patient-set picker and starts a case draft on `Start next case`.
   The dashboard's `Start next case` starts a draft without a set.
2. **Briefing** (`/case/:draftId`): a short scenario (setting and reason for visit), the patient's name, age, sex,
   figure and the hard time limit.
   The checklist, diagnosis and expected duration stay hidden.
   The student chooses text or voice; voice is preselected.
   `Begin conversation` creates the session, starts the clock and deletes the draft.
3. **Conversation** in the chosen mode, with a timer.
   The student may order investigations at a time cost (see Feature 5).
   The session ends when the student ends it or when the time limit is reached.
4. **End dialog**: the student may enter a suspected diagnosis and next steps as free text.
   Both are optional, but an empty field scores 0 in the session score.
5. **Feedback**: evaluation starts when a text session ends.
   A voice session waits for the transcript upload and shows a preparing state.
6. The feedback page links to the dashboard, a next case and sharing.

## Feedback

### Direct feedback (after each session)
The page has a summary screen and expandable sections:
- **First screen**: the session score with an expandable breakdown, the number of checklist findings covered, the
  duration (including test minutes), the communication-skill rows, the patient-reveal teaser and the clinical decision
  panel.
- **Clinical decision panel**: the suspected diagnosis compared with the actual diagnosis as `correct`, `partial` or
  `incorrect`, or a note that no diagnosis was entered and it counts as incorrect.
  Next steps appear with two judgements: correct (appropriate, without unnecessary or harmful steps) and complete
  (covers the key steps).
- **Moments** (expandable): what went well and what was lacking, with transcript moments.
- **Checklist** (expandable): every forgotten question and the fulfillment chart.
- **Tests** (expandable): ordered tests with results, verdicts and cost, plus missed essential tests.
- **Transcript** (expandable): the full conversation with markers.
  A deep link to a transcript moment opens this section.

The header has `Next case`, `Share` and `Dashboard`.

### Session score and decision category
The total is 0 to 100 and combines four parts:

| Part | Weight | Value |
|---|---|---|
| Communication skills | 40% | average of the scored metrics: conversation balance, empathy, goal-directedness, lay comprehensibility, time effectiveness |
| Checklist coverage | 30% | share of case and standard checklist items covered |
| Diagnosis | 15% | correct 100, partial 50, incorrect or missing 0 |
| Next steps | 15% | correctness plus completeness, each worth 50% |

- The score drops a part with no value and renormalises the remaining weights.
- Next steps value: correctness `correct` 50, `partial` 25, `incorrect` 0; completeness `complete` 50, `partial` 25,
  `incomplete` 0.
  Empty next steps score 0.
  The rubric marks a shotgun list of tests incorrect for correctness, so it scores at most 50 of the 100 next-steps
  points.
- The decision value is the average of diagnosis and next steps, 0 to 100.
  Its level is `good` at 80 or more, `mixed` at 25 to 79, and `poor` below 25.
  A correct diagnosis with a shotgun list (75) stays mixed.
- A missing diagnosis is outcome `missing` and scores like incorrect.
- Evaluation judges next steps in two decision runs (correctness and completeness).
  If either answer falls below the choice confidence threshold, or no decision model is configured, the text LLM judges
  both.
- The clinical value for spaced repetition covers coverage (30), diagnosis (15) and next steps (15), renormalised.
  Communication skills do not affect which clinical area comes next.

### Per-session metrics

All scores are 0 to 100 or `null` when the metric does not apply.
A substantive student turn has at least three words and no gibberish.

| Metric | What it measures | How it is computed |
|---|---|---|
| **Conversation balance** | Whether the student lets the patient talk enough | Voice mode only. Student share of total speaking time from utterance timestamps, with a target of 30-40%. The score starts at 100 and loses 2.5 per percentage point outside 30-40, 6 per interruption (a turn starting before the previous one ended), and 8 per student monologue over 30 s. `null` in text mode. |
| **Empathy** | Whether the student responds to the patient's emotions and concerns | Emotional patient turns are opportunities; a reply counts as addressing one when it uses a NURSE element (naming, understanding, respecting, supporting, exploring) at sufficient confidence. A turn flagged as rude, dismissive, mocking, off-topic or gibberish never counts as addressing one. Score is `addressed / opportunities * 100`. Rude or dismissive turns cost 20 each and cap the score at 60; unrelated or unintelligible turns cost 10 each and cap it at 70. Fewer than three substantive turns cap it at 30. `null` when the patient showed no emotion and no turn was flagged; with flags but no emotion it starts at 50. 0 when the evaluator fails. |
| **Goal-directedness** | Whether the questions are structured and lead to relevant findings | `0.6 * relevance + 0.2 * (100 - redundancy rate * 100) + 0.2 * structure`, minus 20 per question flagged as rude, unrelated or unintelligible. Relevance is the share of productive questions that uncovered a checklist item. Redundancy is token overlap of at least 75% (or an identical token set) with an earlier question. Structure is the share of consecutive covered findings that follow the canonical category order and contributes 0 when there are no transitions. No questions scores 10 (0 with fewer than three substantive turns). Fewer than three substantive turns cap the score at 25. |
| **Lay comprehensibility** | Whether the patient can understand the student's language | `100 - min(60, 14 * jargon terms) - max(0, average sentence words - 18) * 2.5 - min(60, 25 * gibberish words)`. Caps: 0 words scores 0; under 5 words at most 10; under 15 at most 25; under 30 at most 60; fewer than three substantive turns at most 40; any gibberish at most 50. |
| **Time effectiveness** | Whether the student finished the case in a sensible amount of time | `min(1, coverage / max(1, duration / expected)) * 100`, with duration including test penalties and expected including the cost of the record's essential tests. Fewer than three substantive turns cap it at 20. |

Fulfillment is not a scored skill.
It is the step curve of cumulative checklist coverage over session time, plotted from the student turn that uncovered
each item, with findings labelled along the curve.
It appears in the Checklist section and as a selectable line in the dashboard trends.

Each transcript marker is a strength or an improvement.
A marker is `uncertain` when the signal behind it fell below the confidence threshold.

### Evaluation and confidence
- Evaluation prefers a typed decision model (TypeSafe Jev) when one is configured.
  One request per student turn asks about tone, NURSE element, jargon and every checklist item; one per patient turn
  asks whether it was emotional; one asks for the diagnosis match; two ask for next-steps correctness and completeness.
  If the decider fails, the text LLM evaluates the session instead.
- Without a decider, the text LLM produces the same signals.
- The evaluator gates noul answers at 0.7 for true and 0.3 for false; choice answers need 0.6.
  The evaluator takes the conservative reading for a gated signal and marks it `uncertain`.
  For NURSE, a reply whose single elements are all below 0.6 still counts as responding when all elements other than
  `none` together reach 0.6; the evaluator labels it with its most likely element.
- The feedback records the evaluator that produced the signals (`jev` or `llm`) and a per-turn trace of gated decisions,
  including raw decider answers.
  The trace reveals nothing the feedback does not already show after the session.
- The feedback page does not name the evaluator.
  It marks gated transcript signals with an uncertain badge.

### Investigations in feedback
- Every ordered test appears with its result, cost, time and a verdict: `essential`, `abnormal`, `indicated`,
  `defensible` or `unnecessary`.
- A test is never unnecessary when it is essential or its stored result is abnormal.
- The evaluator judges every other ordered test against the case and the transcript up to the moment it was ordered,
  with the text LLM as fallback.
  If neither provider can judge it, the evaluator marks it `defensible` and uncertain.
- Missed tests are the record's essential tests that were not ordered, with the result they would have shown.
- The section totals the minutes spent on tests and the minutes spent on unnecessary tests.
- Investigations do not change the score formula; they act through the time penalty only.

## Long-term dashboard
On large screens the dashboard fits one screen and places the case map in the centre:
- **Tiles**: the average session score over the last 10 sessions with the change against the previous 10, the total
  session count, and recent checklist coverage with the least-asked category.
- **Case map**: every record placed by clinical similarity from its embedding, labelled by clinical area.
  The map marks played cases and colours them by decision level; dashed regions outline the focus clusters the next draw
  can come from.
  It carries topics, complexity and session outcomes, never the diagnosis field or the checklist.
- **Insights tabs**:
  - **Skills**: a radar chart of the five skills.
    Conversation skills use the recent 10-session window; time effectiveness uses all evaluated sessions.
    Averages leave out a metric with no score.
    The time-effectiveness tooltip also shows the share finished within expected time and the verdict counts.
  - **Trends**: one selectable line per skill plus fulfillment, across the recent window.
  - **Checklist gaps**: categories the student misses most often, as the share of sessions in which the category
    appeared and at least one item was covered.
    The panel shows only categories below 100%.
- **Weakest metric**: the lowest axis of the radar, with the negative transcript moments from the recent window that
  caused it, linked to their sessions.
- **Session list**: selecting a session opens its direct feedback.

The scheduler receives the same feedback data (see Case selection).

## Data model and visibility

All domain types are shared Zod schemas.

- **Session**: id, record id, persona id, generated patient name, voice id, concerns attachment, mode, status, absolute
  start and end timestamps, hard limit, suspected diagnosis, next steps, end reason (`student` or `time_limit`), and the
  stored mood.
- **Utterance**: session id, speaker (`student` or `patient`), text, and start and end milliseconds relative to the
  session start.
- **Feedback**: session id, five metric results with per-metric details, what went well, what was lacking, forgotten
  questions, diagnosis comparison, next-steps assessment, fulfillment points, transcript markers, checklist results with
  source (`case` or `standard`), duration, evaluator, session score, evaluation trace and investigations.
- **SessionView** is the only session shape the student sees.
  It carries the patient name, age, sex, briefing, mode, status, timestamps, hard limit, demeanour and penalty minutes.
  It never carries the diagnosis, checklist, expected duration or raw record.
- **DraftView** follows the same rule for a case that has not started: patient name, age, sex, briefing, hard limit and
  demeanour.
- Ordered investigations are student-visible after ordering.
  The backend never exposes unordered record results.
- After a session ends, `SessionReveal` exposes the full record except its checklist, the persona and the concerns
  attachment, including the diagnosis.
  The backend refuses the reveal while the session is active.
- Absolute session timestamps are epoch milliseconds; utterance and investigation timestamps are milliseconds relative
  to the session start.
  Feedback `durationMs` and fulfillment `tMs` follow the same relative convention.
- A developer panel shows hidden persona and record data when the backend runs with `DEV_MODE=1`.
  It is not part of the student product; a shared link never includes it.

## Patient runner

The patient runner plays the session patient from one record and one persona.

- It states only medical facts from the record.
  It answers a question about a fact not in the record vaguely or with "I don't know".
- It answers only what the student asked and never lists absent symptoms.
  Its disclosure pace depends on the number of findings and the persona's talkativeness.
- It reveals checklist findings only when the student asks, more freely with high talkativeness and more reluctantly
  with low talkativeness.
- It expresses the persona's personality, emotions and concerns.
  When the student names feelings, shows understanding, respect or support, or explores concerns, it calms down and
  opens up; cold, rushed or dismissive replies make it guarded or upset.
  Worry may appear about every other turn, and always when the student asks about worries.
- Talkative or anxious personas may add small everyday details that never contradict the record and never concern the
  complaint.
- It follows `healthLiteracy` and asks what an unexplained medical term means.
- It receives ordered tests and their results but never volunteers or interprets them.
- In voice mode the same record and persona drive the realtime session; delivery rules come from baseline emotion,
  speech style, talkativeness and personality traits.

## Not yet implemented / open
- User accounts and multi-user installs.
  The app has one local profile.
- Revocation or expiry of share links.
- Continuous full-duplex voice without push-to-talk.
- Emotional control of the synthesised voice beyond the session instructions.
- Automated tests for microphone permissions, playback and WebRTC.
  The backend runs against a realtime mock, and `pnpm e2e` exercises the voice HTTP flow with mocks.
- A bundled real-world open dataset.
  The adapter exists; the shipped library is synthetic.
- Student-facing creation or editing of cases and personas.
