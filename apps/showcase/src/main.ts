import { getDockFoundationInfo } from "@agentic-web/dock";
import "./style.css";

function renderShowcaseShell(): void {
  const root = document.querySelector<HTMLElement>("#app");
  if (!root) {
    return;
  }

  const info = getDockFoundationInfo();

  const card = document.createElement("section");
  card.className = "foundation-card";

  const badge = document.createElement("span");
  badge.className = "badge";
  badge.textContent = info.status;

  const heading = document.createElement("h1");
  heading.textContent = "AgenticDock Studio";

  const lead = document.createElement("p");
  lead.textContent = `Workspace integration active for ${info.packageName} (${info.version}) targeting ${info.specProfile}.`;

  const list = document.createElement("dl");
  list.className = "meta-grid";

  const rows: ReadonlyArray<readonly [string, string]> = [
    ["Package", info.packageName],
    ["Version", info.version],
    ["Target Profile", info.specProfile],
    ["Strict CSP Ready", String(info.strictCspSafe)],
    ["Origin Role", "Caller Origin (Studio)"],
  ];

  for (const [label, value] of rows) {
    const dt = document.createElement("dt");
    dt.textContent = label;
    const dd = document.createElement("dd");
    dd.textContent = value;
    list.append(dt, dd);
  }

  card.append(badge, heading, lead, list);
  root.replaceChildren(card);
}

renderShowcaseShell();
