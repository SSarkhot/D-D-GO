import { createHash } from "node:crypto";
import { generate } from "./localSpeech.ts";
import { KokoroTTS } from "kokoro-js";
import fs from "node:fs";
import path from "node:path";
import { cast, originals, profile } from "./speakers.ts";
const styles = new Map<string, Float32Array>();
function vector(name: (typeof originals)[number]) {
  let v = styles.get(name);
  if (!v) {
    const bytes = fs.readFileSync(
      new URL("../voices/" + name + ".bin", import.meta.resolve("kokoro-js")),
    );
    v = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
    styles.set(name, v);
  }
  return v;
}
// Blend the length-matched Kokoro style vectors before one inference pass.
function blend(
  engine: KokoroTTS,
  second: (typeof originals)[number],
  mix: number,
) {
  const weights = vector(second);
  const model = new Proxy(engine.model, {
    apply(target, receiver, args) {
      const { input_ids, style } = args[0];
      const start = 256 * Math.min(Math.max(input_ids.dims.at(-1) - 2, 0), 509);
      if (style.data.length !== 256 || weights.length < start + 256)
        throw Error("Unknown Kokoro style format");
      for (let i = 0; i < 256; i++)
        style.data[i] = style.data[i] * (1 - mix) + weights[start + i] * mix;
      return Reflect.apply(target, receiver, args);
    },
  });
  return new KokoroTTS(model, engine.tokenizer);
}
let loading: Promise<KokoroTTS> | undefined;
const dir = path.resolve("data/kokoro");
function model() {
  for (const file of [
    "config.json",
    "tokenizer.json",
    "tokenizer_config.json",
    "onnx/model_quantized.onnx",
  ])
    if (!fs.existsSync(path.join(dir, file)))
      throw Error("Missing local voice model");
  loading ??= KokoroTTS.from_pretrained(dir, {
    dtype: "q8",
    device: "cpu",
  }).catch((e) => {
    loading = undefined;
    throw e;
  });
  return loading;
}
export function cachePath(speech: string) {
  return path.resolve(
    "data/voice-cache",
    createHash("sha256")
      .update("moorland-v1:" + speech)
      .digest("hex") + ".wav",
  );
}
let tail = Promise.resolve();
const cache = new Map<string, Promise<Buffer>>();
export function render(speech: string, voice: (typeof cast)[number]) {
  const key = JSON.stringify([voice, speech]);
  const cached = cache.get(key);
  if (cached) return cached;
  const p = tail.then(async () => {
    if (voice === "qwen_moorland") {
      const file = cachePath(speech);
      try {
        const wav = fs.readFileSync(file);
        if (
          wav.readUInt32LE(4) + 8 === wav.length &&
          wav.toString("ascii", 0, 4) === "RIFF"
        )
          return wav;
      } catch {}
      const wav = await generate(speech, voice);
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, wav);
      } catch {
        /* Playback still works without a writable cache. */
      }
      return wav;
    }
    if (voice.startsWith("pocket_")) return generate(speech, voice);
    const engine = await model();
    const role = profile(voice);
    const performer = role ? blend(engine, role.second, role.mix) : engine;
    const urgency =
      /!|\b(?:rush|charge|dives?|strikes?|bursts?|sprint|run)\b/i.test(speech);
    const quiet =
      /…|\b(?:whisper|silence|silent|shadows?|quiet|breathes?)\b/i.test(speech);
    const speed = role ? role.pace * (urgency ? 1.07 : quiet ? 0.95 : 1) : 1;
    const audio = await performer.generate(speech, {
      voice: role?.lead ?? (voice as (typeof originals)[number]),
      speed,
    });
    const wav = Buffer.from(audio.toWav());
    if (wav.length < 1000) throw Error("Empty narration");
    return wav;
  });
  tail = p.then(
    () => {},
    () => {
      cache.delete(key);
    },
  );
  if (cache.size >= 28) cache.delete(cache.keys().next().value!);
  cache.set(key, p);
  return p;
}
