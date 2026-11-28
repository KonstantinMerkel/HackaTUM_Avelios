#!/usr/bin/env node
/**
 * End-to-end check for Colloquium Medicum.
 *
 * Starts the API and web app against a fresh temporary SQLite database in mock
 * LLM mode, imports a fixture case, runs three training sessions, and verifies
 * feedback, the dashboard, deep links and pair uniqueness. Evaluation runs
 * through the decision mock so the Jev path is exercised, then a separate
 * short-lived API process scores one session through the text LLM mock. It
 * drives the real UI through agent-browser when a browser can launch; otherwise
 * it falls back to the same flow over HTTP and reports why.
 *
 * Usage: pnpm e2e
 * Options (env):
 *   E2E_MODE=api          skip the browser and use HTTP only
 *   E2E_KEEP=1            keep the temporary database and logs
 *   E2E_HEADFUL=1         show the browser window
 */

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const root = path.resolve(import.meta.dirname, "..");
const shotsDir = path.join(root, ".e2e");
const sessionName = `e2e-${process.pid}`;
const useBrowser = process.env.E2E_MODE !== "api";

function log(message) {
  console.log(`[e2e] ${message}`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function poll(check, label, timeoutMs = 20_000, intervalMs = 250) {
  const started = Date.now();
  let lastError;

  while (Date.now() - started < timeoutMs) {
    try {
      if (await check()) {
        return;
      }
    } catch (error) {
      lastError = error;
    }

    await sleep(intervalMs);
  }

  const suffix = lastError instanceof Error ? `: ${lastError.message}` : "";
  throw new Error(`Timed out waiting for ${label}${suffix}`);
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => resolve(address.port));
    });
  });
}

function findChrome() {
  const candidates = [process.env.AGENT_BROWSER_EXECUTABLE_PATH];

  const agentBrowserRoot = path.join(homedir(), ".agent-browser", "browsers");

  if (existsSync(agentBrowserRoot)) {
    const versions = readdirSync(agentBrowserRoot)
      .filter((entry) => entry.startsWith("chrome-"))
      .sort()
      .reverse();

    for (const version of versions) {
      candidates.push(path.join(agentBrowserRoot, version, "chrome"));
    }
  }

  const playwrightRoot = path.join(homedir(), ".cache", "ms-playwright");

  if (existsSync(playwrightRoot)) {
    const versions = readdirSync(playwrightRoot)
      .filter((entry) => entry.startsWith("chromium-"))
      .sort()
      .reverse();

    for (const version of versions) {
      candidates.push(path.join(playwrightRoot, version, "chrome-linux64", "chrome"));
      candidates.push(path.join(playwrightRoot, version, "chrome-linux", "chrome"));
    }
  }

  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) {
      return candidate;
    }
  }

  return undefined;
}

function startProcess(name, args, env, logDir) {
  const logPath = path.join(logDir, `${name}.log`);
  const logFd = openSync(logPath, "a");
  const child = spawn("pnpm", args, {
    cwd: root,
    env,
    detached: true,
    stdio: ["ignore", logFd, logFd],
  });

  return { child, logPath };
}

function stopProcess(entry) {
  if (!entry?.child || entry.child.exitCode !== null) {
    return;
  }

  try {
    process.kill(-entry.child.pid, "SIGTERM");
  } catch {
    return;
  }

  const deadline = Date.now() + 5_000;

  while (entry.child.exitCode === null && Date.now() < deadline) {
    // Busy-wait briefly; the caller runs at the end of the script.
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
  }

  if (entry.child.exitCode === null) {
    try {
      process.kill(-entry.child.pid, "SIGKILL");
    } catch {
      // Already gone.
    }
  }
}

async function readJson(response, label) {
  const text = await response.text();

  if (!response.ok) {
    throw new Error(`${label} failed with ${response.status}: ${text.slice(0, 400)}`);
  }

  return JSON.parse(text);
}

async function main() {
  mkdirSync(shotsDir, { recursive: true });

  const dataDir = path.join(tmpdir(), `colloquium-e2e-${Date.now()}`);
  mkdirSync(dataDir, { recursive: true });
  const databasePath = path.join(dataDir, "app.db");

  const backendPort = await freePort();
  let webPort = await freePort();

  while (webPort === backendPort) {
    webPort = await freePort();
  }

  const apiBase = `http://127.0.0.1:${backendPort}`;
  const webBase = `http://127.0.0.1:${webPort}`;

  const env = {
    ...process.env,
    PORT: String(backendPort),
    DATABASE_URL: databasePath,
    LLM_MOCK: "1",
    DECISION_MOCK: "1",
    REALTIME_MOCK: "1",
    EMBEDDINGS: process.env.EMBEDDINGS ?? "hash",
    GROQ_API_KEY: "",
    TYPESAFE_API_KEY: "",
    VITE_API_PROXY_TARGET: apiBase,
    AGENT_BROWSER_SESSION: sessionName,
  };

  if (process.platform === "linux" && !process.env.AGENT_BROWSER_ARGS) {
    env.AGENT_BROWSER_ARGS = "--no-sandbox\n--disable-dev-shm-usage";
  }

  if (process.env.E2E_HEADFUL === "1") {
    env.AGENT_BROWSER_HEADED = "1";
  }

  log(`database: ${databasePath}`);
  log(`api: ${apiBase} / web: ${webBase}`);

  log("building @app/shared");
  const build = spawnSync("pnpm", ["--filter", "@app/shared", "build"], {
    cwd: root,
    env,
    encoding: "utf8",
  });

  if (build.status !== 0) {
    throw new Error(`shared build failed:\n${build.stdout}\n${build.stderr}`);
  }

  const backend = startProcess(
    "backend",
    ["--filter", "@app/backend", "exec", "tsx", "src/index.ts"],
    env,
    dataDir,
  );
  const web = startProcess(
    "web",
    [
      "--filter",
      "@app/web",
      "exec",
      "vite",
      "--host",
      "127.0.0.1",
      "--port",
      String(webPort),
      "--strictPort",
      "--bypass-lock",
    ],
    env,
    dataDir,
  );

  let browserUsed = false;
  let db;
  let failure;

  try {
    await poll(
      async () => {
        try {
          const response = await fetch(`${apiBase}/api/health`);
          return response.ok;
        } catch {
          return false;
        }
      },
      "the API to start",
      60_000,
    );
    log("api is healthy");

    await poll(
      async () => {
        try {
          const response = await fetch(webBase);
          return response.ok;
        } catch {
          return false;
        }
      },
      "the web app to start",
      60_000,
    );
    log("web app is serving");

    const stats = await readJson(await fetch(`${apiBase}/api/import/stats`), "import stats");
    assert.equal(stats.records, 102, "seeded record count");
    assert.equal(stats.personas, 30, "seeded persona count");
    log(`seed verified: ${stats.records} records, ${stats.personas} personas`);

    const fixture = path.join(root, "packages/backend/fixtures/case-acute-chest-pain.pdf");
    const form = new FormData();
    form.append("file", new Blob([readFileSync(fixture)], { type: "application/pdf" }), path.basename(fixture));
    const importResponse = await fetch(`${apiBase}/api/import/pdf`, { method: "POST", body: form });
    const importResult = await readJson(importResponse, "PDF import");
    assert.ok(["created", "duplicate"].includes(importResult.status), "PDF import status");
    const afterImport = await readJson(await fetch(`${apiBase}/api/import/stats`), "import stats");
    assert.equal(afterImport.records, 103, "record count after PDF import");
    log(`fixture PDF imported: ${importResult.status}`);

    db = new DatabaseSync(databasePath, { readOnly: true, timeout: 5000 });

    const useBrowserNow = useBrowser && Boolean(findChrome()) && Boolean(process.env.PATH);

    if (useBrowserNow) {
      browserUsed = await runBrowserFlow({
        webBase,
        apiBase,
        db,
        env,
      });
    }

    if (!browserUsed) {
      log("running API-level flow");
      await runApiFlow({ apiBase, db });
    }

    await verifyVoiceFlow({ apiBase });
    await verifyDraftFlow({ apiBase });
    await verifyInvestigationFlow({ apiBase, db, databasePath });

    await verifyTimeLimit({ apiBase, databasePath });
    verifyPairs(db, browserUsed);
    await verifySessionViews({ apiBase, db });

    const dashboard = await readJson(await fetch(`${apiBase}/api/dashboard`), "dashboard");
    assert.ok(dashboard.sessionCount >= 3, "dashboard session count");
    assert.equal(dashboard.radar.length, 5, "radar has five metrics");
    assert.ok(dashboard.trend.length >= 3, "trend has three sessions");
    assert.ok(dashboard.weakestMetric, "dashboard has a weakest metric");
    assert.ok(dashboard.sessions.length >= 3, "dashboard lists sessions");
    log(
      `dashboard verified: ${dashboard.sessionCount} sessions, weakest ${dashboard.weakestMetric.key}`,
    );

    // Every scored session carries an outcome; the time-limit session had no
    // chance to enter a diagnosis, so at least one outcome is "missing".
    const scored = dashboard.sessions.filter((session) => session.overallScore !== null);
    assert.ok(scored.every((session) => session.outcome !== null), "scored sessions have an outcome");
    assert.ok(scored.some((session) => session.outcome === "missing"), "a session without diagnosis is missing");
    log(`session outcomes verified: ${scored.map((session) => session.outcome).join(", ")}`);

    const caseMap = await readJson(await fetch(`${apiBase}/api/dashboard/case-map`), "case map");
    const recordCount = db.prepare("SELECT count(*) AS n FROM records").get().n;
    assert.equal(caseMap.points.length, recordCount, "case map shows every record");
    // A record can be replayed with another persona, so count sessions, not records.
    assert.ok(
      caseMap.points.reduce((sum, point) => sum + point.sessions.length, 0) >= 3,
      "case map marks played sessions",
    );
    const caseMapJson = JSON.stringify(caseMap);
    for (const row of db.prepare("SELECT diagnosis FROM records").all()) {
      assert.ok(!caseMapJson.includes(row.diagnosis), `case map leaks diagnosis: ${row.diagnosis}`);
    }
    const mapOutcomes = caseMap.points.flatMap((point) => point.sessions.map((session) => session.outcome));
    assert.ok(mapOutcomes.filter((outcome) => outcome !== null).length >= 3, "case map shows session outcomes");
    log(`case map verified: ${caseMap.points.length} records, mode ${caseMap.mode}, ${caseMap.focus.length} focus areas`);

    await verifyLlmFallback({ env, dataDir });

    if (!process.env.E2E_KEEP) {
      db.close();
      rmSync(dataDir, { recursive: true, force: true });
      db = undefined;
    }

    log(`PASS (${browserUsed ? "browser" : "api"} flow)`);

    if (browserUsed) {
      log(`screenshots: ${path.relative(root, shotsDir)}/`);
    }
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    if (db) {
      try {
        db.close();
      } catch {
        // Ignore.
      }
    }

    if (browserUsed || useBrowser) {
      spawnSync("agent-browser", ["--session", sessionName, "close"], {
        env,
        encoding: "utf8",
      });
    }

    stopProcess(web);
    stopProcess(backend);

    if (failure && !process.env.E2E_KEEP) {
      const logText = ["backend", "web"]
        .map((name) => {
          const logPath = path.join(dataDir, `${name}.log`);
          const content = existsSync(logPath) ? readFileSync(logPath, "utf8") : "";
          return `----- ${name} -----\n${content.slice(-6_000)}`;
        })
        .join("\n");

      writeFileSync(path.join(shotsDir, "last-failure.log"), logText);
      log(`server logs: ${path.relative(root, path.join(shotsDir, "last-failure.log"))}`);
    }

    if (!process.env.E2E_KEEP) {
      rmSync(dataDir, { recursive: true, force: true });
    }
  }
}

async function runApiFlow({ apiBase, db }) {
  for (let round = 1; round <= 3; round += 1) {
    const startResponse = await fetch(`${apiBase}/api/sessions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "text" }),
    });
    const view = await readJson(startResponse, "start session");
    assert.equal(view.status, "active", "started session is active");
    log(`session ${round}: ${view.patientName}, ${view.age}, limit ${view.hardLimitMinutes} min`);

    await assertSessionViewIsHidden(apiBase, db, view);

    const questions =
      round === 1
        ? [
            "Hello",
            "Can you tell me when this started?",
            "What medication do you take?",
            "Do you have any allergies?",
            "Is there any family history of this?",
            "Do you smoke or drink alcohol?",
            "That sounds difficult. Can you tell me how you feel about it?",
            "Do you have any dyspnea at rest?",
          ]
        : [
            "Hello",
            "Can you tell me when this started?",
            "What medication do you take?",
            "Do you have any allergies?",
            "That sounds difficult. How are you feeling about it?",
          ];

    for (const question of questions) {
      const reply = await apiAsk(apiBase, view.id, question);
      assert.ok(reply.trim().length > 0, `patient reply to "${question}"`);
    }

    const endResponse = await fetch(`${apiBase}/api/sessions/${view.id}/end`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        suspectedDiagnosis: "Acute exacerbation of COPD",
        nextSteps: "Pulse oximetry, blood gas and chest X-ray",
      }),
    });
    const ended = await readJson(endResponse, "end session");
    assert.equal(ended.status, "ended", "session ended");

    await verifyFeedback(apiBase, view.id, { expectedEvaluator: "jev" });
  }
}

/**
 * Exercises the voice backend over HTTP with the deterministic realtime mock:
 * SDP exchange, pending feedback, the whole-call upload and the merged
 * transcript. Browser audio itself is not covered here.
 */
async function verifyVoiceFlow({ apiBase }) {
  const startResponse = await fetch(`${apiBase}/api/sessions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mode: "voice" }),
  });
  const view = await readJson(startResponse, "start voice session");
  assert.equal(view.status, "active", "voice session is active");
  assert.equal(view.mode, "voice", "session view exposes voice mode");

  const sdpResponse = await fetch(`${apiBase}/api/sessions/${view.id}/voice/call`, {
    method: "POST",
    headers: { "content-type": "application/sdp" },
    body: "v=0\r\no=- 0 0 IN IP4 127.0.0.1\r\ns=e2e-offer\r\nt=0 0\r\n",
  });
  assert.equal(sdpResponse.status, 200, "voice call accepted");
  assert.match(sdpResponse.headers.get("content-type") ?? "", /application\/sdp/);
  assert.ok((await sdpResponse.text()).startsWith("v=0"), "SDP answer returned");

  const endResponse = await fetch(`${apiBase}/api/sessions/${view.id}/end`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ suspectedDiagnosis: "Acute myocardial infarction" }),
  });
  assert.equal((await readJson(endResponse, "end voice session")).status, "ended");

  const pending = await fetch(`${apiBase}/api/sessions/${view.id}/feedback`);
  assert.equal(pending.status, 202, "feedback is pending until the audio arrives");
  assert.deepEqual(await pending.json(), { status: "pending" });

  const audioForm = new FormData();
  audioForm.set(
    "file",
    new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])], { type: "audio/webm" }),
    "student.webm",
  );
  const uploadResponse = await fetch(
    `${apiBase}/api/sessions/${view.id}/voice/audio?offsetMs=0`,
    { method: "POST", body: audioForm },
  );
  const uploaded = await readJson(uploadResponse, "voice audio upload");
  assert.equal(uploaded.ok, true, "voice audio accepted");
  assert.ok(uploaded.utterances >= 1, "transcribed student utterances");

  await verifyFeedback(apiBase, view.id, {
    expectDiagnosis: false,
    expectedEvaluator: "jev",
  });

  const detail = await readJson(
    await fetch(`${apiBase}/api/sessions/${view.id}`),
    "voice session detail",
  );
  const studentTurns = detail.utterances.filter((utterance) => utterance.speaker === "student");
  const patientTurns = detail.utterances.filter((utterance) => utterance.speaker === "patient");

  assert.ok(studentTurns.length >= 1, "voice transcript has student turns");
  assert.ok(
    studentTurns.every((utterance) => utterance.text.trim().length > 0),
    "student turns are non-empty",
  );
  assert.equal(patientTurns.length, 0, "no patient turns were mocked");
  log("voice flow verified: SDP, pending feedback, student transcript, feedback");
}

async function verifyDraftFlow({ apiBase }) {
  const draftStartedAt = Date.now();
  const draftResponse = await fetch(`${apiBase}/api/drafts`, { method: "POST" });
  const draft = await readJson(draftResponse, "create draft");
  assert.equal(draftResponse.status, 201, "draft created");
  assert.ok(draft.id, "draft id");
  assert.ok(draft.briefing, "draft briefing");

  const draftJson = JSON.stringify(draft);
  for (const hidden of ["diagnosis", "checklist", "expectedDurationMinutes"]) {
    assert.ok(!draftJson.includes(hidden), `draft view does not expose ${hidden}`);
  }

  const fetched = await readJson(
    await fetch(`${apiBase}/api/drafts/${draft.id}`),
    "fetch draft",
  );
  assert.deepEqual(fetched, draft, "draft survives a reload");

  await sleep(50);

  const startResponse = await fetch(`${apiBase}/api/sessions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ draftId: draft.id, mode: "text" }),
  });
  const view = await readJson(startResponse, "start from draft");
  assert.equal(startResponse.status, 201, "session created from draft");
  assert.equal(view.patientName, draft.patientName, "draft patient name is kept");
  assert.equal(view.age, draft.age, "draft age is kept");
  assert.equal(view.sex, draft.sex, "draft sex is kept");
  assert.equal(view.hardLimitMinutes, draft.hardLimitMinutes, "draft limit is kept");
  assert.equal(view.mode, "text", "chosen mode is used");
  assert.equal(view.status, "active", "session is active");
  assert.ok(
    view.startedAt - draftStartedAt >= 40,
    "session clock starts at Begin conversation, not at draft selection",
  );

  const gone = await fetch(`${apiBase}/api/drafts/${draft.id}`);
  assert.equal(gone.status, 404, "draft is deleted when its session starts");

  const unknown = await fetch(`${apiBase}/api/sessions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ draftId: "does-not-exist", mode: "text" }),
  });
  assert.equal(unknown.status, 404, "unknown draft is rejected");

  await fetch(`${apiBase}/api/sessions/${view.id}/end`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({}),
  });

  log("draft flow verified: create, reload, start, delete");
}

/**
 * Orders tests over HTTP: stored or filler results, the clock penalty, a free
 * repeat, unknown and too-long tests, no leak of unordered results, and the
 * ordered and missed tests in the feedback.
 */
async function verifyInvestigationFlow({ apiBase, db, databasePath }) {
  const view = await readJson(
    await fetch(`${apiBase}/api/sessions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "text" }),
    }),
    "start investigation session",
  );
  assert.equal(view.penaltyMinutes, 0, "a new session has no test penalty");

  const order = (testId) =>
    fetch(`${apiBase}/api/sessions/${view.id}/investigations`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ testId }),
    });

  await apiAsk(apiBase, view.id, "Hello, what brings you in today?");

  const vitalsResponse = await order("vitals");
  const vitals = await readJson(vitalsResponse, "order vital signs");
  assert.equal(vitalsResponse.status, 201, "vital signs ordered");
  assert.ok(vitals.result.length > 0, "vital signs have a result");

  const repeat = await order("vitals");
  assert.equal(repeat.status, 200, "a repeated order returns the first result");

  const thyroid = await readJson(await order("thyroid"), "order thyroid function");
  assert.ok(thyroid.result.length > 0, "thyroid function has a result");

  assert.equal((await order("not-a-test")).status, 400, "unknown tests are rejected");

  const detail = await readJson(await fetch(`${apiBase}/api/sessions/${view.id}`), "session detail");
  assert.equal(detail.session.penaltyMinutes, 1 + 4, "test costs are added to the clock");
  assert.deepEqual(
    detail.investigations.map((entry) => entry.testId),
    ["vitals", "thyroid"],
    "ordered tests are listed in order",
  );

  const stored = db
    .prepare("select investigations from records where id = (select record_id from sessions where id = ?)")
    .get(view.id);
  const serialized = JSON.stringify(detail);

  for (const entry of JSON.parse(stored.investigations)) {
    if (entry.testId !== "vitals" && entry.testId !== "thyroid") {
      assert.ok(
        !serialized.includes(entry.result),
        `the session does not leak the unordered ${entry.testId} result`,
      );
    }
  }

  // Leave 3 minutes: an 8 minute CT no longer fits and is refused.
  const writer = new DatabaseSync(databasePath, { timeout: 5000 });

  try {
    writer
      .prepare("update sessions set started_at = ? where id = ?")
      .run(Date.now() - (view.hardLimitMinutes - 5 - 3) * 60_000, view.id);
  } finally {
    writer.close();
  }

  const tooLong = await order("ct-head");
  assert.equal(tooLong.status, 409, "a test that does not fit into the remaining time is refused");

  await fetch(`${apiBase}/api/sessions/${view.id}/end`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      suspectedDiagnosis: "Acute exacerbation of COPD",
      nextSteps: "Pulse oximetry, blood gas and chest X-ray",
    }),
  });

  const feedback = await verifyFeedback(apiBase, view.id, { expectedEvaluator: "jev" });
  assert.ok(feedback.investigations, "feedback lists investigations");
  assert.equal(feedback.investigations.ordered.length, 2, "both ordered tests are judged");
  assert.equal(feedback.investigations.penaltyMinutes, 5, "feedback reports the test time");
  assert.ok(Array.isArray(feedback.investigations.missed), "feedback lists missed tests");
  assert.ok(
    feedback.durationMs >= 5 * 60_000,
    "the scored duration includes the test time",
  );

  log(
    `investigation flow verified: ${feedback.investigations.ordered.map((entry) => `${entry.testId}=${entry.verdict}`).join(", ")}, ${feedback.investigations.missed.length} missed`,
  );
}

async function apiAsk(apiBase, sessionId, text) {  const response = await fetch(`${apiBase}/api/sessions/${sessionId}/messages`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text }),
  });

  if (!response.ok) {
    throw new Error(`message failed with ${response.status}: ${await response.text()}`);
  }

  const body = await response.text();
  const tokens = [];

  for (const rawLine of body.split("\n")) {
    const line = rawLine.trim();

    if (!line.startsWith("data:")) {
      continue;
    }

    const data = JSON.parse(line.slice(5).trim());

    if (typeof data.token === "string") {
      tokens.push(data.token);
    }

    if (data.message) {
      throw new Error(`stream error: ${data.message}`);
    }
  }

  return tokens.join("");
}

/**
 * Exercises the real auto-end path: an active session whose stored start time
 * is older than its hard limit must close on read, reject further messages and
 * still produce feedback.
 */
async function verifyTimeLimit({ apiBase, databasePath }) {
  const view = await readJson(
    await fetch(`${apiBase}/api/sessions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "text" }),
    }),
    "time-limit session",
  );

  const writer = new DatabaseSync(databasePath, { timeout: 5000 });
  writer
    .prepare("update sessions set started_at = started_at - ? where id = ?")
    .run((view.hardLimitMinutes + 1) * 60_000, view.id);
  writer.close();

  const detail = await readJson(
    await fetch(`${apiBase}/api/sessions/${view.id}`),
    "expired session",
  );
  assert.equal(detail.session.status, "ended", "expired session ends on read");

  const reader = new DatabaseSync(databasePath, { readOnly: true, timeout: 5000 });
  const row = reader
    .prepare("select status, end_reason from sessions where id = ?")
    .get(view.id);
  reader.close();

  assert.equal(row?.status, "ended", "expired session is persisted as ended");
  assert.equal(row?.end_reason, "time_limit", "expired session records a time-limit end");

  const messageResponse = await fetch(`${apiBase}/api/sessions/${view.id}/messages`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text: "Are you still there?" }),
  });
  assert.equal(messageResponse.status, 409, "messages after the limit are rejected");

  await verifyFeedback(apiBase, view.id, {
    expectDiagnosis: false,
    expectedEvaluator: "jev",
  });
  log("time limit verified: auto-end, 409 on messages, feedback available");
}

async function verifyFeedback(
  apiBase,
  sessionId,
  { expectDiagnosis = true, expectedEvaluator } = {},
) {
  await poll(
    async () => {
      const response = await fetch(`${apiBase}/api/sessions/${sessionId}/feedback`);
      return response.ok;
    },
    `feedback for ${sessionId}`,
    30_000,
  );

  const feedback = await readJson(
    await fetch(`${apiBase}/api/sessions/${sessionId}/feedback`),
    "feedback",
  );

  assert.equal(feedback.metrics.length, 5, "five metrics");
  assert.ok(Array.isArray(feedback.forgotten), "forgotten items");
  assert.ok(Array.isArray(feedback.fulfillment), "fulfillment series");

  if (expectDiagnosis) {
    assert.ok(feedback.diagnosis, "diagnosis comparison");
    assert.ok(feedback.nextSteps, "next steps assessment");
    assert.ok(
      ["correct", "partial", "incorrect"].includes(feedback.nextSteps.correctness) &&
        ["complete", "partial", "incomplete"].includes(feedback.nextSteps.completeness),
      "next steps judged as correct and complete",
    );
    assert.ok(feedback.score && feedback.score.nextSteps > 0, "next steps scored");
    assert.ok(["good", "mixed", "poor"].includes(feedback.score.decisionLevel), "decision level");
  }

  if (expectedEvaluator) {
    assert.equal(
      feedback.evaluator,
      expectedEvaluator,
      `feedback says it was scored by ${expectedEvaluator}`,
    );
  }

  return feedback;
}

/**
 * The decision mock is configured on the main API process, so the text LLM path
 * needs a second short-lived process with the same mock LLM but no decider.
 */
async function verifyLlmFallback({ env, dataDir }) {
  const fallbackDir = path.join(dataDir, "llm-fallback");
  mkdirSync(fallbackDir, { recursive: true });
  const port = await freePort();
  const apiBase = `http://127.0.0.1:${port}`;
  const llmEnv = {
    ...env,
    PORT: String(port),
    DATABASE_URL: path.join(fallbackDir, "app.db"),
    LLM_MOCK: "1",
    GROQ_API_KEY: "",
    DECISION_MOCK: "",
    TYPESAFE_API_KEY: "",
  };
  const backend = startProcess(
    "backend-llm",
    ["--filter", "@app/backend", "exec", "tsx", "src/index.ts"],
    llmEnv,
    fallbackDir,
  );

  try {
    await poll(
      async () => {
        try {
          const response = await fetch(`${apiBase}/api/health`);
          return response.ok;
        } catch {
          return false;
        }
      },
      "the LLM-fallback API to start",
      60_000,
    );

    const view = await readJson(
      await fetch(`${apiBase}/api/sessions`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mode: "text" }),
      }),
      "LLM-fallback session",
    );
    await apiAsk(apiBase, view.id, "Do you have any allergies?");
    await readJson(
      await fetch(`${apiBase}/api/sessions/${view.id}/end`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
        suspectedDiagnosis: "Acute exacerbation of COPD",
        nextSteps: "Pulse oximetry, blood gas and chest X-ray",
      }),
      }),
      "LLM-fallback end",
    );

    await verifyFeedback(apiBase, view.id, { expectedEvaluator: "llm" });
    log("LLM fallback verified: one session scored with the text LLM mock");
  } finally {
    stopProcess(backend);
    rmSync(fallbackDir, { recursive: true, force: true });
  }
}

async function assertSessionViewIsHidden(apiBase, db, view) {
  const serialized = JSON.stringify(view);

  if (view.status === "active") {
    const reveal = await fetch(`${apiBase}/api/sessions/${view.id}/reveal`);
    assert.equal(reveal.status, 409, "the patient reveal is refused while the session is active");
  }

  assert.ok(!serialized.includes('"diagnosis"'), "SessionView has no diagnosis field");
  assert.ok(!serialized.includes('"checklist"'), "SessionView has no checklist field");
  assert.ok(
    !serialized.includes('"expectedDurationMinutes"'),
    "SessionView has no expected duration field",
  );

  const hidden = db
    .prepare(
      `select r.diagnosis as diagnosis, r.checklist as checklist
       from records r where r.id = (select record_id from sessions where id = ?)`,
    )
    .get(view.id);

  if (!hidden) {
    throw new Error("record not found for active session");
  }

  assert.ok(!serialized.includes(hidden.diagnosis), "SessionView does not leak the diagnosis");

  for (const item of JSON.parse(hidden.checklist)) {
    assert.ok(
      !serialized.includes(item.finding),
      `SessionView does not leak checklist finding: ${item.finding}`,
    );
  }
}

function verifyPairs(db, browserUsed) {
  const rows = db
    .prepare("select id, record_id, persona_id from sessions order by started_at")
    .all();

  assert.ok(rows.length >= 3, `at least three sessions (got ${rows.length})`);

  const pairs = new Set(rows.map((row) => `${row.record_id}:${row.persona_id}`));
  assert.equal(pairs.size, rows.length, "no record/persona pair is repeated");
  log(
    `pair uniqueness verified for ${rows.length} sessions (${browserUsed ? "browser" : "api"})`,
  );
}

async function verifySessionViews({ apiBase, db }) {
  const rows = db.prepare("select id from sessions").all();

  for (const row of rows) {
    const detail = await readJson(
      await fetch(`${apiBase}/api/sessions/${row.id}`),
      `session ${row.id}`,
    );
    const serialized = JSON.stringify(detail);

    assert.ok(!serialized.includes('"diagnosis"'), "SessionView has no diagnosis");
    assert.ok(!serialized.includes('"checklist"'), "SessionView has no checklist");

    if (detail.session.status === "ended") {
      const reveal = await readJson(
        await fetch(`${apiBase}/api/sessions/${row.id}/reveal`),
        `reveal ${row.id}`,
      );
      const hidden = db
        .prepare("select r.diagnosis as diagnosis from sessions s join records r on r.id = s.record_id where s.id = ?")
        .get(row.id);

      assert.equal(reveal.record.diagnosis, hidden.diagnosis, "the reveal shows the case diagnosis");
      assert.ok(!("checklist" in reveal.record), "the reveal leaves the checklist to the feedback");
      assert.ok(reveal.persona?.id, "the reveal includes the persona");
    }
  }

  log(`session view leak check covered ${rows.length} sessions, reveal checked for ended ones`);
}

function agentBrowser(env, args, { allowFailure = false } = {}) {
  const chrome = findChrome();
  const command = ["--session", sessionName];

  if (chrome) {
    command.push("--executable-path", chrome);
  }

  command.push(...args);

  const result = spawnSync("agent-browser", command, {
    env,
    encoding: "utf8",
    timeout: 120_000,
  });

  if (result.status !== 0 && !allowFailure) {
    throw new Error(
      `agent-browser ${args.join(" ")} failed (${result.status}): ${result.stderr || result.stdout}`,
    );
  }

  return {
    ok: result.status === 0,
    stdout: (result.stdout ?? "").trim(),
    stderr: (result.stderr ?? "").trim(),
  };
}

function makeBrowser(env) {
  const ab = (args, options) => agentBrowser(env, args, options);

  const evaluate = (expression) => {
    const result = ab(["eval", expression]);

    try {
      return JSON.parse(result.stdout);
    } catch {
      return result.stdout;
    }
  };

  const waitFor = (expression, label, timeoutMs = 20_000) =>
    poll(() => Promise.resolve(Boolean(evaluate(expression))), label, timeoutMs);

  const waitForUrl = (fragment, timeoutMs = 20_000) =>
    poll(
      () => Promise.resolve(ab(["get", "url"]).stdout.includes(fragment)),
      `URL containing ${fragment}`,
      timeoutMs,
    );

  const exists = (selector) =>
    `!!document.querySelector(${JSON.stringify(selector)})`;

  const shot = (name, { full = true } = {}) => {
    const target = path.join(shotsDir, name);
    const args = ["screenshot", "body", target];

    if (full) {
      args.push("--full");
    }

    ab(args);
    return target;
  };

  const lastPatientText = () =>
    evaluate(
      `(() => {
        const nodes = document.querySelectorAll('[data-testid=patient-message] p, [data-testid=patient-message] div');
        const node = nodes[nodes.length - 1];
        return node ? node.innerText : '';
      })()`,
    );

  const ask = async (text, previousCount) => {
    ab(["fill", "[data-testid=chat-input]", text]);
    ab(["press", "Enter"]);

    await waitFor(
      `document.querySelectorAll('[data-testid=patient-message]').length > ${previousCount}`,
      `patient reply to "${text}"`,
      30_000,
    );
    await waitFor(
      `(() => { const input = document.querySelector('[data-testid=chat-input]'); return input && !input.disabled; })()`,
      "the patient to finish replying",
      30_000,
    );

    const reply = lastPatientText();
    assert.ok(String(reply).trim().length > 0, `non-empty patient reply to "${text}"`);
    return String(reply);
  };

  const countPatientMessages = () =>
    evaluate("document.querySelectorAll('[data-testid=patient-message]').length");

  const present = async (selector) => Boolean(await evaluate(exists(selector)));

  return { ab, evaluate, waitFor, waitForUrl, exists, present, shot, ask, countPatientMessages };
}

async function runBrowserFlow({ webBase, apiBase, db, env }) {
  const browser = makeBrowser(env);
  const { ab, waitFor, evaluate, exists, present, shot, ask, countPatientMessages } = browser;

  const launch = ab(["open", webBase], { allowFailure: true });

  if (!launch.ok) {
    log(`browser could not launch: ${launch.stderr || launch.stdout}`);
    return false;
  }

  await waitFor(exists("[data-testid=start-case]"), "the home page");
  log("browser opened the home page");
  shot("e2e-01-home.png");

  const briefings = [];
  const sessionIds = [];

  for (let round = 1; round <= 3; round += 1) {
    if (round === 1) {
      ab(["click", "[data-testid=start-case]"]);
    }

    await waitFor(exists("[data-testid=briefing]"), "a case briefing");

    const draftUrl = ab(["get", "url"]).stdout;
    assert.match(draftUrl, /\/case\/[0-9a-f-]+/, `draft id in URL: ${draftUrl}`);

    const briefing = evaluate(
      "document.querySelector('[data-testid=briefing]')?.innerText ?? ''",
    );
    briefings.push(String(briefing));
    assert.ok(String(briefing).includes("Begin conversation"), "briefing is visible");

    if (round === 1) {
      shot("e2e-02-briefing.png");
      const pressed = evaluate(
        `document.querySelector('[data-testid=start-mode-voice]')?.getAttribute('aria-pressed')`,
      );
      assert.equal(String(pressed), "true", "voice mode is preselected on the briefing");
    }

    // The browser flow runs text sessions, so switch away from the default.
    ab(["click", "[data-testid=start-mode-text]"]);
    await waitFor(
      `document.querySelector('[data-testid=start-mode-text]')?.getAttribute('aria-pressed') === 'true'`,
      "text mode to be selected",
    );

    ab(["click", "[data-testid=begin-conversation]"]);
    await waitFor(exists("[data-testid=chat-input]"), "the conversation view");

    const url = ab(["get", "url"]).stdout;
    const match = /\/session\/([0-9a-f-]+)/.exec(url);
    assert.ok(match, `session id in URL after begin: ${url}`);
    sessionIds.push(match[1]);

    if (round === 1) {
      const view = await readJson(
        await fetch(`${apiBase}/api/sessions/${match[1]}`),
        "active session view",
      );
      await assertSessionViewIsHidden(apiBase, db, view.session);
    }

    if (round === 1) {
      const timerBefore = String(
        await evaluate("document.querySelector('[data-testid=timer]').innerText"),
      );
      assert.match(
        timerBefore,
        /limit \d{2}:\d{2} \/ \d{2}:\d{2} left/,
        "timer shows the hard limit and remaining time",
      );
      await sleep(1_200);
      const timerAfter = String(
        await evaluate("document.querySelector('[data-testid=timer]').innerText"),
      );
      assert.notEqual(timerBefore, timerAfter, "the timer keeps running");

      // "/test vital" opens the test overlay pre-filtered instead of messaging.
      ab(["fill", "[data-testid=chat-input]", "/test vital"]);
      ab(["press", "Enter"]);
      await waitFor(exists("[data-testid=investigation-overlay]"), "the test overlay");
      ab(["click", "[data-testid=investigation-option][data-investigation=vitals]"]);
      await waitFor(exists("[data-testid=investigation-result]"), "the vital signs result");
      shot("e2e-03a-test-overlay.png", { full: false });
      ab(["press", "Escape"]);
      await waitFor("!document.querySelector('[data-testid=investigation-overlay]')", "the overlay to close");
      await waitFor(exists("[data-testid=investigation-entry]"), "the test in the conversation");
      await waitFor(exists("[data-testid=timer-penalty]"), "the test time on the timer");
      assert.equal(
        Number(await countPatientMessages()),
        0,
        "a slash command does not message the patient",
      );
    }

    const questions =
      round === 1
        ? [
            "Hello",
            "Can you tell me when this started?",
            "What medication do you take?",
            "Do you have any allergies?",
            "Is there any family history of this?",
            "Do you smoke or drink alcohol?",
            "That sounds difficult. Can you tell me how you feel about it?",
            "Do you have any dyspnea at rest?",
          ]
        : [
            "Hello",
            "Can you tell me when this started?",
            "What medication do you take?",
            "Do you have any allergies?",
            "That sounds difficult. How are you feeling about it?",
          ];

    for (const question of questions) {
      const before = Number(await countPatientMessages());
      const reply = await ask(question, before);

      if (/allergies/i.test(question)) {
        assert.match(reply, /allerg/i, "the allergy reply mentions allergies");
      }

      if (/medication/i.test(question)) {
        assert.match(reply, /take|medic/i, "the medication reply mentions medication");
      }

      if (/when this started/i.test(question)) {
        assert.match(reply, /like this|start|ago|day|week|month/i, "the onset reply is about timing");
      }
    }

    const messages = Number(await countPatientMessages());
    assert.ok(messages >= questions.length, "all patient replies were rendered");

    if (round === 1) {
      shot("e2e-03-conversation.png");
    }

    ab(["click", "[data-testid=end-conversation]"]);
    await waitFor(exists("[data-testid=submit-end]"), "the end-of-session dialog");
    ab(["fill", "[data-testid=suspected-diagnosis]", "Acute exacerbation of COPD"]);
    ab(["fill", "[data-testid=next-steps]", "Pulse oximetry, blood gas and chest X-ray"]);
    ab(["click", "[data-testid=submit-end]"]);
    await waitFor(exists("[data-testid=feedback-page]"), "the feedback page");

    if (round === 1) {
      await waitFor(
        exists("[data-testid=feedback-investigations] [data-testid=investigation-verdict]"),
        "the judged test in the feedback",
        30_000,
      );
      assert.ok(await present("[data-testid=missed-investigations]"), "missed tests are listed");
    }

    await waitFor(
      "document.querySelectorAll('[data-testid=metric-score]').length >= 4",
      "metric scores",
    );
    await waitFor(
      exists("[data-testid=metric-score][data-metric=timeEffectiveness]"),
      "the time effectiveness metric",
    );
    assert.match(
      String(
        await evaluate(
          "document.querySelector('[data-testid=metric-score][data-metric=timeEffectiveness]').innerText",
        ),
      ),
      /Finished in good time|Took longer than expected|Reached the time limit/,
      "time effectiveness shows a plain-language verdict",
    );
    assert.doesNotMatch(
      String(
        await evaluate(
          "document.querySelector('[data-testid=metric-score][data-metric=timeEffectiveness]').innerText",
        ),
      ),
      /expected \d/,
      "time effectiveness does not show the expected minutes",
    );
    await waitFor(exists("[data-testid=forgotten-items]"), "forgotten items");
    await waitFor(exists("[data-testid=fulfillment-chart]"), "fulfillment chart");
    await waitFor(exists("[data-testid=diagnosis-comparison]"), "diagnosis comparison");
    ab(["click", "[data-testid=patient-reveal-toggle]"]);
    await waitFor(exists("[data-testid=patient-reveal-diagnosis]"), "the revealed patient case");
    if (round === 1) {
      if (await present("[data-testid=marker-uncertain]")) {
        log("uncertain transcript marker is visible");
      } else {
        log("no uncertain transcript marker in this run");
      }
      shot("e2e-04-feedback.png");
    }

    if (round < 3) {
      ab(["click", "[data-testid=next-case]"]);
      await waitFor(exists("[data-testid=briefing]"), "the next case briefing");
      assert.ok(await present("[data-testid=briefing]"), "next case briefing is rendered");
    }
  }

  log(`briefings differ: ${new Set(briefings).size === 3 ? "yes" : "no (pairs checked in DB)"}`);

  // The desktop dashboard is designed for a 1280x900 window; the browser
  // window here can be shorter, which would clip the session list.
  ab(["set", "viewport", "1280", "900"]);
  ab(["open", `${webBase}/dashboard`]);
  await waitFor(exists("[data-testid=dashboard-page]"), "the dashboard");

  // One screen: tiles, the case map with the next-case button, the insights
  // tabs (skills, trends, checklist gaps), the focus area and the sessions.
  for (const testId of [
    "dashboard-average-score",
    "dashboard-session-count",
    "dashboard-coverage",
    "dashboard-next-case",
    "dashboard-case-map",
    "dashboard-insights",
    "weakest-metric",
    "session-list",
  ]) {
    assert.ok(await present(`[data-testid=${testId}]`), `dashboard first screen shows ${testId}`);
  }

  assert.ok(await present("[data-testid=missed-categories]"), "missed categories stay in the DOM");
  const fits = await evaluate(
    "document.documentElement.scrollHeight <= window.innerHeight + 1 || window.innerHeight < 800",
  );
  assert.ok(fits, "the desktop dashboard fits the viewport without page scrolling");
  ab(["click", "[data-testid=dashboard-tab-trends]"]);
  await waitFor(
    "!!document.querySelector('[data-testid=trend-chart] .recharts-line-curve')",
    "the trend chart to paint",
  );
  ab(["click", "[data-testid=dashboard-tab-skills]"]);
  await waitFor(
    "!!document.querySelector('[data-testid=radar-chart] .recharts-polygon')",
    "the radar chart to paint",
  );
  await waitFor(exists("[data-testid=case-map]"), "the case map");
  await sleep(600);
  shot("e2e-05-dashboard.png", { full: false });
  assert.ok(
    !(await present("[data-testid=time-effectiveness]")),
    "no standalone time effectiveness card",
  );

  const radarAxes = await evaluate(
    `Array.from(document.querySelectorAll("[data-testid=radar-chart] .recharts-polar-angle-axis-tick text")).map((node) => node.textContent ?? "")`,
  );
  assert.ok(
    Array.isArray(radarAxes) &&
      radarAxes.some((text) => /Time/.test(text) && /all sessions/.test(text)),
    "the radar has the all-sessions time effectiveness axis",
  );

  const timeAxisPoint = await evaluate(
    `(() => {
      const chart = document.querySelector("[data-testid=radar-chart]");
      const polygon = chart.querySelector(".recharts-radar-polygon .recharts-polygon");
      if (!polygon) return null;
      const pairs = Array.from((polygon.getAttribute("d") ?? "").matchAll(/(-?\\d+(?:\\.\\d+)?),(-?\\d+(?:\\.\\d+)?)/g));
      const vertex = pairs[pairs.length - 2];
      const grid = chart.querySelector(".recharts-polar-grid-concentric-polygon");
      if (!vertex || !grid) return null;
      const box = grid.getBBox();
      const centerX = box.x + box.width / 2;
      const centerY = box.y + box.height / 2;
      // A value of 100 sits on the outer edge, where the tooltip range check
      // can miss it, so aim inside the time axis instead of at the vertex.
      const x = centerX + (Number(vertex[1]) - centerX) * 0.8;
      const y = centerY + (Number(vertex[2]) - centerY) * 0.8;
      const svg = polygon.ownerSVGElement;
      const point = svg.createSVGPoint();
      point.x = x;
      point.y = y;
      const screen = point.matrixTransform(svg.getScreenCTM());
      return { x: Math.round(screen.x), y: Math.round(screen.y) };
    })()`,
  );
  assert.ok(timeAxisPoint && Number.isFinite(timeAxisPoint.x), "the radar polygon is rendered");
  ab(["mouse", "move", String(timeAxisPoint.x), String(timeAxisPoint.y)]);
  await waitFor(exists("[data-testid=radar-time-details]"), "the time effectiveness radar tooltip");
  const radarTooltip = String(
    await evaluate("document.querySelector('[data-testid=radar-time-details]').innerText"),
  );
  assert.match(radarTooltip, /Finished within expected time/, "tooltip shows within-expected share");
  assert.match(radarTooltip, /Finished in good time/, "tooltip shows the good-time count");
  assert.match(radarTooltip, /Took longer than expected/, "tooltip shows the late count");
  assert.match(radarTooltip, /Reached the time limit/, "tooltip shows the time-limit count");
  assert.doesNotMatch(radarTooltip, /expected \d/, "tooltip never shows expected minutes");

  assert.ok(
    Number(await evaluate("document.querySelectorAll('[data-testid=session-list-item]').length")) >= 3,
    "session list has three sessions",
  );

  // Open a past session from the dashboard session list. Only that list
  // scrolls inside its panel, so bring the item into view first.
  await evaluate(
    "document.querySelector('[data-testid=session-list-item]')?.scrollIntoView({ block: 'center' })",
  );
  ab(["click", "[data-testid=session-list-item]"]);
  await waitFor(exists("[data-testid=feedback-page]"), "feedback from the session list");
  await waitFor(exists("[data-testid=transcript]"), "the transcript from the session list");
  assert.ok(await present("[data-testid=transcript]"), "transcript is rendered");
  ab(["open", `${webBase}/dashboard`]);
  await waitFor(exists("[data-testid=dashboard-page]"), "the dashboard again");
  await waitFor(exists("[data-testid=session-list-item]"), "the dashboard session list");

  // Deep link from the weakest metric to a transcript moment. When the weakest
  // skill has no markers, the card shows an empty state; in that case exercise
  // the same deep link from feedback.
  const weakestLink = await evaluate(
    `(() => {
      const link = document.querySelector("[data-testid=weakest-metric] a[href*='u=']");
      return link ? link.getAttribute("href") : null;
    })()`,
  );

  if (weakestLink) {
    ab(["click", "[data-testid=weakest-metric] a[href*='u=']"]);
  } else {
    log("weakest metric has no transcript markers; using a feedback moment link instead");
    await waitFor(exists("[data-testid=session-list-item]"), "the dashboard session list");
    await evaluate(
      "document.querySelector('[data-testid=session-list-item]')?.scrollIntoView({ block: 'center' })",
    );
    ab(["click", "[data-testid=session-list-item]"]);
    await waitFor(exists("[data-testid=feedback-page]"), "feedback for the moment link");
    await waitFor(
      "!!document.querySelector(\"[data-testid=feedback-moments] a[href*='u=']\")",
      "a transcript moment link",
    );
    // Moments sit in a collapsed section; open it so the link can be clicked.
    ab(["click", "[data-testid=feedback-moments] > summary"]);
    // The expanded section can end below the fold; bring the link into view first.
    await waitFor(
      `(() => {
        const link = document.querySelector("[data-testid=feedback-moments] a[href*='u=']");
        if (!link) return false;
        link.scrollIntoView({ block: "center" });
        return true;
      })()`,
      "the moment link scrolled into view",
    );
    ab(["click", "[data-testid=feedback-moments] a[href*='u=']"]);
  }

  await browser.waitForUrl("u=");
  await waitFor(exists("[data-testid=transcript]"), "the transcript");
  await waitFor(
    "!!document.querySelector('[data-testid=transcript] .ring-2')",
    "the highlighted transcript turn",
  );
  assert.ok(
    String(await evaluate("document.body.innerText")).includes("Linked moment"),
    "the linked moment badge is visible",
  );
  shot("e2e-06-highlight.png");

  // Mobile layout: no horizontal overflow and the dashboard still renders.
  ab(["set", "viewport", "390", "844"]);
  ab(["open", `${webBase}/dashboard`]);
  await waitFor(exists("[data-testid=dashboard-page]"), "the mobile dashboard");
  await waitFor(
    "!!document.querySelector('[data-testid=radar-chart] svg')",
    "the mobile radar chart",
  );
  const overflow = Number(await evaluate("document.body.scrollWidth"));
  assert.ok(overflow <= 390, `no horizontal overflow on mobile (got ${overflow}px)`);
  shot("e2e-07-dashboard-mobile.png");
  ab(["set", "viewport", "1280", "900"]);

  log(`browser flow ran ${sessionIds.length} sessions`);
  return true;
}

main().catch((error) => {
  console.error(`[e2e] FAILED: ${error instanceof Error ? error.stack : error}`);
  process.exitCode = 1;
});
