// randomUUID needs HTTPS; this also works over LAN HTTP.
function uuid() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

// localStorage can throw in private mode.
function stored(key, make) {
  try {
    let value = localStorage.getItem(key);
    if (value === null) {
      value = make();
      localStorage.setItem(key, value);
    }
    return value;
  } catch {
    return make();
  }
}

const voterId = stored("voterId", uuid);
const myVotes = new Set(JSON.parse(stored("myVotes", () => "[]")));
// The votes the server has accepted; a failed tap or a reload goes back to these.
const confirmed = new Set(myVotes);
let hostToken = new URLSearchParams(location.hash.slice(1)).get("host");
try {
  if (hostToken) sessionStorage.setItem("hostToken", hostToken);
  else hostToken = sessionStorage.getItem("hostToken");
} catch {}
// The address bar may be on a projector.
if (location.hash) history.replaceState(null, "", "/");

function saveVotes() {
  try {
    localStorage.setItem("myVotes", JSON.stringify([...confirmed]));
  } catch {}
}

const $ = (id) => document.getElementById(id);

async function api(method, path, body) {
  const headers = { "x-voter-id": voterId };
  if (body) headers["content-type"] = "application/json";
  if (hostToken) headers.authorization = `Bearer ${hostToken}`;
  const res = await fetch(path, { method, headers, body: body && JSON.stringify(body) });
  if (!res.ok)
    throw new Error((await res.json().catch(() => null))?.error ?? `HTTP ${res.status}`);
}

// Retries are safe: the server ignores duplicate ids.
async function send(method, path, body) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await api(method, path, body);
    } catch (err) {
      if (!(err instanceof TypeError) || attempt === 3) throw err;
      await new Promise((r) => setTimeout(r, 500 * attempt));
    }
  }
}

// One vote request at a time, so a quick second tap cannot overtake the first.
let voting = Promise.resolve();
let unfinished = 0;

// Replacing the list mid-press would lose the tap or move it to another question.
let pressing = false;
addEventListener("pointerdown", () => (pressing = true));
for (const type of ["pointerup", "pointercancel"])
  addEventListener(type, () =>
    setTimeout(() => {
      pressing = false;
      render(latest);
    }, 100),
  );

let latest = [];
function render(questions) {
  latest = questions;
  if (pressing) return;
  const focused = document.activeElement?.id;
  const list = $("questions");
  list.replaceChildren(
    ...questions.map((q) => {
      const li = document.createElement("li");
      li.className = q.answered ? "answered" : "";

      const text = document.createElement("p");
      // textContent, never innerHTML.
      text.textContent = q.body;

      const vote = document.createElement("button");
      const voted = myVotes.has(q.id);
      vote.id = `vote-${q.id}`;
      vote.textContent = `Answer this too (${q.votes})`;
      vote.setAttribute("aria-pressed", String(voted));
      vote.setAttribute(
        "aria-label",
        `${voted ? "Remove your mark" : "Answer this too"}; ${q.votes} browsers marked this question`,
      );
      vote.disabled = q.answered;
      vote.onclick = async () => {
        voted ? myVotes.delete(q.id) : myVotes.add(q.id);
        render(latest);
        unfinished++;
        try {
          const sent = voting.then(() =>
            send(voted ? "DELETE" : "PUT", `/api/questions/${q.id}/vote`),
          );
          voting = sent.catch(() => {});
          await sent;
          voted ? confirmed.delete(q.id) : confirmed.add(q.id);
          saveVotes();
        } catch (err) {
          $("error").textContent = err.message;
        }
        // Undoing a single tap would be wrong when another tap failed or is still waiting.
        if (--unfinished === 0) {
          myVotes.clear();
          for (const id of confirmed) myVotes.add(id);
          render(latest);
        }
      };

      li.append(vote, text);
      if (q.answered) {
        const tag = document.createElement("span");
        tag.className = "tag";
        tag.textContent = "Answered";
        li.append(tag);
      }
      if (q.answer) {
        const answer = document.createElement("p");
        answer.className = "answer";
        answer.textContent = q.answer;
        li.append(answer);
      }
      if (hostToken) li.append(hostButtons(q));
      return li;
    }),
  );
  if (focused) $(focused)?.focus({ preventScroll: true });
  $("empty").hidden = questions.length > 0;
}

function hostButtons(q) {
  const add = (label, id, question, method, path) => {
    const button = document.createElement("button");
    button.textContent = label;
    button.id = `${id}-${q.id}`;
    button.onclick = () => {
      if (confirm(`${question} This cannot be undone.\n\n${q.body}`))
        send(method, path).catch((e) => ($("error").textContent = e.message));
    };
    row.append(button);
  };
  const row = document.createElement("div");
  row.className = "host";
  const path = `/api/questions/${q.id}`;
  const write = document.createElement("button");
  write.textContent = q.answer ? "Edit answer" : "Write answer";
  write.id = `write-${q.id}`;
  write.onclick = () => openAnswer(q);
  row.append(write);
  if (!q.answered) add("Mark answered", "done", "Mark as answered?", "POST", `${path}/answer`);
  add("Delete", "delete", "Delete this question and its votes?", "DELETE", path);
  return row;
}

// Outside the list, so an update does not wipe a half-written answer.
function openAnswer(q) {
  $("answer-question").textContent = q.body;
  $("answer-body").value = q.answer ?? "";
  $("answer-error").textContent = "";
  $("answer-form").onsubmit = async (e) => {
    e.preventDefault();
    const button = e.submitter;
    button.disabled = true;
    try {
      const answer = $("answer-body").value;
      await send("POST", `/api/questions/${q.id}/answer`, { answer });
      $("answer-dialog").close();
    } catch (err) {
      $("answer-error").textContent = err.message;
    } finally {
      button.disabled = false;
    }
  };
  $("answer-dialog").showModal();
}
$("answer-cancel").onclick = () => $("answer-dialog").close();

let stream;
function connect() {
  stream?.close();
  const events = new EventSource("/api/events");
  stream = events;
  events.onopen = () => ($("status").textContent = "Live");
  events.onerror = () => {
    $("status").textContent = "Reconnecting…";
    // The browser retries a dropped stream, but gives up on an error status such as 502.
    if (events.readyState === EventSource.CLOSED)
      setTimeout(() => stream === events && connect(), 2000);
  };
  events.onmessage = (e) => render(JSON.parse(e.data));
  // A patch carries only the changed questions; merge them and re-sort.
  events.addEventListener("patch", (e) => {
    const changed = new Map(JSON.parse(e.data).map((q) => [q.id, q]));
    const merged = latest.map((q) => changed.get(q.id) ?? q);
    for (const q of changed.values())
      if (!latest.some((old) => old.id === q.id)) merged.push(q);
    render(merged.sort(byListOrder));
  });
}
connect();
// A phone waking up can hold a dead stream that still looks open.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) connect();
});

function byListOrder(a, b) {
  return (
    Number(a.answered) - Number(b.answered) || b.votes - a.votes || a.createdAt - b.createdAt
  );
}

const body = $("body");
body.oninput = () => ($("count").textContent = `${body.value.length} / 280`);

$("ask").onsubmit = async (e) => {
  e.preventDefault();
  const text = body.value.trim();
  if (!text) return;
  const button = e.submitter;
  button.disabled = true;
  $("error").textContent = "";
  try {
    await send("POST", "/api/questions", { id: uuid(), body: text });
    // Keep what was typed while sending.
    if (body.value.trim() === text) body.value = "";
    body.oninput();
  } catch (err) {
    $("error").textContent = err.message;
  } finally {
    button.disabled = false;
  }
};

if (hostToken) {
  $("host-tools").hidden = false;
  $("reset").onclick = () => {
    if (confirm("Delete every question and vote?"))
      send("POST", "/api/reset").catch((e) => ($("error").textContent = e.message));
  };
}
