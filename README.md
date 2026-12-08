# Service Desk

![tests](https://github.com/Roystan-passanha/service-desk/actions/workflows/tests.yml/badge.svg)

Job coordination for a maintenance company. A customer's WhatsApp message becomes a numbered job, the agent quotes and assigns it, the service person updates it from their phone, and every step is kept on record.

**Try it:** https://roystan-passanha.github.io/service-desk/

This is a working demo with made-up customers. The WhatsApp chat is simulated: "New enquiry" and "Customer says" play the customer's side. Switch roles at the top to see each person's screen.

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
