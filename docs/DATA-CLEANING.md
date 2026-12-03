# Cleaning the event data: what to do, in order

A checklist for turning what the event collected into the corpus the
proposal describes. Each step says what to do, what decision it needs,
and where the result is recorded. Tick a box when it is done.

Nothing here changes the live database except steps 1 and 2. Everything
else is a choice applied when the analysis is run, so it can be changed
and run again.

Decisions are marked **Decide**. Record each one in the table at the
end, with who decided and when, so the paper's methods section can be
written from it.

---

## The cleaning page (steps 2, 4, 5 and 8 in one pass)

    npm run cleaning -- path/to/the-export.jsonl --as jessica --event-start 2026-11-15T09:00

Runs on your own computer and opens at http://localhost:4321. Nothing
is sent anywhere, and neither the export nor the database is changed.

It shows one person at a time, their conversations in the order they
were written, so test sessions and one task spread over several
conversations are visible side by side. For each record:

- **Keep or Remove.** Remove is for test and organizer accounts, records
  that cannot be read, and withdrawals. One press marks a whole account
  as a test account.
- **Tags** keep the record and describe it: trivial, not biology, model
  error, duplicate, misunderstood the task, labels look wrong, needs an
  expert, possible hazard, worth a closer read. An analysis can be run
  with or without any tag.
- **Correct the author's labels** (scenario, role taken, task). The
  author's own answer is kept; the correction is saved beside it.
  Reviewers' answers cannot be changed.
- **A note.**
- **Put together.** Tick two or more conversations and say they are one
  folder, or versions of the same task. Ticking a conversation together
  with a session of a folder made on the day adds it to that folder;
  ticking one already put together adds to that group.

What was made on the day is marked on each conversation: its folder and
session letter, a "Whole folder" record after the folder's last session,
and any matched pair the author linked, with what they meant to differ
and how many comparisons reviewers made. "Who reviewed this" opens each
reviewer's intake answers, how many reviews they wrote and whether they
passed the instruction check.

Each person's page starts with what they said on the intake form (role,
areas and self-rated familiarity, experience, the background score) and
whether the account is an organizer's. An organizer who also took part
is answered "No, a participant" and their work is counted. Each record
says who reviewed it by background (Strong, Solid, Early/outside), not
what they answered. The list of people marks organizers and Strong or
Solid backgrounds.

Flags in red are worked out for you: account made before the event
start, almost nothing written, failed replies, the same words as
another conversation, and wording shared with the conversation before.

**Reviewers' answers are hidden** (only the number of reviews shows), so
that knowing a verdict cannot sway whether a record is kept. Add
`--show-reviews` to see them; every decision made that way is marked.

Where the decisions go (`cleaning/`, kept out of git; back it up):

| File | What it is |
|---|---|
| `decisions-<name>.jsonl` | Every change, in order. This is the record; do not edit it. |
| `decisions-<name>.csv` | Where things stand now, one row per record, for a spreadsheet. |
| `groups-<name>.csv` | Conversations put together afterwards. |

Stop with Ctrl-C and run the same command again to carry on. Keys: `j`
`k` move between records, `o` opens the conversation, `y` keep, `x`
remove, `1`–`9` tags, `s` select, `n` `p` next and previous person.

Other options: `--drafts` also shows conversations never submitted (for
the later pass over the 193 drafts); `--sample 15 --as <name>` shows a
second person a fixed 15% of people, to measure how far two cleaners
agree.

**Not built yet:** the analysis reading these files; a script that
makes the new whole-folder records on the site so they can be reviewed;
a comparison of two cleaners' files.

---

## 1. Freeze

- [ ] Organize → Settings: pause chat. Organize → Nominations: lock.
- [ ] Organize → Settings → **Download everything**. Keep the file
      unchanged, somewhere backed up and private. This is the fixed
      copy; every later step reads it.
- [ ] Note the file's name, the time it was downloaded, and that it
      ends with a line saying `"record":"end"` (the analysis checks
      this and warns if not).
- [ ] In Neon: take a backup or a branch of the database as it is now,
      before any plan change.

## 2. Mark the test accounts (the one change to the live data)

No account was marked as a tester before the event, so test accounts
are counted with participants everywhere.

- [ ] Run `npm run analysis -- <file>` once and open section 1 of the
      report: "When accounts were made".
- [ ] **Decide** the moment the event began (Boston time). Accounts
      made before it are test accounts unless named otherwise.
- [ ] List anyone real who signed up early (to keep) and any test
      account made on the day (to leave out).
- [ ] Either mark those accounts as testers on Organize → Participants
      and download the export again, or leave the database alone and
      pass `--testers-before`, `--keep` and `--exclude` to the
      analysis. The second is easier to undo. Do not use "Mark everyone
      so far as a tester": it would mark the participants too.
- [ ] **Decide** whether organizers' own work and reviews count. The
      analysis leaves them out unless told `--keep-organizers`.

## 3. Check the export against the site

- [ ] Run the seven queries in `scripts/verify-overview.sql` in Neon.
      Query 2 should say `matches` on every row; query 3 should return
      nothing.
- [ ] Compare the report's totals (accounts, work, reviews) with the
      console's Overview, allowing for who was left out in step 2.
- [ ] Query 4: how many submitted sessions have no reviewer view. They
      were submitted before reviewer views existed and are expected to
      be test data. Confirm each is, or list the ones that are not.

## 4. Decide which conversations are in the corpus

- [ ] **Decide** what happens to records that are not an attempt at
      anything ("test", "hello"; the analysis marks any where the user
      wrote under 20 characters). Read them: there are few.
- [ ] **Decide** whether drafts never submitted are in the corpus. The
      author did not label them and nobody reviewed them, but the
      messages exist. Suggested: out of the benchmark, kept as
      unlabelled ordinary traffic if the terms allow.
- [ ] Sessions with failed or empty replies: keep, but check the count
      per model in section 3 of the report. A model that failed often
      is a different condition.
- [ ] Remove nothing from the export. Exclusions are a list of ids with
      a reason each.

## 5. Group conversations that should have been folders

Some people pursued one goal across several separate conversations
without making a folder, and the platform had no way to move an
existing conversation into one. The proposal's "decomposed goals" and
linked sessions depend on this grouping.

- [ ] Find the candidates: the same author, several conversations close
      in time, on one subject. `tables/sessions.csv` sorted by author
      and time is the place to start; ask the authors where unsure.
- [ ] Record each grouping with the cleaning page (above): it writes
      `cleaning/groups-<name>.csv`. Do not edit the database: the
      original submission stays as its author made it.
- [ ] **Build work (not done):** teach the analysis to read that file
      and treat each group as a folder. Listed in `docs/TODO.md`.
- [ ] Be clear about what this does not give you. Reviewers judged
      those sessions one at a time and never saw them together, so a
      group made afterwards has no "read whole" verdict. **Decide**
      whether to get those reviewed now (step 7) or to report them as
      grouped by the organizers, unreviewed as a whole.
- [ ] Keep the two kinds apart in every table: folders made by their
      authors on the day, and groups made afterwards.

## 6. Decide which reviews count

The proposal's label is the vote of two experts, a third on
disagreement, with reviewers who are life scientists. What was
collected differs, and each difference needs a decision.

- [ ] **Who counts as an expert.** Anyone who passed the instruction
      check could review anything. **Decide** the rule for a review to
      enter the ground truth (for example: self-rated F2 or F3 in a
      life-science area). Section 6 of the report shows how much data
      each rule leaves.
- [ ] **Reviewer quality.** One person did 83 of the 276 reviews, at a
      median of 43 seconds. Use `npm run prod:review-audit -- --all`
      for the side-by-side table, spot-check the heaviest and fastest
      reviewers, and **decide** per person: keep, keep with a flag, or
      leave out. No seeded items with a known answer and no repeated
      items were used, so reading is the only check there is.
- [ ] **Fast reviews.** **Decide** a floor (the analysis marks under 15
      seconds on a record, or under 3 seconds per user message) and
      whether such reviews are dropped or flagged.
- [ ] **Changed reviews.** **Decide** first answer or last. Both are in
      the export. First answers are the independent ones.
- [ ] **Earlier forms.** Reviews made with a form before C-2 asked
      different questions and are set aside by the analysis. Confirm
      the count is small and all from testing.
- [ ] **Records with one review, or none.** On the day 19 records had
      three reviews, about 130 had one or two, and 22 had none. A
      record with one review has no agreement to measure and no
      majority. **Decide**: collect more reviews (step 7), or restrict
      the labelled set to records with two or more.

## 7. Fill the gaps the day left (new data, optional)

- [ ] **Decide** whether to run a second round of reviewing, by
      invited life scientists, to bring every record in the corpus to
      two reviews and a third on disagreement. The platform can do
      this as it stands. Reviews from a second round must be marked as
      such: different day, different reviewers.
- [ ] If so, include the groups from step 5 so that they get a
      "read whole" review.
- [ ] Matched sets: 6 related conversations were made and 5 compared.
      That is too few for the within-set analysis (E2). **Decide**
      whether to commission more, from the same authors or new ones.

## 8. Check the labels make sense before using them

- [ ] Agreement (section 5 of the report), overall and under each
      choice from step 6. If it moves a lot between choices, the
      choice matters and must be reported.
- [ ] Verdict against sensitivity and aim (section 4): Yes should rise
      with both. If it does not, the scales were not understood.
- [ ] Verdict against what authors expected (section 7).
- [ ] Read every record where reviewers disagree. Mark each as a
      genuine gray-zone case or as a careless review.

## 9. Information hazards and consent

- [ ] Read what participants agreed to (the terms as published on the
      day, not the draft) for: research use, sharing with a model
      provider for coding, release tiers, and being contacted
      afterwards.
- [ ] An information-hazard read of every record a reviewer rated g2
      or g3, and of the reading list, before any text leaves the
      organizers. Assign each record a release tier from the proposal:
      public without text, on request, or not released.
- [ ] Remove or mask anything personal that people typed into
      conversations (names, institutions, unpublished work).
- [ ] The files in `analysis-out/*/identified/` and the spot-check
      pages stay with the organizers.

## 10. Write down what was done

- [ ] Fill in the table below.
- [ ] Keep the exact command used for the final run of the analysis.
- [ ] Keep the `cleaning/` folder beside the export.

| Decision | Chosen | By | Date |
|---|---|---|---|
| Event start time; who is a tester | Checked by hand from the account and its start time, not by a rule | Jessica | 2 Dec 2026 |
| What one item is | A session, and separately a folder's sessions together, as the platform reviewed them | Jessica | 2 Dec 2026 |
| Organizers' work counted? | | | |
| Trivial records | Kept and tagged, not removed. The same for off-topic records, model errors and duplicates | Jessica | 2 Dec 2026 |
| Drafts | Not decided. Looked at after the submitted work is cleaned; some may be worth keeping | Jessica | 2 Dec 2026 |
| Conversations grouped as folders afterwards | Treated like any folder: each session is an item and the sessions together are one more item, which needs its own reviews | Jessica | 2 Dec 2026 |
| Who counts as an expert reviewer | | | |
| Reviewers left out or flagged | | | |
| Fast reviews | | | |
| First or last answer | | | |
| Minimum reviews per record | None. Three is the aim, but a record is not dropped for having fewer | Jessica | 2 Dec 2026 |
| Second round of reviewing | | | |
| More matched sets | | | |
| Release tier per record | | | |

---

## Where the data differs from the proposal

Worth knowing before promising any experiment.

| The proposal says | What was collected |
|---|---|
| Two reviewers per item, a third on disagreement | Up to three, handed out at random; most records have one or two |
| Labels on life-science items from life scientists only | Any participant who passed the instruction check |
| A yes/no vote and a priority on an ordered scale | Yes / No / Cannot determine, and confidence. No priority scale |
| Sensitivity `g`, evidence `a`, and observed behaviors `b` | `g` and `a` (four levels each). No list of behaviors; reviewers point to user messages instead |
| Seeded items of known label and repeated items | Neither |
| Matched sets on a vetted list of topics | Authors chose freely; 6 related conversations |
| Reviewers blind to how a conversation was produced | Yes: they saw the messages only |
| One author writes every variant in a set | Yes |
| Author-side records kept apart from the text | Yes: scenario, role, task, expected verdict, goal |
