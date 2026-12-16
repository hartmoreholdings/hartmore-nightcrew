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