import { z } from 'zod';

export const ReviewCodeArgsSchema = z.object({
  diff: z.string().min(10, 'diff must be at least 10 characters'),
  repo: z.string().default('local'),
});

export type ReviewCodeArgs = z.infer<typeof ReviewCodeArgsSchema>;

export const FixCodeArgsSchema = z.object({
  file: z.string().min(1, 'file path is required'),
  issue: z.string().min(1, 'issue description is required'),
  problemCode: z.string().optional(),
  line: z.number().int().positive().optional(),
  severity: z.enum(['critical', 'high', 'medium', 'low']).default('medium'),
});

export type FixCodeArgs = z.infer<typeof FixCodeArgsSchema>;

export const AskCodePeelArgsSchema = z.object({
  question: z.string().min(1, 'question is required'),
  diff: z.string().optional(),
});

export type AskCodePeelArgs = z.infer<typeof AskCodePeelArgsSchema>;

export const CheckCreditsArgsSchema = z.object({});

export type CheckCreditsArgs = z.infer<typeof CheckCreditsArgsSchema>;

const WorkspaceId = z.string().default('personal');
const ReviewFilters = {
  workspaceId: WorkspaceId,
  memberId: z.string().optional(),
  repo: z.string().optional(),
  prNumber: z.number().int().positive().optional(),
  status: z.enum(['received', 'processing', 'generating', 'success', 'skipped', 'error']).optional(),
  severity: z.enum(['critical', 'high', 'medium', 'low', 'none']).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  limit: z.number().int().min(1).max(50).optional(),
  cursor: z.string().optional(),
};

export const ListWorkspacesArgsSchema = z.object({});
export const ListTeamMembersArgsSchema = z.object({ workspaceId: z.string().startsWith('team:') });
export const SearchReviewsArgsSchema = z.object(ReviewFilters);
export const GetReviewArgsSchema = z.object({ workspaceId: WorkspaceId, reviewId: z.string().min(1), memberId: z.string().optional() });
export const SearchFindingsArgsSchema = z.object({
  ...ReviewFilters,
  type: z.string().optional(),
  file: z.string().optional(),
  findingSeverity: z.enum(['critical', 'high', 'medium', 'low']).optional(),
});
export const GetReviewAnalyticsArgsSchema = z.object({
  workspaceId: WorkspaceId,
  memberId: z.string().optional(),
  repo: z.string().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  groupBy: z.enum(['member', 'repo']).optional(),
});
