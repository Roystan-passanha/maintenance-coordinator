# Maintenance Co-ordinator

![tests](https://github.com/Roystan-passanha/maintenance-coordinator/actions/workflows/tests.yml/badge.svg)

Job coordination for a maintenance company. A customer's WhatsApp message becomes a numbered job, the agent quotes and assigns it, the service person updates it from their phone, and every step is kept on record.

**Try it:** https://roystan-passanha.github.io/maintenance-coordinator/

This is a working demo with a made-up company and customers. The WhatsApp chat is simulated: "New enquiry" and "Customer says" play the customer's side. Sign in with the demo PINs on the first page to see each person's screen.

## The four screens

| Role | What they do |
| --- | --- |
| Agent desk | Reads the chat, completes the customer's details, sends a quote, assigns a service person with a date and time, records payment and closes the job |
| Service person | Sees their jobs on a phone: address with a map link, "on my way", "arrived", "start", "done", "need more time", "extra work needed", "must come again", photos, parts and notes |
| Customer | A tracking page per job: progress, who is coming and when, accept the quote, approve or decline extra work, rate the job |
| Manager | Open and late jobs, time to finish, first-visit fix rate, call-backs, ratings, money billed and unpaid, and what needs attention |

## What the tool does on its own

- Gives each new phone number a customer ID and each request a job ID.
- Works out the likely service from the words in the message, and lists what is still missing before a quote can go out.
- Reads an address or a "yes" from the customer's reply.
- Warns when a service person is booked twice at the same time.
- Flags a call-back when the same customer had the same service finished in the last 30 days.
- Raises alerts: no quote after 30 minutes, confirmed but not assigned, not left for a job that is due, running past the slot, extra work waiting for approval, finished but unpaid.
- Keeps a timeline on every job: each message, status change, photo, part, price change and payment, with the time and the person.

## How it is built

Plain HTML, CSS and JavaScript, no build step.

- `js/logic.js`: stages, who may do what, quotes, clashes, alerts and the manager's numbers. Covered by `tests/logic.test.js`.
- `js/sample.js`: the made-up company and its jobs.
- `js/store.js`: saving. Today it uses the browser's storage. It is the only file that has to change to move to a shared database.
- `js/app.js`: the four screens.

## What a real rollout would add

- The WhatsApp Business Platform in place of the simulated chat. That needs a Meta business account, a dedicated number and a small server.
- A shared database and logins, so the agent, the service person and the customer see the same job from different devices.
- Online payment and a PDF invoice.

## Run it

```
python3 -m http.server 8000
npm test
```

MIT licence.

## What the service person sees

- A notification for each new job, change of time, message from the office, and answer on extra work. The office sees when the job is accepted, and is warned after 15 minutes if it is not.
- A tools checklist built from the service and the quoted items. The agent can add tools and send instructions. "Don't have" warns the office at once.
- No prices. The phone screen is built only from `forWorker()` in `js/logic.js`, which copies allowed fields one by one. A test fails if a price, quote, total, part cost or payment appears in it.
- Extra work is reported by description only. The agent prices it and the customer approves it.
- The customer chooses "pay online" (simulated, no card fields) or "pay cash". Only when cash is chosen does the phone show the amount to collect. Cash stays flagged at the office until it is handed in.

Limit of the demo: all roles share one browser, so hiding prices is a screen rule here. A live version must apply the same `forWorker()` rule on the server, so the price is never sent to the phone at all.

## Who can see and contact whom

- The agent is the only person who talks to both sides: WhatsApp with the customer, job messages with the service person.
- The service person gets the customer's name and address only. No phone number, no chat, no history. Anything else is asked of the agent who assigned the job.
- Each service person has their own link (Team page, "Copy phone link"). It opens their jobs only, with no menu and no other people. A customer's tracking link opens one job only.
- The link is a convenience in this demo. A live version needs a login per person and the same rules applied on the server.

The layout follows the pattern of work-management tools such as Asana: dark sidebar, list and board views of the same jobs, a team page.

## Signing in

- Office staff (agents and a manager) and service people sign in with a name and a 4-digit PIN. The demo PINs are listed on the sign-in page.
- An agent gets the desk. The manager also gets the overview and the sign-in log. A service person gets their own jobs and nothing else. Customers never sign in, they open a tracking link.
- Five wrong PINs pause sign-in for 30 seconds. Fifteen minutes without activity signs you out.
- Open two tabs, one as an agent and one as a service person. A change in one shows in the other, and neither overwrites the other's records.
- Also new: search across jobs and customers, "not available today" for service people, dark and light mode.

This login is a demonstration. PINs sit in the browser's storage where anyone with the page can read them. A live version must check the PIN on a server (for example Firebase or Supabase sign-in) and let the server decide what each account can read.

## Getting paid

There are two kinds of customer, and the desk treats them differently.

- One-off customer. The agent quotes and the customer pays per job. When the service person marks the work done, the customer gets a WhatsApp message with the total and a payment link. The Payments page lists every job still unpaid, how many days it has waited, what has been sent, and whether the customer opened the link. Reminders fall due 1, 3 and 7 days later and are sent with one click. Each message is written into the job record.
- Annual contract customer. The customer record holds a contract number and end date. The agent marks the visit as covered, the customer is not asked to pay, and the service person is told not to collect money. Finished visits are listed for the accounts department, sent across with one click, or downloaded as a CSV file. Extra work outside the contract is charged like a one-off job.

The payment link opens the customer's tracking page. Online payment is simulated in this demo and asks for no card details. A live version would open a hosted page from a payment provider there.

## Schedule

The Schedule page shows a day with one column per service person and every booked job as a block. Jobs waiting for a booking are listed beside it. Click one and the calendar marks every start time that person can take it, with 30 minutes kept free between jobs for travel. Click a free start to book. The desk also suggests the soonest bookings, with people of the right trade first. A booking that would overlap another job is refused, on the calendar and in the job panel, and the next free start is given.
