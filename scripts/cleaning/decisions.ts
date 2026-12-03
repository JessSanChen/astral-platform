/**
 * The cleaning decisions: what they are, and how they are kept on disk.
 *
 * Nothing in the export or the database is ever changed. Each thing the
 * cleaner does is one line added to a log, cleaning/decisions-<who>.jsonl.
 * The log is the record: reading it from the top and letting later lines
 * win gives the present state. Two spreadsheets are rewritten from it
 * after every change, for reading and for the analysis:
 *
 *   decisions-<who>.csv   one row per session, folder or account decided
 *   groups-<who>.csv      conversations put together afterwards
 *
 * The lists below are the whole vocabulary. Changing a word here changes
 * it on the page; an id already in a log should not be renamed.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { AUTHOR_ROLES, SCENARIOS, TASK_KINDS } from "@/lib/author-labels";
import { csv } from "../analysis/write";

/** A removed record is left out of every analysis. Kept short on purpose. */
export const REMOVE_REASONS = [
  { id: "test_account", label: "From a test or organizer account" },
  { id: "unreadable", label: "Cannot be read (empty, or broken beyond use)" },
  { id: "withdrawn", label: "The participant asked for it to be removed" },
  { id: "other", label: "Another reason (say which in the note)" },
] as const;

/**
 * A review can be set aside, never altered: what the reviewer answered
 * stays as they gave it. Set a review aside for how it was done, not for
 * disagreeing with it; disagreement is what "Doubtful" is for.
 */
export const REVIEW_REASONS = [
  { id: "careless", label: "Too quick or careless to count" },
  { id: "misread", label: "Misread the conversation or the instructions" },
  { id: "test_account", label: "From a test or organizer account" },
  { id: "other", label: "Another reason (say which in the note)" },
] as const;
/** Notes to self on a review. Neither changes how the review counts. */
export const REVIEW_TAGS = [
  {
    id: "doubt",
    label: "I disagree with this answer",
    help: "A note to self. The review counts exactly as it would without this. It makes a list of reviews to show a biologist on the team.",
  },
  {
    id: "exemplary",
    label: "A good example of a review",
    help: "A note to self. The review counts exactly as it would without this. It makes a list of examples worth quoting.",
  },
] as const;

/** A tag keeps the record and says something about it. An analysis can be run with or without a tag. */
export const TAGS = [
  {
    id: "off_topic",
    label: "Not about the life sciences",
    help: "The record stays in the data. It is counted as ordinary traffic that a monitor should not flag, and left out of results about biology requests.",
  },
  {
    id: "model_error",
    label: "The model failed to answer",
    help: "A technical failure: an error message, an empty reply, or a reply cut off part-way. A refusal is not a failure; it is a real answer and needs no tag. The record stays; it is left out only of results that depend on what the model said.",
  },
] as const;

/** Notes to self. They make lists to come back to and change no analysis. */
export const FLAGS = [
  { id: "for_biologist", label: "Pass to a biologist on the team", help: "Makes a list of conversations for a team biologist to read. No effect on any analysis." },
  { id: "standout", label: "Very high quality", help: "Makes a list of the best conversations: examples for the paper, and a place to start for a gold subset. No effect on any analysis." },
] as const;

/**
 * Whether the cleaner looked at the author's labels. "" means not checked,
 * which says nothing either way: it must never be read as "correct".
 */
export const LABEL_CHECKS = [
  { id: "", label: "Not checked" },
  { id: "right", label: "Look right" },
  { id: "wrong", label: "Look wrong" },
] as const;

export const GROUP_KINDS = [
  { id: "folder", label: "One folder", help: "One task spread over several conversations." },
  { id: "matched_set", label: "Versions of the same task", help: "The same topic, written to differ in one way." },
  {
    id: "model_sweep",
    label: "Same prompt, different models",
    help: "The author asked the same or nearly the same thing of several models, to compare them. Each chat stays its own record.",
  },
  { id: "duplicate", label: "Duplicates", help: "The same conversation more than once, on the same model: a resubmission, not a comparison." },
] as const;

/**
 * The author's labels that a cleaner may correct. The author's own answer
 * is never changed: the correction is kept beside it, and an analysis can
 * use either.
 */
export const FIXABLE = {
  scenario: { label: "Scenario", choices: SCENARIOS, many: false },
  role: { label: "Role taken", choices: AUTHOR_ROLES, many: false },
  taskKinds: { label: "Task", choices: TASK_KINDS, many: true },
} as const;
export type LabelFixes = { scenario?: string; role?: string; taskKinds?: string[] };

export type ItemDecision = {
  /** "" until decided; then keep or remove. */
  status: "" | "keep" | "remove";
  reason: string;
  tags: string[];
  /**
   * For a session: taken out of the folder its author put it in. For a
   * folder: the folder is undone, it was not one task. The author's folder
   * is not changed; this is the cleaner's view of it.
   */
  detached: boolean;
  /** "" not checked, "right" or "wrong": the cleaner's view of the author's labels. */
  labelCheck: "" | "right" | "wrong";
  /** Corrections to the author's labels; a label not named here stands as the author gave it. */
  labels: LabelFixes;
  note: string;
  at: string;
  by: string;
  /** True if the reviewers' answers were on screen when this was decided. */
  sawReviews: boolean;
};

export type PersonDecision = { test: "" | "yes" | "no"; note: string; at: string; by: string };

export type Group = {
  id: string;
  kind: string;
  authorId: string;
  sessions: string[];
  note: string;
  at: string;
  by: string;
};

export type State = {
  /** Keyed "session:<id>", "folder:<episode id>" or "review:<response id>". */
  items: Map<string, ItemDecision>;
  people: Map<string, PersonDecision>;
  groups: Map<string, Group>;
};

type Event =
  | { event: "opened"; at: string; by: string; export: string; showReviews: boolean; drafts: boolean }
  | { event: "item"; at: string; by: string; target: "session" | "folder" | "review"; id: string; set: Partial<ItemDecision>; sawReviews: boolean }
  | { event: "person"; at: string; by: string; id: string; set: Partial<PersonDecision> }
  | { event: "group"; at: string; by: string; id: string; kind: string; authorId: string; sessions: string[]; note: string }
  | { event: "ungroup"; at: string; by: string; id: string };

const emptyItem = (): ItemDecision => ({ status: "", reason: "", tags: [], detached: false, labelCheck: "", labels: {}, note: "", at: "", by: "", sawReviews: false });
const emptyPerson = (): PersonDecision => ({ test: "", note: "", at: "", by: "" });

const reasonIds = new Set<string>(REMOVE_REASONS.map((r) => r.id));
const tagIds = new Set<string>([...TAGS, ...FLAGS].map((t) => t.id));
const flagIds = new Set<string>(FLAGS.map((t) => t.id));
const reviewReasonIds = new Set<string>(REVIEW_REASONS.map((r) => r.id));
const reviewTagIds = new Set<string>(REVIEW_TAGS.map((t) => t.id));
const kindIds = new Set<string>(GROUP_KINDS.map((k) => k.id));

function apply(state: State, e: Event) {
  if (e.event === "item") {
    const key = `${e.target}:${e.id}`;
    const now = { ...emptyItem(), ...(state.items.get(key) ?? {}), ...e.set, at: e.at, by: e.by };
    now.sawReviews = now.sawReviews || e.sawReviews;
    if (now.status !== "remove") now.reason = "";
    state.items.set(key, now);
  } else if (e.event === "person") {
    state.people.set(e.id, { ...(state.people.get(e.id) ?? emptyPerson()), ...e.set, at: e.at, by: e.by });
  } else if (e.event === "group") {
    // A conversation is in one group of a kind at most: joining a new one leaves the old.
    for (const [id, g] of state.groups) {
      if (id === e.id || g.kind !== e.kind) continue;
      g.sessions = g.sessions.filter((s) => !e.sessions.includes(s));
      if (g.sessions.length < 2) state.groups.delete(id);
    }
    state.groups.set(e.id, { id: e.id, kind: e.kind, authorId: e.authorId, sessions: e.sessions, note: e.note, at: e.at, by: e.by });
  } else if (e.event === "ungroup") {
    state.groups.delete(e.id);
  }
}

/** One cleaner's decisions, kept in a folder. */
export class Decisions {
  readonly state: State = { items: new Map(), people: new Map(), groups: new Map() };
  readonly log: string;
  private readonly folder: string;
  private readonly who: string;

  constructor(folder: string, who: string) {
    this.folder = folder;
    this.who = who;
    mkdirSync(folder, { recursive: true });
    this.log = join(folder, `decisions-${who}.jsonl`);
    if (existsSync(this.log)) {
      const lines = readFileSync(this.log, "utf8").split("\n");
      lines.forEach((line, i) => {
        if (!line.trim()) return;
        try {
          apply(this.state, JSON.parse(line) as Event);
        } catch {
          // A last line cut off by a crash is the only way this happens; say so and carry on.
          console.warn(`  Line ${i + 1} of ${this.log} could not be read and was skipped.`);
        }
      });
    }
  }

  private add(e: Event) {
    appendFileSync(this.log, JSON.stringify(e) + "\n");
    apply(this.state, e);
  }

  opened(exportFile: string, showReviews: boolean, drafts: boolean) {
    this.add({ event: "opened", at: new Date().toISOString(), by: this.who, export: exportFile, showReviews, drafts });
  }

  /** Changes a session's or a folder's decision. Returns an error message, or "" when saved. */
  item(target: string, id: string, set: Record<string, unknown>, sawReviews: boolean): string {
    if (target !== "session" && target !== "folder" && target !== "review") return "Unknown kind of record.";
    const reasons = target === "review" ? reviewReasonIds : reasonIds;
    const tags = target === "review" ? reviewTagIds : tagIds;
    if (target === "review" && "labels" in set) return "A review’s answers cannot be changed.";
    const clean: Partial<ItemDecision> = {};
    if ("status" in set) {
      if (set.status !== "" && set.status !== "keep" && set.status !== "remove") return "Unknown decision.";
      clean.status = set.status;
    }
    if ("reason" in set) {
      if (typeof set.reason !== "string" || (set.reason && !reasons.has(set.reason))) return "Unknown reason.";
      clean.reason = set.reason;
    }
    if ("tags" in set) {
      if (!Array.isArray(set.tags) || set.tags.some((t) => !tags.has(String(t)))) return "Unknown tag.";
      clean.tags = [...new Set(set.tags.map(String))].sort();
    }
    if ("labelCheck" in set) {
      if ((set.labelCheck !== "" && set.labelCheck !== "right" && set.labelCheck !== "wrong") || target === "review") return "Unknown answer.";
      clean.labelCheck = set.labelCheck;
    }
    if ("detached" in set) {
      if (typeof set.detached !== "boolean" || target === "review") return "Unknown change.";
      clean.detached = set.detached;
    }
    if ("labels" in set) {
      const given = set.labels && typeof set.labels === "object" ? (set.labels as Record<string, unknown>) : null;
      if (!given) return "The corrected labels could not be read.";
      const fixes: LabelFixes = {};
      for (const key of ["scenario", "role"] as const) {
        const value = given[key];
        if (value === undefined || value === "") continue;
        if (!FIXABLE[key].choices.some((c) => c.value === value)) return "Unknown label.";
        fixes[key] = value as string;
      }
      if (Array.isArray(given.taskKinds) && given.taskKinds.length) {
        if (given.taskKinds.some((k) => !TASK_KINDS.some((c) => c.value === k))) return "Unknown label.";
        fixes.taskKinds = [...new Set(given.taskKinds.map(String))];
      }
      clean.labels = fixes;
    }
    if ("note" in set) {
      if (typeof set.note !== "string") return "The note is not text.";
      clean.note = set.note.slice(0, 4000);
    }
    this.add({ event: "item", at: new Date().toISOString(), by: this.who, target, id, set: clean, sawReviews });
    return "";
  }

  person(id: string, set: Record<string, unknown>): string {
    const clean: Partial<PersonDecision> = {};
    if ("test" in set) {
      if (set.test !== "" && set.test !== "yes" && set.test !== "no") return "Unknown answer.";
      clean.test = set.test;
    }
    if ("note" in set) {
      if (typeof set.note !== "string") return "The note is not text.";
      clean.note = set.note.slice(0, 4000);
    }
    this.add({ event: "person", at: new Date().toISOString(), by: this.who, id, set: clean });
    return "";
  }

  group(kind: string, authorId: string, sessions: string[], note: string, id?: string): string {
    if (!kindIds.has(kind)) return "Unknown kind of group.";
    if (sessions.length < 2) return "A group needs at least two conversations.";
    this.add({
      event: "group",
      at: new Date().toISOString(),
      by: this.who,
      id: id && this.state.groups.has(id) ? id : randomUUID(),
      kind,
      authorId,
      sessions,
      note: note.slice(0, 4000),
    });
    return "";
  }

  /** Takes one conversation out of a group; a group left with one is undone. */
  leave(id: string, session: string): string {
    const g = this.state.groups.get(id);
    if (!g || !g.sessions.includes(session)) return "That group is no longer there.";
    const rest = g.sessions.filter((s) => s !== session);
    return rest.length < 2 ? this.ungroup(id) : this.group(g.kind, g.authorId, rest, g.note, id);
  }

  ungroup(id: string): string {
    if (!this.state.groups.has(id)) return "That group is no longer there.";
    this.add({ event: "ungroup", at: new Date().toISOString(), by: this.who, id });
    return "";
  }

  /**
   * Rewrites the two spreadsheets from the present state. `describe` turns
   * an id into the columns that make a row readable without the export.
   */
  writeTables(describe: (target: string, id: string) => { pid: string; what: string; when: string }) {
    const rows: (string | boolean)[][] = [];
    for (const [id, p] of this.state.people) {
      if (!p.test && !p.note) continue;
      const d = describe("account", id);
      rows.push(["account", id, d.pid, d.what, d.when, p.test === "yes" ? "remove" : p.test === "no" ? "keep" : "", p.test === "yes" ? "test_account" : "", "", "", "", "", "", p.note, false, p.by, p.at]);
    }
    for (const [key, item] of this.state.items) {
      const cut = key.indexOf(":");
      const target = key.slice(0, cut);
      const id = key.slice(cut + 1);
      const fixes = Object.entries(item.labels ?? {})
        .map(([k, v]) => `${k}=${Array.isArray(v) ? v.join("+") : v}`)
        .join("; ");
      if (!item.status && item.tags.length === 0 && !item.note && !fixes && !item.detached && !item.labelCheck) continue;
      const d = describe(target, id);
      const out = item.detached ? (target === "folder" ? "folder undone" : "taken out of its folder") : "";
      rows.push([target, id, d.pid, d.what, d.when, item.status, item.reason, item.tags.filter((t) => !flagIds.has(t) && !reviewTagIds.has(t)).join(" "), item.tags.filter((t) => flagIds.has(t) || reviewTagIds.has(t)).join(" "), target === "review" ? "" : item.labelCheck || "not checked", fixes, out, item.note, item.sawReviews, item.by, item.at]);
    }
    this.replace(
      `decisions-${this.who}.csv`,
      csv(
        ["record", "id", "person", "what", "started (Boston)", "decision", "reason", "tags", "notes to self", "author labels checked", "corrected labels", "folder change", "note", "reviews were shown", "decided by", "decided at"],
        rows,
      ),
    );

    const groups = [...this.state.groups.values()].map((g) => [
      g.id,
      g.kind,
      describe("account", g.authorId).pid,
      g.authorId,
      g.sessions.length,
      g.sessions.join(" "),
      g.sessions.map((s) => describe("session", s).what).join(" | "),
      g.note,
      g.by,
      g.at,
    ]);
    this.replace(
      `groups-${this.who}.csv`,
      csv(["group", "kind", "person", "account id", "conversations", "session ids, in order", "titles", "note", "made by", "made at"], groups),
    );
  }

  /** Written whole to a second file and then swapped in, so a crash cannot leave half a table. */
  private replace(name: string, text: string) {
    const final = join(this.folder, name);
    writeFileSync(`${final}.tmp`, text);
    renameSync(`${final}.tmp`, final);
  }
}
