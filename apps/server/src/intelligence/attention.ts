/**
 * The deterministic attention rules live in `@backtrack/shared` so the API and
 * the notification scanner use one implementation. This module is kept as the
 * API's import point and re-exports the same functions and input types.
 */

export {
  ATTENTION_SEVERITY_RANK,
  attentionRules,
  computeAttention,
  summarizeAttention,
  type AttentionIssueInput,
  type AttentionItemDto,
  type AttentionKind,
  type AttentionPullInput,
  type AttentionReasonCode,
  type AttentionReasonDto,
  type AttentionRepositoryInput,
  type AttentionRepositoryRefDto,
  type AttentionRuleDto,
  type AttentionSeverity,
  type AttentionSummaryDto
} from "@backtrack/shared";
