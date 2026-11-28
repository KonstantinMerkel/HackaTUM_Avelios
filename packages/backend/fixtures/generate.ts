import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

/**
 * Generates the committed sample case files under packages/backend/fixtures.
 * Run with: pnpm --filter @app/backend exec tsx fixtures/generate.ts
 */

const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;
const MARGIN = 50;
const FONT_SIZE = 10;
const LINE_HEIGHT = 14;
const MAX_CHARS = 92;

const CASES: Array<{ file: string; text: string }> = [
  {
    file: "case-acute-chest-pain.pdf",
    text: `CASE FILE
Source: synthetic-fixture-v1
Age: 62
Sex: male
Complexity: high
Briefing: You are on the emergency department rotation. A 62-year-old man was brought in by ambulance with chest pain that started while he was shovelling snow.
Chief complaint: Crushing chest pain since this morning that spreads to my left arm.
History of present illness: About three hours ago, while shovelling snow, he developed heavy central chest pain radiating to the left arm and jaw, with sweating and nausea. The pain did not ease with rest. He used one glyceryl trinitrate spray without relief.
Pre-existing conditions:
- Hypertension
- Type 2 diabetes mellitus
- Hyperlipidaemia
Medication:
- Metoprolol 47.5 mg once daily
- Metformin 1 g twice daily
- Atorvastatin 40 mg at night
Allergies:
- Penicillin (rash)
Family history:
- Father had a myocardial infarction at age 58
Social history:
- Retired bus mechanic
- Lives with his wife
- Smokes 20 cigarettes per day for 40 years
Topics: cardiology, acute chest pain, myocardial infarction
Diagnosis: Acute ST-elevation myocardial infarction
Checklist:
- [current complaint] Radiation of the pain to the left arm or jaw
- [current complaint] Associated sweating, nausea or breathlessness
- [current complaint] Pain not relieved by rest or glyceryl trinitrate
- [pre-existing conditions] Known hypertension, diabetes and hyperlipidaemia
- [medication] Takes metoprolol, metformin and atorvastatin
- [allergies] Penicillin allergy with rash
- [family history] Father had a myocardial infarction at 58
- [social history] Current smoker with about 40 pack-years
- [social history] Alcohol intake and living situation
- [review of systems] No recent fever or productive cough
`,
  },
  {
    file: "case-asthma-exacerbation.pdf",
    text: `CASE FILE
Source: synthetic-fixture-v1
Age: 24
Sex: female
Complexity: low
Briefing: A 24-year-old student comes to the practice after a week of night-time wheeze following a cold.
Chief complaint: I keep wheezing at night and my inhaler is not helping enough.
History of present illness: After a cold last week she developed nightly wheeze and a dry cough that wakes her twice a night. She has used her salbutamol inhaler more often than usual and feels tight in the chest, but can still speak in full sentences. Symptoms began on 15.04.2026.
Pre-existing conditions:
- Mild asthma since childhood
- Allergic rhinitis
Medication:
- Salbutamol inhaler as needed
Allergies:
- Grass pollen
- Cat dander
Family history:
- Mother has asthma
Social history:
- University student
- Non-smoker
- Shares a flat with a cat
Topics: pulmonology, wheeze, asthma
Diagnosis: Mild acute asthma exacerbation triggered by a viral infection
Checklist:
- [current complaint] Night-time wheeze and cough after a viral infection
- [current complaint] Increased reliever inhaler use
- [current complaint] Ability to speak in full sentences
- [pre-existing conditions] Known asthma and allergic rhinitis
- [medication] Only a reliever inhaler, no regular preventer
- [allergies] Pollen and cat allergy
- [family history] Mother has asthma
- [social history] Exposure to a cat at home and smoking status
`,
  },
  {
    file: "case-ectopic-pregnancy.pdf",
    text: `CASE FILE
Source: synthetic-fixture-v1
Age: 27
Sex: female
Complexity: high
Briefing: A 27-year-old woman is brought to the emergency department with sudden left lower abdominal pain, dizziness and seven weeks of amenorrhoea.
Chief complaint: I have sharp lower abdominal pain and I missed my period.
History of present illness: She has missed her period for seven weeks and has had light vaginal spotting for two days. This morning she developed sudden sharp pain in the left lower abdomen with dizziness and shoulder-tip pain. She feels nauseated and nearly fainted in the bathroom.
Pre-existing conditions:
- None known
Medication:
- None
Allergies:
- None known
Family history:
- No relevant family history
Social history:
- Primary school teacher
- Lives with her boyfriend
- Non-smoker
Topics: gynecology, acute abdominal pain, pregnancy
Diagnosis: Ruptured ectopic pregnancy
Checklist:
- [current complaint] Sudden severe unilateral lower abdominal pain
- [current complaint] Dizziness, fainting or shoulder-tip pain
- [gynecological/reproductive] Last menstrual period and seven weeks of amenorrhoea
- [gynecological/reproductive] Vaginal spotting or bleeding
- [gynecological/reproductive] Pregnancy test result and contraception use
- [gynecological/reproductive] Previous ectopic pregnancy or pelvic infection
- [pre-existing conditions] Known gynecological conditions or surgery
- [medication] Current medication and anticoagulant use
- [allergies] No known allergies
- [social history] Sexual history and living situation
- [review of systems] Nausea, vomiting or bowel changes
- [review of systems] Fever or urinary symptoms
`,
  },
];

function wrapLine(line: string, maxChars: number): string[] {
  if (line.length <= maxChars) {
    return [line];
  }

  const lines: string[] = [];
  let current = "";

  for (const word of line.split(" ")) {
    if (current.length === 0) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }

  if (current.length > 0) {
    lines.push(current);
  }

  return lines;
}

async function renderCase(file: string, text: string): Promise<void> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  let page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  let y = PAGE_HEIGHT - MARGIN;

  for (const rawLine of text.split("\n")) {
    for (const line of wrapLine(rawLine, MAX_CHARS)) {
      if (y < MARGIN) {
        page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
        y = PAGE_HEIGHT - MARGIN;
      }

      page.drawText(line, {
        x: MARGIN,
        y,
        size: FONT_SIZE,
        font,
        color: rgb(0.1, 0.1, 0.1),
      });
      y -= LINE_HEIGHT;
    }
  }

  const bytes = await pdf.save();
  const target = fileURLToPath(new URL(file, import.meta.url));
  await writeFile(target, bytes);
  console.log(`Wrote ${target}`);
}

async function main(): Promise<void> {
  await mkdir(fileURLToPath(new URL(".", import.meta.url)), { recursive: true });

  for (const entry of CASES) {
    await renderCase(entry.file, entry.text);
  }
}

await main();
