/**
 * Full trajectory view plugin, node half. Pure UI plugin: the empty apply exists
 * so the plugin appears in the host cordis.yml / Loader; the browser half ships
 * via exports["./client"], discovered through package.json dsh.client.
 */

/** Host plugin body — no host-side behavior for this view plugin. */
export function apply(): void {}
