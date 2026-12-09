// Rules for the service desk: job stages, who may do what, quotes, booking clashes, alerts and the manager's numbers.
// No browser code here, so all of it is covered by `node --test`.

export const STAGES = [['new', 'New request'], ['quoted', 'Quote sent'], ['confirmed', 'Confirmed'], ['scheduled', 'Scheduled'], ['enroute', 'On the way'], ['onsite', 'Arrived'], ['working', 'In progress'], ['revisit', 'Must come again'], ['done', 'Work done'], ['closed', 'Closed'], ['cancelled', 'Cancelled']];
export const stageName = s => (STAGES.find(x => x[0] === s) || ['', s])[1];
export const OPEN = new Set(['new', 'quoted', 'confirmed', 'scheduled', 'enroute', 'onsite', 'working', 'revisit', 'done']);
export const REASONS = ['Tools not available', 'Part needs to be bought', 'Customer not at home', 'No access to the area', 'Job is bigger than quoted', 'Ran out of time'];
export const PAY = ['Cash', 'Card', 'Bank transfer', 'Online'];
export const DECLINE = ['Already on another job at that time', 'Not well today', 'Too far to reach in time', 'Not my kind of work'];

/** What each role may do at each stage. The page only shows a button when this allows it. */
const MOVES = {
  quote:      { role: 'agent', from: ['new', 'quoted'], to: 'quoted' },
  accept:     { role: 'customer', from: ['quoted'], to: 'confirmed' },
  schedule:   { role: 'agent', from: ['confirmed', 'scheduled', 'revisit'], to: 'scheduled' },
  decline:    { role: 'worker', from: ['scheduled'], to: 'confirmed' },
  depart:     { role: 'worker', from: ['scheduled'], to: 'enroute' },
  arrive:     { role: 'worker', from: ['enroute'], to: 'onsite' },
  start:      { role: 'worker', from: ['onsite'], to: 'working' },
  finish:     { role: 'worker', from: ['working'], to: 'done' },
  comeAgain:  { role: 'worker', from: ['onsite', 'working'], to: 'revisit' },
  close:      { role: 'agent', from: ['done'], to: 'closed' },
  reopen:     { role: 'agent', from: ['done', 'closed'], to: 'revisit' },
  cover:      { role: 'agent', from: ['new', 'quoted'], to: 'confirmed' },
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
export function jobTotal(job) { return (job.billing === 'contract' ? 0 : linesTotal(job.quote ? job.quote.lines : [])) + (job.extra || []).filter(e => e.status === 'approved').reduce((a, e) => a + e.price, 0); }
/** What a contract visit is worth, for the accounts department. The customer is not charged for it. */
export const contractValue = job => (job.billing === 'contract' ? linesTotal(job.quote ? job.quote.lines : []) : 0);
/** What the customer still owes: the total less what has been paid so far. */
export const due = job => Math.max(0, Math.round((jobTotal(job) - ((job.payment && job.payment.amount) || 0)) * 100) / 100);
/** Record money received and work out whether the job is now paid in full. */
export function pay(job, method, amount, at, heldBy = '') {
  const p = job.payment;
  p.amount = Math.round(((p.amount || 0) + amount) * 100) / 100; p.method = method; p.at = at;
  if (heldBy) p.held = { by: heldBy, amount: Math.round((((p.held && p.held.amount) || 0) + amount) * 100) / 100, at };
  return settle(job);
}
/** Keep the paid flag in step with the total, for example after extra work is approved. */
export function settle(job) { const p = job.payment; p.status = jobTotal(job) > 0 && due(job) <= 0 ? 'paid' : p.amount > 0 ? 'part' : 'unpaid'; return job; }
/** Cash the service person must take at the door. Zero unless the customer chose cash and still owes money. */
export const cashToCollect = job => (job.payment && job.payment.choice === 'cash' ? due(job) : 0);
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
    if (j.status === 'scheduled' && !j.ack && j.schedule.assignedAt && now - j.schedule.assignedAt > 15 * 60e3 && (a === null || now < a)) out.push({ tone: 'warn', job: j.id, text: `${who}: ${name(j.schedule.worker)} has not accepted the job, ${Math.round((now - j.schedule.assignedAt) / 60e3)} minutes after it was assigned.` });
    const lacking = j.brief && OPEN.has(j.status) && !['done'].includes(j.status) ? j.brief.tools.filter(t => t.state === 'missing').map(t => t.name) : [];
    if (lacking.length && j.schedule) out.push({ tone: 'warn', job: j.id, text: `${who}: ${name(j.schedule.worker)} does not have ${lacking.join(', ')}.` });
    if ((j.thread || []).some(m => m.from === 'worker' && !m.seenAt) && j.schedule) out.push({ tone: 'info', job: j.id, text: `${who}: new message from ${name(j.schedule.worker)}.` });
    if (j.status === 'revisit') out.push({ tone: 'warn', job: j.id, text: `${who}: needs another visit (${j.revisitReason || 'no reason given'}). Book it.` });
    if ((j.extra || []).some(e => e.status === 'pricing')) out.push({ tone: 'late', job: j.id, text: `${who}: ${j.schedule ? name(j.schedule.worker) : 'The service person'} found extra work on site. Price it and ask the customer.` });
    if (j.payment && j.payment.held) out.push({ tone: 'warn', job: j.id, text: `${who}: ${name(j.payment.held.by)} is holding ${state.currency} ${j.payment.held.amount} in cash. Mark it when it is handed in.` });
    if (j.declined && j.status === 'confirmed') out.push({ tone: 'late', job: j.id, text: `${who}: ${name(j.declined.by)} cannot take the job (${j.declined.reason}). Assign someone else.` });
    if ((j.extra || []).some(e => e.status === 'pending')) out.push({ tone: 'warn', job: j.id, text: `${who}: extra work is waiting for the customer's approval.` });
    { const r = nextReminder(j, now); if (r && r.isDue && (!j.payment || !j.payment.held)) out.push({ tone: r.level >= 2 ? 'late' : 'warn', job: j.id, text: r.level === 0 ? `${who}: work is done and ${state.currency} ${r.owes} is unpaid. Send the payment link.` : `${who}: ${state.currency} ${r.owes} unpaid for ${r.days} day${r.days === 1 ? '' : 's'}. Reminder ${r.level} is due.` }); }
    if (j.billing === 'contract' && j.doneAt && !j.accounts) out.push({ tone: 'info', job: j.id, text: `${who}: contract visit finished. Send it to accounts.` });
    if (j.status === 'done') out.push({ tone: 'info', job: j.id, text: `${who}: work is done. Check the photos and close the job.` });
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
export const blankJob = () => ({ id: '', customer: '', service: '', title: '', desc: '', status: 'new', createdAt: 0, agent: '', quote: null, schedule: null, ack: null, brief: null, thread: [], extra: [], parts: [], photos: [], visits: [], signoff: null, billing: 'direct', accounts: null, payment: { status: 'unpaid', choice: '', method: '', amount: 0, at: 0, held: null, reminders: [], linkSeenAt: 0 }, declined: null, rating: null, timeline: [], revisitReason: '', doneAt: 0, closedAt: 0 });

/** Tools to bring and parts that may be needed, taken from the job's service and from every priced line that matches a service. */
export function toolsFor(job, services) {
  const picked = new Map();
  const take = s => { if (s) picked.set(s.id, s); };
  take(services.find(s => s.id === job.service));
  for (const l of (job.quote ? job.quote.lines : [])) take(services.find(s => s.name.toLowerCase() === String(l.name).toLowerCase()));
  const uniq = key => [...new Set([...picked.values()].flatMap(s => s[key] || []))];
  return { tools: uniq('tools'), parts: uniq('parts') };
}
/** The checklist a service person works through. Ticks made earlier are kept when the list is rebuilt. */
export function makeBrief(job, services, old = null) {
  const { tools, parts } = toolsFor(job, services), was = new Map((old ? old.tools : []).map(t => [t.name, t]));
  const extra = (old ? old.tools : []).filter(t => t.added && !tools.includes(t.name));
  return { tools: [...tools.map(name => ({ name, state: was.has(name) ? was.get(name).state : '' })), ...extra], parts };
}
/** What the service person still has to do before the work itself, in order. */
export function nextStep(job) {
  if (job.status === 'scheduled' && !job.ack) return 'Read the job and accept it.';
  if (job.status === 'scheduled' && job.brief && job.brief.tools.some(t => !t.state)) return 'Check the tools list and tick what you have packed.';
  if (job.status === 'scheduled') return 'Press "I am on my way" when you leave.';
  if (job.status === 'enroute') return 'Press "I have arrived" at the door.';
  if (job.status === 'onsite') return 'Take a "before" photo, then press "Start work".';
  if (job.status === 'working') return 'Do the work. Take an "after" photo before you finish.';
  if (job.status === 'revisit') return 'Waiting for the office to book the next visit.';
  return '';
}
/** Everything a service person should be told about, newest and most urgent first. kind: new, late, soon, changed, message, extra. */
export function workerNotices(state, workerId, now) {
  const out = [], cust = id => (state.customers.find(c => c.id === id) || { name: 'Customer' }).name;
  for (const j of state.jobs) {
    if (!j.schedule || j.schedule.worker !== workerId) continue;
    const a = slotStart(j), label = `${j.title} for ${cust(j.customer)}`;
    if (j.status === 'scheduled' && !j.ack) out.push({ kind: 'new', job: j.id, rank: 0, text: `New job: ${label}.`, sub: `${j.schedule.date} at ${j.schedule.time}. Open it to read the details and accept.` });
    if (j.status === 'scheduled' && j.ack && a !== null && now >= a) out.push({ kind: 'late', job: j.id, rank: 1, text: `You should be at ${label} now.`, sub: `It was due to start at ${j.schedule.time}. Press "I am on my way" or tell the office.` });
    if (j.status === 'scheduled' && j.ack && a !== null && now < a && a - now <= 60 * 60e3) out.push({ kind: 'soon', job: j.id, rank: 2, text: `Leave soon: ${label} starts in ${Math.max(1, Math.round((a - now) / 60e3))} minutes.`, sub: 'Check your tools before you go.' });
    if (j.status === 'scheduled' && j.ack && j.schedule.changedAt > j.ack.at) out.push({ kind: 'changed', job: j.id, rank: 2, text: `Booking changed: ${label}.`, sub: `Now ${j.schedule.date} at ${j.schedule.time}. Open it to confirm.` });
    const unread = (j.thread || []).filter(m => m.from === 'agent' && !m.seenAt);
    if (unread.length && OPEN.has(j.status)) out.push({ kind: 'message', job: j.id, rank: 3, text: `Message from the office about ${label}.`, sub: unread[unread.length - 1].text });
    if (j.status === 'done' && cashToCollect(j) > 0) out.push({ kind: 'cash', job: j.id, rank: 1, text: `Cash to collect: ${label}.`, sub: 'Open the job to see how much.' });
    for (const e of (j.extra || [])) if (['approved', 'declined'].includes(e.status) && !e.toldWorker && ['onsite', 'working'].includes(j.status)) out.push({ kind: 'extra', job: j.id, rank: 1, text: `Customer ${e.status} the extra work on ${label}.`, sub: e.desc });
  }
  return out.sort((x, y) => x.rank - y.rank);
}

/** Record entries that mention money. They never reach the service person's phone. */
const MONEY_KINDS = new Set(['quote', 'payment', 'price']);
/**
 * The only copy of a job the service person's screen is given.
 * It is built field by field, so prices, the quote, totals, part costs and payments cannot leak through by accident.
 * The one figure it can carry is the cash to collect, and only when the customer chose to pay cash.
 * Of the customer it carries the name and the address and nothing else: no phone number, no chat, no history.
 * Anything more has to be asked of the agent who assigned the job.
 */
export function forWorker(job, state) {
  const c = state.customers.find(x => x.id === job.customer) || { name: 'Customer', address: '' };
  const mentionsMoney = new RegExp(`${state.currency}\\s?\\d`, 'i');
  const cash = cashToCollect(job), owes = due(job);
  return {
    id: job.id, title: job.title, desc: job.desc, status: job.status, revisitReason: job.revisitReason, doneAt: job.doneAt,
    schedule: job.schedule ? { ...job.schedule } : null, ack: job.ack, brief: job.brief, thread: job.thread || [],
    customer: { name: c.name, address: c.address },
    agent: ((state.agents || []).find(a => a.id === job.agent) || { name: 'The office' }).name,
    todo: (job.quote ? job.quote.lines : []).map(l => ({ name: l.name, qty: l.qty })),
    extra: (job.extra || []).map(e => ({ id: e.id, desc: e.desc, status: e.status })),
    parts: (job.parts || []).map(p => ({ name: p.name, qty: p.qty || 1 })),
    photos: job.photos || [], visits: job.visits || [], signoff: job.signoff,
    record: (job.timeline || []).filter(t => !MONEY_KINDS.has(t.kind) && !mentionsMoney.test(t.text)).map(t => ({ at: t.at, who: t.who, text: t.text })),
    collect: cash > 0 ? { mode: 'cash', cash } : jobTotal(job) <= 0 && job.billing === 'contract' ? { mode: 'none' } : owes <= 0 && jobTotal(job) > 0 ? { mode: 'paid' } : job.payment && job.payment.choice === 'online' ? { mode: 'online' } : { mode: 'wait' }
  };
}

/** Days after the work is done on which the customer is sent the payment link, then reminders 1, 2 and 3. */
export const REMIND_DAYS = [0, 1, 3, 7];
/**
 * The next payment message owed to a customer, or null when nothing is owed
 * (paid, covered by a contract, cash being collected at the door, or all reminders sent).
 */
export function nextReminder(job, now) {
  if (!job.doneAt || job.billing === 'contract' && jobTotal(job) <= 0) return null;
  const owes = due(job); if (owes <= 0) return null;
  const sent = (job.payment.reminders || []).length, days = Math.floor((now - job.doneAt) / 86400e3);
  if (sent >= REMIND_DAYS.length) return { level: sent, owes, days, dueAt: Infinity, isDue: false, done: true };
  const last = sent ? job.payment.reminders[sent - 1].at : 0, dueAt = Math.max(job.doneAt + REMIND_DAYS[sent] * 86400e3, last ? last + 20 * 3600e3 : 0);
  return { level: sent, owes, days, dueAt, isDue: now >= dueAt, done: false };
}
/** Everything the agent needs to chase money: who owes what, for how long, and the contract visits accounts must bill. */
export function receivables(state, now) {
  const name = id => (state.customers.find(c => c.id === id) || { name: 'Customer' }).name;
  const open = state.jobs.filter(j => j.doneAt && due(j) > 0).map(j => { const r = nextReminder(j, now); return { job: j.id, customer: name(j.customer), owes: due(j), days: Math.floor((now - j.doneAt) / 86400e3), choice: j.payment.choice, held: Boolean(j.payment.held), sent: (j.payment.reminders || []).length, lastAt: (j.payment.reminders || []).length ? j.payment.reminders[j.payment.reminders.length - 1].at : 0, seenAt: j.payment.linkSeenAt || 0, next: r }; }).sort((a, b) => b.days - a.days || b.owes - a.owes);
  const contract = state.jobs.filter(j => j.billing === 'contract' && j.doneAt).map(j => ({ job: j.id, customer: name(j.customer), value: contractValue(j), doneAt: j.doneAt, sentAt: j.accounts ? j.accounts.at : 0 })).sort((a, b) => a.sentAt - b.sentAt || b.doneAt - a.doneAt);
  const week = now - 7 * 86400e3, bucket = (lo, hi) => open.filter(r => r.days >= lo && r.days <= hi).reduce((a, r) => a + r.owes, 0);
  return { open, contract, outstanding: open.reduce((a, r) => a + r.owes, 0), overdue: open.filter(r => r.days >= 3).reduce((a, r) => a + r.owes, 0), toSend: open.filter(r => r.next && r.next.isDue && !r.held).length,
    collectedWeek: state.jobs.filter(j => j.payment && j.payment.at >= week).reduce((a, j) => a + (j.payment.amount || 0), 0), forAccounts: contract.filter(c => !c.sentAt).length,
    ageing: [['Today', bucket(0, 0)], ['1 to 2 days', bucket(1, 2)], ['3 to 6 days', bucket(3, 6)], ['7 days or more', bucket(7, 1e9)]] };
}

/** The working day, in hours, and the gap kept between two jobs so the service person can travel. */
export const DAY = { open: 8, close: 20, step: 30, travel: 30 };
const ACTIVE = ['scheduled', 'enroute', 'onsite', 'working'];
const toMin = t => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };
const fromMin = m => `${pad(Math.floor(m / 60), 2)}:${pad(m % 60, 2)}`;
/** True when this service person usually does this kind of work. Someone with no trades listed can do anything. */
export const skilled = (worker, serviceId) => !serviceId || !(worker.skills || []).length || worker.skills.includes(serviceId);
/** Jobs that would overlap a slot once travel time is allowed for. Empty means the slot can be booked. */
export function busyWith(state, workerId, date, time, mins, exceptId = '', travel = DAY.travel) {
  const a = toMin(time), b = a + mins;
  return state.jobs.filter(j => j.id !== exceptId && j.schedule && j.schedule.worker === workerId && j.schedule.date === date && ACTIVE.includes(j.status) && toMin(j.schedule.time) < b + travel && toMin(j.schedule.time) + (j.schedule.mins || 60) + travel > a);
}
/** Every start time in the working day that a service person can take a job of this length. Never in the past. */
export function freeSlots(state, workerId, date, mins, now, exceptId = '') {
  const w = state.workers.find(x => x.id === workerId), today = isoDate(now), out = [];
  if (!w || date < today || (w.off && date === today)) return out;
  const d = new Date(now), earliest = date === today ? d.getHours() * 60 + d.getMinutes() + 30 : 0;
  for (let m = DAY.open * 60; m + mins <= DAY.close * 60; m += DAY.step) if (m >= earliest && !busyWith(state, workerId, date, fromMin(m), mins, exceptId).length) out.push(fromMin(m));
  return out;
}
/** What each service person has on a day, for the calendar. Finished jobs are shown too, so the day reads as it happened. */
export function dayPlan(state, date, now) {
  return state.workers.map(w => { const blocks = state.jobs.filter(j => j.schedule && j.schedule.worker === w.id && j.schedule.date === date && !['cancelled', 'confirmed', 'revisit'].includes(j.status)).map(j => ({ job: j.id, start: toMin(j.schedule.time), end: toMin(j.schedule.time) + (j.schedule.mins || 60), status: j.status })).sort((a, b) => a.start - b.start);
    return { id: w.id, name: w.name, off: Boolean(w.off) && date === isoDate(now), blocks, busy: blocks.reduce((a, b) => a + b.end - b.start, 0) }; });
}
/** The best few bookings for a job: the right trade first, then the soonest start, then whoever has the lighter day. One per person per day. */
export function suggest(state, job, now, days = 3, limit = 4) {
  const svc = state.services.find(s => s.id === job.service), mins = (job.schedule && job.schedule.mins) || (svc ? svc.mins : 60), out = [];
  for (let i = 0; i < days; i++) { const date = isoDate(now + i * 86400e3), plan = dayPlan(state, date, now);
    for (const w of state.workers) { const slots = freeSlots(state, w.id, date, mins, now, job.id); if (slots.length) out.push({ worker: w.id, date, time: slots[0], skilled: skilled(w, job.service), load: plan.find(p => p.id === w.id).busy }); } }
  return out.sort((a, b) => Number(b.skilled) - Number(a.skilled) || a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || a.load - b.load).slice(0, limit);
}
