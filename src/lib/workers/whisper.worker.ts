/// <reference lib="webworker" />
// Transcribe audio de 16 kHz en el navegador con Whisper (transformers.js). Nada sale de la
// computadora salvo la descarga del modelo la primera vez (queda en la caché del navegador).
import { pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers'

const MODEL = 'onnx-community/whisper-base'
const WINDOW = 30 * 16000
let asr: AutomaticSpeechRecognitionPipeline | null = null

async function load() {
  if (asr) return asr
  const progress_callback = (p: { status: string; progress?: number }) => {
    if (p.status === 'progress_total') self.postMessage({ type: 'model', progress: Math.round(p.progress ?? 0) })
  }
  const gpu = 'gpu' in navigator
  try {
    asr = await pipeline('automatic-speech-recognition', MODEL, gpu
      ? { device: 'webgpu', dtype: { encoder_model: 'fp32', decoder_model_merged: 'q4' }, progress_callback }
      : { device: 'wasm', dtype: 'q8', progress_callback }) as AutomaticSpeechRecognitionPipeline
  } catch {
    asr = await pipeline('automatic-speech-recognition', MODEL, { device: 'wasm', dtype: 'q8', progress_callback }) as AutomaticSpeechRecognitionPipeline
  }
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
      const offset = i * 30
      const chunk = audio.subarray(i * WINDOW, (i + 1) * WINDOW)
      const out = (await pipe(chunk, { language: 'spanish', task: 'transcribe', return_timestamps: true })) as unknown as {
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
