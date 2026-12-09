# Lease Takeover

**A browser-only app that turns a pile of rental-inquiry emails into a ranked, filterable applicant table, and books viewings on Google Calendar.**

I built it so my partner could find someone to take over her studio lease in Brooklyn. She had a hard deadline and a listing on [Listings Project](https://www.listingsproject.com). Inquiries were arriving in her Gmail faster than she could read, answer and schedule them.

- **Live app:** https://lease-takeover.netlify.app. Google sign-in is limited to approved test users, but **"Try with sample data"** works for anyone.
- **Built with:** plain HTML/CSS/JavaScript, Google Identity Services, the Gmail API, the Google Calendar API and Netlify. Developed with [Claude Code](https://claude.com/claude-code).

![Applicant table](docs/screenshots/1-applicant-table.png)

---

## The problem

A lease takeover only works if the new tenant clears several hard gates: the building's income requirements, a fixed start date and a single viewing day. Replies to the listing were free-form emails. Each one answered a different subset of those questions, so every applicant needed a back-and-forth before you could tell whether they were viable. Tracking that by hand across dozens of threads, and turning "Saturday at 10 works!" into calendar invites, was slow and easy to get wrong.

## What it does

| Feature | How it works |
| --- | --- |
| **Sign in with Google** | One button. Asks for read-only Gmail access and permission to manage calendar events. No passwords or servers are involved. |
| **Applicant table** | Finds the inquiry threads in Gmail and pulls out answers to 7 screening questions, plus role, age, income, pets and "why this place". Anything not mentioned is left blank, never guessed. |
| **Pivot-style controls** | Toggle columns on and off, sort by any header, filter each column (including "show blanks"), group by any column to see counts and average score, and export to CSV. |
| **Score and rubric** | A 0 to 100 score built from the screening questions, with every point explained (see [Scoring](#scoring)). |
| **Stays current** | Re-checks Gmail every 10 minutes and whenever the tab regains focus. Only changed threads are re-fetched. New replies fill in blanks, including numbered answers like "1. Yes 2. No" to the app's own follow-up. |
| **"Ask what's missing"** | Drafts a reply asking only the questions that applicant hasn't answered. The app never sends email itself: you copy the text or open it in Gmail. |
| **Viewing detection** | Spots times proposed and agreed in the thread ("Could you do 11:30?" then "11:30 works!"). A green bar offers **Add + invite**. |
| **Calendar booking** | Creates the event with the address and arrival instructions, invites the applicant, and adds a Google Meet link for video viewings. It warns about times outside viewing hours or double-bookings. Each applicant gets at most one event: a new time moves the event rather than duplicating it, on any device. |
| **CSV import** | Reads the Listings Project inquiry export and merges each person into their Gmail conversation by email address, without duplicates. Works without signing in. |
| **Red flags** | Flags common rental-scam patterns (wire transfers, "I'm overseas, mail me the keys") and people advertising their own room. |

| | |
| --- | --- |
| ![Grouping and column toggles](docs/screenshots/2-group-and-toggle.png) | ![Conversation view](docs/screenshots/3-conversation.png) |
| ![Follow-up draft](docs/screenshots/4-follow-up-draft.png) | ![Booking a viewing](docs/screenshots/5-book-viewing.png) |

## How it works

```
Browser (index.html + app.js)
 ├─ Google Identity Services ──► short-lived access token (about 1 hour)
 ├─ Gmail API (read-only) ──────► threads matching the listing's subject line
 │     └─ parse each message → strip quoted text → extract fields → score
 ├─ Google Calendar API ────────► create or move viewing events (tagged with the thread id)
 └─ localStorage ───────────────► cached table, shortlist/pass marks, column choices, CSV rows
```

- **No backend.** The page is three static files hosted free on Netlify. The OAuth token stays in the browser tab and is never stored on a server. This removed a whole category of security and hosting work, at the cost of only syncing while the page is open.
- **Rule-based extraction, no AI.** Each field is a set of regular expressions with "yes" and "no" patterns, for example `can't do Saturday` → No. It's predictable, free and easy to explain, and when it misses something it leaves a blank rather than a wrong answer.
- **Incremental sync.** Gmail's `historyId` shows which threads changed since the last check, so a refresh only re-downloads those.
- **No duplicate events.** Every event the app creates carries `extendedProperties.private.threadId`. On each sync the app reads those back, so bookings show up on any device and a changed time updates the existing event with `PATCH`.

## Scoring

Everyone starts at **35**. A clear yes adds the question's points, a clear no subtracts them, and **an unanswered question counts zero**, so silence is never punished. The score is capped between 0 and 100.

| Screening question | ± points | Why |
| --- | --- | --- |
| Meets building requirements (income, credit, guarantor) | 14 | Hard gate: without building approval nothing else matters. |
| Lease can start Jan 25 to Feb 1 (Feb 1 is firm) | 14 | Hard gate: a late start means double rent or a gap. |
| Free on the viewing day (Sat 10am to 2pm) | 12 | There's one viewing day, though a later viewing is possible. |
| Will apply to the building right away | 12 | Speed matters against a fixed deadline. |
| Wants to stay past the lease end date | 10 | Important for continuity, but not a blocker. |
| Wants to view the apartment | 8 | Almost everyone says yes, so it separates people less. |
| Would buy the existing furniture | 5 | Nice to have, and shouldn't decide who gets the place. |

| Adjustment | Points |
| --- | --- |
| Phone number given / message of 300+ characters | +2 / +3 |
| Message under 80 characters / generic "Is this still available?" | −10 / −5 |
| Looks like a listing, not an applicant | −30 |
| Scam patterns | −50 |

**Shown but deliberately not scored:** age, occupation, partners or children, income amount, pets and number of occupants. New York City's fair-housing law protects several of these characteristics, so the tool displays them for a human to read but never ranks on them. The income question is handled by the yes/no "meets building requirements" check instead of comparing salaries. The full rubric with worked examples is in [docs/scoring.md](docs/scoring.md).

## Setup

Full steps are in [docs/SETUP.md](docs/SETUP.md). In short:

1. In Google Cloud, create a project and enable the **Gmail API** and **Google Calendar API**.
2. Configure the OAuth consent screen with User type **External** and status **Testing**, and add test users.
3. Add these scopes: `https://www.googleapis.com/auth/gmail.readonly`, `https://www.googleapis.com/auth/calendar.events` and `https://www.googleapis.com/auth/userinfo.email`.
4. Create an OAuth client of type **Web application**, and add your site's URL under **Authorized JavaScript origins**.
5. Put the Client ID, Gmail search, address and dates in `config.js`. A Client ID isn't a secret. There's no client secret.
6. Deploy the folder to any static host. Netlify Drop is drag and drop.

## Decisions and trade-offs

- **Testing mode instead of Google verification.** `gmail.readonly` is a *restricted* scope, and verifying it requires a security assessment meant for public apps. For a private tool, Testing mode allows up to 100 test users, and they see a one-time "unverified app" warning.
- **One click before invites go out.** Viewing times come from reading free-form email, so the app proposes them and a person confirms before a calendar invite reaches a stranger. Fully automatic booking would be a one-line change.
- **Read-only email.** The app never requests permission to send email. Follow-ups are drafts the user sends themselves, which keeps the permission request small and the user in control.
- **Blanks over guesses.** Extraction is tuned to miss rather than misread: an unanswered question becomes "ask them", not a penalty.
- **Browser-only.** It's free to host and holds no data, but it only checks for new replies while the page is open. A small scheduled backend would remove that limit.

## What broke during setup, and the fixes

| Symptom | Cause | Fix |
| --- | --- | --- |
| Scopes rejected as "invalid" | Short names were entered, and the APIs weren't enabled yet | Enable both APIs first, then paste the full scope URLs under "Manually add scopes". |
| Test user shown as not approved | Consent screen user type wasn't External | Set User type to **External** (Internal only allows Google Workspace accounts in your organization). |
| No "Authorized JavaScript origins" field | The OAuth client was created as the wrong type | Create a new client of type **Web application**, since the type can't be changed. |
| `Error 400: origin_mismatch` | The site's URL wasn't registered on *that* client | Add the exact origin (`https://…netlify.app`, no trailing slash) to the client whose ID is in `config.js`, and wait a few minutes. The person signing in must also be on the test-user list. |
| Partner got a Netlify login page or "not found" | A Netlify dashboard link was shared, and the site had visitor access set to private | Share the public `*.netlify.app` URL and set the site's visitor access to public. Google sign-in still limits who can see any email. |

Testing against sample conversations and a real inquiry email (kept private) also surfaced parsing edge cases. "Maya" was being read as the month May, a time range ("10am to 2pm") was being treated as an agreed time, and "our own furniture" needed to count as a no.

## Results

_To fill in after the viewing day: inquiries processed, time saved, viewings booked, and whether the lease takeover was signed._

## Project structure

```
index.html        page layout and styles
app.js            sign-in, Gmail sync, extraction, scoring, table, calendar, CSV import
config.js         per-deployment settings (Client ID, Gmail query, address, dates)
docs/SETUP.md     step-by-step Google Cloud and Netlify setup
docs/scoring.md   full scoring rubric with worked examples
docs/screenshots/ images used in this README
```

All screenshots use made-up sample applicants.
