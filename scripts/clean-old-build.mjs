#!/usr/bin/env node
// Cargo 每次按不同配置（rustflags、工具链版本、特性组合等）编译时，会在
// target/<profile>/build/<crate>/<hash>/ 下留一份完整产物目录；只有配置完全一致
// 的编译才会复用旧目录，配置变了旧目录就永远不会再用，几天下来会攒出几十 GB。
//
// 编译前顺手清掉两类旧产物：
// 1. 配置已经过期的（rustc 或 rustflags 和该 crate 最新一次构建不同）；
// 2. 超过保留天数的兜底清理（同配置下的历史残留）。
// 同一配置下的 check / build / test / 特性变体时间都是新的，会保留下来，
// 避免切换命令时整套依赖重新编译。

import { readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const target = process.env.CARGO_TARGET_DIR
  ? path.resolve(process.env.CARGO_TARGET_DIR)
  : path.join(root, "target");
const maxAgeMs =
  Number(process.env.CLEAN_MAX_AGE_DAYS ?? 7) * 24 * 60 * 60 * 1000;

function isDir(dir) {
  try {
    return statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

function buildDirs() {
  const dirs = [];
  for (const profile of ["debug", "release"]) {
    const dir = path.join(target, profile, "build");
    if (isDir(dir)) dirs.push(dir);
  }
  let triples = [];
  try {
    triples = readdirSync(target, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch {
    return dirs;
  }
  // 带交叉编译 target 三元的产物在 target/<triple>/<profile>/build 下。
  for (const triple of triples) {
    for (const profile of ["debug", "release"]) {
      const dir = path.join(target, triple, profile, "build");
      if (isDir(dir)) dirs.push(dir);
    }
  }
  return dirs;
}

// 决定产物能否复用的配置：编译器版本 + rustflags。工具链升级或统一链接参数后，
// 旧配置的目录不会再被读取；deps / 产物类型不参与判断，避免误删当前仍在用的变体。
function configSignature(hashDir) {
  const fingerprint = path.join(hashDir, "fingerprint");
  let names = [];
  try {
    names = readdirSync(fingerprint).filter((name) => name.endsWith(".json"));
  } catch {
    return null;
  }
  const parts = new Set();
  for (const name of names) {
    try {
      const data = JSON.parse(readFileSync(path.join(fingerprint, name), "utf8"));
      parts.add(`${data.rustc ?? ""}|${JSON.stringify(data.rustflags ?? [])}`);
    } catch {
      // 解析不了就当没有指纹，交给兜底清理按时间处理。
    }
  }
  return parts.size > 0 ? [...parts].sort().join(";") : null;
}

let removed = 0;
for (const buildDir of buildDirs()) {
  let crates = [];
  try {
    crates = readdirSync(buildDir, { withFileTypes: true }).filter((entry) =>
      entry.isDirectory(),
    );
  } catch {
    continue;
  }
  for (const crate of crates) {
    const crateDir = path.join(buildDir, crate.name);
    let entries = [];
    try {
      entries = readdirSync(crateDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => {
          const full = path.join(crateDir, entry.name);
          return {
            full,
            mtimeMs: statSync(full).mtimeMs,
            signature: configSignature(full),
          };
        });
    } catch {
      continue;
    }
    if (entries.length <= 1) continue;
    const newest = Math.max(...entries.map((entry) => entry.mtimeMs));
    // 以最新一次构建的配置为准；同时间戳的取第一个。
    const current = entries
      .filter((entry) => entry.signature != null)
      .sort((a, b) => b.mtimeMs - a.mtimeMs)[0]?.signature;
    for (const entry of entries) {
      const obsoleteConfig =
        current != null &&
        entry.signature != null &&
        entry.signature !== current;
      const tooOld = newest - entry.mtimeMs > maxAgeMs;
      if (!obsoleteConfig && !tooOld) continue;
      try {
        rmSync(entry.full, { recursive: true, force: true });
        removed += 1;
      } catch {
        // 删不掉就留给下次，不让清理挡住构建。
      }
    }
  }
}

if (removed > 0) {
  console.log(`clean-old-build: 清掉 ${removed} 个上次编译留下的旧产物目录`);
}
