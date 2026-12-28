export async function record() {
  if (!navigator.mediaDevices?.getUserMedia)
    throw Error("Use trusted HTTPS or localhost for voice.");
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      noiseSuppression: true,
      echoCancellation: true,
      autoGainControl: true,
    },
  });
  try {
    const recorder = new MediaRecorder(stream);
    const parts: Blob[] = [];
    recorder.ondataavailable = (e) => parts.push(e.data);
    const done = new Promise<Blob>((resolve, reject) => {
      recorder.onerror = () => {
        stream.getTracks().forEach((t) => t.stop());
        reject(Error("Recording failed"));
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        try {
          const ctx = new OfflineAudioContext(1, 480000, 16000);
          const audio = await ctx.decodeAudioData(
            await new Blob(parts).arrayBuffer(),
          );
          const len = Math.min(audio.length, 480000);
          const buf = new ArrayBuffer(44 + 2 * len),
            d = new DataView(buf);
          const str = (i: number, s: string) =>
            [...s].forEach((c, j) => d.setUint8(i + j, c.charCodeAt(0)));
          str(0, "RIFF");
          str(8, "WAVEfmt ");
          str(36, "data");
          for (const [i, n] of [
            [4, 36 + 2 * len],
            [16, 16],
            [24, 16000],
            [28, 32000],
            [40, 2 * len],
          ])
            d.setUint32(i, n, true);
          for (const [i, n] of [
            [20, 1],
            [22, 1],
            [32, 2],
            [34, 16],
          ])
            d.setUint16(i, n, true);
          audio
            .getChannelData(0)
            .subarray(0, len)
            .forEach((x, i) =>
              d.setInt16(
                44 + i * 2,
                Math.max(-1, Math.min(1, x)) * 32767,
                true,
              ),
            );
          resolve(new Blob([buf], { type: "audio/wav" }));
        } catch (e) {
          reject(e);
        }
      };
    });
    recorder.start();
    return {
      done,
      stop: () => {
        if (recorder.state === "recording") recorder.stop();
      },
    };
  } catch (e) {
    stream.getTracks().forEach((t) => t.stop());
    throw e;
  }
}
