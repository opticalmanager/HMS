"use client";

import * as React from "react";
import {
  Mic,
  Square,
  Sparkles,
  Loader2,
  FileText,
  Lock,
  RefreshCw,
  AlertCircle,
  X,
  CheckCircle2,
  Trash2,
  Volume2,
  Radio,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export interface DictationWorkspaceRef {
  startRecording: () => void;
  stopRecording: () => void;
  isRecording: boolean;
  expand: () => void;
}

export interface DictationWorkspaceProps {
  onDictateAudio: (audioBlob: Blob) => Promise<void>;
  onDictateText: (text: string) => Promise<void | boolean>;
  isProcessing: boolean;
  statusMessage?: string;
  hasPatient?: boolean;
  patientName?: string;
  disabled?: boolean;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  onRecordingChange?: (isRecording: boolean) => void;
}

export const SAMPLE_HINGLISH_NOTE = `Patient Rajesh Kumar, 42 male, comes in with complaint of high grade bukhar since 3 days with chills, severe sir dard and badan dard. 
Provisional diagnosis is Acute Viral Fever with suspected Dengue.
Prescribing: Tab Dolo 650 TDS for 3 days khana khane ke baad, Tab Pantocid 40 OD subah khali pet for 5 days, Tab Augmentin 625 BD for 5 days.
Ordered complete blood count CBC and Dengue NS1 antigen test. Charge 250 for urgent sample collection.
Follow up after 3 days if fever does not subside.`;

export const DictationWorkspace = React.forwardRef<DictationWorkspaceRef, DictationWorkspaceProps>(
  function DictationWorkspace(
    {
      onDictateAudio,
      onDictateText,
      isProcessing,
      statusMessage,
      hasPatient = true,
      patientName,
      disabled = false,
      collapsed = false,
      onToggleCollapse,
      onRecordingChange,
    },
    ref
  ) {
    const [isRecording, setIsRecording] = React.useState(false);
    const [recordingSeconds, setRecordingSeconds] = React.useState(0);
    const [textInput, setTextInput] = React.useState("");
    const [showTextInput, setShowTextInput] = React.useState(false);
    const [micError, setMicError] = React.useState<string | null>(null);
    const [internalExpanded, setInternalExpanded] = React.useState(false);

  // Permission Lifecycle State: 'granted' | 'prompt' | 'denied' | 'unsupported' | 'unknown'
  const [micPermission, setMicPermission] = React.useState<
    "granted" | "prompt" | "denied" | "unsupported" | "unknown"
  >("unknown");
  const [isRequestingPermission, setIsRequestingPermission] = React.useState(false);
  const [showPermissionHelp, setShowPermissionHelp] = React.useState(false);
  const [showPermissionSuccess, setShowPermissionSuccess] = React.useState(false);
  const [audioVolume, setAudioVolume] = React.useState(0);

  const mediaRecorderRef = React.useRef<MediaRecorder | null>(null);
  const streamRef = React.useRef<MediaStream | null>(null);
  const audioSourceRef = React.useRef<MediaStreamAudioSourceNode | null>(null);
  const audioChunksRef = React.useRef<Blob[]>([]);
  const timerRef = React.useRef<NodeJS.Timeout | null>(null);
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const animationFrameRef = React.useRef<number | null>(null);
  const audioContextRef = React.useRef<AudioContext | null>(null);
  const analyserRef = React.useRef<AnalyserNode | null>(null);
  const frameCountRef = React.useRef(0);
  const isRecordingRef = React.useRef(false);

  // 3-minute hard ceiling (180s)
  const MAX_RECORDING_SECS = 180;

  // Dedicated, industrial-grade hardware teardown ensuring microphone is released immediately
  const stopHardwareStream = React.useCallback(() => {
    isRecordingRef.current = false;

    // 1. Immediately terminate and disable every hardware audio track
    if (streamRef.current) {
      try {
        const tracks = streamRef.current.getTracks();
        tracks.forEach((track) => {
          track.stop();
          track.enabled = false;
        });
      } catch (err) {
        console.error("Failed to stop media track:", err);
      }
      streamRef.current = null;
    }

    // 2. Disconnect Web Audio graph to break browser hardware consumer bindings
    if (audioSourceRef.current) {
      try {
        audioSourceRef.current.disconnect();
      } catch (err) {}
      audioSourceRef.current = null;
    }

    if (analyserRef.current) {
      try {
        analyserRef.current.disconnect();
      } catch (err) {}
      analyserRef.current = null;
    }

    if (audioContextRef.current && audioContextRef.current.state !== "closed") {
      try {
        audioContextRef.current.close().catch(() => {});
      } catch (err) {}
      audioContextRef.current = null;
    }

    // 3. Stop animations & countdown timers
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setAudioVolume(0);
  }, []);

  // Cleanup all audio hardware on unmount or patient switch
  React.useEffect(() => {
    return () => {
      stopHardwareStream();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        try {
          mediaRecorderRef.current.onstop = null;
          mediaRecorderRef.current.stop();
        } catch (e) {}
      }
    };
  }, [stopHardwareStream, patientName]);

  // Check initial browser microphone permission state & listen for changes
  React.useEffect(() => {
    if (typeof window === "undefined") return;

    if (!navigator?.mediaDevices?.getUserMedia) {
      setMicPermission("unsupported");
      return;
    }

    if (navigator.permissions && navigator.permissions.query) {
      navigator.permissions
        .query({ name: "microphone" as any })
        .then((permissionStatus) => {
          setMicPermission(permissionStatus.state);
          if (permissionStatus.state === "granted") {
            setMicError(null);
            setShowPermissionHelp(false);
          } else if (permissionStatus.state === "denied") {
            setShowPermissionHelp(true);
          }

          // Live reactive update when user toggles permission in browser address bar
          permissionStatus.onchange = () => {
            setMicPermission(permissionStatus.state);
            if (permissionStatus.state === "granted") {
              setMicError(null);
              setShowPermissionHelp(false);
              setShowPermissionSuccess(true);
              setTimeout(() => setShowPermissionSuccess(false), 4500);
            } else if (permissionStatus.state === "denied") {
              setMicError("Microphone permission was denied by the browser.");
              setShowPermissionHelp(true);
            }
          };
        })
        .catch(() => {
          setMicPermission("unknown");
        });
    }
  }, []);

  // Start or stop canvas visualizer reactively whenever isRecording state transitions
  React.useEffect(() => {
    if (isRecording) {
      // Small frame tick ensures canvasRef is mounted and laid out in DOM
      const raf = requestAnimationFrame(() => {
        drawWaveform();
      });
      return () => cancelAnimationFrame(raf);
    } else {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
    }
  }, [isRecording]);

  // Visualizer loop for live audio waveform (mirrored light clinical soundwave)
  const drawWaveform = () => {
    if (!canvasRef.current || !analyserRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const analyser = analyserRef.current;
    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);

    const render = () => {
      if (!isRecordingRef.current) return;
      animationFrameRef.current = requestAnimationFrame(render);
      analyser.getByteFrequencyData(dataArray);

      // Compute live decibel/volume level
      let sum = 0;
      for (let i = 0; i < bufferLength; i++) {
        sum += dataArray[i];
      }
      const avg = sum / bufferLength;
      const vol = Math.min(100, Math.round((avg / 255) * 100));

      // Throttled volume state update for badge (10 fps)
      frameCountRef.current++;
      if (frameCountRef.current % 6 === 0) {
        setAudioVolume(vol);
      }

      const width = canvas.width;
      const height = canvas.height;
      const centerY = height / 2;

      ctx.clearRect(0, 0, width, height);

      // Subtle Centerline guide
      ctx.strokeStyle = "rgba(226, 232, 240, 0.85)"; // slate-200
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(12, centerY);
      ctx.lineTo(width - 12, centerY);
      ctx.stroke();

      // Render 42 mirrored pill bars centered across the canvas
      const barCount = 42;
      const barWidth = 3.5;
      const gap = 3.5;
      const totalWidth = barCount * barWidth + (barCount - 1) * gap;
      const startX = Math.max(8, (width - totalWidth) / 2);

      // Linear gradient for bars: Primary Royal Blue to Sky Blue
      const gradient = ctx.createLinearGradient(0, 0, 0, height);
      gradient.addColorStop(0, "#2563EB");
      gradient.addColorStop(0.5, "#60A5FA");
      gradient.addColorStop(1, "#2563EB");

      ctx.fillStyle = gradient;
      ctx.shadowColor = "rgba(37, 99, 235, 0.15)";
      ctx.shadowBlur = 3;

      for (let i = 0; i < barCount; i++) {
        const binIndex = Math.min(
          bufferLength - 1,
          Math.floor((i / barCount) * (bufferLength * 0.8))
        );
        const rawValue = dataArray[binIndex] || 0;
        const normalized = rawValue / 255;

        // Gentle organic breathing wave modulation so baseline is never dead
        const idlePulse = Math.sin(Date.now() / 220 + i * 0.35) * 2;
        const barHeight = Math.max(6, normalized * (height - 14) + idlePulse);

        const x = startX + i * (barWidth + gap);
        const y = centerY - barHeight / 2;

        ctx.beginPath();
        if (typeof (ctx as any).roundRect === "function") {
          (ctx as any).roundRect(x, y, barWidth, barHeight, 2);
        } else {
          ctx.rect(x, y, barWidth, barHeight);
        }
        ctx.fill();
      }
    };
    render();
  };

  // Direct user-gesture triggered permission request (used for recovery when permission was denied)
  const requestMicPermission = async () => {
    setIsRequestingPermission(true);
    setMicError(null);

    try {
      if (
        typeof window !== "undefined" &&
        !window.isSecureContext &&
        window.location.hostname !== "localhost" &&
        window.location.hostname !== "127.0.0.1"
      ) {
        throw new Error(
          "Microphone recording requires a secure origin (HTTPS or localhost). Please access the clinic portal via HTTPS."
        );
      }

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // Immediately terminate test hardware tracks so the mic is not held active in browser
      stream.getTracks().forEach((track) => {
        track.stop();
        track.enabled = false;
      });
      setMicPermission("granted");
      setShowPermissionHelp(false);
      setShowPermissionSuccess(true);
      setTimeout(() => setShowPermissionSuccess(false), 3000);
    } catch (err: any) {
      const errName = err?.name || "";
      const errMsg = err?.message || "";
      if (
        errName === "NotAllowedError" ||
        errName === "PermissionDeniedError" ||
        errMsg.toLowerCase().includes("permission denied")
      ) {
        setMicPermission("denied");
        setShowPermissionHelp(true);
      } else if (errName === "NotFoundError" || errName === "DevicesNotFoundError") {
        setMicError("No microphone detected. Please plug in a microphone or headset.");
      } else if (errName === "NotReadableError" || errName === "TrackStartError") {
        setMicError("Microphone is locked by another application (e.g. Teams, Zoom, Discord).");
      } else {
        setMicError(errMsg || "Could not access microphone.");
      }
    } finally {
      setIsRequestingPermission(false);
    }
  };

  const startRecording = async () => {
    setMicError(null);
    audioChunksRef.current = [];
    setIsRequestingPermission(true);

    // Safety: ensure any previous lingering audio streams are completely closed
    stopHardwareStream();

    try {
      if (
        typeof window !== "undefined" &&
        !window.isSecureContext &&
        window.location.hostname !== "localhost" &&
        window.location.hostname !== "127.0.0.1"
      ) {
        throw new Error(
          "Microphone recording requires a secure origin (HTTPS or localhost). Please access the clinic portal via HTTPS."
        );
      }

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      // Permission successfully confirmed
      setMicPermission("granted");
      setShowPermissionHelp(false);
      setMicError(null);

      // Setup Web Audio API Analyser
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      const audioCtx = new AudioCtx();
      audioContextRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);
      audioSourceRef.current = source;
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.75;
      source.connect(analyser);
      analyserRef.current = analyser;

      // Setup MediaRecorder
      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : "audio/mp4";

      const recorder = new MediaRecorder(stream, { mimeType });
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        // Immediately cut hardware stream so browser mic indicator turns off
        stopHardwareStream();

        const fullBlob = new Blob(audioChunksRef.current, { type: mimeType });
        if (fullBlob.size > 0) {
          await onDictateAudio(fullBlob);
        }
      };

      recorder.start(500); // 500ms chunks
      isRecordingRef.current = true;
      setIsRecording(true);
      setRecordingSeconds(0);
      setAudioVolume(0);
      frameCountRef.current = 0;

      // Countdown timer
      timerRef.current = setInterval(() => {
        setRecordingSeconds((prev) => {
          if (prev + 1 >= MAX_RECORDING_SECS) {
            stopRecording();
            return MAX_RECORDING_SECS;
          }
          return prev + 1;
        });
      }, 1000);
    } catch (err: any) {
      stopHardwareStream();
      setIsRecording(false);
      const errName = err?.name || "";
      const errMsg = err?.message || "";

      if (
        errName === "NotAllowedError" ||
        errName === "PermissionDeniedError" ||
        errMsg.toLowerCase().includes("permission denied")
      ) {
        setMicPermission("denied");
        setMicError("Microphone permission was denied by your browser.");
        setShowPermissionHelp(true);
      } else if (errName === "NotFoundError" || errName === "DevicesNotFoundError") {
        setMicError("No microphone detected. Please plug in a microphone or headset.");
      } else if (errName === "NotReadableError" || errName === "TrackStartError") {
        setMicError("Microphone is currently locked by another application (e.g. Teams, Zoom, Discord).");
      } else {
        setMicError(errMsg || "Could not access microphone.");
      }
    } finally {
      setIsRequestingPermission(false);
    }
  };

  const stopRecording = () => {
    isRecordingRef.current = false;
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      try {
        // Flush any buffered audio before stopping; onstop will cut the hardware stream cleanly.
        if (typeof recorder.requestData === "function") {
          recorder.requestData();
        }
        recorder.stop();
      } catch {
        stopHardwareStream();
      }
    } else {
      // No active recorder — cut hardware audio tracks immediately
      stopHardwareStream();
    }
    setIsRecording(false);
  };

  const discardRecording = () => {
    isRecordingRef.current = false;
    if (mediaRecorderRef.current) {
      try {
        mediaRecorderRef.current.onstop = null;
        if (mediaRecorderRef.current.state !== "inactive") {
          mediaRecorderRef.current.stop();
        }
      } catch (err) {}
    }
    stopHardwareStream();
    audioChunksRef.current = [];
    setIsRecording(false);
    setRecordingSeconds(0);
  };

  const handleMicButtonClick = () => {
    if (isRecording) {
      stopRecording();
      return;
    }

    startRecording();
  };

  const handleTextSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!textInput.trim() || isProcessing) return;
    await onDictateText(textInput.trim());
  };

  const handleUseSampleHinglish = () => {
    setTextInput(SAMPLE_HINGLISH_NOTE);
    setShowTextInput(true);
  };

  const formatTimer = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const remaining = secs % 60;
    return `${mins}:${remaining.toString().padStart(2, "0")}`;
  };

  React.useImperativeHandle(
    ref,
    () => ({
      startRecording: () => {
        setInternalExpanded(true);
        if (!isRecording) {
          startRecording();
        }
      },
      stopRecording: () => {
        stopRecording();
      },
      isRecording,
      expand: () => setInternalExpanded(true),
    }),
    [isRecording, startRecording]
  );

  React.useEffect(() => {
    onRecordingChange?.(isRecording);
  }, [isRecording, onRecordingChange]);

  const isIdle =
    !isRecording &&
    !isProcessing &&
    !showPermissionHelp &&
    !showPermissionSuccess &&
    !micError &&
    !isRequestingPermission;

  // When idle, the unified composer's own microphone button is the single trigger (zero duplicate UI).
  if (isIdle) {
    return null;
  }

  return (
    <div className="w-full space-y-2 animate-in fade-in slide-in-from-bottom-2 duration-200">
      {/* 1. Permission Granted Toast Strip */}
      {showPermissionSuccess && !isRecording && !isProcessing && (
        <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200/90 text-emerald-900 text-xs flex items-center justify-between gap-2 shadow-2xs">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span className="font-medium">
              Microphone ready —{" "}
              {hasPatient && patientName
                ? `dictating for ${patientName}.`
                : "patient details mentioned will auto-fill."}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowPermissionSuccess(false)}
            className="text-emerald-700 hover:text-emerald-950 p-0.5 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 2. Requesting Browser Permission Strip */}
      {isRequestingPermission && !isRecording && !isProcessing && (
        <div className="px-3.5 py-2.5 rounded-xl bg-blue-50 border border-blue-200/90 text-blue-900 text-xs flex items-center gap-2.5 shadow-2xs">
          <Loader2 className="h-4 w-4 text-[#2563EB] animate-spin shrink-0" />
          <span className="font-medium">
            Requesting microphone access — click <strong>Allow</strong> in your browser prompt to start dictating.
          </span>
        </div>
      )}

      {/* 3. Live Recording Console (Precision Waveform + Timer + Controls) */}
      {isRecording && (
        <div className="rounded-2xl border border-rose-200/90 bg-white shadow-sm overflow-hidden transition-all duration-200">
          <div className="px-3.5 py-2 bg-rose-50/70 border-b border-rose-100 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="relative flex h-2.5 w-2.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-600" />
              </span>
              <span className="text-[11px] font-semibold text-rose-900">Recording Voice Note</span>
              <span className="font-mono text-xs font-bold text-slate-900 tabular-nums bg-white px-2 py-0.5 rounded-md border border-rose-200/70">
                {formatTimer(recordingSeconds)}
              </span>
              <span className="text-[10px] text-slate-400 hidden sm:inline">/ 3:00</span>
            </div>

            <span
              className={cn(
                "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border transition-colors duration-150",
                audioVolume > 10
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : "bg-white text-slate-500 border-slate-200"
              )}
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  audioVolume > 10 ? "bg-emerald-500 animate-pulse" : "bg-slate-400"
                )}
              />
              {audioVolume > 10 ? `Voice Active (${audioVolume}%)` : "Listening..."}
            </span>
          </div>

          <div className="p-3 space-y-2.5">
            <div className="rounded-xl bg-slate-50/80 border border-slate-200/70 p-1.5">
              <canvas
                ref={canvasRef}
                width={520}
                height={52}
                className="w-full h-12 block rounded-lg"
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={discardRecording}
                className="h-8 px-2.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 text-xs font-medium gap-1.5 active:scale-95 transition-all cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Discard
              </Button>

              <Button
                type="button"
                onClick={stopRecording}
                className="h-8 px-4 rounded-full bg-[#2563EB] hover:bg-blue-700 text-white font-semibold text-xs gap-1.5 shadow-xs active:scale-95 transition-all cursor-pointer"
              >
                <Square className="h-3 w-3 fill-current" />
                Stop &amp; Extract
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* 4. Multi-Stage Extraction Progress Card */}
      {isProcessing && !isRecording && (
        <div className="rounded-2xl border border-blue-200/80 bg-white p-3.5 shadow-xs space-y-2.5 animate-in fade-in duration-200">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-7 w-7 rounded-lg bg-blue-50 border border-blue-200/80 text-[#2563EB] flex items-center justify-center shrink-0">
                <Loader2 className="h-4 w-4 animate-spin" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 truncate">
                  {statusMessage || "Analyzing clinical dictation..."}
                </p>
                <p className="text-[11px] text-slate-500 truncate">
                  Extracting symptoms, grounding formulary &amp; verifying allergy safety
                </p>
              </div>
            </div>
            <span className="shrink-0 text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 rounded-full">
              Draft Only · HITL
            </span>
          </div>

          <div className="h-1 w-full rounded-full bg-slate-100 overflow-hidden">
            <div className="h-full w-2/3 rounded-full bg-[#2563EB] animate-pulse" />
          </div>
        </div>
      )}

      {/* 5. Permission Recovery Card (When browser blocks microphone) */}
      {showPermissionHelp && micPermission === "denied" && !isRecording && !isProcessing && (
        <div className="p-3.5 rounded-2xl bg-amber-50/90 border border-amber-200 text-slate-800 text-xs shadow-2xs">
          <div className="flex items-start gap-3">
            <div className="h-8 w-8 rounded-lg bg-amber-100 border border-amber-300 text-amber-800 flex items-center justify-center shrink-0">
              <Lock className="h-4 w-4" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-1">
                <span className="font-bold text-amber-950 text-xs">
                  Microphone Permission Blocked
                </span>
                <button
                  type="button"
                  onClick={() => setShowPermissionHelp(false)}
                  className="text-amber-700 hover:text-amber-950 p-0.5 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="text-[11px] text-amber-900 mt-1 leading-relaxed">
                Click the site settings/lock icon next to the URL, switch <strong>Microphone</strong> to{" "}
                <strong className="text-emerald-700">Allow</strong>, then click Re-check below — or simply type your clinical notes in the composer.
              </p>
              <div className="mt-2.5 flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={requestMicPermission}
                  className="h-7 text-xs bg-amber-600 hover:bg-amber-700 text-white font-semibold gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="h-3 w-3" />
                  Re-check Microphone
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {micError && !showPermissionHelp && micPermission !== "denied" && !isRecording && (
        <div className="px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-between gap-2 text-xs text-rose-700">
          <div className="flex items-center gap-1.5">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span className="font-medium">Microphone error: {micError}</span>
          </div>
          <button
            type="button"
            onClick={() => setMicError(null)}
            className="text-rose-500 hover:text-rose-800 p-0.5 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
});

DictationWorkspace.displayName = "DictationWorkspace";
