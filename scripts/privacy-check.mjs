#!/usr/bin/env node
/**
 * Privacy & Secret Leak Guard
 * Blocks personal file paths, OS usernames, private keys, API tokens,
 * credential URLs, and forbidden local files before committing or deploying.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { basename, join, relative } from 'node:path'
import { homedir } from 'node:os'

const ROOT = process.cwd()
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'coverage', 'test-results', 'target'])
const BINARY_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.ico', '.woff2', '.pdf'])
const FORBIDDEN_FILES = [/^\.env(?:\..+)?$/i, /\.pem$/i, /\.key$/i, /id_rsa/i, /id_ed25519/i]

const SENSITIVE_PATTERNS = [
  {
    name: 'macOS/Linux personal path',
    re: /(?:\/Users\/[^/\s"'`]+\/|\/home\/[^/\s"'`]+\/|\/var\/folders\/[^/\s"'`]+\/)/i,
  },
  { name: 'Windows personal path', re: /[a-z]:[\\/]Users[\\/][^\\/\s"'`]+/i },
  { name: 'Private key block', re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/ },
  {
    name: 'GitHub token',
    re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b/,
  },
  { name: 'AWS access key', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'Stripe secret key', re: /\bsk_(?:live|test)_[0-9a-zA-Z]{16,}\b/ },
  { name: 'OpenAI/Anthropic key', re: /\bsk-(?:proj-|ant-)[A-Za-z0-9_-]{20,}\b/ },
  { name: 'URL with embedded credentials', re: /https?:\/\/[^/\s:@]+:[^/\s@]+@/i },
]

function collectFiles(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue
    const full = join(dir, entry)
    const st = statSync(full)
    if (st.isDirectory()) {
      collectFiles(full, out)
    } else if (st.isFile()) {
      out.push(full)
    }
  }
  return out
}

const violations = []
const currentUser = basename(homedir())

// Also verify git tracked files if inside a git repo
const files = new Set(collectFiles(ROOT).map((p) => relative(ROOT, p)))
if (existsSync(join(ROOT, '.git'))) {
  try {
    const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
      .split('\0')
      .filter(Boolean)
    for (const f of tracked) files.add(f)
  } catch {
    /* Ignore if git has no commits yet. */
  }
}

for (const rel of files) {
  const name = basename(rel)
  if (FORBIDDEN_FILES.some((re) => re.test(name))) {
    violations.push(`${rel}: forbidden secret/environment filename`)
    continue
  }
  const lower = rel.toLowerCase()
  if ([...BINARY_EXTS].some((ext) => lower.endsWith(ext))) continue

  const full = join(ROOT, rel)
  if (!existsSync(full)) continue
  const buf = readFileSync(full)
  if (buf.includes(0)) continue
  const text = buf.toString('utf8')

  for (const rule of SENSITIVE_PATTERNS) {
    // Allow this script's own regex definitions without false positive
    if (rel === 'scripts/privacy-check.mjs') continue
    if (rule.re.test(text)) {
      violations.push(`${rel}: matched ${rule.name}`)
    }
  }

  // Flag literal personal home path containing OS username (but allow repo/github handle URLs)
  if (
    rel !== 'scripts/privacy-check.mjs' &&
    currentUser.length >= 4 &&
    new RegExp(`/(?:Users|home)/${currentUser}/`, 'i').test(text)
  ) {
    violations.push(`${rel}: contains local home path for current user`)
  }
}

if (violations.length > 0) {
  console.error('Privacy & secret check FAILED:')
  for (const v of violations) console.error('  -', v)
  process.exit(1)
}

console.log(`Privacy & secret check passed (${files.size} files scanned).`)
