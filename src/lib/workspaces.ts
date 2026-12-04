export const WORKSPACES = {
  board: 'Draft Board',
  shortlists: 'Roles',
  flow: 'Draft Flow',
  compare: 'Compare',
  wiki: 'Wiki',
} as const;

export type WorkspaceId = keyof typeof WORKSPACES;
