# 📅 Booking To Calendar

Automatically parses IRCTC train and KSRTC bus booking confirmation emails from Gmail using regex expressions and creates Google Calendar events with smart reminders — no third-party tools, no API keys, runs free forever on Google's servers.

---

## 💡 What It Does

- Detects booking confirmation emails from **IRCTC** and **KSRTC** in your Gmail inbox
- Supports emails arriving **forwarded from another Gmail account**
- Parses journey details: train/bus number, route, PNR, coach, seat, departure & arrival times
- Creates a **Google Calendar event** on the exact journey date with full details
- Adds a **direct link** in the event description that opens the original confirmation email
- Sets **4 automatic reminders**: 5 days, 3 days, 1 day, and 1 hour before departure
- Runs automatically every 15 minutes via a time-based trigger — zero manual effort after setup

---

## 🗂️ Repo Structure

```
booking-to-calendar/
│
├── Code.gs <- Main Apps Script
├── README.md
├── .gitignore
├── test/
│   └── parse.test.js
└── fixtures/                 (local, Git-ignored)
    ├── forwarded_01.txt
    ├── forwarded_02.txt
    ├── ...
    └── expected.json
```

---

## Evaluation

I tested the email parsers on real booking emails and recorded how long the scheduled script takes to run. The parsing code was not modified for these tests. I only added a temporary helper function in the Apps Script editor to export the emails.

### 1. Parser accuracy

**Result: 12 of 15 emails parsed fully correctly (80%), with 0 processing errors.**

| Field                     | Correct | Accuracy |
| ------------------------- | ------- | -------- |
| PNR                       | 13/15   | 86.67%   |
| From                      | 15/15   | 100%     |
| To                        | 15/15   | 100%     |
| Train number (IRCTC only) | 9/9     | 100%     |
| Coach (IRCTC only)        | 9/9     | 100%     |
| Seat                      | 15/15   | 100%     |
| Date / time               | 12/15   | 80%      |

An email counts as correct only if **every** field matches.

**How I measured it**

1. Exported the raw text of 16 Gmail-forwarded booking emails with a short Apps Script helper.
2. Removed personal details (names, email addresses, phone numbers) from the saved copies.
3. For each saved email, I found the original in Gmail and copied the PNR, route, train number, coach, seat and departure time into `expected.json` by hand. The answers come from the original emails, not from the parser.
4. `test/parse.test.js` loads `Code.gs` unchanged, runs the real parsers on every email, and compares each field with the expected value.

**Scope and limits**

- 15 emails evaluated: 9 IRCTC and 6 KSRTC, all forwarded through Gmail. One cancellation email was excluded because it is not a booking.
- Direct emails are **not yet tested**. Cloudflare Email Routing is expected to behave like direct email (the original sender is preserved), but that has not been verified either.
- 15 emails is a small sample, and the expected values were prepared by me.
- The email files are not published, because they come from real bookings. See `test/expected.example.json` for the format if you want to run the tests on your own emails.

**Known failures**

| Case                                       | What went wrong                                                                                                     |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| 2 KSRTC emails written entirely in Kannada | The correct result is "nothing found", but the parser returned a false PNR (the word `Tickets`) and invented a date |
| 1 IRCTC email with no departure time       | The parser assumed a default time of 22:40 instead of leaving it unknown                                            |

All three are silent fallbacks: the script would create a calendar event with wrong details instead of skipping the email. These are the first things to fix.

### 2. Runtime

Durations come from the Apps Script **Executions** page for the 15-minute time-driven trigger. They cover the whole `parseBookingEmails()` run, including Gmail and Calendar calls, not parsing alone.

| Metric                  | Result              |
| ----------------------- | ------------------- |
| Completed runs measured | 21 (all successful) |
| Median                  | 3.89 s              |
| Average                 | 5.19 s              |
| Fastest / slowest       | 3.19 s / 18.42 s    |

### Run the tests

```bash
TZ=Asia/Kolkata node test/parse.test.js
```

This needs a `fixtures/` folder with your own email text files and an `expected.json` in the format shown in `test/expected.example.json`. `TZ` is needed because the parser builds dates in local time.

## ⚙️ Setup Steps

### Step 1 — Create Gmail Labels

Go to **Gmail → Settings → Labels → Create new label** and create these 4 labels:

| Label               | Purpose                                                       |
| ------------------- | ------------------------------------------------------------- |
| `irctc-booking`     | Direct IRCTC confirmation emails                              |
| `ksrtc-booking`     | Direct KSRTC confirmation emails                              |
| `forwarded-mail`    | Emails forwarded from another account containing booking info |
| `added-to-calendar` | Auto-applied by script to prevent duplicate events            |

---

### Step 2 — Create Gmail Filters

Go to **Gmail → Settings → Filters and Blocked Addresses → Create a new filter**

**Filter 1 — IRCTC direct:**

- From: `ticketadmin@irctc.co.in`
- Action: Apply label → `irctc-booking`
- Also apply to matching conversations ✅

**Filter 2 — KSRTC direct:**

- From: `donotreply@ksrtc.org`
- Action: Apply label → `ksrtc-booking`
- Also apply to matching conversations ✅

**Filter 3 — Forwarded bookings (from another Gmail/person):**

- From: `your-other-email@gmail.com` _(the account that forwards to you)_
- Has the words: `"From: <ticketadmin@irctc.co.in>" OR "From: Karnataka State Road Transport Corporation - KSRTC <donotreply@ksrtc.org>"`
- Action: Apply label → `forwarded-mail`
- Also apply to matching conversations ✅

> **Note on Cloudflare:** If your custom domain email (e.g. you@yourdomain.com) is set up with Cloudflare Email Routing to forward to Gmail, those emails arrive with the original sender intact (e.g. `ticketadmin@irctc.co.in`) so Filters 1 and 2 above catch them automatically — no extra filter needed.

---

### Step 3 — Set Up Google Apps Script

1. Go to [script.google.com](https://script.google.com)
2. Click **New Project**
3. Rename the project to `booking-to-calendar`
4. Delete all default code
5. Paste the entire contents of `Code.gs` from this repo
6. Click **Save** (Ctrl+S)
7. Click **Run ▶** on the `parseBookingEmails` function
8. Click **Review Permissions → Advanced → Go to booking-to-calendar (unsafe) → Allow**

---

### Step 4 — Set Automatic Trigger

1. In Apps Script, click the **clock icon** (Triggers) on the left sidebar
2. Click **+ Add Trigger** (bottom right)
3. Configure:
   - Function: `parseBookingEmails`
   - Deployment: `Head`
   - Event source: `Time-driven`
   - Type: `Minutes timer`
   - Interval: `Every 15 minutes`
4. Click **Save**

---

## 🔔 Reminder Schedule

Every calendar event created gets these automatic reminders:

| When          | Type          |
| ------------- | ------------- |
| 5 days before | Email + Popup |
| 3 days before | Email + Popup |
| 1 day before  | Email + Popup |
| 1 hour before | Popup         |

---

## 📅 Calendar Event Format

**IRCTC Train:**

```
🚂 Train 12658 | SBC → MAS | THIRD AC

PNR: 4855721109
Train: 12658
From: SBC → To: MAS
Coach: B3 | Seat: 15
Class: THIRD AC

🔗 Open Confirmation Email:
https://mail.google.com/mail/u/0/#all/...
```

**KSRTC Bus:**

```
🚌 KSRTC Bus | BENGALURU → CHENNAI

PNR: KS17910829
From: BENGALURU → To: CHENNAI
Departure: 22:52 hrs
Seat: 24
Class: AIRAVAT CLUB CLASS 2.0

🔗 Open Confirmation Email:
https://mail.google.com/mail/u/0/#all/...
```

---

## 📧 Supported Email Sources

| Source                       | How it's handled                                                               |
| ---------------------------- | ------------------------------------------------------------------------------ |
| Direct IRCTC email to Gmail  | `irctc-booking` label → `processIRCTC()`                                       |
| Direct KSRTC email to Gmail  | `ksrtc-booking` label → `processKSRTC()`                                       |
| Forwarded from another Gmail | `forwarded-mail` label → `processForwarded()` detects IRCTC or KSRTC from body |

---

## 🔧 How It Works Internally

```
Email arrives in Gmail
        ↓
Gmail filter applies label automatically
        ↓
Apps Script wakes up every 15 mins
        ↓
Reads emails with booking labels
        ↓
Parses: PNR, train/bus no, route, seat, departure time
        ↓
Creates Google Calendar event with reminders + Gmail link
        ↓
Labels email "added-to-calendar" → never duplicated
```

---

## 📋 Resource Usage

Google Apps Script free tier limits vs actual usage:

| Resource      | Free Limit | This Script        |
| ------------- | ---------- | ------------------ |
| Daily runtime | 6 hours    | ~5 mins/day        |
| Triggers      | 20         | 1                  |
| Runs per day  | Unlimited  | 96 (every 15 mins) |

Well within free limits — this runs comfortably forever at no cost.

---

## 🛠️ Troubleshooting

**Event created with wrong date:**
Check the execution log in Apps Script (View → Logs) — the `IRCTC parse →` line shows exactly what was parsed.

**Event not created at all:**

- Check that the Gmail label was applied correctly
- Make sure `added-to-calendar` label doesn't already exist on that thread
- Check logs for `⚠️` warning messages

**Forwarded IRCTC email not detected:**
Make sure the forwarded email body contains either `ticketadmin@irctc.co.in` or `Booking Confirmation on IRCTC` or `Scheduled Departure` — these are the detection keywords.

**Gmail link not opening the right email:**
The link uses `#all/threadId` which searches all mail — it works even if the email is archived or labelled.

---

## 📌 Notes

- The script only processes emails **not yet labelled** `added-to-calendar` — so it never creates duplicate events
- Apps Script runs on Google's servers — your PC does not need to be on
- Google may ask you to re-authorize permissions after ~6 months — just click Allow again
- To test without a real booking: send yourself a fake email with IRCTC/KSRTC format, manually apply the label, and run the script manually
