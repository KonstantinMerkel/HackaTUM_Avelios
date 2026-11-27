## Problem:
Medical students must practise with real world simulated-patient actors. However, there are too many students and not enough actors. There is no way to train as much as they want, whenever they want.

## Language:
Everything in english (UI, patients, feedback, code, docs).

## Idea:
An Anki-like web app for medical students to train real-world patient conversations (history taking / anamnesis) with simulated patients.

## Data Sources:
The best way to achieve realistic simulated patients in our digital webapp is to use actual synthesized/pseudonymised patient medical historys from existing sources, such that digital patient personas can be generated based on real-world patient data.

## Patient Decks and Patient generation:
Just like Anki decks, we want to support creating patient decks to practise with. These can be shared and collaborated upon, such that e.g. a professor/chair/students of a university can generate their own specific decks and publish them for other med students to practise. In general, each conversation with a patient must be unique, no two patient personas should be the same. Thus, we want to gather the main information from real patient medical records, but have different personas for each run.

## Patient-definiton (first draft)
```json
{
"personanlity-traits": [String],
"vorerkrankungen": [String],
"sex": "Male"|"Female"|"Diverse",
"medicamentation": [String],
...,
"problem": String,
}
```

## Features

### 1. Low-latency voice mode
- Students talk to the simulated patient by voice, like a real conversation.
 - Qrock for fast token streaming
 - Natural text-to-speach with emotions according to patient specification

### 2. Case creation from open anamnesis data
- Open anamesis data as basis for new patients;
- personal anamesis data uploadble by prof

### 3. Dynamic profile generation / choices
- From database with previous attempts a new one is generated or searched from the patients DB, that way no learnable case repeat but the weak areas are covered overporportionally

### 4. Anki-like training loop
- Cases work like cards in a deck; after each session the student gets a score per skill (see dashboards).
- Spaced repetition: skills where the student scored weakly come back sooner. Cases are not repeated. 

### 5. Timer for time management (see dashboards)


### 5. Session flow
1. (optional) Briefing: a short scenario (setting, reason for visit). The checklist stays hidden.
2. Conversation in voice or text mode, ended by the student or by a time limit.
3. Optional: the student enters a suspected diagnosis or summary.
4. Feedback: on the last case.
5. Go to overview (dashboards) or next case

### 6. Dashboards showing graphs → easy to see problem areas
- A per-session dashboard right after each conversation.
- A long-term dashboard with trends across all sessions (see below).
- Problem areas stand out: the weakest metric is highlighted and linked to the transcript moments that caused it.

## Feedback dashboards

### Per-session metrics

| Metric | What it measures | How it is computed (first idea) | Visualization |
|---|---|---|---|
| **Speaking share** | How much the student talks compared to the patient | Speaking time per speaker from utterance timestamps; also counts interruptions and long monologues | Donut (student vs. patient) plus a timeline bar of who spoke when |
| **Empathy estimate** | Whether the student responds to the patient's emotions and concerns | An LLM rates the student's replies at emotional moments (e.g. using the NURSE scheme: Naming, Understanding, Respecting, Supporting, Exploring); missed opportunities are flagged | Score 0–100, plus markers on the transcript |
| **Goal-directedness** | Whether the questions are structured and lead to relevant findings | Share of questions that uncover checklist items, redundant/repeated questions, and how well the order follows a standard history structure | Score 0–100, plus a list of redundant questions |
| **Lay comprehensibility** | Whether the patient can understand the student's language | Detects medical jargon not explained in plain words, measures sentence length and readability | Score 0–100, plus flagged terms with plain-language alternatives |
| **Fulfillment graph** | When the student found what | Cumulative percentage of checklist findings uncovered, plotted over session time | Step-line chart (x: time, y: % of checklist), each step labelled with the finding; missed findings listed below |

The fulfillment graph can be overlaid with the student's previous attempts at the same case and with a reference curve (e.g. the average or best attempt) to show progress and efficiency.

### Long-term overview
- A radar chart of the four skill scores (speaking share, empathy, goal-directedness, lay comprehensibility), averaged over recent sessions.
- A trend line per metric across sessions.
- Checklist categories the student misses most often (e.g. "medication asked about in only 40% of sessions").
- The weak areas found here feed back into the spaced-repetition scheduling (Feature 4).

## Patient Runner

The patient runner answers the student's questions.
- It sticks to the given dataset of illnesses, emotions, and talkativeness.
- It tracks how long the conversation lasts.
- It tracks speaking time between patient and student.
- It responds within a few seconds.
