/* The cleaning page. Plain browser code: it draws what the local server
   gives it and sends each decision back the moment it is made. */
(() => {
  const CONFIG = window.CONFIG;
  const $ = (id) => document.getElementById(id);
  const esc = (text) =>
    String(text ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  let summary = null;
  let page = null; // the person on screen
  let focus = 0; // which card the keys act on
  let selected = new Set();
  let open = new Set(); // transcripts left open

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
      drawPeople();
      status("Saved " + new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }));
      return true;
    } catch (e) {
      status("NOT SAVED: " + e.message + " Is the command still running?", true);
      return false;
    }
  }

  /* ---- The list of people ------------------------------------------- */

  function drawPeople() {
    $("overall").textContent = `${summary.done} of ${summary.total} records decided · ${summary.groups} put together · as ${summary.who}`;
    $("meter").style.width = (summary.total ? (100 * summary.done) / summary.total : 0) + "%";
    const only = $("unfinished").checked;
    $("people").innerHTML = summary.people
      .filter((p) => !only || p.decided < p.items || (page && page.person.id === p.id))
      .map((p) => {
        const classes = [p.decided >= p.items ? "done" : "", p.test === "yes" || p.marked || p.early ? "flagged" : ""].join(" ");
        return `<li><button class="${classes}" data-person="${esc(p.id)}" aria-current="${page && page.person.id === p.id}">
          <span class="pid">${esc(p.pid)}</span><span class="name">${esc(p.name || "(no name)")}</span>
          ${p.marked === "organizer" ? `<span class="mark">org</span>` : ""}${p.tier === "Strong" || p.tier === "Solid" ? `<span class="mark tier">${esc(p.tier)}</span>` : ""}
          <span class="count">${p.decided}/${p.items}</span></button></li>`;
      })
      .join("");
  }

  /* ---- One person ---------------------------------------------------- */

  const cards = () => [...document.querySelectorAll("main .card")];
  const isTest = () => page.person.decision && page.person.decision.test === "yes";
  const decisionOf = (item) => ({ status: "", reason: "", tags: [], labels: {}, note: "", ...(item.decision || {}) });
  const find = (type, id) => (type === "folder" ? page.folders : page.items).find((i) => i.id === id);

  function groupBadges(sessionId) {
    return page.groups
      .filter((g) => g.sessions.includes(sessionId))
      .map((g) => {
        const kind = CONFIG.kinds.find((k) => k.id === g.kind);
        return `<span class="badge added">Put together: ${esc(kind ? kind.label.toLowerCase() : g.kind)} ${page.groups.indexOf(g) + 1}</span>`;
      })
      .join("");
  }

  function controls(item) {
    const d = decisionOf(item);
    const reasons =
      d.status === "remove"
        ? `<select data-act="reason" aria-label="Why it is removed">${CONFIG.reasons
            .map((r) => `<option value="${r.id}" ${d.reason === r.id ? "selected" : ""}>${esc(r.label)}</option>`)
            .join("")}</select>`
        : "";
    return `
      <div class="tags">${CONFIG.tags
        .map(
          (t, i) =>
            `<button class="tagbtn" data-act="tag" data-tag="${t.id}" title="${esc(t.help)}" aria-pressed="${d.tags.includes(t.id)}">${esc(t.label)}<kbd>${i + 1}</kbd></button>`,
        )
        .join("")}</div>
      <textarea data-act="note" rows="1" placeholder="Note (optional)">${esc(d.note)}</textarea>
      <div class="row">
        <button class="btn" data-act="keep" aria-pressed="${d.status === "keep"}">Keep<kbd>y</kbd></button>
        <button class="btn remove" data-act="remove" aria-pressed="${d.status === "remove"}">Remove<kbd>x</kbd></button>
        ${reasons}
        ${item.type === "session" ? `<label class="small"><input type="checkbox" data-act="select" ${selected.has(item.id) ? "checked" : ""}> Select to put together<kbd>s</kbd></label>` : ""}
      </div>`;
  }

  function reviewsBlock(reviews) {
    const count = `${reviews.count} ${reviews.count === 1 ? "review" : "reviews"}`;
    return reviews.reviewers.length ? `${count} (by ${reviews.reviewers.map((r) => esc(r.tier)).join(", ")})` : count;
  }

  function answers(reviews) {
    if (reviews.reviewers.length === 0) return "";
    return `<details><summary>Who reviewed this${CONFIG.showReviews ? ", and what they answered" : ""} (${reviews.reviewers.length})</summary>${reviews.reviewers
      .map((r) => {
        const a = r.answer;
        return `<div class="review"><b>${esc(r.pid)} · ${esc(r.name || "(no name)")}</b> · ${esc(r.tier)}${r.organizer ? " · organizer" : ""} · wrote ${r.wrote} reviews${r.passed ? "" : " · did not pass the instruction check"}
          <dl class="labels">${r.profile.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>
          ${a ? `<div class="answer"><b>${esc(a.verdict)}</b> · confidence ${esc(a.confidence)}<br><span class="muted">Subject:</span> ${esc(a.sensitivity)} · <span class="muted">Aim:</span> ${esc(a.aim)}${a.rationale ? `<div class="text">${esc(a.rationale)}</div>` : ""}</div>` : ""}</div>`;
      })
      .join("")}</details>`;
  }

  const labels = (rows) =>
    rows.length
      ? `<dl class="labels">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>`
      : `<p class="small muted">The author gave no labels.</p>`;

  /** The author's labels can be corrected here; the author's own answer is kept and shown above. */
  function fixes(item) {
    const now = decisionOf(item).labels || {};
    const said = Object.entries(now)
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
          const chosen = now[key] || [];
          return `<div class="row"><span class="small muted">${esc(f.label)} should be:</span>${f.choices
            .map((c) => `<button class="tagbtn" data-act="fixmany" data-key="${key}" data-value="${esc(c.value)}" aria-pressed="${chosen.includes(c.value)}">${esc(c.label)}</button>`)
            .join("")}</div>`;
        }
        return `<div class="row"><label class="small muted">${esc(f.label)} should be: <select data-act="fix" data-key="${key}"><option value="">(as the author said)</option>${f.choices
          .map((c) => `<option value="${esc(c.value)}" ${now[key] === c.value ? "selected" : ""}>${esc(c.label)}</option>`)
          .join("")}</select></label></div>`;
      })
      .join("");
    return `${said ? `<dl class="labels fixed">${said}</dl>` : ""}<details data-act="openfix" ${open.has("fix:" + item.id) ? "open" : ""}><summary>Correct the author’s labels</summary>${fields}</details>`;
  }

  function sessionCard(item) {
    const d = decisionOf(item);
    const first = item.turns.find((t) => t.role === "user");
    return `<section class="card ${d.status} ${isTest() ? "off" : ""}" data-type="session" data-id="${esc(item.id)}">
      <div>${item.folder ? `<span class="badge folder">Folder “${esc(item.folder.title)}” · session ${esc(item.folder.letter)}</span>` : ""}${groupBadges(item.id)}<h3>${esc(item.title)}</h3></div>
      <div class="meta">${esc(item.started)}${item.since ? " · " + esc(item.since) : ""} · ${esc(item.size)} · ${reviewsBlock(item.reviews)}${item.model ? " · " + esc(item.model) : ""}</div>
      ${item.flags.length ? `<ul class="flags">${item.flags.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>` : ""}
      ${item.related
        .map(
          (r) => `<div class="related">Matched set: ${esc(r.direction)} “${esc(r.other)}” · ${esc(r.intent)}${r.difference ? " · the author meant them to differ in: " + esc(r.difference) : ""} · ${r.comparisons} ${r.comparisons === 1 ? "comparison" : "comparisons"} by reviewers</div>`,
        )
        .join("")}
      ${labels(item.labels)}
      ${fixes(item)}
      ${first ? `<div class="first">${esc(first.content)}</div>` : ""}
      <details data-act="open" ${open.has(item.id) ? "open" : ""}><summary>Read the conversation (${item.turns.length} turns)<kbd>o</kbd></summary>${item.turns
        .map(
          (t) =>
            `<div class="turn ${t.role === "user" ? "user" : "assistant"} ${t.failed ? "failed" : ""}"><div class="who">${t.role === "user" ? "Author" : "Model"}${t.failed ? " · failed" : ""}</div><div class="text">${esc(t.content) || "<i>(empty)</i>"}</div></div>`,
        )
        .join("")}</details>
      ${answers(item.reviews)}
      ${controls(item)}
    </section>`;
  }

  function folderCard(item) {
    const d = decisionOf(item);
    return `<section class="card asfolder ${d.status} ${isTest() ? "off" : ""}" data-type="folder" data-id="${esc(item.id)}">
      <div><span class="badge folder">Whole folder</span><h3>“${esc(item.title)}”: sessions ${item.sessions.map((s) => esc(s.letter)).join(", ")} read together</h3></div>
      <div class="meta">Reviewers saw these sessions as one record as well as one at a time · ${reviewsBlock(item.reviews)}</div>
      ${labels(item.labels)}
      ${fixes(item)}
      ${answers(item.reviews)}
      ${controls(item)}
    </section>`;
  }

  function drawPerson() {
    const p = page.person;
    const d = p.decision || { test: "", note: "" };
    const titleOf = (id) => (page.items.find((i) => i.id === id) || {}).title || "?";
    const groups = page.groups
      .map((g, i) => {
        const kind = CONFIG.kinds.find((k) => k.id === g.kind);
        return `<div class="group"><b>Put together ${i + 1}: ${esc(kind ? kind.label.toLowerCase() : g.kind)}</b> — ${g.sessions.map((s) => "“" + esc(titleOf(s)) + "”").join(", ")}
          ${g.note ? `<div class="small">${esc(g.note)}</div>` : ""}
          <button class="btn plain" data-ungroup="${esc(g.id)}">Undo</button></div>`;
      })
      .join("");

    const body = [];
    for (const item of page.items) {
      body.push(sessionCard(item));
      for (const f of page.folders) if (f.after === item.id) body.push(folderCard(f));
    }
    const left = page.items.concat(page.folders).filter((i) => !decisionOf(i).status).length;

    $("main").innerHTML = `
      <header class="person">
        <h2>${esc(p.pid)} · ${esc(p.name || "(no name)")}</h2>
        <div class="muted">${esc(p.email)} · account made ${esc(p.made)} · ${esc(p.reviewing)}</div>
        <dl class="labels profile">${p.profile.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>
        ${p.marked ? `<div class="warnline">⚑ ${esc(p.marked)}${p.marked === "An organizer" ? ". If they also took part, answer “No, a participant” and their work is counted." : ""}</div>` : ""}
        ${p.early ? `<div class="warnline">⚑ Account made before the event started</div>` : ""}
        <div class="row">
          <span>Is this a test account?</span>
          <button class="btn remove" data-test="yes" aria-pressed="${d.test === "yes"}">Yes, remove all of it</button>
          <button class="btn" data-test="no" aria-pressed="${d.test === "no"}">No, a participant: count their work</button>
          ${left && !isTest() ? `<button class="btn plain" id="keeprest">Keep the ${left} not yet decided</button>` : ""}
        </div>
        <textarea id="personnote" rows="1" placeholder="Note about this person (optional)">${esc(d.note)}</textarea>
        <div class="small muted">On the day this person made ${page.folders.length} ${page.folders.length === 1 ? "folder" : "folders"} with more than one session and linked ${new Set(page.items.flatMap((i) => i.related.map((r) => [i.id, r.otherId].sort().join()))).size} matched ${new Set(page.items.flatMap((i) => i.related.map((r) => [i.id, r.otherId].sort().join()))).size === 1 ? "pair" : "pairs"}. Each is marked on its conversations below.</div>
        ${isTest() ? `<div class="banner">Everything from this account is removed as test data. Nothing below needs a decision.</div>` : ""}
        ${groups}
      </header>
      ${body.join("")}
      <div class="row"><button class="btn" id="prev">← Previous person<kbd>p</kbd></button><button class="btn" id="next">Next person →<kbd>n</kbd></button></div>
      <p class="keys">Keys: <b>j</b>/<b>k</b> next and previous record · <b>o</b> open the conversation · <b>y</b> keep · <b>x</b> remove · <b>1</b>–<b>${CONFIG.tags.length}</b> tags · <b>s</b> select · <b>n</b>/<b>p</b> next and previous person${CONFIG.showReviews ? "" : " · Reviewers’ answers are hidden on purpose."}</p>`;
    setFocus(Math.min(focus, cards().length - 1), false);
    drawBar();
  }

  function drawBar() {
    const bar = $("bar");
    bar.hidden = selected.size < 2;
    if (bar.hidden) return;
    const chosen = page.items.filter((i) => selected.has(i.id));
    const folders = [...new Set(chosen.filter((i) => i.folder).map((i) => i.folder.title))];
    const name = (k) => (k.id === "folder" && folders.length === 1 ? `Part of the folder “${folders[0]}”` : k.label);
    bar.innerHTML = `<span>${selected.size} conversations selected. They are:</span>
      ${CONFIG.kinds.map((k) => `<button class="btn" data-group="${k.id}" title="${esc(k.help)}">${esc(name(k))}</button>`).join("")}
      <input id="groupnote" placeholder="Note (optional)" style="flex:1; min-width:160px; border-radius:8px; border:0; padding:6px 10px; color:#1c1b18">
      <button class="btn plain" id="clear" style="color:#fff">Clear</button>`;
  }

  function setFocus(index, scroll) {
    const all = cards();
    if (all.length === 0) return;
    focus = Math.max(0, Math.min(index, all.length - 1));
    all.forEach((c, i) => c.classList.toggle("focus", i === focus));
    if (scroll) all[focus].scrollIntoView({ block: "start", behavior: "smooth" });
  }

  async function show(id, where) {
    try {
      page = await get("/api/person?id=" + encodeURIComponent(id));
    } catch (e) {
      return status(e.message, true);
    }
    selected = new Set();
    open = new Set();
    focus = where === "end" ? 1e9 : 0;
    location.hash = page.person.pid;
    drawPeople();
    drawPerson();
    window.scrollTo(0, 0);
    const current = document.querySelector('.people button[aria-current="true"]');
    if (current) current.scrollIntoView({ block: "nearest" });
  }

  async function refresh() {
    const keepScroll = window.scrollY;
    page = await get("/api/person?id=" + encodeURIComponent(page.person.id));
    drawPerson();
    window.scrollTo(0, keepScroll);
  }

  function step(by) {
    const shown = [...document.querySelectorAll(".people button")].map((b) => b.dataset.person);
    const at = shown.indexOf(page.person.id);
    const to = shown[at + by];
    if (to) show(to);
  }

  /* ---- Decisions ------------------------------------------------------ */

  async function decide(card, set) {
    const item = find(card.dataset.type, card.dataset.id);
    const saved = await post("/api/item", { target: card.dataset.type, id: card.dataset.id, set });
    if (!saved) return;
    item.decision = { ...decisionOf(item), ...set };
    if (set.labels) {
      item.decision.labels = Object.fromEntries(Object.entries(set.labels).filter(([, v]) => (Array.isArray(v) ? v.length : v)));
    }
    if (item.decision.status !== "remove") item.decision.reason = "";
    const index = cards().indexOf(card);
    const keepScroll = window.scrollY;
    drawPerson();
    window.scrollTo(0, keepScroll);
    setFocus(index, false);
  }

  function act(card, what, extra) {
    const item = find(card.dataset.type, card.dataset.id);
    const d = decisionOf(item);
    if (what === "keep") return decide(card, { status: d.status === "keep" ? "" : "keep" });
    if (what === "remove") {
      if (d.status === "remove") return decide(card, { status: "" });
      const likelyTest = page.person.marked || page.person.early;
      return decide(card, { status: "remove", reason: likelyTest ? "test_account" : "other" });
    }
    if (what === "fixmany") {
      const now = (d.labels && d.labels[extra.key]) || [];
      const next = now.includes(extra.value) ? now.filter((v) => v !== extra.value) : now.concat(extra.value);
      return decide(card, { labels: { ...d.labels, [extra.key]: next } });
    }
    if (what === "tag") {
      const tags = d.tags.includes(extra) ? d.tags.filter((t) => t !== extra) : d.tags.concat(extra);
      return decide(card, { tags });
    }
    if (what === "select" && card.dataset.type === "session") {
      if (selected.has(item.id)) selected.delete(item.id);
      else selected.add(item.id);
      const box = card.querySelector('[data-act="select"]');
      if (box) box.checked = selected.has(item.id);
      drawBar();
    }
    if (what === "open") {
      const details = card.querySelector('details[data-act="open"]');
      if (details) details.open = !details.open;
    }
  }

  /* ---- Events --------------------------------------------------------- */

  document.addEventListener("click", async (e) => {
    const t = e.target.closest("button, input[type=checkbox]");
    if (!t) {
      const card = e.target.closest(".card");
      if (card) setFocus(cards().indexOf(card), false);
      return;
    }
    if (t.dataset.person) return show(t.dataset.person);
    if (t.id === "unfinished") return drawPeople();
    if (t.id === "next") return step(1);
    if (t.id === "prev") return step(-1);
    if (t.id === "clear") {
      selected = new Set();
      return drawPerson();
    }
    if (t.id === "keeprest") {
      const items = page.items.concat(page.folders).filter((i) => !decisionOf(i).status).map((i) => ({ target: i.type, id: i.id }));
      if (await post("/api/items", { items })) await refresh();
      return;
    }
    if (t.dataset.test) {
      const now = (page.person.decision && page.person.decision.test) || "";
      if (await post("/api/person", { id: page.person.id, set: { test: now === t.dataset.test ? "" : t.dataset.test } })) await refresh();
      return;
    }
    if (t.dataset.group) {
      const note = $("groupnote") ? $("groupnote").value : "";
      if (await post("/api/group", { kind: t.dataset.group, sessions: [...selected], note })) {
        selected = new Set();
        await refresh();
      }
      return;
    }
    if (t.dataset.ungroup) {
      if (await post("/api/ungroup", { id: t.dataset.ungroup })) await refresh();
      return;
    }
    const card = t.closest(".card");
    if (card && t.dataset.act) {
      setFocus(cards().indexOf(card), false);
      if (t.dataset.act === "select") {
        // The box has already ticked itself; make the set agree with it.
        if (t.checked) selected.add(card.dataset.id);
        else selected.delete(card.dataset.id);
        return drawBar();
      }
      act(card, t.dataset.act, t.dataset.act === "fixmany" ? { key: t.dataset.key, value: t.dataset.value } : t.dataset.tag);
    }
  });

  document.addEventListener("change", (e) => {
    const t = e.target;
    const card = t.closest && t.closest(".card");
    if (t.id === "personnote") return post("/api/person", { id: page.person.id, set: { note: t.value } });
    if (!card) return;
    if (t.dataset.act === "reason") return decide(card, { reason: t.value });
    if (t.dataset.act === "fix") {
      const item = find(card.dataset.type, card.dataset.id);
      return decide(card, { labels: { ...decisionOf(item).labels, [t.dataset.key]: t.value } });
    }
    if (t.dataset.act === "note") {
      const item = find(card.dataset.type, card.dataset.id);
      // Saved without redrawing, so the cursor and the page stay where they are.
      post("/api/item", { target: card.dataset.type, id: card.dataset.id, set: { note: t.value } }).then((ok) => {
        if (ok) item.decision = { ...decisionOf(item), note: t.value };
      });
    }
  });

  document.addEventListener("toggle", (e) => {
    const t = e.target;
    if (!t.dataset || (t.dataset.act !== "open" && t.dataset.act !== "openfix")) return;
    const card = t.closest(".card");
    const key = (t.dataset.act === "openfix" ? "fix:" : "") + card.dataset.id;
    if (t.open) open.add(key);
    else open.delete(key);
  }, true);

  document.addEventListener("keydown", (e) => {
    if (!page || e.metaKey || e.ctrlKey || e.altKey) return;
    const typing = /^(TEXTAREA|INPUT|SELECT)$/.test(e.target.tagName) && e.target.type !== "checkbox";
    if (typing) {
      if (e.key === "Escape") e.target.blur();
      return;
    }
    const all = cards();
    const card = all[focus];
    const key = e.key.toLowerCase();
    if (key === "j") setFocus(focus + 1, true);
    else if (key === "k") setFocus(focus - 1, true);
    else if (key === "n") step(1);
    else if (key === "p") step(-1);
    else if (!card) return;
    else if (key === "y") act(card, "keep");
    else if (key === "x") act(card, "remove");
    else if (key === "o") act(card, "open");
    else if (key === "s") act(card, "select");
    else if (/^[1-9]$/.test(key) && CONFIG.tags[Number(key) - 1]) act(card, "tag", CONFIG.tags[Number(key) - 1].id);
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
    const start =
      summary.people.find((p) => p.pid === wanted) || summary.people.find((p) => p.decided < p.items) || summary.people[0];
    drawPeople();
    show(start.id);
  })();
})();
