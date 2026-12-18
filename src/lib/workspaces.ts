export const WORKSPACES = {
  board: 'Draft Board',
  shortlists: 'Roles',
  flow: 'Draft Flow',
  compare: 'Compare',
  wiki: 'Wiki',
  prep: 'Match Prep',
  beta: 'Live Notes [Beta]',
  typeQuiz: 'Type Chart Test [Beta]',
} as const;

export type WorkspaceId = keyof typeof WORKSPACES;

export function isBetaWorkspace(id: WorkspaceId): boolean {
  return id === 'beta' || id === 'typeQuiz';
}
