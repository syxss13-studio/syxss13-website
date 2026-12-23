(() => {
  const root = document.getElementById("verification-explorer");
  if (!root) return;
  const L = { build: "1. Build", boot: "2. Boot", scenario: "3. Scenario", assertions: "4. Assertions", trace: "5. Trace" };
  const MOCK = { b: "Mock runtime self-check · commit bb9114a · pipeline.json", env: { commit: "bb9114a", python: "3.13.5", side: "dedicated_server" }, prov: "mock_runtime_self_check_commit_bb9114a" };
  const P = {
    reconnect_after_save: {
      b: "Illustrative example · non-model trace payload", k: "warn", v: "fail",
      d: "tick 240 · client_server_state_equal", r: "clean_boot (illustrative regression example)",
      prov: "illustrative_example_not_model_output", env: { versions: "versions.lock", side: "dedicated_server" },
      extra: { patch: "candidate-illustrative", first_divergence: { tick: 240, invariant: "client_server_state_equal" }, evidence: { log_excerpt: "[tick 240] client_server_state_equal failed", state_diff: "synced_field: server != client (illustrative)", stack: "none (silent desync)" }, regressions: ["clean_boot (illustrative regression example)"] },
      s: {
        build: ["pass", "Clean build exits 0 with pinned versions.lock.", "Mixin targets validate; proceeds to boot."],
        boot: ["pass", "Dedicated server reaches ready marker.", "Mixins apply cleanly within fixed timeout."],
        scenario: ["fail", "reconnect_after_save triggers post-reconnect desync.", "Reloads without crash, but client state diverges."],
        assertions: ["fail", "client_server_state_equal fails at tick 240.", "Server and reconnected client snapshots disagree."],
        trace: ["recorded", "Trace captures tick 240 divergence.", "Emits illustrative regression entry and fail verdict."],
      },
    },
    clean_boot: {
      b: MOCK.b, k: "pass", v: "pass", d: "None (all invariants held)", r: "None ([])",
      prov: MOCK.prov, env: MOCK.env, extra: { run: "pipeline.json", first_divergence: null, regressions: [] },
      s: {
        build: ["pass", "Build gate exits 0 on pinned mock config.", "Commit bb9114a baseline: 1 of 7 scenarios passes."],
        boot: ["pass", "Mock dedicated server boots and exits cleanly.", "No injected startup or mixin faults."],
        scenario: ["pass", "clean_boot completes scripted actions.", "Passing baseline reference for diff checks."],
        assertions: ["pass", "All tick and state-sync invariants hold.", "Client and server state remain consistent."],
        trace: ["pass", "Trace recorded with empty regressions.", "Pass verdict used by harness diff command."],
      },
    },
    mixin_injection_failure: {
      b: MOCK.b, k: "fail", v: "fail", d: "None (halted fail-fast at boot)", r: "None (baseline fault)",
      prov: MOCK.prov, env: MOCK.env, extra: { run: "pipeline.json", first_divergence: null, regressions: [] },
      s: {
        build: ["pass", "Build gate exits 0; compile-only checks miss this.", "Failure appears only when mixins apply at runtime."],
        boot: ["fail", "Injected mixin failure aborts headless boot.", "Fail-fast gate classifies crash and skips later stages."],
        scenario: ["skipped", "Skipped after stage 2 (boot) failure.", "Fail-fast avoids running on a broken boot."],
        assertions: ["skipped", "Skipped after stage 2 (boot) failure.", "No invariants run without a ready server."],
        trace: ["recorded", "Boot failure emitted with fail verdict.", "Fixing this in candidate still regressed clean_boot."],
      },
    },
  };
  let preset = "reconnect_after_save", stage = "trace";
  const q = (s) => root.querySelector(s), qa = (s) => [...root.querySelectorAll(s)];
  const pTabs = qa('[data-role="preset-tab"]'), sTabs = qa('[data-role="stage-tab"]');
  const cls = (s) => "exp-pill " + (s === "pass" ? "pass" : s === "fail" ? "fail" : "warn");
  const set = (id, txt, cn) => { const el = q(id); el.textContent = txt; if (cn) el.className = cn; };
  function buildTrace(key, p) {
    const stages = {};
    Object.keys(L).forEach((k) => { stages[k] = { result: p.s[k][0] }; });
    if (key === "mixin_injection_failure") stages.boot.name = key;
    else stages.scenario.name = key;
    if (key === "reconnect_after_save") stages.assertions.invariant = "client_server_state_equal";
    return Object.assign({ provenance: p.prov, environment: p.env, stages }, p.extra, { verdict: p.v });
  }
  function render() {
    const p = P[preset], [st, sum, det] = p.s[stage];
    pTabs.forEach((b) => { const on = b.dataset.preset === preset; b.setAttribute("aria-selected", String(on)); b.tabIndex = on ? 0 : -1; });
    sTabs.forEach((b) => {
      const id = b.dataset.stage, on = id === stage, pill = b.querySelector(".exp-step-state");
      b.setAttribute("aria-selected", String(on)); b.tabIndex = on ? 0 : -1;
      if (pill) { pill.textContent = p.s[id][0]; pill.className = "exp-step-state " + cls(p.s[id][0]); }
    });
    q("#ver-stage-panel").setAttribute("aria-labelledby", "ver-tab-" + stage);
    set("#ver-provenance", p.b, "exp-badge " + p.k);
    set("#ver-stage-title", L[stage]);
    set("#ver-stage-status", st, cls(st));
    set("#ver-stage-summary", sum);
    set("#ver-stage-detail", det);
    set("#ver-divergence", p.d);
    set("#ver-regressions", p.r);
    set("#ver-verdict", p.v, cls(p.v));
    set("#ver-trace-json", JSON.stringify(buildTrace(preset, p), null, 2));
  }
  function bind(tabs, fn) {
    tabs.forEach((b, i) => {
      b.addEventListener("click", () => fn(b));
      b.addEventListener("keydown", (e) => {
        const n = e.key === "ArrowRight" ? (i + 1) % tabs.length : e.key === "ArrowLeft" ? (i - 1 + tabs.length) % tabs.length : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : -1;
        if (n >= 0) { e.preventDefault(); tabs[n].focus(); fn(tabs[n]); }
        else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fn(b); }
      });
    });
  }
  bind(pTabs, (b) => { preset = b.dataset.preset; render(); });
  bind(sTabs, (b) => { stage = b.dataset.stage; render(); });
  render();
})();
