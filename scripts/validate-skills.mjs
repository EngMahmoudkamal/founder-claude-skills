#!/usr/bin/env node
// validate-skills: every skills/<name>/SKILL.md has valid frontmatter and every file it mentions exists.
//
// Checks per skill:
//   - the file starts with a `---` frontmatter block that closes with `---`
//   - only plain `key: value` lines, values safe as unquoted YAML scalars (no ": " or " #", no leading quote/special char)
//   - `name` exists, matches the folder, is lowercase-hyphenated and at most 64 characters
//   - `description` exists, is 20..1024 characters and contains no angle brackets
//   - every `templates/...` or `scripts/...` path written in the body exists in the skill folder
// Exit code 1 on any problem.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skillsDir = path.join(root, 'skills');

export function parseFrontmatter(text) {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  if (lines[0] !== '---') return { error: 'file must start with a --- frontmatter line' };
  const end = lines.indexOf('---', 1);
  if (end < 0) return { error: 'frontmatter is not closed with ---' };
  const data = {};
  const problems = [];
  for (const [i, line] of lines.slice(1, end).entries()) {
    if (!line.trim()) continue;
    const m = line.match(/^([a-z][a-z0-9_-]*):\s(.*)$/);
    if (!m) { problems.push(`line ${i + 2}: expected "key: value", got "${line}"`); continue; }
    const [, key, value] = m;
    if (key in data) problems.push(`line ${i + 2}: duplicate key "${key}"`);
    if (/^["'&*!|>%@`{[]/.test(value)) problems.push(`line ${i + 2}: "${key}" starts with a YAML special character; rephrase or quote it`);
    if (/:\s/.test(value) || /\s#/.test(value)) problems.push(`line ${i + 2}: "${key}" contains ": " or " #", which breaks an unquoted YAML value`);
    data[key] = value.trim();
  }
  return { data, problems, body: lines.slice(end + 1).join('\n') };
}

export function validateSkill(dir) {
  const name = path.basename(dir);
  const file = path.join(dir, 'SKILL.md');
  if (!fs.existsSync(file)) return [`${name}: SKILL.md missing`];
  const { error, data, problems, body } = parseFrontmatter(fs.readFileSync(file, 'utf8'));
  if (error) return [`${name}: ${error}`];
  const out = problems.map((p) => `${name}: ${p}`);
  if (!data.name) out.push(`${name}: frontmatter "name" missing`);
  else {
    if (data.name !== name) out.push(`${name}: name "${data.name}" does not match folder "${name}"`);
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(data.name) || data.name.length > 64) out.push(`${name}: name must be lowercase words joined by hyphens, at most 64 characters`);
  }
  if (!data.description) out.push(`${name}: frontmatter "description" missing`);
  else {
    if (data.description.length < 20 || data.description.length > 1024) out.push(`${name}: description is ${data.description.length} characters (allowed 20..1024)`);
    if (/[<>]/.test(data.description)) out.push(`${name}: description must not contain < or >`);
  }
  const mentioned = new Set([...body.matchAll(/\b((?:templates|scripts)\/[\w.-]+(?:\/[\w.-]+)*)/g)].map((m) => m[1].replace(/[.,]+$/, '')));
  for (const rel of mentioned) {
    if (!fs.existsSync(path.join(dir, rel))) out.push(`${name}: SKILL.md mentions ${rel}, which does not exist`);
  }
  return out;
}

function main() {
  const dirs = fs.readdirSync(skillsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => path.join(skillsDir, d.name));
  let problems = [];
  for (const d of dirs) {
    const p = validateSkill(d);
    console.log(`${p.length ? 'FAIL' : 'OK  '}  ${path.basename(d)}`);
    problems = problems.concat(p);
  }
  for (const p of problems) console.log(`  - ${p}`);
  console.log(`\n${dirs.length} skill(s), ${problems.length} problem(s).`);
  process.exit(problems.length || !dirs.length ? 1 : 0);
}

const self = fileURLToPath(import.meta.url);
const same = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
if (process.argv[1] && same(path.resolve(process.argv[1]), self)) main();
