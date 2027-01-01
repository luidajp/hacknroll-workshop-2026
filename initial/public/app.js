const $ = (id) => document.getElementById(id);

function render(questions) {
  $("questions").replaceChildren(
    ...questions.map((q) => {
      const li = document.createElement("li");
      const vote = document.createElement("button");
      vote.textContent = `Answer this too (${q.votes})`;
      vote.setAttribute("aria-pressed", "false");
      vote.onclick = async () => {
        await fetch(`/api/questions/${q.id}/vote`, { method: "POST" });
        refresh();
      };
      const text = document.createElement("p");
      text.textContent = q.body;
      li.append(vote, text);
      return li;
    }),
  );
}

async function refresh() {
  const res = await fetch("/api/questions");
  render(await res.json());
}

// Polling every 3s.
refresh();
setInterval(refresh, 3000);

$("ask").onsubmit = async (e) => {
  e.preventDefault();
  await fetch("/api/questions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ body: $("body").value }),
  });
  $("body").value = "";
  refresh();
};
