import type {
  PolicyRuleSummary,
  PolicyStatus,
  PolicyTrustLevel
} from "@/lib/api/types";

const trustLabel: Record<PolicyTrustLevel, string> = {
  observe: "Observe",
  suggest: "Suggest",
  act_with_undo: "Act with undo",
  act: "Act"
};

const trustNote = (trust: PolicyTrustLevel): string => {
  if (trust === "observe") return "Observation only. No action is proposed.";
  if (trust === "suggest") {
    return "May propose an action for maintainer approval. Never executes automatically.";
  }
  return "Capped at suggest in shadow mode. Automatic execution is not enabled; a maintainer must approve.";
};

const emptyMessage = (status: PolicyStatus): string => {
  switch (status) {
    case "valid":
      return "The policy is valid but defines no rules. Backtrack will record no recommendations until a rule is added.";
    case "invalid":
      return "No rules are shown until the validation errors are fixed and the file is refreshed.";
    case "not_synced":
      return "No policy has been read yet. Refresh from GitHub to check .backtrack.yml.";
    case "missing":
      return "No .backtrack.yml was found on the default branch.";
    case "permission_required":
      return "The policy file cannot be read until the GitHub App has Contents: Read.";
    case "unavailable":
      return "The policy is unavailable because the repository or installation is unavailable.";
  }
};

export function PolicyRules({
  rules,
  status
}: {
  rules: PolicyRuleSummary[];
  status: PolicyStatus;
}) {
  if (rules.length === 0) {
    return (
      <p className="border-b border-rule py-4 text-xs leading-5 text-ink-muted">
        {emptyMessage(status)}
      </p>
    );
  }

  return (
    <ul className="divide-y divide-rule border-y border-rule">
      {rules.map((rule) => (
        <li key={rule.id} className="py-4">
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
            <div className="min-w-0">
              <p className="font-mono text-2xs text-ink-muted">{rule.id}</p>
              <h3 className="mt-0.5 text-sm font-medium text-ink">
                {rule.description}
              </h3>
            </div>
            <p className="text-2xs text-ink-muted">
              {rule.enabled ? trustLabel[rule.trust] : "Disabled"}
            </p>
          </div>

          <p className="mt-1.5 text-xs leading-5 text-ink-soft">{rule.condition}</p>
          {rule.action ? (
            <p className="mt-1 text-2xs leading-5 text-ink-muted">
              <span className="font-medium text-ink-soft">Proposes:</span>{" "}
              {rule.action.label}
              {rule.action.login ? ` for @${rule.action.login}` : ""}.
            </p>
          ) : (
            <p className="mt-1 text-2xs leading-5 text-ink-muted">
              <span className="font-medium text-ink-soft">Proposes:</span> no
              registered action intent.
            </p>
          )}

          {rule.trust === "act" || rule.trust === "act_with_undo" ? (
            <p className="mt-1.5 text-2xs leading-5 text-amber">
              {trustNote(rule.trust)}
            </p>
          ) : (
            <p className="mt-1.5 text-2xs leading-5 text-ink-muted">
              {trustNote(rule.trust)}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}
