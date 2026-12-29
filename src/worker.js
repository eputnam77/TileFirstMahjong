// The engine's Web Worker.
import { answer } from './engine.js';

self.onmessage = ({ data: { id, job } }) => {
  try { self.postMessage({ id, result: answer(job) }); } catch (e) { self.postMessage({ id, error: String(e) }); }
};
