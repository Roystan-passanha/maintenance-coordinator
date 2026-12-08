// Rules for the service desk: job stages, who may do what, quotes, booking clashes, alerts and the manager's numbers.
// No browser code here, so all of it is covered by `node --test`.

export const STAGES = [['new', 'New request'], ['quoted', 'Quote sent'], ['confirmed', 'Confirmed'], ['scheduled', 'Scheduled'], ['enroute', 'On the way'], ['onsite', 'Arrived'], ['working', 'In progress'], ['revisit', 'Must come again'], ['done', 'Work done'], ['closed', 'Closed'], ['cancelled', 'Cancelled']];
export const stageName = s => (STAGES.find(x => x[0] === s) || ['', s])[1];
export const OPEN = new Set(['new', 'quoted', 'confirmed', 'scheduled', 'enroute', 'onsite', 'working', 'revisit', 'done']);
export const REASONS = ['Tools not available', 'Part needs to be bought', 'Customer not at home', 'No access to the area', 'Job is bigger than quoted', 'Ran out of time'];
export const PAY = ['Cash', 'Card', 'Bank transfer'];

/** What each role may do at each stage. The page only shows a button when this allows it. */
const MOVES = {
  quote:      { role: 'agent', from: ['new', 'quoted'], to: 'quoted' },
  accept:     { role: 'customer', from: ['quoted'], to: 'confirmed' },
  schedule:   { role: 'agent', from: ['confirmed', 'scheduled', 'revisit'], to: 'scheduled' },
  depart:     { role: 'worker', from: ['scheduled'], to: 'enroute' },
  arrive:     { role: 'worker', from: ['enroute'], to: 'onsite' },
  start:      { role: 'worker', from: ['onsite'], to: 'working' },
  finish:     { role: 'worker', from: ['working'], to: 'done' },
  comeAgain:  { role: 'worker', from: ['onsite', 'working'], to: 'revisit' },
  close:      { role: 'agent', from: ['done'], to: 'closed' },
  reopen:     { role: 'agent', from: ['done', 'closed'], to: 'revisit' },
  cancel:     { role: 'agent', from: ['new', 'quoted', 'confirmed', 'scheduled', 'revisit'], to: 'cancelled' }
};
export const can = (job, move, role) => Boolean(MOVES[move] && MOVES[move].role === role && MOVES[move].from.includes(job.status));
export const moveTo = move => MOVES[move].to;

export const pad = (n, w = 4) => String(n).padStart(w, '0');
export const isoDate = t => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1, 2)}-${pad(d.getDate(), 2)}`; };
export const hhmm = t => { const d = new Date(t); return `${pad(d.getHours(), 2)}:${pad(d.getMinutes(), 2)}`; };
/** Start of a booked visit in milliseconds, or null when the job has no slot. */
export function slotStart(job) { const s = job.schedule; if (!s || !s.date || !s.time) return null; const [y, m, d] = s.date.split('-').map(Number), [h, mi] = s.time.split(':').map(Number); return new Date(y, m - 1, d, h, mi).getTime(); }
export const slotEnd = job => { const a = slotStart(job); return a === null ? null : a + (job.schedule.mins || 60) * 60e3; };

/** Which service a customer's message is most likely about, from the words in it. */
export function detectService(text, services) {
  const t = ` ${String(text || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ')} `;
  let best = null, score = 0;
  for (const s of services) { let n = 0; for (const k of s.keywords || []) if (t.includes(` ${k} `) || t.includes(` ${k}s `)) n += k.includes(' ') ? 2 : 1; if (n > score) { score = n; best = s; } }
  return best;
}
/** What the agent still has to find out before a quote can go out. */
export function missing(customer, job) {
  const out = [];
  if (!customer.name || /^customer\b/i.test(customer.name)) out.push('the customer\'s name');
  if (!customer.address) out.push('the address (building, flat number, area)');
  if (!job.service) out.push('which service is needed');
  if (!job.desc || job.desc.length < 12) out.push('a short description of the problem');
  return out;
}

export const linesTotal = lines => lines.reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.price) || 0), 0);
/** Quote plus the extra work the customer has approved. */
export function jobTotal(job) { return linesTotal(job.quote ? job.quote.lines : []) + (job.extra || []).filter(e => e.status === 'approved').reduce((a, e) => a + e.price, 0); }
export const partsCost = job => (job.parts || []).reduce((a, p) => a + (Number(p.cost) || 0), 0);

/** Other jobs that overlap a slot for the same service person. */
export function clashes(jobs, workerId, date, time, mins, exceptId = '') {
  const probe = { schedule: { date, time, mins } }, a = slotStart(probe), b = slotEnd(probe);
  if (a === null) return [];
  return jobs.filter(j => j.id !== exceptId && j.schedule && j.schedule.worker === workerId && ['scheduled', 'enroute', 'onsite', 'working'].includes(j.status) && slotStart(j) !== null && slotStart(j) < b && slotEnd(j) > a);
}

/** True when the same customer had the same service finished in the 30 days before this request. */
export function isRepeat(job, jobs) {
  return jobs.some(j => j.id !== job.id && j.customer === job.customer && j.service && j.service === job.service && j.doneAt && j.doneAt < job.createdAt && job.createdAt - j.doneAt < 30 * 86400e3);
}

/** Things that need someone's attention now. tone is late, warn or info. */
export function alerts(state, now) {
  const out = [], name = id => (state.workers.find(w => w.id === id) || { name: 'Nobody' }).name, cust = id => (state.customers.find(c => c.id === id) || { name: 'Customer' }).name;
  for (const j of state.jobs) {
    const a = slotStart(j), b = slotEnd(j), who = `${j.id} · ${cust(j.customer)}`;
    if (j.status === 'new' && now - j.createdAt > 30 * 60e3) out.push({ tone: 'warn', job: j.id, text: `${who}: no quote sent yet, ${Math.round((now - j.createdAt) / 60e3)} minutes after the request.` });
    if (j.status === 'quoted' && j.quote && now - j.quote.sentAt > 24 * 3600e3) out.push({ tone: 'info', job: j.id, text: `${who}: quote sent over a day ago with no answer. Follow up.` });
    if (j.status === 'confirmed') out.push({ tone: 'warn', job: j.id, text: `${who}: confirmed by the customer but nobody is assigned.` });
    if (j.status === 'scheduled' && a !== null && now > a - 30 * 60e3 && now < a) out.push({ tone: 'warn', job: j.id, text: `${who}: starts in ${Math.max(1, Math.round((a - now) / 60e3))} minutes and ${name(j.schedule.worker)} has not left yet.` });
    if (j.status === 'scheduled' && a !== null && now >= a) out.push({ tone: 'late', job: j.id, text: `${who}: was due to start at ${j.schedule.time} and ${name(j.schedule.worker)} has not left.` });
    if (['enroute', 'onsite', 'working'].includes(j.status) && b !== null && now > b + 15 * 60e3) out.push({ tone: 'late', job: j.id, text: `${who}: running ${Math.round((now - b) / 60e3)} minutes past its slot.` });
    if (j.status === 'revisit') out.push({ tone: 'warn', job: j.id, text: `${who}: needs another visit (${j.revisitReason || 'no reason given'}). Book it.` });
    if ((j.extra || []).some(e => e.status === 'pending')) out.push({ tone: 'warn', job: j.id, text: `${who}: extra work is waiting for the customer's approval.` });
    if (j.status === 'done') out.push({ tone: 'info', job: j.id, text: `${who}: work is done. Check the photos and close the job.` });
    if (['done', 'closed'].includes(j.status) && (!j.payment || j.payment.status !== 'paid') && jobTotal(j) > 0 && j.doneAt && now - j.doneAt > 24 * 3600e3) out.push({ tone: 'warn', job: j.id, text: `${who}: finished over a day ago and still unpaid.` });
  }
  const rank = { late: 0, warn: 1, info: 2 };
  return out.sort((x, y) => rank[x.tone] - rank[y.tone]);
}

/** The manager's numbers. */
export function metrics(state, now) {
  const jobs = state.jobs, week = now - 7 * 86400e3;
  const finished = jobs.filter(j => j.doneAt), closedWeek = finished.filter(j => j.doneAt >= week);
  const visitsOf = j => (j.visits || []).length;
  const hours = finished.map(j => (j.doneAt - j.createdAt) / 3600e3).sort((a, b) => a - b);
  const rated = jobs.filter(j => j.rating);
  const billed = finished.reduce((a, j) => a + jobTotal(j), 0), paid = finished.filter(j => j.payment && j.payment.status === 'paid').reduce((a, j) => a + (j.payment.amount || jobTotal(j)), 0);
  const byWorker = state.workers.map(w => { const mine = jobs.filter(j => j.schedule && j.schedule.worker === w.id); const done = mine.filter(j => j.doneAt); const stars = done.filter(j => j.rating).map(j => j.rating.stars);
    return { id: w.id, name: w.name, open: mine.filter(j => OPEN.has(j.status) && j.status !== 'done').length, done: done.length, revisits: mine.filter(j => visitsOf(j) > 1 || j.status === 'revisit').length, rating: stars.length ? stars.reduce((a, b) => a + b, 0) / stars.length : null }; });
  const byService = state.services.map(s => ({ name: s.name, count: jobs.filter(j => j.service === s.id).length, value: jobs.filter(j => j.service === s.id && j.doneAt).reduce((a, j) => a + jobTotal(j), 0) })).filter(s => s.count).sort((a, b) => b.count - a.count);
  return {
    open: jobs.filter(j => OPEN.has(j.status)).length, unassigned: jobs.filter(j => j.status === 'confirmed').length, doneWeek: closedWeek.length,
    late: alerts(state, now).filter(a => a.tone === 'late').length,
    medianHours: hours.length ? hours[Math.floor(hours.length / 2)] : null,
    firstTime: finished.length ? finished.filter(j => visitsOf(j) <= 1).length / finished.length : null,
    repeats: jobs.filter(j => isRepeat(j, jobs)).length,
    rating: rated.length ? rated.reduce((a, j) => a + j.rating.stars, 0) / rated.length : null, rated: rated.length,
    billed, paid, unpaid: billed - paid, byWorker, byService,
    byStage: STAGES.map(([k, name]) => ({ key: k, name, count: jobs.filter(j => j.status === k).length })).filter(s => s.count)
  };
}

/** A new record with every field present, so the rest of the code never has to check for gaps. */
export const blankJob = () => ({ id: '', customer: '', service: '', title: '', desc: '', status: 'new', createdAt: 0, agent: '', quote: null, schedule: null, extra: [], parts: [], photos: [], visits: [], signoff: null, payment: { status: 'unpaid', method: '', amount: 0, at: 0 }, rating: null, timeline: [], revisitReason: '', doneAt: 0, closedAt: 0 });
