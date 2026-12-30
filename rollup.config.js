import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import postcss from "rollup-plugin-postcss";
import typescript from "@rollup/plugin-typescript";
import { nodeResolve } from "@rollup/plugin-node-resolve";
import commonjs from "@rollup/plugin-commonjs";
import replace from "@rollup/plugin-replace";


// Chrome держит старый bridge.js, пока расширение не перезагрузят, а страницу эмулятора берёт с диска сразу.
// По этой метке эмулятор замечает расхождение
const bridge = ["bridge", "console", "fonts", "scrollbars"].reduce((hash, name) => hash.update(readFileSync(`src/${name}.ts`)), createHash("sha256")).digest("hex").slice(0, 12);
// Мост работает прямо в странице приложения: его переменные не должны попасть в её общую область
const isBridge = chunk => chunk.name === "bridge";

export default {

	input: {
		background: "src/background.ts",
		bridge: "src/bridge.ts",
		frame: "src/frame.ts",
		emulator: "src/emulator/index.tsx",
	},

	output: {
		dir: "dist",
		format: "esm",
		banner: chunk => isBridge(chunk) ? "(() => {" : "",
		footer: chunk => isBridge(chunk) ? "})();" : "",
	},



	plugins: [
		replace({
			preventAssignment: true,
			"process.env.NODE_ENV": JSON.stringify("production"),
			"process.env.BRIDGE_BUILD": JSON.stringify(bridge),
			"process.env.PROXY_URL": JSON.stringify(process.env.PROXY_URL ?? ""),
		}),

		nodeResolve({
			browser: true,
			extensions: [".mjs", ".js", ".jsx", ".json", ".ts", ".tsx"],
		}),

		commonjs(),

		postcss({
			extensions: [".scss"],
			extract: false, // ✅ НЕ делать отдельный css файл
			inject: (cssVariableName, fileId) => `
			const styleEl = document.getElementById('my-extension-styles') 
				|| (() => {
				const el = document.createElement('style');
				el.id = 'my-extension-styles';
				document.head.appendChild(el);
				return el;
				})();
			styleEl.textContent += ${cssVariableName};
			`,
			minimize: false,
			sourceMap: true,
			use: ["sass"],
		}),

		typescript({ tsconfig: "./tsconfig.json" }),
	],
};

