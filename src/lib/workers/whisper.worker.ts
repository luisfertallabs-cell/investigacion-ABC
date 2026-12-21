/// <reference lib="webworker" />
// Transcribe audio de 16 kHz en el navegador con Whisper (transformers.js). Nada sale de la
// computadora salvo la descarga del modelo la primera vez (queda en la caché del navegador).
import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers'
// El motor de ONNX se sirve desde el propio sitio, no desde un CDN.
import ortMjs from '../../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.mjs?url'
import ortWasm from '../../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm?url'

const onnx = env.backends.onnx as { wasm?: { wasmPaths?: unknown } }
if (onnx.wasm) onnx.wasm.wasmPaths = { mjs: new URL(ortMjs, self.location.href).href, wasm: new URL(ortWasm, self.location.href).href }

const MODEL = 'onnx-community/whisper-base'
// Bloques de 5 minutos; dentro de cada uno, Whisper usa ventanas de 30 s con traslape para no cortar palabras.
const BLOCK_S = 300
const WINDOW = BLOCK_S * 16000
let asr: AutomaticSpeechRecognitionPipeline | null = null

async function load() {
  if (asr) return asr
  const progress_callback = (p: { status: string; progress?: number }) => {
    if (p.status === 'progress_total') self.postMessage({ type: 'model', progress: Math.round(p.progress ?? 0) })
  }
  // WebGPU solo si hay un adaptador real; si falla una carga, la biblioteca no deja reintentar con wasm.
  let gpu = false
  try {
    const nav = navigator as unknown as { gpu?: { requestAdapter: () => Promise<unknown> } }
    gpu = !!(nav.gpu && (await nav.gpu.requestAdapter()))
  } catch { gpu = false }
  asr = await pipeline('automatic-speech-recognition', MODEL, gpu
    ? { device: 'webgpu', dtype: { encoder_model: 'fp32', decoder_model_merged: 'q4' }, progress_callback }
    : { device: 'wasm', dtype: 'q8', progress_callback }) as AutomaticSpeechRecognitionPipeline
  return asr
}

self.onmessage = async (e: MessageEvent<{ audio: Float32Array }>) => {
  try {
    const pipe = await load()
    const audio = e.data.audio
    const total = Math.max(1, Math.ceil(audio.length / WINDOW))
    const segments: { t: number; text: string }[] = []
    self.postMessage({ type: 'progress', done: 0, total })
    for (let i = 0; i < total; i++) {
      const offset = i * BLOCK_S
      const chunk = audio.subarray(i * WINDOW, (i + 1) * WINDOW)
      const out = (await pipe(chunk, { language: 'spanish', task: 'transcribe', return_timestamps: true, chunk_length_s: 30, stride_length_s: 5 })) as unknown as {
        text: string; chunks?: { timestamp: [number, number | null]; text: string }[]
      }
      if (out.chunks?.length) {
        for (const c of out.chunks) if (c.text.trim()) segments.push({ t: Math.round(offset + (c.timestamp[0] ?? 0)), text: c.text.trim() })
      } else if (out.text.trim()) segments.push({ t: offset, text: out.text.trim() })
      self.postMessage({ type: 'progress', done: i + 1, total })
    }
    self.postMessage({ type: 'done', segments })
  } catch (err) {
    self.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) })
  }
}
