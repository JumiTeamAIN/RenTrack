// Bump this checked-in release marker for each future production release.
// This is a release label, not a Git commit SHA or proof of deployment.
export const RELEASE_ID = 'rentrack-sandbox-credit-fulfillment-20261205';
export const BUILD_ID_PATTERN = /^[a-f0-9]{16}$/;
export function readBuildId(value: unknown): string | null {
  return typeof value === 'string' && BUILD_ID_PATTERN.test(value) ? value : null;
}
export type DeploymentHealth = {
  releaseId?: unknown;
  frontendBuildId?: unknown;
  durableMediaConfigured?: unknown;
  runtimeRevision?: unknown;
  buildGitCommit?: unknown;
};
export function compareDeployment(health: DeploymentHealth | null, localRelease: string, localBuild: string | null) {
  if (!health) return 'unreachable';
  if (typeof health.releaseId !== 'string') return 'legacy';
  if (health.releaseId !== localRelease) return 'mismatch';
  const served = readBuildId(health.frontendBuildId);
  if (!localBuild || !served) return 'release-only';
  return localBuild === served ? 'matched' : 'mismatch';
}
