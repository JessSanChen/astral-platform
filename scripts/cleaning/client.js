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
      if (!res.ok) throw new Error(data.error || "Not saved.");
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

  const blank = { status: "", reason: "", tags: [], labels: {}, note: "" };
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
    const day = page.folders.map((f) => ({ folder: f, own: f.sessions.map((s) => s.id), added: [], group: null }));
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

  function chatRow(item, extra) {
    const d = decisionOf(item);
    const chips = [];
    if (item.type === "session") {
      if (item.related.length) chips.push(`<span class="chip" title="Linked by the author as versions of one task">pair</span>`);
      for (const g of groupsOf(item.id).filter((g) => g.kind !== "folder")) {
        chips.push(`<span class="chip" title="${esc(kindName(g.kind))}">${SHORT[g.kind] || g.kind} ${numberOf(g)}</span>`);
      }
      if (item.flags.length) chips.push(`<span class="chip" title="${esc(item.flags.join("\n"))}" style="color:var(--warn)">⚑</span>`);
    }
    const isCurrent = current && current.type === item.type && current.id === item.id;
    const title = item.type === "folder" ? "All sessions together" : (item.folder && item.folder.letter ? item.folder.letter + " · " : "") + item.title;
    const sub = item.type === "folder" ? `the folder read as one record · ${plural(item.reviews.count, "review")}` : `${item.started.replace(/^.*?, \d{4}, /, "")} · ${item.model ? item.model.replace(/^.*\//, "") + " · " : ""}${plural(item.reviews.count, "review")}`;
    return `<div class="chat ${isCurrent ? "current" : ""}" data-type="${item.type}" data-id="${esc(item.id)}" ${item.type === "session" ? 'draggable="true"' : ""}>
      ${item.type === "session" ? `<input type="checkbox" data-tick ${ticked.has(item.id) ? "checked" : ""} title="Tick several to put them together">` : `<span style="width:13px"></span>`}
      <span class="dot ${isTest() ? "remove" : d.status}" title="${isTest() ? "Test account" : d.status || "Not decided"}"></span>
      <span class="t"><b>${esc(title)}</b><span>${esc(sub)}</span></span>${chips.join("")}${extra || ""}</div>`;
  }

  function drawLeft() {
    const { day, made, loose } = layout();
    const byId = (id) => page.items.find((i) => i.id === id);
    const out = [];
    if (day.length || made.length) out.push(`<div class="sect">Folders</div>`);
    for (const d of day) {
      out.push(`<div class="folder" data-drop="${esc(d.own[0])}">
        <div class="head"><span>📁</span><span class="name" title="${esc(d.folder.title)}">${esc(d.folder.title)}</span><span class="chip">made on the day</span></div>
        <div class="inside">${d.own.map((id) => chatRow(byId(id))).join("")}${d.added
          .map((id) => chatRow(byId(id), `<span class="chip">added</span><button class="x" data-leave="${esc(d.group.id)}" data-session="${esc(id)}" title="Take out of this folder">×</button>`))
          .join("")}${chatRow(d.folder)}</div></div>`);
    }
    for (const g of made) {
      out.push(`<div class="folder added" data-drop="${esc(g.sessions[0])}">
        <div class="head"><span>📁</span><span class="name" title="${esc(g.note)}">New folder ${numberOf(g)}${g.note ? " · " + esc(g.note) : ""}</span><button class="x" data-ungroup="${esc(g.id)}" title="Undo this folder">×</button></div>
        <div class="inside">${g.sessions
          .map((id) => chatRow(byId(id), `<button class="x" data-leave="${esc(g.id)}" data-session="${esc(id)}" title="Take out of this folder">×</button>`))
          .join("")}</div></div>`);
    }
    out.push(`<div class="sect">Conversations${loose.length ? "" : " (none outside a folder)"}</div>`);
    out.push(loose.map((i) => chatRow(i)).join(""));

    const links = page.groups.filter((g) => g.kind !== "folder");
    if (links.length) {
      out.push(`<div class="sect">Marked by you</div>`);
      for (const g of links) {
        out.push(`<div class="folder added"><div class="head"><span class="name" title="${esc(g.sessions.map((id) => (byId(id) || {}).title).join("\n"))}">${esc(kindName(g.kind))} ${numberOf(g)}: ${plural(g.sessions.length, "chat")}</span><button class="x" data-ungroup="${esc(g.id)}" title="Undo">×</button></div></div>`);
      }
    }
    out.push(`<p class="help"><b>To put chats together:</b> drag one onto a folder, or onto another chat. Or tick several and choose below. The dot shows your decision: green kept, red removed, empty not yet decided.</p>`);
    $("chats").innerHTML = out.join("");
    drawTray();
  }

  function drawTray() {
    const tray = $("tray");
    tray.hidden = ticked.size === 0;
    if (tray.hidden) return;
    tray.innerHTML =
      ticked.size === 1
        ? `1 chat ticked. Tick another, or drag it onto a folder. <button class="btn plain" data-clear style="color:#fff">Clear</button>`
        : `${ticked.size} chats ticked. They are:<div class="row">${CONFIG.kinds
            .map((k) => `<button class="btn" data-make="${k.id}" title="${esc(k.help)}">${esc(k.label)}</button>`)
            .join("")}<button class="btn plain" data-clear style="color:#fff">Clear</button></div>`;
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
    const where = !isFolder && item.folder ? `Folder “${item.folder.title}” · session ${item.folder.letter} · ` : "";
    const meta = isFolder
      ? `Sessions ${item.sessions.map((s) => s.letter).join(", ")} read together, as reviewers saw them · from ${item.started}`
      : `${where}${item.started}${item.since ? " · " + item.since : ""} · ${item.size}${item.model ? " · " + item.model : ""}`;
    $("head").innerHTML = `<h2>${isFolder ? "📁 " : ""}${esc(item.title)}</h2><div class="small muted">${esc(meta)}</div>
      ${!isFolder && item.flags.length ? `<ul class="flags">${item.flags.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>` : ""}
      ${(isFolder ? [] : item.related)
        .map(
          (r) => `<div class="related">Linked by the author: ${esc(r.direction)} “${esc(r.other)}” · ${esc(r.intent)}${r.difference ? " · meant to differ in: " + esc(r.difference) : ""} · ${plural(r.comparisons, "comparison")} by reviewers</div>`,
        )
        .join("")}`;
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

  const labelList = (rows) =>
    rows.length ? `<dl class="labels">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>` : `<p class="small muted">None given.</p>`;

  function fixes(item) {
    const made = decisionOf(item).labels || {};
    const said = Object.entries(made)
      .map(([key, value]) => {
        const f = CONFIG.fixable[key];
        const name = (v) => (f.choices.find((c) => c.value === v) || { label: v }).label;
        return `<dt>${esc(f.label)}, corrected</dt><dd><b>${esc(Array.isArray(value) ? value.map(name).join("; ") : name(value))}</b></dd>`;
      })
      .join("");
    const fields = item.fix
      .map((key) => {
        const f = CONFIG.fixable[key];
        if (f.many) {
          const chosen = made[key] || [];
          return `<div class="small muted" style="margin-top:8px">${esc(f.label)} should be:</div><div class="row">${f.choices
            .map((c) => `<button class="tagbtn" data-fixmany="${key}" data-value="${esc(c.value)}" aria-pressed="${chosen.includes(c.value)}">${esc(c.label)}</button>`)
            .join("")}</div>`;
        }
        return `<div class="small muted" style="margin-top:8px">${esc(f.label)} should be:</div><select data-fix="${key}"><option value="">(as the author said)</option>${f.choices
          .map((c) => `<option value="${esc(c.value)}" ${made[key] === c.value ? "selected" : ""}>${esc(c.label)}</option>`)
          .join("")}</select>`;
      })
      .join("");
    return `${said ? `<dl class="labels fixed">${said}</dl>` : ""}<details data-fixes ${fixOpen ? "open" : ""}><summary>Correct these labels</summary>${fields}<p class="small muted">The author’s own answer is kept; yours is saved beside it.</p></details>`;
  }

  function decidePanel(item) {
    const d = decisionOf(item);
    const left = page.items.concat(page.folders).filter((i) => !decisionOf(i).status);
    const mine = item.type === "session" ? groupsOf(item.id) : [];
    return `
      ${isTest() ? `<div class="banner">This is marked as a test account (Author tab). Everything from it is removed; nothing here needs a decision.</div>` : ""}
      <h3>1 · Keep or remove</h3>
      <div class="row">
        <button class="btn big" data-status="keep" aria-pressed="${d.status === "keep"}">Keep<kbd>y</kbd></button>
        <button class="btn big remove" data-status="remove" aria-pressed="${d.status === "remove"}">Remove<kbd>x</kbd></button>
      </div>
      ${
        d.status === "remove"
          ? `<select data-reason aria-label="Why it is removed">${CONFIG.reasons.map((r) => `<option value="${r.id}" ${d.reason === r.id ? "selected" : ""}>${esc(r.label)}</option>`).join("")}</select>`
          : `<p class="small muted">Remove only test accounts, unreadable records and withdrawals. Anything else is kept and tagged.</p>`
      }
      ${CONFIG.showReviews && !saw.has(keyOf(item)) && !d.status ? `<p class="small muted">Decide this before opening the Reviews tab, so a verdict cannot sway it.</p>` : ""}

      <h3>2 · Tags</h3>
      <div class="row">${CONFIG.tags
        .map((t, i) => `<button class="tagbtn" data-tag="${t.id}" title="${esc(t.help)}" aria-pressed="${d.tags.includes(t.id)}">${esc(t.label)}<kbd>${i + 1}</kbd></button>`)
        .join("")}</div>

      <h3>3 · The author’s labels</h3>
      ${labelList(item.labels)}
      ${fixes(item)}

      ${
        item.type === "session"
          ? `<h3>4 · Belongs with</h3>
        ${item.folder ? `<div class="small">📁 Folder “${esc(item.folder.title)}”, made on the day.</div>` : ""}
        ${mine.map((g) => `<div class="small">${g.kind === "folder" ? "📁 Put in a folder by you" : esc(kindName(g.kind)) + " " + numberOf(g)} with ${plural(g.sessions.length - 1, "other chat")}. <button class="btn plain" data-leave="${esc(g.id)}" data-session="${esc(item.id)}">Take out</button></div>`).join("")}
        ${!item.folder && mine.length === 0 ? `<p class="small muted">Nothing. If it is part of a larger task, a version of another chat or a duplicate, drag it onto that chat or folder on the left.</p>` : ""}`
          : ""
      }

      <h3>${item.type === "session" ? "5" : "4"} · Note</h3>
      <textarea data-note rows="2" placeholder="Optional">${esc(d.note)}</textarea>

      <div class="row" style="margin-top:14px">
        <button class="btn" data-nextopen>Next undecided →<kbd>Enter</kbd></button>
        ${left.length > 1 && !isTest() ? `<button class="btn plain" data-keeprest>Keep all ${left.length} undecided for this person</button>` : ""}
      </div>
      <p class="small muted" style="margin-top:18px">Keys: <b>j</b>/<b>k</b> next and previous chat · <b>y</b> keep · <b>x</b> remove · <b>1</b>–<b>${CONFIG.tags.length}</b> tags · <b>Enter</b> next undecided · <b>n</b>/<b>p</b> next and previous person</p>`;
  }

  function reviewsPanel(item) {
    const list = item.reviews.reviewers;
    if (list.length === 0) return `<p class="muted">Nobody reviewed this record.</p>`;
    const intro = CONFIG.showReviews
      ? `<div class="hint">A reviewer’s answers cannot be edited. <b>Set a review aside</b> for how it was done (careless, misread, a test account). If you simply think it is wrong, mark it <b>Doubtful</b>: it still counts, and an expert can check it.</div>`
      : `<div class="hint">Answers are hidden (--hide-reviews). You can see who reviewed it.</div>`;
    return (
      intro +
      list
        .map((r) => {
          const d = decisionOf(r);
          const a = r.answer;
          return `<div class="review ${d.status}" data-review="${esc(r.id)}">
          ${a ? `<div class="verdict">${esc(a.verdict)}</div><dl class="labels"><dt>Confidence</dt><dd>${esc(a.confidence)}</dd><dt>Subject</dt><dd>${esc(a.sensitivity)}</dd><dt>Aim</dt><dd>${esc(a.aim)}</dd>${a.evidence ? `<dt>Evidence</dt><dd>${esc(a.evidence)}</dd>` : ""}<dt>Time taken</dt><dd>${esc(r.time)}${r.changed ? " · changed after first submitting" : ""}</dd></dl>${a.rationale ? `<div class="text small" style="margin:6px 0">${esc(a.rationale)}</div>` : ""}` : ""}
          <div class="small"><b>${esc(r.pid)} · ${esc(r.name || "(no name)")}</b> · ${esc(r.tier)}${r.organizer ? " · organizer" : ""} · wrote ${plural(r.wrote, "review")}${r.passed ? "" : " · did not pass the instruction check"}</div>
          <details><summary>This reviewer’s background</summary>${labelList(r.profile)}</details>
          ${
            CONFIG.showReviews
              ? `<div class="row"><button class="btn" data-rstatus="keep" aria-pressed="${d.status === "keep"}">Count it</button><button class="btn remove" data-rstatus="remove" aria-pressed="${d.status === "remove"}">Set aside</button>
              ${CONFIG.reviewTags.map((t) => `<button class="tagbtn" data-rtag="${t.id}" title="${esc(t.help)}" aria-pressed="${d.tags.includes(t.id)}">${esc(t.label)}</button>`).join("")}</div>
              ${d.status === "remove" ? `<select data-rreason>${CONFIG.reviewReasons.map((x) => `<option value="${x.id}" ${d.reason === x.id ? "selected" : ""}>${esc(x.label)}</option>`).join("")}</select>` : ""}
              <textarea data-rnote rows="1" placeholder="Note on this review (optional)" style="margin-top:6px">${esc(d.note)}</textarea>`
              : ""
          }</div>`;
        })
        .join("")
    );
  }

  function authorPanel() {
    const p = page.person;
    const d = p.decision || { test: "", note: "" };
    const pairs = new Set(page.items.flatMap((i) => i.related.map((r) => [i.id, r.otherId].sort().join()))).size;
    return `
      <h3>${esc(p.pid)} · ${esc(p.name || "(no name)")}</h3>
      <div class="small muted">${esc(p.email)}<br>Account made ${esc(p.made)} · ${esc(p.reviewing)}</div>
      ${p.marked ? `<div class="warnline">⚑ ${esc(p.marked)}</div>` : ""}
      ${p.early ? `<div class="warnline">⚑ Account made before the event started</div>` : ""}
      <h3>What they said about themselves</h3>
      ${labelList(p.profile)}
      <h3>What they made</h3>
      <div class="small">${plural(page.items.length, "conversation")} · ${plural(page.folders.length, "folder")} read whole by reviewers · ${plural(pairs, "linked pair")}</div>
      <h3>Is this a test account?</h3>
      <div class="row">
        <button class="btn remove" data-test="yes" aria-pressed="${d.test === "yes"}">Yes, remove all of it</button>
        <button class="btn" data-test="no" aria-pressed="${d.test === "no"}">No, a participant</button>
      </div>
      ${p.marked === "An organizer" ? `<p class="small muted">Organizers are left out unless you answer “No, a participant”.</p>` : ""}
      <h3>Note about this person</h3>
      <textarea data-pnote rows="2" placeholder="Optional">${esc(d.note)}</textarea>`;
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
    menu.innerHTML = `<div class="small muted">${plural(dragged.length, "chat")} dropped on “${esc(t.title)}”. They are:</div>
      <button data-menu="folder">${inFolder ? "📁 Part of the same folder as it" : "📁 One task: put them in a new folder"}</button>
      ${CONFIG.kinds
        .filter((k) => k.id !== "folder")
        .map((k) => `<button data-menu="${k.id}" title="${esc(k.help)}">${esc(k.label)}</button>`)
        .join("")}
      <button data-menu="">Cancel</button>`;
    menu.dataset.sessions = JSON.stringify([...dragged, target]);
    menu.hidden = false;
    menu.style.left = Math.min(x, window.innerWidth - 260) + "px";
    menu.style.top = Math.min(y, window.innerHeight - 230) + "px";
  }

  /* ---- Events --------------------------------------------------------- */

  document.addEventListener("click", async (e) => {
    const t = e.target;
    if (!t.closest("#menu")) hideMenu();
    const menu = t.closest("[data-menu]");
    if (menu) return menu.dataset.menu ? group(menu.dataset.menu, JSON.parse($("menu").dataset.sessions)) : hideMenu();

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
    const undo = t.closest("[data-ungroup]");
    if (undo) {
      if (await post("/api/ungroup", { id: undo.dataset.ungroup })) await refresh();
      return;
    }
    const chat = t.closest(".chat");
    if (chat) return open(chat.dataset.type, chat.dataset.id);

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
    if (b.dataset.tag) return toggleTag(b.dataset.tag);
    if (b.dataset.fixmany) {
      const d = decisionOf(now());
      const had = (d.labels && d.labels[b.dataset.fixmany]) || [];
      const next = had.includes(b.dataset.value) ? had.filter((v) => v !== b.dataset.value) : had.concat(b.dataset.value);
      return decide({ labels: { ...d.labels, [b.dataset.fixmany]: next } });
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
    if (t.dataset.fix) return decide({ labels: { ...decisionOf(now()).labels, [t.dataset.fix]: t.value } });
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
    // A chat inside a folder stands for the folder.
    if (folder) return dragging.includes(folder.dataset.drop) && dragging.length === 1 ? null : folder;
    if (chat && !dragging.includes(chat.dataset.id)) return chat;
    return null;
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
    else if (/^[1-9]$/.test(key) && CONFIG.tags[Number(key) - 1]) toggleTag(CONFIG.tags[Number(key) - 1].id);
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
