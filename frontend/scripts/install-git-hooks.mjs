// Turns on .githooks for this clone. npm runs it after npm ci and npm install ("prepare" in package.json).
// It must never stop an install: without Git or a repository, as in the Docker build, it does nothing.
import { execFileSync } from 'node:child_process'

function git(args, cwd) {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
}

try {
    const root = git(['rev-parse', '--show-toplevel'], import.meta.dirname)
    git(['config', 'core.hooksPath', '.githooks'], root)
    console.log('Git hooks är påslagna (.githooks).')
} catch {
    // Nothing to turn on.
}
