import { VoiceAudioUploadResultSchema } from "@app/shared";

export interface VoiceRecording {
  blob: Blob;
  mimeType: string;
  /** Milliseconds between the call answer and the recorder start. */
  offsetMs: number;
}

export interface StartVoiceCallOptions {
  sessionId: string;
  signal?: AbortSignal;
  onConnected?: () => void;
  /** The peer connection closed or failed; treat it as a remote hangup. */
  onClosed?: () => void;
  onSpeaking?: (speaker: "student" | "patient", speaking: boolean) => void;
  onError?: (message: string) => void;
}

export interface VoiceCall {
  readonly remoteStream: MediaStream;
  /** Latest RMS of the patient audio (0..1), read by the avatar animation loop. */
  getPatientLevel(): number;
  /**
   * Push-to-talk. Pressing opens the microphone (and interrupts a patient who
   * is speaking); releasing closes it, commits the turn and asks for a reply.
   */
  setTalking(talking: boolean): void;
  /** Stops the recorder and closes the peer connection and microphone. */
  stop(): Promise<VoiceRecording>;
}

const RECORDER_TYPES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/ogg;codecs=opus",
  "audio/mp4",
];

const EMPTY_RECORDING: VoiceRecording = {
  blob: new Blob([], { type: "audio/webm" }),
  mimeType: "audio/webm",
  offsetMs: 0,
};

/** RMS above which a stream counts as audible speech. */
const VOICE_RMS_THRESHOLD = 0.015;
/** How long the speaking indicator stays on after the last loud sample. */
const VOICE_HANGOVER_MS = 300;
/** Audio still in flight when the talk key is released; closing earlier clips the last word. */
const RELEASE_TAIL_MS = 250;
/** Presses shorter than this are treated as accidental and discarded. */
const MIN_TURN_MS = 300;

interface LevelMonitor {
  /** Fresh RMS of the stream, computed on demand from the analyser. */
  read(): number;
  stop(): void;
}

/**
 * Drives a speaking indicator from the actual audio level of a stream. This
 * covers WebRTC playback tails and browsers that do not send the cosmetic
 * `output_audio_buffer.*` events.
 */
function createLevelMonitor(
  stream: MediaStream,
  onChange: (speaking: boolean) => void,
  context: AudioContext,
): LevelMonitor {
  let stopped = false;
  let active = false;
  let lastAbove = 0;
  const source = context.createMediaStreamSource(stream);
  const analyser = context.createAnalyser();
  analyser.fftSize = 512;
  analyser.smoothingTimeConstant = 0.5;
  source.connect(analyser);
  const samples = new Float32Array(analyser.fftSize);

  const read = (): number => {
    if (stopped) {
      return 0;
    }

    analyser.getFloatTimeDomainData(samples);
    let sum = 0;

    for (const sample of samples) {
      sum += sample * sample;
    }

    return Math.sqrt(sum / samples.length);
  };

  const timer = window.setInterval(() => {
    if (stopped) {
      return;
    }

    const rms = read();
    const now = performance.now();

    if (rms > VOICE_RMS_THRESHOLD) {
      lastAbove = now;
    }

    const next = now - lastAbove < VOICE_HANGOVER_MS;

    if (next !== active) {
      active = next;
      onChange(next);
    }
  }, 100);

  return {
    read,
    stop() {
      stopped = true;
      window.clearInterval(timer);

      try {
        source.disconnect();
        analyser.disconnect();
      } catch {
        // Nodes may already be disconnected when the context closes.
      }
    },
  };
}

function pickRecorderType(): string | undefined {
  if (typeof MediaRecorder === "undefined") {
    return undefined;
  }

  return RECORDER_TYPES.find((type) => MediaRecorder.isTypeSupported(type));
}

function waitForIceGathering(pc: RTCPeerConnection, timeoutMs = 5000): Promise<void> {
  if (pc.iceGatheringState === "complete") {
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    const finish = () => {
      window.clearTimeout(timer);
      pc.removeEventListener("icegatheringstatechange", check);
      resolve();
    };
    const check = () => {
      if (pc.iceGatheringState === "complete") {
        finish();
      }
    };
    const timer = window.setTimeout(finish, timeoutMs);

    pc.addEventListener("icegatheringstatechange", check);
  });
}

/**
 * Opens the WebRTC audio call for a voice session and records the microphone
 * for the whole call. This is one of the documented exceptions to the hc rule:
 * WebRTC and SDP are not JSON routes.
 *
 * The data-channel hints are cosmetic; browsers that do not send
 * `output_audio_buffer.*` or `input_audio_buffer.*` events simply never show a
 * speaking indicator.
 */
export async function startVoiceCall(options: StartVoiceCallOptions): Promise<VoiceCall> {
  const { sessionId, signal, onConnected, onClosed, onSpeaking, onError } = options;

  if (signal?.aborted) {
    throw new DOMException("The voice call was cancelled.", "AbortError");
  }

  let micStream: MediaStream | null = null;
  let pc: RTCPeerConnection | null = null;
  let recorder: MediaRecorder | null = null;
  let intentionalStop = false;
  let stopPromise: Promise<VoiceRecording> | null = null;
  const chunks: BlobPart[] = [];
  let recorderMimeType = "audio/webm";
  let offsetMs = 0;
  let audioContext: AudioContext | null = null;
  let studentLevel: LevelMonitor | null = null;
  let patientLevel: LevelMonitor | null = null;
  let studentEvent = false;
  let studentLevelSpeaking = false;
  let patientEvent = false;
  let patientLevelSpeaking = false;
  let lastStudent = false;
  let lastPatient = false;
  let responseInProgress = false;
  let channel: RTCDataChannel | null = null;
  let talkingSince: number | null = null;
  let releaseTimer: number | null = null;

  const sendEvent = (event: Record<string, unknown>) => {
    if (channel?.readyState === "open") {
      channel.send(JSON.stringify(event));
    }
  };

  const setMicEnabled = (enabled: boolean) => {
    for (const track of micStream?.getAudioTracks() ?? []) {
      track.enabled = enabled;
    }
  };

  /** Combines server VAD/playback events with the measured audio level. */
  const emitSpeaking = () => {
    const student = studentEvent || studentLevelSpeaking;
    const patient = patientEvent || patientLevelSpeaking;

    if (student !== lastStudent) {
      lastStudent = student;
      onSpeaking?.("student", student);
    }

    if (patient !== lastPatient) {
      lastPatient = patient;
      onSpeaking?.("patient", patient);
    }
  };

  const close = () => {
    intentionalStop = true;

    if (releaseTimer !== null) {
      window.clearTimeout(releaseTimer);
      releaseTimer = null;
    }

    pc?.close();
    pc = null;
    studentLevel?.stop();
    studentLevel = null;
    patientLevel?.stop();
    patientLevel = null;

    if (audioContext) {
      void audioContext.close().catch(() => {});
      audioContext = null;
    }

    for (const track of micStream?.getTracks() ?? []) {
      track.stop();
    }

    micStream = null;
    studentEvent = false;
    studentLevelSpeaking = false;
    patientEvent = false;
    patientLevelSpeaking = false;
    emitSpeaking();
  };

  const abort = () => {
    close();
  };

  signal?.addEventListener("abort", abort, { once: true });

  try {
    micStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    // Echo cancellation is a hint; record what the browser actually applied so
    // barge-in problems can be diagnosed from the console.
    console.info("[voice] microphone settings", micStream.getAudioTracks()[0]?.getSettings());
    // Push-to-talk: the microphone stays closed until the talk key is held.
    setMicEnabled(false);

    try {
      audioContext = new AudioContext();
      void audioContext.resume().catch(() => {});
      studentLevel = createLevelMonitor(
        micStream,
        (speaking) => {
          studentLevelSpeaking = speaking;
          emitSpeaking();
        },
        audioContext,
      );
    } catch (error) {
      console.warn("[voice] microphone level monitor unavailable", error);
      audioContext = null;
    }

    pc = new RTCPeerConnection();

    const remoteStream = new MediaStream();
    pc.addEventListener("track", (event) => {
      for (const track of event.streams[0]?.getTracks() ?? [event.track]) {
        remoteStream.addTrack(track);
      }

      if (!patientLevel && audioContext) {
        try {
          patientLevel = createLevelMonitor(
            remoteStream,
            (speaking) => {
              patientLevelSpeaking = speaking;
              emitSpeaking();
            },
            audioContext,
          );
        } catch (error) {
          console.warn("[voice] patient level monitor unavailable", error);
        }
      }
    });

    const micTrack = micStream.getAudioTracks()[0];

    if (micTrack) {
      pc.addTrack(micTrack, micStream);
    }

    channel = pc.createDataChannel("oai-events");
    channel.addEventListener("message", (event) => {
      try {
        const data = JSON.parse(String(event.data)) as {
          type?: unknown;
          response?: {
            status?: unknown;
            status_details?: { reason?: unknown; type?: unknown } | null;
          };
          error?: { message?: unknown };
        };
        const type = typeof data.type === "string" ? data.type : "";

        if (type === "input_audio_buffer.speech_started") {
          if (responseInProgress) {
            console.warn(
              "[voice] student barge-in while a patient response is in progress",
            );
          }

          studentEvent = true;
          emitSpeaking();
        } else if (type === "input_audio_buffer.speech_stopped") {
          studentEvent = false;
          emitSpeaking();
        } else if (type === "output_audio_buffer.started") {
          patientEvent = true;
          emitSpeaking();
        } else if (
          type === "output_audio_buffer.stopped" ||
          type === "output_audio_buffer.cleared"
        ) {
          console.info(`[voice] ${type}`);
          patientEvent = false;
          emitSpeaking();
        } else if (type === "response.created") {
          responseInProgress = true;
        } else if (type === "response.done") {
          responseInProgress = false;
          console.info("[voice] response.done", {
            status: data.response?.status,
            reason: data.response?.status_details?.reason,
          });
        } else if (type === "error") {
          console.warn("[voice] realtime error", data.error?.message);
        }
      } catch {
        // A malformed or unknown event only affects logging and the indicator.
      }
    });

    pc.addEventListener("connectionstatechange", () => {
      if (!pc) {
        return;
      }

      if (pc.connectionState === "connected") {
        onConnected?.();
      } else if (
        !intentionalStop &&
        (pc.connectionState === "failed" || pc.connectionState === "closed")
      ) {
        intentionalStop = true;
        onClosed?.();
      }
    });

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await waitForIceGathering(pc);

    const sdp = pc.localDescription?.sdp;

    if (!sdp) {
      throw new Error("The browser did not produce an SDP offer.");
    }

    const response = await fetch(`/api/sessions/${sessionId}/voice/call`, {
      method: "POST",
      headers: { "content-type": "application/sdp" },
      body: sdp,
      signal,
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(
        detail.trim() || `The voice call could not be started (${response.status}).`,
      );
    }

    const answer = await response.text();
    await pc.setRemoteDescription({ type: "answer", sdp: answer });
    const answerAppliedAt = Date.now();

    const recorderType = pickRecorderType();
    recorderMimeType = recorderType ?? "audio/webm";

    if (typeof MediaRecorder !== "undefined") {
      recorder = recorderType
        ? new MediaRecorder(micStream, { mimeType: recorderType })
        : new MediaRecorder(micStream);
      recorderMimeType = recorder.mimeType || recorderMimeType;
      recorder.addEventListener("dataavailable", (event) => {
        if (event.data.size > 0) {
          chunks.push(event.data);
        }
      });
      recorder.start();
      offsetMs = Math.max(0, Date.now() - answerAppliedAt);
    }

    onConnected?.();

    const stop = async (): Promise<VoiceRecording> => {
      if (stopPromise) {
        return stopPromise;
      }

      stopPromise = (async () => {
        signal?.removeEventListener("abort", abort);

        if (recorder && recorder.state !== "inactive") {
          await new Promise<void>((resolve) => {
            recorder!.addEventListener("stop", () => resolve(), { once: true });
            recorder!.stop();
          });
        }

        close();

        if (chunks.length === 0) {
          return { ...EMPTY_RECORDING, offsetMs };
        }

        return {
          blob: new Blob(chunks, { type: recorderMimeType }),
          mimeType: recorderMimeType,
          offsetMs,
        };
      })();

      return stopPromise;
    };

    return {
      remoteStream,
      getPatientLevel() {
        return patientLevel?.read() ?? 0;
      },
      setTalking(talking: boolean) {
        if (!micStream) {
          return;
        }

        if (talking) {
          if (releaseTimer !== null) {
            // Pressed again before the previous release was committed: keep
            // it as one turn.
            window.clearTimeout(releaseTimer);
            releaseTimer = null;
            return;
          }

          if (talkingSince !== null) {
            return;
          }

          // Barge-in: the student takes the turn, so stop the patient.
          if (responseInProgress) {
            sendEvent({ type: "response.cancel" });
          }

          if (responseInProgress || patientEvent || patientLevelSpeaking) {
            sendEvent({ type: "output_audio_buffer.clear" });
          }

          sendEvent({ type: "input_audio_buffer.clear" });
          talkingSince = performance.now();
          setMicEnabled(true);
          return;
        }

        if (talkingSince === null || releaseTimer !== null) {
          return;
        }

        const heldMs = performance.now() - talkingSince;
        releaseTimer = window.setTimeout(() => {
          releaseTimer = null;
          talkingSince = null;
          setMicEnabled(false);

          if (heldMs < MIN_TURN_MS) {
            sendEvent({ type: "input_audio_buffer.clear" });
            return;
          }

          sendEvent({ type: "input_audio_buffer.commit" });
          sendEvent({ type: "response.create" });
        }, RELEASE_TAIL_MS);
      },
      stop,
    };
  } catch (error) {
    signal?.removeEventListener("abort", abort);
    close();

    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }

    if (error instanceof DOMException && error.name === "NotAllowedError") {
      onError?.("Microphone access was denied. Allow the microphone and try again.");
    } else if (error instanceof DOMException && error.name === "NotFoundError") {
      onError?.("No microphone was found. Connect one and try again.");
    } else {
      onError?.(error instanceof Error ? error.message : "The voice call could not be started.");
    }

    throw error;
  }
}

function extensionFor(mimeType: string): string {
  if (mimeType.includes("ogg")) {
    return "ogg";
  }

  if (mimeType.includes("mp4")) {
    return "mp4";
  }

  if (mimeType.includes("wav")) {
    return "wav";
  }

  return "webm";
}

/**
 * Uploads the whole-call student recording. The typed hc client cannot express
 * this route: it has no query validator, so hc omits `query`, and the multipart
 * file is parsed manually on the server. This endpoint is therefore the
 * documented fetch exception next to the SSE stream and the SDP exchange.
 */
export async function uploadVoiceAudio(input: {
  sessionId: string;
  blob: Blob;
  mimeType: string;
  offsetMs: number;
}): Promise<number> {
  const form = new FormData();
  form.set(
    "file",
    new File([input.blob], `student-audio.${extensionFor(input.mimeType)}`, {
      type: input.mimeType,
    }),
  );

  const query = new URLSearchParams({
    offsetMs: String(Math.max(0, Math.round(input.offsetMs))),
  });
  const response = await fetch(
    `/api/sessions/${input.sessionId}/voice/audio?${query.toString()}`,
    {
      method: "POST",
      body: form,
    },
  );

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    let message = detail.trim();

    try {
      const parsed = JSON.parse(detail) as { error?: unknown };

      if (typeof parsed.error === "string" && parsed.error.length > 0) {
        message = parsed.error;
      }
    } catch {
      // Keep the raw body when it is not JSON.
    }

    throw new Error(message || `The audio upload failed (${response.status}).`);
  }

  const result = VoiceAudioUploadResultSchema.parse(await response.json());

  return result.utterances;
}
