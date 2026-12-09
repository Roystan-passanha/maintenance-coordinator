import test from 'node:test';
import assert from 'node:assert/strict';
import { can, moveTo, detectService, missing, jobTotal, linesTotal, clashes, isRepeat, alerts, metrics, slotStart, blankJob, stageName, toolsFor, makeBrief, nextStep, workerNotices, forWorker, due, pay, settle, cashToCollect, nextReminder, receivables, contractValue, REMIND_DAYS, DAY, skilled, busyWith, freeSlots, dayPlan, suggest } from '../js/logic.js';
import { sampleData } from '../js/sample.js';

const services = [{ id: 's1', name: 'Bulb or light change', keywords: ['bulb', 'light', 'lamp', 'tube light'] }, { id: 's2', name: 'Blocked drain', keywords: ['blocked', 'blockage', 'drain', 'clogged', 'water not going'] }, { id: 's3', name: 'AC service', keywords: ['ac', 'air conditioner', 'cooling'] }];
test('works out the service from a customer message', () => {
  assert.equal(detectService('Hi, two bulbs in my kitchen stopped working', services).id, 's1');
  assert.equal(detectService('There is a water blockage in the bathroom drain!', services).id, 's2');
  assert.equal(detectService('my AC is not cooling', services).id, 's3');
  assert.equal(detectService('hello are you open', services), null);
});
test('lists what is still missing before a quote', () => {
  const m = missing({ name: 'Customer 0501', address: '' }, { service: '', desc: 'leak' });
  assert.equal(m.length, 4);
  assert.deepEqual(missing({ name: 'Sara', address: 'Flat 2, Karama' }, { service: 's1', desc: 'Two kitchen bulbs are out' }), []);
});
test('each role can only make its own moves', () => {
  const j = { ...blankJob(), status: 'quoted' };
  assert.ok(can(j, 'accept', 'customer')); assert.ok(!can(j, 'accept', 'agent')); assert.ok(!can(j, 'depart', 'worker'));
  j.status = 'working';
  assert.ok(can(j, 'finish', 'worker')); assert.ok(can(j, 'comeAgain', 'worker')); assert.ok(!can(j, 'close', 'agent'));
  j.status = 'done';
  assert.ok(can(j, 'close', 'agent')); assert.ok(can(j, 'reopen', 'agent')); assert.equal(moveTo('close'), 'closed');
  assert.equal(stageName('revisit'), 'Must come again');
});
test('totals include only approved extra work', () => {
  const j = { quote: { lines: [{ name: 'Bulb change', qty: 2, price: 35 }, { name: 'Call-out', qty: 1, price: 50 }] }, extra: [{ price: 80, status: 'approved' }, { price: 500, status: 'pending' }, { price: 40, status: 'declined' }] };
  assert.equal(linesTotal(j.quote.lines), 120); assert.equal(jobTotal(j), 200);
});
test('finds booking clashes for the same service person', () => {
  const jobs = [{ id: 'J1', status: 'scheduled', schedule: { worker: 'w1', date: '2026-12-10', time: '10:00', mins: 60 } }, { id: 'J2', status: 'done', schedule: { worker: 'w1', date: '2026-12-10', time: '12:00', mins: 60 } }];
  assert.equal(clashes(jobs, 'w1', '2026-12-10', '10:30', 60).length, 1);
  assert.equal(clashes(jobs, 'w1', '2026-12-10', '11:00', 60).length, 0);   // starts as the other ends
  assert.equal(clashes(jobs, 'w2', '2026-12-10', '10:30', 60).length, 0);
  assert.equal(clashes(jobs, 'w1', '2026-12-10', '12:30', 30).length, 0);   // a finished job does not block
  assert.equal(clashes(jobs, 'w1', '2026-12-10', '10:30', 60, 'J1').length, 0);
});
test('flags a call-back within 30 days', () => {
  const day = 86400e3, jobs = [{ id: 'a', customer: 'C1', service: 's1', createdAt: 0, doneAt: 1 * day }, { id: 'b', customer: 'C1', service: 's1', createdAt: 10 * day }, { id: 'c', customer: 'C1', service: 's2', createdAt: 10 * day }, { id: 'd', customer: 'C1', service: 's1', createdAt: 60 * day }];
  assert.ok(isRepeat(jobs[1], jobs)); assert.ok(!isRepeat(jobs[2], jobs)); assert.ok(!isRepeat(jobs[3], jobs));
});
test('alerts and metrics on the sample data', () => {
  const now = new Date(2026, 11, 9, 11, 0).getTime(), s = sampleData(now);
  const a = alerts(s, now);
  assert.ok(a.length >= 4);
  assert.ok(a.some(x => x.tone === 'late'));
  assert.ok(a.some(x => /nobody is assigned/.test(x.text)));
  assert.ok(a.some(x => /extra work/.test(x.text)));
  assert.ok(a.findIndex(x => x.tone === 'late') < a.findIndex(x => x.tone === 'info'));
  const m = metrics(s, now);
  assert.ok(m.open > 0 && m.doneWeek > 0 && m.billed >= m.paid && m.byWorker.length === s.workers.length);
  assert.ok(m.firstTime > 0 && m.firstTime <= 1); assert.ok(m.rating >= 1 && m.rating <= 5);
  assert.ok(s.jobs.every(j => s.customers.some(c => c.id === j.customer)));
  assert.ok(s.jobs.filter(j => j.schedule).every(j => slotStart(j) !== null && s.workers.some(w => w.id === j.schedule.worker)));
});

test('tools list comes from the service and the quote lines, and keeps ticks', () => {
  const sv = [{ id: 'a', name: 'Leak repair', tools: ['Wrench', 'Bucket'], parts: ['Hose'] }, { id: 'b', name: 'Bulb change', tools: ['Ladder', 'Bucket'], parts: [] }];
  const job = { service: 'a', quote: { lines: [{ name: 'Leak repair' }, { name: 'bulb change' }, { name: 'Call-out' }] } };
  assert.deepEqual(toolsFor(job, sv), { tools: ['Wrench', 'Bucket', 'Ladder'], parts: ['Hose'] });
  const first = makeBrief({ service: 'a', quote: null }, sv);
  first.tools[0].state = 'packed'; first.tools.push({ name: 'Tall ladder', state: 'missing', added: true });
  const again = makeBrief(job, sv, first);
  assert.deepEqual(again.tools.map(x => [x.name, x.state]), [['Wrench', 'packed'], ['Bucket', ''], ['Ladder', ''], ['Tall ladder', 'missing']]);
});
test('service person is told about new jobs, messages, changes and time', () => {
  const now = new Date(2026, 11, 9, 11, 0).getTime(), s = sampleData(now);
  const bilal = workerNotices(s, 'w3', now);
  assert.equal(bilal[0].kind, 'new');
  assert.ok(bilal.some(n => n.kind === 'message' && /tall ladder/.test(n.sub)));
  const j = s.jobs.find(x => x.schedule && x.schedule.worker === 'w3' && x.status === 'scheduled');
  assert.equal(nextStep(j), 'Read the job and accept it.');
  j.ack = { at: now, by: 'w3' }; j.thread.forEach(m => { m.seenAt = now; });
  assert.equal(nextStep(j), 'Check the tools list and tick what you have packed.');
  j.brief.tools.forEach(x => { x.state = 'packed'; });
  assert.match(nextStep(j), /on my way/);
  assert.equal(workerNotices(s, 'w3', now).length, 0);
  j.schedule.changedAt = now + 1000;
  assert.equal(workerNotices(s, 'w3', now + 2000)[0].kind, 'changed');
  const late = workerNotices(s, 'w2', now).find(n => n.kind === 'late');
  assert.ok(late);
  assert.ok(can({ status: 'scheduled' }, 'decline', 'worker') && !can({ status: 'working' }, 'decline', 'worker'));
});
test('the office is told when a job is not accepted or a tool is missing', () => {
  const now = new Date(2026, 11, 9, 11, 0).getTime(), s = sampleData(now);
  const j = s.jobs.find(x => x.schedule && x.schedule.worker === 'w3' && x.status === 'scheduled');
  assert.ok(alerts(s, now).some(a => /has not accepted/.test(a.text)));
  j.ack = { at: now, by: 'w3' }; j.brief.tools[0].state = 'missing'; j.thread.push({ from: 'worker', text: 'No gauge set in my van', at: now, seenAt: 0 });
  const a = alerts(s, now).map(x => x.text).join(' | ');
  assert.match(a, /Bilal does not have AC gauge set/); assert.match(a, /new message from Bilal/); assert.doesNotMatch(a, /has not accepted/);
});

test('the service person never receives a price, a quote or a payment', () => {
  const now = new Date(2026, 11, 9, 11, 0).getTime(), s = sampleData(now);
  const banned = /price|amount|total|quote|cost|lines|payment|paid|held/i;
  const walk = (v, path = '') => { if (Array.isArray(v)) return v.forEach((x, i) => walk(x, `${path}[${i}]`)); if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { assert.doesNotMatch(k, banned, `key ${path}.${k}`); walk(x, `${path}.${k}`); } };
  for (const j of s.jobs) {
    const v = forWorker(j, s); walk(v);
    assert.deepEqual(Object.keys(v.customer), ['name', 'address']);
    assert.doesNotMatch(JSON.stringify({ ...v, photos: [] }), /05\d \d{3} \d{4}/, `a phone number in ${j.id}`);
    assert.ok(['Nadia', 'Kevin'].includes(v.agent));
    const { collect, ...rest } = v;
    assert.doesNotMatch(JSON.stringify({ ...rest, photos: [] }), /AED\s?\d/, `money text in ${j.id}`);
    if (j.payment.choice !== 'cash') assert.equal(collect.cash, undefined, `${j.id} shows cash without the customer choosing it`);
  }
  assert.ok(s.jobs.some(j => j.timeline.some(t => /AED \d/.test(t.text))), 'the sample has money in its records, so the filter is being exercised');
});
test('cash is shown only when the customer chose cash, and only what is still owed', () => {
  const s = { currency: 'AED', customers: [] };
  const j = { ...blankJob(), quote: { lines: [{ name: 'Leak', qty: 1, price: 180 }] }, extra: [{ id: 'e', desc: 'Trap', price: 90, status: 'pricing' }] };
  assert.equal(due(j), 180); assert.equal(cashToCollect(j), 0); assert.equal(forWorker(j, s).collect.mode, 'wait');
  j.payment.choice = 'online'; assert.deepEqual(forWorker(j, s).collect, { mode: 'online' });
  j.payment.choice = 'cash'; assert.deepEqual(forWorker(j, s).collect, { mode: 'cash', cash: 180 });
  j.extra[0].status = 'approved'; assert.equal(cashToCollect(j), 270);
  pay(j, 'Cash', 270, 5, 'w1'); assert.equal(j.payment.status, 'paid'); assert.deepEqual(j.payment.held, { by: 'w1', amount: 270, at: 5 }); assert.deepEqual(forWorker(j, s).collect, { mode: 'paid' });
  const k = { ...blankJob(), quote: { lines: [{ name: 'Drain', qty: 1, price: 150 }] }, extra: [] };
  k.payment.choice = 'online'; pay(k, 'Online', 150, 1); assert.equal(k.payment.status, 'paid');
  k.extra.push({ id: 'e', desc: 'Trap', price: 90, status: 'approved' }); settle(k); assert.equal(k.payment.status, 'part'); assert.equal(due(k), 90); assert.equal(cashToCollect(k), 0);
});
test('the office is told about extra work to price, cash being held and a declined job', () => {
  const now = new Date(2026, 11, 9, 11, 0).getTime(), s = sampleData(now);
  const j = s.jobs.find(x => x.status === 'working');
  j.extra.push({ id: 'e2', desc: 'Loose tile', status: 'pricing', at: now }); j.payment.held = { by: 'w1', amount: 90, at: now };
  const k = s.jobs.find(x => x.status === 'confirmed'); k.declined = { by: 'w3', reason: 'Not well today', at: now };
  const a = alerts(s, now).map(x => x.text).join(' | ');
  assert.match(a, /found extra work on site/); assert.match(a, /Imran is holding AED 90 in cash/); assert.match(a, /Bilal cannot take the job \(Not well today\)/);
  assert.equal(workerNotices(s, 'w1', now).filter(n => n.kind === 'extra').length, 0);
});

test('payment reminders follow the schedule and stop when paid', () => {
  const D = 86400e3, t0 = new Date(2026, 11, 1, 10, 0).getTime();
  const j = { ...blankJob(), quote: { lines: [{ name: 'Leak', qty: 1, price: 180 }] }, doneAt: t0 };
  assert.deepEqual(REMIND_DAYS, [0, 1, 3, 7]);
  let r = nextReminder(j, t0 + 60e3); assert.equal(r.level, 0); assert.ok(r.isDue); assert.equal(r.owes, 180);
  j.payment.reminders.push({ at: t0 + 60e3, by: 'System', level: 0 });
  assert.equal(nextReminder(j, t0 + 5 * 3600e3).isDue, false);
  r = nextReminder(j, t0 + D + 60e3); assert.equal(r.level, 1); assert.ok(r.isDue);
  j.payment.reminders.push({ at: t0 + 2.9 * D, by: 'Nadia', level: 1 });
  assert.equal(nextReminder(j, t0 + 3 * D + 60e3).isDue, false, 'not twice within 20 hours');
  assert.ok(nextReminder(j, t0 + 4 * D).isDue);
  pay(j, 'Online', 180, t0 + 4 * D); assert.equal(nextReminder(j, t0 + 9 * D), null);
  assert.equal(nextReminder({ ...blankJob(), quote: j.quote }, t0), null, 'nothing before the work is done');
});
test('contract visits are not charged to the customer and go to accounts', () => {
  const now = new Date(2026, 11, 9, 11, 0).getTime(), s = sampleData(now);
  const c = s.jobs.find(j => j.billing === 'contract');
  assert.equal(jobTotal(c), 0); assert.equal(due(c), 0); assert.ok(contractValue(c) > 0); assert.equal(nextReminder(c, now), null);
  assert.deepEqual(forWorker(c, s).collect, { mode: 'none' });
  c.extra.push({ id: 'x', desc: 'Outside the contract', price: 75, status: 'approved' }); assert.equal(due(c), 75);
  const r = receivables(s, now);
  assert.ok(r.contract.length >= 2 && r.forAccounts >= 1);
  assert.ok(r.open.every(x => x.owes > 0) && r.open.some(x => x.job === c.id));
  assert.equal(r.outstanding, r.open.reduce((a, x) => a + x.owes, 0));
  assert.equal(r.ageing.reduce((a, x) => a + x[1], 0), r.outstanding);
  assert.ok(can({ status: 'new' }, 'cover', 'agent') && !can({ status: 'new' }, 'cover', 'worker'));
  const a = alerts(s, now).map(x => x.text).join(' | ');
  assert.match(a, /Reminder 1 is due/); assert.match(a, /Send it to accounts/);
});

test('the calendar only offers starts that are free, in the working day and not in the past', () => {
  const now = new Date(2026, 11, 9, 10, 10).getTime(), date = '2026-12-09';
  const s = { services: [{ id: 'a', mins: 60 }, { id: 'b', mins: 60 }], workers: [{ id: 'w1', name: 'One', skills: ['a'] }, { id: 'w2', name: 'Two', skills: ['b'] }, { id: 'w3', name: 'Three', skills: ['b'], off: true }],
    jobs: [{ id: 'J1', status: 'scheduled', schedule: { worker: 'w1', date, time: '12:00', mins: 60 } }, { id: 'J2', status: 'done', schedule: { worker: 'w1', date, time: '15:00', mins: 60 } }] };
  assert.equal(busyWith(s, 'w1', date, '13:00', 60).length, 1, 'no travel gap after J1');
  assert.equal(busyWith(s, 'w1', date, '13:30', 60).length, 0);
  assert.equal(busyWith(s, 'w1', date, '10:30', 60).length, 0); assert.equal(busyWith(s, 'w1', date, '11:00', 60).length, 1);
  assert.equal(busyWith(s, 'w1', date, '12:00', 60, 'J1').length, 0, 'a job does not clash with itself');
  const free = freeSlots(s, 'w1', date, 60, now);
  assert.deepEqual(free.slice(0, 2), ['13:30', '14:00']); assert.ok(free.includes('15:00'), 'a finished job frees its time'); assert.equal(free[free.length - 1], '19:00');
  assert.equal(freeSlots(s, 'w2', date, 60, now)[0], '11:00', 'earliest start is 30 minutes from now, on the half hour');
  assert.deepEqual(freeSlots(s, 'w3', date, 60, now), [], 'not available today'); assert.equal(freeSlots(s, 'w3', '2026-12-10', 60, now)[0], '08:00');
  assert.deepEqual(freeSlots(s, 'w1', '2026-12-08', 60, now), [], 'yesterday');
  assert.equal(freeSlots(s, 'w2', date, 13 * 60, now).length, 0);
  assert.ok(skilled(s.workers[0], 'a') && !skilled(s.workers[0], 'b') && skilled({ skills: [] }, 'b'));
  const plan = dayPlan(s, date, now); assert.equal(plan[0].blocks.length, 2); assert.equal(plan[0].busy, 120); assert.ok(plan[2].off);
  const best = suggest(s, { id: 'J9', service: 'a' }, now);
  assert.deepEqual([best[0].worker, best[0].date, best[0].time, best[0].skilled], ['w1', date, '13:30', true], 'the right trade comes first even when someone else is free sooner');
  assert.ok(best.every(x => busyWith(s, x.worker, x.date, x.time, 60).length === 0)); assert.equal(DAY.travel, 30);
});
