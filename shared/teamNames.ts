import type { TeamSummary } from "./schema";

// When the server sees a call for a team that has never sent an availability
// update (e.g. a team with no agents), it creates a placeholder live team
// record whose displayName is just the team ID. These helpers make sure a
// stored (database) team name wins over such a placeholder, while a real live
// name (e.g. a team renamed in Spoke) still wins over the stored one.

export function isPlaceholderTeamName(teamId: string, name: string | null | undefined): boolean {
  const trimmed = (name ?? "").trim();
  return trimmed === "" || trimmed === teamId;
}

export function pickTeamDisplayName(
  teamId: string,
  liveName: string | null | undefined,
  storedName: string | null | undefined,
): string {
  if (!isPlaceholderTeamName(teamId, liveName)) return liveName!;
  if (!isPlaceholderTeamName(teamId, storedName)) return storedName!;
  return teamId;
}

export function applyStoredTeamName(
  summary: TeamSummary,
  storedNames: ReadonlyMap<string, string>,
): TeamSummary {
  const name = pickTeamDisplayName(summary.id, summary.displayName, storedNames.get(summary.id));
  return name === summary.displayName ? summary : { ...summary, displayName: name };
}

export function applyStoredTeamNames(
  summaries: TeamSummary[],
  storedNames: ReadonlyMap<string, string>,
): TeamSummary[] {
  return summaries.map((s) => applyStoredTeamName(s, storedNames));
}
