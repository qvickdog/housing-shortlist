// Fill these in once. No passwords or secrets go here: a Client ID is public by design.
window.APP_CONFIG = {
  // From Google Cloud Console > APIs & Services > Credentials > OAuth client ID (type: Web application)
  GOOGLE_CLIENT_ID: "PASTE-YOUR-CLIENT-ID.apps.googleusercontent.com",

  // Gmail search used to find replies. Listings Project inquiries arrive with the subject
  // "Interested!! Sun-drenched studio in Crown Heights — from <Name>", and replies keep it ("Re: ...").
  GMAIL_QUERY: 'subject:"Sun-drenched studio in Crown Heights" -subject:fwd newer_than:90d',

  // Where viewings happen (shown on the calendar event).
  VIEWING_LOCATION: "123 Example St, Apt 1A, Brooklyn, NY 11216",

  // Added to in-person viewing invites so the applicant knows how to get in.
  VIEWING_ARRIVAL: "Buzz 1A when you arrive, or text the host at (555) 555-0100.",

  // Lease must start in this window (YYYY-MM-DD). Used for the "Start Jan 25–Feb 1" column.
  LEASE_START_EARLIEST: "2027-01-25",
  LEASE_START_LATEST: "2027-02-01",

  // Day viewings happen, used when an email says a time ("2pm works") but no date.
  VIEWING_DAY: "2026-12-12",
  // Viewing hours that day (24h clock). Times outside this window get a warning instead of an "Add + invite" button.
  VIEWING_START: "10:00",
  VIEWING_END: "14:00",
  VIEWING_LENGTH_MIN: 20,

  CALENDAR_ID: "primary",
  MAX_THREADS: 75,
};
