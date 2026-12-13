import { KokoroTTS } from 'kokoro-js';

let engine: Promise<KokoroTTS> | undefined;
let queue = Promise.resolve();
type VoiceRequest = { id: number; text: string };
const worker = self as unknown as {
  onmessage: ((event: MessageEvent<VoiceRequest>) => void) | null;
  postMessage: (value: unknown, transfer?: Transferable[]) => void;
};

worker.onmessage = ({ data: { id, text } }) => {
  queue = queue.then(async () => {
    try {
      engine ??= KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
        dtype: 'q8', device: 'wasm',
        progress_callback: (progress) => {
          if (progress.status === 'progress' && progress.file.endsWith('.onnx')) {
            worker.postMessage({ id, progress: Math.round(progress.progress) });
          }
        },
      }).catch(error => { engine = undefined; throw error; });
      const audio = await (await engine).generate(text, { voice: 'bm_george', speed: 0.96 });
      const wav = audio.toWav();
      worker.postMessage({ id, wav }, [wav]);
    } catch {
      worker.postMessage({ id, error: true });
    }
  });
};
