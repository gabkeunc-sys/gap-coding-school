let worker, serial = 0;
const pending = new Map();

function reset() {
  worker?.terminate();
  worker = null;
  for (const finish of pending.values()) finish([]);
}

export function similarities(documents, query) {
  return new Promise(resolve => {
    const id = ++serial;
    const timeout = setTimeout(reset, 120000);
    const finish = scores => {
      clearTimeout(timeout);
      pending.delete(id);
      resolve(scores);
    };
    pending.set(id, finish);
    try {
      if (!worker) {
        worker = new Worker('./retrieval-worker.js?v=chapters1', {type:'module'});
        worker.onmessage = ({data}) => data.error ? reset() : pending.get(data.id)?.(data.scores);
        worker.onerror = reset;
      }
      worker.postMessage({id, documents, query});
    } catch { reset(); }
  });
}
