/* Lease Takeover: browser-only app. Uses Google Identity Services for sign-in
   and calls the Gmail (read-only) and Google Calendar (events) APIs directly. */
(() => {
  const CFG = window.APP_CONFIG || {};
  const SCOPES = [
    "https://www.googleapis.com/auth/gmail.readonly",
    "https://www.googleapis.com/auth/calendar.events",
    "https://www.googleapis.com/auth/userinfo.email",
  ].join(" ");
  const LS = { status: "tf_status", cache: "tf_cache" };
  const $ = (id) => document.getElementById(id);

  let token = null, tokenClient = null, demo = false, myEmail = "";
  let applicants = [];
  let statuses = JSON.parse(localStorage.getItem(LS.status) || "{}");
  let bookingFor = null;

  const configured = CFG.GOOGLE_CLIENT_ID && !CFG.GOOGLE_CLIENT_ID.startsWith("PASTE");
  if (!configured) { $("configWarn").classList.remove("hidden"); $("signInBtn").disabled = true; }

  // ---------- UI helpers ----------
  function toast(msg, ms = 3500) {
    const t = $("toast"); t.textContent = msg; t.classList.remove("hidden");
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.add("hidden"), ms);
  }
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function showApp() {
    $("welcome").classList.add("hidden"); $("app").classList.remove("hidden");
    $("signOutBtn").classList.remove("hidden");
    $("who").textContent = demo ? "Sample data (nothing is real)" : myEmail;
  }

  // ---------- Google sign-in ----------
  function initTokenClient() {
    if (!configured || !window.google?.accounts?.oauth2) return false;
    tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: CFG.GOOGLE_CLIENT_ID,
      scope: SCOPES,
      callback: async (resp) => {
        if (resp.error) { toast("Sign-in was cancelled or failed."); return; }
        const granted = google.accounts.oauth2.hasGrantedAllScopes(resp,
          "https://www.googleapis.com/auth/gmail.readonly", "https://www.googleapis.com/auth/calendar.events");
        if (!granted) { toast("Please tick both boxes (email and calendar) so the app can work."); return; }
        token = resp.access_token; tokenAt = Date.now();
        try { myEmail = (await api("https://gmail.googleapis.com/gmail/v1/users/me/profile")).emailAddress; } catch {}
        showApp();
        if (pendingAction) { const a = pendingAction; pendingAction = null; a(); }
        else { loadCache(); render(); scan(); }
      },
    });
    return true;
  }
  let pendingAction = null;
  function signIn(prompt = "") {
    if (!tokenClient && !initTokenClient()) { toast("Google sign-in is still loading. Try again in a second."); return; }
    tokenClient.requestAccessToken({ prompt });
  }

  async function api(url, opts = {}) {
    const res = await fetch(url, { ...opts, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(opts.headers || {}) } });
    if (res.status === 401) { token = null; throw new Error("expired"); }
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    return res.json();
  }
  // Access tokens last about an hour. If one expires, quietly ask Google for a new one and retry.
  async function withAuth(fn) {
    try { return await fn(); }
    catch (e) {
      if (e.message === "expired") { pendingAction = fn; toast("Your session timed out. Reconnecting…"); signIn(""); return; }
      throw e;
    }
  }

  // ---------- Gmail parsing ----------
  function b64(data) {
    const bin = atob(data.replace(/-/g, "+").replace(/_/g, "/"));
    return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
  }
  function bodyText(payload) {
    let plain = "", html = "";
    (function walk(p) {
      if (!p) return;
      if (p.mimeType === "text/plain" && p.body?.data && !plain) plain = b64(p.body.data);
      else if (p.mimeType === "text/html" && p.body?.data && !html) html = b64(p.body.data);
      (p.parts || []).forEach(walk);
    })(payload);
    if (!plain && html) plain = new DOMParser().parseFromString(html, "text/html").body.innerText;
    return stripQuoted(plain);
  }
  function stripQuoted(t) {
    const out = [];
    for (const line of t.split(/\r?\n/)) {
      if (/^On .+wrote:\s*$/.test(line) || /^-{2,}\s*Original Message/i.test(line) || /^From: /.test(line)) break;
      if (!line.startsWith(">")) out.push(line);
    }
    return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  }
  const header = (m, name) => (m.payload.headers.find((h) => h.name.toLowerCase() === name.toLowerCase()) || {}).value || "";
  function parseAddr(v) {
    const m = v.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>/);
    return m ? { name: m[1].trim(), email: m[2].trim() } : { name: "", email: v.trim() };
  }

  let lastScan = 0, tokenAt = 0;
  async function scan(auto = false) {
    if (demo) { applicants = mergeCsv(DEMO.map(score)); render(); if (!auto) toast("Sample data loaded."); return; }
    if (!token) { if (!auto) signIn(""); return; }
    $("scanBtn").disabled = true; $("scanBtn").textContent = "Checking…";
    try {
      await withAuth(async () => {
        const q = encodeURIComponent(CFG.GMAIL_QUERY);
        const list = await api(`https://gmail.googleapis.com/gmail/v1/users/me/threads?q=${q}&maxResults=${CFG.MAX_THREADS || 75}`);
        const prev = Object.fromEntries(applicants.map((a) => [a.id, a]));
        const out = []; let fresh = 0, updated = 0;
        for (const t of list.threads || []) {
          if (prev[t.id] && prev[t.id].historyId === t.historyId) { out.push(prev[t.id]); continue; }   // unchanged thread: reuse
          const th = await api(`https://gmail.googleapis.com/gmail/v1/users/me/threads/${t.id}?format=full`);
          const me = (myEmail || "@@").toLowerCase();
          const convo = th.messages.map((m) => ({
            me: parseAddr(header(m, "From")).email.toLowerCase() === me,
            date: new Date(Number(m.internalDate)).toISOString(),
            text: bodyText(m.payload),
          }));
          const theirs = th.messages.filter((m) => parseAddr(header(m, "From")).email.toLowerCase() !== me);
          if (!theirs.length) continue;
          const firstMsg = theirs[0];
          const from = parseAddr(header(firstMsg, "Reply-To") || header(firstMsg, "From"));
          const subjName = (header(firstMsg, "Subject").match(/[—–-]\s*from\s+(.+?)\s*$/i) || [])[1];
          if (subjName && (!from.name || /listings ?project/i.test(from.name))) from.name = subjName;
          const lastTheirs = convo.filter((m) => !m.me).pop();
          out.push(score({
            id: th.id, historyId: t.historyId, name: from.name || from.email, email: from.email,
            subject: header(firstMsg, "Subject"), date: new Date(Number(firstMsg.internalDate)).toISOString(),
            lastReply: lastTheirs?.date || "",
            text: convo.filter((m) => !m.me).map((m) => m.text).join("\n\n— later message —\n\n"),
            convo, messages: th.messages.length,
            link: `https://mail.google.com/mail/u/0/#all/${th.id}`,
          }));
          prev[t.id] ? updated++ : fresh++;
          if (Object.keys(prev).length) statuses[t.id] = { ...(statuses[t.id] || {}), unseen: true };  // mark changes after the first scan
        }
        applicants = mergeCsv(out);
        await syncCalendar();
        localStorage.setItem(LS.cache, JSON.stringify(applicants));
        localStorage.setItem(LS.status, JSON.stringify(statuses));
        lastScan = Date.now();
        render();
        if (!auto || fresh || updated) toast(fresh || updated ? `${fresh} new repl${fresh === 1 ? "y" : "ies"}, ${updated} conversation${updated === 1 ? "" : "s"} updated.` : "No new replies.");
      });
    } catch (e) { console.error(e); toast("Couldn't read email: " + e.message.slice(0, 120), 6000); }
    finally { $("scanBtn").disabled = false; $("scanBtn").textContent = "🔄 Check for new replies"; }
  }

  // Viewings this app created carry the thread id, so bookings show up on any computer and are never duplicated.
  async function syncCalendar() {
    const cal = encodeURIComponent(CFG.CALENDAR_ID || "primary");
    const min = new Date(Date.now() - 30 * 864e5).toISOString();
    const res = await api(`https://www.googleapis.com/calendar/v3/calendars/${cal}/events?privateExtendedProperty=tenantFinder%3D1&timeMin=${min}&singleEvents=true&maxResults=250`);
    for (const ev of res.items || []) {
      const id = ev.extendedProperties?.private?.threadId; if (!id || ev.status === "cancelled") continue;
      statuses[id] = { ...(statuses[id] || {}), status: statuses[id]?.status === "pass" ? "pass" : "viewing",
        viewing: { start: ev.start.dateTime || ev.start.date, link: ev.htmlLink, eventId: ev.id, invited: !!ev.attendees?.length } };
    }
  }

  // Check again every 10 minutes while the page is open, and whenever she comes back to the tab.
  setInterval(() => { if ((token || demo) && Date.now() - tokenAt < 55 * 60000) scan(true); else if (token) showReconnect(); }, 10 * 60000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || demo || !token) return;
    if (Date.now() - tokenAt > 55 * 60000) showReconnect(); else if (Date.now() - lastScan > 2 * 60000) scan(true);
  });
  function showReconnect() { $("scanBtn").textContent = "🔄 Reconnect & check for new replies"; }

  function loadCache() { try { applicants = JSON.parse(localStorage.getItem(LS.cache) || "[]"); } catch { applicants = []; } applicants = mergeCsv(applicants); }

  // ---------- Ranking ----------
  // The 7 screening questions drive the score: each "Yes" adds points, each "No" subtracts, blanks are neutral.
  const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const CORE = [
    { key: "wantsViewing", label: "Wants to view", w: 8 },
    { key: "sat1212", label: "Free Sat 12/12", w: 12 },
    { key: "applyAsap", label: "Will apply ASAP", w: 12 },
    { key: "meetsReqs", label: "Meets building reqs", w: 14 },
    { key: "timelineFit", label: "Lease start fits", w: 14 },
    { key: "beyondAug", label: "Stays past Aug 1", w: 10 },
    { key: "furniture", label: "Wants shelving", w: 5 },
  ];
  function score(a) {
    const t = a.text.toLowerCase(); let s = 35; const good = [], flags = [];
    const add = (pts, label, isFlag) => { s += pts; (isFlag ? flags : good).push(label); };
    const f = applyAnswers(extract(a), a);
    for (const c of CORE) {
      if (f[c.key].startsWith("Yes")) add(c.w, c.label);
      else if (f[c.key].startsWith("No")) add(-c.w, "No: " + c.label, true);
    }
    if (f.phone) add(2, "Left a phone number");
    if (a.text.length >= 300) add(3, "Thoughtful message");
    if (a.text.length < 80) add(-10, "Very short message", true);
    if (/^\s*(hi|hello|hey)?[,!.\s]*is (this|it) (still )?available\??\s*$/i.test(a.text.trim())) add(-5, "Generic copy-paste", true);
    if (f.pets === "Yes") flags.push("Has a pet");
    if (/\b(i have a (?:small |large |)(?:room|studio|apartment|place) (?:available|for rent)|room available in my|my apartment is available)\b/.test(t)) add(-30, "Looks like a listing, not an applicant", true);
    if (f.occupants === "2+") flags.push("More than one person");
    if (/\b(western union|wire transfer|money ?gram|zelle .*before|out of the country|overseas|abroad|shipping (my|the) keys|send (the )?keys|cashier'?s check|gift card|deposit before (seeing|viewing))\b/.test(t)) add(-50, "Possible scam", true);
    return { ...a, score: Math.max(0, Math.min(100, s)), good, flags, summary: summarize(a.text), fields: f, slot: detectSlot(a) };
  }

  // ---------- Field extraction: each field is blank ("") when the reply doesn't say ----------
  const first = (text, res) => { for (const re of res) { const m = text.match(re); if (m) return (m[1] || m[0]).trim(); } return ""; };
  const has = (t, re) => re.test(t);

  // Is a "Month day" phrase inside the lease-start window? Returns "Yes (Jan 28)", "No (March)", or "".
  function judgeStart(phrase, t) {
    const [lo, hi] = [new Date(CFG.LEASE_START_EARLIEST), new Date(CFG.LEASE_START_LATEST)];
    if (has(t, /\b(flexible|any ?time|whenever works|open on timing)\b/)) return "Yes (flexible)";
    if (has(t, /\bend of (jan|january)\b|\blate jan(uary)?\b|\bbeginning of feb(ruary)?\b|\bearly feb(ruary)?\b/)) return "Yes";
    const m = phrase.toLowerCase().match(/^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s?(\d{1,2})?/);
    if (!m) return /asap|immediately|right away/.test(phrase.toLowerCase()) ? "No (wants ASAP)" : "";
    const mon = MONTHS.indexOf(m[1]);
    const year = mon >= lo.getUTCMonth() - 1 ? lo.getUTCFullYear() : lo.getUTCFullYear() + 1;
    const day = m[2] ? Number(m[2]) : (mon === lo.getUTCMonth() ? 31 : 1);   // "January" ≈ late Jan, "February" ≈ Feb 1
    const d = new Date(Date.UTC(year, mon, day));
    const slack = 3 * 864e5; // a few days early still counts; Feb 1 is a firm latest start
    return d >= lo - slack && d <= hi ? `Yes (${phrase})` : `No (${phrase})`;
  }

  function extract(a) {
    const raw = a.text, t = raw.toLowerCase();
    const yesNo = (yes, no) => (no && no.test(t) ? "No" : yes.test(t) ? "Yes" : "");
    const money = [...raw.matchAll(/\$\s?(\d[\d,]{2,})/g)].map((m) => Number(m[1].replace(/,/g, ""))).filter((n) => n >= 500 && n < 20000);
    const moveIn = first(raw, [
      /\b((?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|may)\.? \d{1,2})(?:st|nd|rd|th)?\b/i,
      /\b((?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?))\b/i,
      /\b(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)\b/,
      /\b(asap|immediately|right away|next month|end of the month)\b/i,
    ]);
    const income = yesNo(/\b(income|salary|pay ?stubs?|guarantor|credit score|employment letter|w-?2|tax return|40 ?x|make \$?\d)/);
    const satNo = /\b(can'?t|cannot|not available|unavailable|won'?t be (?:around|in town)|busy|away) (?:do |make )?(?:on |this )?(saturday|sat\b|12\/12|the 12th|this weekend)/;
    const virtual = has(t, /\b(virtual|video|facetime|zoom|google meet|video call)\b/), inPerson = has(t, /\b(in person|in-person|come by|stop by|visit)\b/);
    return {
      wantsViewing: yesNo(/\b(viewing|view it|see|seeing) (?:the )?(?:place|apartment|studio|unit|space)\b|\b(viewing|visit|tour|come by|stop by|available to see|see it)\b/),
      sat1212: has(t, satNo) ? "No" : has(t, /\b(saturday|sat\b|12\/12|dec(?:ember)? 12|the 12th|this weekend)\b/) ? "Yes" : "",
      viewingMode: virtual && inPerson ? "Either" : virtual ? "Virtual" : inPerson ? "In person" : "",
      applyAsap: has(t, /\b(not ready to apply|can'?t apply (?:yet|until))\b/) ? "No" :
                 has(t, /\b(apply|application|applying|submit (?:my|our) (?:docs|documents|paperwork)|paperwork ready|documents ready)\b/) ? "Yes" : "",
      meetsReqs: has(t, /\b(don'?t (?:meet|make)|below (?:the )?(?:income|requirement)|no guarantor)\b/) ? "No" :
                 has(t, /\b(meet (?:the |all )?(?:building |income )?requirements|qualify|40 ?x|guarantor|good credit|credit score)\b/) ? "Yes" : income ? "Likely (mentions income)" : "",
      timelineFit: judgeStart(moveIn, t),
      beyondAug: has(t, /\b(only (?:until|through|till) aug(?:ust)?|short[- ]term|just (?:a few|six|6) months|leaving (?:in|by) (?:the )?summer)\b/) ? "No" :
                 has(t, /\b(beyond aug(?:ust)?|past aug(?:ust)?|after aug(?:ust)?|renew|extend|long[- ]term|longer term|stay (?:longer|on)|multiple years|a year or more|more than a year|several years)\b/) ? "Yes" : "",
      furniture: has(t, /\b(don'?t (?:need|want) (?:the )?(?:furniture|shelv\w+)|(?:my|our) own furniture|no thanks? (?:on|to) the (?:furniture|shelv\w+))\b/) ? "No" :
                 has(t, /\b(shelv\w+|bookcase|furniture)\b/) && has(t, /\b(buy|purchase|interested|take|keep|happy to)\b/) ? "Yes" : "",
      occupation: first(raw, [
        /\b(?:i'?m|i am) an? ((?:[a-z-]+ ){0,2}(?:designer|artist|nurse|teacher|engineer|student|developer|writer|editor|chef|doctor|lawyer|musician|photographer|producer|researcher|consultant|manager|architect|therapist|analyst))\b/i,
        /\bwork(?:ing)? as an? ([a-z -]{3,30}?)(?:[.,;]| at | in |$)/i,
        /\b((?:phd|grad|graduate|law|medical|master'?s) students?)\b/i,
        /\b(?:i|we) work (?:at|for) ([A-Z][\w&' -]{2,30}?)(?:[.,;]| and |$)/,
      ]),
      age: first(raw, [/\b(?:i'?m|i am|age:?)\s*(\d{2})\b(?! ?(?:min|minutes|hours|days|weeks|months|%|\/))/i, /\b(\d{2}) ?(?:years? old|y\/?o|yrs? old)\b/i]),
      salary: (() => {
        const m = raw.match(/\$\s?(\d{2,3}(?:,\d{3})|\d{2,3}\s?k)\b/i) || raw.match(/\b(\d{2,3}\s?k)\b(?=[^.]{0,40}\b(?:salary|income|a year|annually|per year|\/yr))/i)
          || raw.match(/\b(?:salary|income|make|earn)\w*[^.$\d]{0,20}\$?\s?(\d{2,3}(?:,\d{3}|\s?k))\b/i);
        if (!m) return "";
        const n = /k$/i.test(m[1].trim()) ? Number(m[1].replace(/\D/g, "")) * 1000 : Number(m[1].replace(/\D/g, ""));
        return n >= 20000 ? "$" + n.toLocaleString() + "/yr" : "";
      })(),
      whyInterested: (() => {
        const sents = raw.replace(/\s+/g, " ").match(/[^.!?]+[.!?]*/g) || [];
        const hit = sents.find((x) => /\b(drawn to|neighborhood|neighbourhood|crown heights|light|sunny|sun-drenched|park|close to|near|walk|commute|cozy|charming|the area|the space|layout|windows)\b/i.test(x));
        return hit ? hit.trim().slice(0, 160) : "";
      })(),
      moveIn,
      leaseLength: first(raw, [/\b(\d{1,2} ?(?:months?|mos?))\b/i, /\b(long[- ]term|short[- ]term|(?:a|one|1|two|2) years?|month[- ]to[- ]month)\b/i]),
      budget: money.length ? "$" + Math.min(...money).toLocaleString() : "",
      occupants: /\b(my (partner|boyfriend|girlfriend|husband|wife|fianc[eé]e?)|we are|we're|two of us|roommate|couple)\b/.test(t) ? "2+" :
                 /\b(just me|only me|by myself|alone|single occupant|i (?:would|will) be living alone)\b/.test(t) ? "1" : "",
      pets: yesNo(/\b(dog|cat|pet|pets|puppy|kitten)\b/, /\b(no pets|don'?t have (?:any )?pets|pet[- ]free)\b/),
      smoker: yesNo(/\b(smoke|smoker|smoking)\b/, /\b(non[- ]?smok\w*|don'?t smoke|no smoking)\b/),
      references: yesNo(/\b(reference|references|landlord letter|rental history)\b/),
      income,
      phone: first(raw, [/((?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4})/]),
    };
  }

  // ---------- Follow-up: ask only the screening questions they haven't answered ----------
  const QUESTIONS = {
    wantsViewing: "Are you still interested in seeing the studio?",
    sat1212: "Viewings are on Saturday, December 12 between 10am and 2pm. Does that work, and would you prefer in person or a video call? If so, what time?",
    applyAsap: "Would you be able to submit an application to the building right away?",
    meetsReqs: "Do you meet the building's requirements (e.g. income, credit, or a guarantor)?",
    timelineFit: "The lease would start between January 25 and February 1. Does that timing work for you?",
    beyondAug: "Would you be interested in continuing the lease beyond August 1, 2027?",
    furniture: "Would you be interested in buying the existing shelving units?",
  };
  function followUp(a) {
    const f = a.fields || extract(a);
    const qs = Object.keys(QUESTIONS).filter((k) => !f[k] || f[k].startsWith("Likely"));
    if (!qs.length) return null;
    const firstName = (a.name || "").split(/\s+/)[0];
    const body = `Hi${firstName && !firstName.includes("@") ? " " + firstName : ""},\n\nThanks for your interest in the Crown Heights studio! A few quick questions:\n\n` +
      qs.map((k, i) => `${i + 1}. ${QUESTIONS[k]}`).join("\n") + `\n\nThanks!`;
    return { subject: a.subject && /^re:/i.test(a.subject) ? a.subject : `Re: ${a.subject || "Crown Heights studio"}`, body, count: qs.length };
  }
  function summarize(text) {
    const clean = text.replace(/\s+/g, " ").trim();
    const sentences = clean.match(/[^.!?]+[.!?]+/g) || [clean];
    let out = "";
    for (const sn of sentences) { if ((out + sn).length > 260) break; out += sn; }
    return (out || clean.slice(0, 260)).trim();
  }

  // ---------- Conversation updates: numbered answers to our follow-up questions ----------
  // If she sent the ✉️ follow-up and they answered "1. Yes  2. No ...", map each number back to its question.
  function applyAnswers(f, a) {
    const convo = a.convo || [];
    let order = null, askedAt = -1;
    convo.forEach((m, i) => {
      if (!m.me) return;
      const keys = Object.keys(QUESTIONS).map((k) => [k, m.text.indexOf(QUESTIONS[k].slice(0, 35))]).filter(([, p]) => p >= 0).sort((x, y) => x[1] - y[1]).map(([k]) => k);
      if (keys.length >= 2) { order = keys; askedAt = i; }
    });
    if (!order) return f;
    const out = { ...f };
    for (const m of convo.slice(askedAt + 1).filter((m) => !m.me)) {
      for (const [, n, ans] of m.text.matchAll(/^\s*(\d{1,2})\s*[.):\-]\s*(.+)$/gm)) {
        const k = order[Number(n) - 1]; if (!k) continue;
        const s = ans.trim(), l = s.toLowerCase();
        const v = /^(no\b|nope|not\b|unfortunately|can'?t|cannot|i don'?t|we don'?t|probably not|i won'?t)/.test(l) ? "No"
                : /^(yes|yeah|yep|yup|sure|definitely|absolutely|of course|i do|we do|i can|we can|it does|that works|works|correct|happy to|interested|i'?m interested|i would|we would)/.test(l) ? "Yes" : "";
        out[k] = v ? `${v} (replied: ${s.slice(0, 50)})` : `Replied: ${s.slice(0, 60)}`;
        if (k === "sat1212") {
          if (/virtual|video|zoom|facetime/.test(l)) out.viewingMode = "Virtual";
          else if (/in person|in-person/.test(l)) out.viewingMode = "In person";
        }
      }
    }
    return out;
  }

  // ---------- Viewing times mentioned in the conversation ----------
  const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  const TIME_RE = /\b(?:(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)|(noon))(?![a-z])/gi;
  const CONFIRM_RE = /\b(works( for me)?|see you|confirmed|confirm|perfect|sounds good|great|i'?ll be there|we'?ll be there|that'?s fine|booked|look forward)\b/i;
  function dateIn(s, ref) {
    const l = s.toLowerCase();
    let m = l.match(/\b(\d{1,2})\/(\d{1,2})\b/);
    if (m) return mkDate(ref, Number(m[1]) - 1, Number(m[2]));
    m = l.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? (\d{1,2})(?:st|nd|rd|th)?\b/);
    if (m) return mkDate(ref, MONTHS.indexOf(m[1]), Number(m[2]));
    if (/\btomorrow\b/.test(l)) return new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() + 1);
    if (/\btoday\b|\btonight\b/.test(l)) return new Date(ref.getFullYear(), ref.getMonth(), ref.getDate());
    const di = DAYS.findIndex((d) => new RegExp(`\\b${d.slice(0, 3)}(?:${d.slice(3)})?\\b`).test(l));
    if (di >= 0) { const d = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate()); d.setDate(d.getDate() + ((di - d.getDay() + 7) % 7 || 7)); return d; }
    return null;
  }
  function mkDate(ref, mon, day) { let d = new Date(ref.getFullYear(), mon, day); if (d < new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() - 7)) d = new Date(ref.getFullYear() + 1, mon, day); return d; }
  function timesIn(msg) {
    const ref = new Date(msg.date), found = [];
    const sentences = msg.text.replace(/\n+/g, ". ").match(/[^.!?]+[.!?]*/g) || [];
    for (const s of sentences) {
      for (const m of s.matchAll(TIME_RE)) {
        let h = m[4] ? 12 : Number(m[1]); const min = Number(m[2] || 0), pm = m[3] && /^p/i.test(m[3]);
        if (h > 12 || min > 59) continue;
        if (pm && h < 12) h += 12; if (m[3] && /^a/i.test(m[3]) && h === 12) h = 0;
        const day = dateIn(s, ref) || dateIn(msg.text, ref) || (CFG.VIEWING_DAY ? new Date(CFG.VIEWING_DAY + "T00:00") : null);
        if (!day) continue;
        found.push(new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, min));
      }
    }
    return found;
  }
  // The latest time anyone mentioned wins. It counts as "agreed" when the other side replied positively or repeated it.
  function detectSlot(a) {
    const convo = a.convo || [];
    for (let i = convo.length - 1; i >= 0; i--) {
      const ts = timesIn(convo[i]); if (!ts.length) continue;
      const start = ts[0];
      const later = convo.slice(i + 1).filter((m) => m.me !== convo[i].me);
      const echoed = convo.slice(0, i).some((m) => { if (m.me === convo[i].me) return false; const t2 = timesIn(m); return t2.length === 1 && +t2[0] === +start; });  // a range like "10am-2pm" isn't an offer
      const agreed = later.some((m) => CONFIRM_RE.test(m.text)) || echoed;
      return { start: start.toISOString(), agreed, options: ts.length, from: convo[i].me ? "you" : "them" };
    }
    return null;
  }
  // Is a time inside the viewing window (on the viewing day), and does it clash with another booked viewing?
  const LEN = () => Number(CFG.VIEWING_LENGTH_MIN || 20) * 60000;
  function slotProblem(a, iso) {
    const d = new Date(iso), pad = (n) => String(n).padStart(2, "0");
    const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    const endHm = new Date(+d + LEN()); const endS = `${pad(endHm.getHours())}:${pad(endHm.getMinutes())}`;
    if (CFG.VIEWING_DAY && day === CFG.VIEWING_DAY && (hm < CFG.VIEWING_START || endS > CFG.VIEWING_END)) return "outside viewing hours";
    const clash = applicants.find((o) => o.id !== a.id && statuses[o.id]?.viewing && Math.abs(new Date(statuses[o.id].viewing.start) - d) < LEN());
    return clash ? `clashes with ${clash.name}` : "";
  }
  const fmtSlot = (iso) => new Date(iso).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  function slotLabel(a) {
    if (!a.slot) return "";
    const booked = statuses[a.id]?.viewing;
    const changed = booked && +new Date(booked.start) !== +new Date(a.slot.start);
    return `${fmtSlot(a.slot.start)} · ${a.slot.agreed ? "agreed" : a.slot.options > 1 ? "options offered" : "proposed by " + a.slot.from}` +
      (booked ? (changed ? " · ⚠ differs from calendar" : " · on calendar") : "") +
      ((!booked || changed) && slotProblem(a, a.slot.start) ? ` · ⚠ ${slotProblem(a, a.slot.start)}` : "");
  }
  // Agreed times that aren't on the calendar yet (or moved since booking).
  function pendingSlots() {
    return applicants.filter((a) => a.slot?.agreed && (statuses[a.id]?.status !== "pass") &&
      (!statuses[a.id]?.viewing || +new Date(statuses[a.id].viewing.start) !== +new Date(a.slot.start)) && new Date(a.slot.start) > new Date());
  }

  // ---------- Rendering ----------
  const STATUS_LABEL = { new: "New", shortlist: "⭐ Shortlist", viewing: "📅 Viewing booked", pass: "Passed" };
  // Columns for the table view. "on" = shown by default; people toggle them with the checkboxes.
  const COLS = [
    { key: "score", label: "Score", on: true, get: (a) => a.score, num: true },
    { key: "status", label: "Status", on: true, get: (a) => STATUS_LABEL[a.status] },
    { key: "name", label: "Name", on: true, get: (a) => (statuses[a.id]?.unseen ? "🆕 " : "") + a.name },
    { key: "email", label: "Email", on: false, get: (a) => a.email },
    { key: "date", label: "Replied", on: false, get: (a) => a.date.slice(0, 10) },
    // The 7 screening questions
    { key: "wantsViewing", label: "Wants viewing", on: true },
    { key: "sat1212", label: "Sat 12/12 OK", on: true },
    { key: "viewingMode", label: "Virtual / in person", on: true },
    { key: "applyAsap", label: "Apply ASAP", on: true },
    { key: "meetsReqs", label: "Meets bldg reqs", on: true },
    { key: "timelineFit", label: "Start Jan 25–Feb 1", on: true },
    { key: "beyondAug", label: "Past Aug 1 '27", on: true },
    { key: "furniture", label: "Buy shelving", on: true },
    // About the person
    { key: "occupation", label: "Role / work", on: true },
    { key: "age", label: "Age", on: true },
    { key: "salary", label: "Income", on: true },
    { key: "pets", label: "Pets", on: true },
    { key: "whyInterested", label: "Why this place", on: true },
    { key: "slotEmail", label: "Viewing time (from email)", on: true, get: (a) => slotLabel(a) },
    { key: "booked", label: "On calendar", on: true, get: (a) => { const v = statuses[a.id]?.viewing; return v ? fmtSlot(v.start) + (v.invited ? " · invited" : "") : ""; } },
    { key: "source", label: "Source", on: false, get: (a) => a.source || "Gmail" },
    { key: "lastReply", label: "Last reply", on: true, get: (a) => (a.lastReply || a.date || "").slice(0, 10) },
    { key: "missing", label: "Still to ask", on: true, get: (a) => { const n = followUp(a)?.count || 0; return n ? `${n} question${n > 1 ? "s" : ""}` : ""; } },
    // Extra details, off by default
    { key: "moveIn", label: "Move-in (their words)", on: false },
    { key: "leaseLength", label: "Lease length", on: false },
    { key: "budget", label: "Budget", on: false },
    { key: "occupants", label: "People", on: false },
    { key: "smoker", label: "Smoker", on: false },
    { key: "references", label: "References", on: false },
    { key: "income", label: "Income mentioned", on: false },
    { key: "phone", label: "Phone", on: false },
    { key: "flags", label: "Warnings", on: true, get: (a) => a.flags.join(", ") },
    { key: "summary", label: "Summary", on: false, get: (a) => a.summary },
  ];
  const LS_COLS = "tf_cols_v5";
  const colOn = JSON.parse(localStorage.getItem(LS_COLS) || "null") || Object.fromEntries(COLS.map((c) => [c.key, c.on]));
  const val = (c, a) => String((c.get ? c.get(a) : a.fields?.[c.key]) ?? "");
  let view = "table", sortKey = "score", sortDir = -1, groupBy = "";
  const colFilters = {};

  function currentRows() {
    const f = $("filter").value;
    return applicants
      .map((a) => ({ ...a, fields: a.fields || applyAnswers(extract(a), a), status: statuses[a.id]?.status || "new" }))
      .filter((a) => f === "all" || a.status === f)
      .filter((a) => COLS.every((c) => !colFilters[c.key] || (colFilters[c.key] === "(blank)" ? !val(c, a) : val(c, a).toLowerCase().includes(colFilters[c.key].toLowerCase()))));
  }

  function render() {
    renderPending();
    const rows = currentRows();
    $("count").textContent = `${rows.length} of ${applicants.length} applicants`;
    $("tableTools").classList.toggle("hidden", view !== "table");
    if (!rows.length && !Object.values(colFilters).some(Boolean)) {
      $("list").innerHTML = `<div class="panel muted">No replies here yet. Click "Check for new replies".</div>`; return;
    }
    if (view === "cards") {
      rows.sort((x, y) => (x.status === "pass") - (y.status === "pass") || y.score - x.score);
      $("list").innerHTML = rows.map(card).join(""); return;
    }
    renderTable(rows);
  }

  function renderTable(rows) {
    const cols = COLS.filter((c) => colOn[c.key]);
    const sc = COLS.find((c) => c.key === sortKey);
    rows.sort((x, y) => {
      const a = val(sc, x), b = val(sc, y);
      if (!a && b) return 1; if (a && !b) return -1;             // blanks always last
      return sc.num ? (Number(a) - Number(b)) * sortDir : a.localeCompare(b) * sortDir;
    });
    $("colToggles").innerHTML = COLS.map((c) =>
      `<label class="tog"><input type="checkbox" data-col="${c.key}" ${colOn[c.key] ? "checked" : ""}> ${esc(c.label)}</label>`).join("");
    $("groupBy").innerHTML = `<option value="">No grouping</option>` +
      COLS.filter((c) => !["name", "email", "summary", "phone", "score"].includes(c.key))
        .map((c) => `<option value="${c.key}" ${groupBy === c.key ? "selected" : ""}>Group by ${esc(c.label)}</option>`).join("");

    const ACT = () => `<td class="rowact"><button data-act="book" title="Book viewing">📅</button><button class="secondary" data-act="shortlist" title="Shortlist">⭐</button><button class="secondary" data-act="pass" title="Pass">✕</button><button class="secondary" data-act="ask" title="Draft a follow-up asking what's missing">✉️</button><button class="secondary" data-act="open" title="Read full message">…</button></td>`;
    const head = `<tr><th></th>${cols.map((c) => `<th data-sort="${c.key}">${esc(c.label)}${sortKey === c.key ? (sortDir > 0 ? " ▲" : " ▼") : ""}</th>`).join("")}</tr>
      <tr class="filters"><th></th>${cols.map((c) => `<th><input data-filter="${c.key}" placeholder="filter" value="${esc(colFilters[c.key] || "")}" list="dl-${c.key}"><datalist id="dl-${c.key}"><option value="(blank)"></option></datalist></th>`).join("")}</tr>`;
    const row = (a) => `<tr data-id="${esc(a.id)}">${ACT(a)}${cols.map((c) => {
        const v = val(c, a);
        const cls = !v ? "blank" : /^Yes/.test(v) ? "yes" : /^No/.test(v) ? "no" : /^Likely/.test(v) ? "maybe" : "";
        return `<td class="${cls}" title="${esc(v)}">${v ? esc(v) : "—"}</td>`;
      }).join("")}</tr>`;

    let body;
    if (groupBy) {
      const gc = COLS.find((c) => c.key === groupBy), groups = {};
      rows.forEach((a) => (groups[val(gc, a) || "(not mentioned)"] ||= []).push(a));
      body = Object.entries(groups).sort((x, y) => y[1].length - x[1].length).map(([k, list]) =>
        `<tr class="group"><td colspan="${cols.length + 1}">${esc(gc.label)}: <b>${esc(k)}</b> · ${list.length} applicant${list.length > 1 ? "s" : ""} · avg score ${Math.round(list.reduce((s, a) => s + a.score, 0) / list.length)}</td></tr>` +
        list.map(row).join("")).join("");
    } else body = rows.map(row).join("");
    $("list").innerHTML = `<div class="tablewrap"><table><thead>${head}</thead><tbody>${body}</tbody></table></div>`;
  }

  function exportCsv() {
    const rows = currentRows();
    const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
    const csv = [COLS.map((c) => q(c.label)).join(",")].concat(rows.map((a) => COLS.map((c) => q(val(c, a))).join(","))).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    Object.assign(document.createElement("a"), { href: url, download: "applicants.csv" }).click();
  }
  function card(a) {
    const cls = a.score >= 70 ? "" : a.score >= 50 ? "mid" : "low";
    const v = statuses[a.id]?.viewing;
    return `<div class="card" data-id="${esc(a.id)}">
      <h3><span class="score ${cls}">${a.score}</span> ${esc(a.name)} <span class="status">${STATUS_LABEL[a.status]}</span></h3>
      <div class="muted">${esc(a.email)} · ${new Date(a.date).toLocaleDateString()} · ${esc(a.subject)}</div>
      <div class="tags">${a.good.map((g) => `<span>✓ ${esc(g)}</span>`).join("")}${a.flags.map((g) => `<span class="flag">⚠ ${esc(g)}</span>`).join("")}</div>
      <p><b>Summary:</b> ${esc(a.summary)}</p>
      <div class="snippet muted">${esc(a.text)}</div>
      ${v ? `<p class="muted">📅 Viewing: ${new Date(v.start).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}${v.link ? ` · <a href="${esc(v.link)}" target="_blank">open in Calendar</a>` : ""}</p>` : ""}
      <div class="actions">
        <button data-act="book">📅 Book viewing</button>
        <button class="secondary" data-act="shortlist">⭐ Shortlist</button>
        <button class="secondary" data-act="pass">Pass</button>
        <button class="secondary" data-act="ask">✉️ Ask what's missing</button>
        <button class="secondary" data-act="more">Read full message</button>
        ${a.link ? `<a href="${esc(a.link)}" target="_blank">Open in Gmail</a>` : ""}
      </div></div>`;
  }
  function setStatus(id, status, extra = {}) {
    statuses[id] = { ...(statuses[id] || {}), status, ...extra };
    localStorage.setItem(LS.status, JSON.stringify(statuses)); render();
  }

  $("list").addEventListener("click", (e) => {
    const th = e.target.closest("th[data-sort]");
    if (th) { const k = th.dataset.sort; sortDir = sortKey === k ? -sortDir : (k === "score" ? -1 : 1); sortKey = k; render(); return; }
    const btn = e.target.closest("[data-act]"); if (!btn) return;
    const el = btn.closest("[data-id]"), id = el.dataset.id, a = applicants.find((x) => x.id === id);
    const act = btn.dataset.act;
    if (act === "more") { el.querySelector(".snippet").classList.toggle("open"); return; }
    if (act === "open") { if (statuses[id]?.unseen) { statuses[id].unseen = false; localStorage.setItem(LS.status, JSON.stringify(statuses)); render(); } openDetail(a); return; }
    if (act === "ask") { openAsk(a); return; }
    if (act === "shortlist") setStatus(id, statuses[id]?.status === "shortlist" ? "new" : "shortlist");
    if (act === "pass") setStatus(id, statuses[id]?.status === "pass" ? "new" : "pass");
    if (act === "book") openBooking(a);
  });
  $("filter").addEventListener("change", render);
  $("list").addEventListener("input", (e) => {
    const k = e.target.dataset.filter; if (!k) return;
    colFilters[k] = e.target.value;
    const pos = e.target.selectionStart; render();
    const again = document.querySelector(`[data-filter="${k}"]`); again.focus(); again.setSelectionRange(pos, pos);
  });
  $("colToggles").addEventListener("change", (e) => {
    const k = e.target.dataset.col; if (!k) return;
    colOn[k] = e.target.checked; localStorage.setItem(LS_COLS, JSON.stringify(colOn)); render();
  });
  $("groupBy").addEventListener("change", (e) => { groupBy = e.target.value; render(); });
  $("viewBtn").addEventListener("click", () => {
    view = view === "table" ? "cards" : "table";
    $("viewBtn").textContent = view === "table" ? "Switch to cards" : "Switch to table"; render();
  });
  $("csvBtn").addEventListener("click", exportCsv);

  // Follow-up draft: nothing is sent by the app. Partner copies it, or opens it in Gmail to review and send.
  function openAsk(a) {
    const fu = followUp(a);
    if (!fu) { toast(`${a.name} has already answered all 7 questions.`); return; }
    $("askWho").textContent = `To ${a.name} (${a.email}) · ${fu.count} unanswered question${fu.count > 1 ? "s" : ""}`;
    $("askText").value = fu.body;
    $("askGmail").href = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(a.email)}&su=${encodeURIComponent(fu.subject)}&body=${encodeURIComponent(fu.body)}`;
    $("askDlg").showModal();
  }
  $("askText").addEventListener("input", () => {
    const u = new URL($("askGmail").href); u.searchParams.set("body", $("askText").value); $("askGmail").href = u.toString();
  });
  $("askCopy").addEventListener("click", async () => { await navigator.clipboard.writeText($("askText").value); toast("Copied. Paste it into your reply in Gmail."); });

  function openDetail(a) {
    const s = statuses[a.id]?.status || "new";
    $("detailBody").innerHTML = card({ ...a, fields: a.fields || applyAnswers(extract(a), a), status: s }).replace(/<div class="snippet muted">[\s\S]*?<\/div>/, "").replace(/<button class="secondary" data-act="more">.*?<\/button>/, "") +
      `<h4 style="margin:16px 0 4px">Conversation</h4>` +
      (a.convo || [{ me: false, date: a.date, text: a.text }]).map((m) => `<div class="msg ${m.me ? "me" : ""}"><div class="muted">${m.me ? "You" : esc(a.name)} · ${new Date(m.date).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</div>${esc(m.text)}</div>`).join("");
    $("detailDlg").showModal();
  }
  $("detailBody").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-act]"); if (!btn) return;
    const a = applicants.find((x) => x.id === btn.closest("[data-id]").dataset.id);
    $("detailDlg").close();
    if (btn.dataset.act === "book") openBooking(a);
    else if (btn.dataset.act === "ask") openAsk(a);
    else if (btn.dataset.act !== "more") setStatus(a.id, statuses[a.id]?.status === btn.dataset.act ? "new" : btn.dataset.act);
  });

  // ---------- Calendar booking ----------
  function openBooking(a) {
    bookingFor = a;
    $("bookWho").textContent = `${a.name} (${a.email})`;
    const pad = (n) => String(n).padStart(2, "0");
    const d = a.slot ? new Date(a.slot.start) : new Date(CFG.VIEWING_DAY ? `${CFG.VIEWING_DAY}T${CFG.VIEWING_START || "10:00"}` : Date.now() + 2 * 864e5);
    $("bkDate").value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    $("bkTime").value = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    $("bkLen").value = String(CFG.VIEWING_LENGTH_MIN || 20);
    $("bkFromEmail").textContent = a.slot ? `Time taken from the email conversation (${a.slot.agreed ? "agreed" : "not yet confirmed"}). Check it before adding.` : "";
    $("bkInvite").checked = true;
    $("bkVirtual").checked = (a.fields || {}).viewingMode === "Virtual";
    $("bookDlg").showModal();
  }
  $("bookDlg").addEventListener("close", async () => {
    if ($("bookDlg").returnValue !== "ok" || !bookingFor) return;
    const a = bookingFor; bookingFor = null;
    const pr = slotProblem(a, new Date(`${$("bkDate").value}T${$("bkTime").value}`).toISOString());
    if (pr) toast(`Heads up: that time is ${pr}. Added anyway, since you chose it.`, 6000);
    await bookViewing(a, new Date(`${$("bkDate").value}T${$("bkTime").value}`), Number($("bkLen").value), $("bkInvite").checked, $("bkVirtual").checked);
  });

  // Creates the event, or moves the existing one if this applicant already has a viewing (no duplicates).
  async function bookViewing(a, start, lenMin, invite, virtual) {
    const end = new Date(start.getTime() + lenMin * 60000);
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const existing = statuses[a.id]?.viewing?.eventId;
    const event = {
      summary: `Studio viewing: ${a.name}${virtual ? " (video)" : ""}`,
      location: virtual ? "Video call (link in this invite)" : CFG.VIEWING_LOCATION,
      description: `Viewing of the Crown Heights studio.` +
        (!virtual ? `\n\nAddress: ${CFG.VIEWING_LOCATION}${CFG.VIEWING_ARRIVAL ? "\n" + CFG.VIEWING_ARRIVAL : ""}` : "") +
        `\n\nApplicant: ${a.name} <${a.email}>`,
      start: { dateTime: start.toISOString(), timeZone: tz },
      end: { dateTime: end.toISOString(), timeZone: tz },
      attendees: invite ? [{ email: a.email }] : [],
      reminders: { useDefault: false, overrides: [{ method: "popup", minutes: 60 }] },
      extendedProperties: { private: { tenantFinder: "1", threadId: a.id } },
      ...(virtual ? { conferenceData: { createRequest: { requestId: `tf-${a.id}-${Date.now()}`, conferenceSolutionKey: { type: "hangoutsMeet" } } } } : {}),
    };
    if (demo) {
      setStatus(a.id, "viewing", { viewing: { start: start.toISOString(), invited: invite } });
      toast(`Sample mode: ${existing ? "moved" : "added"} ${fmtSlot(start.toISOString())}${invite ? " + invite" : ""}. Nothing real was changed.`); return true;
    }
    try {
      return await withAuth(async () => {
        const cal = encodeURIComponent(CFG.CALENDAR_ID || "primary");
        const qs = `sendUpdates=${invite ? "all" : "none"}&conferenceDataVersion=1`;
        const ev = existing
          ? await api(`https://www.googleapis.com/calendar/v3/calendars/${cal}/events/${existing}?${qs}`, { method: "PATCH", body: JSON.stringify(event) })
          : await api(`https://www.googleapis.com/calendar/v3/calendars/${cal}/events?${qs}`, { method: "POST", body: JSON.stringify(event) });
        setStatus(a.id, "viewing", { viewing: { start: start.toISOString(), link: ev.htmlLink, eventId: ev.id, invited: invite } });
        toast(`${existing ? "Viewing moved" : "Viewing added"}${invite ? " and invite sent to " + a.email : ""}.`);
        return true;
      });
    } catch (e) { console.error(e); toast("Couldn't add to calendar: " + e.message.slice(0, 120), 6000); return false; }
  }

  // "Agreed in email, not on calendar yet" bar at the top.
  function renderPending() {
    const list = pendingSlots();
    $("pending").classList.toggle("hidden", !list.length);
    if (!list.length) return;
    $("pending").innerHTML = `<b>📅 ${list.length} viewing time${list.length > 1 ? "s" : ""} agreed by email but not on your calendar yet</b>
      <div class="muted" style="margin:4px 0 8px">Found by reading the emails, so check each time before adding. Adding sends each person a calendar invite.</div>
      ${list.map((a) => { const pr = slotProblem(a, a.slot.start); return `<div class="pend" data-id="${esc(a.id)}">${esc(a.name)}: <b>${esc(fmtSlot(a.slot.start))}</b>${statuses[a.id]?.viewing ? " (moves the existing viewing)" : ""}
        ${pr ? `<span style="color:#b42318">⚠ ${esc(pr)}</span>` : `<button data-act="addslot">Add + invite</button>`}<button class="secondary" data-act="book">${pr ? "Pick another time…" : "Change time…"}</button></div>`; }).join("")}
      ${list.filter((a) => !slotProblem(a, a.slot.start)).length > 1 ? `<button id="addAll" style="margin-top:8px">Add all OK ones + send invites</button>` : ""}`;
  }
  $("pending").addEventListener("click", async (e) => {
    if (e.target.id === "addAll") { for (const a of pendingSlots().filter((x) => !slotProblem(x, x.slot.start))) await bookViewing(a, new Date(a.slot.start), 20, true, a.fields?.viewingMode === "Virtual"); return; }
    const btn = e.target.closest("[data-act]"); if (!btn) return;
    const a = applicants.find((x) => x.id === btn.closest("[data-id]").dataset.id);
    if (btn.dataset.act === "book") openBooking(a);
    else await bookViewing(a, new Date(a.slot.start), 20, true, a.fields?.viewingMode === "Virtual");
  });

  // ---------- CSV import (Listings Project inquiry export) ----------
  // Imported rows are kept separately so Gmail scans never erase them, then merged with Gmail threads by email address.
  const LS_CSV = "tf_csv";
  let csvRows = (() => { try { return JSON.parse(localStorage.getItem(LS_CSV) || "[]"); } catch { return []; } })();

  function parseCsv(text) {
    const rows = []; let row = [], cell = "", q = false;
    text = text.replace(/^﻿/, "");
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"') q = true;
      else if (c === ",") { row.push(cell); cell = ""; }
      else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
      else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows.filter((r) => r.some((x) => x.trim()));
  }
  // Accepts the Listings Project columns (Name & email, Name, Email, Date/Time, Subject, Message) and close variations.
  function csvToRows(text) {
    const [head, ...body] = parseCsv(text);
    const find = (...names) => head.findIndex((h) => names.some((n) => h.trim().toLowerCase() === n));
    const ix = { combo: find("name & email", "from"), name: find("name", "full name"), email: find("email", "email address"),
      date: find("date/time", "date", "sent", "time"), subject: find("subject"), msg: find("message", "body", "text", "inquiry") };
    if (ix.msg < 0 || (ix.email < 0 && ix.combo < 0)) throw new Error("Couldn't find Email and Message columns in this file.");
    return body.map((r) => {
      const combo = ix.combo >= 0 ? parseAddr(r[ix.combo] || "") : { name: "", email: "" };
      const email = ((ix.email >= 0 && r[ix.email]) || combo.email || "").trim().toLowerCase();
      const raw = ix.date >= 0 ? (r[ix.date] || "").trim() : "";
      const d = new Date(raw.replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) ([+-]\d{2})(\d{2})$/, "$1T$2$3:$4"));
      return { name: ((ix.name >= 0 && r[ix.name]) || combo.name || "").trim(), email,
        date: isNaN(d) ? new Date().toISOString() : d.toISOString(),
        subject: ix.subject >= 0 ? (r[ix.subject] || "").trim() : "", text: stripQuoted(r[ix.msg] || "") };
    }).filter((r) => r.email && r.text);
  }
  const norm = (s) => s.replace(/\s+/g, " ").trim().slice(0, 200).toLowerCase();
  function importCsvText(text) {
    const incoming = csvToRows(text);
    const seen = new Set(csvRows.map((r) => r.email + "|" + norm(r.text)));
    const fresh = incoming.filter((r) => !seen.has(r.email + "|" + norm(r.text)));
    csvRows = csvRows.concat(fresh);
    try { localStorage.setItem(LS_CSV, JSON.stringify(csvRows)); } catch {}
    applicants = mergeCsv(applicants);
    try { localStorage.setItem(LS.cache, JSON.stringify(applicants)); } catch {}
    render();
    return { total: incoming.length, added: fresh.length };
  }
  // One row per person: a CSV inquiry joins that person's Gmail conversation if there is one, otherwise becomes its own row.
  function mergeCsv(list) {
    const base = list.filter((a) => !a.fromCsvOnly).map((a) => ({ ...a, convo: (a.convo || []).filter((m) => !m.csv) }));
    const byEmail = {};
    base.forEach((a) => { if (a.email) byEmail[a.email.toLowerCase()] = a; });
    for (const r of csvRows) {
      const msg = { me: false, csv: true, date: r.date, text: r.text };
      let a = byEmail[r.email];
      if (!a) {
        a = { id: "csv-" + r.email, fromCsvOnly: true, name: r.name || r.email, email: r.email, subject: r.subject, date: r.date, convo: [], source: "CSV import" };
        base.push(a); byEmail[r.email] = a;
      }
      if (!a.convo.some((m) => norm(m.text) === norm(r.text) || norm(m.text).startsWith(norm(r.text).slice(0, 80)))) a.convo.push(msg);
      if (!a.name || a.name === a.email) a.name = r.name || a.name;
    }
    return base.map((a) => {
      if (!a.convo.some((m) => m.csv) && !a.fromCsvOnly) return a;
      a.convo.sort((x, y) => new Date(x.date) - new Date(y.date));
      const theirs = a.convo.filter((m) => !m.me);
      return score({ ...a, source: a.fromCsvOnly ? "CSV import" : "Gmail + CSV", date: theirs[0]?.date || a.date, lastReply: theirs.at(-1)?.date || a.date,
        messages: a.convo.length, text: theirs.map((m) => m.text).join("\n\n— later message —\n\n") });
    });
  }
  $("csvInput").addEventListener("change", async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const { total, added } = importCsvText(await file.text());
      if ($("app").classList.contains("hidden")) showApp();
      toast(`Imported ${added} new inquir${added === 1 ? "y" : "ies"} (${total - added} already here).`);
    } catch (err) { console.error(err); toast("Couldn't read that file: " + err.message, 6000); }
    e.target.value = "";
  });

  // ---------- Buttons ----------
  $("signInBtn").addEventListener("click", () => signIn("consent"));
  $("csvOnlyBtn").addEventListener("click", () => { showApp(); $("csvInput").click(); });
  $("demoBtn").addEventListener("click", () => { demo = true; showApp(); scan(); });
  $("scanBtn").addEventListener("click", () => (token && Date.now() - tokenAt < 55 * 60000) || demo ? scan() : signIn(""));
  $("signOutBtn").addEventListener("click", () => {
    if (token && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(token, () => {});
    token = null; demo = false; applicants = []; localStorage.removeItem(LS.cache); localStorage.removeItem(LS_CSV);
    location.reload();
  });

  // ---------- Sample data for "Try with sample data" ----------
  const ME = (date, text) => ({ me: true, date, text }), THEM = (date, text) => ({ me: false, date, text });
  const ASK = "Hi! Thanks for your interest in the Crown Heights studio! A few quick questions:\n\n1. Viewings are on Saturday, December 12 between 10am and 2pm. Does that work, and would you prefer in person or a video call? If so, what time?\n2. Would you be able to submit an application to the building right away?\n3. Do you meet the building's requirements (e.g. income, credit, or a guarantor)?\n4. Would you be interested in continuing the lease beyond August 1, 2027?\n5. Would you be interested in buying the existing shelving units?\n\nThanks!";
  const DEMO = [
    { id: "d1", name: "Maya R.", email: "maya@example.com", subject: "Re: Sun-drenched studio in Crown Heights", date: "2026-12-07T15:00:00Z", convo: [
      THEM("2026-12-07T15:00:00Z", "Hi! I'm Maya, I'm 29 and a graphic designer working full-time (salary is $95k). I've loved Crown Heights since I lived near Brower Park, and I'd love to see the apartment. I'm free Saturday during the day and happy to come by in person. I have my paperwork ready and can apply right away; my income is well over 40x the rent. A lease starting January 28 would be perfect, and I'd want to renew past August. I'd also be interested in buying the shelving units. My number is 718-555-0142."),
      ME("2026-12-08T14:00:00Z", "Great to hear from you, Maya! Could you do Saturday 12/12 at 11:30am?"),
      THEM("2026-12-08T16:30:00Z", "11:30 works for me, see you then!") ] },
    { id: "d2", name: "Jordan P.", email: "jordan@example.com", subject: "studio", date: "2026-12-08T12:00:00Z", convo: [ THEM("2026-12-08T12:00:00Z", "Is this still available?") ] },
    { id: "d3", name: "Sam K.", email: "sam@example.com", subject: "Inquiry about the studio", date: "2026-12-06T09:30:00Z", convo: [
      THEM("2026-12-06T09:30:00Z", "Hello, I am currently working abroad on an oil rig and cannot view the apartment. I can send the deposit by wire transfer today and you can mail me the keys. Please reply with your details.") ] },
    { id: "d4", name: "Priya and Ben", email: "priya@example.com", subject: "Re: Crown Heights studio", date: "2026-12-05T18:20:00Z", convo: [
      THEM("2026-12-05T18:20:00Z", "Hi there, my partner and I are PhD students and are looking for a place starting in March. We'd love a video call to see it, but we can't do Saturday. We have a guarantor. We have a small cat and our own furniture.") ] },
    { id: "d5", name: "Luis G.", email: "luis@example.com", subject: "Re: Sun-drenched studio", date: "2026-12-08T20:10:00Z", convo: [
      THEM("2026-12-08T20:10:00Z", "Hey! Really interested in the studio and would love to see it. I'm a nurse at Kings County and the commute from Crown Heights would be perfect. End of January works well for me. Could I get more details about the building?"),
      ME("2026-12-09T13:00:00Z", ASK),
      THEM("2026-12-09T17:45:00Z", "Thanks for getting back to me!\n\n1. Yes, Saturday works. In person please. Could I come at 2pm?\n2. Yes, I can apply this week\n3. Yes, I make well over the requirement\n4. Definitely, I'm looking for somewhere long term\n5. No thanks, I have my own") ] },
  ].map((d) => ({ ...d, messages: d.convo.length, text: d.convo.filter((m) => !m.me).map((m) => m.text).join("\n\n— later message —\n\n"), lastReply: d.convo.filter((m) => !m.me).pop().date }));

  window.addEventListener("load", () => { setTimeout(initTokenClient, 300); });
})();
