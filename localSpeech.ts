import { execFile } from "node:child_process";
import path from "node:path";
const pocket = `import {load,encodeWav} from 'pocket-tts-onnx';
console.log=console.error;
const model=await load({modelsUrl:'./',language:'english'});
let text='';
process.stdin.setEncoding('utf8');
for await(const part of process.stdin) text+=part;
const audio=await model.speak(text,{voice:process.argv[1],temperature:.66,seed:214,decodeSteps:4});
process.stdout.write(Buffer.from(encodeWav(audio,model.sampleRate)));`;
export function generate(speech: string, voice: string) {
  const slow = voice === "qwen_moorland";
  const home = process.env.LANTERN_QWEN || path.resolve("data/qwen");
  return new Promise<Buffer>((resolve, reject) => {
    const child = execFile(
      slow ? path.join(home, ".venv/Scripts/python.exe") : process.execPath,
      slow
        ? ["-B", "moorland.py"]
        : ["--input-type=module", "-e", pocket, voice.slice(7)],
      {
        cwd: slow ? process.cwd() : path.resolve("data/audition"),
        windowsHide: true,
        timeout: slow ? 600000 : 90000,
        maxBuffer: 8000000,
        encoding: "buffer",
        env: {
          ...process.env,
          HF_HUB_OFFLINE: "1",
          HF_HUB_DISABLE_TELEMETRY: "1",
          LANTERN_QWEN: home,
        },
      },
      (err, wav) => {
        if (err || wav.length < 1000 || wav.toString("ascii", 0, 4) !== "RIFF")
          reject(Error("Local speech synthesis failed"));
        else resolve(wav);
      },
    );
    child.stdin!.on("error", () => {});
    child.stdin!.end(speech);
  });
}
