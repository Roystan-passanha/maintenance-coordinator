// Where the desk's data is kept. Today that is this browser's storage, with made-up sample data on first visit.
// Every screen reads and writes through load() and save(), so a shared database (Firebase, Supabase) can replace this one file later.
import { sampleData } from './sample.js';

const KEY = 'service-desk:v3';
let memory = null;
export function load(now = Date.now()) {
  try { const raw = localStorage.getItem(KEY); if (raw) { const d = JSON.parse(raw); if (d && d.version === 3 && Array.isArray(d.jobs)) return d; } } catch (e) { /* fall through */ }
  return memory || sampleData(now);
}
/** Returns false when the browser would not keep the data (private window, or storage full of photos). */
export function save(state) { memory = state; try { localStorage.setItem(KEY, JSON.stringify(state)); return true; } catch (e) { return false; } }
export function reset(now = Date.now()) { try { localStorage.removeItem(KEY); } catch (e) { /* nothing to clear */ } memory = null; return sampleData(now); }
