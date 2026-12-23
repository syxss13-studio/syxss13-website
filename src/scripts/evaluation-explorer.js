(() => {
  const bind = (tabs, fn) => tabs.forEach((b, i) => {
    b.addEventListener("click", () => fn(b));
    b.addEventListener("keydown", (e) => {
      const n = e.key === "ArrowRight" ? (i + 1) % tabs.length : e.key === "ArrowLeft" ? (i - 1 + tabs.length) % tabs.length : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : -1;
      if (n >= 0) { e.preventDefault(); tabs[n].focus(); fn(tabs[n]); }
      else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fn(b); }
    });
  });
  const setTabs = (tabs, k, cur) => tabs.forEach((b) => { const on = b.dataset[k] === cur; b.setAttribute("aria-selected", String(on)); b.tabIndex = on ? 0 : -1; });
  const META = "Commit bb9114a · Python 3.13.5 · 54 unit tests pass";
  const dr = document.getElementById("eval-diff-explorer");
  if (dr) {
    const V = {
      baseline: ["pipeline.json", "7", "1 (clean_boot)", "baseline", "warn", "6 injected faults fail at build, boot, or assertions; desync diverges at tick 240. Exit code 1 expected; " + META + ".", [["clean_boot", "pass", "Passes build, boot, and sync invariants"], ["mixin_injection_failure", "fail", "Fails at boot stage"], ["desync case", "fail", "First divergence at tick 240"], ["4 other faults", "fail", "Fail at build, boot, or assertions"]]],
      candidate: ["pipeline.candidate.json", "8", "1 (mixin_injection_failure)", "fail", "fail", "Mixin failure fixed, but clean_boot now fails sync invariants. " + META + ".", [["mixin_injection_failure", "pass", "Fixed in candidate; passes all stages"], ["clean_boot", "fail", "Previously passing baseline fails sync"], ["6 other scenarios", "fail", "Injected faults fail at expected stages"]]],
      diff: ["pipeline.json -> pipeline.candidate.json", "7 -> 8", "1 -> 1 (swapped)", "regressed", "fail", "Fixing mixin_injection_failure broke clean_boot (verdict regressed). Self-check only; no model evaluated.", [["clean_boot", "regressed", "pass -> fail (sync invariants broken)"], ["mixin_injection_failure", "fixed", "fail -> pass (boot failure resolved)"], ["overall verdict", "regressed", META]]],
    };
    let view = "diff";
    const q = (s) => dr.querySelector(s), tabs = [...dr.querySelectorAll('[data-role="diff-tab"]')];
    const el = (t, tx, cn) => { const x = document.createElement(t); x.textContent = tx; if (cn) x.className = cn; return x; };
    const renderDiff = () => {
      const [file, scen, pass, verd, kind, note, rows] = V[view];
      setTabs(tabs, "view", view);
      q("#eval-diff-panel").setAttribute("aria-labelledby", "diff-tab-" + view);
      q("#diff-file").textContent = file;
      q("#diff-scenarios").textContent = scen;
      q("#diff-passed").textContent = pass;
      const ve = q("#diff-verdict"); ve.textContent = verd; ve.className = "exp-pill " + kind;
      q("#diff-note").textContent = note;
      const tb = q("#diff-rows"); tb.textContent = "";
      rows.forEach(([nm, st, ob]) => {
        const tr = document.createElement("tr"), t1 = el("td", ""), t2 = el("td", "");
        t1.appendChild(el("code", nm));
        t2.appendChild(el("span", st, "exp-pill " + (st === "pass" || st === "fixed" ? "pass" : "fail")));
        tr.append(t1, t2, el("td", ob)); tb.appendChild(tr);
      });
    };
    bind(tabs, (b) => { view = b.dataset.view; renderDiff(); });
    renderDiff();
  }
  const mr = document.getElementById("eval-metric-explorer");
  if (mr) {
    const M = {
      spr: ["Staged Pass Rate — SPR(g)", "SPR(g) = passed_up_to(g) / n", "Samples passing gate g and earlier gates, divided by n."],
      passk: ["Unbiased pass@k", "pass@k = 1 - C(n - c, k) / C(n, k)", "Unbiased estimator over tasks (n samples, c green runs, k attempts). Reports pass@1 and pass@3."],
      rcl: ["Root-Cause Localization Precision", "RCL = matched_fingerprints / total_tasks", "Share of tasks whose diagnosed fingerprint matches ground truth."],
      srr: ["Silent Regression Rate", "SRR = passed_boot_failed_invariants / passed_boot_smoke", "Samples passing boot_smoke that fail invariant_suite or regress a scenario."],
      mri: ["Mean Repair Iterations to Green", "MRI = mean(min(iterations_to_green, budget))", "Average edit-and-verify iterations until green, capped at budget."],
      rcd: ["Rollback / Clean-Diff Ratio", "Clean-Diff = minimal_greens / total_greens", "Share of green samples within minimal fix without revert-reapply cycles."],
    };
    const pk = (n, c, k) => { if (n <= 0 || k <= 0) return 0; if (n - c < k) return 1; let p = 1; for (let i = 0; i < k; i++) p *= (n - c - i) / (n - i); return 1 - p; };
    const pct = (v) => (v * 100).toFixed(1) + "%";
    let met = "passk";
    const q = (s) => mr.querySelector(s), tabs = [...mr.querySelectorAll('[data-role="metric-tab"]')];
    const inN = q("#sb-n"), inC = q("#sb-c"), inK = q("#sb-k");
    const renderMet = () => {
      const [nm, fm, dt] = M[met];
      setTabs(tabs, "metric", met);
      q("#eval-metric-panel").setAttribute("aria-labelledby", "metric-tab-" + met);
      q("#metric-name").textContent = nm; q("#metric-formula").textContent = fm; q("#metric-detail").textContent = dt;
    };
    const renderSb = () => {
      const n = Math.max(1, Math.min(50, parseInt(inN.value, 10) || 1));
      const c = Math.max(0, Math.min(n, parseInt(inC.value, 10) || 0));
      const k = Math.max(1, Math.min(n, parseInt(inK.value, 10) || 1));
      inN.value = n; inC.max = n; inC.value = c; inK.max = n; inK.value = k;
      const spr = c / n, v = pk(n, c, k), p1 = pk(n, c, 1);
      q("#sb-spr").textContent = `${c}/${n} = ${spr.toFixed(3)} (${pct(spr)})`;
      q("#sb-passk").textContent = `pass@${k} = ${v.toFixed(3)} (${pct(v)})`;
      q("#sb-pass1").textContent = `${p1.toFixed(3)} (${pct(p1)})`;
      q("#sb-pass3").textContent = n >= 3 ? `${pk(n, c, 3).toFixed(3)} (${pct(pk(n, c, 3))})` : "n < 3";
    };
    bind(tabs, (b) => { met = b.dataset.metric; renderMet(); });
    [inN, inC, inK].forEach((el) => el.addEventListener("input", renderSb));
    renderMet(); renderSb();
  }
})();
