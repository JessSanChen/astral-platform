/* The cleaning page. Plain browser code: it draws what the local server
   gives it and sends each decision back the moment it is made.

   Three panes. Left: one person's chats, as folders and loose
   conversations, to click, tick and drag. Middle: the chat that is
   open. Right: tabs for the decisions, the reviews and the author. */
(() => {
  const CONFIG = window.CONFIG;
  const $ = (id) => document.getElementById(id);
  const esc = (text) =>
    String(text ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + "s"}`;

  let summary = null;
  let page = null; // the person on screen
  let current = null; // { type: "session" | "folder", id }
  let tab = "decide";
  let ticked = new Set();
  let reviewOpen = new Set(); // reviews unfolded on the Reviews tab
  let reviewShut = new Set(); // a lone review starts unfolded; this remembers it being folded
  let fixOpen = false; // whether "Correct these labels" is unfolded

  // Which records have had their reviews looked at. Kept across reloads,
  // so a decision made afterwards is still marked as made with them seen.
  let saw = new Set();
  try {
    saw = new Set(JSON.parse(localStorage.getItem("cleaning-saw-reviews") || "[]"));
  } catch {}
  const sawNow = (key) => {
    if (saw.has(key)) return;
    saw.add(key);
    try {
      localStorage.setItem("cleaning-saw-reviews", JSON.stringify([...saw]));
    } catch {}
  };

  /* ---- Talking to the server ---------------------------------------- */

  const status = (text, bad) => {
    $("status").textContent = text;
    $("status").className = bad ? "bad" : "";
  };

  async function get(path) {
    const res = await fetch(path);
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Could not load.");
    return res.json();
  }

  async function post(path, body) {
    try {
      const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        // The server understood and said no: say why, plainly.
        status(data.error || "Not saved.", true);
        return false;
      }
      summary = data.summary;
      drawWho();
      status("Saved " + new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }));
      return true;
    } catch (e) {
      status("NOT SAVED: " + e.message + " Is the command still running?", true);
      return false;
    }
  }

  /* ---- Looking things up --------------------------------------------- */

  const blank = { status: "", reason: "", tags: [], detached: false, labelCheck: "", labels: {}, note: "" };
  const decisionOf = (thing) => ({ ...blank, ...(thing.decision || {}) });
  const find = (type, id) => (type === "folder" ? page.folders : page.items).find((i) => i.id === id);
  const now = () => (current ? find(current.type, current.id) : null);
  const isTest = () => Boolean(page.person.decision && page.person.decision.test === "yes");
  const keyOf = (item) => `${item.type}:${item.id}`;
  const SHORT = { matched_set: "versions", model_sweep: "models", duplicate: "dup" };
  const kindName = (id) => (CONFIG.kinds.find((k) => k.id === id) || { label: id }).label;
  const groupsOf = (sessionId, kind) => page.groups.filter((g) => g.sessions.includes(sessionId) && (!kind || g.kind === kind));
  const numberOf = (g) => page.groups.filter((o) => o.kind === g.kind).indexOf(g) + 1;

  /**
   * How the left pane is laid out: each folder made on the day with the
   * chats added to it since, each folder made here, and what is left.
   */
  function layout() {
    // A session the cleaner took out of its folder, or every session of a folder the cleaner undid, is loose.
    const day = page.folders.map((f) => {
      const undone = decisionOf(f).detached;
      return { folder: f, undone, own: undone ? [] : f.sessions.map((s) => s.id).filter((id) => !decisionOf(find("session", id)).detached), added: [], group: null };
    });
    const made = [];
    const placed = new Set(day.flatMap((d) => d.own));
    for (const g of page.groups.filter((g) => g.kind === "folder")) {
      const home = day.find((d) => g.sessions.some((id) => d.own.includes(id)));
      if (home) {
        home.group = g;
        home.added.push(...g.sessions.filter((id) => !placed.has(id)));
      } else made.push(g);
      g.sessions.forEach((id) => placed.add(id));
    }
    // Sessions of a folder that reviewers never saw whole (one session submitted) still sit in it.
    const loose = page.items.filter((i) => !placed.has(i.id));
    return { day, made, loose };
  }

  /* ---- Left: who, and their chats ------------------------------------ */

  function drawWho() {
    $("overall").textContent = `${summary.done} of ${summary.total} records decided · as ${summary.who}`;
    $("meter").style.width = (summary.total ? (100 * summary.done) / summary.total : 0) + "%";
    const only = $("unfinished").checked;
    $("person").innerHTML = summary.people
      .filter((p) => !only || p.decided < p.items || (page && page.person.id === p.id))
      .map((p) => {
        const marks = [p.marked === "organizer" ? "organizer" : "", p.tier === "Strong" || p.tier === "Solid" ? p.tier : "", p.test === "yes" ? "test" : ""]
          .filter(Boolean)
          .join(", ");
        return `<option value="${esc(p.id)}" ${page && page.person.id === p.id ? "selected" : ""}>${p.decided >= p.items ? "✓ " : ""}${esc(p.pid)} · ${esc(p.name || "(no name)")} · ${p.decided}/${p.items}${marks ? " · " + esc(marks) : ""}</option>`;
      })
      .join("");
  }

  function chatRow(item, extra = {}) {
    const d = decisionOf(item);
    const chips = [];
    if (item.type === "session") {
      if (item.related.length) chips.push(`<span class="chip" title="Linked by the author as versions of one task">pair</span>`);
      for (const g of groupsOf(item.id).filter((g) => g.kind !== "folder")) {
        chips.push(`<span class="chip" title="${esc(kindName(g.kind))}">${SHORT[g.kind] || g.kind} ${numberOf(g)}</span>`);
      }
      if (item.flags.length) chips.push(`<span class="chip warn" title="${esc(item.flags.join("\n"))}">⚑ ${item.flags.length}</span>`);
    }
    const isCurrent = current && current.type === item.type && current.id === item.id;
    const title = item.type === "folder" ? "All sessions together" : (item.folder && item.folder.letter ? item.folder.letter + " · " : "") + item.title;
    const sub =
      item.type === "folder"
        ? `Read as one record · ${plural(item.reviews.count, "review")}`
        : `${item.started.replace(/^.*?, \d{4}, /, "")} · ${item.model ? item.model.replace(/^.*\//, "") + " · " : ""}${plural(item.reviews.count, "review")}`;
    return `<div class="chat ${isCurrent ? "current" : ""}" data-type="${item.type}" data-id="${esc(item.id)}" ${item.type === "session" ? 'draggable="true"' : ""}>
      ${item.type === "session" ? `<input type="checkbox" data-tick ${ticked.has(item.id) ? "checked" : ""} title="Tick several to group them">` : `<span class="nobox"></span>`}
      <span class="dot ${isTest() ? "remove" : d.status}" title="${isTest() ? "Test account" : d.status === "keep" ? "Kept" : d.status === "remove" ? "Removed" : "Not decided"}"></span>
      <span class="t"><b title="${esc(title)}">${esc(title)}</b><span>${esc(sub)}</span>${chips.length || extra.marks ? `<span class="marks">${chips.join("")}${extra.marks || ""}</span>` : ""}</span>${extra.button || ""}</div>`;
  }

  function drawLeft() {
    const { day, made, loose } = layout();
    const byId = (id) => page.items.find((i) => i.id === id);
    const takeOut = (groupId, id) => ({ button: `<button class="x" data-leave="${esc(groupId)}" data-session="${esc(id)}" title="Take out of this folder">×</button>` });
    const out = [];
    if (day.length || made.length) out.push(`<div class="sect">Folders</div>`);
    for (const d of day) {
      out.push(`<div class="folder ${d.undone ? "undone" : ""}" ${d.own[0] ? `data-drop="${esc(d.own[0])}"` : ""}>
        <div class="head"><span class="name" title="${esc(d.folder.title)}">${esc(d.folder.title)}</span>${
          d.undone
            ? `<span class="chip">undone by you</span><button class="btn small" data-detach="folder" data-id="${esc(d.folder.id)}" data-to="false">Put back</button>`
            : `<button class="x" data-detach="folder" data-id="${esc(d.folder.id)}" data-to="true" title="Not one task: undo this folder">×</button>`
        }</div>
        ${d.own.map((id) => chatRow(byId(id), { button: `<button class="x" data-detach="session" data-id="${esc(id)}" data-to="true" title="Take out of this folder">×</button>` })).join("")}${d.added.map((id) => chatRow(byId(id), { marks: `<span class="chip">added by you</span>`, ...takeOut(d.group.id, id) })).join("")}${chatRow(d.folder)}</div>`);
    }
    for (const g of made) {
      out.push(`<div class="folder added" data-drop="${esc(g.sessions[0])}">
        <div class="head"><span class="name">New folder ${numberOf(g)}</span><span class="chip">added by you</span><button class="x" data-ungroup="${esc(g.id)}" title="Undo this folder">×</button></div>
        ${g.sessions.map((id) => chatRow(byId(id), takeOut(g.id, id))).join("")}</div>`);
    }
    out.push(`<div class="sect">Conversations</div>`);
    const was = (i) => (i.folder && page.folders.some((f) => f.id === i.folder.id) ? { marks: `<span class="chip" title="Taken out of this folder by you">was in ${esc(i.folder.title)}</span>` } : {});
    out.push(loose.length ? loose.map((i) => chatRow(i, was(i))).join("") : `<p class="empty">None outside a folder.</p>`);
    out.push(`<p class="empty">Drag a chat onto a folder to add it, or onto another chat to group the two.</p>`);
    $("chats").innerHTML = out.join("");
    drawTray();
  }

  function drawTray() {
    const tray = $("tray");
    tray.hidden = ticked.size === 0;
    if (tray.hidden) return;
    tray.innerHTML =
      ticked.size === 1
        ? `<div class="traytitle">1 chat ticked</div><div class="small">Tick another, or drag it onto a folder.</div><div class="stack"><button class="btn ghost" data-clear>Clear</button></div>`
        : `<div class="traytitle">${ticked.size} chats ticked. They are:</div><div class="stack">${CONFIG.kinds
            .map((k) => `<button class="btn" data-make="${k.id}" title="${esc(k.help)}">${esc(k.label)}</button>`)
            .join("")}<button class="btn ghost" data-clear>Clear</button></div>`;
  }

  /* ---- Middle: the chat ---------------------------------------------- */

  function drawMid() {
    const item = now();
    if (!item) {
      $("head").innerHTML = "";
      $("talk").innerHTML = `<p class="muted">Nothing to show.</p>`;
      return;
    }
    const isFolder = item.type === "folder";
    const where = !isFolder && item.folder ? `Folder “${item.folder.title}”, session ${item.folder.letter} · ` : "";
    const meta = isFolder
      ? `Sessions ${item.sessions.map((s) => s.letter).join(", ")} read together, as reviewers saw them · from ${item.started}`
      : `${where}${item.started}${item.since ? " · " + item.since : ""} · ${item.size}${item.model ? " · " + item.model : ""}`;
    const notes = (isFolder ? [] : item.flags.map((f) => `<li class="warn">${esc(f)}</li>`)).concat(
      (isFolder ? [] : item.related).map(
        (r) => `<li>Linked by the author: ${esc(r.direction)} “${esc(r.other)}” · ${esc(r.intent)}${r.difference ? " · meant to differ in: " + esc(r.difference) : ""} · ${plural(r.comparisons, "comparison")} by reviewers</li>`,
      ),
    );
    $("head").innerHTML = `<h2>${esc(isFolder ? item.title + ": all sessions together" : item.title)}</h2><div class="meta">${esc(meta)}</div>${notes.length ? `<ul class="notes">${notes.join("")}</ul>` : ""}`;
    let session = null;
    $("talk").innerHTML = item.turns
      .map((t, i) => {
        let divider = "";
        if (isFolder && t.session !== session) {
          session = t.session;
          const s = item.sessions.find((x) => x.letter === t.session);
          divider = `<div class="divider">Session ${esc(t.session || "?")}${s && s.title ? " · " + esc(s.title) : ""}</div>`;
        }
        return `${divider}<div class="turn ${t.role === "user" ? "user" : "assistant"} ${t.failed ? "failed" : ""}"><div class="whoo">${i + 1} · ${t.role === "user" ? "Author" : "Model"}${t.failed ? " · failed" : ""}</div><div class="text">${esc(t.content) || "<i>(empty)</i>"}</div></div>`;
      })
      .join("");
    $("talk").scrollTop = 0;
  }

  /* ---- Right: the tabs ------------------------------------------------ */

  /** The "i" beside a label: hover or click to see the question that was asked and the answers on offer. */
  const info = (about) =>
    about
      ? `<span class="info" tabindex="0" aria-label="The original question">i<span class="pop"><b>${esc(about.asked)}</b><ul>${about.options.map((o) => `<li>${esc(o)}</li>`).join("")}</ul>${about.note ? `<span class="muted">${esc(about.note)}</span>` : ""}</span></span>`
      : "";
  const labelList = (rows, about = {}) =>
    rows.length ? `<dl class="labels">${rows.map(([k, v]) => `<dt>${esc(k)}${info(about[k])}</dt><dd>${esc(v)}</dd>`).join("")}</dl>` : `<p class="muted small">None given.</p>`;
  /** Choices as rows: a tick box, a name, and what choosing it does. */
  const choiceRows = (list, chosen, attr) =>
    `<div class="opts">${list
      .map((t) => `<label class="opt"><input type="checkbox" ${attr}="${t.id}" ${chosen.includes(t.id) ? "checked" : ""}><span><b>${esc(t.label)}</b>${t.help ? `<span>${esc(t.help)}</span>` : ""}</span></label>`)
      .join("")}</div>`;
  const sec = (title, body) => `<section class="sec"><h3>${esc(title)}</h3>${body}</section>`;
  const options = (list, chosen, first) =>
    (first ? `<option value="">${esc(first)}</option>` : "") + list.map((c) => `<option value="${esc(c.value ?? c.id)}" ${(c.value ?? c.id) === chosen ? "selected" : ""}>${esc(c.label)}</option>`).join("");

  function fixes(item) {
    const made = decisionOf(item).labels || {};
    const said = Object.entries(made)
      .map(([key, value]) => {
        const f = CONFIG.fixable[key];
        const name = (v) => (f.choices.find((c) => c.value === v) || { label: v }).label;
        return `<dt>${esc(f.label)}, corrected</dt><dd>${esc(Array.isArray(value) ? value.map(name).join("; ") : name(value))}</dd>`;
      })
      .join("");
    const fields = item.fix
      .map((key) => {
        const f = CONFIG.fixable[key];
        if (f.many) {
          const chosen = made[key] || [];
          return `<label class="field">${esc(f.label)} should be</label><div class="chips">${f.choices
            .map((c) => `<button class="tagbtn" data-fixmany="${key}" data-value="${esc(c.value)}" aria-pressed="${chosen.includes(c.value)}">${esc(c.label)}</button>`)
            .join("")}</div>`;
        }
        return `<label class="field">${esc(f.label)} should be</label><select data-fix="${key}">${options(f.choices, made[key], "As the author said")}</select>`;
      })
      .join("");
    return `${said ? `<dl class="labels fixed">${said}</dl>` : ""}<details data-fixes ${fixOpen ? "open" : ""}><summary>Correct these labels</summary>${fields}<p class="muted small">The author’s own answer is kept; yours is saved beside it.</p></details>`;
  }

  function belongs(item) {
    const titleOf = (id) => (page.items.find((i) => i.id === id) || {}).title || "?";
    const lines = [];
    if (item.folder) {
      const whole = page.folders.find((f) => f.id === item.folder.id);
      const undone = whole && decisionOf(whole).detached;
      const out = decisionOf(item).detached;
      lines.push(
        undone
          ? `<div class="set"><div class="settitle">Was in the folder “${esc(item.folder.title)}”</div><div class="muted small">You undid that folder. The author’s own grouping is kept on file.</div>
            <div class="row"><button class="btn small" data-detach="folder" data-id="${esc(item.folder.id)}" data-to="false">Put the folder back</button></div></div>`
          : out
            ? `<div class="set"><div class="settitle">Was in the folder “${esc(item.folder.title)}”</div><div class="muted small">You took it out. The author’s own grouping is kept on file.</div>
            <div class="row"><button class="btn small" data-detach="session" data-id="${esc(item.id)}" data-to="false">Put it back</button></div></div>`
            : `<div class="set"><div class="settitle">Folder “${esc(item.folder.title)}”</div><div class="muted small">Made by the author on the day.</div>
            ${whole ? `<div class="row"><button class="btn small" data-detach="session" data-id="${esc(item.id)}" data-to="true">Take this chat out</button><button class="btn small" data-detach="folder" data-id="${esc(item.folder.id)}" data-to="true">Undo the whole folder</button></div>` : ""}</div>`,
      );
    }
    for (const g of groupsOf(item.id)) {
      const others = g.sessions.filter((id) => id !== item.id);
      lines.push(`<div class="set"><div class="settitle">${esc(g.kind === "folder" ? "Folder added by you" : kindName(g.kind))}</div>
        <div class="small">With ${others.map((id) => `<button class="link" data-goto="${esc(id)}">${esc(titleOf(id))}</button>`).join(", ")}</div>
        <div class="row"><button class="btn small" data-leave="${esc(g.id)}" data-session="${esc(item.id)}">Take this chat out</button><button class="btn small" data-ungroup="${esc(g.id)}">Undo the whole set</button></div></div>`);
    }
    if (lines.length === 0) lines.push(`<p class="muted small">Nothing yet.</p>`);
    lines.push(`<p class="muted small">To add this chat to a folder or a set, drag it onto the folder, or onto any chat already in the set.</p>`);
    return lines.join("");
  }

  /** A line under a control that says what it does to the analysis. */
  const effect = (lead, rest) => `<p class="muted small"><b>${esc(lead)}</b>${rest ? " " + esc(rest) : ""}</p>`;

  function decidePanel(item) {
    const d = decisionOf(item);
    const left = page.items.concat(page.folders).filter((i) => !decisionOf(i).status);
    const body =
      sec(
        "Decision",
        `<div class="row">
          <button class="btn grow" data-status="keep" aria-pressed="${d.status === "keep"}">Keep</button>
          <button class="btn grow remove" data-status="remove" aria-pressed="${d.status === "remove"}">Remove</button>
        </div>
        ${d.status === "remove" ? `<label class="field">Why</label><select data-reason>${options(CONFIG.reasons, d.reason)}</select>` : ""}
        ${
          d.status === "remove"
            ? effect("Not used for analysis.", "Its reviews are set aside with it.")
            : d.status === "keep"
              ? effect("Used for analysis.")
              : effect("Not decided.", "Remove is for test accounts, unreadable records and withdrawals.")
        }`,
      ) +
      sec("Tags", `${choiceRows(CONFIG.tags, d.tags, "data-tag")}${effect("Used for analysis.", "A tagged conversation is still kept.")}`) +
      sec("Notes to self", `${choiceRows(CONFIG.flags, d.tags, "data-tag")}${effect("Not used for analysis.")}`) +
      sec(
        item.type === "folder" ? "Author’s labels for the folder" : "Author’s labels",
        labelList(item.labels, item.type === "folder" ? CONFIG.info.folder : CONFIG.info.author) +
          `<div class="seg">${CONFIG.labelChecks
            .map((c) => `<button class="btn grow ${c.id === "wrong" ? "remove" : ""}" data-labelcheck="${c.id}" aria-pressed="${d.labelCheck === c.id}">${esc(c.label)}</button>`)
            .join("")}</div>` +
          (d.labelCheck === "wrong"
            ? effect("Labels not used for analysis", "unless corrected below.")
            : d.labelCheck === "right"
              ? effect("Labels used for analysis,", "marked as checked.")
              : effect("Labels used for analysis,", "marked as not checked.")) +
          fixes(item) +
          (item.type === "session" && item.folder
            ? `<h3 class="sub">Folder “${esc(item.folder.title)}”</h3>${labelList(item.folder.labels, CONFIG.info.folder)}<p class="muted small">To correct these, open “All sessions together”.</p>`
            : ""),
      ) +
      (item.type === "session" ? sec("Grouping", belongs(item)) : "") +
      sec("Note", `<textarea data-note rows="2" placeholder="Optional">${esc(d.note)}</textarea>`);
    return (
      (isTest() ? `<div class="banner">Test account. Everything from it is removed. Change this on the Author tab.</div>` : "") +
      `<div class="${isTest() ? "off" : ""}">${body}</div>` +
      `<section class="sec last"><div class="row"><button class="btn primary" data-nextopen>Next undecided</button>${
        left.length > 1 && !isTest() ? `<button class="btn" data-keeprest>Keep all ${left.length} undecided</button>` : ""
      }</div>
      <p class="muted small">Keys: j and k move between chats · y keep · x remove · Enter next undecided · n and p change person</p></section>`
    );
  }

  function reviewsPanel(item) {
    const list = item.reviews.reviewers;
    if (list.length === 0) return `<section class="sec last"><p class="muted">Nobody reviewed this record.</p></section>`;
    // A removed conversation takes its reviews with it; so does a reviewer marked as a test account.
    const gone = isTest() || decisionOf(item).status === "remove";
    const top = gone
      ? `<div class="banner">${isTest() ? "Test account." : "Conversation removed."} Its reviews are set aside automatically.</div>`
      : CONFIG.showReviews
        ? ""
        : `<div class="hint">Answers are hidden (--hide-reviews).</div>`;
    const single = list.length === 1;
    return (
      top +
      list
        .map((r, i) => {
          const d = decisionOf(r);
          const a = r.answer;
          const aside = gone || r.reviewerTest || d.status === "remove";
          const state = gone || r.reviewerTest ? "Set aside automatically" : d.status === "remove" ? "Set aside" : d.status === "keep" ? "Counted" : "";
          const noted = d.tags.length || d.note ? `<span class="chip">note</span>` : "";
          const rows = a
            ? [["Verdict", a.verdict], ["Confidence", a.confidence], ["Subject", a.sensitivity], ["Aim", a.aim]]
                .concat(a.evidence ? [["Evidence", a.evidence]] : [])
                .concat([["Time taken", r.time + (r.changed ? ", changed after first submitting" : "")]])
            : [];
          const isOpen = reviewOpen.has(r.id) || (single && !reviewShut.has(r.id));
          return `<details class="review ${aside ? "aside" : ""}" data-review="${esc(r.id)}" ${isOpen ? "open" : ""}>
          <summary><span class="dot ${aside ? "remove" : d.status}"></span><span class="rt"><b>${i + 1}. ${a ? esc(a.verdict) : "Review"}</b><span>${esc(r.pid)} · ${esc(r.name || "(no name)")} · ${esc(r.tier)}</span></span>${noted}${state ? `<span class="chip ${aside ? "warn" : ""}">${state}</span>` : ""}</summary>
          <div class="rbody ${gone || r.reviewerTest ? "off" : ""}">
          ${a ? labelList(rows, CONFIG.info.review) + (a.rationale ? `<div class="boxlabel" style="margin-top:8px">Explanation${info(CONFIG.info.review.Explanation)}</div><div class="quote text">${esc(a.rationale)}</div>` : "") : ""}
          <div class="who-box"><div class="boxlabel">Reviewer</div>
            <div class="small"><b>${esc(r.pid)} · ${esc(r.name || "(no name)")}</b></div>
            <div class="small">${esc(r.tier)} background${r.organizer ? " · organizer" : ""} · wrote ${plural(r.wrote, "review")}${r.passed ? "" : " · did not pass the instruction check"}${r.reviewerTest ? " · marked by you as a test account" : ""}</div>
            <details><summary>Intake answers</summary>${labelList(r.profile)}</details></div>
          ${
            CONFIG.showReviews
              ? `<div class="boxlabel">Decision</div>
              <div class="row"><button class="btn grow" data-rstatus="keep" aria-pressed="${d.status === "keep"}">Count it</button><button class="btn grow remove" data-rstatus="remove" aria-pressed="${d.status === "remove"}">Set aside</button></div>
              ${d.status === "remove" ? `<label class="field">Why</label><select data-rreason>${options(CONFIG.reviewReasons, d.reason)}</select>` : ""}
              ${aside ? effect("Response not used for analysis.") : effect("Response used for analysis.")}
              <div class="boxlabel" style="margin-top:12px">Notes to self</div>
              ${choiceRows(CONFIG.reviewTags, d.tags, "data-rtag")}
              ${effect("Not used for analysis.", "The response counts the same either way.")}
              <textarea data-rnote rows="1" placeholder="Note on this review (optional)">${esc(d.note)}</textarea>`
              : ""
          }</div></details>`;
        })
        .join("")
    );
  }

  function authorPanel() {
    const p = page.person;
    const d = p.decision || { test: "", note: "" };
    const pairs = new Set(page.items.flatMap((i) => i.related.map((r) => [i.id, r.otherId].sort().join()))).size;
    const flags = [p.marked, p.early ? "Account made before the event started" : ""].filter(Boolean);
    return (
      sec(
        `${p.pid} · ${p.name || "(no name)"}`,
        labelList([
          ["Email", p.email],
          ["Account made", p.made],
          ["Reviewing", p.reviewing],
          ["Made", `${plural(page.items.length, "conversation")}, ${plural(page.folders.length, "folder")} read whole, ${plural(pairs, "linked pair")}`],
        ]) + (flags.length ? `<ul class="notes">${flags.map((f) => `<li class="warn">${esc(f)}</li>`).join("")}</ul>` : ""),
      ) +
      sec("Intake answers", labelList(p.profile)) +
      sec(
        "Is this a test account?",
        `<div class="row">
          <button class="btn grow remove" data-test="yes" aria-pressed="${d.test === "yes"}">Yes, remove all of it</button>
          <button class="btn grow" data-test="no" aria-pressed="${d.test === "no"}">No, a participant</button>
        </div>${p.marked === "An organizer" ? `<p class="muted small">Organizers are left out unless you answer “No, a participant”.</p>` : ""}`,
      ) +
      `<section class="sec last"><h3>Note about this person</h3><textarea data-pnote rows="2" placeholder="Optional">${esc(d.note)}</textarea></section>`
    );
  }

  function drawPanel() {
    const item = now();
    for (const b of document.querySelectorAll("#tabs button")) {
      b.setAttribute("aria-selected", String(b.dataset.tab === tab));
      if (b.dataset.tab === "reviews" && item) b.textContent = `Reviews (${item.reviews.count})`;
    }
    if (!item) return ($("panel").innerHTML = "");
    if (tab === "reviews" && CONFIG.showReviews && item.reviews.count) sawNow(keyOf(item));
    const top = $("panel").scrollTop;
    $("panel").innerHTML = tab === "decide" ? decidePanel(item) : tab === "reviews" ? reviewsPanel(item) : authorPanel();
    $("panel").scrollTop = top;
  }

  /* ---- Moving about --------------------------------------------------- */

  const rows = () => [...document.querySelectorAll("#chats .chat")].map((r) => ({ type: r.dataset.type, id: r.dataset.id }));

  function open(type, id, keepTab) {
    current = { type, id };
    if (!keepTab && tab === "reviews") tab = "decide";
    drawLeft();
    drawMid();
    $("panel").scrollTop = 0;
    drawPanel();
    const row = document.querySelector("#chats .chat.current");
    if (row) row.scrollIntoView({ block: "nearest" });
  }

  function move(by) {
    const all = rows();
    const at = all.findIndex((r) => current && r.type === current.type && r.id === current.id);
    const to = all[at + by];
    if (to) open(to.type, to.id);
  }

  function nextUndecided() {
    const all = rows();
    const at = all.findIndex((r) => current && r.type === current.type && r.id === current.id);
    const ordered = all.slice(at + 1).concat(all.slice(0, at + 1));
    const to = isTest() ? null : ordered.find((r) => !decisionOf(find(r.type, r.id)).status);
    if (to && !(to.type === current.type && to.id === current.id)) return open(to.type, to.id);
    stepPerson(1, true);
  }

  async function show(id) {
    try {
      page = await get("/api/person?id=" + encodeURIComponent(id));
    } catch (e) {
      return status(e.message, true);
    }
    ticked = new Set();
    tab = "decide";
    location.hash = page.person.pid;
    drawWho();
    drawLeft();
    const all = rows();
    const first = all.find((r) => !decisionOf(find(r.type, r.id)).status) || all[0];
    if (first) open(first.type, first.id);
  }

  async function refresh() {
    page = await get("/api/person?id=" + encodeURIComponent(page.person.id));
    ticked = new Set([...ticked].filter((id) => page.items.some((i) => i.id === id)));
    drawLeft();
    drawPanel();
  }

  function stepPerson(by, unfinishedOnly) {
    const shown = [...$("person").options].map((o) => o.value);
    let at = shown.indexOf(page.person.id) + by;
    if (unfinishedOnly) {
      while (shown[at] && summary.people.find((p) => p.id === shown[at]).decided >= summary.people.find((p) => p.id === shown[at]).items) at += by;
    }
    if (shown[at]) show(shown[at]);
    else status(unfinishedOnly ? "Nothing left undecided after this person." : "No more people that way.");
  }

  /* ---- Decisions ------------------------------------------------------ */

  async function decide(set) {
    const item = now();
    if (!item) return;
    const ok = await post("/api/item", { target: item.type, id: item.id, set, sawReviews: saw.has(keyOf(item)) });
    if (!ok) return;
    item.decision = { ...decisionOf(item), ...set };
    if (item.decision.status !== "remove") item.decision.reason = "";
    if (set.labels) item.decision.labels = Object.fromEntries(Object.entries(set.labels).filter(([, v]) => (Array.isArray(v) ? v.length : v)));
    drawLeft();
    drawPanel();
  }

  function setStatus(to) {
    const d = decisionOf(now());
    if (d.status === to) return decide({ status: "" });
    if (to === "remove") return decide({ status: "remove", reason: page.person.marked || page.person.early ? "test_account" : "other" });
    return decide({ status: "keep" });
  }

  function toggleTag(id) {
    const d = decisionOf(now());
    decide({ tags: d.tags.includes(id) ? d.tags.filter((t) => t !== id) : d.tags.concat(id) });
  }

  async function decideReview(id, set) {
    const item = now();
    const review = item.reviews.reviewers.find((r) => r.id === id);
    if (!(await post("/api/item", { target: "review", id, set }))) return;
    review.decision = { ...decisionOf(review), ...set };
    if (review.decision.status !== "remove") review.decision.reason = "";
    if (!("note" in set)) drawPanel();
  }

  async function group(kind, sessions) {
    hideMenu();
    if (await post("/api/group", { kind, sessions, note: "" })) {
      ticked = new Set();
      await refresh();
    }
  }

  /* ---- The small menu shown when one chat is dropped on another ------- */

  function hideMenu() {
    $("menu").hidden = true;
  }

  function showMenu(x, y, dragged, target) {
    const t = find("session", target);
    const inFolder = t.folder || groupsOf(target, "folder").length;
    const menu = $("menu");
    menu.innerHTML = `<div class="menutitle">${plural(dragged.length, "chat")} dropped on “${esc(t.title)}”</div>
      <button data-menu="folder">${inFolder ? "Add to its folder" : "One task: make a new folder"}</button>
      ${CONFIG.kinds
        .filter((k) => k.id !== "folder")
        .map((k) => {
          const has = groupsOf(target, k.id)[0];
          return `<button data-menu="${k.id}" title="${esc(k.help)}">${has ? `Add to its set: ${esc(k.label.toLowerCase())} (${plural(has.sessions.length, "chat")})` : esc(k.label)}</button>`;
        })
        .join("")}
      <button data-menu="">Cancel</button>`;
    menu.dataset.sessions = JSON.stringify([...dragged, target]);
    menu.hidden = false;
    menu.style.left = Math.min(x, window.innerWidth - 340) + "px";
    menu.style.top = Math.min(y, window.innerHeight - 230) + "px";
  }

  /* ---- Events --------------------------------------------------------- */

  document.addEventListener("click", async (e) => {
    const t = e.target;
    if (!t.closest("#menu")) hideMenu();
    const menu = t.closest("[data-menu]");
    if (menu) return menu.dataset.menu ? group(menu.dataset.menu, JSON.parse($("menu").dataset.sessions)) : hideMenu();

    if (t.matches("input[data-tag], input[data-rtag]")) return; // handled when it changes
    if (t.matches("[data-tick]")) {
      const id = t.closest(".chat").dataset.id;
      if (t.checked) ticked.add(id);
      else ticked.delete(id);
      return drawTray();
    }
    const leave = t.closest("[data-leave]");
    if (leave) {
      if (await post("/api/leave", { id: leave.dataset.leave, session: leave.dataset.session })) await refresh();
      return;
    }
    const detach = t.closest("[data-detach]");
    if (detach) {
      const ok = await post("/api/item", { target: detach.dataset.detach, id: detach.dataset.id, set: { detached: detach.dataset.to === "true" } });
      if (ok) await refresh();
      return;
    }
    const undo = t.closest("[data-ungroup]");
    if (undo) {
      if (await post("/api/ungroup", { id: undo.dataset.ungroup })) await refresh();
      return;
    }
    const chat = t.closest(".chat");
    if (chat) return open(chat.dataset.type, chat.dataset.id);
    const go = t.closest("[data-goto]");
    if (go) return open("session", go.dataset.goto);

    const b = t.closest("button");
    if (!b) return;
    if (b.id === "prev") return stepPerson(-1);
    if (b.id === "next") return stepPerson(1);
    if (b.dataset.tab) {
      tab = b.dataset.tab;
      $("panel").scrollTop = 0;
      return drawPanel();
    }
    if ("clear" in b.dataset) {
      ticked = new Set();
      return drawLeft();
    }
    if (b.dataset.make) return group(b.dataset.make, [...ticked]);
    if (b.dataset.status) return setStatus(b.dataset.status);
    if ("labelcheck" in b.dataset) return decide({ labelCheck: b.dataset.labelcheck });
    if (b.dataset.fixmany) {
      const d = decisionOf(now());
      const had = (d.labels && d.labels[b.dataset.fixmany]) || [];
      const next = had.includes(b.dataset.value) ? had.filter((v) => v !== b.dataset.value) : had.concat(b.dataset.value);
      return decide({ labels: { ...d.labels, [b.dataset.fixmany]: next }, ...(next.length ? { labelCheck: "wrong" } : {}) });
    }
    if ("nextopen" in b.dataset) return nextUndecided();
    if ("keeprest" in b.dataset) {
      const items = page.items
        .concat(page.folders)
        .filter((i) => !decisionOf(i).status)
        .map((i) => ({ target: i.type, id: i.id, sawReviews: saw.has(keyOf(i)) }));
      if (await post("/api/items", { items })) await refresh();
      return;
    }
    if (b.dataset.test) {
      const had = (page.person.decision && page.person.decision.test) || "";
      if (await post("/api/person", { id: page.person.id, set: { test: had === b.dataset.test ? "" : b.dataset.test } })) await refresh();
      return;
    }
    const review = b.closest("[data-review]");
    if (review && b.dataset.rstatus) {
      const d = decisionOf(now().reviews.reviewers.find((r) => r.id === review.dataset.review));
      if (d.status === b.dataset.rstatus) return decideReview(review.dataset.review, { status: "" });
      return decideReview(review.dataset.review, b.dataset.rstatus === "remove" ? { status: "remove", reason: "careless" } : { status: "keep" });
    }
    if (review && b.dataset.rtag) {
      const d = decisionOf(now().reviews.reviewers.find((r) => r.id === review.dataset.review));
      return decideReview(review.dataset.review, { tags: d.tags.includes(b.dataset.rtag) ? d.tags.filter((x) => x !== b.dataset.rtag) : d.tags.concat(b.dataset.rtag) });
    }
  });

  document.addEventListener("change", (e) => {
    const t = e.target;
    if (t.id === "person") return show(t.value);
    if (t.id === "unfinished") return drawWho();
    if ("reason" in t.dataset) return decide({ reason: t.value });
    if (t.dataset.tag) return toggleTag(t.dataset.tag);
    if (t.dataset.rtag) {
      const id = t.closest("[data-review]").dataset.review;
      const had = decisionOf(now().reviews.reviewers.find((r) => r.id === id)).tags;
      return decideReview(id, { tags: t.checked ? [...new Set(had.concat(t.dataset.rtag))] : had.filter((x) => x !== t.dataset.rtag) });
    }
    if (t.dataset.fix) return decide({ labels: { ...decisionOf(now()).labels, [t.dataset.fix]: t.value }, ...(t.value ? { labelCheck: "wrong" } : {}) });
    if ("pnote" in t.dataset) {
      return post("/api/person", { id: page.person.id, set: { note: t.value } }).then((ok) => {
        if (ok) page.person.decision = { test: "", ...(page.person.decision || {}), note: t.value };
      });
    }
    if ("note" in t.dataset) {
      // Saved without redrawing, so the cursor stays where it is.
      const item = now();
      return post("/api/item", { target: item.type, id: item.id, set: { note: t.value }, sawReviews: saw.has(keyOf(item)) }).then((ok) => {
        if (ok) item.decision = { ...decisionOf(item), note: t.value };
      });
    }
    const review = t.closest && t.closest("[data-review]");
    if (review && "rreason" in t.dataset) return decideReview(review.dataset.review, { reason: t.value });
    if (review && "rnote" in t.dataset) return decideReview(review.dataset.review, { note: t.value });
  });

  document.addEventListener(
    "toggle",
    (e) => {
      if (e.target.dataset && "fixes" in e.target.dataset) fixOpen = e.target.open;
      if (e.target.dataset && e.target.dataset.review) {
        const id = e.target.dataset.review;
        (e.target.open ? reviewOpen : reviewShut).add(id);
        (e.target.open ? reviewShut : reviewOpen).delete(id);
      }
    },
    true,
  );

  /* Dragging a chat: onto a folder adds it; onto another chat asks what they are. */
  let dragging = [];
  document.addEventListener("dragstart", (e) => {
    const chat = e.target.closest && e.target.closest('.chat[data-type="session"]');
    if (!chat) return;
    dragging = ticked.has(chat.dataset.id) ? [...ticked] : [chat.dataset.id];
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", chat.dataset.id);
  });
  const target = (e) => {
    if (dragging.length === 0) return null;
    const chat = e.target.closest('.chat[data-type="session"]');
    const folder = e.target.closest(".folder[data-drop]");
    // Over a chat, the chat; over the rest of a folder, the folder.
    if (chat) return dragging.includes(chat.dataset.id) ? null : chat;
    return folder || null;
  };
  document.addEventListener("dragover", (e) => {
    const over = target(e);
    document.querySelectorAll(".over").forEach((el) => el !== over && el.classList.remove("over"));
    if (!over) return;
    e.preventDefault();
    over.classList.add("over");
  });
  document.addEventListener("dragend", () => {
    dragging = [];
    document.querySelectorAll(".over").forEach((el) => el.classList.remove("over"));
  });
  document.addEventListener("drop", (e) => {
    const over = target(e);
    document.querySelectorAll(".over").forEach((el) => el.classList.remove("over"));
    if (!over) return;
    e.preventDefault();
    const moved = dragging;
    dragging = [];
    if (over.matches(".folder")) return group("folder", [...new Set([...moved, over.dataset.drop])]);
    showMenu(e.clientX, e.clientY, moved, over.dataset.id);
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") hideMenu();
    if (!page || e.metaKey || e.ctrlKey || e.altKey) return;
    const typing = /^(TEXTAREA|INPUT|SELECT)$/.test(e.target.tagName) && e.target.type !== "checkbox";
    if (typing) {
      if (e.key === "Escape") e.target.blur();
      return;
    }
    const key = e.key.toLowerCase();
    if (key === "j") move(1);
    else if (key === "k") move(-1);
    else if (key === "n") stepPerson(1);
    else if (key === "p") stepPerson(-1);
    else if (key === "enter") nextUndecided();
    else if (!now()) return;
    else if (key === "y") setStatus("keep");
    else if (key === "x") setStatus("remove");
    else return;
    e.preventDefault();
  });

  // A note being typed is saved when the box is left; leaving the page first would lose it.
  window.addEventListener("beforeunload", () => {
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  });

  /* ---- Start ---------------------------------------------------------- */

  (async () => {
    try {
      summary = await get("/api/summary");
    } catch (e) {
      return status(e.message, true);
    }
    const wanted = decodeURIComponent(location.hash.slice(1));
    const start = summary.people.find((p) => p.pid === wanted) || summary.people.find((p) => p.decided < p.items) || summary.people[0];
    show(start.id);
  })();
})();
