import test from 'node:test'
import assert from 'node:assert/strict'
import {lines} from '../speakers.ts'
import {render} from '../kokoro.ts'
import fs from 'node:fs'
test('Kokoro alternates quoted speech and narration',()=>{
 const parts=lines('“Hello!” Vale looks up. "Stay there."')
 assert.deepEqual(parts.map(x=>x.dialogue),[true,false,true])
 assert.ok(parts.every(x=>x.speech.length<=190))
})
test('Local Kokoro produces audible distinct WAVs',{skip:!fs.existsSync('data/kokoro/onnx/model_quantized.onnx')},async()=>{
 const a=await render('Hello.','bf_lily'),b=await render('Hello.','bm_george')
 for(const wav of [a,b]){assert.equal(wav.toString('ascii',0,4),'RIFF');assert.equal(wav.readUInt32LE(24),24000);assert.ok(wav.subarray(44).some(x=>x>0))}
 assert.ok(!a.equals(b));assert.equal(await render('Hello.','bf_lily'),a)
})
