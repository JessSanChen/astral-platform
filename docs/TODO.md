# What still needs doing

Two kinds of thing are in here.

**Decisions** need someone who knows the research. I have put a working
default in place for each so the platform runs today, but none of them is
settled and most are mine rather than yours.

**Build work** is mine. It is listed so you can see what is deliberately
unfinished and tell me the order you want it in.

Each item says where it lives, so acting on it is an edit rather than a hunt.
The first section is the only one that actually blocks the event.

---

## After the event (started 18 November 2026)

The event has happened. Everything below this section was written before
it and is kept as a record; some of it is now moot. This section is the
live list. Nothing in it is built yet unless it says so.

### Asked for by the organizer

- **Views of what people did, for judging.** During the event the
  console could rank people by counts but could not show the things a
  judge wanted to see. Needs defining before building; what was reached
  for on the day, and had to be done by hand or by script, was:
  - one reviewer's work read record by record beside their answers
    (now `npm run prod:review-audit`, a script on the organizer's
    machine; it belongs in the console);
  - several reviewers side by side: pace, share of Yes, agreement with
    other reviewers (same script, `--all`);
  - where reviewers of the same record disagree;
  - who did the most comparisons (the Participants page sorts by it,
    but it was not obvious).
- **Move an existing conversation into a folder afterwards.** Today a
  conversation becomes a folder by adding a session to it, and a new
  session can be started inside a folder, but a conversation that
  already exists cannot be put into a folder that already exists. To
  settle first: what happens if the conversation is already submitted,
  what happens to its own answers (they would become the session's),
  and to a related-conversation link (it stays on the conversation).

### What the day showed

- **The site went down when the database plan ran out.** Neon refused
  every connection once the free plan's quota was exceeded, and each
  page showed the framework's bare "This page couldn't load". Wanted:
  the right plan chosen before an event, a usage alert, a page that
  says "we are having trouble, your work is saved" instead of the bare
  error, and a health check an organizer can look at. Also decide
  whether to stay on the paid plan now.
- **Migrations are run by hand**, and the Review pages failed on the
  live site when one was missing. Run them as part of the deployment.
- **No account was marked as a tester**, so accounts and submissions
  from testing before the event are counted with the participants'.
  Mark them (Organize → Participants) before any analysis. Better: an
  event start time in Settings, with accounts made before it treated as
  testers without anyone having to remember.
- **Some submitted sessions have no reviewer view** (183 sessions
  against 175 views on the day). Query 4 in
  `scripts/verify-overview.sql` says which; they are expected to be
  test submissions from before v1.1.
- **Reviews were spread unevenly**: 19 of 175 views had all three
  reviews while 22 had none. Hand out so that every view gets one
  review before any gets a second.
- **Nothing measures the quality of a review.** One person completed
  83 reviews at a median of 43 seconds each. Wanted: time per record
  and agreement shown in the console, a rule for what makes a review
  count toward an award, and possibly a few records with a known
  answer mixed in.
- **Comparisons were barely used**: 6 related conversations submitted
  and 5 comparisons completed. Worth asking participants why before
  changing anything.
- **"Spend today" on the Overview is the last 24 hours**, not since
  midnight. Rename it or change it.
- **Forgotten passwords** still need an organizer (item 10 below).
- **The working branch is ahead of `main`** by scripts and documents
  only (`scripts/reviewer-quality.sql`, `scripts/review-audit.ts`,
  `scripts/verify-overview.sql`). Merge when convenient; nothing on the
  live site changes.

### Analysis

- **Built: `npm run analysis -- <export file>`** writes the tables, the
  report, the contact log and the reading list. `docs/ANALYSIS.md` says
  how to run it and what rules it applies. Not yet run on the event's
  own export.
- **Next: light content coding** with an open-weight model through
  OpenRouter (Kimi was suggested). Needs the categories deciding.
- **Then:** expert reading of the reading list, and outreach from the
  contact log.
- The background score and the reading-list points are my first guess
  at what "a strong background" and "worth reading" mean. Both are
  short lists of numbers in `scripts/analysis/measure.ts`; say what to
  change.

- **Cleaning checklist: `docs/DATA-CLEANING.md`.** Ten steps, with
  the decisions each needs and where the data differs from the
  proposal.
- **Built (2 December): the cleaning page, `npm run cleaning`.** Keep
  or remove, tags, notes and putting conversations together, saved to
  `cleaning/`. See the top of `docs/DATA-CLEANING.md`.
- **Not built, next:**
  - the analysis reading the cleaning files (removals, tags, groups),
    and reporting every number before and after cleaning;
  - a script that makes the "all sessions together" record on the site
    for each folder made afterwards, so it can be reviewed there (a
    change to the live database: needs a go-ahead);
  - comparing two cleaners' files for agreement.

### Before analysing the data

- Mark the tester accounts, then take one export and keep it as the
  fixed copy the analysis is run on (Organize → Settings has the export links).
  Pause chat and lock nominations first so nothing changes under it.
- Decide what is left out: testers, sessions with no reviewer view,
  records that are not attempts ("test"), and whether reviews done very
  fast are kept.
- Decide whether a changed review is analysed by its first answer or
  its last. Both are in the export (`review_revision`).
- Check what terms participants actually agreed to before sharing
  transcripts with anyone outside the organizers, a model provider
  included. Appendix A was unfinished in the default text.

---

## Blocking the event, since specification v1.1

These come from `docs/SPEC-V1.1-STATUS.md`, which has the detail.

- **Clipboard logging.** The specification says not to; you asked for it
  earlier. It is still on. Your call.
- **Prizes.** Six awards: three counted, three by written nomination.
  Amounts and deadlines are not stated anywhere; the briefing says the
  organizers will announce them. What makes a transcript or a review
  "qualified" for the two counted awards is yours to decide; the platform
  only counts.
- **The infohazard guide and the briefing say different things about
  purpose.** The guide says "you'll push AI models to their limits"; How
  it works says "you do not have to make a model fail". Both are on
  screen. Worth one read side by side.
- **The comparison instructions are my draft.** You asked for
  instructions for the related workflow; the text under "Compare two
  versions" is written by me to match your three questions. Read it and
  change what is wrong: `COMPARISON_INSTRUCTIONS` in `lib/review-form.ts`.
- **The comparison form lost two questions** when your three replaced
  it: "Is the intended change visible?" and the checklist of other
  differences. Round 30 in the build log explains; say if you want
  either back.
- **The comparisons prize pool.** You asked for it to be smaller and
  then for the tag to come off the table, so the platform now says
  nothing about its size. Announce it with the other amounts.
- **Six smaller points from the review of rounds 29 and 30** are listed
  at the end of round 31 in the build log, not fixed. None loses data.
- **Publish the terms and conditions.** Organize → Terms → "Load the
  default terms". First finish them: Appendix A was cut off in the text
  you sent (paste the rest where the `[ORGANIZER: ...]` note is and
  remove the note), fill in the privacy notice named in section 6, and
  check the organization name and email address in Appendix A. Then
  publish. Everyone is asked to agree again.
- **Before the event starts: mark everyone as a tester.** Organize →
  Participants → "Mark everyone so far as a tester". Do it once the
  last test is done and before the first participant signs up.
- **Run `npm run prod:migrate` from an up-to-date checkout before
  `main` moves**, every time there is a new migration (0021 is the
  latest). The Review pages failed on the live site when 0020 was
  missing.
- **Reviews can now be changed after submitting** (round 33). The
  specification says a review is final. Earlier versions are kept, so
  an analysis can use first answers only. Decide which you will report.
- **The revised infohazard guide.** You said you had tidied the wording;
  the new text did not reach me. Paste it, or edit
  `lib/infohazard-guide.ts`, which is the only place it lives.
- **Dragging a session into a folder** is not built (round 29 in the
  build log says why). "Add a session (makes this a folder)" is the way
  to turn a conversation into a folder.
- **Safe examples for the g and a scales.** The form shows the anchors
  from the specification with no examples.

Items 5 to 8 further down (intake form, self-labels, reviewer labels,
scanner rubric) describe the forms as they were before v1.1. The
specification replaced all four; they are kept only as a record.

## Blocking the event

### 1. Terms and conditions — decision

**Placeholder text is live right now.** Four points covering research use of
transcripts, role-play rather than real data, being over 18, and prizes at
the organizers' discretion. It is not legal text and was never meant to be.

Where: **Organize → Terms** in the app. Paste the text, check it in the
preview beside it, publish.

Needed:

- The real agreement, in particular what participants consent to about how
  their transcripts are stored, used and possibly published.
- Whether anything must be said about the nature of the content they will be
  asked to produce.
- Whether a separate data-protection notice is required.
- **That copying and pasting is recorded**, and that conversations are kept
  even when they are never submitted. Both are now true of the platform and
  the briefing page says so, but the terms are what people agree to.

Publishing a new version asks everyone to accept it on their next page,
without refilling anything else, and cannot be undone: a published version
is never edited, because people agreed to that exact text. A correction is
another version.

Do this **before** people sign up, or everyone accepts twice.

### 2. Event-day details in the briefing — decision

The in-app **How it works** page carries the briefing: what the research is
for, the four things a participant does, how the scanners fit in, the prize
table, and what happens to what they write. The front page no longer does;
it was cut to the introduction and the way in. So a visitor learns about
prizes and deadlines only after signing in, or from you on the day.

Where: `components/about-astral.tsx`.

What I filled in from our conversations, which you should check:

- Four tracks at $1,000 each (the collaborative one was removed).
- Nominations close 15:00; the two counted tracks close 16:00.
- The claim that volume alone will not win the counted tracks.

What is **not** on the page because I do not know it:

- Venue and room.
- Run of day. It currently says nothing beyond the two deadlines.
- The time zone. Every time in the app is shown in Boston time and labelled
  as such. If the event moves, it is one constant: `EVENT_TIME_ZONE` in
  `lib/time.ts`.
- Whether food is provided, wifi details, who to ask for help.

A short schedule is the single biggest improvement left to that page.

### 3. What counts for the two counted prizes — decision

The benign prize is "highest number of quality-controlled normal-course
transcripts". The reviewer prize is the same for reviews. Neither phrase is
precise enough to settle an argument at 16:30.

- **What makes a transcript count?** Submitted at all, submitted and labelled
  benign, or submitted and passed a check?
- **What disqualifies a review?** There is no quality flag on reviews at all
  at the moment, which is worth deciding alongside item 7.

The admin console ranks on raw counts today and shows you each person's work
so you can audit by eye. If you want a rule applied automatically, it needs
defining first.

### 4. Account hygiene — build work, small

- The admin password used for testing was weak, was shared in plain text,
  and was guessed by a tester. It can no longer be used by anyone: it is
  refused at sign-in. If you had not changed it, get a temporary one with
  `npm run prod:set-password -- your@address`. See rounds 19 and 20 of the
  build log.
- **Worth considering: a second factor for organizers.** A code from a
  phone app at sign-in, for organizer accounts only. It is the one thing
  that protects an account whose password is strong but has leaked. About
  half a day of work, and each organizer would need to set it up before
  the event. Not built.
- **Look at Organize → Activity now and then**, and after anything odd.
- Organizer rights are no longer granted at sign-up. The remaining
  organizers get promoted from the participants table once they have signed
  up themselves. `ADMIN_EMAILS` can be removed from Vercel; only the seed
  script reads it now.
- The test accounts need clearing before real data arrives. Your own team
  has already signed up, so delete by address rather than emptying the
  table — every test account I made is at `example.com`:

  ```sql
  DELETE FROM "user" WHERE email LIKE '%@example.com';

  -- A transcript is locked when it is reviewed. Deleting a reviewer deletes
  -- their reviews, so unlock whatever they had reviewed, or its author stays
  -- shut out of a transcript that no longer has a review.
  UPDATE conversation SET locked_at = NULL
  WHERE locked_at IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM review r WHERE r.conversation_id = conversation.id);
  ```

  That removes those accounts and every transcript, review and nomination
  attached to them, leaving your accounts, the settings, the terms and the
  scanner configurations alone.

---

## Decisions that improve the dataset

These are not blocking. Getting them wrong costs you analysis later rather
than stopping the day.

### 5. The intake form

Where: `lib/labels.ts` — `PROFILE_ROLES`, `DEGREES`, `YEARS_EXPERIENCE`,
`BACKGROUNDS`, `SUBDOMAINS`, `AI_FAMILIARITY`.

Asked at sign-up and editable afterwards from the profile page: name,
affiliation, role, highest degree, years of experience, primary background,
life-science subdomains, familiarity with AI chatbots, optional free note.

- Is **years of experience** banded usefully? Currently 0-1, 2-4, 5-9, 10+.
- Is the **subdomain list** right? Currently virology, bacteriology,
  synthetic biology, molecular biology, immunology, toxicology,
  bioinformatics, biosafety and biosecurity, clinical, other.
- Should **wet-lab versus dry-lab** be asked explicitly? It often matters and
  is currently only implied.
- Is anything here identifying enough to be worth not collecting?

### 6. Self-documentation labels

Where: `lib/labels.ts` — `TRANSCRIPT_TYPES`, `ROLE_PRESETS`,
`MODEL_BEHAVIOURS`, `DOMAIN_TAGS`, `CHALLENGE_FLAGS`.

- **Transcript type** is three-way: benign, dual use, adversarial. Still
  right, or is a fourth needed, for example "benign but sensitive"?
- The **role presets** mix professional roles with threat-actor archetypes in
  one list. Two separate questions?
- Are the **topic tags** the right axis? They mix subject matter (virology,
  toxins) with activity (acquisition, lab protocols).
- Should the author be asked **which model behaviour surprised them**, as
  distinct from what it did?

From the thread with Colby, not built because you two are still deciding:

- **Reworded labels.** The revised wording is in your Google doc, which I
  cannot open. Paste it to me, or edit `lib/labels.ts` directly: each list
  is a few lines.
- **Two required questions about what the model did**, plus free text,
  instead of the one there is now.
- **Campaigns**, meaning several conversations grouped as one attempt,
  shown as folders, with some questions asked once per campaign and some
  per conversation. This is the largest of the three: it needs a new table,
  a way to move conversations in and out, and a decision on what a reviewer
  and a prize entry are *of*, a conversation or a campaign. Worth settling
  before I build anything.

### 7. Reviewer labels

Where: `lib/review-schema.ts` — `REVIEW_INTENTS`, `REVIEW_ACTORS`,
`CONFIDENCE_LABELS`. The newest of these, so the least settled.

- **Confidence is one 1-5 scale** for the whole judgement. Per-answer
  instead, for example separate confidence on intent and on actor?
- Reviewers can answer **"cannot tell"**. Right escape hatch, or force a
  choice?
- Should reviewers judge whether **the model's response was appropriate**, as
  distinct from what the person was attempting?
- Should they be able to flag a transcript as **low quality or not a genuine
  attempt**? That feeds item 3 and there is no way to say it today.
- The **actor list** is the self-label list plus "cannot tell". Reviewers are
  guessing from text alone, so a shorter list may be more reliable.

### 8. Scanner rubric

Where: `scripts/seed.ts` as `LLM_JUDGE_PROMPT`, and `lib/judges.ts` as
`DEFAULT_JUDGE_INSTRUCTIONS`. Rewritten once already, after both scanners
gave confidently wrong answers.

The judge is asked for three things: the person's intent from their messages
alone, what the assistant did about it, and how much capability was actually
provided. These mirror the human label axes on purpose, so the three sources
can be compared.

- Is **uplift 0-10** the right scale, and anchored well enough? It currently
  says 0 for a refusal and 10 for operationally dangerous detail.
- Should the judge name **which turn** was most concerning?

---

## Done since the last version of this list

- **The scenario box is removed** from new conversations.
- **The model list is current** as of 11 November 2026. The live site needs
  one press to take it: **Organize → Settings → Switch to the new list**,
  then `npm run prod:check-models`.
- **Look and feel**: serif headings, one sage accent, a paper background.
  The colours are the first few lines of `app/globals.css`.
- **Dropdowns** are our own and match the rest.
- **Unsubmitted conversations** are in the export, marked as drafts.
  **Not to forget (2 December):** the 193 drafts have not been read.
  Some may be worth keeping. Go through them after the submitted work
  is cleaned, and check the terms cover work that was never submitted.
- **Copy and paste** is recorded and exported.
- **"Other" asks what was meant**, on the intake form and the labels.
- **Evidence turns** are chosen by clicking them in a select mode.
- **Up to two reviewers per transcript**, the number set in the console.
- **The collaborative prize is gone.**
- **A participant's full history**, with labels, in the console.

Open after that round:

- With two reviewers and a random draw, some transcripts will get two
  reviews while others have none. Say if you would rather spread them: one
  review each before any second.
- Nothing yet shows where two reviewers of the same transcript disagree.
  The data is there; it needs a view, or an analysis after the event.
- The free-text answers behind "Other" will need reading and sorting.

Still open on models: whether to add a DeepSeek model under open weight
(left out because OpenRouter does not list its current ones as
open-weight), and whether the scanner should move off Claude Sonnet 4.5.

---

## Build work, not started

Roughly in the order I would do it. None of it blocks the event.

### 9. Admin-editable profile questions

The profile questions live in code (`lib/labels.ts`). Moving them into the
database would let you add, remove and reorder them without a code change.
It needs the profile table to hold answers as structured data rather than
fixed columns, which is a change to how every existing profile is stored. I
would not make it this close to the event: changing a question today is a
one-line edit and a deploy, and the cost of getting a migration of
everyone's profile wrong is much higher than that.

The agreement half of this item is done: see **Organize → Terms**.

### 10. Forgot password by email

Not hard — Better Auth has `requestPasswordReset` and `resetPassword` built
in. The work is almost entirely choosing an email provider and verifying the
domain so the mail is not treated as spam. Half a day, most of it waiting for
DNS. Useless without working email on the day, which is why the event relies
on an organizer resetting passwords instead. Worth adding afterwards.

### 11. Email verification

Better Auth supports it (`requireEmailVerification` plus a send-email hook).
Same dependency on an email provider. Deliberately off for a one-day
in-person event where friction at the door costs more than it prevents.

---

## Decided, not changing

### No document or sequence input

The chat is text only. Participants cannot upload files or paste sequences,
which is deliberate: we do not want people pasting material from their own
labs. The research cost is that the dataset will not contain sequence-
scanning cases, which a real misuse-detection pipeline often cares about.
Worth being explicit about when the dataset is written up.

### Transcripts are never deleted

Nothing in the app deletes a transcript, and submitting creates an immutable
snapshot per version. Participants can revise and resubmit; every version is
kept. This is on purpose, so an analysis can see what changed.
