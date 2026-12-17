export const WORKSPACES = {
  board: 'Draft Board',
  shortlists: 'Roles',
  flow: 'Draft Flow',
  compare: 'Compare',
  wiki: 'Wiki',
  prep: 'Match Prep',
  beta: 'Beta',
} as const;

export type WorkspaceId = keyof typeof WORKSPACES;
