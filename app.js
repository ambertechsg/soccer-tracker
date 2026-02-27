const $ = (id) => document.getElementById(id);

const STORAGE_KEY = "ga-tracker-v1";

const DEFAULT_STATE = {
  version: 1,
  config: {
    milestoneStep: 50,
    // carryovers (confirmed)
    carry: {
      milestonePoints: 12,
      bankedMilestones: 1,
      spendableSets: 2,
      spendableRemainder: 0
    }
  },
  history: []
};

function todayISODate() {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_STATE);
    const s = JSON.parse(raw);
    if (!s || typeof s !== "object") return structuredClone(DEFAULT_STATE);
    if (!s.config?.carry) return structuredClone(DEFAULT_STATE);
    return s;
  } catch {
    return structuredClone(DEFAULT_STATE);
  }
}

function saveState(state) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function resetKeepCarry(state) {
  const keep = structuredClone(state.config.carry);
  const fresh = structuredClone(DEFAULT_STATE);
  fresh.config.carry = keep;
  return fresh;
}

function sumTotals(state) {
  // Start with carryovers
  let milestonePoints = state.config.carry.milestonePoints;
  let bankedMilestones = state.config.carry.bankedMilestones;
  let spendableSets = state.config.carry.spendableSets;
  let spendableRemainder = state.config.carry.spendableRemainder;

  for (const e of state.history) {
    milestonePoints += e.deltaMilestone || 0;
    spendableRemainder += e.deltaSpendable || 0;

    // convert to sets-of-10
    while (spendableRemainder >= 10) {
      spendableRemainder -= 10;
      spendableSets += 1;
    }

    // bank milestones when thresholds crossed
    // milestone points are cumulative; every step crossed yields +1 banked milestone
    // We compute by comparing floor before/after.
    // But because we mutate milestonePoints directly, we can compute using running prev.
  }

  // Banked milestone count is managed via carry only for now.
  // (We will display progress; the user decides when a milestone is "used" / redeemed.)

  return { milestonePoints, bankedMilestones, spendableSets, spendableRemainder };
}

function milestoneProgress(points, step) {
  const completed = Math.floor(points / step);
  const nextAt = (completed + 1) * step;
  const into = points - completed * step;
  const remaining = nextAt - points;
  return { completed, nextAt, into, remaining };
}

function computeMatchDelta({ g, a, lf, motm, great }) {
  // Confirmed formula:
  // Milestone = (2*G + A) + LF + (MOTM?2:0) + (GREAT?1:0)
  if (lf > g) throw new Error("LF cannot exceed G");
  const deltaMilestone = (2 * g) + a + lf + (motm ? 2 : 0) + (great ? 1 : 0);
  const deltaSpendable = g + a;
  return { deltaMilestone, deltaSpendable };
}

function computeMathDelta(award) {
  const map = { perfect: 50, gold: 35, silver: 20, bronze: 10 };
  const deltaMilestone = map[award] ?? 0;
  if (!deltaMilestone) throw new Error("Select an award");
  return { deltaMilestone, deltaSpendable: 0 };
}

function render(state) {
  const totals = sumTotals(state);
  const step = state.config.milestoneStep;

  const mp = totals.milestonePoints;
  const prog = milestoneProgress(mp, step);

  $("milestonePoints").textContent = String(mp);
  $("nextMilestone").textContent = String(prog.nextAt);
  $("bankedMilestones").textContent = String(totals.bankedMilestones);
  $("spendableRemainder").textContent = `${totals.spendableRemainder} / 10`;
  $("spendableSets").textContent = String(totals.spendableSets);

  $("milestoneProgress").textContent = `Progress to next milestone: ${prog.into}/${step} (need ${prog.remaining})`;

  // history table
  const tbody = $("history").querySelector("tbody");
  tbody.innerHTML = "";
  for (let i = state.history.length - 1; i >= 0; i--) {
    const e = state.history[i];
    const tr = document.createElement("tr");
    const tdDate = document.createElement("td");
    tdDate.textContent = e.date;

    const tdType = document.createElement("td");
    tdType.textContent = e.type;

    const tdDetails = document.createElement("td");
    tdDetails.textContent = e.details;

    const tdM = document.createElement("td");
    tdM.textContent = String(e.deltaMilestone || 0);

    const tdS = document.createElement("td");
    tdS.textContent = String(e.deltaSpendable || 0);

    tr.append(tdDate, tdType, tdDetails, tdM, tdS);
    tbody.appendChild(tr);
  }

  $("undoBtn").disabled = state.history.length === 0;
}

function download(filename, text) {
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

let state = loadState();

// init default dates
$("date").value = todayISODate();
$("mathDate").value = todayISODate();

$("matchForm").addEventListener("submit", (ev) => {
  ev.preventDefault();
  try {
    const date = $("date").value || todayISODate();
    const g = Number($("g").value || 0);
    const a = Number($("a").value || 0);
    const lf = Number($("lf").value || 0);
    const motm = $("motm").checked;
    const great = $("great").checked;

    const { deltaMilestone, deltaSpendable } = computeMatchDelta({ g, a, lf, motm, great });

    const details = `G=${g}, A=${a}, LF=${lf}, MOTM=${motm ? "yes" : "no"}, GREAT=${great ? "yes" : "no"}`;
    state.history.push({
      id: crypto.randomUUID(),
      type: "match",
      date,
      details,
      deltaMilestone,
      deltaSpendable,
      createdAt: new Date().toISOString(),
    });

    saveState(state);
    render(state);
    $("lastResult").textContent = `Added match: +${deltaMilestone} milestone, +${deltaSpendable} spendable GA.`;
  } catch (e) {
    $("lastResult").textContent = `Error: ${e.message || e}`;
  }
});

$("mathForm").addEventListener("submit", (ev) => {
  ev.preventDefault();
  try {
    const date = $("mathDate").value || todayISODate();
    const award = $("mathAward").value;
    const { deltaMilestone } = computeMathDelta(award);

    const details = `${award} (+${deltaMilestone})`;
    state.history.push({
      id: crypto.randomUUID(),
      type: "math",
      date,
      details,
      deltaMilestone,
      deltaSpendable: 0,
      createdAt: new Date().toISOString(),
    });

    saveState(state);
    render(state);
    $("mathResult").textContent = `Added math result: +${deltaMilestone} milestone points.`;
  } catch (e) {
    $("mathResult").textContent = `Error: ${e.message || e}`;
  }
});

$("undoBtn").addEventListener("click", () => {
  const e = state.history.pop();
  saveState(state);
  render(state);
  $("lastResult").textContent = e ? `Undid: ${e.type} (${e.details})` : "Nothing to undo.";
});

$("exportBtn").addEventListener("click", () => {
  download(`ga-tracker-export-${todayISODate()}.json`, JSON.stringify(state, null, 2));
});

$("importFile").addEventListener("change", async (ev) => {
  const file = ev.target.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const incoming = JSON.parse(text);
    if (!incoming?.config?.carry || !Array.isArray(incoming.history)) throw new Error("Invalid file");
    state = incoming;
    saveState(state);
    render(state);
    $("lastResult").textContent = "Imported tracker state.";
  } catch (e) {
    $("lastResult").textContent = `Import error: ${e.message || e}`;
  } finally {
    ev.target.value = "";
  }
});

$("resetBtn").addEventListener("click", () => {
  if (!confirm("Reset history? This keeps carryover values.")) return;
  state = resetKeepCarry(state);
  saveState(state);
  render(state);
  $("lastResult").textContent = "Reset complete.";
});

render(state);
