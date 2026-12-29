declare module '*.module.scss' {
	const classes: Record<string, string>;
	export default classes;
}

/** Подставляется при сборке, см. rollup.config.js */
declare const process: { env: { PROXY_URL?: string; BRIDGE_BUILD?: string } };
