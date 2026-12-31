/**
 * Live dictation in the browser: the microphone sound goes to the speech model while the
 * person speaks, and the words come back at once.
 *
 * It never has to work. The normal recording runs next to it, and `finish()` returns null
 * when anything went wrong, so the recording is sent instead and no words are lost.
 */

const SOCKET_URL =
  "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained";
const SAMPLE_RATE = 16_000;
/** Sound that waits for the connection to open. A minute is far more than it ever needs. */
const MAX_WAITING_CHUNKS = 600;

/** Runs on the audio thread. Turns the sound into 16 kHz pieces of a tenth of a second. */
const WORKLET = `
registerProcessor("eva-speech", class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.step = sampleRate / ${SAMPLE_RATE};
    this.sum = 0; this.count = 0; this.position = 0;
    this.out = new Int16Array(${SAMPLE_RATE / 10}); this.filled = 0;
    this.port.onmessage = () => {
      this.port.postMessage(this.out.slice(0, this.filled));
      this.port.postMessage("end");
      this.filled = 0;
    };
  }
  process(inputs) {
    const input = inputs[0][0];
    if (!input) return true;
    for (let i = 0; i < input.length; i++) {
      this.sum += input[i]; this.count++; this.position++;
      if (this.position < this.step) continue;
      this.position -= this.step;
      const value = Math.max(-1, Math.min(1, this.sum / this.count));
      this.out[this.filled++] = value * 32767;
      this.sum = 0; this.count = 0;
      if (this.filled === this.out.length) {
        this.port.postMessage(this.out.slice());
        this.filled = 0;
      }
    }
    return true;
  }
});`;

function toBase64(samples: Int16Array): string {
  const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
  let text = "";
  for (let i = 0; i < bytes.length; i++) text += String.fromCharCode(bytes[i]);
  return btoa(text);
}

interface SpeechMessage {
  setupComplete?: unknown;
  serverContent?: {
    interimInputTranscription?: { text?: string };
    inputTranscription?: { text?: string };
    generationComplete?: boolean;
    turnComplete?: boolean;
  };
}

export class LiveSpeech {
  private socket: WebSocket | null = null;
  private node: AudioWorkletNode | null = null;
  private waiting: string[] = [];
  private open = false;
  private failed = false;
  private closed = false;
  private finalText = "";
  private interimText = "";
  private settle: (() => void) | null = null;
  private soundEnded: (() => void) | null = null;

  constructor(private readonly onText: (text: string) => void) {}

  /** Opens the connection. Sound that arrives earlier is kept and sent afterwards. */
  async connect(branchId: string | null): Promise<void> {
    try {
      const res = await fetch("/api/crm/copilot/live-speech", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ branchId }),
      });
      const pass = (await res.json().catch(() => null)) as { token?: string; model?: string } | null;
      if (!res.ok || !pass?.token || this.closed) return this.fail();

      const socket = new WebSocket(`${SOCKET_URL}?access_token=${encodeURIComponent(pass.token)}`);
      socket.binaryType = "arraybuffer";
      this.socket = socket;
      socket.onopen = () => this.send({ setup: { model: `models/${pass.model}` } });
      socket.onerror = () => this.fail();
      socket.onclose = () => this.fail();
      socket.onmessage = (event: MessageEvent<string | ArrayBuffer>) => {
        const raw = typeof event.data === "string" ? event.data : new TextDecoder().decode(event.data);
        this.read(JSON.parse(raw) as SpeechMessage);
      };
    } catch {
      this.fail();
    }
  }

  /** Connects the microphone sound of the running recording. */
  async listen(context: AudioContext, source: MediaStreamAudioSourceNode): Promise<void> {
    const url = URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" }));
    try {
      await context.audioWorklet.addModule(url);
      if (this.closed) return;
      const node = new AudioWorkletNode(context, "eva-speech", { numberOfOutputs: 0 });
      node.port.onmessage = (event: MessageEvent<Int16Array | "end">) => {
        if (event.data === "end") this.soundEnded?.();
        else if (event.data.length > 0) this.push(toBase64(event.data));
      };
      source.connect(node);
      this.node = node;
    } catch {
      this.fail();
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  /** Call while the microphone is still on, so that the last tenth of a second is included. */
  async endSound(): Promise<void> {
    const node = this.node;
    if (!node || this.failed) return;
    await new Promise<void>((resolve) => {
      this.soundEnded = resolve;
      node.port.postMessage("end");
      window.setTimeout(resolve, 150);
    });
    node.disconnect();
    this.node = null;
  }

  /** The complete text, or null when the recording has to be used instead. */
  async finish(timeoutMs: number): Promise<string | null> {
    if (!this.failed) {
      const done = new Promise<void>((resolve) => {
        this.settle = resolve;
        window.setTimeout(resolve, timeoutMs);
      });
      this.push(null);
      await done;
    }
    const complete = !this.failed && this.interimText === "" && this.finalText.trim() !== "";
    this.cancel();
    return complete ? this.finalText.replace(/\s+/g, " ").trim() : null;
  }

  cancel(): void {
    this.closed = true;
    this.node?.disconnect();
    this.node = null;
    this.waiting = [];
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      socket.onclose = null;
      socket.onerror = null;
      socket.onmessage = null;
      socket.close();
    }
  }

  private fail(): void {
    this.failed = true;
    this.settle?.();
  }

  private send(message: unknown): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  /** Sends one piece of sound, or the end of the dictation when it is null. */
  private push(data: string | null): void {
    if (this.failed) return;
    if (!this.open) {
      this.waiting.push(data ?? "");
      if (this.waiting.length > MAX_WAITING_CHUNKS) this.fail();
      return;
    }
    if (data) {
      this.send({
        realtimeInput: { audio: { data, mimeType: `audio/pcm;rate=${SAMPLE_RATE}` } },
      });
    } else {
      this.send({ realtimeInput: { activityEnd: {} } });
    }
  }

  private read(message: SpeechMessage): void {
    if (message.setupComplete) {
      this.open = true;
      this.send({ realtimeInput: { activityStart: {} } });
      for (const data of this.waiting.splice(0)) this.push(data || null);
      return;
    }
    const content = message.serverContent;
    if (!content) return;
    if (content.interimInputTranscription?.text) {
      this.interimText = content.interimInputTranscription.text;
    }
    if (content.inputTranscription?.text) {
      this.finalText = `${this.finalText} ${content.inputTranscription.text}`;
      this.interimText = "";
    }
    this.onText(`${this.finalText} ${this.interimText}`.replace(/\s+/g, " ").trim());
    if (content.generationComplete || content.turnComplete) this.settle?.();
  }
}
