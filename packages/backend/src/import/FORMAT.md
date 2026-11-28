# Case-file PDF format

Case files are text-based PDFs with one labelled section per line or block. The
importer reads the text layer, so scanned PDFs need OCR before import. Lines are
read in order; a section ends at the next known label.

```
CASE FILE
Source: cardiology-teaching-cases-2026
Age: 62
Sex: male
Complexity: high
Briefing: You are on the emergency department rotation. A 62-year-old man was brought in by ambulance with chest pain.
Chief complaint: Crushing chest pain since this morning that spreads to my left arm.
History of present illness: About three hours ago, while shovelling snow, he developed heavy central chest pain radiating to the left arm and jaw, with sweating and nausea.
Pre-existing conditions:
- Hypertension
- Type 2 diabetes mellitus
Medication:
- Metoprolol 47.5 mg once daily
- Metformin 1 g twice daily
Allergies:
- Penicillin (rash)
Family history:
- Father had a myocardial infarction at age 58
Social history:
- Retired bus mechanic
- Smokes 20 cigarettes per day
Topics: cardiology, acute chest pain, myocardial infarction
Diagnosis: Acute ST-elevation myocardial infarction
Checklist:
- [current complaint] Radiation of the pain to the left arm or jaw
- [medication] Takes metoprolol and metformin
- [allergies] Penicillin allergy with rash
```

## Labels

| Label | Required | Shape |
| --- | --- | --- |
| `CASE FILE` | no | Header line, ignored |
| `Source` | no | Text; the uploaded file name wins |
| `Age` | yes | Integer 0-130 |
| `Sex` | yes | `male`, `female`, `diverse` (`m`, `f`, `man`, `woman`, `non-binary`, `nonbinary`, `other` are accepted) |
| `Complexity` | yes | `low`, `medium`, `high` (`moderate` maps to medium) |
| `Briefing` | yes | Text shown before the session |
| `Chief complaint` | yes | Text in the patient's words |
| `History of present illness` | yes | Text (`HPI` is accepted) |
| `Pre-existing conditions` | no | Bullet list (`Past medical history` is accepted) |
| `Medication` | no | Bullet list |
| `Allergies` | no | Bullet list |
| `Family history` | no | Bullet list |
| `Social history` | no | Bullet list |
| `Topics` | yes | Comma-separated tags, lowercase. Each tag is mapped to broad organ systems through the curated map in `@app/shared` (`systemsForTopics`); an organ system name such as `cardiovascular` may also be given directly. Tags the map does not know are kept as detailed topics and logged at import. |
| `Diagnosis` | yes | Text; never shown to the student |
| `Checklist` | yes | One bullet per item, `- [category] finding` |

Scalar sections may continue over several lines; the lines are joined with a
space. List sections take one item per bullet; semicolons also separate items.
`None`, `none known`, `no known allergies`, `nil`, `n/a` and `no` produce an
empty list.

Labels are case-insensitive. Besides the labels above, the parser accepts
`Presenting complaint` and `Reason for visit` for chief complaint,
`Preexisting conditions` for pre-existing conditions, `Medications` for
medication, `Allergy` for allergies, and `Tags` for topics.

`expectedDurationMinutes` (low 8, medium 12, high 15) and `hardLimitMinutes`
(low 12, medium 18, high 23) are derived from complexity and never read from
the file. The expected duration is hidden from the student and only scores time
effectiveness; the hard limit is the visible session deadline.

## Checklist categories

Categories must be one of the canonical history categories:

- `current complaint`
- `pre-existing conditions`
- `medication`
- `allergies`
- `family history`
- `social history`
- `gynecological/reproductive`
- `review of systems`

Each parsed item gets a generated id of the form `<category>-<n>`, for example
`current-complaint-1`.

The parser also accepts `gynaecological/reproductive`, `gyn/reproductive` and
`reproductive history` for `gynecological/reproductive`, and `ros` or
`review of systems (ros)` for `review of systems`.

## Investigations

The case file has no investigation section. After parsing or extraction, the
importer asks the extractor model for the significant investigations of the
case and validates them against the fixed catalogue. Unknown ids and duplicates
are dropped. A generation failure is logged and the record imports without
investigations. `scripts/backfill-investigations.ts` writes the bundled
investigations into `seed/records.json`.

## Validation and fallback

Missing required sections, an unparseable age or sex, or a checklist item
without `[category]` fail the deterministic parser with a message such as
`Case file is missing required sections: Age, Diagnosis`. The importer then
sends the pseudonymised text to the extractor LLM role and validates the result
against `NewMedicalRecordSchema`. If the file is not a PDF at all, or has no
text layer, the HTTP route returns 400 with a clear message.

## Pseudonymisation

Before parsing, the whole text is pseudonymised:

- emails, phone numbers, insurance/patient ids
- labelled names (`Name:`, `Patient name:`) and titles followed by capitalised
  names (`Mr`, `Mrs`, `Ms`, `Miss`, `Mx`, `Dr`, `Prof`)
- labelled addresses, cities and street addresses
- full dates (replaced with `[date]`)

Placeholders are stable tokens (`[name]`, `[date]`, `[address]`, `[place]`,
`[phone]`, `[email]`, `[id]`). Age is not a direct identifier, but it is shifted
by a deterministic -2..+2 offset derived from the record content hash, and
`N-year-old` mentions are adjusted to match.

## Fixtures and CLI

Sample PDFs live in `packages/backend/fixtures/`. Regenerate them from
`packages/backend/fixtures/generate.ts` with:

```sh
pnpm --filter @app/backend exec tsx fixtures/generate.ts
```

Import files into the configured database with:

```sh
pnpm --filter @app/backend run import fixtures/case-acute-chest-pain.pdf
```
