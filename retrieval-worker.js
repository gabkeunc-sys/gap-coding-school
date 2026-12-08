import {env, pipeline} from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist/transformers.min.js';

env.allowLocalModels = false;
env.backends.onnx.wasm.numThreads = 1;
let encoder, vectors;
self.onmessage = async ({data: {id, documents, query}}) => {
  try {
    encoder ??= await pipeline('feature-extraction', 'Xenova/paraphrase-multilingual-MiniLM-L12-v2', {device:'wasm', dtype:'q8'});
    const options = {pooling:'mean', normalize:true};
    if (!vectors) vectors = (await encoder(documents, options)).tolist();
    const [target] = (await encoder(query, options)).tolist();
    const scores = vectors.map(row => row.reduce((sum, value, index) => sum + value * target[index], 0));
    if (!scores.every(Number.isFinite)) throw Error('invalid embedding');
    self.postMessage({id, scores});
  } catch {
    self.postMessage({id, error:true});
  }
};
