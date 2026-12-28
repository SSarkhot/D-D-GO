import os,io,sys,contextlib,time, torch, soundfile as sf
out=sys.stdout.buffer
sys.stdout=sys.stderr
torch.set_num_threads(7)
from qwen_tts import Qwen3TTSModel
t=time.time()
model=Qwen3TTSModel.from_pretrained(os.path.join(os.environ["LANTERN_QWEN"],"model"),device_map='cpu',dtype=torch.float32,attn_implementation='sdpa',local_files_only=True)
print('Loaded',time.time()-t,flush=True)
torch.manual_seed(531)
w,s=model.generate_voice_design(text=sys.stdin.buffer.read().decode("utf8"),language="English",instruct="An older Englishman from the north of England, telling a ghost story by the hearth to friends. Warm, resonant, lightly weathered baritone. Natural conversational British vowels and connected, gently lilting phrases. Begin with quiet matter-of-fact warmth. Lean in and drop to a hushed, genuinely curious question. Understated and intimate, no announcer cadence or cheerfulness.",max_new_tokens=360)
buf=io.BytesIO()
sf.write(buf,w[0],s,format="WAV")
out.write(buf.getvalue())
print(len(w[0])/s,time.time()-t)
