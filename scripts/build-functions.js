// Packages the API for Cloud Functions into build/functions: the server files
// reachable from server/firebase.js (including the shared src/ modules), a
// package.json with only the packages they import, and the settings in
// firebase/functions.env as .env. Runs before every `firebase deploy`.
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const output = join(root, "build", "functions");
const entry = join(root, "server", "firebase.js");
const imports =
  /(?:import|export)[^"']*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;

const files = new Set();
const packages = new Set();
const visit = (file) => {
  if (files.has(file)) return;
  files.add(file);
  for (const match of readFileSync(file, "utf8").matchAll(imports)) {
    const target = match[1] || match[2];
    if (target.startsWith(".")) {
      let path = resolve(dirname(file), target);
      if (!existsSync(path)) path += ".js";
      visit(path);
    } else if (!target.startsWith("node:"))
      packages.add(
        target
          .split("/")
          .slice(0, target.startsWith("@") ? 2 : 1)
          .join("/"),
      );
  }
};
visit(entry);

const project = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const dependencies = {};
for (const name of [...packages].sort()) {
  const version = project.dependencies?.[name];
  if (!version)
    throw new Error(
      `The server imports ${name}, which package.json does not list.`,
    );
  dependencies[name] = version;
}

rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
for (const file of files) {
  const destination = join(output, relative(root, file));
  mkdirSync(dirname(destination), { recursive: true });
  cpSync(file, destination);
}
writeFileSync(
  join(output, "package.json"),
  JSON.stringify(
    {
      name: "synergy-functions",
      private: true,
      type: "module",
      main: "server/firebase.js",
      engines: { node: "24" },
      dependencies,
    },
    null,
    2,
  ) + "\n",
);
cpSync(join(root, "firebase", "functions.env"), join(output, ".env"));
console.log(
  `Packaged ${files.size} files and ${Object.keys(dependencies).length} packages into ${relative(root, output)}.`,
);
