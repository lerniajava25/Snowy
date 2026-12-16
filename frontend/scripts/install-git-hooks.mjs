// Turns on .githooks for this clone. npm runs it after npm ci and npm install ("prepare" in package.json).
// It must never stop an install: without Git or a repository, as in the Docker build, it does nothing.
// It never takes over hooks someone already has: another core.hooksPath, or own hooks in .git/hooks, stay
// in use, since Git reads only one hooks folder. Turn ours on by hand then: git config core.hooksPath .githooks
// To turn them off again: git config --unset core.hooksPath
import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'

function git(args, cwd) {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
}

function currentHooksPath(root) {
    try {
        return git(['config', '--get', 'core.hooksPath'], root)
    } catch {
        // Exit code 1: not set.
        return ''
    }
}

// Hooks in .git/hooks other than Git's own *.sample files.
function hasOwnHooks(root) {
    try {
        const folder = git(['rev-parse', '--path-format=absolute', '--git-common-dir'], root) + '/hooks'
        return readdirSync(folder).some((name) => !name.endsWith('.sample'))
    } catch {
        return false
    }
}

try {
    const root = git(['rev-parse', '--show-toplevel'], import.meta.dirname)
    const hooksPath = currentHooksPath(root)
    if (hooksPath === '.githooks') {
        // Already on.
    } else if (hooksPath || hasOwnHooks(root)) {
        console.log('Git hooks slogs inte på: det finns redan egna hooks. Se README.')
    } else {
        git(['config', 'core.hooksPath', '.githooks'], root)
        console.log('Git hooks är påslagna (.githooks).')
    }
} catch {
    // Nothing to turn on.
}
