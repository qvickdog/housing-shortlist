# Lease Takeover: one-time setup (about 20 minutes)

The app is three files (`index.html`, `app.js`, `config.js`). It runs entirely in the browser: there is no server, no database, and no password ever passes through it. Google handles sign-in.

## 1. Create the Google Cloud project (you do this once)
1. Go to https://console.cloud.google.com/ and sign in with **your** Google account. Create a project, e.g. "Lease Takeover".
2. **APIs & Services → Library**: enable **Gmail API** and **Google Calendar API**.
3. **Google Auth Platform → Branding** (older consoles call it "OAuth consent screen"): app name "Lease Takeover", your email as support and developer contact. User type: **External**.
4. **Audience**: make sure **User type** is **External** (Internal only works for Google Workspace organizations and blocks outside Gmail accounts). Leave publishing status as **Testing**. Under **Test users** click **Add users** and enter your partner's full Gmail address (and yours, if the replies land in your inbox). The address must be a Google account. Save, then reload the page to check it's listed. If it shows as not allowed, re-check User type is External.
5. **Data access → Add or remove scopes**: do this only after step 2 has enabled both APIs, otherwise the scopes show as invalid. Scroll to **Manually add scopes** and paste these three full addresses (one per line), then click **Add to table** and **Update**, then **Save**:
   - `https://www.googleapis.com/auth/gmail.readonly`
   - `https://www.googleapis.com/auth/calendar.events`
   - `https://www.googleapis.com/auth/userinfo.email`
6. **Clients → Create client → Web application**. It must be "Web application", because other types have no JavaScript origins field and the type can't be changed later. Under **Authorized JavaScript origins** add the address where the app will live (step 2), e.g. `https://your-site.netlify.app`. For testing on your own computer, also add `http://localhost:8000`. No redirect URI is needed.
7. Copy the **Client ID** (ends in `.apps.googleusercontent.com`) into `config.js`. A Client ID is not a secret; it is fine in the file. Do **not** create or paste a client secret.

### What "Testing" mode means
- Gmail read access is a Google "restricted" scope. Getting the app formally verified is a long process meant for public apps, so we stay in Testing. That is fine for a private tool.
- Only the test users you list (up to 100) can sign in.
- Whoever signs in must be on the test-user list, including you if you test it yourself.
- On sign-in, Google shows **"Google hasn't verified this app"**. Click **Advanced → Go to Lease Takeover (unsafe)**. That warning is expected because you are the developer.
- Google sign-ins in Testing mode expire after 7 days, and in this app a sign-in lasts about an hour anyway. The partner just clicks "Sign in with Google" again when asked.

## 2. Put it online (pick one)
- **Netlify Drop (easiest):** make a free Netlify account, go to https://app.netlify.com/drop, and drag the app folder onto the page. `index.html` must be directly inside the folder you drag, not in a sub-folder. You get an `https://….netlify.app` address. Add it to Authorized JavaScript origins (step 1.6). Check that the site's visitor access is public, and share the `*.netlify.app` address, not a dashboard link. To update the site later, drag the folder onto the site's **Deploys** page.
- **On your own computer only:** in the folder, run `python3 -m http.server 8000` and open http://localhost:8000.

## 3. Fill in `config.js`
- `GOOGLE_CLIENT_ID`: from step 1.7.
- `GMAIL_QUERY`: which emails count as replies. The default is a guess; once we see one real reply we can make it exact (e.g. `from:listingsproject.com`).
- `LEASE_START_EARLIEST` / `LEASE_START_LATEST` (set to Jan 25 to Feb 1, 2027), `VIEWING_DAY` (Dec 12, 2026, used when an email gives a time but no date) and `VIEWING_LOCATION`.

## How your partner uses it
1. Open the link, click **Sign in with Google**, tick both boxes.
2. The table lists every reply. The main columns are the 7 screening questions (wants a viewing, free Sat 12/12, virtual or in person, will apply ASAP, meets building requirements, lease start Jan 25 to Feb 1, staying past Aug 1 2027, buying the shelving), then who they are (role, age, income, pets, why this place). Green is yes, red is no, a dash means they didn't say. The score is mostly the 7 questions.
   - ✉️ drafts a reply asking only the questions that person hasn't answered. The app never sends anything; she copies it or opens it in Gmail to send.
3. Tick columns on/off, click headers to sort, filter by typing, or group (e.g. by Pets) to see counts.
4. **Staying up to date:** while the page is open it re-checks Gmail every 10 minutes and whenever she switches back to the tab. New replies and updated conversations get a 🆕 marker. Later emails fill in blanks, including numbered answers ("1. Yes 2. No") to the ✉️ follow-up questions. A sign-in lasts about an hour; after that the button changes to "Reconnect" and one click resumes.
5. **Viewings:** when a time is agreed in an email thread (one side proposes it, the other says it works), a green bar at the top lists it with **Add + invite**. That puts it on her Google Calendar and emails the applicant a calendar invite. A video viewing gets a Google Meet link. 📅 on any row books or moves a viewing by hand, prefilled with the time from the emails. Each applicant has at most one viewing event, so changing the time moves it rather than duplicating it, and bookings show up on any computer she signs in from.
6. **Importing from Listings Project:** export the inquiries as CSV from the listing, then click **⬆ Import CSV**. Each inquiry joins that person's Gmail conversation if one exists (matched by email address), otherwise it gets its own row. Importing the same file twice adds nothing new. This also works without signing in to Google, via "Import a Listings Project CSV" on the first screen.
7. "Download as spreadsheet" exports everything to CSV for Google Sheets/Excel.

Shortlist/pass marks are saved in that browser only; viewings live on her Google Calendar.

## Troubleshooting
- **`Error 400: origin_mismatch`**: the page's exact address isn't listed on the client whose ID is in `config.js`. Add it with no trailing slash, save, and wait a few minutes.
- **"Access blocked" / not a test user**: add that Google account under Audience → Test users.
- **Scopes "invalid"**: enable the Gmail and Calendar APIs first, and use the full scope URLs.
