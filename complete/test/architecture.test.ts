import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";

const SRC = resolve(import.meta.dirname, "../src");

// Which layers each layer may import. Dependencies point inward, to domain.
const ALLOWED: Record<string, string[]> = {
  domain: ["domain"],
  usecase: ["usecase", "domain"],
  interface: ["interface", "usecase", "domain"],
  infrastructure: ["infrastructure", "usecase", "domain"],
};

test("imports only point inward", () => {
  const violations: string[] = [];
  for (const file of readdirSync(SRC, { recursive: true, encoding: "utf8" })) {
    const layer = file.split("/")[0];
    if (!file.endsWith(".ts") || !(layer in ALLOWED)) continue;
    const source = readFileSync(join(SRC, file), "utf8");
    for (const [, spec] of source.matchAll(/(?:from|import)\s+["'](\.[^"']+)["']/g)) {
      const target = relative(SRC, resolve(SRC, dirname(file), spec)).split("/")[0];
      if (!ALLOWED[layer].includes(target))
        violations.push(`${file} imports ${spec} (${layer} → ${target})`);
    }
  }
  assert.deepEqual(violations, []);
});
