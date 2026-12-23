import "./style.css";

function renderPeerShell(): void {
  const root = document.querySelector<HTMLElement>("#app");
  if (!root) {
    return;
  }

  const card = document.createElement("section");
  card.className = "peer-card";

  const badge = document.createElement("span");
  badge.className = "badge";
  badge.textContent = "independent-peer-origin";

  const heading = document.createElement("h1");
  heading.textContent = "TemplateCraft Peer";

  const lead = document.createElement("p");
  lead.textContent =
    "Independent cross-origin agentic website scaffold. Zero runtime dependency on @agentic-web/dock.";

  const originNote = document.createElement("p");
  originNote.className = "origin-line";
  originNote.textContent = `Active Origin: ${window.location.origin}`;

  card.append(badge, heading, lead, originNote);
  root.replaceChildren(card);
}

renderPeerShell();
