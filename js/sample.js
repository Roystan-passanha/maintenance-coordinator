// A made-up maintenance company with jobs at every stage, so each screen has something to show.
// All names, numbers and addresses are invented.
import { blankJob, isoDate, hhmm, pad, makeBrief } from './logic.js';

export const SERVICES = [
  { id: 's1', name: 'Bulb or light change', price: 35, mins: 30, tools: ['Step ladder', 'Voltage tester', 'Screwdriver set'], parts: ['LED bulbs (ask the size)', 'Spare lamp holder'], keywords: ['bulb', 'light', 'lamp', 'tube light', 'lights'] },
  { id: 's2', name: 'Blocked drain or sink', price: 150, mins: 60, tools: ['Drain snake or auger', 'Plunger', 'Bucket and rags', 'Pipe wrench'], parts: ['Drain trap', 'Rubber washers'], keywords: ['blocked', 'blockage', 'drain', 'clogged', 'sink', 'water not going', 'overflow'] },
  { id: 's3', name: 'Water leak repair', price: 180, mins: 90, tools: ['Pipe wrench', 'Adjustable spanner', 'PTFE tape', 'Bucket and rags', 'Torch'], parts: ['Flexible hose', 'Tap washers', 'Silicone sealant'], keywords: ['leak', 'leaking', 'dripping', 'tap', 'pipe', 'water coming'] },
  { id: 's4', name: 'AC service', price: 120, mins: 60, tools: ['AC gauge set', 'Step ladder', 'Coil cleaner and brush', 'Wet vacuum'], parts: ['AC filter', 'Refrigerant gas', 'Drain pipe'], keywords: ['ac', 'air conditioner', 'cooling', 'air conditioning', 'ac not'] },
  { id: 's5', name: 'Electrical fault', price: 160, mins: 60, tools: ['Multimeter', 'Voltage tester', 'Insulated screwdriver set', 'Wire stripper'], parts: ['Socket or switch', 'Circuit breaker', 'Electrical tape'], keywords: ['socket', 'switch', 'power', 'electric', 'electrical', 'tripping', 'breaker', 'short circuit'] },
  { id: 's6', name: 'Door or lock repair', price: 110, mins: 45, tools: ['Cordless drill', 'Screwdriver set', 'Chisel', 'Lubricant spray'], parts: ['Lock cylinder', 'Door handle set', 'Hinges'], keywords: ['door', 'lock', 'handle', 'hinge', 'key'] },
  { id: 's7', name: 'Painting touch-up', price: 250, mins: 120, tools: ['Rollers and brushes', 'Drop sheets', 'Filler and scraper', 'Step ladder', 'Masking tape'], parts: ['Stain blocker', 'Matching paint (ask the colour)'], keywords: ['paint', 'painting', 'wall', 'stain'] },
  { id: 's8', name: 'Call-out and inspection', price: 50, mins: 30, tools: ['Torch', 'Multimeter', 'Basic tool bag'], parts: [], keywords: ['check', 'inspect', 'inspection', 'look at'] }
];

/** Messages a made-up customer might send, used by the "New enquiry" button. */
export const ENQUIRIES = [
  { name: 'Hassan', phone: '050 555 0142', text: 'Hello, the bathroom sink is blocked and water is not going down. Can someone come today?' },
  { name: 'Mariam', phone: '052 555 0177', text: 'Hi, three bulbs in the living room stopped working. How much to change them?' },
  { name: 'Joseph', phone: '055 555 0119', text: 'Good morning. My AC is not cooling at all since last night. Please help.' },
  { name: 'Fatima', phone: '056 555 0163', text: 'There is a leak under the kitchen tap, water coming on the floor.' },
  { name: 'Deepak', phone: '050 555 0188', text: 'Main door lock is jammed, key is not turning. Need it fixed tomorrow morning.' },
  { name: 'Layla', phone: '054 555 0126', text: 'Power socket in the bedroom is sparking when I plug the charger.' }
];

export function sampleData(now) {
  const H = 3600e3, D = 24 * H;
  const workers = [{ id: 'w1', skills: ['s2', 's3', 's8'], pin: '1001', off: false, key: 'q7m2x9', name: 'Imran', skill: 'Plumbing', phone: '050 555 0201' }, { id: 'w2', skills: ['s1', 's5', 's8'], pin: '1002', off: false, key: 'h4t8k1', name: 'Rajesh', skill: 'Electrical', phone: '050 555 0202' }, { id: 'w3', skills: ['s4', 's1', 's8'], pin: '1003', off: false, key: 'z3p6v5', name: 'Bilal', skill: 'AC and general', phone: '050 555 0203' }, { id: 'w4', skills: ['s6', 's7', 's8'], pin: '1004', off: false, key: 'c9d2n7', name: 'Arjun', skill: 'Carpentry and painting', phone: '050 555 0204' }];
  const agents = [{ id: 'a1', name: 'Nadia', role: 'agent', pin: '1111' }, { id: 'a2', name: 'Kevin', role: 'agent', pin: '2222' }, { id: 'm1', name: 'Sana', role: 'manager', pin: '9999' }];
  const customers = [
    ['Sara Khan', '050 555 0101', 'Flat 804, Marina Heights, Dubai Marina'], ['Omar Haddad', '052 555 0102', 'Villa 12, Street 4, Al Barsha 1'], ['Priya Menon', '055 555 0103', 'Flat 310, Silver Tower, Business Bay'],
    ['John Mathew', '056 555 0104', 'Flat 1502, Lake View, JLT Cluster B'], ['Aisha Rahman', '050 555 0105', 'Flat 207, Al Karama Building 6, Karama'], ['Daniel Cruz', '054 555 0106', 'Flat 611, Skycourts Tower D, Dubailand'],
    ['Noura Saleh', '050 555 0107', 'Villa 3, Mirdif Street 22'], ['Vikram Shah', '055 555 0108', 'Flat 1105, Churchill Tower, Business Bay'], ['Customer 0109', '052 555 0109', '']
  ].map(([name, phone, address], i) => ({ id: `C-${pad(i + 1)}`, name, phone, address, createdAt: now - (40 - i * 3) * D, contract: i === 1 ? { no: 'AMC-1042', until: isoDate(now + 200 * D) } : i === 6 ? { no: 'AMC-1067', until: isoDate(now + 95 * D) } : null }));
  const chats = {}, jobs = [];
  const say = (c, from, text, at) => { (chats[c] = chats[c] || []).push({ from, text, at }); };
  let n = 0;
  const job = (ci, service, desc, createdAt, fill) => {
    const svc = SERVICES.find(s => s.id === service), c = customers[ci];
    const j = { ...blankJob(), id: `J-${pad(++n)}`, customer: c.id, service, title: svc ? svc.name : 'New request', desc, createdAt, agent: n % 2 ? 'a1' : 'a2' };
    const log = (at, who, text, kind = 'note') => j.timeline.push({ at, who, text, kind });
    log(createdAt, 'System', `Request received on WhatsApp. Job ${j.id} opened for ${c.name}.`, 'status');
    fill(j, { svc, c, log, quote: (at, lines) => { j.quote = { lines, sentAt: at, acceptedAt: 0 }; j.status = 'quoted'; log(at, 'Nadia', `Quote sent: AED ${lines.reduce((a, l) => a + l.qty * l.price, 0)}.`, 'quote'); },
      accept: at => { j.quote.acceptedAt = at; j.status = 'confirmed'; log(at, c.name, 'Customer accepted the quote.', 'status'); },
      book: (at, w, start, mins, seen = true) => { j.schedule = { worker: w, date: isoDate(start), time: hhmm(start), mins, assignedAt: at, changedAt: at }; j.brief = makeBrief(j, SERVICES); if (seen) { j.ack = { at: at + 5 * 60e3, by: w }; j.brief.tools.forEach(t => { t.state = 'packed'; }); } j.status = 'scheduled'; log(at, 'Nadia', `Assigned to ${workers.find(x => x.id === w).name} for ${isoDate(start)} at ${hhmm(start)}.`, 'status'); },
      visit: (start, w, outcome, reason = '') => j.visits.push({ date: isoDate(start), time: hhmm(start), worker: w, outcome, reason }) });
    jobs.push(j);
    return j;
  };
  const round = t => { const d = new Date(t); d.setMinutes(d.getMinutes() < 30 ? 0 : 30, 0, 0); return d.getTime(); };

  // 1. closed, paid and rated (three weeks ago) and a call-back for the same fault now
  job(0, 's3', 'Leak under the kitchen sink, cabinet floor is wet.', now - 21 * D, (j, x) => { x.quote(j.createdAt + H, [{ name: 'Water leak repair', qty: 1, price: 180 }]); x.accept(j.createdAt + 2 * H); const st = round(j.createdAt + 20 * H); x.book(j.createdAt + 3 * H, 'w1', st, 90); x.visit(st, 'w1', 'done');
    j.parts = [{ name: 'Flexible hose 40cm', qty: 1, cost: 22 }]; j.status = 'closed'; j.doneAt = st + 80 * 60e3; j.closedAt = j.doneAt + H; j.signoff = { name: 'Sara Khan', at: j.doneAt }; j.payment = { ...j.payment, status: 'paid', choice: 'online', method: 'Card', amount: 180, at: j.doneAt }; j.rating = { stars: 5, comment: 'Quick and clean work.', at: j.doneAt + 2 * H };
    x.log(st, 'Imran', 'Arrived and started work.', 'status'); x.log(j.doneAt, 'Imran', 'Work done. Replaced the hose under the sink.', 'status'); x.log(j.doneAt, 'Nadia', 'Payment recorded: AED 180 by card.', 'payment'); x.log(j.closedAt, 'Nadia', 'Job closed.', 'status'); });
  job(0, 's3', 'Same sink is leaking again from the joint.', now - 50 * 60e3, (j, x) => { say(x.c.id, 'customer', 'Hi, the kitchen sink you fixed is leaking again from the same place.', j.createdAt); });
  // 2. quote sent, waiting more than a day
  job(1, 's7', 'Water stain on the living room ceiling, needs repainting about 2 square metres.', now - 30 * H, (j, x) => { say(x.c.id, 'customer', 'Hello, I have a water stain on my ceiling. Can you repaint that part?', j.createdAt); x.quote(j.createdAt + H, [{ name: 'Painting touch-up', qty: 1, price: 250 }, { name: 'Stain blocker coat', qty: 1, price: 60 }]); say(x.c.id, 'agent', 'Thank you. The quote is AED 310 for the repaint with a stain blocker coat. Shall I book it?', j.createdAt + H); });
  // 3. confirmed, nobody assigned
  job(2, 's1', 'Four ceiling spotlights in the hallway are not working.', now - 3 * H, (j, x) => { say(x.c.id, 'customer', 'Hi, 4 spot lights in my hallway are out. Can you change them?', j.createdAt); x.quote(j.createdAt + 20 * 60e3, [{ name: 'Bulb or light change', qty: 4, price: 35 }, { name: 'Call-out', qty: 1, price: 50 }]); say(x.c.id, 'agent', 'That will be AED 190 including the call-out. OK to go ahead?', j.createdAt + 20 * 60e3); x.accept(j.createdAt + 40 * 60e3); say(x.c.id, 'customer', 'Yes please go ahead.', j.createdAt + 40 * 60e3); });
  // 4. scheduled later today
  job(3, 's4', 'Bedroom AC is blowing warm air.', now - 5 * H, (j, x) => { x.quote(j.createdAt + 30 * 60e3, [{ name: 'AC service', qty: 1, price: 120 }]); x.accept(j.createdAt + H); x.book(now - 20 * 60e3, 'w3', round(now + 3 * H), 60, false); j.thread.push({ from: 'agent', text: 'Customer says the unit is on a high ceiling. Take the tall ladder. Building security needs your Emirates ID at the gate.', at: now - 19 * 60e3, seenAt: 0 }); say(x.c.id, 'agent', `Bilal is booked for today at ${j.schedule.time}.`, j.createdAt + 70 * 60e3); });
  // 5. scheduled but the start time has passed and nobody left
  job(4, 's5', 'Kitchen sockets keep tripping the breaker.', now - 20 * H, (j, x) => { x.quote(j.createdAt + H, [{ name: 'Electrical fault', qty: 1, price: 160 }]); x.accept(j.createdAt + 2 * H); x.book(j.createdAt + 2 * H, 'w2', round(now - 40 * 60e3), 60); j.payment.choice = 'cash'; x.log(j.createdAt + 2 * H + 60e3, x.c.name, 'Customer chose to pay cash to the service person.', 'payment'); });
  // 6. in progress with extra work waiting for approval
  job(5, 's2', 'Shower drain is blocked, water stays in the tray.', now - 6 * H, (j, x) => { x.quote(j.createdAt + 20 * 60e3, [{ name: 'Blocked drain or sink', qty: 1, price: 150 }]); x.accept(j.createdAt + H); const st = round(now - 50 * 60e3); x.book(j.createdAt + H, 'w1', st, 60); x.visit(st, 'w1', '');
    j.status = 'working'; x.log(st - 20 * 60e3, 'Imran', 'On the way.', 'status'); x.log(st, 'Imran', 'Arrived at the address.', 'status'); x.log(st + 5 * 60e3, 'Imran', 'Started work.', 'status');
    j.extra = [{ id: 'e1', desc: 'Drain trap is cracked and should be replaced', price: 90, status: 'pending', at: now - 15 * 60e3 }]; x.log(now - 16 * 60e3, 'Imran', 'Extra work found: drain trap is cracked and should be replaced.', 'extra'); x.log(now - 15 * 60e3, 'Nadia', 'Extra work priced at AED 90 and sent to the customer.', 'price');
    j.payment = { ...j.payment, status: 'paid', choice: 'online', method: 'Online', amount: 150, at: j.createdAt + H }; x.log(j.createdAt + H, x.c.name, 'Paid AED 150 online.', 'payment');
    say(x.c.id, 'system', 'Imran has arrived and started work.', st + 5 * 60e3); say(x.c.id, 'agent', 'Imran found the drain trap is cracked. Replacing it is AED 90 extra. Please approve on your tracking link.', now - 14 * 60e3); });
  // 7. must come again
  job(6, 's6', 'Front door handle is loose and the lock sticks.', now - 2 * D, (j, x) => { x.quote(j.createdAt + H, [{ name: 'Door or lock repair', qty: 1, price: 110 }]); x.accept(j.createdAt + 3 * H); const st = round(now - 22 * H); x.book(j.createdAt + 3 * H, 'w4', st, 45); x.visit(st, 'w4', 'revisit', 'Part needs to be bought');
    j.status = 'revisit'; j.revisitReason = 'Part needs to be bought'; x.log(st, 'Arjun', 'Arrived and started work.', 'status'); x.log(st + 30 * 60e3, 'Arjun', 'Must come again: the lock cylinder needs replacing and is not in the van.', 'status'); });
  // 8. work done, waiting for the agent to close
  job(7, 's1', 'Two bathroom lights flicker.', now - 26 * H, (j, x) => { x.quote(j.createdAt + H, [{ name: 'Bulb or light change', qty: 2, price: 35 }, { name: 'Call-out', qty: 1, price: 50 }]); x.accept(j.createdAt + 2 * H); const st = round(now - 3 * H); x.book(j.createdAt + 2 * H, 'w2', st, 30); x.visit(st, 'w2', 'done');
    j.status = 'done'; j.doneAt = st + 25 * 60e3; j.signoff = { name: 'Vikram Shah', at: j.doneAt }; j.parts = [{ name: 'LED bulb 9W', qty: 2, cost: 14 }]; x.log(st, 'Rajesh', 'Arrived and started work.', 'status'); x.log(j.doneAt, 'Rajesh', 'Work done. Both fittings replaced with LED.', 'status'); });
  // 9. brand new, nothing known yet
  job(8, '', '', now - 6 * 60e3, (j, x) => { say(x.c.id, 'customer', 'Hi is anyone available today?', j.createdAt); });
  // older finished work, for the manager's numbers
  [[1, 's4', 9, 'w3', 4, 'Cash'], [3, 's2', 6, 'w1', 5, 'Card'], [4, 's1', 5, 'w2', 4, 'Cash'], [6, 's5', 4, 'w2', 3, 'Bank transfer'], [2, 's6', 2, 'w4', 5, '']].forEach(([ci, sv, daysAgo, w, stars, method], i) => job(ci, sv, 'Completed earlier.', now - daysAgo * D, (j, x) => {
    x.quote(j.createdAt + H, [{ name: x.svc.name, qty: 1, price: x.svc.price }]); x.accept(j.createdAt + 2 * H); const st = round(j.createdAt + 18 * H); x.book(j.createdAt + 2 * H, w, st, x.svc.mins); x.visit(st, w, 'done'); if (i === 3) j.visits.unshift({ date: isoDate(st - D), time: hhmm(st), worker: w, outcome: 'revisit', reason: 'Tools not available' });
    j.doneAt = st + x.svc.mins * 60e3; j.status = method ? 'closed' : 'done'; j.closedAt = method ? j.doneAt + H : 0; j.signoff = { name: x.c.name, at: j.doneAt }; j.rating = { stars, comment: '', at: j.doneAt + H };
    j.payment = method ? { ...j.payment, status: 'paid', choice: method === 'Cash' ? 'cash' : 'online', method, amount: x.svc.price, at: j.doneAt } : j.payment; x.log(j.doneAt, 'System', 'Work done.', 'status'); }));

    // annual-contract customers: their finished visits go to accounts, nobody chases the customer
  for (const j of jobs) { const c = customers.find(x => x.id === j.customer); if (c.contract && j.desc === 'Completed earlier.') { j.billing = 'contract'; j.payment = { ...j.payment, status: 'unpaid', choice: '', method: '', amount: 0, at: 0 }; if (c.id === 'C-0002') j.accounts = { at: j.doneAt + 2 * H, by: 'Nadia' }; j.timeline.push({ at: j.doneAt, who: 'System', text: `Covered by annual contract ${c.contract.no}.`, kind: 'payment' }); } }
  // one-off jobs waiting for money: one finished today, one two days old with the first message already sent
  { const late = jobs.find(j => j.status === 'done' && j.desc === 'Completed earlier.' && j.billing !== 'contract'); if (late) { late.payment.reminders = [{ at: late.doneAt + 10 * 60e3, by: 'System', level: 0 }]; late.payment.linkSeenAt = late.doneAt + 3 * H; } }
  return { version: 7, access: [], company: 'Maintenance Co-ordinator', currency: 'AED', seq: { c: customers.length, j: n }, services: SERVICES.map(s => ({ ...s })), workers, agents, customers, chats, jobs, view: { role: 'agent', agent: 'a1', worker: 'w3', job: '' } };
}
