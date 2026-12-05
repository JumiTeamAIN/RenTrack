// Unknown assets and API paths must not masquerade as successful HTML responses.
export function isMissingAssetOrApi(pathname:string):boolean {
 const path=pathname.toLowerCase();
 return /^\/(?:api|assets|src\/assets)(?:\/|$)/.test(path) || /\.[a-z0-9]{1,16}\/?$/.test(path);
}
