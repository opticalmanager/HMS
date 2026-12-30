"use client";

import * as React from "react";

export type MicPermissionState =
  | "granted"
  | "prompt"
  | "denied"
  | "unsupported"
  | "unknown";

export interface UseEvaAudioRecorderOptions {
  /** Timeslice in ms for MediaRecorder.start(timeslice). Defaults to 250ms. */
  timesliceMs?: number;
  /** Minimum blob size in bytes to invoke onStop. Defaults to 1 byte. */
  minBlobBytes?: number;
  /** Optional max recording duration in seconds (auto-stops when reached). */
  maxSeconds?: number;
  /** Analyser FFT size. Defaults to 128. */
  fftSize?: number;
  /** Analyser smoothing time constant. Defaults to 0.78. */
  smoothingTimeConstant?: number;
  /** Listen to navigator.permissions changes for microphone. */
  watchPermissions?: boolean;
  /** Called when recording finishes with a non-empty blob exceeding minBlobBytes. */
  onAudioCaptured?: (blob: Blob, mimeType: string) => void | Promise<void>;
  /** Called with the live microphone sound, for example to write it down while recording. */
  onSound?: (context: AudioContext, source: MediaStreamAudioSourceNode) => void;
  /** Called when recording stops with a blob too small (below minBlobBytes). */
  onTooShort?: () => void;
  /** Called when an error occurs starting recording or capturing microphone. */
  onError?: (errorMessage: string, errorName: string) => void;
  /** Optional smart silence detection (VAD). Off by default. */
  autoStopOnSilence?: boolean;
  /** Continuous silence duration (ms) after speech before auto-stopping. Default 2500ms. */
  silenceMs?: number;
  /** Minimum continuous speech duration (ms) required to arm silence auto-stop. Default 600ms. */
  minSpeechMs?: number;
  /** RMS threshold (0..1) above which time-domain samples count as speech. Default 0.025. */
  speechRmsThreshold?: number;
  /** Fired when VAD triggers an automatic stop on pause. */
  onAutoStop?: () => void;
}

export interface UseEvaAudioRecorderResult {
  isRecording: boolean;
  isRequestingPermission: boolean;
  seconds: number;
  micPermission: MicPermissionState;
  error: string | null;
  setError: React.Dispatch<React.SetStateAction<string | null>>;
  /** Live Web Audio AnalyserNode ref for zero-rerender requestAnimationFrame visualizers. */
  analyserRef: React.RefObject<AnalyserNode | null>;
  /** Live recording flag ref safe to read inside requestAnimationFrame loops. */
  isRecordingRef: React.RefObject<boolean>;
  /** Live MediaRecorder ref. */
  mediaRecorderRef: React.RefObject<MediaRecorder | null>;
  startRecording: () => Promise<boolean>;
  stopRecording: () => void;
  discardRecording: () => void;
  cleanup: () => void;
  requestPermission: () => Promise<boolean>;
}

function getPreferredMimeType(): string {
  if (typeof MediaRecorder === "undefined") return "";
  if (MediaRecorder.isTypeSupported("audio/webm;codecs=opus")) {
    return "audio/webm;codecs=opus";
  }
  if (MediaRecorder.isTypeSupported("audio/webm")) {
    return "audio/webm";
  }
  if (MediaRecorder.isTypeSupported("audio/mp4")) {
    return "audio/mp4";
  }
  return "";
}

function isInsecureOrigin(): boolean {
  if (typeof window === "undefined") return false;
  return (
    !window.isSecureContext &&
    window.location.hostname !== "localhost" &&
    window.location.hostname !== "127.0.0.1"
  );
}

function describeMicError(err: unknown): { message: string; name: string; denied: boolean } {
  const errName = err instanceof Error ? err.name : "";
  const errMsg = err instanceof Error ? err.message : "";
  if (
    errName === "NotAllowedError" ||
    errName === "PermissionDeniedError" ||
    errMsg.toLowerCase().includes("permission denied")
  ) {
    return {
      name: errName || "NotAllowedError",
      message: "Microphone permission was denied by your browser.",
      denied: true,
    };
  }
  if (errName === "NotFoundError" || errName === "DevicesNotFoundError") {
    return {
      name: errName,
      message: "No microphone detected. Please plug in a microphone or headset.",
      denied: false,
    };
  }
  if (errName === "NotReadableError" || errName === "TrackStartError") {
    return {
      name: errName,
      message:
        "Microphone is currently locked by another application (e.g. Teams, Zoom, Discord).",
      denied: false,
    };
  }
  return {
    name: errName || "UnknownError",
    message: errMsg || "Could not access microphone.",
    denied: false,
  };
}

/**
 * Shared MediaRecorder + Web Audio Analyser hook for Eva AI voice surfaces.
 * Exposes `analyserRef` and `isRecordingRef` so waveform visualizers animate
 * at 60fps inside `requestAnimationFrame` with zero React re-renders per frame.
 */
export function useEvaAudioRecorder(
  options: UseEvaAudioRecorderOptions = {}
): UseEvaAudioRecorderResult {
  const {
    timesliceMs = 250,
    minBlobBytes = 1,
    maxSeconds = 210,
    fftSize = 128,
    smoothingTimeConstant = 0.78,
    watchPermissions = false,
    autoStopOnSilence = false,
    silenceMs = 2500,
    minSpeechMs = 600,
    speechRmsThreshold = 0.025,
  } = options;

  const [isRecording, setIsRecording] = React.useState(false);
  const [isRequestingPermission, setIsRequestingPermission] = React.useState(false);
  const [seconds, setSeconds] = React.useState(0);
  const [micPermission, setMicPermission] = React.useState<MicPermissionState>("unknown");
  const [error, setError] = React.useState<string | null>(null);

  const mediaRecorderRef = React.useRef<MediaRecorder | null>(null);
  const streamRef = React.useRef<MediaStream | null>(null);
  const audioSourceRef = React.useRef<MediaStreamAudioSourceNode | null>(null);
  const audioCtxRef = React.useRef<AudioContext | null>(null);
  const analyserRef = React.useRef<AnalyserNode | null>(null);
  const chunksRef = React.useRef<Blob[]>([]);
  const timerRef = React.useRef<number | null>(null);
  const vadRafRef = React.useRef<number | null>(null);
  const isRecordingRef = React.useRef(false);

  const callbacksRef = React.useRef(options);
  React.useEffect(() => {
    callbacksRef.current = options;
  });

  const cleanup = React.useCallback(() => {
    isRecordingRef.current = false;

    if (vadRafRef.current !== null) {
      window.cancelAnimationFrame(vadRafRef.current);
      vadRafRef.current = null;
    }

    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }

    if (streamRef.current) {
      try {
        streamRef.current.getTracks().forEach((track) => {
          track.stop();
          track.enabled = false;
        });
      } catch {
        // ignore hardware teardown errors
      }
      streamRef.current = null;
    }

    if (audioSourceRef.current) {
      try {
        audioSourceRef.current.disconnect();
      } catch {
        // ignore
      }
      audioSourceRef.current = null;
    }

    if (analyserRef.current) {
      try {
        analyserRef.current.disconnect();
      } catch {
        // ignore
      }
      analyserRef.current = null;
    }

    if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
      try {
        void audioCtxRef.current.close().catch(() => {});
      } catch {
        // ignore
      }
      audioCtxRef.current = null;
    }

    mediaRecorderRef.current = null;
  }, []);

  const stopRecording = React.useCallback(() => {
    isRecordingRef.current = false;
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      try {
        if (typeof recorder.requestData === "function") {
          recorder.requestData();
        }
        recorder.stop();
      } catch {
        cleanup();
      }
    } else {
      cleanup();
    }
    setIsRecording(false);
  }, [cleanup]);

  const discardRecording = React.useCallback(() => {
    isRecordingRef.current = false;
    const recorder = mediaRecorderRef.current;
    if (recorder) {
      try {
        recorder.onstop = null;
        if (recorder.state !== "inactive") {
          recorder.stop();
        }
      } catch {
        // ignore
      }
    }
    cleanup();
    chunksRef.current = [];
    setIsRecording(false);
    setSeconds(0);
  }, [cleanup]);

  const requestPermission = React.useCallback(async (): Promise<boolean> => {
    setIsRequestingPermission(true);
    setError(null);
    try {
      if (isInsecureOrigin()) {
        throw new Error(
          "Microphone recording requires a secure origin (HTTPS or localhost). Please access the clinic portal via HTTPS."
        );
      }
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        setMicPermission("unsupported");
        const msg = "Microphone unavailable in this browser.";
        setError(msg);
        callbacksRef.current.onError?.(msg, "NotSupportedError");
        return false;
      }

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => {
        track.stop();
        track.enabled = false;
      });
      setMicPermission("granted");
      return true;
    } catch (err) {
      const info = describeMicError(err);
      if (info.denied) setMicPermission("denied");
      setError(info.message);
      callbacksRef.current.onError?.(info.message, info.name);
      return false;
    } finally {
      setIsRequestingPermission(false);
    }
  }, []);

  const startRecording = React.useCallback(async (): Promise<boolean> => {
    setError(null);
    chunksRef.current = [];
    setSeconds(0);
    cleanup();

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setMicPermission("unsupported");
      const msg = "Microphone unavailable here.";
      setError(msg);
      callbacksRef.current.onError?.(msg, "NotSupportedError");
      return false;
    }

    setIsRequestingPermission(true);
    try {
      if (isInsecureOrigin()) {
        throw new Error(
          "Microphone recording requires a secure origin (HTTPS or localhost). Please access the clinic portal via HTTPS."
        );
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;
      setMicPermission("granted");
      setError(null);

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const audioCtx = new AudioCtx();
        audioCtxRef.current = audioCtx;
        if (audioCtx.state === "suspended") {
          await audioCtx.resume().catch(() => {});
        }
        const source = audioCtx.createMediaStreamSource(stream);
        audioSourceRef.current = source;
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = fftSize;
        analyser.smoothingTimeConstant = smoothingTimeConstant;
        source.connect(analyser);
        analyserRef.current = analyser;
        callbacksRef.current.onSound?.(audioCtx, source);
      }

      const mimeType = getPreferredMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 32000 })
        : new MediaRecorder(stream, { audioBitsPerSecond: 32000 });
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const resolvedMime = mimeType || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: resolvedMime });
        cleanup();
        setIsRecording(false);
        if (blob.size >= minBlobBytes) {
          void callbacksRef.current.onAudioCaptured?.(blob, resolvedMime);
        } else {
          callbacksRef.current.onTooShort?.();
        }
      };

      recorder.start(timesliceMs);
      isRecordingRef.current = true;
      setIsRecording(true);

      // Optional zero-rerender VAD loop using time-domain RMS energy
      if (autoStopOnSilence && analyserRef.current) {
        const analyser = analyserRef.current;
        const sampleBuf = new Uint8Array(analyser.fftSize);
        let speechAccumMs = 0;
        let speechDetected = false;
        let silenceStartAt: number | null = null;
        let lastFrameAt = performance.now();

        const checkVad = (now: number) => {
          if (!isRecordingRef.current) return;
          const dt = Math.max(0, Math.min(250, now - lastFrameAt));
          lastFrameAt = now;

          analyser.getByteTimeDomainData(sampleBuf);
          let sumSq = 0;
          for (let i = 0; i < sampleBuf.length; i++) {
            const norm = (sampleBuf[i] - 128) / 128;
            sumSq += norm * norm;
          }
          const rms = Math.sqrt(sumSq / sampleBuf.length);

          if (rms >= speechRmsThreshold) {
            speechAccumMs += dt;
            silenceStartAt = null;
            if (speechAccumMs >= minSpeechMs) {
              speechDetected = true;
            }
          } else if (speechDetected) {
            if (silenceStartAt === null) {
              silenceStartAt = now;
            } else if (now - silenceStartAt >= silenceMs) {
              vadRafRef.current = null;
              callbacksRef.current.onAutoStop?.();
              stopRecording();
              return;
            }
          }

          vadRafRef.current = window.requestAnimationFrame(checkVad);
        };
        vadRafRef.current = window.requestAnimationFrame(checkVad);
      }

      timerRef.current = window.setInterval(() => {
        setSeconds((prev) => {
          const next = prev + 1;
          if (maxSeconds && next >= maxSeconds) {
            stopRecording();
            return maxSeconds;
          }
          return next;
        });
      }, 1000);

      return true;
    } catch (err) {
      cleanup();
      setIsRecording(false);
      const info = describeMicError(err);
      if (info.denied) setMicPermission("denied");
      setError(info.message);
      callbacksRef.current.onError?.(info.message, info.name);
      return false;
    } finally {
      setIsRequestingPermission(false);
    }
  }, [
    autoStopOnSilence,
    cleanup,
    fftSize,
    maxSeconds,
    minBlobBytes,
    minSpeechMs,
    silenceMs,
    smoothingTimeConstant,
    speechRmsThreshold,
    stopRecording,
    timesliceMs,
  ]);

  // Watch browser microphone permission lifecycle if enabled
  React.useEffect(() => {
    if (!watchPermissions || typeof window === "undefined") return;
    if (!navigator?.mediaDevices?.getUserMedia) {
      queueMicrotask(() => setMicPermission("unsupported"));
      return;
    }
    if (!navigator.permissions?.query) return;

    let active = true;
    let statusRef: PermissionStatus | null = null;
    navigator.permissions
      .query({ name: "microphone" as PermissionName })
      .then((status) => {
        if (!active) return;
        statusRef = status;
        setMicPermission(status.state);
        status.onchange = () => {
          if (!active) return;
          setMicPermission(status.state);
          if (status.state === "granted") {
            setError(null);
          } else if (status.state === "denied") {
            setError("Microphone permission was denied by the browser.");
          }
        };
      })
      .catch(() => {
        if (active) setMicPermission("unknown");
      });

    return () => {
      active = false;
      if (statusRef) statusRef.onchange = null;
    };
  }, [watchPermissions]);

  // Always release hardware on unmount
  React.useEffect(() => {
    return () => {
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== "inactive") {
        try {
          recorder.onstop = null;
          recorder.stop();
        } catch {
          // ignore
        }
      }
      cleanup();
    };
  }, [cleanup]);

  return {
    isRecording,
    isRequestingPermission,
    seconds,
    micPermission,
    error,
    setError,
    analyserRef,
    isRecordingRef,
    mediaRecorderRef,
    startRecording,
    stopRecording,
    discardRecording,
    cleanup,
    requestPermission,
  };
}
