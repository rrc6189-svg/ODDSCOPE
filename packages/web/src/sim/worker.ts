/// <reference lib="webworker" />
import { createWorkerHandler, type WorkerRequest } from '@oddscope/simulation';

const handle = createWorkerHandler((msg) => self.postMessage(msg));
self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  void handle(e.data);
};
