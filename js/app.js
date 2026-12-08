import { STAGES, stageName, OPEN, REASONS, PAY, can, moveTo, pad, isoDate, hhmm, slotStart, detectService, missing, linesTotal, jobTotal, partsCost, clashes, isRepeat, alerts, metrics, blankJob, DECLINE, due, pay, settle, cashToCollect, makeBrief, nextStep, workerNotices, forWorker } from './logic.js';
import { ENQUIRIES } from './sample.js';
import { load, save, reset } from './store.js';

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); for (const k of kids.flat(Infinity)) if (k !== null && k !== undefined && k !== false) n.append(k); return n; };
let state = load();
const ui = { tab: 'inbox', chat: '', enquiry: 0, lock: '', track: '' };

// ---------- lookups and small helpers ----------
const customer = id => state.customers.find(c => c.id === id);
const worker = id => state.workers.find(w => w.id === id);
const service = id => state.services.find(s => s.id === id);
const jobById = id => state.jobs.find(j => j.id === id);
const jobsOf = cid => state.jobs.filter(j => j.customer === cid).sort((a, b) => b.createdAt - a.createdAt);
const currentJob = cid => jobsOf(cid).find(j => OPEN.has(j.status)) || jobsOf(cid)[0] || null;
const money = v => `${state.currency} ${(Math.round(v * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
const first = name => String(name || '').split(' ')[0];
const me = () => (state.view.role === 'worker' ? worker(state.view.worker).name : state.view.role === 'customer' ? 'Customer' : state.agents.find(a => a.id === state.view.agent).name);
const day = t => { const d = new Date(t), today = isoDate(Date.now()), that = isoDate(t); return that === today ? 'Today' : that === isoDate(Date.now() - 86400e3) ? 'Yesterday' : that === isoDate(Date.now() + 86400e3) ? 'Tomorrow' : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }); };
const stamp = t => `${day(t)}, ${hhmm(t)}`;
const slotText = j => (j.schedule ? `${day(slotStart(j))} at ${j.schedule.time}` : 'Not booked');
const pill = j => el('span', { className: `pill pill--${j.status}`, textContent: stageName(j.status) });
const trackLink = j => `${location.origin}${location.pathname}#track=${j.id}`;

let toastTimer;
function toast(text) { $('toast').textContent = text; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3000); }
function commit() { if (!save(state)) toast('This browser could not save the change. Storage may be full of photos.'); render(); }
const log = (job, text, kind = 'note', who = me()) => job.timeline.push({ at: Date.now(), who, text, kind });
const say = (cid, from, text) => { (state.chats[cid] = state.chats[cid] || []).push({ from, text, at: Date.now() }); };
/** Change a job's stage, record it, and tell the customer when they would want to know. */
function move(job, action, note, tell, kind = 'status') {
  job.status = moveTo(action);
  log(job, note, kind);
  if (tell) say(job.customer, 'system', tell);
}

// ---------- dialog ----------
const dlg = $('dlg');
function openDialog(title, body) { $('dlg-title').textContent = title; $('dlg-body').replaceChildren(body); if (!dlg.open) dlg.showModal(); }
$('dlg-x').addEventListener('click', () => dlg.close());
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
const field = (label, input) => el('label', { className: 'field' }, label, input);
const input = (value, props = {}) => el('input', { type: 'text', value: value ?? '', ...props });
const select = (list, value, props = {}) => { const s = el('select', props, list.map(([v, t]) => el('option', { value: v, textContent: t }))); s.value = value ?? ''; return s; };
const button = (text, fn, kind = '') => { const b = el('button', { type: 'button', className: `btn ${kind}`, textContent: text }); b.addEventListener('click', () => fn(b)); return b; };
/** A short form in the dialog. fields: [[label, node]], onOk returns false to keep it open. */
function ask(title, fields, okText, onOk) {
  const err = el('p', { className: 'note note--late', hidden: true });
  const ok = button(okText, () => { const r = onOk(); if (typeof r === 'string') { err.textContent = r; err.hidden = false; return; } dlg.close(); commit(); }, 'btn--primary');
  openDialog(title, el('div', { className: 'form' }, fields.map(([l, n]) => (l ? field(l, n) : n)), err, el('div', { className: 'row', style: 'justify-content:flex-end' }, button('Cancel', () => dlg.close()), ok)));
}

function addPhoto(job, kind) {
  $('photo-file').onchange = async e => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    try {
      const img = await createImageBitmap(file), k = Math.min(1, 520 / Math.max(img.width, img.height)), c = el('canvas', { width: Math.round(img.width * k), height: Math.round(img.height * k) });
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      job.photos.push({ kind, data: c.toDataURL('image/jpeg', 0.72), at: Date.now(), by: me() });
      log(job, `Added a "${kind}" photo.`, 'photo');
      commit();
    } catch (err) { toast('That picture could not be read. Try a JPG or PNG.'); }
  };
  $('photo-file').click();
}
const photoStrip = job => (job.photos.length ? el('div', { className: 'photos' }, job.photos.map(p => el('figure', {}, el('img', { src: p.data, alt: `${p.kind} photo` }), `${p.kind} · ${hhmm(p.at)}`))) : el('p', { className: 'muted small', textContent: 'No photos yet.' }));
const timeline = list => el('ul', { className: 'timeline' }, [...list].sort((a, b) => b.at - a.at).map(t => el('li', {}, t.text, el('time', { textContent: `${stamp(t.at)} · ${t.who}` }))));

// ---------- agent: inbox ----------
function newEnquiry() {
  const e = ENQUIRIES[ui.enquiry++ % ENQUIRIES.length], now = Date.now();
  let c = state.customers.find(x => x.phone === e.phone);
  if (!c) { c = { id: `C-${pad(++state.seq.c)}`, name: e.name, phone: e.phone, address: '', createdAt: now }; state.customers.push(c); }
  const svc = detectService(e.text, state.services);
  const j = { ...blankJob(), id: `J-${pad(++state.seq.j)}`, customer: c.id, service: svc ? svc.id : '', title: svc ? svc.name : 'New request', desc: e.text, createdAt: now, agent: state.view.agent };
  j.timeline.push({ at: now, who: 'System', text: `Request received on WhatsApp. Job ${j.id} opened for ${c.name} (${c.id}).` + (svc ? ` Looks like: ${svc.name}.` : ''), kind: 'status' });
  state.jobs.push(j);
  say(c.id, 'customer', e.text);
  ui.chat = c.id; ui.tab = 'inbox';
  commit();
  toast(`New WhatsApp message from ${c.name}. ${j.id} created.`);
}
/** The demo's stand-in for the customer typing on WhatsApp. The tool reads the reply for an address or a service. */
function customerSays(cid, text) {
  const c = customer(cid), j = currentJob(cid);
  say(cid, 'customer', text);
  if (j && OPEN.has(j.status)) {
    if (!c.address && /\b(flat|villa|apartment|apt|building|tower|street|block|room)\b/i.test(text)) { c.address = text.trim(); log(j, `Address taken from the customer's message: ${c.address}`, 'note', 'System'); }
    if (!j.service) { const svc = detectService(text, state.services); if (svc) { j.service = svc.id; j.title = svc.name; log(j, `Service worked out from the message: ${svc.name}.`, 'note', 'System'); } }
    if (!j.desc || j.desc.length < 12) j.desc = (j.desc ? j.desc + ' ' : '') + text.trim();
    if (j.status === 'quoted' && /^\s*(yes|ok|okay|confirm|go ahead|please go ahead|sure)\b/i.test(text)) { j.quote.acceptedAt = Date.now(); j.status = 'confirmed'; log(j, 'Customer accepted the quote on WhatsApp.', 'status', c.name); }
  }
  commit();
}
function quickReplies(c, j) {
  const out = [];
  if (!j) return out;
  const need = missing(c, j);
  if (j.status === 'new' && need.length) out.push(['Ask for details', `Thank you for contacting ${state.company}. To give you a price I need ${need.join(', ').replace(/, ([^,]*)$/, ' and $1')}.`]);
  if (j.status === 'new' && !need.length) out.push(['Acknowledge', `Thanks ${first(c.name)}, I have all I need. I am preparing your quote now.`]);
  if (j.status === 'quoted') out.push(['Remind about quote', `Hi ${first(c.name)}, your quote of ${money(jobTotal(j))} is ready. Reply YES to confirm, or open ${trackLink(j)}`]);
  if (j.status === 'scheduled') out.push(['Send booking', `${worker(j.schedule.worker).name} is booked for ${slotText(j)}. Follow your job here: ${trackLink(j)}`]);
  if (j.status === 'done') out.push(['Ask for rating', `The work is finished. We would value your rating: ${trackLink(j)}`]);
  out.push(['Tracking link', `You can follow job ${j.id} here: ${trackLink(j)}`]);
  return out;
}
function inbox() {
  const chats = state.customers.filter(c => (state.chats[c.id] || []).length || jobsOf(c.id).length).map(c => { const list = state.chats[c.id] || [], last = list[list.length - 1]; return { c, last, at: last ? last.at : (currentJob(c.id) || { createdAt: 0 }).createdAt }; }).sort((a, b) => b.at - a.at);
  if (!ui.chat || !customer(ui.chat)) ui.chat = chats.length ? chats[0].c.id : '';
  const c = customer(ui.chat), j = c ? currentJob(c.id) : null;
  const list = el('div', { className: 'pane' }, el('div', { className: 'pane__head' }, el('strong', { textContent: 'WhatsApp inbox' }), button('New enquiry', newEnquiry, 'btn--primary btn--small')),
    el('div', { className: 'pane__body chatlist' }, chats.map(({ c: x, last }) => { const cj = currentJob(x.id); const b = el('button', { className: x.id === ui.chat ? 'is-on' : '' }, el('span', { className: 'chatlist__top' }, el('strong', { textContent: x.name }), cj ? pill(cj) : null), el('span', { className: 'chatlist__last', textContent: last ? `${last.from === 'agent' ? 'You: ' : ''}${last.text}` : 'No messages' }), el('span', { className: 'muted small', textContent: `${x.id} · ${x.phone}` })); b.addEventListener('click', () => { ui.chat = x.id; render(); }); return b; })));
  if (!c) return el('div', { className: 'desk' }, list, el('div', { className: 'pane' }, el('p', { className: 'muted', style: 'padding:16px', textContent: 'No chats yet. Press "New enquiry".' })));

  const msgs = state.chats[c.id] || [];
  const thread = el('div', { className: 'pane__body thread' }, msgs.length ? msgs.map(m => el('div', { className: `msg msg--${m.from}` }, m.text, el('time', { textContent: stamp(m.at) }))) : el('div', { className: 'msg msg--system', textContent: 'No messages in this chat yet.' }));
  const text = input('', { placeholder: 'Type a message to the customer', ariaLabel: 'Message to the customer' });
  const send = () => { if (!text.value.trim()) return; say(c.id, 'agent', text.value.trim()); if (j) log(j, `Message to customer: ${text.value.trim()}`, 'message'); commit(); };
  text.addEventListener('keydown', e => { if (e.key === 'Enter') send(); });
  const demo = input('', { placeholder: 'Customer says (demo): type their reply, for example an address or YES', ariaLabel: 'Customer reply, demo' });
  const sendDemo = () => { if (demo.value.trim()) customerSays(c.id, demo.value.trim()); };
  demo.addEventListener('keydown', e => { if (e.key === 'Enter') sendDemo(); });
  const chat = el('div', { className: 'pane' }, el('div', { className: 'pane__head' }, el('div', {}, el('strong', { textContent: c.name }), el('div', { className: 'muted small', textContent: `${c.id} · ${c.phone} · ${jobsOf(c.id).length} job${jobsOf(c.id).length === 1 ? '' : 's'} on record` }))), thread,
    el('div', { className: 'composer' }, el('div', { className: 'quick' }, quickReplies(c, j).map(([label, body]) => { const b = el('button', { type: 'button', textContent: label, title: body }); b.addEventListener('click', () => { text.value = body; text.focus(); }); return b; })),
      el('div', { className: 'composer__row' }, text, button('Send', send, 'btn--primary')), el('div', { className: 'composer__row demo-row' }, demo, button('Customer sends', sendDemo))));
  requestAnimationFrame(() => { thread.scrollTop = thread.scrollHeight; });
  return el('div', { className: 'desk' }, list, chat, el('div', { className: 'pane pane--job' }, el('div', { className: 'pane__body' }, j ? jobPanel(j) : el('p', { className: 'muted', style: 'padding:16px', textContent: 'No job for this customer.' }))));
}

// ---------- agent: the job panel ----------
function editCustomer(c) {
  const n = input(c.name), p = input(c.phone, { type: 'tel' }), a = el('textarea', { value: c.address || '' });
  ask(`Customer ${c.id}`, [['Name', n], ['Phone', p], ['Address (building, flat, area)', a]], 'Save', () => { if (!n.value.trim()) return 'Type the customer\'s name.'; Object.assign(c, { name: n.value.trim(), phone: p.value.trim(), address: a.value.trim() }); });
}
function jobPanel(j) {
  const c = customer(j.customer), role = 'agent', need = missing(c, j), history = jobsOf(c.id).filter(x => x.id !== j.id);
  const svc = select([['', 'Choose a service'], ...state.services.map(s => [s.id, `${s.name} (${money(s.price)})`])], j.service, { ariaLabel: 'Service' });
  svc.addEventListener('change', () => { j.service = svc.value; j.title = svc.value ? service(svc.value).name : 'New request'; log(j, `Service set to ${j.title}.`); commit(); });
  const desc = el('textarea', { value: j.desc, placeholder: 'What is the problem?', ariaLabel: 'Problem description' });
  desc.addEventListener('change', () => { j.desc = desc.value.trim(); commit(); });
  const parts = [];

  parts.push(el('div', { className: 'job__head' }, el('div', {}, el('h2', { textContent: `${j.id} · ${j.title}` }), el('div', { className: 'muted small', textContent: `Opened ${stamp(j.createdAt)}` })), pill(j)));
  if (isRepeat(j, state.jobs)) parts.push(el('p', { className: 'note note--late', textContent: 'Call-back: this customer had the same service finished in the last 30 days. Check the earlier job before quoting.' }));
  parts.push(el('div', { className: 'sect' }, el('h4', { textContent: 'Customer' }), el('dl', { className: 'kv' }, el('dt', { textContent: 'Name' }), el('dd', { textContent: `${c.name} (${c.id})` }), el('dt', { textContent: 'Phone' }), el('dd', { textContent: c.phone }), el('dt', { textContent: 'Address' }), el('dd', { textContent: c.address || 'Not given yet' }),
    history.length ? [el('dt', { textContent: 'History' }), el('dd', {}, history.slice(0, 3).map(h => el('div', {}, `${h.id} · ${h.title} · ${stageName(h.status)} · ${day(h.createdAt)}`)))] : null), el('div', { className: 'row' }, button('Edit customer', () => editCustomer(c), 'btn--small'))));
  parts.push(el('div', { className: 'sect' }, el('h4', { textContent: 'Request' }), svc, desc, need.length && j.status === 'new' ? el('p', { className: 'note note--warn', textContent: `Still to find out: ${need.join('; ')}.` }) : null));

  // quote
  if (!['cancelled'].includes(j.status)) {
    const editable = can(j, 'quote', role);
    const lines = j.quote ? j.quote.lines : (j.draft = j.draft || (j.service ? [{ name: service(j.service).name, qty: 1, price: service(j.service).price }] : []));
    const table = el('table', { className: 'lines' }, el('thead', {}, el('tr', {}, el('th', { textContent: 'Item' }), el('th', { className: 'num', textContent: 'Qty' }), el('th', { className: 'num', textContent: 'Price' }), el('th', {}))),
      el('tbody', {}, lines.map((l, i) => editable ? el('tr', {}, el('td', {}, Object.assign(input(l.name, { ariaLabel: 'Item' }), { onchange(e) { l.name = e.target.value; commit(); } })), el('td', {}, Object.assign(input(l.qty, { type: 'number', min: 1, className: 'n', ariaLabel: 'Quantity' }), { onchange(e) { l.qty = Math.max(1, Number(e.target.value) || 1); commit(); } })),
        el('td', {}, Object.assign(input(l.price, { type: 'number', min: 0, className: 'n', ariaLabel: 'Price' }), { onchange(e) { l.price = Math.max(0, Number(e.target.value) || 0); commit(); } })), el('td', {}, button('✕', () => { lines.splice(i, 1); commit(); }, 'btn--quiet btn--small')))
        : el('tr', {}, el('td', { textContent: l.name }), el('td', { className: 'num', textContent: l.qty }), el('td', { className: 'num', textContent: money(l.price) }), el('td', {})))));
    const add = select([['', 'Add an item from the price list'], ...state.services.map(s => [s.id, `${s.name} (${money(s.price)})`]), ['custom', 'Other item']], '', { ariaLabel: 'Add an item' });
    add.addEventListener('change', () => { if (!add.value) return; const s = service(add.value); lines.push(s ? { name: s.name, qty: 1, price: s.price } : { name: 'Other', qty: 1, price: 0 }); commit(); });
    const extras = (j.extra || []).map(e => { if (e.status !== 'pricing') return el('p', { className: `note note--${e.status === 'approved' ? 'ok' : e.status === 'pending' ? 'warn' : 'info'}`, textContent: `Extra work: ${e.desc}, ${money(e.price)}. ${e.status === 'pending' ? 'Waiting for the customer.' : e.status === 'approved' ? 'Approved by the customer.' : 'Declined by the customer.'}` });
      const p = input('', { type: 'number', min: 0, placeholder: `Price (${state.currency})`, ariaLabel: 'Price for the extra work' });
      return el('div', { className: 'note note--late pricebox' }, el('strong', { textContent: 'Found on site, needs a price' }), el('span', { textContent: e.desc }), el('div', { className: 'composer__row' }, p, button('Send to customer', () => { if (!(Number(p.value) > 0)) return toast('Type a price for the extra work.'); e.price = Number(p.value); e.status = 'pending'; log(j, `Extra work priced at ${money(e.price)} and sent to the customer: ${e.desc}.`, 'price'); say(c.id, 'agent', `${j.schedule ? worker(j.schedule.worker).name : 'Our service person'} found extra work: ${e.desc}. The price is ${money(e.price)}. Please approve or decline here: ${trackLink(j)}`); commit(); }, 'btn--primary btn--small'))); });
    parts.push(el('div', { className: 'sect' }, el('h4', { textContent: 'Quote' }), lines.length ? table : el('p', { className: 'muted small', textContent: 'Choose a service above, or add an item.' }), editable ? add : null, extras,
      el('div', { className: 'total' }, el('span', { textContent: 'Total' }), el('span', { textContent: money(linesTotal(lines) + (j.extra || []).filter(e => e.status === 'approved').reduce((a, e) => a + e.price, 0)) })),
      el('div', { className: 'row' },
        editable ? button(j.status === 'quoted' ? 'Send updated quote' : 'Send quote on WhatsApp', () => { if (!lines.length || linesTotal(lines) <= 0) return toast('Add at least one priced item first.'); if (need.length) return toast(`Still to find out: ${need.join('; ')}.`);
          j.quote = { lines: lines.map(l => ({ ...l })), sentAt: Date.now(), acceptedAt: 0 }; delete j.draft; move(j, 'quote', `Quote sent: ${money(linesTotal(lines))}.`, '', 'quote'); settle(j);
          say(c.id, 'agent', `Hi ${first(c.name)}, your quote for ${j.title}:\n${lines.map(l => `• ${l.name} x ${l.qty}: ${money(l.qty * l.price)}`).join('\n')}\nTotal: ${money(linesTotal(lines))}\nReply YES to confirm, or open ${trackLink(j)}`); commit(); }, 'btn--primary') : null,
        j.status === 'quoted' ? button('Customer accepts (demo)', () => customerSays(c.id, 'Yes, please go ahead.')) : null)));
  }

  // assign
  if (can(j, 'schedule', role) || j.schedule) {
    const s = j.schedule || {}, wsel = select([['', 'Choose a service person'], ...state.workers.map(w => [w.id, `${w.name} · ${w.skill}`])], s.worker, { ariaLabel: 'Service person' });
    const d = input(s.date || isoDate(Date.now()), { type: 'date', ariaLabel: 'Date' }), t = input(s.time || '', { type: 'time', ariaLabel: 'Start time', step: 900 }), mins = input(s.mins || (j.service ? service(j.service).mins : 60), { type: 'number', min: 15, step: 15, ariaLabel: 'Minutes' });
    const warn = el('p', { className: 'note note--late', hidden: true });
    const check = () => { const hit = wsel.value && t.value ? clashes(state.jobs, wsel.value, d.value, t.value, Number(mins.value) || 60, j.id) : []; warn.hidden = !hit.length; if (hit.length) warn.textContent = `${worker(wsel.value).name} already has ${hit.map(h => `${h.id} at ${h.schedule.time}`).join(', ')} then. You can still book, but one of them will run late.`; };
    for (const n of [wsel, d, t, mins]) n.addEventListener('change', check);
    check();
    const editable = can(j, 'schedule', role);
    for (const n of [wsel, d, t, mins]) n.disabled = !editable;
    parts.push(el('div', { className: 'sect' }, el('h4', { textContent: j.status === 'revisit' ? 'Book the next visit' : 'Assign' }), j.status === 'revisit' ? el('p', { className: 'note note--warn', textContent: `Must come again: ${j.revisitReason}.` }) : null, wsel, el('div', { className: 'grid2' }, field('Date', d), field('Start time', t)), field('Minutes allowed', mins), warn,
      editable ? el('div', { className: 'row' }, button(j.status === 'scheduled' ? 'Change booking' : 'Assign and tell the customer', () => { if (!wsel.value || !d.value || !t.value) return toast('Choose a service person, a date and a start time.');
        const was = j.schedule, at = Date.now(); j.schedule = { worker: wsel.value, date: d.value, time: t.value, mins: Number(mins.value) || 60, assignedAt: was && was.worker === wsel.value ? was.assignedAt : at, changedAt: at };
        if (!was || was.worker !== wsel.value) { j.ack = null; j.brief = makeBrief(j, state.services); } else j.brief = makeBrief(j, state.services, j.brief); j.declined = null; const w = worker(wsel.value); move(j, 'schedule', `Assigned to ${w.name} for ${slotText(j)}.`, `Booked: ${w.name} will come ${slotText(j)}. Follow the job: ${trackLink(j)}`); commit(); toast(`${w.name} has been sent ${j.id}. You will see when it is accepted.`); }, 'btn--primary')) : null));
  }
  if (j.declined && j.status === 'confirmed') parts.splice(parts.length - 1, 0, el('p', { className: 'note note--late', textContent: `${worker(j.declined.by).name} cannot take this job: ${j.declined.reason}. Assign someone else.` }));
  if (j.schedule && OPEN.has(j.status)) parts.push(briefPanel(j));

  // field record
  if (j.visits.length || j.photos.length || j.parts.length || j.signoff) parts.push(el('div', { className: 'sect' }, el('h4', { textContent: 'From the field' }), photoStrip(j),
    j.parts.length ? el('div', { className: 'small' }, el('div', { textContent: `Parts used (type what each cost you). Parts cost ${money(partsCost(j))}.` }), j.parts.map(p => el('div', { className: 'partrow' }, el('span', { textContent: `${p.name} x ${p.qty || 1}` }), Object.assign(input(p.cost || '', { type: 'number', min: 0, placeholder: 'Cost', ariaLabel: `Cost of ${p.name}` }), { onchange(e) { p.cost = Math.max(0, Number(e.target.value) || 0); commit(); } })))) : null,
    j.signoff ? el('p', { className: 'small', textContent: `Signed off by ${j.signoff.name}, ${stamp(j.signoff.at)}.` }) : null,
    j.visits.length > 1 ? el('p', { className: 'small', textContent: `${j.visits.length} visits so far.` }) : null,
    j.rating ? el('p', { className: 'note note--ok', textContent: `Customer rating: ${j.rating.stars} out of 5${j.rating.comment ? `. "${j.rating.comment}"` : ''}` }) : null));

  // payment and closing
  if (j.quote && !['new', 'quoted', 'cancelled'].includes(j.status)) {
    const p = j.payment, owes = due(j), w = j.schedule ? worker(j.schedule.worker) : null, wn = w ? w.name : 'The service person';
    parts.push(el('div', { className: 'sect' }, el('h4', { textContent: ['done', 'closed'].includes(j.status) ? 'Payment and closing' : 'Payment' }),
      owes <= 0 ? el('p', { className: 'note note--ok', textContent: `Paid in full: ${money(p.amount)}, ${p.method.toLowerCase()}.` }) : el('p', { className: 'note note--warn', textContent: `${money(owes)} still to pay.${p.amount ? ` ${money(p.amount)} received so far.` : ''}` }),
      owes > 0 ? el('p', { className: 'note note--info', textContent: p.choice === 'cash' ? `Customer will pay cash. ${wn} is shown ${money(owes)} to collect, and nothing else about the price.` : p.choice === 'online' ? `Customer chose to pay online. ${wn} is told not to collect money.` : `Customer has not chosen how to pay. ${wn} is told not to collect money.` }) : null,
      p.held ? el('p', { className: 'note note--warn', textContent: `${worker(p.held.by).name} is holding ${money(p.held.amount)} in cash since ${stamp(p.held.at)}.` }) : null,
      j.status === 'done' && !j.photos.some(x => x.kind === 'after') ? el('p', { className: 'note note--warn', textContent: 'No "after" photo was uploaded for this job.' }) : null,
      el('div', { className: 'row' },
        p.held ? button('Cash handed in', () => { log(j, `${worker(p.held.by).name} handed in ${money(p.held.amount)} in cash.`, 'payment'); p.held = null; commit(); }, 'btn--primary') : null,
        owes > 0 && p.choice !== 'cash' ? button('Customer will pay cash', () => { p.choice = 'cash'; log(j, `Customer will pay cash. ${wn} was told the amount to collect.`, 'payment'); commit(); }) : null,
        owes > 0 && p.choice === 'cash' ? button('Customer will pay online', () => { p.choice = 'online'; log(j, 'Customer will pay online. Cash collection cancelled.', 'payment'); commit(); }) : null,
        owes > 0 ? button('Record payment', () => { const m = select(PAY.map(x => [x, x]), 'Bank transfer'), a = input(owes, { type: 'number', min: 0 }); ask('Record payment', [['Paid by', m], ['Amount', a]], 'Save', () => { if (!(Number(a.value) > 0)) return 'Type the amount received.'; pay(j, m.value, Number(a.value), Date.now()); log(j, `Payment recorded: ${money(Number(a.value))} by ${m.value.toLowerCase()}.`, 'payment'); }); }) : null,
        can(j, 'close', role) ? button('Close the job', () => { j.closedAt = Date.now(); move(j, 'close', 'Job closed by the agent.', `Job ${j.id} is complete. Thank you for choosing ${state.company}.`); commit(); }, 'btn--primary') : null,
        can(j, 'reopen', role) ? button('Needs another visit', () => { const r = select(REASONS.map(x => [x, x]), REASONS[0]), n = input('', { placeholder: 'What still needs doing?' }); ask('Send back for another visit', [['Reason', r], ['Note', n]], 'Reopen', () => { j.revisitReason = r.value; j.doneAt = 0; move(j, 'reopen', `Reopened for another visit: ${r.value}. ${n.value}`.trim()); }); }) : null)));
  }
  if (can(j, 'cancel', role)) parts.push(el('div', { className: 'row' }, button('Cancel this job', b => { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Click again to cancel the job'; return; } move(j, 'cancel', 'Job cancelled by the agent.'); commit(); }, 'btn--danger btn--small'),
    button('Copy tracking link', async () => { try { await navigator.clipboard.writeText(trackLink(j)); toast('Tracking link copied.'); } catch (e) { toast(trackLink(j)); } }, 'btn--small')));
  parts.push(el('div', { className: 'sect' }, el('h4', { textContent: 'Full record' }), timeline(j.timeline)));
  return el('div', { className: 'job' }, parts);
}

/** What the service person has been told for this job: acceptance, tools, and messages both ways. */
function briefPanel(j) {
  const w = worker(j.schedule.worker), b = j.brief || { tools: [], parts: [] }, now = Date.now();
  const fresh = j.thread.filter(m => m.from === 'worker' && !m.seenAt);
  const tool = input('', { placeholder: 'Add a tool or item to bring', ariaLabel: 'Add a tool' });
  const addTool = () => { const name = tool.value.trim(); if (!name) return; if (!j.brief) j.brief = b; if (b.tools.some(t => t.name.toLowerCase() === name.toLowerCase())) return toast('That is already on the list.'); b.tools.push({ name, state: '', added: true }); j.thread.push({ from: 'agent', text: `Also bring: ${name}.`, at: Date.now(), seenAt: 0 }); log(j, `Tool added for ${w.name}: ${name}.`, 'tools'); commit(); };
  tool.addEventListener('keydown', e => { if (e.key === 'Enter') addTool(); });
  const text = input('', { placeholder: `Message to ${first(w.name)}, for example gate code or parking`, ariaLabel: 'Message to the service person' });
  const send = () => { const v = text.value.trim(); if (!v) return; j.thread.push({ from: 'agent', text: v, at: Date.now(), seenAt: 0 }); log(j, `Message to ${w.name}: ${v}`, 'message'); commit(); };
  text.addEventListener('keydown', e => { if (e.key === 'Enter') send(); });
  const box = el('div', { className: 'sect' }, el('h4', { textContent: `What ${first(w.name)} has been told` }),
    j.status === 'scheduled' ? (j.ack ? el('p', { className: 'note note--ok', textContent: `${w.name} accepted the job, ${stamp(j.ack.at)}.` }) : el('p', { className: 'note note--warn', textContent: `${w.name} has not opened this job yet. Sent ${stamp(j.schedule.assignedAt || now)}.` })) : null,
    el('ul', { className: 'tools tools--office' }, b.tools.map((t, i) => el('li', {}, el('span', { textContent: t.name }), el('span', { className: `tag tag--${t.state || 'none'}`, textContent: t.state === 'packed' ? 'Has it' : t.state === 'missing' ? 'Does not have it' : 'Not checked' }), button('✕', () => { b.tools.splice(i, 1); log(j, `Tool removed from the list: ${t.name}.`, 'tools'); commit(); }, 'btn--quiet btn--small')))),
    b.parts.length ? el('p', { className: 'muted small', textContent: `Parts that may be needed: ${b.parts.join(', ')}.` }) : null,
    el('div', { className: 'composer__row' }, tool, button('Add', addTool, 'btn--small')),
    j.thread.length ? el('div', { className: 'thread thread--mini' }, j.thread.map(m => el('div', { className: `msg ${m.from === 'agent' ? 'msg--agent' : ''}` }, m.text, el('time', { textContent: m.from === 'agent' ? `${stamp(m.at)} · ${m.seenAt ? `seen ${hhmm(m.seenAt)}` : 'not seen yet'}` : `${first(w.name)} · ${stamp(m.at)}${fresh.includes(m) ? ' · new' : ''}` })))) : null,
    el('div', { className: 'composer__row' }, text, button('Send', send, 'btn--primary btn--small')),
    el('p', { className: 'muted small', textContent: `${first(w.name)} sees the customer's name and address, the problem, the work to do, this list and these messages. The phone number, the chat, prices and payments stay with you.` }));
  if (fresh.length) { fresh.forEach(m => { m.seenAt = now; }); save(state); }
  return box;
}

// ---------- agent: board, customers, prices ----------
function board() {
  const cols = [['New', ['new']], ['Quote sent', ['quoted']], ['Confirmed, not assigned', ['confirmed']], ['Scheduled', ['scheduled']], ['In the field', ['enroute', 'onsite', 'working']], ['Must come again', ['revisit']], ['Work done', ['done']], ['Closed', ['closed']]];
  return el('div', { className: 'board' }, cols.map(([name, stages]) => { const list = state.jobs.filter(j => stages.includes(j.status)).sort((a, b) => (slotStart(a) || a.createdAt) - (slotStart(b) || b.createdAt));
    return el('section', { className: 'col' }, el('div', { className: 'col__h' }, el('span', { textContent: name }), el('span', { textContent: list.length })), list.slice(0, 12).map(j => { const c = customer(j.customer); const b = el('button', { className: 'jcard' }, el('strong', { textContent: `${j.id} · ${j.title}` }), el('span', { textContent: c.name }), el('span', { className: 'muted small', textContent: j.schedule ? `${worker(j.schedule.worker).name} · ${slotText(j)}` : `Opened ${day(j.createdAt)}` }), stages.length > 1 ? pill(j) : null); b.addEventListener('click', () => { ui.chat = c.id; ui.tab = 'inbox'; render(); }); return b; })); }));
}
function customersTable() {
  return el('div', { className: 'card tablewrap' }, el('table', { className: 'data' }, el('thead', {}, el('tr', {}, ['ID', 'Name', 'Phone', 'Address', 'Jobs', 'Latest job'].map(t => el('th', { textContent: t })))),
    el('tbody', {}, state.customers.map(c => { const js = jobsOf(c.id), tr = el('tr', { className: 'click', tabIndex: 0 }, el('td', { textContent: c.id }), el('td', { textContent: c.name }), el('td', { textContent: c.phone }), el('td', { textContent: c.address || 'Not given' }), el('td', { textContent: js.length }), el('td', {}, js[0] ? [`${js[0].id} · ${js[0].title} `, pill(js[0])] : 'None'));
      const open = () => { ui.chat = c.id; ui.tab = 'inbox'; render(); }; tr.addEventListener('click', open); tr.addEventListener('keydown', e => { if (e.key === 'Enter') open(); }); return tr; }))));
}
function prices() {
  const row = s => el('tr', {}, el('td', {}, Object.assign(input(s.name, { ariaLabel: 'Service name' }), { onchange(e) { s.name = e.target.value.trim() || s.name; commit(); } })), el('td', {}, Object.assign(input(s.price, { type: 'number', min: 0, ariaLabel: 'Price' }), { onchange(e) { s.price = Math.max(0, Number(e.target.value) || 0); commit(); } })), el('td', {}, Object.assign(input(s.mins, { type: 'number', min: 15, step: 15, ariaLabel: 'Minutes' }), { onchange(e) { s.mins = Math.max(15, Number(e.target.value) || 60); commit(); } })),
    el('td', {}, Object.assign(input((s.keywords || []).join(', '), { ariaLabel: 'Words that point to this service' }), { onchange(e) { s.keywords = e.target.value.toLowerCase().split(',').map(x => x.trim()).filter(Boolean); commit(); } })),
    el('td', {}, Object.assign(input((s.tools || []).join(', '), { ariaLabel: 'Tools to bring' }), { onchange(e) { s.tools = e.target.value.split(',').map(x => x.trim()).filter(Boolean); commit(); } })),
    el('td', {}, Object.assign(input((s.parts || []).join(', '), { ariaLabel: 'Parts that may be needed' }), { onchange(e) { s.parts = e.target.value.split(',').map(x => x.trim()).filter(Boolean); commit(); } })));
  return el('div', { className: 'card tablewrap' }, el('p', { className: 'muted small', style: 'margin-bottom:8px', textContent: 'Prices fill in the quote. The words column is how a new WhatsApp message is matched to a service. Tools and parts become the checklist on the service person\'s phone.' }), el('table', { className: 'data' }, el('thead', {}, el('tr', {}, ['Service', `Price (${state.currency})`, 'Minutes', 'Words that point to it', 'Tools to bring', 'Parts that may be needed'].map(t => el('th', { textContent: t })))), el('tbody', {}, state.services.map(row))),
    el('div', { className: 'row', style: 'margin-top:10px' }, button('Add a service', () => { state.services.push({ id: `s${Date.now()}`, name: 'New service', price: 100, mins: 60, keywords: [], tools: [], parts: [] }); commit(); })));
}
const TABS = [['inbox', 'Inbox'], ['list', 'Jobs list'], ['board', 'Jobs board'], ['team', 'Team'], ['customers', 'Customers'], ['prices', 'Price list']];
const openJob = j => { ui.chat = j.customer; ui.tab = 'inbox'; render(); };
const personLink = w => `${location.origin}${location.pathname}#me=${w.id}-${w.key}`;
const face = (name, cls = '') => el('span', { className: `avatar ${cls}`, textContent: String(name || '?').split(' ').map(x => x[0]).slice(0, 2).join('').toUpperCase(), title: name });
/** Every job as rows, grouped the way the agent works through them. */
function jobsList() {
  const groups = [['Needs you now', ['new', 'confirmed', 'revisit', 'done']], ['Waiting for the customer', ['quoted']], ['Booked and in the field', ['scheduled', 'enroute', 'onsite', 'working']], ['Closed', ['closed', 'cancelled']]];
  const row = j => { const c = customer(j.customer), w = j.schedule ? worker(j.schedule.worker) : null, owes = j.quote ? due(j) : 0;
    const tr = el('tr', { className: 'click', tabIndex: 0 }, el('td', {}, el('span', { className: `check ${['done', 'closed'].includes(j.status) ? 'is-done' : ''}`, ariaHidden: 'true' }), el('strong', { textContent: j.title }), el('span', { className: 'muted small', textContent: ` ${j.id}` })), el('td', { textContent: c.name }), el('td', {}, w ? [face(w.name, 'avatar--sm'), ` ${w.name}`] : el('span', { className: 'muted', textContent: 'Nobody yet' })), el('td', { textContent: j.schedule ? slotText(j) : `Opened ${day(j.createdAt)}` }), el('td', {}, pill(j)), el('td', { className: 'num', textContent: !j.quote ? '' : owes > 0 ? money(owes) : 'Paid' }));
    tr.addEventListener('click', () => openJob(j)); tr.addEventListener('keydown', e => { if (e.key === 'Enter') openJob(j); }); return tr; };
  return el('div', { className: 'sheet tablewrap' }, el('table', { className: 'data list' }, el('thead', {}, el('tr', {}, ['Job', 'Customer', 'Service person', 'When', 'Stage', 'To pay'].map(t => el('th', { textContent: t })))),
    groups.map(([name, stages]) => { const list = state.jobs.filter(j => stages.includes(j.status)).sort((a, b) => (slotStart(b) || b.createdAt) - (slotStart(a) || a.createdAt)); return list.length ? el('tbody', {}, el('tr', { className: 'group' }, el('td', { colSpan: 6, textContent: `${name} (${list.length})` })), list.map(row)) : null; })));
}
/** The service people: what each has on, whether they accepted, and their private phone link. */
function teamView() {
  const now = Date.now();
  return el('div', { className: 'team' }, state.workers.map(w => { const mine = state.jobs.filter(j => j.schedule && j.schedule.worker === w.id && ['scheduled', 'enroute', 'onsite', 'working'].includes(j.status)).sort((a, b) => slotStart(a) - slotStart(b)), wait = workerNotices(state, w.id, now).length, link = personLink(w);
    return el('section', { className: 'card' }, el('div', { className: 'person' }, face(w.name), el('div', {}, el('strong', { textContent: w.name }), el('div', { className: 'muted small', textContent: `${w.skill} · ${mine.length} open job${mine.length === 1 ? '' : 's'}${wait ? ` · ${wait} notification${wait === 1 ? '' : 's'} not opened` : ''}` }))),
      mine.length ? el('div', { className: 'rows' }, mine.map(j => { const unread = j.thread.filter(m => m.from === 'worker' && !m.seenAt).length; const b = el('button', { className: 'rowbtn' }, el('span', {}, el('strong', { textContent: j.title }), el('span', { className: 'muted small', textContent: ` ${customer(j.customer).name} · ${slotText(j)}` })), el('span', { className: 'row' }, unread ? el('span', { className: 'pill pill--late', textContent: `${unread} new message${unread === 1 ? '' : 's'}` }) : null, j.status === 'scheduled' && !j.ack ? el('span', { className: 'pill pill--new', textContent: 'Not accepted' }) : pill(j))); b.addEventListener('click', () => openJob(j)); return b; })) : el('p', { className: 'muted small', textContent: 'No open jobs.' }),
      el('div', { className: 'row' }, button('Copy phone link', async () => { try { await navigator.clipboard.writeText(link); toast(`Link for ${w.name} copied. It opens only ${w.name}'s jobs.`); } catch (e) { toast(link); } }, 'btn--small'), el('a', { className: 'small', href: link, target: '_blank', rel: 'noopener', textContent: `Open ${first(w.name)}'s phone view` }))); }),
    el('p', { className: 'muted small', style: 'grid-column:1/-1', textContent: 'Each service person gets their own link. It opens their jobs only, with no menu, no other people and no customer phone numbers. To message someone, open one of their jobs.' }));
}
function agentView() {
  return [ui.tab === 'list' ? jobsList() : ui.tab === 'board' ? board() : ui.tab === 'team' ? teamView() : ui.tab === 'customers' ? customersTable() : ui.tab === 'prices' ? prices() : inbox()];
}
const alertList = list => el('ul', { className: 'alerts', style: 'padding:12px' }, list.length ? list.map(x => { const b = el('button', { className: `note note--${x.tone === 'late' ? 'late' : x.tone === 'warn' ? 'warn' : 'info'}`, textContent: x.text }); b.addEventListener('click', () => { const j = jobById(x.job); if (dlg.open) dlg.close(); state.view.role = 'agent'; ui.tab = 'inbox'; ui.chat = j.customer; commit(); }); return el('li', {}, b); }) : el('li', { className: 'muted', textContent: 'Nothing needs attention.' }));

// ---------- service person (phone) ----------
// Everything shown here is read from forWorker(), which carries no prices, quote or payments.
// The job itself is only touched to record what the service person does.
function openWorkerJob(j) {
  const now = Date.now(), w = worker(j.schedule.worker);
  for (const m of j.thread) if (m.from === 'agent' && !m.seenAt) m.seenAt = now;
  for (const e of j.extra) if (['approved', 'declined'].includes(e.status)) e.toldWorker = true;
  if (j.ack && j.schedule.changedAt > j.ack.at) { j.ack.at = now; log(j, `${w.name} saw the new booking: ${slotText(j)}.`, 'ack', w.name); }
  state.view.job = j.id; commit();
}
function workerView() {
  const w = worker(state.view.worker), now = Date.now();
  const mine = state.jobs.filter(j => j.schedule && j.schedule.worker === w.id);
  const j = mine.find(x => x.id === state.view.job);
  if (j) return el('div', { className: 'phone' }, button('← My jobs', () => { state.view.job = ''; commit(); }, 'btn--quiet'), workerJob(j, w));
  const notices = workerNotices(state, w.id, now), tone = { new: 'info', late: 'late', soon: 'warn', changed: 'warn', message: 'info', extra: 'ok', cash: 'warn' };
  const active = mine.filter(x => ['scheduled', 'enroute', 'onsite', 'working'].includes(x.status)).sort((a, b) => slotStart(a) - slotStart(b));
  const recent = mine.filter(x => ['done', 'closed', 'revisit'].includes(x.status)).sort((a, b) => (b.doneAt || slotStart(b)) - (a.doneAt || slotStart(a))).slice(0, 5);
  const item = x => { const v = forWorker(x, state), late = v.status === 'scheduled' && slotStart(x) < now; const b = el('button', { className: 'jcard' }, el('span', { className: 'row', style: 'justify-content:space-between' }, el('strong', { textContent: slotText(x) }), v.status === 'scheduled' && !v.ack ? el('span', { className: 'pill pill--new', textContent: 'New, not accepted' }) : late ? el('span', { className: 'pill pill--late', textContent: 'Late' }) : pill(x)), el('span', { textContent: `${v.title} · ${v.customer.name}` }), el('span', { className: 'muted small', textContent: v.customer.address || 'Address not given' })); b.addEventListener('click', () => openWorkerJob(x)); return b; };
  return el('div', { className: 'phone' }, el('div', { className: 'hello' }, el('h2', { textContent: `Hello ${first(w.name)}` }), el('p', { className: 'muted', textContent: `${day(now)} · ${active.length} job${active.length === 1 ? '' : 's'} to do · ${w.skill}` })),
    el('div', { className: 'card' }, el('h3', { textContent: `Notifications (${notices.length})` }), notices.length ? el('div', { className: 'notices' }, notices.map(n => { const b = el('button', { className: `note note--${tone[n.kind]}` }, el('strong', { textContent: n.text }), el('small', { textContent: n.sub })); b.addEventListener('click', () => openWorkerJob(jobById(n.job))); return b; })) : el('p', { className: 'muted', textContent: 'Nothing new. You are up to date.' }),
      el('p', { className: 'muted small', style: 'margin-top:8px', textContent: 'In this demo a notification appears here. On a live system the same text also goes to the phone as a WhatsApp message.' })),
    el('div', { className: 'card' }, el('h3', { textContent: `My jobs (${active.length})` }), active.length ? el('div', { style: 'display:grid;gap:8px' }, active.map(item)) : el('p', { className: 'muted', textContent: 'Nothing booked. New jobs appear here when the office assigns them.' })),
    recent.length ? el('div', { className: 'card' }, el('h3', { textContent: 'Recent' }), el('div', { style: 'display:grid;gap:8px' }, recent.map(item))) : null);
}
function workerJob(j, w) {
  const v = forWorker(j, state), c = v.customer, role = 'worker', accepted = Boolean(v.ack), step = nextStep(j);
  const act = [];
  if (v.status === 'scheduled' && !accepted) {
    act.push(button('Accept this job', () => { j.ack = { at: Date.now(), by: w.id }; log(j, `${w.name} accepted the job.`, 'ack'); commit(); toast('Accepted. The office can see that.'); }, 'btn--primary btn--big'));
    act.push(button('I cannot do this job', () => { const r = select(DECLINE.map(x => [x, x]), DECLINE[0]), n = input('', { placeholder: 'Anything the office should know? (optional)' }); ask('I cannot do this job', [['Reason', r], ['Note', n]], 'Send back to the office', () => { j.declined = { by: w.id, reason: r.value, at: Date.now() }; j.schedule = null; j.ack = null; j.brief = null; move(j, 'decline', `${w.name} cannot take the job: ${r.value}. ${n.value.trim()}`.trim()); state.view.job = ''; }); }, 'btn--big'));
  }
  if (accepted && can(j, 'depart', role)) act.push(button('I am on my way', () => { const open = v.brief ? v.brief.tools.filter(t => !t.state) : [], lacking = v.brief ? v.brief.tools.filter(t => t.state === 'missing').map(t => t.name) : []; if (open.length) return toast('First mark each tool: "Have it" or "Don\'t have".');
    move(j, 'depart', `${w.name} is on the way.${lacking.length ? ` Left without: ${lacking.join(', ')}.` : ' All tools packed.'}`, `${w.name} is on the way to you.`); commit(); }, 'btn--primary btn--big'));
  if (can(j, 'arrive', role)) act.push(button('I have arrived', () => { move(j, 'arrive', `${w.name} arrived at the address.`, `${w.name} has arrived.`); j.visits.push({ date: isoDate(Date.now()), time: hhmm(Date.now()), worker: w.id, outcome: '', reason: '' }); commit(); }, 'btn--primary btn--big'));
  if (can(j, 'start', role)) act.push(button('Start work', () => { move(j, 'start', `${w.name} started work.`); commit(); }, 'btn--primary btn--big'));
  if (can(j, 'finish', role)) {
    act.push(button('Work is done', () => { const name = input(c.name, { placeholder: 'Customer name' }), note = el('textarea', { placeholder: 'What was done?' }); const warn = v.photos.some(p => p.kind === 'after') ? null : el('p', { className: 'note note--warn', textContent: 'No "after" photo yet. Add one first if you can.' });
      ask('Finish the job', [[null, warn], ['What was done', note], ['Customer who checked the work', name]], 'Mark as done', () => { if (!name.value.trim()) return 'Type the name of the customer who checked the work.'; if (v.extra.some(e => ['pricing', 'pending'].includes(e.status))) return 'Extra work is still waiting for an answer. Ask the office.';
        j.signoff = { name: name.value.trim(), at: Date.now() }; j.doneAt = Date.now(); if (j.visits.length) j.visits[j.visits.length - 1].outcome = 'done'; move(j, 'finish', `Work done. ${note.value.trim()} Checked by ${name.value.trim()}.`.replace('  ', ' '), `The work is finished. Please rate the job: ${trackLink(j)}`); if (!cashToCollect(j)) state.view.job = ''; }); }, 'btn--primary btn--big'));
    act.push(button('Need more time', () => { const m = select([['30', '30 minutes'], ['60', '1 hour'], ['120', '2 hours']], '30'), r = input('', { placeholder: 'Why?' }); ask('Need more time', [['How much longer', m], ['Reason', r]], 'Tell the office', () => { j.schedule.mins += Number(m.value); log(j, `Needs ${m.value} more minutes. ${r.value.trim()}`.trim(), 'delay'); say(j.customer, 'system', `${w.name} needs about ${m.value} more minutes to finish.`); }); }, 'btn--big'));
    act.push(button('I found extra work', () => { const d = el('textarea', { placeholder: 'What did you find, and what is needed to fix it?' }); ask('Extra work found', [['Describe it', d], [null, el('p', { className: 'muted small', textContent: 'The office sets the price and asks the customer. Do not quote a price yourself, and do not start until you see "approved" here.' })]], 'Send to the office', () => { if (d.value.trim().length < 5) return 'Describe what you found.';
      j.extra.push({ id: `e${Date.now()}`, desc: d.value.trim(), price: 0, status: 'pricing', at: Date.now() }); log(j, `Extra work found: ${d.value.trim()}. Sent to the office for a price.`, 'extra'); }); }, 'btn--big'));
  }
  if (can(j, 'comeAgain', role)) act.push(button('Must come again', () => { const r = select(REASONS.map(x => [x, x]), REASONS[0]), n = input('', { placeholder: 'Details for the office' }); ask('Must come again', [['Reason', r], ['Details', n]], 'Send back to the office', () => { j.revisitReason = r.value; if (j.visits.length) Object.assign(j.visits[j.visits.length - 1], { outcome: 'revisit', reason: r.value });
    move(j, 'comeAgain', `Must come again: ${r.value}. ${n.value.trim()}`.trim(), `${w.name} needs to come back to finish the job (${r.value.toLowerCase()}). We will message you with a new time.`); state.view.job = ''; }); }, 'btn--big btn--danger'));
  const part = () => { const n = input('', { placeholder: 'Part name and size' }), q = input(1, { type: 'number', min: 1 }); ask('Part used', [['Part', n], ['How many', q]], 'Add', () => { if (!n.value.trim()) return 'Type the part name.'; const qty = Math.max(1, Number(q.value) || 1); j.parts.push({ name: n.value.trim(), qty, cost: 0 }); log(j, `Part used: ${n.value.trim()} x ${qty}.`, 'part'); }); };
  const live = ['enroute', 'onsite', 'working'].includes(v.status), canTick = accepted && ['scheduled', 'enroute'].includes(v.status);
  const setTool = (i, st) => { const t = j.brief.tools[i]; t.state = t.state === st ? '' : st; if (t.state === 'missing') log(j, `${w.name} does not have: ${t.name}.`, 'tools'); commit(); };
  const text = input('', { placeholder: `Message to ${first(v.agent)}`, ariaLabel: 'Message to the office' });
  const send = () => { const m = text.value.trim(); if (!m) return; j.thread.push({ from: 'worker', text: m, at: Date.now(), seenAt: 0 }); log(j, `Message to the office: ${m}`, 'message'); commit(); };
  text.addEventListener('keydown', e => { if (e.key === 'Enter') send(); });
  const collect = v.collect, canCollect = ['onsite', 'working', 'done'].includes(v.status);
  const moneyCard = !accepted || ['closed', 'revisit'].includes(v.status) && collect.mode !== 'cash' ? null
    : collect.mode === 'cash' ? el('div', { className: 'cash' }, el('span', { textContent: 'The customer is paying cash. Collect exactly:' }), el('b', { textContent: money(collect.cash) }), el('span', { textContent: 'Count it in front of the customer. Hand it in at the office the same day.' }),
      canCollect ? button('Cash collected', () => { const amt = collect.cash; ask('Cash collected', [[null, el('p', { textContent: `Confirm you have received ${money(amt)} in cash from ${c.name}.` })]], 'Yes, I have it', () => { pay(j, 'Cash', amt, Date.now(), w.id); log(j, `${w.name} collected ${money(amt)} in cash.`, 'payment'); say(j.customer, 'system', `Payment received: ${money(amt)} in cash. Thank you.`); if (j.status === 'done') state.view.job = ''; }); }, 'btn--primary btn--big') : el('span', { textContent: 'You can confirm the cash once you have arrived.' }))
    : el('p', { className: `note note--${collect.mode === 'paid' ? 'ok' : 'info'}`, textContent: collect.mode === 'paid' ? 'Payment: already paid. Do not collect any money.' : collect.mode === 'online' ? 'Payment: the customer pays online. Do not collect any money.' : 'Payment: the customer has not chosen how to pay. Do not collect any money. If they want to pay cash, message your agent.' });
  return [el('div', { className: 'card', style: 'display:grid;gap:10px' }, el('div', { className: 'job__head' }, el('div', {}, el('h2', { textContent: v.title }), el('div', { className: 'muted small', textContent: `${v.id} · ${slotText(j)} · ${v.schedule.mins} min` })), pill(j)),
    step ? el('p', { className: 'note note--info next', textContent: `Next: ${step}` }) : null,
    el('dl', { className: 'kv' }, el('dt', { textContent: 'Customer' }), el('dd', { textContent: c.name }), el('dt', { textContent: 'Address' }), el('dd', {}, c.address || 'Not given', c.address ? [' · ', el('a', { href: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(c.address)}`, target: '_blank', rel: 'noopener', textContent: 'Open in Maps' })] : null),
      el('dt', { textContent: 'Problem' }), el('dd', { textContent: v.desc || 'No description' }), el('dt', { textContent: 'Your agent' }), el('dd', { textContent: `${v.agent}. Ask ${first(v.agent)} for anything else you need.` }), el('dt', { textContent: 'To do' }), el('dd', {}, v.todo.map(l => el('div', { textContent: `${l.name} x ${l.qty}` })), v.extra.filter(e => e.status === 'approved').map(e => el('div', { textContent: `Extra (approved): ${e.desc}` })))),
    v.extra.filter(e => e.status !== 'approved').map(e => el('p', { className: `note note--${e.status === 'declined' ? 'late' : 'warn'}`, textContent: e.status === 'declined' ? `Extra work declined by the customer, do not do it: ${e.desc}` : e.status === 'pricing' ? `Extra work sent to the office, waiting for a price: ${e.desc}. Do not start it.` : `Extra work is with the customer for approval: ${e.desc}. Do not start it.` })),
    v.revisitReason && v.status === 'scheduled' ? el('p', { className: 'note note--info', textContent: `Return visit. Last time: ${v.revisitReason}.` }) : null),
    el('div', { className: 'card', style: 'display:grid;gap:8px' }, el('h3', { textContent: `Messages with ${first(v.agent)} (your agent)` }), v.thread.length ? el('div', { className: 'thread thread--mini' }, v.thread.map(m => el('div', { className: `msg ${m.from === 'worker' ? 'msg--agent' : ''}` }, m.text, el('time', { textContent: `${m.from === 'worker' ? 'You' : first(v.agent)} · ${stamp(m.at)}` })))) : el('p', { className: 'muted small', textContent: `No special instructions. Need the gate code, a contact on site or anything else? Ask ${first(v.agent)} here.` }),
      OPEN.has(v.status) ? el('div', { className: 'composer__row' }, text, button('Send', send, 'btn--primary')) : null),
    v.brief ? el('div', { className: 'card', style: 'display:grid;gap:8px' }, el('h3', { textContent: 'Tools to bring' }), v.brief.tools.length ? el('ul', { className: 'tools' }, v.brief.tools.map((t, i) => el('li', {}, el('span', { textContent: t.name }),
        canTick ? [Object.assign(el('button', { type: 'button', className: `tick ${t.state === 'packed' ? 'is-yes' : ''}`, textContent: 'Have it' }), { onclick() { setTool(i, 'packed'); } }), Object.assign(el('button', { type: 'button', className: `tick ${t.state === 'missing' ? 'is-no' : ''}`, textContent: 'Don\'t have' }), { onclick() { setTool(i, 'missing'); } })]
          : el('span', { className: `tag tag--${t.state || 'none'}`, textContent: t.state === 'packed' ? 'Packed' : t.state === 'missing' ? 'Not with you' : 'Not checked' })))) : el('p', { className: 'muted small', textContent: 'No tools listed for this job.' }),
      v.brief.parts.length ? el('p', { className: 'small', textContent: `Parts you may need: ${v.brief.parts.join(', ')}.` }) : null,
      v.status === 'scheduled' && !accepted ? el('p', { className: 'muted small', textContent: 'Accept the job to tick the list.' }) : canTick ? el('p', { className: 'muted small', textContent: '"Don\'t have" tells the office straight away, so they can send the tool or move the job.' }) : null) : null,
    act.length ? el('div', { className: 'card', style: 'display:grid;gap:8px' }, act) : null,
    moneyCard,
    el('div', { className: 'card' }, el('h3', { textContent: 'Photos' }), photoStrip(j), live ? el('div', { className: 'row', style: 'margin-top:8px' }, button('Add "before" photo', () => addPhoto(j, 'before')), button('Add "after" photo', () => addPhoto(j, 'after'))) : null),
    live ? el('div', { className: 'card' }, el('h3', { textContent: 'Parts used' }), v.parts.length ? el('p', { className: 'small', textContent: v.parts.map(p => `${p.name} x ${p.qty}`).join(', ') }) : el('p', { className: 'muted small', textContent: 'No parts recorded.' }), el('div', { className: 'row', style: 'margin-top:8px' }, button('Add a part', part))) : null,
    el('div', { className: 'card' }, el('h3', { textContent: 'Record' }), timeline(v.record))];
}

// ---------- customer tracking page ----------
function customerView() {
  const jobs = [...state.jobs].sort((a, b) => b.createdAt - a.createdAt);
  let j = jobById(ui.track) || jobById(state.view.job) || jobs.find(x => ['quoted', 'working'].includes(x.status)) || jobs[0];
  const pick = select(jobs.map(x => [x.id, `${x.id} · ${customer(x.customer).name} · ${stageName(x.status)}`]), j.id, { ariaLabel: 'Job' });
  pick.addEventListener('change', () => { state.view.job = pick.value; commit(); });
  const c = customer(j.customer), role = 'customer', w = j.schedule ? worker(j.schedule.worker) : null;
  const order = ['new', 'quoted', 'confirmed', 'scheduled', 'enroute', 'working', 'done'], at = { onsite: 'working', revisit: 'scheduled', closed: 'done', cancelled: 'new' }[j.status] || j.status, idx = order.indexOf(at);
  const names = ['Request received', 'Quote sent', 'You confirmed', w ? `Booked: ${w.name}, ${slotText(j)}` : 'Visit booked', 'On the way', 'Work in progress', 'Work done'];
  const steps = el('div', { className: 'steps' }, names.map((n, i) => el('div', { className: `step ${i < idx || (i === idx && ['done', 'closed'].includes(j.status)) ? 'is-done' : i === idx ? 'is-now' : ''}`, textContent: n })));
  const blocks = [el('div', { className: 'card' }, el('p', { className: 'muted small', textContent: `${state.company} · job ${j.id}` }), el('h2', { style: 'font-size:20px;margin:2px 0 10px', textContent: `Hello ${first(c.name)}` }), j.status === 'cancelled' ? el('p', { className: 'note note--info', textContent: 'This job was cancelled.' }) : steps,
    j.status === 'revisit' ? el('p', { className: 'note note--warn', textContent: `We need to come back to finish (${j.revisitReason.toLowerCase()}). We will message you with a new time.` }) : null)];
  if (j.quote) blocks.push(el('div', { className: 'card' }, el('h3', { textContent: 'Your quote' }), el('table', { className: 'lines' }, el('tbody', {}, j.quote.lines.map(l => el('tr', {}, el('td', { textContent: `${l.name} x ${l.qty}` }), el('td', { className: 'num', textContent: money(l.qty * l.price) }))), (j.extra || []).filter(e => e.status === 'approved').map(e => el('tr', {}, el('td', { textContent: `Extra: ${e.desc}` }), el('td', { className: 'num', textContent: money(e.price) }))))),
    el('div', { className: 'total', style: 'margin-top:8px' }, el('span', { textContent: 'Total' }), el('span', { textContent: money(jobTotal(j)) })),
    can(j, 'accept', role) ? button('Accept the quote', () => { j.quote.acceptedAt = Date.now(); move(j, 'accept', 'Customer accepted the quote on the tracking page.'); log(j, 'Accepted on the tracking page.', 'status', c.name); say(c.id, 'customer', 'I accept the quote.'); commit(); toast('Thank you. We will book your visit now.'); }, 'btn--primary btn--big') : null,
    null));
  if (j.quote && !['new', 'quoted', 'cancelled'].includes(j.status)) { const p = j.payment, owes = due(j), wn = w ? first(w.name) : 'the service person';
    const online = () => openDialog('Pay online', el('div', { className: 'form' }, el('p', { textContent: `Amount: ${money(owes)}` }), el('p', { className: 'note note--info', textContent: 'This is a demo. No card details are asked for or kept. A live version opens a secure page from a payment provider here.' }),
      el('div', { className: 'row', style: 'justify-content:flex-end' }, button('Cancel', () => dlg.close()), button(`Pay ${money(owes)} (demo)`, () => { p.choice = 'online'; pay(j, 'Online', owes, Date.now()); log(j, `Paid ${money(owes)} online.`, 'payment', c.name); say(c.id, 'system', `Payment received: ${money(owes)} online. Thank you.`); dlg.close(); commit(); toast('Payment received. Thank you.'); }, 'btn--primary'))));
    blocks.push(el('div', { className: 'card', style: 'display:grid;gap:8px' }, el('h3', { textContent: 'Payment' }),
      owes <= 0 ? el('p', { className: 'note note--ok', textContent: `Paid in full by ${p.method.toLowerCase()}. Thank you.` }) : [el('p', { textContent: `${money(owes)} to pay.${p.amount ? ` ${money(p.amount)} already received.` : ''}` }),
        p.choice === 'cash' ? [el('p', { className: 'note note--info', textContent: `You chose cash. Please pay ${wn} ${money(owes)} when the work is finished. They will confirm it on their phone.` }), button('Pay online instead', online)]
          : [button('Pay online now', online, 'btn--primary btn--big'), button(`No card? Pay cash to ${wn}`, () => { p.choice = 'cash'; log(j, 'Customer chose to pay cash to the service person.', 'payment', c.name); say(c.id, 'customer', 'I will pay in cash.'); commit(); toast('Noted. Please keep the exact amount ready.'); }, 'btn--big')]])); }
  for (const e of (j.extra || []).filter(x => x.status === 'pending')) blocks.push(el('div', { className: 'card' }, el('h3', { textContent: 'Extra work found' }), el('p', { textContent: `${w ? w.name : 'The service person'} found: ${e.desc}. Price: ${money(e.price)}.` }), el('div', { className: 'row', style: 'margin-top:10px' },
    button('Approve', () => { e.status = 'approved'; settle(j); log(j, `Customer approved extra work: ${e.desc}, ${money(e.price)}.`, 'price', c.name); log(j, `Customer approved the extra work: ${e.desc}.`, 'extra', c.name); say(c.id, 'customer', `Approved: ${e.desc}.`); commit(); }, 'btn--primary'), button('Decline', () => { e.status = 'declined'; log(j, `Customer declined extra work: ${e.desc}.`, 'extra', c.name); say(c.id, 'customer', `Declined: ${e.desc}.`); commit(); }))));
  if (j.photos.length) blocks.push(el('div', { className: 'card' }, el('h3', { textContent: 'Photos of the work' }), photoStrip(j)));
  if (['done', 'closed'].includes(j.status)) { let stars = j.rating ? j.rating.stars : 0; const comment = input(j.rating ? j.rating.comment : '', { placeholder: 'Anything to add? (optional)' }); const row = el('div', { className: 'stars', role: 'group', ariaLabel: 'Rating' }); const draw = () => row.replaceChildren(...[1, 2, 3, 4, 5].map(n => { const b = el('button', { type: 'button', textContent: '★', className: n <= stars ? 'is-on' : '', ariaLabel: `${n} star${n === 1 ? '' : 's'}` }); b.addEventListener('click', () => { stars = n; draw(); }); return b; })); draw();
    blocks.push(el('div', { className: 'card', style: 'display:grid;gap:8px' }, el('h3', { textContent: j.rating ? 'Your rating' : 'How did we do?' }), row, comment, button(j.rating ? 'Update rating' : 'Send rating', () => { if (!stars) return toast('Choose 1 to 5 stars.'); j.rating = { stars, comment: comment.value.trim(), at: Date.now() }; log(j, `Customer rated the job ${stars} out of 5.${comment.value.trim() ? ` "${comment.value.trim()}"` : ''}`, 'rating', c.name); commit(); toast('Thank you for the rating.'); }, 'btn--primary'))); }
  return el('div', { className: 'phone' }, ui.track ? null : el('div', { className: 'card' }, field('Demo: which customer\'s tracking page', pick), el('p', { className: 'muted small', style: 'margin-top:6px', textContent: 'A real customer gets a link to one job only and never sees this box.' })), blocks);
}

// ---------- manager ----------
function managerView() {
  const now = Date.now(), m = metrics(state, now), a = alerts(state, now);
  const tile = (n, l, tone = '') => el('div', { className: `tile ${tone}` }, el('b', { textContent: n }), el('span', { className: 'muted small', textContent: l }));
  const bars = (rows, f) => { const max = Math.max(1, ...rows.map(r => r.v)); return el('div', { className: 'bars' }, rows.map(r => { const i = el('i'); i.style.width = `${(r.v / max) * 100}%`; return el('div', { className: 'bars__row' }, el('span', { textContent: r.name }), el('strong', { textContent: f(r) }), el('div', { className: 'bars__bar' }, i)); })); };
  return [el('div', { className: 'tiles' }, tile(m.open, 'Open jobs'), tile(m.late, 'Running late', m.late ? 'is-late' : ''), tile(m.unassigned, 'Confirmed, not assigned', m.unassigned ? 'is-warn' : ''), tile(m.doneWeek, 'Finished in 7 days'),
    tile(m.medianHours === null ? 'n/a' : m.medianHours < 48 ? `${Math.round(m.medianHours)} h` : `${Math.round(m.medianHours / 24)} d`, 'Typical time, request to done'), tile(m.firstTime === null ? 'n/a' : `${Math.round(m.firstTime * 100)}%`, 'Fixed on the first visit'), tile(m.repeats, 'Call-backs within 30 days', m.repeats ? 'is-warn' : ''),
    tile(m.rating === null ? 'n/a' : `${m.rating.toFixed(1)} / 5`, `Customer rating (${m.rated})`), tile(money(m.billed), 'Billed on finished jobs'), tile(money(m.unpaid), 'Still unpaid', m.unpaid > 0 ? 'is-warn' : '')),
    el('div', { className: 'cols2' }, el('div', { className: 'card' }, el('h3', { textContent: `Needs attention (${a.length})` }), alertList(a.slice(0, 10))),
      el('div', { className: 'card' }, el('h3', { textContent: 'Service people' }), el('div', { className: 'tablewrap' }, el('table', { className: 'data' }, el('thead', {}, el('tr', {}, ['Name', 'Open', 'Finished', 'Return visits', 'Rating'].map(t => el('th', { textContent: t })))), el('tbody', {}, m.byWorker.map(w => el('tr', {}, el('td', { textContent: w.name }), el('td', { textContent: w.open }), el('td', { textContent: w.done }), el('td', { textContent: w.revisits }), el('td', { textContent: w.rating === null ? 'n/a' : w.rating.toFixed(1) }))))))),
      el('div', { className: 'card' }, el('h3', { textContent: 'Jobs by service' }), bars(m.byService.map(s => ({ name: s.name, v: s.count, value: s.value })), r => `${r.v} · ${money(r.value)}`)),
      el('div', { className: 'card' }, el('h3', { textContent: 'Jobs by stage' }), bars(m.byStage.map(s => ({ name: s.name, v: s.count })), r => r.v)))];
}

// ---------- shell ----------
const ROLES = [['agent', 'Agent desk'], ['worker', 'Service person'], ['customer', 'Customer'], ['manager', 'Manager']];
function render() {
  const v = state.view.role, locked = Boolean(ui.lock || ui.track), now = Date.now();
  document.body.classList.toggle('is-locked', locked);
  $('company').textContent = state.company;
  document.title = `${state.company} · Service Desk`;
  const unread = workerNotices(state, state.view.worker, now).length, a = v === 'agent' || v === 'manager' ? alerts(state, now) : [];
  const navBtn = (text, on, fn, count = 0) => { const b = el('button', { className: on ? 'is-on' : '' }, el('span', { textContent: text }), count ? el('span', { className: 'count', textContent: count }) : null); b.setAttribute('aria-pressed', on); b.addEventListener('click', fn); return b; };
  $('nav-wrap').hidden = v !== 'agent';
  $('nav').replaceChildren(...TABS.map(([k, t]) => navBtn(t, v === 'agent' && ui.tab === k, () => { ui.tab = k; render(); window.scrollTo(0, 0); }, k === 'inbox' ? state.jobs.filter(j => j.status === 'new').length : 0)));
  $('roles').replaceChildren(...ROLES.map(([k, t]) => navBtn(t, v === k, () => { state.view.role = k; if (k !== 'customer') state.view.job = ''; commit(); window.scrollTo(0, 0); }, k === 'worker' ? unread : 0)));
  const who = select(state.workers.map(x => [x.id, `${x.name} · ${x.skill}`]), state.view.worker, { ariaLabel: 'Service person' });
  who.addEventListener('change', () => { state.view.worker = who.value; state.view.job = ''; commit(); });
  $('whobox').replaceChildren(...(v === 'worker' && !locked ? [field('Whose phone (demo)', who)] : []));
  $('page-title').textContent = v === 'agent' ? TABS.find(t => t[0] === ui.tab)[1] : v === 'worker' ? (locked ? state.company : `${worker(state.view.worker).name}'s phone`) : v === 'customer' ? (locked ? state.company : 'Customer tracking page') : 'Manager overview';
  $('top-actions').replaceChildren(...[a.length ? Object.assign(el('button', { className: `bell ${a[0].tone === 'late' ? 'is-late' : ''}`, textContent: `${a.length} need${a.length === 1 ? 's' : ''} attention` }), { onclick() { openDialog('Needs attention', alertList(a)); } }) : null, v === 'customer' ? null : face(me())].filter(Boolean));
  $('app').className = `app app--${v}${v === 'agent' ? ` app--${ui.tab}` : ''}`;
  $('app').replaceChildren(...[v === 'worker' ? workerView() : v === 'customer' ? customerView() : v === 'manager' ? managerView() : agentView()].flat());
  requestAnimationFrame(() => document.querySelectorAll('.thread--mini').forEach(t => { t.scrollTop = t.scrollHeight; }));
}
$('btn-reset').addEventListener('click', e => { const b = e.currentTarget; if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Click again to reset'; setTimeout(() => { delete b.dataset.sure; b.textContent = 'Reset demo'; }, 4000); return; } state = reset(); ui.chat = ''; ui.tab = 'inbox'; delete b.dataset.sure; b.textContent = 'Reset demo'; commit(); toast('Demo data restored.'); });
// a customer's tracking link opens straight on their job
{ const m = /^#track=(J-\d+)$/.exec(location.hash); if (m && jobById(m[1])) { state.view.role = 'customer'; state.view.job = m[1]; ui.track = m[1]; } }
// a service person's own link opens their jobs and nothing else: no menu, no other people
{ const m = /^#me=(\w+)-(\w+)$/.exec(location.hash), w = m && state.workers.find(x => x.id === m[1] && x.key === m[2]); if (w) { state.view.role = 'worker'; state.view.worker = w.id; state.view.job = ''; ui.lock = w.id; } }
render();
