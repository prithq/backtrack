import assert from "node:assert/strict";
import test from "node:test";

import { executeGitHubAction, type InstallationOctokit } from "@backtrack/github";

const clientFor = (issues: Record<string, unknown>): InstallationOctokit =>
  ({ rest: { issues } }) as unknown as InstallationOctokit;

test("assignment retries reconcile after GitHub applied a lost response", async () => {
  let writes = 0;
  const assigned = new Set<string>();
  const client = clientFor({
    get: async () => ({
      data: {
        state: "open",
        assignees: [...assigned].map((login) => ({ login })),
        labels: []
      }
    }),
    addAssignees: async ({ assignees }: { assignees: string[] }) => {
      writes += 1;
      assigned.add(assignees[0]!);
      if (writes === 1) throw Object.assign(new Error("lost"), { code: "ECONNRESET" });
      return { data: {} };
    }
  });

  await assert.rejects(executeGitHubAction(client, {
    owner: "org", repo: "repo", issueNumber: 1, action: "issue.assign", login: "Mira"
  }));
  const result = await executeGitHubAction(client, {
    owner: "org", repo: "repo", issueNumber: 1, action: "issue.assign", login: "mira"
  });
  assert.equal(writes, 1);
  assert.deepEqual(result, { action: "issue.assign", noop: true, login: "mira" });
});

test("label and removal retries observe current remote state", async () => {
  let addWrites = 0;
  let removeWrites = 0;
  const labels = new Set<string>();
  const client = clientFor({
    get: async () => ({
      data: { state: "open", assignees: [], labels: [...labels].map((name) => ({ name })) }
    }),
    addLabels: async ({ labels: names }: { labels: string[] }) => {
      addWrites += 1;
      labels.add(names[0]!.toLowerCase());
      throw Object.assign(new Error("lost"), { code: "ECONNRESET" });
    },
    removeLabel: async ({ name }: { name: string }) => {
      removeWrites += 1;
      labels.delete(name.toLowerCase());
      if (removeWrites === 1) {
        throw Object.assign(new Error("lost"), { code: "ECONNRESET" });
      }
      return { data: [] };
    }
  });

  await assert.rejects(executeGitHubAction(client, {
    owner: "org", repo: "repo", issueNumber: 1, action: "issue.add_label", label: "Bug"
  }));
  assert.equal((await executeGitHubAction(client, {
    owner: "org", repo: "repo", issueNumber: 1, action: "issue.add_label", label: "bug"
  })).noop, true);

  assert.equal(addWrites, 1);
  labels.add("bug");
  await assert.rejects(executeGitHubAction(client, {
    owner: "org", repo: "repo", issueNumber: 1, action: "issue.remove_label", label: "bug"
  }));
  assert.equal((await executeGitHubAction(client, {
    owner: "org", repo: "repo", issueNumber: 1, action: "issue.remove_label", label: "BUG"
  })).noop, true);
  assert.equal(addWrites, 1);
  assert.equal(removeWrites, 1);
});
