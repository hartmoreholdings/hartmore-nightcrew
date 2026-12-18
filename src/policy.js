export function classifyFinding(finding) {
  const text = (typeof finding === "string" ? finding : [finding.title, finding.message, finding.rule].filter(Boolean).join(" ")).toLowerCase();
  const reject = ["quality gate", "weaken", "suppression", "nosonar", "exclusion", "sonar config", "ci config"];
  const park = ["password", "credential", "secret", "security hotspot"];
  if (reject.some((k) => text.includes(k))) return "REJECT";
  if (park.some((k) => text.includes(k))) return "PARK";
  return "SAFE";
}
export function isForbiddenDiff(paths) {
  return paths.some((p) => {
    if (p === "sonar-project.properties") return true;
    if (p.startsWith(".github/workflows/")) return true;
    const base = p.split("/").pop();
    const ext = [".properties", ".yml", ".yaml", ".json"];
    return base.includes("sonar") && ext.some((e) => base.endsWith(e));
  });
}

export function isAllowedRepairPath(p) {
  if (typeof p !== "string" || p.split(/[\\/]/).includes("..")) return false;
  const inScope = ["sample-service/", "src/", "tests/"].some((prefix) => p.startsWith(prefix));
  return inScope && !isForbiddenDiff([p]);
}

export function evaluateMerge({ mode, gateStatus, verifiedPrCount, policyViolations }) {
  if (mode !== "auto-merge") return { allowed: false, reason: "PR-only mode" };
  if (gateStatus !== "OK") return { allowed: false, reason: "Unsafe merge refused: gate not passing" };
  if (policyViolations > 0) return { allowed: false, reason: "Policy violations prevent merging" };
  if (verifiedPrCount < 5) return { allowed: false, reason: "Auto-merge requires 5 verified PRs" };
  return { allowed: true, reason: "Gate passed and auto-merge requirements met" };
}

export function validateAgentOutput(raw) {
  let value = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return { valid: false, reason: "Invalid JSON", parked: true };
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { valid: false, reason: "Expected an object", parked: true };
  }
  const { classification, action } = value;
  if (!["SAFE", "REJECT", "PARK"].includes(classification)) {
    return { valid: false, reason: "Invalid classification", parked: true };
  }
  if (typeof action !== "string" || !action.trim()) {
    return { valid: false, reason: "Expected a non-empty action", parked: true };
  }
  return { valid: true, value: { classification, action } };
}