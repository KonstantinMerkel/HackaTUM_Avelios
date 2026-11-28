## Problem
Medical students must practise with real-world simulated-patient actors. However, there are too many students and not enough actors. There is no way to train as much as they want, whenever they want.

## Language
Everything in English (UI, patients, feedback, code, docs).

## Idea
An Anki-like web app for medical students to train real-world patient conversations (history taking / anamnesis) with simulated patients.

## Data sources
Realistic simulated patients are built from real-world patient data: synthesized or pseudonymised medical histories from existing open datasets, and anamnesis documents imported as PDFs (e.g. case files provided by a professor). All imported data is pseudonymised during import, before it is stored.

## Patient database
- The app ships with a large pre-created database of medical records and personas. Students do not create or edit patients themselves.
- Records and personas can be added or removed through the import pipeline (open datasets, PDF import) and by maintainers, not through the student UI.
- No duplicates: a record or persona that already exists in the database is not stored a second time on import.
- Records and personas are reused across sessions. What must be unique is the combination: a student never gets the same record and persona pair twice.
- There are no user accounts yet. Session history belongs to a single local student profile.

## Patient model

A simulated patient is not stored as one object. It is the combination of two independent parts:

- **Medical record**: *what* is wrong with the patient. Holds every medically relevant fact, the diagnosis, and the checklist the student is graded against.
- **Persona**: *how* the patient talks. Personality, emotions, talkativeness and speech style. Contains no medical facts.

Any persona can be combined with any medical record. The patient runner is always given exactly one medical record and one persona for a session. The same medical record played by a different persona is a different conversation, so the number of possible patients is records x personas.

### Medical record

```json
{
  "id": "string",
  "source": "string",                // dataset or PDF the record was imported from
  "age": 0,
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

- Age and sex live in the medical record because they are medically relevant.
- `checklist` holds the case-specific findings the student is expected to uncover. `category` follows the standard history structure (e.g. "current complaint", "medication", "allergies", "family history", "social history").
- `topics` are the underlying patterns that spaced repetition schedules (see Feature 3).

### Standard history checklist
In addition to the case-specific checklist, every session is graded against a standard checklist of questions that belong in every history, filtered by the record's demographics. Examples:
- allergies, current medication, pre-existing conditions, family history, smoking and alcohol (everyone)
- contraceptive pill and possible pregnancy (female patients of childbearing age)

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

- A persona has no age, sex, name or medical content. These come from the record or are generated per session.

### Combining a record and a persona

At session start the backend builds the session patient:

1. Pick a medical record, weighted by the student's weak topics and skills (see Feature 3).
2. Pick a persona so that the record and persona pair is new for this student.
3. Generate per-session details that depend on both: name, voice (matching the record's age and sex), and how the persona's concerns attach to the complaint.
4. Hand both parts to the patient runner. The runner may only state medical facts from the record and must stay in the behaviour described by the persona.

## Features

### 1. Real-time voice mode
- Students talk to the simulated patient by voice, like a real conversation.
- Goal: real-time conversation (answers start in well under a second, interruptions possible).
- Fallback: turn-based voice with answers within a few seconds.
- Groq for fast token streaming.
- Natural text-to-speech with emotions according to the persona and the current state of the conversation.
- A text mode is available as an alternative to voice.

### 2. Case import
- Open anamnesis datasets as the basis for medical records.
- Anamnesis PDFs can be imported and turned into medical records.
- Imported data is pseudonymised and deduplicated (see Patient database).

### 3. Training loop and case selection
- After each session the student gets a score per skill (see Feedback).
- Spaced repetition works on underlying patterns, not on concrete records or personas: weak skills, often-missed checklist categories, and topics the student struggled with come back sooner.
- For the next session a record is picked from the database that covers these weak patterns disproportionately often, combined with a persona the student has not seen with that record. Concrete conversations are never repeated, so cases cannot be memorised.
- Selection is latent: records and personas are embedded locally, weak topics and categories become points in the record embedding space, and the draw favours a weighted cluster while staying unlike the recently played records. A share of draws explores instead, and records played in the last few sessions are strongly discouraged. Without stored embeddings the selection falls back to the plain pattern-weighted draw.
- The dashboard case map shows every record placed by clinical similarity, marks played cases and outlines the focus areas the next draw can come from. It never reveals diagnoses or checklists.

### 4. Timer and time effectiveness
- A timer is visible to the student during the conversation. It shows the elapsed time and the time remaining until the hard limit, and warns the student as the limit approaches.
- Each record has an expected duration and a hard time limit, both derived from its complexity. The expected duration is hidden from the student and is only used for scoring.
- The session ends when the student ends it or when the hard time limit is reached.
- Time effectiveness measures checklist coverage per time. Time is normalised by the hidden expected duration, so the reference line reaches 100% coverage exactly at the expected duration (slope 1). The score is `min(1, coverage / max(1, duration / expected)) * 100`: ending early scores the coverage reached, running over divides coverage by the overrun factor, and a hard-limit end uses the same formula. Fewer than three substantive student turns cap the score at 20.
- Later: weight by checklist items covered within the time.

### 5. Dashboards
- Direct feedback right after each conversation.
- A long-term dashboard with trends across all sessions, where any past session can be selected and opened.
- Problem areas stand out: the weakest metric is highlighted and linked to the transcript moments that caused it.

### 6. Investigations (tests and examinations)
- During a session the student can order investigations from a fixed catalogue of 30 tests in five groups: vital signs, physical examination, bedside tests, laboratory and imaging. There is no free-text ordering, so the catalogue never hints at what a case contains.
- Text mode: typing `/` in the chat input, or sending `/test <query>` (alias `/exam <query>`), opens the investigation overlay pre-filtered by the query. Voice mode: `T` opens the same overlay.
- The overlay lists every test with its time cost. Ordering a test reveals its result in the overlay. Afterwards the result stays visible: as a marked entry in the conversation timeline in text mode, and in voice mode as a line added to the student's notes pad, which the student can edit like any other note. Ordering the same test again shows the first result and costs nothing.
- **Time penalty**: every test has a fixed cost in virtual minutes (vital signs 1, physical examinations 1-2, bedside tests 1-3, laboratory 3-4, imaging 4-8). The cost is added to the session clock: the timer shows real time plus penalties, the hard limit is reached earlier, and the scored duration includes the penalties. A test whose cost exceeds the remaining time is greyed out and cannot be ordered at all; the backend refuses it too.
- **Results**: a record stores the significant investigations of its case: each entry names a catalogue test, its result text, whether the result is abnormal, and whether the test is essential for the case. Every other test returns a filler. Laboratory fillers are "Normal", "Slightly elevated" or "Slightly low", picked deterministically per session and test (about 80% normal), so a slight deviation is no hint. Fillers for examinations, bedside tests and imaging are the test's normal finding (for example "Unremarkable").
- The patient knows which tests were done and their results, but only talks about a result after the student has explained it and never volunteers or interprets one. In voice mode the realtime instructions are updated when a test is ordered.
- Essential tests count toward the hidden expected duration (expected duration plus the cost of the record's essential tests), so ordering what the case needs does not lower time effectiveness; extra tests do. The hard limit does not grow.
- **Push-to-talk**: voice mode is push-to-talk. The student holds `S` (or the on-screen talk button) to speak, and the patient answers on release. Pressing while the patient speaks interrupts it. `S` is ignored while the overlay or the end dialog is open.

## Session flow
1. (optional) Briefing: a short scenario (setting, reason for visit). The checklist stays hidden.
2. Conversation in voice or text mode, with a visible timer. The student may order investigations at a time cost (see Feature 6). Ended by the student or by the time limit.
3. Optional: the student enters a suspected diagnosis or summary.
4. Direct feedback on this session (see Feedback).
5. Go to the long-term dashboard or start the next case.

## Feedback

### Direct feedback (after each session)
- **What went well**: the metrics where the student scored well, with example transcript moments.
- **What was lacking**: the weakest metrics, with the transcript moments that caused them.
- **Forgotten questions**: every case-specific and standard checklist item that was not asked about (e.g. "allergies not asked", "contraceptive pill not asked").
- **Diagnosis**: the student's suspected diagnosis compared with the record's diagnosis (only if one was entered).
- **Fulfillment graph** for this session.
- **Investigations**: every ordered test with its result, cost and time, judged as essential, abnormal finding, indicated, defensible or unnecessary, plus the **missed tests**: essential tests of the case that were not ordered, with the result they would have shown. A test is never unnecessary when it is essential or its stored result is abnormal. Every other ordered test is judged by the decision model (Jev) against the case and the transcript up to the moment it was ordered, with the text LLM as the fallback. Investigations do not change the session score formula; they act through the time penalty only.

### Per-session metrics

| Metric | What it measures | How it is computed (first idea) | Visualization |
|---|---|---|---|
| **Conversation balance** | Whether the student lets the patient talk enough | Speaking time per speaker from utterance timestamps, compared with a target share for the student; also counts interruptions and long monologues. Voice mode only, hidden in text mode. | Score 0-100, donut (student vs. patient) and a timeline bar of who spoke when |
| **Empathy** | Whether the student responds to the patient's emotions and concerns | An LLM rates the student's replies at emotional moments (e.g. using the NURSE scheme: Naming, Understanding, Respecting, Supporting, Exploring); missed opportunities are flagged | Score 0-100, plus markers on the transcript |
| **Goal-directedness** | Whether the questions are structured and lead to relevant findings | Share of questions that uncover checklist items, redundant or repeated questions, and how well the order follows a standard history structure | Score 0-100, plus a list of redundant questions |
| **Lay comprehensibility** | Whether the patient can understand the student's language | Detects medical jargon not explained in plain words, measures sentence length and readability | Score 0-100, plus flagged terms with plain-language alternatives |
| **Time effectiveness** | Whether the student finished the case in a sensible amount of time | Checklist coverage per normalised time: `min(1, coverage / max(1, duration / expected)) * 100`, the same for a hard-limit end; fewer than three substantive turns cap at 20 | Score 0-100, plus a plain-language verdict, the coverage and the actual duration |
| **Fulfillment** | When the student found what | Cumulative percentage of checklist items uncovered, plotted over session time (message timestamps in text mode) | Step-line chart (x: time, y: % of checklist), each step labelled with the finding; missed items listed below |

### Long-term dashboard
- A radar chart of the skill scores (conversation balance, empathy, goal-directedness, lay comprehensibility, time effectiveness). Conversation balance only includes voice sessions; empathy only includes sessions where the patient showed emotion or a turn was flagged as rude, dismissive or unrelated.
- The radar uses recent-window averages for the conversation skills, while the time effectiveness axis covers all evaluated sessions. Its tooltip shows the average score, the share finished within the expected duration, and the counts per verdict.
- A trend line per metric across sessions, including fulfillment.
- A case map of every record, placed by embedding similarity, with played cases marked and the scheduler's focus areas outlined.
- Checklist categories the student misses most often (e.g. "medication asked about in only 40% of sessions").
- A session list: selecting a session opens its direct feedback, including its fulfillment graph.
- The weak areas found here feed the spaced-repetition scheduling (Feature 3).

## Patient runner

The patient runner plays the session patient. It is given exactly one medical record and one persona.
- It only states medical facts contained in the medical record. Facts not in the record are answered vaguely or with "I don't know", never invented in a way that changes the case.
- It reveals checklist findings only when the student asks for them (more freely with high talkativeness, more reluctantly with low).
- It expresses the persona's personality, emotions and concerns, and reacts to how the student treats it (e.g. calms down when empathy is shown).
- It adapts to the student's language according to `healthLiteracy` (asks back on unexplained jargon).
- It answers in real time in voice mode, with a few seconds as the fallback (see Feature 1).
