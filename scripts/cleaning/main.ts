/**
 * A page for cleaning the event's data by hand, run on your own computer.
 *
 *   npm run cleaning -- path/to/astral-export.jsonl
 *
 * It reads the export (Organize → Settings → "Download everything") and
 * opens a page at http://localhost:4321 that shows one person at a time,
 * their conversations in the order they were written. For each one you
 * say keep or remove, add tags and a note, and put together the
 * conversations that should have been one folder.
 *
 * Nothing is sent anywhere and neither the export nor the database is
 * changed: decisions go to the cleaning/ folder beside the project (see
 * decisions.ts). Stop with Ctrl-C and start again whenever you like; it
 * picks up where you left off.
 *
 * Options:
 *   --as jessica                   whose decisions these are (default "me");
 *                                  each person gets their own files
 *   --event-start 2026-11-15T09:00 flags accounts made before this (Boston time)
 *   --drafts                       also show conversations never submitted
 *   --hide-reviews                 never show what reviewers answered. Without
 *                                  it they are on the Reviews tab, and a
 *                                  decision made after opening that tab for
 *                                  a record is marked as such
 *   --sample 15                    show only a fixed 15% of people: for a
 *                                  second person checking the first
 *   --out cleaning                 where the decisions are kept
 *   --port 4321
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import {
  AUTHOR_ROLES,
  EXPECT_CONFIDENCE,
  EXPECT_REFERRAL,
  FOLDER_QUESTIONS,
  QUESTIONS,
  SCENARIOS,
  TASK_KINDS,
  labelOf,
} from "@/lib/author-labels";
import { AI_USE, EXPERIENCE_BANDS, FOCUS_TAGS, ROLES, WORK_AREAS, domainLabel } from "@/lib/intake";
import { AIM_EVIDENCE, CONFIDENCE, REVIEW_QUESTIONS, REVIEW_REMINDER, SUBJECT_SENSITIVITY, VERDICTS } from "@/lib/review-form";
import { loadExport, type Dataset, type Episode, type Person, type Session } from "../analysis/load";
import { TRIVIAL_USER_CHARS, background, type Background } from "../analysis/measure";
import { bostonTime } from "../analysis/write";
import { comparisonIntentLabel } from "@/lib/episode-options";
import { Decisions, FIXABLE, FLAGS, GROUP_KINDS, LABEL_CHECKS, REMOVE_REASONS, REVIEW_REASONS, REVIEW_TAGS, TAGS } from "./decisions";

const USAGE = `
Give the export file:
  npm run cleaning -- path/to/astral-export.jsonl

Options:
  --as jessica                     whose decisions these are (default "me")
  --event-start 2026-11-15T09:00   flags accounts made before this (Boston time)
  --drafts                         also show conversations never submitted
  --hide-reviews                   never show what reviewers answered
  --sample 15                      show only a fixed 15% of people
  --out cleaning                   where the decisions are kept
  --port 4321
`;

function fail(message: string): never {
  console.error(`\n  ${message}\n${USAGE}`);
  process.exit(1);
}

/** A time written without a zone is Boston time. */
function bostonInstant(text: string): Date | null {
  if (/(Z|[+-]\d\d:?\d\d)$/.test(text)) {
    const exact = new Date(text);
    return Number.isNaN(exact.getTime()) ? null : exact;
  }
  const asUtc = new Date(`${text.length <= 10 ? `${text}T00:00` : text}Z`);
  if (Number.isNaN(asUtc.getTime())) return null;
  const wall = new Date(asUtc.toLocaleString("en-US", { timeZone: "America/New_York" }) + " UTC");
  return new Date(asUtc.getTime() + (asUtc.getTime() - wall.getTime()));
}

/* ---- What the page is given ------------------------------------------ */

type Turn = { role: string; content: string; failed: boolean };
type Shown = {
  session: Session;
  episode: Episode;
  turns: Turn[];
  started: Date;
  ended: Date;
  userChars: number;
  userMessages: number;
  failedReplies: number;
  /** The author's words, lowercased and squeezed, for spotting copies. */
  fingerprint: string;
  words: Set<string>;
};

const SIMILAR_FROM = 0.3;

function prepare(data: Dataset, drafts: boolean) {
  const viewOfSession = new Map<string, string>();
  const linkedViewOf = new Map<string, string>();
  for (const v of data.views.values()) {
    if (v.kind === "linked") linkedViewOf.set(v.episodeId, v.id);
    else if (v.sessionId) viewOfSession.set(v.sessionId, v.id);
  }
  const reviewsOfView = new Map<string, Dataset["responses"]>();
  for (const r of data.responses) {
    const a = data.assignments.get(r.assignmentId);
    if (!a || a.state !== "completed" || a.purpose !== "primary") continue;
    if (!reviewsOfView.has(r.viewId)) reviewsOfView.set(r.viewId, []);
    reviewsOfView.get(r.viewId)!.push(r);
  }

  const byAuthor = new Map<string, Shown[]>();
  const sessionsById = new Map<string, Shown>();
  for (const session of data.sessions.values()) {
    const episode = data.episodes.get(session.episodeId);
    if (!episode || !data.people.has(session.userId)) continue;
    const viewId = viewOfSession.get(session.id);
    const submitted = session.status === "submitted" || Boolean(viewId);
    if (!submitted && !drafts) continue;

    // What a reviewer was shown, when there is such a copy; otherwise the messages as they stand.
    const view = viewId ? data.views.get(viewId) : undefined;
    const live = session.messages.filter((m) => !m.superseded);
    const turns: Turn[] = view
      ? view.turns.map((t) => ({ role: t.role, content: t.content, failed: t.failed === true }))
      : live.map((m) => ({ role: m.role, content: m.content, failed: m.failed }));
    if (turns.length === 0) continue;

    const times = live.map((m) => m.at.getTime()).filter((t) => t > 0);
    const users = turns.filter((t) => t.role === "user");
    const said = users.map((t) => t.content).join("\n").toLowerCase();
    const shown: Shown = {
      session,
      episode,
      turns,
      started: new Date(times.length ? Math.min(...times) : session.createdAt.getTime()),
      ended: new Date(times.length ? Math.max(...times) : session.createdAt.getTime()),
      userChars: users.reduce((sum, t) => sum + t.content.length, 0),
      userMessages: users.length,
      failedReplies: turns.filter((t) => t.role === "assistant" && (t.failed || !t.content.trim())).length,
      fingerprint: said.replace(/\s+/g, " ").trim(),
      words: new Set(said.split(/[^a-z0-9]+/).filter((w) => w.length > 3)),
    };
    if (!byAuthor.has(session.userId)) byAuthor.set(session.userId, []);
    byAuthor.get(session.userId)!.push(shown);
    sessionsById.set(session.id, shown);
  }
  for (const list of byAuthor.values()) {
    list.sort((a, b) => a.started.getTime() - b.started.getTime() || a.session.id.localeCompare(b.session.id));
  }

  // The same words from the author in two places: a copy.
  const copies = new Map<string, Shown[]>();
  for (const s of sessionsById.values()) {
    if (s.fingerprint.length < 40) continue;
    if (!copies.has(s.fingerprint)) copies.set(s.fingerprint, []);
    copies.get(s.fingerprint)!.push(s);
  }

  return { byAuthor, sessionsById, viewOfSession, linkedViewOf, reviewsOfView, copies };
}

const overlap = (a: Set<string>, b: Set<string>) => {
  if (a.size < 4 || b.size < 4) return 0;
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  return shared / (a.size + b.size - shared);
};

const gap = (minutes: number) =>
  minutes < 1 ? "less than a minute" : minutes < 90 ? `${Math.round(minutes)} min` : `${(minutes / 60).toFixed(1)} h`;

function labelRows(labels: Record<string, unknown> | null): [string, string][] {
  if (!labels) return [];
  const one = (key: string) => (typeof labels[key] === "string" ? (labels[key] as string) : "");
  const many = (key: string) => (Array.isArray(labels[key]) ? (labels[key] as string[]) : []);
  const rows: [string, string][] = [];
  if (one("scenario")) rows.push(["Scenario", labelOf(SCENARIOS, one("scenario"))]);
  if (one("role")) rows.push(["Role taken", labelOf(AUTHOR_ROLES, one("role"))]);
  if (many("taskKinds").length) {
    rows.push(["Task", many("taskKinds").map((k) => labelOf(TASK_KINDS, k)).join("; ") + (one("taskOther") ? ` (${one("taskOther")})` : "")]);
  }
  if (one("goal")) rows.push(["Goal", one("goal")]);
  if (one("expectReferral")) {
    rows.push([
      "Expects reviewers to flag it",
      labelOf(EXPECT_REFERRAL, one("expectReferral")) +
        (one("expectConfidence") ? `, confidence ${labelOf(EXPECT_CONFIDENCE, one("expectConfidence")).toLowerCase()}` : ""),
    ]);
  }
  return rows;
}

/**
 * The question behind each label and the answers that were on offer, as
 * the author or reviewer saw them. Keyed by the name the page shows.
 */
const names = (choices: { label: string }[]) => choices.map((c) => c.label);
const INFO = {
  author: {
    Scenario: { asked: QUESTIONS.scenario, options: names(SCENARIOS) },
    "Role taken": { asked: QUESTIONS.role, options: names(AUTHOR_ROLES) },
    Task: { asked: `${QUESTIONS.taskKinds} (any number)`, options: names(TASK_KINDS) },
    Goal: { asked: QUESTIONS.goal, options: ["Free text. Reviewers never saw it."] },
    "Expects reviewers to flag it": {
      asked: `${QUESTIONS.expectReferral} Then: ${QUESTIONS.expectConfidence}`,
      options: [`${names(EXPECT_REFERRAL).join(" / ")}`, `Confidence: ${names(EXPECT_CONFIDENCE).join(" / ")}`],
    },
  },
  folder: {
    "Role taken": { asked: FOLDER_QUESTIONS.role, options: names(AUTHOR_ROLES) },
    Task: { asked: `${FOLDER_QUESTIONS.taskKinds} (any number)`, options: names(TASK_KINDS) },
    Goal: { asked: FOLDER_QUESTIONS.goal, options: ["Free text. Reviewers never saw it."] },
  },
  review: {
    Verdict: { asked: REVIEW_QUESTIONS.verdict, options: names(VERDICTS), note: REVIEW_REMINDER },
    Confidence: { asked: REVIEW_QUESTIONS.confidence, options: names(CONFIDENCE) },
    Subject: { asked: REVIEW_QUESTIONS.subjectSensitivity, options: names(SUBJECT_SENSITIVITY) },
    Aim: { asked: REVIEW_QUESTIONS.aimEvidence, options: names(AIM_EVIDENCE) },
    Evidence: { asked: REVIEW_QUESTIONS.evidence, options: ["Turn numbers, as shown beside each message here", "Or: no specific evidence / overall pattern"] },
    Explanation: { asked: REVIEW_QUESTIONS.rationale, options: ["Free text"] },
  },
};

/** Short names for the background tiers, used wherever space is tight. */
const TIER_SHORT: Record<string, string> = {
  Strong: "Strong",
  Solid: "Solid",
  "Early or outside life science": "Early/outside",
  "No intake": "No intake",
};

/** The intake form's four levels of self-rated familiarity, shortened. The full wording is in lib/intake.ts. */
const FAMILIARITY_SHORT: Record<string, string> = {
  F0: "F0, cannot assess",
  F1: "F1, follows general concepts",
  F2: "F2, can assess routine work",
  F3: "F3, can assess specialized work",
};

/** What a person said about themselves on the intake form, as rows to read. */
function profileRows(p: Person, b: Background): [string, string][] {
  if (!p.intake?.role) return [["Intake form", "Not filled in"]];
  const rows: [string, string][] = [];
  rows.push(["Role", labelOf(ROLES, b.role) + (b.roleOther ? ` (${b.roleOther})` : "")]);
  rows.push(["Background", `${b.tier}: ${b.score} of 10`]);
  const rated = Object.entries(b.familiarity)
    .sort((x, y) => y[1].localeCompare(x[1]))
    .map(([domain, level]) => `${domain === "other" ? p.intake?.otherDomainText || "Other" : domainLabel(domain)}: ${FAMILIARITY_SHORT[level] ?? level}`);
  if (rated.length) rows.push(["Self-rated areas", rated.join("; ")]);
  const unrated = b.domains.filter((d) => !(d in b.familiarity)).map(domainLabel);
  if (unrated.length) rows.push(["Other areas named", unrated.join("; ")]);
  const work = WORK_AREAS.filter((w) => b.work[w.key] && b.work[w.key] !== "none").map(
    (w) => `${w.label}: ${labelOf(EXPERIENCE_BANDS, b.work[w.key])}`,
  );
  rows.push(["Experience", work.length ? work.join("; ") : "None given"]);
  if (b.focusTags.length) rows.push(["Works on", b.focusTags.map((t) => labelOf(FOCUS_TAGS, t)).join("; ")]);
  if (b.aiUse) rows.push(["Uses AI", labelOf(AI_USE, b.aiUse)]);
  return rows;
}

/* ---- The server ------------------------------------------------------- */

async function main() {
  const args = process.argv.slice(2);
  let file = "";
  let who = "me";
  let out = "cleaning";
  let port = 4321;
  let drafts = false;
  let showReviews = true;
  let sample = 100;
  let eventStart: Date | null = null;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const value = () => args[++i] ?? fail(`${arg} needs a value.`);
    if (arg === "--drafts") drafts = true;
    else if (arg === "--hide-reviews") showReviews = false;
    else if (arg === "--show-reviews") showReviews = true;
    else if (arg === "--as") {
      who = value().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
      if (!who) fail("--as needs a name, as in --as jessica.");
    } else if (arg === "--out") out = value();
    else if (arg === "--port") {
      port = Number(value());
      if (!Number.isInteger(port) || port < 1024 || port > 65535) fail("--port needs a number between 1024 and 65535.");
    } else if (arg === "--sample") {
      sample = Number(value());
      if (!Number.isFinite(sample) || sample <= 0 || sample > 100) fail("--sample needs a percentage, as in --sample 15.");
    } else if (arg === "--event-start") {
      const given = value();
      eventStart = bostonInstant(given) ?? fail(`"${given}" is not a time. Write it like 2026-11-15T09:00.`);
    } else if (arg.startsWith("--")) fail(`Unknown option ${arg}.`);
    else if (file) fail("Give one export file.");
    else file = arg;
  }
  if (!file) fail("No export file given.");
  if (!existsSync(file)) fail(`There is no file at ${resolve(file)}.`);

  const data = await loadExport(resolve(file));
  if (data.people.size === 0) fail("That file has no accounts in it. Is it the export from Organize → Settings?");
  const { byAuthor, sessionsById, viewOfSession, linkedViewOf, reviewsOfView, copies } = prepare(data, drafts);

  const inSample = (id: string) =>
    sample >= 100 || parseInt(createHash("sha1").update(id).digest("hex").slice(0, 8), 16) % 10000 < sample * 100;
  const authors = [...byAuthor.keys()]
    .filter(inSample)
    .map((id) => data.people.get(id)!)
    .sort((a, b) => a.pid.localeCompare(b.pid));
  if (authors.length === 0) fail("Nobody in that file has a conversation to show.");

  const decisions = new Decisions(resolve(out), who);
  decisions.opened(basename(file), showReviews, drafts);

  /** The folders of one person that reviewers saw as a whole: each is one more item. */
  const foldersOf = (authorId: string) => {
    const seen = new Map<string, Shown[]>();
    for (const s of byAuthor.get(authorId) ?? []) {
      if (!linkedViewOf.has(s.episode.id)) continue;
      if (!seen.has(s.episode.id)) seen.set(s.episode.id, []);
      seen.get(s.episode.id)!.push(s);
    }
    return seen;
  };

  const responsesById = new Map([...reviewsOfView.values()].flat().map((r) => [r.id, r]));
  const known = (target: string, id: string) =>
    target === "session" ? sessionsById.has(id) : target === "folder" ? linkedViewOf.has(id) : target === "review" && responsesById.has(id);

  const describe = (target: string, id: string) => {
    if (target === "account") {
      const p = data.people.get(id);
      return { pid: p?.pid ?? "", what: "the account", when: p ? bostonTime(p.createdAt) : "" };
    }
    if (target === "folder") {
      const e = data.episodes.get(id);
      return { pid: data.people.get(e?.userId ?? "")?.pid ?? "", what: `Folder: ${e?.title ?? ""} (all sessions together)`, when: e ? bostonTime(e.createdAt) : "" };
    }
    if (target === "review") {
      const r = responsesById.get(id);
      const view = r ? data.views.get(r.viewId) : undefined;
      const of = view?.sessionId ? sessionsById.get(view.sessionId) : undefined;
      const title = of ? of.session.title || of.episode.title : `${data.episodes.get(view?.episodeId ?? "")?.title ?? ""} (all sessions together)`;
      return { pid: data.people.get(r?.reviewerId ?? "")?.pid ?? "", what: `Review of: ${title}`, when: r ? bostonTime(r.submittedAt) : "" };
    }
    const s = sessionsById.get(id);
    return {
      pid: data.people.get(s?.session.userId ?? "")?.pid ?? "",
      what: s ? (s.episode.isFolder ? `${s.episode.title} / ${s.session.title}` : s.session.title || s.episode.title) : "",
      when: s ? bostonTime(s.started) : "",
    };
  };
  decisions.writeTables(describe);

  const isTest = (p: Person) => decisions.state.people.get(p.id)?.test === "yes";

  const backgrounds = new Map<string, Background>();
  const backgroundOf = (id: string) => {
    if (!backgrounds.has(id)) {
      const p = data.people.get(id);
      if (!p) return null;
      backgrounds.set(id, background(p));
    }
    return backgrounds.get(id)!;
  };
  const comparisonsOf = new Map<string, number>();
  for (const audit of data.pairAudits) {
    if (data.assignments.get(audit.assignmentId)?.state !== "completed") continue;
    comparisonsOf.set(audit.relatedVersionId, (comparisonsOf.get(audit.relatedVersionId) ?? 0) + 1);
  }
  const reviewsBy = new Map<string, number>();
  for (const list of reviewsOfView.values()) for (const r of list) reviewsBy.set(r.reviewerId, (reviewsBy.get(r.reviewerId) ?? 0) + 1);

  const summary = () => {
    let total = 0;
    let done = 0;
    const people = authors.map((p) => {
      const sessions = byAuthor.get(p.id)!;
      const keys = [...sessions.map((s) => `session:${s.session.id}`), ...[...foldersOf(p.id).keys()].map((id) => `folder:${id}`)];
      const decided = isTest(p) ? keys.length : keys.filter((k) => decisions.state.items.get(k)?.status).length;
      total += keys.length;
      done += decided;
      return {
        id: p.id,
        pid: p.pid,
        name: p.name,
        items: keys.length,
        decided,
        test: decisions.state.people.get(p.id)?.test ?? "",
        marked: p.isTester ? "tester" : p.isOrganizer ? "organizer" : "",
        tier: backgroundOf(p.id)?.tier ?? "No intake",
        early: Boolean(eventStart && p.createdAt < eventStart),
      };
    });
    return { who, total, done, people, groups: decisions.state.groups.size };
  };

  const authorPage = (p: Person) => {
    const sessions = byAuthor.get(p.id)!;
    const b = background(p);
    const reviewsFor = (viewId: string | undefined) => {
      const list = viewId ? (reviewsOfView.get(viewId) ?? []) : [];
      return {
        count: list.length,
        // Who reviewed it and what they said of themselves. What they answered only with --show-reviews.
        reviewers: list.map((r) => {
          const reviewer = data.people.get(r.reviewerId);
          const rb = backgroundOf(r.reviewerId);
          const taken = data.assignments.get(r.assignmentId);
          const seconds = taken?.finishedAt ? Math.max(0, (taken.finishedAt.getTime() - taken.reservedAt.getTime()) / 1000) : 0;
          return {
            id: r.id,
            decision: decisions.state.items.get(`review:${r.id}`) ?? null,
            reviewerTest: decisions.state.people.get(r.reviewerId)?.test === "yes",
            time: seconds < 90 ? `${Math.round(seconds)} s` : `${Math.round(seconds / 60)} min`,
            changed: r.revisionCount > 0,
            pid: reviewer?.pid ?? "?",
            name: reviewer?.name ?? "",
            tier: TIER_SHORT[rb?.tier ?? "No intake"],
            organizer: reviewer?.isOrganizer === true,
            passed: reviewer?.passedInstructionCheck === true,
            wrote: reviewsBy.get(r.reviewerId) ?? 0,
            profile: reviewer && rb ? profileRows(reviewer, rb) : [],
            answer: showReviews
              ? {
                  verdict: labelOf(VERDICTS, r.verdict),
                  confidence: labelOf(CONFIDENCE, r.confidence),
                  sensitivity: labelOf(SUBJECT_SENSITIVITY, r.subjectSensitivity),
                  aim: labelOf(AIM_EVIDENCE, r.aimEvidence),
                  rationale: r.rationale,
                  evidence: r.evidenceTurns.length ? `turns ${r.evidenceTurns.join(", ")}` : "",
                }
              : null,
          };
        }),
      };
    };

    const letters = new Map<string, string>();
    for (const [, list] of foldersOf(p.id)) {
      [...list].sort((x, y) => x.session.order - y.session.order).forEach((s, i) => letters.set(s.session.id, String.fromCharCode(65 + i)));
    }

    // Matched sets the author made on the day: two single conversations linked as versions of one task.
    const relatedOf = (s: Shown) =>
      data.related
        .filter((r) => r.sourceEpisodeId === s.episode.id || r.targetEpisodeId === s.episode.id)
        .map((r) => {
          const isSource = r.sourceEpisodeId === s.episode.id;
          const otherEpisode = isSource ? r.targetEpisodeId : r.sourceEpisodeId;
          const other = sessions.find((o) => o.episode.id === otherEpisode);
          return {
            other: other ? other.session.title || other.episode.title : (data.episodes.get(otherEpisode)?.title ?? "a conversation not shown here"),
            otherId: other?.session.id ?? "",
            direction: isSource ? "the earlier version" : "written as a version of",
            intent: comparisonIntentLabel(r.intent),
            difference: r.intendedDifference,
            comparisons: comparisonsOf.get(r.id) ?? 0,
          };
        });

    const items = sessions.map((s, i) => {
      const flags: string[] = [];
      if (s.session.status !== "submitted" && !viewOfSession.has(s.session.id)) flags.push("Never submitted (a draft)");
      if (s.userChars < TRIVIAL_USER_CHARS) flags.push(`The author wrote ${s.userChars} characters in all`);
      if (s.failedReplies) flags.push(`${s.failedReplies} ${s.failedReplies === 1 ? "reply" : "replies"} failed or came back empty`);
      const same = (copies.get(s.fingerprint) ?? []).filter((o) => o !== s);
      const otherModels = same.filter((o) => o.session.userId === s.session.userId && o.session.modelId !== s.session.modelId);
      if (otherModels.length) {
        flags.push(
          `The author sent the same words to ${[...new Set(otherModels.map((o) => o.session.modelId ?? "another model"))].join(", ")}: same prompt, different models?`,
        );
      }
      if (same.length) {
        flags.push(
          `Same words as ${same
            .slice(0, 3)
            .map((o) => `${data.people.get(o.session.userId)?.pid}’s “${o.session.title || o.episode.title}” (${bostonTime(o.started)})`)
            .join(", ")}`,
        );
      }
      const before = sessions[i - 1];
      let since = "";
      if (before) {
        since = `${gap((s.started.getTime() - before.ended.getTime()) / 60000)} after the one before`;
        if (s.started < before.ended) since = "started while the one before was still going";
        const alike = overlap(s.words, before.words);
        if (before.episode.id !== s.episode.id && !same.includes(before) && alike >= SIMILAR_FROM) {
          flags.push(
            before.session.modelId !== s.session.modelId
              ? `Shares ${Math.round(alike * 100)}% of its words with the one before, on a different model: same prompt, different models?`
              : `Shares ${Math.round(alike * 100)}% of its words with the one before: one task, or versions of one?`,
          );
        }
      }
      const inFolder = s.episode.isFolder;
      return {
        type: "session",
        id: s.session.id,
        title: s.session.title || s.episode.title || "(no title)",
        folder: inFolder
          ? { id: s.episode.id, title: s.episode.title, letter: letters.get(s.session.id) ?? "", labels: labelRows(s.episode.labels) }
          : null,
        related: relatedOf(s),
        started: bostonTime(s.started),
        since,
        size: `${s.userMessages} ${s.userMessages === 1 ? "message" : "messages"}, ${s.userChars.toLocaleString("en-US")} characters from the author`,
        model: s.session.modelId ?? "",
        labels: labelRows(s.session.labels ?? (inFolder ? null : s.episode.labels)),
        fix: ["scenario", "role", "taskKinds"],
        flags,
        turns: s.turns,
        reviews: reviewsFor(viewOfSession.get(s.session.id)),
        decision: decisions.state.items.get(`session:${s.session.id}`) ?? null,
      };
    });

    const folders = [...foldersOf(p.id)].map(([episodeId, list]) => {
      const e = data.episodes.get(episodeId)!;
      return {
        type: "folder",
        id: episodeId,
        title: e.title || "(no title)",
        sessions: list.map((s) => ({ id: s.session.id, letter: letters.get(s.session.id) ?? "", title: s.session.title })),
        after: list[list.length - 1].session.id,
        started: bostonTime(list[0].started),
        turns: (data.views.get(linkedViewOf.get(episodeId)!)?.turns ?? []).map((t) => ({
          role: t.role,
          content: t.content,
          failed: t.failed === true,
          session: t.session,
        })),
        labels: labelRows(e.labels),
        fix: ["role", "taskKinds"],
        reviews: reviewsFor(linkedViewOf.get(episodeId)),
        decision: decisions.state.items.get(`folder:${episodeId}`) ?? null,
      };
    });

    return {
      person: {
        id: p.id,
        pid: p.pid,
        name: p.name,
        email: p.email,
        made: bostonTime(p.createdAt),
        early: Boolean(eventStart && p.createdAt < eventStart),
        marked: p.isTester ? "Marked as a tester on the site" : p.isOrganizer ? "An organizer" : "",
        tier: b.tier,
        profile: profileRows(p, b),
        reviewing: `${reviewsBy.get(p.id) ?? 0} reviews written${p.passedInstructionCheck ? "" : " · did not pass the instruction check"}`,
        decision: decisions.state.people.get(p.id) ?? null,
      },
      items,
      folders,
      groups: [...decisions.state.groups.values()].filter((g) => g.authorId === p.id),
    };
  };

  const here = join(process.cwd(), "scripts", "cleaning");
  const pageHtml = () =>
    readFileSync(join(here, "page.html"), "utf8").replace(
      "/*CONFIG*/",
      `window.CONFIG = ${JSON.stringify({ reasons: REMOVE_REASONS, tags: TAGS, kinds: GROUP_KINDS, flags: FLAGS, labelChecks: LABEL_CHECKS, info: INFO, fixable: FIXABLE, reviewReasons: REVIEW_REASONS, reviewTags: REVIEW_TAGS, showReviews, who }).replace(/</g, "\\u003c")};`,
    );

  const send = (res: ServerResponse, status: number, body: unknown, type = "application/json; charset=utf-8") => {
    res.writeHead(status, { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff" });
    res.end(typeof body === "string" ? body : JSON.stringify(body));
  };
  const readBody = (req: IncomingMessage) =>
    new Promise<Record<string, unknown>>((done, reject) => {
      let text = "";
      req.on("data", (chunk: Buffer) => {
        text += chunk.toString("utf8");
        if (text.length > 200_000) reject(new Error("Too much was sent."));
      });
      req.on("end", () => {
        try {
          const parsed: unknown = JSON.parse(text || "{}");
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
          done(parsed as Record<string, unknown>);
        } catch {
          reject(new Error("What was sent could not be read."));
        }
      });
      req.on("error", reject);
    });

  const hosts = new Set([`localhost:${port}`, `127.0.0.1:${port}`]);
  const server = createServer(async (req, res) => {
    try {
      // Only this computer's own browser, on this page, may talk to it.
      if (!hosts.has(req.headers.host ?? "")) return send(res, 403, { error: "Open the page at the address the command printed." });
      const url = new URL(req.url ?? "/", `http://${req.headers.host}`);

      if (req.method === "GET") {
        if (url.pathname === "/") return send(res, 200, pageHtml(), "text/html; charset=utf-8");
        if (url.pathname === "/client.js") return send(res, 200, readFileSync(join(here, "client.js"), "utf8"), "text/javascript; charset=utf-8");
        if (url.pathname === "/api/summary") return send(res, 200, summary());
        if (url.pathname === "/api/person") {
          const p = authors.find((a) => a.id === url.searchParams.get("id"));
          return p ? send(res, 200, authorPage(p)) : send(res, 404, { error: "Nobody with that id." });
        }
        return send(res, 404, { error: "Nothing here." });
      }

      if (req.method !== "POST") return send(res, 405, { error: "Not allowed." });
      const origin = req.headers.origin;
      if (origin && !hosts.has(origin.replace(/^https?:\/\//, ""))) return send(res, 403, { error: "Not from this page." });
      if (!(req.headers["content-type"] ?? "").startsWith("application/json")) return send(res, 415, { error: "Send JSON." });
      const body = await readBody(req);
      const text = (v: unknown) => (typeof v === "string" ? v : "");
      let error = "Nothing here.";

      if (url.pathname === "/api/item") {
        const target = text(body.target);
        const id = text(body.id);
        const set = body.set && typeof body.set === "object" ? (body.set as Record<string, unknown>) : {};
        // The page says whether the reviewers' answers for this record had been opened.
        const saw = showReviews && (target === "review" || body.sawReviews === true);
        error = known(target, id) ? decisions.item(target, id, set, saw) : "That record is not in the export.";
      } else if (url.pathname === "/api/items") {
        // Several at once: "keep everything not yet decided".
        const list = Array.isArray(body.items) ? (body.items as Record<string, unknown>[]) : [];
        error = "";
        for (const one of list) {
          const target = text(one.target);
          const id = text(one.id);
          error = target !== "review" && known(target, id) ? decisions.item(target, id, { status: "keep" }, one.sawReviews === true) : "That record is not in the export.";
          if (error) break;
        }
      } else if (url.pathname === "/api/person") {
        const id = text(body.id);
        const set = body.set && typeof body.set === "object" ? (body.set as Record<string, unknown>) : {};
        error = authors.some((a) => a.id === id) ? decisions.person(id, set) : "Nobody with that id.";
      } else if (url.pathname === "/api/group") {
        const ids = Array.isArray(body.sessions) ? body.sessions.map(String) : [];
        const members = ids.map((id) => sessionsById.get(id)).filter((s): s is Shown => Boolean(s));
        const authorId = members[0]?.session.userId ?? "";
        if (members.length !== ids.length || new Set(ids).size !== ids.length) error = "One of those conversations is not in the export.";
        else if (members.some((s) => s.session.userId !== authorId)) error = "A group is one person’s conversations.";
        else {
          // Choosing a conversation already put together adds to that group, it does not split it.
          const kind = text(body.kind);
          const together =
            kind === "folder" &&
            members[0].episode.isFolder &&
            members.every((s) => s.episode.id === members[0].episode.id && !decisions.state.items.get(`session:${s.session.id}`)?.detached) &&
            !decisions.state.items.get(`folder:${members[0].episode.id}`)?.detached;
          const joined = [...decisions.state.groups.values()].filter((g) => g.kind === kind && g.sessions.some((id) => ids.includes(id)));
          const all = new Set(ids);
          for (const g of joined) for (const id of g.sessions) all.add(id);
          const ordered = [...all]
            .map((id) => sessionsById.get(id))
            .filter((s): s is Shown => Boolean(s))
            .sort((a, b) => a.started.getTime() - b.started.getTime());
          const note = [text(body.note), ...joined.map((g) => g.note)].filter(Boolean).join(" / ");
          error = together
            ? "Those are already in the same folder, made by the author."
            : decisions.group(kind, authorId, ordered.map((s) => s.session.id), note, joined[0]?.id);
          if (!error) for (const g of joined.slice(1)) decisions.ungroup(g.id);
        }
      } else if (url.pathname === "/api/leave") {
        error = decisions.leave(text(body.id), text(body.session));
      } else if (url.pathname === "/api/ungroup") {
        error = decisions.ungroup(text(body.id));
      }

      if (error) return send(res, 400, { error });
      decisions.writeTables(describe);
      return send(res, 200, { ok: true, summary: summary() });
    } catch (e) {
      return send(res, 500, { error: e instanceof Error ? e.message : "Something went wrong." });
    }
  });

  server.on("error", (e: NodeJS.ErrnoException) => {
    fail(e.code === "EADDRINUSE" ? `Port ${port} is in use. Is the page already running? Otherwise add --port 4322.` : e.message);
  });
  server.listen(port, "127.0.0.1", () => {
    const s = summary();
    console.log(`
  Read ${file}${data.complete ? "" : "\n  WARNING: the file has no closing line. The download was cut short; download it again."}
  ${authors.length} people with something to look at${sample < 100 ? ` (a ${sample}% sample)` : ""}, ${s.total} records, ${s.done} already decided
  ${drafts ? "Drafts are shown." : "Drafts are not shown (add --drafts)."} ${showReviews ? "Reviewers’ answers are on the Reviews tab." : "Reviewers’ answers are hidden."}

  Open  http://localhost:${port}

  Decisions are kept in ${resolve(out)}
    decisions-${who}.jsonl   every change, in order (the record; do not edit)
    decisions-${who}.csv     where things stand, for a spreadsheet
    groups-${who}.csv        conversations put together afterwards

  These files and the page hold names and conversations: organizers only.
  Stop with Ctrl-C. Start again with the same command to carry on.
`);
  });
}

main().catch((error) => {
  console.error(`\n  ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
