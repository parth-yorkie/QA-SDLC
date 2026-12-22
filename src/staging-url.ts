/** True when this URL is a staging / pre-production host (QA is allowed to use staging links). */
export function isStagingUrl(urlString: string): boolean {
  let host: string;
  try {
    host = new URL(urlString).hostname.toLowerCase();
  } catch {
    return false;
  }

  if (host.includes('wpengine') || host.includes('wpenginepowered')) return true;

  const labels = host.split('.');
  if (labels.some((l) => l === 'staging' || l === 'stg' || l === 'dev')) return true;

  if (/^staging\.|^stg\.|^dev\./.test(host)) return true;
  if (/\.staging\.|\.stg\.|\.dev\./.test(host)) return true;

  return false;
}

/** True when a link destination looks like staging / WP Engine (should not appear on production pages). */
export function isStagingDestination(url: URL): boolean {
  return isStagingUrl(url.href);
}